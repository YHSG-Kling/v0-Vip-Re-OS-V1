// lib/kernel/seat-usage.ts
// ─────────────────────────────────────────────────────────────────────────────
// HOW MANY SEATS IS THIS TENANT USING? One answer, and it counts USERS.
//
// A seat is a PERSON, not a role. The OS assigns roles two ways and both are
// real:
//
//   users.user_type          the user's primary type — what most surfaces read
//   user_role_assignments    the RBAC table: a user may hold SEVERAL roles
//                            (live today: 2 users hold more than one, and 3
//                            assignments disagree with that user's user_type)
//
// Counting only `user_type` therefore under-counts by construction: a user whose
// primary type is not a seat role but who has been ASSIGNED one — an admin also
// carrying agent, a contact granted isa — held a seat the meter could not see. It
// happens to agree on today's data, which is exactly why it would have gone
// unnoticed until a tenant slipped past their limit.
//
// So: a user consumes ONE seat if they are not suspended and ANY of their roles
// (primary or assigned) is seat-consuming. Distinct users, never role rows —
// giving a user a second role must never charge them twice.
//
// AND A SEAT IS A PRODUCER (wave 78A, owner: "staff should not take up seats";
// wave 80A, owner: "brokers and broker owners can be a producing seat."). The
// third read below is the `agents` table and the fourth is the tenant's
// billing_metadata: an agent or team_lead counts by type; a broker or
// broker_owner counts by type UNLESS the tenant listed them in
// billing_metadata.non_producing_user_ids (the explicit exemption — never
// inferred from a missing agents row); an admin counts only while they hold an
// ACTIVE agents record (they produce — the solo/team owner is exactly this);
// free staff (broker_admin, tc, isa, compliance_officer) never count even when
// the desk seeded them an agents row. The predicate is lib/kernel/
// tier-role-matrix.ts roleConsumesSeat — this file supplies the FACTS it needs.
//
// THE PRODUCERS QUERY, IN SQL, for the next band migration's postcondition
// (m660's ran under the wave-78A rule and is applied — history, not a source).
// Derive from THIS and the rosters, never retype:
//
//   SELECT count(DISTINCT u.id)
//     FROM public.users u
//     LEFT JOIN public.agents a ON a.user_id = u.id AND a.brokerage_id = b.id
//                              AND a.is_active IS DISTINCT FROM false
//    WHERE u.brokerage_id = b.id AND u.deleted_at IS NULL                  -- wave 159 QZ (QC1): a removed
//      AND u.status IS DISTINCT FROM 'suspended'                          -- member and an inactive one
//      AND u.status IS DISTINCT FROM 'inactive'                           -- hold no seat (sponsor graph rule)
//      AND (   u.user_type IN ('agent', 'team_lead')                       -- PRODUCER_SEAT_ROLES
//           OR (u.user_type IN ('broker', 'broker_owner')                  -- LICENSED_SEAT_ROLES
//               AND (NOT COALESCE(b.billing_metadata->'non_producing_user_ids', '[]'::jsonb) ? u.id::text
//                    OR EXISTS (SELECT 1 FROM public.locations l               -- wave 81A: the managing
//                                WHERE l.brokerage_id = b.id                    -- broker is ALWAYS a seat
//                                  AND l.managing_broker_user_id = u.id)))     -- (m661)
//           OR (u.user_type = 'admin' AND a.id IS NOT NULL))              -- SEAT_BY_PRODUCTION_ROLES
//
// (user_role_assignments grants are folded in by the TypeScript meter; a SQL
// postcondition that must see them joins that table by the same rule.)

import type { SupabaseClient } from "@supabase/supabase-js"
import {
  isCanonicalTier, roleConsumesSeat, roleProducesOnTier, WORKSPACE_STAFF_ROLES, LICENSED_SEAT_ROLES, PARTNER_ROLES,
  seatDecision, seatDecisionMessage, parseSeatOverride, parseNonProducingUserIds,
  normalizeCatalogSeatLimit,
  type CatalogSeatLimits, type SeatDecision, type TenantSeatTerms,
} from "./tier-role-matrix"
import type { SeatPackageCatalog } from "@/lib/billing/plan-catalog"
import { sponsorSeatExclusion } from "@/lib/kernel/sponsor-conversion"
import type { UserDomainRole, CanonicalTier } from "./users"

type Svc = SupabaseClient<any, any, any>

export interface SeatUsage {
  /**
   * DID THE COUNT ACTUALLY GET COUNTED? supabase-js RESOLVES a refused query
   * (CLAUDE.md §3), so a zero here is otherwise indistinguishable from "this
   * read was refused" — and a zero on an ENFORCEMENT path admits every add.
   * Display surfaces may ignore this and render an honest empty state; a gate
   * must REFUSE on `ok: false`.
   */
  ok: boolean
  /** Distinct WORKING producers — not suspended, inactive or removed (holdsWorkingSeatStatus) — by roleConsumesSeat with the agents-record fact. */
  seatCount: number
  /** Their user ids — so a surface can show WHO, not just how many. */
  seatHolderIds: string[]
  /** Everyone in the workspace, seat-holding or not (partners, contacts, system). */
  peopleCount: number
  /** Non-suspended working staff who hold NO seat (admin, tc, isa, compliance,
   *  broker_admin, a broker the tenant EXEMPTED as non-producing) — shown
   *  beside the seat count so a tenant sees that staff are free rather than
   *  uncounted. */
  freeStaffCount: number
  /** users.id of every non-suspended LICENSED user (broker / broker_owner) the
   *  tenant has exempted as non-producing — the ids the meter did NOT bill.
   *  A surface that lets the tenant flip the exemption reads this. */
  nonProducingIds: string[]
  /** users.id of every MANAGING BROKER (locations.managing_broker_user_id, m661)
   *  on the tenant's roster — a seat whatever the exemption list says (wave
   *  81A). A stale exemption on one of these ids is reported in
   *  `nonProducingIds` no longer: the meter bills them. */
  managingBrokerIds: string[]
  /** true when the locations read was refused (or the m661 column is not yet
   *  applied): no managing broker could be recognized, so the exemption list
   *  was applied as written. Published rather than folded into `ok` because
   *  the seat GATE still ran on every fact it needs to refuse an add; the
   *  exemption WRITER (below) fails closed on the same refusal. */
  managingBrokerReadRefused: boolean
  /**
   * Every DISTINCT role in use by a non-suspended seat holder, from BOTH sources.
   *
   * Exists for the owner's agent-role advisory: "they can use those seats anyway
   * they want but if they don't use atleast 1 agent role, then they won't get much
   * out of the system." Answering that needs the roles, not just the count — and it
   * must consider assigned roles too, or an admin who also carries agent would read
   * as a workspace with no agent.
   */
  rolesInUse: string[]
}

