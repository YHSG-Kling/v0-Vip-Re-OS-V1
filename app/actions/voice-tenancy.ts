"use server"

// app/actions/voice-tenancy.ts — the phone-system commercial model's tenant
// surface: voice usage visibility (metered resale needs a visible meter) and
// the BYO Twilio escape hatch (multi_location tier only — everyone else rides
// the platform's subaccounts and never touches a Twilio signup).

import { createServiceClient } from "@/lib/supabase/service"
// ★ ACT-AS SEAM — TWO ENTRY POINTS, ONE GATE ★
// resolveActingContext for the READS, resolveWriteContext for the WRITE. Same
// admin predicate, evaluated on the same impersonated identity either way; the
// only difference is that a 'read_only' grant is refused on the write path and
// admitted on the read path. See the §5 note on requireBrokerageAdmin below.
import { resolveActingContext, resolveWriteContext } from "@/lib/platform/acting-context"
import { loadVoiceUsage, telephoneOwnerOfRow, telephoneConnectionOfRow, last4, type VoiceUsage, type TelephoneOwner } from "@/lib/voice/twilio-tenancy"
import { authorizeTelephoneOwner, authorizeTelephoneSupervisor } from "@/lib/auth/authorize-for-user"
import { encryptSecret } from "@/lib/security/secret-crypto"

// TENANT ADMIN GATE (kept inline, telecom tenancy — deliberately no team_lead):
// 'superadmin' removed — dead as users.user_type (0 live rows); broker_owner
// added — storable seat that owns the brokerage.
const ADMIN_TYPES = new Set(["broker", "broker_owner", "broker_admin", "admin"])

/**
 * ONE gate, TWO channels (§6) — the same shape lib/kernel/global-settings.ts and
 * app/actions/settings/revenue-share-setting.ts already use.
 *
 * WHY `mode` EXISTS. The act-as merge routed this whole file through the WRITE
 * entry point, which refuses a 'read_only' impersonation grant outright. That is
 * correct for setTwilioByoCredsAction and WRONG for the two readers: §5 says a
 * grant "walks the account and never exceeds it", and a support seat that cannot
 * READ the voice meter or see whether BYO Twilio is configured is not walking the
 * account — it is locked out of it. The refusal was visible rather than silent,
 * so nothing was ever mis-reported; it simply blanked two settings cards.
 *
 * NOTHING IS WIDENED. resolveActingContext hands back the SAME service client
 * under an active grant that resolveWriteContext does, and the ADMIN_TYPES
 * predicate below is evaluated on the SAME impersonated identity. The read path
 * gains exactly one caller class — a read_only grant — and gains no table, no
 * column and no tenant that a full grant did not already reach.
 */
