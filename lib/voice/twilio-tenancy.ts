// lib/voice/twilio-tenancy.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE PHONE-SYSTEM COMMERCIAL MODEL, decided and enforced in ONE place:
// PLATFORM-OWNED telephony with metered resale — tenants never touch a Twilio
// or Vapi signup (that's the product promise: "AI answers your phone", not
// "go register for A2P 10DLC"). Isolation + billing correctness come from
// TWILIO SUBACCOUNTS: the platform master account creates ONE subaccount per
// brokerage, numbers are purchased INSIDE the tenant's subaccount (their
// numbers, their usage, their compliance registration — one parent). BYO
// Twilio credentials remain a TOP-TIER escape hatch for enterprises with an
// existing carrier contract.
//
// Credential resolution order (resolveTenantTwilioCreds):
//   1. BYO       — the tenant's own creds (platform_credentials 'twilio_byo',
//                  multi_location tier only)
//   2. SUBACCOUNT — the tenant's platform-created subaccount
//                  (platform_credentials 'twilio_subaccount')
//   3. MASTER     — the platform env creds (legacy fallback so nothing breaks
//                  for tenants provisioned before subaccounts existed)
// All Twilio egress stays on the connector gateway; creds-gated honestly.

//
// Wave 159 · round QZ · lane TW (owner, Dec 22: "agents and teams MAY connect their own Twilio accounts"). The SAME credential
// row now carries an OWNER SCOPE — platform_credentials.owner_type / owner_id (CHECK platform|brokerage|team|agent|vendor|
// contact; UNIQUE (owner_type, owner_id, platform)) — and an account arrives one of two ways, recorded in config.method:
//   "token"   — the brokerage typed its own SID + auth token (TwilioByoCard; unchanged, still brokerage only);
//   "connect" — Twilio Connect (twilio.com/docs/iam/connect): we store ONLY the connected AccountSid; every request uses that
//               AccountSid with OUR platform auth token; Twilio bills the connected account directly.
// resolveTenantTwilioCreds (below) answers for the BROKERAGE account only — an agent's or a team's row is never the tenant's
// account. resolveTelephoneSender (below) answers for ONE sender: its own connection → its parent's → the brokerage account
// (BYO → managed subaccount → master), never another seat's account or number, and nothing for a seat that is not active.
// An OFFICE is not a credential owner: an office line is a brokerage number (live CHECK tenant_phone_numbers_office_line_is_
// brokerage) and owner_type has no 'office'; the office shows up as which brokerage line an agent of that office sends from.

import { createHash, timingSafeEqual } from "node:crypto"
import { createSubaccount } from "@/lib/providers/twilio/client"
import { encryptSecret, decryptSecretFields, signPurposeToken, verifyPurposeToken } from "@/lib/security/secret-crypto"
import { registrationFromCampaignStatus, type TelephoneRegistrationStatus, type TwilioTransport } from "@/lib/voice/a2p-registration"
import { authorizeTelephoneOwner, type TelephoneActor } from "@/lib/auth/authorize-for-user"

export interface TwilioCreds {
  accountSid: string
  authToken: string
  tier: "byo" | "subaccount" | "master"
  /** byo only: "connect" means the customer's token was never held — authToken is the platform's (Twilio Connect). */
  method?: TelephoneConnectionMethod
}

/** The credentials a connection is used with: a token account its own token; a Connect account the PLATFORM token (the
 *  docs: "make requests with the connected AccountSid and your own auth token"). Null when that token is not on hand. */
function credsOfConnection(c: TelephoneConnection, platformToken: string | null | undefined = process.env.TWILIO_AUTH_TOKEN): TwilioCreds | null {
  const authToken = c.method === "connect" ? (platformToken ?? null) : c.authToken
  return authToken ? { accountSid: c.accountSid, authToken, tier: "byo", method: c.method } : null
}


/**
 * PURE: pick the credential tier from what exists. BYO beats the platform
 * subaccount beats the master fallback — the order the banner above declares.
 *
 * This is the ONE place that decision is made. `resolveTenantTwilioCreds` used
 * to restate the same ladder inline as three sequential `if`s, so the ladder
 * lived in two places and only the impure one could be exercised (it needs a
 * DB and two env vars). Keeping the ORDER here and the FETCHING there is what
 * makes the ordering testable at all.
 */
// Module-private since 2026-09-08 — no importer outside this file; outside mentions are prose (category B tranche 2).
function pickCredTier(has: { byo: boolean; subaccount: boolean; master: boolean }): TwilioCreds["tier"] | null {
  if (has.byo) return "byo"
  if (has.subaccount) return "subaccount"
  if (has.master) return "master"
  return null
}

/**
 * Resolve the Twilio credentials this brokerage's phone operations should use.
 * Fetches what exists, then asks `pickCredTier` which one wins.
 *
 * FAILS CLOSED on a refused read (w8). supabase-js RESOLVES a rejected query
 * with `{ data: null, error }`, and this function used to destructure only
 * `data` — so an RLS refusal or a transport error read as "this tenant has no
 * credentials on file" and fell straight through to the PLATFORM MASTER
 * account. That is not a degraded answer, it is the wrong tenant's account:
 * the call would be placed and BILLED on the platform's own Twilio, from a
 * number the brokerage does not own. A refusal now returns null (honest
 * not-configured), which every caller already handles because null is also the
 * answer when nothing is configured. Zero ROWS still falls through to master —
 * that is the documented legacy path and it is a fact, not a failure.
 */
export async function resolveTenantTwilioCreds(svc: any, brokerageId: string): Promise<TwilioCreds | null> {
  const { data: rows, error } = await svc.from("platform_credentials")
    .select("id, platform, account_id, access_token, owner_type, owner_id, agent_user_id, brokerage_id, config")
    .eq("brokerage_id", brokerageId)
    .in("platform", ["twilio_byo", "twilio_subaccount"])
    .eq("is_active", true)
  if (error) return null

  // Lane TW: an agent's or a team's connected account also carries this brokerage_id. It is THEIR account, never the
  // tenant's — so the brokerage tier reads only the row the brokerage owns (or a legacy row that names no agent).
  const brokerageByo = ((rows ?? []) as any[]).find((r) => r.platform === "twilio_byo" && telephoneOwnerOfRow({ ...r, brokerage_id: r.brokerage_id ?? brokerageId })?.type === "brokerage"
    && (r.owner_type == null || r.owner_id === brokerageId)) ?? null
  // Stored auth tokens are enc:v1 envelopes (legacy plaintext passes through) — decrypt before use.
  const byo = decryptSecretFields(brokerageByo, ["access_token"])
  const sub = decryptSecretFields(((rows ?? []) as any[]).find((r) => r.platform === "twilio_subaccount") ?? null, ["access_token"])
  const masterSid = process.env.TWILIO_ACCOUNT_SID
  const masterToken = process.env.TWILIO_AUTH_TOKEN
  const byoConn = byo ? telephoneConnectionOfRow({ ...byo, brokerage_id: byo.brokerage_id ?? brokerageId }) : null
  const byoCreds = byoConn ? credsOfConnection(byoConn, masterToken) : null
  // A brokerage that CONNECTED its own account (Twilio Connect) but whose account cannot be used right now (no platform token on
  // hand) is not quietly moved onto another account: its numbers live in its own account. Honest not-configured. A typed row
  // with no token is read as absent, as it always was.
  if (byoConn?.method === "connect" && !byoCreds) return null

  const tier = pickCredTier({
    byo: !!byoCreds,
    subaccount: !!(sub?.account_id && sub?.access_token),
    master: !!(masterSid && masterToken),
  })

  switch (tier) {
    case "byo":        return byoCreds
    case "subaccount": return { accountSid: sub.account_id, authToken: sub.access_token, tier }
    case "master":     return { accountSid: masterSid!, authToken: masterToken!, tier }
    default:           return null
  }
}

/**
 * Ensure this brokerage has its own Twilio SUBACCOUNT (idempotent). Created
 * under the platform master; sid+token stored in platform_credentials. Master
 * creds absent → honest not-configured (nothing faked).
 */
export async function ensureTenantSubaccount(
  svc: any, brokerageId: string,
): Promise<{ ok: true; accountSid: string; created: boolean } | { ok: false; error: string; notConfigured?: boolean }> {
  const { data: existing } = await svc.from("platform_credentials")
    .select("id, account_id").eq("brokerage_id", brokerageId)
    .eq("platform", "twilio_subaccount").eq("is_active", true).maybeSingle()
  if ((existing as any)?.account_id) return { ok: true, accountSid: (existing as any).account_id, created: false }

  const masterSid = process.env.TWILIO_ACCOUNT_SID
  const masterToken = process.env.TWILIO_AUTH_TOKEN
  if (!masterSid || !masterToken) {
    return { ok: false, error: "Twilio master account not configured — subaccounts need TWILIO_ACCOUNT_SID/AUTH_TOKEN. Nothing was changed.", notConfigured: true }
  }

  const { data: brk } = await svc.from("brokerages").select("name").eq("id", brokerageId).maybeSingle()
  const friendly = `${((brk as any)?.name ?? "tenant").slice(0, 40)} · ${brokerageId.slice(0, 8)}`

  // Official Twilio SDK adapter (lib/providers/twilio/client.ts) — same
  // POST /2010-04-01/Accounts.json endpoint, same price.
  const res = await createSubaccount({ accountSid: masterSid, authToken: masterToken }, friendly)
  if (!res.ok || !res.data?.sid || !res.data?.authToken) {
    return { ok: false, error: `Twilio subaccount create failed (${res.status ?? "—"}): ${res.error ?? "unknown"}` }
  }

  const { error } = await svc.from("platform_credentials").insert({
    brokerage_id: brokerageId,
    platform: "twilio_subaccount",
    account_id: res.data.sid,
    access_token: encryptSecret(res.data.authToken),
    owner_type: "brokerage",
    owner_id: brokerageId,
    is_active: true,
  })
  if (error) return { ok: false, error: `Subaccount created but not saved: ${error.message} — reconcile manually (sid ${res.data.sid})` }
  return { ok: true, accountSid: res.data.sid, created: true }
}

