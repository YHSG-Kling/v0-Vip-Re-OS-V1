// lib/kernel/agent-onboarding.ts
// Kernel module for agent onboarding dashboard, step completion, and step management.
// No UI code. No any types. No default exports.
// Access gate: agents can only access their own onboarding;
// admin/broker/superadmin can access any agent within their brokerage.

import { createClient } from "@/lib/supabase/server"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { requireUserRowContext as requireUserContext } from "@/lib/auth/require-caller"

// ─── TYPES ────────────────────────────────────────────────────────────────────

export type OnboardingStatus = "in_progress" | "completed" | "paused"

export type OnboardingStepRow = {
  id: string
  brokerage_id: string | null
  day_number: number
  step_order: number
  step_key: string
  step_name: string
  category: "system_setup" | "training" | "practice" | "compliance" | "certification"
  required: boolean
  estimated_minutes: number | null
  video_url: string | null
  instructions: string | null
  success_criteria: Record<string, unknown> | null
}

export type AgentOnboardingRow = {
  id: string
  brokerage_id: string
  agent_id: string
  start_date: string
  current_day: number
  status: OnboardingStatus
  completion_percentage: number
  certification_achieved: boolean
  certified_at: string | null
}

export type StepCompletionRow = {
  id: string
  brokerage_id: string
  agent_id: string
  step_id: string
  completed: boolean
  completed_at: string | null
  time_spent_minutes: number | null
  quiz_score: number | null
  notes: string | null
}

// ─── INTERNAL HELPERS ─────────────────────────────────────────────────────────

// TOMBSTONE: local requireUserContext merged onto lib/auth/require-caller.ts
// requireUserRowContext (imported above as `requireUserContext`) — §1/§6
// SAME BODY census round 3, 2026-09-09.

async function assertCanAccessAgent(params: {
  userId: string
  agentId: string
}): Promise<{ brokerageId: string }> {
  const { brokerageId, userType } = await requireUserContext(params.userId)
  if (userType === "agent") {
    const supabase = await createClient()
    const { data: agent, error } = await supabase
      .from("agents")
      .select("user_id")
      .eq("id", params.agentId)
      .single()

    if (error || !agent) throw new Error("Agent not found")
    if (agent.user_id !== params.userId) {
      throw new Error("Forbidden: cannot access other agents' onboarding")
    }
  } else if (!isAdminOrBroker({ user_type: userType })) {
    throw new Error("Forbidden: insufficient permissions")
  }
  return { brokerageId }
}

function resolveSteps(params: {
  globalSteps: OnboardingStepRow[]
  brokerageSteps: OnboardingStepRow[]
}): OnboardingStepRow[] {
  const stepMap = new Map<string, OnboardingStepRow>()

  for (const s of params.globalSteps) {
    stepMap.set(`${s.day_number}-${s.step_order}-${s.step_key}`, s)
  }
  for (const s of params.brokerageSteps) {
    stepMap.set(`${s.day_number}-${s.step_order}-${s.step_key}`, s)
  }

  return Array.from(stepMap.values()).sort((a, b) => {
    if (a.day_number !== b.day_number) return a.day_number - b.day_number
    return a.step_order - b.step_order
  })
}

function computeProgress(params: {
  steps: OnboardingStepRow[]
  completions: StepCompletionRow[]
}): { completionPercentage: number; nextCurrentDay: number } {
  const requiredSteps = params.steps.filter(s => s.required)
  const completedSet = new Set(
    params.completions.filter(c => c.completed).map(c => c.step_id)
  )

  const completedRequired = requiredSteps.filter(s => completedSet.has(s.id)).length
  const totalRequired = requiredSteps.length

  const completionPercentage =
    totalRequired > 0
      ? Math.round((completedRequired / totalRequired) * 100)
      : 0

  // current_day = first day that still has an incomplete required step
  for (let day = 1; day <= 7; day++) {
    const requiredForDay = requiredSteps.filter(s => s.day_number === day)
    const allDone = requiredForDay.every(s => completedSet.has(s.id))
    if (!allDone) return { completionPercentage, nextCurrentDay: day }
  }

  return { completionPercentage, nextCurrentDay: 7 }
}

// ─── EXPORTS ──────────────────────────────────────────────────────────────────