async function requireBrokerageAdmin(
  mode: "read" | "write",
): Promise<{ ok: true; brokerageId: string; actorUserId: string } | { ok: false; error: string }> {
  const ctx = mode === "write" ? await resolveWriteContext() : await resolveActingContext()
  if (!ctx.ok) return { ok: false, error: ctx.error ?? "Unauthorized" }
  if (!ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  if (!ADMIN_TYPES.has(ctx.userType ?? "")) return { ok: false, error: "Forbidden — brokerage admin only" }
  return { ok: true, brokerageId: ctx.brokerageId, actorUserId: ctx.actorUserId }
}

/** This month's voice line: calls, minutes, cost — the meter behind the bill.
 *
 *  Also reports `planTier`, so the phone-settings page can decide whether to
 *  render the BYO-Twilio card at all. The tier rule is still ENFORCED inside
 *  setTwilioByoCredsAction — this is only what the page renders, never the gate.
 *  (Reading `plan_tier`, the column with writers; `subscription_tier` drifts.) */
export async function getVoiceUsageAction(month?: string): Promise<
  { ok: true; usage: VoiceUsage; credTier: string; planTier: string | null } | { ok: false; error: string }
> {
  // READ — a read_only act-as grant may see the meter (§5).
  const auth = await requireBrokerageAdmin("read")
  if (!auth.ok) return auth
  const svc = createServiceClient()
  const m = month ?? new Date().toISOString().slice(0, 7)
  const usage = await loadVoiceUsage(svc, auth.brokerageId, m)
  const { resolveTenantTwilioCreds } = await import("@/lib/voice/twilio-tenancy")
  const creds = await resolveTenantTwilioCreds(svc, auth.brokerageId)
  const { data: brk } = await svc
    .from("brokerages").select("plan_tier").eq("id", auth.brokerageId).maybeSingle()
  return {
    ok: true,
    usage,
    credTier: creds?.tier ?? "unconfigured",
    planTier: ((brk as any)?.plan_tier as string | null) ?? null,
  }
}

/** Whether BYO Twilio is currently configured for this brokerage — the read the
 *  settings card needs so it can say "connected" without ever handing a
 *  credential back to the browser. Wave 159 round QZ (lane VT): only the LAST
 *  FOUR of the Account SID leave the server (the card shows that one is saved,
 *  and which); the full SID and the token never do. */
export async function getTwilioByoStatusAction(): Promise<
  { ok: true; configured: boolean; accountSidLast4: string | null } | { ok: false; error: string }
> {
  // READ — status only; the auth token is never echoed on any grant.
  const auth = await requireBrokerageAdmin("read")
  if (!auth.ok) return auth
  const svc = createServiceClient()
  // Destructure error — a refused read must not render as "not connected",
  // which would invite an admin to re-enter credentials that are already there.
  // Lane TW: an agent's or a team's connected account carries this brokerage_id too, so the rows are read as a list and the
  // BROKERAGE's own row is picked by its owner (telephoneOwnerOfRow) — never `.maybeSingle()` over every owner's row.
  const { data, error } = await svc
    .from("platform_credentials")
    .select("account_id, is_active, owner_type, owner_id, agent_user_id, brokerage_id")
    .eq("brokerage_id", auth.brokerageId)
    .eq("platform", "twilio_byo")
  if (error) return { ok: false, error: error.message }
  const mine = ((data ?? []) as any[]).find((r) => telephoneOwnerOfRow({ ...r, brokerage_id: r.brokerage_id ?? auth.brokerageId })?.type === "brokerage" && (r.owner_type == null || r.owner_id === auth.brokerageId)) ?? null
  return {
    ok: true,
    configured: Boolean(mine?.is_active && mine?.account_id),
    // NEVER access_token, and never the whole SID — its last four say which account is saved.
    accountSidLast4: typeof mine?.account_id === "string" && mine.account_id.length >= 4 ? mine.account_id.slice(-4) : null,
  }
}

/** BYO Twilio creds — the top-tier escape hatch for tenants with their own
 *  carrier contract. Everyone else stays on platform subaccounts. */
export async function setTwilioByoCredsAction(input: { accountSid: string; authToken: string }): Promise<{ ok: boolean; error?: string }> {
  // WRITE — carrier credentials. read_only is refused inside the gate.
  const auth = await requireBrokerageAdmin("write")
  if (!auth.ok) return auth
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "platform.carrier_credential.set", actor: { type: "user", userId: auth.actorUserId }, subject: { type: "provider_credential", ref: "phone:twilio_byo" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: boolean; error?: string }> => {
  const svc = createServiceClient()

  const { data: brk } = await svc.from("brokerages").select("plan_tier").eq("id", auth.brokerageId).maybeSingle()
  if ((brk as any)?.plan_tier !== "multi_location") {
    return { ok: false, error: "Bring-your-own Twilio is a Multi-Location tier feature — other tiers run on platform-managed numbers (nothing to set up)." }
  }

  const sid = input.accountSid?.trim()
  const token = input.authToken?.trim()
  if (!/^AC[a-f0-9]{32}$/i.test(sid ?? "")) return { ok: false, error: "That doesn't look like a Twilio Account SID (AC…)" }
  if (!token || token.length < 24) return { ok: false, error: "That doesn't look like a Twilio auth token" }

  // Lane TW: the brokerage's OWN row only (owner-scoped) — an agent's or a team's connected account is never overwritten here.
  const { data: rows, error: readErr } = await svc.from("platform_credentials").select("id, owner_type, owner_id, agent_user_id, brokerage_id")
    .eq("brokerage_id", auth.brokerageId).eq("platform", "twilio_byo")
  if (readErr) return { ok: false, error: `${readErr.message} — nothing was saved` }
  const existing = ((rows ?? []) as any[]).find((r) => telephoneOwnerOfRow({ ...r, brokerage_id: r.brokerage_id ?? auth.brokerageId })?.type === "brokerage" && (r.owner_type == null || r.owner_id === auth.brokerageId)) ?? null
  const row = { brokerage_id: auth.brokerageId, platform: "twilio_byo", account_id: sid, access_token: encryptSecret(token), owner_type: "brokerage", owner_id: auth.brokerageId, scope: "brokerage", agent_user_id: null, is_active: true, config: { method: "token" } }
  const { data: wrote, error } = existing
    ? await svc.from("platform_credentials").update(row).eq("id", (existing as any).id).eq("brokerage_id", auth.brokerageId).select("id")
    : await svc.from("platform_credentials").insert(row).select("id")
  if (error) return { ok: false, error: error.message }
  // A write that matched nothing resolves too (CLAUDE.md §3) — count it.
  return Array.isArray(wrote) && wrote.length === 1 ? { ok: true } : { ok: false, error: "The credentials were not saved (no row matched)." }
  }).then((r) => ("ok" in r ? r : { ok: false as const, error: r.error ?? "Not run" }))
}

