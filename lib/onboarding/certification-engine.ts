// lib/onboarding/certification-engine.ts
// VIP Real Estate AI OS — Layer 11
// Certification Engine for Training Progress Tracker
//
// This module handles certification eligibility checks, awarding certifications,
// and completing onboarding when all required certifications are earned.

import { documentOpenHref } from "@/lib/storage/signed-doc-url"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { KernelEvent } from "@/lib/kernel/events"
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import { transitionLifecycle } from "@/lib/kernel/lifecycle"
import type { EntityType } from "@/lib/kernel/types"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

// ─── Types ───────────────────────────────────────────────────────────────────

export interface CertificationEligibilityResult {
  eligible: boolean
  missingRequirements: string[]
}

export interface AwardCertificationResult {
  success: boolean
  certId?: string
  error?: string
}

// ─── Required Onboarding Certifications ──────────────────────────────────────

const REQUIRED_ONBOARDING_CERTS = [
  'Platform Fundamentals',
  'Compliance Basics',
  'Lead Management Essentials',
]

// ─── Certification Eligibility Checks ────────────────────────────────────────

export async function checkCertificationEligibility(
  certName: string,
  agentId: string,
  brokerageId: string
): Promise<CertificationEligibilityResult> {
  const supabase = createServiceClient()
  const missingRequirements: string[] = []

  // Check if already awarded. Tenant-scoped like the INSERT that creates these
  // rows (line 336) — without it, another brokerage's award for the same agent
  // id would read as "already awarded" and refuse this one.
  const { data: existingCert } = await supabase
    .from('agent_certifications')
    .select('id')
    .eq('brokerage_id', brokerageId)
    .eq('agent_id', agentId)
    .eq('certification_name', certName)
    .maybeSingle()

  if (existingCert) {
    return { eligible: false, missingRequirements: ['Certification already awarded'] }
  }

  switch (certName) {
    case 'Platform Fundamentals':
      return checkPlatformFundamentalsEligibility(agentId, brokerageId, supabase, missingRequirements)

    case 'Compliance Basics':
      return checkComplianceBasicsEligibility(agentId, brokerageId, supabase, missingRequirements)

    case 'Lead Management Essentials':
      return checkLeadManagementEligibility(agentId, brokerageId, supabase, missingRequirements)

    default:
      return { eligible: false, missingRequirements: [`Unknown certification: ${certName}`] }
  }
}

async function checkPlatformFundamentalsEligibility(
  agentId: string,
  brokerageId: string,
  supabase: ReturnType<typeof createServiceClient>,
  missingRequirements: string[]
): Promise<CertificationEligibilityResult> {
  // Requirement 1: all REQUIRED system-setup onboarding steps completed.
  // This asked for category 'platform_tour', which onboarding_steps.category
  // does not admit (system_setup|training|practice|compliance|certification).
  // It matched zero steps, and "all zero of them are done" is vacuously true —
  // so this requirement never gated anything. 'system_setup' is the bucket the
  // real setup steps live in.
  const { data: platformTourSteps } = await supabase
    .from('onboarding_steps')
    .select('id, step_key, step_name')
    .or(`brokerage_id.is.null,brokerage_id.eq.${brokerageId}`)
    .eq('category', 'system_setup')
    .eq('required', true)

  if (platformTourSteps && platformTourSteps.length > 0) {
    const { data: completedSteps } = await supabase
      .from('agent_step_completions')
      .select('step_id')
      .eq('agent_id', agentId)
      .eq('completed', true)

    const completedIds = new Set((completedSteps || []).map(s => s.step_id))

    for (const step of platformTourSteps) {
      if (!completedIds.has(step.id)) {
        missingRequirements.push(`Complete step: ${step.step_name || step.step_key}`)
      }
    }
    await requireAttachedQuizzesPassed(supabase, agentId, platformTourSteps.map(s => s.id), missingRequirements)
  }

  // Requirement 2: All required platform_tour training videos watched >= 90%
  const { data: platformVideos } = await supabase
    .from('training_videos')
    .select('id, title')
    .or(`brokerage_id.is.null,brokerage_id.eq.${brokerageId}`)
    .eq('category', 'platform_tour')
    .eq('is_required', true)

  if (platformVideos && platformVideos.length > 0) {
    const { data: videoProgress } = await supabase
      .from('video_completion_tracking')
      .select('training_video_id, percent_watched')
      .eq('agent_id', agentId)
      .in('training_video_id', platformVideos.map(v => v.id))

    const progressMap = new Map((videoProgress || []).map(v => [v.training_video_id, v.percent_watched]))

    for (const video of platformVideos) {
      const progress = progressMap.get(video.id) || 0
      if (progress < 90) {
        missingRequirements.push(`Watch video: ${video.title} (${Math.round(progress)}% complete, 90% required)`)
      }
    }
  }

  return {
    eligible: missingRequirements.length === 0,
    missingRequirements,
  }
}

