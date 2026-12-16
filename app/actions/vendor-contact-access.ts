"use server"

/**
 * Vendor contact-scoped access management.
 *
 * Three write paths:
 *   - assignVendorToContactAction:    agent grants vendor access to a contact
 *   - revokeVendorContactAccessAction: any tenant admin revokes
 *   - setVendorAccessLevelAction:     tenant admin opens/closes DOOR 2 (the
 *                                     bench-wide vendors.access_level — lane 81E)
 *
 * Two read paths for the scoped vendor portal:
 *   - listVendorAssignedContactsAction: contacts the vendor can see this session
 *   - listVendorAssignedTransactionsAction: transactions the vendor is on
 *
 * RLS lockdown lives in migration 1059. These actions enforce business rules
 * (caller must belong to the same brokerage as the vendor+contact) BEFORE
 * trusting the DB layer — defense in depth.
 *
 * ── TWO DOORS, AND A VENDOR WITH NEITHER SEES NOTHING ────────────────────────
 *
 * OWNER RULING, verbatim:
 *
 *   "unless vendors are paying for contact access, a vendor is only able to
 *    access a contact if they are assigned to that contact"
 *
 *   DOOR 1  ASSIGNMENT — the default, free, per contact. The rows this file
 *           writes.
 *   DOOR 2  PAID CONTACT ACCESS — bench-wide within one tenant, spelled
 *           `vendors.access_level = 'brokerage_full_access'`.
 *
 * The note that used to sit here called door 2 a "future paid add-on" that
 * "commit-G will add". That was stale in both directions: the DOOR has existed
 * in the database since migration 1059 (public.vendor_has_contact_access is
 * `EXISTS(active unexpired assignment) OR brokerage_full_access within tenant`),
 * while the APPLICATION gate knew only about door 1 — so RLS and the business
 * gate disagreed about who may see a contact, and the read path below could not
 * show a vendor the contacts the database would have let it read.
 *
 * BOTH DOORS ARE NOW SPELLED IN ONE PLACE: lib/vendor/assignment-access.ts ::
 * vendorContactAccessVerdict. This file reads through it rather than
 * re-implementing the rule (§6). What is still deliberately NOT built here is
 * the BILLING for door 2 — what a tenant may charge for contact access needs the
 * owner's sign-off on price shape, and m549's single-platform-use trigger is not
 * weakened by anything in this file.
 *
 * The paid door buys REACH, NOT DEPTH: it confers `pii_basic`/`pii_full` only.
 * `transaction_docs` and `financial` stay assignment-only, because CLAUDE.md §5
 * rules that vendors see no financials but their own — a bought bench-wide
 * entitlement must not become a financial one. See PAID_ACCESS_GRANTED_SCOPES.
 */

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveActorNames } from "@/lib/kernel/actor-attribution"
import { revalidatePath } from "next/cache"
import { readRoleGrants, selectVendorId } from "@/lib/auth/role-grants"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { assertOverseesAgentWork, resolveAgentWorkListScope } from "@/lib/auth/agent-work-oversight"
import { loadDealWorkAccess } from "@/lib/auth/deal-work-ownership"
import { withActionLedger } from "@/lib/kernel/action-ledger"
import {
  PAID_CONTACT_ACCESS_LEVEL,
  VENDOR_ACCESS_LEVELS,
  GATED_VENDOR_ACCESS_LEVELS,
  readPaidContactAccessEvidence,
  type VendorAccessDoor,
  type VendorAccessLevel,
} from "@/lib/vendor/assignment-access"
import { assertVendorAccessLevelReach } from "@/lib/vendors/vendor-scope"

// SCOPE LADDER (kept inline — admits agent/tc tiers): 'superadmin' removed —
// dead as users.user_type (0 live rows); broker_owner added — storable seat
// that owns the brokerage. (REVOKE_ALLOWED_ROLES below keeps its documented
// explicit 'superadmin' platform lane untouched.)
const ASSIGN_ALLOWED_ROLES = new Set([
  "broker", "broker_owner", "broker_admin", "admin", "team_lead", "agent", "tc",
])

// DERIVED from the ONE tenant-admin roster; `superadmin` added explicitly
// because this lane admits platform staff on purpose.
const REVOKE_ALLOWED_ROLES = new Set([...TENANT_ADMIN_USER_TYPES, "superadmin"])

/** vendor_contact_assignments.scope CHECK vocabulary, verified against the live
 *  database. Mirrors VendorAccessScope in lib/vendor/assignment-access.ts. */
const VENDOR_ACCESS_SCOPES = ["pii_basic", "pii_full", "transaction_docs", "financial"] as const

async function requireBrokerageMember(allowed: Set<string>): Promise<
  | { ok: true; userId: string; brokerageId: string; userType: string }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }
  const { data, error } = await supabase
    .from("users")
    .select("user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  // A refused seat read must not read as "no brokerage" (CLAUDE.md §3) — say it.
  if (error) return { ok: false, error: "Your seat could not be read right now." }
  if (!data?.brokerage_id) return { ok: false, error: "Brokerage not configured" }
  if (!allowed.has(data.user_type ?? "")) return { ok: false, error: "Forbidden" }
  return { ok: true, userId: user.id, brokerageId: data.brokerage_id, userType: data.user_type }
}

// ── ASSIGN ───────────────────────────────────────────────────────────────────

export interface AssignVendorContactInput {
  vendorId:       string
  contactId:      string
  transactionId?: string
  scope?:         "pii_basic" | "pii_full" | "transaction_docs" | "financial"
  expiresAt?:     string
  notes?:         string
}