/**
 * DOES THIS PERSON'S STATUS LET THEM HOLD A SEAT? (wave 159 round QZ, lane QC1.) Not removed (users.deleted_at), not suspended,
 * not inactive. The ONE predicate the count (resolveSeatUsage), the office cap (locationSeatGate) and the seat ledger
 * (resolveSeatLedger) read — the same three states lib/kernel/sponsor-conversion.ts drops from a sponsor's dependents.
 */
export function holdsWorkingSeatStatus(u: { status?: string | null; deleted_at?: string | null }): boolean {
  return !u.deleted_at && u.status !== "suspended" && u.status !== "inactive"
}

/**
 * THE SEAT A SEND IS ATTRIBUTED TO, when it must not leave at all (owner rulings 25 and 27): the named person, else the contact's
 * own agent's. Null = it may go. An inactive seat refuses (never the brokerage line); an unread seat refuses. A person with no seat
 * in this tenant (platform staff) has no line here. Read-only. Asked by the voice drop at send and by the AI ISA's release facts.
 */
export async function sendingSeatRefusal(svc: Svc, input: { brokerageId: string; agentId?: string | null; agentUserId?: string | null }): Promise<string | null> {
  let userId = input.agentUserId ?? null
  if (!userId && input.agentId) {
    const { data, error } = await svc.from("agents").select("user_id").eq("id", input.agentId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (error) return `seat_unreadable: ${error.message}`
    userId = (data?.user_id as string | null) ?? null
  }
  if (!userId) return null
  const { data: seat, error } = await svc.from("users").select("brokerage_id, status, deleted_at").eq("id", userId).maybeSingle()
  if (error) return `seat_unreadable: ${error.message}`
  return seat?.brokerage_id === input.brokerageId && !holdsWorkingSeatStatus(seat) ? "seat_inactive: this seat is not active, so nothing was sent or dialed" : null
}

/**
 * Resolve a brokerage's seat usage. Never throws — a read failure returns zeroes
 * rather than a misleading number, and the caller renders an honest empty state.
 */
export async function resolveSeatUsage(svc: Svc, brokerageId: string): Promise<SeatUsage> {
  const [usersRes, rolesRes, agentsRes, tenantRes, locationsRes] = await Promise.all([
    svc.from("users").select("id, user_type, status, deleted_at").eq("brokerage_id", brokerageId),
    svc.from("user_role_assignments").select("user_id, role").eq("brokerage_id", brokerageId),
    // The PRODUCTION fact — an active agents record is what makes an admin a
    // seat. agents.user_id → users.id (the two id classes are disjoint,
    // CLAUDE.md §3; this is the documented crossing).
    svc.from("agents").select("user_id, is_active").eq("brokerage_id", brokerageId),
    // The EXEMPTION fact — the tenant's non_producing_user_ids (wave 80A): a
    // licensed broker / broker_owner is a seat by type unless listed here.
    svc.from("brokerages").select("billing_metadata").eq("id", brokerageId).maybeSingle(),
    // The MANAGING-BROKER fact (wave 81A, m661) — the broker of record of any
    // office is a seat whatever the exemption list says.
    svc.from("locations").select("managing_broker_user_id").eq("brokerage_id", brokerageId).not("managing_broker_user_id", "is", null),
  ])

  // ALL FOUR reads must have succeeded for the number to mean anything: the
  // seat count is a UNION over users.user_type and user_role_assignments,
  // qualified by the agents table and the exemption list, so a refusal on any
  // part silently mis-counts, which on a gate is an admit (or, for a refused
  // exemption read, a bill for a seat the tenant said was free).
  const ok = !usersRes.error && !rolesRes.error && !agentsRes.error && !tenantRes.error

  const users = (usersRes.data ?? []) as Array<{ id: string; user_type: string | null; status: string | null; deleted_at?: string | null }>
  const assignments = (rolesRes.data ?? []) as Array<{ user_id: string | null; role: string | null }>
  const agentRows = (agentsRes.data ?? []) as Array<{ user_id: string | null; is_active: boolean | null }>
  const exempt = parseNonProducingUserIds((tenantRes.data as { billing_metadata?: unknown } | null)?.billing_metadata)
  // A refused locations read (RLS, or m661 not yet applied — 42703 undefined
  // column) recognizes nobody as managing broker. It does NOT flip `ok`: the
  // gate's refusal facts (users, grants, agents, exemption) were all read, and
  // an unrecognized managing broker under-bills at worst — the direction the
  // exemption WRITER closes by refusing on the same read.
  const managingBrokerReadRefused = !!locationsRes.error
  const managingBrokers = new Set<string>()
  for (const l of (locationsRes.data ?? []) as Array<{ managing_broker_user_id: string | null }>) {
    if (l.managing_broker_user_id) managingBrokers.add(l.managing_broker_user_id)
  }

  // user_id → who produces (an agents row that is not switched off). A row
  // with is_active NULL is treated as active — the column defaults true and a
  // NULL is an unbackfilled row, not a deactivated agent.
  const producing = new Set<string>()
  for (const a of agentRows) if (a.user_id && a.is_active !== false) producing.add(a.user_id)
  // The three-valued FACT roleConsumesSeat reads: false = the tenant's
  // exemption (a licensed role is then free; an admin never produced anyway),
  // true = an agents record, undefined = nobody said (a licensed role is
  // billed by type, an admin is staff).
  const producesFact = (userId: string): boolean | undefined =>
    exempt.has(userId) ? false : producing.has(userId) ? true : undefined
  const seatOpts = (userId: string) => ({ produces: producesFact(userId), managingBroker: managingBrokers.has(userId) })

  // user_id → every role they hold by ASSIGNMENT
  const assignedRoles = new Map<string, string[]>()
  for (const a of assignments) {
    if (a.user_id && a.role) assignedRoles.set(a.user_id, [...(assignedRoles.get(a.user_id) ?? []), a.role])
  }

  const rolesOf = (u: { id: string; user_type: string | null }): string[] =>
    [u.user_type ?? "", ...(assignedRoles.get(u.id) ?? [])].filter(Boolean)

  // WHO IS WORKING (wave 159 round QZ, lane QC1 — gate QZ35: "counts each ACTIVE entitled revenue seat"). Suspended was the
  // only exclusion, so a REMOVED member (users.deleted_at stamped) and an INACTIVE one went on holding a billed seat — the
  // sponsor graph (lib/kernel/sponsor-conversion.ts) already reads both as out. ONE predicate: holdsWorkingSeatStatus.
  const working = users.filter(holdsWorkingSeatStatus)
  const holders = working.filter((u) =>
    rolesOf(u).some((r) => roleConsumesSeat(r, seatOpts(u.id))),
  )
  const holderIds = new Set(holders.map((u) => u.id))
  // Free staff: working people who hold a WORKSPACE role but no seat.
  const staffRoles = new Set<string>(WORKSPACE_STAFF_ROLES as readonly string[])
  const freeStaff = working.filter((u) => !holderIds.has(u.id) && rolesOf(u).some((r) => staffRoles.has(r)))
  // The exemptions that are actually in force: a listed id that is not a
  // working licensed user (left the tenant, changed type, was suspended) is
  // stale and is not reported — the list is read for who it frees, not kept.
  const licensed = new Set<string>(LICENSED_SEAT_ROLES as readonly string[])
  // …and an exemption listed against a MANAGING BROKER is not in force either:
  // the meter billed them (wave 81A), so the list is not reported as freeing them.
  const nonProducingIds = working.filter((u) => exempt.has(u.id) && !managingBrokers.has(u.id) && rolesOf(u).some((r) => licensed.has(r))).map((u) => u.id)
  const managingBrokerIds = working.filter((u) => managingBrokers.has(u.id)).map((u) => u.id)

  // Roles actually in use across both sources, restricted to seat holders — a
  // suspended user's role is not "in use", and a partner's never was. A holder
  // who produces is reported as holding the agent role too: the agent-role
  // advisory asks "does anyone here carry a book of business", and an admin
  // owner wearing an agents row does.
  const rolesInUse = new Set<string>()
  for (const u of holders) {
    for (const r of rolesOf(u)) if (staffRoles.has(r)) rolesInUse.add(r)
    if (producing.has(u.id)) rolesInUse.add("agent")
  }

  return {
    ok,
    seatCount: holders.length,
    seatHolderIds: holders.map((u) => u.id),
    peopleCount: users.filter((u) => !u.deleted_at).length,
    freeStaffCount: freeStaff.length,
    nonProducingIds,
    managingBrokerIds,
    managingBrokerReadRefused,
    rolesInUse: [...rolesInUse].sort(),
  }
}

// ─── THE EXEMPTION'S WRITER (wave 80A) ───────────────────────────────────────
//
// A read with no writer is an orphan (CLAUDE.md §1), so the flag the meter
// reads is written HERE and nowhere else: the tenant's commerce admin flips it
// from the seat door (app/actions/billing.ts setLicensedProducerAction) and an
// invite that seats a broker as staff (`produces: false`) records it the moment
// the user exists, so the gate's admit and the meter's count cannot disagree
// the next morning. Read-modify-write on brokerages.billing_metadata beside
// seat_override / setup_fee_waiver / subscriber_stall (the same carry-bag,
// the same spread-and-patch shape lib/kernel/tenant-creation.ts uses), and the
// UPDATE is COUNTED — an unmatched tenant id resolves with no error and an
// empty set (§3), which here means the exemption was NOT recorded.

export type LicensedProducerExemptionResult =
  | { ok: true; nonProducing: boolean; nonProducingIds: string[] }
  | { ok: false; reason: "not_licensed" | "user_not_in_tenant" | "tenant_unreadable" | "write_refused" | "managing_broker"; error: string }

/**
 * Mark (or unmark) ONE licensed user of `brokerageId` as non-producing.
 * `brokerageId` is the caller's SESSION tenant (§4) — the user must belong to
 * it, hold a LICENSED role (broker / broker_owner; an admin's seat is the
 * agents record, an agent's is their type — neither is exemptible), and the
 * result reports what the list now holds.
 */
export async function setLicensedProducerExemption(
  svc: Svc,
  brokerageId: string,
  userId: string,
  nonProducing: boolean,
): Promise<LicensedProducerExemptionResult> {
  const { data: user, error: userErr } = await svc
    .from("users").select("id, user_type, brokerage_id").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  if (userErr) return { ok: false, reason: "tenant_unreadable", error: `The user could not be read (${userErr.message}); the exemption was not changed.` }
  if (!user) return { ok: false, reason: "user_not_in_tenant", error: "That person is not on this workspace; the exemption was not changed." }
  const role = String((user as { user_type?: string | null }).user_type ?? "")
  if (!(LICENSED_SEAT_ROLES as readonly string[]).includes(role)) {
    return { ok: false, reason: "not_licensed", error: `Only a broker or broker owner can be marked non-producing (this person is '${role || "untyped"}'). Agents and team leads are always a seat; an admin is a seat while they hold an agents record.` }
  }
  // THE MANAGING BROKER CANNOT BE EXEMPTED (wave 81A, owner: "a broker who is
  // the broker of record for a brokerage location has to be producing since
  // that person manages the agents of the brokerage"). Only the EXEMPTING
  // direction is gated — clearing an exemption is always allowed — and it FAILS
  // CLOSED: an office row that cannot be read (RLS, or m661 not yet applied)
  // refuses the exemption rather than granting a free seat to a person who may
  // be the broker of record. Same id class as the column: users.id.
  if (nonProducing) {
    const { data: offices, error: officesErr } = await svc
      .from("locations").select("id, name").eq("brokerage_id", brokerageId).eq("managing_broker_user_id", userId)
    if (officesErr) {
      return { ok: false, reason: "tenant_unreadable", error: `Could not check whether this person is an office's managing broker (${officesErr.message}); a managing broker must stay a producing seat, so the exemption was not changed.` }
    }
    const names = ((offices ?? []) as Array<{ id: string; name: string | null }>).map((o) => o.name || o.id.slice(0, 8))
    if (names.length > 0) {
      return { ok: false, reason: "managing_broker", error: `This person is the managing broker (broker of record) of ${names.join(", ")} and manages that office's agents, so they must hold a producing seat — they cannot be marked non-producing. Assign another broker as managing broker first.` }
    }
  }
  const { data: tenant, error: tenantErr } = await svc.from("brokerages").select("billing_metadata").eq("id", brokerageId).maybeSingle()
  if (tenantErr || !tenant) return { ok: false, reason: "tenant_unreadable", error: `This workspace's billing record could not be read${tenantErr ? ` (${tenantErr.message})` : ""}; the exemption was not changed.` }
  const bm = (tenant as { billing_metadata?: unknown }).billing_metadata
  const current = parseNonProducingUserIds(bm)
  const next = new Set(current)
  if (nonProducing) next.add(userId); else next.delete(userId)
  const nonProducingIds = [...next].sort()
  const { data: written, error: writeErr } = await svc
    .from("brokerages")
    .update({ billing_metadata: { ...(bm && typeof bm === "object" ? (bm as Record<string, unknown>) : {}), non_producing_user_ids: nonProducingIds }, updated_at: new Date().toISOString() })
    .eq("id", brokerageId)
    .select("id")
  if (writeErr) return { ok: false, reason: "write_refused", error: `The exemption could not be saved (${writeErr.message}).` }
  if ((written ?? []).length !== 1) return { ok: false, reason: "write_refused", error: "The exemption was not saved: the workspace row did not match (0 rows updated)." }
  return { ok: true, nonProducing, nonProducingIds }
}

// ─── THE PLAN CATALOG IS WHERE THE SEAT NUMBER LIVES ───────────────────────
//
// Seat caps are ADMINISTERED DATA, not a literal in a branch. The home is
// `subscription_tiers.max_agents` — the column the superadmin plan catalog
// already edits (app/dashboard/superadmin/plans, through
// app/actions/superadmin/plan-catalog.ts, validated by lib/billing/plan-catalog.ts
// as `maxAgents`), and the same column the tenant's own billing page and the
// platform voice receptionist quote to a caller.
//
// THE COLUMN NAME IS RIGHT AGAIN. m523 recorded that `max_agents` was misnamed
// because a seat was then "any working staff user"; wave 78A's ruling ("staff
// should not take up seats") made a seat a PRODUCER — an agent, a team lead, or
// a broker/owner/admin who holds an agents record — so the column now counts
// exactly what its name says, and the rename m523 reported as a follow-up is
// withdrawn (m655 states this in a COMMENT ON COLUMN). What m655 DOES move is
// the number: brokerage 50 → unlimited (NULL), matching TIER_SEAT_BANDS.
//
// UNLIMITED has two spellings in the catalog — NULL and -1 (the upgrade modal
// renders -1 as "Unlimited") — and both normalise to null here, because a raw -1
// compared against a seat count would refuse every add on the biggest plan.

/** Result of reading the per-tier seat caps out of the plan catalog. */
export interface CatalogSeatLimitRead {
  /** False when the catalog read was REFUSED — gates must fail closed on it. */
  ok: boolean
  /** Tier → cap (null = unlimited). Tiers with no active row are simply absent. */
  limits: CatalogSeatLimits
  /** Tier → seat-package facts (wave 79A; null = the tier sells none). Read
   *  from the SAME row so the cap and the package the door quotes cannot come
   *  from two different catalog reads. */
  packages: SeatPackageCatalog
  error: string | null
}

export async function resolveCatalogSeatLimits(svc: Svc): Promise<CatalogSeatLimitRead> {
  const { data, error } = await svc
    .from("subscription_tiers")
    .select("tier_name, max_agents, is_active, seat_package_size, seat_package_price_cents, stripe_seat_price_id")
    .eq("is_active", true)

  // READ the error — supabase-js resolves refusals, and an empty `limits` map
  // would otherwise degrade silently into "use the literals", which is exactly
  // the drift this reader exists to end.
  if (error) return { ok: false, limits: {}, packages: {}, error: error.message }

  const limits: CatalogSeatLimits = {}
  const packages: SeatPackageCatalog = {}
  for (const row of (data ?? []) as Array<{
    tier_name?: string | null; max_agents?: number | null
    seat_package_size?: number | null; seat_package_price_cents?: number | null; stripe_seat_price_id?: string | null
  }>) {
    const name = row.tier_name ?? ""
    if (!isCanonicalTier(name)) continue
    // NULL / -1 / unreadable ⇒ unlimited. The fold moved to
    // tier-role-matrix.ts:normalizeCatalogSeatLimit so the tenant's billing
    // page and this gate share ONE implementation — the display surfaces were
    // testing only for -1 and rendering the live NULL as the word "null".
    limits[name as CanonicalTier] = normalizeCatalogSeatLimit(row.max_agents)
    const size = Number(row.seat_package_size)
    packages[name as CanonicalTier] = Number.isInteger(size) && size >= 1
      ? {
          size,
          priceCents: typeof row.seat_package_price_cents === "number" && row.seat_package_price_cents > 0 ? Math.round(row.seat_package_price_cents) : null,
          stripePriceId: (row.stripe_seat_price_id ?? "").trim() || null,
        }
      : null
  }
  return { ok: true, limits, packages, error: null }
}

// ─── THE TENANT'S OWN SEAT TERMS SIT ON TOP OF THE BAND (wave 79A) ──────────
//
// subscriptions.extra_seats (seat packages × size, written by the Stripe
// webhook / reconcile from the seat-package subscription item) and, on the
// custom tier, subscriptions.custom_seat_limit (the negotiated count). Read
// from the tenant's ONE live subscription row. A refused read is `ok:false`
// and the gate fails closed on it — a swallowed refusal would read as "no
// extra seats", which on a tenant who paid for them is a refusal they did not
// earn, and on the custom tier "no negotiated count" reads as UNLIMITED.

export interface TenantSeatTermsRead {
  ok: boolean
  terms: TenantSeatTerms
  /** The live subscription row's id, for the door's Stripe writes. */
  subscriptionId: string | null
  error: string | null
}

export async function resolveTenantSeatTerms(svc: Svc, brokerageId: string): Promise<TenantSeatTermsRead> {
  const { data, error } = await svc
    .from("subscriptions")
    .select("id, extra_seats, seat_packages, custom_seat_limit, status, updated_at")
    .eq("brokerage_id", brokerageId)
    .in("status", ["active", "trialing", "past_due", "paused"])
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) return { ok: false, terms: {}, subscriptionId: null, error: error.message }
  const row = (data ?? null) as { id: string; extra_seats?: number | null; seat_packages?: number | null; custom_seat_limit?: number | null } | null
  // No live row is an honest zero: a tenant with no subscription has bought no
  // seats and negotiated none. That is the band, not a refusal.
  if (!row) return { ok: true, terms: { extraSeats: 0, seatPackages: 0, customSeatLimit: null }, subscriptionId: null, error: null }
  return {
    ok: true,
    terms: {
      extraSeats: Math.max(0, Math.floor(Number(row.extra_seats ?? 0)) || 0),
      seatPackages: Math.max(0, Math.floor(Number(row.seat_packages ?? 0)) || 0),
      customSeatLimit: typeof row.custom_seat_limit === "number" && Number.isInteger(row.custom_seat_limit) && row.custom_seat_limit >= 0 ? row.custom_seat_limit : null,
    },
    subscriptionId: row.id,
    error: null,
  }
}