// ══ TELEPHONE OWNER SCOPE — Twilio Connect for an agent, a team or the brokerage (wave 159 · round QZ · lane TW) ══════════════
// The owner (Dec 22): agents and teams MAY connect their own Twilio accounts, through Twilio's official Connect path. These are
// the doors the Telephone cards call. The tenant and the person are the SESSION's (getAgentContext); the owner a call names is
// re-authorized against the database on every call (lib/auth/authorize-for-user.ts authorizeTelephoneOwner) — a team id or a scope
// in the input is a request, never a grant. Only the last four of an AccountSid ever leaves the server.

type TelephoneScopeInput = { scope: "agent" | "team" | "brokerage"; teamId?: string | null }
type TelephoneSession = { userId: string; brokerageId: string; userType: string; isImpersonating: boolean }

async function telephoneSession(): Promise<{ ok: true; s: TelephoneSession } | { ok: false; error: string }> {
  const { getAgentContext } = await import("@/lib/identity")
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.userId || !ctx.brokerageId) return { ok: false, error: "Sign in to manage Telephone." }
  return { ok: true, s: { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType, isImpersonating: !!ctx.isImpersonating } }
}

function ownerFor(s: TelephoneSession, input: TelephoneScopeInput): TelephoneOwner | null {
  if (input.scope === "agent") return { type: "agent", id: s.userId }
  if (input.scope === "brokerage") return { type: "brokerage", id: s.brokerageId }
  return input.teamId ? { type: "team", id: String(input.teamId) } : null
}

/** Start Twilio Connect for one owner: a signed, session-bound, 10-minute `state` whose nonce also goes in an HttpOnly cookie
 *  on this browser. Writes nothing to the database. Says plainly when Connect is not set up. */
export async function startTelephoneConnectAction(input: TelephoneScopeInput): Promise<{ ok: true; url: string } | { ok: false; error: string; notSetUp?: boolean }> {
  const sess = await telephoneSession()
  if (!sess.ok) return sess
  const { twilioConnectAppSid, twilioConnectAuthorizeUrl, issueConnectState, TWILIO_CONNECT_NOT_SET_UP, TWILIO_CONNECT_NONCE_COOKIE, TWILIO_CONNECT_STATE_TTL_SECONDS, TWILIO_CONNECT_AUTHORIZE_PATH } = await import("@/lib/voice/twilio-tenancy")
  const appSid = twilioConnectAppSid()
  if (!appSid) return { ok: false, notSetUp: true, error: TWILIO_CONNECT_NOT_SET_UP }
  const owner = ownerFor(sess.s, input)
  if (!owner) return { ok: false, error: "Choose the team to connect. Nothing was changed." }
  const allowed = await authorizeTelephoneOwner(createServiceClient(), sess.s, owner)
  if (!allowed.ok) return allowed
  // Who began connecting which owner's outside account leaves evidence (law 5) — the credential itself is written, and ledgered,
  // only when Twilio returns to the OAuth door (platform.telephone_connection.connect). Never the SID, never the nonce.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const done = await ledgerSessionAction(
    {
      brokerageId: sess.s.brokerageId, action: "platform.telephone_connection.start", actor: { type: "user", userId: sess.s.userId },
      subject: { type: "provider_credential", ref: "phone:twilio_connect" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED",
      detail: { owner_type: owner.type },
    },
    async (): Promise<{ ok: true; url: string } | { ok: false; error: string }> => {
      const { randomBytes } = await import("node:crypto")
      const nonce = randomBytes(24).toString("base64url")
      const state = issueConnectState({ userId: sess.s.userId, brokerageId: sess.s.brokerageId, owner, nonce })
      if (!state) return { ok: false, error: "Telephone connections cannot be signed right now (the platform signing key is not configured). Nothing was changed." }
      const { cookies } = await import("next/headers")
      ;(await cookies()).set(TWILIO_CONNECT_NONCE_COOKIE, nonce, {
        httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: TWILIO_CONNECT_AUTHORIZE_PATH, maxAge: TWILIO_CONNECT_STATE_TTL_SECONDS,
      })
      return { ok: true, url: twilioConnectAuthorizeUrl(appSid, state) }
    },
  )
  if ("ok" in done) return done
  return { ok: false, error: done.error ?? "The Telephone connection could not be started. Nothing was changed." }
}

