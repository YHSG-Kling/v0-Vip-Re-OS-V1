"use server"

// app/actions/superadmin/tenant-entitlements.ts
// ─────────────────────────────────────────────────────────────────────────────
// Per-TENANT entitlements from the god console — the platform-only control GHL agencies
// expect: flip a feature for ONE tenant (grant_trial / disable / clear) and grant/revoke
// an AI-token quota override, without touching every other tenant. Reuses the existing
// engines' data model exactly — feature_access_overrides (canonical override_type vocab
// via normalizeOverrideType), ai_quota_overrides (status='approved', summed by fair-use),
// v_brokerage_ai_quota (live usage). Writes go through the service client (cross-tenant),
// superadmin-gated + audited to superadmin_audit_log. No parallel tables.

import { createServiceClient } from "@/lib/supabase/service"
import { requireSuperadmin, requirePlatformCapability, requireTenantSupportGrant, requirePlatformStepUp } from "@/lib/auth/platform-guard"
import { normalizeOverrideType } from "@/lib/kernel/override-vocab"
import { parseSeatOverride, seatLimitForTier, effectiveSeatLimit } from "@/lib/kernel/tier-role-matrix"
import { resolveSeatUsage, resolveCatalogSeatLimits } from "@/lib/kernel/seat-usage"
import { TENANT_AUTONOMY_FEATURE_KEY, loadTenantAutonomyHalt, __clearAutonomyCache } from "@/lib/managers/autonomy-gate"
import { headers } from "next/headers"
import { revalidatePath } from "next/cache"

const TIER_ACCESS_COL: Record<string, string> = {
  solo_agent: "solo_agent_access",
  team: "team_access",
  brokerage: "brokerage_access",
  multi_location: "multi_location_access",
}

async function audit(actorUserId: string, actorEmail: string, action: string, brokerageId: string, details: Record<string, unknown>) {
  try {
    const svc = createServiceClient()
    const h = await headers()
    await svc.from("superadmin_audit_log").insert({
      actor_user_id: actorUserId, actor_email: actorEmail, action, target_type: "brokerage", target_id: brokerageId,
      details, ip_address: h.get("x-forwarded-for") ?? h.get("x-real-ip"), user_agent: h.get("user-agent"),
    })
  } catch (err) { console.error("[tenant-entitlements audit] failed:", err) }
}

export interface TenantFeatureRow {
  featureKey: string
  displayName: string
  category: string
  superadminOnly: boolean
  tierDefault: boolean
  override: "grant_trial" | "disable" | null
  trialEndsAt: string | null
}
export interface TenantQuotaGrant {
  id: string
  extraTokens: number
  reason: string
  effectiveUntil: string | null
  approvedAt: string | null
  /**
   * WHO SIGNED THIS OFF. grantTenantQuotaAction stamps both requested_by and
   * approved_by with the acting staffer's users.id, and no surface read either —
   * so a grant that raises a tenant's paid AI allowance showed an amount and a
   * reason with nobody's name on it. An unread approval column is an approval
   * nobody can check. Null when the id no longer resolves to a user.
   */
  approvedByName: string | null
  /** The requester, when it differs from the approver — the two are the same
   *  staffer on the immediate-grant path this panel uses, and separating them
   *  is what would make a future request/approve split visible here. */
  requestedByName: string | null
  /** True when one person both asked for and approved the grant. */
  selfApproved: boolean
}
export interface TenantSeatInfo {
  /** Active seat-role users right now. */
  inUse: number
  /** The tier's default seat limit (null = unlimited). */
  tierLimit: number | null
  /** Staff-set per-tenant override (billing_metadata.seat_override); null = tier default. */
  override: number | null
  /** The keep-one resolved limit the invite gates enforce (override ?? tier). */
  effectiveLimit: number | null
}
export interface TenantEntitlements {
  tier: string | null
  features: TenantFeatureRow[]
  quota: { used: number; limit: number; percent: number; status: string }
  grants: TenantQuotaGrant[]
  seats: TenantSeatInfo
}