export async function getAgentOnboardingDashboard(params: {
  userId: string
  agentId: string
}): Promise<{
  onboarding: AgentOnboardingRow
  steps: OnboardingStepRow[]
  completions: StepCompletionRow[]
}> {
  const supabase = await createClient()
  const { brokerageId, userType } = await requireUserContext(params.userId)

  await assertCanAccessAgent({
    userId: params.userId,
    agentId: params.agentId,
  })

  // Ensure onboarding row exists
  let { data: onboarding, error: fetchError } = await supabase
    .from("agent_onboarding")
    .select("*")
    .eq("agent_id", params.agentId)
    .eq("brokerage_id", brokerageId)
    .single()

  if (fetchError || !onboarding) {
    const { error: insertError } = await supabase.from("agent_onboarding").insert({
      brokerage_id: brokerageId,
      agent_id: params.agentId,
      start_date: new Date().toISOString().split("T")[0],
      current_day: 1,
      status: "in_progress",
      completion_percentage: 0,
      certification_achieved: false,
      certified_at: null,
    })

    if (insertError) {
      throw new Error(`Failed to create onboarding record: ${insertError.message}`)
    }

    const { data: refetched, error: refetchError } = await supabase
      .from("agent_onboarding")
      .select("*")
      .eq("agent_id", params.agentId)
      .eq("brokerage_id", brokerageId)
      .single()

    if (refetchError || !refetched) {
      throw new Error("Failed to load onboarding record after insert")
    }

    onboarding = refetched
  }

  // Load global steps (brokerage_id is null)
  const { data: globalSteps, error: globalError } = await supabase
    .from("onboarding_steps")
    .select("*")
    .is("brokerage_id", null)

  if (globalError) throw new Error(`Failed to load global onboarding steps: ${globalError.message}`)

  // Load brokerage-specific steps
  const { data: brokerageSteps, error: brokerageError } = await supabase
    .from("onboarding_steps")
    .select("*")
    .eq("brokerage_id", brokerageId)

  if (brokerageError) throw new Error(`Failed to load brokerage onboarding steps: ${brokerageError.message}`)

  const steps = resolveSteps({
    globalSteps: (globalSteps ?? []) as OnboardingStepRow[],
    brokerageSteps: (brokerageSteps ?? []) as OnboardingStepRow[],
  })

  // Load completions for this agent
  const { data: completions, error: completionsError } = await supabase
    .from("agent_step_completions")
    .select("*")
    .eq("agent_id", params.agentId)
    .eq("brokerage_id", brokerageId)

  if (completionsError) throw new Error(`Failed to load step completions: ${completionsError.message}`)

  return {
    onboarding: onboarding as AgentOnboardingRow,
    steps,
    completions: (completions ?? []) as StepCompletionRow[],
  }
}

