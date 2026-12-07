import { bestEffort } from "@/lib/db/best-effort"
import { createClient } from "@/lib/supabase/server"
import type { SupabaseClient } from "@supabase/supabase-js"
import { revalidatePath } from "next/cache"
// (generateText/resolveModel imports left with the deleted
// analyzeFairHousingRiskService — see its tombstone below.)
import { businessDaysInclusive, earliestConsummationDate } from "@/lib/compliance/trid-disclosure-clock"
import { resolveBrokerageComplianceIdentity } from "@/lib/brokerage/compliance-identity"
import { getAgentContext } from "@/lib/identity"

// ============================================
// AUDIT LOGGING
// ============================================

// TOMBSTONE (§1, lane E2 2026-08-28) — `logAuditEventService` deleted with its
// only caller, the app/actions/compliance-monitoring.ts:logAuditEvent wrapper
// (zero callers outside the importer-less the actions barrel (app/actions/index, deleted this wave) barrel).
// Audit logging lives at the call sites as direct
// `supabase.from("audit_log").insert(...)` writes — e.g.
// app/actions/billing.ts:633, lib/kernel/transactions.ts:1457 — and at
// app/actions/workflows.ts:logUserActivity for session-derived user activity.

// ============================================
// COMPLIANCE STATUS
// ============================================

export async function checkComplianceStatusService(transactionId: string) {
  const supabase = await createClient()

  const { data: checklists } = await supabase
    .from("compliance_checklists")
    .select("*")
    .eq("transaction_id", transactionId)

  const { data: trid } = await supabase
    .from("trid_timeline")
    .select("*")
    .eq("transaction_id", transactionId)
    .single()

  const { data: alerts } = await supabase
    .from("compliance_alerts")
    .select("*")
    .eq("transaction_id", transactionId)
    .eq("resolved", false)

  return {
    checklists: checklists || [],
    trid: trid || null,
    alerts: alerts || [],
    overallStatus:
      (alerts?.length || 0) > 0
        ? "at_risk"
        : checklists?.every((c) => c.compliance_status === "compliant")
          ? "compliant"
          : "pending",
  }
}

// ============================================
// RESOLVING A RAISED FLAG
// ============================================
//
// `compliance_alerts.resolved` and `comp_risk_flags.is_resolved` both DEFAULT
// false, are both read as `.eq(…, false)`, and were both written by NOBODY. The
// consequence on the alerts side is above: `overallStatus` is 'at_risk' the
// moment any alert exists and can never come back, because there was no way to
// clear one. On the CMA side (app/actions/seller-cma.ts:243) a comp risk the
// agent has already dealt with keeps rendering on the report forever.
//
// Neither failed OPEN — nothing ever showed a green light it had not earned —
// but a light that cannot go out is a light nobody reads.
//
// WHO AND WHEN ARE PART OF THE FACT. A compliance record marked "cleared" with
// no actor and no timestamp asserts a human judgement that cannot be attributed
// or dated — the same defect class as a call stamped `compliance_passed` by a
// gate that never ran (m510). So neither path below writes the boolean alone:
//
//   compliance_alerts  already HAS `resolved_at` + `resolved_by` (live, and never
//                      written until now). All three go in ONE statement, so a
//                      cleared alert cannot exist without its actor and moment.
//
//   comp_risk_flags    has `is_resolved` alone. Rather than adding three new
//                      columns — which would be three brand-new writerless
//                      columns until the migration landed, the exact defect this
//                      wave is burning down — the attribution is written to
//                      public.audit_log, the ONE audit ledger this file already
//                      owns (logAuditEventService, top of this module). BOTH
//                      paths write it, so the two sides are attributable in the
//                      same place and the same vocabulary.
//
// THE AUDIT ENTRY IS WRITTEN FIRST, ON THE RISK-FLAG PATH. If the ledger write
// fails, the flag is NOT cleared — a cleared flag with no audit row is precisely
// the unattributable state; an audit row for a clear that was then refused is
// merely a recorded attempt, which is harmless and true.
const AUDIT_ALERT_RESOLVED = "compliance_alert.resolved"
const AUDIT_RISK_FLAG_RESOLVED = "comp_risk_flag.resolved"

export interface ResolveFlagResult {
  success: boolean
  error?: string
}

/**
 * users.id + brokerage of the caller, from the SESSION — the one identity
 * resolver (lib/identity), never a parameter. A body-supplied brokerageId on a
 * compliance write is the IDOR shape this codebase has paid for repeatedly.
 *
 * FAILS CLOSED: a gate that cannot RUN refuses. `getAgentContext` throws when the
 * session cannot be read, and that throw becomes a refusal here rather than an
 * unauthenticated pass.
 */
async function resolveComplianceActor(): Promise<
  { ok: true; userId: string; brokerageId: string } | { ok: false; error: string }
> {
  const ctx = await getAgentContext().catch(() => null)
  if (!ctx?.isAuthenticated || !ctx.userId) return { ok: false, error: "Not signed in" }
  if (!ctx.brokerageId) return { ok: false, error: "Your account has no brokerage" }
  return { ok: true, userId: ctx.userId, brokerageId: ctx.brokerageId }
}

/**
 * Clear one compliance alert. The tenant predicate is the caller's OWN brokerage,
 * so an id belonging to another tenant matches no row and clears nothing.
 */
export async function resolveComplianceAlertService(params: {
  alertId: string
  note?: string
}): Promise<ResolveFlagResult> {
  const supabase = await createClient()
  const actor = await resolveComplianceActor()
  if (!actor.ok) return { success: false, error: actor.error }

  const resolvedAt = new Date().toISOString()
  const { data, error } = await supabase
    .from("compliance_alerts")
    .update({
      resolved: true,
      resolved_at: resolvedAt,
      // users.id — the column FKs users, and agents.id is a DISJOINT id space (23503).
      resolved_by: actor.userId,
    })
    .eq("id", params.alertId)
    .eq("brokerage_id", actor.brokerageId)
    // Only ever clears an OPEN alert, so a second click cannot rewrite the first
    // person's name and time off a flag they already dealt with.
    .eq("resolved", false)
    .select("id")

  // supabase-js RESOLVES a refusal — read the error before reading the rows.
  if (error) return { success: false, error: error.message }
  if (!data || data.length === 0) {
    return { success: false, error: "That alert is not in your brokerage, or is already resolved" }
  }

  await writeResolutionAudit(supabase, {
    action: AUDIT_ALERT_RESOLVED,
    entityType: "compliance_alert",
    entityId: params.alertId,
    userId: actor.userId,
    brokerageId: actor.brokerageId,
    resolvedAt,
    note: params.note,
  })

  revalidatePath("/dashboard/compliance")
  return { success: true }
}