// WAVE 159 QZ (lane QP, QZ06): every door in this file that the support view's panels call runs under that view's recorded
// grant (lib/auth/platform-guard.ts:requireTenantSupportGrant): no grant, nothing read or changed; one tenant_access.view row
// naming the case per call, written first; every write also needs step-up.
export async function getTenantEntitlementsAction(brokerageId: string, grantId: string): Promise<{ ok: true; data: TenantEntitlements } | { ok: false; error: string }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  if (!brokerageId) return { ok: false, error: "Brokerage required" }
  const access = await requireTenantSupportGrant(auth, { brokerageId, grantId, door: "entitlements.read" })
  if (!access.ok) return { ok: false, error: access.error }
  const svc = createServiceClient()

  const { data: brk } = await svc.from("brokerages").select("plan_tier, billing_metadata").eq("id", brokerageId).maybeSingle()
  const tier = (brk as any)?.plan_tier ?? null
  const accessCol = TIER_ACCESS_COL[tier ?? ""] ?? "brokerage_access"

  const [{ data: flags }, { data: overrides }, { data: quotaRow }, { data: grants }] = await Promise.all([
    svc.from("feature_flags").select("feature_key, display_name, category, superadmin_only, solo_agent_access, team_access, brokerage_access, multi_location_access")
      .eq("enabled", true).eq("deprecated", false).order("category").order("display_name").limit(500),
    svc.from("feature_access_overrides").select("feature_key, override_type, trial_ends_at").eq("brokerage_id", brokerageId).is("user_id", null).is("team_id", null),
    svc.from("v_brokerage_ai_quota").select("tokens_used, token_limit, percent_used, quota_status").eq("brokerage_id", brokerageId).maybeSingle(),
    svc.from("ai_quota_overrides").select("id, extra_tokens, reason, effective_until, approved_at, approved_by, requested_by").eq("brokerage_id", brokerageId).eq("status", "approved").order("approved_at", { ascending: false }).limit(50),
  ])

  // The view counts usage_counters; the used number is the cost ledger's (F7). Unreadable → no number.
  const { readAITokensUsed } = await import("@/lib/billing/ai-overage")
  const ai = await readAITokensUsed(svc, brokerageId)
  const limit = Number((quotaRow as any)?.token_limit ?? -1)
  const quota = quotaRow && ai.ok
    ? { ...(quotaRow as any), tokens_used: ai.used, percent_used: limit > 0 ? Math.round((ai.used / limit) * 100) : 0, quota_status: limit < 0 ? "unlimited" : ai.used >= limit ? "blocked" : limit > 0 && ai.used / limit >= 0.8 ? "warning" : "ok" }
    : null

  // Same seat resolver the invite gates and every display surface use. This was a
  // count over users.user_type, which cannot see a seat role held through
  // user_role_assignments — so the platform-staff entitlements panel could show a
  // tenant under their limit while the gate (correctly) refused the next invite.
  const seatUsage = await resolveSeatUsage(svc, brokerageId)
  // The tier default staff see here is the CATALOGUE number
  // (subscription_tiers.max_agents) — the same one the gate enforces — so a
  // staffer deciding whether a tenant needs an override is not reading a literal
  // that drifted from the plan the tenant actually bought.
  const catalogSeats = await resolveCatalogSeatLimits(svc)

  // NAME THE APPROVER. approved_by / requested_by are users.id (the staffer's
  // auth id, not an agents.id — the two are disjoint, CLAUDE.md §3), so the
  // lookup is against `users` and is NOT brokerage-scoped: platform staff who
  // grant a tenant's quota do not sit inside that tenant. A failed lookup
  // degrades to null and the grant still renders; it never blanks the panel.
  const staffIds = [
    ...new Set(
      ((grants ?? []) as any[])
        .flatMap((g) => [g.approved_by, g.requested_by])
        .filter(Boolean) as string[],
    ),
  ]
  const staffNameById = new Map<string, string>()
  if (staffIds.length > 0) {
    const { data: staff, error: staffErr } = await svc
      .from("users")
      .select("id, first_name, last_name, email")
      .in("id", staffIds)
    if (staffErr) console.error("[tenant-entitlements] grant approver lookup failed:", staffErr.message)
    for (const u of (staff ?? []) as any[]) {
      const label = [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email
      if (label) staffNameById.set(u.id as string, label as string)
    }
  }

  const overrideByKey = new Map<string, { type: string; trialEndsAt: string | null }>()
  for (const o of (overrides ?? []) as any[]) overrideByKey.set(o.feature_key, { type: o.override_type, trialEndsAt: o.trial_ends_at })

  const features: TenantFeatureRow[] = ((flags ?? []) as any[]).map((f) => {
    const ov = overrideByKey.get(f.feature_key)
    return {
      featureKey: f.feature_key, displayName: f.display_name, category: f.category, superadminOnly: !!f.superadmin_only,
      tierDefault: !!f[accessCol],
      override: ov ? normalizeOverrideType(ov.type) : null,
      trialEndsAt: ov?.trialEndsAt ?? null,
    }
  })

  return {
    ok: true,
    data: {
      tier, features,
      quota: {
        used: Number((quota as any)?.tokens_used ?? 0),
        limit: Number((quota as any)?.token_limit ?? -1),
        percent: Number((quota as any)?.percent_used ?? 0),
        status: (quota as any)?.quota_status ?? "ok",
      },
      grants: ((grants ?? []) as any[]).map((g) => ({
        id: g.id,
        extraTokens: Number(g.extra_tokens),
        reason: g.reason,
        effectiveUntil: g.effective_until,
        approvedAt: g.approved_at,
        approvedByName: g.approved_by ? staffNameById.get(g.approved_by as string) ?? null : null,
        requestedByName: g.requested_by ? staffNameById.get(g.requested_by as string) ?? null : null,
        selfApproved: !!g.approved_by && g.approved_by === g.requested_by,
      })),
      seats: (() => {
        const override = parseSeatOverride((brk as any)?.billing_metadata)
        return {
          inUse: seatUsage.seatCount,
          tierLimit: seatLimitForTier(tier, catalogSeats.limits),
          override,
          effectiveLimit: effectiveSeatLimit(tier, override, catalogSeats.limits).limit,
        }
      })(),
    },
  }
}

