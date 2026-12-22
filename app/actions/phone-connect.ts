"use server"

// Per-agent (all-tier) PHONE/SMS connect for Twilio/Telnyx/Bandwidth. Writes
// platform_credentials in the EXACT shape lib/providers/messaging/resolve-sms-provider.ts
// reads (api_key = Account SID, config.auth_token, config.from_number), scoped by
// agent_user_id for agents (their own line) or brokerage_id for broker/admin. A solo agent
// inside a brokerage can wire their own number; resolution prefers the user's row.
//
// No stub — what this writes is what dispatch (sendSMS/placeCall) actually uses.

import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import { getAgentContext } from "@/lib/identity"
import { writeScopeFor } from "@/lib/connections/scope"
import { encryptSecret } from "@/lib/security/secret-crypto"

export type PhonePlatform = "twilio" | "telnyx" | "bandwidth"
// Every platform a row may already exist for — read for status and offered for DISCONNECT (an older Twilio row stays visible
// and removable; resolve-sms-provider.ts still reads it until it is disconnected).
const PHONE_PLATFORMS: PhonePlatform[] = ["twilio", "telnyx", "bandwidth"]
// TOMBSTONE (wave 159 round QZ, lane VT): connecting TWILIO here is DELETED — it was the second Twilio credential form.
// SURVIVOR: setTwilioByoCredsAction (app/actions/voice-tenancy.ts:109, the "Bring your own Twilio" card at
// app/dashboard/admin/phone-settings/twilio-byo-card.tsx:37), which writes platform_credentials 'twilio_byo' — the row every
// call (in and out), inbound text, number purchase and number binding reads through resolveTenantTwilioCreds
// (lib/voice/twilio-tenancy.ts:90), and the outbound-text tier reads after it. The 'twilio' row this door wrote was read by
// the outbound-text first tier only (resolve-sms-provider.ts:107) — never by a call, though the form said "Calls and texts now
// use this line" — and it skipped the Multi-Location tier rule the survivor enforces. Nothing only this door captured is lost
// to the phone path: the from-number it took is a number in the account, which the survivor's page adds under Advanced.
const CONNECTABLE_PHONE_PLATFORMS: PhonePlatform[] = ["telnyx", "bandwidth"]
/** The refusal a Twilio connect gets here — it names where Twilio connects. Module-private: a "use server" file exports only
 *  async functions (CLAUDE.md §4). */
// Lane TW (owner, Dec 22): an agent or a team now connects its OWN Twilio account through Twilio Connect (the Telephone card,
// TelephoneConnectCard in app/dashboard/admin/phone-settings/twilio-byo-card.tsx → startTelephoneConnectAction); typed credentials stay brokerage-only.
const TWILIO_CONNECTS_IN_ONE_PLACE = "Twilio connects through the Telephone card (Connect your Twilio account) — or, for a brokerage's own credentials, Phone & ISA Voice → Advanced → Bring your own Twilio. Nothing was saved here."
// SCOPE LADDER (kept inline — this array decides WHERE credentials are scoped,
// agent vs brokerage): 'superadmin' removed — dead as users.user_type (0 live
// rows store it).
const BROKERAGE_ROLES = ["admin", "broker", "broker_owner"]

interface Member { userId: string; brokerageId: string; agentScoped: boolean }

async function requireMember(): Promise<{ ok: true; member: Member } | { ok: false; error: string }> {
  const ctx = await getAgentContext().catch(() => null)
  if (!ctx?.isAuthenticated) return { ok: false, error: "Unauthenticated" }
  if (!ctx.brokerageId) return { ok: false, error: "No brokerage" }
  return { ok: true, member: { userId: ctx.userId, brokerageId: ctx.brokerageId, agentScoped: !BROKERAGE_ROLES.includes(ctx.userType) } }
}