export interface TelephoneControlView {
  owner: "agent" | "team" | "brokerage"
  ownerLabel: string
  teamId: string | null
  connected: boolean
  method: "connect" | "token" | null
  accountSidLast4: string | null
  revokedAt: string | null
  /** Who pays: the connected account is billed by Twilio directly; otherwise the brokerage's platform-managed bill. */
  payer: string
  /** Who may send from it. */
  access: string
  fromNumber: string | null
  /** Lines the brokerage account holds for this owner. */
  numbers: string[]
  /** Every line this owner holds, each with its own texting registration (empty for a connected account). */
  lines: Array<{ phone: string; registration: "approved" | "registered" | "pending" | "rejected" | null; note: string | null }>
  registration: "approved" | "registered" | "pending" | "rejected" | null
  usage: string
  canManage: boolean
}

/** Every Telephone owner this seat may see and manage — its own, the team it leads, the brokerage when it is an admin — with
 *  owner, payer, number assignment, access, texting registration and usage. Read-only. */
export async function getTelephoneControlsAction(): Promise<{ ok: true; connectConfigured: boolean; notSetUpMessage: string | null; views: TelephoneControlView[] } | { ok: false; error: string }> {
  const sess = await telephoneSession()
  if (!sess.ok) return sess
  const { twilioConnectAppSid, TWILIO_CONNECT_NOT_SET_UP } = await import("@/lib/voice/twilio-tenancy")
  const svc = createServiceClient()
  const s = sess.s
  const owners: Array<{ owner: TelephoneOwner; label: string; teamId: string | null }> = [{ owner: { type: "agent", id: s.userId }, label: "Your own account", teamId: null }]
  const { data: led, error: lErr } = await svc.from("teams").select("id, name").eq("team_lead_id", s.userId).eq("brokerage_id", s.brokerageId)
  if (lErr) return { ok: false, error: lErr.message }
  for (const t of (led ?? []) as any[]) owners.push({ owner: { type: "team", id: String(t.id) }, label: `Team ${t.name ?? ""}`.trim(), teamId: String(t.id) })
  // The brokerage view is listed for the same four seats that may manage it (ADMIN_TYPES above, and the gate's
  // BROKERAGE_FINANCE_ADMIN_USER_TYPES — one membership); the gate still decides every action.
  const isAdmin = ADMIN_TYPES.has(s.userType)
  if (isAdmin) owners.push({ owner: { type: "brokerage", id: s.brokerageId }, label: "The brokerage", teamId: null })

  const [{ data: creds, error: cErr }, { data: lines, error: nErr }] = await Promise.all([
    svc.from("platform_credentials").select("id, platform, account_id, owner_type, owner_id, agent_user_id, brokerage_id, config, is_active").eq("brokerage_id", s.brokerageId).eq("platform", "twilio_byo"),
    svc.from("tenant_phone_numbers").select("phone_number, twilio_number_sid, agent_user_id, scope_type, team_id, location_id").eq("brokerage_id", s.brokerageId).eq("is_active", true),
  ])
  if (cErr) return { ok: false, error: cErr.message }
  if (nErr) return { ok: false, error: nErr.message }
  let a2p: any = null
  try { a2p = (await (await import("@/lib/voice/a2p-registration")).loadA2pState(svc, s.brokerageId)).state } catch { a2p = null }
  const { registrationOfNumber, awaitingSenderPool, poolLine } = await import("@/lib/voice/a2p-registration")
  const sidOf = (phone: string): string | null => ((lines ?? []) as any[]).find((n) => n.phone_number === phone)?.twilio_number_sid ?? null
  const views: TelephoneControlView[] = owners.map(({ owner, label, teamId }) => {
    const row = ((creds ?? []) as any[]).find((r) => { const o = telephoneOwnerOfRow({ ...r, brokerage_id: r.brokerage_id ?? s.brokerageId }); return o?.type === owner.type && o.id === owner.id }) ?? null
    const cfg = (row?.config && typeof row.config === "object") ? row.config : {}
    const live = row?.is_active ? telephoneConnectionOfRow({ ...row, brokerage_id: row.brokerage_id ?? s.brokerageId }) : null
    const held = ((lines ?? []) as any[]).filter((n) => owner.type === "agent" ? n.agent_user_id === owner.id
      : owner.type === "team" ? (n.scope_type === "team" && n.team_id === owner.id) : (n.scope_type === "brokerage" && !n.agent_user_id))
      .map((n) => String(n.phone_number ?? "")).filter(Boolean)
    const registration = live && live.method === "connect" ? live.registration : (held[0] && a2p ? registrationOfNumber(a2p, held[0], sidOf(held[0])) : null)
    return {
      owner: owner.type, ownerLabel: label, teamId,
      lines: live && live.method === "connect" ? [] : held.map((phone) => ({
        phone,
        registration: a2p ? registrationOfNumber(a2p, phone, sidOf(phone)) : null,
        note: a2p && awaitingSenderPool(a2p, phone, sidOf(phone)) ? poolLine(sidOf(phone)) : null,
      })),
      connected: !!live, method: live ? live.method : null,
      accountSidLast4: last4(row?.account_id), revokedAt: typeof cfg.revoked_at === "string" ? cfg.revoked_at : null,
      // Plain words (wave 159 round QZ, lane WE): "platform-managed Telephone" → the brokerage's phone plan, which is what bills it.
      payer: live ? "Billed by Twilio directly to the connected Twilio account" : "The brokerage's phone plan (on the brokerage's bill)",
      access: owner.type === "agent" ? "Only you" : owner.type === "team" ? (live && !live.delegateToMembers ? "The team lead only" : "The team's active members") : (live && !live.delegateToMembers ? "Brokerage-wide sends only" : "Every active member of the brokerage"),
      fromNumber: live?.fromNumber ?? null, numbers: held, registration,
      usage: live ? "Usage on a connected account is billed and shown by Twilio in that account" : "Included in the brokerage's Telephone usage (Phone & ISA Voice)",
      canManage: owner.type !== "agent" || !s.isImpersonating,
    }
  })
  const configured = !!twilioConnectAppSid()
  return { ok: true, connectConfigured: configured, notSetUpMessage: configured ? null : TWILIO_CONNECT_NOT_SET_UP, views }
}