/** Flip a feature for ONE tenant: grant_trial / disable / clear (brokerage-scoped only). */
export async function setTenantFeatureOverrideAction(params: {
  brokerageId: string
  featureKey: string
  action: "grant_trial" | "disable" | "clear"
  trialDays?: number
  reason?: string
  /** The support view's recorded grant. TWO doors share this one write: the support view (which always sends its grant, and
   *  is refused without a live one) and the rollout cohort board (app/dashboard/superadmin/rollout/cohort-drill.tsx), which
   *  flips one flag across a cohort and has no customer case — it omits the field. Both need step-up. */
  grantId?: string | null
}): Promise<{ ok: boolean; error?: string }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  if (!params.brokerageId || !params.featureKey) return { ok: false, error: "Brokerage + feature required" }
  if (params.grantId !== undefined) {
    const access = await requireTenantSupportGrant(auth, { brokerageId: params.brokerageId, grantId: params.grantId, door: "entitlements.feature_override", write: true })
    if (!access.ok) return { ok: false, error: access.error }
  } else {
    const stepUp = await requirePlatformStepUp()
    if (!stepUp.ok) return { ok: false, error: stepUp.error }
  }
  const svc = createServiceClient()

  // Replace any existing BROKERAGE-scoped override for this feature (never touches user/team scope).
  // A refused delete would leave the OLD override in force under the new one (or,
  // for "clear", report cleared while access is unchanged).
  const { error: clearErr } = await svc.from("feature_access_overrides").delete()
    .eq("brokerage_id", params.brokerageId).eq("feature_key", params.featureKey).is("user_id", null).is("team_id", null)
  if (clearErr) return { ok: false, error: `Could not replace the existing override: ${clearErr.message}` }

  if (params.action !== "clear") {
    const kind = normalizeOverrideType(params.action)
    if (!kind) return { ok: false, error: "Invalid override action" }
    const trialEndsAt = kind === "grant_trial"
      ? new Date(Date.now() + (params.trialDays ?? 30) * 86_400_000).toISOString()
      : null
    const { error } = await svc.from("feature_access_overrides").insert({
      brokerage_id: params.brokerageId, feature_key: params.featureKey, override_type: kind,
      trial_ends_at: trialEndsAt, disabled_reason: kind === "disable" ? (params.reason ?? null) : null,
      created_by: auth.userId, notes: params.reason ?? null,
    })
    if (error) return { ok: false, error: error.message }
  }

  await audit(auth.userId, auth.email, `entitlement.feature.${params.action}`, params.brokerageId, { feature_key: params.featureKey, trial_days: params.trialDays ?? null, reason: params.reason ?? null })
  revalidatePath(`/dashboard/superadmin/brokerages/${params.brokerageId}`)
  return { ok: true }
}

