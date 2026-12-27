"use server"

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { toLibraryScriptType } from "@/app/types/video-generation"
import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import { requireCaller, requireStaffCaller } from "@/lib/auth/require-caller"
// TOMBSTONE (dead-import tranche): `callConnector`
// (lib/agentic-os/connector-gateway.ts) was imported here and never called —
// this file makes no outbound HTTP of its own. The provider call for its render
// path goes through app/actions/external-services.ts:generateAvatarVideo →
// lib/did/index.ts, which is the one D-ID door. Nothing was lost.
//
// TOMBSTONE (dead-import tranche): `resolveProvider` (lib/kernel/providers.ts:85)
// was imported and never called. The VIDEO provider is resolved by
// `resolveVideoProvider` inside the canonical creator this file delegates to —
// app/actions/video/create-video-project.ts:669 — which also stamps the
// provider_* columns. A second resolution here would have been a second opinion.
import { isValidUUID } from "@/lib/validations"
import { KernelEvent } from "@/lib/kernel/events"
import { incrementFeatureUsage } from "@/lib/kernel/0.1-feature-access"
import { mayUseFeature } from "@/lib/billing/billing-access"
import { checkBrandCompliance } from "@/lib/kernel/brand-compliance"
import {
  buildComplianceSystemBlocks,
  precheckBriefForFairHousing,
  postcheckScript,
  detectFairHousingRedFlags,
  scriptHardFairHousingFlags,
  escalateScriptToHumanReview,
} from "@/lib/video/script-compliance"
import type { ScriptType, ApprovalStatus, VideoScript, ScriptVariation, VideoEventType } from "@/app/types/video-generation"
import { VIDEO_EVENT_TYPES, PERFORMANCE_THRESHOLDS } from "@/app/types/video-generation"

// ONE spelling of the per-lead value ESTIMATE behind the analytics page's
// "Est. Lead Value" figure (`estimatedLeadValue`, §6). It was `* 500` inline at
// four writer sites across this file and app/api/video/engagement/route.ts,
// persisted into `video_performance_tracking.estimated_roi` — a column that is
// now written by nothing and read by nothing (tombstones at each former site).
// It is an ESTIMATE of gross lead VALUE, not an ROI: no spend is recorded for
// video, so no ROI can be computed here — that word belongs to
// lib/campaigns/roi-calculator.ts, which reports NULL until a spend exists.
//
// PRODUCT DIVERGENCE — recorded, not resolved (§6). This is $500 per lead. The
// other "Est." surfaces in the tree price a lead at $10,000:
//   lib/analytics/vendor-roi.ts:119        (qualified × $10k proxy − spend) / spend
//   lib/territory/metrics-aggregator.ts:115 (conversions × $10k proxy) / total_cost
//   app/dashboard/admin/farm-intelligence + provider-intelligence, and the mail
//   create-campaign-dialog, render those percentages.
// Two spellings of "what a lead is worth" is the §6 defect; which number is the
// product's is a ruling for the owner, and the two must then be one constant.
// Until that ruling, this page says "$500 per lead" beside its figure so the
// reader can see which estimate they are looking at.
const VIDEO_LEAD_VALUE_ESTIMATE = 500

/** 159F5 (R2D-05): a render HELD by createVideoProject's compliance scan, returned as the hold in words — never thrown as a crash. */
function renderHeld(created: { error?: string | null; complianceReviewId?: string | null }): { success: false; complianceHold: true; complianceReviewId: string | null; error: string } {
  return { success: false, complianceHold: true, complianceReviewId: created.complianceReviewId ?? null, error: created.error ?? "Compliance HOLD: this script is held for a human compliance review and was not rendered." }
}
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
// THE ONE speaking-pace vocabulary (§6). The word counts a duration tier asks
// for are DERIVED from its declared seconds at WORDS_PER_MINUTE — never a
// second hand-typed range beside the seconds they restate.
import { targetWordCount, shortFormStructureDirective } from "@/lib/video/script-structure"

// ─── Auth helper ──────────────────────────────────────────────────────────────
//
// Every function in this file previously trusted caller-supplied brokerageId
// / agentId / userId without authentication. Any signed-in (or even
// unauthenticated, for some reads) user could:
//   - List/read any brokerage's video scripts, templates, performance data
//   - Burn paid HeyGen + Claude inference under our API keys
//   - Insert scripts/variations/queue items under arbitrary brokerages/agents
//   - Forge engagement events against another brokerage's videos
// This helper resolves identity from the session; callers ignore the
// caller-supplied IDs and use session-derived values.
// TOMBSTONE (§1.1, 2026-09-08): local `requireCaller` lived here; survivor
// lib/auth/require-caller.ts:requireCaller (this lane's fold-in of the
// 2026-09-03 wave-26 survivor)

// TOMBSTONE (§1, wave 56 dead-code sweep): `resolveAgentIdForCaller` stood
// here, never called — an exact duplicate of
// lib/auth/require-caller.ts:187 requireCallerWithAgent, which already
// resolves agents.id via agents.user_id off the SESSION-derived caller
// (never a parameter) and returns it as `.agentId`. Nothing here that the
// survivor lacks; delete rather than wire a second identity resolver.

// ============================================
// VIDEO SCRIPT LIBRARY — CANONICAL TABLE
// Table: public.video_scripts_library
// ============================================

export async function getVideoScriptLibrary(filters?: {
  brokerageId?: string  // ignored — derived from session
  agentId?: string
  scriptType?: ScriptType
  templateBacked?: boolean
  approvalStatus?: ApprovalStatus
  includeVariationCount?: boolean
}): Promise<VideoScript[]> {
  const auth = await requireCaller()
  if (!auth.ok) return []

  const supabase = createServiceClient()

  let query = supabase
    .from("video_scripts_library")
    .select(`
      *,
      video_templates(id, template_name, category),
      script_variations(id)
    `)
    .eq("is_active", true)
    .eq("brokerage_id", auth.brokerageId)
    .order("created_at", { ascending: false })

  if (filters?.agentId && isValidUUID(filters.agentId)) {
    // agent_id here is agents.id — caller-supplied filter, but already
    // pre-scoped by brokerage so they can only narrow within their own.
    query = query.eq("agent_id", filters.agentId)
  }
  if (filters?.scriptType) {
    query = query.eq("script_type", filters.scriptType)
  }
  if (filters?.templateBacked === true) {
    query = query.not("template_id", "is", null)
  } else if (filters?.templateBacked === false) {
    query = query.is("template_id", null)
  }
  if (filters?.approvalStatus) {
    query = query.eq("approval_status", filters.approvalStatus)
  }

  const { data, error } = await query

  if (error) {
    console.error("[video-generation] Error fetching video scripts:", error)
    return []
  }

  // Map variation count
  return (data || []).map(script => ({
    ...script,
    variation_count: script.script_variations?.length ?? 0,
    template: script.video_templates ?? null,
  }))
}

export async function getVideoScriptById(scriptId: string): Promise<VideoScript | null> {
  if (!isValidUUID(scriptId)) return null

  const auth = await requireCaller()
  if (!auth.ok) return null

  const supabase = createServiceClient()

  const { data, error } = await supabase
    .from("video_scripts_library")
    .select(`
      *,
      video_templates(id, template_name, category, default_script, duration_seconds),
      script_variations(*)
    `)
    .eq("id", scriptId)
    .eq("brokerage_id", auth.brokerageId)
    .single()

  if (error) {
    console.error("[video-generation] Error fetching script:", error)
    return null
  }

  // FLATTENED THE SAME WAY THE LIST READ FLATTENS IT.
  //
  // This returned the raw row, whose template embed is named `video_templates`
  // — but the one reader of this function, the script detail sheet at
  // app/dashboard/videos/library/page.tsx:873, renders `selectedScript.template
  // .template_name`. That property was never produced by anything, so the
  // "Template: …" line in the detail sheet could not render for any script, ever.
  // getVideoScriptLibrary (above) already does this mapping for the list; the
  // by-id read simply never got the other half.
  // THE WRITER RULE, ASKED READ-ONLY (lane YL — CLAUDE.md §5: a hard fair-housing finding is never self-approved). The detail
  // sheet says in plain words why THIS viewer cannot approve their own script — and how to clear a hard finding — before the
  // button is pressed: the same verdict the approve door asks (scriptSelfApprovalVerdict over scriptHardFairHousingFlags), with
  // the SESSION seat. It writes nothing. Not answered (a throw) = null: the screen claims nothing and the door still asks.
  let writerApproval: VideoScript["writer_approval"] = null
  try {
    const text = String((data as { script_content?: string | null }).script_content ?? "")
    const findings = scriptHardFairHousingFlags(text)
    const { scriptSelfApprovalVerdict } = await import("@/lib/kernel/approval-authority")
    const v = await scriptSelfApprovalVerdict(supabase, {
      brokerageId: auth.brokerageId, userId: auth.userId, userType: auth.userType,
      script: { agentId: (data as { agent_id?: string | null }).agent_id ?? null, createdBy: (data as { created_by?: string | null }).created_by ?? null },
      hardFairHousingFlags: findings,
    })
    const refused = v.self && !v.allowed
    writerApproval = { refused, reason: v.self && !v.allowed ? v.reason : null, hardFairHousingFindings: findings }
  } catch (e) {
    console.error("[video-generation] the writer rule could not be asked for the detail sheet:", e instanceof Error ? e.message : String(e))
  }

  return {
    ...data,
    template: data.video_templates ?? null,
    variation_count: Array.isArray(data.script_variations) ? data.script_variations.length : 0,
    writer_approval: writerApproval,
  } as VideoScript
}

export async function saveVideoScript(data: {
  brokerageId?: string  // ignored — derived from session
  agentId?: string
  listingId?: string
  contactId?: string
  templateId?: string
  scriptType: ScriptType
  title: string
  scriptContent: string
  durationTargetSeconds?: number
  brandVoiceTone?: string
  approvalStatus?: ApprovalStatus
  complianceReviewNotes?: string
  requiredBrandAssets?: Record<string, any>
  aiGenerated?: boolean
  createdBy?: string  // ignored — derived from session
}) {
  const auth = await requireStaffCaller()
  if (!auth.ok) throw new Error(auth.error)
  const brokerageId = auth.brokerageId
  const createdBy = auth.userId

  const supabase = createServiceClient()

  // If caller supplied agent_id, verify it belongs to their brokerage
  if (data.agentId && isValidUUID(data.agentId)) {
    const { data: agentRow } = await supabase
      .from("agents").select("brokerage_id").eq("id", data.agentId).maybeSingle()
    if (!agentRow || agentRow.brokerage_id !== brokerageId) {
      throw new Error("Forbidden: agent not in your brokerage")
    }
  }
  // Same for listing
  if (data.listingId && isValidUUID(data.listingId)) {
    const { data: lstRow } = await supabase
      .from("listings").select("brokerage_id").eq("id", data.listingId).maybeSingle()
    if (!lstRow || lstRow.brokerage_id !== brokerageId) {
      throw new Error("Forbidden: listing not in your brokerage")
    }
  }
  if (data.contactId && isValidUUID(data.contactId)) {
    const { data: ctRow } = await supabase
      .from("contacts").select("brokerage_id").eq("id", data.contactId).maybeSingle()
    if (!ctRow || ctRow.brokerage_id !== brokerageId) {
      throw new Error("Forbidden: contact not in your brokerage")
    }
  }

  const { data: script, error } = await supabase
    .from("video_scripts_library")
    .insert({
      brokerage_id: brokerageId,
      agent_id: data.agentId ?? null,
      listing_id: data.listingId ?? null,
      contact_id: data.contactId ?? null,
      template_id: data.templateId ?? null,
      script_type: data.scriptType,
      title: data.title,
      script_content: data.scriptContent,
      duration_target_seconds: data.durationTargetSeconds ?? null,
      brand_voice_tone: data.brandVoiceTone ?? null,
      approval_status: data.approvalStatus ?? "draft",
      compliance_review_notes: data.complianceReviewNotes ?? null,
      required_brand_assets: data.requiredBrandAssets ?? null,
      ai_generated: data.aiGenerated ?? false,
      is_active: true,
      created_by: createdBy,
      // NOTE: schema drift — compliance_approved column does not exist on
      // live video_scripts_library; insert silently drops unknown columns.
    })
    .select()
    .single()

  if (error) {
    console.error("[video-generation] Error saving script:", error)
    throw error
  }

  // Write lifecycle_events row
  await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    entityType: "video_script",
    entityId: script.id,
    brokerageId: brokerageId,
    event: KernelEvent.SCRIPT_GENERATED,
    actorUserId: createdBy,
    // Wave 102C: ONE emit (row + fan-out) — the reactor forwards this metadata as the signal payload
    // (was {}), read by named keys; agentUserId: null keeps the reactor attribution the bare fan-out had.
    metadata: {
      script_type: data.scriptType,
      ai_generated: data.aiGenerated ?? false,
      approval_status: data.approvalStatus ?? "draft",
    },
    agentUserId: null,
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  revalidatePath("/dashboard/videos")
  revalidatePath("/dashboard/videos/library")
  return script
}