// ── VOICE USAGE ROLLUP — the metered-resale visibility layer ─────────────────

export interface VoiceUsage {
  month: string
  callCount: number
  minutes: number
  callCostCents: number
  activeNumbers: number
  numberCostCents: number
  totalCostCents: number
}

/** PURE: fold call + number rows into the month's usage line. */
export function rollupVoiceUsage(
  month: string,
  calls: Array<{ minutes_billed: number | null; cost_cents: number | null }>,
  numbers: Array<{ is_active: boolean | null }>,
  numberMonthlyCents = 115, // Twilio local number ≈ $1.15/mo
): VoiceUsage {
  const callCount = calls.length
  const minutes = calls.reduce((a, c) => a + Number(c.minutes_billed ?? 0), 0)
  const callCostCents = calls.reduce((a, c) => a + Number(c.cost_cents ?? 0), 0)
  const activeNumbers = numbers.filter((n) => n.is_active).length
  const numberCostCents = activeNumbers * numberMonthlyCents
  return { month, callCount, minutes, callCostCents, activeNumbers, numberCostCents, totalCostCents: callCostCents + numberCostCents }
}

/** Load one tenant's voice usage for a month (YYYY-MM). */
export async function loadVoiceUsage(svc: any, brokerageId: string, month: string): Promise<VoiceUsage> {
  const start = `${month}-01`
  const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10)
  const [{ data: calls }, { data: numbers }] = await Promise.all([
    // Canonical billing rail: usage_logs 'voice_call' rows (both the Twilio-native
    // status route and the legacy vapi webhook write here). units_used = minutes.
    svc.from("usage_logs").select("units_used, cost_cents")
      .eq("brokerage_id", brokerageId).eq("usage_type", "voice_call")
      .gte("recorded_at", start).lt("recorded_at", end).limit(5000),
    svc.from("tenant_phone_numbers").select("is_active").eq("brokerage_id", brokerageId),
  ])
  const callRows = ((calls ?? []) as any[]).map((c) => ({ minutes_billed: c.units_used, cost_cents: c.cost_cents }))
  return rollupVoiceUsage(month, callRows, (numbers ?? []) as any[])
}

// ── THE SENDER — which account and which number ONE sender uses (lane TW) ─────────────────────────────────────────────────

export type TelephoneSender = { kind: "agent"; userId: string } | { kind: "team"; teamId: string } | { kind: "brokerage" }
export type TelephonePurpose = "sms" | "voice"

/** A tenant_phone_numbers row as the sender rule reads it. The sender rule sends such a row only on the brokerage account it is
 *  held by (typed BYO → subaccount → master); a connected agent / team / brokerage (Twilio Connect) account sends only from the
 *  one number recorded on its own connection. */
export interface TelephoneNumberRow {
  phone_number: string | null
  agent_user_id: string | null
  scope_type: string | null
  team_id: string | null
  location_id: string | null
}

interface TelephoneSenderFacts {
  sender: TelephoneSender
  /** agent: a users row of THIS tenant holding a working seat; team: a teams row of THIS tenant; brokerage: true. */
  seatActive: boolean
  /** agent: the ONE team the seat actively belongs to (null when none — or more than one: never guessed). */
  teamId: string | null
  /** agent: the office the seat sits in (an office line of ANOTHER office is never borrowed). */
  locationId: string | null
  /** The tenant's ACTIVE owner-scoped connections. */
  connections: TelephoneConnection[]
  /** The brokerage account (resolveTenantTwilioCreds) — null when none can be used. */
  brokerageCreds: TwilioCreds | null
  /** The tenant's ACTIVE numbers (every one held by the brokerage account). */
  numbers: TelephoneNumberRow[]
  /** The platform auth token a Connect account is used with. */
  platformToken: string | null
}

/**
 * PURE — WHICH BROKERAGE LINE one sender may use: its own line (agent_user_id) → its team's line → its office's line → the
 * brokerage main line (no agent, no team, no office). Another agent's line, another team's line and another office's line are
 * never returned — the old `list.find(own) ?? list.find(!agent) ?? list[0]` (lib/voice/twilio-outbound.ts, two dials) handed a
 * call to whichever row came first, including a colleague's line or another team's. A row with no scope_type (written before
 * the column was set) is read as the brokerage's when it names no agent and no team.
 */
function pickTelephoneLine(numbers: ReadonlyArray<Partial<TelephoneNumberRow> & { phone_number: string | null }>, who: { agentUserId?: string | null; teamId?: string | null; locationId?: string | null }): (Partial<TelephoneNumberRow> & { phone_number: string | null }) | null {
  const lines = numbers.filter((n) => !!n.phone_number)
  const brokerageLine = (n: Partial<TelephoneNumberRow>) => !n.agent_user_id && !n.team_id && (n.scope_type == null || n.scope_type === "brokerage")
  return (who.agentUserId ? lines.find((n) => n.agent_user_id === who.agentUserId) : undefined)
    ?? (who.teamId ? lines.find((n) => !n.agent_user_id && n.team_id === who.teamId && (n.scope_type == null || n.scope_type === "team")) : undefined)
    ?? (who.locationId ? lines.find((n) => brokerageLine(n) && n.location_id === who.locationId) : undefined)
    ?? lines.find((n) => brokerageLine(n) && !n.location_id)
    ?? null
}

export type TelephoneRung = "own_connection" | "team_connection" | "brokerage_connection" | "brokerage_account"
export type TelephoneSenderDecision =
  | { ok: true; rung: TelephoneRung; creds: TwilioCreds; fromNumber: string; account: { owner: TelephoneOwner | null; accountSidLast4: string | null; payer: "connected_account" | "brokerage_account" | "platform_managed" }; connectionId: string | null }
  | { ok: false; reason: "approval_pending" | "inbound_not_proven" | "seat_inactive" | "connection_needs_number" | "connection_unusable" | "no_number" | "no_account"; message: string }

/**
 * PURE — THE ONE LADDER for one sender (owner, Dec 22): the sender's OWN connection → its PARENT's (an agent's team, then the
 * brokerage) → the brokerage's managed account (subaccount → master), each only as far as entitlements allow:
 *   · a seat that is not active gets NOTHING — no fallback;
 *   · an agent's own account is used only for that agent's own sends, from the number on its own connection;
 *   · a team account serves the team's active members only while the team lets it (delegate_to_members), never another team;
 *   · a brokerage connected through Twilio Connect sends on that account from the number chosen on it — never a tenant line
 *     (an account's credentials and a number are only ever paired when the number is verified to be in that account);
 *   · a brokerage number is chosen agent line → the agent's team line → the agent's office line → the brokerage main line;
 *     another agent's line, another team's line and another office's line are never borrowed (no `list[0]`);
 *   · a connected account that cannot be used (no number on it yet, no platform token) REFUSES rather than quietly sending
 *     from somebody else's account — the owner chose that account.
 */
