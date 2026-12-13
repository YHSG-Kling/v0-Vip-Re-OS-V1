/**
 * lib/auth/contact-access.ts
 *
 * Canonical "is the caller allowed to read/act on this contact?" gate. Single source of truth used
 * by:
 *   - `app/actions/contact-quick-actions.ts` server actions (write-side enforcement)
 *   - `app/actions/contacts/update-addressing.ts`, `app/actions/contacts/last-promise.ts`,
 *     `app/actions/strategy-session.ts`, `app/actions/convert-outside-inquiry.ts` (write-side)
 *   - `app/crm/contacts/[contactId]/page.tsx` (read-side defense-in-depth on the consolidated
 *      contact detail page — passes `intent: "read"`)
 *
 * The contact table's RLS policies already gate cross-brokerage reads — but every caller above
 * writes through the SERVICE client (RLS bypass), so THIS gate is the only gate on those lanes.
 *
 * ── ★ ACT-AS WRITE SEAM ★ (impersonation closure) ──────────────────────────────────────────────
 * This gate used to admit platform staff UNCONDITIONALLY — read or write, impersonating or not,
 * read_only grant or full. That made it a WRITE lane a read_only impersonation grant could use.
 * Closed:
 *   - The identity is resolved through getAgentContext(), which re-validates any impersonation
 *     grant against the live session row ON THIS CALL (never a stale flag).
 *   - While IMPERSONATING, the tree below is evaluated AS THE IMPERSONATED IDENTITY — the
 *     investigator inherits exactly that seat's authority over contacts and never exceeds it —
 *     and a write intent under anything but an active FULL grant is refused.
 *   - Platform staff NOT impersonating keep read access (the pre-existing read-side behaviour)
 *     but may no longer WRITE through this lane at all: staff writes into a tenant exist only
 *     through an active FULL act-as grant.
 *
 * `intent` defaults to "write" — fail closed. Read surfaces opt in explicitly.
 *
 * Authorization tree for tenant identities (unchanged):
 *   - assigned agent              → contacts.agent_id resolves to the effective agents.id
 *   - team lead                   → the Contacts of the teams they lead (resolveTeamLeadContactScope; wave 157)
 *   - tenant admins (wave 158)    → the roster minus team_lead / compliance_officer, inside their tenant AND office scope
 *   - coordinator / human ISA     → ONLY the Contacts explicitly assigned to them (wave 159 resume, owner ruling OC-5)
 *   - compliance officer          → tenant-wide (the documented reviewer exception)
 *   - anyone else                 → denied
 */
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { isPlatformStaffRole } from "@/lib/platform/platform-staff-roster"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { READ_ONLY_ACTING_ERROR } from "@/lib/platform/acting-context"
import { resolveTeamLeadContactScope, readAgentCurrentTeams } from "@/lib/auth/lead-visibility"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { resolveRecordGateScope, resolveRecordOffice, recordInScope } from "@/lib/kernel/resolve-user-office"
import { assertAssignedWork, assignedSeatOf } from "@/lib/auth/agent-work-oversight"

export interface ContactAccessRow {
  id:               string
  brokerage_id:     string | null
  agent_id:         string | null
  /** wave 157 (lane 157L): the team the contact is worked by — the team-lead branch reads it (owner ruling L4). */
  team_id?:         string | null
  /** wave 157 (lane 157L): the office the contact belongs to — the office-pinned coordinator branch reads it. */
  location_id?:     string | null
  email:            string | null
  mailing_address:  string | null
  mailing_city:     string | null
  mailing_state:    string | null
  mailing_zip:      string | null
}

export type ContactAccessResult =
  | {
      ok: true
      /** The EFFECTIVE user (the impersonated tenant identity when acting-as). */
      userId: string
      /** The REAL human for audit columns — the staff member when impersonating. */
      actorUserId: string
      contact: ContactAccessRow; /** WHY the gate admitted (wave 159, lane 159A0) — the contact edit door's seat class reads it. */ basis?: ContactAccessBasis
    }
  | { ok: false; error: string; /** "compliance_act": the compliance officer asked to WRITE without opting in — their door is Correct record. */ code?: "compliance_act" }