/**
 * ─── THE ONE VIDEO-SCRIPT APPROVAL WRITER ────────────────────────────────────
 *
 * TOMBSTONE. `app/api/video-scripts/[id]/approve/route.ts` and its mirror
 * `app/api/video-scripts/[id]/reject/route.ts` were DELETED into this function.
 * Both were public, authenticated HTTP endpoints that wrote
 * `video_scripts_library.approval_status`, and NOTHING in the tree reached
 * either one: the only surface that moves a script through approval is
 * app/dashboard/videos/library/page.tsx:317, which calls THIS server action, and
 * the only other `fetch("/api/video-scripts…")` in the tree is a DELETE on the
 * collection route (library/page.tsx:460). A second, unreached, drifting writer
 * of a compliance column is not redundancy — it is a place for the rules to
 * disagree, and they had already begun to:
 *
 *   MERGED IN FROM THE ROUTES (things they did and this did not):
 *     · THE ROLE GATE. The routes required `isAdminOrBroker(...)`; this action
 *       required only a session. So the ONE path anybody actually used let ANY
 *       signed-in member of the brokerage approve a video script — including the
 *       agent who authored it — while the governance lived in an endpoint no
 *       button pointed at. That is the whole finding: the gate existed, and it
 *       was installed on the door nobody walks through.
 *     · `approved_at` / `rejected_at` — the routes stamped approved_at; the
 *       columns exist (scripts/schema-snapshot.ts:video_scripts_library) and
 *       nothing was filling them, so "when was this cleared" had no answer.
 *     · `approved_by` / `rejected_by` — WHO cleared it. Both FK `users`
 *       (scripts/schema-fk-map.ts), and `auth.userId` is a users id, so the
 *       classes match. Never `agents.id`.
 *     · `rejection_reason` — the routes discarded the reason entirely; the
 *       library surface already collects one and it was only being written to
 *       `compliance_review_notes`.
 *
 *   KEPT FROM THIS SURVIVOR (things it does and the routes did not):
 *     · tenant + identity derived from the SESSION, never from the URL or an
 *       argument (the `_brokerageId` / `_actorUserId` parameters are ignored);
 *     · the SCRIPT_APPROVED / SCRIPT_REJECTED lifecycle events;
 *     · revalidation of the surface the reviewer is standing on.
 *
 * The OTHER live approval path for this table — `applyMarketingAssetApproval("video_script", …)`
 * in lib/kernel/approval-queue-aggregator.ts:95, reached from the admin
 * marketing-approvals console — is deliberately NOT collapsed into this one: it
 * is the shared six-kind state machine for the unified queue, already admin-gated
 * at app/actions/marketing-ai-approvals.ts:186, and merging a per-kind writer
 * into it would be the reverse of this fix.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export async function updateScriptApprovalStatus(
  scriptId: string,
  _brokerageId: string,  // ignored — derived from session
  approvalStatus: ApprovalStatus,
  complianceReviewNotes?: string,
  _actorUserId?: string  // ignored — derived from session
) {
  if (!isValidUUID(scriptId)) throw new Error("Invalid script ID")

  const auth = await requireCaller()
  if (!auth.ok) throw new Error(auth.error)
  const brokerageId = auth.brokerageId
  const actorUserId = auth.userId

  const supabase = createServiceClient()

  // THE ROLE GATE, merged in from the deleted routes. An approval is the last
  // human stop before a script can spend provider credits and reach a client's
  // screen. Resolved from the session's own users row — never from an argument.
  // Who may approve their OWN script is one rule (scriptSelfApprovalVerdict, below).
  const { data: callerUser, error: callerUserError } = await supabase
    .from("users")
    .select("user_type")
    .eq("id", actorUserId)
    .maybeSingle()
  // supabase-js RESOLVES a refusal. An unreadable role is "we do not know whether
  // this person may approve", and the only safe rendering of that is "no".
  if (callerUserError) {
    throw new Error(`Could not verify your role — approval refused (${callerUserError.message})`)
  }
  const callerType = (callerUser as { user_type?: string } | null)?.user_type ?? ""

  // REACH (wave 159, lane 159A4). The roster admitted a team lead and every office broker to approve ANY script of the
  // tenant — and an approval releases the render (VIDEO_SCRIPT_APPROVED below). The script is judged by its agent
  // (agent_id → agents), else its author (created_by → users), through the one record rule: a team lead's own team, an
  // office broker's offices, the compliance reviewer tenant-wide (script review is that seat's documented duty). A script
  // with neither is tenant work — a tenant-wide seat's. Asked BEFORE the update and the event.
  const { data: target, error: targetErr } = await supabase
    .from("video_scripts_library")
    .select("id, agent_id, created_by, script_content")
    .eq("id", scriptId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (targetErr) throw new Error("That script could not be read — approval refused.")
  if (!target) throw new Error("That script was not found in your brokerage.")
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const owner = (target as { agent_id: string | null }).agent_id
    ? { agentId: (target as { agent_id: string }).agent_id }
    : ((target as { created_by: string | null }).created_by ?? { agentId: null })
  const reach = await assertOverseesAgentWork(supabase, { userId: actorUserId, brokerageId, userType: callerType }, owner, "script")
  if (!reach.ok) throw new Error(reach.error)
  // THE ROLE GATE, after the reach rule (wave 159 round QZ pass 11, lane YF — owner, 2026-12-26: "an agent can approve their
  // video script"): a seat outside the tenant-admin roster changes ONLY its own script; the roster decides the scripts it reaches.
  if (!isAdminOrBroker({ user_type: callerType })) {
    if (reach.basis !== "own work") throw new Error("Only brokers and admins can change a script's approval status")
  }
  // WHEN THE WRITER MAY APPROVE (lane 159F5's R2D-P2g refusal, moved into ONE rule both script doors ask — lib/kernel/
  // approval-authority.ts scriptSelfApprovalVerdict): the script's own agent approves it unless its text carries a hard
  // fair-housing finding (CLAUDE.md §5 — read here, by the one finder); any other writer is refused, except the sole seat of a
  // one-person workspace, whose self-approval the ledger records — never for a script with a hard finding (lane YL: its writer is
  // told who is over them, or to change the flagged wording and approve the new version). Rejecting or returning one's own
  // script to draft stays open.
  let soleSeat: { basis: string } | null = null
  if (approvalStatus === "approved") {
    const authority = await import("@/lib/kernel/approval-authority")
    const text = String((target as { script_content?: string | null }).script_content ?? "")
    const hardFairHousingFlags = scriptHardFairHousingFlags(text)
    const verdict = await authority.scriptSelfApprovalVerdict(supabase, {
      brokerageId, userId: actorUserId, userType: callerType,
      script: { agentId: (target as { agent_id: string | null }).agent_id ?? null, createdBy: (target as { created_by: string | null }).created_by ?? null },
      hardFairHousingFlags,
    })
    if (verdict.self && !verdict.allowed) throw new Error(verdict.reason)
    if (verdict.self && verdict.allowed && verdict.soleSeat) soleSeat = { basis: verdict.basis }
  }

  const now = new Date().toISOString()
  const decision: Record<string, unknown> = {
    approval_status: approvalStatus,
    compliance_review_notes: complianceReviewNotes ?? null,
    updated_at: now,
  }
  // EVERY column named here is verified present on `video_scripts_library` in
  // scripts/schema-snapshot.ts — PostgREST refuses an UPDATE naming an absent
  // column ENTIRELY (PGRST204), which would turn this into a total refusal.
  if (approvalStatus === "approved") {
    decision.approved_at = now
    decision.approved_by = actorUserId
  } else if (approvalStatus === "rejected") {
    decision.rejected_at = now
    decision.rejected_by = actorUserId
    decision.rejection_reason = complianceReviewNotes ?? null
  }

  const writeDecision = async () => {
    const { data, error } = await supabase
      .from("video_scripts_library")
      .update(decision)
      .eq("id", scriptId)
      .eq("brokerage_id", brokerageId)
      .select()
      .single()

    if (error) {
      console.error("[video-generation] Error updating approval status:", error)
      throw error
    }
    return data
  }
  // OI-P7-8 (lane YF): a sole-seat self-approval is recorded on the action ledger AS ONE — who, why the exception applied, which
  // rule permitted it (law 5). Every other decision keeps its lifecycle event below.
  let script: Awaited<ReturnType<typeof writeDecision>>
  if (soleSeat) {
    const authority = await import("@/lib/kernel/approval-authority")
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const r = await ledgerSessionAction({
      brokerageId, action: authority.SCRIPT_SOLE_SEAT_SELF_APPROVAL_ACTION, actor: { type: "user", userId: actorUserId },
      subject: { type: "video_script", id: scriptId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED",
      detail: { sole_seat_self_approval: true, basis: soleSeat.basis, door: "video_library", rule: "scriptSelfApprovalVerdict" },
    }, writeDecision)
    if (r && typeof r === "object" && (r as { success?: unknown }).success === false) throw new Error(String((r as { error?: unknown }).error ?? "The approval was not recorded — nothing was approved."))
    script = r as Awaited<ReturnType<typeof writeDecision>>
  } else {
    script = await writeDecision()
  }

  // Write lifecycle event
  const eventType = approvalStatus === "approved"
    ? KernelEvent.SCRIPT_APPROVED
    : approvalStatus === "rejected"
      ? KernelEvent.SCRIPT_REJECTED
      : KernelEvent.SCRIPT_GENERATED

  await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    entityType: "video_script",
    entityId: scriptId,
    brokerageId: brokerageId,
    event: eventType,
    actorUserId: actorUserId,
    metadata: {
      approval_status: approvalStatus,
      compliance_review_notes: complianceReviewNotes,
    },
    auditOnly: true,
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  // ── RENDER FROM APPROVAL (wave 87, lane 87D) ───────────────────────────────
  // The kernel row above is the ledger; it dispatches nothing, so the routed
  // video.script_approved reaction had NO emitter and an approved script sat
  // until someone clicked render in the studio. Emitted through the ONE
  // dispatching core — service client, the SESSION's tenant (derived above,
  // never an argument), the approver proven a users row of it — whose hub
  // reaction renders the script (lib/video/render-from-approval.ts: the agent's
  // D-ID twin first, voiceover when there is none). The approval stands either
  // way; a dispatch problem is logged, and the reaction's own refusals reach
  // the agent as a notification and event_processing_log.
  if (approvalStatus === "approved") {
    const { recordLifecycleEvent } = await import("@/lib/events/lifecycle-event-core")
    const { EVENT_TYPES } = await import("@/lib/events/types")
    const emitted = await recordLifecycleEvent(supabase, brokerageId, {
      event_type: EVENT_TYPES.VIDEO_SCRIPT_APPROVED,
      user_id: actorUserId,
      source: "ui",
      entity_type: "video_script",
      entity_id: scriptId,
      payload: { script_id: scriptId, approved_by: actorUserId },
      dedupe_key: `video.script_approved:${scriptId}:${now}`,
    })
    if (!emitted.ok) {
      console.error(`[video-generation] approved script ${scriptId} — render-from-approval event not recorded: ${emitted.error}`)
    }
  }

  revalidatePath("/dashboard/videos/library")
  return script
}

/**
 * CHANGE THE FLAGGED WORDING, THEN ANOTHER COMPLIANCE PASS (wave 159 round QZ pass 11, lane YL — the user, 2026-12-27: "if there is
 * a hard fair housing flag, the user/agent will get a message about the reason for the rejection, what needs changing, then an
 * edit box to make the change, then gets another pass through compliance to approve the change so that the agent doesn't have to
 * wait for someone to approve"). The edit box on the video library's detail sheet writes HERE: the script's text is replaced in
 * place, the SAME hard fair-housing scan every approval door reads runs again on the new text (scriptHardFairHousingFlags), and
 * the SAME writer rule is asked again (scriptSelfApprovalVerdict) — so once the scan clears, the agent approves their own script
 * through the ordinary door, with no one to wait for. While a hard finding stands the answer names it again, and nothing is
 * approved here: this door changes text, never approval_status beyond returning the script to review.
 *
 * WHO MAY CHANGE IT: the same gate the approval writer above runs — the SESSION seat and tenant, the one reach rule over the
 * script's agent (or author), and a seat outside the tenant-admin roster only for its own script. An approved script is not
 * changed here (its approval was of that text). Every change leaves a lifecycle row (law 5).
 */