function chooseTelephoneSender(f: TelephoneSenderFacts): TelephoneSenderDecision {
  if (!f.seatActive) return { ok: false, reason: "seat_inactive", message: "This seat is not active, so it has no Telephone line. Nothing was sent or dialed." }
  const s = f.sender
  const own: TelephoneOwner | null = s.kind === "agent" ? { type: "agent", id: s.userId } : s.kind === "team" ? { type: "team", id: s.teamId } : null
  const teamOwner: TelephoneOwner | null = s.kind === "agent" && f.teamId ? { type: "team", id: f.teamId } : null
  const find = (o: TelephoneOwner | null) => (o ? f.connections.find((c) => c.owner.type === o.type && c.owner.id === o.id) ?? null : null)

  const viaConnection = (c: TelephoneConnection, rung: TelephoneRung): TelephoneSenderDecision => {
    const creds = credsOfConnection(c, f.platformToken)
    // Waits for a supervisor (the tenant's approval policy, or a reconnect after a supervisor's revoke): nothing leaves it.
    if (c.approvalPending) return { ok: false, reason: "approval_pending", message: "This connected account is waiting for a brokerage supervisor's approval. Nothing was sent or dialed." }
    if (!creds) return { ok: false, reason: "connection_unusable", message: "The connected Twilio account cannot be used right now (the platform's Twilio Connect token is not set). Nothing was sent or dialed." }
    if (!c.fromNumber) return { ok: false, reason: "connection_needs_number", message: "The connected Twilio account has no sending number chosen yet — choose one of its numbers under Telephone. Nothing was sent or dialed." }
    return { ok: true, rung, creds, fromNumber: c.fromNumber, account: { owner: c.owner, accountSidLast4: last4(c.accountSid), payer: "connected_account" }, connectionId: c.id }
  }

  // 1. the sender's own connected account
  const mine = find(own)
  if (mine) return viaConnection(mine, "own_connection")
  // 2. the agent's team account, when the team lends it to its members
  const team = find(teamOwner)
  if (team && team.delegateToMembers) return viaConnection(team, "team_connection")

  // 3. the brokerage's OWN account, when it brought one — shared with its members only while the brokerage lets it.
  const brokerageConn = f.connections.find((c) => c.owner.type === "brokerage") ?? null
  if (brokerageConn && (!brokerageConn.delegateToMembers && s.kind !== "brokerage")) {
    return { ok: false, reason: "no_account", message: "The brokerage's own Twilio account is not shared with its members. Nothing was sent or dialed." }
  }
  // Lane TR (PR #52 review, Dec 23): a brokerage CONNECTED through Twilio Connect sends like any other connection — that
  // account's AccountSid with the platform token, from the ONE number verified IN that account when it was chosen. It used to
  // fall through to the tenant lines below and pair one of them (bought in the managed subaccount) with the connected
  // account's credentials: Twilio refuses a From that is not in the account, and the number the brokerage chose was never used.
  // A member's own, team or office line is not taken onto that account: no tenant line can be shown to be IN it
  // (tenant_phone_numbers records no account), so a delegated member sends from the number the brokerage chose on it.
  if (brokerageConn?.method === "connect") return viaConnection(brokerageConn, "brokerage_connection")

  // 4. a line HELD by the brokerage account (typed BYO → managed subaccount → master) — which line?
  const pick = pickTelephoneLine(f.numbers, {
    agentUserId: s.kind === "agent" ? s.userId : null,
    teamId: s.kind === "team" ? s.teamId : s.kind === "agent" ? f.teamId : null,
    locationId: s.kind === "agent" ? f.locationId : null,
  })
  if (!pick?.phone_number) return { ok: false, reason: "no_number", message: "There is no Telephone line this sender may use. Nothing was sent or dialed." }
  if (!f.brokerageCreds) return { ok: false, reason: "no_account", message: "The brokerage's Telephone account is not configured. Nothing was sent or dialed." }
  // NEVER MIXED: a Twilio Connect account's credentials never carry a tenant line (and a tenant line never a connection's
  // number — that pairing exists only in viaConnection). Reached only if the facts disagree with themselves; refused.
  if (f.brokerageCreds.method === "connect") {
    return { ok: false, reason: "connection_unusable", message: "The brokerage's connected Twilio account cannot send from a line held elsewhere. Nothing was sent or dialed." }
  }
  const tier = f.brokerageCreds.tier
  return {
    ok: true, rung: tier === "byo" ? "brokerage_connection" : "brokerage_account", creds: f.brokerageCreds, fromNumber: pick.phone_number,
    account: { owner: brokerageConn?.owner ?? null, accountSidLast4: last4(f.brokerageCreds.accountSid), payer: tier === "byo" ? "connected_account" : "platform_managed" },
    connectionId: tier === "byo" ? brokerageConn?.id ?? null : null,
  }
}

/** The texting-registration state that governs one decision: a connected account by the status recorded on its connection
 *  (synced from the carrier through syncConnectionRegistration, below — the campaign of the Messaging Service that holds the
 *  connection's number), a brokerage-held number by the brokerage's 'twilio_a2p' state. A brokerage connected through Twilio
 *  Connect is a connected account (lane TR): its chosen number is judged by its own account's campaign, never by a campaign
 *  filed for the tenant lines. Read errors are answered "pending" — never "approved". */
async function registrationOf(svc: any, brokerageId: string, d: Extract<TelephoneSenderDecision, { ok: true }>, connections: TelephoneConnection[]): Promise<TelephoneRegistrationStatus> {
  if (d.rung === "own_connection" || d.rung === "team_connection" || d.creds.method === "connect") {
    return connections.find((c) => c.id === d.connectionId)?.registration ?? "pending"
  }
  try {
    const { loadA2pState, registrationOfNumber } = await import("@/lib/voice/a2p-registration")
    const { state } = await loadA2pState(svc, brokerageId)
    const { data: line, error: lineError } = await svc.from("tenant_phone_numbers").select("twilio_number_sid").eq("brokerage_id", brokerageId).eq("phone_number", d.fromNumber).limit(1)
    if (lineError) return "pending"
    return registrationOfNumber(state, d.fromNumber, (line ?? [])[0]?.twilio_number_sid ?? null)
  } catch {
    return "pending"
  }
}

/** Why a line cannot text yet, in words (the status key alone read "registration is registered"). */
const HELD_BECAUSE: Record<Exclude<TelephoneRegistrationStatus, "approved">, string> = {
  registered: "its business texting registration has been filed, but the carriers have not cleared this line yet",
  pending: "its business texting registration is still pending — not filed, or not confirmed yet",
  rejected: "the carriers rejected its business texting registration",
}

export type TelephoneSenderResult =
  | (Extract<TelephoneSenderDecision, { ok: true }> & { registration: TelephoneRegistrationStatus })
  | { ok: false; reason: Extract<TelephoneSenderDecision, { ok: false }>["reason"] | "read_failed" | "not_registered"; message: string; registration?: TelephoneRegistrationStatus
      /** read_failed only: WHICH read refused — a dialer names a refused line read apart from a refused account read. */
      read?: "tenant" | "seat" | "team" | "connections" | "lines" }

/**
 * THE SENDER RESOLVER — the account, the number and (for a text) the registration ONE sender of ONE tenant uses. The tenant is
 * the caller's (from its session or its own row) and every read is filtered by it, so another tenant's AccountSid or number is
 * never in reach. A refused read FAILS CLOSED ("read_failed"), never into the platform master.
 * For purpose "sms", nothing is returned unless the governing registration is "approved" (owner, Dec 22: no send before
 * approval) — "not_registered" carries the status so a screen can say pending / registered / rejected.
 *
 * `dial: true` — an OUTBOUND CALL (lib/voice/twilio-outbound.ts placeOutboundAiCall and placeWhisperBridgeCall; lane TR, Dec 23).
 * The SAME decision (chooseTelephoneSender) on the facts a call has always had, so a call and a text can never pair an account
 * with a number in different ways:
 *   · a call stays on the BROKERAGE's account — the facts carry only the brokerage's own connection, never an agent's or a team's
 *     (lane TW: a call's answer / status / turn webhooks find the tenant by the number and check Twilio's signature with the
 *     brokerage account's token — lib/voice/twilio-voice.ts resolveInboundContext — so a leg on a seat's own account would be
 *     dialed and then hung up). A brokerage connected through Twilio Connect therefore calls from the number chosen ON that
 *     account, with that account's credentials — and its webhooks find it by that number;
 *   · the line is the agent's own, else the brokerage main line, as calls always chose it (no team or office line);
 *   · the seat is not re-judged: the door that asked gated it (the session, the autonomy / consent / quiet-hours gate stack —
 *     lib/voice/outbound-call-gates.ts — runs BEFORE this), and the agent named on an AI dial only picks a line.
 */