/** The words that send a compliance officer's ordinary write to the one compliance write (Correct record). */
export const COMPLIANCE_ACT_REFUSAL = "A compliance officer changes a contact through Correct record on the contact's screen, with a written reason and the version you opened — it is kept on the contact's audit trail. Nothing was changed."

// WAVE 157 (lane 157L, W157-28): `team_lead` / `team_leader` LEFT this roster. A team lead is not brokerage staff for
// contacts — owner ruling L4: a team lead sees the Contacts of the TEAMS THEY LEAD (teams.team_lead_id), and the whole
// tenant's only when the team IS the tenant (resolveTeamLeadContactScope's principal rule). Here they read every Contact in
// the brokerage, another team's included. They are now judged by that one scope, below, before this roster.
const TEAM_LEAD_USER_TYPES = new Set(["team_lead", "team_leader"])
// WAVE 158 (lane 158A — W157 §9 #10, owner 2026-12-03 "owners should be tenant wide and brokers should be per location"):
// broker / broker_owner LEFT this list and admin / broker_admin, which it never held (so they were refused outright), are
// admitted — all four through the roster below, judged by the ONE office scope. The roster is TENANT_ADMIN_USER_TYPES by
// NAMED SUBTRACTION (minus team_lead — judged above by its team; minus compliance_officer — the tenant-wide reviewer kept
// here), never a retyped list (CLAUDE.md §4).
const BROKERAGE_ROLES = new Set([
  "tc", "transaction_coordinator", "compliance_officer", "compliance_manager",
])
const RECORD_ADMIN_USER_TYPES: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead" && t !== "compliance_officer"))

// WAVE 159 RESUME (lane 159A3 — owner ruling OC-5, 2026-12-07, ADDENDUM §E: "A named transaction coordinator and human ISA
// may read/work the Contacts, Listings and Deals explicitly assigned to them, no adjacent team/office"). REVERSES wave 157's
// coordinator default (lane 157L, W157-28): a coordinator was brokerage-wide unless every active staff membership pinned them to
// an office or team (`coordinatorOfficeScope`, which read organization_members). That helper is DELETED — its survivor is
// lib/auth/agent-work-oversight.ts assertAssignedWork (the ONE resolver of a coordinator's / human ISA's assignments:
// contacts.tc_user_id; for the human ISA contacts.isa_user_id, OWNER SQL m1350 — NOT APPLIED, so an ISA is refused in words
// until it is). An office, a team or the tenant never admits an assigned seat. The seat test is A0's assignedSeatOf (any
// spelling toCanonicalRole maps to `tc`, or `isa`); the coordinator spellings stay named in BROKERAGE_ROLES above because this gate still
// judges them — now by assignment. compliance_officer / compliance_manager keep the documented reviewer exception (tenant-wide;
// lib/auth/deal-work-ownership.ts deriveDealWorkAccess adds `compliance_reviewer` on any deal of the tenant). Fail closed.
const isAssignedSeat = (userType: string | null | undefined): boolean => assignedSeatOf(userType) !== null

/**
 * Server-side gate: confirm the current caller is allowed to act on the given contact.
 * Returns the contact row on success so callers don't have to refetch.
 *
 * @param opts.intent "write" (default, fail-closed) or "read". Only a read intent
 *        admits a read_only impersonation grant or non-impersonating platform staff.
 * @param opts.complianceWrite R2B-02 (wave 159 follow-up 2, lane 159A0): a compliance officer's WRITE is refused by default
 *        (code "compliance_act", words pointing to Correct record) — a door that takes this gate's `ok` without reading the basis
 *        must never become an officer write. Only a door that IS the compliance write opts in, and it carries its own grant check
 *        (lib/auth/agent-work-oversight.ts withComplianceWrite). Census of opt-ins: none today (the correction does not call this gate).
 */