/**
 * WAVE 155 (lane 155C — owner R1: "course needs to complete with quiz with acceptable passing %"). A certification whose
 * steps carry an onboarding quiz is NOT earned by completing steps and watching videos (the watch percentage is self-posted):
 * every attached quiz must hold a STORED attempt (agent_quiz_attempts, written only by the server grader submitQuizAttempt)
 * whose score meets the quiz's own passing_score (resolveCoursePassingScore — the canonical 80 when the field is unusable).
 * The stored `passed` flag is not trusted alone; the score is re-checked against the bar. A quiz with no valid question is
 * NEVER an automatic pass — the certification says it cannot be completed yet. A refused read fails CLOSED (a missing
 * requirement), never as "nothing required". A step with no quiz attached keeps its existing evidence rule (owner decision
 * whether every certification must carry a quiz — lane 155C notes).
 */
export async function requireAttachedQuizzesPassed(
  supabase: ReturnType<typeof createServiceClient>,
  agentId: string,
  stepIds: string[],
  missingRequirements: string[],
): Promise<void> {
  if (stepIds.length === 0) return
  const { data: quizzes, error: quizErr } = await supabase
    .from('onboarding_quizzes')
    .select('id, quiz_name, passing_score, questions')
    .in('step_id', stepIds)
  if (quizErr) { missingRequirements.push(`Quiz requirements could not be checked (${quizErr.message}) — try again`); return }
  const { resolveCoursePassingScore } = await import('@/lib/academy/quiz')
  for (const quiz of (quizzes ?? []) as Array<{ id: string; quiz_name: string | null; passing_score: unknown; questions: unknown }>) {
    const name = quiz.quiz_name || 'onboarding'
    const valid = Array.isArray(quiz.questions) && quiz.questions.some((q) => !!q && typeof q === 'object' && (q as Record<string, unknown>).id != null && 'correctAnswer' in (q as Record<string, unknown>))
    if (!valid) { missingRequirements.push(`The ${name} quiz has no valid questions yet, so this certification cannot be completed`); continue }
    const bar = resolveCoursePassingScore(quiz)
    const { data: passing, error: attemptErr } = await supabase
      .from('agent_quiz_attempts')
      .select('id')
      .eq('agent_id', agentId)
      .eq('quiz_id', quiz.id)
      .gte('score', bar)
      .limit(1)
    if (attemptErr) { missingRequirements.push(`Your ${name} quiz attempts could not be read (${attemptErr.message}) — try again`); continue }
    if ((passing ?? []).length === 0) missingRequirements.push(`Pass the ${name} quiz (${bar}% required)`)
  }
}