export async function resolveTelephoneSender(svc: any, input: { brokerageId: string; sender: TelephoneSender; purpose: TelephonePurpose; dial?: boolean }): Promise<TelephoneSenderResult> {
  const { brokerageId, sender, purpose } = input
  const dial = input.dial === true
  if (!brokerageId) return { ok: false, reason: "read_failed", read: "tenant", message: "No tenant — nothing was sent or dialed." }
  let seatActive = sender.kind === "brokerage" || dial
  let teamId: string | null = null
  let locationId: string | null = null

  // A call's facts have no seat, team or office read (see above); a team is still checked to be this tenant's.
  if (sender.kind === "agent" && !dial) {
    const { data: u, error } = await svc.from("users").select("id, brokerage_id, status, deleted_at, location_id").eq("id", sender.userId).maybeSingle()
    if (error) return { ok: false, reason: "read_failed", read: "seat", message: `The seat could not be read (${error.message}). Nothing was sent or dialed.` }
    const { holdsWorkingSeatStatus } = await import("@/lib/kernel/seat-usage")
    seatActive = !!u && u.brokerage_id === brokerageId && holdsWorkingSeatStatus(u)
    locationId = u?.location_id ?? null
    if (seatActive) {
      const team = await activeTeamOf(svc, brokerageId, sender.userId)
      if (team.error) return { ok: false, reason: "read_failed", read: "team", message: `The seat's team could not be read (${team.error}). Nothing was sent or dialed.` }
      teamId = team.teamId
    }
  } else if (sender.kind === "team") {
    const { data: t, error } = await svc.from("teams").select("id, brokerage_id").eq("id", sender.teamId).maybeSingle()
    if (error) return { ok: false, reason: "read_failed", read: "team", message: `The team could not be read (${error.message}). Nothing was sent or dialed.` }
    seatActive = !!t && t.brokerage_id === brokerageId
  }

  const [conns, nums] = await Promise.all([
    svc.from("platform_credentials").select("id, platform, account_id, owner_type, owner_id, agent_user_id, brokerage_id, config, is_active")
      .eq("brokerage_id", brokerageId).eq("platform", "twilio_byo").eq("is_active", true),
    svc.from("tenant_phone_numbers").select("phone_number, agent_user_id, scope_type, team_id, location_id")
      .eq("brokerage_id", brokerageId).eq("is_active", true).limit(200),
  ])
  if (conns.error) return { ok: false, reason: "read_failed", read: "connections", message: `The Telephone connections could not be read (${conns.error.message}). Nothing was sent or dialed.` }
  if (nums.error) return { ok: false, reason: "read_failed", read: "lines", message: `The Telephone lines could not be read (${nums.error.message}). Nothing was sent or dialed.` }
  // Owner connections are Connect accounts (no customer token is held). A brokerage TOKEN account is read with its token by
  // resolveTenantTwilioCreds below, the one reader of that secret.
  const connections = ((conns.data ?? []) as any[]).map((r) => telephoneConnectionOfRow({ ...r, brokerage_id: r.brokerage_id ?? brokerageId }))
    .filter((c): c is TelephoneConnection => !!c && (c.method === "connect" || c.owner.type === "brokerage"))
    // A call stays on the brokerage's account: its facts hold no seat's or team's own connection.
    .filter((c) => !dial || c.owner.type === "brokerage")
  const brokerageCreds = await resolveTenantTwilioCreds(svc, brokerageId)

  const decision = chooseTelephoneSender({
    sender, seatActive, teamId, locationId, connections, brokerageCreds,
    numbers: (nums.data ?? []) as TelephoneNumberRow[], platformToken: process.env.TWILIO_AUTH_TOKEN ?? null,
  })
  if (!decision.ok) return decision
  const registration = purpose === "sms" ? await registrationOf(svc, brokerageId, decision, connections) : "approved"
  if (purpose === "sms" && registration !== "approved") {
    return { ok: false, reason: "not_registered", registration,
      message: `Texting from this line is held: ${HELD_BECAUSE[registration]}. No text was sent — calls are not affected.` }
  }
  // A CONNECTED account's number texts only once one reply to it has reached this platform (LV-COMMS P1-2): a STOP sent to a
  // number whose texts go elsewhere would never be seen. Proof: markConnectionInboundProven, from the signed inbound door.
  const used = connections.find((c) => c.id === decision.connectionId)
  if (purpose === "sms" && used?.method === "connect" && used.inboundProvenNumber !== used.fromNumber) {
    return { ok: false, reason: "inbound_not_proven", registration,
      message: "Texting from this number is held until one text sent to it has reached this platform (so a STOP reply is seen). Text the number once, then try again. No text was sent." }
  }
  return { ...decision, registration }
}

/** The ONE active team a seat belongs to — team_members (crossing agents.user_id, CLAUDE.md §3: agents.id ≠ users.id) or the
 *  team it leads (teams.team_lead_id). More than one → null: a sender's parent account is never guessed. */
