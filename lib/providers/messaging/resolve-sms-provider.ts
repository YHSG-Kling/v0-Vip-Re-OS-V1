/**
 * SMS provider resolution — picks the calling user/team/brokerage's configured
 * SMS provider (Twilio / Telnyx / Bandwidth) and loads its credentials.
 *
 * Resolution cascade (highest precedence first — each agent's own settings
 * win because email/SMS/phone are what the USER uses):
 *   1. provider_overrides (scope='user', provider_type='sms', enabled=true)
 *   2. provider_overrides (scope='team',     ...)
 *   3. provider_overrides (scope='brokerage',...)
 *   4. platform_credentials  (most recent active row for the user)
 *   5. platform_credentials  (most recent active row for the brokerage)
 *   6. Environment fallback (TWILIO_* env vars) — dev only.
 *
 * Throws when no provider is configured — callers must surface to admin.
 */

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveScopedConnection } from "@/lib/connections/resolve-scoped"
import { secretFromConfig } from "@/lib/connections/credential-secret"
import {
  isSupportedSMSProvider,
  type SupportedSMSProvider,
  type SMSProviderCredentials,
} from "./sms-adapters"

const SUPPORTED_SMS_PLATFORMS = ["twilio", "telnyx", "bandwidth"]

export interface ResolvedSMSProvider {
  providerName: SupportedSMSProvider
  credentials:  SMSProviderCredentials
  /** True when we fell through to TWILIO_* env vars rather than per-actor credentials. */
  isEnvFallback: boolean
  credentialId:  string | null
  /** Which scope the resolution landed on (helps debugging). */
  resolvedScope: "user" | "team" | "brokerage" | "platform_managed" | "env"
}

export interface ResolveSMSContext {
  brokerageId?: string | null
  userId?:      string | null
  teamId?:      string | null
}

async function readOverride(
  scope: "user" | "team" | "brokerage",
  scopeId: string,
): Promise<string | null> {
  const svc = createServiceClient()
  const { data } = await svc
    .from("provider_overrides")
    .select("provider_key")
    .eq("provider_type", "sms")
    .eq("scope_type", scope)
    .eq("scope_id", scopeId)
    .eq("enabled", true)
    .maybeSingle()
  const k = data?.provider_key as string | undefined
  return (k && isSupportedSMSProvider(k)) ? k : null
}

/** Map a unified ScopedConnection onto the SMS adapter credential shape. */
function toSMSCredentials(conn: {
  apiKey: string | null; accessToken: string | null; refreshToken: string | null
  accountId: string | null; config: Record<string, unknown>
}): SMSProviderCredentials {
  const cfg = conn.config ?? {}
  return {
    apiKey:     conn.apiKey ?? conn.accessToken ?? "",
    // ONE READING of the config blob's secret half — lib/connections/credential-secret.ts.
    // This line used to carry its own two-key ladder (auth_token → api_password), the
    // cron carried a different two-key ladder (auth_token → api_secret), and
    // connection-manager carried none and read `null`. Three spellings of one idea is
    // the defect CLAUDE.md §6 names; merged onto the shared reading, with the
    // refreshToken fallback preserved because platform_credentials genuinely stores
    // some carriers' secret there.
    apiSecret:  secretFromConfig(cfg) ?? conn.refreshToken ?? undefined,
    fromNumber: (cfg.from_number as string | undefined) ?? conn.accountId ?? undefined,
    config:     cfg,
  }
}