/**
 * The clearing, in the ONE audit ledger. Deliberately NOT
 * `logAuditEventService`: that one THROWS on a failed insert, and a throw here
 * would fail the caller's whole action after the flag had already been cleared —
 * turning a lost audit line into a lost operation. The failure is returned so
 * each path can decide (the alert path has its own resolved_by column and only
 * logs; the risk-flag path has none and REFUSES).
 */
async function writeResolutionAudit(
  supabase: SupabaseClient,
  params: {
    action: string
    entityType: string
    entityId: string
    userId: string
    brokerageId: string
    resolvedAt: string
    note?: string
  },
): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.from("audit_log").insert({
    user_id: params.userId,
    action: params.action,
    entity_type: params.entityType,
    entity_id: params.entityId,
    before: { resolved: false },
    after: {
      resolved: true,
      resolved_at: params.resolvedAt,
      resolved_by: params.userId,
      brokerage_id: params.brokerageId,
      note: params.note?.trim() || null,
      compliance_relevant: true,
    },
  })
  if (error) {
    console.error(`[ComplianceMonitoring] ${params.action} audit write failed:`, error)
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

/**
 * Clear one comp risk flag raised by the CMA engine (lib/cma/ai-cma-engine.ts:188).
 *
 * comp_risk_flags.brokerage_id is NULLABLE and the engine's bulk insert does not
 * always carry it, so the tenant predicate cannot be a bare `.eq("brokerage_id", …)`
 * — that would silently refuse to clear every legitimately-untenanted flag. The
 * row's OWNERSHIP is established through its CMA instead, which is tenanted, and
 * the flag is only then cleared by id.
 */
export async function resolveCompRiskFlagService(params: {
  flagId: string
  note?: string
}): Promise<ResolveFlagResult> {
  const supabase = await createClient()
  const actor = await resolveComplianceActor()
  if (!actor.ok) return { success: false, error: actor.error }

  const { data: flag, error: flagError } = await supabase
    .from("comp_risk_flags")
    .select("id, cma_id, brokerage_id")
    .eq("id", params.flagId)
    .maybeSingle()
  if (flagError) return { success: false, error: flagError.message }
  if (!flag) return { success: false, error: "Comp risk flag not found" }

  let owned = flag.brokerage_id === actor.brokerageId
  if (!owned && flag.cma_id) {
    const { data: cma, error: cmaError } = await supabase
      .from("cma_reports")
      .select("id")
      .eq("id", flag.cma_id)
      .eq("brokerage_id", actor.brokerageId)
      .maybeSingle()
    if (cmaError) return { success: false, error: cmaError.message }
    owned = !!cma
  }
  // No tenant on the row AND no tenant on its CMA → we cannot establish that this
  // flag belongs to the caller. Refuse; do not guess in the permissive direction.
  if (!owned) return { success: false, error: "That comp risk flag is not in your brokerage" }

  // ATTRIBUTION FIRST. comp_risk_flags has no resolved_by/resolved_at column, so
  // the audit row IS the record of who cleared this and when. Writing the boolean
  // first and the ledger second would leave a cleared flag nobody owns whenever
  // the second write failed — which is the state this whole path exists to
  // prevent. An audit row for a clear that is then refused is harmless: it says
  // an attempt was made, which is true.
  const resolvedAt = new Date().toISOString()
  const audit = await writeResolutionAudit(supabase, {
    action: AUDIT_RISK_FLAG_RESOLVED,
    entityType: "comp_risk_flag",
    entityId: params.flagId,
    userId: actor.userId,
    brokerageId: actor.brokerageId,
    resolvedAt,
    note: params.note,
  })
  if (!audit.ok) {
    return {
      success: false,
      error: `Could not record who cleared this flag, so it was left open: ${audit.error ?? "audit write refused"}`,
    }
  }

  const { data, error } = await supabase
    .from("comp_risk_flags")
    .update({ is_resolved: true })
    .eq("id", params.flagId)
    // A second click must not re-clear a flag someone else already closed.
    .eq("is_resolved", false)
    .select("id")
  if (error) return { success: false, error: error.message }
  if (!data || data.length === 0) return { success: false, error: "That flag is already resolved" }

  return { success: true }
}

// ============================================
// CERTIFICATION TRACKING
// ============================================

export async function trackCertificationExpirationService(agentId: string, client?: SupabaseClient) {
  // Accept a caller-supplied client so system crons can pass a service-role
  // client (bypasses RLS); UI callers default to the user-context client.
  const supabase = client ?? await createClient()

  const today = new Date()
  const thirtyDaysFromNow = new Date()
  thirtyDaysFromNow.setDate(today.getDate() + 30)

  const { data: certifications } = await supabase
    .from("agent_certifications")
    .select("*")
    .eq("agent_id", agentId)

  const expiringCerts = certifications?.filter((cert) => {
    const expDate = new Date(cert.expires_at)
    return expDate <= thirtyDaysFromNow && expDate > today
  })

  const expiredCerts = certifications?.filter((cert) => {
    const expDate = new Date(cert.expires_at)
    return expDate <= today
  })

  // agent_certifications has no status column — the expiring/expired/active lifecycle
  // is fully derived from expires_at, so there is nothing to persist.

  return {
    active: certifications?.filter((c) => !c.expires_at || new Date(c.expires_at) > today).length || 0,
    expiring: expiringCerts?.length || 0,
    expired: expiredCerts?.length || 0,
  }
}

// ============================================
// FAIR HOUSING
// ============================================

// RESTORED (owner ruling, lane F2 2026-08-28) — `analyzeFairHousingRiskService`
// is back. The earlier deletion note (lane E2 2026-08-28) named three wired
// fair-housing scanners as survivors, but on the owner's compare-the-process
// rule none of them is THIS process:
//   · lib/ai/models.ts:checkCompliance gates AI GENERATIONS at generation time;
//   · evaluateOutboundCompliance gates OUTBOUND SENDS before they leave;
//   · scanContentComplianceService scans ad-hoc MARKETING CONTENT for the
//     approval flow.
// This one is the CONTACT-LINKED POST-HOC review: a specific communication
// that already happened with a specific contact, reviewed after the fact for
// coaching/audit, with the finding filed against that contact and agent.
// Same-sounding capability, different business process — not a duplicate.
//
// Restored WITH THE FIXES the deletion named:
//   · SEVERITY MATH — the old copy compared a 0–1 model score against 75/40,
//     so every flag it would ever write was "medium". The score is now
//     NORMALIZED to 0–1 (a model answering on a 0–100 scale is divided down)
//     and severity thresholds live on the same scale (≥0.75 critical,
//     ≥0.4 high), so severities actually trigger.
//   · IDENTITY — agent and tenant come from the SESSION (§4); the caller
//     supplies only WHICH contact and WHAT was said, and the contact read is
//     pinned to the session brokerage.
//   · ROUTING — the model call rides generateTextRouted, so the spend reaches
//     the ai_tool_usage cost ledger (§5) instead of running off-router.
//   · ONE LEDGER, ONE VOCABULARY (§6) — the old body wrote compliance_flags
//     TWICE with two violation_type spellings ("fair_housing_violation" always
//     + "fair_housing" above 0.6) and a compliance_alerts row with
//     transaction_id null that no reader reads (compliance_alerts readers key
//     on transaction_id). It now writes ONE compliance_flags row with
//     "fair_housing_violation" — the spelling the wired writers
//     (lib/ai/models.ts) already use and the compliance command center's
//     Flagged Content Queue (getComplianceOfficerDashboard → compliance_flags,
//     status "flagged") already reads and can resolve. compliance_checks was
//     evaluated and rejected: its shape is contract_review_id-linked document
//     scans, with no contact/agent columns to file this finding against.
// Wired at app/dashboard/communications/intelligence (the Risk & Compliance
// tab's Fair-Housing Review card).

// (getAgentContext is already imported at the top of this file — the restored
// service below uses the same session resolver as its siblings.
// generateTextRouted is imported LAZILY inside the service: a static import
// would pull lib/ai/models' `server-only` chain into every importer of this
// module, and the fair-housing-phrase-gate simulator imports this file under
// tsx, where `server-only` throws.)

/** The closed set of communication kinds a post-hoc review can be filed under. */
export const FAIR_HOUSING_INTERACTION_TYPES = ["email", "sms", "call_transcript", "note", "other"] as const
export type FairHousingInteractionType = (typeof FAIR_HOUSING_INTERACTION_TYPES)[number]

/** Severity from a NORMALIZED 0–1 risk score — the fixed math. */
function fairHousingSeverity(score01: number): "critical" | "high" | "medium" {
  if (score01 >= 0.75) return "critical"
  if (score01 >= 0.4) return "high"
  return "medium"
}

export async function analyzeFairHousingRiskService(params: {
  contactId: string
  interactionType: FairHousingInteractionType
  communicationText: string
}): Promise<
  | {
      success: true
      riskScore: number
      severity: "critical" | "high" | "medium"
      flagged: boolean
      protectedClassMentioned: boolean
      steeringDetected: boolean
      flaggedPhrases: string[]
      explanation: string
      recommendation: string
    }
  | { success: false; error: string }
> {
  // ── Identity and tenant come from the SESSION (§4) ─────────────────────────
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.userId) return { success: false, error: "Not authenticated" }
  if (!ctx.brokerageId) return { success: false, error: "Your account is not linked to a brokerage yet." }

  const supabase = await createClient()

  // The contact must be IN the session brokerage — pinned read, so a
  // cross-tenant contacts.id matches nothing. (contacts.id is the PK the
  // compliance_flags.contact_id FK references — NOT the secondary contact_id
  // uuid column, §3.)
  const { data: contact, error: contactError } = await supabase
    .from("contacts")
    .select("id, brokerage_id")
    .eq("id", params.contactId)
    .eq("brokerage_id", ctx.brokerageId)
    .maybeSingle()
  if (contactError) return { success: false, error: `Could not read the contact: ${contactError.message}` }
  if (!contact) return { success: false, error: "That contact is not in your brokerage." }

  const protectedClasses = [
    "race", "color", "religion", "national origin",
    "sex", "disability", "familial status", "age",
  ]

  // Deterministic red-flag phrases — kept as the AI-independent floor: even a
  // failed model call still catches the classic steering vocabulary.
  const redFlagPhrases = [
    "perfect for families", "great for retirees", "quiet neighborhood",
    "young professional area", "walk to church", "good schools",
    "safe area", "changing neighborhood",
  ]
  const foundPhrases = redFlagPhrases.filter((phrase) =>
    params.communicationText.toLowerCase().includes(phrase.toLowerCase()),
  )

  // ROUTED — the spend is booked to the session tenant on the ai_tool_usage
  // ledger, like every other model call in the tree (§5).
  let aiAnalysis: {
    risk_score: number
    protected_class_mentioned: boolean
    steering_detected: boolean
    flagged_content: string[]
    explanation: string
    recommendation: string
  }
  try {
    const { generateTextRouted } = await import("@/lib/ai/models")
    const { text } = await generateTextRouted({
      brokerageId: ctx.brokerageId,
      userId: ctx.userId,
      // Lane 86D: was `model: "openai/gpt-4o-mini"` — a field the routed lane
      // IGNORES, so this ran on the Sonnet default. It now rides the table's
      // own designated fair-housing flag lane, AI_TASK_ROUTING.compliance_check
      // (claude-haiku: "strongest policy adherence" per
      // docs/ai-agent-surfaces-2026-09.md §2), rather than a new key.
      feature: "compliance_check",
      prompt: `Analyze this real estate communication for potential Fair Housing Act violations.

Communication: "${params.communicationText}"

Protected classes: ${protectedClasses.join(", ")}

Return ONLY a JSON object with:
- risk_score: 0.0 to 1.0 (0 = no risk, 1 = high risk)
- protected_class_mentioned: boolean
- steering_detected: boolean
- flagged_content: array of concerning phrases
- explanation: brief explanation of any concerns
- recommendation: what the agent should do

Focus on detecting:
1. Direct or indirect references to protected classes
2. Steering language that suggests or discourages based on demographics
3. Coded language that implies discrimination
4. Familial status violations (families with children)`,
    })
    const jsonMatch = text.match(/\{[\s\S]*\}/)
    aiAnalysis = JSON.parse(jsonMatch ? jsonMatch[0] : text)
  } catch {
    aiAnalysis = {
      risk_score: foundPhrases.length > 0 ? 0.7 : 0.3,
      protected_class_mentioned: false,
      steering_detected: foundPhrases.length > 0,
      flagged_content: foundPhrases,
      explanation: "The AI review did not return a usable verdict — manual review needed.",
      recommendation: "Review with compliance officer",
    }
  }

  // ── NORMALIZE THE SCALE, then apply severity on that one scale ─────────────
  // The prompt asks for 0–1, but a model that answers 0–100 must not turn a 72
  // into "72x maximum risk" — anything above 1 is treated as a percentage.
  const rawScore = Number(aiAnalysis.risk_score)
  const score01 = Math.min(1, Math.max(0, Number.isFinite(rawScore) ? (rawScore > 1 ? rawScore / 100 : rawScore) : 0))
  const severity = fairHousingSeverity(score01)

  const aiPhrases = Array.isArray(aiAnalysis.flagged_content)
    ? aiAnalysis.flagged_content.filter((p): p is string => typeof p === "string")
    : []
  const allFlagged = Array.from(new Set([...foundPhrases, ...aiPhrases]))

  // ── ONE flag row, on the ledger the compliance officer actually reads ──────
  // compliance_flags status='flagged' is what the command center's Flagged
  // Content Queue lists and submitComplianceReviewDecision resolves. The write
  // is checked and REPORTED on failure: a fair-housing finding that lands
  // nowhere a compliance officer can see it is the defect this restore fixes.
  const { data: flagRows, error: flagError } = await supabase
    .from("compliance_flags")
    .insert({
      brokerage_id: ctx.brokerageId,
      contact_id: params.contactId,
      agent_id: ctx.agentId ?? null,
      user_id: ctx.userId,
      violation_type: "fair_housing_violation",
      severity,
      content_type: params.interactionType,
      flagged_content: `${allFlagged.join("; ").slice(0, 300)} :: ${params.communicationText.slice(0, 400)}`,
      detected_at: new Date().toISOString(),
      status: "flagged",
    })
    .select("id")
  if (flagError) {
    return { success: false, error: `The review ran but could not be filed to the compliance queue: ${flagError.message}` }
  }
  if (!flagRows || flagRows.length === 0) {
    return { success: false, error: "The review ran but the database stored no compliance flag — nothing reached the queue." }
  }

  revalidatePath("/dashboard/compliance")

  return {
    success: true,
    riskScore: score01,
    severity,
    flagged: true,
    protectedClassMentioned: aiAnalysis.protected_class_mentioned === true,
    steeringDetected: aiAnalysis.steering_detected === true,
    flaggedPhrases: allFlagged,
    explanation: typeof aiAnalysis.explanation === "string" ? aiAnalysis.explanation : "",
    recommendation: typeof aiAnalysis.recommendation === "string" ? aiAnalysis.recommendation : "",
  }
}