async function activeTeamOf(svc: any, brokerageId: string, userId: string): Promise<{ teamId: string | null; error: string | null }> {
  const { data: agent, error: aErr } = await svc.from("agents").select("id").eq("user_id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  if (aErr) return { teamId: null, error: aErr.message }
  const ids = new Set<string>()
  if (agent?.id) {
    const { data: rows, error } = await svc.from("team_members").select("team_id").eq("agent_id", agent.id).eq("brokerage_id", brokerageId).eq("is_active", true)
    if (error) return { teamId: null, error: error.message }
    for (const r of (rows ?? []) as any[]) if (r.team_id) ids.add(String(r.team_id))
  }
  const { data: led, error: lErr } = await svc.from("teams").select("id").eq("team_lead_id", userId).eq("brokerage_id", brokerageId)
  if (lErr) return { teamId: null, error: lErr.message }
  for (const r of (led ?? []) as any[]) if (r.id) ids.add(String(r.id))
  return { teamId: ids.size === 1 ? [...ids][0] : null, error: null }
}

// ═══ THE TELEPHONE OWNER SCOPE (wave 159 · round QZ · lane TW) ═══════════════════════════════════════════════════════════
// Pure, no I/O. A Twilio account row (platform_credentials 'twilio_byo') belongs to ONE owner — an agent seat (users.id), a team
// (teams.id) or the brokerage — read from owner_type / owner_id (live CHECK platform|brokerage|team|agent|vendor|contact; UNIQUE
// (owner_type, owner_id, platform)). Written as its own module first and folded here before it landed, onto the resolver that
// reads it, so the app import union stays inside its 5,300 cap (scripts/proxy-graph-budget-guard.ts) without a raised budget.

export type TelephoneOwnerType = "agent" | "team" | "brokerage"
export interface TelephoneOwner { type: TelephoneOwnerType; id: string }
export type TelephoneConnectionMethod = "token" | "connect"

/** One owner-scoped connected account (a platform_credentials 'twilio_byo' row), read and decrypted. Never leaves the server. */
export interface TelephoneConnection {
  id: string | null
  owner: TelephoneOwner
  accountSid: string
  method: TelephoneConnectionMethod
  /** token BYO: the decrypted token. connect: null — the platform token is used. */
  authToken: string | null
  /** The ONE number this account sends from — a number IN this account, verified when it was chosen. */
  fromNumber: string | null
  registration: TelephoneRegistrationStatus
  /** A parent (team / brokerage) account serves its ACTIVE members unless the owner turned that off. */
  delegateToMembers: boolean
  /** The number a verified inbound text proved reaches this platform (config.inbound_route), else null. */
  inboundProvenNumber?: string | null
  /** config.approval.status === "pending": a supervisor has not approved this seat's account. */
  approvalPending?: boolean
}

const REGISTRATION_WORDS: ReadonlySet<string> = new Set(["approved", "registered", "pending", "rejected"])

/** PURE: the owner a credential row belongs to. A legacy row with no owner_type is the brokerage's only when it names no agent. */
export function telephoneOwnerOfRow(row: { owner_type?: string | null; owner_id?: string | null; agent_user_id?: string | null; brokerage_id?: string | null }): TelephoneOwner | null {
  const t = row.owner_type ?? null
  if (t === "agent" || t === "team" || t === "brokerage") return row.owner_id ? { type: t, id: String(row.owner_id) } : null
  if (t === null && !row.agent_user_id && row.brokerage_id) return { type: "brokerage", id: String(row.brokerage_id) }
  return null
}

/** PURE: a 'twilio_byo' row → the connection it describes, or null when it is not a usable owner-scoped account. */
export function telephoneConnectionOfRow(row: any): TelephoneConnection | null {
  if (!row || row.platform !== "twilio_byo" || row.is_active === false) return null
  const owner = telephoneOwnerOfRow(row)
  const accountSid = String(row.account_id ?? "")
  if (!owner || !accountSid) return null
  const config = (row.config && typeof row.config === "object") ? row.config : {}
  const method: TelephoneConnectionMethod = config.method === "connect" ? "connect" : "token"
  // A Connect row holds only what Twilio handed back, so it must BE an AccountSid; a typed row was checked when it was saved.
  if (method === "connect" && !/^AC[0-9a-f]{32}$/i.test(accountSid)) return null
  const reg = String(config.registration?.status ?? "")
  return {
    id: row.id ?? null, owner, accountSid, method,
    authToken: method === "connect" ? null : (row.access_token ? String(row.access_token) : null),
    fromNumber: typeof config.from_number === "string" && config.from_number ? config.from_number : null,
    registration: (REGISTRATION_WORDS.has(reg) ? reg : "pending") as TelephoneRegistrationStatus,
    delegateToMembers: config.delegate_to_members !== false,
    inboundProvenNumber: typeof config.inbound_route?.proven_number === "string" ? config.inbound_route.proven_number : null,
    approvalPending: config.approval?.status === "pending",
  }
}

// ── THE TENANT'S APPROVAL POLICY FOR SEAT-OWNED PHONE ACCOUNTS (LV-COMMS P1-5; off unless a brokerage admin turns it on) ──
export const SEAT_PHONE_APPROVAL_KEY = "seat_phone_approval_required"
/** An unreadable policy reads as REQUIRED (fail closed: the account waits for a person). */
export async function readSeatConnectionApprovalPolicy(svc: any, brokerageId: string): Promise<boolean> {
  const { data, error } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return true
  return (data?.settings as Record<string, unknown> | null | undefined)?.[SEAT_PHONE_APPROVAL_KEY] === true
}

/** The top seat: the owner of record, or a broker owner. Nobody in the tenant ranks above it, so its own connection never
 *  waits for an approval that no one could give. A read that fails answers false (it stays held). */
async function isTopSeatConnection(svc: any, brokerageId: string, owner: { type: string; id: string }): Promise<boolean> {
  let holder: string | null = owner.id
  if (owner.type === "team") {
    const team = await svc.from("teams").select("team_lead_id").eq("id", owner.id).eq("brokerage_id", brokerageId).maybeSingle()
    holder = team.error ? null : (team.data?.team_lead_id ?? null)
  }
  if (!holder) return false
  const { ownerOfRecordFrom } = await import("@/lib/kernel/resolve-user-office")
  const [brk, user] = await Promise.all([
    svc.from("brokerages").select("billing_metadata").eq("id", brokerageId).maybeSingle(),
    svc.from("users").select("user_type").eq("id", holder).eq("brokerage_id", brokerageId).maybeSingle(),
  ])
  if (brk.error || user.error || !user.data) return false
  return ownerOfRecordFrom(brk.data?.billing_metadata) === holder || user.data.user_type === "broker_owner"
}

/** The approval half of a seat or team account's config when it is (re)connected: a supervisor's revoke is never undone by
 *  connecting again, and the tenant's policy holds a new one. A pending account reconnected with the policy off is released. */
export async function seatConnectionApproval(svc: any, brokerageId: string, prior: any, sameAccount: boolean, owner?: { type: string; id: string }): Promise<Record<string, unknown>> {
  if (owner && (await isTopSeatConnection(svc, brokerageId, owner))) return {}
  if (prior?.supervisor_revoked) {
    const approvedSince = prior.approval?.status === "approved" && !prior.revoked_at
    return { supervisor_revoked: prior.supervisor_revoked, approval: approvedSince && sameAccount ? prior.approval : { status: "pending" } }
  }
  if (sameAccount && prior?.approval && prior.approval.status !== "pending") return { approval: prior.approval }
  return (await readSeatConnectionApprovalPolicy(svc, brokerageId)) ? { approval: { status: "pending" } } : {}
}

/** ONE VERIFIED DELIVERY to a connection's sending number proves its texts reach this platform. Tenant- and number-pinned;
 *  a repeat writes nothing. */
export async function markConnectionInboundProven(svc: any, input: { connectionId: string; brokerageId: string; toNumber: string | null | undefined }): Promise<{ proven: boolean; error?: string }> {
  const { data: row, error } = await svc.from("platform_credentials").select("id, config").eq("id", input.connectionId).eq("brokerage_id", input.brokerageId).eq("platform", "twilio_byo").eq("is_active", true).maybeSingle()
  if (error) return { proven: false, error: error.message }
  const cfg = (row?.config && typeof row.config === "object") ? row.config : null
  const { normalizePhoneE164 } = await import("@/lib/ads/connectors/pii")
  const to = normalizePhoneE164(input.toNumber)
  if (!cfg?.from_number || !to || normalizePhoneE164(cfg.from_number) !== to) return { proven: false }
  if (cfg.inbound_route?.proven_number === cfg.from_number) return { proven: true }
  const { data, error: uErr } = await svc.from("platform_credentials").update({ config: { ...cfg, inbound_route: { proven_number: cfg.from_number, proven_at: new Date().toISOString() } } })
    .eq("id", row.id).eq("brokerage_id", input.brokerageId).eq("is_active", true).select("id")
  if (uErr) return { proven: false, error: uErr.message }
  return { proven: Array.isArray(data) && data.length === 1 }
}

/** "…1234" — the only form an AccountSid takes outside the server (TR-L1). */
export function last4(value: string | null | undefined): string | null {
  const s = String(value ?? "")
  return s.length >= 4 ? s.slice(-4) : null
}

// ═══ TWILIO CONNECT FOR THE TELEPHONE OWNER SCOPE (wave 159 · round QZ · lane TW) ════════════════════════════════════════
// Owner, Dec 22: "agents and teams MAY connect their own Twilio accounts", through Twilio's official connect path.
//
// What Twilio documents (twilio.com/docs/iam/connect, read through the Twilio docs tool 2026-12-22):
//   · a Connect App (CN… SID) button sends the person to Twilio to authorize "Charge account for usage" and/or "Read all account
//     data"; an optional `state` is handed back to our Authorize URL;
//   · Twilio redirects to the Authorize URL with `AccountSid` (a subaccount made for our app inside the person's account);
//     a person who declines comes back with `error=unauthorized_client`;
//   · requests are made with that AccountSid and OUR platform auth token — we never hold the person's token;
//   · the Deauthorize Callback URL is called server-to-server (GET or POST) with `AccountSid` and `ConnectAppSid`;
//   · best practice: redirect after the Authorize URL so the SID is not left in the address bar; treat it as user data.
// Twilio signs the requests it makes to us with X-Twilio-Signature (twilio.com/docs/usage/webhooks/webhooks-security); the
// Deauthorize callback is verified the same way (validateTwilioSignature, lib/voice/twilio-voice.ts), and refused otherwise.
// EVIDENCE TIER for this module: fixture (injected transports, in-memory DB). The Connect button URL below is the console's
// conventional form (https://www.twilio.com/authorize/CN…) — confirm it against "Generate connect button HTML" when the platform
// team creates the Connect App. Twilio's legacy test credentials do not simulate Connect at all.
//
// Nothing here is a second telephone engine: the connection is a row of the SAME credential table the resolver reads
// (platform_credentials 'twilio_byo', owner-scoped), and the sender rule is resolveTelephoneSender above. (Written as
// lib/voice/twilio-connect.ts first and folded here before it landed — the same budget reason as the owner scope's.)

export const TWILIO_CONNECT_STATE_PURPOSE = "twilio-connect-state:v1"
export const TWILIO_CONNECT_NONCE_COOKIE = "telephone_connect_nonce"
export const TWILIO_CONNECT_STATE_TTL_SECONDS = 600
export const TWILIO_CONNECT_APP_ENV = "TWILIO_CONNECT_APP_SID"
/** The integrations OAuth door's slot for Twilio Connect: app/api/integrations/oauth/[provider]/route.ts answers it. */
export const TWILIO_CONNECT_PROVIDER = "twilio-connect"
/** The two URLs entered on the Connect App (Twilio console → Connect apps): Twilio sends the person's browser to the first after
 *  they authorize, and calls the second when they revoke. One spelling each, named where the setup is explained. */
export const TWILIO_CONNECT_AUTHORIZE_PATH = "/api/integrations/oauth/twilio-connect"
export const TWILIO_CONNECT_DEAUTHORIZE_PATH = "/api/webhooks/twilio-connect-deauthorize"

/** Said plainly whenever Connect cannot start — never a fake success, and never "isn't available" (owner: agents, teams and
 *  brokerages MAY connect their own Twilio account). It is shown to END USERS, so it names who acts and what works meanwhile,
 *  and carries no route, no environment-variable name and no setup recipe (wave 159 round QZ, lane SD). THE SETUP — for the
 *  platform owner, never on screen: create a Twilio Connect App whose Authorize URL is this app's TWILIO_CONNECT_AUTHORIZE_PATH
 *  and whose Deauthorize Callback URL is TWILIO_CONNECT_DEAUTHORIZE_PATH (both above), and put its CN… SID in the environment
 *  variable named by TWILIO_CONNECT_APP_ENV (scripts/operations-docs-data.ts lists it for the owner).
 *  WHAT WORKS MEANWHILE (wave 159 round QZ, lane WE): it said "calls and texts use the brokerage's platform-managed number" on a
 *  screen whose brokerage had no number at all — "the … number" claimed one exists. What calls and texts go out on is the
 *  brokerage's own numbers, by the one ladder (chooseTelephoneSender → pickTelephoneLine, above); with none, nothing is sent or
 *  dialed (reason "no_number"). The sentence now names that, true with or without a number; the page's intro above the card
 *  (phoneConnectionIntro, below) says which of the two it is.
 *  TOMBSTONE: the third sentence ("On the Multi-Location plan, a brokerage admin can also enter the brokerage's own Twilio
 *  credentials under Phone & ISA Voice → Advanced → Bring your own Twilio") — a path buried in a status line, shown to agents for
 *  whom it is not theirs. SURVIVORS: the link a brokerage-scope viewer gets beside the other text providers
 *  (app/dashboard/admin/phone-settings/twilio-byo-card.tsx:399, PhoneConnectForm — "Phone & ISA Voice → Advanced → Bring your own
 *  Twilio", linked) and TwilioByoCard itself under Advanced on Phone & ISA Voice (app/dashboard/admin/phone-settings/page.tsx). */
export const TWILIO_CONNECT_NOT_SET_UP =
  "The platform still has to finish connecting Twilio before a Twilio account can be connected here — our team is completing that step. Until then, calls and texts go out on the brokerage's own numbers."

/** PURE — the opening line of "Your phone connection" on Settings → Website and telephone (wave 159 round QZ, lane TF). It said
 *  "You can connect a Twilio account of your own below" directly above TWILIO_CONNECT_NOT_SET_UP, which says the platform still
 *  has to finish that step — two statements of one fact that disagreed. The intro now says the default (the platform-managed
 *  number) and promises the Connect button only when Connect can start; while it cannot, the card's not-set-up line is the ONE
 *  statement of where Connect stands, and it never calls Connect unavailable (owner: agents, teams and brokerages MAY connect).
 *  THE DEFAULT IS THE LADDER, AND A COUNT OF ZERO IS SAID (wave 159 round QZ, lane WE): it said "calls and texts use the
 *  brokerage's platform-managed number" while the same screen said the main number was waiting to be picked and 0 numbers were in
 *  use. The default is pickTelephoneLine's order (above): the person's own line, then their team's, their office's, then the
 *  brokerage main line; and with no number chooseTelephoneSender refuses ("no_number" — nothing is sent or dialed). `numbers` is
 *  the brokerage's count of active numbers (the board's telephone.activeNumbers); 0 says so, null (unread) says nothing about it. */
export function phoneConnectionIntro(input: { statusOk: boolean; scope?: "agent" | "brokerage" | null; connectReady: boolean; numbers?: number | null }): string {
  const ladder = input.scope === "agent"
    ? "Optional. Without any setup, your calls and texts go out on the brokerage's numbers — your own line if you have one, then your team's, your office's, then the main number."
    : "Optional. Without any setup, calls and texts go out on the brokerage's numbers — a person's own line first, then their team's, their office's, then the main number."
  const none = input.numbers === 0 ? " The brokerage has no number yet, so nothing is dialed or texted until it has one." : ""
  const base = `${ladder}${none}`
  if (!input.statusOk) return base
  const own = input.connectReady ? " You can connect a Twilio account of your own below. It carries only your own calls and texts, and texts go out on it only after its number is registered for business texting and a reply has reached us." : ""
  const texts = input.scope === "agent" ? "" : " Texts for the whole brokerage can also go out on a Telnyx or Bandwidth account, under Other text providers."
  return `${base}${own}${texts}`
}

const ACCOUNT_SID = /^AC[0-9a-f]{32}$/i
const CONNECT_APP_SID = /^CN[0-9a-f]{32}$/i

/** The platform's Connect App SID, or null when it is not configured (or is not a CN SID). */
export function twilioConnectAppSid(env?: Record<string, string | undefined>): string | null {
  const v = String((env ? env[TWILIO_CONNECT_APP_ENV] : process.env.TWILIO_CONNECT_APP_SID) ?? "").trim()
  return CONNECT_APP_SID.test(v) ? v : null
}

/** Where the Connect button sends the person (the console's conventional button target), carrying our signed state. */
export function twilioConnectAuthorizeUrl(appSid: string, state: string): string {
  return `https://www.twilio.com/authorize/${encodeURIComponent(appSid)}?state=${encodeURIComponent(state)}`
}

// ── STATE: signed, session-bound, single-use, expiring ───────────────────────────────────────────────────────────────────

export interface ConnectStateClaims { userId: string; brokerageId: string; owner: TelephoneOwner; nonce: string }

/** Mint the `state` for one Connect attempt: the signed claims (who started it, in which tenant, for which owner) plus a nonce
 *  that ALSO goes in an HttpOnly cookie on this browser — so the state is bound to this session and works once. Null when no
 *  signing key is configured (the caller refuses: fail closed). */
export function issueConnectState(c: ConnectStateClaims, opts: { now?: number } = {}): string | null {
  if (!c.userId || !c.brokerageId || !c.owner?.id || !c.nonce || c.nonce.length < 16) return null
  // The state travels through Twilio in a URL; it carries only a HASH of the nonce, so the cookie's secret never leaves this
  // browser and our server.
  return signPurposeToken(TWILIO_CONNECT_STATE_PURPOSE, { u: c.userId, b: c.brokerageId, ot: c.owner.type, oi: c.owner.id, n: nonceDigest(c.nonce) },
    { ttlSeconds: TWILIO_CONNECT_STATE_TTL_SECONDS, now: opts.now })
}

const nonceDigest = (nonce: string): string => createHash("sha256").update(`twilio-connect-nonce:${nonce}`).digest("base64url")
const sameDigest = (a: string, b: string): boolean => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) }

