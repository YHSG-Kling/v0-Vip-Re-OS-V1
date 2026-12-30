/**
 * lib/video/intro-video-reactor.ts
 *
 * Two trigger-driven personalized avatar videos that ride the egress:
 *
 *   dispatchAssignmentIntroVideo  — fired by the kernel reactor on
 *                                   CONTACT_AGENT_ASSIGNED (m122 trigger).
 *                                   Per the app rule: raw_leads → platform,
 *                                   leads → AI ISA + brokerage, contacts →
 *                                   agents. The intro fires on the contact-to-
 *                                   agent assignment, not lead assignment.
 *   dispatchAnniversaryVideo      — fired by sendAnniversaryMessage in the
 *                                   lifetime-customer-touchpoints daily cron.
 *
 * Both share a single render path with a PRE-FLIGHT COMPLIANCE GATE so we
 * never spend D-ID render credit on a non-compliant script:
 *
 *   1. Gate on contacts.video_opt_out.
 *   2. Resolve agents.id (kernel id on contacts.agent_id) → users.id, which the
 *      compliance actor context and dispatchVideo still speak. Every agent_id
 *      column written below stays in the agents class it arrived in.
 *   3. Gate on agent_voice_profiles — elevenlabs_voice_id + a Supabase-hosted
 *      avatar source URL (our storage, never D-ID-side).
 *   4. Insert agent_intro_videos (m121) — partial unique index = idempotency.
 *   5. Resolve the WRITING CONTEXT (persona, journey, newsletter membership).
 *      There is no separate draft step: the compliance loop in 6 makes the first
 *      draft itself, and a second one here was bought and thrown away.
 *   6. PRE-FLIGHT COMPLIANCE — run evaluateOutbound() on the script BEFORE
 *      we submit to D-ID. The canonical surface chains all five gates:
 *        - Brand voice (brokerage prohibited words, tone, key messages)
 *        - TCPA + per-channel opt-out
 *        - Authority rule (no outreach to a contact represented by another
 *          brokerage; ISA re-engagement only with explicit approval)
 *        - Fair Housing — state-specific via state_protected_classes table
 *          (Florida's protected classes are loaded from there per state
 *          property of the brokerage; the canonical fair-housing-patterns
 *          file is the regex bank both gates share)
 *        - Them-First (≥60% client-focused pronouns + softener rules)
 *      On violations: re-prompt the AI Gateway ONCE feeding the specific
 *      violation list back in so the model can self-correct. If the redraft
 *      ALSO fails, mark the ledger 'failed' with the violation list and bail.
 *      No D-ID render dollars are ever spent on a non-compliant script.
 *   7. Create ai_video_projects + dispatchVideo (D-ID-first per
 *      getPlatformVideoProvider). compliance_status is stamped 'passed' on
 *      the project row so the broker cockpit shows we pre-cleared.
 *   7b. REQUEST THE REMOTION ASSEMBLY — BOTH TRIGGERS. The D-ID talking head is
 *      the avatar TRACK, not the deliverable: provider_metadata carries
 *      target_composition_id + input_props + entity_type/entity_id so that when
 *      poll-did-videos completes the job, enqueueAvatarCompositionForProject
 *      wires the CLEAN avatar URL into an AgentTalkingHeadReel render and
 *      render-composition stamps the finished, brand-chromed composite back onto
 *      ai_video_projects.video_url. Before this the key was absent and the
 *      handoff skipped every intro video ever made; the anniversary lane kept
 *      skipping it one wave longer, on the strength of a type that claimed it had
 *      its own composition and had neither a writer nor a reader (see the
 *      tombstone below).
 *   8. DELIVERY, per trigger, both swept by app/api/cron/intro-video-email-backfill
 *      and both waiting on the ASSEMBLED render rather than the intermediate
 *      avatar track:
 *        - contact_agent_assigned → the ONE welcome email (delivery_channel
 *          'email'), released through lib/kernel/client-welcome.ts.
 *        - home_anniversary → the contact's equity_report PORTAL CARD
 *          (delivery_channel 'portal'), stamped with the assembled clip.
 *      Either way the ledger row reaches a terminal status; neither lane leaves
 *      a paid render sitting at 'rendering' with nobody reading it.
 *
 *      NOT via portal-stream-projector. This block used to claim the portal card
 *      "auto-renders via portal-stream-projector when VIDEO_GENERATION_COMPLETED
 *      lands". It does not and never did: lib/portal-stream/event-translator.ts
 *      has no entry for that event type — nor for any video event — so it is not
 *      in PROJECTABLE_EVENT_TYPES and the projector skips it. The lifecycle_events
 *      row this file writes at the end is an AUDIT record, not a delivery.
 */
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { dispatchVideo } from "@/lib/providers/dispatch"
import { generateTextRouted } from "@/lib/ai/models"
import { KernelEvent } from "@/lib/kernel/events"
import { evaluateOutbound } from "@/lib/kernel/compliance"
import { runWithComplianceRedraft } from "@/lib/kernel/compliance-redraft"
import { resolveAgentRecordToUserId } from "@/lib/kernel/agent-identity-resolver"
import { resolveDirectorIdentity, brandBlock } from "@/lib/video/director-content"
import {
  buildIntroCompositionRequest,
  describeIntroCompositionGap,
  INTRO_VIDEO_COMPOSITION,
  type IntroCompositionRequest,
} from "@/lib/video/avatar-render-orchestrator"
import {
  narrationLengthDirective,
  narrationMaxTokens,
  fitNarrationToBudget,
  type NarrationBudget,
} from "@/lib/video/script-structure"
import { narrationWindowBudget } from "@/lib/video/narration-window"
import { DEFAULT_LANGUAGE, languageName } from "@/lib/video/multilingual-reel"
import {
  anniversaryGreeting,
  buildAnniversarySituation,
  enforceAnniversaryGreeting,
  safeAnniversaryFallback,
  verifyEquityClaims,
} from "@/lib/video/anniversary-script"
import type { Persona, JourneyType } from "@/lib/kernel/types"
import { withSpokenScriptStandards, scanForAiTells, describeAiTellCoverage } from "@/lib/video/realism-profile"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"

/**
 * THE WORD BUDGET THE SPOKEN SCRIPT HAS, DERIVED FROM THE COMPOSITION THAT
 * SPEAKS IT — never a literal (§2, "assert the RULE and derive the number").
 *
 * `AgentTalkingHeadReel` is 420 frames at 30fps = 14s, which
 * `narrationBudget` turns into 11.2 claimable seconds and 28 words at the one
 * WORDS_PER_MINUTE constant. Move the composition's geometry and this moves with
 * it; nothing here needs retyping.
 *
 * WHAT THIS REPLACED, AND WHY IT MATTERS ON THE ANNIVERSARY LANE. The
 * anniversary prompt asked for "80-110 words" — three to four times the budget —
 * and nothing on this path ever measured it. The overrun did not fail loudly: the
 * composition frames the D-ID track as `<Video trimBefore={0} trimAfter={BODY}>`
 * with BODY = 10s, so the agent was simply cut off mid-sentence in a video
 * already delivered to a past client. Asking for a script that fits is cheaper
 * than trimming one, and `fitNarrationToBudget` below is the backstop for a model
 * that ignores the ceiling anyway.
 */
function introNarrationBudget(): NarrationBudget {
  // LANE 77D — the WINDOW, not the whole composition. The header above says
  // "11.2 claimable seconds" and, three lines later, "BODY = 10s, so the agent
  // was simply cut off": a budget sized to 14 s of runtime still overran the
  // 10 s crop by 1.2 s at the average pace.
  //
  // WAVE 78 — the PURPOSE, not the frames (owner: "the video needs to be long
  // enough to achieve the reason for making the video"). narrationWindowBudget
  // is now a thin adapter over lib/video/duration-model.ts purposeBudgetFor:
  // the WELCOME purpose's window (20/35/60 s of body at the avatar pace, with
  // the floor AND the ceiling in the one directive), and AgentTalkingHeadReel's
  // registered frames are the CAP — Root.tsx's calculateMetadata sizes each
  // render to the fitted narration (the D-ID measurement, avatarDurationSeconds,
  // once the clip exists), so the BODY window is whatever the script needs
  // inside the purpose's max, never a typed 10 s. An id with no purpose row
  // still falls back to the whole-composition budget.
  return narrationWindowBudget(INTRO_VIDEO_COMPOSITION)
}

