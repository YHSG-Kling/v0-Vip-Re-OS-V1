"use server"

/**
 * Sprint 9 cont. — Unified AI-marketing-content approval queue.
 *
 * lib/kernel/marketing.ts already writes approval_status='pending' on
 * AI-generated newsletter / blog / podcast / direct mail drafts. Migration
 * 1050 added an is_ai_generated flag to those tables. This action lists
 * + approves + rejects across the four asset types so an admin sees
 * one queue regardless of channel.
 *
 * Asset rows are tenant-scoped via brokerage_id (RLS + explicit filter).
 */

import { revalidatePath } from "next/cache"
import { createServiceClient } from "@/lib/supabase/service"
import {
  applyMarketingAssetApproval,
  applyMarketingAssetRejection,
  MARKETING_TABLE_BY_KIND,
} from "@/lib/kernel/approval-queue-aggregator"
import { requireTenantAdminOrSoloOwner as requireAdmin, requireCaller } from "@/lib/auth/require-caller"
import { isContentPieceKind, type ContentPieceKind } from "@/lib/kernel/approval-authority"
import { admitPending } from "@/lib/kernel/approval-pending"

// TOMBSTONE: local requireAdmin merged onto lib/auth/require-caller.ts
// requireTenantAdminOrSoloOwner (imported above as `requireAdmin`) — §1/§6
// SAME BODY census round 3, 2026-09-09.

export type AssetKind = "newsletter" | "blog" | "podcast" | "direct_mail" | "video" | "video_script"

export interface PendingAssetRow {
  kind:            AssetKind
  id:              string
  title:           string
  summary:         string | null
  body_preview:    string | null
  created_at:      string
  is_ai_generated: boolean
  /** Only set for video kinds. 'in_house' vs 'customer_facing'
   *  distinguishes the compliance gate level. */
  audience_type?:  "in_house" | "customer_facing" | null
  /** Only set for video kinds. 'did' is the platform primary. */
  video_provider?: "did" | "upload" | null
  /**
   * WHY A PERSON IS BEING SUMMONED.
   *
   * A hard Fair Housing finding — or a script whose compliance could not be
   * checked at all — HOLDS the video (lib/video/video-render-hold.ts) and files
   * the reason on video_scripts_library.compliance_review_notes or
   * ai_video_projects.compliance_violations. Neither column was selected here,
   * so this queue drew the held row with its title, tone and body and NOTHING
   * about the violation: the reviewer was being asked to approve a Fair Housing
   * escalation without being shown the escalation. A hold nobody can see the
   * reason for is a hold that gets rubber-stamped.
   */
  compliance_notes?: string[] | null
  /** State findings that never block (warn mode, "no state rule on file") — the approver reads them. */
  state_advisories?: string[]
  /** True when this row is a compliance HOLD rather than an ordinary draft. */
  is_compliance_hold?: boolean
  /**
   * Only set for video kinds. The brand-voice cascade context the row was
   * ACTUALLY written with (lib/ai-isa/brand-voice-prompt.ts:73
   * loadBrandVoicePrompt via brandVoiceContextForVideo) — built (§1, wave
   * 60E) so the reviewer can see the voice a queued video carries instead of
   * `ai_video_projects.brand_voice_context` sitting write-only. `source` is
   * absent/undefined for a row written before this wave (`{}`) or by
   * lib/kernel/marketing.ts's distinct brokerage-about/bio shape.
   */
  brand_voice?: {
    tone: string | null
    tagline: string | null
    assistantName: string | null
    source?: string
  } | null
}

export async function listPendingMarketingAssetsAction(): Promise<
  | { ok: true; rows: PendingAssetRow[] }
  | { ok: false; error: string }
> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth
  const svc = createServiceClient()

  // Lane YM (wave 159 round QZ pass 11, §6): the four pieces are read at the pending spelling their writers write, from THE ONE
  // place (lib/kernel/approval-pending.ts PIECE_PENDING). Before this every one read approval_status 'pending_review' — right for a
  // newsletter, but no writer of a blog post or a mailer writes it there (a post waits on publish_status, a mailer at 'pending'),
  // so the console listed none of either; and a podcast still generating was listed although it cannot be distributed.
  const [nl, bl, pc, dm, vp, vs] = await Promise.all([
    admitPending(svc.from("newsletter_campaigns")
      .select("id, campaign_name, subject_line, content, created_at, is_ai_generated")
      .eq("brokerage_id", auth.brokerageId), "newsletter").limit(50),
    admitPending(svc.from("blog_posts")
      .select("id, title, excerpt, content, created_at, is_ai_generated")
      .eq("brokerage_id", auth.brokerageId), "blog").limit(50),
    admitPending(svc.from("podcast_episodes")
      .select("id, title, description, script, created_at, is_ai_generated")
      .eq("brokerage_id", auth.brokerageId), "podcast").limit(50),
    admitPending(svc.from("direct_mail_campaigns")
      .select("id, campaign_name, copy_text, created_at, is_ai_generated")
      .eq("brokerage_id", auth.brokerageId), "direct_mail").limit(50),
    // Sprint 9 cont. v2: full-length AI videos
    // ai_video_projects: no `description` column → read video_metadata
    // jsonb. Also surface audience_type ('in_house'|'customer_facing')
    // and video_provider so admin sees compliance-gate level + provider
    // at-a-glance.
    svc.from("ai_video_projects")
      .select("id, title, video_metadata, script_content, created_at, is_ai_generated, audience_type, video_provider, compliance_status, compliance_violations, brand_voice_context")
      .eq("brokerage_id", auth.brokerageId).eq("approval_status", "pending_review").limit(50),
    // Sprint 9 cont. v2: video scripts library
    // compliance_review_notes carries the HOLD REASON — the red flags, or the
    // list of what could not be checked. Without it the reviewer approves blind.
    svc.from("video_scripts_library")
      .select("id, script_title:title, script_body:script_content, brand_voice_tone, created_at, ai_generated, compliance_review_notes")
      .eq("brokerage_id", auth.brokerageId).eq("approval_status", "pending_review").limit(50),
  ])

  const rows: PendingAssetRow[] = []
  for (const r of (nl.data ?? []) as Array<Record<string, unknown>>) {
    rows.push({
      kind: "newsletter", id: r.id as string,
      title: (r.campaign_name as string) ?? "",
      summary: (r.subject_line as string | null) ?? null,
      body_preview: ((r.content as string | null) ?? "").slice(0, 600),
      created_at: r.created_at as string,
      is_ai_generated: !!r.is_ai_generated,
    })
  }
  for (const r of (bl.data ?? []) as Array<Record<string, unknown>>) {
    rows.push({
      kind: "blog", id: r.id as string,
      title: (r.title as string) ?? "",
      summary: (r.excerpt as string | null) ?? null,
      body_preview: ((r.content as string | null) ?? "").slice(0, 600),
      created_at: r.created_at as string,
      is_ai_generated: !!r.is_ai_generated,
    })
  }
  for (const r of (pc.data ?? []) as Array<Record<string, unknown>>) {
    rows.push({
      kind: "podcast", id: r.id as string,
      title: (r.title as string) ?? "",
      summary: (r.description as string | null) ?? null,
      body_preview: ((r.script as string | null) ?? "").slice(0, 600),
      created_at: r.created_at as string,
      is_ai_generated: !!r.is_ai_generated,
    })
  }
  for (const r of (dm.data ?? []) as Array<Record<string, unknown>>) {
    rows.push({
      kind: "direct_mail", id: r.id as string,
      title: (r.campaign_name as string) ?? "",
      summary: null,
      body_preview: ((r.copy_text as string | null) ?? "").slice(0, 600),
      created_at: r.created_at as string,
      is_ai_generated: !!r.is_ai_generated,
    })
  }
  for (const r of (vp.data ?? []) as Array<Record<string, unknown>>) {
    const meta = (r.video_metadata as Record<string, unknown> | null) ?? null
    // compliance_violations is a jsonb/array column; anything non-array is
    // reported as one line rather than dropped — an unreadable hold reason is
    // still a hold reason.
    const rawViolations = r.compliance_violations
    const violations: string[] | null = Array.isArray(rawViolations)
      ? (rawViolations as unknown[]).map((v) => String(v)).filter(Boolean)
      : rawViolations
        ? [String(rawViolations)]
        : null
    rows.push({
      kind: "video", id: r.id as string,
      compliance_notes: violations,
      is_compliance_hold: r.compliance_status === "needs_review" || r.compliance_status === "failed",
      title: (r.title as string) ?? "(untitled video)",
      summary: meta && typeof meta === "object" && "description" in meta
        ? ((meta as { description?: string }).description ?? null)
        : null,
      body_preview: ((r.script_content as string | null) ?? "").slice(0, 600),
      created_at: r.created_at as string,
      is_ai_generated: !!r.is_ai_generated,
      audience_type:  (r.audience_type  as "in_house" | "customer_facing" | null) ?? null,
      video_provider: (r.video_provider as "did" | "upload" | null) ?? null,
      brand_voice: (() => {
        const bvc = r.brand_voice_context
        if (!bvc || typeof bvc !== "object") return null
        const b = bvc as Record<string, unknown>
        // Old `{}` writes and lib/kernel/marketing.ts's distinct
        // brokerage-about/bio shape both lack `tone`+`assistantName` together —
        // show nothing rather than a misleading half-row.
        if (!("assistantName" in b) && !("tone" in b)) return null
        return {
          tone: (b.tone as string | null) ?? null,
          tagline: (b.tagline as string | null) ?? null,
          assistantName: (b.assistantName as string | null) ?? null,
          source: typeof b.source === "string" ? b.source : undefined,
        }
      })(),
    })
  }
  // The same state evaluator the send gate (evaluateOutbound) runs, over each script waiting here.
  const { evaluateStateProtectedClasses, formatStateFairHousingAdvisory } = await import("@/lib/compliance-rules/state-fair-housing")
  const advisoriesFor = async (brokerage: string, content: string): Promise<string[]> => {
    try {
      const state = await evaluateStateProtectedClasses({ content, brokerageId: brokerage })
      return [...state.violations.map((v) => formatStateFairHousingAdvisory(v)), ...state.advisories]
    } catch (e) {
      return [`state Fair Housing could not be checked: ${(e as Error)?.message ?? String(e)}`]
    }
  }
  for (const r of (vs.data ?? []) as Array<Record<string, unknown>>) {
    const notes = ((r.compliance_review_notes as string | null) ?? "").trim()
    rows.push({
      kind: "video_script", id: r.id as string,
      title: (r.script_title as string) ?? "(untitled script)",
      summary: r.brand_voice_tone ? `Tone: ${r.brand_voice_tone}` : null,
      body_preview: ((r.script_body as string | null) ?? "").slice(0, 600),
      created_at: r.created_at as string,
      is_ai_generated: !!r.ai_generated,
      compliance_notes: notes ? notes.split("\n").filter(Boolean) : null,
      // escalateScriptToHumanReview writes this exact opening line for BOTH
      // hold reasons (a hard Fair Housing finding, and "could not be checked").
      is_compliance_hold: notes.startsWith("HELD FOR HUMAN REVIEW"),
    })
  }

  rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  const scripts = new Map<string, string>([
    ...((vp.data ?? []) as Array<Record<string, unknown>>).map((r) => [String(r.id), String(r.script_content ?? "")] as const),
    ...((vs.data ?? []) as Array<Record<string, unknown>>).map((r) => [String(r.id), String(r.script_body ?? "")] as const),
  ])
  for (const row of rows) {
    if (row.kind === "video" || row.kind === "video_script") row.state_advisories = await advisoriesFor(auth.brokerageId, scripts.get(row.id) ?? "")
  }

  return { ok: true, rows }
}