export async function reviseVideoScriptContent(
  scriptId: string,
  scriptContent: string,
): Promise<
  | { ok: true; scriptContent: string; writerApproval: NonNullable<VideoScript["writer_approval"]> }
  | { ok: false; error: string }
> {
  if (!isValidUUID(scriptId)) return { ok: false, error: "Invalid script ID" }
  const text = String(scriptContent ?? "").trim()
  if (!text) return { ok: false, error: "The script cannot be empty — nothing was changed." }
  if (text.length > 20_000) return { ok: false, error: "The script is longer than 20,000 characters — nothing was changed." }

  const auth = await requireCaller()
  if (!auth.ok) return { ok: false, error: auth.error }
  const brokerageId = auth.brokerageId
  const actorUserId = auth.userId
  const supabase = createServiceClient()

  const { data: callerUser, error: callerUserError } = await supabase.from("users").select("user_type").eq("id", actorUserId).maybeSingle()
  if (callerUserError) return { ok: false, error: "Your role could not be read — nothing was changed." }
  const callerType = (callerUser as { user_type?: string } | null)?.user_type ?? ""
  const { data: script, error: scriptErr } = await supabase
    .from("video_scripts_library")
    .select("id, agent_id, created_by, approval_status")
    .eq("id", scriptId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (scriptErr) return { ok: false, error: "That script could not be read — nothing was changed." }
  if (!script) return { ok: false, error: "That script was not found in your brokerage." }
  const t = script as { agent_id: string | null; created_by: string | null; approval_status: string | null }
  if (t.approval_status === "approved") return { ok: false, error: "This script is already approved, so its text is not changed here — make a copy and save it as a new script." }
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const owner = t.agent_id ? { agentId: t.agent_id } : (t.created_by ?? { agentId: null })
  const reach = await assertOverseesAgentWork(supabase, { userId: actorUserId, brokerageId, userType: callerType }, owner, "script")
  if (!reach.ok) return { ok: false, error: reach.error }
  if (!isAdminOrBroker({ user_type: callerType }) && reach.basis !== "own work") return { ok: false, error: "Only the script's own agent, or a broker or admin over them, can change it." }

  // THE SECOND PASS: the one finder, on the new text — stored as the review note, so the next reader sees what still stands.
  const findings = scriptHardFairHousingFlags(text)
  const now = new Date().toISOString()
  const { data: changedScript, error: saveErr } = await supabase
    .from("video_scripts_library")
    .update({ script_content: text, approval_status: "pending_review", compliance_review_notes: findings.length ? findings.join("; ") : null, updated_at: now })
    .eq("id", scriptId)
    .eq("brokerage_id", brokerageId)
    .select("id")
  if (saveErr) return { ok: false, error: "The change could not be saved — nothing was changed." }
  // A write that matched nothing also resolves (CLAUDE.md §3): count what came back.
  if (!changedScript || changedScript.length === 0) return { ok: false, error: "The script could not be found to change — nothing was changed. Open it again." }

  await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    entityType: "video_script",
    entityId: scriptId,
    brokerageId,
    event: KernelEvent.SCRIPT_GENERATED,
    actorUserId,
    metadata: { revision: "fair_housing_edit", hard_fair_housing_findings: findings.length, approval_status: "pending_review" },
    auditOnly: true,
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  // The writer rule, asked again for THIS seat over the new text: clear → the ordinary Approve is theirs; still flagged → said again.
  const { scriptSelfApprovalVerdict } = await import("@/lib/kernel/approval-authority")
  const v = await scriptSelfApprovalVerdict(supabase, {
    brokerageId, userId: actorUserId, userType: callerType,
    script: { agentId: t.agent_id, createdBy: t.created_by },
    hardFairHousingFlags: findings,
  })
  revalidatePath("/dashboard/videos/library")
  return { ok: true, scriptContent: text, writerApproval: { refused: v.self && !v.allowed, reason: v.self && !v.allowed ? v.reason : null, hardFairHousingFindings: findings } }
}

// ============================================
// VIDEO TEMPLATES — CANONICAL TABLE
// Table: public.video_templates
// ============================================

export async function getVideoTemplates(filters?: {
  category?: string
  scriptType?: ScriptType
}) {
  // Auth gate — video_templates is a global library (no brokerage_id in live
  // schema). Still require a session to prevent unauthenticated discovery.
  const auth = await requireCaller()
  if (!auth.ok) return []

  const supabase = createServiceClient()

  let query = supabase
    .from("video_templates")
    .select("*")
    .eq("is_active", true)
    .order("sort_order")

  if (filters?.category) {
    query = query.eq("category", filters.category)
  }
  if (filters?.scriptType) {
    query = query.contains("recommended_for", [filters.scriptType])
  }

  const { data, error } = await query

  if (error) {
    console.error("[video-generation] Error fetching video templates:", error)
    return []
  }

  return data || []
}

export async function getVideoTemplateById(templateId: string) {
  if (!isValidUUID(templateId)) return null

  const auth = await requireCaller()
  if (!auth.ok) return null

  const supabase = createServiceClient()

  const { data, error } = await supabase
    .from("video_templates")
    .select("*")
    .eq("id", templateId)
    .single()

  if (error) {
    console.error("[video-generation] Error fetching template:", error)
    return null
  }

  return data
}

// ============================================
// SCRIPT VARIATIONS — CANONICAL TABLE
// Table: public.script_variations
// ============================================

export async function getScriptVariations(scriptLibraryId: string): Promise<ScriptVariation[]> {
  if (!isValidUUID(scriptLibraryId)) return []

  const auth = await requireCaller()
  if (!auth.ok) return []

  const supabase = createServiceClient()

  // Verify the parent script belongs to caller's brokerage before reading variations
  const { data: parent } = await supabase
    .from("video_scripts_library")
    .select("brokerage_id")
    .eq("id", scriptLibraryId)
    .maybeSingle()
  if (!parent || parent.brokerage_id !== auth.brokerageId) return []

  const { data, error } = await supabase
    .from("script_variations")
    .select("*")
    .eq("script_library_id", scriptLibraryId)
    .eq("brokerage_id", auth.brokerageId)
    .order("created_at", { ascending: false })

  if (error) {
    console.error("[video-generation] Error fetching variations:", error)
    return []
  }

  return data || []
}

export async function createScriptVariation(data: {
  scriptLibraryId: string
  brokerageId?: string  // ignored — derived from session
  variationLabel: string
  variationGoal?: string
  scriptContent: string
  callToAction?: string
  audienceSegment?: string
  isAbTest?: boolean
  createdBy?: string  // ignored — derived from session
}) {
  if (!isValidUUID(data.scriptLibraryId)) {
    throw new Error("Invalid script library ID")
  }

  const auth = await requireStaffCaller()
  if (!auth.ok) throw new Error(auth.error)
  const brokerageId = auth.brokerageId
  const createdBy = auth.userId

  const supabase = createServiceClient()

  // Verify the parent script belongs to caller's brokerage
  const { data: parent } = await supabase
    .from("video_scripts_library")
    .select("brokerage_id")
    .eq("id", data.scriptLibraryId)
    .maybeSingle()
  if (!parent) throw new Error("Script not found")
  if (parent.brokerage_id !== brokerageId) throw new Error("Forbidden")

  const { data: variation, error } = await supabase
    .from("script_variations")
    .insert({
      script_library_id: data.scriptLibraryId,
      brokerage_id: brokerageId,
      variation_label: data.variationLabel,
      variation_goal: data.variationGoal ?? null,
      script_content: data.scriptContent,
      call_to_action: data.callToAction ?? null,
      audience_segment: data.audienceSegment ?? null,
      is_ab_test: data.isAbTest ?? false,
      created_by: createdBy,
      // NOTE: schema drift — compliance_approved column does not exist on
      // live script_variations; insert silently drops unknown columns.
    })
    .select()
    .single()

  if (error) {
    console.error("[video-generation] Error creating variation:", error)
    throw error
  }

  // Write lifecycle event
  // ONE EMIT (wave 101C): this row and its fan-out were two calls (an auditOnly emit, then a bare
  // processKernelEvent). One emitKernelEvent now — the reactor gets the lifecycleEventId. Equivalent:
  // same event/tenant/entity, and the reactor's reader for this event uses no metadata; agentUserId: null keeps the reactor's attribution as the bare fan-out had it.
  await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    entityType: "script_variation",
    entityId: variation.id,
    brokerageId: brokerageId,
    event: KernelEvent.SCRIPT_VARIATION_CREATED,
    actorUserId: createdBy,
    metadata: {
      script_library_id: data.scriptLibraryId,
      variation_label: data.variationLabel,
      is_ab_test: data.isAbTest ?? false,
    },
    agentUserId: null,
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })


  revalidatePath("/dashboard/videos/library")
  return variation
}

// ============================================
// VIDEO GENERATION QUEUE
// ============================================