// ============================================
// TRID
// ============================================

// Single source of truth for the TRID business-day convention (weekends + federal
// holidays excluded) — delegate to the disclosure clock so the post-hoc monitor and
// the forward-looking clock can never drift. Dates may arrive as timestamps; the
// clock expects yyyy-mm-dd, so slice.
const getBusinessDays = (startDate: string, endDate: string) =>
  businessDaysInclusive(startDate.slice(0, 10), endDate.slice(0, 10))

export async function monitorTRIDComplianceService(transactionId: string, client?: SupabaseClient) {
  // Accept a caller-supplied client so the compliance cron can pass a
  // service-role client (bypasses RLS); UI callers default to user context.
  const supabase = client ?? await createClient()

  const { data: timeline } = await supabase
    .from("trid_timeline")
    .select("*")
    .eq("transaction_id", transactionId)
    .single()

  if (!timeline) {
    return { compliant: true, violations: [] }
  }

  // Resolve brokerage from the transaction so alerts are tenant-scoped.
  const { data: tridTxn } = await supabase
    .from("transactions").select("brokerage_id").eq("id", transactionId).maybeSingle()
  const tridBrokerageId: string | null = tridTxn?.brokerage_id ?? null

  const violations: any[] = []

  if (timeline.loan_application_date && timeline.loan_estimate_delivered_date) {
    const days = getBusinessDays(timeline.loan_application_date, timeline.loan_estimate_delivered_date)
    if (days > 3) {
      violations.push({
        type: "TRID_LE_LATE",
        severity: "high",
        message: `Loan Estimate delivered ${days} business days after application (max 3)`,
        days_violation: days - 3,
      })
    }
  }

  // WAVE 153 (lane 153C) — CORRECTED: the CD rule is RECEIPT + three PRECISE business days (Saturdays count; consummation on the
  // third business day following receipt — 12 CFR 1026.19(f)(1)(ii)–(iii), 1026.2(a)(6)). The inclusive weekday count here let a CD
  // received Monday clear a Wednesday closing. The column now carries the lender-verified effective receipt (the receipt ledger is
  // its only writer). The SAME rule the forward clock and the close gate read — no drift.
  if (timeline.closing_disclosure_delivered_date && timeline.scheduled_close_date) {
    const earliest = earliestConsummationDate(String(timeline.closing_disclosure_delivered_date).slice(0, 10))
    const close = String(timeline.scheduled_close_date).slice(0, 10)
    if (close < earliest) {
      violations.push({
        type: "TRID_CD_EARLY_CLOSE",
        severity: "critical",
        message: `Closing is scheduled for ${close}, before the earliest permitted closing day ${earliest} (the buyer received the Closing Disclosure on ${String(timeline.closing_disclosure_delivered_date).slice(0, 10)})`,
        earliest_consummation_date: earliest,
      })
    }
  }

  await bestEffort(supabase
    .from("trid_timeline")
    .update({
      compliance_status: violations.length > 0 ? "violation" : "compliant",
      violations,
    })
    .eq("id", timeline.id), "TRID compliance status cache; the violations are also written as alerts below and re-evaluated on each check")

  for (const violation of violations) {
    await bestEffort(supabase.from("compliance_alerts").insert({
      brokerage_id: tridBrokerageId,
      transaction_id: transactionId,
      alert_type: violation.type,
      severity: violation.severity,
      message: violation.message,
      details: violation,
    }), "violations are written onto the TRID timeline above; the alert row is the notification copy")
  }

  revalidatePath(`/transactions/${transactionId}`)
  return { compliant: violations.length === 0, violations }
}

