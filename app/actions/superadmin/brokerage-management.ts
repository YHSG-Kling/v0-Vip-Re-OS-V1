"use server"

/**
 * Superadmin brokerage lifecycle management.
 *
 * Every action gates on user_type='superadmin' and writes a row to
 * superadmin_audit_log so the chain of custody on tier/state changes is
 * complete — state RE commissions occasionally audit broker-tools, and
 * "who changed what when" is table stakes.
 *
 * Actions:
 *   listBrokeragesAction(filter)         — full cross-tenant list
 *   getBrokerageDetailAction(brokerageId)
 *   changeBrokerageTierAction({brokerageId, newTier})
 *   suspendBrokerageAction({brokerageId, reason})
 *   reactivateBrokerageAction({brokerageId})
 *   cancelBrokerageAction({brokerageId, reason})
 *   listSuperadminAuditLogAction(limit)   — read the ledger (audit viewer page)
 *   listRefundableInvoicesAction(brokerageId) · issueRefundAction({brokerageId, reason, invoiceId?, amountCents?, requestId?})
 *
 * WAVE 159 ROUND QZ (lane QP, gate QZ06) — platform support diagnoses WITHOUT act-as:
 *   listBrokeragesAction(filter)          — PAGINATED directory (search, status, tier, setup, health, incidents, seats,
 *                                           subscription, usage, offices), one tenant_directory.view audit row per view
 *   openTenantSupportGrantFormAction(form) — a recorded read grant: purpose + a case proven to be this tenant's + a note
 *   getBrokerageDetailAction(id, {grantId}) — the tenant's business under that grant; one tenant_access.view row per view
 *                                           (written BEFORE the read); secrets and payment instruments redacted; lists capped
 *   compareTenantUserViewAction(…)        — "what this user sees", from the product's own scope resolvers, no impersonation
 *   endTenantSupportGrantFormAction(form)  — close a grant early (append-only end row)
 * Every lifecycle MUTATION below also needs STEP-UP (lib/auth/platform-guard.ts:requirePlatformStepUp) after its role gate.
 *
 * Lifecycle: active ⇄ suspended → cancelled → archived (terminal).
 *   active     → can do anything
 *   suspended  → all logins blocked, data retained (e.g. failed payment, abuse review)
 *   cancelled  → tenant chose to leave; billing stopped, 90d before archive
 *   archived   → eligible for purge (handled by separate cron, not this commit)
 */

import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { requireSuperadmin, requirePlatformStepUp, requirePlatformCapability, loadTenantlessStaffSeat, type TenantlessStaffSeat } from "@/lib/auth/platform-guard"
import {
  forgedIdentityFieldsIn, FORGED_IDENTITY_REFUSAL,
} from "@/lib/platform/platform-staff-roster"
import {
  TENANT_ACCESS_ACTIONS, TENANT_ACCESS_TTL_MINUTES, SUPPORT_VIEW_ROW_CAP,
  loadTenantAccessGrant, findLiveTenantAccessGrant, listTenantAccessCases, verifyTenantAccessCase, validateTenantAccessRequest,
  recordTenantAccessEntry, redactSupportPayload, tenantHealthOf, tenantSectionsFor, PRICE_MISSING_REASON,
  type TenantAccessGrant, type TenantAccessSection, type TenantAccessCaseKind, type TenantHealth,
} from "@/lib/platform/impersonation"
import { resolveSeatUsage, resolveTenantSeatTerms, holdsWorkingSeatStatus } from "@/lib/kernel/seat-usage"
import { effectiveSeatLimit } from "@/lib/kernel/tier-role-matrix"
import { resolveAgentWorkListScope, applyAgentWorkListScope } from "@/lib/auth/agent-work-oversight"
import { resolveLeadVisibility, applyLeadRowScope } from "@/lib/auth/lead-visibility"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { getNavigationForRole } from "@/app/config/navigation-config"
import { toCanonicalRoles } from "@/lib/security/types"
import { syncAiSubscriptionTier } from "@/lib/entitlements/ai-subscription-tier"
import {
  stripeCancelAtPeriodEnd, stripeResume, stripeSwapPrice, stripeExtendTrial, stripePauseCollection,
  computeTrialExtension, 
} from "@/lib/billing/stripe-subscription-ops"

type CanonicalTier = "solo_agent" | "team" | "brokerage" | "multi_location"

// ─────────────────────────────────────────────────────────────────────────────
// THE GATE THIS FILE USED TO CARRY, AND WHY IT ADMITTED NOBODY
// ─────────────────────────────────────────────────────────────────────────────
//
// Every action here called a LOCAL requireSuperadmin() whose whole test was
// `users.user_type !== 'superadmin'`. Measured live: no row in public.users has
// user_type = 'superadmin'. The one platform superadmin account is
// platform_role = 'superadmin' with user_type = 'admin' — because 'admin' is
// also a TENANT user_type, the roster is deliberately carried on platform_role
// (lib/platform/platform-staff-roster.ts). So this gate returned "Forbidden" to
// EVERY caller, and /dashboard/superadmin/brokerages rendered
// "Failed: Forbidden" for the superadmin too. The subtree gate above it
// (requirePlatformStaff) let staff in; this one then refused them the data.
//
// lib/auth/platform-guard.ts:requireSuperadmin reads BOTH identity columns, which
// is the whole reason it exists. Importing it is the fix; the local copy is gone
// so it cannot drift again.
//
// READS vs WRITES. The owner's ruling is "platform needs to see all tenants and
// their users" — a READ grant for the platform staff roster, not for the
// superadmin alone. The two read-only actions below (listBrokeragesAction,
// getBrokerageDetailAction) therefore gate on the platform 'tenants' capability,
// which is exactly what the two PAGES that call them already gate on
// (requirePlatformCapability("tenants") in brokerages/page.tsx and
// brokerages/[id]/page.tsx) — before this change a platform admin/support/
// marketing operator could open those pages and was then handed "Forbidden" by
// the action, which is a gate disagreeing with itself. Every MUTATION in this
// file (tier change, suspend, cancel, refund, trial, pause) stays superadmin-only.

/** Read-only tenant oversight: the platform 'tenants' capability, which the
 *  capability map grants to all four staff roles. Same gate as the pages.
 *  WAVE 159 ROUND QZ (lane QP, QZ06): the gate now also resolves WHO is reading — the staff seat's role (which support sections
 *  it may see) and its tenantlessness (a platform seat attached to a brokerage is the shape of a forged own-row platform_role,
 *  lib/platform/platform-staff-roster.ts:platformStaffTenantRefusal; the database half is OWNER SQL m1373, NOT APPLIED). */
async function requireTenantRead(): Promise<{ ok: true; actor: TenantlessStaffSeat } | { ok: false; error: string }> {
  const gate = await requirePlatformCapability("tenants")
  if (!gate.ok || !gate.userId) return { ok: false, error: gate.error ?? "Forbidden" }
  return loadTenantlessStaffSeat(gate.userId)
}

// TOMBSTONE (wave 159 round QZ, lane QP): the local supportActorAfterGate that read the staff seat and refused a
// tenant-attached one moved, unchanged, to lib/auth/platform-guard.ts:loadTenantlessStaffSeat — the panels' doors
// (requireTenantSupportGrant) need the same answer, and one seat reader cannot drift from itself.

async function requestMeta(): Promise<{ ipAddress: string | null; userAgent: string | null }> {
  const h = await headers()
  return { ipAddress: h.get("x-forwarded-for") ?? h.get("x-real-ip"), userAgent: h.get("user-agent") }
}

async function writeAuditLog(params: {
  actorUserId: string
  actorEmail:  string
  action:      string
  targetType:  string
  targetId?:   string
  details:     Record<string, unknown>
}): Promise<void> {
  try {
    const svc = createServiceClient()
    const hdrs = await headers()
    await svc.from("superadmin_audit_log").insert({
      actor_user_id: params.actorUserId,
      actor_email:   params.actorEmail,
      action:        params.action,
      target_type:   params.targetType,
      target_id:     params.targetId ?? null,
      details:       params.details,
      ip_address:    hdrs.get("x-forwarded-for") ?? hdrs.get("x-real-ip"),
      user_agent:    hdrs.get("user-agent"),
    })
  } catch (err) {
    console.error("[superadmin-audit] write failed:", err)
    // Non-fatal — audit failure shouldn't block the underlying action
  }
}

// ── LIST ─────────────────────────────────────────────────────────────────────

export interface BrokerageListRow {
  id:                 string
  name:               string | null
  slug:               string | null
  is_demo:            boolean
  plan_tier:          CanonicalTier
  tier_display_name:  string | null
  status:             "active" | "suspended" | "cancelled" | "archived"
  signup_source:      string
  onboarding_status:  string
  mrr_cents:          number
  /** WAVE 159 round QZ (lane FJ): false when no monthly price is on record for the tenant's plan (v_platform_margin has no
   *  positive mrr_cents). The page then says "No price on record" instead of printing $0.00 beside "Paying". */
  price_on_record:    boolean
  ai_cost_cents:      number
  margin_cents:       number
  margin_percent:     number | null
  quota_status:       string | null
  team_member_count:  number
  pending_invites:    number
  trial_ends_at:      string | null
  created_at:         string
  city:               string | null
  state:              string | null
  /** WAVE 159 ROUND QZ (QP, QZ06) — the operator's questions: how many offices, is billing current, what is open, is it OK. */
  offices:            number
  subscription_status: string | null
  open_incidents:     number
  health:             TenantHealth
  health_reasons:     string[]
}

/** The directory's filters. Every value is checked against the vocabulary below; an unknown value is REFUSED in words, never
 *  read as "no filter" (a typo must not silently show every tenant). */
export interface TenantDirectoryFilter {
  status?: string
  tier?: string
  search?: string
  setup?: string
  health?: string
  incidents?: string
  seats?: string
  subscription?: string
  usage?: string
  offices?: string
  sort?: string
  page?: number
  pageSize?: number
}
const DIRECTORY_VOCAB: Record<string, readonly string[]> = {
  status: ["active", "suspended", "cancelled", "archived"],
  tier: ["solo_agent", "team", "brokerage", "multi_location"],
  setup: ["pending", "in_progress", "completed", "abandoned"],
  health: ["healthy", "attention", "at_risk"],
  incidents: ["open", "none"],
  seats: ["no_people", "pending_invites", "has_people"],
  subscription: ["active", "trialing", "past_due", "paused", "cancelled", "none"],
  usage: ["ok", "warning", "blocked", "unlimited"],
  offices: ["none", "one", "several"],
  sort: ["newest", "health", "revenue", "name"],
}
/** A directory page is at most this many tenants. A larger page is refused: the directory is for finding a tenant, not exporting the platform. */
const DIRECTORY_PAGE_MAX = 50
const DIRECTORY_PAGE_DEFAULT = 25
const HEALTH_ORDER: Record<TenantHealth, number> = { at_risk: 0, attention: 1, healthy: 2 }

/** Why the directory is not shown: a filter it does not know (clearing the filters helps), or a read it could not make (they do not). */
export type DirectoryRefusal = "filter" | "unreadable" | "forbidden"
/** The words a person reads when a directory read is refused. The database's own text is logged, never shown (wave 159 QZ, lane FJ:
 *  the page printed "permission denied for table brokerages" in red). */
const DIRECTORY_UNREADABLE = "We couldn't load the tenant directory just now. Nothing was changed."

/** Billing states in which the customer is being charged — the ones a missing price is an anomaly for. */
const CHARGED_SUBSCRIPTION_STATES = new Set(["active", "past_due"])
/** Rows read per request when counting people and invitations across the platform; the read pages until a short page. */
const PEOPLE_READ_PAGE = 1000
const PEOPLE_READ_MAX_PAGES = 200

/**
 * WHO HAS JOINED EACH CUSTOMER (wave 159 round QZ, lane FJ). The directory used to read v_brokerage_onboarding_progress, whose
 * team_member_count and pending_invites come from ONE GROUP BY over brokerages LEFT JOIN user_invitations LEFT JOIN users — a
 * cross product, so a customer with 3 invitations and 10 members reads 30 members and 30 × pending (measured live 2026-12-16:
 * the definition is exactly that join; latent today only because user_invitations holds 0 rows). It also counted suspended and
 * removed people. The count now comes from the people themselves, with the ONE working-seat predicate the seat count, the office
 * cap and the seat ledger read (lib/kernel/seat-usage.ts:holdsWorkingSeatStatus), and portal clients and vendors are not members —
 * the same split the view meant and the tenant's own People-and-seats page draws. Pages through every row; a refusal is returned.
 */
async function readPeopleByBrokerage(svc: ReturnType<typeof createServiceClient>): Promise<
  { ok: true; members: Map<string, number>; pendingInvites: Map<string, number> } | { ok: false; error: string }