// ─── ONE GATE, EVERY ADD PATH ────────────────────────────────────────────────
//
// A cap enforced on one path is not a cap. Before this, two of the five ways a
// person becomes a seat holder in a tenant checked seats (the tenant invite and
// the god-console create) and three did not: the recruiting provisioner
// (app/api/recruiting/provision-agent) minted an `agent` user outright, a role
// CHANGE through updateUser turned a contact or a vendor into an agent, and
// REACTIVATING a suspended user handed back a seat the count had already
// released. All five now call this.
//
// IT FAILS CLOSED, in all four of the ways it can fail to know:
//   · the tenant row cannot be read      ⇒ refuse
//   · the seat count cannot be read      ⇒ refuse   (SeatUsage.ok)
//   · the plan catalog cannot be read  ⇒ refuse   (CatalogSeatLimitRead.ok)
//   · the tenant's seat terms (purchased packages / custom count) cannot be
//     read                               ⇒ refuse   (TenantSeatTermsRead.ok)
// and each refusal says WHICH, so an operator is never left reading "denied".
// An unknown TIER is not in that list: it resolves to the floor tier's cap
// (seatLimitForTier) and produces an ordinary over-limit refusal naming the
// upgrade, which is a better answer than a dead end.

export type SeatGateReason =
  | "not_a_seat"          // partner/contact/system role — never consumed a seat
  | "already_seated"      // this person already holds one of this tenant's seats
  | "within_limit"
  | "over_limit"
  | "tenant_unreadable"
  | "seat_count_unreadable"
  | "catalog_unreadable"
  | "seat_terms_unreadable" // the tenant's purchased / negotiated seats could not be read