/** Grant an AI-token quota override to a tenant (approved immediately — fair-use sums approved rows). */
export async function grantTenantQuotaAction(params: {
  brokerageId: string
  extraTokens: number
  days?: number
  reason: string
  grantId: string
}): Promise<{ ok: boolean; error?: string }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  if (!params.brokerageId) return { ok: false, error: "Brokerage required" }
  const access = await requireTenantSupportGrant(auth, { brokerageId: params.brokerageId, grantId: params.grantId, door: "entitlements.quota_grant", write: true })
  if (!access.ok) return { ok: false, error: access.error }
  if (!Number.isFinite(params.extraTokens) || params.extraTokens <= 0) return { ok: false, error: "extraTokens must be a positive number" }
  if (!params.reason?.trim()) return { ok: false, error: "A reason is required (audited)" }
  const svc = createServiceClient()

  const effectiveUntil = params.days && params.days > 0 ? new Date(Date.now() + params.days * 86_400_000).toISOString() : null
  const { error } = await svc.from("ai_quota_overrides").insert({
    brokerage_id: params.brokerageId, requested_by: auth.userId, approved_by: auth.userId,
    extra_tokens: Math.floor(params.extraTokens), reason: params.reason.trim(), status: "approved",
    effective_until: effectiveUntil, approved_at: new Date().toISOString(),
  })
  if (error) return { ok: false, error: error.message }

  await audit(auth.userId, auth.email, "entitlement.quota.grant", params.brokerageId, { extra_tokens: Math.floor(params.extraTokens), days: params.days ?? null, reason: params.reason.trim() })
  revalidatePath(`/dashboard/superadmin/brokerages/${params.brokerageId}`)
  return { ok: true }
}

/** Revoke a previously-granted quota override (stops counting immediately). */
export async function revokeTenantQuotaAction(overrideId: string, scope: { brokerageId: string; grantId: string }): Promise<{ ok: boolean; error?: string }> {
  const auth = await requireSuperadmin()
  if (!auth.ok) return auth
  const access = await requireTenantSupportGrant(auth, { brokerageId: scope?.brokerageId, grantId: scope?.grantId, door: "entitlements.quota_revoke", write: true })
  if (!access.ok) return { ok: false, error: access.error }
  const svc = createServiceClient()
  // The override must be THIS brokerage's: the grant opens one customer, never a row of another.
  const { data: row, error: readErr } = await svc.from("ai_quota_overrides").select("brokerage_id").eq("id", overrideId).eq("brokerage_id", access.brokerageId).maybeSingle()
  if (readErr) return { ok: false, error: "The override could not be read. Nothing was changed." }
  if (!row) return { ok: false, error: "Override not found" }
  // status CHECK: pending|approved|denied|expired — 'expired' drops it from fair-use's
  // approved-sum immediately; also stamp effective_until so any legacy reader stops counting it.
  const { data: revoked, error } = await svc.from("ai_quota_overrides").update({ status: "expired", effective_until: new Date().toISOString() })
    .eq("id", overrideId).eq("brokerage_id", access.brokerageId).select("id")
  if (error) return { ok: false, error: error.message }
  if (!revoked || (revoked as unknown[]).length === 0) return { ok: false, error: "The override was not changed (it no longer matches this brokerage)." }
  await audit(auth.userId, auth.email, "entitlement.quota.revoke", (row as any).brokerage_id, { override_id: overrideId })
  revalidatePath(`/dashboard/superadmin/brokerages/${(row as any).brokerage_id}`)
  return { ok: true }
}

