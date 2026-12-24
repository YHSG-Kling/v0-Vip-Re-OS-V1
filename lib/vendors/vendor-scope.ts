// lib/vendors/vendor-scope.ts
//
// VENDOR SCOPE MODEL (round 37) — "agents and teams can invite vendors and
// charge them also."
//
// Two lanes, one scope vocabulary (brokerage | team | agent):
//
//   INVITES — inviteVendorToPlatformAction was ALREADY open to every tier
//     (round 15: broker/admin/team_lead/agent). What was missing is
//     ATTRIBUTION: the vendor row now records WHO brought the vendor
//     (vendors.invited_by_user_id — first inviter wins) and the inviter's team
//     (vendors.invited_by_team_id) — migration 1106. vendor_invitations.invited_by
//     already recorded the inviter per-invitation; the vendor-row stamp makes
//     "THEIR vendors" a queryable fact.
//
//   CHARGES — issueVendorCharge (app/actions/vendor-payments.ts) is the ONE
//     tenant→vendor billing lane (billed_to='vendor', migration 1104 vocabulary).
//     Brokerage leadership (broker/admin/team_lead) may charge ANY brokerage
//     vendor; an AGENT may charge only vendors attributed to them (their own
//     invite, or their team's). Every charge carries a zero-amount typed
//     attribution entry in line_items (the premium-placement typed-line-item
//     idiom) so the ledger records which scope raised it — same table, same
//     rows, so brokerage admins see agent/team-raised charges with no forks.
//
// PREMIUM PLACEMENT VERDICT (documented, not faked): placement stays
// brokerage-level — see PREMIUM_PLACEMENT_SCOPE_VERDICT below.
//
// Pure sections are unit-tested by scripts/vendor-scope-charging-simulator.ts;
// the live resolver takes a service client as a parameter (the
// lib/connections/accounting-scopes.ts idiom) so the simulator can stub it.