// `queueVideoGeneration` REMOVED (Wave 6). It was a stub whose entire body was
// `return { error: "schema drift — use ai_video_projects insertion path instead" }`
// — a public HTTP endpoint that could never queue anything, with no callers.
// Survivors, which are the "ai_video_projects insertion path" its own error names:
//   • app/actions/video.ts:submitVideoGenerationJobAction — tenant-gated via
//     assertProjectInCallerBrokerage, delegating to
//     lib/kernel/video.ts:submitVideoGenerationJob (atomic project-slot claim).
//   • app/actions/video-generation.ts:generateVideoFromScript — script → project →
//     queue row → provider job, for the "I have a script" entry point.
// Nothing was ported: a stub that returns an error string has no capability to move.

// TOMBSTONE (wave 146, lane 146G — owner ruling 15; eight-step proof row `getVideoQueue` in
// scripts/manager-duplicate-proof-guard.ts): getVideoQueue DELETED here → survivor
// app/actions/link-to-video.ts:514 getVideoQueue — the session-gated, tenant-scoped reader of
// video_generation_queue (brokerage + its teams, with the project's rendered file embedded). This twin had
// no importer and no unique behaviour: after its auth gate it always returned [] (its own note: the queue has
// no agent_id column), so nothing was merged.

// ============================================
// VIDEO PERFORMANCE TRACKING — LAYER 8.5
// Tables: video_engagement_events (raw), video_performance_tracking (aggregates)
// DO NOT use video_analytics table
// ============================================

// VIDEO_EVENT_TYPES, VideoEventType, and PERFORMANCE_THRESHOLDS are imported from @/app/types/video-generation

export async function recordVideoEngagementEvent(data: {
  brokerageId?: string  // ignored — derived from session or target row
  videoAssetId?: string
  videoProjectId?: string
  contactId?: string
  eventType: VideoEventType
  watchDurationSeconds?: number
  metadata?: Record<string, any>
}) {
  if (!VIDEO_EVENT_TYPES.includes(data.eventType)) {
    throw new Error(`Invalid event type: ${data.eventType}`)
  }

  const auth = await requireStaffCaller()
  if (!auth.ok) throw new Error(auth.error)

  const supabase = createServiceClient()

  // Resolve the actual brokerage_id from the target video row to prevent a
  // hostile caller from logging events against another tenant's videos.
  //
  // MERGED 2026-08-28 from the sibling writer at
  // app/api/video/engagement/route.ts:assertVideoBelongsToTenant (§1.1 — the
  // survivor gets what it was missing BEFORE anything else happens). Two things
  // came across, and both were holes here:
  //
  //  · THE ASSET WAS RESOLVED THROUGH THE AGGREGATE, NOT THROUGH THE ASSET.
  //    `video_performance_tracking` is written BY THIS FUNCTION, so on the FIRST
  //    event for an asset there is no row — the resolve returned null, the
  //    fallback below stamped the CALLER's brokerage, and the equality test then
  //    compared that value against itself and passed. A caller in brokerage A
  //    could open the ledger on brokerage B's video_asset under A's tenant. The
  //    route consulted `video_assets` itself, which exists before any event does.
  //  · THE READS DID NOT DESTRUCTURE `error` (CLAUDE.md §3). supabase-js RESOLVES
  //    a refusal, so a refused lookup was byte-identical to "no such row" and
  //    degraded into exactly the same session fallback. A refusal now throws.
  //
  // THE ORDER MATTERS AND IS NOT ARBITRARY. video_asset_id and
  // ai_video_projects.id are the SAME ID SPACE on the wired call site
  // (app/dashboard/videos/library/page.tsx:406 passes one id as both, and
  // app/actions/contact-details.ts joins video_asset_id against
  // ai_video_projects.id), so a project id will not be found in `video_assets`.
  // Requiring the asset row would have refused the only live caller. Each source
  // is therefore consulted in turn and the FIRST that knows the id decides;
  // the session fallback is reached only when NOTHING in the schema knows it.
  let resolvedBrokerageId: string | null = null
  if (data.videoAssetId && isValidUUID(data.videoAssetId)) {
    const { data: asset, error: assetError } = await supabase
      .from("video_assets").select("brokerage_id").eq("id", data.videoAssetId).maybeSingle()
    if (assetError) throw new Error(`video_assets lookup refused: ${assetError.message}`)
    resolvedBrokerageId = (asset as { brokerage_id?: string | null } | null)?.brokerage_id ?? null

    if (!resolvedBrokerageId) {
      const { data: tracking, error: trackingError } = await supabase
        .from("video_performance_tracking").select("brokerage_id").eq("video_asset_id", data.videoAssetId).maybeSingle()
      if (trackingError) throw new Error(`video_performance_tracking lookup refused: ${trackingError.message}`)
      resolvedBrokerageId = (tracking as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
    }
  }
  if (!resolvedBrokerageId && data.videoProjectId && isValidUUID(data.videoProjectId)) {
    const { data: proj, error: projError } = await supabase
      .from("ai_video_projects").select("brokerage_id").eq("id", data.videoProjectId).maybeSingle()
    if (projError) throw new Error(`ai_video_projects lookup refused: ${projError.message}`)
    resolvedBrokerageId = (proj as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  }
  // The shared id space again: a videoAssetId that is really a project id is
  // resolved through the projects table rather than being handed the fallback.
  if (!resolvedBrokerageId && data.videoAssetId && isValidUUID(data.videoAssetId)) {
    const { data: projAsAsset, error: projAsAssetError } = await supabase
      .from("ai_video_projects").select("brokerage_id").eq("id", data.videoAssetId).maybeSingle()
    if (projAsAssetError) throw new Error(`ai_video_projects lookup refused: ${projAsAssetError.message}`)
    resolvedBrokerageId = (projAsAsset as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  }
  // Fall back to session brokerage if no video row exists yet (first event).
  if (!resolvedBrokerageId) resolvedBrokerageId = auth.brokerageId
  if (resolvedBrokerageId !== auth.brokerageId) {
    throw new Error("Forbidden")
  }
  const brokerageId = resolvedBrokerageId

  // 1. Insert raw event into video_engagement_events
  const { data: event, error: eventError } = await supabase
    .from("video_engagement_events")
    .insert({
      brokerage_id: brokerageId,
      video_asset_id: data.videoAssetId || null,
      contact_id: data.contactId || null,
      event_type: data.eventType,
      watch_duration_seconds: data.watchDurationSeconds || 0,
      timestamp: new Date().toISOString(),
    })
    .select()
    .single()

  if (eventError) {
    console.error("[video-generation] Error recording engagement event:", eventError)
    throw eventError
  }

  // 2. Update aggregate metrics in video_performance_tracking
  const tracking = await updateVideoPerformanceAggregates({
    brokerageId: brokerageId,
    videoAssetId: data.videoAssetId,
    videoProjectId: data.videoProjectId,
    eventType: data.eventType,
    watchDurationSeconds: data.watchDurationSeconds || 0,
  })

  // 3. Check thresholds and fire kernel events
  if (tracking) {
    await checkAndFirePerformanceEvents(brokerageId, tracking)
  }

  revalidatePath("/dashboard/videos/analytics")
  return { event, tracking }
}

async function updateVideoPerformanceAggregates(data: {
  brokerageId: string
  videoAssetId?: string
  videoProjectId?: string
  eventType: VideoEventType
  watchDurationSeconds: number
}) {
  // Internal helper — invoked only after recordVideoEngagementEvent's
  // auth gate has already resolved + verified brokerageId.
  const supabase = createServiceClient()

  // Find existing tracking record — scoped by brokerage so we never
  // accidentally update another tenant's row even if asset_id collides.
  let query = supabase.from("video_performance_tracking").select("*")
    .eq("brokerage_id", data.brokerageId)

  if (data.videoAssetId) {
    query = query.eq("video_asset_id", data.videoAssetId)
  } else if (data.videoProjectId) {
    query = query.eq("video_project_id", data.videoProjectId)
  } else {
    return null
  }

  const { data: existing } = await query.maybeSingle()

  const now = new Date().toISOString()
  const updates: Record<string, any> = {
    last_event_at: now,
    updated_at: now,
  }

  if (existing) {
    // Update based on event type
    switch (data.eventType) {
      case "view":
        updates.total_views = (existing.total_views || 0) + 1
        updates.unique_views = (existing.unique_views || 0) + 1
        break
      case "complete":
        const totalViews = existing.total_views || 1
        const completions = Math.floor((existing.average_completion_rate || 0) * totalViews / 100) + 1
        updates.average_completion_rate = Math.round((completions / totalViews) * 100)
        break
      case "click":
      case "cta_click":
        const views = existing.total_views || 1
        const clicks = Math.floor((existing.click_through_rate || 0) * views / 100) + 1
        updates.click_through_rate = Math.round((clicks / views) * 100)
        break
      case "share":
        const viewsForShare = existing.total_views || 1
        const shares = Math.floor((existing.share_rate || 0) * viewsForShare / 100) + 1
        updates.share_rate = Math.round((shares / viewsForShare) * 100)
        break
      case "lead_capture":
        updates.lead_conversions = (existing.lead_conversions || 0) + 1
        // TOMBSTONE (§6, 2026-09-02): `estimated_roi = lead_conversions × 500`
        // was written here. It is NOT written any more. It was a stored copy
        // of lead_conversions under a name that claimed to be an ROI while
        // subtracting no cost, and a rival spelling of the ROI that
        // lib/campaigns/roi-calculator.ts owns ((revenue − spend) / spend,
        // NULL when spend is unknown). SURVIVOR for the word "ROI":
        // lib/campaigns/roi-calculator.ts. SURVIVOR for the fact: this row's
        // `lead_conversions`; the analytics figure derives from it at read
        // time (getVideoPerformanceStats below, VIDEO_LEAD_VALUE_ESTIMATE).
        break
    }

    // Update watch time
    if (data.watchDurationSeconds > 0) {
      updates.total_watch_time_seconds = (existing.total_watch_time_seconds || 0) + data.watchDurationSeconds
      const totalViews = updates.total_views || existing.total_views || 1
      updates.average_watch_time_seconds = Math.round(
        (updates.total_watch_time_seconds || existing.total_watch_time_seconds || 0) / totalViews
      )
    }

    const { data: updated, error } = await supabase
      .from("video_performance_tracking")
      .update(updates)
      .eq("id", existing.id)
      .select()
      .single()

    if (error) {
      console.error("[video-generation] Error updating performance tracking:", error)
      return existing
    }

    return updated
  } else {
    // Create new record
    const newRecord = {
      video_asset_id: data.videoAssetId || null,
      video_project_id: data.videoProjectId || null,
      brokerage_id: data.brokerageId,
      total_views: data.eventType === "view" ? 1 : 0,
      unique_views: data.eventType === "view" ? 1 : 0,
      total_watch_time_seconds: data.watchDurationSeconds,
      average_watch_time_seconds: data.watchDurationSeconds,
      average_completion_rate: data.eventType === "complete" ? 100 : 0,
      click_through_rate: data.eventType === "click" || data.eventType === "cta_click" ? 100 : 0,
      share_rate: data.eventType === "share" ? 100 : 0,
      lead_conversions: data.eventType === "lead_capture" ? 1 : 0,
      // estimated_roi: NOT WRITTEN — see the tombstone in the update branch
      // above. The column is nullable with no default (live schema), so
      // omitting it is safe; it simply stays NULL.
      last_event_at: now,
      created_at: now,
      updated_at: now,
    }

    const { data: created, error } = await supabase
      .from("video_performance_tracking")
      .insert(newRecord)
      .select()
      .single()

    if (error) {
      console.error("[video-generation] Error creating performance tracking:", error)
      return null
    }

    return created
  }
}

async function checkAndFirePerformanceEvents(brokerageId: string, tracking: any) {
  // Internal helper — invoked only after recordVideoEngagementEvent's
  // auth gate has resolved brokerageId.
  const supabase = createServiceClient()
  const totalViews = tracking.total_views || 0
  const completionRate = tracking.average_completion_rate || 0
  const clickThroughRate = tracking.click_through_rate || 0

  // Always fire VIDEO_PERFORMANCE_UPDATED
  // ONE EMIT (wave 101C): this row and its fan-out were two calls (an auditOnly emit, then a bare
  // processKernelEvent). One emitKernelEvent now — the reactor gets the lifecycleEventId. Equivalent:
  // same event/tenant/entity, and the reactor's reader for this event uses no metadata.
  await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    entityType: "video_performance",
    entityId: tracking.id,
    brokerageId: brokerageId,
    event: KernelEvent.VIDEO_PERFORMANCE_UPDATED,
    metadata: {
      total_views: totalViews,
      completion_rate: completionRate,
      click_through_rate: clickThroughRate,
      video_asset_id: tracking.video_asset_id,
      video_project_id: tracking.video_project_id,
    },
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })


  // Check high performer threshold
  if (
    totalViews >= PERFORMANCE_THRESHOLDS.HIGH_PERFORMER.minViews &&
    completionRate >= PERFORMANCE_THRESHOLDS.HIGH_PERFORMER.minCompletionRate &&
    clickThroughRate >= PERFORMANCE_THRESHOLDS.HIGH_PERFORMER.minClickThroughRate
  ) {
    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      entityType: "video_performance",
      entityId: tracking.id,
      brokerageId: brokerageId,
      event: KernelEvent.VIDEO_HIGH_PERFORMER_DETECTED,
      metadata: {
        total_views: totalViews,
        completion_rate: completionRate,
        click_through_rate: clickThroughRate,
        thresholds: PERFORMANCE_THRESHOLDS.HIGH_PERFORMER,
      },
      // Wave 102C: ONE emit — the reactor forwards this metadata as the signal payload (was {}).
      agentUserId: null,
    }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })
  }

  // Check low performer threshold
  if (
    totalViews >= PERFORMANCE_THRESHOLDS.LOW_PERFORMER.minViews &&
    completionRate <= PERFORMANCE_THRESHOLDS.LOW_PERFORMER.maxCompletionRate &&
    clickThroughRate <= PERFORMANCE_THRESHOLDS.LOW_PERFORMER.maxClickThroughRate
  ) {
    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      entityType: "video_performance",
      entityId: tracking.id,
      brokerageId: brokerageId,
      event: KernelEvent.VIDEO_LOW_PERFORMER_DETECTED,
      metadata: {
        total_views: totalViews,
        completion_rate: completionRate,
        click_through_rate: clickThroughRate,
        thresholds: PERFORMANCE_THRESHOLDS.LOW_PERFORMER,
      },
      // Wave 102C: ONE emit — the reactor forwards this metadata as the signal payload (was {}).
      agentUserId: null,
    }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })
  }

  // THE OWNER'S VIRAL RULE — "if the video goes viral using that script, it
  // should be shared to the whole brokerage." This is the lane where video
  // engagement is actually processed, so the promotion rides it rather than
  // getting a path of its own. Safe on every event: below VIRAL_VIEW_THRESHOLD,
  // and on every event after the first crossing, it is a no-op (the promotion is
  // a conditional single-column UPDATE the database decides).
  //
  // It is passed ONLY the project id — it re-reads the view count and BOTH
  // tenants itself, so nothing in this call can misdirect it. Non-fatal: a
  // failed promotion must not lose the engagement event that was already
  // recorded, so it is logged rather than thrown.
  if (tracking.video_project_id) {
    const { shareViralScriptWithBrokerage } = await import("@/lib/video/viral-script-share")
    await shareViralScriptWithBrokerage(tracking.video_project_id).catch(err =>
      console.error("[video-generation] viral script share failed:", err),
    )
  }
}