export async function assertCanActOnContact(
  contactId: string,
  opts?: { intent?: "read" | "write"; complianceWrite?: true },
): Promise<ContactAccessResult> {
  const intent = opts?.intent ?? "write"

  // Fresh resolution — getAgentContext re-validates any impersonation grant
  // against the live session row (ended_at/expires_at + staff roster) on every
  // call. Nothing here trusts a caller-supplied or cached flag.
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.userId) return { ok: false, error: "Unauthorized" }

  const actorUserId = ctx.impersonatorUserId ?? ctx.userId

  // read_only NEVER writes — refused before the contact is even looked up.
  if (intent === "write" && ctx.isImpersonating && ctx.impersonationMode !== "full") {
    return { ok: false, error: READ_ONLY_ACTING_ERROR }
  }

  const svc = createServiceClient()
  const { data: contact, error: contactError } = await svc
    .from("contacts")
    .select("id, brokerage_id, agent_id, team_id, location_id, email, mailing_address, mailing_city, mailing_state, mailing_zip")
    .eq("id", contactId)
    .maybeSingle()

  // supabase-js RESOLVES a failed query — "we could not look" is not "not there".
  if (contactError) return { ok: false, error: `Could not load that contact: ${contactError.message}` }
  if (!contact) return { ok: false, error: "Contact not found" }
  const c = contact as ContactAccessRow

  if (!ctx.isImpersonating) {
    // Platform staff pass — READ ONLY. The staff write lane into a tenant exists
    // only through an active FULL act-as grant (handled below via the
    // impersonated identity), never through raw staff identity.
    const { data: profile, error: profileError } = await svc
      .from("users")
      .select("user_type, platform_role")
      .eq("id", ctx.userId)
      .maybeSingle()
    if (profileError) return { ok: false, error: `Could not resolve your identity: ${profileError.message}` }
    const isStaff =
      isPlatformStaffRole((profile as { platform_role?: string | null } | null)?.platform_role)
    if (isStaff) {
      if (intent === "read") return { ok: true, userId: ctx.userId, actorUserId, contact: c, basis: "platform_staff_read" }
      return {
        ok: false,
        error: "Platform staff can only change tenant contacts while acting as the tenant with full access.",
      }
    }
  }

  // ── The tenant tree, evaluated on the EFFECTIVE identity ──────────────────
  // When impersonating (full grant for writes; full or read_only for reads),
  // ctx.userId/agentId/brokerageId/userType are the IMPERSONATED seat's own —
  // so the investigator can act on exactly the contacts that seat can act on.

  // Agent — must own the contact (contacts.agent_id is an agents.id).
  if (ctx.userType === "agent") {
    let agentId = ctx.agentId
    if (!agentId) {
      const { data: a, error: agentError } = await svc
        .from("agents").select("id").eq("user_id", ctx.userId).maybeSingle()
      if (agentError) return { ok: false, error: `Could not resolve your agent profile: ${agentError.message}` }
      agentId = (a as { id?: string } | null)?.id ?? null
    }
    if (agentId && c.agent_id === agentId) return { ok: true, userId: ctx.userId, actorUserId, contact: c, basis: "own" }
    return { ok: false, error: "Forbidden — not your contact" }
  }

  // Team lead — the Contacts of the teams they lead, in their own tenant (owner ruling L4; wave 157, lane 157L). The ONE
  // scope lib/auth/lead-visibility.ts resolveTeamLeadContactScope derives (teams.team_lead_id from the SESSION identity,
  // both membership sources, the lead's own agents row; brokerage-wide only when their team IS the tenant). A roster that
  // cannot be read refuses (fail closed, CLAUDE.md §4).
  if (ctx.userType && TEAM_LEAD_USER_TYPES.has(ctx.userType)) {
    if (!ctx.brokerageId || ctx.brokerageId !== c.brokerage_id) return { ok: false, error: "Forbidden" }
    const res = await resolveTeamLeadContactScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId })
    if (!res.ok) return { ok: false, error: "Your team could not be read — access to this contact is held until it can." }
    const scope = res.scope
    if (scope.kind === "brokerage") return { ok: true, userId: ctx.userId, actorUserId, contact: c, basis: "team" }
    if (scope.kind !== "team") return { ok: false, error: "Forbidden — this contact is worked by another team" }
    // TEAM TRANSFER (wave 159, round Z, lane ZA2 — ZL's CROSS-LANE 6, the team twin of the Z11 office transfer below): an
    // ASSIGNED contact belongs to the team its agent works on NOW. scope.agentIds is the led teams' CURRENT roster (both
    // membership sources), so the new team's lead is admitted the moment the agent moves. The stamp on the row (contacts.team_id,
    // written at conversion) is history, not reach: read first, it kept the OLD team's lead on every contact of an agent who had
    // moved. The stamp still decides an UNASSIGNED contact, and an assigned one whose agent is on no team at all.
    if (c.agent_id && scope.agentIds.includes(c.agent_id)) return { ok: true, userId: ctx.userId, actorUserId, contact: c, basis: "team" }
    if (c.agent_id) {
      const now = await readAgentCurrentTeams(svc, ctx.brokerageId, c.agent_id)
      if (!now.ok) return { ok: false, error: "This contact's team could not be read — access is held until it can." }
      if (now.teamIds.length > 0) return { ok: false, error: "Forbidden — this contact is worked by another team" }
    }
    if (c.team_id && scope.teamIds.includes(c.team_id)) return { ok: true, userId: ctx.userId, actorUserId, contact: c, basis: "team" }
    return { ok: false, error: "Forbidden — this contact is worked by another team" }
  }

  // Tenant owner / office broker / broker admin / admin — inside THEIR tenant AND their office scope (wave 158, lane 158A).
  // The scope is lib/kernel/resolve-user-office.ts resolveRecordGateScope (the one hierarchy rule): a tenant leadership grant,
  // or a tenant with fewer than two offices, is tenant-wide; otherwise the offices / teams a recorded grant names, plus the
  // admin's own Contacts. Any refused read refuses, in words.
  if (ctx.userType && RECORD_ADMIN_USER_TYPES.has(ctx.userType)) {
    if (!ctx.brokerageId || ctx.brokerageId !== c.brokerage_id) return { ok: false, error: "Forbidden" }
    const gate = await resolveRecordGateScope(svc as never, { userId: ctx.userId, brokerageId: ctx.brokerageId })
    if (!gate.ok) return { ok: false, error: "Your office assignment could not be read — access to this contact is held until it can." }
    if (gate.scope.kind === "tenant") return { ok: true, userId: ctx.userId, actorUserId, contact: c, basis: "office" }
    // Z11 OFFICE TRANSFER (wave 159, round Z, lane ZL): an ASSIGNED contact belongs to the office its agent works out of NOW —
    // the rule the list scope already applies (lib/auth/agent-work-oversight.ts judges a row by its owner agent's current office).
    // The stamp on the row (contacts.location_id, written at conversion) is history, not reach: read first, it kept the OLD
    // office's broker on every contact of an agent who had moved, while the new office's broker could not open them. The stamp
    // still decides an UNASSIGNED contact, and an assigned one whose agent has no office on record.
    const byAgent = c.agent_id ? await resolveRecordOffice(svc as never, ctx.brokerageId, { agentId: c.agent_id }) : null
    if (byAgent && !byAgent.ok) return { ok: false, error: "This contact's office could not be read — access is held until it can." }
    const office = byAgent && byAgent.ok && (byAgent.locationId || byAgent.teamId)
      ? byAgent
      : await resolveRecordOffice(svc as never, ctx.brokerageId, { locationId: c.location_id ?? null, teamId: c.team_id ?? null, agentId: c.agent_id })
    if (!office.ok) return { ok: false, error: "This contact's office could not be read — access is held until it can." }
    const ownWork = !!ctx.agentId && c.agent_id === ctx.agentId
    if (recordInScope(gate.scope, { locationId: office.locationId, teamId: office.teamId, ownWork })) return { ok: true, userId: ctx.userId, actorUserId, contact: c, basis: "office" }
    if (!office.locationId && !office.teamId) return { ok: false, error: "This contact is not assigned to any office — the tenant owner, or a broker the owner has given oversight of every office, can act on it." }
    return { ok: false, error: "Forbidden — this contact belongs to an office outside your assignment. The tenant owner can extend your oversight in Settings → Offices." }
  }

  // A transaction coordinator / human ISA — ONLY the Contacts explicitly assigned to them (OC-5; see isAssignedSeat above). Their
  // own agents row's Contacts (rare: a coordinator who also carries a book) stay their own work.
  if (ctx.userType && isAssignedSeat(ctx.userType)) {
    if (!ctx.brokerageId || ctx.brokerageId !== c.brokerage_id) return { ok: false, error: "Forbidden" }
    if (ctx.agentId && c.agent_id === ctx.agentId) return { ok: true, userId: ctx.userId, actorUserId, contact: c, basis: "own" }
    const assigned = await assertAssignedWork(svc as never, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, { kind: "contact", id: c.id })
    if (assigned.ok) return { ok: true, userId: ctx.userId, actorUserId, contact: c, basis: "assigned" }
    return { ok: false, error: assigned.error }
  }

  // The compliance officer in the contact's brokerage (the documented tenant-wide reviewer exception)
  if (ctx.userType && BROKERAGE_ROLES.has(ctx.userType) && ctx.brokerageId && ctx.brokerageId === c.brokerage_id) {
    // R2B-02: the reviewer exception READS tenant-wide; it never WRITES through a door that only asked "ok?" (see opts.complianceWrite).
    if (intent === "write" && opts?.complianceWrite !== true) return { ok: false, code: "compliance_act", error: COMPLIANCE_ACT_REFUSAL }
    return { ok: true, userId: ctx.userId, actorUserId, contact: c, basis: "compliance_review" }
  }

  return { ok: false, error: "Forbidden" }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE CONTACT EDIT DOOR'S SEAT AND FIELD RULE (wave 159 resume follow-up, lane 159A0). Owner rulings: an agent has FULL rights over