async function checkComplianceBasicsEligibility(
  agentId: string,
  brokerageId: string,
  supabase: ReturnType<typeof createServiceClient>,
  missingRequirements: string[]
): Promise<CertificationEligibilityResult> {
  // Requirement 1: fair_housing_ack and tcpa_ack steps completed
  const requiredComplianceSteps = ['fair_housing_ack', 'tcpa_ack']
  
  const { data: complianceSteps } = await supabase
    .from('onboarding_steps')
    .select('id, step_key, step_name')
    .or(`brokerage_id.is.null,brokerage_id.eq.${brokerageId}`)
    .in('step_key', requiredComplianceSteps)

  if (complianceSteps && complianceSteps.length > 0) {
    const { data: completedSteps } = await supabase
      .from('agent_step_completions')
      .select('step_id')
      .eq('agent_id', agentId)
      .eq('completed', true)
      .in('step_id', complianceSteps.map(s => s.id))

    const completedIds = new Set((completedSteps || []).map(s => s.step_id))

    for (const step of complianceSteps) {
      if (!completedIds.has(step.id)) {
        missingRequirements.push(`Complete acknowledgment: ${step.step_name || step.step_key}`)
      }
    }
    await requireAttachedQuizzesPassed(supabase, agentId, complianceSteps.map(s => s.id), missingRequirements)
  } else {
    // If steps don't exist, still mark as requirements
    missingRequirements.push('Complete Fair Housing acknowledgment')
    missingRequirements.push('Complete TCPA acknowledgment')
  }

  // Requirement 2: All required compliance training videos complete
  const { data: complianceVideos } = await supabase
    .from('training_videos')
    .select('id, title')
    .or(`brokerage_id.is.null,brokerage_id.eq.${brokerageId}`)
    .eq('category', 'compliance')
    .eq('is_required', true)

  if (complianceVideos && complianceVideos.length > 0) {
    const { data: videoProgress } = await supabase
      .from('video_completion_tracking')
      .select('training_video_id, percent_watched')
      .eq('agent_id', agentId)
      .in('training_video_id', complianceVideos.map(v => v.id))

    const progressMap = new Map((videoProgress || []).map(v => [v.training_video_id, v.percent_watched]))

    for (const video of complianceVideos) {
      const progress = progressMap.get(video.id) || 0
      if (progress < 90) {
        missingRequirements.push(`Watch video: ${video.title} (${Math.round(progress)}% complete)`)
      }
    }
  }

  return {
    eligible: missingRequirements.length === 0,
    missingRequirements,
  }
}

async function checkLeadManagementEligibility(
  agentId: string,
  brokerageId: string,
  supabase: ReturnType<typeof createServiceClient>,
  missingRequirements: string[]
): Promise<CertificationEligibilityResult> {
  // Requirement 1: All required lead_management training videos complete
  const { data: leadVideos } = await supabase
    .from('training_videos')
    .select('id, title')
    .or(`brokerage_id.is.null,brokerage_id.eq.${brokerageId}`)
    .eq('category', 'lead_management')
    .eq('is_required', true)

  if (leadVideos && leadVideos.length > 0) {
    const { data: videoProgress } = await supabase
      .from('video_completion_tracking')
      .select('training_video_id, percent_watched')
      .eq('agent_id', agentId)
      .in('training_video_id', leadVideos.map(v => v.id))

    const progressMap = new Map((videoProgress || []).map(v => [v.training_video_id, v.percent_watched]))

    for (const video of leadVideos) {
      const progress = progressMap.get(video.id) || 0
      if (progress < 90) {
        missingRequirements.push(`Watch video: ${video.title} (${Math.round(progress)}% complete)`)
      }
    }
  }

  // NOTE — the former "pass the Lead Management Essentials course" requirement
  // read training_courses + agent_courses. Those tables are seed-only: nothing
  // in the app ever WRITES agent_courses (the course-taking runtime was never
  // built — superseded by the learning_modules / learning_assignments rail), so
  // agent_courses.status could never become 'passed'. That made this the ONE
  // permanently-unsatisfiable gate on a REQUIRED onboarding cert, which in turn
  // made completeOnboarding() unreachable for every agent (all three required
  // certs must be awarded). The live, writeable gate for lead-management
  // competency is the required training_videos above (same pattern as the
  // Platform Fundamentals and Compliance Basics certs); that is now the sole
  // requirement, so the certification — and onboarding completion — is earnable.

  return {
    eligible: missingRequirements.length === 0,
    missingRequirements,
  }
}

