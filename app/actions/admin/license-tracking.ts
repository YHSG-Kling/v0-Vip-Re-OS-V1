"use server"

import { documentOpenHref } from "@/lib/storage/signed-doc-url"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { licenseNeedsManualReview, manualReviewOutcome } from "@/lib/onboarding/license-review"

// All functions in this file are brokerage-admin tooling. Previously every
// one was unauthenticated and trusted caller-supplied brokerageId / agentId.
// Now: session is required, brokerage is resolved from session, and write
// actions require broker / admin / superadmin role.

// TRUE ADMIN GATE (operational: license tooling) — repointed to the ONE tenant
// roster below. 'superadmin'/'super_admin' were dead — tested against
// users.user_type, where 0 live rows store either spelling.
//
// THE isSuperadmin FLAG IS NO LONGER DEAD. It was a 65th hand-rolled re-spelling
// of a platform-staff comparison (["superadmin","super_admin"].includes(user_type)),
// and CLAUDE.md §4 is explicit: platform staff live in `platform_role`, NOT
// user_type='superadmin', which no live row has. The platform's only superadmin is
// (user_type='admin', platform_role='superadmin') — so this flag was FALSE for
// every account that has ever existed, and the four cross-tenant scope widenings
// below (lines 86/224/307/377/471) refused the one account they were written for.
// Merged onto the survivor: lib/platform/platform-staff-roster.ts:187
// ::isPlatformSuperadminIdentity, which reads BOTH identity columns and refuses a
// service account outright.
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { isPlatformSuperadminIdentity } from "@/lib/platform/platform-staff-roster"
import { assertOverseesAgentWork, resolveAgentWorkListScope, agentWorkInListScope, type AgentWorkListScope } from "@/lib/auth/agent-work-oversight"

// WAVE 159 (lane 159A4, reach audit — 6 rows): the roster gate above is a list of user types, not a reach. A team lead (or an
// office-1 broker) received every agent's license number, expiry and E&O certificate, logged CE on another team's agent and
// deleted another team's module. Every door now asks the ONE reach rule (lib/auth/agent-work-oversight.ts) BEFORE its service
// read or write: an agent's record → assertOverseesAgentWork; a list → resolveAgentWorkListScope; a training module →
// its team (a team-less module is the tenant's curriculum: visible to every admitted seat, changed only by a tenant-wide one).
// Platform staff keep their cross-tenant view (isSuperadmin, both identity columns).
type LicenseAuth = { userId: string; brokerageId: string; userType: string; isSuperadmin: boolean }
async function agentInReach(service: ReturnType<typeof createServiceClient>, auth: LicenseAuth, agentId: string | null | undefined, what: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (auth.isSuperadmin) return { ok: true }
  const r = await assertOverseesAgentWork(service, auth, { agentId: agentId ?? null }, what)
  return r.ok ? { ok: true } : { ok: false, error: r.error }
}
async function teamOffices(service: ReturnType<typeof createServiceClient>, brokerageId: string): Promise<{ ok: true; office: Map<string, string | null> } | { ok: false; error: string }> {
  const { data, error } = await service.from("teams").select("id, location_id").eq("brokerage_id", brokerageId)
  if (error) return { ok: false, error: "Your brokerage's teams could not be read — this is held until they can." }
  return { ok: true, office: new Map(((data ?? []) as Array<{ id: string; location_id: string | null }>).map((t) => [t.id, t.location_id ?? null])) }
}
/** A training module in reach: a team module when its team (or the team's office) is in scope; the tenant curriculum (no team)
 *  to READ for every admitted seat, to CHANGE only for a tenant-wide seat that may write. */
function moduleInReach(scope: AgentWorkListScope, office: Map<string, string | null>, teamId: string | null, mode: "read" | "write"): boolean {
  if (mode === "write" && !scope.canWrite) return false
  if (scope.kind === "tenant") return true
  if (!teamId) return mode === "read"
  return agentWorkInListScope(scope, { teamId, locationId: office.get(teamId) ?? null })
}

async function requireAdminInBrokerage(): Promise<
  | { ok: true; userId: string; brokerageId: string; userType: string; isSuperadmin: boolean }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthorized" }
  const { data: u } = await supabase
    .from("users")
    .select("brokerage_id, user_type, platform_role")
    .eq("id", user.id)
    .maybeSingle()
  if (!u?.brokerage_id) return { ok: false, error: "Unauthorized" }
  if (!isAdminOrBroker({ user_type: u.user_type })) return { ok: false, error: "Forbidden" }
  return {
    ok: true,
    userId: user.id,
    brokerageId: u.brokerage_id,
    userType: u.user_type ?? "",
    isSuperadmin: isPlatformSuperadminIdentity(u.user_type, (u as { platform_role?: string | null }).platform_role),
  }
}