export interface AssignVendorContactResult {
  ok:           boolean
  error?:       string
  assignmentId?: string
}

export async function assignVendorToContactAction(
  input: AssignVendorContactInput,
): Promise<AssignVendorContactResult> {
  const auth = await requireBrokerageMember(ASSIGN_ALLOWED_ROLES)
  if (!auth.ok) return auth

  // Vocabulary gate — vendor_contact_assignments.scope carries a CHECK constraint
  // (verified against the live schema: pii_basic | pii_full | transaction_docs |
  // financial). A value outside it is rejected by the column, and the scope is the
  // least-privilege dial assertVendorAssignedToContact reads, so a silent default
  // would be a silent privilege change.
  const scope = input.scope ?? "pii_basic"
  if (!(VENDOR_ACCESS_SCOPES as readonly string[]).includes(scope)) {
    return { ok: false, error: `Unknown scope — must be one of: ${VENDOR_ACCESS_SCOPES.join(", ")}` }
  }
  // An expiry in the past would grant access that is already dark — the vendor
  // portal filters on expires_at, so this silently produces a dead grant.
  let expiresAt: string | null = null
  if (input.expiresAt) {
    const t = Date.parse(input.expiresAt)
    if (Number.isNaN(t)) return { ok: false, error: "Expiry date is not a valid timestamp" }
    if (t <= Date.now()) return { ok: false, error: "Expiry must be in the future — that grant would already be expired" }
    expiresAt = new Date(t).toISOString()
  }

  const svc = createServiceClient()

  // Sanity: vendor + contact must belong to caller's brokerage. Refusing
  // cross-tenant grants here even though RLS would, because this reads through
  // the SERVICE client, which bypasses RLS entirely — the tenant boundary on
  // this path is these comparisons and nothing else. Errors are destructured:
  // a refused read resolving to `data: null` would otherwise read as
  // "vendor not found" and mask a real failure.
  const [vendorRes, contactRes] = await Promise.all([
    svc.from("vendors").select("id, brokerage_id, access_level").eq("id", input.vendorId).maybeSingle(),
    svc.from("contacts").select("id, brokerage_id, agent_id").eq("id", input.contactId).maybeSingle(),
  ])
  if (vendorRes.error)  return { ok: false, error: vendorRes.error.message }
  if (contactRes.error) return { ok: false, error: contactRes.error.message }
  const vendor  = vendorRes.data
  const contact = contactRes.data
  if (!vendor)  return { ok: false, error: "Vendor not found" }
  if (!contact) return { ok: false, error: "Contact not found" }
  if (vendor.brokerage_id  !== auth.brokerageId) return { ok: false, error: "Vendor belongs to another brokerage" }
  if (contact.brokerage_id !== auth.brokerageId) return { ok: false, error: "Contact belongs to another brokerage" }

  // Transaction is optional but must match brokerage if provided
  type DealContactsRow = { id: string; brokerage_id: string | null; contact_id?: string | null; buyer_contact_id?: string | null; seller_contact_id?: string | null }
  // A named type, not `typeof txRow`: the initial null narrows `typeof txRow` to null at the assignment, which made the row `never`.
  let txRow: DealContactsRow | null = null
  if (input.transactionId) {
    const { data: tx, error: txErr } = await svc
      .from("transactions")
      .select("id, brokerage_id, contact_id, buyer_contact_id, seller_contact_id")
      .eq("id", input.transactionId)
      .maybeSingle()
    if (txErr) return { ok: false, error: txErr.message }
    if (!tx) return { ok: false, error: "Transaction not found" }
    if (tx.brokerage_id !== auth.brokerageId) {
      return { ok: false, error: "Transaction belongs to another brokerage" }
    }
    txRow = tx as DealContactsRow
  }

  // WAVE 159 (lane 159A3, audit row assignVendorToContactAction:118): the role list said WHO may grant and never WHOSE
  // contact — an agent or a TC opened ANY tenant client's PII (up to `financial`) to an outside vendor, and a team lead or an
  // office broker any team's or office's. Now the grantor's REACH over the contact's agent (lib/auth/agent-work-oversight.ts
  // assertOverseesAgentWork — own book, led team, overseen office, tenant-wide), before any write. A TC owns no book: a TC is
  // admitted only on a deal they are EXPLICITLY assigned to (lib/auth/deal-work-ownership.ts loadDealWorkAccess assignedTc)
  // and only for a contact that deal names. A refused read refuses (fail closed).
  {
    const viewer = { userId: auth.userId, brokerageId: auth.brokerageId, userType: auth.userType }
    // WAVE 159 (lane 159X2, X2-04 — 159F2's ask): granting an outside vendor a client's details is a PARTY act on the contact, so
    // the reach is asked as act "deal" — the compliance officer's tenant-wide REVIEW reach no longer opens a client to a vendor.
    // (Revoking access below stays a review-reach act: cutting a vendor off a client's PII is the protective correction.)
    const reach = await assertOverseesAgentWork(svc as never, viewer, { agentId: (contact as { agent_id?: string | null }).agent_id ?? null }, "contact", { act: "deal" })
    if (!reach.ok) {
      if (reach.unreadable || auth.userType !== "tc" || !txRow) return { ok: false, error: reach.error }
      const onDeal = [txRow.contact_id, txRow.buyer_contact_id, txRow.seller_contact_id].includes(input.contactId)
      if (!onDeal) return { ok: false, error: "That contact is not on the deal you named — only the contact's agent or their broker can grant access." }
      const deal = await loadDealWorkAccess(svc as never, { userId: auth.userId, brokerageId: auth.brokerageId, userType: auth.userType, transactionId: txRow.id })
      if (!deal.ok) return { ok: false, error: "Your assignment on this deal could not be read, so nothing was granted." }
      if (!deal.assignedTc) return { ok: false, error: "You are not the coordinator assigned to this deal — only its agent, their broker or its assigned coordinator can grant access." }
    }
  }

  // Reactivate any prior revoked assignment for this (vendor, contact, tx)
  // OR insert fresh. The uq_vca_active unique index enforces "one active per
  // tuple" over COALESCE(transaction_id, all-zero uuid).
  //
  // BUG THIS REPLACES: the lookup used `.eq("transaction_id", null)`. PostgREST
  // renders that as `transaction_id=eq.null`, which matches NO rows — SQL NULL
  // is never equal to anything. So for the common contact-level grant (no
  // transaction) the reactivate branch was unreachable: every re-grant fell
  // through to INSERT and collided with uq_vca_active, and re-granting a
  // previously revoked vendor failed with a raw unique-violation.
  let existingQ = svc
    .from("vendor_contact_assignments")
    .select("id, status")
    .eq("brokerage_id", auth.brokerageId)
    .eq("vendor_id", input.vendorId)
    .eq("contact_id", input.contactId)
  existingQ = input.transactionId
    ? existingQ.eq("transaction_id", input.transactionId)
    : existingQ.is("transaction_id", null)
  // Newest first + limit(1): uq_vca_active only constrains ACTIVE rows, so this
  // tuple can legitimately hold several revoked rows. maybeSingle() would throw
  // on those instead of reusing one.
  const { data: existingRows, error: existingErr } = await existingQ
    .order("status", { ascending: true })   // 'active' sorts before 'expired'/'revoked'
    .order("granted_at", { ascending: false })
    .limit(1)
  if (existingErr) return { ok: false, error: existingErr.message }
  const existing = existingRows?.[0] ?? null

  let assignmentId: string
  let reactivated = false

  if (existing && existing.status === "active") {
    assignmentId = existing.id as string
  } else if (existing) {
    // Reactivate the prior revoked/expired row
    const { error, count } = await svc
      .from("vendor_contact_assignments")
      .update({
        brokerage_id:  auth.brokerageId,
        status:        "active",
        granted_at:    new Date().toISOString(),
        assigned_by:   auth.userId,
        revoked_at:    null,
        revoked_by:    null,
        revoke_reason: null,
        scope,
        expires_at:    expiresAt,
        notes:         input.notes ?? null,
      }, { count: "exact" })
      .eq("id", existing.id as string)
      .eq("brokerage_id", auth.brokerageId)
    if (error) return { ok: false, error: error.message }
    if ((count ?? 0) === 0) return { ok: false, error: "Could not reactivate the prior assignment — nothing was granted." }
    assignmentId = existing.id as string
    reactivated = true
  } else {
    const { data: inserted, error } = await svc
      .from("vendor_contact_assignments")
      .insert({
        brokerage_id:   auth.brokerageId,
        vendor_id:      input.vendorId,
        contact_id:     input.contactId,
        transaction_id: input.transactionId ?? null,
        assigned_by:    auth.userId,
        scope,
        status:         "active",
        expires_at:     expiresAt,
        notes:          input.notes ?? null,
      })
      .select("id")
      .single()
    if (error || !inserted) return { ok: false, error: error?.message ?? "Insert failed" }
    assignmentId = inserted.id as string
  }

  // Granting an outside party access to a client's PII is an auditable event.
  await sentinelWrite(svc, svc.from("audit_log").insert({
    after: {
      brokerage_id:   auth.brokerageId,
      vendor_id:      input.vendorId,
      contact_id:     input.contactId,
      transaction_id: input.transactionId ?? null,
      scope,
      expires_at:     expiresAt,
      reactivated,
    },
    user_id:     auth.userId,
    action:      "vendor_contact_access.granted",
    entity_type: "vendor_contact_assignment",
    entity_id:   assignmentId,
  }), { table: "audit_log", flow: "vendor_contact_access_granted_audit", brokerageId: auth.brokerageId, reason: "the assignment already landed (checked above); a lost audit echo is ledgered for the compliance digest" })

  revalidatePath("/dashboard/vendors")
  revalidatePath("/portal/vendor")
  return { ok: true, assignmentId }
}