// ─── Award Certification ─────────────────────────────────────────────────────

export async function awardCertification(
  certName: string,
  agentId: string,
  brokerageId: string,
  issuedBy?: string
): Promise<AwardCertificationResult> {
  const supabase = createServiceClient()

  // 1. Verify eligibility (re-check server-side, never trust client)
  const eligibility = await checkCertificationEligibility(certName, agentId, brokerageId)
  
  if (!eligibility.eligible) {
    return {
      success: false,
      error: `Not eligible for certification. Missing: ${eligibility.missingRequirements.join(', ')}`,
    }
  }

  // 2. Render + store the certificate PDF through the real document rail
  // (pdf-lib composition → `documents` storage bucket → public URL — same rail
  // as board packets in lib/kernel/board-packet.ts). A render/upload failure
  // stores certificate_url = null (readers render "awarded, no download") —
  // an honest gap, never a dead link.
  const issuedAt = new Date()
  let certificateUrl: string | null = null
  try {
    // IDENTITY CLASS (m357). agentId is an AGENTS id — every other query in this
    // file filters agents-class tables with it, and its caller resolves to one
    // in all branches. This looked the NAME up in `users` BY that id, matched
    // nothing, and fell through to the literal string 'Agent'. The certificate
    // PDF — the artifact the agent frames and shows a client — was issued to
    // "Agent". Read the users row THROUGH the agents row.
    const [{ data: agentUserRow }, { data: brokerage }] = await Promise.all([
      supabase.from('agents').select('users(first_name, last_name)').eq('id', agentId).maybeSingle(),
      supabase.from('brokerages').select('name').eq('id', brokerageId).maybeSingle(),
    ])
    const agentUser = (agentUserRow as { users?: { first_name?: string; last_name?: string } | null } | null)?.users ?? null
    const agentName = agentUser
      ? `${agentUser.first_name ?? ''} ${agentUser.last_name ?? ''}`.trim() || 'Agent'
      : 'Agent'

    const { renderCertificatePdf } = await import('./certificate-pdf')
    const pdf = await renderCertificatePdf({
      agentName,
      certName,
      brokerageName: brokerage?.name ?? 'Brokerage',
      issuedAt,
    })

    const slug = certName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    const path = `certificates/${brokerageId}/${agentId}/${slug}-${issuedAt.getTime()}.pdf`
    const { error: uploadError } = await supabase.storage
      .from('documents')
      .upload(path, Buffer.from(pdf), { contentType: 'application/pdf', upsert: true })
    if (uploadError) {
      console.error('[CertificationEngine] Certificate PDF upload failed (certificate_url will be null):', uploadError)
    } else {
      // `documents` is a document-class bucket (it also holds board packets,
      // offer attachments and signed listing agreements), so a getPublicUrl here
      // both leaks by class and STOPS RESOLVING the moment the bucket is flipped
      // private. Signed via the ONE issuer; honest null when it cannot be signed
      // (certificate_url is already nullable and the callers handle null).
      const { issueBucketObjectUrl } = await import('@/lib/storage/document-buckets')
      const issued = await issueBucketObjectUrl(supabase as never, { bucket: 'documents', objectPath: path })
      if (issued.ok) {
        certificateUrl = issued.url
      } else {
        console.error('[CertificationEngine] certificate URL not issued (certificate_url will be null):', issued.reason)
        certificateUrl = null
      }
    }
  } catch (err) {
    console.error('[CertificationEngine] Certificate PDF generation failed (certificate_url will be null):', err)
  }

  // 3. Insert certification record
  const { data: cert, error: insertError } = await supabase
    .from('agent_certifications')
    .insert({
      agent_id: agentId,
      brokerage_id: brokerageId,
      certification_name: certName,
      cert_type: 'onboarding',
      issued_at: issuedAt.toISOString(),
      issued_by: issuedBy || null,
      certificate_url: certificateUrl,
    })
    .select('id')
    .single()

  if (insertError) {
    console.error('[CertificationEngine] Error inserting certification:', insertError)
    return { success: false, error: insertError.message }
  }

  // 4. Fire kernel event
  await processKernelEvent({
    event: KernelEvent.CERTIFICATION_AWARDED,
    brokerageId,
    entityType: 'agent_certification',
    entityId: cert.id,
  }).catch(err => {
    console.error('[CertificationEngine] Notification processing failed (non-blocking):', err)
  })

  // 4b. MULTI-MANAGER HANDOFF — a newly-earned credential is marketable social proof. The Recruiting
  // Manager (owns certifications) hands it to the Campaign Orchestrator (content/social owner), who
  // proposes a GATED "congrats on your certification" social post. entityId = certId so each award is a
  // distinct signal; nothing auto-publishes. Best-effort — the cert award never fails on the handoff.
  try {
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    await publishManagerSignal({
      brokerageId, fromManager: "recruiting_manager", toManager: "campaign_orchestrator",
      signalType: "certification_issued",
      message: `An agent earned the ${certName} certification — marketable social proof.`,
      entityType: "agent_certification", entityId: cert.id,
      payload: { certId: cert.id, agentId, certName },
    }, supabase)
  } catch (err) {
    console.error("[CertificationEngine] certification_issued handoff failed (non-blocking):", err)
  }

  // 5. Check if all required onboarding certs are now awarded
  const { data: allCerts } = await supabase
    .from('agent_certifications')
    .select('certification_name')
    .eq('brokerage_id', brokerageId)
    .eq('agent_id', agentId)
    .eq('cert_type', 'onboarding')

  const awardedCertNames = new Set((allCerts || []).map(c => c.certification_name))
  const allRequiredAwarded = REQUIRED_ONBOARDING_CERTS.every(name => awardedCertNames.has(name))

  // 6. If all required certs earned, complete onboarding
  if (allRequiredAwarded) {
    await completeOnboarding(agentId, brokerageId)
  }

  return { success: true, certId: cert.id }
}