// THEIR contacts and none over another agent's (OC-6); a coordinator / human ISA works only the contacts assigned to them (OC-5);
// a team lead their teams'; an office broker their office's; the tenant owner the tenant; a compliance officer writes ONLY through
// lib/auth/agent-work-oversight.ts withComplianceWrite (act correct_contact_record, OC-4). WHO may write THIS contact is
// assertCanActOnContact above — the ONE reach primitive, never a second resolver. This adds the CLOSED field list per seat class.
// Identity, ownership, assignment, consent, suppression and type columns are never written here: each has its own door, and a
// key that is unknown, belongs to another door or to another seat refuses the WHOLE write in words — never silently dropped.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** WHY assertCanActOnContact admitted. */
export type ContactAccessBasis = "own" | "team" | "office" | "assigned" | "compliance_review" | "platform_staff_read"

/** "record": the contact's own agent, their team lead, an office broker or the tenant owner inside their scope.
 *  "assigned": a coordinator or human ISA on a contact assigned to them. */
export type ContactEditSeat = "record" | "assigned"

export const CONTACT_EDIT_FIELDS: Readonly<Record<ContactEditSeat, readonly string[]>> = {
  // The record's working fields — every column app/actions/contacts.ts updateContact declares, minus the type / persona and the
  // consent columns, which have their own doors.
  record: ["first_name", "last_name", "email", "phone", "status", "buyer_stage", "notes", "preferred_channel", "preferred_language"],
  // How to reach the person and the working notes — never the contact's pipeline (its status or buyer stage), which is its agent's.
  assigned: ["first_name", "last_name", "email", "phone", "notes", "preferred_channel", "preferred_language"],
}