/** The latest automated verification attempt — what the reviewer needs to decide. */
export interface LicenseVerificationAttempt {
  /** license_verifications.verification_method (state_registry_scrape | state_portal_manual | document_ai | manual | nipr_api). */
  method: string
  /** passed | failed | inconclusive. */
  result: string
  /** 0-1 extraction confidence when a state-registry scrape ran. */
  confidence: number | null
  /** Human-readable reason/detail from the attempt. */
  detail: string | null
  /** One-click state-portal link so the reviewer can check the registry themselves. */
  portalUrl: string | null
  /** Extracted registry/document evidence (licenseeName, licenseStatus, expirationDate, sourceUrl, …). */
  evidence: Record<string, unknown> | null
  attemptedAt: string | null
}

export interface AgentLicenseStatus {
  userId: string
  fullName: string
  email: string
  licenseId: string | null
  licenseNumber: string | null
  licenseState: string | null
  expiryDate: string | null
  daysUntilExpiry: number | null
  ethicsCompletedAt: string | null
  daysUntilEthicsExpiry: number | null
  ceHoursCompleted: number
  ceHoursRequired: number
  verificationStatus: string | null
  /** Stamped by reviewLicenseManually() below when a human clears the license. */
  verifiedAt: string | null
  eoCertificateUrl: string | null
  eoCoverageAmount: number | null
  /** true when auto-verification couldn't clear the license (pending/failed) → needs a human decision. */
  needsManualReview: boolean
  /** Latest automated attempt (method, evidence, confidence, portal link) — null when never attempted. */
  lastVerification: LicenseVerificationAttempt | null
}