export interface SeatGateVerdict {
  allowed: boolean
  reason: SeatGateReason
  /** Present whenever the gate could actually run — carries the upgrade target. */
  decision: SeatDecision | null
  /** The sentence to show. Null only when allowed. */
  message: string | null
  seatCount: number | null
  tier: string | null
}

/**
 * THE seat gate. Tenant is taken as an ID the caller resolved FROM THE SESSION
 * (CLAUDE.md §4) — never from a request body; every call site below resolves it
 * from the authenticated user or from a platform-staff-gated target.
 *
 * `seatsRequested` defaults to 1 (adding one person). Pass 0 to ask "what is the
 * state right now" without inventing an overage.
 */
export async function seatGate(
  svc: Svc,
  brokerageId: string,
  role: UserDomainRole | string,
  opts?: {
    seatsRequested?: number
    subjectUserId?: string | null
    /** Will this person PRODUCE? For a LICENSED role (broker / broker_owner)
     *  only `false` matters — it is the tenant's exemption, and the caller
     *  that admits on it must also RECORD it (setLicensedProducerExemption) or
     *  the meter bills the seat tomorrow. For the seat-by-production admin it
     *  is "will they hold an agents record". Omitted → roleProducesOnTier
     *  answers (licensed: yes; admin: the provisioning spec for the tier). */
    produces?: boolean
  },
): Promise<SeatGateVerdict> {
  // Roles that are never a seat, whatever the tenant looks like: free staff,
  // partners, contacts, lenders, the AI-ISA system actor. They must never eat
  // a subscription seat — a brokerage's contact list would swallow the plan on
  // its first import, and (wave 78A) a TC or ISA hired by a solo agent would
  // have taken the seat the plan sold for a second producer.
  if (!roleConsumesSeat(role, { produces: true })) {
    return { allowed: true, reason: "not_a_seat", decision: null, message: null, seatCount: null, tier: null }
  }

  const { data: tenant, error: tenantErr } = await svc
    .from("brokerages")
    .select("plan_tier, billing_metadata")
    .eq("id", brokerageId)
    .maybeSingle()
  if (tenantErr || !tenant) {
    return {
      allowed: false,
      reason: "tenant_unreadable",
      decision: null,
      seatCount: null,
      tier: null,
      message: `Seat check could not run: this workspace's plan could not be read${tenantErr ? ` (${tenantErr.message})` : ""}. The seat was not added.`,
    }
  }

  const tier = (tenant as { plan_tier?: string | null }).plan_tier ?? null

  // A seat-by-production admin is a seat only if this person will produce, and
  // a licensed broker is a seat unless the caller states the exemption. The
  // tier had to be read first (the solo/team owner produces, a brokerage-tier
  // admin does not), which is why this check sits after the tenant read.
  const produces = opts?.produces ?? roleProducesOnTier(role, tier)
  if (!roleConsumesSeat(role, { produces })) {
    return { allowed: true, reason: "not_a_seat", decision: null, message: null, seatCount: null, tier }
  }

  const usage = await resolveSeatUsage(svc, brokerageId)
  if (!usage.ok) {
    return {
      allowed: false,
      reason: "seat_count_unreadable",
      decision: null,
      seatCount: null,
      tier,
      message: "Seat check could not run: the number of seats in use could not be read. The seat was not added.",
    }
  }

  // A person who ALREADY holds one of this tenant's seats is not an ADD: a
  // rename, a swap from tc to agent, a re-invite of someone already seated. They
  // are inside seatHolderIds, so charging them a second seat would refuse an
  // edit that costs the plan nothing. Checked HERE rather than from a caller's
  // guess, off the same single read the count comes from. Note a SUSPENDED user
  // is deliberately not in that set — reactivating them IS an add.
  if (opts?.subjectUserId && usage.seatHolderIds.includes(opts.subjectUserId)) {
    return {
      allowed: true, reason: "already_seated", decision: null, message: null,
      seatCount: usage.seatCount, tier,
    }
  }

  const catalog = await resolveCatalogSeatLimits(svc)
  if (!catalog.ok) {
    return {
      allowed: false,
      reason: "catalog_unreadable",
      decision: null,
      seatCount: usage.seatCount,
      tier,
      message: `Seat check could not run: the plan catalog could not be read${catalog.error ? ` (${catalog.error})` : ""}. The seat was not added.`,
    }
  }

  // The tenant's OWN terms — purchased seat packages and a negotiated custom
  // count — read from the subscription row. Refused ⇒ refuse, by name.
  const seatTerms = await resolveTenantSeatTerms(svc, brokerageId)
  if (!seatTerms.ok) {
    return {
      allowed: false,
      reason: "seat_terms_unreadable",
      decision: null,
      seatCount: usage.seatCount,
      tier,
      message: `Seat check could not run: this workspace's purchased seats could not be read${seatTerms.error ? ` (${seatTerms.error})` : ""}. The seat was not added.`,
    }
  }

  const decision = seatDecision(
    tier,
    usage.seatCount,
    parseSeatOverride((tenant as { billing_metadata?: unknown }).billing_metadata),
    opts?.seatsRequested ?? 1,
    catalog.limits,
    { terms: seatTerms.terms, packages: catalog.packages },
  )

  return {
    allowed: decision.withinLimit,
    reason: decision.withinLimit ? "within_limit" : "over_limit",
    decision,
    seatCount: usage.seatCount,
    tier,
    message: decision.withinLimit ? null : seatDecisionMessage(decision),
  }
}
// NOT ADDED: an `upgradeTargetOf(verdict)` convenience. It would have had zero
// callers the moment it was written — every surface that wants the tier reads
// `verdict.decision.upgradeTo` directly (see app/api/recruiting/provision-agent),
// and an export nothing references is the orphan this repo keeps burning down.

