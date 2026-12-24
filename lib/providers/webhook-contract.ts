// lib/providers/webhook-contract.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE INBOUND WEBHOOK CONTRACT — one module, one row per inbound webhook route.
//
// Owner ruling, verbatim: "any webhook url needs to be researched to find the
// latest path which is part of the connection self heal since providers change
// or update their connection methods as their way of keeping up with
// technology."
//
// This is the missing half of that self-heal (§1.2): the fleet posture layer
// already watches per-NUMBER webhook drift (lib/platform/provider-posture.ts:
// expectedWebhookTargets / classifyNumberBinding — Twilio voice+sms only,
// probe-able because Twilio's API exposes each number's SmsUrl/VoiceUrl). For
// every OTHER provider the binding lives in a console we cannot read, so the
// self-heal half we CAN own is a canonical, human-readable contract: for each
// inbound route, the path we serve, the verification scheme the route really
// implements (held in agreement by scripts/webhook-contract-guard.ts, which
// derives the scheme from the route files' stripped source rather than
// trusting this table), the env vars carrying its secrets, the provider's
// protocol version where one exists, and where to paste the URL. The
// superadmin connectors page renders these rows so a human re-pointing a
// console has ONE place to read the canonical URL.
//
// BLIND SPOT, published with the number (§2): this contract asserts what WE
// serve. Console-side drift (a provider still pointed at an old path) is
// detectable only by delivery failures; the `failureVisibility` field names
// the surface that would show them, or is null where nothing would — the
// honest remaining gap per provider.
//
// PURE MODULE — no server-only imports; safe for guards, server components,
// and posture code alike.

export type WebhookVerificationScheme =
  /** HMAC-SHA256 of the raw body with a shared secret, compared timing-safe. */
  | "hmac-sha256"
  /** Ed25519 (or HMAC fallback) signature of the raw body — GHL 2026 scheme. */
  | "ed25519-or-hmac-sha256"
  /** Twilio: HMAC-SHA1 over full URL + sorted POST params (X-Twilio-Signature). */
  | "twilio-url-hmac-sha1"
  /** Meta: hub.verify_token GET handshake + X-Hub-Signature-256 HMAC on POST. */
  | "meta-hub-plus-sha256"
  /** Meta-style GET handshake only — POST payloads arrive UNVERIFIED (gap). */
  | "hub-verify-token-only"
  /** A static shared secret compared verbatim (query param or header). */
  | "shared-secret"
  /** Stripe-Signature scheme (t=...,v1=... HMAC-SHA256), per-endpoint secret. */
  | "stripe-signature"
  /** Zoom: HMAC-SHA256 over v0:timestamp:body, plus URL-validation challenge. */
  | "zoom-hmac-sha256"
  /** A token THIS OS authored into the callback URL (?token=…), compared
   *  timing-safe; a missing/wrong token answers 404-silent (lane 88E). */
  | "query-token"
  /** Multi-provider ingress — per-provider schemes inside one route. */
  | "multi-provider"
  /** No caller verification at all — recorded, never hidden. */
  | "none"

export interface WebhookContractEntry {
  /** Canonical provider key (matches connector/posture naming where one exists). */
  provider: string
  /** What the provider delivers here — provider+eventKind is UNIQUE across the
   *  contract (the duplicate-pair defect this contract closes) unless a compat
   *  marker names the survivor. */
  eventKind: string
  /** Public path this repo serves. */
  path: string
  /** Repo-relative route file — the source of truth the guard scans. */
  routeFile: string
  /** The verification the route implements. */
  scheme: WebhookVerificationScheme
  /** Header (or query) names the route reads for caller verification. */
  verificationHeaders: string[]
  /** Env vars holding the secret(s)/key(s). Empty = secretless (recorded gap). */
  secretEnv: string[]
  /** Repo-relative module(s) actually implementing verification / secret
   *  resolution when the route delegates; the guard scans these files (with
   *  the route file) for the crypto construct and env names. */
  implementedIn?: string[]
  /** Provider protocol/API version where one exists, with research date. */
  protocolVersion?: string
  /** Where a human pastes the canonical URL. */
  consoleField: string
  /** Where a delivery failure would become visible, or null = blind (§2). */
  failureVisibility: string | null
  /** Set when this route deliberately duplicates another entry's
   *  provider+eventKind: names the surviving path and why this one persists. */
  compat?: { survivorPath: string; reason: string }
  notes?: string
}

/** Canonical absolute URL for one contracted route. */
export function canonicalWebhookUrl(appUrl: string, entry: Pick<WebhookContractEntry, "path">): string {
  return `${appUrl.replace(/\/$/, "")}${entry.path}`
}

/** Lookup by public path (exact). */
export function findWebhookContractEntry(path: string): WebhookContractEntry | null {
  return WEBHOOK_CONTRACT.find((e) => e.path === path) ?? null
}