export async function getBrokerageAgentLicenseStatuses(
  _brokerageId?: string  // ignored — derived from session (superadmins can pass any)
): Promise<{ agents: AgentLicenseStatus[]; error?: string }> {
  const auth = await requireAdminInBrokerage()
  if (!auth.ok) return { agents: [], error: auth.error }

  const service = createServiceClient()

  const brokerageId = auth.isSuperadmin && _brokerageId ? _brokerageId : auth.brokerageId

  // The agents this seat oversees (platform staff: the tenant they asked for). A refused scope read refuses the list.
  let inScopeUserIds: string[] | null = null
  if (!auth.isSuperadmin) {
    const ls = await resolveAgentWorkListScope(service, auth)
    if (!ls.ok) return { agents: [], error: ls.error }
    if (ls.scope.kind !== "tenant") inScopeUserIds = ls.scope.kind === "none" || ls.scope.kind === "lead_desk" ? [] : ls.scope.userIds
  }
  if (inScopeUserIds && inScopeUserIds.length === 0) return { agents: [] }

  let agentsQuery = service
    .from("users")
    .select(`
      id,
      first_name,
      last_name,
      email,
      agents (
        id,
        license_expiry,
        ethics_completed_at,
        ethics_due_date,
        ce_hours_required,
        ce_hours_completed,
        ce_cycle_end_date,
        agent_licenses (
          id,
          license_number,
          license_state,
          expiration_date,
          verification_status,
          verified_at,
          eo_certificate_url,
          eo_coverage_amount
        )
      )
    `)
    .eq("brokerage_id", brokerageId)
    .eq("user_type", "agent")
  if (inScopeUserIds) agentsQuery = agentsQuery.in("id", inScopeUserIds)
  const { data: agents, error } = await agentsQuery.order("last_name")

  if (error) return { agents: [], error: error.message }

  // Latest automated verification attempt per license — gives the reviewer the
  // attempted method, extracted evidence, confidence, and the one-click state-
  // portal link the License Verifier recorded.
  const licenseIds: string[] = []
  for (const a of agents ?? []) {
    const agentRow = Array.isArray((a as any).agents) ? (a as any).agents[0] : (a as any).agents
    const license = Array.isArray(agentRow?.agent_licenses) ? agentRow.agent_licenses[0] : agentRow?.agent_licenses
    if (license?.id) licenseIds.push(license.id)
  }
  const latestAttemptByLicense = new Map<string, LicenseVerificationAttempt>()
  if (licenseIds.length > 0) {
    const { data: verifications, error: vError } = await service
      .from("license_verifications")
      .select("license_id, verification_method, verification_result, confidence_score, failure_reasons, raw_response, created_at")
      .in("license_id", licenseIds)
      .order("created_at", { ascending: false })
    if (vError) {
      console.error("[license-tracking] license_verifications fetch failed:", vError.message)
    } else {
      for (const v of verifications ?? []) {
        if (!v.license_id || latestAttemptByLicense.has(v.license_id)) continue
        const raw = (v.raw_response ?? {}) as Record<string, any>
        latestAttemptByLicense.set(v.license_id, {
          method: v.verification_method ?? "unknown",
          result: v.verification_result ?? "unknown",
          confidence: v.confidence_score !== null && v.confidence_score !== undefined ? Number(v.confidence_score) : null,
          detail: typeof raw.detail === "string" ? raw.detail : (v.failure_reasons?.[0] ?? null),
          portalUrl: typeof raw.portal_url === "string" ? raw.portal_url : null,
          evidence: raw.evidence && typeof raw.evidence === "object" ? raw.evidence : null,
          attemptedAt: v.created_at ?? null,
        })
      }
    }
  }

  const now = Date.now()

  const statuses: AgentLicenseStatus[] = (agents ?? []).map((a: any) => {
    const agentRow = Array.isArray(a.agents) ? a.agents[0] : a.agents
    // license_expiry + agent_licenses live on the AGENT (agent_licenses FK is agent_id), not users.
    const license = Array.isArray(agentRow?.agent_licenses) ? agentRow.agent_licenses[0] : agentRow?.agent_licenses

    // `agent_licenses.expiry_date` DOES NOT EXIST — the live column is
    // `expiration_date` (it is what app/actions/onboarding/license.ts writes on
    // intake). Naming the wrong column made PostgREST reject this ENTIRE users
    // query, so the admin license-tracking view rendered zero agents — not zero
    // licenses, zero AGENTS — with `error` set but the screen showing a blank
    // roster. Renamed rather than aliased: this is the only reader of the raw
    // column, and it lives here, while every consumer outside this file reads
    // the camelCase `expiryDate` below, which is unchanged.
    const expiryRaw = license?.expiration_date ?? agentRow?.license_expiry ?? null
    const daysUntilExpiry = expiryRaw
      ? Math.ceil((new Date(expiryRaw).getTime() - now) / 86_400_000)
      : null

    const ethicsDue = agentRow?.ethics_due_date ?? null
    const daysUntilEthicsExpiry = ethicsDue
      ? Math.ceil((new Date(ethicsDue).getTime() - now) / 86_400_000)
      : null

    const verificationStatus = license?.verification_status ?? null
    return {
      userId: a.id,
      fullName: `${a.first_name ?? ""} ${a.last_name ?? ""}`.trim() || a.email || "Unknown Agent",
      email: a.email ?? "",
      licenseId: license?.id ?? null,
      licenseNumber: license?.license_number ?? null,
      licenseState: license?.license_state ?? null,
      expiryDate: expiryRaw,
      daysUntilExpiry,
      ethicsCompletedAt: agentRow?.ethics_completed_at ?? null,
      daysUntilEthicsExpiry,
      ceHoursCompleted: Number(agentRow?.ce_hours_completed ?? 0),
      ceHoursRequired: Number(agentRow?.ce_hours_required ?? 0),
      verificationStatus,
      verifiedAt: license?.verified_at ?? null,
      eoCertificateUrl: documentOpenHref(license?.eo_certificate_url),
      eoCoverageAmount: license?.eo_coverage_amount !== null && license?.eo_coverage_amount !== undefined
        ? Number(license.eo_coverage_amount) : null,
      needsManualReview: licenseNeedsManualReview(verificationStatus, !!license?.license_number),
      lastVerification: license?.id ? latestAttemptByLicense.get(license.id) ?? null : null,
    }
  })

  return { agents: statuses }
}

// ─── Manual license review (resolves the License Verifier's escalation) ───────

/**
 * A compliance officer / admin clears a license the auto-verifier couldn't (NIPR pending + AI
 * inconclusive / no document). Sets the canonical verification_status, logs a manual
 * license_verifications row for the audit trail, and tells the agent the outcome. This is the
 * human end of the manager hand-off the License Verifier starts on failure.
 */