// ── OFFICE SEAT OWNERSHIP (wave 150, lane 150C — C34: "a brokerage location has its own … seat ownership") ─────
// The tenant band above decides how many seats the SUBSCRIPTION carries; an office MAY additionally own a cap of its
// own (locations.seat_cap, m957). This gate is the office half and runs AFTER seatGate — it never admits what the
// tenant band refused, it only narrows. Seats are counted as the people PINNED to the office (users.location_id,
// m423), excluding the subject when they already sit there (a re-placement is not an add). Fail closed: a refused
// read refuses the placement, by name. NULL seat_cap → the tenant band alone decides ("no_office_cap").
// Consumer: lib/kernel/tenant-creation.ts placeSeat (initial agents, invites, consented-transfer placement).

export type LocationSeatGateReason = "no_office_cap" | "within_office_cap" | "over_office_cap" | "office_unreadable" | "office_not_in_tenant" | "office_archived" | "office_seats_unreadable"

export interface LocationSeatGateVerdict { allowed: boolean; reason: LocationSeatGateReason; seatCap: number | null; seated: number | null; message: string | null }

export async function locationSeatGate(svc: Svc, brokerageId: string, locationId: string, opts?: { subjectUserId?: string | null }): Promise<LocationSeatGateVerdict> {
  const { data: office, error } = await svc.from("locations").select("id, brokerage_id, seat_cap, status, name").eq("id", locationId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { allowed: false, reason: "office_unreadable", seatCap: null, seated: null, message: `Office seat check could not run (${error.message}). The seat was not placed.` }
  const row = office as { seat_cap?: number | null; status?: string | null; name?: string | null } | null
  if (!row) return { allowed: false, reason: "office_not_in_tenant", seatCap: null, seated: null, message: "That office is not one of this workspace's offices. The seat was not placed." }
  if ((row.status ?? "active") !== "active") return { allowed: false, reason: "office_archived", seatCap: row.seat_cap ?? null, seated: null, message: `The office "${row.name ?? locationId}" is archived. The seat was not placed.` }
  const cap = typeof row.seat_cap === "number" ? row.seat_cap : null
  if (cap === null) return { allowed: true, reason: "no_office_cap", seatCap: null, seated: null, message: null }
  const { data: pinned, error: pinErr } = await svc.from("users").select("id, user_type, status, deleted_at").eq("brokerage_id", brokerageId).eq("location_id", locationId)
  if (pinErr) return { allowed: false, reason: "office_seats_unreadable", seatCap: cap, seated: null, message: `Office seat check could not run (${pinErr.message}). The seat was not placed.` }
  // A suspended, inactive or removed member owns no office seat (wave 159 QZ, lane QC1 — the same predicate as the tenant count).
  const seated = ((pinned ?? []) as Array<{ id: string; user_type: string | null; status?: string | null; deleted_at?: string | null }>).filter((u) => u.id !== opts?.subjectUserId && holdsWorkingSeatStatus(u) && roleConsumesSeat(String(u.user_type ?? ""), { produces: true })).length
  const allowed = seated + 1 <= cap
  return { allowed, reason: allowed ? "within_office_cap" : "over_office_cap", seatCap: cap, seated, message: allowed ? null : `The office "${row.name ?? locationId}" owns ${cap} seat${cap === 1 ? "" : "s"} and ${seated} ${seated === 1 ? "is" : "are"} in use. Raise the office's seat ownership or place the person in another office.` }
}

// ─── THE SEAT LEDGER (wave 159 round QZ, lane QC1 — gates QZ35 and QZ07) ────────────────────────────────────────────────
//
// WHO HOLDS WHICH SEAT, AND WHO PAYS FOR IT — one row per person, read from the ONE count above (resolveSeatUsage decides
// who is a revenue seat; this never re-decides it), so the Business administration hub, the seat purchase preview and the
// bill agree by construction (`usageAgrees`). What it adds is the CLASSIFICATION a person needs to read the bill:
//
//   state   active · invited (pending, not yet accepted) · invite_expired · invite_revoked (revoked before it was accepted:
//           the revoke door releases the seat, so the row is normally NOT counted; when the seat was kept — the invitee
//           signed in, or that could not be confirmed — it still counts and the hub says so) · suspended · inactive · removed
//   seat    revenue (a billed producer seat, counted ONCE however many roles, offices, teams or responsibilities the person
//           holds) · account (a solo or team plan's own account holder whom the count does not seat: the plan's price covers
//           them — never shown as staff) · staff (a working role that is never billed) · partner (a vendor — no seat) · none
//   payer   sponsored (the brokerage's subscription pays the seat for its producer — lib/kernel/sponsor-conversion.ts
//           sponsorSeatExclusion, the ONE rule) · account_holder (the payer's own seat: a finance admin, or a solo / team
//           plan's account holder) · billed (any other revenue seat)
//
// Staff and sponsored seats are DISTINCT numbers; extra role grants on a revenue seat are reported as ABSORBED, never added.
// Fails closed: any refused read returns ok:false and names it — a ledger that could not read is never shown as "no seats".

export const MEMBER_STATES = ["active", "invited", "invite_expired", "invite_revoked", "suspended", "inactive", "removed"] as const
export type MemberState = (typeof MEMBER_STATES)[number]
/** Listed, never counted: access removed, switched off, or an invitation revoked whose seat was released. The ONE rule the
 *  ledger and its scoped view (app/actions/billing.ts getSeatLedgerAction) both count `notCounted` by. */
export function isNotCountedRow(r: { state: MemberState; countsTowardLimit: boolean }): boolean {
  if (r.countsTowardLimit) return false
  return r.state === "suspended" || r.state === "inactive" || r.state === "removed" || r.state === "invite_revoked"
}
export const SEAT_CLASSES = ["revenue", "account", "staff", "partner", "none"] as const
export type SeatClass = (typeof SEAT_CLASSES)[number]
export type SeatPayer = "sponsored" | "account_holder" | "billed"

export interface SeatLedgerRow {
  userId: string
  name: string
  email: string | null
  primaryRole: string | null
  /** Every role the person holds (primary first, then role grants), each ONCE. */
  roles: string[]
  state: MemberState
  seatClass: SeatClass
  /** True exactly when resolveSeatUsage counts this person — the number the limit and the bill read. */
  countsTowardLimit: boolean
  payer: SeatPayer | null
  invite: { status: "pending" | "expired" | "revoked"; expiresAt: string | null; sentAt: string | null } | null
  /** An agents record switched off while the person still holds a revenue seat — billed until access is removed. */
  deactivatedProducerStillSeated: boolean
  locationId: string | null
  teamId: string | null
}

export interface SeatLedger {
  ok: boolean
  error?: string
  tier: string | null
  rows: SeatLedgerRow[]
  /** === resolveSeatUsage(...).seatCount — every counted revenue seat, once. */
  revenueSeats: number
  revenueActive: number
  /** Revenue seats held by an invitation that has not been accepted (reserved against the limit; shown apart from active). */
  revenueInvited: number
  sponsoredSeats: number
  accountHolderSeats: number
  staffSeats: number
  partners: number
  /** Suspended, inactive or removed people, and revoked invitations whose seat was released — listed, never counted (isNotCountedRow). */
  notCounted: number
  /** Role grants beyond the first held by revenue-seat holders — each person is still ONE seat. */
  extraAssignmentsAbsorbed: number
  /** The ledger's revenue count equals the gate's count (the proof reads it; a false here is a defect, never hidden). */
  usageAgrees: boolean
  usage: SeatUsage
}

const nameOf = (u: { first_name?: string | null; last_name?: string | null; email?: string | null }): string =>
  [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.email || "Unnamed member"

export async function resolveSeatLedger(svc: Svc, brokerageId: string, opts?: { now?: Date }): Promise<SeatLedger> {
  const now = opts?.now ?? new Date()
  const empty = (error: string, usage: SeatUsage): SeatLedger => ({ ok: false, error, tier: null, rows: [], revenueSeats: 0, revenueActive: 0, revenueInvited: 0, sponsoredSeats: 0, accountHolderSeats: 0, staffSeats: 0, partners: 0, notCounted: 0, extraAssignmentsAbsorbed: 0, usageAgrees: false, usage })
  const usage = await resolveSeatUsage(svc, brokerageId)
  if (!usage.ok) return empty("the seat count could not be read — no seat is shown until it can be", usage)
  const [usersRes, rolesRes, agentsRes, invitesRes, tenantRes] = await Promise.all([
    svc.from("users").select("id, first_name, last_name, email, user_type, status, deleted_at, location_id, team_id").eq("brokerage_id", brokerageId),
    svc.from("user_role_assignments").select("user_id, role").eq("brokerage_id", brokerageId),
    svc.from("agents").select("user_id, is_active").eq("brokerage_id", brokerageId),
    svc.from("user_invitations").select("email, status, expires_at, created_at, accepted_user_id").eq("brokerage_id", brokerageId),
    svc.from("brokerages").select("plan_tier").eq("id", brokerageId).maybeSingle(),
  ])
  for (const [what, r] of [["members", usersRes], ["role grants", rolesRes], ["agent records", agentsRes], ["invitations", invitesRes], ["plan", tenantRes]] as const) {
    const e = (r as { error: { message?: string } | null }).error
    if (e) return empty(`${what} could not be read (${e.message ?? "refused"})`, usage)
  }
  const tier = ((tenantRes.data ?? null) as { plan_tier?: string | null } | null)?.plan_tier ?? null
  const grants = new Map<string, string[]>()
  for (const g of (rolesRes.data ?? []) as Array<{ user_id: string | null; role: string | null }>) {
    if (g.user_id && g.role) grants.set(g.user_id, [...(grants.get(g.user_id) ?? []), g.role])
  }
  const switchedOff = new Set<string>()
  for (const a of (agentsRes.data ?? []) as Array<{ user_id: string | null; is_active: boolean | null }>) if (a.user_id && a.is_active === false) switchedOff.add(a.user_id)
  const invitesByEmail = new Map<string, Array<{ status: string | null; expires_at: string | null; created_at: string | null; accepted_user_id: string | null }>>()
  for (const i of (invitesRes.data ?? []) as Array<{ email: string | null; status: string | null; expires_at: string | null; created_at: string | null; accepted_user_id: string | null }>) {
    const k = String(i.email ?? "").trim().toLowerCase()
    if (k) invitesByEmail.set(k, [...(invitesByEmail.get(k) ?? []), i])
  }
  const holders = new Set(usage.seatHolderIds)
  const staffRoles = new Set<string>(WORKSPACE_STAFF_ROLES as readonly string[])
  const partnerRoles = new Set<string>(PARTNER_ROLES as readonly string[])
  const rows: SeatLedgerRow[] = []
  let extra = 0
  for (const u of (usersRes.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null; user_type: string | null; status: string | null; deleted_at: string | null; location_id: string | null; team_id: string | null }>) {
    const roles = [...new Set([u.user_type ?? "", ...(grants.get(u.id) ?? [])].filter(Boolean))]
    const invites = invitesByEmail.get(String(u.email ?? "").trim().toLowerCase()) ?? []
    const accepted = invites.some((i) => i.status === "accepted")
    const pending = invites.filter((i) => i.status === "pending").sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))[0] ?? null
    const revoked = invites.find((i) => i.status === "revoked") ?? null
    let invite: SeatLedgerRow["invite"] = null
    let state: MemberState
    if (u.deleted_at) state = "removed"
    else if (u.status === "suspended") state = "suspended"
    // A revoked, never-accepted invitation whose seat the revoke door released reads as what it is, not as a switched-off member.
    else if (u.status === "inactive" && !(revoked && !accepted && !pending)) state = "inactive"
    else if (!accepted && pending) {
      const expired = !!pending.expires_at && Date.parse(pending.expires_at) < now.getTime()
      state = expired ? "invite_expired" : "invited"
      invite = { status: expired ? "expired" : "pending", expiresAt: pending.expires_at, sentAt: pending.created_at }
    } else if (!accepted && revoked) {
      state = "invite_revoked"
      invite = { status: "revoked", expiresAt: revoked.expires_at, sentAt: revoked.created_at }
    } else state = "active"
    const counts = holders.has(u.id)
    // The payer rule (sponsorSeatExclusion) also says who the ACCOUNT HOLDER of a solo or team plan is; when the count does not
    // seat them (a solo plan's admin seat), the plan covers them — they are the account, not "staff never billed".
    const exclusion = sponsorSeatExclusion(u.user_type, tier)
    const holdsTheAccount = (tier === "solo_agent" || tier === "team") && !!exclusion && exclusion.kind !== "not_producer"
    const seatClass: SeatClass = counts ? "revenue"
      : !holdsWorkingSeatStatus(u) ? "none"
      : holdsTheAccount ? "account"
      : roles.some((r) => staffRoles.has(r)) ? "staff"
      : roles.some((r) => partnerRoles.has(r)) ? "partner"
      : "none"
    let payer: SeatPayer | null = null
    if (seatClass === "account") payer = "account_holder"
    if (seatClass === "revenue") {
      const x = exclusion
      payer = !x ? "sponsored" : x.kind === "not_producer" ? "billed" : "account_holder"
      extra += Math.max(0, roles.length - 1)
    }
    rows.push({
      userId: u.id, name: nameOf(u), email: u.email ?? null, primaryRole: u.user_type ?? null, roles, state, seatClass,
      countsTowardLimit: counts, payer, invite, deactivatedProducerStillSeated: counts && switchedOff.has(u.id),
      locationId: u.location_id ?? null, teamId: u.team_id ?? null,
    })
  }
  const order: Record<SeatClass, number> = { revenue: 0, account: 1, staff: 2, partner: 3, none: 4 }
  rows.sort((a, b) => order[a.seatClass] - order[b.seatClass] || a.name.localeCompare(b.name))
  const revenue = rows.filter((r) => r.seatClass === "revenue")
  const revenueInvited = revenue.filter((r) => r.state === "invited" || r.state === "invite_expired").length
  return {
    ok: true, tier, rows,
    revenueSeats: revenue.length,
    revenueActive: revenue.length - revenueInvited,
    revenueInvited,
    sponsoredSeats: revenue.filter((r) => r.payer === "sponsored").length,
    accountHolderSeats: revenue.filter((r) => r.payer === "account_holder").length,
    staffSeats: rows.filter((r) => r.seatClass === "staff").length,
    partners: rows.filter((r) => r.seatClass === "partner").length,
    notCounted: rows.filter(isNotCountedRow).length,
    extraAssignmentsAbsorbed: extra,
    usageAgrees: revenue.length === usage.seatCount,
    usage,
  }
}