/** Plain words for each editable field (a refusal names what the seat MAY change). */
const CONTACT_FIELD_WORDS: Readonly<Record<string, string>> = {
  first_name: "first name", last_name: "last name", email: "e-mail", phone: "phone", status: "status", buyer_stage: "buyer stage",
  notes: "notes", preferred_channel: "preferred channel", preferred_language: "preferred language",
}

/** Columns that have a door of their own — so the refusal can say where the change belongs. */
const CONTACT_FIELDS_WITH_THEIR_OWN_DOOR: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(agent_id|team_id|location_id)$/, "who works the contact (Reassign)"],
  [/^(tc_user_id|isa_user_id)$/, "its coordinator or ISA (the assignment control)"],
  [/^(id|contact_id|brokerage_id|user_id|contact_user_id|deleted_at|created_at|updated_at)$/, "its identity in the workspace (never editable)"],
  [/^(tcpa_.*|.*opt_out.*|opted_out.*|dnc_.*|.*_dnc_.*|call_stop.*|.*unsubscribe.*|.*suppress.*|.*consent.*)$/, "consent and opt-out choices (the consent controls)"],
  [/^(contact_type|contact_persona)$/, "its contact type or persona (the type control)"],
]

export type ContactEditRefusal = "nothing_named" | "own_door" | "unknown_field" | "out_of_reach" | "compliance_act" | "seat_fields"
export type ContactEditDecision =
  | { ok: true; seat: ContactEditSeat; fields: readonly string[]; basis: ContactAccessBasis; userId: string; actorUserId: string }
  | { ok: false; code: ContactEditRefusal; error: string }

