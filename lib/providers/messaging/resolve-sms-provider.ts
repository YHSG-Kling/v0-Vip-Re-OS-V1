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
 *   6. the tenant's own line through THE sender decision (resolveTelephoneSender)
 *   7. Environment fallback (TWILIO_* env vars) — the PLATFORM's OWN sends only.
 *
 * A TENANT's text never leaves from the platform's number (lane TR, Dec 23 — directive §2: a text goes out on the sending
 * business's own number and registration, never another account's). A send that names a brokerage, a seat or a team is the
 * tenant's: when the tenant tier refuses (no line, no account, an account the brokerage does not share with its members),
 * the refusal is THROWN by name — it used to fall through to TWILIO_PHONE_NUMBER here, with no registration check. A
 * platform-owned connection is likewise never handed to a tenant's text. The env number serves only (a) a send that names
 * no tenant at all, and (b) a send whose systemSource is one of PLATFORM_SMS_SOURCES below (each entry names its caller).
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
  /** The send's systemSource, set by server code. Only a source in PLATFORM_SMS_SOURCES makes it the PLATFORM's own send. */
  systemSource?: string | null
}

/**
 * THE PLATFORM's OWN TEXTS that must name a brokerage anyway (dispatchSms requires a delivery key) — the only sends that name
 * one and still leave from the platform's number and registration. A CLOSED list: each entry names the one caller that sets
 * it, and a source is set by server code, never taken from a request.
 */
const PLATFORM_SMS_SOURCES: ReadonlySet<string> = new Set([
  // lib/platform/prospect-agent-tools.ts send_signup_link — the platform's AI sales rep texts a PROSPECT (not a tenant's
  // contact) the signup link; the brokerage it names is the platform sales rep's delivery key (lib/platform/sales-rep.ts).
  "platform_prospect_signup_link",
])

/** A tenant's text that will not be sent — by name (`reason`), never re-sent from the platform's number. */
function tenantSendRefused(reason: string, message: string): Error {
  return Object.assign(new Error(`${message} A tenant's text never leaves from the platform's number.`), { name: "TenantSmsSenderRefused", reason })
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
  // WHOSE send this is (lane TR): the platform's own (a listed platform source, or no tenant named at all) or a tenant's.
  const platformSend = !!ctx.systemSource && PLATFORM_SMS_SOURCES.has(ctx.systemSource)
  const tenantScoped = !platformSend && !!(ctx.brokerageId || ctx.userId || ctx.teamId)
  const t = platformSend ? { userId: null, teamId: null, brokerageId: null } : ctx

  const userPick      = t.userId      ? await readOverride("user", t.userId)            : null
  const teamPick      = t.teamId      ? await readOverride("team", t.teamId)            : null
  const brokeragePick = t.brokerageId ? await readOverride("brokerage", t.brokerageId)  : null
  const preferredProvider = userPick ?? teamPick ?? brokeragePick ?? null

  const scopeCtx = {
    agentUserId: t.userId ?? null,
    teamId:      t.teamId ?? null,
    brokerageId: t.brokerageId ?? null,
  }
  const ownerScopeToResolved = (ownerType: string): ResolvedSMSProvider["resolvedScope"] =>
    ownerType === "agent" ? "user" : ownerType === "team" ? "team" : "brokerage"

  // Try the selected provider first; otherwise probe each supported SMS provider in order.
  const providersToTry = preferredProvider ? [preferredProvider] : SUPPORTED_SMS_PLATFORMS
  for (const provider of providersToTry) {
    const conn = await resolveScopedConnection(provider, scopeCtx)
    // The platform's own account is not a tenant's: a tenant's text never rides it (lane TR).
    if (conn && tenantScoped && conn.ownerType === "platform") continue
    // LV-COMMS P1-1: a STORED Telnyx / Bandwidth / legacy Twilio account carries no carrier-checked texting registration (a
    // flag in its config is typed text), so it never sends a tenant's text. A SELECTED one refuses by name; otherwise the
    // tenant's own telephone ladder below decides.
    if (conn && tenantScoped) {
      if (preferredProvider) throw tenantSendRefused("not_registered", `The selected ${provider} account has no verified business texting registration, so no text was sent.`)
      continue
    }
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

  if (preferredProvider && !tenantScoped) {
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
  // EVERY refusal is THROWN by name — never quietly re-sent from the env number below
  // (lane TR: "no line" and "no account" used to fall through to it, so a tenant with
  // no line, or a member of a brokerage that does not share its connected account,
  // texted from the platform's number under the platform's registration).
  if (tenantScoped && !ctx.brokerageId) {
    throw tenantSendRefused("no_tenant", "This text names a seat or a team but no brokerage, so there is no line to send it from. Nothing was sent.")
  }
  if (tenantScoped && ctx.brokerageId) {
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
    throw tenantSendRefused(sent.reason, sent.message)
  }

  // Environment fallback — Twilio only — THE PLATFORM's OWN SENDS (no tenant named, or a PLATFORM_SMS_SOURCES send).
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

