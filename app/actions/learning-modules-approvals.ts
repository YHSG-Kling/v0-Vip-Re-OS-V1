"use server"

/**
 * Admin approval surface for AI-generated learning_modules.
 *
 * Post-migration 1049, generateAIEducation writes status='pending_review'.
 * These actions let an admin (broker / broker_admin / admin / superadmin /
 * team_lead) approve → published OR reject with a reason.
 *
 * Audit trail: approved_by / approved_at OR rejected_by / rejected_at +
 * rejection_reason populated on the row.
 */

import { revalidatePath } from "next/cache"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { regulatedReasons, reviewRefusal } from "@/lib/knowledge/article-publication"
import { resolveAgentWorkListScope, agentWorkInListScope, type AgentWorkListScope } from "@/lib/auth/agent-work-oversight"

// WAVE 159 (lane 159A4, reach audit — 4 rows; Q33 "training configuration tenant-level for the authorized admin, team-specific
// where delegated"): the roster gate is a list of user types, not a reach. A team lead approved another team's module by id,
// and approved a team-less module — publishing curriculum to the whole tenant. A module with a team is decided by a seat whose
// reach covers that team (its lead; the broker of the team's office; the tenant owner); a team-less module is the tenant's
// curriculum, decided only by a tenant-wide seat that may write. The ONE list scope (lib/auth/agent-work-oversight.ts).
type ModuleReach = { scope: AgentWorkListScope; office: Map<string, string | null> }
async function moduleReach(svc: ReturnType<typeof createServiceClient>, auth: { userId: string; brokerageId: string; userType: string }): Promise<{ ok: true; reach: ModuleReach } | { ok: false; error: string }> {
  const ls = await resolveAgentWorkListScope(svc, auth)
  if (!ls.ok) return { ok: false, error: ls.error }
  const { data, error } = await svc.from("teams").select("id, location_id").eq("brokerage_id", auth.brokerageId)
  if (error) return { ok: false, error: "Your brokerage's teams could not be read — this is held until they can." }
  return { ok: true, reach: { scope: ls.scope, office: new Map(((data ?? []) as Array<{ id: string; location_id: string | null }>).map((t) => [t.id, t.location_id ?? null])) } }
}
function moduleInReach(r: ModuleReach, teamId: string | null, mode: "read" | "decide"): boolean {
  if (mode === "decide" && !r.scope.canWrite) return false
  if (r.scope.kind === "tenant") return true
  if (!teamId) return mode === "read"
  return agentWorkInListScope(r.scope, { teamId, locationId: r.office.get(teamId) ?? null })
}

async function requireAdmin(): Promise<
  | { ok: true; userId: string; brokerageId: string; userType: string }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthorized" }

  const { data: row } = await supabase
    .from("users")
    .select("brokerage_id, user_type")
    .eq("id", user.id)
    .maybeSingle()
  if (!row?.brokerage_id) return { ok: false, error: "Brokerage not configured" }
  const userType = row.user_type as string
  if (!isAdminOrBroker({ user_type: userType })) return { ok: false, error: "Forbidden" }
  return { ok: true, userId: user.id, brokerageId: row.brokerage_id as string, userType }
}

export interface PendingModuleRow {
  id:                string
  title:             string
  summary:           string | null
  body:              string | null
  channels:          string[]
  is_ai_generated:   boolean
  audience_roles:    string[]
  audience_personas: string[]
  stage_tags:        string[]
  milestone_key:     string | null
  created_at:        string
}

export async function listPendingApprovalModulesAction(): Promise<
  | { ok: true; rows: PendingModuleRow[] }
  | { ok: false; error: string }
> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth

  const svc = createServiceClient()
  const mr = await moduleReach(svc, auth)
  if (!mr.ok) return mr
  const { data, error } = await svc
    .from("learning_modules")
    .select("id, title, summary, body, channels, is_ai_generated, audience_roles, audience_personas, stage_tags, milestone_key, created_at, team_id")
    .eq("brokerage_id", auth.brokerageId)
    .eq("status", "pending_review")
    .order("created_at", { ascending: false })
    .limit(100)
  if (error) return { ok: false, error: error.message }

  // The queue holds only what this seat may decide.
  const rows = ((data ?? []) as Array<Record<string, unknown>>).filter((r) => moduleInReach(mr.reach, (r.team_id as string | null) ?? null, "decide")).map(r => ({
    id:                r.id as string,
    title:             r.title as string,
    summary:           (r.summary as string | null) ?? null,
    body:              (r.body as string | null) ?? null,
    channels:          (r.channels as string[] | null) ?? [],
    is_ai_generated:   !!r.is_ai_generated,
    audience_roles:    (r.audience_roles as string[] | null) ?? [],
    audience_personas: (r.audience_personas as string[] | null) ?? [],
    stage_tags:        (r.stage_tags as string[] | null) ?? [],
    milestone_key:     (r.milestone_key as string | null) ?? null,
    created_at:        r.created_at as string,
  }))
  return { ok: true, rows }
}

