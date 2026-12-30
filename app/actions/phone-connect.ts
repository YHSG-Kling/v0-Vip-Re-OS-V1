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
// TOMBSTONE (wave 160 LV-COMMS P2.5): the inline BROKERAGE_ROLES scope list (it left broker_admin at agent scope) — the level
// is the ONE mapping, lib/connections/field-spec.ts connectionScopeForUserType; who works a line is the lead desk plus agents.

interface Member { userId: string; brokerageId: string; userType: string; level: "brokerage" | "team" | "agent" }
type Scope = "agent" | "team" | "brokerage"

async function requireMember(): Promise<{ ok: true; member: Member } | { ok: false; error: string }> {
  const ctx = await getAgentContext().catch(() => null)
  if (!ctx?.isAuthenticated) return { ok: false, error: "Unauthenticated" }
  if (!ctx.brokerageId) return { ok: false, error: "No brokerage" }
  if (ctx.isImpersonating) return { ok: false, error: "Phone accounts cannot be changed while viewing as someone else. Nothing was changed." }
  const { data: u, error } = await createServiceClient().from("users").select("id, brokerage_id, user_type, status, deleted_at").eq("id", ctx.userId).maybeSingle()
  if (error) return { ok: false, error: `Your seat could not be checked (${error.message}). Nothing was changed.` }
  const { holdsWorkingSeatStatus } = await import("@/lib/kernel/seat-usage")
  const { LEAD_DESK_USER_TYPES } = await import("@/lib/auth/lead-visibility")
  const type = String(u?.user_type ?? "")
  if (!u || u.brokerage_id !== ctx.brokerageId || !holdsWorkingSeatStatus(u) || (type !== "agent" && !LEAD_DESK_USER_TYPES.has(type))) {
    return { ok: false, error: "This seat does not work a phone line. Nothing was changed." }
  }
  const { connectionScopeForUserType } = await import("@/lib/connections/field-spec")
  const scope = connectionScopeForUserType(type)?.scope
  return { ok: true, member: { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: type, level: scope === "brokerage" || scope === "team" ? scope : "agent" } }
}

export async function connectPhoneAction(params: {
  platform?: PhonePlatform
  accountSid: string
  authToken: string
  fromNumber: string
  /** A team lead saving the TEAM's account names the team it leads. */
  teamId?: string | null
}): Promise<{ ok: true; scope: Scope } | { ok: false; error: string }> {
  const platform = params.platform ?? "twilio"
  if (platform === "twilio") return { ok: false, error: TWILIO_CONNECTS_IN_ONE_PLACE }
  if (!CONNECTABLE_PHONE_PLATFORMS.includes(platform)) return { ok: false, error: "Unsupported phone provider" }
  if (!params.accountSid?.trim() || !params.authToken?.trim() || !params.fromNumber?.trim()) {
    return { ok: false, error: "Account SID, auth token, and from-number are all required" }
  }
  const gate = await requireMember()
  if (!gate.ok) return gate
  const { member } = gate
  const teamId = member.level !== "brokerage" && params.teamId ? String(params.teamId) : null
  if (teamId) {
    const { authorizeTelephoneOwner } = await import("@/lib/auth/authorize-for-user")
    const allowed = await authorizeTelephoneOwner(createServiceClient(), member, { type: "team", id: teamId })
    if (!allowed.ok) return allowed
  }
  const scope: Scope = member.level === "brokerage" ? "brokerage" : teamId ? "team" : "agent"
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: member.brokerageId, action: "platform.phone_connection.connect", actor: { type: "user", userId: member.userId }, subject: { type: "phone_connection", ref: platform }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { platform, scope } }, async (): Promise<{ ok: true; scope: Scope } | { ok: false; error: string }> => {
  const svc = createServiceClient()

  // Unified ownership scope (m102): agent line → agent owner, broker line → brokerage owner, a team's → the team.
  const owner = teamId ? { ownerType: "team" as const, ownerId: teamId } : writeScopeFor({
    agentUserId: scope === "agent" ? member.userId : null,
    brokerageId: member.brokerageId,
    isBrokerageManager: scope === "brokerage",
  })

  const row = {
    brokerage_id: member.brokerageId,
    agent_user_id: scope === "agent" ? member.userId : null,
    owner_type: owner?.ownerType ?? null,
    owner_id: owner?.ownerId ?? null,
    platform,
    scope,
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
  const ownerType = owner?.ownerType ?? scope
  const ownerId = owner?.ownerId ?? (scope === "brokerage" ? member.brokerageId : member.userId)
  const { data: existing, error: readError } = await svc
    .from("platform_credentials")
    .select("id, config")
    .eq("owner_type", ownerType).eq("owner_id", ownerId).eq("platform", platform)
    .maybeSingle()
  if (readError) return { ok: false, error: `${readError.message} — nothing was saved` }
  // Saving again never undoes a supervisor's revoke, and the tenant's approval policy holds a new seat account (P1-5, 3b).
  if (scope !== "brokerage") {
    const { seatConnectionApproval } = await import("@/lib/voice/twilio-tenancy")
    Object.assign(row.config, await seatConnectionApproval(svc, member.brokerageId, existing?.config, true, { type: ownerType, id: ownerId }))
  }
  const { error } = existing
    ? await svc.from("platform_credentials").update(row).eq("id", existing.id)
    : await svc.from("platform_credentials").insert(row)
  if (error) return { ok: false, error: error.message }

  revalidatePath("/settings/phone")
  return { ok: true, scope }
  }).then((r) => ("ok" in r ? r : { ok: false as const, error: r.error ?? "Not run" }))
}

export async function disconnectPhoneAction(platform: PhonePlatform = "twilio"): Promise<{ ok: true } | { ok: false; error: string }> {
  const gate = await requireMember()
  if (!gate.ok) return gate
  const { member } = gate
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: member.brokerageId, action: "platform.phone_connection.disconnect", actor: { type: "user", userId: member.userId }, subject: { type: "phone_connection", ref: platform }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { platform, scope: member.level === "brokerage" ? "brokerage" : "agent" } }, async (): Promise<{ ok: true } | { ok: false; error: string }> => {
  const svc = createServiceClient()
  let q = svc.from("platform_credentials").update({ is_active: false }).eq("brokerage_id", member.brokerageId).eq("platform", platform)
  q = member.level !== "brokerage" ? q.eq("agent_user_id", member.userId) : q.is("agent_user_id", null).or("owner_type.is.null,owner_type.eq.brokerage")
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
  q = member.level !== "brokerage" ? q.eq("agent_user_id", member.userId) : q.is("agent_user_id", null).or("owner_type.is.null,owner_type.eq.brokerage")
  const { data, error } = await q
  if (error) return { ok: false, error: error.message }
  const connected = (data ?? []).map((r: any) => ({ platform: r.platform, fromNumber: (r.config?.from_number as string) ?? null }))
  return { ok: true, scope: member.level === "brokerage" ? "brokerage" : "agent", connected }
}