// ─────────────────────────────────────────────────────────────────────────────
// PER-TENANT AUTONOMY HALT (cert blocker #3) — the staff lever between the platform god switch and
// the tenant's own broker-set posture. Stored as a brokerage-scoped feature_access_overrides
// 'disable' on the 'autonomy' feature key — the one brokerage-anchored kill the tenant cannot
// silently clear (no tenant-side write path exists to that table; managed_agents.config and the
// brokerages row are tenant-writable). Enforced by resolveManagerAutonomy at the exact same hook
// point as the global halt: autonomous manager sends are held; human-approved sends unaffected.

/** Resolve the acting platform-staff email for the audit ledger. */
async function staffEmail(svc: ReturnType<typeof createServiceClient>, userId: string): Promise<string> {
  const { data } = await svc.from("users").select("email").eq("id", userId).maybeSingle()
  return (data as any)?.email ?? "platform-staff"
}

export interface TenantAutonomyState { halted: boolean; reason: string | null; haltedAt: string | null }

export async function getTenantAutonomyStateAction(brokerageId: string, grantId: string): Promise<{ ok: true; data: TenantAutonomyState } | { ok: false; error: string }> {
  const gate = await requirePlatformCapability("tenants")
  if (!gate.ok) return { ok: false, error: gate.error ?? "Forbidden" }
  if (!brokerageId) return { ok: false, error: "Brokerage required" }
  const access = await requireTenantSupportGrant(gate, { brokerageId, grantId, door: "autonomy.read" })
  if (!access.ok) return { ok: false, error: access.error }
  __clearAutonomyCache() // staff console reads must be live, never the 20s gate cache
  const halt = await loadTenantAutonomyHalt(brokerageId, createServiceClient())
  return { ok: true, data: { halted: halt.halted, reason: halt.reason, haltedAt: halt.haltedAt } }
}

/** Halt (or resume) ALL autonomous AI manager sends for ONE tenant. Reason required — it is
 *  audited AND shown to the tenant on their Command Center banner.
 *
 *  TOMBSTONE (§1.3, lane N3a 2026-09-01): app/api/admin/seed-feature-flags/route.ts
 *  DELETED. Its platform-staff gate was correct, but its upsert ran on the
 *  CALLER'S RLS client against the global feature_flags catalogue, so the write
 *  was refused live and masked as a generic 500 — and nothing in the tree (no
 *  UI, no script) ever addressed the route. SURVIVORS: the idempotent catalogue
 *  seed scripts/seed-all-missing-feature-flags.sql (every one of the route's 16
 *  feature_keys is already in it, verified by key diff), and the FK-safe
 *  gate-then-service-client flag insert in THIS function below (the
 *  feature_flags ensure-row before the override insert). */
export async function setTenantAutonomyHaltAction(params: {
  brokerageId: string
  halt: boolean
  reason: string
  grantId: string
}): Promise<{ ok: boolean; error?: string }> {
  const gate = await requirePlatformCapability("tenants", { requireWrite: true })
  if (!gate.ok || !gate.userId) return { ok: false, error: gate.error ?? "Forbidden" }
  if (!params.brokerageId) return { ok: false, error: "Brokerage required" }
  const access = await requireTenantSupportGrant(gate, { brokerageId: params.brokerageId, grantId: params.grantId, door: "autonomy.halt", write: true })
  if (!access.ok) return { ok: false, error: access.error }
  const reason = params.reason?.trim()
  if (!reason) return { ok: false, error: "A reason is required (audited + shown to the tenant)" }
  const svc = createServiceClient()

  // Replace any existing BROKERAGE-scoped 'autonomy' override (never touches user/team scope).
  const { error: delErr } = await svc.from("feature_access_overrides").delete()
    .eq("brokerage_id", params.brokerageId).eq("feature_key", TENANT_AUTONOMY_FEATURE_KEY)
    .is("user_id", null).is("team_id", null)
  if (delErr) return { ok: false, error: delErr.message }

  if (params.halt) {
    // Ensure the 'autonomy' feature key exists in feature_flags (FK-safe + shows honestly in the
    // feature matrix). It is enabled for every tier by default — only the override kills it.
    const { data: flag } = await svc.from("feature_flags").select("feature_key").eq("feature_key", TENANT_AUTONOMY_FEATURE_KEY).maybeSingle()
    if (!flag) {
      const { error: flagSeedErr } = await svc.from("feature_flags").insert({
        feature_key: TENANT_AUTONOMY_FEATURE_KEY,
        display_name: "Autonomous AI managers",
        description: "Unattended AI manager sends (the autonomous dispatch path). Disabling this for a tenant halts their autonomy; approved/human sends are unaffected.",
        category: "governance",
        enabled: true, superadmin_only: false,
        solo_agent_access: true, team_access: true, brokerage_access: true, multi_location_access: true,
      })
      if (flagSeedErr) console.error(`[tenant-entitlements] autonomy feature flag NOT seeded: ${flagSeedErr.message}`)
    }
    const { error } = await svc.from("feature_access_overrides").insert({
      brokerage_id: params.brokerageId, feature_key: TENANT_AUTONOMY_FEATURE_KEY, override_type: "disable",
      disabled_reason: reason, created_by: gate.userId, notes: reason,
    })
    if (error) return { ok: false, error: error.message }
  }

  // In-process caches drop now; other instances converge within the gate's 20s TTL.
  __clearAutonomyCache()

  await audit(gate.userId, await staffEmail(svc, gate.userId), params.halt ? "tenant.autonomy_halted" : "tenant.autonomy_resumed", params.brokerageId, { reason })
  revalidatePath(`/dashboard/superadmin/brokerages/${params.brokerageId}`)
  revalidatePath("/dashboard/admin/command-center")
  return { ok: true }
}