// ── REVOKE ───────────────────────────────────────────────────────────────────

export async function revokeVendorContactAccessAction(params: {
  assignmentId: string
  reason?:      string
}): Promise<{ ok: boolean; error?: string }> {
  const auth = await requireBrokerageMember(REVOKE_ALLOWED_ROLES)
  if (!auth.ok) return auth

  const svc = createServiceClient()
  // WAVE 159 (lane 159A3, audit row revokeVendorContactAccessAction:278): the roster title alone let a team lead or an office
  // broker cut another team's or office's vendor off a client mid-deal. The grant is read inside the session tenant and the
  // revoker's REACH over its contact's agent is asked (assertOverseesAgentWork). The compliance officer keeps the power to cut
  // access — closing a door to a client's PII is the protective act their tenant-wide oversight exists for. A refused read
  // refuses; an unmatched grant falls through to the counted zero-row refusal below.
  {
    const { data: grant, error: grantErr } = await svc
      .from("vendor_contact_assignments")
      .select("id, contact_id")
      .eq("id", params.assignmentId)
      .eq("brokerage_id", auth.brokerageId)
      .maybeSingle()
    if (grantErr) return { ok: false, error: "The assignment could not be read, so access was NOT revoked." }
    if (grant) {
      const { data: c, error: cErr } = await svc
        .from("contacts")
        .select("agent_id")
        .eq("id", (grant as { contact_id: string }).contact_id)
        .eq("brokerage_id", auth.brokerageId)
        .maybeSingle()
      if (cErr) return { ok: false, error: "The assignment's contact could not be read, so access was NOT revoked." }
      const reach = await assertOverseesAgentWork(svc as never, { userId: auth.userId, brokerageId: auth.brokerageId, userType: auth.userType }, { agentId: (c as { agent_id?: string | null } | null)?.agent_id ?? null }, "contact")
      if (!reach.ok) return { ok: false, error: reach.error }
    }
  }
  // A REVOKE THAT MATCHED NO ROW MUST NEVER REPORT SUCCESS. postgrest resolves an
  // UPDATE that matches zero rows as a plain success, so without count:"exact"
  // this returned { ok: true } — and the operator walked away believing a vendor's
  // access to a client's PII had been cut when the grant was still live. Every
  // filter below can legitimately miss (wrong brokerage, already revoked, bad id),
  // which is precisely why the zero case has to be loud.
  const { error, count } = await svc
    .from("vendor_contact_assignments")
    .update({
      status:        "revoked",
      revoked_at:    new Date().toISOString(),
      revoked_by:    auth.userId,
      revoke_reason: params.reason ?? null,
    }, { count: "exact" })
    .eq("id", params.assignmentId)
    .eq("brokerage_id", auth.brokerageId)
    .eq("status", "active")

  if (error) return { ok: false, error: error.message }
  if ((count ?? 0) === 0) {
    return {
      ok: false,
      error: "No ACTIVE assignment matched — access was NOT revoked. It may already be revoked, or it belongs to another brokerage.",
    }
  }

  await sentinelWrite(svc, svc.from("audit_log").insert({
    after:       { brokerage_id: auth.brokerageId, assignment_id: params.assignmentId, revoke_reason: params.reason ?? null, revoked_by: auth.userId },
    user_id:     auth.userId,
    action:      "vendor_contact_access.revoked",
    entity_type: "vendor_contact_assignment",
    entity_id:   params.assignmentId,
  }), { table: "audit_log", flow: "vendor_contact_access_revoked_audit", brokerageId: auth.brokerageId, reason: "the revoke already landed (counted above); a lost audit echo is ledgered for the compliance digest" })

  revalidatePath("/dashboard/vendors")
  revalidatePath("/portal/vendor")
  return { ok: true }
}