const fieldWords = (fs: readonly string[]) => {
  const w = fs.map((f) => CONTACT_FIELD_WORDS[f] ?? "another field")
  return w.length > 1 ? `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}` : w.join("")
}

/**
 * May the SESSION write these keys on this contact through the ordinary edit door? `keys === null` is the PROBE (no field check):
 * the contact screen asks it so it shows only the controls the seat can use (no inert control). Fail closed: the keys are judged
 * first (a static list — it tells nobody anything about the record), then the reach, then the seat's own list.
 */
export async function authorizeContactEdit(contactId: string, keys: readonly string[] | null): Promise<ContactEditDecision> {
  const no = (code: ContactEditRefusal, error: string): ContactEditDecision => ({ ok: false, code, error })
  if (keys !== null) {
    const ks = [...new Set(keys.map(String))]
    if (ks.length === 0) return no("nothing_named", "Nothing to change was sent — nothing was changed.")
    const doors = [...new Set(ks.flatMap((k) => CONTACT_FIELDS_WITH_THEIR_OWN_DOOR.filter(([re]) => re.test(k)).map(([, w]) => w)))]
    if (doors.length > 0) return no("own_door", `This change asks to set ${doors.join("; ")} — each has its own control, never this edit. Nothing was changed.`)
    const editable = new Set([...CONTACT_EDIT_FIELDS.record, ...CONTACT_EDIT_FIELDS.assigned])
    if (ks.some((k) => !editable.has(k))) return no("unknown_field", "This change names something a contact edit cannot change. Nothing was changed.")
  }
  if (!contactId) return no("out_of_reach", "No contact was named — nothing was changed.")
  const gate = await assertCanActOnContact(contactId, { intent: "write" })
  if (!gate.ok) return no(gate.code === "compliance_act" ? "compliance_act" : "out_of_reach", gate.error)
  if (gate.basis === "compliance_review") return no("compliance_act", COMPLIANCE_ACT_REFUSAL)
  if (gate.basis !== "own" && gate.basis !== "team" && gate.basis !== "office" && gate.basis !== "assigned") return no("out_of_reach", "You cannot change this contact.")
  const seat: ContactEditSeat = gate.basis === "assigned" ? "assigned" : "record"
  const fields = CONTACT_EDIT_FIELDS[seat]
  if (keys !== null && keys.some((k) => !fields.includes(String(k)))) {
    return no("seat_fields", `A coordinator or ISA assigned to this contact can change its ${fieldWords(fields)} — its status and buyer stage stay with its agent. Nothing was changed.`)
  }
  return { ok: true, seat, fields, basis: gate.basis, userId: gate.userId, actorUserId: gate.actorUserId }
}