type ConnectStateVerdict =
  | { ok: true; owner: TelephoneOwner }
  | { ok: false; reason: "forged_or_expired" | "other_session" | "other_tenant" | "no_nonce" | "nonce_mismatch" | "bad_owner" }

/** PURE: the state is accepted only when its signature and expiry hold, it was minted for THIS signed-in person in THIS tenant,
 *  and this browser still holds the matching nonce cookie. */
function verifyConnectState(state: string | null | undefined, session: { userId: string | null; brokerageId: string | null; cookieNonce: string | null | undefined }, opts: { now?: number } = {}): ConnectStateVerdict {
  const claims = verifyPurposeToken(TWILIO_CONNECT_STATE_PURPOSE, state, opts)
  if (!claims) return { ok: false, reason: "forged_or_expired" }
  if (!session.userId || claims.u !== session.userId) return { ok: false, reason: "other_session" }
  if (!session.brokerageId || claims.b !== session.brokerageId) return { ok: false, reason: "other_tenant" }
  if (!session.cookieNonce) return { ok: false, reason: "no_nonce" }
  if (!claims.n || !sameDigest(nonceDigest(session.cookieNonce), claims.n)) return { ok: false, reason: "nonce_mismatch" }
  const type = claims.ot as TelephoneOwnerType
  if (!(type === "agent" || type === "team" || type === "brokerage") || !claims.oi) return { ok: false, reason: "bad_owner" }
  return { ok: true, owner: { type, id: claims.oi } }
}

// ── WHO MAY CONNECT FOR WHICH OWNER: authorizeTelephoneOwner (lib/auth/authorize-for-user.ts) — the seat gate lives with the
// other "may you act for this owner" gates, so a seat-gate census sees it; it is called when Connect starts, on every control
// action (app/actions/voice-tenancy.ts) and again here when Twilio hands the person back.

// ── STORE / REVOKE ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** The row the connection lives on: platform_credentials 'twilio_byo', keyed (owner_type, owner_id, platform) — the live UNIQUE
 *  index platform_credentials_owner_uniq. An agent row also names the seat in agent_user_id (users.id). */
function ownerColumns(owner: TelephoneOwner, brokerageId: string) {
  return {
    brokerage_id: brokerageId, platform: "twilio_byo", owner_type: owner.type, owner_id: owner.id,
    scope: owner.type, agent_user_id: owner.type === "agent" ? owner.id : null,
  }
}

/**
 * Record a connected AccountSid for one owner. Stores the SID ONLY — no token (Connect never gives us one). A reconnect of the
 * same owner updates its own row (counted); a second owner can never land on another owner's row. A brokerage that already
 * typed its own token keeps that row: Connect does not silently replace a credential somebody entered — it refuses.
 */
async function storeTelephoneConnection(svc: any, input: { brokerageId: string; owner: TelephoneOwner; accountSid: string; connectAppSid: string; actorUserId: string; now?: Date }): Promise<{ ok: true; accountSidLast4: string } | { ok: false; error: string }> {
  const { brokerageId, owner, accountSid, connectAppSid } = input
  if (!ACCOUNT_SID.test(accountSid)) return { ok: false, error: "Twilio did not return an account. Nothing was stored." }
  const when = (input.now ?? new Date()).toISOString()
  const { data: existing, error: rErr } = await svc.from("platform_credentials").select("id, config, brokerage_id, is_active")
    .eq("owner_type", owner.type).eq("owner_id", owner.id).eq("platform", "twilio_byo").maybeSingle()
  if (rErr) return { ok: false, error: `The Telephone connection could not be read (${rErr.message}). Nothing was stored.` }
  if (existing && existing.brokerage_id !== brokerageId) return { ok: false, error: "That Telephone owner belongs to another business. Nothing was stored." }
  const prior = (existing?.config && typeof existing.config === "object") ? existing.config : {}
  // A row the token card wrote (no config.method "connect") is a credential somebody typed — never overwritten from here.
  if (existing && prior.method !== "connect" && (existing as any).is_active !== false) {
    return { ok: false, error: "This Telephone owner already uses Twilio credentials entered by hand. Remove them under Bring your own Twilio first. Nothing was stored." }
  }
  const sameAccount = prior.account_sid_last4 === last4(accountSid) && prior.method === "connect"
  const config = {
    method: "connect", connect_app_sid: connectAppSid, connected_at: when, connected_by: input.actorUserId,
    account_sid_last4: last4(accountSid),
    // A new account starts over: its number and its texting registration are its own, never inherited.
    from_number: sameAccount ? prior.from_number ?? null : null,
    registration: sameAccount && prior.registration ? prior.registration : { status: "pending" as TelephoneRegistrationStatus, checked_at: null },
    delegate_to_members: prior.delegate_to_members !== false,
    revoked_at: null,
    // Every number this account has sent from, so a STOP to an old one is still honoured (LV-COMMS 2b).
    ...(prior.number_history ? { number_history: prior.number_history } : {}),
    // Reply proof survives only an unbroken reconnect of the same account.
    ...(sameAccount && !prior.revoked_at && prior.inbound_route ? { inbound_route: prior.inbound_route } : {}),
    ...(owner.type === "brokerage" ? {} : await seatConnectionApproval(svc, brokerageId, prior, sameAccount, owner)),
  }
  const row = { ...ownerColumns(owner, brokerageId), account_id: accountSid, access_token: null, is_active: true, config, sync_error: null }
  if (existing?.id) {
    const { data, error } = await svc.from("platform_credentials").update(row).eq("id", existing.id).eq("brokerage_id", brokerageId).select("id")
    if (error) return { ok: false, error: `The Telephone connection was not saved (${error.message}).` }
    if (!Array.isArray(data) || data.length !== 1) return { ok: false, error: "The Telephone connection was not saved (no row matched). Nothing was stored." }
  } else {
    const { data, error } = await svc.from("platform_credentials").insert(row).select("id")
    if (error) return { ok: false, error: `The Telephone connection was not saved (${error.message}).` }
    if (!Array.isArray(data) || data.length !== 1) return { ok: false, error: "The Telephone connection was not saved. Nothing was stored." }
  }
  return { ok: true, accountSidLast4: last4(accountSid)! }
}