export async function getVideoPerformanceStats(
  agentId: string,
  _brokerageId?: string,
  /**
   * Wave 142 (lane 142H): the analytics page's range select ("Last 7 / 30 / 90 days / This year") set state
   * that nothing read. The rollups in video_performance_tracking are lifetime per video, so the honest
   * window is the VIDEOS CREATED in it — applied here, where the page can reach it.
   */
  opts?: { sinceDays?: number | null },
) {
  const auth = await requireCaller()
  if (!auth.ok) {
    return {
      totalViews: 0,
      uniqueViews: 0,
      totalWatchTime: 0,
      avgWatchTime: 0,
      avgCompletionRate: 0,
      avgClickThroughRate: 0,
      avgShareRate: 0,
      totalLeadConversions: 0,
      estimatedLeadValue: 0,
      leadValueEstimatePerLead: VIDEO_LEAD_VALUE_ESTIMATE,
      topPerforming: [],
      videoCount: 0,
    }
  }

  const supabase = createServiceClient()

  // Always scope to caller's brokerage; agentId filter is optional and
  // pre-scoped (caller can only narrow within their own brokerage).
  let projectQuery = supabase.from("ai_video_projects")
    .select("id, title, video_type, status, created_at")
    .eq("brokerage_id", auth.brokerageId)

  if (isValidUUID(agentId)) {
    projectQuery = projectQuery.eq("agent_id", agentId)
  }
  if (opts?.sinceDays && opts.sinceDays > 0) {
    projectQuery = projectQuery.gte("created_at", new Date(Date.now() - opts.sinceDays * 86_400_000).toISOString())
  }

  const { data: videos } = await projectQuery

  if (!videos || videos.length === 0) {
    return {
      totalViews: 0,
      uniqueViews: 0,
      totalWatchTime: 0,
      avgWatchTime: 0,
      avgCompletionRate: 0,
      avgClickThroughRate: 0,
      avgShareRate: 0,
      totalLeadConversions: 0,
      estimatedLeadValue: 0,
      leadValueEstimatePerLead: VIDEO_LEAD_VALUE_ESTIMATE,
      topPerforming: [],
      videoCount: 0,
    }
  }

  const videoIds = videos.map((v) => v.id)

  // Get performance tracking data — scope by brokerage so a hostile
  // collision on video_project_id can't leak another tenant's metrics.
  const { data: performance } = await supabase
    .from("video_performance_tracking")
    .select("*")
    .eq("brokerage_id", auth.brokerageId)
    .in("video_project_id", videoIds)

  const performanceCount = performance?.length || 0

  const totalViews = performance?.reduce((sum, p) => sum + (p.total_views || 0), 0) || 0
  const uniqueViews = performance?.reduce((sum, p) => sum + (p.unique_views || 0), 0) || 0
  const totalWatchTime = performance?.reduce((sum, p) => sum + (p.total_watch_time_seconds || 0), 0) || 0
  const avgWatchTime = performanceCount > 0
    ? (performance ?? []).reduce((sum, p) => sum + (p.average_watch_time_seconds || 0), 0) / performanceCount
    : 0
  const avgCompletionRate = performanceCount > 0
    ? (performance ?? []).reduce((sum, p) => sum + (p.average_completion_rate || 0), 0) / performanceCount
    : 0
  const avgClickThroughRate = performanceCount > 0
    ? (performance ?? []).reduce((sum, p) => sum + (p.click_through_rate || 0), 0) / performanceCount
    : 0
  const avgShareRate = performanceCount > 0
    ? (performance ?? []).reduce((sum, p) => sum + (p.share_rate || 0), 0) / performanceCount
    : 0
  const totalLeadConversions = performance?.reduce((sum, p) => sum + (p.lead_conversions || 0), 0) || 0
  // DERIVED (lead_conversions × VIDEO_LEAD_VALUE_ESTIMATE, see its comment at
  // the top of this file), never read from the retired `estimated_roi` column.
  // Was `estimatedRoi` until 2026-09-03; the page now renders it as
  // "Est. Lead Value" with the per-lead constant beside it.
  const estimatedLeadValue = totalLeadConversions * VIDEO_LEAD_VALUE_ESTIMATE

  // Get top performing videos
  const topPerforming = performance
    ?.sort((a, b) => (b.total_views || 0) - (a.total_views || 0))
    .slice(0, 10)
    .map((p) => {
      const video = videos.find(v => v.id === p.video_project_id)
      return {
        videoId: p.video_project_id,
        videoAssetId: p.video_asset_id,
        title: video?.title || "Untitled",
        videoType: video?.video_type || "unknown",
        totalViews: p.total_views || 0,
        uniqueViews: p.unique_views || 0,
        completionRate: p.average_completion_rate || 0,
        clickThroughRate: p.click_through_rate || 0,
        shareRate: p.share_rate || 0,
        leadConversions: p.lead_conversions || 0,
        // Derived from the same fact, same estimate — never the stored column.
        estimatedLeadValue: (p.lead_conversions || 0) * VIDEO_LEAD_VALUE_ESTIMATE,
        lastEventAt: p.last_event_at,
      }
    }) || []

  return {
    totalViews,
    uniqueViews,
    totalWatchTime,
    avgWatchTime: Math.round(avgWatchTime),
    avgCompletionRate: Math.round(avgCompletionRate),
    avgClickThroughRate: Math.round(avgClickThroughRate * 10) / 10,
    avgShareRate: Math.round(avgShareRate * 10) / 10,
    totalLeadConversions,
    estimatedLeadValue,
    // The constant travels with the figure so the page can say "at $500 per
    // lead" from the same number the figure was computed from — this file is
    // "use server", so it cannot export the constant itself.
    leadValueEstimatePerLead: VIDEO_LEAD_VALUE_ESTIMATE,
    topPerforming,
    videoCount: videos.length,
  }
}

export async function getVideoEngagementEvents(filters: {
  brokerageId?: string  // ignored — derived from session
  videoAssetId?: string
  videoProjectId?: string
  contactId?: string
  eventType?: VideoEventType
  limit?: number
}) {
  const auth = await requireCaller()
  if (!auth.ok) return []

  const supabase = createServiceClient()

  let query = supabase
    .from("video_engagement_events")
    .select("*")
    .eq("brokerage_id", auth.brokerageId)
    .order("timestamp", { ascending: false })
    .limit(filters.limit || 100)

  if (filters.videoAssetId) {
    query = query.eq("video_asset_id", filters.videoAssetId)
  }
  if (filters.contactId) {
    query = query.eq("contact_id", filters.contactId)
  }
  if (filters.eventType) {
    query = query.eq("event_type", filters.eventType)
  }

  const { data, error } = await query

  if (error) {
    console.error("[video-generation] Error fetching engagement events:", error)
    return []
  }

  return data || []
}

// getVideoPerformanceTracking REMOVED — TOMBSTONE.
// SURVIVOR: `getVideoPerformanceStats` at app/actions/video-generation.ts:916 —
// same table, same tenant scope, and richer. Its last importer
// (app/dashboard/videos/analytics/page.tsx) was repointed at the survivor in the
// dead-import tranche, leaving this a "use server" export with no caller: a
// public HTTP endpoint nothing addresses. NOTE the same name also exists as a
// method on services/supabaseService.ts:609, which is a DIFFERENT thing and is
// left alone.

// ============================================
// AGENT VIDEO PROFILE
// ============================================