> {
  const members = new Map<string, number>()
  const pendingInvites = new Map<string, number>()
  for (let page = 0; ; page++) {
    if (page >= PEOPLE_READ_MAX_PAGES) return { ok: false, error: "too many people to count on one page" }
    const { data, error } = await svc.from("users").select("id, brokerage_id, user_type, status, deleted_at").order("id", { ascending: true })
      .range(page * PEOPLE_READ_PAGE, page * PEOPLE_READ_PAGE + PEOPLE_READ_PAGE - 1)
    if (error) return { ok: false, error: error.message }
    const rows = (data ?? []) as Array<{ brokerage_id: string | null; user_type: string | null; status: string | null; deleted_at: string | null }>
    for (const u of rows) {
      if (!u.brokerage_id || u.user_type === "contact" || u.user_type === "vendor" || !holdsWorkingSeatStatus(u)) continue
      members.set(u.brokerage_id, (members.get(u.brokerage_id) ?? 0) + 1)
    }
    if (rows.length < PEOPLE_READ_PAGE) break
  }
  for (let page = 0; ; page++) {
    if (page >= PEOPLE_READ_MAX_PAGES) return { ok: false, error: "too many invitations to count on one page" }
    const { data, error } = await svc.from("user_invitations").select("id, brokerage_id").eq("status", "pending").order("id", { ascending: true })
      .range(page * PEOPLE_READ_PAGE, page * PEOPLE_READ_PAGE + PEOPLE_READ_PAGE - 1)
    if (error) return { ok: false, error: error.message }
    const rows = (data ?? []) as Array<{ brokerage_id: string | null }>
    for (const i of rows) if (i.brokerage_id) pendingInvites.set(i.brokerage_id, (pendingInvites.get(i.brokerage_id) ?? 0) + 1)
    if (rows.length < PEOPLE_READ_PAGE) break
  }
  return { ok: true, members, pendingInvites }
}

/**
 * THE DIRECTORY ROW, ONE BUILDER (wave 159 round QZ, lane FJ). The directory and the drill-in's summary above the support-case
 * gate draw the SAME facts — plan, account, billing, health and its reasons, offices, people, open incidents — so both read them
 * here; `onlyId` narrows the brokerage read to one customer. Every read's refusal is a refusal (§3: a refused incident read is
 * byte-identical to "nothing open", which on an incident column is a false all-clear); the raw message is logged, not returned.
 */
async function buildDirectoryRows(svc: ReturnType<typeof createServiceClient>, onlyId?: string): Promise<
  { ok: true; rows: BrokerageListRow[]; incidentCountsCapped: boolean } | { ok: false; error: string; refusal: DirectoryRefusal }
> {
  const unreadable = (what: string, message: string) => {
    console.error(`[tenant-directory] ${what} read refused:`, message)
    return { ok: false as const, error: DIRECTORY_UNREADABLE, refusal: "unreadable" as const }
  }
  // Pull from v_platform_margin (Commit B) + brokerages base
  const { data: marginRows, error: marginErr } = await svc.from("v_platform_margin").select("*")
  if (marginErr) return unreadable("v_platform_margin", marginErr.message)

  let bq = svc
    .from("brokerages")
    .select("id, name, slug, is_demo, plan_tier, status, signup_source, onboarding_status, trial_ends_at, created_at, city, state")
  if (onlyId) bq = bq.eq("id", onlyId)
  const { data: brokerages, error: bErr } = await bq
  if (bErr) return unreadable("brokerages", bErr.message)

  // The operator's other questions, one read each — every read's refusal is a refusal of the page.
  const INCIDENT_CAP = 5000
  const [people, locRes, subRes, ticketRes, findingRes, errorRes] = await Promise.all([
    readPeopleByBrokerage(svc),
    svc.from("locations").select("brokerage_id, status"),
    svc.from("subscriptions").select("brokerage_id, status, created_at").order("created_at", { ascending: false }),
    svc.from("support_tickets").select("brokerage_id").eq("lane", "tenant_to_platform").in("status", ["open", "in_progress"]).limit(INCIDENT_CAP),
    svc.from("platform_sentinel_actions").select("brokerage_id").in("status", ["proposed", "approved"]).limit(INCIDENT_CAP),
    svc.from("automation_errors").select("brokerage_id").in("status", ["open", "investigating"]).limit(INCIDENT_CAP),
  ])
  if (!people.ok) return unreadable("people", people.error)
  const refused = [locRes, subRes, ticketRes, findingRes, errorRes].find((r) => r.error)
  if (refused) return unreadable("offices, billing or incidents", refused.error?.message ?? "refused")
  const incidentCountsCapped = [ticketRes, findingRes, errorRes].some((r) => (r.data ?? []).length >= INCIDENT_CAP)
  const countBy = (rows: Array<{ brokerage_id?: string | null }>) => {
    const m = new Map<string, number>()
    for (const r of rows) if (r.brokerage_id) m.set(r.brokerage_id, (m.get(r.brokerage_id) ?? 0) + 1)
    return m
  }
  const incidentsOf = new Map<string, number>()
  for (const src of [ticketRes, findingRes, errorRes]) for (const [k, n] of countBy((src.data ?? []) as Array<{ brokerage_id?: string | null }>)) incidentsOf.set(k, (incidentsOf.get(k) ?? 0) + n)
  const officesOf = countBy(((locRes.data ?? []) as Array<{ brokerage_id?: string | null; status?: string | null }>).filter((l) => l.status !== "inactive" && l.status !== "archived"))
  const subscriptionOf = new Map<string, string>()
  for (const s of (subRes.data ?? []) as Array<{ brokerage_id?: string | null; status?: string | null }>) {
    if (s.brokerage_id && !subscriptionOf.has(s.brokerage_id)) subscriptionOf.set(s.brokerage_id, String(s.status ?? ""))
  }

  const marginMap   = new Map((marginRows ?? []).map((r: any) => [r.brokerage_id, r]))

  const rows: BrokerageListRow[] = (brokerages ?? []).map((b: any) => {
    const m = marginMap.get(b.id) as any
    const status = (b.status ?? "active") as BrokerageListRow["status"]
    const onboarding = b.onboarding_status ?? "pending"
    const peopleCount = people.members.get(b.id) ?? 0
    const incidents = incidentsOf.get(b.id) ?? 0
    const subscription = subscriptionOf.get(b.id) ?? null
    const mrr = Number(m?.mrr_cents ?? 0)
    const priceOnRecord = Number.isFinite(mrr) && mrr > 0
    const health = tenantHealthOf({
      status, subscriptionStatus: subscription, quotaStatus: m?.quota_status ?? null, openIncidents: incidents, setupComplete: onboarding === "completed", peopleCount,
      priceMissing: !priceOnRecord && subscription !== null && CHARGED_SUBSCRIPTION_STATES.has(subscription) && b.is_demo !== true,
    })
    return {
      id:                b.id,
      name:              b.name,
      slug:              b.slug ?? null,
      is_demo:           b.is_demo === true,
      plan_tier:         (b.plan_tier ?? "solo_agent") as CanonicalTier,
      tier_display_name: m?.tier_display_name ?? null,
      status,
      signup_source:     b.signup_source ?? "superadmin",
      onboarding_status: onboarding,
      mrr_cents:         priceOnRecord ? mrr : 0,
      price_on_record:   priceOnRecord,
      ai_cost_cents:     Number(m?.ai_cost_cents ?? 0),
      margin_cents:      Number(m?.margin_cents ?? 0),
      margin_percent:    m?.margin_percent !== null && m?.margin_percent !== undefined ? Number(m.margin_percent) : null,
      quota_status:      m?.quota_status ?? null,
      team_member_count: peopleCount,
      pending_invites:   people.pendingInvites.get(b.id) ?? 0,
      trial_ends_at:     b.trial_ends_at,
      created_at:        b.created_at,
      city:              b.city,
      state:             b.state,
      offices:           officesOf.get(b.id) ?? 0,
      subscription_status: subscription,
      open_incidents:    incidents,
      health:            health.level,
      health_reasons:    health.reasons,
    }
  })
  return { ok: true, rows, incidentCountsCapped }
}

export async function listBrokeragesAction(filter?: TenantDirectoryFilter): Promise<
  | {
      ok: true
      rows: BrokerageListRow[]
      totals: { count: number; total_mrr_cents: number; total_ai_cents: number; paying_without_price: number }
      page: number
      pageSize: number
      pageCount: number
      /** Tenants per health level across the WHOLE platform (not only this filter), so a chip can say how many it would show. */
      healthCounts: Record<TenantHealth, number>
      /** True when an incident source returned its full read cap — the incident counts are then a floor, and the page says so. */
      incidentCountsCapped: boolean
    }
  | { ok: false; error: string; refusal: DirectoryRefusal }