export async function completeAISessionStep(params: {
  userId: string
  agentId: string
  stepId: string
  data?: {
    timeSpentMinutes?: number
    quizScore?: number
    notes?: string
  }
}): Promise<void> {
  const supabase = await createClient()
  const { brokerageId, userType } = await requireUserContext(params.userId)

  await assertCanAccessAgent({
    userId: params.userId,
    agentId: params.agentId,
  })

  // R2C-13 (wave 159, lane 159X3): THE SERVER'S FIGURES ONLY. A step that carries an onboarding quiz is complete only when the
  // server grader (submitQuizAttempt → lib/academy/quiz.ts gradeQuiz) has STORED a passing attempt for it — the same rule the
  // certification check applies (lib/onboarding/certification-engine.ts requireAttachedQuizzesPassed, one function, two callers).
  // A browser-sent `quizScore` is no longer written: quiz_score is set only by the grader. A read that is refused refuses.
  {
    const { requireAttachedQuizzesPassed } = await import("@/lib/onboarding/certification-engine")
    const missing: string[] = []
    await requireAttachedQuizzesPassed(supabase as never, params.agentId, [params.stepId], missing)
    if (missing.length > 0) throw new Error(`This step is not complete yet: ${missing.join("; ")}.`)
  }

  const now = new Date().toISOString()

  const { error: upsertError } = await supabase
    .from("agent_step_completions")
    .upsert(
      {
        brokerage_id: brokerageId,
        agent_id: params.agentId,
        step_id: params.stepId,
        completed: true,
        completed_at: now,
        updated_at: now,
        ...(params.data?.timeSpentMinutes !== undefined && {
          time_spent_minutes: params.data.timeSpentMinutes,
        }),
        // quiz_score: never from the caller (R2C-13 above) — submitQuizAttempt writes it from the graded answers.
        ...(params.data?.notes !== undefined && {
          notes: params.data.notes,
        }),
      },
      { onConflict: "agent_id,step_id" }
    )

  if (upsertError) {
    throw new Error(`Failed to record step completion: ${upsertError.message}`)
  }

  // Recompute progress
  const { onboarding, steps, completions } = await getAgentOnboardingDashboard({
    userId: params.userId,
    agentId: params.agentId,
  })

  const { completionPercentage, nextCurrentDay } = computeProgress({ steps, completions })

  const isComplete = completionPercentage === 100
  // The PRIOR value, read before the update below — this is what makes the
  // award a one-time transition rather than a per-call top-up (see the award
  // block at the end of this function).
  const wasAlreadyComplete = onboarding.certification_achieved === true

  const { error: updateError } = await supabase
    .from("agent_onboarding")
    .update({
      completion_percentage: completionPercentage,
      current_day: nextCurrentDay,
      status: isComplete ? "completed" : "in_progress",
      certification_achieved: isComplete,
      certified_at: isComplete ? now : null,
      updated_at: now,
    })
    .eq("id", onboarding.id)
    .eq("brokerage_id", brokerageId)

  if (updateError) {
    throw new Error(`Failed to update onboarding progress: ${updateError.message}`)
  }

  // ── GAMIFICATION AWARD ON COMPLETION ──────────────────────────────────────
  // Merged onto this survivor from the deleted legacy twin
  // (app/actions/ai-agent-onboarding.ts:completeAISessionStep, tombstone at
  // that file). The legacy copy awarded POINT_VALUES.ONBOARDING_COMPLETED
  // atomically when its session hit 100%; this canonical copy reached 100% and
  // awarded NOTHING, which left `ONBOARDING_COMPLETED: 100`
  // (lib/gamification/award-points.ts:56) a constant with no writer anywhere in
  // the tree — an agent could finish the whole programme and the leaderboard
  // would not move.
  //
  // NOT ported from the legacy copy: the `agents.is_active = true` +
  // onboarding_status='completed' auto-activation. Activation is DELIBERATELY
  // the exam-gated admin act (app/actions/ai-agent-onboarding.ts:certifyAgent,
  // and lib/onboarding/certification-engine.ts which owns
  // agents.onboarding_status). Flipping an agent live on mere step completion
  // would walk straight around the exam gate.
  //
  // ONE-TIME. award_agent_points ADDS; it is not idempotent on
  // referenceType/referenceId. Every step completion after the last one still
  // computes 100%, so awarding on `isComplete` alone would top the agent up on
  // every re-save. `wasAlreadyComplete` is the prior certification_achieved,
  // so the award fires only on the false→true edge.
  //
  // WAVE 104 (lane 104E): the false→true edge now EMITS the canonical ONBOARDING_COMPLETED
  // (entity agent_onboarding — the reactor's rule resolves agent_onboarding.agent_id and awards
  // ONBOARDING_COMPLETED first-ever, lib/gamification/award-points.ts) instead of awarding here.
  // KernelEvent.ONBOARDING_COMPLETED had NO emitter in the tree (only the lifecycle.ts string map)
  // — so the reactor's manager signal and the award both now have their moment. TOMBSTONE: the
  // awardAgentPoints call that stood here — survivor lib/gamification/lifecycle-awards.ts via
  // lib/kernel/event-reactor.ts '(L6)'. Activation stays the exam-gated admin act (above).
  if (isComplete && !wasAlreadyComplete) {
    try {
      const { emitKernelEvent } = await import("@/lib/kernel/emit")
      const { KernelEvent } = await import("@/lib/kernel/events")
      const res = await emitKernelEvent({
        event: KernelEvent.ONBOARDING_COMPLETED,
        brokerageId,
        entityType: "agent_onboarding",
        entityId: onboarding.id,
        actorUserId: params.userId,
        agentId: params.agentId,
        metadata: { agent_id: params.agentId, completion_percentage: completionPercentage, certification: "pending_admin_certify" },
      })
      if (res.error) console.error(`[completeAISessionStep] ONBOARDING_COMPLETED did not emit for agent ${params.agentId} (the step completion already landed): ${res.error}`)
    } catch (err) {
      console.error(`[completeAISessionStep] ONBOARDING_COMPLETED emit threw for agent ${params.agentId} (the step completion already landed):`, err instanceof Error ? err.message : String(err))
    }
  }
}