export async function reviewLicenseManually(input: {
  licenseId: string
  decision: "approve" | "reject"
  notes?: string
}): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAdminInBrokerage()
  if (!auth.ok) return { success: false, error: auth.error }

  const service = createServiceClient()
  const { data: lic } = await service
    .from("agent_licenses")
    .select("id, agent_id, brokerage_id, license_number, license_state")
    .eq("id", input.licenseId)
    .maybeSingle()
  if (!lic) return { success: false, error: "License not found" }
  if (!auth.isSuperadmin && lic.brokerage_id !== auth.brokerageId) {
    return { success: false, error: "Forbidden" }
  }
  const licReach = await agentInReach(service, auth, lic.agent_id, "license")
  if (!licReach.ok) return { success: false, error: licReach.error }

  const outcome = manualReviewOutcome(input.decision)
  const passed = outcome.verified
  const now = new Date().toISOString()

  // THE DECISION. A refused write used to fall through to the audit row and the
  // agent's "License verified" notice while the license kept its old status.
  const { error: decisionErr } = await service
    .from("agent_licenses")
    .update({
      verification_status: outcome.verificationStatus,
      verified_at: passed ? now : null,
      updated_at: now,
    })
    .eq("id", lic.id)
  if (decisionErr) return { success: false, error: `Could not record the review decision: ${decisionErr.message}` }

  // Audit row — manual method, captures the reviewer + their notes.
  await sentinelWrite(service, service.from("license_verifications").insert({
    brokerage_id: lic.brokerage_id,
    license_id: lic.id,
    verification_method: "manual",
    verification_result: outcome.verificationResult,
    failure_reasons: passed ? null : [input.notes?.trim() || "Rejected on manual review"],
    raw_response: { detail: input.notes?.trim() || `Manually ${input.decision}d`, reviewer_user_id: auth.userId },
  }), { table: "license_verifications", flow: "license_manual_review_audit", brokerageId: lic.brokerage_id, reason: "audit row of a manual review whose decision is written (and checked) on agent_licenses above" })

  // Tell the agent the outcome.
  const { data: agentRow } = await service.from("agents").select("user_id").eq("id", lic.agent_id).maybeSingle()
  if (agentRow?.user_id) {
    await sentinelWrite(service, service.from("notifications").insert({
      user_id: agentRow.user_id,
      brokerage_id: lic.brokerage_id,
      type: passed ? "license_verified" : "license_rejected",
      title: passed ? "License verified" : "License review — action needed",
      body: passed
        ? `Your ${lic.license_state ?? ""} license (#${lic.license_number ?? ""}) was verified by your brokerage.`
        : `Your ${lic.license_state ?? ""} license review needs attention${input.notes?.trim() ? `: ${input.notes.trim()}` : ". Please contact your admin."}`,
      entity_type: "agent_license",
      entity_id: lic.id,
      // notifications.priority CHECK: critical | high | low | medium (wave 152, 152K — row 45 census): "normal" refused
      // the whole insert, so a verified license never rang the agent's bell.
      priority: passed ? "medium" : "high",
      channel: "in_app",
    }), { table: "notifications", flow: "license_tracking_notify", brokerageId: lic.brokerage_id, reason: "in-app notification — a lost row is a missed bell, never the business write it follows" })
  }

  return { success: true }
}

// ─── CE log entries ──────────────────────────────────────────────────────────

export interface CECompletionInput {
  agentId: string
  courseName: string
  provider?: string
  category: "ethics" | "core" | "elective" | "fair_housing" | "other"
  hours: number
  completedOn: string  // YYYY-MM-DD
  certificateUrl?: string
  notes?: string
}

/**
 * Log a CE completion + auto-update agents row totals (and ethics_completed_at
 * when category=ethics).
 */