export async function createTRIDTimelineService(transactionId: string) {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from("trid_timeline")
    .insert({ transaction_id: transactionId })
    .select()
    .single()

  if (error) {
    console.error("[ComplianceMonitoring] Error creating TRID timeline:", error)
    throw new Error("Failed to create TRID timeline")
  }

  return data
}

export async function updateTRIDMilestoneService(params: {
  transactionId: string
  milestone: string
  date: string
}) {
  const supabase = await createClient()

  // WAVE 153 (lane 153C): the Closing Disclosure receipt is never a typed milestone — the receipt ledger is its only writer
  // (lib/compliance/trid-disclosure-clock-evidence.ts). Refused here too, so no caller of the service can type it in.
  if (params.milestone === "closing_disclosure_delivered_date") {
    throw new Error("The Closing Disclosure's receipt is recorded from the lender's evidence, not typed as a milestone.")
  }
  const updateData: any = {}
  updateData[params.milestone] = params.date

  const { error } = await supabase
    .from("trid_timeline")
    .update(updateData)
    .eq("transaction_id", params.transactionId)

  if (error) {
    console.error("[ComplianceMonitoring] Error updating TRID milestone:", error)
    throw new Error("Failed to update TRID milestone")
  }

  await monitorTRIDComplianceService(params.transactionId)

  revalidatePath(`/transactions/${params.transactionId}`)
  return { success: true }
}