// ── DOOR 2: THE BENCH-WIDE ACCESS LEVEL (lane 81E, 2026-09-24) ───────────────
//
// vendors.access_level had READERS (the verdict, the list below, RLS's
// vendor_has_contact_access) and NO WRITER anywhere under app/ or lib/ — so
// the paid door could only be opened by hand in the database, and the
// vocabulary module carried a tag saying so. This is the writer.
//
// WHO: the same roster that may REVOKE (tenant admins + the explicit platform
// lane) — opening every client record in the tenant to an outside party is a
// wider grant than any single assignment, so it is never an agent's call.
// AND WITH WHAT REACH (wave 159, R2E-06 — the roster alone let a team lead, an
// office broker or a compliance officer open the whole tenant): lib/vendors/
// vendor-scope.ts assertVendorAccessLevelReach — tenant-wide is the tenant
// owner's or finance's (tenant scope); an office broker sets only a vendor its
// office sponsors, a team lead only its team's vendor; a compliance officer never.
// WHAT: a level admitted by MEMBERSHIP in VENDOR_ACCESS_LEVELS (the live CHECK,
// so the refusal is a sentence rather than a check_violation supabase-js would
// resolve silently) AND in GATED_VENDOR_ACCESS_LEVELS (a level no gate reads —
// team_full_access — is refused by name rather than stored as a promise).
// The BILLING for this door is still not built here: what a tenant may charge
// a vendor for bench-wide access awaits the owner's sign-off on price shape
// (see the header) — this action records the entitlement a tenant chose to
// grant, audited with the reason they typed.

export interface SetVendorAccessLevelInput {
  vendorId:    string
  accessLevel: string
  reason?:     string
}