> {
  const auth = await requireTenantRead()   // read-only: the whole staff roster
  if (!auth.ok) return { ...auth, refusal: "forbidden" }
  const forged = forgedIdentityFieldsIn(filter)
  if (forged.length) return { ok: false, error: FORGED_IDENTITY_REFUSAL, refusal: "forbidden" }
  for (const [key, allowed] of Object.entries(DIRECTORY_VOCAB)) {
    const v = (filter as unknown as Record<string, unknown> | undefined)?.[key]
    if (v !== undefined && v !== null && v !== "" && !allowed.includes(String(v))) {
      return { ok: false, error: "One of the filters is not one this directory knows. Clear the filters and choose again.", refusal: "filter" }
    }
  }
  const pageSize = filter?.pageSize === undefined ? DIRECTORY_PAGE_DEFAULT : Math.floor(Number(filter.pageSize))
  if (!Number.isFinite(pageSize) || pageSize < 1 || pageSize > DIRECTORY_PAGE_MAX) {
    return { ok: false, error: `A directory page shows at most ${DIRECTORY_PAGE_MAX} brokerages. The directory is for finding a customer, not for exporting the platform.`, refusal: "filter" }
  }
  const svc = createServiceClient()
  const built = await buildDirectoryRows(svc)
  if (!built.ok) return built
  const allRows = built.rows
  const incidentCountsCapped = built.incidentCountsCapped

  const healthCounts: Record<TenantHealth, number> = { healthy: 0, attention: 0, at_risk: 0 }
  for (const r of allRows) healthCounts[r.health]++

  let filtered = allRows
  if (filter?.status) filtered = filtered.filter(r => r.status === filter.status)
  if (filter?.tier)   filtered = filtered.filter(r => r.plan_tier === filter.tier)
  if (filter?.setup)  filtered = filtered.filter(r => r.onboarding_status === filter.setup)
  if (filter?.health) filtered = filtered.filter(r => r.health === filter.health)
  if (filter?.incidents) filtered = filtered.filter(r => (filter.incidents === "open" ? r.open_incidents > 0 : r.open_incidents === 0))
  if (filter?.seats)  filtered = filtered.filter(r => filter.seats === "no_people" ? r.team_member_count === 0 : filter.seats === "pending_invites" ? r.pending_invites > 0 : r.team_member_count > 0)
  if (filter?.subscription) filtered = filtered.filter(r => (filter.subscription === "none" ? r.subscription_status === null : r.subscription_status === filter.subscription))
  if (filter?.usage)  filtered = filtered.filter(r => r.quota_status === filter.usage)
  if (filter?.offices) filtered = filtered.filter(r => filter.offices === "none" ? r.offices === 0 : filter.offices === "one" ? r.offices === 1 : r.offices > 1)
  if (filter?.search) {
    const q = filter.search.trim().toLowerCase().slice(0, 80)
    if (q) filtered = filtered.filter(r =>
      (r.name?.toLowerCase().includes(q)) ||
      (r.slug?.toLowerCase().includes(q)) ||
      (r.city?.toLowerCase().includes(q)) ||
      (r.state?.toLowerCase().includes(q))
    )
  }
  const sort = filter?.sort || "newest"
  filtered = [...filtered].sort((a, b) =>
    sort === "health" ? HEALTH_ORDER[a.health] - HEALTH_ORDER[b.health] || b.open_incidents - a.open_incidents
    : sort === "revenue" ? b.mrr_cents - a.mrr_cents
    : sort === "name" ? String(a.name ?? "").localeCompare(String(b.name ?? ""))
    : new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const page = Math.min(Math.max(1, Math.floor(Number(filter?.page ?? 1)) || 1), pageCount)
  const rows = filtered.slice((page - 1) * pageSize, page * pageSize)

  // ONE AUDIT ROW PER VIEW (QZ06). Fail closed: a directory nobody recorded is a directory nobody saw.
  const meta = await requestMeta()
  const setFilters = Object.fromEntries(Object.entries(filter ?? {}).filter(([k, v]) => k !== "page" && k !== "pageSize" && v !== undefined && v !== null && v !== ""))
  const viewed = await recordTenantAccessEntry(svc, {
    action: TENANT_ACCESS_ACTIONS.directory, actorUserId: auth.actor.userId, actorEmail: auth.actor.email, brokerageId: null,
    details: { filters: setFilters, page, page_size: pageSize, shown: rows.length, matched: filtered.length, role: auth.actor.role },
    ...meta,
  })
  if (!viewed.ok) return { ok: false, error: viewed.error, refusal: "unreadable" }

  return {
    ok: true,
    rows,
    totals: {
      count:           filtered.length,
      total_mrr_cents: filtered.reduce((s, r) => s + r.mrr_cents, 0),
      total_ai_cents:  filtered.reduce((s, r) => s + r.ai_cost_cents, 0),
      paying_without_price: filtered.filter((r) => r.health_reasons.includes(PRICE_MISSING_REASON)).length,
    },
    page,
    pageSize,
    pageCount,
    healthCounts,
    incidentCountsCapped,
  }
}

// ── DETAIL ───────────────────────────────────────────────────────────────────

/** The tenant's business as platform support sees it under a recorded grant (QZ06). Every list is capped at
 *  SUPPORT_VIEW_ROW_CAP; secrets and payment instruments are replaced before the payload leaves the server. */
export interface TenantSupportView {
  grant: TenantAccessGrant
  sections: TenantAccessSection[]
  /** Paths of every value the redaction replaced (provider secrets, payment instruments) — counted on the page. */
  redactedFields: string[]
  /** Sections whose read was refused — shown as "could not be read", never as zero. */
  unreadable: string[]
  counts: Record<"people" | "memberships" | "offices" | "teams" | "deals" | "listings" | "contacts" | "leads" | "campaigns", number | null>
  people: { rows: Array<{ id: string; name: string; email: string | null; userType: string | null; status: string | null; office: string | null; joinedAt: string | null }>; page: number; pageSize: number; total: number; pageCount: number }
  offices: Array<{ id: string; name: string; place: string | null; status: string | null; seatCap: number | null }>
  teams: Array<{ id: string; name: string; office: string | null; lead: string | null }>
  setup: { onboardingStatus: string | null; steps: Array<{ step: string; state: string }> }
  billing: null | {
    subscription: { status: string | null; periodEnd: string | null; trialEnd: string | null; cancelAt: string | null; extraSeats: number } | null
    seats: { used: number | null; limit: number | null }
    invoices: Array<{ date: string | null; amountCents: number | null; status: string | null; paidAt: string | null }>
    mrrCents: number | null; aiCostCents: number | null; quotaStatus: string | null
  }
  providers: null | {
    connectors: Array<{ provider: string; status: string | null; checkedAt: string | null; problem: string | null }>
    domains: Array<{ domain: string; status: string | null; verifiedAt: string | null; problem: string | null }>
    phoneNumbers: Array<{ number: string | null; department: string | null; active: boolean }>
    savedConnections: Array<{ provider: string; active: boolean }>
  }
  errors: null | {
    tickets: Array<{ id: string; subject: string; status: string | null; priority: string | null; openedAt: string | null }>
    findings: Array<{ id: string; title: string; severity: string | null; status: string | null; openedAt: string | null }>
    systemErrors: Array<{ id: string; where: string; message: string | null; severity: string | null; status: string | null; at: string | null }>
  }
  sellerDecisions: Array<{ at: string | null; what: string; listing: string | null; detail: string | null }>
}

/** What the drill-in shows before a grant: the customer's name, the open cases a grant may cite, and the directory's own row for it. */
export interface TenantSupportGate {
  brokerageName: string | null
  cases: Array<{ kind: TenantAccessCaseKind; id: string; label: string; openedAt: string | null }>
  casesError: string | null
  /** The customer's directory row (plan, account, billing, health and why, offices, people, incidents) — null when it could not be read or recorded. */
  summary: BrokerageListRow | null
  summaryError: string | null
}

async function gateSummary(svc: ReturnType<typeof createServiceClient>, actor: TenantlessStaffSeat, brokerageId: string): Promise<
  { ok: true; row: BrokerageListRow } | { ok: false; error: string }
> {
  const built = await buildDirectoryRows(svc, brokerageId)
  if (!built.ok) return { ok: false, error: "This customer's summary could not be read just now." }
  const row = built.rows.find((r) => r.id === brokerageId)
  if (!row) return { ok: false, error: "This customer's summary could not be read just now." }
  const meta = await requestMeta()
  const viewed = await recordTenantAccessEntry(svc, {
    action: TENANT_ACCESS_ACTIONS.directory, actorUserId: actor.userId, actorEmail: actor.email, brokerageId,
    details: { summary_of: brokerageId, shown: 1, role: actor.role }, ...meta,
  })
  if (!viewed.ok) return { ok: false, error: "This customer's summary is not shown because the view could not be recorded." }
  return { ok: true, row }
}

const sentence = (s: unknown) => String(s ?? "").replace(/[_.]+/g, " ").replace(/\s+/g, " ").trim()
/** A provider, a step or an event shown as a name: "follow_up_boss" → "Follow up boss". */
const named = (s: unknown) => { const t = sentence(s); return t ? t.charAt(0).toUpperCase() + t.slice(1) : t }
const countOf = (r: { count?: number | null; data?: unknown[] | null; error?: unknown }) => (r.error ? null : typeof r.count === "number" ? r.count : (r.data ?? []).length)

export async function getBrokerageDetailAction(brokerageId: string, opts?: { grantId?: string | null; peoplePage?: number; peoplePageSize?: number }): Promise<
  | {
      ok: true
      brokerage: any
      users: any[]
      subscriptions: any[]
      auditEntries: any[]
      accessSessions: any[]
      /** The tenant's AI entitlement row (ai_subscription_tier) — tier, active flag and
       *  the date the entitlement began. Null when the tenant has never had one. */
      aiEntitlement: {
        tierName: string | null
        isActive: boolean
        subscribedAt: string | null
        cancelledAt: string | null
      } | null
      support: TenantSupportView
    }
  | { ok: false; error: string; needsGrant?: true; gate?: TenantSupportGate }
> {
  const auth = await requireTenantRead()   // read-only: the whole staff roster
  if (!auth.ok) return auth
  if (forgedIdentityFieldsIn(opts).length) return { ok: false, error: FORGED_IDENTITY_REFUSAL }
  const peoplePageSize = opts?.peoplePageSize === undefined ? SUPPORT_VIEW_ROW_CAP : Math.floor(Number(opts.peoplePageSize))
  if (!Number.isFinite(peoplePageSize) || peoplePageSize < 1 || peoplePageSize > SUPPORT_VIEW_ROW_CAP) {
    return { ok: false, error: `A support view lists at most ${SUPPORT_VIEW_ROW_CAP} people at a time. There is no bulk export here; a superadmin offboarding export is its own audited step.` }
  }
  const svc = createServiceClient()

  // ── THE GRANT (QZ06 / EV-PRIV-01..02): no purpose and case on the record, no records shown. ─────────────────────────────
  const decision = opts?.grantId
    ? await loadTenantAccessGrant(svc, { grantId: opts.grantId, actorUserId: auth.actor.userId, brokerageId })
    : await findLiveTenantAccessGrant(svc, { actorUserId: auth.actor.userId, brokerageId })
  if (!decision.ok) {
    if (decision.code === "unreadable") return { ok: false, error: decision.error }
    const { data: named, error: nameErr } = await svc.from("brokerages").select("id, name").eq("id", brokerageId).maybeSingle()
    if (nameErr) return { ok: false, error: "This brokerage could not be read right now. Nothing was shown." }
    if (!named) return { ok: false, error: "Brokerage not found" }
    const cases = await listTenantAccessCases(svc, brokerageId)
    // THE SUMMARY ABOVE THE GATE (wave 159 round QZ, lane FJ). The facts the directory already shows every staff seat for this
    // customer — the SAME builder, narrowed to one row — so the drill-in is never thinner than the list that led to it. Records
    // stay behind the grant. It is recorded as a directory view naming the customer BEFORE it is returned (no record, no summary).
    const summary = await gateSummary(svc, auth.actor, brokerageId)
    return {
      ok: false, needsGrant: true, error: decision.error,
      gate: {
        brokerageName: (named as { name: string | null }).name ?? null, cases: cases.ok ? cases.cases : [], casesError: cases.ok ? null : cases.error,
        summary: summary.ok ? summary.row : null, summaryError: summary.ok ? null : summary.error,
      },
    }
  }
  const grant = decision.grant
  const sections = tenantSectionsFor(auth.actor.role)
  const can = (s: TenantAccessSection) => sections.includes(s)
  const peoplePage = Math.max(1, Math.floor(Number(opts?.peoplePage ?? 1)) || 1)

  // ── ONE AUDIT ROW PER VIEW, written BEFORE anything is read (no audit, no view). ───────────────────────────────────────
  const meta = await requestMeta()
  const viewed = await recordTenantAccessEntry(svc, {
    action: TENANT_ACCESS_ACTIONS.view, actorUserId: auth.actor.userId, actorEmail: auth.actor.email, brokerageId,
    details: { grant_id: grant.id, purpose: grant.purpose, case_kind: grant.caseKind, case_id: grant.caseId, sections, people_page: peoplePage, role: auth.actor.role },
    ...meta,
  })
  if (!viewed.ok) return { ok: false, error: viewed.error }

  // ── WHO WALKED THIS ACCOUNT (wave H5) ───────────────────────────────────
  // lib/platform/impersonation.ts:155 stamps actor_email, reason, ip_address
  // and user_agent on every grant, and NOTHING read any of them: the only
  // reads of platform_impersonation_sessions are the two active-session
  // lookups that resolve the current context. So the forensic half of the
  // grant record was write-only, and CLAUDE.md §5 ("impersonation is a
  // support-investigation tool: a grant walks the account and never exceeds
  // it") had no surface on which a grant could be reviewed after the fact.
  // The superadmin_audit_log copy is NOT a substitute: that insert is wrapped
  // in a swallowing try/catch (app/actions/superadmin/impersonation.ts:20-28)
  // while the session insert is error-checked, so the session row is the more
  // reliable record of the two.
  // ── HOW LONG THIS TENANT HAS HAD AI (w26 lane C8) ───────────────────────
  // ai_subscription_tier.subscribed_at is stamped by changeBrokerageTierAction below
  // and was read by NOTHING in the product: the entitlement row gated admin AI
  // operations (lib/security/authorization.ts) while the tenure it records reached no
  // pixel. AI is platform-covered with per-tier overage (§5), so "on the Growth tier
  // since March" is a billing-relevant fact about this account, and an operator asking
  // why an overage looks the way it does had no way to see it.
  // QZ06: the brokerage row is read by NAMED columns (it used to be select("*"), which carried twilio_subaccount_sid and the
  // whole billing_metadata to the browser); billing_metadata is read for its setup record and passes the redaction below.
  const [{ data: brokerage, error }, { data: subs }, { data: audit }, { data: sessions }, aiTierRes] = await Promise.all([
    svc.from("brokerages").select("id, name, slug, plan_tier, status, signup_source, onboarding_status, trial_ends_at, created_at, cancelled_at, city, state, is_demo, billing_metadata").eq("id", brokerageId).maybeSingle(),
    can("billing")
      ? svc.from("subscriptions").select("id, tier_id, status, current_period_start, current_period_end, trial_end, cancel_at, extra_seats, created_at").eq("brokerage_id", brokerageId).order("created_at", { ascending: false }).limit(10)
      : Promise.resolve({ data: [] as any[], error: null }),
    svc.from("superadmin_audit_log").select("id, action, actor_email, details, created_at").eq("target_type", "brokerage").eq("target_id", brokerageId).order("created_at", { ascending: false }).limit(30),
    svc.from("platform_impersonation_sessions")
      .select("id, actor_user_id, actor_email, target_user_id, mode, reason, ip_address, user_agent, started_at, expires_at, ended_at")
      .eq("target_brokerage_id", brokerageId)
      .order("started_at", { ascending: false })
      .limit(30),
    svc.from("ai_subscription_tier")
      .select("tier_name, is_active, subscribed_at, cancelled_at")
      .eq("brokerage_id", brokerageId)
      .maybeSingle(),
  ])
  if (error || !brokerage) return { ok: false, error: error?.message ?? "Not found" }

  // §3 — a refused read resolves as data:null, which is byte-identical to "this tenant
  // has no AI entitlement". The two are different answers on a billing surface, so a
  // refusal is logged rather than rendered as "never subscribed"; the card below says
  // which it is by distinguishing a null row from a null date.
  if (aiTierRes.error) {
    console.error("[brokerage-management] ai_subscription_tier read refused:", aiTierRes.error.message)
  }
  const aiTierRow = aiTierRes.data as
    | { tier_name: string | null; is_active: boolean | null; subscribed_at: string | null; cancelled_at: string | null }
    | null

  // ── THE BUSINESS (QZ06): counts, people (paged), offices, teams, setup; then billing / providers / errors by capability. ──
  const unreadable: string[] = []
  const head = { count: "exact" as const, head: true }
  const [peopleCnt, memberCnt, dealCnt, listingCnt, contactCnt, leadCnt, campaignCnt, peopleRes, officeRes, teamRes] = await Promise.all([
    svc.from("users").select("id", head).eq("brokerage_id", brokerageId).is("deleted_at", null),
    svc.from("organization_members").select("id", head).eq("brokerage_id", brokerageId).is("revoked_at", null),
    svc.from("transactions").select("id", head).eq("brokerage_id", brokerageId).is("deleted_at", null),
    svc.from("listings").select("id", head).eq("brokerage_id", brokerageId).is("deleted_at", null),
    svc.from("contacts").select("id", head).eq("brokerage_id", brokerageId).is("deleted_at", null),
    svc.from("leads").select("id", head).eq("brokerage_id", brokerageId),
    svc.from("marketing_campaigns").select("id", head).eq("brokerage_id", brokerageId),
    svc.from("users").select("id, first_name, last_name, email, user_type, status, location_id, created_at")
      .eq("brokerage_id", brokerageId).is("deleted_at", null).order("created_at", { ascending: false })
      .range((peoplePage - 1) * peoplePageSize, peoplePage * peoplePageSize - 1),
    svc.from("locations").select("id, name, city, state, status, seat_cap").eq("brokerage_id", brokerageId).order("name", { ascending: true }).limit(SUPPORT_VIEW_ROW_CAP),
    svc.from("teams").select("id, name, location_id, team_lead_id").eq("brokerage_id", brokerageId).is("deleted_at", null).order("name", { ascending: true }).limit(SUPPORT_VIEW_ROW_CAP),
  ])
  for (const [label, r] of [["people", peopleRes], ["offices", officeRes], ["teams", teamRes]] as const) if (r.error) unreadable.push(label)
  const officeName = new Map(((officeRes.data ?? []) as Array<{ id: string; name: string | null }>).map((o) => [o.id, o.name || "Unnamed office"]))
  const peopleRows = (peopleRes.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null; user_type: string | null; status: string | null; location_id: string | null; created_at: string | null }>
  const leadIds = [...new Set(((teamRes.data ?? []) as Array<{ team_lead_id: string | null }>).map((t) => t.team_lead_id).filter((x): x is string => !!x))]
  const { data: leadPeople } = leadIds.length ? await svc.from("users").select("id, first_name, last_name").in("id", leadIds).eq("brokerage_id", brokerageId) : { data: [] as any[] }
  const personName = (u: { first_name?: string | null; last_name?: string | null } | undefined) => [u?.first_name, u?.last_name].filter(Boolean).join(" ") || "Name not set"
  const leadName = new Map(((leadPeople ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>).map((u) => [u.id, personName(u)]))
  const peopleTotal = countOf(peopleCnt as any) ?? peopleRows.length
  const provisioning = ((brokerage as any).billing_metadata?.provisioning ?? {}) as Record<string, unknown>
  const stepsRaw = (provisioning.steps ?? {}) as Record<string, unknown>
  const steps = Object.entries(stepsRaw).map(([step, v]) => ({ step: named(step), state: sentence(typeof v === "object" && v ? (v as any).status ?? (v as any).state ?? "" : v) || "not recorded" }))

  let billing: TenantSupportView["billing"] = null
  if (can("billing")) {
    const [seatUsage, seatTerms, invoiceRes, marginRes] = await Promise.all([
      resolveSeatUsage(svc, brokerageId),
      resolveTenantSeatTerms(svc, brokerageId),
      svc.from("billing_invoices").select("invoice_date, amount_cents, status, paid_at").eq("brokerage_id", brokerageId).order("invoice_date", { ascending: false }).limit(6),
      svc.from("v_platform_margin").select("mrr_cents, ai_cost_cents, quota_status").eq("brokerage_id", brokerageId).maybeSingle(),
    ])
    if (!seatUsage.ok || !seatTerms.ok) unreadable.push("seats")
    if (invoiceRes.error) unreadable.push("invoices")
    if (marginRes.error) unreadable.push("revenue")
    const sub = ((subs ?? []) as any[])[0] ?? null
    const m = marginRes.data as { mrr_cents?: number | null; ai_cost_cents?: number | null; quota_status?: string | null } | null
    billing = {
      subscription: sub ? { status: sub.status ?? null, periodEnd: sub.current_period_end ?? null, trialEnd: sub.trial_end ?? null, cancelAt: sub.cancel_at ?? null, extraSeats: Number(sub.extra_seats ?? 0) } : null,
      seats: {
        used: seatUsage.ok ? seatUsage.seatCount : null,
        limit: seatTerms.ok ? effectiveSeatLimit((brokerage as any).plan_tier, null, null, seatTerms.terms as any).limit : null,
      },
      invoices: ((invoiceRes.data ?? []) as any[]).map((i) => ({ date: i.invoice_date ?? null, amountCents: i.amount_cents ?? null, status: i.status ?? null, paidAt: i.paid_at ?? null })),
      mrrCents: m?.mrr_cents ?? null, aiCostCents: m?.ai_cost_cents ?? null, quotaStatus: m?.quota_status ?? null,
    }
  }

  let providers: TenantSupportView["providers"] = null
  if (can("providers")) {
    const [conn, dom, phones, creds] = await Promise.all([
      svc.from("connector_health_log").select("provider, status, checked_at, error, http_status").eq("brokerage_id", brokerageId).order("checked_at", { ascending: false }).limit(SUPPORT_VIEW_ROW_CAP),
      svc.from("tenant_custom_domains").select("domain, status, verified_at, error_detail").eq("brokerage_id", brokerageId).limit(SUPPORT_VIEW_ROW_CAP),
      svc.from("tenant_phone_numbers").select("phone_number, department, is_active").eq("brokerage_id", brokerageId).limit(SUPPORT_VIEW_ROW_CAP),
      // Which providers hold a saved credential — never the credential: api_key / api_secret are not selected at all.
      svc.from("integration_credentials").select("provider_name, is_active").eq("brokerage_id", brokerageId).limit(SUPPORT_VIEW_ROW_CAP),
    ])
    for (const [label, r] of [["connected services", conn], ["domains", dom], ["phone numbers", phones], ["saved credentials", creds]] as const) if (r.error) unreadable.push(label)
    const latest = new Map<string, any>()
    for (const c of (conn.data ?? []) as any[]) if (!latest.has(c.provider)) latest.set(c.provider, c)
    providers = {
      connectors: [...latest.values()].map((c) => ({ provider: named(c.provider), status: c.status ?? null, checkedAt: c.checked_at ?? null, problem: c.error ? String(c.error).slice(0, 200) : c.http_status && Number(c.http_status) >= 400 ? `The service answered ${c.http_status}` : null })),
      domains: ((dom.data ?? []) as any[]).map((d) => ({ domain: String(d.domain ?? ""), status: d.status ?? null, verifiedAt: d.verified_at ?? null, problem: d.error_detail ? String(d.error_detail).slice(0, 200) : null })),
      phoneNumbers: ((phones.data ?? []) as any[]).map((p) => ({ number: p.phone_number ?? null, department: p.department ? sentence(p.department) : null, active: p.is_active !== false })),
      savedConnections: ((creds.data ?? []) as any[]).map((c) => ({ provider: named(c.provider_name), active: c.is_active !== false })),
    }
  }

  let errors: TenantSupportView["errors"] = null
  if (can("errors")) {
    const [tickets, findings, systemErrors] = await Promise.all([
      svc.from("support_tickets").select("id, subject, status, priority, created_at").eq("brokerage_id", brokerageId).eq("lane", "tenant_to_platform").in("status", ["open", "in_progress"]).order("created_at", { ascending: false }).limit(SUPPORT_VIEW_ROW_CAP),
      svc.from("platform_sentinel_actions").select("id, title, severity, status, created_at").eq("brokerage_id", brokerageId).in("status", ["proposed", "approved"]).order("created_at", { ascending: false }).limit(SUPPORT_VIEW_ROW_CAP),
      svc.from("automation_errors").select("id, workflow_name, error_message, severity, status, created_at").eq("brokerage_id", brokerageId).in("status", ["open", "investigating"]).order("created_at", { ascending: false }).limit(SUPPORT_VIEW_ROW_CAP),
    ])
    for (const [label, r] of [["support tickets", tickets], ["platform findings", findings], ["system errors", systemErrors]] as const) if (r.error) unreadable.push(label)
    errors = {
      tickets: ((tickets.data ?? []) as any[]).map((t) => ({ id: t.id, subject: sentence(t.subject) || "Untitled ticket", status: t.status ?? null, priority: t.priority ?? null, openedAt: t.created_at ?? null })),
      findings: ((findings.data ?? []) as any[]).map((f) => ({ id: f.id, title: sentence(f.title) || "Untitled finding", severity: f.severity ?? null, status: f.status ?? null, openedAt: f.created_at ?? null })),
      systemErrors: ((systemErrors.data ?? []) as any[]).map((e) => ({ id: e.id, where: sentence(e.workflow_name) || "An automation", message: e.error_message ? String(e.error_message).slice(0, 240) : null, severity: e.severity ?? null, status: e.status ?? null, at: e.created_at ?? null })),
    }
  }

  // ── SELLER DECISIONS, DIAGNOSABLE (QZ06): the decision log names its LISTING BY ADDRESS, never by an anonymous id. ─────────
  const { data: decisionRows, error: decisionErr } = await svc.from("activities").select("activity_type, listing_id, entity_id, metadata, created_at")
    .eq("brokerage_id", brokerageId).like("activity_type", "seller.%").order("created_at", { ascending: false }).limit(SUPPORT_VIEW_ROW_CAP)
  if (decisionErr) unreadable.push("seller decision log")
  const decisionListingIds = [...new Set(((decisionRows ?? []) as any[]).map((d) => d.listing_id ?? d.entity_id).filter((x): x is string => typeof x === "string"))]
  const { data: decisionListings, error: dlErr } = decisionListingIds.length
    ? await svc.from("listings").select("id, address, city, state").in("id", decisionListingIds).eq("brokerage_id", brokerageId)
    : { data: [] as any[], error: null }
  if (dlErr) unreadable.push("listing addresses")
  const addressOf = new Map(((decisionListings ?? []) as any[]).map((l) => [l.id, [l.address, [l.city, l.state].filter(Boolean).join(", ")].filter(Boolean).join(", ") || "Address not recorded"]))
  const sellerDecisions = ((decisionRows ?? []) as any[]).map((d) => {
    const meta = (d.metadata ?? {}) as Record<string, unknown>
    const to = meta.to_state ?? meta.toState ?? meta.state
    return {
      at: d.created_at ?? null,
      what: named(String(d.activity_type ?? "").replace(/^seller\./, "")) || "Seller decision",
      listing: addressOf.get(d.listing_id ?? d.entity_id) ?? (d.listing_id || d.entity_id ? "A listing of another brokerage or a removed listing" : "No listing named"),
      detail: typeof to === "string" ? `Moved to: ${sentence(to).toLowerCase()}` : null,
    }
  })

  const supportRaw = {
    grant, sections, unreadable,
    counts: {
      people: countOf(peopleCnt as any), memberships: countOf(memberCnt as any), offices: officeRes.error ? null : (officeRes.data ?? []).length,
      teams: teamRes.error ? null : (teamRes.data ?? []).length, deals: countOf(dealCnt as any), listings: countOf(listingCnt as any),
      contacts: countOf(contactCnt as any), leads: countOf(leadCnt as any), campaigns: countOf(campaignCnt as any),
    },
    people: {
      rows: peopleRows.map((u) => ({ id: u.id, name: personName(u), email: u.email ?? null, userType: u.user_type ?? null, status: u.status ?? null, office: u.location_id ? officeName.get(u.location_id) ?? "Another office" : null, joinedAt: u.created_at ?? null })),
      page: peoplePage, pageSize: peoplePageSize, total: peopleTotal, pageCount: Math.max(1, Math.ceil(peopleTotal / peoplePageSize)),
    },
    offices: ((officeRes.data ?? []) as any[]).map((o) => ({ id: o.id, name: o.name || "Unnamed office", place: [o.city, o.state].filter(Boolean).join(", ") || null, status: o.status ?? null, seatCap: o.seat_cap ?? null })),
    teams: ((teamRes.data ?? []) as any[]).map((t) => ({ id: t.id, name: t.name || "Unnamed team", office: t.location_id ? officeName.get(t.location_id) ?? null : null, lead: t.team_lead_id ? leadName.get(t.team_lead_id) ?? "Lead not in this brokerage" : null })),
    setup: { onboardingStatus: (brokerage as any).onboarding_status ?? null, steps },
    billing, providers, errors, sellerDecisions,
  }
  // REDACTION (QZ06 / EV-PRIV-03): the whole support payload AND the legacy fields pass ONE redaction before they leave.
  const red = redactSupportPayload({ support: supportRaw, brokerage, subscriptions: subs ?? [], auditEntries: audit ?? [] })
  const support: TenantSupportView = { ...(red.value.support as unknown as TenantSupportView), redactedFields: red.redacted }
  const { billing_metadata: _billingMetadata, ...brokerageSafe } = red.value.brokerage as unknown as Record<string, unknown>

  return {
    ok: true,
    brokerage: brokerageSafe,
    users: [],
    subscriptions: red.value.subscriptions as any[],
    auditEntries: red.value.auditEntries as any[],
    accessSessions: sessions ?? [],
    aiEntitlement: aiTierRow
      ? {
          tierName: aiTierRow.tier_name ?? null,
          isActive: aiTierRow.is_active === true,
          // NEVER INFERRED. A row whose subscribed_at is null (written before the
          // stamp existed) reports null and the card says the date is not on record —
          // it is not back-filled from created_at, which is a different fact.
          subscribedAt: aiTierRow.subscribed_at ?? null,
          cancelledAt: aiTierRow.cancelled_at ?? null,
        }
      : null,
    support,
  }
}

// ── SUPPORT ACCESS: open, close, and "what this user sees" (wave 159 round QZ, lane QP, gate QZ06) ─────────────────────────

/** The NAMES a form sent (values ignored) — what forgedIdentityFieldsIn needs to refuse a role or actor field at a form door. */
function formFieldNames(formData: FormData): Record<string, true> {
  const names: Record<string, true> = {}
  formData.forEach((_value, key) => { names[key] = true })
  return names
}

/** Open a recorded read grant on ONE tenant: purpose + a case that is proven to be this tenant's + a note. Returns its id.
 *  NOT exported: the page's form door below is the one public endpoint. (Exported, this was a second endpoint that accepted any
 *  body keys and that no product surface called — only a proof did; wave 159 QZ lane QP, orphan-export follow-up.) */
async function openTenantSupportGrant(input: { brokerageId: string; purpose: string; caseKind: string; caseRef: string; note: string }):
  Promise<{ ok: true; grantId: string; expiresAt: string } | { ok: false; error: string }> {
  const gate = await requirePlatformCapability("tenants")
  if (!gate.ok || !gate.userId) return { ok: false, error: gate.error ?? "Forbidden" }
  const who = await loadTenantlessStaffSeat(gate.userId)
  if (!who.ok) return who
  if (forgedIdentityFieldsIn(input).length) return { ok: false, error: FORGED_IDENTITY_REFUSAL }
  const valid = validateTenantAccessRequest(input ?? {})
  if (!valid.ok) return valid
  const svc = createServiceClient()
  const { data: b, error: bErr } = await svc.from("brokerages").select("id").eq("id", input.brokerageId).maybeSingle()
  if (bErr) return { ok: false, error: "This brokerage could not be read right now. Nothing was opened." }
  if (!b) return { ok: false, error: "Brokerage not found" }
  const proven = await verifyTenantAccessCase(svc, { brokerageId: input.brokerageId, caseKind: valid.value.caseKind, caseRef: valid.value.caseRef })
  if (!proven.ok) return proven
  const expiresAt = new Date(Date.now() + TENANT_ACCESS_TTL_MINUTES * 60_000).toISOString()
  const recorded = await recordTenantAccessEntry(svc, {
    action: TENANT_ACCESS_ACTIONS.grant, actorUserId: who.actor.userId, actorEmail: who.actor.email, brokerageId: input.brokerageId,
    details: { purpose: valid.value.purpose, case_kind: valid.value.caseKind, case_id: proven.caseId, case_label: proven.caseLabel, note: valid.value.note, expires_at: expiresAt, scope: "read", role: who.actor.role },
    ...(await requestMeta()),
  })
  if (!recorded.ok) return { ok: false, error: "The support access could not be recorded, so nothing was opened. Try again." }
  revalidatePath(`/dashboard/superadmin/brokerages/${input.brokerageId}`)
  return { ok: true, grantId: recorded.id, expiresAt }
}

/** The page's form door for openTenantSupportGrant (the only public endpoint that opens a grant) — lands on the tenant page under the new grant, or with the refusal. */
export async function openTenantSupportGrantFormAction(formData: FormData): Promise<void> {
  const brokerageId = String(formData.get("brokerageId") ?? "")
  const base = `/dashboard/superadmin/brokerages/${encodeURIComponent(brokerageId)}`
  // A field naming a role or an actor is refused at the door, not merely left unread (EV-PRIV-04: the session decides who acts).
  if (forgedIdentityFieldsIn(formFieldNames(formData)).length) redirect(`${base}?grantError=${encodeURIComponent(FORGED_IDENTITY_REFUSAL)}`)
  const picked = String(formData.get("case") ?? "")
  const [pickedKind, pickedId] = picked.includes(":") ? [picked.slice(0, picked.indexOf(":")), picked.slice(picked.indexOf(":") + 1)] : ["", ""]
  const outside = String(formData.get("outsideRef") ?? "").trim()
  const r = await openTenantSupportGrant({
    brokerageId,
    purpose: String(formData.get("purpose") ?? ""),
    caseKind: outside && !pickedKind ? "customer_contact" : pickedKind,
    caseRef: outside && !pickedKind ? outside : pickedId,
    note: String(formData.get("note") ?? ""),
  })
  redirect(r.ok ? `${base}?grant=${r.grantId}` : `${base}?grantError=${encodeURIComponent(r.error)}`)
}

/** Close a grant early (the staff member's own). Appends an end row; the grant row itself is never changed. NOT exported: the
 *  form door below is the one public endpoint (as for openTenantSupportGrant above). */
async function endTenantSupportGrant(input: { brokerageId: string; grantId: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const gate = await requirePlatformCapability("tenants")
  if (!gate.ok || !gate.userId) return { ok: false, error: gate.error ?? "Forbidden" }
  const who = await loadTenantlessStaffSeat(gate.userId)
  if (!who.ok) return who
  if (forgedIdentityFieldsIn(input).length) return { ok: false, error: FORGED_IDENTITY_REFUSAL }
  const svc = createServiceClient()
  const live = await loadTenantAccessGrant(svc, { grantId: input.grantId, actorUserId: who.actor.userId, brokerageId: input.brokerageId })
  if (!live.ok) return { ok: false, error: live.error }
  const ended = await recordTenantAccessEntry(svc, {
    action: TENANT_ACCESS_ACTIONS.end, actorUserId: who.actor.userId, actorEmail: who.actor.email, brokerageId: input.brokerageId,
    details: { grant_id: input.grantId, purpose: live.grant.purpose, case_kind: live.grant.caseKind, case_id: live.grant.caseId }, ...(await requestMeta()),
  })
  if (!ended.ok) return { ok: false, error: "The support access could not be closed. It still ends on its own when its hour is up." }
  revalidatePath(`/dashboard/superadmin/brokerages/${input.brokerageId}`)
  return { ok: true }
}

/** The page's form door for endTenantSupportGrant (the only public endpoint that closes a grant). */
export async function endTenantSupportGrantFormAction(formData: FormData): Promise<void> {
  const brokerageId = String(formData.get("brokerageId") ?? "")
  const base = `/dashboard/superadmin/brokerages/${encodeURIComponent(brokerageId)}`
  if (forgedIdentityFieldsIn(formFieldNames(formData)).length) redirect(`${base}?grantError=${encodeURIComponent(FORGED_IDENTITY_REFUSAL)}`)
  const r = await endTenantSupportGrant({ brokerageId, grantId: String(formData.get("grantId") ?? "") })
  redirect(r.ok ? base : `${base}?grantError=${encodeURIComponent(r.error)}`)
}

export interface TenantUserViewComparison {
  user: { id: string; name: string; email: string | null; userType: string | null; status: string | null; office: string | null }
  roles: string[]
  memberships: Array<{ reach: string; level: string | null }>
  scope: { kind: string; words: string; basis: string[] }
  /** Each book as THIS user's list scope admits it, beside the tenant total — a gap is the usual answer to "why can't I see it". */
  visible: Array<{ book: string; sees: number | null; tenantTotal: number | null }>
  leads: { sees: number | null; tenantTotal: number | null; words: string }
  menu: string[]
  diagnosis: string[]
}

/** The leadership seats whose reach is meant to come from a recorded office or team grant: the tenant-admin roster
 *  (TENANT_ADMIN_USER_TYPES) minus the two that reach the whole brokerage by role alone, `admin` and `broker_owner`.
 *  DERIVED, never restated (CLAUDE.md §4; lead-visibility-roster guard) — the same four seats the diagnosis line used to
 *  type inline. This is not a lead-desk roster: lead reach is resolveLeadVisibility's, read above. */
const GRANT_SCOPED_LEADERSHIP_USER_TYPES: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "admin" && t !== "broker_owner"))

const SCOPE_WORDS: Record<string, string> = {
  tenant: "Sees the whole brokerage's books",
  offices: "Sees the books of the offices this person oversees",
  teams: "Sees the books of the teams this person leads",
  own: "Sees only their own records",
  assigned: "Sees their own records and the ones assigned to them",
  lead_desk: "Works the lead desk: leads only, no agent's records",
  none: "Oversees no agent's records",
}

/**
 * WHAT THIS USER SEES — computed from the user's seat with the product's OWN scope resolvers (resolveAgentWorkListScope,
 * resolveLeadVisibility, getNavigationForRole), WITHOUT impersonating: no platform_impersonation_sessions row is written, the
 * staff member's context is never repointed, and every count is a count, not a row. Needs a live grant on the tenant; one audit
 * row per comparison names the user compared.
 */
export async function compareTenantUserViewAction(input: { brokerageId: string; grantId: string; userId: string }):
  Promise<{ ok: true; comparison: TenantUserViewComparison } | { ok: false; error: string }> {
  const gate = await requirePlatformCapability("tenants")
  if (!gate.ok || !gate.userId) return { ok: false, error: gate.error ?? "Forbidden" }
  const who = await loadTenantlessStaffSeat(gate.userId)
  if (!who.ok) return who
  if (forgedIdentityFieldsIn(input).length) return { ok: false, error: FORGED_IDENTITY_REFUSAL }
  const svc = createServiceClient()
  const live = await loadTenantAccessGrant(svc, { grantId: input.grantId, actorUserId: who.actor.userId, brokerageId: input.brokerageId })
  if (!live.ok) return { ok: false, error: live.error }
  const { data: u, error: uErr } = await svc.from("users").select("id, first_name, last_name, email, user_type, status, location_id, brokerage_id").eq("id", input.userId).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (uErr) return { ok: false, error: "That person could not be read. Nothing was compared." }
  if (!u) return { ok: false, error: "That person is not in this brokerage. Nothing was compared." }
  const user = u as { id: string; first_name: string | null; last_name: string | null; email: string | null; user_type: string | null; status: string | null; location_id: string | null }

  const recorded = await recordTenantAccessEntry(svc, {
    action: TENANT_ACCESS_ACTIONS.view, actorUserId: who.actor.userId, actorEmail: who.actor.email, brokerageId: input.brokerageId,
    details: { grant_id: live.grant.id, purpose: live.grant.purpose, case_kind: live.grant.caseKind, case_id: live.grant.caseId, sections: ["compare"], compared_user_id: user.id, role: who.actor.role },
    ...(await requestMeta()),
  })
  if (!recorded.ok) return { ok: false, error: recorded.error }

  const [rolesRes, memberRes, officeRes] = await Promise.all([
    svc.from("user_role_assignments").select("role").eq("user_id", user.id).eq("brokerage_id", input.brokerageId),
    svc.from("organization_members").select("scope_kind, access_level, location_id, team_id").eq("user_id", user.id).eq("brokerage_id", input.brokerageId).is("revoked_at", null),
    user.location_id ? svc.from("locations").select("name").eq("id", user.location_id).eq("brokerage_id", input.brokerageId).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ])
  const roles = [...new Set([user.user_type, ...(((rolesRes.data ?? []) as Array<{ role: string | null }>).map((r) => r.role))].filter((x): x is string => !!x))]
  const scopeRes = await resolveAgentWorkListScope(svc, { userId: user.id, brokerageId: input.brokerageId, userType: user.user_type })
  const tenantCount = async (table: string) => { const r = await svc.from(table).select("id", { count: "exact", head: true }).eq("brokerage_id", input.brokerageId).is("deleted_at", null); return countOf(r as any) }
  const scopedCount = async (table: string, record: "contact" | "listing" | "deal") => {
    if (!scopeRes.ok) return null
    const r = await applyAgentWorkListScope(svc.from(table).select("id", { count: "exact", head: true }).eq("brokerage_id", input.brokerageId), scopeRes.scope, { agent: "agent_id", record }).is("deleted_at", null)
    return countOf(r as any)
  }
  const books = [["Deals", "transactions", "deal"], ["Listings", "listings", "listing"], ["Contacts", "contacts", "contact"]] as const
  const visible = await Promise.all(books.map(async ([book, table, record]) => ({ book, sees: await scopedCount(table, record), tenantTotal: await tenantCount(table) })))

  const lv = await resolveLeadVisibility(svc, { userId: user.id, userType: user.user_type, platformRole: null, brokerageId: input.brokerageId })
  const leadTotalRes = await svc.from("leads").select("id", { count: "exact", head: true }).eq("brokerage_id", input.brokerageId)
  const leadSeesRes = lv.allowed ? await applyLeadRowScope(svc.from("leads").select("id", { count: "exact", head: true }).eq("brokerage_id", input.brokerageId), lv.scope) : null
  const leads = {
    sees: lv.allowed ? countOf(leadSeesRes as any) : 0,
    tenantTotal: countOf(leadTotalRes as any),
    words: lv.allowed ? (lv.scope.kind === "brokerage" ? "Sees every lead of the brokerage" : "Sees the leads of the agents in their scope") : `Sees no leads: ${sentence(lv.reason).toLowerCase()}`,
  }
  const nav = getNavigationForRole(toCanonicalRoles(roles as any))
  const menu = (nav.sidebarItems ?? []).map((i: any) => String(i.label ?? "")).filter((l: string) => l && !/^-+$/.test(l)).slice(0, 40)

  const diagnosis: string[] = []
  if (user.status && user.status !== "active") diagnosis.push(`This account is ${sentence(user.status).toLowerCase()}, so they may not be able to sign in at all.`)
  if (!scopeRes.ok) diagnosis.push(`Their record scope could not be worked out: ${scopeRes.error}`)
  else if (scopeRes.scope.kind === "own" && visible[0].sees === 0) diagnosis.push("They see only their own deals and have none, so their deal list is empty by design.")
  for (const v of visible) if (v.sees !== null && v.tenantTotal !== null && v.sees < v.tenantTotal) diagnosis.push(`${v.book}: they see ${v.sees} of the brokerage's ${v.tenantTotal}. Records outside their scope are hidden from them on purpose.`)
  if (!lv.allowed) diagnosis.push("Leads belong to the brokerage; this seat is not on the lead desk, so a lead reaches them only once it is qualified and assigned.")
  if (((memberRes.data ?? []) as unknown[]).length === 0 && scopeRes.ok && ["offices", "teams"].includes(scopeRes.scope.kind) === false && GRANT_SCOPED_LEADERSHIP_USER_TYPES.has(String(user.user_type))) {
    diagnosis.push("They hold a leadership role but no recorded office or team grant, so their reach falls back to what their role alone allows.")
  }

  return {
    ok: true,
    comparison: {
      user: { id: user.id, name: [user.first_name, user.last_name].filter(Boolean).join(" ") || "Name not set", email: user.email ?? null, userType: user.user_type, status: user.status, office: (officeRes.data as { name?: string | null } | null)?.name ?? null },
      roles,
      memberships: ((memberRes.data ?? []) as Array<{ scope_kind: string | null; access_level: string | null }>).map((m) => ({ reach: m.scope_kind === "tenant" ? "The whole brokerage" : m.scope_kind === "location" ? "One office" : m.scope_kind === "team" ? "One team" : "Not recorded", level: m.access_level ? sentence(m.access_level) : null })),
      scope: scopeRes.ok ? { kind: scopeRes.scope.kind, words: SCOPE_WORDS[scopeRes.scope.kind] ?? "Scope not recognized", basis: scopeRes.scope.basis } : { kind: "unknown", words: "Could not be worked out", basis: [scopeRes.error] },
      visible, leads, menu, diagnosis,
    },
  }
}

// ── TIER CHANGE ──────────────────────────────────────────────────────────────

/**
 * MERGED IN (orphan doctrine §1.1, BURN-C 2026-09-04) from the duplicate
 * app/actions/billing.ts:manualTierOverride, now deleted: the MANDATORY
 * SUBSTANTIVE REASON.
 *
 * Lane G4 measured this pair against the live database on 2026-08-28 and found
 * this action strictly fuller on every axis but one — the duplicate REFUSED a
 * price change with no reason, this one took `reason?` and wrote `null`. That
 * one field is the whole audit record for changing what a customer is charged,
 * and it was the reason the duplicate could not simply be deleted.
 *
 * It also made this file disagree with itself: suspendBrokerageAction and
 * cancelBrokerageAction below both demand 5+ chars, and repricing a tenant is
 * not the lighter act of the three. The bar is the duplicate's own 10 — the
 * stricter of the two, since collapsing onto the survivor must not relax a
 * money gate.
 */
export async function changeBrokerageTierAction(params: {
  brokerageId: string
  newTier:     CanonicalTier
  reason:      string
}): Promise<{ ok: boolean; error?: string; previousTier?: string; stripeApplied?: boolean; stripeError?: string; aiEntitlementError?: string }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  // QZ06 STEP-UP: a sensitive platform write needs a fresh sign-in or a second factor (lib/auth/platform-guard.ts:requirePlatformStepUp).
  const stepUp = await requirePlatformStepUp()
  if (!stepUp.ok) return { ok: false, error: stepUp.error }
  if (!["solo_agent","team","brokerage","multi_location"].includes(params.newTier)) {
    return { ok: false, error: "Invalid tier" }
  }
  const tierChangeReason = (params.reason ?? "").trim()
  if (tierChangeReason.length < 10) {
    return { ok: false, error: "A substantive reason (10+ chars) is required — this is the audit record for a price change" }
  }
  const svc = createServiceClient()

  const { data: current } = await svc
    .from("brokerages")
    .select("plan_tier")
    .eq("id", params.brokerageId)
    .maybeSingle()
  if (!current) return { ok: false, error: "Brokerage not found" }

  const previousTier = current.plan_tier as string
  if (previousTier === params.newTier) return { ok: true, previousTier }

  const { error } = await svc
    .from("brokerages")
    .update({ plan_tier: params.newTier, updated_at: new Date().toISOString() })
    .eq("id", params.brokerageId)
  if (error) return { ok: false, error: error.message }

  // Keep subscriptions.tier_id in lockstep with plan_tier (fixes the drift where tier change wrote only
  // brokerages.plan_tier), and reprice the Stripe subscription to the new tier's price when configured.
  let stripeApplied = false
  let stripeError: string | undefined
  const { data: tierRow } = await svc.from("subscription_tiers").select("id, stripe_price_id").eq("tier_name", params.newTier).maybeSingle()
  const { data: sub } = await svc.from("subscriptions").select("id, stripe_subscription_id").eq("brokerage_id", params.brokerageId).in("status", ["active", "trialing", "past_due", "paused"]).maybeSingle()
  if (tierRow && sub) {
    // subscriptions.tier_id is what the entitlement gates read. A refused write
    // here left the tenant on the OLD tier while brokerages.plan_tier (checked
    // above) said the new one — the exact drift this line was added to close,
    // reintroduced silently.
    const { error: tierSyncError } = await svc.from("subscriptions").update({ tier_id: (tierRow as any).id, updated_at: new Date().toISOString() }).eq("id", (sub as any).id)
    if (tierSyncError) {
      return { ok: false, error: `Brokerage plan_tier changed but the subscription tier did not: ${tierSyncError.message}` }
    }
    // NOTE: stripeSwapPrice SKIPS when the tier has no stripe_price_id — which,
    // measured live, is all four tiers. So a tier change currently moves what the
    // tenant CAN DO without moving what they are CHARGED, and that fact is now
    // returned to the operator rather than only written to the audit row.
    const r = await stripeSwapPrice((sub as any).stripe_subscription_id, (tierRow as any).stripe_price_id)
    stripeApplied = r.applied
    stripeError = r.error
  }

  // AI ENTITLEMENT ROW — through THE ONE writer, lib/entitlements/ai-subscription-tier.ts
  // syncAiSubscriptionTier (mode "set": the row follows the new tier), the same writer
  // initializeTenantOperatingBaseline runs fill-absent for every NEW tenant, so a tenant no
  // longer waits for a staff tier change to receive its first entitlement row.
  //
  // TOMBSTONE (lane 140O): the inline admin lookup that stood here —
  // `.in("user_type", ["broker", "admin", "broker_owner"])`, a retyped roster (CLAUDE.md §4) —
  // and the ai_subscription_tier insert / update moved into that module, which derives the
  // admin from TENANT_ADMIN_USER_TYPES, COUNTS the rows it moves (§3) and keeps the
  // survivor's rules: subscribed_at IS TENURE (w26 lane C8 — stamped once on the insert, never
  // on an update; AI is covered by the subscription with per-tier overage, so this is a money
  // surface), no price ever written. Best-effort, but NEVER silent: a refused or skipped
  // entitlement write leaves the tenant's AI gate on the OLD tier, so it rides the audit row
  // and the return.
  let aiEntitlementError: string | undefined
  try {
    const ent = await syncAiSubscriptionTier(svc, { brokerageId: params.brokerageId, tier: params.newTier, mode: "set" })
    if (ent.status === "refused") aiEntitlementError = `ai_subscription_tier sync refused: ${ent.detail}`
    else if (ent.status === "skipped") aiEntitlementError = `ai_subscription_tier not written: ${ent.detail}`
  } catch (e) {
    /* entitlement sync is best-effort — the audit log below is the record */
    aiEntitlementError = `ai_subscription_tier sync threw: ${e instanceof Error ? e.message : String(e)}`
  }
  if (aiEntitlementError) console.error(`[brokerage-management] tier change for ${params.brokerageId}: ${aiEntitlementError}`)

  await writeAuditLog({
    actorUserId: auth.userId,
    actorEmail:  auth.email,
    action:      "brokerage.tier_changed",
    targetType:  "brokerage",
    targetId:    params.brokerageId,
    details:     { previous_tier: previousTier, new_tier: params.newTier, reason: tierChangeReason, stripe_applied: stripeApplied, stripe_error: stripeError ?? null, ai_entitlement_error: aiEntitlementError ?? null },
  })

  // BUILT (orphan doctrine §1.2 — no duplicate existed, the capability is wanted).
  // lib/kernel/events.ts:407 SUBSCRIPTION_UPGRADED and :408 SUBSCRIPTION_DOWNGRADED
  // were declared in the enum and emitted by NOBODY — two lifecycle states with a
  // reader (lib/kernel/emit.ts:59 emitKernelEvent → lifecycle_events + the reactor's
  // notification / marketing-trigger / sequence fan-out) and no writer at all, while
  // events.ts:9 states the rule this file was breaking: "every lifecycle state
  // transition maps to exactly one KernelEvent". A tier change is that transition, and
  // until now only superadmin_audit_log ever heard about it — a ledger no reactor reads.
  //
  // DIRECTION IS DERIVED, NOT TYPED. CANONICAL_TIERS is ordered smallest → largest, so
  // the rank comparison stays correct if a tier is ever inserted; a hardcoded pair list
  // would be a waypoint assertion (CLAUDE.md §2) that silently mis-labels the new tier.
  // Best-effort, exactly as the SUBSCRIPTION_CREATED emit at
  // app/actions/auth/signup-brokerage.ts:465 — a fan-out failure must not undo a tier
  // change that already landed in brokerages, subscriptions and Stripe.
  try {
    const { emitKernelEvent } = await import("@/lib/kernel/emit")
    const { KernelEvent } = await import("@/lib/kernel/events")
    const { CANONICAL_TIERS, toPlanTier } = await import("@/lib/billing/plan-tier")
    const rank = (t: string) => (CANONICAL_TIERS as readonly string[]).indexOf(toPlanTier(t))
    const goingUp = rank(params.newTier) > rank(previousTier)
    await emitKernelEvent({
      event:      goingUp ? KernelEvent.SUBSCRIPTION_UPGRADED : KernelEvent.SUBSCRIPTION_DOWNGRADED,
      brokerageId: params.brokerageId,
      entityType: "brokerage",
      entityId:   params.brokerageId,
      metadata:   { previous_tier: previousTier, new_tier: params.newTier, reason: tierChangeReason, changed_by: auth.userId, stripe_applied: stripeApplied },
    })
  } catch (err) {
    console.warn("[changeBrokerageTierAction] tier lifecycle event emit failed:", (err as any)?.message)
  }

  revalidatePath(`/dashboard/superadmin/brokerages/${params.brokerageId}`)
  revalidatePath("/dashboard/superadmin/brokerages")
  return { ok: true, previousTier, stripeApplied, stripeError, aiEntitlementError }
}