// ============================================
// DOCUMENT RETENTION
// ============================================

export async function applyDocumentRetentionService(transactionId: string, client?: SupabaseClient) {
  // Accept a caller-supplied client so the daily compliance cron can pass a
  // service-role client (no session there); UI/action callers default to the
  // request-scoped client. Same shape as trackCertificationExpirationService.
  const supabase = client ?? await createClient()

  const { data: transaction } = await supabase
    .from("transactions")
    .select("actual_close_date:close_date, brokerage_id")
    .eq("id", transactionId)
    .single()

  if (!transaction?.actual_close_date) {
    return { success: false, message: "Transaction not closed yet" }
  }

  const closeDate = new Date(transaction.actual_close_date)
  const retentionYears = 7
  const deleteAfterDate = new Date(closeDate)
  deleteAfterDate.setFullYear(deleteAfterDate.getFullYear() + retentionYears)

  const { data: documents } = await supabase
    .from("client_documents")
    .select("id, document_type")
    .eq("transaction_id", transactionId)

  for (const doc of documents || []) {
    await bestEffort(supabase.from("document_retention").upsert(
      {
        document_id: doc.id,
        retention_category: "transaction",
        retention_years: retentionYears,
        transaction_close_date: transaction.actual_close_date,
        delete_after_date: deleteAfterDate.toISOString().split("T")[0],
        // Tenant anchor — RLS on document_retention gates SELECT/UPDATE on
        // has_brokerage_access(brokerage_id), so rows must carry it to be readable.
        brokerage_id: transaction.brokerage_id,
      },
      { onConflict: "document_id" },
    ), "retention schedule upsert is idempotent and re-run on each close check")
  }

  return { success: true, documents_processed: documents?.length || 0 }
}

// ============================================
// AUDIT TRAIL
// ============================================

export async function exportAuditTrailService(params: {
  transactionId?: string
  startDate: string
  endDate: string
}) {
  const supabase = await createClient()

  let query = supabase
    .from("audit_log")
    .select("*")
    .gte("created_at", params.startDate)
    .lte("created_at", params.endDate)
    .order("created_at", { ascending: false })

  if (params.transactionId) {
    query = query.eq("entity_type", "transaction").eq("entity_id", params.transactionId)
  }

  const { data: logs, error } = await query

  // An audit-trail EXPORT that silently returns zero rows is worse than one
  // that fails: the empty file is the artifact someone files as evidence.
  if (error) {
    return { logs: [], count: 0, error: `Audit trail could not be read: ${error.message}` }
  }

  return { logs: logs || [], count: logs?.length || 0, error: null as string | null }
}

// ============================================
// CONTENT COMPLIANCE
// ============================================

export type ProhibitedPhraseRow = {
  phrase: string
  phrase_pattern?: string | null
  category?: string | null
  severity?: string | null
  suggested_alternative?: string | null
}

// TWO VOCABULARIES MEET HERE, AND THEY DO NOT INTERSECT ON THE VALUE THAT
// DECIDES PASS/FAIL. Normalise at this boundary or the gate silently passes.
//
//   the COLUMN stores  {info, warning, critical}
//     — the live CHECK, and exactly what scripts/check-vocabularies.ts:1190
//       declares for prohibited_phrases.severity.
//   scanContentComplianceService grades {info, warning, blocking}
//     — its own literals for the three non-DB issue types, and `passed` is
//       computed as `issues.filter(i => i.severity === "blocking").length === 0`.
//
// So a stored 'critical' row pushed through unmapped lands in `issues` but is
// invisible to that filter, and `passed` comes back TRUE with a Fair Housing
// violation sitting in the list. Seeding the catalogue (m450) without this
// mapping would have fixed nothing — the scan would find the phrase and still
// clear the content.
//
// 'critical' is the CHECK's severest value and is what m450 stores for the 17
// phrases the authored catalogue marked "blocking", so it maps to blocking
// here. Anything else passes through unchanged.
export const DB_SEVERITY_TO_ISSUE_GRADE: Record<string, string> = { critical: "blocking" }

/**
 * The prohibited-phrase scan, as a pure function over rows the caller has
 * already read. Extracted from scanContentComplianceService so the Fair Housing
 * gate can be exercised against the REAL seeded catalogue without a session —
 * see scripts/fair-housing-phrase-gate-simulator.ts. The service calls this; the
 * two do not carry separate copies of the logic.
 *
 * A malformed stored pattern throws out of `new RegExp` and aborts the whole
 * scan. That is deliberate and is left as-is: a scan that cannot compile its own
 * catalogue must fail loudly, not skip the phrase and report the content clean.
 */
export function scanForProhibitedPhrases(phrases: ProhibitedPhraseRow[], contentBody: string) {
  const found: any[] = []
  for (const phrase of phrases) {
    const regex = new RegExp(phrase.phrase_pattern || phrase.phrase, "gi")
    if (regex.test(contentBody)) {
      found.push({
        type: "prohibited_phrase",
        category: phrase.category,
        severity: DB_SEVERITY_TO_ISSUE_GRADE[phrase.severity as string] ?? phrase.severity,
        found: phrase.phrase,
        suggestedAlternative: phrase.suggested_alternative,
        location: "content_body",
      })
    }
  }
  return found
}