export async function setVendorAccessLevelAction(
  input: SetVendorAccessLevelInput,
): Promise<{ ok: true; accessLevel: VendorAccessLevel; changed: boolean } | { ok: false; error: string }> {
  const auth = await requireBrokerageMember(REVOKE_ALLOWED_ROLES)
  if (!auth.ok) return auth

  // Vocabulary gate — the roster is the CHECK.
  if (!(VENDOR_ACCESS_LEVELS as readonly string[]).includes(input.accessLevel)) {
    return { ok: false, error: `Unknown access level "${input.accessLevel}" — must be one of: ${VENDOR_ACCESS_LEVELS.join(", ")}` }
  }
  const accessLevel = input.accessLevel as VendorAccessLevel
  // Reader gate — a level nothing opens on is not stored as if it did.
  if (!GATED_VENDOR_ACCESS_LEVELS.includes(accessLevel)) {
    return {
      ok: false,
      error: `"${accessLevel}" is in the database vocabulary but no access gate reads it — storing it would record a door nothing opens. Choose ${GATED_VENDOR_ACCESS_LEVELS.join(" or ")}.`,
    }
  }

  const svc = createServiceClient()
  // TENANT: the vendor must be this brokerage's. Service client, so the tenant
  // boundary is this comparison; the read error is destructured (§3).
  const { data: vendor, error: vendorErr } = await svc
    .from("vendors")
    .select("id, brokerage_id, access_level, status, updated_at")
    .eq("id", input.vendorId)
    .maybeSingle()
  if (vendorErr) return { ok: false, error: vendorErr.message }
  if (!vendor) return { ok: false, error: "Vendor not found" }
  if (vendor.brokerage_id !== auth.brokerageId) return { ok: false, error: "Vendor belongs to another brokerage" }

  // REACH (R2E-06): the roster above is WHO may ask; this is WHAT they may set. The paid level is tenant-wide — the tenant owner
  // of record or finance with the tenant scope; an office broker only for a vendor their office sponsors and never tenant-wide;
  // a team lead only their team's vendor; a compliance officer never. Asked before anything is read or written.
  const reach = await assertVendorAccessLevelReach(svc, { userId: auth.userId, brokerageId: auth.brokerageId, userType: auth.userType }, { vendorId: input.vendorId, tenantWide: accessLevel === PAID_CONTACT_ACCESS_LEVEL })
  if (!reach.ok) return { ok: false, error: reach.error }

  const before = (vendor.access_level as string | null) ?? null
  if (before === accessLevel) {
    // An unchanged CLOSED level needs nothing. An unchanged PAID level needs its RECORD: the column may hold a value the
    // vendor wrote itself (R2E-01), and "already open" must not be said of a door the reader keeps shut. With no record,
    // this falls through and the brokerage's grant is recorded now.
    if (accessLevel !== PAID_CONTACT_ACCESS_LEVEL) return { ok: true, accessLevel, changed: false }
    const held = await readPaidContactAccessEvidence(svc, { vendorId: input.vendorId, brokerageId: auth.brokerageId })
    if (!held.ok) return { ok: false, error: "The vendor's recorded access could not be read just now — nothing was changed. Please retry." }
    if (held.evidenced) return { ok: true, accessLevel, changed: false }
  }

  // LAW 5 — the level is set INSIDE the action ledger, and the ledger row is door 2's evidence: who set it, why, under which
  // rule, and what it cost (nothing is charged — door 2's billing awaits the owner's price shape). The cycle is the row as read
  // (before → after @ updated_at): a refused claim does not change the level (fail closed), and a racing identical request
  // changes it once.
  type LevelResult = { ok: true; accessLevel: VendorAccessLevel; changed: boolean } | { ok: false; error: string }
  const level = await withActionLedger<LevelResult>(
    {
      brokerageId: auth.brokerageId,
      action: "vendor.contact_access.set_level",
      actor: { type: "user", userId: auth.userId },
      subject: { type: "vendor", id: input.vendorId },
      reasonCode: "HUMAN_REQUESTED",
      reasonDetail: input.reason ?? null,
      cycle: `${before ?? "none"}->${accessLevel}@${(vendor.updated_at as string | null) ?? "never"}`,
      riskClass: "LEGAL",
      trustClass: "authorized_human",
      detail: {
        vendor_id: input.vendorId,
        brokerage_id: auth.brokerageId,
        access_level: accessLevel,
        before,
        reason: input.reason ?? null,
        set_by_user_type: auth.userType,
        reach: reach.scope,
        reach_basis: reach.basis,
        policy: "owner ruling: a vendor reaches a contact only by assignment unless it pays for contact access — door 2 (tenant-wide) is opened only by the tenant owner of record or finance with the tenant scope; an office broker sets access only for a vendor its office sponsors, a team lead only for its team's vendor, a compliance officer never (R2E-06) — through setVendorAccessLevelAction",
        cost: "none charged — door 2's billing awaits the owner's sign-off on price shape",
      },
    },
    async (): Promise<LevelResult> => {
      // COUNTED (§3): an UPDATE that matches nothing resolves as success.
      const { data: updated, error: updErr } = await svc
        .from("vendors")
        .update({ access_level: accessLevel, updated_at: new Date().toISOString() })
        .eq("id", input.vendorId)
        .eq("brokerage_id", auth.brokerageId)
        .select("id")
      if (updErr) return { ok: false, error: updErr.message }
      if ((updated?.length ?? 0) === 0) {
        return { ok: false, error: "No vendor row matched — the access level was NOT changed. It may belong to another brokerage." }
      }
      return { ok: true, accessLevel, changed: true }
    },
    {
      settle: (r) => r.ok
        ? { status: "executed", outcome: accessLevel === PAID_CONTACT_ACCESS_LEVEL ? "bench_wide_opened" : "bench_wide_closed", costUsd: null }
        : { status: "failed", outcome: "not_changed", error: r.error },
      replay: (claim) => claim.kind === "replay"
        ? { ok: true, accessLevel, changed: false }
        : {
            ok: false,
            error: claim.kind === "refused"
              ? `The access level was NOT changed: the grant could not be recorded (${claim.error}).`
              : claim.kind === "in_flight"
                ? "The access level was NOT changed: an identical change is already in progress."
                : "The access level was NOT changed: an earlier identical change has an unknown outcome — check the vendor before retrying.",
          },
    },
  )
  if (!level.ok) return level
  // A replayed identical change (a race this request lost) changed nothing here: nothing to echo.
  if (!level.changed) return { ok: true, accessLevel, changed: false }

  // Opening (or closing) every client record to an outside party is auditable. This echo is the human-readable trail; the
  // EVIDENCE is the ledger row above (audit_log accepts an insert from any authenticated seat, so it cannot be evidence).
  await sentinelWrite(svc, svc.from("audit_log").insert({
    before:      { access_level: before },
    after:       { brokerage_id: auth.brokerageId, vendor_id: input.vendorId, access_level: accessLevel, reason: input.reason ?? null },
    user_id:     auth.userId,
    action:      accessLevel === PAID_CONTACT_ACCESS_LEVEL ? "vendor_contact_access.bench_wide_opened" : "vendor_contact_access.bench_wide_closed",
    entity_type: "vendor",
    entity_id:   input.vendorId,
  }), { table: "audit_log", flow: "vendor_bench_access_audit", brokerageId: auth.brokerageId, reason: "the access-level change already landed (counted above); a lost audit echo is ledgered for the compliance digest" })

  revalidatePath("/dashboard/vendors")
  revalidatePath("/portal/vendor")
  // An OPEN is checked against what the vendor's reader will ask: if the record did not land (a settle that matched no row,
  // a ledger not deployed), the door stays shut — say so rather than report it open. A retry records it.
  if (accessLevel === PAID_CONTACT_ACCESS_LEVEL && level.changed) {
    const landed = await readPaidContactAccessEvidence(svc, { vendorId: input.vendorId, brokerageId: auth.brokerageId })
    if (!landed.ok || !landed.evidenced) {
      return { ok: false, error: "The access level was stored, but its grant record did not land — the vendor's bench-wide access stays CLOSED until it does. Please retry." }
    }
  }
  return { ok: true, accessLevel, changed: level.changed }
}