export async function createOnboardingStepForBrokerage(params: {
  userId: string
  step: {
    day_number: number
    step_order: number
    step_key: string
    step_name: string
    category: OnboardingStepRow["category"]
    required: boolean
    estimated_minutes?: number | null
    video_url?: string | null
    instructions?: string | null
  }
}): Promise<{ id: string }> {
  const { brokerageId, userType } = await requireUserContext(params.userId)

  if (!isAdminOrBroker({ user_type: userType })) {
    throw new Error("Forbidden: insufficient permissions to create onboarding steps")
  }

  const supabase = await createClient()

  const { data: inserted, error } = await supabase
    .from("onboarding_steps")
    .insert({
      brokerage_id: brokerageId,
      day_number: params.step.day_number,
      step_order: params.step.step_order,
      step_key: params.step.step_key,
      step_name: params.step.step_name,
      category: params.step.category,
      required: params.step.required,
      estimated_minutes: params.step.estimated_minutes ?? null,
      video_url: params.step.video_url ?? null,
      instructions: params.step.instructions ?? null,
    })
    .select("id")
    .single()

  if (error) throw new Error(`Failed to create onboarding step: ${error.message}`)
  if (!inserted) throw new Error("Failed to create onboarding step: no row returned")

  return { id: inserted.id }
}

export async function updateOnboardingStepForBrokerage(params: {
  userId: string
  stepId: string
  updates: Partial<
    Pick<
      OnboardingStepRow,
      | "day_number"
      | "step_order"
      | "step_key"
      | "step_name"
      | "category"
      | "required"
      | "estimated_minutes"
      | "video_url"
      | "instructions"
    >
  >
}): Promise<void> {
  const { brokerageId, userType } = await requireUserContext(params.userId)

  if (!isAdminOrBroker({ user_type: userType })) {
    throw new Error("Forbidden: insufficient permissions to update onboarding steps")
  }

  const supabase = await createClient()

  // Verify the step belongs to this brokerage (never allow editing global steps where brokerage_id is null)
  const { data: existing, error: fetchError } = await supabase
    .from("onboarding_steps")
    .select("id, brokerage_id")
    .eq("id", params.stepId)
    .single()

  if (fetchError || !existing) throw new Error("Onboarding step not found")
  if (existing.brokerage_id === null) {
    throw new Error("Forbidden: cannot modify global onboarding steps")
  }
  if (existing.brokerage_id !== brokerageId) {
    throw new Error("Forbidden: step does not belong to your brokerage")
  }

  const { error } = await supabase
    .from("onboarding_steps")
    .update(params.updates)
    .eq("id", params.stepId)
    .eq("brokerage_id", brokerageId)

  if (error) throw new Error(`Failed to update onboarding step: ${error.message}`)
}

export async function deleteOnboardingStepForBrokerage(params: {
  userId: string
  stepId: string
}): Promise<void> {
  const { brokerageId, userType } = await requireUserContext(params.userId)

  if (!isAdminOrBroker({ user_type: userType })) {
    throw new Error("Forbidden: insufficient permissions to delete onboarding steps")
  }

  const supabase = await createClient()

  // Verify the step belongs to this brokerage (never allow deleting global steps)
  const { data: existing, error: fetchError } = await supabase
    .from("onboarding_steps")
    .select("id, brokerage_id")
    .eq("id", params.stepId)
    .single()

  if (fetchError || !existing) throw new Error("Onboarding step not found")
  if (existing.brokerage_id === null) {
    throw new Error("Forbidden: cannot delete global onboarding steps")
  }
  if (existing.brokerage_id !== brokerageId) {
    throw new Error("Forbidden: step does not belong to your brokerage")
  }

  const { error } = await supabase
    .from("onboarding_steps")
    .delete()
    .eq("id", params.stepId)
    .eq("brokerage_id", brokerageId)

  if (error) throw new Error(`Failed to delete onboarding step: ${error.message}`)
}