/**
 * Mark a connection revoked — Twilio's Deauthorize callback, or the owner disconnecting. The row is KEPT (is_active false,
 * config.revoked_at) so the history of who connected what stays; the resolver never reads an inactive row, so nothing is sent
 * on a revoked account. Counted (CLAUDE.md §3): `revoked` is how many rows changed — 0 means nothing matched.
 */
export async function revokeTelephoneConnection(svc: any, match: { accountSid: string; connectAppSid?: string | null; brokerageId: string; owner?: TelephoneOwner }, now = new Date()): Promise<{ ok: true; revoked: number } | { ok: false; error: string }> {
  if (!ACCOUNT_SID.test(match.accountSid)) return { ok: false, error: "no account" }
  // ONE tenant, always (wave 159 Dec 22): the filter used to apply only when an id was passed, so a missing id revoked the
  // account in EVERY tenant that held it. The Deauthorize callback resolves the tenants first and revokes per tenant
  // (app/api/webhooks/twilio-connect-deauthorize/route.ts); a blank id refuses here.
  const tenant = String(match.brokerageId ?? "").trim()
  if (!tenant) return { ok: false, error: "no tenant" }
  let q = svc.from("platform_credentials").select("id, config, brokerage_id, owner_type, owner_id").eq("platform", "twilio_byo").eq("account_id", match.accountSid).eq("is_active", true).eq("brokerage_id", tenant)
  if (match.owner) q = q.eq("owner_type", match.owner.type).eq("owner_id", match.owner.id)
  const { data: rows, error } = await q
  if (error) return { ok: false, error: error.message }
  let revoked = 0
  for (const r of (rows ?? []) as any[]) {
    const cfg = (r.config && typeof r.config === "object") ? r.config : {}
    if (cfg.method !== "connect") continue
    if (match.connectAppSid && cfg.connect_app_sid && cfg.connect_app_sid !== match.connectAppSid) continue
    const { data, error: uErr } = await svc.from("platform_credentials")
      .update({ is_active: false, config: { ...cfg, revoked_at: now.toISOString() } })
      .eq("id", r.id).eq("is_active", true).select("id")
    if (uErr) return { ok: false, error: uErr.message }
    revoked += Array.isArray(data) ? data.length : 0
  }
  return { ok: true, revoked }
}

// ── THE CONNECTED ACCOUNT'S OWN SENDING NUMBER AND REGISTRATION ──────────────────────────────────────────────────────────

export type ConnectedAccountReader = {
  /** Is this number in that account? (IncomingPhoneNumbers.list({ phoneNumber }) — lib/providers/twilio/client.ts) */
  findNumber: (creds: { accountSid: string; authToken: string }, e164: string) => Promise<{ ok: boolean; status: number | null; data: { sid: string } | null; error: string | null }>
}
type InboundBinder = (creds: { accountSid: string; authToken: string }, numberSid: string, url: string) => Promise<{ ok: boolean; error: string | null }>
const productionBinder: InboundBinder = async (creds, numberSid, url) => {
  const { updateIncomingPhoneNumber } = await import("@/lib/providers/twilio/client")
  const r = await updateIncomingPhoneNumber(creds, numberSid, { smsUrl: url, smsMethod: "POST" })
  return { ok: r.ok, error: r.error ?? null }
}

const productionReader: ConnectedAccountReader = {
  findNumber: async (creds, e164) => (await import("@/lib/providers/twilio/client")).findIncomingPhoneNumber(creds, e164),
}

/**
 * Tie a connected account to ONE sending identity: a number that is verified to be IN that account (never a brokerage number,
 * never another seat's). The account is read with the connected AccountSid and the platform token. Counted write.
 */
export async function chooseConnectionNumber(svc: any, input: { brokerageId: string; owner: TelephoneOwner; e164: string }, deps: { reader?: ConnectedAccountReader; platformToken?: string | null; appUrl?: string | null; binder?: InboundBinder } = {}): Promise<{ ok: true; fromNumber: string; inboundBound: boolean } | { ok: false; error: string }> {
  const e164 = String(input.e164 ?? "").trim()
  if (!/^\+1\d{10}$/.test(e164)) return { ok: false, error: "Enter the number as +1 and ten digits. Nothing was changed." }
  const { data: row, error } = await svc.from("platform_credentials").select("id, platform, account_id, owner_type, owner_id, agent_user_id, brokerage_id, config, is_active")
    .eq("owner_type", input.owner.type).eq("owner_id", input.owner.id).eq("platform", "twilio_byo").eq("brokerage_id", input.brokerageId).eq("is_active", true).maybeSingle()
  if (error) return { ok: false, error: `The Telephone connection could not be read (${error.message}). Nothing was changed.` }
  const conn = telephoneConnectionOfRow(row)
  if (!conn || conn.method !== "connect") return { ok: false, error: "There is no connected Twilio account here. Nothing was changed." }
  const token = deps.platformToken !== undefined ? deps.platformToken : process.env.TWILIO_AUTH_TOKEN ?? null
  if (!token) return { ok: false, error: TWILIO_CONNECT_NOT_SET_UP }
  const found = await (deps.reader ?? productionReader).findNumber({ accountSid: conn.accountSid, authToken: token }, e164)
  if (!found.ok) return { ok: false, error: `Twilio could not be asked about that number (${found.error ?? found.status ?? "no answer"}). Nothing was changed.` }
  if (!found.data?.sid) return { ok: false, error: "That number is not in the connected Twilio account. Nothing was changed." }
  // Never the same number as an active brokerage line (one active row per number, platform-wide).
  // phone_digits holds the ONE stored spelling (11 digits, "1…") every writer uses; comparing ten never matched (lane TR2).
  const { normalizePhoneE164 } = await import("@/lib/ads/connectors/pii")
  const { data: clash, error: cErr } = await svc.from("tenant_phone_numbers").select("id").eq("phone_digits", normalizePhoneE164(e164)).eq("is_active", true).limit(1)
  if (cErr) return { ok: false, error: `The number could not be checked (${cErr.message}). Nothing was changed.` }
  if (Array.isArray(clash) && clash.length) return { ok: false, error: "That number is already an active line here. Nothing was changed." }
  // The number's texts are pointed at THE inbound ingress on the connected account FIRST: a number whose STOPs would go
  // nowhere is not saved (LV-COMMS P1-2).
  const appUrl = deps.appUrl !== undefined ? deps.appUrl : process.env.NEXT_PUBLIC_APP_URL ?? null
  if (!appUrl) return { ok: false, error: "The number was not saved: the platform's public address is not set, so replies to it could not be received." }
  const bound = await (deps.binder ?? productionBinder)({ accountSid: conn.accountSid, authToken: token }, found.data.sid, `${appUrl.replace(/\/$/, "")}/api/providers/inbound`)
  if (!bound.ok) return { ok: false, error: `The number was not saved: Twilio did not point its texts here (${bound.error ?? "no answer"}).` }
  const cfg = row.config ?? {}
  const history = [...new Set([...(Array.isArray(cfg.number_history) ? cfg.number_history : []), ...(cfg.from_number ? [cfg.from_number] : [])])].filter((n) => n !== e164)
  const { inbound_route: _unproven, ...kept } = cfg
  const { data: upd, error: uErr } = await svc.from("platform_credentials")
    .update({ config: { ...(cfg.from_number === e164 ? cfg : kept), ...(history.length ? { number_history: history } : {}), from_number: e164, from_number_sid: found.data.sid, registration: { status: "pending", checked_at: null } } })
    .eq("id", row.id).eq("is_active", true).select("id")
  if (uErr) return { ok: false, error: `The number was not saved (${uErr.message}).` }
  if (!Array.isArray(upd) || upd.length !== 1) return { ok: false, error: "The number was not saved (no row matched)." }
  return { ok: true, fromNumber: e164, inboundBound: true }
}

/** Why a connection's registration reads as it does — recorded beside the word (config.registration.reason). */
type ConnectionRegistrationReason =
  | "no_sending_number"              // no number chosen on the connection yet — nothing to judge
  | "number_on_no_messaging_service" // the chosen number is in none of the account's Messaging Services
  | "no_campaign_on_number_service"  // the number's Messaging Service has no 10DLC (Usa2p) campaign
  | "campaign_status"                // the word is the carrier's status of the campaign on the number's Messaging Service

const TWILIO_LIST_MAX_PAGES = 20