export interface RecentDecisionRow {
  id:                string
  title:             string
  status:            string
  approved_by:       string | null
  approved_at:       string | null
  rejected_by:       string | null
  rejected_at:       string | null
  rejection_reason:  string | null
  decided_by_name:   string | null
}

/**
 * Approve/reject provenance for recently-decided modules. approved_by /
 * approved_at / rejected_by / rejected_at / rejection_reason are stamped by
 * approveLearningModuleAction / rejectLearningModuleAction above and, before
 * this reader, went nowhere — the approvals page's own copy claims "the
 * kernel records who decided and when" with no surface that ever showed it.
 */
export async function listRecentModuleDecisionsAction(): Promise<
  | { ok: true; rows: RecentDecisionRow[] }
  | { ok: false; error: string }
> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth

  const svc = createServiceClient()
  const mr = await moduleReach(svc, auth)
  if (!mr.ok) return mr
  const { data: decided, error } = await svc
    .from("learning_modules")
    .select("id, title, status, approved_by, approved_at, rejected_by, rejected_at, rejection_reason, team_id")
    .eq("brokerage_id", auth.brokerageId)
    .in("status", ["published", "rejected"])
    .or("approved_at.not.is.null,rejected_at.not.is.null")
    .order("updated_at", { ascending: false })
    .limit(20)
  if (error) return { ok: false, error: error.message }
  const data = (decided ?? []).filter((r) => moduleInReach(mr.reach, ((r as { team_id?: string | null }).team_id) ?? null, "read"))

  const deciderIds = [...new Set(
    (data ?? []).map(r => (r.approved_by ?? r.rejected_by) as string | null).filter((v): v is string => !!v),
  )]
  const names = new Map<string, string>()
  if (deciderIds.length > 0) {
    const { data: users } = await svc.from("users").select("id, first_name, last_name").in("id", deciderIds)
    for (const u of users ?? []) {
      names.set(u.id as string, [u.first_name, u.last_name].filter(Boolean).join(" ") || "—")
    }
  }

  const rows: RecentDecisionRow[] = (data ?? []).map(r => {
    const deciderId = (r.approved_by ?? r.rejected_by) as string | null
    return {
      id:               r.id as string,
      title:            r.title as string,
      status:           r.status as string,
      approved_by:      (r.approved_by as string | null) ?? null,
      approved_at:      (r.approved_at as string | null) ?? null,
      rejected_by:      (r.rejected_by as string | null) ?? null,
      rejected_at:      (r.rejected_at as string | null) ?? null,
      rejection_reason: (r.rejection_reason as string | null) ?? null,
      decided_by_name:  deciderId ? (names.get(deciderId) ?? null) : null,
    }
  })
  return { ok: true, rows }
}