// ─── Complete Onboarding ─────────────────────────────────────────────────────

export async function completeOnboarding(
  agentId: string,
  brokerageId: string
): Promise<void> {
  const supabase = createServiceClient()

  // 1. Get the agent_onboarding record
  const { data: onboarding } = await supabase
    .from('agent_onboarding')
    .select('id, status')
    .eq('agent_id', agentId)
    .eq('brokerage_id', brokerageId)
    .maybeSingle()

  if (!onboarding) {
    console.error('[CertificationEngine] No agent_onboarding record found')
    return
  }

  // Guard: Don't complete if already completed
  if (onboarding.status === 'completed') {
    console.log('[CertificationEngine] Onboarding already completed, skipping')
    return
  }

  const previousState = onboarding.status || 'in_progress'

  // 2. Update agent_onboarding — THE completion. A refused write must not go on to
  // announce completion (lifecycle + kernel event) for a record still in progress.
  const { error: onboardingDoneErr } = await supabase
    .from('agent_onboarding')
    .update({
      certification_achieved: true,
      certified_at: new Date().toISOString(),
      status: 'completed',
      completion_percentage: 100,
      updated_at: new Date().toISOString(),
    })
    .eq('id', onboarding.id)
  if (onboardingDoneErr) {
    console.error(`[CertificationEngine] agent_onboarding completion REFUSED for agent ${agentId} — completion not announced: ${onboardingDoneErr.message}`)
    return
  }

  // 3. Update agents.onboarding_status
  // IDENTITY CLASS. agentId is an AGENTS id everywhere else in this file —
  // agent_certifications, agent_step_completions and video_completion_tracking
  // all key on it, and line ~289 reads `agents WHERE id = agentId`. This one
  // matched on user_id, so it updated no row: certification completed and the
  // agent's onboarding_status silently stayed where it was.
  const { error: agentStatusErr } = await supabase
    .from('agents')
    .update({
      onboarding_status: 'completed',
      updated_at: new Date().toISOString(),
    })
    .eq('id', agentId)
  if (agentStatusErr) console.error(`[CertificationEngine] agents.onboarding_status NOT set for ${agentId}: ${agentStatusErr.message}`)

  // 4. Transition lifecycle (only once, check prevents duplicate)
  await transitionLifecycle({
    brokerageId,
    entityType: 'agent_onboarding_machine' as EntityType,
    entityId: onboarding.id,
    fromState: previousState,
    toState: 'completed',
    actorUserId: agentId,
    eventType: 'onboarding_completed',
    metadata: {
      certification_achieved: true,
      completed_at: new Date().toISOString(),
    },
  }).catch(err => {
    console.error('[CertificationEngine] Lifecycle transition failed:', err)
  })

  // 5. Fire kernel event
  await processKernelEvent({
    event: KernelEvent.ONBOARDING_COMPLETED,
    brokerageId,
    entityType: 'agent_onboarding',
    entityId: onboarding.id,
  }).catch(err => {
    console.error('[CertificationEngine] Onboarding completed notification failed:', err)
  })

  // 6. Get agent details for admin notification. Same class rule as the
  // certificate above (m357): agentId is an AGENTS id, so the users row is read
  // THROUGH agents. Keyed directly it matched nothing, and the brokerage admins
  // were told that "Agent" had completed onboarding.
  const { data: agentRowForNotify } = await supabase
    .from('agents')
    .select('users(first_name, last_name)')
    .eq('id', agentId)
    .maybeSingle()

  const agent = (agentRowForNotify as { users?: { first_name?: string; last_name?: string } | null } | null)?.users ?? null
  const agentName = agent ? `${agent.first_name ?? ''} ${agent.last_name ?? ''}`.trim() || 'Agent' : 'Agent'

  // 7. Create notification for brokerage admins
  const { data: admins } = await supabase
    .from('users')
    .select('id')
    .eq('brokerage_id', brokerageId)
    .in('user_type', [...BROKERAGE_FINANCE_ADMIN_USER_TYPES])

  for (const admin of admins || []) {
    await sentinelWrite(supabase, supabase.from('notifications').insert({
      user_id: admin.id,
      brokerage_id: brokerageId,
      type: 'onboarding_completed',
      entity_type: 'agent_onboarding',
      entity_id: onboarding.id,
      title: 'Agent Onboarding Complete',
      body: `${agentName} has completed onboarding and is ready to start.`,
      is_read: false,
    }), { table: "notifications", flow: "certification_engine_notify", brokerageId: brokerageId, reason: "in-app notification — a lost row is a missed bell, never the business write it follows" })
  }

  console.log(`[CertificationEngine] Onboarding completed for agent ${agentId}`)
}