// ── SUSPEND / REACTIVATE / CANCEL ────────────────────────────────────────────

export async function suspendBrokerageAction(params: {
  brokerageId: string
  reason:      string
}): Promise<{ ok: boolean; error?: string }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  // QZ06 STEP-UP: a sensitive platform write needs a fresh sign-in or a second factor (lib/auth/platform-guard.ts:requirePlatformStepUp).
  const stepUp = await requirePlatformStepUp()
  if (!stepUp.ok) return { ok: false, error: stepUp.error }
  if (!params.reason || params.reason.trim().length < 5) {
    return { ok: false, error: "Suspend reason required (5+ chars)" }
  }
  const svc = createServiceClient()
  const { error } = await svc
    .from("brokerages")
    .update({
      status:       "suspended",
      suspended_at: new Date().toISOString(),
      updated_at:   new Date().toISOString(),
    })
    .eq("id", params.brokerageId)
    .neq("status", "archived")
  if (error) return { ok: false, error: error.message }

  await writeAuditLog({
    actorUserId: auth.userId,
    actorEmail:  auth.email,
    action:      "brokerage.suspended",
    targetType:  "brokerage",
    targetId:    params.brokerageId,
    details:     { reason: params.reason.trim() },
  })

  revalidatePath(`/dashboard/superadmin/brokerages/${params.brokerageId}`)
  revalidatePath("/dashboard/superadmin/brokerages")
  return { ok: true }
}