export async function approveLearningModuleAction(
  moduleId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { ok: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const auth = await requireAdmin()
  if (!auth.ok) return auth

  const svc = createServiceClient()
  // WAVE 159 round QZ (lane QE): the read's error is READ — a refused read answered "Module not found".
  const { data: m, error: readErr } = await svc
    .from("learning_modules")
    .select("brokerage_id, status, required, quiz_questions, team_id, authored_by, title, summary, body, gap_tags")
    .eq("id", moduleId)
    .maybeSingle()
  if (readErr) return { ok: false, error: "The module could not be read, so nothing was decided. Try again shortly." }
  if (!m) return { ok: false, error: "Module not found" }
  if (m.brokerage_id !== auth.brokerageId) return { ok: false, error: "Forbidden" }
  const mr = await moduleReach(svc, auth)
  if (!mr.ok) return mr
  if (!moduleInReach(mr.reach, (m as { team_id?: string | null }).team_id ?? null, "decide")) {
    return { ok: false, error: (m as { team_id?: string | null }).team_id ? "This module belongs to a team outside your oversight" : "Only the tenant owner can publish a brokerage-wide module" }
  }
  if (m.status !== "pending_review") {
    return { ok: false, error: `Cannot approve from status '${m.status}'` }
  }
  // WAVE 159 (Y4, addendum §2E): regulated text (fair housing, commission, disclosures, rates, legal/tax) is decided by a
  // tenant-wide reviewer who is NOT its author — a team lead alone cannot clear it, and nobody approves their own.
  {
    const x = m as { authored_by?: string | null; title?: string | null; summary?: string | null; body?: string | null }
    const refusal = reviewRefusal({ regulated: regulatedReasons(`${x.title ?? ""}\n${x.summary ?? ""}\n${x.body ?? ""}`).length > 0, authoredBy: x.authored_by ?? null }, auth)
    if (refusal) return { ok: false, error: refusal }
  }
  // WAVE 155 (155C — owner R1): the second publish door applies the same rule as publishLearningModuleAction — a required
  // quiz with no valid question is never published, because it could never be completed.
  const { courseQuizReadiness, COURSE_NOT_COMPLETABLE_MESSAGE } = await import("@/lib/academy/quiz")
  if (courseQuizReadiness((m as { required?: unknown }).required, (m as { quiz_questions?: unknown }).quiz_questions) === "not_completable") {
    return { ok: false, error: COURSE_NOT_COMPLETABLE_MESSAGE }
  }

  // WAVE 155 (155R17): the receipt — requireAdmin's SESSION user and tenant; the approval publishes the module to the tenant.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "academy.learning_module.approve", actor: { type: "user", userId: auth.userId }, subject: { type: "learning_module", id: moduleId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: true } | { ok: false; error: string }> => {
  const now = new Date().toISOString()
  // WAVE 159 round QZ (lane QE): the write is pinned to the SESSION tenant and is a compare-and-set on 'pending_review', and the
  // rows it changed are COUNTED — an UPDATE that matches nothing resolves with no error (CLAUDE.md §3), so a module another
  // reviewer decided a moment ago (or one moved out of review) used to report "approved" while nothing was written.
  const { data: changed, error } = await svc
    .from("learning_modules")
    .update({
      status:       "published",
      approved_by:  auth.userId,
      approved_at:  now,
      published_at: now,
      updated_at:   now,
    })
    .eq("id", moduleId)
    .eq("brokerage_id", auth.brokerageId)
    .eq("status", "pending_review")
    .select("id")
  if (error) return { ok: false, error: error.message }
  if ((changed ?? []).length !== 1) return { ok: false, error: "This module was decided by someone else a moment ago, so nothing changed. Refresh to see where it stands." }

  revalidatePath("/dashboard/admin/learning-modules/approvals")
  return { ok: true }
  })
  // WAVE 159 round QZ (lane QE, QZ19): a course the coaching arbiter authored for a teachable moment is adopted by every moment
  // waiting on it as soon as it is approved — the agent gets the course link, an accepted moment enrolls them, and they are told
  // (lib/kernel/agent-coaching.ts adoptPublishedCoachingCourse). Best-effort: the approval stands either way; a moment not
  // adopted now is adopted at the agent's next visit or the weekly sweep.
  if ("ok" in r && r.ok && ((m as { gap_tags?: string[] | null }).gap_tags ?? []).some((t) => t.startsWith("moment:"))) {
    try {
      const { adoptPublishedCoachingCourse } = await import("@/lib/kernel/agent-coaching")
      const a = await adoptPublishedCoachingCourse(svc, { brokerageId: auth.brokerageId, moduleId })
      if (a.error) console.error(`[learning-modules-approvals] approved course not yet adopted by its coaching moments: ${a.error}`)
    } catch (e) { console.error("[learning-modules-approvals] coaching adoption failed:", e instanceof Error ? e.message : e) }
  }
  return "ok" in r ? r : { ok: false, error: r.error ?? "Not run" }
}

export async function rejectLearningModuleAction(
  moduleId: string,
  reason:   string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth
  if (!reason || reason.trim().length < 5) {
    return { ok: false, error: "Rejection reason is required" }
  }

  const svc = createServiceClient()
  const { data: m, error: readErr } = await svc
    .from("learning_modules")
    .select("brokerage_id, status, team_id")
    .eq("id", moduleId)
    .maybeSingle()
  if (readErr) return { ok: false, error: "The module could not be read, so nothing was decided. Try again shortly." }
  if (!m) return { ok: false, error: "Module not found" }
  if (m.brokerage_id !== auth.brokerageId) return { ok: false, error: "Forbidden" }
  const mr = await moduleReach(svc, auth)
  if (!mr.ok) return mr
  if (!moduleInReach(mr.reach, (m as { team_id?: string | null }).team_id ?? null, "decide")) {
    return { ok: false, error: (m as { team_id?: string | null }).team_id ? "This module belongs to a team outside your oversight" : "Only the tenant owner can decide a brokerage-wide module" }
  }
  if (m.status !== "pending_review") {
    return { ok: false, error: `Cannot reject from status '${m.status}'` }
  }

  // WAVE 155 (155R17): the receipt — requireAdmin's SESSION user and tenant.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "academy.learning_module.reject", actor: { type: "user", userId: auth.userId }, subject: { type: "learning_module", id: moduleId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: true } | { ok: false; error: string }> => {
  const now = new Date().toISOString()
  const { data: changed, error } = await svc
    .from("learning_modules")
    .update({
      status:           "rejected",
      rejected_by:      auth.userId,
      rejected_at:      now,
      rejection_reason: reason.trim(),
      updated_at:       now,
    })
    .eq("id", moduleId)
    .eq("brokerage_id", auth.brokerageId)
    .eq("status", "pending_review")
    .select("id")
  if (error) return { ok: false, error: error.message }
  if ((changed ?? []).length !== 1) return { ok: false, error: "This module was decided by someone else a moment ago, so nothing changed. Refresh to see where it stands." }

  revalidatePath("/dashboard/admin/learning-modules/approvals")
  return { ok: true }
  })
  return "ok" in r ? r : { ok: false, error: r.error ?? "Not run" }
}