/** Disconnect one owner's connected account (it stays on record as revoked; nothing is sent on it again). Counted. */
export async function disconnectTelephoneAction(input: TelephoneScopeInput): Promise<{ ok: boolean; error?: string }> {
  const sess = await telephoneSession()
  if (!sess.ok) return sess
  const owner = ownerFor(sess.s, input)
  if (!owner) return { ok: false, error: "Choose the team. Nothing was changed." }
  const { revokeTelephoneConnection } = await import("@/lib/voice/twilio-tenancy")
  const svc = createServiceClient()
  const allowed = await authorizeTelephoneOwner(svc, sess.s, owner)
  if (!allowed.ok) return allowed
  const { data: row, error } = await svc.from("platform_credentials").select("account_id").eq("owner_type", owner.type).eq("owner_id", owner.id).eq("platform", "twilio_byo").eq("brokerage_id", sess.s.brokerageId).eq("is_active", true).maybeSingle()
  if (error) return { ok: false, error: error.message }
  if (!row?.account_id) return { ok: false, error: "There is no connected account here. Nothing was changed." }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: sess.s.brokerageId, action: "platform.telephone_connection.revoke", actor: { type: "user", userId: sess.s.userId }, subject: { type: "provider_credential", ref: `phone:twilio_connect:${owner.type}` }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: boolean; error?: string }> => {
    const res = await revokeTelephoneConnection(svc, { accountSid: String(row.account_id), brokerageId: sess.s.brokerageId, owner })
    if (!res.ok) return { ok: false, error: res.error }
    return res.revoked === 1 ? { ok: true } : { ok: false, error: "Nothing was disconnected (no connected account matched)." }
  }).then((r) => ("ok" in r ? r : { ok: false as const, error: r.error ?? "Not run" }))
}