export async function reactivateBrokerageAction(brokerageId: string): Promise<{ ok: boolean; error?: string; stripeApplied?: boolean; stripeError?: string }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  // QZ06 STEP-UP: a sensitive platform write needs a fresh sign-in or a second factor (lib/auth/platform-guard.ts:requirePlatformStepUp).
  const stepUp = await requirePlatformStepUp()
  if (!stepUp.ok) return { ok: false, error: stepUp.error }
  const svc = createServiceClient()
  const { error } = await svc
    .from("brokerages")
    .update({
      status:       "active",
      suspended_at: null,
      updated_at:   new Date().toISOString(),
    })
    .eq("id", brokerageId)
    .eq("status", "suspended")
  if (error) return { ok: false, error: error.message }

  // Resume Stripe billing (undo any pending cancel / pause) + un-cancel the local subscription.
  const { data: sub } = await svc.from("subscriptions").select("id, stripe_subscription_id, status").eq("brokerage_id", brokerageId).order("created_at", { ascending: false }).limit(1).maybeSingle()
  let stripeApplied = false
  let stripeError: string | undefined
  if (sub) {
    // Un-cancelling the local row is what re-opens the paywall. Reported as
    // success regardless, a refusal left the brokerage un-suspended but its
    // subscription still 'cancelled' — access restored on one surface only.
    const { error: resumeError } = await svc.from("subscriptions").update({ status: "active", cancel_at: null, cancelled_at: null, updated_at: new Date().toISOString() }).eq("id", (sub as any).id)
    if (resumeError) {
      return { ok: false, error: `Brokerage reactivated but the subscription could not be un-cancelled: ${resumeError.message}` }
    }
    const r = await stripeResume((sub as any).stripe_subscription_id)
    stripeApplied = r.applied
    stripeError = r.error
  }

  await writeAuditLog({
    actorUserId: auth.userId,
    actorEmail:  auth.email,
    action:      "brokerage.reactivated",
    targetType:  "brokerage",
    targetId:    brokerageId,
    details:     { stripe_applied: stripeApplied, stripe_error: stripeError ?? null },
  })

  revalidatePath(`/dashboard/superadmin/brokerages/${brokerageId}`)
  revalidatePath("/dashboard/superadmin/brokerages")
  // Returned, not only audited — a reactivation that did not resume BILLING is a
  // tenant given the product back for free. See the note in cancelBrokerageAction.
  return { ok: true, stripeApplied, stripeError }
}