export async function getAgentVideoProfile(agentId: string) {
  if (!isValidUUID(agentId)) {
    return null
  }

  const auth = await requireCaller()
  if (!auth.ok) return null

  const supabase = createServiceClient()

  const { data, error } = await supabase
    .from("agent_voice_profiles")
    .select("*")
    .eq("agent_id", agentId)
    .eq("brokerage_id", auth.brokerageId)
    .maybeSingle()

  if (error) {
    console.error("Error fetching agent video profile:", error)
    return null
  }

  return data
}

// updateAgentVideoProfile was DELETED (l38 heygen purge): zero callers, a
// heygen-named param, and it duplicated the Twin Studio — the ONE place
// agents create their D-ID avatar (photo or video upload) and ElevenLabs
// voice clone (app/dashboard/settings/twin-studio).

// ============================================
// VIDEO BRANDING — keep-one (HeyGen-era presets removed)
// ============================================
// The video_branding_presets table (HeyGen-era: heygen_avatar_id /
// heygen_template_id columns) was DROPPED live in l38-s01 — it had zero
// UI callers and duplicated the canonical brand sources. Video branding
// comes from ONE place: brokerages.primary_color/logo_url +
// brokerage_brand_settings.accent_color via resolveReelBrand
// (lib/video/reel-brand.ts) — the same brand every reel producer uses.

// ============================================
// ORIGINAL VIDEO GENERATION FUNCTIONS
// ============================================

/**
 * PERSONALIZED CONTACT-MESSAGE scripts — welcome / thank-you / holiday /
 * personalized buyer + seller / open-house invite, addressed to a named contact.
 *
 * NOT the same function as app/actions/video/generate-script.ts despite the shared
 * name. That one writes MARKETING videos from a video type (property_tour,
 * agent_intro, listing_presentation …) against the shared script-structure
 * vocabulary, with word-count targeting and the evaluateOutbound compliance gate.
 * This one writes a one-to-one message from a purpose + persona. Two products, one
 * unfortunate name — nine functions in this repo are called generateVideoScript and
 * most are genuinely distinct (library authoring, URL repurposing, project-based,
 * the generic content pipeline, and a private hardcoded template).
 *
 * The second parameter shape that used to live here — agentId, brokerageId,
 * targetDurationSeconds, listingContext, saveToLibrary — was labelled "used by
 * /dashboard/videos/create". That page imports the OTHER generateVideoScript, and
 * none of those five params was ever read in this body. It was dead surface area
 * that made two distinct functions look like duplicates of each other. Removed.
 * videoType and description stay: both are read below as fallbacks.
 *
 * ─── TOMBSTONE ───────────────────────────────────────────────────────────────
 *
 * `app/api/ai/generate-script/route.ts` (46 lines, POST only) was DELETED into
 * this function. It took `{ purpose, persona, contactName, keyPoints }` — the
 * same product this function makes from `{ purpose, persona, contactName }` —
 * and nothing in the tree addressed it: no fetch, no template literal, no
 * config entry, no cron registry line, and no database caller (checked live on
 * `hrvaqgvukzxfskkcrwbt`: zero edge functions, zero pg_proc bodies naming an
 * `/api/` path).
 *
 * It was a strictly WEAKER twin, not a variant. It had an auth gate and nothing
 * else: no entitlement check (this one gates on `video_generation`), no
 * compliance gate at all — its Fair Housing wording lived only as free text
 * inside its own prompt string, so it was a seventh generator outside
 * `lib/video/script-compliance.ts` in a repo whose §5 ruling is that video
 * scripts are written compliance-first — no post-check, no persistence, and no
 * `complianceWarnings` for a surface to render.
 *
 * MERGED ONTO THIS SURVIVOR BEFORE THE DELETE, per §1: `keyPoints`, the one
 * input the duplicate accepted that this function did not — now Fair-Housing
 * prechecked like `description` and injected into the prompt below.
 */
export async function generateVideoScript(params: {
  purpose?: string
  persona?: string
  contactName?: string
  tone?: string
  length?: string
  userId?: string  // ignored — derived from session
  /** Fallback when no `purpose` is given. */
  videoType?: string
  /** Free-text fallback when the purpose key is unrecognised. */
  description?: string
  /**
   * Agent-supplied points the script must cover.
   *
   * MERGED IN from the deleted `app/api/ai/generate-script/route.ts` — see the
   * TOMBSTONE above. That route took the identical `{ purpose, persona,
   * contactName }` shape and added exactly one thing this survivor lacked:
   * `keyPoints`. §1 says the survivor gets it before the duplicate goes, so it
   * is here rather than lost.
   *
   * This is caller-authored prose reaching a model on the platform's own
   * credentials, so it goes through `precheckBriefForFairHousing` on the same
   * terms as `description` — §5's compliance-first ruling is about what enters
   * the WRITING prompt, not only what leaves it.
   */
  keyPoints?: string
}) {
  // Auth gate — this function burns paid Claude inference under our API
  // key. Previously open: any caller could trigger script generation.
  const auth = await requireStaffCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  // ── THE TIER GATE ──────────────────────────────────────────────────────────
  // BUILT, not tidied. `canAccessFeature` was imported by this file and called
  // by NOTHING, so both AI/render doors in it ran with an auth check and no
  // entitlement check. Key `video_generation` — the spelling already in force at
  // app/dashboard/video/page.tsx:13 and lib/kernel/marketing.ts:904.
  const entitlement = await mayUseFeature(auth.userId, "video_generation")
  if (!entitlement.allowed) {
    return { success: false, error: entitlement.reason ?? "Video generation is not available on your plan" }
  }

  // Compliance gate — same one the /dashboard/videos/create wizard enforces.
  // This path feeds /video-assistant and the agent superpowers panel, and it
  // used to generate agent-facing marketing copy with no Fair Housing check
  // and no brand voice at all.
  const actor = { userId: auth.userId, brokerageId: auth.brokerageId }
  // personalized_seller / listing_preview address the seller side; everything
  // else in purposeDescriptions speaks to a buyer.
  const journeyType: "buyer" | "seller" =
    params.purpose === "personalized_seller" || params.purpose === "listing_preview"
      ? "seller"
      : "buyer"

  // The agent's free-text description and key points are the only caller-authored
  // prose here — the purpose/persona/tone keys are ours. Gate them when present.
  if (params.description?.trim()) {
    const preCheck = await precheckBriefForFairHousing(actor, params.description, journeyType)
    if (preCheck.blocked) {
      return {
        success: false,
        complianceBlocked: true,
        error: `Description contains a Fair Housing violation: ${preCheck.reason}`,
      }
    }
  }
  if (params.keyPoints?.trim()) {
    const keyPointCheck = await precheckBriefForFairHousing(actor, params.keyPoints, journeyType)
    if (keyPointCheck.blocked) {
      return {
        success: false,
        complianceBlocked: true,
        error: `Key points contain a Fair Housing violation: ${keyPointCheck.reason}`,
      }
    }
  }
  // 159F5 (R2D-05): persona, purpose and the contact name are FREE TEXT whenever they are not one of our keys — the prompt below
  // interpolates `personaDescriptions[personaKey] || personaKey` (and the same for the purpose), and `Contact Name:` verbatim. They
  // reached the writing prompt with no fair-housing pre-check ("first-time buyers who are not families with kids" as a persona).
  // Gated on the same terms as the description, BEFORE the model is called.
  const KNOWN_PURPOSES: readonly string[] = ["welcome", "market_update", "personalized_buyer", "personalized_seller", "holiday_greeting", "thank_you", "listing_preview", "open_house"]
  const KNOWN_PERSONAS: readonly string[] = ["first_time_buyer", "luxury_buyer", "investor", "downsizer", "relocator", "seller"]
  const freeText: Array<[string, string | undefined]> = [
    ["Persona", params.persona && !KNOWN_PERSONAS.includes(params.persona) ? params.persona : undefined],
    ["Purpose", params.purpose && !KNOWN_PURPOSES.includes(params.purpose) ? params.purpose : undefined],
    ["Contact name", params.contactName],
  ]
  for (const [label, text] of freeText) {
    if (!text?.trim()) continue
    const check = await precheckBriefForFairHousing(actor, text, journeyType)
    if (check.blocked) return { success: false, complianceBlocked: true, error: `${label} contains a Fair Housing violation: ${check.reason}` }
  }

  try {
    const { generateAIResponse } = await import("@/lib/ai")
    const complianceBlocks = await buildComplianceSystemBlocks(auth.brokerageId)

    const purposeDescriptions: Record<string, string> = {
      welcome: "a warm welcome message introducing yourself and your services",
      market_update: "a professional market update with current trends and statistics",
      personalized_buyer: "a personalized message for a buyer highlighting properties and opportunities",
      personalized_seller: "a personalized message for a seller with listing strategies",
      holiday_greeting: "a friendly holiday greeting message",
      thank_you: "an appreciative thank you message for their business",
      listing_preview: "an exciting preview of a new listing coming to market",
      open_house: "an invitation to an upcoming open house event",
    }
    
    const personaDescriptions: Record<string, string> = {
      first_time_buyer: "first-time homebuyers who need guidance and reassurance",
      luxury_buyer: "luxury buyers looking for premium properties and white-glove service",
      investor: "real estate investors focused on ROI and market opportunities",
      downsizer: "empty nesters looking to downsize to a more manageable home",
      relocator: "people relocating to the area who need local market expertise",
      seller: "homeowners looking to sell their property for top dollar",
    }
    
    const toneMap: Record<string, string> = {
      professional: "professional and authoritative",
      friendly: "warm and conversational",
      energetic: "enthusiastic and energetic",
      empathetic: "empathetic and understanding",
    }
    
    // ── WORDS DERIVED FROM SECONDS, NOT RETYPED BESIDE THEM (§2/§6) ──────────
    // The tiers DECLARE seconds; the parenthetical word counts were hand-typed
    // ranges that disagreed with the one speaking pace. For the record (the
    // guard asserts these are gone from live, comment-stripped code):
    //   short: "30-45 seconds (approximately 75-100 words)"
    //   medium: "60-90 seconds (approximately 150-200 words)"
    //   long: "2-3 minutes (approximately 300-400 words)"
    // This lane renders as a pure D-ID talking head (no Remotion frame cap —
    // provider_metadata carries no target_composition_id), so the clip is as
    // long as the speech: the SECONDS are the product decision and the words
    // derive from them through targetWordCount at WORDS_PER_MINUTE.
    const lengthTierSeconds: Record<string, readonly [number, number]> = {
      short: [30, 45],
      medium: [60, 90],
      long: [120, 180],
    }
    const tierSeconds = lengthTierSeconds[params.length || "medium"] ?? lengthTierSeconds.medium
    const lengthLine = `${tierSeconds[0]}-${tierSeconds[1]} seconds (approximately ${targetWordCount(tierSeconds[0])}-${targetWordCount(tierSeconds[1])} words at the platform speaking pace)`

    const purposeKey = params.purpose ?? params.videoType ?? "welcome"
    const personaKey = params.persona ?? "first_time_buyer"
    const prompt = `Generate a compelling video script for ${purposeDescriptions[purposeKey] || params.description || purposeKey} targeting ${personaDescriptions[personaKey] || personaKey}.

Tone: ${toneMap[params.tone || "friendly"] || "warm and professional"}
Length: ${lengthLine}
Contact Name: ${params.contactName}
${params.keyPoints?.trim() ? `\nKey points this script must cover:\n${params.keyPoints.trim()}\n` : ""}
${shortFormStructureDirective({ durationSeconds: tierSeconds[0], persona: /seller|owner/i.test(personaKey) ? "seller" : /buyer|renter|investor/i.test(personaKey) ? "buyer" : null })}

Requirements:
- Be authentic and conversational
- Include specific value propositions
- Use "you" and "your" language
- No filler words or corporate jargon
- Make it feel personal and genuine

Return ONLY the script text, no formatting or labels.`

    // LANE 77D — the Director gate on EVERY spoken writer: this is the studio
    // script the agent's D-ID avatar SPEAKS (generateVideoFromScript reads it
    // back out of video_scripts_library), so the SHARED spoken-delivery
    // standards ride the prompt (withSpokenScriptStandards keeps the ask first,
    // then the charter, then the directive) and the AI-tell scan runs on the
    // output as an ADVISORY beside the kernel findings. Found by
    // test:video-type-matrix's derived writer scan.
    const { withSpokenScriptStandards, scanForAiTells } = await import("@/lib/video/realism-profile")
    const response = await generateAIResponse({
      prompt: withSpokenScriptStandards(prompt),
      // Brand voice + ThemFirst + Fair Housing, injected proactively so the
      // model complies before the advisory post-check ever runs.
      system: complianceBlocks.join("\n\n"),
      metadata: {
        userId: auth.userId,
        brokerageId: auth.brokerageId,
        feature: "video_script_generation",
      },
    })

    const script = response.text.trim()

    // THE POST-CHECK, AND THE HUMAN WHEN IT FINDS A HARD FLAG (wave 159, lane 159F5 — R2D-05; CLAUDE.md §5). Warnings pass
    // through beside a Regenerate button, as before. A HARD fair-housing flag used to come back as one more warning line and
    // nothing else — escalateScriptToHumanReview (lib/video/script-compliance.ts, the survivor of the human lane) had no caller
    // here — so no person ever saw it. Now the script is filed at approval_status 'pending_review' (the Marketing Approvals
    // queue), its render is HELD (lib/video/video-render-hold.ts finds that row and refuses the paid render until a person
    // clears it), and the screen is told so in the FIRST warning line. The HARD flag is detectFairHousingRedFlags — the one
    // deterministic protected-class finder the post-check itself starts from (no database, cannot be lost to an outage); the
    // brokerage's own blocking words and an "unknown" verdict ride as warnings here, and the render hold re-evaluates — and
    // holds — at the paid render.
    const complianceWarnings: string[] = [...((await postcheckScript(actor, script, journeyType)) ?? []), ...scanForAiTells(script)]
    const hardFlags = detectFairHousingRedFlags(script, journeyType)
    if (hardFlags.length > 0) {
      const escalated = await escalateScriptToHumanReview({
        actor, script, videoType: purposeKey, title: `Video script — ${purposeKey}`, redFlags: hardFlags, warnings: complianceWarnings.filter((w) => !hardFlags.includes(w)),
      })
      const holdMessage = escalated.ok
        ? "Compliance HOLD: this script has a Fair Housing red flag, so it was sent to a human reviewer (Marketing Approvals). It cannot be made into a video until a reviewer approves it."
        : `Compliance HOLD: this script has a Fair Housing red flag and cannot be made into a video. It could not be filed for review (${escalated.error ?? "unknown error"}) — edit it and generate a new one.`
      return { success: true, script, complianceWarnings: [holdMessage, ...complianceWarnings], complianceHold: true, complianceReviewId: escalated.reviewId ?? null }
    }

    return { success: true, script, complianceWarnings }
  } catch (error: any) {
    console.error("[video-generation] Script generation error:", error)
    return { success: false, error: error.message }
  }
}