/** Tie a connected account to its ONE sending number — a number verified to be in that account. */
export async function setTelephoneConnectionNumberAction(input: TelephoneScopeInput & { e164: string }): Promise<{ ok: boolean; error?: string; fromNumber?: string }> {
  const sess = await telephoneSession()
  if (!sess.ok) return sess
  const owner = ownerFor(sess.s, input)
  if (!owner) return { ok: false, error: "Choose the team. Nothing was changed." }
  const { chooseConnectionNumber } = await import("@/lib/voice/twilio-tenancy")
  const svc = createServiceClient()
  const allowed = await authorizeTelephoneOwner(svc, sess.s, owner)
  if (!allowed.ok) return allowed
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: sess.s.brokerageId, action: "platform.telephone_connection.set_number", actor: { type: "user", userId: sess.s.userId }, subject: { type: "provider_credential", ref: `phone:twilio_connect:${owner.type}` }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: boolean; error?: string; fromNumber?: string }> => {
    const res = await chooseConnectionNumber(svc, { brokerageId: sess.s.brokerageId, owner, e164: input.e164 })
    return res.ok ? { ok: true, fromNumber: res.fromNumber } : { ok: false, error: res.error }
  }).then((r) => ("ok" in r ? r : { ok: false as const, error: r.error ?? "Not run" }))
}

/** Ask Twilio for the connected account's own texting registration and record it (registered / approved / pending / rejected). */
export async function checkTelephoneRegistrationAction(input: TelephoneScopeInput): Promise<{ ok: boolean; error?: string; registration?: string }> {
  const sess = await telephoneSession()
  if (!sess.ok) return sess
  const owner = ownerFor(sess.s, input)
  if (!owner) return { ok: false, error: "Choose the team. Nothing was changed." }
  const { syncConnectionRegistration } = await import("@/lib/voice/twilio-tenancy")
  const svc = createServiceClient()
  const allowed = await authorizeTelephoneOwner(svc, sess.s, owner)
  if (!allowed.ok) return allowed
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: sess.s.brokerageId, action: "platform.telephone_connection.sync_registration", actor: { type: "user", userId: sess.s.userId }, subject: { type: "provider_credential", ref: `phone:twilio_connect:${owner.type}` }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: boolean; error?: string; registration?: string }> => {
    const res = await syncConnectionRegistration(svc, { brokerageId: sess.s.brokerageId, owner })
    return res.ok ? { ok: true, registration: res.registration } : { ok: false, error: res.error }
  }).then((r) => ("ok" in r ? r : { ok: false as const, error: r.error ?? "Not run" }))
}

// ══ SUPERVISION OF SEAT-OWNED PHONE ACCOUNTS (wave 160 LV-COMMS P1-5) ════════════════════════════════════════════════════
// The brokerage sees every agent's and team's connected account, revokes one, and (when its policy asks) approves it.
const SEAT_PHONE_PLATFORMS = ["twilio_byo", "telnyx", "bandwidth", "twilio"]

export interface SeatPhoneConnection { id: string; platform: string; ownerType: "agent" | "team"; owner: string; accountSidLast4: string | null; fromNumber: string | null; approval: "pending" | "approved" | null; active: boolean }