export async function logCeCompletion(input: CECompletionInput): Promise<{
  success: boolean
  completionId?: string
  error?: string
}> {
  const auth = await requireAdminInBrokerage()
  if (!auth.ok) return { success: false, error: auth.error }

  const service = createServiceClient()

  // Verify the agent belongs to caller's brokerage
  const { data: agent } = await service
    .from("agents")
    .select("id, brokerage_id, ce_hours_completed")
    .eq("id", input.agentId)
    .maybeSingle()

  if (!agent) return { success: false, error: "Agent not found" }
  if (!auth.isSuperadmin && agent.brokerage_id !== auth.brokerageId) {
    return { success: false, error: "Forbidden" }
  }
  const ceReach = await agentInReach(service, auth, input.agentId, "agent's CE record")
  if (!ceReach.ok) return { success: false, error: ceReach.error }

  const { data: completion, error } = await service
    .from("agent_ce_completions")
    .insert({
      agent_id: input.agentId,
      brokerage_id: agent.brokerage_id,
      course_name: input.courseName,
      provider: input.provider ?? null,
      category: input.category,
      hours: input.hours,
      completed_on: input.completedOn,
      certificate_url: input.certificateUrl ?? null,
      notes: input.notes ?? null,
    })
    .select("id")
    .single()

  if (error || !completion) return { success: false, error: error?.message ?? "Insert failed" }

  // Update the agent's running totals (idempotent — recompute from log)
  const { data: completions } = await service
    .from("agent_ce_completions")
    .select("hours, category, completed_on")
    .eq("agent_id", input.agentId)

  const totalHours = (completions ?? []).reduce((s, c: any) => s + Number(c.hours ?? 0), 0)
  const latestEthics = (completions ?? [])
    .filter((c: any) => c.category === "ethics")
    .map((c: any) => c.completed_on)
    .sort()
    .pop()

  const updates: Record<string, any> = { ce_hours_completed: totalHours }
  if (input.category === "ethics" && latestEthics) {
    updates.ethics_completed_at = new Date(latestEthics).toISOString()
    // NAR ethics: every 3 years
    const due = new Date(latestEthics)
    due.setFullYear(due.getFullYear() + 3)
    updates.ethics_due_date = due.toISOString().slice(0, 10)
  }

  await sentinelWrite(service, service.from("agents").update(updates).eq("id", input.agentId), { table: "agents", flow: "agent_ce_rollup_cache", reason: "agents.ce/ethics dates are a derived cache of the CE ledger row that already landed; recomputed on the next completion" })

  return { success: true, completionId: completion.id }
}

/**
 * THE ONE READER of the CE ledger, and it used to leave the audit note behind.
 * `logCeCompletion` above writes `notes` — the broker's own record of WHY a credit
 * was entered by hand rather than reported by an accredited provider (a paper
 * certificate, a make-up course, a reciprocity credit). Nothing anywhere selected
 * it, and the log dialog never offered a field to fill it, so the column was
 * written NULL forever and could not have been shown if it had not been. On a
 * license-compliance ledger that is the same defect class as the DSAR audit trail
 * (MAINTENANCE_DOMAINS.dsar_audit_record_has_a_reader): the fact is recorded and
 * unshowable. Selected, returned and rendered now — as is `certificate_url`,
 * which WAS selected but which the row never displayed.
 */
export async function listCeCompletions(agentId: string): Promise<Array<{
  id: string
  courseName: string
  provider: string | null
  category: string
  hours: number
  completedOn: string
  certificateUrl: string | null
  notes: string | null
}>> {
  const auth = await requireAdminInBrokerage()
  if (!auth.ok) return []

  const service = createServiceClient()

  // Verify the agent belongs to caller's brokerage before reading
  const { data: agent } = await service
    .from("agents")
    .select("brokerage_id")
    .eq("id", agentId)
    .maybeSingle()
  if (!agent) return []
  if (!auth.isSuperadmin && agent.brokerage_id !== auth.brokerageId) return []
  if (!(await agentInReach(service, auth, agentId, "agent's CE record")).ok) return []

  const { data } = await service
    .from("agent_ce_completions")
    .select("id, course_name, provider, category, hours, completed_on, certificate_url, notes")
    .eq("agent_id", agentId)
    .order("completed_on", { ascending: false })

  return (data ?? []).map((c: any) => ({
    id: c.id,
    courseName: c.course_name,
    provider: c.provider,
    category: c.category,
    hours: Number(c.hours ?? 0),
    completedOn: c.completed_on,
    certificateUrl: documentOpenHref(c.certificate_url),
    notes: c.notes ?? null,
  }))
}

export interface EducationModule {
  id: string
  title: string
  description: string | null
  target_roles: string[]
  required: boolean
  content_body: string | null
  quiz_questions: Array<{ question: string; choices: string[]; correct: number }> | null
  created_at: string
}

export async function getEducationModules(
  _brokerageId?: string  // ignored — derived from session
): Promise<{ modules: EducationModule[]; error?: string }> {
  const auth = await requireAdminInBrokerage()
  if (!auth.ok) return { modules: [], error: auth.error }

  const service = createServiceClient()

  const ls = await resolveAgentWorkListScope(service, auth)
  if (!ls.ok) return { modules: [], error: ls.error }
  const teams = await teamOffices(service, auth.brokerageId)
  if (!teams.ok) return { modules: [], error: teams.error }

  const { data, error } = await service
    .from("learning_modules")
    .select("id, title, description:summary, target_roles:audience_roles, required, content_body:body, quiz_questions, created_at, team_id")
    .eq("brokerage_id", auth.brokerageId)
    .order("created_at", { ascending: false })

  if (error) return { modules: [], error: error.message }
  const visible = ((data ?? []) as Array<EducationModule & { team_id?: string | null }>)
    .filter((m) => moduleInReach(ls.scope, teams.office, m.team_id ?? null, "read"))
    .map(({ team_id: _team, ...m }) => m)
  return { modules: visible as EducationModule[] }
}