/** Every item of one Twilio list, following `meta.next_page_url` on the same host. Any page that fails fails the whole read. */
async function readTwilioList(transport: TwilioTransport, creds: { accountSid: string; authToken: string }, base: string, firstPath: string, key: string): Promise<{ ok: true; items: any[] } | { ok: false; error: string }> {
  const items: any[] = []
  let path: string | null = firstPath
  for (let page = 0; path; page++) {
    if (page >= TWILIO_LIST_MAX_PAGES) return { ok: false, error: `more than ${TWILIO_LIST_MAX_PAGES} pages` }
    const res = await transport<any>({ creds, baseUrl: base, path, method: "GET" })
    if (!res.ok) return { ok: false, error: String(res.error ?? res.status ?? "no answer") }
    const list = (res.data as any)?.[key]
    if (Array.isArray(list)) items.push(...list)
    const next = (res.data as any)?.meta?.next_page_url
    if (!next) break
    let u: URL
    try { u = new URL(String(next)) } catch { return { ok: false, error: "an unreadable next page" } }
    if (u.origin !== base) return { ok: false, error: "a next page on another host" }
    path = u.pathname + u.search
  }
  return { ok: true, items }
}

/**
 * Read the connected account's OWN texting registration from Twilio and record the vocabulary word on the connection. Only the
 * carrier's status moves it; a read that fails leaves it as it was and says so.
 * Injected transport (lib/voice/a2p-registration.ts TwilioTransport) — the proof drives it with a simulated Twilio.
 *
 * Lane TR (PR #52 review, Dec 23): ONLY the campaign of the Messaging Service that HOLDS the connection's chosen number counts
 * (GET /v1/Services/{ServiceSid}/PhoneNumbers — Twilio's Messaging Service PhoneNumber list: phone_numbers[].phone_number in
 * E.164, phone_numbers[].sid the number's PN SID). This used to take the best campaign across EVERY service of the account, so an
 * approved campaign on service A marked the connection approved while its number sat on an unapproved service B, or on none,
 * and texts left from a number no carrier had cleared. No number chosen, or a number on no service → "pending", reason recorded.
 */
export async function syncConnectionRegistration(svc: any, input: { brokerageId: string; owner: TelephoneOwner }, deps: { transport?: TwilioTransport; platformToken?: string | null; now?: Date } = {}): Promise<{ ok: true; registration: TelephoneRegistrationStatus; reason: ConnectionRegistrationReason } | { ok: false; error: string }> {
  const { data: row, error } = await svc.from("platform_credentials").select("id, platform, account_id, owner_type, owner_id, agent_user_id, brokerage_id, config, is_active")
    .eq("owner_type", input.owner.type).eq("owner_id", input.owner.id).eq("platform", "twilio_byo").eq("brokerage_id", input.brokerageId).eq("is_active", true).maybeSingle()
  if (error) return { ok: false, error: error.message }
  const conn = telephoneConnectionOfRow(row)
  if (!conn || conn.method !== "connect") return { ok: false, error: "There is no connected Twilio account here." }
  const cfg = row.config ?? {}
  const record = async (status: TelephoneRegistrationStatus, reason: ConnectionRegistrationReason): Promise<{ ok: true; registration: TelephoneRegistrationStatus; reason: ConnectionRegistrationReason } | { ok: false; error: string }> => {
    const { data: upd, error: uErr } = await svc.from("platform_credentials")
      .update({ config: { ...cfg, registration: { status, reason, checked_at: (deps.now ?? new Date()).toISOString() } } })
      .eq("id", row.id).eq("is_active", true).select("id")
    if (uErr) return { ok: false, error: uErr.message }
    if (!Array.isArray(upd) || upd.length !== 1) return { ok: false, error: "The registration was not saved (no row matched)." }
    return { ok: true, registration: status, reason }
  }
  // Nothing to judge until a number is chosen — and no campaign elsewhere in the account can stand in for one.
  if (!conn.fromNumber) return record("pending", "no_sending_number")
  const token = deps.platformToken !== undefined ? deps.platformToken : process.env.TWILIO_AUTH_TOKEN ?? null
  if (!token) return { ok: false, error: TWILIO_CONNECT_NOT_SET_UP }
  const transport = deps.transport ?? (async (req) => {
    const { callConnector } = await import("@/lib/agentic-os/connector-gateway")
    return callConnector({ connector: "twilio", baseUrl: req.baseUrl, path: req.path, method: req.method, auth: { style: "basic", username: req.creds.accountSid, password: req.creds.authToken } }) as any
  }) as TwilioTransport
  const creds = { accountSid: conn.accountSid, authToken: token }
  const base = "https://messaging.twilio.com"
  const unanswered = (why: string) => ({ ok: false as const, error: `Twilio did not answer (${why}); the registration was left as it was.` })
  const svcs = await readTwilioList(transport, creds, base, "/v1/Services?PageSize=50", "services")
  if (!svcs.ok) return unanswered(svcs.error)
  // Which of the account's Messaging Services hold the chosen number (by its E.164, or the PN SID verified when it was chosen).
  const fromSid = typeof cfg.from_number_sid === "string" && cfg.from_number_sid ? cfg.from_number_sid : null
  const holding: string[] = []
  for (const s of svcs.items) {
    if (!s?.sid) continue
    const nums = await readTwilioList(transport, creds, base, `/v1/Services/${encodeURIComponent(String(s.sid))}/PhoneNumbers`, "phone_numbers")
    if (!nums.ok) return unanswered(nums.error)
    if (nums.items.some((n) => n && (String(n.phone_number ?? "") === conn.fromNumber || (!!fromSid && n.sid === fromSid)))) holding.push(String(s.sid))
  }
  if (!holding.length) return record("pending", "number_on_no_messaging_service")
  let best: TelephoneRegistrationStatus | null = null
  const rank: Record<TelephoneRegistrationStatus, number> = { pending: 0, rejected: 1, registered: 2, approved: 3 }
  for (const sid of holding) {
    const camp = await transport<any>({ creds, baseUrl: base, path: `/v1/Services/${encodeURIComponent(sid)}/Compliance/Usa2p`, method: "GET" })
    if (!camp.ok) return unanswered(String(camp.error ?? camp.status ?? "no answer"))
    for (const c of ((camp.data?.compliance ?? []) as any[])) {
      const word = registrationFromCampaignStatus(c?.campaign_status, true)
      if (best === null || rank[word] > rank[best]) best = word
    }
  }
  return best === null ? record("pending", "no_campaign_on_number_service") : record(best, "campaign_status")
}

// ── THE AUTHORIZE STEP (the integrations OAuth door, app/api/integrations/oauth/[provider]/route.ts, slot TWILIO_CONNECT_PROVIDER,
//    is a thin shell around this) ──────────────────────────────────────────────────────────────────────────────────────

export type ConnectReturn = { path: string; outcome: "connected" | "declined" | "refused" | "not_set_up" | "not_saved" }

/** Where the person lands afterwards. The query names only the outcome — never the AccountSid (Twilio's own advice). */
function connectReturnPath(owner: TelephoneOwner | null, outcome: ConnectReturn["outcome"]): string {
  const page = owner?.type === "brokerage" ? "/dashboard/admin/phone-settings" : "/settings/phone"
  return `${page}?telephone=${outcome}`
}

/**
 * Twilio has handed the person back. Store ONLY when the state verifies against THIS session and tenant and this browser's
 * nonce, the seat may still manage that owner, and Connect is configured. Every refusal stores nothing.
 */
export async function completeTelephoneConnect(
  svc: any,
  input: { query: { AccountSid?: string | null; state?: string | null; error?: string | null }; session: { userId: string | null; brokerageId: string | null; userType: string; isImpersonating?: boolean }; cookieNonce: string | null | undefined },
  opts: { now?: number; env?: Record<string, string | undefined> } = {},
): Promise<ConnectReturn & { reason?: string }> {
  const verdict = verifyConnectState(input.query.state, { userId: input.session.userId, brokerageId: input.session.brokerageId, cookieNonce: input.cookieNonce }, { now: opts.now })
  const owner = verdict.ok ? verdict.owner : null
  if (input.query.error) return { path: connectReturnPath(owner, "declined"), outcome: "declined", reason: "declined at Twilio" }
  if (!verdict.ok) return { path: connectReturnPath(null, "refused"), outcome: "refused", reason: verdict.reason }
  const appSid = twilioConnectAppSid(opts.env)
  if (!appSid) return { path: connectReturnPath(owner, "not_set_up"), outcome: "not_set_up" }
  const actor: TelephoneActor = { userId: input.session.userId!, brokerageId: input.session.brokerageId!, userType: input.session.userType, isImpersonating: input.session.isImpersonating }
  const allowed = await authorizeTelephoneOwner(svc, actor, verdict.owner)
  if (!allowed.ok) return { path: connectReturnPath(owner, "refused"), outcome: "refused", reason: allowed.error }
  const saved = await storeTelephoneConnection(svc, { brokerageId: actor.brokerageId, owner: verdict.owner, accountSid: String(input.query.AccountSid ?? ""), connectAppSid: appSid, actorUserId: actor.userId, now: opts.now ? new Date(opts.now) : undefined })
  if (!saved.ok) return { path: connectReturnPath(owner, "not_saved"), outcome: "not_saved", reason: saved.error }
  return { path: connectReturnPath(owner, "connected"), outcome: "connected" }
}