/**
 * Render a video from a script.
 *
 * WAVE 6 — absorbed the only capability its twin `createAvatarVideo` had that
 * this lacked: **rendering from a script already saved in the library**, named by
 * `scriptId`. Supply `scriptId` and the script text and title are read from
 * `video_scripts_library` (tenant-checked), and no duplicate library row is
 * written; supply `script` + `title` and the previous behaviour is unchanged.
 * `createAvatarVideo` is deleted — see the ledger; it burned real D-ID credits and
 * then only `console.log`'d the provider job id, so the render was unpollable and
 * the agent paid for a video nothing could ever find.
 *
 * `createAvatarVideo`'s laxness is deliberately NOT ported: it defaulted a missing
 * avatar/voice to `""` and called the provider anyway. This path refuses instead.
 */
export async function generateVideoFromScript(params: {
  /** Required unless `scriptId` is given. */
  script?: string
  /** Required unless `scriptId` is given. */
  title?: string
  /** Render an existing `video_scripts_library` row instead of raw text. */
  scriptId?: string
  /**
   * The `public.scripts` row this render came from — a DIFFERENT table from
   * `scriptId` above, which names `video_scripts_library`. Recorded on the
   * project as source_script_id (m429) so the owner's viral rule can find it:
   * when the project passes VIRAL_VIEW_THRESHOLD views,
   * lib/video/viral-script-share.ts flips that script from the author's private
   * work to brokerage-shared. Tenant-checked inside createVideoProject.
   */
  sourceScriptId?: string
  type: "avatar" | "voice"
  avatarId?: string
  voiceId?: string
  userId?: string  // ignored — derived from session
}) {
  // Auth gate — the provider call burns paid credits under our key.
  const auth = await requireStaffCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  // ── THE TIER GATE, ON THE PAID RENDER ──────────────────────────────────────
  const entitlement = await mayUseFeature(auth.userId, "video_generation")
  if (!entitlement.allowed) {
    return { success: false, error: entitlement.reason ?? "Video generation is not available on your plan" }
  }

  const supabase = createServiceClient()

  try {
    // ─── Resolve the script: an existing library row, or raw text ────────────
    let script = params.script ?? ""
    let title = params.title ?? ""
    let sourceScriptId: string | null = null

    if (params.scriptId) {
      if (!isValidUUID(params.scriptId)) {
        return { success: false, error: "Invalid script ID" }
      }
      // Tenant check BEFORE any paid work — `error` destructured so a refused
      // read is not read as "no such script".
      const { data: scriptRow, error: scriptReadError } = await supabase
        .from("video_scripts_library")
        .select("id, brokerage_id, script_content, title, approval_status")
        .eq("id", params.scriptId)
        .maybeSingle()
      if (scriptReadError) {
        return { success: false, error: `Could not read the script — ${scriptReadError.message}` }
      }
      if (!scriptRow) return { success: false, error: "Script not found" }
      if (scriptRow.brokerage_id !== auth.brokerageId) {
        return { success: false, error: "Forbidden" }
      }

      // ── THE HOLD, READ AT THE ROW ITSELF ──────────────────────────────────
      //
      // OWNER RULING (the refinement): "after the script is run then hold up
      // the video creation if still have a big red flag needed for a human."
      //
      // A hard Fair Housing finding parks the script at
      // approval_status='pending_review' (lib/video/script-compliance.ts
      // escalateScriptToHumanReview) and a reviewer's "no" parks it at
      // 'rejected'. THIS FUNCTION USED TO RENDER EITHER OF THEM: it selected
      // script_content and title and never looked at the one column that says
      // whether a person had cleared it.
      //
      // createVideoProject below now runs the shared gate too and would catch
      // this by content match, but the check belongs at the reader that names
      // the row: a script this path is TOLD is held must be refused here, with
      // the reason, rather than being refused three frames deeper by a text
      // comparison. 'draft' and 'approved' both render — 'draft' is the agent's
      // own shelf and has never been a hold.
      const scriptApproval = String(scriptRow.approval_status ?? "draft")
      if (scriptApproval === "pending_review" || scriptApproval === "rejected") {
        return {
          success: false,
          complianceHold: true,
          error: scriptApproval === "rejected"
            ? "Compliance HOLD: a reviewer rejected this script, so it cannot be turned into a video. Edit it and generate a new one."
            : "Compliance HOLD: this script is waiting on a human compliance review (Marketing Approvals). It cannot be rendered until someone approves it.",
        }
      }
      const storedScript = (scriptRow.script_content ?? "").trim()
      if (!storedScript) {
        return { success: false, error: "That script has no content to render" }
      }
      script = storedScript
      title = (params.title ?? scriptRow.title ?? "").trim() || "Untitled video"
      sourceScriptId = scriptRow.id as string
    }

    if (!script.trim()) {
      return { success: false, error: "A script is required" }
    }
    if (!title.trim()) title = "Untitled video"

    console.log("[v0] Generating video from script:", title)

    // Validate that agent has required settings
    if (params.type === "avatar" && !params.avatarId) {
      return { success: false, error: "Avatar ID not configured. Please set up in Agent Roster." }
    }
    if (!params.voiceId) {
      return { success: false, error: "Voice ID not configured. Please set up in Agent Roster." }
    }

    // THE PROJECT IS CREATED FIRST, AND THE QUEUE ROW POINTS AT IT.
    //
    // This used to insert a queue row carrying title/script/video_type/avatar/voice
    // — none of which are columns on video_generation_queue, so Supabase dropped
    // them and left a row with nothing but a status. Worse, the row had NO
    // project_id, and video_generation_queue.project_id is the only bridge to
    // ai_video_projects, the rail that actually finishes work. So this path
    // submitted a real D-ID job that NOTHING could ever poll: poll-did-videos
    // selects ai_video_projects rows, and there was no project. The row sat at
    // 'generating' forever.
    //
    // Creating the project restores the dropped metadata to columns that exist
    // AND puts the job on the rail that reaches a terminal state — the m365
    // trigger then mirrors that outcome back onto the queue row.
    // Through the CANONICAL creator, not a hand-rolled insert. createVideoProject
    // also resolves the video provider and stamps the provider columns, which a
    // bare insert here would skip — and it keeps ai_video_projects.agent_id
    // written from exactly one place. That column is mid-migration (it FKs
    // users(id) today and is scheduled to re-point to agents(id); see
    // scripts/agent-id-repoint-guard.ts), so adding a second writer that passes
    // a users id would have grown a backlog that is only allowed to shrink.
    // 159F5 (R2D-05): EVERY script reaching this paid render — generated, free text or a library draft — passes the one render
    // scan inside createVideoProject (evaluateVideoRenderHold: hard fair-housing flags, the brokerage's blocking words, an
    // unevaluable script; a hold files the human review). A HOLD is not a crash: it used to be thrown as a generic failure and the
    // screen lost the reason and the review it filed. It is returned below as the hold, in words, with the review id.
    const { createVideoProject } = await import("@/app/actions/video/create-video-project")
    const created = await createVideoProject({
      brokerageId:      auth.brokerageId ?? "",
      agentUserId:      auth.userId,
      title:            title,
      script:           script,
      // Mirrors ai_video_projects_video_type — an avatar talking head from a
      // supplied script is the explainer lane.
      videoType:        "avatar_explainer",
      avatarId:         params.avatarId,
      voiceId:          params.voiceId,
      backgroundType:   "solid",
      format:           "vertical",
      durationSeconds:  60,
      captionsEnabled:  true,
      // Passed through unverified ON PURPOSE — createVideoProject resolves it
      // inside the caller's brokerage and refuses a foreign id, so the check
      // lives in exactly one place alongside the campaignId one it mirrors.
      sourceScriptId:   params.sourceScriptId,
    })

    if (!created.success || !created.project) {
      if (created.complianceHold) return renderHeld(created)
      console.error("[v0] Video project error:", created.error)
      throw new Error(created.error ?? "Failed to create video project")
    }
    const project = created.project

    const { data: queueRecord, error: queueError } = await supabase
      .from("video_generation_queue")
      .insert({
        project_id: project.id,
        status: "queued",
        priority: 5,
      })
      .select()
      .single()

    if (queueError) {
      console.error("[v0] Queue error:", queueError)
      throw queueError
    }

    // ── THE VERBAL DISCLOSURE + BRAND COMPLIANCE GATE ───────────────────────
    //
    // BUILT, not tidied. `checkBrandCompliance` was imported by this file and
    // called by NOTHING, and this is a live D-ID door: it creates a project and
    // submits a paid render. Until now it was the only render door with no brand
    // gate and no disclosure —
    //   · app/api/did/generate-video/route.ts runs both (its disclosure block is
    //     now lib/video/verbal-disclosure.ts, shared with this call), and
    //   · lib/kernel/video.ts:submitVideoGenerationJob carries the atomic claim.
    // The consequence was not cosmetic: lib/kernel/brand-compliance.ts:305
    // reports every rendered public-marketing video whose
    // `has_verbal_disclosure` is false as a violation, so each video this path
    // produced was both un-attributed on air and permanently non-compliant in
    // the ledger.
    //
    // ORDER MATCHES THE OTHER DOOR: disclosure first (it stamps the column the
    // gate reads), gate second, spend last.
    const { applyBrokerageVerbalDisclosure } = await import("@/lib/video/verbal-disclosure")
    const disclosure = await applyBrokerageVerbalDisclosure(supabase, {
      script,
      projectId: project.id,
      brokerageId: auth.brokerageId,
    })
    if (disclosure.stampError) {
      console.error("[v0] has_verbal_disclosure stamp refused:", disclosure.stampError)
    }
    const renderScript = disclosure.renderScript

    const compliance = await checkBrandCompliance({
      contentType: "video",
      contentId: project.id,
      brokerageId: auth.brokerageId,
    })
    if (!compliance.passed) {
      // Same shape the other door uses: park the project as failed with the
      // reason, and refuse BEFORE the provider is called. Destructured — a
      // refused stamp must not read as a recorded refusal.
      const { error: failStampError } = await supabase
        .from("ai_video_projects")
        .update({ status: "failed", error_message: `Compliance: ${compliance.violations.join("; ")}` })
        .eq("id", project.id)
      if (failStampError) {
        console.error("[v0] compliance failure stamp refused:", failStampError.message)
      }
      return {
        success: false,
        complianceBlocked: true,
        error: "Brand compliance check failed",
        violations: compliance.violations,
      }
    }

    // Create video script record for backward compatibility
    // SCHEMA DRIFT: video_scripts_library has no script_text / video_status
    // / persona_validated / video_type columns — only script_content / etc.
    // Map to the real columns we have.
    //
    // SKIPPED when the caller named an existing library script: rendering a saved
    // script must not mint a second copy of it every time it is rendered.
    let scriptRecordId: string | null = sourceScriptId
    if (!sourceScriptId) {
      const { data: scriptRecord, error: scriptError } = await supabase
        .from("video_scripts_library")
        .insert({
          brokerage_id: auth.brokerageId,
          script_content: script,
          title: title,
          created_by: auth.userId,
          // "video" violated the script_type CHECK — every script record from this
          // path silently never persisted (error only console.warned).
          script_type: toLibraryScriptType("custom"),
          is_active: true,
        })
        .select()
        .single()

      if (scriptError) console.warn("[v0] Script record error:", scriptError)
      scriptRecordId = scriptRecord?.id ?? null
    }

    // Kick off generation via the platform engine — D-ID + ElevenLabs (no HeyGen).
    // Non-fatal: if the provider isn't configured the item stays queued for the
    // render pipeline. (Was a direct api.heygen.com call — business-rule violation.)
    if (params.avatarId && params.voiceId) {
      const { generateAvatarVideo } = await import("@/app/actions/external-services")
      const didRes = await generateAvatarVideo({
        avatarId: params.avatarId,
        voiceId: params.voiceId,
        // `renderScript`, not `script` — the provider speaks the disclosure; the
        // stored library row keeps the agent's own text unchanged.
        script: renderScript,
        // `brokerageId` is no longer a parameter: generateAvatarVideo resolves
        // the tenant from the session itself (§4), which is the same session
        // `auth` was resolved from one frame up.
      })
      const didJobId = (didRes as { videoId?: string }).videoId
      if (didRes.success && didJobId) {
        // Stamp the provider job onto the PROJECT. This is exactly what
        // poll-did-videos selects on: status='generating' AND provider_job_id
        // NOT NULL AND provider_metadata->>provider = 'did'. Without all three
        // the cron cannot see the job, which is why this path never finished.
        // mode 'talk' because lib/did/index.ts:generateVideo posts to /talks —
        // the cron reads this to choose talks vs clips vs expressives.
        const { error: kickError } = await supabase
          .from("ai_video_projects")
          .update({
            status:            "generating",
            provider_job_id:   didJobId,
            provider_status:   "processing",
            provider_metadata: { provider: "did", mode: "talk", talk_id: didJobId },
            error_message:     null,
            // updated_at moves with provider_metadata (wave 159 round QZ, fix lane FP3 — FP1 note 3): the Video Studio's cut save and
            // every other compare-and-set on ai_video_projects.updated_at (lib/video/video-staging.ts saveVideoStudioCut) see this write.
            updated_at:        new Date().toISOString(),
          })
          .eq("id", project.id)
        // The queue row follows the project via the m365 trigger — it is not
        // set here, so there is exactly one writer of this lifecycle.
        if (kickError) console.error("[v0] D-ID job stamp failed:", kickError)
        console.log(`[v0] D-ID video_id=${didJobId} project=${project.id} queue=${queueRecord.id}`)
      } else {
        // The project stays 'draft' and the queue row stays 'queued'. Record WHY
        // on the project so the agent is told, rather than watching a queue row
        // that never moves.
        const reason = (didRes as { error?: string }).error ?? "provider not configured"
        await sentinelWrite(supabase, supabase
          .from("ai_video_projects")
          .update({ error_message: `Render not started: ${reason}` })
          .eq("id", project.id), { table: "ai_video_projects", flow: "did_kick_deferred_note", reason: "explanatory note on a queued row; the row stays queued and the deferral is logged" })
        console.warn("[v0] D-ID kick deferred, video stays queued:", reason)
      }
    }

    // Counted AFTER the render is on the rail — one increment per video, at the
    // door that spends. `incrementFeatureUsage` was imported by this file and
    // called by nothing, so every render from this path left the per-tier usage
    // counter (feature_usage_tracking) untouched.
    const counted = await incrementFeatureUsage(auth.userId, "video_generation")
    if (!counted.success) {
      console.error("[v0] feature_usage_tracking increment failed:", counted.error)
    }

    console.log("[v0] Video queued successfully:", queueRecord.id)
    // projectId is what every downstream video surface keys on (renders,
    // delivery, the reaper, the poll cron). Returning only the queue id left
    // callers holding the one id that nothing else in the video system uses.
    return { success: true, videoId: queueRecord.id, projectId: project.id, queueId: scriptRecordId }
  } catch (error: any) {
    console.error("[v0] Video generation error:", error)
    return { success: false, error: error.message }
  }
}