// ─── Get Certification Status ────────────────────────────────────────────────

export async function getCertificationStatus(
  agentId: string,
  brokerageId: string
): Promise<{
  certifications: Array<{
    name: string
    awarded: boolean
    issuedAt?: string
    certId?: string
    certificateUrl?: string
  }>
  allRequiredAwarded: boolean
}> {
  const supabase = createServiceClient()

  // `brokerageId` was accepted and never read. The caller
  // (app/actions/onboarding/progress.ts:255) resolves `targetBrokerageId` from
  // the SESSION and hands it here, and the client below is
  // `createServiceClient()` — RLS off — so the tenant it resolved was the one
  // thing NOT applied to the read. agent_certifications.brokerage_id is live
  // (scripts/schema-snapshot.ts) and the awarding path in this same file stamps
  // it, so the predicate matches the rows this engine writes.
  const { data: certs } = await supabase
    .from('agent_certifications')
    .select('id, certification_name, issued_at, certificate_url')
    .eq('brokerage_id', brokerageId)
    .eq('agent_id', agentId)
    .eq('cert_type', 'onboarding')

  const awardedMap = new Map((certs || []).map(c => [c.certification_name, c]))

  const certifications = REQUIRED_ONBOARDING_CERTS.map(name => {
    const cert = awardedMap.get(name)
    return {
      name,
      awarded: !!cert,
      issuedAt: cert?.issued_at,
      certId: cert?.id,
      certificateUrl: documentOpenHref(cert?.certificate_url) ?? undefined,
    }
  })

  const allRequiredAwarded = certifications.every(c => c.awarded)

  return { certifications, allRequiredAwarded }
}

