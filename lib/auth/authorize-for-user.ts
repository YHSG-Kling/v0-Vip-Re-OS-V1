import { isAdminOrBroker, BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
// lib/auth/authorize-for-user.ts
//
// "Are you this user, or someone entitled to act for them?"
//
// The orchestrator-style event handlers in app/actions/assistant.ts and
// app/actions/copilot.ts all take a `payload: any` carrying a `user_id` and then write on
// that user's behalf — log a query as them, book a coaching session for them, deliver a
// notification to them, reassign their task. They are `"use server"` exports, so each is a
// public HTTP endpoint, and the `user_id` in the payload is whatever the caller typed.
//
// assistant.ts had already grown a private `authorizeForUser` for exactly this; copilot.ts
// had not, so the same three-line question was answered in one file and not asked at all in
// the other. It lives here now, once, and both use it.
//
// NOT a `"use server"` module and NOT importing `server-only`: keeping it a plain module
// means a route handler or a `scripts/*-simulator.ts` can import the file that imports this
// without the guard dying at load with "This module cannot be imported from a Client
// Component module". The Supabase server client is reached through a dynamic import at call
// time for the same reason (the pattern lib/kernel/crm.ts uses).
//
// `users.role` is RETIRED — 19 of 23 live rows are NULL and the rest are title-cased, so any
// filter on it matches nobody. Authority is read from `user_type`.

// TOMBSTONE (§1.3, 2026-08-31, lane M4): `ACT_FOR_OTHERS_ROLES` deleted. It
// was built to be the gate's roster and the gate below never consulted it —
// authorizeForUser answers through isAdminOrBroker, i.e. the ONE tenant-admin
// roster (TENANT_ADMIN_USER_TYPES) directly. Its single distinctive member was
// "superadmin" AS A user_type, and platform staff live in the platform_role
// COLUMN — user_type='superadmin' matches no live row (CLAUDE.md §4 roles), so
// the entry was inert: the same matches-nobody defect this module's own header
// records for the retired `role` column. Platform staff acting on a user's
// behalf is a different, deliberately narrower lane — the impersonation /
// act-as seam (test:act-as-seam), where a grant walks the account and never
// exceeds it — not a blanket set membership here.

export type AuthorizeForUserResult =
  | { ok: true; callerUserId: string }
  | { ok: false; error: string }

/**
 * Allows the call when the session's user IS `targetUserId`, or when the session's user holds
 * a role that may act for others.
 *
 * Fails CLOSED. Both reads destructure `error`: supabase-js RESOLVES a refused query, so
 * without that a refusal would arrive as `data: null` and read identically to "this user has
 * no row" — and in a gate those must not be the same answer.
 *
 * A missing/blank `targetUserId` is NOT treated as "no target, therefore fine". It means the
 * payload never said who it was acting for, which is precisely the case a caller-supplied
 * payload should not be trusted on, so it requires the act-for-others role.
 */
export async function authorizeForUser(
  targetUserId: string | null | undefined,
): Promise<AuthorizeForUserResult> {
  const { createClient } = await import("@/lib/supabase/server")
  const supabase = await createClient()

  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError) return { ok: false, error: "Could not verify the session" }
  if (!user) return { ok: false, error: "Not authenticated" }

  if (targetUserId && targetUserId === user.id) {
    return { ok: true, callerUserId: user.id }
  }

  const { data: userRow, error: roleError } = await supabase
    .from("users")
    .select("user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (roleError) return { ok: false, error: "Could not verify your role" }

  const callerType = String((userRow as { user_type?: string | null } | null)?.user_type ?? "")
  const callerBrokerageId = (userRow as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  if (!userRow || !isAdminOrBroker({ user_type: callerType })) {
    return { ok: false, error: "Forbidden: must be the user or an admin" }
  }

  // WAVE 159 (lane 159A0b, §7.2 — "authorizeForUser admits the roster for any user id in any tenant"). The roster check above
  // was the whole gate: a team lead, an office broker or the compliance officer of tenant A was admitted to act for ANY
  // users.id — tenant B's included — and the handlers then logged an automation run as them (the automation_logs trigger
  // stamps THEIR tenant from user_id), booked onto their calendar or planned their day. Now, for anyone but the user:
  //   · the request must NAME the user it acts for (a blank target is refused — it is the case a payload must not be trusted on);
  //   · the caller's own tenant must be known, and the named user must sit IN it (a tenant predicate on the read);
  //   · the compliance officer acts AS no one: owner ruling OC-4 (wave 159 resume) lets them correct, approve and send within
  //     their granted scope, but each such write is THEIR OWN recorded, version-checked compliance write
  //     (lib/auth/agent-work-oversight.ts withComplianceWrite) — never an automation run, a booking or a day plan in another
  //     seat's name, which is what these doors do;
  //   · the ONE reach rule decides the rest (lib/auth/agent-work-oversight.ts assertOverseesAgentWork, users.id form): a team
  //     lead for the agents of the teams they lead, an office broker for their offices, the owner tenant-wide.
  // Gate first, then the service client (CLAUDE.md §4): the reads below run only after the session and the roster are known.
  if (!targetUserId) return { ok: false, error: "Forbidden: the request did not name the user it acts for" }
  if (!callerBrokerageId) return { ok: false, error: "Forbidden: your account is not linked to a brokerage" }
  if (callerType === "compliance_officer") return { ok: false, error: "Forbidden: a compliance officer corrects, approves and sends in their own name, and does not act as another seat" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: target, error: targetError } = await svc.from("users").select("id").eq("id", targetUserId).eq("brokerage_id", callerBrokerageId).maybeSingle()
  if (targetError) return { ok: false, error: "Could not verify that user" }
  if (!target) return { ok: false, error: "Forbidden: that user is not in your brokerage" }
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOverseesAgentWork(svc as never, { userId: user.id, brokerageId: callerBrokerageId, userType: callerType }, targetUserId, "user's work")
  if (!reach.ok) return { ok: false, error: `Forbidden: ${reach.error}` }
  return { ok: true, callerUserId: user.id }
}

// ═══ "MAY YOU ACT FOR THIS TELEPHONE OWNER?" (wave 159 · round QZ · lane TW) ═══════════════════════════════════════════
// The same question as authorizeForUser, asked of a Twilio account's OWNER (lib/voice/twilio-tenancy.ts, the telephone owner
// scope): an agent seat, a team, or the brokerage. Asked when Twilio Connect starts, on every Telephone control action
// (app/actions/voice-tenancy.ts) and again when Twilio hands the person back (completeTelephoneConnect) — the seat may have
// changed in between. The rosters are DERIVED, never copied (CLAUDE.md §4):
//   · a SENDING seat — the agent plus the lead desk (LEAD_DESK_USER_TYPES: the tenant roster plus isa, minus compliance_officer,
//     who never works a phone line);
//   · the BROKERAGE's own account — BROKERAGE_FINANCE_ADMIN_USER_TYPES (minus team_lead per m472 "NOT brokerage-wide money",
//     minus compliance_officer): a paid carrier account that replaces the platform line for the whole tenant. It is the same
//     four seats the typed-credential card has always admitted (app/actions/voice-tenancy.ts ADMIN_TYPES), so the two ways in
//     to the brokerage's account cannot disagree.

import type { TelephoneOwner } from "@/lib/voice/twilio-tenancy"

export type TelephoneActor = { userId: string; brokerageId: string; userType: string; isImpersonating?: boolean }

/**
 * May this signed-in seat manage the Telephone connection of this owner? Reads are tenant-filtered; any refused read refuses.
 *   agent     — only the seat itself, a sending seat, active;
 *   team      — only the lead of that team (teams.team_lead_id), in this tenant, active;
 *   brokerage — a brokerage admin, active, on Multi-Location.
 * An impersonated session never connects an account (a support grant walks the account, it never exceeds it).
 */
export async function authorizeTelephoneOwner(svc: any, actor: TelephoneActor, owner: TelephoneOwner): Promise<{ ok: true } | { ok: false; error: string }> {
  if (actor.isImpersonating) return { ok: false, error: "A Telephone account cannot be connected while viewing as someone else. Nothing was changed." }
  const { data: u, error } = await svc.from("users").select("id, brokerage_id, user_type, status, deleted_at").eq("id", actor.userId).maybeSingle()
  if (error) return { ok: false, error: `Your seat could not be checked (${error.message}). Nothing was changed.` }
  const { holdsWorkingSeatStatus } = await import("@/lib/kernel/seat-usage")
  if (!u || u.brokerage_id !== actor.brokerageId || !holdsWorkingSeatStatus(u)) return { ok: false, error: "Only an active seat can connect a Telephone account. Nothing was changed." }
  const type = String(u.user_type ?? "")
  if (owner.type === "agent") {
    if (owner.id !== actor.userId) return { ok: false, error: "You can connect a Telephone account only for yourself. Nothing was changed." }
    const { LEAD_DESK_USER_TYPES } = await import("@/lib/auth/lead-visibility")
    if (type !== "agent" && !LEAD_DESK_USER_TYPES.has(type)) return { ok: false, error: "This seat does not send from a Telephone line. Nothing was changed." }
    return { ok: true }
  }
  if (owner.type === "team") {
    const { data: t, error: tErr } = await svc.from("teams").select("id, brokerage_id, team_lead_id").eq("id", owner.id).maybeSingle()
    if (tErr) return { ok: false, error: `The team could not be checked (${tErr.message}). Nothing was changed.` }
    if (!t || t.brokerage_id !== actor.brokerageId || t.team_lead_id !== actor.userId) return { ok: false, error: "Only the lead of this team can connect its Telephone account. Nothing was changed." }
    return { ok: true }
  }
  if (owner.id !== actor.brokerageId || !BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(type)) return { ok: false, error: "Only a brokerage admin can connect the brokerage's Telephone account. Nothing was changed." }
  // The brokerage's OWN account replaces the platform-managed one for the whole tenant — the same entitlement the typed-credential
  // card has always enforced (app/actions/voice-tenancy.ts setTwilioByoCredsAction): Multi-Location only.
  const { data: brk, error: bErr } = await svc.from("brokerages").select("plan_tier").eq("id", actor.brokerageId).maybeSingle()
  if (bErr) return { ok: false, error: `The brokerage's plan could not be checked (${bErr.message}). Nothing was changed.` }
  if (brk?.plan_tier !== "multi_location") return { ok: false, error: "The brokerage's own Twilio account is a Multi-Location tier feature — other tiers run on platform-managed numbers. Agents and teams can still connect their own. Nothing was changed." }
  return { ok: true }
}

/** WHO SUPERVISES SEAT-OWNED PHONE AND SOCIAL ACCOUNTS (LV-COMMS P1-5, 3b): the brokerage's admins and its compliance officer. */
export const TELEPHONE_SUPERVISOR_USER_TYPES: ReadonlySet<string> = new Set([...BROKERAGE_FINANCE_ADMIN_USER_TYPES, "compliance_officer"])

export async function authorizeTelephoneSupervisor(svc: any, actor: TelephoneActor, mode: "read" | "write"): Promise<{ ok: true } | { ok: false; error: string }> {
  if (mode === "write" && actor.isImpersonating) return { ok: false, error: "Accounts cannot be supervised while viewing as someone else. Nothing was changed." }
  const { data: u, error } = await svc.from("users").select("id, brokerage_id, user_type, status, deleted_at").eq("id", actor.userId).maybeSingle()
  if (error) return { ok: false, error: `Your seat could not be checked (${error.message}). Nothing was changed.` }
  const { holdsWorkingSeatStatus } = await import("@/lib/kernel/seat-usage")
  if (!u || u.brokerage_id !== actor.brokerageId || !holdsWorkingSeatStatus(u)) return { ok: false, error: "Only an active seat supervises accounts. Nothing was changed." }
  if (!TELEPHONE_SUPERVISOR_USER_TYPES.has(String(u.user_type ?? ""))) return { ok: false, error: "Only a brokerage admin or the compliance officer supervises phone accounts. Nothing was changed." }
  return { ok: true }
}