// ── READ (vendor side) ───────────────────────────────────────────────────────

interface VendorAssignedContactRow {
  /** NULL for a contact reached through the PAID bench-wide door: there is no
   *  assignment row behind it, and inventing an id would make a revoke button
   *  that revokes nothing. */
  assignment_id:  string | null
  contact_id:     string
  contact_name:   string
  contact_email:  string | null
  contact_phone:  string | null
  scope:          string
  /** Which door this contact came through — so the portal can label a
   *  per-contact grant differently from a bench-wide entitlement, and an
   *  operator can see which is which. */
  door:           VendorAccessDoor
  transaction_id: string | null
  property_address: string | null
  granted_at:     string
}

/**
 * Returns ONLY the contacts the calling vendor has active access to, through
 * EITHER door — assignment, or paid bench-wide access.
 *
 * Reads through service client + explicit join to bypass the cross-table
 * RLS (which would require the vendor to hold direct contacts read at the
 * exact moment of query — needlessly fragile). Business gate is the
 * user_role_assignments → vendor_id lookup plus the checks below.
 *
 * THE PAID DOOR IS READ HERE TOO, not only in the per-contact gate. A door that
 * opens in `assertVendorAssignedToContact` but not in the list is a half-built
 * door: the vendor would be told it may read a contact it can never find.
 */