// THE FOURTH DOOR (wave 159 round QZ pass 11, lane YL — the integrator's ruling: "The admin marketing-approvals console is the
// fourth door … It must decide through decideContentPieceApproval, like the other three doors, and keep no role list of its own").
// A newsletter, blog post, podcast episode or mailer is decided HERE by THE ONE function the Command Center card, the Approvals page
// and the Studio ask (lib/kernel/approval-authority.ts decideContentPieceApproval): the SESSION seat (requireCaller — the person and
// the tenant, no role list), the piece read inside the tenant, its owner put to the one reach rule, and, to approve, the publishing
// policy's `publication` check. A compliance officer's decision is the recorded, version-checked compliance write this console does
// not run, so the officer is told where it is (complianceDecisionPointer). TOMBSTONE: these four kinds left requireAdmin
// (requireTenantAdminOrSoloOwner — the tenant roster or a solo plan, tenant-wide, no office reach); the video kinds keep it.
// TOMBSTONE (lane YM, item 4): CONSOLE_PIECE_KIND — this console's own copy of the piece list (newsletter, blog, podcast,
// direct_mail) — merged onto the kernel's ONE list: lib/kernel/approval-authority.ts CONTENT_PIECE_KINDS, asked through
// isContentPieceKind (the end of that file).