export async function cancelBrokerageAction(params: {
  brokerageId: string
  reason:      string
}): Promise<{ ok: boolean; error?: string; stripeApplied?: boolean; stripeError?: string ; aiEntitlementCancelError?: string | null; cancellationEmails?: number }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  // QZ06 STEP-UP: a sensitive platform write needs a fresh sign-in or a second factor (lib/auth/platform-guard.ts:requirePlatformStepUp).
  const stepUp = await requirePlatformStepUp()
  if (!stepUp.ok) return { ok: false, error: stepUp.error }
  if (!params.reason || params.reason.trim().length < 5) {
    return { ok: false, error: "Cancellation reason required (5+ chars)" }
  }
  const svc = createServiceClient()
  // A .update() matching NOTHING resolves with error null — a non-existent (or
  // already-archived-away) brokerageId cancelled nothing and still reported ok,
  // then went on to audit "brokerage.cancelled" for a tenant that was never
  // touched. `.select()` makes the affected row observable.
  // SURVIVOR PATTERN: lib/kernel/crm.ts::archiveContactRecord (~line 981).
  const { data: cancelledBrokerages, error } = await svc
    .from("brokerages")
    .update({
      status:       "cancelled",
      cancelled_at: new Date().toISOString(),
      updated_at:   new Date().toISOString(),
    })
    .eq("id", params.brokerageId)
    .select("id")
  if (error) return { ok: false, error: error.message }
  if (!(cancelledBrokerages ?? []).length) {
    return { ok: false, error: "No such brokerage — nothing was cancelled" }
  }

  // Cancel through to Stripe (at period end) so billing actually stops — not just the local row.
  const { data: subs } = await svc.from("subscriptions").select("id, stripe_subscription_id").eq("brokerage_id", params.brokerageId).in("status", ["active", "trialing", "past_due", "paused"])
  let stripeApplied = false
  // WHETHER STRIPE WAS TOLD IS RETURNED, NOT ONLY AUDITED. This action flipped
  // the local rows to 'cancelled' and returned a bare { ok: true } whichever way
  // the Stripe call went, so an operator cancelling a tenant saw plain success
  // while the customer's card kept being charged — the local write is only the
  // INTENT (lib/billing/stripe-subscription-ops.ts header). extendTrialAction
  // and pauseSubscriptionAction below already surfaced this; the three that did
  // not were tier-change, reactivate and — most expensively — cancel.
  let stripeError: string | undefined
  const renewalStopped = new Set<string>() // subscriptions whose next charge Stripe stopped, or that Stripe never charges
  // Legal r4 (P2.2): the end the cancellation notice states is Stripe's own answer — the period end Stripe reports on the
  // subscription it just updated — or now, where no Stripe subscription renews. Never a date this door makes up.
  const stripeEndsAt = new Map<string, string | null>()
  for (const s of (subs ?? []) as any[]) {
    const r = await stripeCancelAtPeriodEnd(s.stripe_subscription_id)
    if (r.applied) stripeApplied = true
    if (r.error) stripeError = r.error
    if (r.applied || r.skipped) renewalStopped.add(s.id)
    stripeEndsAt.set(s.id, r.applied ? r.endsAt ?? null : r.skipped ? new Date().toISOString() : null)
  }
  // THE PAYWALL WRITE. This is the line the silent-write guard's header is
  // about: a cancelled tenant whose subscription row keeps its old status is a
  // tenant the paywall still lets in. It reported ok whatever happened.
  //
  // 🐛 THE PREDICATE IS THE AUTHORIZATION, SO THE ROW COUNT IS THE OUTCOME.
  // `.eq(brokerage_id).in(status, [...])` matching NOTHING resolves with
  // `error: null` — byte-identical to a paywall write that landed. Reading the
  // error alone therefore could not tell "no open subscription to cancel" from
  // "the open subscription was NOT closed and the tenant still has paid access",
  // which is exactly the failure the comment above is about.
  // SURVIVOR PATTERN: lib/kernel/crm.ts::archiveContactRecord (~line 981).
  // ZERO ROWS IS NOT UNIFORMLY A FAILURE HERE (the caller's call, per §3): a
  // tenant with no open subscription is already where cancel wants them. What is
  // NOT acceptable is `subs` above finding open rows with the SAME predicate and
  // this write then matching none of them — that is the silent fail-open. The two
  // reads share one predicate, so comparing the counts separates the cases.
  const openSubCount = ((subs ?? []) as any[]).length
  const { data: cancelledSubs, error: cancelError } = await svc.from("subscriptions")
    .update({ status: "cancelled", cancelled_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("brokerage_id", params.brokerageId)
    .in("status", ["active", "trialing", "past_due", "paused"])
    .select("id")
  if (cancelError) {
    return { ok: false, error: `Brokerage marked cancelled but the subscription row was NOT — the tenant may still have paid access: ${cancelError.message}`, stripeApplied, stripeError }
  }
  if (openSubCount > 0 && (cancelledSubs ?? []).length === 0) {
    return {
      ok: false,
      error: `Brokerage marked cancelled but ${openSubCount} open subscription row(s) were NOT closed — the tenant may still have paid access`,
      stripeApplied,
      stripeError,
    }
  }
  // THE AI ENTITLEMENT follows the subscription (one writer module, lib/entitlements/ai-subscription-tier.ts):
  // deactivated + cancelled_at stamped; a refusal is reported on the result, never swallowed.
  const { deactivateAiSubscriptionTier } = await import("@/lib/entitlements/ai-subscription-tier")
  const aiCancel = await deactivateAiSubscriptionTier(svc, { brokerageId: params.brokerageId })
  const aiEntitlementCancelError = aiCancel.status === "refused" ? aiCancel.detail : null

  // 02 §5 (legal r3; legal r4 P2.2): a cancellation staff make is confirmed by ONE email on the tenant door's rail
  // (sendCancellationConfirmation: once per subscription and end date, the billing contacts, platform billing told when it cannot
  // go). The date is Stripe's (stripeEndsAt above): Stripe keeps the paid period, and the billing webhook that follows this cancel
  // dates its notice from the same subscription (stripeCancellationEndsAt) — the same ledger cycle, so whichever of the two runs
  // second sends nothing. A Stripe answer naming no end holds the notice and tells platform billing (never a guessed date). Sent
  // only where the renewal is stopped: while the Stripe call failed, an email saying nothing more will be charged would not be
  // true. Best-effort: the cancellation already stands.
  let cancellationEmails = 0
  {
    const { sendCancellationConfirmation } = await import("@/lib/billing/stripe-subscription-ops")
    for (const s of (subs ?? []) as Array<{ id: string }>) {
      if (!renewalStopped.has(s.id)) continue
      const endsAt = stripeEndsAt.get(s.id) ?? null
      try {
        const c = await sendCancellationConfirmation(svc, { id: s.id, brokerage_id: params.brokerageId }, endsAt)
        cancellationEmails += c.sent
        if (c.error || c.held) console.warn("[cancelBrokerageAction] cancellation confirmation:", c.error ?? c.held)
      } catch (err) {
        console.warn("[cancelBrokerageAction] cancellation confirmation not sent:", (err as Error)?.message)
      }
    }
  }


  await writeAuditLog({
    actorUserId: auth.userId,
    actorEmail:  auth.email,
    action:      "brokerage.cancelled",
    targetType:  "brokerage",
    targetId:    params.brokerageId,
    details:     { reason: params.reason.trim(), stripe_applied: stripeApplied, stripe_error: stripeError ?? null, ai_entitlement: aiCancel.status, ai_entitlement_error: aiEntitlementCancelError, cancellation_emails: cancellationEmails },
  })

  revalidatePath(`/dashboard/superadmin/brokerages/${params.brokerageId}`)
  revalidatePath("/dashboard/superadmin/brokerages")
  return { ok: true, stripeApplied, stripeError, aiEntitlementCancelError, cancellationEmails }
}

// ── SUBSCRIPTION PRIMITIVES: EXTEND TRIAL (COMP) / PAUSE ─────────────────────

/** Extend a tenant's trial by N days (a comp / free time). Writes local trial_end + brokerages.trial_ends_at
 *  and pushes trial_end to Stripe when configured. */
export async function extendTrialAction(params: { brokerageId: string; days: number; reason?: string }): Promise<{ ok: boolean; error?: string; newTrialEnd?: string; stripeApplied?: boolean }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  // QZ06 STEP-UP: a sensitive platform write needs a fresh sign-in or a second factor (lib/auth/platform-guard.ts:requirePlatformStepUp).
  const stepUp = await requirePlatformStepUp()
  if (!stepUp.ok) return { ok: false, error: stepUp.error }
  const days = Math.floor(params.days)
  if (!(days > 0) || days > 365) return { ok: false, error: "Days must be 1–365" }
  const svc = createServiceClient()
  const now = new Date()

  const { data: sub } = await svc.from("subscriptions").select("id, stripe_subscription_id, trial_end").eq("brokerage_id", params.brokerageId).order("created_at", { ascending: false }).limit(1).maybeSingle()
  const { data: brk } = await svc.from("brokerages").select("trial_ends_at").eq("id", params.brokerageId).maybeSingle()
  const currentEnd = (sub as any)?.trial_end ?? (brk as any)?.trial_ends_at ?? null
  const ext = computeTrialExtension(currentEnd, days, now)

  // A comped trial extension that does not land is free time the operator
  // believes they granted; the action returned the new trial end either way.
  if (sub) {
    const { error: trialError } = await svc.from("subscriptions").update({ trial_end: ext.iso, status: "trialing", updated_at: now.toISOString() }).eq("id", (sub as any).id)
    if (trialError) {
      return { ok: false, error: `Could not extend the trial on the subscription: ${trialError.message}` }
    }
  }
  // The subscription's trial moved; the brokerage row is what the paywall banner
  // reads. A refused stamp would report an extension the tenant never sees.
  const { error: brkTrialErr } = await svc.from("brokerages").update({ trial_ends_at: ext.iso, updated_at: now.toISOString() }).eq("id", params.brokerageId)
  if (brkTrialErr) return { ok: false, error: `Subscription trial extended, but the brokerage trial date was not: ${brkTrialErr.message}` }
  const stripeApplied = (await stripeExtendTrial((sub as any)?.stripe_subscription_id, ext.unix)).applied

  await writeAuditLog({ actorUserId: auth.userId, actorEmail: auth.email, action: "subscription.trial_extended", targetType: "brokerage", targetId: params.brokerageId, details: { days, new_trial_end: ext.iso, reason: params.reason ?? null, stripe_applied: stripeApplied } })
  revalidatePath(`/dashboard/superadmin/brokerages/${params.brokerageId}`)
  revalidatePath("/dashboard/superadmin/subscriptions")
  return { ok: true, newTrialEnd: ext.iso, stripeApplied }
}