// ─── ACCOUNT SETUP GAPS (wave 159 round QZ, lane UF) ─────────────────────────────────────────────────────────────────────
//
// WHO CANNOT OPEN THEIR WORKSPACE YET — a person whose role needs a domain record that does not exist: an agent, ISA or team lead
// with no `agents` row, a transaction coordinator with no `transaction_coordinators` row (the coordinator profile).
// MOVED HERE (CLAUDE.md §1.1) from app/dashboard/admin/users/page.tsx, where it was the page's own inline read (REQUIRES_AGENTS_ROW,
// REQUIRES_TC_ROW, isDomainRecordMissing) — so User Management flagged "Lena Brandt can't open the coordinator workspace yet"
// while Settings → Business administration showed her a plain green "Active". Both now read THIS, and say it in these words.
// Fails closed: a refused read is { ok: false } and the caller says the check could not run — never "everyone is set up".

export type AccountSetupGap = "agent_record" | "coordinator_profile"
const NEEDS_AGENT_RECORD: ReadonlySet<string> = new Set(["agent", "isa", "team_lead"])
const NEEDS_COORDINATOR_PROFILE: ReadonlySet<string> = new Set(["tc"])
/** The coordinator roster's own page — where an admin creates the coordinator profile a TC needs. */
export const COORDINATOR_SETUP_HREF = "/dashboard/settings/team/tc"
/** What the gap stops, after the person's name: "<name> can't open the coordinator workspace yet — …". */
export const ACCOUNT_SETUP_GAP_WORDS: Readonly<Record<AccountSetupGap, string>> = {
  coordinator_profile: "can't open the coordinator workspace yet — the coordinator profile is missing",
  agent_record: "can't own contacts, deals or commissions until an agent record exists",
}