import type { createServiceClient } from "@/lib/supabase/service"
import { TENANT_COMMERCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

type ServiceClient = ReturnType<typeof createServiceClient>

// ─── Scope vocabulary (pure) ─────────────────────────────────────────────────

export type VendorActorScope = "brokerage" | "team" | "agent"

/** Roles that may INVITE a vendor to the platform. THE source of truth, not a
 *  mirror of one: app/actions/vendor-invite.ts used to carry a parallel
 *  INVITE_ALLOWED_ROLES set and now gates through `canInviteVendors` below, so
 *  this list cannot drift out of step with the action — there is nothing left to
 *  drift from. (Round 15 opened invites to every tier; round 37 added
 *  attribution, not new gates.) */
export const VENDOR_INVITE_ROLES: ReadonlySet<string> = new Set([
  "broker", "broker_admin", "admin", "superadmin", "team_lead", "agent",
])

/** Roles that may charge ANY vendor in the brokerage (the round-36½ admin
 *  lane). Agents are deliberately absent — they go through the
 *  their-vendor attribution gate instead. */
// DERIVED from the ONE tenant-admin roster, not retyped beside it. The
// admin-class roles come from lib/auth/resolve-user-role.ts and change only
// there. `superadmin` is added EXPLICITLY and only here: it is a PLATFORM
// identity, deliberately absent from the tenant roster, and this lane admits it
// on purpose — scripts/vendor-scope-charging-simulator.ts asserts it.
//
// THE PARENT IT SPREADS IS TENANT_COMMERCE_ADMIN_USER_TYPES, NOT THE FULL
// TENANT ROSTER, and the difference is one role. The owner's 2026-09-04 ruling
// added `compliance_officer` to the tenant admin roster; this lane CHARGES —
// it puts money on a vendor's account against the brokerage's ledger — and a
// widening of the ADMIN roster must not become a widening of who may spend.
// The commerce tier keeps `team_lead`, so nothing this lane already admitted is
// revoked; only the new role is held out, at the tier that names why.
export const VENDOR_CHARGE_ADMIN_ROLES: ReadonlySet<string> = new Set([
  ...TENANT_COMMERCE_ADMIN_USER_TYPES,
  "superadmin",
])

export function canInviteVendors(userType: string | null | undefined): boolean {
  return VENDOR_INVITE_ROLES.has(userType ?? "")
}

/** Pure: which charge scope a caller acts under.
 *    · leads a team            → team  (charge attributed to the team)
 *    · agent (member or solo)  → agent (personal attribution, team recorded)
 *    · any admin role          → brokerage
 *  A team LEAD who also has an admin user_type still attributes as team when
 *  they lead one — the charge is the team's revenue story. */
export function vendorChargeScopeForActor(args: {
  userType: string
  ledTeamId: string | null
  membershipTeamId: string | null
}): { scope: VendorActorScope; teamId: string | null } {
  if (args.ledTeamId) return { scope: "team", teamId: args.ledTeamId }
  if (args.userType === "agent") return { scope: "agent", teamId: args.membershipTeamId }
  return { scope: "brokerage", teamId: null }
}

// ─── Charge attribution (pure — the typed line-item idiom) ───────────────────
//
// vendor_invoices has no metadata column (migration 1000), and premium
// placement already established the pattern of typed entries inside the
// line_items JSONB (findPlacementItem in lib/vendors/premium-placement.ts).
// Attribution is a ZERO-AMOUNT typed entry: subtotal/total math (sum of
// `amount`) is untouched, and `.contains("line_items", ...)` can query it.

export const CHARGE_ATTRIBUTION_TYPE = "charge_attribution" as const

export interface VendorChargeAttribution {
  type: typeof CHARGE_ATTRIBUTION_TYPE
  scope: VendorActorScope
  /** users.id of the person who raised the charge. */
  user_id: string
  /** teams.id when the raiser leads/belongs to a team (led team wins). */
  team_id?: string | null
  description: string
  quantity: 0
  unitPrice: 0
  /** MUST stay 0 — attribution never changes invoice totals. */
  amount: 0
}

export function buildChargeAttribution(args: {
  scope: VendorActorScope
  userId: string
  teamId?: string | null
}): VendorChargeAttribution {
  return {
    type: CHARGE_ATTRIBUTION_TYPE,
    scope: args.scope,
    user_id: args.userId,
    team_id: args.teamId ?? null,
    description: `Raised by ${args.scope}`,
    quantity: 0,
    unitPrice: 0,
    amount: 0,
  }
}

export function findChargeAttribution(lineItems: unknown): VendorChargeAttribution | null {
  if (!Array.isArray(lineItems)) return null
  const item = lineItems.find(
    (li: any) =>
      li && typeof li === "object" &&
      li.type === CHARGE_ATTRIBUTION_TYPE &&
      typeof li.user_id === "string"
  )
  return (item as VendorChargeAttribution) ?? null
}

// ─── "THEIR vendors" gate (pure) ─────────────────────────────────────────────

/** Pure: may an AGENT charge this vendor? True only when the vendor is
 *  attributed to them personally or to their team (migration 1106 columns).
 *  Unattributed vendors are the brokerage's — admins charge those. */
export function agentMayChargeVendor(
  vendor: { invitedByUserId: string | null; invitedByTeamId: string | null },
  caller: { userId: string; teamId: string | null },
): boolean {
  if (vendor.invitedByUserId && vendor.invitedByUserId === caller.userId) return true
  if (vendor.invitedByTeamId && caller.teamId && vendor.invitedByTeamId === caller.teamId) return true
  return false
}

/** Pure: may this caller mark a vendor charge paid / act on it after issue?
 *  Admin roles manage any brokerage charge; an agent only one they raised
 *  (attribution user_id match — never someone else's assertion of collection). */
export function canManageVendorCharge(args: {
  userType: string
  callerUserId: string
  attribution: VendorChargeAttribution | null
}): boolean {
  // VENDOR_CHARGE_ADMIN_ROLES, not the bare tenant-admin predicate: this lane
  // deliberately admits platform staff too, and that Set is DERIVED from the one
  // tenant roster plus an explicit `superadmin` (see its declaration above), so
  // there is still a single definition of who the five admin-class roles are.
  if (VENDOR_CHARGE_ADMIN_ROLES.has(args.userType)) return true
  if (args.userType !== "agent") return false
  return !!args.attribution && args.attribution.user_id === args.callerUserId
}

// ─── Premium placement — documented scope verdict ────────────────────────────

/** Premium placement stays BROKERAGE-level. This is a verdict, not a gap:
 *  markPlacementPaid flips vendors.{preferred, display_priority,
 *  visible_in_portal} — brokerage-wide flags every member of the brokerage
 *  (and the contact portal) sees. There is no team- or agent-scoped directory
 *  row to feature, so a "team placement" would fake a scope the directory
 *  cannot represent. Agents/teams monetize their vendors through the general
 *  charge lane (issueVendorCharge) instead. */
/** @ownerRuled a documented scope VERDICT (above): markPlacementPaid flips brokerage-wide flags and no team/agent placement surface exists to scope into, so nothing at runtime branches on the scope; the pair exists so scripts/vendor-scope-charging-simulator.ts (and doc-kernel) can hold the verdict against the code that writes the flags. */
export const PREMIUM_PLACEMENT_SCOPE = "brokerage" as const
/** @ownerRuled the verdict's own sentence — see PREMIUM_PLACEMENT_SCOPE. */
export const PREMIUM_PLACEMENT_SCOPE_VERDICT =
  "Premium placement remains brokerage-level: it flips brokerage-wide vendor placement flags (preferred / display_priority / visible_in_portal) that the whole brokerage and the contact portal read — there is no team- or agent-scoped directory surface to feature into. Agents and teams charge their vendors through the general vendor-charge lane instead."

// ─── Live: resolve the caller's vendor actor scope ───────────────────────────

/** Resolve led team (teams.team_lead_id = users.id — NEVER agents.id, see
 *  lib/identity/policy-scope.ts) and membership team (agents.team_id) for a
 *  caller, then fold into the pure scope rule. Service client is a parameter
 *  so the simulator can stub it. */
export async function resolveVendorActorScope(
  svc: ServiceClient,
  args: { userId: string; userType: string; brokerageId: string },
): Promise<{ scope: VendorActorScope; teamId: string | null; ledTeamId: string | null; membershipTeamId: string | null }> {
  let ledTeamId: string | null = null
  let membershipTeamId: string | null = null
  try {
    const { data: led } = await svc
      .from("teams")
      .select("id")
      .eq("team_lead_id", args.userId)
      .eq("brokerage_id", args.brokerageId)
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle()
    ledTeamId = (led as { id: string } | null)?.id ?? null
  } catch { /* fail-closed: no led team */ }
  try {
    const { data: agentRow } = await svc
      .from("agents")
      .select("team_id")
      .eq("user_id", args.userId)
      .eq("brokerage_id", args.brokerageId)
      .maybeSingle()
    membershipTeamId = (agentRow as { team_id: string | null } | null)?.team_id ?? null
  } catch { /* fail-closed: no membership */ }

  const { scope, teamId } = vendorChargeScopeForActor({
    userType: args.userType,
    ledTeamId,
    membershipTeamId,
  })
  return { scope, teamId, ledTeamId, membershipTeamId }
}

// ─── THE SPONSORING OFFICE (wave 159 resume, lane 159A1 — owner ruling OC-10, canaries 32/33) ─────────────────────────────
// "Vendor earnings are visible at the sponsoring office; owner/finance see the tenant aggregate; the vendor sees only their own;
// an unrelated office sees nothing." The sponsor is vendors.sponsor_location_id (m1365, OWNER SQL PACKET — NOT APPLIED), written
// by recordVendorSponsorOffice below (the inviter's office, first sponsor wins). LIVE READ 2026-12-07:
// no vendor table carries an office/location/sponsor column today, so until m1365 is applied `recorded` is false and every
// reader FAILS CLOSED: sponsor unknown → only a tenant-wide books seat (the owner of record, a tenant grant, finance — or every
// books seat of a tenant with fewer than two offices) sees the earnings. Tenant-pinned; a refused read refuses.

export type VendorSponsorRead =
  | { ok: true; recorded: boolean; byVendor: Map<string, string | null> }
  | { ok: false; error: string }

/** The sponsoring office of each of the tenant's vendors (or of the named ones). `recorded: false` = m1365 not applied. */
export async function readVendorSponsorOffices(svc: ServiceClient, brokerageId: string, vendorIds?: readonly string[]): Promise<VendorSponsorRead> {
  if (!brokerageId) return { ok: false, error: "The vendor's brokerage could not be confirmed." }
  // Both reads name their columns LITERALLY so test:schema-drift checks them against the snapshot (the first is drift until m1365
  // is applied and the snapshot regenerated — the guard is meant to see it, not be stepped around).
  const named = vendorIds && vendorIds.length > 0 ? [...vendorIds] : null
  const sponsored = (svc as any).from("vendors").select("id, sponsor_location_id").eq("brokerage_id", brokerageId)
  const { data, error } = await (named ? sponsored.in("id", named) : sponsored)
  if (error) {
    const code = String((error as { code?: string }).code ?? "")
    if ((code === "42703" || code === "PGRST204") && /sponsor_location_id/.test(String((error as { message?: string }).message ?? ""))) {
      const ids = (svc as any).from("vendors").select("id").eq("brokerage_id", brokerageId)
      const { data: plain, error: plainErr } = await (named ? ids.in("id", named) : ids)
      if (plainErr) return { ok: false, error: "The tenant's vendors could not be read." }
      return { ok: true, recorded: false, byVendor: new Map(((plain ?? []) as Array<{ id: string }>).map((v): [string, string | null] => [v.id, null])) }
    }
    return { ok: false, error: "The vendors' sponsoring offices could not be read." }
  }
  return { ok: true, recorded: true, byVendor: new Map(((data ?? []) as Array<{ id: string; sponsor_location_id: string | null }>).map((v): [string, string | null] => [v.id, v.sponsor_location_id ?? null])) }
}

export type VendorSponsorWrite =
  | { ok: true; outcome: "recorded"; locationId: string }
  | { ok: true; outcome: "already_sponsored" | "inviter_has_no_office"; locationId: null }
  | { ok: true; outcome: "not_recorded_yet"; locationId: null; note: string }
  | { ok: false; error: string }

/** THE WRITER of the sponsoring office — the reader's other half, in the same module. The inviter's office becomes the vendor's
 *  sponsor: the inviting (else owning) team's office, else the inviter's own office pin (lib/kernel/resolve-user-office.ts
 *  resolveRecordOffice), inside the vendor's OWN tenant. The first sponsor wins (`.is("sponsor_location_id", null)`), and the
 *  update is selected and counted, so "already sponsored" is told apart from "written". Until the owner applies m1365 the column
 *  is absent and PostgREST refuses the whole update (PGRST204; 42703 from a read) — that answer is returned as `not_recorded_yet`
 *  in words, never swallowed and never fatal to the caller. Called by app/actions/vendor-invite.ts on every invitation and
 *  acceptance. */
export async function recordVendorSponsorOffice(
  svc: ServiceClient,
  args: { vendorId: string; invitedByUserId: string; invitedByTeamId: string | null },
): Promise<VendorSponsorWrite> {
  const { data: v, error: vErr } = await svc.from("vendors").select("brokerage_id").eq("id", args.vendorId).maybeSingle()
  if (vErr) return { ok: false, error: "The vendor could not be read, so its sponsoring office was not recorded." }
  const brokerageId = (v as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  if (!brokerageId) return { ok: false, error: "The vendor's brokerage could not be confirmed, so its sponsoring office was not recorded." }
  const { data: inviterAgent, error: agentErr } = await svc.from("agents").select("id").eq("user_id", args.invitedByUserId).eq("brokerage_id", brokerageId).maybeSingle()
  if (agentErr) return { ok: false, error: "The inviter could not be read, so the vendor's sponsoring office was not recorded." }
  const { resolveRecordOffice } = await import("@/lib/kernel/resolve-user-office")
  let office = await resolveRecordOffice(svc, brokerageId, { teamId: args.invitedByTeamId, agentId: (inviterAgent as { id?: string } | null)?.id ?? null })
  if (office.ok && !office.locationId) {
    const { data: u, error: uErr } = await svc.from("users").select("location_id").eq("id", args.invitedByUserId).eq("brokerage_id", brokerageId).maybeSingle()
    office = uErr ? { ok: false, error: uErr.message } : { ok: true, locationId: (u as { location_id?: string | null } | null)?.location_id ?? null, teamId: office.teamId }
  }
  if (!office.ok) return { ok: false, error: `The inviter's office could not be read (${office.error}), so the vendor's sponsoring office was not recorded.` }
  if (!office.locationId) return { ok: true, outcome: "inviter_has_no_office", locationId: null }
  const { data: written, error } = await (svc as any).from("vendors").update({ sponsor_location_id: office.locationId })
    .eq("id", args.vendorId).eq("brokerage_id", brokerageId).is("sponsor_location_id", null).select("id")
  if (error) {
    const code = String((error as { code?: string }).code ?? "")
    if ((code === "PGRST204" || code === "42703") && /sponsor_location_id/.test(String((error as { message?: string }).message ?? ""))) {
      return { ok: true, outcome: "not_recorded_yet", locationId: null, note: "The vendor's sponsoring office is not recorded yet in this workspace — owner action pending (m1365). Only the tenant owner and finance see this vendor's earnings until it is." }
    }
    return { ok: false, error: "The vendor's sponsoring office could not be written." }
  }
  return ((written ?? []) as unknown[]).length > 0 ? { ok: true, outcome: "recorded", locationId: office.locationId } : { ok: true, outcome: "already_sponsored", locationId: null }
}

// ─── WHO MAY SET A VENDOR'S CONTACT ACCESS LEVEL (wave 159, lane 159A1 — review finding R2E-06) ──────────────────────────────
// The gate was the tenant-admin roster alone, with no reach: a team lead, an office broker or a compliance officer could open the
// WHOLE tenant's contacts (name, e-mail, phone) to an outside vendor. OWNER RULE: "tenant-wide vendor access is a tenant-owner-
// of-record act (and the tenant finance/commerce tier only if your existing sponsoring-office rule already says so); an office
// broker may set a vendor's access only for the office that sponsors the vendor and never to a tenant-wide level; a team lead for
// their team only; a compliance officer never." No second resolver — this composes the ones already here:
//   · TENANT-WIDE (the paid bench-wide level): the sponsoring-office rule asked of the tenant's own account — lib/auth/
//     agent-work-oversight.ts assertOfficeBillingReach with `locationId: null`, which admits a books seat (never a team lead, m472)
//     only with the TENANT record scope (the owner of record, a tenant leadership grant, or a tenant with fewer than two active
//     offices — the rule getVendorEarningsSummary already applies). An office broker of a multi-office tenant is refused.
//   · ONE VENDOR'S ACCESS, NOT TENANT-WIDE (closing door 2): the same rule asked of the vendor's SPONSORING office
//     (readVendorSponsorOffices — an unrecorded sponsor is the tenant account's, so an office broker is refused until it is).
//   · A TEAM LEAD: the vendor their own team brought or owns (vendors.invited_by_team_id / team_id = the team resolveVendorActorScope
//     says they lead); never tenant-wide.
//   · A COMPLIANCE OFFICER: never — setting a vendor's reach is neither a compliance correction nor a campaign act.
// Fail closed: every refused read refuses, in words.

export type VendorAccessLevelReach =
  | { ok: true; basis: string; scope: "tenant" | "sponsoring_office" | "team" }
  | { ok: false; error: string; unreadable?: true }

export async function assertVendorAccessLevelReach(
  svc: ServiceClient,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  req: { vendorId: string; tenantWide: boolean },
): Promise<VendorAccessLevelReach> {
  if (!viewer.userId || !viewer.brokerageId || !req.vendorId) return { ok: false, error: "Your seat or the vendor could not be confirmed." }
  const { toCanonicalRole } = await import("@/lib/security/types")
  const seat = String(viewer.userType ?? "").toLowerCase()
  const role = toCanonicalRole(seat)
  if (role === "compliance_officer") {
    return { ok: false, error: "A compliance officer does not set a vendor's contact access — the tenant owner, finance, or the vendor's sponsoring office or team does." }
  }
  if (role === "team_lead") {
    if (req.tenantWide) return { ok: false, error: "A team lead sets contact access only for their own team's vendors — never bench-wide across the brokerage. Ask the tenant owner or finance." }
    const actor = await resolveVendorActorScope(svc, { userId: viewer.userId, userType: "team_lead", brokerageId: viewer.brokerageId })
    if (!actor.ledTeamId) return { ok: false, error: "Your team could not be confirmed, so this vendor's access was not changed." }
    const { data: v, error } = await svc.from("vendors").select("invited_by_team_id, team_id").eq("id", req.vendorId).eq("brokerage_id", viewer.brokerageId).maybeSingle()
    if (error) return { ok: false, error: "The vendor's team could not be read — nothing was changed.", unreadable: true }
    const row = v as { invited_by_team_id?: string | null; team_id?: string | null } | null
    if (row && (row.invited_by_team_id === actor.ledTeamId || row.team_id === actor.ledTeamId)) return { ok: true, basis: "team lead — a vendor their team brought or owns", scope: "team" }
    return { ok: false, error: "This vendor is not your team's — its access is set by the office that sponsors it, the tenant owner or finance." }
  }
  let sponsorOffice: string | null = null
  if (!req.tenantWide) {
    const sponsor = await readVendorSponsorOffices(svc, viewer.brokerageId, [req.vendorId])
    if (!sponsor.ok) return { ok: false, error: `${sponsor.error} Nothing was changed.`, unreadable: true }
    sponsorOffice = sponsor.byVendor.get(req.vendorId) ?? null
  }
  const { assertOfficeBillingReach } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOfficeBillingReach(svc, { userId: viewer.userId, brokerageId: viewer.brokerageId, userType: seat }, { locationId: sponsorOffice, act: "read" })
  if (!reach.ok) {
    if ("unreadable" in reach && reach.unreadable) return { ok: false, error: `${reach.error} Nothing was changed.`, unreadable: true }
    if (req.tenantWide) return { ok: false, error: "Bench-wide contact access opens every client in the brokerage to an outside vendor — only the tenant owner or finance sets it. An office broker sets access only for a vendor their office sponsors." }
    return { ok: false, error: sponsorOffice
      ? "This vendor is sponsored by an office outside your assignment — its access is set by that office's broker, the tenant owner or finance."
      : "This vendor's sponsoring office is not recorded — its access is set by the tenant owner or finance only." }
  }
  return { ok: true, basis: reach.basis, scope: reach.tenantWide ? "tenant" : "sponsoring_office" }
}

/**
 * THE SPONSORING OFFICE'S REACH OVER ONE VENDOR'S MONEY (lane 159A1's OC-10 rule — "vendor earnings to be visible per office that
 * sponsors the vendor" — lifted HERE, beside its reader, by lane 159F1 so every door that touches a vendor's money asks ONE
 * question: the earnings view and the payout (app/actions/vendor-payments.ts, finding R2A-04) and the staff-entered invoice
 * (app/actions/multi-persona.ts submitVendorInvoice, finding R3-01)). The vendor's sponsor (readVendorSponsorOffices) judged by
 * the office-billing rule (lib/auth/agent-work-oversight.ts assertOfficeBillingReach, act "read"): a tenant-wide books seat
 * reaches every vendor; an office broker only a vendor their office sponsors; an unrecorded sponsor (m1365 not applied, or no
 * inviter office) is the tenant account's — owner / finance only; a team lead is not a books seat and reaches none.
 * Fail closed: a refused read refuses (`unreadable` names which read). `sponsorOffice` lets a caller word its own refusal.
 */
export async function assertVendorSponsorReach(
  svc: ServiceClient,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  vendorId: string,
): Promise<{ ok: true; tenantWide: boolean } | { ok: false; error: string; unreadable: "sponsor" | "office" | null; sponsorOffice: string | null }> {
  const sponsor = await readVendorSponsorOffices(svc, viewer.brokerageId, [vendorId])
  if (!sponsor.ok) return { ok: false, error: sponsor.error, unreadable: "sponsor", sponsorOffice: null }
  const sponsorOffice = sponsor.byVendor.get(vendorId) ?? null
  const { assertOfficeBillingReach } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOfficeBillingReach(svc as never, viewer, { locationId: sponsorOffice, act: "read" })
  if (reach.ok) return { ok: true, tenantWide: reach.tenantWide }
  return { ok: false, error: reach.error, unreadable: "unreadable" in reach && reach.unreadable === true ? "office" : null, sponsorOffice }
}