/** Pause (or resume) a tenant's billing without cancelling — comp a break. Local status paused/active +
 *  Stripe pause_collection when configured. */
export async function pauseSubscriptionAction(params: { brokerageId: string; pause: boolean; reason?: string }): Promise<{ ok: boolean; error?: string; stripeApplied?: boolean }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  // QZ06 STEP-UP: a sensitive platform write needs a fresh sign-in or a second factor (lib/auth/platform-guard.ts:requirePlatformStepUp).
  const stepUp = await requirePlatformStepUp()
  if (!stepUp.ok) return { ok: false, error: stepUp.error }
  const svc = createServiceClient()
  const { data: sub } = await svc.from("subscriptions").select("id, stripe_subscription_id, status").eq("brokerage_id", params.brokerageId).order("created_at", { ascending: false }).limit(1).maybeSingle()
  if (!sub) return { ok: false, error: "No subscription to pause" }

  // paused/active is an ACCESS state, not just a billing one. Reported ok
  // regardless, a refusal left the tenant on whichever side they were already on.
  //
  // 🐛 AND SO DID A ZERO-ROW MATCH. The row was read a line above and written
  // here by id; between the two an RLS refusal or a deleted row makes the write
  // match nothing, which resolves with `error: null` and is byte-identical to a
  // pause that took. ZERO ROWS IS A FAILURE AT THIS SITE (the caller's call, per
  // §3): the id came from a read that just succeeded, so nothing legitimate
  // makes it match nothing, and the operator must not be told a tenant's access
  // was flipped when it was not.
  // SURVIVOR PATTERN: lib/kernel/crm.ts::archiveContactRecord (~line 981).
  const { data: pausedRows, error: pauseError } = await svc.from("subscriptions").update({ status: params.pause ? "paused" : "active", updated_at: new Date().toISOString() }).eq("id", (sub as any).id).select("id")
  if (pauseError) {
    return { ok: false, error: `Could not ${params.pause ? "pause" : "resume"} the subscription: ${pauseError.message}` }
  }
  if (!(pausedRows ?? []).length) {
    return { ok: false, error: `The subscription was NOT ${params.pause ? "paused" : "resumed"} — the row matched nothing on write; the tenant's access is unchanged` }
  }
  const stripeApplied = (await stripePauseCollection((sub as any).stripe_subscription_id, params.pause)).applied

  await writeAuditLog({ actorUserId: auth.userId, actorEmail: auth.email, action: params.pause ? "subscription.paused" : "subscription.resumed", targetType: "brokerage", targetId: params.brokerageId, details: { reason: params.reason ?? null, stripe_applied: stripeApplied } })
  revalidatePath(`/dashboard/superadmin/brokerages/${params.brokerageId}`)
  revalidatePath("/dashboard/superadmin/subscriptions")
  return { ok: true, stripeApplied }
}