// ─── WAVE 156 (lane 156K) — WATCH CREDIT: the 90% a certification reads is the SERVER's, never the browser's ───────────
//
// The three certifications above read video_completion_tracking.percent_watched >= 90, and Lead Management Essentials reads
// NOTHING else — so whatever wrote that column decided a CERTIFICATION_EARNED award (lib/gamification/award-points.ts). The
// one writer, app/api/onboarding/training/progress/route.ts, stored the percentWatched the browser POSTed: one request with
// percentWatched 100 completed a required video, and a handful of them earned the certificate and its points. A plain video
// with no quiz attached IS legitimately complete at 90% watched (a training_videos row carries no quiz; a course with a quiz is
// a learning_modules row, completed only by the persisted graded pass in lib/academy/course-completion.ts) — what was wrong is
// WHO measured the 90%.
//
// The rule: watch time is credited only as wall-clock time passes between the server's own recorded writes. Each write may add
// at most (seconds since the previous write, capped at MAX_CREDITED_GAP_SECONDS) × MAX_PLAYBACK_RATE seconds of the video, never
// more than the browser claims, never less than what was already credited. So 90% of a video cannot be credited in less than
// 0.9 × duration ÷ MAX_PLAYBACK_RATE seconds of real playback pings, and a long idle gap buys at most one capped step. A video
// whose duration is unknown cannot be measured, so nothing beyond what was already credited is (fail closed).
// @proofSeam PURE — scripts/wave156-k-guard.ts drives it through the route and directly.

/** The completion bar every reader of percent_watched uses (the literals above say the same number). */
export const VIDEO_WATCH_COMPLETE_PERCENT = 90
/** The fastest playback the player offers. Credit never outruns real time at this speed. */
export const MAX_PLAYBACK_RATE = 2
/** A gap between two writes longer than this (a closed tab, a paused video) earns no more than this. */
export const MAX_CREDITED_GAP_SECONDS = 30

export interface WatchCreditInput {
  /** training_videos.duration_seconds, read by the server — never a client value. */
  durationSeconds: number | null | undefined
  /** What the browser claims (0–100). */
  claimedPercent: number
  /** The server's own last write for this agent + video, or null when this is the first. */
  prior: { percentWatched: number | null | undefined; lastWriteAt: string | null | undefined } | null
  now: Date
}

export function creditWatchProgress(input: WatchCreditInput): { creditedPercent: number; measurable: boolean } {
  const priorPct = Math.max(0, Math.min(100, Number(input.prior?.percentWatched ?? 0) || 0))
  const duration = Number(input.durationSeconds)
  if (!Number.isFinite(duration) || duration <= 0) return { creditedPercent: priorPct, measurable: false }
  if (!input.prior) return { creditedPercent: 0, measurable: true }
  const last = Date.parse(String(input.prior.lastWriteAt ?? ""))
  const gapSeconds = Number.isNaN(last) ? 0 : Math.max(0, Math.min(MAX_CREDITED_GAP_SECONDS, (input.now.getTime() - last) / 1000))
  const ceiling = priorPct + (gapSeconds * MAX_PLAYBACK_RATE * 100) / duration
  const claimed = Math.max(0, Math.min(100, Number(input.claimedPercent) || 0))
  return { creditedPercent: Math.max(priorPct, Math.min(claimed, ceiling, 100)), measurable: true }
}