export async function resolveSMSProviderForActor(
  ctx: ResolveSMSContext,
): Promise<ResolvedSMSProvider> {
  // Provider SELECTION (provider_overrides), most-specific scope first. The actual CREDENTIAL
  // read goes through the unified ownership cascade (resolveScopedConnection: agent → team →
  // brokerage → platform, with the legacy connection-manager fallback) so per-tier scoping is
  // resolved in ONE place — this also closes the old gap where a team override had no
  // team-scoped credential read and silently fell back to brokerage.
  const userPick      = ctx.userId      ? await readOverride("user", ctx.userId)            : null
  const teamPick      = ctx.teamId      ? await readOverride("team", ctx.teamId)            : null
  const brokeragePick = ctx.brokerageId ? await readOverride("brokerage", ctx.brokerageId)  : null
  const preferredProvider = userPick ?? teamPick ?? brokeragePick ?? null

  const scopeCtx = {
    agentUserId: ctx.userId ?? null,
    teamId:      ctx.teamId ?? null,
    brokerageId: ctx.brokerageId ?? null,
  }
  const ownerScopeToResolved = (ownerType: string): ResolvedSMSProvider["resolvedScope"] =>
    ownerType === "agent" ? "user" : ownerType === "team" ? "team" : "brokerage"

  // Try the selected provider first; otherwise probe each supported SMS provider in order.
  const providersToTry = preferredProvider ? [preferredProvider] : SUPPORTED_SMS_PLATFORMS
  for (const provider of providersToTry) {
    const conn = await resolveScopedConnection(provider, scopeCtx)
    if (conn && isSupportedSMSProvider(conn.provider)) {
      return {
        providerName:  conn.provider as SupportedSMSProvider,
        credentials:   toSMSCredentials(conn),
        credentialId:  conn.credentialId,
        isEnvFallback: false,
        resolvedScope: ownerScopeToResolved(conn.ownerType),
      }
    }
  }

  if (preferredProvider) {
    throw new Error(
      `Selected '${preferredProvider}' as SMS provider but no active credentials are configured. Add credentials in Settings → Integrations.`
    )
  }

  // PLATFORM-MANAGED tier (the phone-system commercial model, lib/voice/
  // twilio-tenancy.ts): before falling to the shared env number, send from the
  // tenant's OWN line through THE sender rule (resolveTelephoneSender — wave 159,
  // lane TW): the sender's own connected Twilio account → its team's → the
  // brokerage account (BYO → subaccount → master), with the agent's line → the
  // agent's team line → the agent's office line → the brokerage main line. Another
  // seat's account or line is never borrowed (the old `list.find(agent) ?? shared`
  // is folded into that rule), an inactive seat gets nothing, and NO TEXT LEAVES
  // before the governing business-texting registration is APPROVED (owner, Dec 22).
  // A refusal for a reason the platform's own number cannot cure is THROWN — never
  // quietly re-sent from the env number below.
  if (ctx.brokerageId) {
    const svc = createServiceClient()
    const { resolveTelephoneSender } = await import("@/lib/voice/twilio-tenancy")
    const sent = await resolveTelephoneSender(svc, {
      brokerageId: ctx.brokerageId,
      sender: ctx.userId ? { kind: "agent", userId: ctx.userId } : ctx.teamId ? { kind: "team", teamId: ctx.teamId } : { kind: "brokerage" },
      purpose: "sms",
    })
    if (sent.ok) {
      return {
        providerName: "twilio",
        credentials: { apiKey: sent.creds.accountSid, apiSecret: sent.creds.authToken, fromNumber: sent.fromNumber },
        isEnvFallback: false,
        credentialId: sent.connectionId,
        resolvedScope: sent.rung === "own_connection" ? (ctx.userId ? "user" : "team") : sent.rung === "team_connection" ? "team" : "platform_managed",
      }
    }
    if (sent.reason !== "no_number" && sent.reason !== "no_account") throw new Error(sent.message)
  }

  // Environment fallback — Twilio only
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER) {
    return {
      providerName: "twilio",
      credentials: {
        apiKey:     process.env.TWILIO_ACCOUNT_SID,
        apiSecret:  process.env.TWILIO_AUTH_TOKEN,
        fromNumber: process.env.TWILIO_PHONE_NUMBER,
      },
      isEnvFallback: true,
      credentialId:  null,
      resolvedScope: "env",
    }
  }

  throw new Error("No SMS provider is configured. Add credentials in Settings → Integrations.")
}

// ─── `resolveSMSProviderForBrokerage` — DELETED (wave 8) ─────────────────────
// SURVIVOR: resolveSMSProviderForActor, immediately above (this same file).
//
// It was a pure delegation wrapper — its entire body was
// `return resolveSMSProviderForActor({ brokerageId: brokerageId ?? null })` —
// introduced as a "backwards-compat wrapper for callers that don't yet have
// userId context". There were no such callers anywhere in the tree, and there
// is nothing for a caller to gain by going through it: ResolveSMSContext's
// fields are ALL optional, so `resolveSMSProviderForActor({ brokerageId })` is
// the same call with the same cascade, one less indirection, and the option of
// adding userId/teamId later without changing function.
//
// NOTHING TO MERGE, verified rather than assumed: the wrapper narrowed the
// context and added no branch, no fallback and no error handling of its own —
// the brokerage tier, the platform-managed tenant-number tier and the env
// fallback all live in the survivor and are reached identically either way.