// ── AUDIT LOG ────────────────────────────────────────────────────────────────

export async function listSuperadminAuditLogAction(limit = 100): Promise<
  | { ok: true; rows: Array<{ id: string; actor_email: string | null; actor_user_id: string | null; ip_address: string | null; user_agent: string | null; action: string; target_type: string; target_id: string | null; details: Record<string, unknown>; created_at: string }> }
  | { ok: false; error: string }
> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  const svc = createServiceClient()
  // actor_user_id / ip_address / user_agent are stamped by many of this ledger's
  // writers (agentic-tokens, a2p-verify, …) and were read by NOBODY — the
  // forensic half of a chain-of-custody record (which seat, from where, with
  // what client) was write-only. This is the ledger's one reader, so the
  // columns surface here.
  const { data, error } = await svc
    .from("superadmin_audit_log")
    .select("id, actor_email, actor_user_id, ip_address, user_agent, action, target_type, target_id, details, created_at")
    .order("created_at", { ascending: false })
    .limit(limit)
  if (error) return { ok: false, error: error.message }
  return { ok: true, rows: (data ?? []) as any[] }
}

// ── REFUND (platform tooling, beside the trial extension and the coupons) ────
// Legal r3e (owner, 2026-12-31: "yes add a refund button inside the OS as we have coupon creation trials, etc."). Staff choose
// ONE of the tenant's paid invoices and a full or partial amount. The refund is a Stripe credit note with refund_amount on that
// invoice (lib/billing/stripe-subscription-ops.ts stripeRefundInvoiceByCreditNote), so the invoice and the tenant's billing
// portal show the credit. An amount above what is still refundable is refused before Stripe is asked. One request id per
// opened form is the idempotency key, so a double click makes one refund. The reason is required, the step-up is required, and
// the audit row is written as for every other lifecycle action. The refund is booked once (recordStripeRefund), on the same row
// the webhook's later arrival meets.

/** The tenant's Stripe customer, from its newest subscription row (the customer → brokerage mapping the webhook uses). */
async function tenantStripeCustomer(svc: ReturnType<typeof createServiceClient>, brokerageId: string): Promise<{ customerId: string | null; error?: string }> {
  const { data, error } = await svc.from("subscriptions").select("stripe_customer_id").eq("brokerage_id", brokerageId)
    .not("stripe_customer_id", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle()
  if (error) return { customerId: null, error: `Subscription record unreadable: ${error.message}` }
  return { customerId: ((data as { stripe_customer_id?: string | null } | null)?.stripe_customer_id) ?? null }
}

export async function listRefundableInvoicesAction(brokerageId: string): Promise<{
  ok: boolean
  invoices?: Array<{ id: string; number: string | null; created: number; currency: string; paidCents: number; creditedCents: number; refundableCents: number }>
  error?: string
}> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return { ok: false, error: auth.error }
  const svc = createServiceClient()
  const c = await tenantStripeCustomer(svc, brokerageId)
  if (c.error) return { ok: false, error: c.error }
  if (!c.customerId) return { ok: false, error: "No Stripe customer is linked to this tenant" }
  const { listRefundableInvoices } = await import("@/lib/billing/stripe-subscription-ops")
  const r = await listRefundableInvoices(c.customerId)
  if (!r.applied) return { ok: false, error: r.error ?? (r.skipped ? "Stripe not configured" : "Invoices could not be read") }
  return { ok: true, invoices: r.invoices ?? [] }
}

export async function issueRefundAction(params: {
  brokerageId: string
  reason: string
  /** The paid invoice to refund. Omit for the latest paid invoice. */
  invoiceId?: string | null
  /** Omit for a full refund of what is still refundable on that invoice. */
  amountCents?: number | null
  /** One per opened refund form: the idempotency key, so a double click makes one refund. */
  requestId?: string | null
}): Promise<{ ok: boolean; refundedCents?: number | null; creditNoteId?: string | null; remainingCents?: number | null; warning?: string; error?: string }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return { ok: false, error: auth.error }
  // QZ06 STEP-UP: a sensitive platform write needs a fresh sign-in or a second factor (lib/auth/platform-guard.ts:requirePlatformStepUp).
  const stepUp = await requirePlatformStepUp()
  if (!stepUp.ok) return { ok: false, error: stepUp.error }
  if (!params.reason?.trim()) return { ok: false, error: "A reason is required for every refund" }

  const svc = createServiceClient()
  const c = await tenantStripeCustomer(svc, params.brokerageId)
  if (c.error) return { ok: false, error: c.error }
  if (!c.customerId) return { ok: false, error: "No Stripe customer is linked to this tenant" }

  const { stripeRefundInvoiceByCreditNote, recordStripeRefund } = await import("@/lib/billing/stripe-subscription-ops")
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  type RefundOutcome = { ok: boolean; refundedCents?: number | null; creditNoteId?: string | null; remainingCents?: number | null; warning?: string; error?: string }
  const requested = { reason: params.reason.trim(), invoice_id: params.invoiceId ?? null, amount_cents: params.amountCents ?? "full_refundable_remainder", step_up: stepUp.basis }
  // Legal r4 (P3): the refund is a consequential act, so it runs inside the action ledger (LAW 5) — who asked, why, which invoice
  // and amount, what Stripe answered — keyed on the opened form's request id, so a second submit of one form refunds nothing more.
  const outcome = await withActionLedger<RefundOutcome>(
    {
      brokerageId: params.brokerageId, action: "billing.refund.issue", actor: { type: "user", userId: auth.userId },
      subject: { type: "brokerage", id: params.brokerageId }, reasonCode: "HUMAN_REQUESTED", reasonDetail: params.reason.trim().slice(0, 500),
      cycle: params.requestId ?? `unkeyed:${new Date().toISOString()}`, riskClass: "FINANCIAL", detail: requested,
    },
    async (): Promise<RefundOutcome> => {
      const r = await stripeRefundInvoiceByCreditNote({
        brokerageId: params.brokerageId, customerId: c.customerId!, invoiceId: params.invoiceId ?? null,
        amountCents: params.amountCents ?? null, requestId: params.requestId ?? null,
      })
      if (!r.applied) {
        const error = r.error ?? (r.skipped ? "Stripe not configured" : "Refund failed")
        // A refund Stripe refused leaves its audit row too: who asked, for which invoice and amount, and Stripe's answer.
        await writeAuditLog({
          actorUserId: auth.userId, actorEmail: auth.email, action: "brokerage.refund_refused", targetType: "brokerage", targetId: params.brokerageId,
          details: { ...requested, stripe_error: error, skipped: !!r.skipped },
        })
        return { ok: false, error }
      }
      // Booked once, on the row the webhook's arrival meets. A refused booking does not undo the refund (Stripe has made it); the
      // webhook books it when it arrives, and staff are told here.
      const booked = await recordStripeRefund(svc, { brokerageId: params.brokerageId, creditNote: r.creditNote, source: "staff_button" })
      const creditNoteId: string | null = r.creditNote?.id ?? null
      await writeAuditLog({
        actorUserId: auth.userId,
        actorEmail: auth.email,
        action: "brokerage.refund_issued",
        targetType: "brokerage",
        targetId: params.brokerageId,
        details: {
          reason: params.reason.trim(), invoice_id: r.invoiceId ?? null, credit_note_id: creditNoteId,
          amount_cents: params.amountCents ?? "full_refundable_remainder", refunded_cents: r.refundedCents ?? null, remaining_cents: r.remainingCents ?? null,
          booked: booked.booked, booking_refused: booked.refused,
        },
      })
      return {
        ok: true, refundedCents: r.refundedCents ?? null, creditNoteId, remainingCents: r.remainingCents ?? null,
        ...(booked.refused.length ? { warning: `Refunded in Stripe, but not yet booked here (${booked.refused[0]}). The billing webhook books it when it arrives.` } : {}),
      }
    },
    {
      settle: (o) => o.ok
        ? { status: "executed", outcome: "refunded", provider: "stripe", providerRef: o.creditNoteId ?? null }
        : { status: "failed", outcome: "refund_refused", provider: "stripe", error: (o.error ?? "refund refused").slice(0, 2000) },
      // A claim that is not fresh never refunds: the same form already ran (or is running), or the ledger could not record it.
      replay: (claim) => claim.kind === "refused"
        ? { ok: false, error: `The refund was not made: its record could not be written (${claim.error ?? "the action ledger refused"}). Nothing was refunded.` }
        : { ok: false, error: "This refund form was already submitted, so nothing more was refunded. Reload the page to see the refund." },
    },
    { client: svc },
  )
  if (outcome.ok) revalidatePath(`/dashboard/superadmin/brokerages/${params.brokerageId}`)
  return outcome
}