export async function listOnboardingSteps(params: {
  userId: string
}): Promise<OnboardingStepRow[]> {
  const { brokerageId, userType } = await requireUserContext(params.userId)

  if (!isAdminOrBroker({ user_type: userType })) {
    throw new Error("Forbidden: insufficient permissions to list onboarding steps")
  }

  const supabase = await createClient()

  const { data: globalSteps, error: globalError } = await supabase
    .from("onboarding_steps")
    .select("*")
    .is("brokerage_id", null)

  if (globalError) throw new Error(`Failed to load global onboarding steps: ${globalError.message}`)

  const { data: brokerageSteps, error: brokerageError } = await supabase
    .from("onboarding_steps")
    .select("*")
    .eq("brokerage_id", brokerageId)

  if (brokerageError) throw new Error(`Failed to load brokerage onboarding steps: ${brokerageError.message}`)

  return resolveSteps({
    globalSteps: (globalSteps ?? []) as OnboardingStepRow[],
    brokerageSteps: (brokerageSteps ?? []) as OnboardingStepRow[],
  })
}

// ─── QUIZ TYPES ────────────────────────────────────────────────────────────────

type QuizQuestion = {
  id: string
  correctAnswer: unknown
  [key: string]: unknown
}

/**
 * PURE — the SHAPE ADAPTER onto the one grader (lib/academy/quiz.ts gradeQuiz). Each onboarding question becomes a one-choice
 * module question whose correct index is 0; the learner's answer becomes 0 when it is `===` the stored correct answer (the
 * comparison this file always used), else -1 (wrong). A missing answer is wrong. Nothing about which answer is right is inferred.
 */
export function onboardingQuizAsModuleQuiz(questions: readonly QuizQuestion[], answers: Record<string, unknown>): { questions: Array<{ q: string; choices: string[]; correct_idx: number }>; answers: Record<number, number> } {
  const out: Record<number, number> = {}
  const qs = questions.map((question, i) => {
    out[i] = Object.prototype.hasOwnProperty.call(answers, question.id) && answers[question.id] === question.correctAnswer ? 0 : -1
    return { q: String(question.id), choices: ["correct"], correct_idx: 0 }
  })
  return { questions: qs, answers: out }
}

type QuizRow = {
  id: string
  step_id: string
  quiz_name: string
  passing_score: number
  questions: QuizQuestion[]
}

// ─── QUIZ FUNCTIONS ────────────────────────────────────────────────────────────

export async function getQuizForStep(params: {
  userId: string
  agentId: string
  stepId: string
}): Promise<{
  quizId: string
  quizName: string
  passingScore: number
  questions: Record<string, unknown>[]
} | null> {
  await assertCanAccessAgent({
    userId: params.userId,
    agentId: params.agentId,
  })

  const supabase = await createClient()

  const { data: quiz, error } = await supabase
    .from("onboarding_quizzes")
    .select("id, quiz_name, passing_score, questions")
    .eq("step_id", params.stepId)
    .maybeSingle()

  if (error) throw new Error(`Failed to load quiz for step: ${error.message}`)
  if (!quiz) return null

  return {
    quizId: quiz.id,
    quizName: quiz.quiz_name,
    passingScore: quiz.passing_score,
    questions: (quiz.questions as Record<string, unknown>[]) ?? [],
  }
}