/** Each person (primary user_type) whose role needs a record this tenant does not hold for them. Tenant-pinned on both reads. */
export async function readAccountSetupGaps(
  svc: Svc,
  brokerageId: string,
  people: ReadonlyArray<{ id: string; userType: string | null }>,
): Promise<{ ok: true; gaps: Map<string, AccountSetupGap> } | { ok: false; error: string }> {
  const gaps = new Map<string, AccountSetupGap>()
  const ids = [...new Set(people.map((p) => p.id).filter(Boolean))]
  if (!brokerageId || ids.length === 0) return { ok: true, gaps }
  const [agentRes, tcRes] = await Promise.all([
    svc.from("agents").select("user_id").in("user_id", ids).eq("brokerage_id", brokerageId),
    svc.from("transaction_coordinators").select("user_id").in("user_id", ids).eq("brokerage_id", brokerageId),
  ])
  const refused = (agentRes as { error: { message?: string } | null }).error ?? (tcRes as { error: { message?: string } | null }).error
  if (refused) return { ok: false, error: `the account setup check could not be read (${refused.message ?? "refused"})` }
  const agentUserIds = new Set(((agentRes.data ?? []) as Array<{ user_id: string | null }>).map((r) => r.user_id))
  const tcUserIds = new Set(((tcRes.data ?? []) as Array<{ user_id: string | null }>).map((r) => r.user_id))
  for (const p of people) {
    const role = p.userType ?? ""
    if (NEEDS_AGENT_RECORD.has(role) && !agentUserIds.has(p.id)) gaps.set(p.id, "agent_record")
    else if (NEEDS_COORDINATOR_PROFILE.has(role) && !tcUserIds.has(p.id)) gaps.set(p.id, "coordinator_profile")
  }
  return { ok: true, gaps }
}