// ─────────────────────────────────────────────────────────────────────────────
// PER-TENANT SEAT OVERRIDE (cert blocker #4) — staff-set integer on
// brokerages.billing_metadata.seat_override (null = tier default). Read by the SAME keep-one
// resolution (effectiveSeatLimit) the invite gates and the seat meter use: override wins when set.

/** Set (integer ≥ 0) or clear (null) the per-tenant seat override. Audited with old/new. */
export async function setTenantSeatOverrideAction(params: {
  brokerageId: string
  seatOverride: number | null
  reason: string
  grantId: string
}): Promise<{ ok: boolean; error?: string }> {
  const gate = await requirePlatformCapability("tenants", { requireWrite: true })
  if (!gate.ok || !gate.userId) return { ok: false, error: gate.error ?? "Forbidden" }
  if (!params.brokerageId) return { ok: false, error: "Brokerage required" }
  const access = await requireTenantSupportGrant(gate, { brokerageId: params.brokerageId, grantId: params.grantId, door: "entitlements.seat_override", write: true })
  if (!access.ok) return { ok: false, error: access.error }
  if (params.seatOverride !== null && (!Number.isInteger(params.seatOverride) || params.seatOverride < 0)) {
    return { ok: false, error: "Seat override must be a whole number ≥ 0, or null to restore the tier default" }
  }
  const reason = params.reason?.trim()
  if (!reason) return { ok: false, error: "A reason is required (audited)" }
  const svc = createServiceClient()

  const { data: brk, error: brkErr } = await svc.from("brokerages").select("plan_tier, billing_metadata").eq("id", params.brokerageId).maybeSingle()
  if (brkErr) return { ok: false, error: brkErr.message }
  if (!brk) return { ok: false, error: "Brokerage not found" }

  const bm = (brk as any).billing_metadata
  const old = parseSeatOverride(bm)
  const next: Record<string, unknown> = { ...(bm && typeof bm === "object" ? bm : {}) }
  if (params.seatOverride === null) delete next.seat_override
  else next.seat_override = params.seatOverride

  const { error } = await svc.from("brokerages").update({ billing_metadata: next, updated_at: new Date().toISOString() }).eq("id", params.brokerageId)
  if (error) return { ok: false, error: error.message }

  await audit(gate.userId, await staffEmail(svc, gate.userId), "tenant.seat_override_set", params.brokerageId, {
    // The tier default written into the ledger is the CATALOGUE number, so an
    // audit row records what the plan actually allowed at the time, not a literal.
    old, new: params.seatOverride,
    tier_default: seatLimitForTier((brk as any).plan_tier, (await resolveCatalogSeatLimits(svc)).limits),
    reason,
  })
  revalidatePath(`/dashboard/superadmin/brokerages/${params.brokerageId}`)
  revalidatePath("/dashboard/admin/users")
  return { ok: true }
}