export async function listVendorAssignedContactsAction(): Promise<
  /** `notice` is set when the account claims the paid level and no brokerage grant backs it (R2E-01): the rows are then
   *  the vendor's explicit assignments only, and the notice says so in words. */
  | { ok: true; rows: VendorAssignedContactRow[]; notice: string | null }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }

  // Resolve calling user's vendor_id via user_role_assignments.
  //
  // WAS: `.not("vendor_id","is",null).maybeSingle()` with no limit, and no error
  // check. user_role_assignments is UNIQUE on (user_id, role), NOT on user_id —
  // the constraint permits two vendor-bearing grants under different roles, and
  // `.maybeSingle()` over two rows is an ERROR. supabase-js RESOLVES that error,
  // so the unchecked read collapsed BOTH "you hold no vendor grant" and "the read
  // was refused" into the same "Not a vendor account" message. Those are a
  // permissions answer and an outage, and reporting them identically is how an
  // outage reads as a data problem.
  const grantsResult = await readRoleGrants(supabase, user.id)
  if (!grantsResult.ok) {
    console.error("[vendor-contact-access] role grant read failed:", grantsResult.error)
    return { ok: false, error: "Could not verify your vendor account — please retry" }
  }
  const { vendorId, ambiguous } = selectVendorId(grantsResult.grants)
  if (ambiguous) {
    return { ok: false, error: "Your account is linked to more than one vendor — ask the brokerage to correct it" }
  }
  if (!vendorId) return { ok: false, error: "Not a vendor account" }

  const svc = createServiceClient()

  // THE SEAT'S TENANT (wave 159 round QZ, lane SQ-R2 integration) — read by the id the session gave. Both doors below stop
  // at it: one vendor row can carry seats in two tenants (a bench row with no brokerage_id is readable by every tenant), and
  // door 1 used to list every assignment recorded for the vendor row, so a seat in tenant B listed tenant A's clients. Same
  // rule as the per-contact gate (lib/vendor/assignment-access.ts vendorContactAccessVerdict) and m1588's policy.
  const { data: seatRow, error: seatErr } = await svc
    .from("users")
    .select("brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (seatErr) {
    console.error("[vendor-contact-access] seat read failed:", seatErr)
    return { ok: false, error: "Your seat could not be read right now." }
  }
  const seatBrokerageId = ((seatRow as { brokerage_id?: string | null } | null)?.brokerage_id as string | null) ?? null
  if (!seatBrokerageId) return { ok: false, error: "Your seat is not attached to a brokerage, so no client can be listed." }

  // VENDOR-LEVEL EXPIRY (l49-s01, concierge §1.7) — assignment-level
  // expires_at is enforced below; this is the whole-vendor time box (engagement
  // ended = EVERY door goes dark at once, the paid one included). The read is
  // error-checked: a refused vendor read must not read as "no time box set",
  // which would leave an expired vendor listing contacts (CLAUDE.md §3, §4).
  const { data: vendorRow, error: vendorErr } = await svc
    .from("vendors")
    .select("access_expires_at, status, access_level, brokerage_id")
    .eq("id", vendorId)
    .maybeSingle()
  if (vendorErr) {
    console.error("[vendor-contact-access] vendor read failed:", vendorErr)
    return { ok: false, error: "Could not verify your vendor account — please retry" }
  }
  if (!vendorRow) return { ok: false, error: "Vendor record not found" }
  // `status` was SELECTed here and never read — an archived or suspended vendor
  // kept listing its clients. Both doors are gated on it now.
  if (vendorRow.status && vendorRow.status !== "active") {
    return { ok: false, error: "This vendor account is not active" }
  }
  if (vendorRow.access_expires_at && new Date(vendorRow.access_expires_at).getTime() < Date.now()) {
    return { ok: false, error: "Vendor access has expired — ask the brokerage to renew it" }
  }

  // ── DOOR 1: assignments. Revoked/expired rows are excluded by the predicates,
  // which is what makes a revoke real rather than cosmetic.
  const { data, error } = await svc
    .from("vendor_contact_assignments")
    .select(`
      id, scope, granted_at, transaction_id,
      contact:contacts!inner ( id, first_name, last_name, email, phone ),
      transaction:transactions ( id, property_address )
    `)
    .eq("vendor_id", vendorId)
    .eq("brokerage_id", seatBrokerageId)
    .eq("status", "active")
    .or("expires_at.is.null,expires_at.gt." + new Date().toISOString())
    .order("granted_at", { ascending: false })

  if (error) return { ok: false, error: error.message }

  const rows: VendorAssignedContactRow[] = (data ?? []).map((r: any) => {
    const c  = Array.isArray(r.contact)     ? r.contact[0]     : r.contact
    const tx = Array.isArray(r.transaction) ? r.transaction[0] : r.transaction
    return {
      assignment_id:    r.id,
      contact_id:       c?.id,
      contact_name:     [c?.first_name, c?.last_name].filter(Boolean).join(" ") || "Unknown",
      contact_email:    c?.email   ?? null,
      contact_phone:    c?.phone   ?? null,
      scope:            r.scope,
      door:             "assignment" as const,
      transaction_id:   r.transaction_id,
      property_address: tx?.property_address ?? null,
      granted_at:       r.granted_at,
    }
  })

  // ── DOOR 2: PAID bench-wide access. Only when the entitlement is actually set
  // AND the vendor is anchored to a tenant — a null brokerage_id cannot open a
  // brokerage-wide door, and reading it as "all contacts everywhere" would be
  // the cross-tenant read CLAUDE.md §4 forbids. Deliberately NO financial or
  // document fields: this door confers PII only (PAID_ACCESS_GRANTED_SCOPES).
  //
  // THE COLUMN IS ONLY THE CLAIM (R2E-01): any tenant seat — this vendor's own —
  // can write vendors.access_level over REST. Door 2 opens on the gated
  // writer's record (lib/vendor/assignment-access.ts readPaidContactAccessEvidence).
  // No record: the vendor sees its explicit assignments only, and is told why.
  // An unreadable record: refuse — never a short list served as the whole answer.
  let notice: string | null = null
  // …and only in the SEAT's tenant: a vendor row anchored to another tenant opens no bench-wide door for this seat.
  const paidClaimed = vendorRow.access_level === PAID_CONTACT_ACCESS_LEVEL && !!vendorRow.brokerage_id && vendorRow.brokerage_id === seatBrokerageId
  const evidence = paidClaimed
    ? await readPaidContactAccessEvidence(svc, { vendorId, brokerageId: vendorRow.brokerage_id as string })
    : null
  if (evidence && !evidence.ok) {
    console.error("[vendor-contact-access] paid-door evidence read failed:", evidence.error)
    return { ok: false, error: "Could not verify your contact access — please retry" }
  }
  if (evidence && evidence.ok && !evidence.evidenced) notice = evidence.note
  if (evidence && evidence.ok && evidence.evidenced) {
    const seen = new Set(rows.map((r) => r.contact_id))
    const { data: tenantContacts, error: tenantErr } = await svc
      .from("contacts")
      .select("id, first_name, last_name, email, phone, created_at")
      .eq("brokerage_id", vendorRow.brokerage_id)
      .order("created_at", { ascending: false })
      .limit(500)
    if (tenantErr) {
      // The paid door failing to read is NOT "the vendor has no paid contacts".
      // Refuse rather than silently serving the assignment list as if it were
      // the whole answer — a short list that looks complete is the worse failure.
      console.error("[vendor-contact-access] paid-door contact read failed:", tenantErr)
      return { ok: false, error: "Could not load your contact access — please retry" }
    }
    for (const c of tenantContacts ?? []) {
      // An explicit assignment WINS: it is the specific, human-made grant and it
      // may carry a higher scope than the paid door ever confers.
      if (seen.has(c.id as string)) continue
      rows.push({
        assignment_id:    null,
        contact_id:       c.id as string,
        contact_name:     [c.first_name, c.last_name].filter(Boolean).join(" ") || "Unknown",
        contact_email:    (c.email as string) ?? null,
        contact_phone:    (c.phone as string) ?? null,
        scope:            "pii_basic",
        door:             "paid_brokerage_access",
        transaction_id:   null,
        property_address: null,
        granted_at:       (c.created_at as string) ?? new Date().toISOString(),
      })
    }
  }

  return { ok: true, rows, notice }
}