// ─── THE SEAT PURCHASE PREVIEW (wave 159 round QZ, lane QC1 — gate QZ07: "seat availability, purchase, proration and payer
// before any charge") ────────────────────────────────────────────────────────────────────────────────────────────────────
//
// PURE. What changing the seat-package quantity costs, computed the way Stripe computes a `create_prorations` quantity change
// (docs.stripe.com/billing/subscriptions/prorations): a CREDIT for the unused time on the old quantity and a CHARGE for the
// remaining time on the new one, each `quantity × unit price × fraction of the period left`, rounded to the cent, both landing on
// the NEXT invoice. The purchase passes the SAME `prorationAt` to Stripe as `proration_date`
// (lib/billing/stripe-subscription-ops.ts stripeSetSeatPackages), so the charge is the one previewed. During a trial nothing is
// prorated: the new quantity is billed when the trial ends.

export interface SeatPackageChangePreview {
  fromPackages: number
  toPackages: number
  deltaPackages: number
  packageSize: number
  packagePriceCents: number
  /** Seats the change adds (negative: removes). */
  seatDelta: number
  /** Share of the current billing period left at `prorationAt` (0..1); null when the period is not known. */
  fractionRemaining: number | null
  creditCents: number
  chargeCents: number
  /** chargeCents − creditCents — what the next invoice gains now (negative = a credit). */
  proratedNetCents: number
  /** toPackages × price — the seat packages' line on every renewal. */
  seatPackagesRenewalCents: number
  /** plan + seat packages at renewal, when the plan's price is known and the period is monthly; else null (shown apart). */
  renewalTotalCents: number | null
  periodEnd: string | null
  trialing: boolean
  prorationAtUnix: number
}

export function previewSeatPackageChange(i: {
  fromPackages: number; toPackages: number; packageSize: number; packagePriceCents: number
  periodStart: string | null; periodEnd: string | null; prorationAt: Date; planMonthlyCents: number | null; trialing: boolean
}): SeatPackageChangePreview {
  const from = Math.max(0, Math.floor(i.fromPackages) || 0)
  const to = Math.max(0, Math.floor(i.toPackages) || 0)
  const price = Math.max(0, Math.round(i.packagePriceCents) || 0)
  const size = Math.max(0, Math.floor(i.packageSize) || 0)
  const start = i.periodStart ? Date.parse(i.periodStart) : NaN
  const end = i.periodEnd ? Date.parse(i.periodEnd) : NaN
  const at = i.prorationAt.getTime()
  const known = Number.isFinite(start) && Number.isFinite(end) && end > start
  const fraction = known ? Math.min(1, Math.max(0, (end - Math.min(Math.max(at, start), end)) / (end - start))) : null
  const prorate = !i.trialing && fraction !== null
  const creditCents = prorate ? Math.round(from * price * (fraction as number)) : 0
  const chargeCents = prorate ? Math.round(to * price * (fraction as number)) : 0
  const monthly = known && end - start <= 40 * 86_400_000
  return {
    fromPackages: from, toPackages: to, deltaPackages: to - from, packageSize: size, packagePriceCents: price,
    seatDelta: (to - from) * size, fractionRemaining: fraction, creditCents, chargeCents, proratedNetCents: chargeCents - creditCents,
    seatPackagesRenewalCents: to * price,
    renewalTotalCents: monthly && i.planMonthlyCents !== null ? i.planMonthlyCents + to * price : null,
    periodEnd: i.periodEnd, trialing: i.trialing, prorationAtUnix: Math.floor(at / 1000),
  }
}