/** `brokerageId` is honoured for PLATFORM STAFF only (their lift screen); everyone else reads the session's own tenant. */
export async function getSeatPhoneConnectionsAction(input?: { brokerageId?: string }): Promise<{ ok: true; connections: SeatPhoneConnection[]; approvalRequired: boolean } | { ok: false; error: string }> {
  const svc = createServiceClient()
  let sess: { s: { brokerageId: string } }
  if (input?.brokerageId) {
    const staff = await (await import("@/lib/auth/platform-guard")).requirePlatformStaff()
    if (!staff.ok) return { ok: false, error: "Only platform staff read another business's accounts." }
    sess = { s: { brokerageId: String(input.brokerageId) } }
  } else {
    const signed = await telephoneSession()
    if (!signed.ok) return signed
    const allowed = await authorizeTelephoneSupervisor(svc, signed.s, "read")
    if (!allowed.ok) return allowed
    sess = signed
  }
  const [creds, users, teams] = await Promise.all([
    svc.from("platform_credentials").select("id, platform, account_id, owner_type, owner_id, agent_user_id, config, is_active").eq("brokerage_id", sess.s.brokerageId).in("platform", SEAT_PHONE_PLATFORMS).eq("is_active", true),
    svc.from("users").select("id, email, first_name, last_name").eq("brokerage_id", sess.s.brokerageId),
    svc.from("teams").select("id, name").eq("brokerage_id", sess.s.brokerageId),
  ])
  const refused = creds.error ?? users.error ?? teams.error
  if (refused) return { ok: false, error: refused.message }
  const person = (id: string) => { const u = ((users.data ?? []) as any[]).find((x) => x.id === id); return u ? [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email : "Unknown seat" }
  const connections = ((creds.data ?? []) as any[]).filter((r) => r.owner_type === "agent" || r.owner_type === "team" || (!r.owner_type && r.agent_user_id)).map((r): SeatPhoneConnection => {
    const cfg = r.config ?? {}
    const team = r.owner_type === "team"
    return {
      id: r.id, platform: r.platform, ownerType: team ? "team" : "agent",
      owner: team ? `Team: ${((teams.data ?? []) as any[]).find((t) => t.id === r.owner_id)?.name ?? "Unknown team"}` : `Agent: ${person(r.owner_id ?? r.agent_user_id)}`,
      accountSidLast4: r.platform === "twilio_byo" ? last4(r.account_id) : null,
      fromNumber: typeof cfg.from_number === "string" ? cfg.from_number : null,
      approval: cfg.approval?.status ?? null, active: r.is_active !== false,
    }
  })
  const { readSeatConnectionApprovalPolicy } = await import("@/lib/voice/twilio-tenancy")
  return { ok: true, connections, approvalRequired: await readSeatConnectionApprovalPolicy(svc, sess.s.brokerageId) }
}

async function superviseSeatConnection(credentialId: string, act: "revoke" | "approve"): Promise<{ ok: boolean; error?: string }> {
  const svc = createServiceClient()
  // Platform staff are the ledgered backstop for an approval, in whichever tenant holds the connection.
  const staff = act === "approve" ? await (await import("@/lib/auth/platform-guard")).requirePlatformStaff() : null
  let sess: { ok: true; s: { userId: string; brokerageId: string; userType: string } }
  if (staff?.ok) {
    const at = await svc.from("platform_credentials").select("brokerage_id").eq("id", credentialId).maybeSingle()
    if (at.error || !at.data?.brokerage_id) return { ok: false, error: at.error?.message ?? "There is no such connection." }
    sess = { ok: true, s: { userId: staff.userId, brokerageId: at.data.brokerage_id as string, userType: "platform_staff" } }
  } else {
    const signed = await telephoneSession()
    if (!signed.ok) return signed
    const allowed = await authorizeTelephoneSupervisor(svc, signed.s, "write")
    if (!allowed.ok) return allowed
    sess = signed
  }
  const { data: row, error } = await svc.from("platform_credentials").select("id, platform, owner_type, owner_id, agent_user_id, brokerage_id, config, is_active")
    .eq("id", credentialId).eq("brokerage_id", sess.s.brokerageId).in("platform", SEAT_PHONE_PLATFORMS).maybeSingle()
  if (error) return { ok: false, error: `${error.message} — nothing was changed` }
  const seatOwned = row && (row.owner_type === "agent" || row.owner_type === "team" || (!row.owner_type && !!row.agent_user_id))
  if (!row || !seatOwned || row.is_active === false) return { ok: false, error: "There is no connected seat or team account here. Nothing was changed." }
  // Never your own, and only from above the holder (the one rank rule). A team's account is held by its lead.
  let holder = (row.owner_type === "team" ? null : row.owner_id ?? row.agent_user_id) as string | null
  if (row.owner_type === "team") {
    const team = await svc.from("teams").select("team_lead_id").eq("id", row.owner_id).eq("brokerage_id", sess.s.brokerageId).maybeSingle()
    if (team.error) return { ok: false, error: `${team.error.message} — nothing was changed` }
    holder = (team.data?.team_lead_id as string | null) ?? null
  }
  if (staff?.ok) {
    if (holder === staff.userId) return { ok: false, error: "Nothing was changed: you cannot approve your own account." }
  } else if (holder) {
    const { seatSupervisionRefusal } = await import("@/lib/auth/role-grants")
    const refusal = await seatSupervisionRefusal(svc, { brokerageId: sess.s.brokerageId, callerUserId: sess.s.userId, callerUserType: sess.s.userType, targetUserId: holder })
    if (refusal) return { ok: false, error: refusal }
  }
  const cfg = (row.config && typeof row.config === "object") ? row.config as Record<string, unknown> : {}
  const { inbound_route: _proof, approval: _approval, ...kept } = cfg
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: sess.s.brokerageId, action: "platform.telephone_connection.supervise", actor: { type: "user", userId: sess.s.userId }, subject: { type: "provider_credential", ref: `phone:${row.platform}:${row.id}` }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { decision: act, owner_type: row.owner_type ?? "agent" } }, async (): Promise<{ ok: boolean; error?: string }> => {
    const now = new Date().toISOString()
    const { data, error: uErr } = act === "revoke"
      ? await svc.from("platform_credentials").update({ is_active: false, config: { ...kept, revoked_at: now, revoked_by: sess.s.userId, supervisor_revoked: { by: sess.s.userId, at: now } } }).eq("id", row.id).eq("brokerage_id", sess.s.brokerageId).eq("is_active", true).select("id")
      : await svc.from("platform_credentials").update({ config: { ...cfg, approval: { status: "approved", by: sess.s.userId, at: now } } }).eq("id", row.id).eq("brokerage_id", sess.s.brokerageId).eq("is_active", true).select("id")
    if (uErr) return { ok: false, error: uErr.message }
    return Array.isArray(data) && data.length === 1 ? { ok: true } : { ok: false, error: "Nothing was changed (no account matched)." }
  }).then((r) => ("ok" in r ? r : { ok: false as const, error: r.error ?? "Not run" }))
}