export async function scanContentComplianceService(content: {
  contentBody: string
  contentType: string
  targetAudience: string
  distributionChannels: string[]
  agentState: string
}) {
  const supabase = await createClient()

  const issues: any[] = []
  const warnings: any[] = []

  // A COMPLIANCE SCAN THAT COULD NOT READ ITS CATALOGUE IS NOT A CLEAN SCAN.
  //
  // supabase-js RESOLVES a failed query: without destructuring `error`, a
  // permission denial arrives here as `data: null` and the loop below reads it
  // as "no prohibited phrases found" — the caller then stores the content with
  // status "pending" (see submitContentForApprovalService), i.e. APPROVED. The
  // same is true of a genuinely empty table, which is how this gate spent its
  // whole life: prohibited_phrases held zero rows until m450 seeded it, so every
  // piece of listing and marketing copy ever scanned came back passed:true.
  //
  // Both cases fail CLOSED now. m450 guarantees the rows exist and m451 asserts
  // it in the database, so neither branch fires in normal operation — but if one
  // ever does, the scan says so instead of quietly clearing the content.
  const { data: prohibitedPhrases, error: phrasesError } = await supabase
    .from("prohibited_phrases")
    .select("*")
    // ORDERING IS A CAPABILITY, NOT A DETAIL. The deleted
    // lib/seed-compliance-rules.ts:getProhibitedPhrases ordered by category, and
    // nothing that replaced it did — so issues surfaced in physical row order on
    // submit-content-form.tsx and pending-approvals-list.tsx, meaning an agent's
    // fair_housing violation could sit below a them_first nitpick. Restored here,
    // with `phrase` as a deterministic tiebreak so the same content always
    // produces the same report. NOTE: no .eq("brokerage_id", …) — m454 unions the
    // federal catalogue with this tenant's own words through RLS, and a filter
    // here would hide all 25 federal phrases (NULL = <uuid> is never true).
    .eq("is_active", true)
    .order("category", { ascending: true })
    .order("phrase", { ascending: true })

  if (phrasesError) {
    throw new Error(
      `Compliance scan could not read the prohibited-phrase catalogue: ${phrasesError.message}. ` +
        "Refusing to report content as compliant against a catalogue that was never read.",
    )
  }
  if (!prohibitedPhrases || prohibitedPhrases.length === 0) {
    throw new Error(
      "Compliance scan aborted: the prohibited-phrase catalogue holds no active phrases, so the " +
        "Fair Housing scan would pass every piece of content. Apply the phrase-catalogue migration " +
        "(supabase/migrations/m450-*) before scanning content.",
    )
  }

  issues.push(...scanForProhibitedPhrases(prohibitedPhrases, content.contentBody))

  if (content.targetAudience === "cold_lead") {
    const allowedChannels = ["email", "print"]
    const invalidChannels = content.distributionChannels.filter((ch) => !allowedChannels.includes(ch))
    if (invalidChannels.length > 0) {
      issues.push({
        type: "channel_violation",
        category: "cold_lead_restriction",
        severity: "blocking",
        message: `Cold leads can only receive email or print mail. Invalid channels: ${invalidChannels.join(", ")}`,
        invalidChannels,
      })
    }
  }

  const { data: requiredDisclosures } = await supabase
    .from("required_disclosures")
    .select("*")
    .eq("is_active", true)

  for (const disclosure of requiredDisclosures || []) {
    const stateMatches =
      !disclosure.required_for_states || disclosure.required_for_states.includes(content.agentState)
    const channelMatch = disclosure.required_for_channels?.some((ch: string) =>
      content.distributionChannels.includes(ch),
    )
    if (stateMatches && channelMatch && !content.contentBody.includes(disclosure.disclosure_text)) {
      warnings.push({
        type: "missing_disclosure",
        severity: "warning",
        disclosureType: disclosure.disclosure_type,
        requiredText: disclosure.disclosure_text,
        placement: disclosure.placement_requirement,
      })
    }
  }

  // ── TENANT IDENTITY DISCLOSURES — brokerage name + license number ──────────
  //
  // These two are required disclosures, but they are NOT catalogue rows and
  // never could be. `required_disclosures` is checked with a LITERAL substring
  // test (`contentBody.includes(disclosure_text)`), and the authored catalogue
  // carried two rows whose "text" was a LABEL, not a disclosure:
  //
  //   brokerage_name  → "Brokerage Name Required"
  //   license_number  → "Licensed Real Estate Agent"
  //
  // No real advertisement contains either string, so both would have warned on
  // 100% of content forever while never once checking the thing they name. m452
  // left them out of the seed on purpose. The requirement is real — the VALUE is
  // per-tenant and per-agent, and it lives in the user's own settings — so it is
  // checked here, against the tenant's actual recorded identity.
  //
  // IDENTITY COMES FROM THE SESSION. Not from an argument: a caller-supplied
  // brokerage or agent id would let content be graded against someone else's
  // license number.
  const { data: { user: scanUser }, error: scanUserError } = await supabase.auth.getUser()
  const identity = await resolveBrokerageComplianceIdentity(supabase, scanUser?.id ?? null)
  if (!scanUser) {
    // No session means no tenant, which means there is nothing to check the
    // content against. Every caller of this service is a server action that has
    // one; if that ever stops being true the scan says so rather than reporting
    // two unchecked requirements as merely "unset".
    identity.unreadable.push(
      scanUserError
        ? `signed-in user (${scanUserError.message})`
        : "no signed-in user — the brokerage and agent identity could not be resolved",
    )
  }

  // Case-insensitive, whitespace-collapsed containment for names.
  const haystackText = content.contentBody.toLowerCase().replace(/\s+/g, " ")
  const namePresent = (value: string | null) => {
    if (!value) return false
    const needle = value.toLowerCase().replace(/\s+/g, " ").trim()
    // A one-character "name" would match nearly any text — that is a data
    // problem, not a compliant advertisement, so it never counts as satisfied.
    return needle.length >= 2 && haystackText.includes(needle)
  }

  // License numbers are written a dozen ways in real copy — "FL-SL3456789",
  // "Lic #FL SL3456789", "License No. FLSL3456789". Compare on alphanumerics
  // only so formatting never decides compliance.
  const alnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")
  const haystackAlnum = alnum(content.contentBody)
  const licensePresent = (value: string | null) => {
    if (!value) return false
    const needle = alnum(value)
    return needle.length >= 3 && haystackAlnum.includes(needle)
  }

  // A READ THAT FAILED IS NOT AN EMPTY RECORD. supabase-js resolves a denial as
  // `data: null`; the resolver reports those separately so this never grades a
  // permission error as "the brokerage has no license".
  if (identity.unreadable.length > 0) {
    warnings.push({
      type: "missing_disclosure",
      severity: "warning",
      disclosureType: "identity_unverifiable",
      message:
        `The brokerage-name and license-number disclosures could not be checked: ` +
        `${identity.unreadable.join("; ")}. This content has NOT been checked against ` +
        `either requirement — treat both as unverified, not as satisfied.`,
      placement: "footer",
    })
  } else {
    // ── Brokerage name ──────────────────────────────────────────────────────
    // The DBA satisfies it too: a brokerage advertising under its registered
    // trade name is identified. This matches the rendered attribution band,
    // which prefers DBA → legal name (lib/ai/image-generation.ts).
    const brokerageNames = [identity.brokerageName, identity.brokerageDba].filter(Boolean) as string[]
    if (brokerageNames.length === 0) {
      // THE CHECK CANNOT RUN. Say so — do not skip, and do not call it passed.
      warnings.push({
        type: "missing_disclosure",
        severity: "warning",
        disclosureType: "brokerage_name",
        message:
          "No brokerage name is recorded for your account, so this content could not be checked " +
          "for the required brokerage identification. Add the brokerage's legal name (and DBA, if " +
          "it advertises under one) on the brokerage record — Superadmin → Brokerages " +
          "(/dashboard/superadmin/brokerages) — or ask your broker or platform admin to.",
        placement: "footer",
      })
    } else if (!brokerageNames.some(namePresent)) {
      warnings.push({
        type: "missing_disclosure",
        severity: "warning",
        disclosureType: "brokerage_name",
        requiredText: identity.brokerageDba ?? identity.brokerageName,
        message:
          `This content does not identify the brokerage. Advertising must name ` +
          `"${identity.brokerageDba ?? identity.brokerageName}".`,
        placement: "footer",
      })
    }

    // ── License number ──────────────────────────────────────────────────────
    // EITHER license satisfies it. That is the distinction the rendered
    // attribution band already draws: it prints the brokerage license, and adds
    // the agent's own only when it differs. Many states accept either on an
    // advertisement, so requiring both here would fail compliant copy.
    const licenses = [identity.agentLicense, identity.brokerageLicense].filter(Boolean) as string[]
    if (licenses.length === 0) {
      warnings.push({
        type: "missing_disclosure",
        severity: "warning",
        disclosureType: "license_number",
        message:
          "No license number is recorded — neither yours nor your brokerage's — so this content " +
          "could not be checked for the required license disclosure. Set your own license number " +
          "and state on My Profile (/dashboard/profile); it then shows under Settings → License & CE. " +
          "The brokerage license is set on the brokerage record by your broker or platform admin.",
        placement: "footer",
      })
    } else if (!licenses.some(licensePresent)) {
      const shown = identity.agentLicense ?? identity.brokerageLicense
      const state = identity.agentLicense
        ? identity.agentLicenseState
        : identity.brokerageLicenseState
      warnings.push({
        type: "missing_disclosure",
        severity: "warning",
        disclosureType: "license_number",
        requiredText: state ? `Lic #${shown} (${state})` : `Lic #${shown}`,
        message:
          `This content does not carry a license number. Include your license (#${shown}) ` +
          `or your brokerage's.`,
        placement: "footer",
      })
    }
  }

  const selfReferentialTerms = [
    "I can", "I will", "my service", "my expertise", "hire me", "I am the best", "I specialize",
  ]
  const themFirstTerms = [
    "you deserve", "your goals", "your needs", "for you", "help you", "your family", "your future",
  ]

  const selfCount = selfReferentialTerms.filter((term) =>
    new RegExp(term, "gi").test(content.contentBody),
  ).length
  const themCount = themFirstTerms.filter((term) =>
    new RegExp(term, "gi").test(content.contentBody),
  ).length

  if (selfCount > themCount) {
    warnings.push({
      type: "them_first_violation",
      severity: "info",
      message: 'Content appears to be agent-focused rather than client-focused. Consider rewriting with "them-first" philosophy.',
      selfReferentialCount: selfCount,
      clientFocusedCount: themCount,
    })
  }

  return {
    passed: issues.filter((i) => i.severity === "blocking").length === 0,
    issues,
    warnings,
    score: Math.max(0, 100 - issues.length * 20 - warnings.length * 5),
  }
}