export async function submitQuizAttempt(params: {
  userId: string
  agentId: string
  quizId: string
  answers: Record<string, unknown>
}): Promise<{
  score: number
  passed: boolean
  correctCount: number
  totalQuestions: number
  attemptNumber: number
  passingScore: number
  message: string
}> {
  const { brokerageId } = await assertCanAccessAgent({
    userId: params.userId,
    agentId: params.agentId,
  })

  const supabase = await createClient()

  // Load full quiz (questions + passing_score + step_id)
  const { data: quiz, error: quizError } = await supabase
    .from("onboarding_quizzes")
    .select("id, step_id, passing_score, questions")
    .eq("id", params.quizId)
    .single()

  if (quizError || !quiz) {
    throw new Error(`Quiz not found: ${quizError?.message ?? "no data"}`)
  }

  const questions = (quiz.questions as QuizQuestion[]) ?? []

  // ONE GRADER (wave 155, lane 155K — carry-in from 155C; CLAUDE.md §6). TOMBSTONE: this file's own scorer
  // (`answers[q.id] === q.correctAnswer`, counted here, `score >= quiz.passing_score`) is GONE. SURVIVOR: lib/academy/quiz.ts
  // gradeQuiz, through onboardingQuizAsModuleQuiz below (the shape adapter: an onboarding question is keyed by id and its
  // correct answer is any value; the adapter keeps that exact `===` comparison per question and hands gradeQuiz the result),
  // with the threshold from resolveCoursePassingScore (the quiz row's own passing_score when it is a real rule, else 80).
  // Two behaviors move, both STRICTER: a quiz with no questions never passes (it passed before when passing_score <= 0), and an
  // out-of-range passing_score (≤ 0, > 100) no longer passes everything — it falls back to the canonical 80.
  const { gradeQuiz, resolveCoursePassingScore } = await import("@/lib/academy/quiz")
  const adapted = onboardingQuizAsModuleQuiz(questions, params.answers)
  const passingScore = resolveCoursePassingScore(quiz)
  const grade = gradeQuiz(adapted.questions, adapted.answers, passingScore)
  const correctCount = grade.correct
  const score = grade.score
  const passed = grade.passed

  // THE STORED LEDGER IS THE SURVIVOR (§1.1 merge-then-tombstone, w26 lane C8).
  //
  // TOMBSTONE: the `count: "exact", head: true` re-derivation that stood here is GONE.
  // SURVIVOR: `agent_quiz_attempts.attempt_number` — this file's own column at :637
  // below, written on every attempt and, until now, read by nothing. Two spellings of
  // "which attempt is this" (§6) that could disagree: a COUNT answers "how many rows
  // survive", the ledger answers "how far the sequence got". They diverge the moment a
  // row is deleted or a retention sweep trims history — the count then reissues an
  // attempt_number the agent has already been shown, and the ledger silently holds two
  // rows claiming to be attempt 3. Reading MAX and adding one cannot reissue.
  const { data: lastAttempt, error: attemptReadError } = await supabase
    .from("agent_quiz_attempts")
    .select("attempt_number")
    .eq("agent_id", params.agentId)
    .eq("quiz_id", params.quizId)
    .order("attempt_number", { ascending: false })
    .limit(1)
    .maybeSingle()

  // supabase-js RESOLVES a failed query, so a bare `{ data }` turns "permission denied"
  // into null — which would both stamp attempt_number 1 on every retry (violating the
  // attempt ledger) and report "attempt 1" back to the agent forever. attemptNumber is
  // user-visible, so this must throw.
  if (attemptReadError) {
    throw new Error(`Failed to read prior quiz attempts: ${attemptReadError.message}`)
  }

  const priorAttemptNumber = Number((lastAttempt as { attempt_number: number | null } | null)?.attempt_number ?? 0)
  const attemptNumber = (Number.isFinite(priorAttemptNumber) ? priorAttemptNumber : 0) + 1

  // Insert attempt record
  const { error: insertError } = await supabase
    .from("agent_quiz_attempts")
    .insert({
      brokerage_id: brokerageId,
      agent_id: params.agentId,
      quiz_id: params.quizId,
      score,
      answers: params.answers,
      passed,
      attempt_number: attemptNumber,
    })

  if (insertError) throw new Error(`Failed to record quiz attempt: ${insertError.message}`)

  // If passed: update step_completion quiz_score
  if (passed) {
    const { error: completionError } = await supabase
      .from("agent_step_completions")
      .update({ quiz_score: score })
      .eq("agent_id", params.agentId)
      .eq("step_id", quiz.step_id)

    if (completionError) {
      // Non-fatal: attempt is already recorded; log but do not throw
      console.error("[AgentOnboarding] Failed to update quiz_score on step_completion:", completionError.message)
    }
  }

  return {
    score,
    passed,
    correctCount,
    totalQuestions: questions.length,
    attemptNumber,
    passingScore,
    message: passed
      ? `Congratulations! You passed with ${score}%`
      : `Score: ${score}%. Need ${passingScore}% to pass. Review and try again.`,
  }
}