export async function revokeSeatPhoneConnectionAction(input: { credentialId: string }): Promise<{ ok: boolean; error?: string }> {
  return superviseSeatConnection(String(input?.credentialId ?? ""), "revoke")
}

export async function approveSeatPhoneConnectionAction(input: { credentialId: string }): Promise<{ ok: boolean; error?: string }> {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { ok: false, error: machine } } // a machine never approves
  return superviseSeatConnection(String(input?.credentialId ?? ""), "approve")
}

/** The policy itself is the brokerage's admins' (not the compliance officer's). */
export async function setSeatConnectionApprovalPolicyAction(input: { required: boolean }): Promise<{ ok: boolean; error?: string }> {
  const auth = await requireBrokerageAdmin("write")
  if (!auth.ok) return auth
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "platform.telephone_connection.approval_policy", actor: { type: "user", userId: auth.actorUserId }, subject: { type: "brokerage", id: auth.brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { required: input?.required === true } }, async (): Promise<{ ok: boolean; error?: string }> => {
    const { SEAT_PHONE_APPROVAL_KEY } = await import("@/lib/voice/twilio-tenancy")
    const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
    const merged = await mergeBrokerageSettings(createServiceClient(), auth.brokerageId, () => ({ [SEAT_PHONE_APPROVAL_KEY]: input?.required === true }))
    return merged.ok ? { ok: true } : { ok: false, error: merged.error }
  }).then((r) => ("ok" in r ? r : { ok: false as const, error: r.error ?? "Not run" }))
}