export async function submitContentForApprovalService(data: {
  userId: string
  agentId?: string
  contentType: string
  contentTitle: string
  contentBody: string
  contentMetadata?: any
  targetAudience: string
  distributionChannels: string[]
  agentState: string
}) {
  const supabase = await createClient()

  const scanResults = await scanContentComplianceService({
    contentBody: data.contentBody,
    contentType: data.contentType,
    targetAudience: data.targetAudience,
    distributionChannels: data.distributionChannels,
    agentState: data.agentState,
  })

  // Resolve the submitting user's brokerage — the column is brokerage_id, NOT the
  // user id. (Previously stored data.userId here, corrupting tenant scoping.)
  const { data: submitterRow } = await supabase
    .from("users").select("brokerage_id").eq("id", data.userId).maybeSingle()

  const { data: approval, error } = await supabase
    .from("activities")
    .insert({
      brokerage_id: submitterRow?.brokerage_id ?? null,
      agent_user_id: data.userId,
      activity_type: "content.approval",
      entity_type: "content",
      entity_id: crypto.randomUUID(),
      title: data.contentTitle,
      description: data.contentBody,
      status: scanResults.passed ? "pending" : "needs_revision",
      metadata: {
        content_type: data.contentType,
        content_metadata: data.contentMetadata,
        target_audience: data.targetAudience,
        distribution_channels: data.distributionChannels,
        compliance_issues: scanResults.issues,
        auto_scan_results: scanResults,
        agent_id: data.agentId,
      },
    })
    .select()
    .single()

  if (error) throw error

  revalidatePath("/dashboard/compliance")
  return approval
}

export async function reviewContentApprovalService(data: {
  approvalId: string
  reviewerId: string
  status: "approved" | "rejected" | "needs_revision"
  reviewNotes?: string
  expiresInDays?: number
}) {
  const supabase = await createClient()

  const updateData: any = {
    status: data.status,
    completed_at: new Date().toISOString(),
    metadata: {},
  }

  const { data: existingActivity } = await supabase
    .from("activities")
    .select("metadata")
    .eq("id", data.approvalId)
    .single()

  if (existingActivity) {
    updateData.metadata = {
      ...existingActivity.metadata,
      reviewed_by: data.reviewerId,
      reviewed_at: new Date().toISOString(),
      review_notes: data.reviewNotes,
    }

    if (data.status === "approved") {
      updateData.metadata.approved_at = new Date().toISOString()
      if (data.expiresInDays) {
        const expiresAt = new Date()
        expiresAt.setDate(expiresAt.getDate() + data.expiresInDays)
        updateData.metadata.expires_at = expiresAt.toISOString()
      }
    }
  }

  const { error } = await supabase
    .from("activities")
    .update(updateData)
    .eq("id", data.approvalId)

  if (error) throw error

  if (data.status === "approved") {
    const { data: approval } = await supabase
      .from("activities")
      .select("*")
      .eq("id", data.approvalId)
      .single()

    if (approval && approval.metadata) {
      // THE EXPIRY IS A COLUMN, NOT A NOTE. `expiresInDays` was folded into the
      // activity's metadata blob and NOWHERE ELSE, while the nightly sweep
      // (app/api/cron/compliance-monitoring/route.ts:130) deactivates approved
      // content by `expires_at < now()` on THIS table. A column no writer ever
      // set means that sweep has never expired anything: an approval granted
      // "for 30 days" stayed usable forever, which is the whole point of a
      // time-boxed approval inverted.
      //
      // Two more defects in the same six lines, both silent:
      //   · brokerage_id is NOT NULL on this table and was not named at all, so
      //     PostgREST refused the row ENTIRELY (23502) — the library was never
      //     populated, and the error was never read.
      //   · created_by FKs users(id) and was handed a BROKERAGE id. Those id
      //     spaces are disjoint; the value could only ever have been a dangling
      //     reference. The reviewer is who created this entry, and reviewerId is
      //     already in hand.
      const expiresAt = data.status === "approved" && data.expiresInDays
        ? new Date(Date.now() + data.expiresInDays * 86_400_000).toISOString()
        : null
      const { error: libraryError } = await supabase.from("approved_content_library").insert({
        brokerage_id: approval.brokerage_id,
        approval_id: approval.id,
        content_category: approval.metadata.content_type,
        content_template: approval.description,
        allowed_channels: approval.metadata.distribution_channels,
        allowed_lead_types: [approval.metadata.target_audience],
        expires_at: expiresAt,
        created_by: data.reviewerId,
      })
      // A refused write here means the approved content is NOT in the library the
      // send path checks against. Reported, never swallowed — a compliance
      // library that silently failed to record an approval is the failure mode
      // this whole module exists to prevent.
      if (libraryError) {
        throw new Error(`[ComplianceMonitoring] Approved content could not be recorded in the library: ${libraryError.message}`)
      }
    }
  }

  revalidatePath("/dashboard/compliance")
  return { success: true }
}