export const WEBHOOK_CONTRACT: WebhookContractEntry[] = [
  // ── Meta (one app shell; tenants connect their own pages/accounts) ─────────
  {
    provider: "batchdata",
    eventKind: "smart-search-match",
    path: "/api/webhooks/batchdata-smart-search",
    routeFile: "app/api/webhooks/batchdata-smart-search/route.ts",
    scheme: "shared-secret",
    verificationHeaders: ["x-batchdata-webhook-secret", "x-webhook-secret", "authorization"],
    secretEnv: ["BATCHDATA_SMART_SEARCH_WEBHOOK_SECRET"],
    protocolVersion: "BatchData Smart Search event push (docs, 2026-09-15): new property matches pushed as they appear; payload envelope not published, accepted defensively",
    consoleField: "BatchData dashboard → Smart Search → delivery webhook URL + shared secret. TENANT-OWNED subscription (wave 151F): the SAME path with ?connection=<credential id> and the per-connection signing secret the Lead-sources settings page showed once",
    failureVisibility: "tenant door: a delivery the tenant's own token cannot hydrate (revoked / quota / unreachable) is PARKED via lib/kernel/ingress-continuity.ts parkIngressEvent and the connection's health is written on its credential row (Settings → Integrations → Lead sources)",
    implementedIn: ["app/api/webhooks/batchdata-smart-search/route.ts", "lib/providers/tenant-provider-connections.ts"],
    notes: "WAVE 64B — a DISTINCT BatchData capability beside the polled motivated-seller lane (owner: never merge look-alike scraping lanes). Timing-safe compare, fail-closed when the secret env is unset; every match enters raw_scraped_leads through lib/kernel/scraping.ts::ingestRawSourceBatch as sourceChannel batchdata_smart_search and walks dedupe -> enrich -> dedupe -> gate like every other raw lead. WAVE 151F (route B): the same route also serves a TENANT's own Smart Search subscription — `?connection=<platform_credentials.id>` selects the tenant's connection, the presented secret is compared timing-safe against THAT connection's own encrypted signing secret (never the platform env secret; a disconnected connection has none and refuses), hydration runs under the tenant's own BatchData token (lookupBatchDataPropertiesByIds { apiKey } — no fallback to the platform key), the hydrate spend books coverage tenant_paid, and the records enter THE SAME producer with brokerageId = the tenant (source_origin brokerage) and the provider's eventId as the m961 idempotency anchor — a replayed delivery is one observation (lib/providers/tenant-provider-connections.ts ingestTenantWebhookDelivery).",
  },
  {
    provider: "meta",
    eventKind: "messenger-instagram-dm",
    path: "/api/webhooks/meta-dm",
    routeFile: "app/api/webhooks/meta-dm/route.ts",
    scheme: "meta-hub-plus-sha256",
    verificationHeaders: ["x-hub-signature-256"],
    secretEnv: ["META_WEBHOOK_VERIFY_TOKEN", "META_VERIFY_TOKEN", "WHATSAPP_VERIFY_TOKEN", "META_APP_SECRET", "FACEBOOK_APP_SECRET"],
    implementedIn: ["lib/meta/verify-signature.ts"],
    protocolVersion: "Graph API v25.0 current (2026-08-27); handshake + X-Hub-Signature-256 are version-independent",
    consoleField: "Meta App Dashboard → Webhooks → Callback URL (Messenger + Instagram `messages` subscriptions)",
    failureVisibility: null,
    notes: "Survivor of the meta/meta-dm duplicate pair (2026-08-27) — tombstone in the route header. 2026-09-03: verifier lifted to lib/meta/verify-signature.ts (the ONE Meta verifier, shared with meta-leadgen + whatsapp); META_WEBHOOK_VERIFY_TOKEN is the one handshake token, the other two spellings are accepted fallbacks; unset App Secret now answers 503 (was 200-ack-no-ingest).",
  },
  {
    provider: "meta",
    eventKind: "lead-ads",
    path: "/api/webhooks/meta-leadgen",
    routeFile: "app/api/webhooks/meta-leadgen/route.ts",
    scheme: "meta-hub-plus-sha256",
    verificationHeaders: ["x-hub-signature-256"],
    secretEnv: ["META_WEBHOOK_VERIFY_TOKEN", "META_VERIFY_TOKEN", "WHATSAPP_VERIFY_TOKEN", "META_APP_SECRET", "FACEBOOK_APP_SECRET"],
    implementedIn: ["lib/meta/verify-signature.ts"],
    protocolVersion: "Graph API v25.0 current (2026-08-27); handshake + X-Hub-Signature-256 are version-independent",
    consoleField: "Meta App Dashboard → Webhooks → Callback URL (Page `leadgen` subscription)",
    failureVisibility: "unmatched paid leads park via lib/kernel/ingress-continuity.ts (parkIngressEvent) for the daily reconciler",
    notes: "GAP CLOSED 2026-09-03: POST is X-Hub-Signature-256-verified through lib/meta/verify-signature.ts (503 secret unset, 401 mismatch) — an unauthenticated body can no longer mint tcpa_consent=true contacts.",
  },
  {
    provider: "meta",
    eventKind: "whatsapp-messages",
    path: "/api/webhooks/whatsapp",
    routeFile: "app/api/webhooks/whatsapp/route.ts",
    scheme: "meta-hub-plus-sha256",
    verificationHeaders: ["x-hub-signature-256"],
    secretEnv: ["META_WEBHOOK_VERIFY_TOKEN", "META_VERIFY_TOKEN", "WHATSAPP_VERIFY_TOKEN", "META_APP_SECRET", "FACEBOOK_APP_SECRET"],
    implementedIn: ["lib/meta/verify-signature.ts"],
    protocolVersion: "WhatsApp Cloud API (Graph API v25.0 current, 2026-08-27); signs X-Hub-Signature-256 like every Graph webhook",
    consoleField: "Meta App Dashboard → WhatsApp → Configuration → Webhook Callback URL",
    failureVisibility: null,
    notes: "GAP CLOSED 2026-09-03: POST is X-Hub-Signature-256-verified through lib/meta/verify-signature.ts. META_WEBHOOK_VERIFY_TOKEN is the one handshake token; WHATSAPP_VERIFY_TOKEN / META_VERIFY_TOKEN accepted as fallbacks.",
  },

  // ── GoHighLevel / LeadConnector ────────────────────────────────────────────
  {
    provider: "gohighlevel",
    eventKind: "crm-events",
    path: "/api/webhooks/gohighlevel",
    routeFile: "app/api/webhooks/gohighlevel/route.ts",
    scheme: "ed25519-or-hmac-sha256",
    verificationHeaders: ["x-ghl-signature"],
    secretEnv: ["GHL_WEBHOOK_SECRET", "GHL_WEBHOOK_ED25519_PUBLIC_KEY"],
    protocolVersion: "LeadConnector x-ghl-signature Ed25519 (2026 security update); legacy x-wh-signature RSA deprecated 2026-09-01",
    consoleField: "GHL workflow custom-webhook action URL, or Marketplace app webhook URL",
    failureVisibility: null,
    notes: "Survivor of the ghl/gohighlevel duplicate pair (2026-08-27). Verified no-op ack — GHL is sync-out only (product ruling); inbound contact import is the scheduled pull in lib/crm/import-pull.ts.",
  },

  // ── Twilio (messaging + voice; numbers bound by lib/voice/twilio-voice.ts) ─
  {
    provider: "twilio",
    eventKind: "sms-inbound",
    path: "/api/providers/inbound",
    routeFile: "app/api/providers/inbound/route.ts",
    scheme: "multi-provider",
    verificationHeaders: [
      "x-twilio-signature",
      "x-twilio-email-event-webhook-signature",
      "x-twilio-email-event-webhook-timestamp",
      "x-postmark-signature",
      "x-postmark-token",
    ],
    secretEnv: ["TWILIO_AUTH_TOKEN", "SENDGRID_WEBHOOK_SECRET", "POSTMARK_WEBHOOK_SECRET", "MAILGUN_WEBHOOK_SECRET"],
    implementedIn: ["lib/providers/inbound-router.ts"],
    consoleField: "Twilio Console → Phone Numbers → each number's Messaging webhook (SmsUrl) — bound automatically by bindNumberToTwilioLane; also accepts SendGrid/Postmark/Mailgun inbound email",
    failureVisibility: "phone_number_events records bindings; STOP suppressions land on compliance_events + self_heal_events (sentinelWrite)",
    notes: "THE canonical inbound messaging ingress (SmsUrl on every provisioned tenant number). Twilio subaccounts sign with their OWN token — twilioTokenCandidates resolves per-tenant.",
  },
  {
    provider: "twilio",
    eventKind: "sms-inbound",
    path: "/api/sms/inbound-optout",
    routeFile: "app/api/sms/inbound-optout/route.ts",
    scheme: "twilio-url-hmac-sha1",
    verificationHeaders: ["x-twilio-signature"],
    secretEnv: ["TWILIO_AUTH_TOKEN"],
    implementedIn: ["lib/voice/twilio-voice.ts", "lib/voice/sms-inbound.ts"],
    consoleField: "Twilio Console → legacy SmsUrl (should be re-pointed to /api/providers/inbound)",
    failureVisibility: "compliance_events via addSuppression; refused STOPs return 503 so Twilio retries",
    compat: {
      survivorPath: "/api/providers/inbound",
      reason:
        "Console reachability UNRESOLVED (2026-08-27): a number's single SmsUrl may still be pasted here, and a STOP that 404s is a TCPA defect. Delete only after the Twilio console audit shows no number pointing here — see the route header.",
    },
  },
  {
    provider: "twilio",
    eventKind: "voice-inbound",
    path: "/api/voice/twilio/inbound",
    routeFile: "app/api/voice/twilio/inbound/route.ts",
    scheme: "twilio-url-hmac-sha1",
    verificationHeaders: ["x-twilio-signature"],
    // Per-tenant/platform auth tokens are resolved from the DB by
    // resolveInboundContext — no env-held secret on this route.
    secretEnv: [],
    implementedIn: ["lib/voice/twilio-voice.ts"],
    consoleField: "Twilio Console → Phone Numbers → each number's Voice webhook (VoiceUrl) — bound automatically by bindNumberToTwilioLane",
    failureVisibility: "per-number drift surfaced by getTwilioFleetPosture (lib/platform/provider-posture.ts)",
  },
  {
    provider: "twilio",
    eventKind: "voice-status-callback",
    path: "/api/voice/twilio/status",
    routeFile: "app/api/voice/twilio/status/route.ts",
    scheme: "twilio-url-hmac-sha1",
    verificationHeaders: ["x-twilio-signature"],
    secretEnv: ["TWILIO_AUTH_TOKEN"],
    implementedIn: ["lib/voice/twilio-voice.ts"],
    consoleField: "Twilio Console → each number's StatusCallback — bound automatically by bindNumberToTwilioLane",
    failureVisibility: "voice ledger rows closed by the status callback; stalls surface on the voice billing rail",
  },
  // ── Twilio voice callbacks OUR OWN DIAL authors (lane 88E) ─────────────────
  // Not pasted into a console — the URL rides the TwiML / REST call that
  // starts the leg — but Twilio's servers are still the caller, with no
  // session. Uncontracted before 88E, and every one of them sat under the
  // '/api/voice' PROTECTED prefix, so proxy.ts answered Twilio with a 307 to
  // /login (app/constants/auth.ts SESSIONLESS_API_DOORS; proof
  // test:proxy-sessionless-doors).
  {
    provider: "twilio",
    eventKind: "voice-gather-turn",
    path: "/api/voice/twilio/turn",
    routeFile: "app/api/voice/twilio/turn/route.ts",
    scheme: "twilio-url-hmac-sha1",
    verificationHeaders: ["x-twilio-signature"],
    secretEnv: [],
    implementedIn: ["lib/voice/twilio-voice.ts"],
    consoleField: "Not console-pasted — the <Gather action> URL emitted by the inbound/outbound answer TwiML",
    failureVisibility: "voice_calls transcript rows stop growing mid-call; the post-call outcome pass reads them",
    notes: "Per-tenant/platform auth token resolved from the DB (resolveInboundContext / platform context) — no env-held secret.",
  },
  {
    provider: "twilio",
    eventKind: "voice-outbound-answer",
    path: "/api/voice/twilio/outbound",
    routeFile: "app/api/voice/twilio/outbound/route.ts",
    scheme: "twilio-url-hmac-sha1",
    verificationHeaders: ["x-twilio-signature"],
    secretEnv: [],
    implementedIn: ["lib/voice/twilio-voice.ts"],
    consoleField: "Not console-pasted — the Url placeOutboundAiCall (lib/voice/twilio-outbound.ts) passes when it dials",
    failureVisibility: "voice_calls rows stay in their dial-time state; the status callback closes the ledger",
  },
  {
    provider: "twilio",
    eventKind: "voice-recording-callback",
    path: "/api/voice/twilio/recording",
    routeFile: "app/api/voice/twilio/recording/route.ts",
    scheme: "twilio-url-hmac-sha1",
    verificationHeaders: ["x-twilio-signature"],
    secretEnv: [],
    implementedIn: ["lib/voice/twilio-voice.ts"],
    consoleField: "Not console-pasted — the recordingStatusCallback on the dial / <Record> this OS emits",
    failureVisibility: "voice_calls.recording_url stays null; an unmatched tenant is logged and DROPPED by the route",
  },
  {
    provider: "twilio",
    eventKind: "warm-transfer-whisper",
    path: "/api/voice/twilio/whisper",
    routeFile: "app/api/voice/twilio/whisper/route.ts",
    scheme: "query-token",
    verificationHeaders: ["token"],
    // Wave 159 (159E1, review R-07): a PER-CALL token (signWarmTransferToken → lib/security/secret-crypto.ts signPurposeToken),
    // bound to the tenant, the caller's call, its conference, its ledger row and the number the agent leg rings; single-purpose,
    // ten minutes. It replaced RELAY_SHARED_SECRET ?? CRON_SECRET, a platform-wide secret that sat in a tenant's Twilio log.
    secretEnv: ["SECRETS_ENCRYPTION_KEY"],
    implementedIn: ["lib/voice/warm-transfer.ts", "lib/security/secret-crypto.ts"],
    consoleField: "Not console-pasted — the whisper/join/fallback URLs lib/voice/warm-transfer.ts authors at bridge start (?token=<per-call signed token>)",
    failureVisibility: "the caller hears the honest call-back fallback and the agent a missed-bridge notification",
    notes: "404-silent on a missing, forged, expired, wrong-purpose or wrong-number token by design (the URL is ours; nothing else may drive it). No signing key → no bridge (fail closed), never a shared secret.",
  },
  // Wave 139 (lane 139G, readiness R-4): the click-to-call whisper bridge was the one
  // Twilio-called route with no row (it lives under /api/twiml, outside the derived
  // app/api/voice/twilio/** population — the guard now derives app/api/twiml/** too).
  {
    provider: "twilio",
    eventKind: "whisper-bridge-twiml",
    path: "/api/twiml/whisper-bridge",
    routeFile: "app/api/twiml/whisper-bridge/route.ts",
    scheme: "twilio-url-hmac-sha1",
    verificationHeaders: ["x-twilio-signature", "token"],
    // Wave 159 (159E1, bridge-call P0): the leg is placed on the TENANT's own connection (lib/voice/twilio-tenancy.ts — its
    // subaccount or bring-your-own token, the master token only on the documented legacy tier), so the signature is checked with
    // that tenant's token; the answer step also requires the per-call signed token (lib/voice/whisper-bridge-status.ts).
    secretEnv: ["TWILIO_AUTH_TOKEN", "SECRETS_ENCRYPTION_KEY"],
    implementedIn: ["lib/voice/twilio-voice.ts", "lib/voice/twilio-tenancy.ts", "lib/voice/whisper-bridge-status.ts", "lib/security/secret-crypto.ts"],
    consoleField: "Not console-pasted — the Url and StatusCallback lib/voice/twilio-outbound.ts placeWhisperBridgeCall passes when it rings the agent (?step=answer&token=… / ?step=status&b=…)",
    failureVisibility: "voice_calls stays 'initiated' and call_whisper_logs.agent_heard unstamped for the bridged call",
    notes: "Tenant Twilio auth token (the call's own account). No tenant connection, missing or wrong signature, or a missing / forged / expired answer token → 401 (fail closed); the consumer's number is never read from the URL.",
  },
  {
    provider: "twilio",
    eventKind: "conversational-intelligence",
    path: "/api/voice/twilio/intelligence",
    routeFile: "app/api/voice/twilio/intelligence/route.ts",
    scheme: "query-token",
    verificationHeaders: ["token"],
    secretEnv: ["RELAY_SHARED_SECRET"],
    consoleField: "Twilio Console → Conversational Intelligence → Service → webhook URL (append ?token=<RELAY_SHARED_SECRET>)",
    failureVisibility: null,
    notes: "404-silent on a missing/wrong token by design.",
  },
  {
    provider: "twilio",
    eventKind: "sms-delivery-status",
    path: "/api/webhooks/twilio-sms-status",
    routeFile: "app/api/webhooks/twilio-sms-status/route.ts",
    scheme: "shared-secret",
    verificationHeaders: ["x-webhook-secret"],
    secretEnv: ["TWILIO_STATUS_WEBHOOK_SECRET"],
    consoleField: "Twilio Console → Messaging Service / message StatusCallback URL (append ?secret=…)",
    failureVisibility: "delivery statuses land on the message ledger this route writes",
  },
  // Wave 159 · round QZ · lane TW — Twilio CONNECT (an agent's, a team's or a brokerage's own Twilio account). Twilio calls the
  // Connect App's Deauthorize Callback URL server-to-server (GET or POST, AccountSid + ConnectAppSid) when a person removes the
  // app; the request is signed X-Twilio-Signature with the PLATFORM token (the platform owns the Connect App). Unsigned, wrongly
  // signed, or naming another Connect App → 403, nothing changes.
  {
    provider: "twilio",
    eventKind: "connect-deauthorize",
    path: "/api/webhooks/twilio-connect-deauthorize",
    routeFile: "app/api/webhooks/twilio-connect-deauthorize/route.ts",
    scheme: "twilio-url-hmac-sha1",
    verificationHeaders: ["x-twilio-signature"],
    secretEnv: ["TWILIO_AUTH_TOKEN", "TWILIO_CONNECT_APP_SID"],
    implementedIn: ["lib/voice/twilio-voice.ts", "lib/voice/twilio-tenancy.ts"],
    consoleField: "Twilio Console → Account → Connect apps → the platform's Connect App → Deauthorize Callback URL",
    failureVisibility: "the connection row turns is_active=false with config.revoked_at; the Telephone card shows Disconnected; a refused write answers 500 so Twilio retries",
  },

  // ── Email engagement / suppression ─────────────────────────────────────────
  {
    provider: "sendgrid",
    eventKind: "engagement-events",
    path: "/api/webhooks/sendgrid-events",
    routeFile: "app/api/webhooks/sendgrid-events/route.ts",
    scheme: "shared-secret",
    verificationHeaders: ["x-webhook-secret"],
    secretEnv: ["SENDGRID_WEBHOOK_SECRET"],
    consoleField: "SendGrid → Settings → Mail Settings → Event Webhook URL (append ?secret=…)",
    failureVisibility: "suppression SYNC sweep in getSendgridPosture catches events missed while the webhook was down",
  },
  {
    provider: "multi-esp",
    eventKind: "inbound-email-user",
    path: "/api/webhooks/inbound-mail",
    routeFile: "app/api/webhooks/inbound-mail/route.ts",
    scheme: "multi-provider",
    verificationHeaders: [],
    secretEnv: [],
    implementedIn: ["lib/inbound-mail/providers.ts"],
    consoleField: "Postmark/SendGrid/Mailgun/Resend inbound parse URL; Gmail/Outlook push subscriptions (per-user OAuth)",
    failureVisibility: null,
    notes: "Per-user provider resolution (user → team → brokerage cascade); verification is per-provider inside lib/inbound-mail/providers.ts.",
  },
  {
    provider: "multi-esp",
    eventKind: "inbound-suppression-feed",
    path: "/api/webhooks/inbound-suppression",
    routeFile: "app/api/webhooks/inbound-suppression/route.ts",
    scheme: "shared-secret",
    verificationHeaders: ["x-webhook-secret"],
    secretEnv: ["INBOUND_SUPPRESSION_WEBHOOK_SECRET"],
    consoleField: "External suppression feed target URL",
    failureVisibility: "suppression writes are error-checked; tenant resolved by resolveUnambiguousTenant",
  },

  // ── E-sign / transaction docs (ingress-continuity dead-letter class) ───────
  {
    provider: "docusign",
    eventKind: "esign-events",
    path: "/api/webhooks/docusign",
    routeFile: "app/api/webhooks/docusign/route.ts",
    scheme: "hmac-sha256",
    verificationHeaders: ["x-docusign-signature-1"],
    secretEnv: ["DOCUSIGN_WEBHOOK_SECRET"],
    consoleField: "DocuSign Connect configuration URL",
    failureVisibility: "unmatched envelopes park via lib/kernel/ingress-continuity.ts and replay daily",
  },
  {
    provider: "dotloop",
    eventKind: "esign-events",
    path: "/api/webhooks/dotloop",
    routeFile: "app/api/webhooks/dotloop/route.ts",
    scheme: "hmac-sha256",
    verificationHeaders: ["x-dotloop-signature"],
    secretEnv: ["DOTLOOP_WEBHOOK_SECRET"],
    consoleField: "Dotloop webhook subscription URL",
    failureVisibility: "unmatched envelopes park via lib/kernel/ingress-continuity.ts and replay daily",
  },
  {
    provider: "skyslope",
    eventKind: "esign-events",
    path: "/api/webhooks/skyslope",
    routeFile: "app/api/webhooks/skyslope/route.ts",
    scheme: "hmac-sha256",
    verificationHeaders: ["x-skyslope-signature"],
    secretEnv: ["SKYSLOPE_WEBHOOK_SECRET"],
    consoleField: "SkySlope webhook subscription URL",
    failureVisibility: "unmatched envelopes park via lib/kernel/ingress-continuity.ts and replay daily",
  },
  {
    provider: "authentisign",
    eventKind: "esign-events",
    path: "/api/webhooks/authentisign",
    routeFile: "app/api/webhooks/authentisign/route.ts",
    scheme: "hmac-sha256",
    verificationHeaders: ["x-authentisign-signature"],
    secretEnv: ["AUTHENTISIGN_WEBHOOK_SECRET"],
    consoleField: "Authentisign webhook subscription URL",
    failureVisibility: "unmatched envelopes park via lib/kernel/ingress-continuity.ts and replay daily",
  },

  // ── Social DM (non-Meta) ───────────────────────────────────────────────────
  {
    provider: "linkedin",
    eventKind: "member-dm",
    path: "/api/webhooks/linkedin",
    routeFile: "app/api/webhooks/linkedin/route.ts",
    scheme: "hmac-sha256",
    verificationHeaders: ["x-li-signature"],
    secretEnv: ["LINKEDIN_WEBHOOK_VERIFY_TOKEN", "LINKEDIN_CLIENT_SECRET"],
    protocolVersion: "LinkedIn webhook validation (learn.microsoft.com/linkedin/shared/api-guide/webhook-validation, read 2026-09-03): challengeResponse = hex(HMACSHA256(challengeCode, clientSecret)); X-LI-Signature = hex(HMACSHA256(\"hmacsha256=\" + rawBody, clientSecret))",
    consoleField: "LinkedIn Developer Portal → app webhook URL",
    failureVisibility: null,
    // §1.1 (2026-09-08, lane BD): safeHexEqual moved out of the route onto the shared
    // verifier at lib/meta/verify-signature.ts (constant-time hex compare, no Meta-specific
    // policy) — declared here so the scheme-construct reachability check below still finds
    // timingSafeEqual( on the file it now actually lives in, instead of accusing a route
    // that verifies correctly of losing its verification.
    implementedIn: ["lib/meta/verify-signature.ts"],
    notes: "GAP CLOSED 2026-09-03: GET returns {challengeCode, challengeResponse} and POST verifies X-LI-Signature over the raw body with LINKEDIN_CLIENT_SECRET (503 unset, 401 mismatch).",
  },
  {
    provider: "twitter",
    eventKind: "account-activity-dm",
    path: "/api/webhooks/twitter",
    routeFile: "app/api/webhooks/twitter/route.ts",
    scheme: "hmac-sha256",
    verificationHeaders: ["x-twitter-webhooks-signature"],
    secretEnv: ["TWITTER_CONSUMER_SECRET"],
    consoleField: "X (Twitter) Developer Portal → Account Activity API webhook URL",
    failureVisibility: null,
  },

  // ── Billing / vendor marketplace ───────────────────────────────────────────
  {
    // THE PLATFORM's own subscription ledger — the most load-bearing webhook
    // in the OS, and uncontracted until lane 88E (the contract covered only
    // /api/webhooks/** plus four named Twilio routes, so the connectors page
    // staff read when re-pointing Stripe never showed it).
    provider: "stripe",
    eventKind: "platform-billing-events",
    path: "/api/billing/webhook",
    routeFile: "app/api/billing/webhook/route.ts",
    scheme: "stripe-signature",
    verificationHeaders: ["stripe-signature"],
    secretEnv: [],
    implementedIn: ["lib/billing/stripe-webhook-secrets.ts"],
    protocolVersion: "Stripe webhook signature v1 (t=…,v1=… HMAC-SHA256)",
    consoleField: "Stripe Dashboard → Developers → Webhooks → endpoint URL (tenant_billing endpoint — the PLATFORM account)",
    failureVisibility: "Stripe dashboard retries + the stripe-drift cron cross-checks",
    notes:
      "Per-endpoint signing secret resolved by verifyStripeWebhook({ endpoint: 'tenant_billing' }). Platform-signed events only: " +
      "a delivery signed by a TENANT's own Stripe account answers 200 applied:false (never attributed to the platform's books). " +
      "no_candidates → 500, unreadable → 503 (Stripe retries), unverified → 400.",
  },
  {
    provider: "stripe",
    eventKind: "vendor-marketplace-events",
    path: "/api/webhooks/stripe/vendor",
    routeFile: "app/api/webhooks/stripe/vendor/route.ts",
    scheme: "stripe-signature",
    verificationHeaders: ["stripe-signature"],
    secretEnv: [],
    implementedIn: ["lib/billing/stripe-webhook-secrets.ts"],
    protocolVersion: "Stripe webhook signature v1 (t=…,v1=… HMAC-SHA256)",
    consoleField: "Stripe Dashboard → Developers → Webhooks → endpoint URL (vendor_marketplace endpoint)",
    failureVisibility: "Stripe dashboard retries + the stripe-drift cron cross-checks",
    notes:
      "Per-endpoint signing secret resolved by verifyStripeWebhook, not a single env var. " +
      "Event kinds handled (researched 2026-08-27 against stripe@20.4.1 / apiVersion 2026-02-25.clover): " +
      "subscription lifecycle — customer.subscription.created/updated/deleted, invoice.payment_succeeded/payment_failed " +
      "(platform-signed ONLY: the vendor pays the PLATFORM); payout completion — transfer.created/transfer.reversed " +
      "(the Transfer initiateVendorPayout creates on the BROKERAGE's account; tenant-signed deliveries are scoped to the " +
      "signing tenant's own vendor_payouts rows) and payout.paid/payout.failed (po_… ids on vendor_payouts.stripe_payout_id). " +
      "There is NO transfer.paid/transfer.failed in current Stripe API versions — completion IS transfer.created, " +
      "failure IS transfer.reversed. Proof: test:vendor-payout-completion. " +
      "REGISTRATION (lane 81E): the endpoint's enabled_events are derived in lib/vendors/vendor-webhook-events.ts " +
      "(payout map ∪ subscription lane, incl. checkout.session.completed) and written through the Stripe SDK from the " +
      "superadmin connectors page (launch checklist drift item stripe_vendor_webhook_events; proof test:stripe-webhook-events).",
  },

  // ── Showings (lane 88E: uncontracted before — it lives outside /api/webhooks) ─
  {
    provider: "showingtime",
    eventKind: "showing-appointment-events",
    path: "/api/showings/showingtime-webhook",
    routeFile: "app/api/showings/showingtime-webhook/route.ts",
    scheme: "hmac-sha256",
    verificationHeaders: ["x-showingtime-signature"],
    secretEnv: ["SHOWINGTIME_WEBHOOK_SECRET"],
    consoleField: "ShowingTime partner console → webhook URL (HMAC secret = SHOWINGTIME_WEBHOOK_SECRET)",
    failureVisibility: null,
    notes: "Unset secret → 503 (fail closed); bad signature → 401.",
  },

  // ── Ops / content providers ────────────────────────────────────────────────
  {
    provider: "anthropic",
    eventKind: "agent-callbacks",
    path: "/api/webhooks/anthropic-agent",
    routeFile: "app/api/webhooks/anthropic-agent/route.ts",
    scheme: "hmac-sha256",
    verificationHeaders: ["x-anthropic-signature", "anthropic-webhook-signature"],
    secretEnv: ["ANTHROPIC_WEBHOOK_SIGNING_KEY"],
    consoleField: "Agent callback URL supplied when the async agent job is created",
    failureVisibility: null,
  },
  {
    provider: "d_id",
    eventKind: "video-render-events",
    path: "/api/webhooks/did",
    routeFile: "app/api/webhooks/did/route.ts",
    scheme: "shared-secret",
    verificationHeaders: ["x-webhook-secret"],
    secretEnv: ["DID_WEBHOOK_SECRET"],
    consoleField: "D-ID webhook URL passed on talk/clip creation (append ?secret=…)",
    failureVisibility: "render stalls surface on the video queue terminal states",
  },
  {
    provider: "lob",
    eventKind: "direct-mail-events",
    path: "/api/webhooks/lob-events",
    routeFile: "app/api/webhooks/lob-events/route.ts",
    scheme: "shared-secret",
    verificationHeaders: ["x-webhook-secret"],
    secretEnv: ["LOB_WEBHOOK_SECRET"],
    consoleField: "Lob Dashboard → Webhooks → URL (append ?secret=…)",
    failureVisibility: null,
  },
  {
    provider: "zoom",
    // Wave 148 (lane 148H — C22): the SAME route also receives the participant join/leave + meeting.ended events that VERIFY
    // event attendance (lib/open-house/event-attendance.ts) — one Zoom route, one secret, one row.
    eventKind: "recording-and-participant-events",
    path: "/api/webhooks/zoom",
    routeFile: "app/api/webhooks/zoom/route.ts",
    scheme: "zoom-hmac-sha256",
    verificationHeaders: ["x-zm-signature", "x-zm-request-timestamp"],
    secretEnv: ["ZOOM_WEBHOOK_SECRET_TOKEN"],
    implementedIn: ["lib/connections/zoom.ts"],
    consoleField: "Zoom App Marketplace → app → Event Subscriptions URL",
    failureVisibility: null,
  },
  // TOMBSTONE (wave 87, lane 87A — owner: "zapier zaps are only allowed out from this
  // platform, never to the platform."): the inbound "zapier" / "automation-events" row
  // and its route app/api/webhooks/zapier/route.ts (POST: HMAC over ZAPIER_WEBHOOK_SECRET
  // + lane 86F's x-zapier-api-key → global_settings.zapier_api_key tenant lookup →
  // recordLifecycleEvent) are DELETED. There is no inbound Zapier door any more. The
  // capability survives OUTBOUND only: a Zap's Catch Hook URL is a tenant outbound
  // webhook subscription, delivered by lib/platform/tenant-webhooks.ts
  // drainTenantWebhookDeliveries → postSignedWebhook. Ingress doors that a Zap could
  // still be aimed at refuse it: lib/integrations/zapier-direction.ts isZapierInbound.
  // ── Exa Search Monitors (wave 151, lane 151D — monitored deltas for the early-opportunity plays) ──
  {
    provider: "exa",
    eventKind: "search-monitor-run-completed",
    path: "/api/webhooks/exa",
    routeFile: "app/api/webhooks/exa/route.ts",
    scheme: "hmac-sha256",
    verificationHeaders: ["exa-signature"],
    secretEnv: ["EXA_WEBHOOK_SECRET"],
    implementedIn: ["lib/providers/exa/monitors.ts"],
    protocolVersion: "Exa webhook signature (docs.exa.ai, read 2026-11-09): Exa-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 over `${t}.${rawBody}`>; ONE secret per monitor, returned once by POST /monitors and sealed per registry row (provider_monitors.webhook_secret_ciphertext, lib/security/secret-crypto.ts); EXA_WEBHOOK_SECRET is the fallback for a dashboard-created monitor; 5-minute replay window",
    consoleField: "Not console-pasted — the webhook.url lib/providers/exa/monitors.ts registerExaMonitor passes to POST /monitors (dashboard.exa.ai lists the monitor)",
    failureVisibility: "provider_monitors.last_delivery_at stops advancing; Exa sets a monitor `disabled` after 10 consecutive authentication failures",
    notes: "Tenant and territory come from the provider_monitors row the delivery's monitor id names — never from the payload (its metadata is echo, not authority). Unregistered monitor → 202 no-op; replay (same event id, 7 days) → 200 replayed (emitKernelEvent dedupe key) with the C35 idempotency key on every raw row as the longer guard; the run's results walk the registered play (lib/acquisition-plays/runner.ts) into THE ONE RawData producer. Unset secret → 503; bad / stale signature → 401. Proof: test:early-opportunity-plays.",
  },
  {
    provider: "ce_provider",
    eventKind: "course-completions",
    path: "/api/webhooks/ce-provider",
    routeFile: "app/api/webhooks/ce-provider/route.ts",
    scheme: "hmac-sha256",
    verificationHeaders: ["x-ce-signature"],
    secretEnv: ["CE_PROVIDER_WEBHOOK_SECRET"],
    implementedIn: ["lib/education/ce-provider.ts"],
    consoleField: "Accredited CE provider's completion callback URL",
    failureVisibility: null,
  },
]