/**
 * localizedAnniversaryGreeting — THE per-contact anniversary greeting (wave
 * 52 — task item 3, "the anniversary greeting is English-hardcoded, resolve
 * per contact"). lib/video/anniversary-script.ts's `anniversaryGreeting` is
 * deliberately PURE/English-only (its own header: "NO I/O, NO model" — a
 * check that grades a named client's money needs to run with no database and
 * no gateway); this file already does I/O for everything else on this trigger
 * (generateTextRouted, evaluateOutbound), so the TRANSLATION belongs here,
 * not there — same split already used for lib/kernel/deal-room-reel.ts and
 * lib/video/listing-pitch-reel.ts's own deterministic narration.
 *
 * WHY THIS WAS A REAL BUG, not just a missing nicety: draftScript's anniversary
 * prompt interpolates the English greeting into "Open with exactly this
 * greeting, word for word: …" REGARDLESS of `languageLine`'s "write the ENTIRE
 * script in <language>" instruction a few lines below it — two conflicting
 * instructions in the same prompt. And `enforceAnniversaryGreeting`'s shape
 * check is an English-only regex (/happy ... anniversary/i), so even when a
 * model resolved the conflict by writing its own correctly-translated opener,
 * the check never recognized it as "already greeted" and prepended a SECOND,
 * English greeting in front of the (now bilingual) result. Localizing
 * `greeting` BEFORE it is either interpolated into the prompt or handed to
 * `enforceAnniversaryGreeting` removes both failure modes: the prompt asks
 * for one greeting in the recipient's own language, and the shape check's
 * NEW normalized-substring fallback (anniversary-script.ts) recognizes it.
 *
 * Never throws; a translation failure degrades to the English greeting
 * (still correct, just not localized) rather than blocking the anniversary
 * video — same graceful-degrade contract as every other translateReelScript
 * caller in this wave.
 */
async function localizedAnniversaryGreeting(
  englishGreeting: string,
  language: string | null | undefined,
): Promise<string> {
  if (!language || language === DEFAULT_LANGUAGE) return englishGreeting
  try {
    const { translateReelScript } = await import("@/lib/video/multilingual-reel")
    const { gatewayChat } = await import("@/lib/ai/gateway-chat")
    const res = await translateReelScript(
      { script: englishGreeting, targetLocale: language, targetLanguageName: languageName(language) },
      gatewayChat,
    )
    return res.ok && res.translatedScript ? res.translatedScript : englishGreeting
  } catch {
    return englishGreeting
  }
}

type IntroTrigger = "contact_agent_assigned" | "home_anniversary"

interface BaseInput {
  brokerageId:  string
  contactId:    string
  /** agents.id — the value stored on contacts.agent_id (per m111 / RLS).
   *  Written straight through to the ledger + project rows; also resolved to
   *  the agent's users.id inside the reactor for the actor-context consumers. */
  agentId:      string
  /** 'email' (default), 'portal', or 'both' */
  delivery?:    "email" | "portal" | "both"
  /**
   * THE ELEVENLABS-MAPPED LANGUAGE CODE (lib/video/multilingual-reel.ts
   * resolveContactLanguage / localeToElevenLabsLanguage output — never a
   * second spelling, §6). Resolved by the CALLER (welcome-avatar-video.ts —
   * the ONE resolver runs once, here it is consumed) so this file stays the
   * spender, not a second place a language gets decided.
   *
   * OPTIONAL: omitted defaults to DEFAULT_LANGUAGE ("en") — owner ruling
   * "the default language is english wherever a language is resolved and none
   * is known" — which reproduces every prior script/render byte-for-byte,
   * since "en" adds no writing directive and no D-ID language_code hint.
   *
   * Closes the gap wave 50's hardening pass found: the first-touch WELCOME
   * avatar video had no multilingual variant because nothing upstream of this
   * reactor ever resolved or passed a language.
   */
  language?:    string | null
}

/**
 * THE SITUATION THE SCRIPT IS WRITTEN FROM, and the compliance rules it is
 * written UNDER. Both are INPUTS to the writing prompt — CLAUDE.md §5: "Video
 * scripts are written COMPLIANCE-FIRST — fair housing in the writing prompt,
 * not only in the post-hoc scan."
 *
 * OPTIONAL and ADDITIVE. Omitting it reproduces the prior prompt exactly, which
 * is what the anniversary trigger and any caller that has no situation to give
 * still do. Supplying it is how the conversion lanes satisfy the owner's ruling
 * that content be "personalized and situation, them first" — a welcome video
 * that opens with a generic hello is the defect, not the baseline.
 *
 * The producer is lib/contact-promotion/welcome-situation.ts
 * `buildWelcomeSituation`, which SCREENS every free-text fact against the
 * fair-housing pattern bank before it can land here: a hard (severity 'high')
 * hit drops the fact, softer hits ride through as warnings per the ruling. So
 * the strings arriving here are already scrubbed, and `complianceDirectives`
 * carries the floor plus the market-specific steering ban.
 *
 * This does NOT replace the pre-flight `evaluateOutbound` gate below — that
 * still runs, still redrafts once, and still refuses to spend render credit on
 * a script that fails. It makes the FIRST draft clean rather than hoping the
 * scan catches it.
 */
export interface ScriptSituation {
  /** Them-first fact lines the writer may use. Already fair-housing screened. */
  facts: string[]
  /** Writing constraints, phrased as instructions. Never empty in practice. */
  complianceDirectives: string[]
}

export interface AssignmentIntroInput extends BaseInput {
  /** Optional situational fact set + compliance directives for the writer. */
  situation?: ScriptSituation
}

// TOMBSTONE (orphan doctrine §1.3) — REMOVED: `AnniversaryEquityReelInput` and
// the `equityReel` field on AnniversaryVideoInput.
//
// It described itself as live — "the reactor mints the tracked anniversary QR +
// stamps the EquityReportReel composition id, its inputProps, and the QR onto
// the ai_video_projects row's video_metadata" — and none of that existed. The
// field had NO WRITER (the only occurrence of the identifier `equityReel` in the
// whole tree was its own declaration) and NO READER (`dispatchAnniversaryVideo`
// never forwarded it to runReactor, and `ReactorInput` had no such member, so it
// could not have been read even if someone had passed it). A type that lies
// about behaviour is worse than an absent one: it reads to the next lane as a
// wired capability that only needs a caller.
//
// WHERE THE FUNCTIONALITY WENT — it was already there, twice, and both are live:
//   · lib/video/video-director.ts:283 — selectVideoFormat({ kind: "anniversary" })
//     returns compositionId "EquityReportReel", and commissionVideo stages the
//     ai_video_projects row for it.
//   · lib/kernel/equity-trigger.ts:662 — the Sphere's equity/refi trigger
//     commissions exactly that reel from the SAME computeEquityLine numbers this
//     interface was going to re-carry, with the tracked QR
//     (remotion/EquityReportReel.tsx renders it, remotion_compositions has it
//     registered and active for every tier).
// Re-deriving the request here would have been a second path to one composition
// — §6 — competing with the Director rail that already owns it.
//
// The anniversary lane's OWN video still gets a Remotion assembly: it is the
// avatar-led personal piece to camera, so it rides AgentTalkingHeadReel through
// the same buildIntroCompositionRequest the assignment lane uses (see step 7b
// below). That is the half that WAS missing and is built, rather than a
// duplicate of the data reel.
export interface AnniversaryVideoInput extends BaseInput {
  yearsAgo: number
  /** Wave 106 (106B): the reel was ISSUED BY THE JOURNEY PLANNER (lib/ai-isa/lead-action-plan.ts
   *  planNextBestExperience chose `video`). Stamped on the VIDEO_GENERATION_REQUESTED audit row so the
   *  outcome engine can tie the render to the experience; every gate below still runs. */
  request?: import("@/lib/ai-isa/lead-action-plan").PlannerIssuedRequest | null
  /**
   * THE EQUITY REPORT, as the fact lines the script may state.
   *
   * OWNER RULING: "anniversary video is a happy anniversary with an equity
   * report." The greeting half is enforced unconditionally
   * (lib/video/anniversary-script.ts); THIS is the second half, and it is
   * optional for one honest reason — the equity numbers exist only where a REAL
   * valuation was fetched. `lib/kernel/anniversary-equity.ts` skips a contact
   * outright when no valuation is available (skippedNoValuation) rather than
   * inventing one, so a caller with no facts must be able to ask for the
   * greeting alone instead of the platform making a figure up.
   *
   * NOT DERIVED HERE. The producer already builds this exact list for the portal
   * note out of the computed `EquityLine`; passing it is what gave that list a
   * second reader instead of this file growing a second copy of the equity
   * narrative (§6).
   *
   * `hasLoanData` rides along because it decides what may be SAID, not just what
   * the numbers are: false means `computeEquityLine` returned estimatedEquity
   * null, every text surface degrades to appreciation-only, and
   * `verifyEquityClaims` refuses a script that claims equity anyway.
   */
  equity?: {
    facts: readonly string[]
    hasLoanData: boolean
  }
}

export interface ReactorResult {
  ok:        boolean
  status:    "queued" | "rendering" | "delivered" | "suppressed" | "skipped" | "already_queued" | "failed"
  videoProjectId?: string
  introVideoId?:   string
  reason?:   string
  /** When status='failed' due to compliance, the canonical violation list. */
  violations?: string[]
}

// ─── Public entry points ────────────────────────────────────────────────────

export async function dispatchAssignmentIntroVideo(
  input: AssignmentIntroInput,
): Promise<ReactorResult> {
  return runReactor({
    ...input,
    trigger:      "contact_agent_assigned",
    triggerYear:  null,
  })
}