// TOMBSTONE (§1 keep-one, lane E2 2026-08-28) —
// `logCommunicationWithComplianceService` deleted with its only caller, the
// app/actions/compliance-monitoring.ts wrapper (zero callers outside the
// importer-less the actions barrel (app/actions/index, deleted this wave) barrel). SURVIVOR:
// lib/services/communication.service.tsx:logCommunication — the
// communication_audit_log writer real sends reach. Merged onto the survivor
// before deleting: lead_temperature + was_approved_content on the audit row,
// and the cold-lead channel rule (compliance_passed=false + a
// compliance_flags `cold_lead_channel_violation` row when a cold lead is
// reached outside email/print) — the exact columns the daily compliance
// cron's cold-lead and unapproved-content sweeps read.

export async function getApprovedContentLibraryService(filters?: {
  category?: string
  channel?: string
  leadType?: string
}) {
  const supabase = await createClient()

  let query = supabase
    .from("approved_content_library")
    // approved_content_library has no foreign key to activities (its FKs: brokerages, users), so the former `activities(*)`
    // embed was refused whole (PGRST200) and the error branch below answered [] for everyone.
    .select("*")
    .eq("is_active", true)

  if (filters?.category) {
    query = query.eq("content_category", filters.category)
  }

  if (filters?.channel) {
    query = query.contains("allowed_channels", [filters.channel])
  }

  if (filters?.leadType) {
    query = query.contains("allowed_lead_types", [filters.leadType])
  }

  const { data, error } = await query.order("created_at", { ascending: false })

  if (error) {
    console.error("[ComplianceMonitoring] Error fetching approved content:", error)
    return []
  }

  return data || []
}

export async function getPendingApprovalsService() {
  const supabase = await createClient()

  // Resolve brokerage_id from session — never trust caller-supplied value
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data: userData } = await supabase
    .from("users")
    .select("brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  const brokerageId = userData?.brokerage_id
  if (!brokerageId) return []

  const { data, error } = await supabase
    .from("activities")
    .select("*")
    .eq("activity_type", "content.approval")
    .eq("brokerage_id", brokerageId)
    .in("status", ["pending", "needs_revision"])
    .order("created_at", { ascending: true })

  if (error) {
    console.error("[ComplianceMonitoring] Error fetching pending approvals:", error)
    return []
  }

  return data || []
}

export async function getComplianceViolationsService(agentId?: string, userId?: string) {
  const supabase = await createClient()

  // Resolve brokerage_id from session — never trust caller-supplied value
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data: userData } = await supabase
    .from("users")
    .select("brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  const brokerageId = userData?.brokerage_id
  if (!brokerageId) return []

  let query = supabase
    .from("compliance_flags")
    .select(`*, users (id, first_name, last_name, email)`)
    .eq("brokerage_id", brokerageId)
    .order("detected_at", { ascending: false })

  if (agentId) {
    query = query.eq("agent_id", agentId)
  }

  if (userId) {
    query = query.eq("user_id", userId)
  }

  const { data, error } = await query.limit(100)

  if (error) {
    console.error("[ComplianceMonitoring] Error fetching compliance violations:", error)
    return []
  }

  return data || []
}

export async function generateComplianceReportService(filters: {
  startDate: string
  endDate: string
  agentId?: string
  userId?: string
}) {
  const supabase = await createClient()

  let logsQuery = supabase
    .from("communication_audit_log")
    .select("*")
    .gte("sent_at", filters.startDate)
    .lte("sent_at", filters.endDate)

  if (filters.agentId) logsQuery = logsQuery.eq("agent_id", filters.agentId)
  if (filters.userId)  logsQuery = logsQuery.eq("user_id", filters.userId)

  // supabase-js RESOLVES a failed query with { data: null, error }. Both reads
  // below used to drop the error, so an unreadable communication_audit_log or
  // compliance_flags produced "0 communications, 0 violations" — which this
  // report then presents as a clean brokerage. A compliance report that cannot
  // read its sources must say so; silence here is the most dangerous kind.
  const { data: logs, error: logsError } = await logsQuery

  let violationsQuery = supabase
    .from("compliance_flags")
    .select("*")
    .gte("detected_at", filters.startDate)
    .lte("detected_at", filters.endDate)

  if (filters.agentId) violationsQuery = violationsQuery.eq("agent_id", filters.agentId)
  if (filters.userId)  violationsQuery = violationsQuery.eq("user_id", filters.userId)

  const { data: violations, error: violationsError } = await violationsQuery

  const unreadable = [
    logsError ? `communications (${logsError.message})` : null,
    violationsError ? `violations (${violationsError.message})` : null,
  ].filter(Boolean) as string[]

  return {
    /**
     * Non-empty when a source could not be read. Every count below is then a
     * FLOOR over whatever did load, not a finding — render this before them.
     */
    unreadableSources: unreadable,
    totalCommunications: logs?.length || 0,
    compliantCommunications: logs?.filter((l) => l.compliance_check_passed).length || 0,
    totalViolations: violations?.length || 0,
    criticalViolations: violations?.filter((v) => v.severity === "critical").length || 0,
    violationsByType:
      violations?.reduce((acc: Record<string, number>, v) => {
        acc[v.violation_type] = (acc[v.violation_type] || 0) + 1
        return acc
      }, {} as Record<string, number>) || {},
    communicationsByChannel:
      logs?.reduce((acc: Record<string, number>, l) => {
        acc[l.communication_type] = (acc[l.communication_type] || 0) + 1
        return acc
      }, {} as Record<string, number>) || {},
    // `?? true` here asserted cold-lead channel compliance from a null read —
    // an unreadable log claimed a clean record. null means "not established".
    coldLeadChannelCompliance: logsError
      ? null
      : (logs
          ?.filter((l) => l.lead_temperature === "cold")
          .every((l) => ["email", "print"].includes(l.communication_type)) ?? true),
  }
}