/** The one decision for a content piece at this console. Fail closed: no seat, an unreadable seat or a refusal decides nothing. */
async function decidePieceAtConsole(kind: ContentPieceKind, id: string, decision: "approve" | "reject"): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const seat = await requireCaller()
  if (!seat.ok) return { ok: false, error: seat.error }
  const { decideContentPieceApproval, complianceDecisionPointer } = await import("@/lib/kernel/approval-authority")
  const d = await decideContentPieceApproval({ brokerageId: seat.brokerageId, viewer: { userId: seat.userId, userType: seat.userType }, kind, id, decision, client: createServiceClient() })
  if (!d.ok) return { ok: false, error: d.reason }
  if (d.via === "compliance_write") return { ok: false, error: complianceDecisionPointer(kind) }
  return { ok: true, userId: seat.userId }
}

/** Approve a content piece at the console: the one decision first, then the ONE canonical transition (SESSION user of record). */
async function approvePieceAtConsole(kind: AssetKind, piece: ContentPieceKind, id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const decided = await decidePieceAtConsole(piece, id, "approve")
  if (!decided.ok) return decided
  const res = await applyMarketingAssetApproval(kind, id, { userId: decided.userId })
  if (!res.ok) return res
  revalidatePath("/dashboard/admin/marketing-approvals")
  return { ok: true }
}

/** Reject a content piece at the console: a reason, the one decision (the reach rule alone), then the canonical transition. */
async function rejectPieceAtConsole(kind: AssetKind, piece: ContentPieceKind, id: string, reason: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!reason || reason.trim().length < 5) return { ok: false, error: "Rejection reason required (5+ chars)" }
  const decided = await decidePieceAtConsole(piece, id, "reject")
  if (!decided.ok) return decided
  const res = await applyMarketingAssetRejection(kind, id, reason.trim())
  if (!res.ok) return res
  revalidatePath("/dashboard/admin/marketing-approvals")
  return { ok: true }
}

// The approve/reject state machine lives in ONE place —
// lib/kernel/approval-queue-aggregator.ts (applyMarketingAssetApproval /
// applyMarketingAssetRejection) — shared with the unified /approvals queue's
// cascade so the two review surfaces can never drift. APPROVAL IS THE LAST
// HUMAN STOP: each kind leaves the helper PUBLISHABLE (newsletter scheduled,
// blog publish_status advanced, podcast channels defaulted) — see the helper
// docs for the 2026-07 loop-audit findings behind each cascade.