/**
 * THE RETRY DOOR (wave 146, lane 146Z — lane 146C's Outside-lane 1b; contract by NAME: lib/portal/welcome-video.ts
 * resolveRetryDoor binds `retryAssignmentIntroVideo`). ONE bounded re-render of a FAILED or SUPPRESSED portal welcome:
 *   · the row is read tenant-pinned (brokerage + id) and must be the welcome trigger (contact_agent_assigned);
 *   · it is RE-CLAIMED with a conditional UPDATE (failed | suppressed → queued), COUNTED — 0 rows means another tick already
 *     claimed it, and nothing else happens (CLAUDE.md §3: an UPDATE that matches nothing resolves like one that worked);
 *   · the spine re-runs from step 1 on THAT row (existingIntroVideoId replaces the step-4 insert — no second row, and the
 *     per-trigger unique index stays the dedup), so every gate — opt-out, the voice/avatar profile, pre-flight compliance —
 *     runs again; a gate that still fails writes its reason back onto the same row.
 * The welcome manager calls it at most once per contact (lib/portal/welcome-video.ts recoverPortalWelcomeVideo, action-ledger
 * cycle `portal_welcome_video_retry`). The language is re-resolved by THE one resolver (multilingual-reel), never guessed.
 */
export async function retryAssignmentIntroVideo(input: { introVideoId: string; brokerageId: string }): Promise<ReactorResult> {
  if (!input.introVideoId || !input.brokerageId) return { ok: false, status: "skipped", reason: "no welcome render / brokerage to retry" }
  const svc = createServiceClient()
  const { data: row, error } = await svc.from("agent_intro_videos")
    .select("id, contact_id, agent_id, trigger, status, delivery_channel")
    .eq("id", input.introVideoId).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (error) return { ok: false, status: "failed", reason: `retry read refused: ${error.message}` }
  const r = row as { id: string; contact_id: string | null; agent_id: string | null; trigger: string | null; status: string | null; delivery_channel: string | null } | null
  if (!r) return { ok: false, status: "skipped", reason: "no such welcome render in this brokerage" }
  if (r.trigger !== "contact_agent_assigned") return { ok: false, status: "skipped", reason: `only the portal welcome (contact_agent_assigned) is retried here — this row is '${r.trigger}'` }
  if (!r.contact_id || !r.agent_id) return { ok: false, status: "skipped", reason: "the render row names no contact / agent" }
  if (r.status !== "failed" && r.status !== "suppressed") return { ok: false, status: "skipped", reason: `the render is '${r.status}' — only a failed or suppressed welcome is retried` }

  const { data: claimed, error: claimErr } = await svc.from("agent_intro_videos")
    .update({ status: "queued", error_message: null })
    .eq("id", r.id).eq("brokerage_id", input.brokerageId).in("status", ["failed", "suppressed"])
    .select("id")
  if (claimErr) return { ok: false, status: "failed", reason: `retry claim refused: ${claimErr.message}` }
  if (!claimed || claimed.length === 0) return { ok: false, status: "skipped", reason: "another retry already claimed this render" }

  let language: string | undefined
  try {
    const { resolveContactLanguageFromDb } = await import("@/lib/video/multilingual-reel")
    language = await resolveContactLanguageFromDb(svc as never, r.contact_id)
  } catch { language = undefined } // the reactor falls to the ruled default (DEFAULT_LANGUAGE), never a guess

  const delivery = r.delivery_channel === "email" || r.delivery_channel === "both" || r.delivery_channel === "portal" ? r.delivery_channel : "portal"
  return runReactor({
    brokerageId: input.brokerageId,
    contactId:   r.contact_id,
    agentId:     r.agent_id,
    delivery,
    trigger:     "contact_agent_assigned",
    triggerYear: null,
    language,
    existingIntroVideoId: r.id,
  })
}

export async function dispatchAnniversaryVideo(
  input: AnniversaryVideoInput,
): Promise<ReactorResult> {
  if (!Number.isFinite(input.yearsAgo) || input.yearsAgo <= 0) {
    return { ok: false, status: "skipped", reason: "invalid yearsAgo" }
  }
  const triggerYear = new Date().getUTCFullYear()
  return runReactor({
    brokerageId: input.brokerageId,
    contactId:   input.contactId,
    agentId:     input.agentId,
    delivery:    input.delivery,
    trigger:     "home_anniversary",
    triggerYear,
    yearsAgo:    input.yearsAgo,
    // §5 — THE ANNIVERSARY LANE GETS A SITUATION TOO. It never had one: the
    // `situation` field existed on AssignmentIntroInput alone, so the whole
    // compliance-first apparatus (the facts block AND the directives block) was
    // wired for one of the two triggers and the anniversary prompt carried a
    // single hardcoded sentence about protected characteristics instead.
    situation:   buildAnniversarySituation(input.equity?.facts ?? []),
    hasLoanData: input.equity?.hasLoanData ?? false,
    request:     input.request ?? null,
    language:    input.language,
  })
}

// ─── Shared render path ─────────────────────────────────────────────────────

interface ReactorInput extends BaseInput {
  trigger:     IntroTrigger
  triggerYear: number | null
  yearsAgo?:   number
  situation?:  ScriptSituation
  /** Anniversary only — false means estimatedEquity was null, so the script may
   *  report value growth but must not claim equity. See verifyEquityClaims. */
  hasLoanData?: boolean
  /** Wave 106 (106B): the journey planner's request, when the reel is its chosen experience. */
  request?: import("@/lib/ai-isa/lead-action-plan").PlannerIssuedRequest | null
  /** Wave 146 (146Z): the ledger row a RETRY re-claimed — it replaces the step-4 insert (retryAssignmentIntroVideo). */
  existingIntroVideoId?: string | null
}

/**
 * Map the loose contacts.contact_persona string to the strict Persona union.
 * Unknown values fall back to "other" so the compliance gate still runs —
 * brand-voice + Fair Housing checks don't depend on persona accuracy.
 */
function normalizePersona(p: string | null | undefined): Persona {
  if (!p) return "other"
  const known: Persona[] = [
    "first_time", "relocated", "luxury", "fsbo", "probate", "upsize",
    "downsize", "military", "divorce", "senior", "expired", "foreclosure",
    "investor", "other",
  ]
  // Common contacts.contact_persona aliases. `investor: "other"` was REMOVED
  // 2026-08-31 — the owner ruled investor a canonical persona (m589), so the
  // spelling now passes through `known` above instead of being flattened.
  const alias: Record<string, Persona> = {
    first_time_buyer: "first_time",
    seller_only:      "other",
    move_up:          "upsize",
    empty_nester:     "downsize",
  }
  if (alias[p]) return alias[p]
  return (known as string[]).includes(p) ? (p as Persona) : "other"
}

interface ContactRow {
  id:                  string
  first_name:          string | null
  last_name:           string | null
  email:               string | null
  phone:               string | null
  contact_type:        string | null
  contact_persona:     string | null
  status:              string | null
  lifecycle_state:     string | null
  video_opt_out:       boolean | null
  dnc_status:          boolean | null
  tcpa_consent:        boolean | null
  tcpa_consent_date:   string | null
  email_opt_out:       boolean | null
  sms_opt_out:         boolean | null
  phone_opt_out:       boolean | null
  direct_mail_opt_out: boolean | null
  isa_reengage_allowed: boolean | null
}