// ============================================
// VIDEO TEMPLATES — SAVE / CRUD
// ============================================

export async function saveVideoTemplate(data: {
  brokerageId?: string  // ignored — derived from session (and not stored, see below)
  agentId?: string
  teamId?: string
  templateName: string
  category: string
  scriptType?: string
  defaultScript?: string
  durationSeconds?: number
  tags?: string[]
  createdBy?: string  // ignored — derived from session
}) {
  // Auth gate. SCHEMA DRIFT: live video_templates has only id,
  // template_name, category, description, thumbnail_url, default_script,
  // duration_seconds, recommended_for, tags, sort_order, is_active,
  // created_at, updated_at — no brokerage_id, agent_id, team_id,
  // script_type, or created_by. Inserts of those drift columns are
  // silently dropped, so templates are GLOBAL not brokerage-scoped. To
  // prevent cross-tenant template pollution, we restrict this action to
  // brokerage admins only.
  const auth = await requireCaller()
  if (!auth.ok) throw new Error(auth.error)

  // CROSS-TENANT WRITE (wave 159, lane 159A4, §7.2). "Brokerage admins only" did NOT prevent the pollution the note above
  // names: the library is GLOBAL, so a broker or team lead of tenant A published a template into EVERY tenant's picker
  // (getVideoTemplates reads it for all of them). A write to a cross-tenant library is the PLATFORM's — the platform
  // 'marketing' capability, write, through the one platform gate (lib/auth/platform-guard.ts) — and a tenant seat is
  // refused in words until tenant-owned templates exist: OWNER SQL PACKET
  // supabase/migrations/m1351-video-templates-tenant-library.sql (NOT APPLIED) adds the tenant column that makes them possible.
  const { requirePlatformCapability } = await import("@/lib/auth/platform-guard")
  const platform = await requirePlatformCapability("marketing", { requireWrite: true })
  if (!platform.ok || !platform.userId) {
    throw new Error("Video templates are a shared library for every brokerage, so only the platform's marketing team can add one. Brokerage-owned templates are not available yet.")
  }

  const supabase = createServiceClient()
  // TOMBSTONE (wave 159, 159A4): the `isAdminOrBroker` users read that stood here was the tenant-roster gate the platform
  // capability above replaced — survivor: requirePlatformCapability("marketing", { requireWrite: true }) a few lines up.

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "marketing.video_template.save", actor: { type: "user", userId: auth.userId }, subject: { type: "video_template" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { category: data.category, library: "global" } }, async () => {
  const { data: result, error } = await supabase
    .from("video_templates")
    .insert({
      template_name: data.templateName,
      category: data.category,
      default_script: data.defaultScript ?? null,
      duration_seconds: data.durationSeconds ?? null,
      tags: data.tags ?? [],
      is_active: true,
    })
    .select()
    .single()

  if (error) {
    console.error("[video-generation] Error saving template:", error)
    throw new Error(error.message)
  }

  revalidatePath("/dashboard/videos/templates")
  return result
  })
}

export async function getEducationTemplates() {
  return getVideoTemplates({ category: "education" })
}

// `createAvatarVideo` REMOVED (Wave 6) — duplicate.
// SURVIVOR: app/actions/video-generation.ts:generateVideoFromScript
//
// Same capability (saved script + avatar + voice → D-ID/ElevenLabs render), but
// this copy carried the exact defect the survivor was already fixed for: it called
// the provider FOR REAL, burning paid credits, then wrote the returned job id to
// `console.log` and nowhere else. `poll-did-videos` selects `ai_video_projects`
// rows on (status='generating' AND provider_job_id NOT NULL AND
// provider_metadata->>provider='did'); this path created no project at all, so the
// render was unpollable forever and the agent paid for a video nothing could find —
// while the function returned `{ success: true, status: "generating" }`.
// It also defaulted a missing avatar/voice to `""` and called the provider anyway.
//
// MERGED FIRST, then deleted: its one genuine capability — rendering a script
// already in `video_scripts_library` by id, with the tenant check, instead of
// re-posting raw text — is now `generateVideoFromScript({ scriptId, ... })`, which
// also skips minting a duplicate library row for a script that already exists.
// The `""`-avatar laxness was deliberately NOT ported; the survivor refuses.