export async function createEducationModule(params: {
  brokerageId?: string  // ignored — derived from session
  title: string
  description: string
  targetRoles: string[]
  required: boolean
  contentBody: string
  quizQuestions: Array<{ question: string; choices: string[]; correct: number }>
}): Promise<{ success: boolean; moduleId?: string; error?: string }> {
  const auth = await requireAdminInBrokerage()
  if (!auth.ok) return { success: false, error: auth.error }

  const service = createServiceClient()
  // WAVE 155 (lane 155R4, G12): ONE agent_action_ledger receipt per module write through ledgerSessionAction
  // (lib/kernel/action-ledger.ts, the one helper) — admin + tenant from requireAdminInBrokerage (the SESSION); counts and flags,
  // never the lesson body or quiz. NO cycle / idempotencyKey: a second create is a second draft.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "education.learning_module.create", actor: { type: "user", userId: auth.userId }, subject: { type: "learning_module" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { surface: "license_tracking", required: params.required, target_roles: params.targetRoles, quiz_questions: params.quizQuestions?.length ?? 0, status: "draft" } }, async () => {

  const { data, error } = await service
    .from("learning_modules")
    .insert({
      brokerage_id: auth.brokerageId,
      title: params.title,
      summary: params.description,
      audience_roles: params.targetRoles,
      required: params.required,
      body: params.contentBody,
      quiz_questions: params.quizQuestions,
      status: "draft",
    })
    .select("id")
    .single()

  if (error) return { success: false, error: error.message }
  return { success: true, moduleId: data.id }
  })
}

export async function deleteEducationModule(moduleId: string): Promise<{ success: boolean; error?: string }> {
  const auth = await requireAdminInBrokerage()
  if (!auth.ok) return { success: false, error: auth.error }

  const service = createServiceClient()

  // Verify the module belongs to caller's brokerage before deleting
  const { data: existing } = await service
    .from("learning_modules")
    .select("brokerage_id, team_id")
    .eq("id", moduleId)
    .maybeSingle()
  if (!existing) return { success: false, error: "Module not found" }
  if (!auth.isSuperadmin && existing.brokerage_id !== auth.brokerageId) {
    return { success: false, error: "Forbidden" }
  }
  if (!auth.isSuperadmin) {
    const ls = await resolveAgentWorkListScope(service, auth)
    if (!ls.ok) return { success: false, error: ls.error }
    const teams = await teamOffices(service, auth.brokerageId)
    if (!teams.ok) return { success: false, error: teams.error }
    if (!moduleInReach(ls.scope, teams.office, (existing as { team_id?: string | null }).team_id ?? null, "write")) {
      return { success: false, error: (existing as { team_id?: string | null }).team_id ? "That module belongs to a team outside your oversight" : "Only the tenant owner can remove a brokerage-wide module" }
    }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "education.learning_module.delete", actor: { type: "user", userId: auth.userId }, subject: { type: "learning_module", id: moduleId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { surface: "license_tracking", cross_tenant_by_platform_staff: existing.brokerage_id !== auth.brokerageId } }, async () => {

  // WAVE 155 (lane 155S3 — CLAUDE.md §3): COUNTED. `.eq("brokerage_id", null)` renders `brokerage_id=eq.null`, which matches NO
  // row — so a platform-staff delete of a PLATFORM module (brokerage_id NULL) silently "succeeded" with nothing deleted. A NULL
  // owner is matched with IS NULL, and zero deleted rows is a FAILURE for this caller (the module was proven present above).
  let del = service.from("learning_modules").delete().eq("id", moduleId)
  del = existing.brokerage_id === null ? del.is("brokerage_id", null) : del.eq("brokerage_id", existing.brokerage_id)
  const { data: deleted, error } = await del.select("id")

  if (error) return { success: false, error: error.message }
  if ((deleted ?? []).length === 0) return { success: false, error: "The module was not deleted (it may already be gone)" }
  return { success: true }
  })
}