async function runReactor(input: ReactorInput): Promise<ReactorResult> {
  const svc      = createServiceClient()
  // THE WRITER AND THE READER HAD DISAGREED (§6). `delivery` defaulted to
  // "email" for BOTH triggers, while app/api/cron/intro-video-email-backfill —
  // the only consumer of the column — filters `trigger='contact_agent_assigned'`
  // and says in its header that "home-anniversary videos are portal-only by
  // design". So every anniversary row was stamped 'email', no cron ever mailed
  // it, and the row sat at status='rendering' forever: a D-ID render that was
  // paid for, completed, and then read by nobody. The design side of that
  // disagreement wins — the anniversary NOTE is a gated agent proposal that
  // never auto-sends (lib/kernel/anniversary-equity.ts), so auto-mailing its
  // video would have contradicted the gate — and the column now says what the
  // lane actually does. 'portal' is a live value of the delivery_channel CHECK.
  const delivery = input.delivery
    ?? (input.trigger === "home_anniversary" ? "portal" : "email")

  // THE ONE RESOLVED LANGUAGE. Resolved once by the caller (welcome-avatar-
  // video.ts's resolveContactLanguageFromDb, or a future anniversary caller);
  // this reactor only falls to the ruled default when nothing was passed —
  // never re-resolves (§6, one resolver).
  const language = input.language || DEFAULT_LANGUAGE

  // 1. Contact opt-out + persona resolution. Pull the full KernelContact
  //    shape since the compliance gate needs it. Cast the long column list
  //    because the inferred type from Supabase's overloads doesn't propagate
  //    cleanly through a multi-column select on this table.
  const contactRes = await svc
    .from("contacts")
    .select(
      "id, first_name, last_name, email, phone, contact_type, contact_persona, status, lifecycle_state, video_opt_out, dnc_status, tcpa_consent, tcpa_consent_date, email_opt_out, sms_opt_out, phone_opt_out, direct_mail_opt_out, isa_reengage_allowed"
    )
    .eq("id", input.contactId)
    .maybeSingle()
  const contact = (contactRes.data as ContactRow | null) ?? null
  if (!contact) return { ok: false, status: "skipped", reason: "contact not found" }

  // 2. Resolve agents.id → users.id via the canonical resolver
  //    (lib/kernel/agent-identity-resolver.ts — cached at module scope).
  //    input.agentId is already the AGENTS id (it comes off contacts.agent_id),
  //    which is what agent_intro_videos / ai_video_projects want now. This
  //    resolve stays because the users.id is still needed downstream — the
  //    compliance actor context, dispatchVideo, lifecycle_events.actor_user_id —
  //    and because a resolve that comes back empty means the agents row is gone,
  //    so there is nothing to attribute the video to either way.
  const agentUserId = await resolveAgentRecordToUserId(input.agentId)
  if (!agentUserId) {
    return { ok: false, status: "skipped", reason: "agent record not found or missing user_id" }
  }
  const agentRecordId = input.agentId

  // ── `trigger_year` IS NOT WRITE-ONLY — ITS READER IS THE DATABASE ───────────
  // ORPHAN DOCTRINE §1 + §3: the census reports agent_intro_videos.trigger_year
  // as "written by code, read by NOBODY", and it is not. Its reader is the
  // UNIQUE INDEX at supabase/migrations/m121-agent-intro-videos.sql:25 —
  //   (contact_id, agent_id, trigger, coalesce(trigger_year, 0))
  // — which is what makes "one anniversary video per contact per YEAR" true and
  // what the 23505 branch below depends on. A code-side pre-check would be a
  // SECOND idempotency rule racing the first (§1: no twins), and deleting the
  // column would silently collapse every future anniversary onto the first one
  // ever sent. So: no reader is built and nothing is deleted. This is the same
  // blind spot the census already exempts in the other direction (a column
  // written only by a DB trigger reads as writerless); a column read only by an
  // index expression reads as readerless.
  // A skip/failure is written on THE ledger row: a retry (retryAssignmentIntroVideo) re-uses the row it re-claimed — an insert
  // there would hit the per-trigger unique index — and a first attempt inserts it as before.
  // Two DECLARED writes rather than one ternary inside a single sentinelWrite(...): the swallowed-refusal census reads
  // the declaration from the 160 characters before each `.from(`, and the insert branch sat past that window behind
  // the update branch — a declared write the finder could not see.
  const recordSkip = (status: "suppressed" | "failed", errorMessage: string, flowReason: string) => {
    const ctx = { table: "agent_intro_videos", flow: "intro_video_skip_ledger", reason: flowReason }
    return input.existingIntroVideoId
      ? sentinelWrite(svc, svc.from("agent_intro_videos").update({ status, error_message: errorMessage }).eq("id", input.existingIntroVideoId).eq("brokerage_id", input.brokerageId), ctx)
      : sentinelWrite(svc, svc.from("agent_intro_videos").insert({
          brokerage_id: input.brokerageId,
          contact_id:   input.contactId,
          agent_id:     agentRecordId,
          trigger:      input.trigger,
          trigger_year: input.triggerYear,
          status,
          delivery_channel: delivery,
          error_message: errorMessage,
        }), ctx)
  }

  // OWNER RULING 6 (2026-10-29): "Welcome video is automatically sent in the portal regardless of the contact's preferences."
  // The PORTAL welcome video (contact_agent_assigned, delivery 'portal') is an in-app part of the contact's portal journey, not a
  // channel message, so video_opt_out does not suppress it (accessibility preferences still shape its playback — C3). It still
  // suppresses every OUTBOUND video: an emailed welcome, an anniversary clip, any 'email' / 'both' delivery (wave 146, 146Z on
  // lane 146C's Outside-lane 1a).
  const portalWelcome = input.trigger === "contact_agent_assigned" && delivery === "portal"
  if (contact.video_opt_out && !portalWelcome) {
    await recordSkip("suppressed", "contact has video_opt_out=true", "skip ledger row for an opted-out contact; nothing is sent either way")
    return { ok: true, status: "suppressed", reason: "video_opt_out" }
  }

  // 3. Voice + avatar gate (OUR storage URLs). agent_voice_profiles.agent_id is
  //    the same agents.id we already hold — no second round-trip through users.
  const { data: profile } = await svc
    .from("agent_voice_profiles")
    .select("elevenlabs_voice_id, did_photo_url, did_video_url")
    .eq("agent_id", agentRecordId)
    .maybeSingle()
  if (!profile?.elevenlabs_voice_id || (!profile.did_photo_url && !profile.did_video_url)) {
    await recordSkip("failed", "agent has no voice/avatar profile — Settings → Voice & Avatar", "skip ledger row for an agent with no voice/avatar; nothing is sent either way")
    return { ok: false, status: "failed", reason: "agent voice/avatar profile not configured" }
  }

  // 4. Idempotency ledger. A RETRY already holds its row (re-claimed queued, counted, by retryAssignmentIntroVideo) — it
  //    REPLACES this insert, so there is never a second row and the per-trigger unique index stays the dedup.
  let introVideoId: string | undefined = input.existingIntroVideoId ?? undefined
  if (!introVideoId) {
    const ledger = await svc
      .from("agent_intro_videos")
      .insert({
        brokerage_id:     input.brokerageId,
        contact_id:       input.contactId,
        agent_id:         agentRecordId,
        trigger:          input.trigger,
        trigger_year:     input.triggerYear,
        status:           "queued",
        delivery_channel: delivery,
      })
      .select("id")
      .maybeSingle()
    if (ledger.error) {
      if ((ledger.error as { code?: string }).code === "23505") {
        return { ok: true, status: "already_queued", reason: "duplicate trigger" }
      }
      return { ok: false, status: "failed", reason: `ledger insert: ${ledger.error.message}` }
    }
    introVideoId = ledger.data?.id as string | undefined
  }

  // 5. THE WRITING CONTEXT, resolved BEFORE any model call.
  //
  // ── ONE DRAFT PER ATTEMPT. THE SECOND ONE WAS PAID FOR AND THROWN AWAY ──────
  // A separate "5. Draft initial script" block used to sit here, calling
  // draftScript({ violations: [] }) into `script`. Its result was never used:
  // runWithComplianceRedraft (lib/kernel/compliance-redraft.ts:58) opens with
  // `let script = await args.draft({ violations: [] })` — it makes the first
  // draft ITSELF — and this function then overwrote `script` with
  // complianceResult.script on the pass path and returned on the fail path. So
  // every welcome and every anniversary video bought TWO scripts and shipped
  // ONE, and the redraft path bought three.
  //
  // That is a §5 defect, not a tidiness one, and it got WORSE the moment the
  // tenant was correctly threaded through: while `brokerageId` was missing the
  // wasted call was merely invisible; once lib/ai/models.ts started writing the
  // ai_tool_usage row, the wasted call became a real billed token charge on the
  // tenant, feeding meter_readings.ai_tokens and the overage projection. A
  // wrong number there is a wrong invoice.
  //
  // The two siblings that share this helper never had the defect — both
  // lib/video/listing-promo-reactor.ts:230 and lib/podcast/auto-producer.ts:336
  // draft ONLY inside the loop — so this file was the outlier, not the pattern.
  //
  // The newsletter lookup and the persona/journey resolution move ABOVE the loop
  // because they are WRITING inputs, not grading inputs: the discarded draft was
  // also the only draft that never saw isNewsletterSubscriber, so the line the
  // recipient was supposed to read only ever appeared on a redraft.
  const journey: JourneyType = contact.contact_type === "seller" ? "seller" : "buyer"
  const persona = normalizePersona(contact.contact_persona)

  // 6. PRE-FLIGHT COMPLIANCE — runs BEFORE D-ID render submission.
  //    BROADCAST SHAPE: contact is intentionally omitted. The per-contact
  //    gates (TCPA, Authority/ISA-reengagement) are irrelevant for
  //    intro/anniversary videos — the intro fires when the agent is FIRST
  //    assigned to the contact (they own the relationship outright), and
  //    the anniversary fires for past clients (no ISA representation
  //    question applies). Authority Rule was previously flagging these
  //    sends spuriously when contact.status landed in REPRESENTATION_LOCK_STATES
  //    (lib/kernel/compliance.ts).
  //    Per-channel opt-outs + TCPA still get checked at send time by
  //    dispatchEmail / dispatchVideo, so nothing slips through there.
  //    The four broadcast-relevant gates still run: Brand voice (brokerage
  //    prohibited words + tone), Fair Housing (federal patterns, plus the state classes of every state the brokerage
  //    works in via evaluateStateProtectedClasses; a state with no rule on file is an advisory), Them-First, and the
  //    brand-voice corrections layer.
  //
  // Wave 22 — assignment intro is the ONE moment we set context for the
  // ongoing relationship. If this contact is already on the agent's
  // newsletter list, the script mentions the cadence so they recognize
  // the next Tuesday send. We DON'T fire a separate newsletter-welcome
  // trigger — assignment IS the welcome, with the newsletter line added
  // when applicable. The anniversary trigger doesn't need this; recipients
  // are years-deep into the relationship by then.
  let isNewsletterSubscriber = false
  if (input.trigger === "contact_agent_assigned") {
    try {
      const { data: sub } = await svc
        .from("newsletter_subscribers")
        .select("id")
        .eq("contact_id", input.contactId)
        .eq("status", "subscribed")
        .limit(1)
        .maybeSingle()
      isNewsletterSubscriber = !!sub
    } catch { /* best-effort — fall back to non-newsletter script */ }
  }

  let script: string
  let complianceResult: Awaited<ReturnType<typeof runWithComplianceRedraft>>
  try {
    complianceResult = await runWithComplianceRedraft({
    draft: ({ violations }) => draftScript({
      trigger:               input.trigger,
      firstName:             contact.first_name ?? "there",
      personaRaw:            contact.contact_persona ?? null,
      yearsAgo:              input.yearsAgo,
      situation:             input.situation,
      // A REDRAFT IS A SECOND BILLABLE CALL. It was invisible for the same
      // reason the first draft was; both are booked now.
      brokerageId:           input.brokerageId,
      agentUserId,
      agentRecordId,
      isNewsletterSubscriber,
      language,
      violations,
    }),
    gate: async (s) => {
      const r = await evaluateOutbound({
        actorContext: { brokerageId: input.brokerageId, userId: agentUserId, role: "system" },
        journeyType:  journey,
        persona,
        messageType:  "email",
        content:      s,
        // contact: undefined — broadcast-shape gating
      }, { client: svc })
      // REALISM (wave 55): the owner ruling is "the video must not look like
      // a fake ai creation" — folded into this SAME gate rather than a second
      // redraft loop (§6). runWithComplianceRedraft already gives exactly one
      // redraft, feeding back whatever `violations` this gate returns; a
      // model-shipped AI-tell (self-reference, a canned self-intro, a formal
      // written-register transition) is exactly as disqualifying as a
      // compliance finding for THIS purpose — both are "do not ship this
      // sentence" — so both ride the one retry rather than each buying its
      // own. scanForAiTells is pure/advisory by design (lib/video/
      // realism-profile.ts) and never runs before the redraft has a chance to
      // fix it.
      // Blind-spot burn-down (lane 75D): `draftScript` above is asked to
      // write the WHOLE script directly in `language` when it is not
      // DEFAULT_LANGUAGE — the English-lexical AI-tell patterns cannot judge
      // that text, so `language` is threaded through (scoping them off,
      // never a false-clean claim) and the documented gap is logged once
      // rather than staying invisible. Never blocks the redraft — there is
      // nothing a redraft could do about the scanner's own language scope.
      const tells = scanForAiTells(s, language)
      const coverageNote = describeAiTellCoverage(language)
      if (coverageNote) console.warn(`[intro-video-reactor] ${coverageNote}`)
      return { allowed: r.allowed && tells.length === 0, violations: [...r.violations, ...tells] }
    },
    })
  } catch (err) {
    // A GATEWAY FAILURE IS NOT A COMPLIANCE FAILURE, and it must not read as
    // one. The discarded draft used to own this catch; the loop owns it now, so
    // the ledger still lands on 'failed' with the model's own message when the
    // AI Gateway refuses, times out, or the redraft throws.
    await sentinelWrite(svc, svc.from("agent_intro_videos")
      .update({ status: "failed", error_message: `script: ${(err as Error).message}`.slice(0, 800) })
      .eq("id", introVideoId!), { table: "agent_intro_videos", flow: "intro_video_fail", reason: "failure stamp; the failure is returned to the caller" })
    return { ok: false, status: "failed", reason: "script generation failed" }
  }
  if (complianceResult.ok) {
    script = complianceResult.script

    // ─── 6b. HOLD THE SPOKEN SCRIPT TO WHAT THE COMPOSITION CAN SPEAK, AND TO
    //     WHAT MAY BE SAID ABOUT ONE NAMED PERSON'S MONEY ─────────────────────
    //
    // ORDER IS THE WHOLE POINT. Both steps run AFTER the gate and neither
    // AUTHORS anything: the trim only removes trailing sentences, and the
    // refusal path swaps in deterministic template chrome. So no sentence
    // reaches the client that evaluateOutbound did not clear, and no sentence
    // reaches the client that the trim silently stripped the disclaimer off.
    //
    // BOTH TRIGGERS. The trim was anniversary-only while the assignment prompt
    // still asked for "90-130 words" — the welcome lane rode the SAME
    // AgentTalkingHeadReel (420 frames @ 30fps = 14s), whose D-ID track is
    // framed <Video trimBefore={0} trimAfter={BODY}> with BODY = 10s, so a
    // welcome overrun cut the agent off mid-sentence in a video already
    // delivered to a brand-new client. The composition does not care which
    // trigger asked for the render, so neither does the trim.
    {
      const budget = introNarrationBudget()
      const fit = fitNarrationToBudget(script, budget)
      if (fit.note) {
        // A COUNT THAT MOVES IS THE FINDING (§2). Trimming is not free — it costs
        // the closing invitation — so it is reported, never silent.
        console.warn(`[intro-video-reactor] project script trimmed: ${fit.note}`)
      }
      script = fit.script
    }

    if (input.trigger === "home_anniversary") {
      // FAIL CLOSED (§4). The trim is exactly what can turn a compliant draft
      // into a non-compliant one: it cuts from the END, so a "these are
      // estimates, not an appraisal" parked in the final sentence is the first
      // thing to go, leaving a bare dollar figure about a named client. If the
      // surviving text cannot carry its own qualifiers, the figures are not
      // spoken at all — the greeting still is, and the equity report still
      // reaches them on the portal card this clip is stamped onto.
      const verdict = verifyEquityClaims(script, { hasLoanData: input.hasLoanData ?? false })
      if (!verdict.ok) {
        console.warn(
          `[intro-video-reactor] anniversary script degraded to greeting-only — ${verdict.reason}`,
        )
        // LOCALIZED (wave 52 — task item 3): safeAnniversaryFallback's template
        // is PURE/English; this degrade path is the safety net that ships when
        // the compliance gate could not clear the model's own draft, so it must
        // not silently regress to English for a non-English contact. Translated
        // as ONE unit (greeting + portal-handoff sentence together) rather than
        // the greeting alone, so the whole fallback line reads as one language.
        const englishFallback = safeAnniversaryFallback(
          anniversaryGreeting({ firstName: contact.first_name ?? "", yearsHeld: input.yearsAgo ?? null }),
        )
        script = language === DEFAULT_LANGUAGE
          ? englishFallback
          : await localizedAnniversaryGreeting(englishFallback, language)
      }
    }
  } else {
    const reason = complianceResult.violations.join("; ").slice(0, 800)
    await sentinelWrite(svc, svc.from("agent_intro_videos")
      .update({ status: "failed", error_message: `compliance failed after redraft: ${reason}` })
      .eq("id", introVideoId!), { table: "agent_intro_videos", flow: "intro_video_fail", reason: "failure stamp; the failure is returned to the caller" })
    return {
      ok:         false,
      status:     "failed",
      reason:     "compliance violations on both initial draft and redraft",
      violations: complianceResult.violations,
    }
  }

  // 7. ai_video_projects + dispatchVideo. We only reach here when the script
  //    is compliance-clean — D-ID render dollars never wasted on a script
  //    that would fail the gate later.
  //
  // ─── AN ANNIVERSARY IS NOT A SALE, AND THE WRONG WORD WAS SPENDING MONEY ───
  // This stamped 'just_sold' on the home-anniversary video. Nobody sold anything:
  // the trigger is `home_anniversary`, the title says "(Ny)", and the recipient is
  // a PAST client being shown their equity. It read as a lie on every surface that
  // renders video_type, and one surface acted on it:
  //
  //   lib/kernel/video-coordination.ts :: resolveVideoKind falls back to video_type
  //   when video_metadata.promo_event_type is absent — and this row has never
  //   carried promo_event_type. 'just_sold' is in PROMOTABLE_VIDEO_KINDS, so
  //   publishVideoCoordinationSignals raised an `ads_manager:video_ready` signal
  //   proposing PAID SPEND to promote a 1:1 anniversary video addressed to one
  //   named past client. Paid promotion of a personal equity message is both a
  //   wasted budget and a privacy problem, and it was caused by one wrong word.
  //
  // ─── AND THEN IT WAS WEARING ANOTHER PRODUCT'S NAME (m565) ─────────────────
  // The wave that fixed the ad spend re-stamped this row 'memory_video', because
  // lib/video/video-director.ts :: videoTypeForSituation mapped SituationKind
  // 'anniversary' there and the live CHECK admitted the value. The money defect
  // stayed fixed and a NAMING one took its place, because 'memory_video' is not a
  // synonym for this moment — it is a DIFFERENT PRODUCT.
  //
  // THE OWNER'S RULING, verbatim: "memory video is for sellers that have been in
  // their home more than 20 years which is a seller dictated video going over the
  // history of the house so the family has it (this is a special service that can
  // be offered)." That is a seller-dictated family history sold as a service, not
  // a yearly equity note to a past client. Two products sharing one word is the
  // §6 defect in its literal form, so m565 minted the word this video has always
  // needed and both mappers point at it.
  //
  // WHY 'home_anniversary' AND NOT A NEW COINAGE (§6). The moment already has a
  // spelling, and it is the one on THIS FILE'S OWN LEDGER ROW: the live
  // agent_intro_videos.trigger CHECK admits exactly
  // ('contact_agent_assigned','home_anniversary'), `IntroTrigger` above is its
  // code-side twin, and contacts.home_anniversary is the date it fires from.
  // Coining 'anniversary' or 'equity_anniversary' beside those would have been a
  // THIRD spelling of one idea.
  //
  // WHAT THE PREVIOUS WORD WAS BUYING, AND HOW ALL OF IT IS KEPT — every one of
  // these is asserted in scripts/anniversary-video-delivery-simulator.ts against
  // the real modules, never against a list retyped there:
  //   · lib/kernel/video-coordination.ts PROMOTABLE_VIDEO_KINDS is
  //     (just_listed, just_sold, open_house). 'home_anniversary' is no more a
  //     member than 'memory_video' was, so resolveVideoKind's fallback to
  //     video_type still cannot raise an `ads_manager:video_ready` signal
  //     proposing PAID SPEND on a 1:1 clip addressed to one named past client.
  //   · lib/kernel/welcome-personal-video.ts PERSONAL_WELCOME_VIDEO_TYPES is
  //     (agent_intro, welcome, avatar_explainer). Still not a member, so an
  //     anniversary clip cannot be served to a brand-new client as their welcome.
  //   · lib/orchestrator/internal.ts handleVideoGenerated lists 'memory_video' in
  //     its per-contact draft types and does NOT list 'home_anniversary'. That is
  //     the behaviour this rename hands back: the anniversary already owns TWO
  //     delivery halves (the email sweep and the portal card, both in
  //     app/api/cron/intro-video-email-backfill), so a per-contact email + SMS
  //     draft would be a third touch to the same person about one clip. The
  //     own-delivery-rail guard added with the previous rename STAYS — it is
  //     keyed on video_metadata.intro_video_id, which this file stamps below, so
  //     it holds for anything this rail ever files, whatever it is called.
  const videoType = input.trigger === "contact_agent_assigned" ? "agent_intro" : "home_anniversary"
  const { data: project, error: projErr } = await svc
    .from("ai_video_projects")
    .insert({
      brokerage_id:   input.brokerageId,
      agent_id:       agentRecordId,
      contact_id:     input.contactId,
      title:          input.trigger === "contact_agent_assigned"
                        ? `Intro for ${contact.first_name}`
                        : `Home anniversary (${input.yearsAgo}y) — ${contact.first_name}`,
      script_content: script,
      video_type:     videoType,
      status:         "queued",
      usage_intent:   "public_marketing",
      audience_type:  "customer_facing",
      duration_seconds: 45,
      compliance_status: "passed",
      compliance_evaluated_at: new Date().toISOString(),
      // locale + video_metadata.tts_language_code mirror the same two keys
      // commissionMultilingualReel stamps (lib/video/multilingual-reel.ts) —
      // one vocabulary for "what language is this render" across both the
      // reel lane and the avatar lane (§6). "en" still stamps locale="en"
      // (matching multilingual-reel's own English rows) but tts_language_code
      // stays undefined so dispatchVideo's D-ID/ElevenLabs call auto-detects
      // exactly as it always has for English.
      locale: language,
      video_metadata: {
        trigger:        input.trigger,
        trigger_year:   input.triggerYear,
        intro_video_id: introVideoId,
        years_ago:      input.yearsAgo ?? null,
        ...(language !== DEFAULT_LANGUAGE ? { tts_language_code: language } : {}),
        // THE OVERRUN THIS MAKES VISIBLE (wave 53 — avatar re-audit item 2).
        // fitNarrationToBudget trims `script` to this exact number of seconds
        // BEFORE it ever reaches D-ID/ElevenLabs, but the trim is a
        // WORDS_PER_MINUTE=150 ESTIMATE — one English speaking-rate constant
        // applied to every language alike. A translated script (this reactor
        // writes DIRECTLY in `language` — draftScript's languageLine) can read
        // slower or faster than 150 wpm in its own tongue, so an estimate that
        // cleared pre-flight can still be wrong once D-ID actually speaks it.
        // AgentTalkingHeadReel's BODY window is a HARD
        // `<Video trimBefore={0} trimAfter={BODY}>` crop — unlike the separate
        // voiceover_url (snake) lane, which lib/remotion/voiceover-mixer.ts
        // TPADS to the real measured duration, nothing extends this
        // composition when the avatar track runs long. Persisting the budget
        // HERE is what lets poll-did-videos compare it against D-ID's own
        // reported `data.duration` once the render actually exists, and WARN
        // — a count that moves is the finding (§2) — instead of a silent
        // mid-sentence crop nobody is told about, most likely on exactly the
        // non-English renders this wave built.
        narration_budget_seconds: introNarrationBudget().budgetSeconds,
      },
    })
    .select("id")
    .single()
  if (projErr || !project) {
    await sentinelWrite(svc, svc.from("agent_intro_videos")
      .update({ status: "failed", error_message: `ai_video_projects: ${projErr?.message}` })
      .eq("id", introVideoId!), { table: "agent_intro_videos", flow: "intro_video_fail", reason: "failure stamp; the failure is returned to the caller" })
    return { ok: false, status: "failed", reason: "video project insert failed" }
  }

  const { error: introLinkErr } = await svc.from("agent_intro_videos")
    .update({ video_project_id: project.id, status: "rendering" })
    .eq("id", introVideoId!)
  if (introLinkErr) return { ok: false, status: "failed", reason: `intro ledger could not be linked to its video project: ${introLinkErr.message}` }

  // ─── ASK FOR THE ASSEMBLY, NOT JUST THE AVATAR ──────────────────────────────
  // OWNER RULING: "the video for the welcome email/portal info for the newly
  // converted lead to contact, finishes and then embeds into the email. usually
  // the did avatar url is taken from the user's settings (twin studio created),
  // then remotion assembles the complete video together."
  //
  // Every part of that was built except the request. Twin Studio writes
  // agent_voice_profiles, presenter-media resolves the avatar off it, step 3
  // above gates on it, /api/did/generate-video submits, poll-did-videos polls,
  // and on completion poll-did-videos calls enqueueAvatarCompositionForProject —
  // which enqueues the Remotion composition with the avatar URL wired into
  // input_props. But that handoff fires ONLY when the project declares
  // provider_metadata.target_composition_id, and the ONLY writers of that key
  // were the listing-presentation path and the Director rail. This file had ZERO
  // occurrences of it, so the welcome video was the one avatar lane that skipped
  // the handoff: `skipped: "no target_composition_id — not a composition
  // request"`, forever, silently. The deliverable was a bare D-ID talking head —
  // no Remotion assembly, no brand chrome, no bookends, no outro CTA.
  //
  // BOTH TRIGGERS, ONE REQUEST. This was assignment-only while
  // `AnniversaryEquityReelInput` sat above claiming the anniversary lane had its
  // own intended composition. It did not: that type had no writer and no reader
  // (see the tombstone at the top of this file), so "the anniversary declares
  // EquityReportReel" was a comment, not a wire, and the anniversary video
  // shipped as the same bare talking head the welcome video used to ship as —
  // the identical defect, one trigger over. The data-driven equity reel lives on
  // the Director rail (lib/video/video-director.ts selectVideoFormat, commissioned
  // by lib/kernel/equity-trigger.ts) and is untouched by this.
  //
  // The eyebrow and CTA differ per trigger and come out of the ONE chrome table
  // in lib/video/avatar-render-orchestrator.ts; a trigger with no chrome row
  // yields no request rather than a guessed one.
  //
  // COMPLIANCE SURVIVES THE STEP (§5). This runs AFTER the pre-flight
  // evaluateOutbound + redraft gate above, and `script` here is the gated text.
  // The only client-facing string the assembly adds is the caption strip, which
  // is cut VERBATIM from that gated script — the assembly authors nothing, so
  // there is no copy in the finished video that the fair-housing gate never saw.
  let compositionRequest: IntroCompositionRequest | null = null
  {
    try {
      const identity = await resolveDirectorIdentity(svc, input.brokerageId, agentUserId)
      const params = {
        projectId:     project.id,
        script,
        agentName:     identity.agentName,
        agentPhotoUrl: identity.agentPhotoUrl,
        brand:         brandBlock(identity),
        trigger:       input.trigger,
      }
      compositionRequest = buildIntroCompositionRequest(params)
      if (!compositionRequest) {
        // The builder asks the SAME content-contract question render-composition
        // asks, so a null here means the render would have been CANCELLED. Say
        // which prop was missing rather than parking the welcome email behind a
        // composite that was never coming; the D-ID cut stands as the deliverable.
        console.warn(
          `[intro-video-reactor] project ${project.id}: no Remotion assembly requested — ` +
          `${describeIntroCompositionGap(params).join(", ") || "unknown"} could not be established. ` +
          `The D-ID cut will be delivered un-assembled.`
        )
      }
    } catch (e) {
      console.warn(`[intro-video-reactor] project ${project.id}: assembly request skipped — ${(e as Error).message}`)
    }
  }

  const submission = await dispatchVideo({
    brokerageId:    input.brokerageId,
    userId:         agentUserId,
    contactId:      input.contactId,
    templateId:     script,
    recipientEmail: contact.email ?? "",
    recipientName:  contact.first_name ?? undefined,
    scriptVars: {
      first_name: contact.first_name ?? "",
      trigger:    input.trigger,
      years_ago:  String(input.yearsAgo ?? 0),
    },
    // THE MISSING READER (lib/providers/dispatch.ts DispatchVideoParams) —
    // the resolved language actually reaches the ElevenLabs TTS call now.
    // Omitted for "en" so an English render's request body is byte-identical
    // to before this field existed.
    ...(language !== DEFAULT_LANGUAGE ? { ttsLanguageCode: language } : {}),
    systemSource:   `intro_video.${input.trigger}`,
    metadata: {
      ai_video_project_id: project.id,
      intro_video_id:      introVideoId,
    },
  })
  if (!submission.success || !submission.messageId) {
    // BOTH ledgers, not just one. The ai_video_projects row was inserted above
    // at 'queued'; leaving it there while agent_intro_videos says 'failed' is
    // two tables disagreeing about the same render, and the videos board reads
    // the one that still claims to be in flight.
    await sentinelWrite(svc, svc.from("agent_intro_videos")
      .update({ status: "failed", error_message: `dispatchVideo: ${submission.error ?? "no provider job id returned"}` })
      .eq("id", introVideoId!), { table: "agent_intro_videos", flow: "intro_video_fail", reason: "failure stamp; the failure is returned to the caller" })
    await sentinelWrite(svc, svc.from("ai_video_projects")
      .update({
        status:        "failed",
        error_message: `Render not started: ${submission.error ?? "the video provider returned no job id"}`.slice(0, 800),
      })
      .eq("id", project.id), { table: "ai_video_projects", flow: "intro_video_fail", reason: "failure stamp; the failure is returned to the caller" })
    return { ok: false, status: "failed", reason: submission.error ?? "dispatchVideo failed" }
  }

  // ─── LINK THE RENDER TO THE POLLER ──────────────────────────────────────────
  // Submitting is not the same as being pollable. app/api/cron/poll-did-videos
  // selects status='generating' AND provider_job_id IS NOT NULL AND
  // provider_metadata->>provider='did'; a row left at 'queued' with no job id
  // matches none of it. Without this stamp D-ID renders the video and bills for
  // it, the poller never adopts the job, video_url is never written, and
  // app/api/cron/intro-video-email-backfill — which waits on project.video_url
  // — never sends. The submission half was here; the submission→poll link was
  // not, so every intro and anniversary reel rendered into a void.
  // `mode` is read back by that cron to choose /clips vs /talks (a wrong guess
  // makes it take a 404 as terminal on a live render).
  const { error: stampError } = await svc
    .from("ai_video_projects")
    .update({
      status:          "generating",
      provider_job_id: submission.messageId,
      provider_status: "processing",
      video_provider:  "did",
      provider_metadata: {
        provider:       "did",
        mode:           profile.did_video_url ? "clip" : "talk",
        talk_id:        submission.messageId,
        intro_video_id: introVideoId,
        trigger:        input.trigger,
        // target_composition_id + input_props + entity_type/entity_id. THE
        // MISSING LINK: without these keys enqueueAvatarCompositionForProject
        // skips this project and the Remotion assembly is never requested.
        // Spread last and possibly empty, so the anniversary lane's metadata is
        // byte-identical to what it was before this change.
        ...(compositionRequest ?? {}),
      },
      error_message: null,
      // updated_at moves with provider_metadata (wave 159 round QZ, fix lane FP3 — FP1 note 3): the Video Studio's cut save and
      // every other compare-and-set on ai_video_projects.updated_at (lib/video/video-staging.ts saveVideoStudioCut) see this write.
      updated_at: new Date().toISOString(),
    })
    .eq("id", project.id)

  if (stampError) {
    // The D-ID job is REAL but unlinked, so it cannot be polled. Left at
    // 'queued' on purpose — that is the truthful "staged, no worker took it"
    // state the 2h reaper owns — and the job id is logged so the render can be
    // reattached by hand. Marking it 'failed' would be a second false claim.
    console.error(
      `[intro-video-reactor] project ${project.id} could not be linked to D-ID job ${submission.messageId}: ${stampError.message}`
    )
  }

  // Audit row + reactor (was a bare insert nobody downstream heard).
  const { emitKernelEvent } = await import("@/lib/kernel/emit")
  await emitKernelEvent({
    brokerageId: input.brokerageId,
    actorUserId: agentUserId,
    event:       KernelEvent.VIDEO_GENERATION_REQUESTED,
    metadata: {
      intro_video_id:      introVideoId,
      ai_video_project_id: project.id,
      trigger:             input.trigger,
      // 106B: the experience this render serves, when the journey planner asked for it.
      ...(input.request ? { planner_request: { source: input.request.source, experience: input.request.experience, ledger_action_id: input.request.ledgerActionId ?? null } } : {}),
    },
    entityId:   project.id,
    entityType: "ai_video_project",
    source:     "system",
  })

  return {
    ok:             true,
    status:         "rendering",
    videoProjectId: project.id,
    introVideoId,
  }
}