export async function connectPhoneAction(params: {
  platform?: PhonePlatform
  accountSid: string
  authToken: string
  fromNumber: string
}): Promise<{ ok: true; scope: "agent" | "brokerage" } | { ok: false; error: string }> {
  const platform = params.platform ?? "twilio"
  if (platform === "twilio") return { ok: false, error: TWILIO_CONNECTS_IN_ONE_PLACE }
  if (!CONNECTABLE_PHONE_PLATFORMS.includes(platform)) return { ok: false, error: "Unsupported phone provider" }
  if (!params.accountSid?.trim() || !params.authToken?.trim() || !params.fromNumber?.trim()) {
    return { ok: false, error: "Account SID, auth token, and from-number are all required" }
  }
  const gate = await requireMember()
  if (!gate.ok) return gate
  const { member } = gate
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: member.brokerageId, action: "platform.phone_connection.connect", actor: { type: "user", userId: member.userId }, subject: { type: "phone_connection", ref: platform }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { platform, scope: member.agentScoped ? "agent" : "brokerage" } }, async (): Promise<{ ok: true; scope: "agent" | "brokerage" } | { ok: false; error: string }> => {
  const svc = createServiceClient()

  // Unified ownership scope (m102): agent line → agent owner, broker line → brokerage owner.
  const owner = writeScopeFor({
    agentUserId: member.agentScoped ? member.userId : null,
    brokerageId: member.brokerageId,
    isBrokerageManager: !member.agentScoped,
  })

  const row = {
    brokerage_id: member.brokerageId,
    agent_user_id: member.agentScoped ? member.userId : null,
    owner_type: owner?.ownerType ?? null,
    owner_id: owner?.ownerId ?? null,
    platform,
    scope: member.agentScoped ? "agent" : "brokerage",
    api_key: encryptSecret(params.accountSid.trim()),
    // WAVE 155 (lane 155S1, P0): the carrier AUTH TOKEN is the pair's SECRET half and was stored in PLAINTEXT beside the
    // sealed Account SID. It is sealed through the same envelope (lib/security/secret-crypto.ts encryptSecret — enc:v1,
    // AES-256-GCM; with no key it REFUSES, never stores plaintext) and read back through the one reader of a config secret,
    // lib/connections/credential-secret.ts secretFromConfig, which opens it with decryptSecret (a legacy plaintext value
    // passes through verbatim, so rows stored before this change keep working). Re-sealing those stored rows is the existing
    // platform-staff job's (app/actions/superadmin/secret-migration.ts resealLegacyPlaintextSecretsAction).
    config: { auth_token: encryptSecret(params.authToken.trim()), from_number: params.fromNumber.trim() },
    is_active: true,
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
  const ownerType = owner?.ownerType ?? (member.agentScoped ? "agent" : "brokerage")
  const ownerId = owner?.ownerId ?? (member.agentScoped ? member.userId : member.brokerageId)
  const { data: existing } = await svc
    .from("platform_credentials")
    .select("id")
    .eq("owner_type", ownerType).eq("owner_id", ownerId).eq("platform", platform)
    .maybeSingle()
  const { error } = existing
    ? await svc.from("platform_credentials").update(row).eq("id", existing.id)
    : await svc.from("platform_credentials").insert(row)
  if (error) return { ok: false, error: error.message }

  revalidatePath("/settings/phone")
  return { ok: true, scope: member.agentScoped ? "agent" : "brokerage" }
  }).then((r) => ("ok" in r ? r : { ok: false as const, error: r.error ?? "Not run" }))
}

export async function disconnectPhoneAction(platform: PhonePlatform = "twilio"): Promise<{ ok: true } | { ok: false; error: string }> {
  const gate = await requireMember()
  if (!gate.ok) return gate
  const { member } = gate
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: member.brokerageId, action: "platform.phone_connection.disconnect", actor: { type: "user", userId: member.userId }, subject: { type: "phone_connection", ref: platform }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { platform, scope: member.agentScoped ? "agent" : "brokerage" } }, async (): Promise<{ ok: true } | { ok: false; error: string }> => {
  const svc = createServiceClient()
  let q = svc.from("platform_credentials").update({ is_active: false }).eq("brokerage_id", member.brokerageId).eq("platform", platform)
  q = member.agentScoped ? q.eq("agent_user_id", member.userId) : q.is("agent_user_id", null)
  const { error } = await q
  if (error) return { ok: false, error: error.message }
  revalidatePath("/settings/phone")
  return { ok: true }
  }).then((r) => ("ok" in r ? r : { ok: false as const, error: r.error ?? "Not run" }))
}

export async function getPhoneStatusAction(): Promise<
  { ok: true; scope: "agent" | "brokerage"; connected: Array<{ platform: string; fromNumber: string | null }> } | { ok: false; error: string }
> {
  const gate = await requireMember()
  if (!gate.ok) return gate
  const { member } = gate
  const svc = createServiceClient()
  let q = svc
    .from("platform_credentials")
    .select("platform, config, is_active, agent_user_id")
    .eq("brokerage_id", member.brokerageId)
    .eq("is_active", true)
    .in("platform", PHONE_PLATFORMS)
  q = member.agentScoped ? q.eq("agent_user_id", member.userId) : q.is("agent_user_id", null)
  const { data, error } = await q
  if (error) return { ok: false, error: error.message }
  const connected = (data ?? []).map((r: any) => ({ platform: r.platform, fromNumber: (r.config?.from_number as string) ?? null }))
  return { ok: true, scope: member.agentScoped ? "agent" : "brokerage", connected }
}
