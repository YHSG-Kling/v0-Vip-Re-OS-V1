/**
 * Resolve staff learning context — scoped to internal-brokerage staff roles:
 *   - TC (transaction coordinator)
 *   - compliance_officer
 *   - team_lead
 *
 * NOT for:
 *   - lender (external partner)
 *   - vendor (external partner)
 *   - title agent (handled via vendor model)
 *   - ISA (AI, not a person)
 *
 * The router picks modules tagged with the matching audience_role + the
 * staff member's tenure bucket. Role-specific gaps drive priority:
 *
 *   TC                  → workload spikes (>15 active txns) / closing-prep gaps
 *   compliance_officer  → unresolved compliance_events / tenant safety findings
 *   team_lead           → team-wide brokerage-intelligence pattern gaps
 */

import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"

export type StaffRole = "TC" | "compliance_officer" | "team_lead"

export interface StaffLearningContext {
  userId:              string
  brokerageId:         string
  role:                StaffRole
  /** Tenure bucket: 'new' (<90d) | 'growing' (90–365d) | 'tenured' (>1y) */
  tenureBucket:        "new" | "growing" | "tenured"
  completedModuleIds:  string[]
  /** Role-specific gap tags surfaced to the router. */
  gapTags:             string[]
}

const STAFF_ROLES: ReadonlySet<string> = new Set(["TC", "compliance_officer", "team_lead"])

export async function resolveStaffLearningContext(
  supabase: SupabaseClient,
  userId:   string,
): Promise<StaffLearningContext | null> {
  const { data: profile } = await supabase
    .from("users")
    .select("brokerage_id, user_type, created_at")
    .eq("id", userId)
    .maybeSingle()
  if (!profile?.brokerage_id) return null
  if (!STAFF_ROLES.has(profile.user_type as string)) return null   // not a staff role

  const role = profile.user_type as StaffRole
  const brokerageId = profile.brokerage_id as string

  // Tenure bucket
  let tenureBucket: StaffLearningContext["tenureBucket"] = "growing"
  if (profile.created_at) {
    const days = Math.floor((Date.now() - new Date(profile.created_at as string).getTime()) / 86_400_000)
    if (days < 90)        tenureBucket = "new"
    else if (days <= 365) tenureBucket = "growing"
    else                  tenureBucket = "tenured"
  }

  // Completed modules
  const { data: completedRows } = await supabase
    .from("learning_assignments")
    .select("module_id")
    .eq("staff_user_id", userId)
    .eq("status", "completed")
  const completedModuleIds = (completedRows ?? []).map((r: Record<string, unknown>) => (r as { module_id: string }).module_id)

  // Role-specific gap detection
  const gapTags: string[] = []

  if (role === "TC") {
    // Workload spike — count active transactions where this TC is the
    // primary coordinator (transaction_coordinators table or
    // transaction_participants role='tc').
    // transaction_coordinators is a roster (no transaction_id/coordinator_user_id);
    // the TC↔transaction link is the transaction_assignments junction.
    // This person's ACTIVE coordinator rows come from the ONE coordinator crossing
    // (lib/auth/agent-work-oversight.ts) — tenant-pinned, error read. A crossing or a
    // count that cannot be read raises no workload gap and says so; it is not "zero deals".
    const { resolveCoordinatorRecordIdsForUser } = await import("@/lib/auth/agent-work-oversight")
    const mine = await resolveCoordinatorRecordIdsForUser(supabase, brokerageId, userId)
    if (!mine.ok) console.error(`[staff-learning-context] coordinator rows unreadable for user ${userId}: ${mine.error}`)
    let activeTcDeals = 0
    if (mine.ok && mine.coordinatorIds.length > 0) {
      const { count, error: countError } = await supabase
        .from("transaction_assignments")
        .select("transaction_id", { count: "exact", head: true })
        .eq("brokerage_id", brokerageId)
        .in("coordinator_id", mine.coordinatorIds)
      if (countError) console.error(`[staff-learning-context] coordinator workload unreadable for user ${userId}: ${countError.message}`)
      activeTcDeals = count ?? 0
    }
    if (activeTcDeals >= 15) gapTags.push("tc_workload_spike")

    // Open closing-prep checklist items (closing_checklist_items has no owner
    // column — open items at brokerage scope are the TC backlog signal).
    const { count: openChecklist } = await supabase
      .from("closing_checklist_items")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId)
      .eq("completed", false)
    if ((openChecklist ?? 0) >= 10) gapTags.push("tc_closing_backlog")
  }

  if (role === "compliance_officer") {
    // Unresolved compliance events in last 30 days
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
    // compliance_events has no status column — it's a gate log; a blocked event
    // (allowed=false) is the "unresolved/needs-attention" signal.
    const { count: unresolvedComp } = await supabase
      .from("compliance_events")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId)
      .gte("created_at", since)
      .eq("allowed", false)
    if ((unresolvedComp ?? 0) >= 1) gapTags.push("unresolved_compliance_events")

    // TOMBSTONE (wave 159, lane 159A4, §7.2 — CROSS-TENANT READ). An unfiltered count of OPEN tenant_safety_findings stood
    // here and pushed "open_tenant_safety_findings". That table has NO tenant column: it is the PLATFORM's tenant-isolation
    // scan (lib/kernel/tenant-guard.ts writes it — rows or tables missing a brokerage_id, across every tenant), so a tenant's
    // compliance officer was being routed by — and could infer — the state of the whole platform. Owner ruling (recorded at
    // lib/kernel/manager-registry.ts cross_tenant_read_boundary): "only platform staff and admin should read cross tenant".
    // There is no tenant-scoped form of the signal to keep. Survivor for the platform's view of the same rows:
    // lib/platform/os-sentinel.ts (the staff-gated tenant_isolation tile). The tag stays in the authoring vocabulary
    // (app/dashboard/admin/learning-modules/learning-modules-client.tsx) for a platform-routed module; no tenant seat earns it.
  }

  if (role === "team_lead") {
    // Brokerage intelligence insights with adoption pattern: any open
    // critical-severity unadopted pattern is a team_lead learning moment.
    const { count: openCritical } = await supabase
      .from("brokerage_intelligence_insights")
      .select("id", { count: "exact", head: true })
      .eq("status", "open")
      .eq("brokerage_id", brokerageId)
      .eq("severity", "critical")
    if ((openCritical ?? 0) >= 1) gapTags.push("team_pattern_adoption_pending")
  }

  // Onboarding-tenure default — newer staff always get role-specific
  // "getting started" modules whether or not they have specific gaps.
  if (tenureBucket === "new") gapTags.push("staff_onboarding")

  return {
    userId,
    brokerageId,
    role,
    tenureBucket,
    completedModuleIds,
    gapTags: Array.from(new Set(gapTags)),
  }
}