// ─── AI Gateway script generation w/ optional violation feedback ────────────

async function draftScript(args: {
  trigger:     IntroTrigger
  firstName:   string
  personaRaw:  string | null
  yearsAgo?:   number
  /**
   * THE SITUATION, AND THE RULES, AS INPUTS TO THE WRITING (§5).
   *
   * Owner ruling: "we only sent content to leads and contacts that are
   * personalized and situation, them first messaging." A welcome video that
   * opens "Hi there, great to have you" is the defect — the platform already
   * knows why this person is here.
   *
   * Both halves are rendered into the prompt BELOW the role line and ABOVE the
   * length rules, so the model reads what it may say and what it may not before
   * it reads how long to be. The facts arrive already fair-housing screened by
   * lib/contact-promotion/welcome-situation.ts; the directives are the floor
   * (protected classes, "perfect for", steering proxies, no price promises)
   * plus, when a market is named, the explicit "name the place, say nothing
   * about its people" rule.
   *
   * Omitted → the prompt is byte-identical to the prior one.
   */
  situation?:  ScriptSituation
  /**
   * THE TENANT THE SPEND BELONGS TO. lib/ai/models.ts writes the
   * `ai_tool_usage` row only when `brokerageId` is present; without it the call
   * is not ledgered anywhere and the caller is responsible for booking it. No
   * caller here ever did, so every intro / anniversary script and every
   * compliance redraft was unbilled and uncapped spend against a ledger that
   * feeds `meter_readings.ai_tokens` and the overage projection.
   */
  brokerageId?: string | null
  /** users.id — `ai_tool_usage.user_id` FKs to users. */
  agentUserId?: string | null
  /** agents.id — `ai_tool_usage.agent_id` FKs to agents. The two are DISJOINT. */
  agentRecordId?: string | null
  /** Wave 22 — when the contact is already on the newsletter list at
   *  assignment time, the script mentions the weekly cadence so they
   *  recognize the next Tuesday send. Ignored for anniversary trigger. */
  isNewsletterSubscriber?: boolean
  /**
   * THE RESOLVED LANGUAGE (resolveContactLanguage's output, or
   * DEFAULT_LANGUAGE). "en" adds NO instruction to the prompt — the writing
   * rules below were English-implicit before this field existed, and stay
   * byte-for-byte identical for every English draft.
   */
  language?:  string
  /** When non-empty, this is a redraft. The model is fed the specific
   *  evaluateOutbound violations from the prior attempt and asked to fix
   *  them — much cheaper than a wasted D-ID render. */
  violations:  string[]
}): Promise<string> {
  const personaLine = args.personaRaw
    ? `The recipient's persona is: ${args.personaRaw}. Match that register.`
    : ""
  // The situation block. THEM-FIRST is stated as an instruction, not assumed:
  // the gate scores the produced script on client-focused pronouns, so the
  // writer is told the target rather than being graded against it afterwards.
  const situationBlock = args.situation && args.situation.facts.length > 0
    ? `\n\nWHAT YOU ALREADY KNOW ABOUT THEM — build the script around THIS, not around yourself. Speak to their situation in their words, and never read a fact back as a label:\n- ${args.situation.facts.join("\n- ")}\n\nEvery sentence should be about THEM and what happens next for them. Do not list your credentials, your brokerage's history, or your production numbers.`
    : ""
  // The compliance block, written as WRITING RULES. This is the §5 requirement
  // in its literal form — the rules reach the model that composes the script,
  // not only the scan that grades it.
  const complianceBlock = args.situation && args.situation.complianceDirectives.length > 0
    ? `\n\nRULES THAT GOVERN WHAT YOU MAY WRITE (these bind the script itself — a script that breaks one is rewritten, not published):\n- ${args.situation.complianceDirectives.join("\n- ")}`
    : ""
  // Wave 22 — newsletter cadence reference (assignment trigger only).
  const newsletterLine = args.trigger === "contact_agent_assigned" && args.isNewsletterSubscriber
    ? "They're also signed up for the weekly newsletter — mention they'll get the first issue next Tuesday so they recognize it in their inbox. Keep it to one short line."
    : ""
  // THE LANGUAGE DIRECTIVE. ADDITIVE — "en"/unset renders "" (no line added),
  // so an English draft's prompt is byte-for-byte what it always was. A
  // resolved non-English language gets ONE explicit instruction, ahead of the
  // length rules for the same reason situationBlock/complianceBlock sit above
  // them: the model reads WHAT LANGUAGE before it reads HOW LONG.
  const languageLine = args.language && args.language !== "en"
    ? `\n\nWrite the ENTIRE script in ${languageName(args.language)} — every sentence, no English mixed in. The recipient's preferred language is ${languageName(args.language)}.`
    : ""
  const violationLine = args.violations.length > 0
    ? `\n\nYour previous draft failed the brokerage's compliance gate with these violations:\n- ${args.violations.join("\n- ")}\n\nRewrite the script so EVERY one of these violations is resolved. Same length + same intent, just compliance-clean.`
    : ""
  // THE ANNIVERSARY GREETING, composed before the prompt so the SAME string is
  // both what the writer is asked for and what the enforcement falls back to.
  // LOCALIZED (wave 52 — task item 3): the English template is translated to
  // args.language BEFORE it reaches the prompt below — see
  // localizedAnniversaryGreeting's header for why this fixed a real bug (the
  // prompt used to interpolate the ENGLISH greeting "word for word" into a
  // script otherwise instructed to be written entirely in a different
  // language, and the enforcement's English-only shape check then double-
  // greeted an already-correctly-translated model draft).
  const englishGreeting = anniversaryGreeting({ firstName: args.firstName, yearsHeld: args.yearsAgo ?? null })
  const greeting = args.trigger === "home_anniversary"
    ? await localizedAnniversaryGreeting(englishGreeting, args.language)
    : englishGreeting
  const budget = introNarrationBudget()

  // ── THE ASSIGNMENT ASK IS DERIVED FROM THE SAME COMPOSITION (§2/§6) ─────────
  // WHAT THIS PROMPT USED TO ASK, and why it was wrong:
  //
  //   "Write a 30-45 second video script … 90-130 words."
  //
  // That retired sentence is reproduced UNBROKEN here on purpose — the guard
  // (scripts/narration-word-budget-guard.ts) asserts it is gone from live code
  // (comment-stripped source) while this tombstone keeps the record §1 requires.
  // The welcome video rides the SAME AgentTalkingHeadReel the anniversary does:
  // 420 frames @ 30fps = 14s, ~28 budgeted words at the one WORDS_PER_MINUTE.
  // "90-130 words" was 3-4× that, the maxTokens ceiling of 300 paid for the
  // overflow (§5 — ai_tool_usage is the cost ledger), and the composition's
  // 10-second BODY window cut the agent off mid-sentence. Both branches now ask
  // narrationLengthDirective(budget) and pay narrationMaxTokens(budget).
  const basePrompt = args.trigger === "contact_agent_assigned"
    ? `Write a video script for a real estate agent introducing themselves to a new contact named ${args.firstName}.
Voice: first-person, warm, professional. ${personaLine} ${newsletterLine}${situationBlock}${complianceBlock}
Open with a hook tied to their journey, not a sales pitch. State your role in one line. Close with a single, specific next step (text/email back to schedule a call).
${narrationLengthDirective(budget)}
No jargon left unexplained. No commitments on specific rates or valuations. No exclamation marks. Avoid any reference to protected characteristics (race, religion, family status, national origin, gender, sexual orientation, disability, source of income). Avoid words like "perfect for families" or any phrasing that implies preference. Return ONLY the script text the agent will speak on camera.`
    // ── THE HAPPY ANNIVERSARY WITH AN EQUITY REPORT ─────────────────────────
    // OWNER RULING: "anniversary video is a happy anniversary with an equity
    // report." The order of the two halves is the framing, so it is the order
    // of the instructions.
    //
    // WHAT THIS PROMPT USED TO BE, and why each part of it was wrong:
    //
    //   "Acknowledge the anniversary without being saccharine. Mention you've been thinking about them.
    //    End with a low-pressure invitation (catch up coffee, market update on their neighborhood, no pitch).
    //    80-110 words. No specific home-value claims. No guaranteed returns or appreciation language.
    //    Avoid any reference to protected characteristics."
    //
    // Those three retired sentences are reproduced UNBROKEN above on purpose:
    // scripts/anniversary-video-delivery-simulator.ts asserts both that they are
    // gone from live code (stripped source) and that they are still findable in
    // RAW source — the second half is the control proving the first half's
    // finder works at all. A tombstone is not a call site (§2), and this one has
    // to stay legible to the finder that depends on it.
    //
    //   · "Acknowledge the anniversary" IS NOT A GREETING. The composition's
    //     eyebrow said HAPPY HOME ANNIVERSARY over an agent who never said it,
    //     and the caption strip burned into the video is cut verbatim from
    //     whatever sentence the model happened to open with.
    //   · "No specific home-value claims. No guaranteed returns or appreciation
    //     language." FORBADE THE SECOND HALF OUTRIGHT. The client watched an
    //     equity report they were never told about, on a portal card whose body
    //     was the whole equity story, while the agent on screen was under
    //     instructions not to mention it.
    //   · "80-110 words" was 3-4x the budget the composition can speak, and
    //     nothing measured it — see introNarrationBudget above.
    //   · The lone protected-characteristics sentence was the ENTIRE
    //     compliance-first apparatus on this trigger: `situationBlock` and
    //     `complianceBlock` were interpolated into the assignment branch only,
    //     so the brokerage's own directives reached one of the two writers.
    //     Both blocks are rendered here now, from
    //     ANNIVERSARY_WRITING_DIRECTIVES, and the hardcoded sentence is KEPT
    //     verbatim as the floor that survives an empty situation.
    : `Write a home-anniversary video script for ${args.firstName}, who closed on their home ${args.yearsAgo} year${(args.yearsAgo ?? 0) > 1 ? "s" : ""} ago.

THIS IS A HAPPY ANNIVERSARY THAT CARRIES THEIR EQUITY REPORT, in that order. It is a celebration of their homeownership milestone first; the value update is the good news you bring to it, not the subject of the video.
Open with exactly this greeting, word for word: "${greeting}"
Voice: first-person, warm, professional. ${personaLine}${situationBlock}${complianceBlock}
Then, in one or two sentences, give them the value update using ONLY the figures above, calling each one an estimate in the same sentence you say it. Close with a warm, no-pressure invitation to catch up — no pitch, nothing to sign up for.
${narrationLengthDirective(budget)}
Avoid any reference to protected characteristics. Return ONLY the script text the agent will speak on camera.`

  const { text } = await generateTextRouted({
    feature:     "intro_video_script",
    // REALISM (wave 55) + THE CHARTER (lane 76D): withSpokenScriptStandards
    // (lib/video/realism-profile.ts) appends the SCRIPT_QUALITY_CHARTER and
    // SPOKEN_REALISM_DIRECTIVE for BOTH triggers — them-first / never salesy
    // / never basic, then contractions, one idea per sentence, no AI
    // self-reference, no stock phrases, specific facts, a natural sign-off.
    // Placed AFTER the trigger-specific ask (so an exact word-for-word
    // greeting instruction is not overridden) and BEFORE the language/
    // violation lines, matching this prompt's existing ordering.
    prompt:      withSpokenScriptStandards(basePrompt) + languageLine + violationLine,
    // BOTH lanes pay for the words the composition can actually speak — the
    // ONE token budget sized from the ONE word budget. The assignment lane's
    // prior flat 300 bought ~3× the text the 14s reel can carry, and the
    // overflow was billed to ai_tool_usage and then thrown away (§5).
    maxTokens:   narrationMaxTokens(budget),
    temperature: 0.6,
    // BOOK THE SPEND. `?? null` and not `?? ""` — these land in uuid columns and
    // Postgres refuses '' with 22P02, which logAIUsage swallows into a console
    // line, so a malformed id would vanish from the ledger exactly like the
    // missing brokerage did.
    brokerageId: args.brokerageId ?? null,
    ...(args.agentUserId   ? { userId:  args.agentUserId }   : {}),
    ...(args.agentRecordId ? { agentId: args.agentRecordId } : {}),
  })

  // ── THE GREETING IS ENFORCED HERE, INSIDE THE DRAFT — §5 ────────────────────
  // A prompt instruction is a request; this is the guarantee. It runs BEFORE the
  // function returns, which means the greeting is part of the text
  // `evaluateOutbound` grades and part of the text a redraft is asked to fix. Add
  // it after the gate instead and it becomes a line of client-facing copy no
  // compliance gate ever saw — the exact hole avatar-render-orchestrator names
  // about the caption strip, one step earlier in the pipeline.
  //
  // NEVER REWRITES: a draft that already opens with a happy anniversary keeps its
  // own words. See lib/video/anniversary-script.ts.
  if (args.trigger === "home_anniversary") {
    // REUSES `greeting` from above — the SAME (localized) string the prompt
    // just asked the writer to open with, so the enforcement's normalized-
    // substring fallback (anniversary-script.ts opensWithAnniversaryGreeting)
    // is comparing against exactly what the model was told, not recomputing
    // a second, possibly-differently-translated greeting.
    return enforceAnniversaryGreeting(text.trim(), greeting)
  }
  return text.trim()
}