export async function approveMarketingAssetAction(
  kind: AssetKind, id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (isContentPieceKind(kind)) return approvePieceAtConsole(kind, kind, id) // lane YL: a piece takes THE ONE decision
  const auth = await requireAdmin()
  if (!auth.ok) return auth
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { ok: false, error: machine } } // a machine never approves (MN2 P2-3)

  const svc = createServiceClient()
  const table = MARKETING_TABLE_BY_KIND[kind]
  const script = kind === "video_script"
  const { data: row, error: rowErr } = await svc.from(table).select(script ? "brokerage_id, agent_id, created_by, script_content" : "brokerage_id").eq("id", id).maybeSingle()
  if (rowErr) return { ok: false, error: "The item could not be read — nothing was approved." }
  if (!row) return { ok: false, error: "Not found" }
  if ((row as unknown as { brokerage_id: string | null }).brokerage_id !== auth.brokerageId) return { ok: false, error: "Forbidden" }

  // OI-P7-8 (wave 159 round QZ pass 11, lane YF): a video script's writer is judged HERE by the same rule the video library asks
  // (lib/kernel/approval-authority.ts scriptSelfApprovalVerdict) — its own agent approves it unless its text carries a hard
  // fair-housing finding; any other writer is refused with the library's own sentence, except the sole seat of a one-person
  // workspace, whose self-approval is recorded on the action ledger as one.
  let soleSeat: { basis: string } | null = null
  if (script) {
    const authority = await import("@/lib/kernel/approval-authority")
    const { scriptHardFairHousingFlags } = await import("@/lib/video/script-compliance")
    const r = row as unknown as { agent_id: string | null; created_by: string | null; script_content: string | null }
    const text = String(r.script_content ?? "")
    const verdict = await authority.scriptSelfApprovalVerdict(svc, {
      brokerageId: auth.brokerageId, userId: auth.userId, userType: auth.userType,
      script: { agentId: r.agent_id ?? null, createdBy: r.created_by ?? null },
      hardFairHousingFlags: scriptHardFairHousingFlags(text),
    })
    if (verdict.self && !verdict.allowed) return { ok: false, error: verdict.reason }
    if (verdict.self && verdict.allowed && verdict.soleSeat) soleSeat = { basis: verdict.basis }
  }

  // The SESSION user is the approver of record (wave 146, 146Z) — a video's approved_by, which the staging verdict requires
  // to be an approver the authority hierarchy assigned (lib/video/video-staging.ts); never a caller-supplied id.
  let res: Awaited<ReturnType<typeof applyMarketingAssetApproval>>
  if (soleSeat) {
    const authority = await import("@/lib/kernel/approval-authority")
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const led = await ledgerSessionAction({
      brokerageId: auth.brokerageId, action: authority.SCRIPT_SOLE_SEAT_SELF_APPROVAL_ACTION, actor: { type: "user", userId: auth.userId },
      subject: { type: "video_script", id }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED",
      detail: { sole_seat_self_approval: true, basis: soleSeat.basis, door: "marketing_approvals_console", rule: "scriptSelfApprovalVerdict" },
    }, async () => {
      const out = await applyMarketingAssetApproval(kind, id, { userId: auth.userId })
      return out.ok ? { success: true as const } : { success: false as const, error: out.error }
    })
    res = (led as { success?: unknown }).success === true ? { ok: true } as Awaited<ReturnType<typeof applyMarketingAssetApproval>> : { ok: false, error: String((led as { error?: unknown }).error ?? "The approval was not recorded — nothing was approved.") }
  } else {
    res = await applyMarketingAssetApproval(kind, id, { userId: auth.userId })
  }
  if (!res.ok) return res

  revalidatePath("/dashboard/admin/marketing-approvals")
  return { ok: true }
}

export async function rejectMarketingAssetAction(
  kind: AssetKind, id: string, reason: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (isContentPieceKind(kind)) return rejectPieceAtConsole(kind, kind, id, reason) // lane YL: a piece takes THE ONE decision
  const auth = await requireAdmin()
  if (!auth.ok) return auth
  if (!reason || reason.trim().length < 5) {
    return { ok: false, error: "Rejection reason required (5+ chars)" }
  }

  const svc = createServiceClient()
  const table = MARKETING_TABLE_BY_KIND[kind]
  // supabase-js RESOLVES a refused read (CLAUDE.md §3): read the error, or a refusal reads as "Not found" (lane YL).
  const { data: row, error: rowErr } = await svc.from(table).select("brokerage_id").eq("id", id).maybeSingle()
  if (rowErr) return { ok: false, error: "The item could not be read — nothing was rejected." }
  if (!row) return { ok: false, error: "Not found" }
  if (row.brokerage_id !== auth.brokerageId) return { ok: false, error: "Forbidden" }

  const res = await applyMarketingAssetRejection(kind, id, reason.trim())
  if (!res.ok) return res

  revalidatePath("/dashboard/admin/marketing-approvals")
  return { ok: true }
}