// ── READ (admin side — for /dashboard/vendors detail panel) ──────────────────

export async function listVendorAssignmentsForBrokerageAction(
  vendorId?: string,
): Promise<
  | {
      ok: true
      rows: Array<{
        id:               string
        vendor_id:        string
        vendor_name:      string
        contact_id:       string
        contact_name:     string
        transaction_id:   string | null
        scope:            string
        status:           string
        granted_at:       string
        revoked_at:       string | null
        /** Free-text reason recorded on the grant. Written by grant/reactivate
         *  and read by nothing until now — a PII grant whose stated purpose is
         *  unreadable is a grant nobody can review. */
        notes:            string | null
        /** WHO opened this door. */
        assigned_by_name: string | null
        /** WHO shut it, and WHY — the two halves of a revocation record that
         *  were both written and both unread, on the panel whose own heading
         *  calls itself "the record of who once had access". */
        revoked_by_name:  string | null
        revoke_reason:    string | null
      }>
    }
  | { ok: false; error: string }
> {
  // WAVE 159 (lane 159A3, audit row listVendorAssignmentsForBrokerageAction:577): an inline seat list (agent, TC, ISA, team
  // lead…; broker_owner and the compliance officer left out) read EVERY grant in the tenant — which vendor sees which client.
  // The seats are now the roster plus the agent / TC / ISA desks, and the rows are the caller's REACH
  // (resolveAgentWorkListScope over the grant's contact's agent): own book, led teams, overseen offices, or the tenant. The ISA
  // desk (leads only) and any seat that oversees no book get no rows. An unreadable scope refuses.
  const auth = await requireBrokerageMember(new Set([...TENANT_ADMIN_USER_TYPES, "agent", "tc", "isa"]))
  if (!auth.ok) return auth

  const svc = createServiceClient()
  const listScope = await resolveAgentWorkListScope(svc as never, { userId: auth.userId, brokerageId: auth.brokerageId, userType: auth.userType })
  if (!listScope.ok) return { ok: false, error: listScope.error }
  const scope = listScope.scope
  if (scope.kind === "none" || scope.kind === "lead_desk") return { ok: true, rows: [] }
  const narrowed = scope.kind !== "tenant"
  let q = svc
    .from("vendor_contact_assignments")
    .select(`
      id, vendor_id, contact_id, transaction_id, scope, status,
      granted_at, revoked_at, assigned_by, revoked_by, revoke_reason, notes,
      vendor:vendors!inner ( name ),
      contact:contacts!inner ( first_name, last_name, agent_id )
    `)
    .eq("brokerage_id", auth.brokerageId)
    .order("granted_at", { ascending: false })
    // A narrower scope filters the page after the read (the owner column sits on the embedded contact), so it reads a wider
    // window and keeps the newest 100 in reach.
    .limit(narrowed ? 1000 : 100)

  if (vendorId) q = q.eq("vendor_id", vendorId)

  const { data: rawData, error } = await q
  if (error) return { ok: false, error: error.message }
  const inScope = new Set(scope.agentIds)
  const data = narrowed
    ? (rawData ?? []).filter((r: any) => {
        const c = Array.isArray(r.contact) ? r.contact[0] : r.contact
        return !!c?.agent_id && inScope.has(c.agent_id as string)
      }).slice(0, 100)
    : rawData

  // NAME THE TWO ACTORS. assigned_by / revoked_by are users.id — written from
  // the authenticated staffer, never an agents.id (the classes are disjoint,
  // CLAUDE.md §3) — so this resolves against `users`, brokerage-scoped because
  // this is a service-role read on a tenant panel. A failed lookup leaves the
  // names null and the grant record still renders: the audit row is real even
  // when the display name is not.
  // TOMBSTONE (§1.1, 2026-09-03): the inline users lookup that stood here was
  // one of four copies; survivor lib/kernel/actor-attribution.ts:91
  // (resolveActorNames), brokerage-scoped as before. The null fallback stays at
  // the render site below.
  const actorIds = (data ?? []).flatMap((r: any) => [r.assigned_by, r.revoked_by]).filter(Boolean) as string[]
  const { names: actorNameById, error: actorErr } = await resolveActorNames(svc, actorIds, {
    brokerageId: auth.brokerageId,
  })
  if (actorErr) console.error("[vendor-contact-access] grant actor lookup failed:", actorErr)

  return {
    ok: true,
    rows: (data ?? []).map((r: any) => {
      const v = Array.isArray(r.vendor)  ? r.vendor[0]  : r.vendor
      const c = Array.isArray(r.contact) ? r.contact[0] : r.contact
      return {
        id:             r.id,
        vendor_id:      r.vendor_id,
        vendor_name:    v?.name ?? "Unknown vendor",
        contact_id:     r.contact_id,
        contact_name:   [c?.first_name, c?.last_name].filter(Boolean).join(" ") || "Unknown",
        transaction_id: r.transaction_id,
        scope:          r.scope,
        status:         r.status,
        granted_at:     r.granted_at,
        revoked_at:     r.revoked_at,
        notes:            r.notes ?? null,
        assigned_by_name: r.assigned_by ? actorNameById.get(r.assigned_by as string) ?? null : null,
        revoked_by_name:  r.revoked_by  ? actorNameById.get(r.revoked_by  as string) ?? null : null,
        revoke_reason:    r.revoke_reason ?? null,
      }
    }),
  }
}
