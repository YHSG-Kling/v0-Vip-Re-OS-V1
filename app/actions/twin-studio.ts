"use server"

/**
 * app/actions/twin-studio.ts
 *
 * Twin Studio — server actions for the agent's AI digital-twin library.
 *
 * A "twin" = one row in agent_avatar_assets carrying everything needed to
 * make the agent appear as themselves in conversational AI surfaces:
 *   - look:       did_avatar_id (presenter)
 *   - voice:      voice_id (ElevenLabs clone)
 *   - personality: free-text system-prompt addendum
 *   - status:     pending → ready (D-ID async processing) + approval gate
 *
 * One twin is the agent's default — its voice gets synced to agents.voice_id
 * (ISA / video gen / portal widget read from there), and its presenter is
 * what the AgentsWidget renders.
 *
 * No vendor names ever surface to the user — they only see "Twin".
 */

import { resolveActingContext, resolveWriteContextForTenant } from "@/lib/platform/acting-context"
import { requireStaffWriteContextForTenant } from "@/lib/auth/require-caller"
import { isDidSentiment } from "@/lib/did/agent-presenter"
import { createServiceClient } from "@/lib/supabase/service"
import { syncAgentVoiceId } from "@/lib/voice/sync-voice-id"
import { revalidatePath } from "next/cache"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"

// ─── Types ────────────────────────────────────────────────────────────────

export interface Twin {
  id: string
  agentId: string
  brokerageId: string | null
  label: string
  sourceType: "photo" | "video"
  /** What the agent uploaded — the raw photo/video that went to D-ID. */
  sourceUrl: string
  /**
   * THE FINISHED AVATAR, RE-HOSTED IN OUR OWN SUPABASE BUCKET.
   *
   * Written by lib/did/avatar-completion.ts:applyAvatarOutcome once D-ID says
   * "done": it downloads the finished asset and uploads it to `twin-avatars` at
   * `rehosted/{assetId}.{ext}`, and THIS is the url every surface should render
   * — the D-ID CDN url it came from expires. Null until the avatar finishes.
   */
  avatarUrl: string | null
  thumbnailUrl: string | null
  didAvatarId: string | null
  voiceId: string | null
  voiceSampleUrl: string | null
  personality: string | null
  /** The agent's OWN opening line — the only sentence the avatar may speak
   *  that did not come from the brain. Null means it says nothing. */
  greeting: string | null
  greetingSentiment: string | null
  status: "pending" | "processing" | "ready" | "failed"
  approvalStatus: "pending" | "approved" | "rejected"
  rejectionReason: string | null
  isDefault: boolean
  createdAt: string
  errorMessage: string | null
  /** Wave 157 (157G): the RECORDED consent behind a cloned voice (m1125). "not_needed" = a stock voice or none; "unknown" =
   *  the consent read was refused (the card says so — never shown as consented). Set by listMyTwins only. */
  voiceConsent?: "live" | "revoked" | "missing" | "expired" | "not_needed" | "unknown" // "expired" — wave 158 (158G): past its end date
  /** Wave 157 (157X3): the record behind voiceConsent — when / by whom / which door / wording approved / who withdrew.
   *  Set by listMyTwins for a cloned voice whose consent read succeeded. */
  voiceConsentRecord?: import("@/lib/did/voice-consent").VoiceConsentRecord
  /** Wave 159 round QZ (lane VT): the provider's ON-CAMERA consent behind the FACE (agent_did_consents — one per agent, read by
   *  lib/did/consent.ts findVerifiedConsent). Every twin kind needs it before it is used (twinPresenterReadiness). Set by
   *  listMyTwins only; a read that cannot be made is "unknown", never "verified". */
  faceConsent?: "verified" | "missing" | "unknown"
  /** Lane MD2c (owner ruling 2026-12-23): when faceConsent is "missing" because the agent WITHDREW it (agent_did_consents
   *  revoked_at, m1597) — when. Twin Studio then offers "end what still used it" again (withdrawMyOnCameraConsent re-runs its
   *  teardown on a withdrawn consent). Never set from a refused read. */
  faceConsentWithdrawnAt?: string
  /** Lane MD2f: the withdrawal was made by the person viewing (agent_did_consents.revoked_by_user_id is their own user) — a yes/no,
   *  never the id of whoever withdrew. */
  faceConsentWithdrawnBySelf?: boolean
  /** Wave 159 (Y8, DG-02): what the twin grant ledger holds for this twin's FACE (its voice's grant rides voiceConsentRecord).
   *  "not_switched_on" = the ledger's columns are not applied yet (owner packet m1406); "unknown" = the read was refused. */
  likenessGrant?: {
    state: "granted" | "withdrawn" | "awaiting_you" | "none" | "not_switched_on" | "unknown"
    terms: import("@/lib/did/contract").TwinGrantTerms | null
    evidenceSha256: string | null
    grantedAt: string | null
  }
}

function rowToTwin(row: any): Twin {
  return {
    id: row.id,
    agentId: row.agent_id,
    brokerageId: row.brokerage_id,
    label: row.label ?? "My Twin",
    sourceType: row.source_type,
    sourceUrl: row.source_url,
    avatarUrl: row.avatar_url ?? null,
    thumbnailUrl: row.thumbnail_url,
    didAvatarId: row.did_avatar_id,
    voiceId: row.voice_id,
    voiceSampleUrl: row.voice_sample_url,
    personality: row.personality,
    greeting: row.greeting ?? null,
    greetingSentiment: row.greeting_sentiment ?? null,
    status: row.status,
    approvalStatus: row.approval_status,
    rejectionReason: row.rejection_reason,
    isDefault: !!row.is_default,
    createdAt: row.created_at,
    errorMessage: row.error_message,
  }
}

// ─── Read ─────────────────────────────────────────────────────────────────

/** Twins owned by the current agent — and (lane MD2d, P2-3) the agent's on-camera consent, which is the AGENT's, not a twin's: an
 *  agent whose presenter is only a profile photo (no twin row) has a consent to withdraw too, and Twin Studio offers it from this. */
export async function listMyTwins(): Promise<{ twins: Twin[]; error?: string; onCamera?: { state: "verified" | "withdrawn" | "missing" | "unknown"; withdrawnAt?: string; withdrawnBySelf?: boolean } }> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.agentId) {
    return { twins: [], error: "Unauthorized" }
  }
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from("agent_avatar_assets")
    .select("*")
    .eq("agent_id", ctx.agentId)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: false })

  if (error) return { twins: [], error: error.message }
  const twins = (data ?? []).map(rowToTwin)
  // The consent state per CLONED voice (a stock voice needs none) — one read, through the ONE reader's table.
  const { liveAgentSpeaksThroughOurKey } = await import("@/lib/did/speech-route")
  const cloneIds = [...new Set(twins.map((t) => t.voiceId).filter((v): v is string => liveAgentSpeaksThroughOurKey(v)))]
  // Wave 157 (157X3): through the ONE module's status reader, tenant-pinned, which also returns the record behind the state —
  // when, by whom, from which door, whether the wording is the approved one, and who withdrew it.
  const { readVoiceConsentRecords } = await import("@/lib/did/voice-consent")
  // No session tenant → no read, and every clone shows "can't be read right now" (fail closed, never "consented").
  const records = ctx.brokerageId
    ? await readVoiceConsentRecords(supabase, { brokerageId: ctx.brokerageId, voiceIds: cloneIds, viewerUserId: ctx.userId, viewerAgentId: ctx.agentId })
    : null
  for (const t of twins) {
    if (!liveAgentSpeaksThroughOurKey(t.voiceId)) { t.voiceConsent = "not_needed"; continue }
    const rec = records?.get(t.voiceId as string)
    if (!records || !rec) { t.voiceConsent = "unknown"; continue }
    t.voiceConsent = rec.state
    t.voiceConsentRecord = rec
  }
  // Wave 159 round QZ (lane VT): the on-camera consent behind every twin's FACE, through the ONE reader (findVerifiedConsent,
  // which reads agent_did_consents for THIS agent). It never throws; a refusal reads as "no consent on file", so the twin stays
  // off (fail closed). A reader that could not even load is "unknown".
  if (twins.length > 0) {
    const face: "verified" | "missing" | "unknown" = await import("@/lib/did/consent")
      .then(async ({ findVerifiedConsent }) => ((await findVerifiedConsent(supabase, ctx.agentId as string)) ? "verified" as const : "missing" as const))
      .catch(() => "unknown" as const)
    for (const t of twins) t.faceConsent = face
    // No consent: say WITHDRAWN apart from never recorded (lane MD2c) — the same one read, asked only on this branch.
    if (face === "missing") {
      const why = await import("@/lib/did/consent").then(({ readOnCameraConsent }) => readOnCameraConsent(supabase, ctx.agentId as string)).catch(() => null)
      if (why?.state === "withdrawn") for (const t of twins) { t.faceConsentWithdrawnAt = why.revokedAt; t.faceConsentWithdrawnBySelf = !!why.revokedByUserId && why.revokedByUserId === ctx.userId }
    }
  }
  // Wave 159 (Y8, DG-02): each FACE's grant, from the ledger, in the session tenant — fail closed ("unknown"), and an unapplied
  // ledger is said as such, never shown as granted.
  const { readTwinGrantTerms, grantRowIsLive } = await import("@/lib/did/voice-consent")
  const ledger = ctx.brokerageId ? await readTwinGrantTerms(supabase, { brokerageId: ctx.brokerageId, agentId: ctx.agentId }) : null
  const now = new Date()
  for (const t of twins) {
    const faces = [t.didAvatarId].filter((x): x is string => !!x)
    if (!faces.length) continue
    if (!ledger || ledger.ledger === "unreadable") { t.likenessGrant = { state: "unknown", terms: null, evidenceSha256: null, grantedAt: null }; continue }
    if (ledger.ledger === "not_applied") { t.likenessGrant = { state: "not_switched_on", terms: null, evidenceSha256: null, grantedAt: null }; continue }
    const rows = ledger.rows.filter((r) => r.likenessIds.some((id) => faces.includes(id)))
    const live = rows.find((r) => grantRowIsLive(r, now))
    t.likenessGrant = {
      state: live ? "granted" : rows.some((r) => !r.revokedAt && !r.consentedByUserId) ? "awaiting_you" : rows.length ? "withdrawn" : "none",
      terms: live?.terms ?? null, evidenceSha256: live?.evidenceSha256 ?? null, grantedAt: live?.consentedAt ?? null,
    }
  }
  // THE AGENT'S OWN ON-CAMERA CONSENT (lane MD2d, P2-3), through the one read; a read that cannot be made is "unknown", never
  // "verified". With twins it is what their cards already carry; with none it is read here.
  const onCamera = twins.length > 0
    ? (twins[0].faceConsent === "verified" ? { state: "verified" as const } : twins[0].faceConsentWithdrawnAt ? { state: "withdrawn" as const, withdrawnAt: twins[0].faceConsentWithdrawnAt, withdrawnBySelf: twins[0].faceConsentWithdrawnBySelf === true } : twins[0].faceConsent === "unknown" ? { state: "unknown" as const } : { state: "missing" as const })
    : await import("@/lib/did/consent").then(({ readOnCameraConsent }) => readOnCameraConsent(supabase, ctx.agentId as string))
      .then((c) => (c.state === "verified" ? { state: "verified" as const } : c.state === "withdrawn" ? { state: "withdrawn" as const, withdrawnAt: c.revokedAt, withdrawnBySelf: !!c.revokedByUserId && c.revokedByUserId === ctx.userId } : c.state === "missing" ? { state: "missing" as const } : { state: "unknown" as const }))
      .catch(() => ({ state: "unknown" as const }))
  return { twins, onCamera }
}

/** Pending-approval twins for the brokerage (broker / superadmin only). */
export async function listPendingApprovals(): Promise<{ twins: Twin[]; error?: string }> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.brokerageId) return { twins: [], error: "Unauthorized" }
  if (!isAdminOrBroker({ user_type: ctx.userType })) {
    return { twins: [], error: "Forbidden" }
  }

  const supabase = createServiceClient()
  // Only the twins of agents this seat oversees (wave 159, lane 159A4) — see twinApprovalScope.
  const scope = await twinApprovalScope(supabase, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
  if (!scope.ok) return { twins: [], error: scope.error }
  const { applyAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const { data, error } = await applyAgentWorkListScope(supabase
    .from("agent_avatar_assets")
    .select("*"), scope.scope, { agent: "agent_id" })
    .eq("approval_status", "pending")
    .order("created_at", { ascending: false })

  if (error) return { twins: [], error: error.message }
  return { twins: (data ?? []).map(rowToTwin) }
}

// ─── Write ────────────────────────────────────────────────────────────────

/** Set this twin as the agent's default (used by portal widget, ISA, video gen). */
export async function setDefaultTwin(twinId: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await requireStaffWriteContextForTenant()
  if (!ctx.ok || !ctx.agentId) return { ok: false, error: "Unauthorized" }
  const sessionAgent = ctx.agentId
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof setDefaultTwin>>>({ brokerageId: ctx.brokerageId, action: "avatar.twin.set_default", actor: { type: "user", userId: ctx.actorUserId, agentId: ctx.agentId }, subject: { type: "agent_avatar_asset", id: twinId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const supabase = createServiceClient()

  // Verify ownership
  const { data: twin } = await supabase
    .from("agent_avatar_assets")
    .select("id, agent_id, voice_id, status, approval_status")
    .eq("id", twinId)
    .maybeSingle()

  if (!twin || twin.agent_id !== ctx.agentId) {
    return { ok: false, error: "Twin not found" }
  }
  if (twin.status !== "ready") {
    return { ok: false, error: "Twin is still processing" }
  }
  if (twin.approval_status !== "approved") {
    return { ok: false, error: "Twin is not yet approved" }
  }

  // Clear other defaults, set this one
  const { error: clearDefaultErr } = await supabase
    .from("agent_avatar_assets")
    .update({ is_default: false })
    .eq("agent_id", ctx.agentId)
    .neq("id", twinId)
  if (clearDefaultErr) return { ok: false, error: `Could not clear the other default twins: ${clearDefaultErr.message}` }

  const { error: setDefaultErr } = await supabase
    .from("agent_avatar_assets")
    .update({ is_default: true })
    .eq("id", twinId)
  if (setDefaultErr) return { ok: false, error: `Could not set the default twin: ${setDefaultErr.message}` }

  // Sync voice_id to agents.voice_id (canonical for ISA + video gen).
  // Without this, the rest of the platform keeps using the previous default.
  if (twin.voice_id) {
    await syncAgentVoiceId({ agentId: sessionAgent, brokerageId: ctx.brokerageId ?? "", elevenlabsVoiceId: twin.voice_id })
  }

  revalidatePath("/dashboard/settings/twin-studio")
  return { ok: true }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}

/** Delete a twin. The default cannot be deleted unless another exists. */
export async function deleteTwin(twinId: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await requireStaffWriteContextForTenant()
  if (!ctx.ok || !ctx.agentId) return { ok: false, error: "Unauthorized" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof deleteTwin>>>({ brokerageId: ctx.brokerageId, action: "avatar.twin.delete", actor: { type: "user", userId: ctx.actorUserId, agentId: ctx.agentId }, subject: { type: "agent_avatar_asset", id: twinId }, riskClass: "IRREVERSIBLE", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const supabase = createServiceClient()

  const { data: twin } = await supabase
    .from("agent_avatar_assets")
    .select("id, agent_id, is_default")
    .eq("id", twinId)
    .maybeSingle()

  if (!twin || twin.agent_id !== ctx.agentId) {
    return { ok: false, error: "Twin not found" }
  }

  if (twin.is_default) {
    const { count } = await supabase
      .from("agent_avatar_assets")
      .select("id", { count: "exact", head: true })
      .eq("agent_id", ctx.agentId)
    if ((count ?? 0) <= 1) {
      return { ok: false, error: "Cannot delete your only twin" }
    }
  }

  const { error: deleteTwinErr } = await supabase.from("agent_avatar_assets").delete().eq("id", twinId)
  if (deleteTwinErr) return { ok: false, error: `Could not delete the twin: ${deleteTwinErr.message}` }
  revalidatePath("/dashboard/settings/twin-studio")
  return { ok: true }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}

/**
 * Update a twin's display label and personality — the "edit an existing twin"
 * path, as distinct from finalizeTwin() which is the wizard's last step.
 *
 * WIRED (w3): the "Rename / edit personality" item on TwinCard's menu
 * (app/dashboard/settings/twin-studio/components/twin-card.tsx). The card had
 * carried a `canEdit` prop that promised an edit affordance and rendered only
 * Set-default and Delete, so a twin's name and personality were fixed at
 * creation. The dialog's maxLength values mirror the ceilings below, which
 * REFUSE rather than truncate.
 */
export async function updateTwinDetails(params: {
  twinId: string
  label?: string
  personality?: string
}): Promise<{ ok: boolean; error?: string }> {
  const ctx = await requireStaffWriteContextForTenant()
  if (!ctx.ok || !ctx.agentId) return { ok: false, error: "Unauthorized" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof updateTwinDetails>>>({ brokerageId: ctx.brokerageId, action: "avatar.twin.update", actor: { type: "user", userId: ctx.actorUserId, agentId: ctx.agentId }, subject: { type: "agent_avatar_asset", id: params.twinId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const supabase = createServiceClient()

  // `error` destructured so a refused read is distinguishable from a genuine
  // miss. Both still refuse — this gate must fail closed — but a swallowed
  // read error should not be reported to the user as "your twin is gone".
  const { data: twin, error: twinError } = await supabase
    .from("agent_avatar_assets")
    .select("agent_id")
    .eq("id", params.twinId)
    .maybeSingle()

  if (twinError) return { ok: false, error: "Could not verify the twin — nothing was changed" }
  if (!twin || twin.agent_id !== ctx.agentId) {
    return { ok: false, error: "Twin not found" }
  }

  const update: Record<string, any> = { updated_at: new Date().toISOString() }

  // Bounds match the siblings that write the same columns. Without them this
  // was the unbounded back door to both: createTwinDraft caps label at 64, and
  // `personality` is a free-text SYSTEM-PROMPT ADDENDUM injected into every
  // conversation this twin fronts — an unbounded value is both a prompt-
  // injection surface and an unbounded per-turn token cost on every AI call
  // that loads it.
  if (params.label !== undefined) {
    const label = params.label.trim()
    if (!label) return { ok: false, error: "Give the twin a name" }
    update.label = label.slice(0, 64)
  }
  if (params.personality !== undefined) {
    const personality = params.personality.trim()
    if (personality.length > 2000) {
      return {
        ok: false,
        error: "Keep the personality note under 2000 characters — it is added to every conversation.",
      }
    }
    update.personality = personality || null
  }

  const { error: updateError } = await supabase
    .from("agent_avatar_assets")
    .update(update)
    .eq("id", params.twinId)
  if (updateError) return { ok: false, error: updateError.message }

  revalidatePath("/dashboard/settings/twin-studio")
  return { ok: true }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}

// ─── Broker approval gate ─────────────────────────────────────────────────

/**
 * WHOSE TWIN (wave 159, lane 159A4 — "teams see only their own board"; "owners tenant wide, brokers per location"). The
 * approval gate admitted the roster, so a team lead of team A listed, approved and rejected team B agents' likeness and voice
 * by id. The ONE list scope (lib/auth/agent-work-oversight.ts) now judges the twin's agent (agent_avatar_assets.agent_id);
 * approving or rejecting needs canWrite (the compliance officer reviews, never decides). Fail closed.
 */
async function twinApprovalScope(svc: ReturnType<typeof createServiceClient>, viewer: { userId: string; brokerageId: string; userType: string | null | undefined }) {
  const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(svc, { userId: viewer.userId, brokerageId: viewer.brokerageId, userType: viewer.userType })
  return listed.ok ? { ok: true as const, scope: listed.scope } : { ok: false as const, error: listed.error }
}
async function mayDecideTwin(svc: ReturnType<typeof createServiceClient>, ctx: { userId: string; brokerageId: string; userType: string | null | undefined }, twinId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: twin, error } = await svc.from("agent_avatar_assets").select("agent_id").eq("id", twinId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "That twin could not be read right now." }
  if (!twin) return { ok: false, error: "Twin not found" }
  const scope = await twinApprovalScope(svc, ctx)
  if (!scope.ok) return { ok: false, error: scope.error }
  const { agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  if (!scope.scope.canWrite || !agentWorkInListScope(scope.scope, { agentId: (twin as { agent_id?: string | null }).agent_id ?? null })) {
    return { ok: false, error: "That twin belongs to an agent outside the teams or offices you oversee." }
  }
  return { ok: true }
}

export async function approveTwin(twinId: string): Promise<{ ok: boolean; error?: string }> {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { ok: false, error: machine } } // a machine never approves (MN2 P2-3)
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok) return { ok: false, error: "Unauthorized" }
  if (!isAdminOrBroker({ user_type: ctx.userType })) {
    return { ok: false, error: "Forbidden" }
  }
  const reach = await mayDecideTwin(createServiceClient(), ctx, twinId)
  if (!reach.ok) return reach
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof approveTwin>>>({ brokerageId: ctx.brokerageId, action: "avatar.twin.approve", actor: { type: "user", userId: ctx.actorUserId, agentId: ctx.agentId }, subject: { type: "agent_avatar_asset", id: twinId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const supabase = createServiceClient()

  // Brokerage scope check — broker can only approve twins in their brokerage.
  const { data: twin } = await supabase
    .from("agent_avatar_assets")
    .select("id, brokerage_id, approval_status")
    .eq("id", twinId)
    .maybeSingle()
  if (!twin) return { ok: false, error: "Twin not found" }
  if (twin.brokerage_id !== ctx.brokerageId) return { ok: false, error: "Forbidden" }

  const { error: approveTwinErr } = await supabase
    .from("agent_avatar_assets")
    .update({
      approval_status: "approved",
      approved_by: ctx.userId,
      approved_at: new Date().toISOString(),
      rejection_reason: null,
    })
    .eq("id", twinId)
  if (approveTwinErr) return { ok: false, error: `Could not approve the twin: ${approveTwinErr.message}` }

  revalidatePath("/dashboard/settings/twin-studio")
  return { ok: true }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}

export async function rejectTwin(params: {
  twinId: string
  reason: string
}): Promise<{ ok: boolean; error?: string }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok) return { ok: false, error: "Unauthorized" }
  if (!isAdminOrBroker({ user_type: ctx.userType })) {
    return { ok: false, error: "Forbidden" }
  }
  if (!params.reason?.trim()) return { ok: false, error: "Reason required" }
  const reach = await mayDecideTwin(createServiceClient(), ctx, params.twinId)
  if (!reach.ok) return reach
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof rejectTwin>>>({ brokerageId: ctx.brokerageId, action: "avatar.twin.reject", actor: { type: "user", userId: ctx.actorUserId, agentId: ctx.agentId }, subject: { type: "agent_avatar_asset", id: params.twinId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const supabase = createServiceClient()

  const { data: twin } = await supabase
    .from("agent_avatar_assets")
    .select("brokerage_id, is_default")
    .eq("id", params.twinId)
    .maybeSingle()
  if (!twin) return { ok: false, error: "Twin not found" }
  if (twin.brokerage_id !== ctx.brokerageId) return { ok: false, error: "Forbidden" }

  const { error: rejectTwinErr } = await supabase
    .from("agent_avatar_assets")
    .update({
      approval_status: "rejected",
      rejection_reason: params.reason.trim(),
      // If the rejected twin was the default, clear that flag — public surfaces
      // shouldn't render an unapproved twin.
      is_default: twin.is_default ? false : undefined,
    })
    .eq("id", params.twinId)
  if (rejectTwinErr) return { ok: false, error: `Could not reject the twin: ${rejectTwinErr.message}` }

  revalidatePath("/dashboard/settings/twin-studio")
  return { ok: true }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}

// ─── Twin creation orchestration ──────────────────────────────────────────
//
// Twin creation is multi-step (look → voice → personality) but we can't make
// the wizard dependent on three sequential server hops. The flow:
//   1. createTwinDraft   — inserts a 'pending' row with the look only
//   2. /api/did/create-avatar (extended in this commit) — kicks off D-ID
//      processing for the look on that twin row
//   3. POST /api/elevenlabs/voice-clone { twin_id } — once the user records or
//      uploads, creates the real ElevenLabs clone (usage-capped + metered) and
//      stores voice_id / voice_sample_url on the same row. This is the ONE
//      voice-binding path; the duplicate `attachVoiceToTwin` action that also
//      wrote those columns was removed in w2s3 (see the note below).
//   4. finalizeTwin      — sets personality + flips approval per brokerage
//      policy + optionally promotes to default
// ──────────────────────────────────────────────────────────────────────────

export async function createTwinDraft(params: {
  label: string
  sourceType: "photo" | "video"
  sourceUrl: string
}): Promise<{ ok: boolean; twinId?: string; error?: string }> {
  const ctx = await requireStaffWriteContextForTenant()
  if (!ctx.ok || !ctx.agentId) return { ok: false, error: "Unauthorized" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof createTwinDraft>>>({ brokerageId: ctx.brokerageId, action: "avatar.twin.create_draft", actor: { type: "user", userId: ctx.actorUserId, agentId: ctx.agentId }, subject: { type: "agent", id: ctx.agentId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { source_type: params.sourceType } }, async () => {

  const supabase = createServiceClient()

  // Brokerage approval policy: if twins_require_approval, new twins land in
  // 'pending' for broker review before they can go live.
  const { data: brokerage } = await supabase
    .from("brokerages")
    .select("twins_require_approval")
    .eq("id", ctx.brokerageId)
    .maybeSingle()
  const initialApproval = brokerage?.twins_require_approval ? "pending" : "approved"

  const { data, error } = await supabase
    .from("agent_avatar_assets")
    .insert({
      agent_id: ctx.agentId,
      brokerage_id: ctx.brokerageId,
      label: params.label.slice(0, 64),
      source_type: params.sourceType,
      source_url: params.sourceUrl,
      status: "pending",
      approval_status: initialApproval,
      is_default: false,
      updated_at: new Date().toISOString(),
    })
    .select("id")
    .single()

  if (error || !data) return { ok: false, error: error?.message ?? "Insert failed" }
  return { ok: true, twinId: data.id }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}

// attachVoiceToTwin was REMOVED here (orphan burn-down w2s3).
//
// SURVIVOR: app/api/elevenlabs/voice-clone/route.ts — the `twin_id` branch.
// It is the path the wizard actually calls, it writes the SAME three columns
// (voice_id, voice_sample_url, updated_at) on the same row, and it carries the
// ownership guard that was merged onto it FROM this function (the route's own
// comment names it as the source).
//
// Nothing was lost: the route is strictly richer — it creates the real
// ElevenLabs clone, enforces the usage cap, returns an honest 503 when the key
// is unset, and meters the spend via logMediaUsage('voice_clones_created').
//
// It was also actively harmful to keep as a second door. This function let a
// caller write an ARBITRARY voiceId string onto their twin without going
// through the clone route at all — binding a voice id nobody in this brokerage
// paid to create, with no cap check and no `voice_clones_created` meter line.
// The metering bypass is the reason this is a deletion and not a "harmless
// duplicate".

// ─── Stock voices ─────────────────────────────────────────────────────────
//
// THE SECOND WAY TO HAVE A VOICE. A clone costs money, takes a recording, and
// some agents simply do not want their own voice on an explainer video — so the
// Twin Studio voice step offers ElevenLabs' STOCK library as well as the clone.
// A stock voice creates nothing at the vendor: it is an id that already exists
// in the shared library, so there is no usage cap to check and nothing to meter.
// That is precisely why the allowlist below is load-bearing — see
// setTwinStockVoice.

export interface TwinVoiceOption {
  voiceId: string
  label: string
  /** One line of "what does it sound like", shown under the name. */
  style: string
  gender: string | null
}

/**
 * The stock voices a twin may be given.
 *
 * TWO SOURCES, ONE LIST. The curated set in lib/video/assistant-options.ts is
 * the reliable floor — it renders with no vendor key and never changes shape
 * under us. On top of it, when ELEVENLABS_API_KEY is configured, the live
 * library is merged in so the picker is not frozen to nine ids forever.
 * `listElevenLabsVoices` returns PREMADE voices only; it must, because the
 * platform ElevenLabs account also holds every agent's clone.
 *
 * The curated entry wins on an id collision — its `style` line is written for
 * this product, ElevenLabs' own description is not.
 */
export async function listTwinVoiceOptions(): Promise<{ voices: TwinVoiceOption[]; live: boolean }> {
  const { ASSISTANT_VOICE_OPTIONS } = await import("@/lib/video/assistant-options")

  const byId = new Map<string, TwinVoiceOption>()
  for (const v of ASSISTANT_VOICE_OPTIONS) {
    byId.set(v.voiceId, { voiceId: v.voiceId, label: v.label, style: v.style, gender: v.gender })
  }

  let live = false
  try {
    const { listElevenLabsVoices } = await import("./avatar-voice-catalog")
    const res = await listElevenLabsVoices()
    if (res.success) {
      live = true
      for (const v of res.voices) {
        if (byId.has(v.voice_id)) continue
        byId.set(v.voice_id, {
          voiceId: v.voice_id,
          label: v.name,
          style: v.description ?? `${v.gender ?? "Neutral"} · ${v.language}`,
          gender: v.gender,
        })
      }
    }
  } catch {
    // The stock catalogue is an enhancement, not a prerequisite — a vendor
    // outage must not empty the picker and leave the agent with no voice
    // option at all. The curated floor still stands.
    live = false
  }

  return { voices: [...byId.values()], live }
}

/**
 * Give a twin one of the STOCK voices instead of a clone.
 *
 * THE ALLOWLIST IS THE WHOLE POINT. `attachVoiceToTwin` was deleted in w2s3
 * because it let a caller write an ARBITRARY voice id onto their twin — binding
 * a voice nobody paid to create, with no cap check and no
 * `voice_clones_created` meter line. This action must NOT re-open that door, so
 * the id is checked against the stock catalogue and anything outside it is
 * refused. A CLONE still has exactly one way in:
 * POST /api/elevenlabs/voice-clone, which is where the cap and the metering
 * live.
 */
export async function setTwinStockVoice(params: {
  twinId: string
  voiceId: string
}): Promise<{ ok: boolean; error?: string }> {
  const ctx = await requireStaffWriteContextForTenant()
  if (!ctx.ok || !ctx.agentId) return { ok: false, error: "Unauthorized" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof setTwinStockVoice>>>({ brokerageId: ctx.brokerageId, action: "avatar.twin.set_voice", actor: { type: "user", userId: ctx.actorUserId, agentId: ctx.agentId }, subject: { type: "agent_avatar_asset", id: params.twinId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const voiceId = params.voiceId?.trim()
  if (!voiceId) return { ok: false, error: "Pick a voice" }

  // Allowlist FIRST — cheapest refusal, and it needs no database round trip.
  //
  // FAILS CLOSED, and says which kind of "no" it is. If the live catalogue was
  // unreachable on this call, an id the agent legitimately picked a moment ago
  // may not be in the set — that is a "try again", not "you picked a bad
  // voice". Either way the write does not happen: the whole point of the gate
  // is that an unverified id never reaches the column.
  const { voices, live } = await listTwinVoiceOptions()
  if (!voices.some((v) => v.voiceId === voiceId)) {
    return {
      ok: false,
      error: live
        ? "That isn't one of the stock voices. Pick one from the list, or record your own."
        : "We couldn't reach the voice library to confirm that one — try again in a moment.",
    }
  }

  const supabase = createServiceClient()

  // `error` destructured so a REFUSED read is not read as "no such twin".
  // This is an ownership gate, so it fails closed either way.
  const { data: twin, error: twinError } = await supabase
    .from("agent_avatar_assets")
    .select("id, agent_id")
    .eq("id", params.twinId)
    .maybeSingle()
  if (twinError) return { ok: false, error: "Could not verify the twin — nothing was changed" }
  if (!twin || twin.agent_id !== ctx.agentId) return { ok: false, error: "Twin not found" }

  const { error: updateError } = await supabase
    .from("agent_avatar_assets")
    .update({
      voice_id: voiceId,
      // A stock voice has no recording behind it. Clearing this is honest: a
      // leftover sample url from an earlier clone attempt would claim this
      // voice was built from that recording.
      voice_sample_url: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.twinId)
  if (updateError) return { ok: false, error: updateError.message }

  revalidatePath("/dashboard/settings/twin-studio")
  return { ok: true }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}

/**
 * THE ONE-STEP VOICE CONSENT (wave 157, lane 157G round 2 — m1125, lib/did/voice-consent.ts). A cloned voice speaks only
 * under a recorded, un-withdrawn consent; a clone enrolled before consent was recorded is not grandfathered, and this is
 * its fix — one click (Twin Studio's twin card, or the voice page's "Your voice" list), recording the wording VERSION shown.
 * Only the voice's OWNER can give or withdraw it: the voice must be a clone owned by THIS session agent (the same
 * ownership resolver every render uses), and a support session acting as the agent (actorUserId ≠ userId) is refused —
 * consent cannot be given on someone's behalf.
 */
async function ownVoiceForConsent(voiceId: string): Promise<{ ok: true; ctx: { brokerageId: string; agentId: string; userId: string; actorUserId: string } } | { ok: false; error: string }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.agentId) return { ok: false, error: "Unauthorized" }
  if (ctx.actorUserId !== ctx.userId) return { ok: false, error: "Only the owner of this voice can give or withdraw consent — it can't be done on their behalf." }
  const id = String(voiceId ?? "").trim()
  if (!id) return { ok: false, error: "No voice was named" }
  const { resolveVoiceOwnership } = await import("@/lib/did/speech-route")
  const owned = await resolveVoiceOwnership(createServiceClient(), { voiceId: id, speakerUserId: ctx.userId, tenantId: ctx.brokerageId })
  if (owned.kind === "unreadable") return { ok: false, error: "We couldn't confirm that voice is yours right now — nothing was changed." }
  if (owned.kind !== "clone") return { ok: false, error: "That's a stock voice — it needs no consent." }
  if (!owned.ownerTenantIds.every((t) => t === ctx.brokerageId) || !owned.ownerUserIds.includes(ctx.userId)) return { ok: false, error: "That voice isn't yours." }
  return { ok: true, ctx: { brokerageId: ctx.brokerageId, agentId: ctx.agentId, userId: ctx.userId, actorUserId: ctx.actorUserId } }
}

/**
 * Wave 158 (158G): `uses` — the separately granted uses the owner ticked (lib/did/contract.ts CLONED_VOICE_USES); omitted =
 * the legacy reading. `expiresAt` — optional end date. The voice owner IS the session user (ownVoiceForConsent proved it),
 * recorded as voice_owner_user_id. No provider challenge rides this one-click path: that evidence is captured at enrollment.
 */
export async function confirmMyVoiceConsent(params: { voiceId: string; version: string; uses?: string[]; expiresAt?: string | null }): Promise<{ ok: boolean; error?: string }> {
  const gate = await ownVoiceForConsent(params.voiceId)
  if (!gate.ok) return { ok: false, error: gate.error }
  const ctx = gate.ctx
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof confirmMyVoiceConsent>>>({ brokerageId: ctx.brokerageId, action: "avatar.voice_consent.confirm", actor: { type: "user", userId: ctx.actorUserId, agentId: ctx.agentId }, subject: { type: "voice_clone", id: null, ref: params.voiceId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const { recordVoiceConsent } = await import("@/lib/did/voice-consent")
  const r = await recordVoiceConsent(createServiceClient(), {
    brokerageId: ctx.brokerageId, agentId: ctx.agentId, voiceId: params.voiceId.trim(), consentedByUserId: ctx.userId, version: params.version, source: "confirmation",
    voiceOwnerUserId: ctx.userId,
    ...(Array.isArray(params.uses) ? { allowedUses: params.uses as import("@/lib/did/contract").ClonedVoiceUse[] } : {}),
    ...(params.expiresAt ? { expiresAt: params.expiresAt } : {}),
  })
  if (!r.ok) return { ok: false, error: r.error }
  revalidatePath("/dashboard/settings/twin-studio")
  return { ok: true }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}

/**
 * Withdraw consent for one of MY cloned voices. Wave 158 (158G): revocation REACHES — the consent row is withdrawn (every
 * future send and every queued job asks the gate at send time, so both refuse), the cached narration in this voice is
 * purged, and the provider-side voice is deleted through the platform ElevenLabs deletion seam (wave 159; a missing key or an
 * unconfirmed deletion becomes a human task on the brokerage's board — lib/did/voice-consent.ts revokeClonedVoiceEverywhere).
 * The reach is stamped on the consent row.
 */
export async function withdrawMyVoiceConsent(params: { voiceId: string }): Promise<{ ok: boolean; error?: string }> {
  const gate = await ownVoiceForConsent(params.voiceId)
  if (!gate.ok) return { ok: false, error: gate.error }
  const ctx = gate.ctx
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof withdrawMyVoiceConsent>>>({ brokerageId: ctx.brokerageId, action: "avatar.voice_consent.withdraw", actor: { type: "user", userId: ctx.actorUserId, agentId: ctx.agentId }, subject: { type: "voice_clone", id: null, ref: params.voiceId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const { revokeClonedVoiceEverywhere } = await import("@/lib/did/voice-consent")
  // WAVE 159 (159A4, handed over by 159M): the withdrawal now REACHES the provider — the platform ElevenLabs account's
  // deletion call, the same seam agent deactivation hands the kernel (app/actions/agent-deactivation.ts likenessDeletionSeams).
  // No key → no deleter, and the kernel writes the human task instead of claiming a deletion.
  const { elevenLabsVoiceDeleter } = await import("@/lib/providers/elevenlabs/client")
  // Z16 (wave 159 Dec 23, lane MD): the open live sessions end NOW, through the face-render adapters' close seam.
  const { providerSessionClosers } = await import("@/lib/live-agent/face-render")
  const r = await revokeClonedVoiceEverywhere(createServiceClient(), { brokerageId: ctx.brokerageId, voiceId: params.voiceId.trim(), revokedByUserId: ctx.userId, deleteProviderVoice: elevenLabsVoiceDeleter(), closeProviderSession: providerSessionClosers() })
  if (!r.ok) return { ok: false, error: r.error }
  if (r.reach.consentRowsWithdrawn === 0) return { ok: false, error: "There was no active consent to withdraw." }
  revalidatePath("/dashboard/settings/twin-studio")
  return { ok: true }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}

// ─── WAVE 159 (round Y, lane Y8 — DG-02): THE TWIN GRANT ─────────────────────────────────────────────────────────────

/** The network address and device the request came from — read by the server, never typed by the person. Recorded under
 *  TWIN_GRANT_WORDING.deviceNotice. Not exported ("use server": every export is a public endpoint). */
async function requestDevice(): Promise<{ ip: string | null; userAgent: string | null }> {
  try {
    const { headers } = await import("next/headers")
    const h = await headers()
    const ip = String(h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "").split(",")[0].trim() || null
    const ua = String(h.get("user-agent") ?? "").slice(0, 400) || null
    return { ip, userAgent: ua }
  } catch {
    return { ip: null, userAgent: null }
  }
}

type GrantChoice = {
  grantVersion: string
  uses: string[]
  channels: string[]
  domains?: string[]
  recipientClasses: string[]
  scriptClasses: string[]
  expiresAt?: string | null
}

/** One of MY twins, in MY session tenant, for a grant or a withdrawal. A support session acting as the agent is refused —
 *  a grant is never given on someone's behalf. Not exported. */
async function ownTwinForGrant(twinId: string): Promise<
  | { ok: true; ctx: { brokerageId: string; agentId: string; userId: string; actorUserId: string }; voiceId: string | null; likenessIds: string[] }
  | { ok: false; error: string }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.agentId) return { ok: false, error: "Unauthorized" }
  if (ctx.actorUserId !== ctx.userId) return { ok: false, error: "Only the person whose twin it is can give or withdraw its grant — it can't be done on their behalf." }
  const { data: twin, error } = await createServiceClient().from("agent_avatar_assets")
    .select("id, agent_id, brokerage_id, voice_id, did_avatar_id, simli_face_id")
    .eq("id", String(twinId ?? "").trim()).eq("agent_id", ctx.agentId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "That twin could not be read right now — nothing was changed." }
  if (!twin) return { ok: false, error: "Twin not found" }
  const row = twin as { voice_id?: string | null; did_avatar_id?: string | null; simli_face_id?: string | null }
  const { liveAgentSpeaksThroughOurKey } = await import("@/lib/did/speech-route")
  let voiceId: string | null = null
  if (liveAgentSpeaksThroughOurKey(row.voice_id)) {
    const own = await ownVoiceForConsent(String(row.voice_id))
    if (!own.ok) return { ok: false, error: own.error }
    voiceId = String(row.voice_id).trim()
  }
  const likenessIds = [row.did_avatar_id, row.simli_face_id].filter((x): x is string => typeof x === "string" && x.trim().length > 0)
  if (!voiceId && !likenessIds.length) return { ok: false, error: "This twin has no cloned voice or face yet, so there is nothing to grant." }
  return { ok: true, ctx: { brokerageId: ctx.brokerageId, agentId: ctx.agentId, userId: ctx.userId, actorUserId: ctx.actorUserId }, voiceId, likenessIds }
}

/**
 * THE PERSON'S OWN GRANT (DG-02). The twin's owner ticks where their twin may be used (channels, named websites), to whom, with
 * which kinds of words, for which uses and until when — and confirms it themselves. It covers the twin's cloned voice (when it
 * has one) and its face(s). The ledger computes the evidence fingerprint and keeps the device and time; the previous grant is
 * kept as history, never edited. Every render, call and playback asks this grant at use time (lib/did/speech-route.ts
 * checkTwinGrant).
 */
export async function confirmMyTwinGrant(params: GrantChoice & { twinId: string; version: string }): Promise<{ ok: boolean; error?: string; evidenceSha256?: string }> {
  const gate = await ownTwinForGrant(params.twinId)
  if (!gate.ok) return { ok: false, error: gate.error }
  const { ctx, voiceId, likenessIds } = gate
  const device = await requestDevice()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof confirmMyTwinGrant>>>({ brokerageId: ctx.brokerageId, action: "avatar.twin_grant.confirm", actor: { type: "user", userId: ctx.actorUserId, agentId: ctx.agentId }, subject: { type: "voice_clone", id: null, ref: params.twinId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED" }, async () => {
    const { recordVoiceConsent } = await import("@/lib/did/voice-consent")
    const r = await recordVoiceConsent(createServiceClient(), {
      brokerageId: ctx.brokerageId, agentId: ctx.agentId, voiceId, consentedByUserId: ctx.userId, voiceOwnerUserId: ctx.userId,
      version: params.version, source: "confirmation",
      allowedUses: (Array.isArray(params.uses) ? params.uses : []) as import("@/lib/did/contract").ClonedVoiceUse[],
      ...(params.expiresAt ? { expiresAt: params.expiresAt } : {}),
      twinGrant: {
        grantVersion: params.grantVersion,
        channels: (params.channels ?? []) as import("@/lib/did/contract").TwinChannel[],
        domains: params.domains ?? [],
        recipientClasses: (params.recipientClasses ?? []) as import("@/lib/did/contract").TwinRecipientClass[],
        scriptClasses: (params.scriptClasses ?? []) as import("@/lib/did/contract").TwinScriptClass[],
        likenessIds, device, recordingMethod: "grantor_in_app_click",
      },
    })
    if (!r.ok) return { ok: false, error: r.error }
    revalidatePath("/dashboard/settings/twin-studio")
    return { ok: true, evidenceSha256: r.evidenceSha256 }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}

/** A request to a person (a task) that the withdrawal could NOT record — lib/did/voice-consent.ts returns each such write in
 *  its `errors` ("human task not written: …"). Not exported: a "use server" export is a public endpoint (CLAUDE.md §4). */
function isUnrecordedRequestToAPerson(error: string): boolean {
  return /\bnot (written|recorded)\b|could not be (written|recorded)/i.test(error)
}

/**
 * WITHDRAW MY TWIN'S GRANT — voice and face at once (DG-02 "revoke disables all paths at once"). The grant rows are stamped
 * withdrawn (every gate obeys on the next render, call or playback), cached narration in the voice is purged, the provider
 * voice is deleted through the platform seam (else a human task), and the face's provider-side deletion is a human task.
 */
export async function withdrawMyTwinGrant(params: { twinId: string }): Promise<{ ok: boolean; error?: string; withdrawn?: number; message?: string; ended?: { liveSessions: number; embedSessions: number; renders: number } }> {
  const gate = await ownTwinForGrant(params.twinId)
  if (!gate.ok) return { ok: false, error: gate.error }
  const { ctx, voiceId, likenessIds } = gate
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof withdrawMyTwinGrant>>>({ brokerageId: ctx.brokerageId, action: "avatar.twin_grant.withdraw", actor: { type: "user", userId: ctx.actorUserId, agentId: ctx.agentId }, subject: { type: "voice_clone", id: null, ref: params.twinId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED" }, async () => {
    const { revokeClonedVoiceEverywhere, revokeTwinLikenessEverywhere } = await import("@/lib/did/voice-consent")
    const { elevenLabsVoiceDeleter } = await import("@/lib/providers/elevenlabs/client")
    // Z16 (wave 159 Dec 23, lane MD): every open live session of this twin ends NOW, through the face-render adapters' close seam.
    const { providerSessionClosers } = await import("@/lib/live-agent/face-render")
    const closeProviderSession = providerSessionClosers()
    const svc = createServiceClient()
    let withdrawn = 0
    // WHAT THE TEARDOWN DID (lane MD2b, P2-4): each door's live reach (sessions ended, renders cancelled) and every error it hit.
    // Before, both were dropped — a second click re-ran the teardown and was answered "There was no active grant to withdraw."
    const reaches: Array<{ liveSessionsEnded: string[]; embedSessionsEnded: string[]; rendersCancelled: string[] }> = []
    const teardownErrors: string[] = []
    const allErrors: string[] = []
    // Requests to a person this withdrawal recorded (a task each), counted across both doors (lane MD2c, P1-2).
    let handedToAPerson = 0
    if (voiceId) {
      const r = await revokeClonedVoiceEverywhere(svc, { brokerageId: ctx.brokerageId, voiceId, revokedByUserId: ctx.userId, deleteProviderVoice: elevenLabsVoiceDeleter(), closeProviderSession })
      if (!r.ok) return { ok: false, error: r.error }
      withdrawn += r.reach.consentRowsWithdrawn
      allErrors.push(...r.reach.errors)
      handedToAPerson += r.reach.humanTaskIds.length
      if (r.reach.liveReach) { reaches.push(r.reach.liveReach); teardownErrors.push(...r.reach.liveReach.errors) }
      // Already withdrawn, and the rows to retry the teardown from could not be read: the retry did not run — said so below.
      else if (r.reach.consentRowsWithdrawn === 0) teardownErrors.push(...r.reach.errors)
    }
    // "Revoke disables all paths at once" (DG-02): every face is tried, and ONE face whose grant could not be withdrawn makes the
    // whole answer a refusal that says what WAS withdrawn — never "withdrawn" while a face still holds a live grant.
    const faceFailures: string[] = []
    for (const likenessId of likenessIds) {
      const r = await revokeTwinLikenessEverywhere(svc, { brokerageId: ctx.brokerageId, likenessId, revokedByUserId: ctx.userId, deleteProviderVoice: elevenLabsVoiceDeleter(), closeProviderSession })
      if (r.ok) {
        withdrawn += r.withdrawn
        allErrors.push(...r.errors)
        handedToAPerson += r.humanTaskIds.length
        if (r.liveReach) { reaches.push(r.liveReach); teardownErrors.push(...r.liveReach.errors) }
      } else faceFailures.push(r.error)
    }
    const uniq = (xs: string[]) => new Set(xs).size
    const ended = {
      liveSessions: uniq(reaches.flatMap((x) => x.liveSessionsEnded)), embedSessions: uniq(reaches.flatMap((x) => x.embedSessionsEnded)),
      renders: uniq(reaches.flatMap((x) => x.rendersCancelled)),
    }
    const endedSaid = `${ended.liveSessions + ended.embedSessions} open session(s) ended and ${ended.renders} queued render(s) cancelled`
    const firstError = [...new Set(teardownErrors)][0]?.slice(0, 200)
    // ── EVERY ERROR THE WITHDRAWAL RETURNED IS IN THE ANSWER (lane MD2c, P1-2) ──────────────────────────────────────────────
    // Two kinds. The TEARDOWN (open sessions, queued renders) is re-run by a second press (the doors' retry path), so only it is
    // ever answered "press Withdraw again". Everything else — a request to a person that could not be recorded (the provider
    // deletion of the voice and face exists ONLY as such a request), the narration-cache purge, the reach stamp — is never done by
    // a second press (the retry path purges, deletes and asks nobody again), so it is said as not done, with who must do it.
    // "Withdrawn everywhere" is said only when the withdrawal returned no error at all.
    const teardownSet = new Set(teardownErrors)
    const stuck = [...new Set(allErrors)].filter((e) => !teardownSet.has(e))
    // Counted before de-duplication: two refused task inserts answer the same words and are still two requests nobody holds.
    const unrecorded = allErrors.filter((e) => !teardownSet.has(e) && isUnrecordedRequestToAPerson(e)).length
    const listed = (xs: string[]) => `${xs.slice(0, 3).map((e) => e.slice(0, 160)).join("; ")}${xs.length > 3 ? `; and ${xs.length - 3} more` : ""}`
    const whoFinishes = firstError && unrecorded > 0
      ? "Press Withdraw again to try that part again; the task asking a person to finish it could not be written either."
      : firstError && handedToAPerson > 0 ? "A task was written for a person to finish it; you can also press Withdraw again to try that part again."
      : "Press Withdraw again to try that part again."
    // WHO finishes what a second press cannot: the person a written task asks, or — when no such request could be recorded —
    // support, who hold the provider accounts (the voice and face are deleted there by hand: lib/did/voice-consent.ts).
    const atProvider = voiceId && likenessIds.length ? "voice and face at the provider (ElevenLabs, D-ID / Simli)" : voiceId ? "voice at the provider (ElevenLabs)" : "face at the provider (D-ID / Simli)"
    const whoElse = unrecorded === 0 && handedToAPerson > 0 ? " A task was written for a person to finish it."
      : `${unrecorded === 0 ? "" : handedToAPerson === 0
        ? ` None of the requests asking a person to finish this could be recorded, so nobody has been asked to delete this twin's ${atProvider}.`
        : ` ${unrecorded} of ${handedToAPerson + unrecorded} requests asking a person to finish this could not be recorded — deleting this twin's ${atProvider} may be among them.`} Contact support and give them this message: they hold the provider accounts and can finish it.`
    const notDone = stuck.length === 0 ? "" : ` Not done, and pressing Withdraw again will not do it: ${listed(stuck)}.${whoElse}`
    if (faceFailures.length > 0) {
      revalidatePath("/dashboard/settings/twin-studio")
      return { ok: false, withdrawn, error: `${withdrawn > 0 ? `${withdrawn} grant(s) were withdrawn, but ` : ""}the grant for ${faceFailures.length === 1 ? "this twin's face" : `${faceFailures.length} of this twin's faces`} could not be withdrawn right now (${faceFailures[0]}). Try again — until it succeeds that face's grant still stands.${notDone}` }
    }
    // ALREADY WITHDRAWN, TEARDOWN RE-RUN (the retry path of revokeClonedVoiceEverywhere / revokeTwinLikenessEverywhere): said as
    // what it did — never "no active grant", which reads as if nothing was ever granted or nothing still used it.
    if (withdrawn === 0 && (reaches.length > 0 || firstError || stuck.length > 0)) {
      revalidatePath("/dashboard/settings/twin-studio")
      if (reaches.length === 0 && firstError) return { ok: false, withdrawn: 0, error: `This twin's grant was already withdrawn, so nothing new may use it — but what may still be using it could not be looked up to end it (${firstError}). Press Withdraw again in a moment to try that part again.${notDone}` }
      if (firstError || stuck.length > 0) return { ok: false, withdrawn: 0, ended, error: `This twin's grant was already withdrawn, so nothing new may use it. Ending what still used it was tried again — ${endedSaid}${firstError ? ` — but part of it was refused (${firstError}). ${whoFinishes}` : "."}${notDone}` }
      return { ok: true, withdrawn: 0, ended, message: `This twin's grant was already withdrawn. Ending what still used it was tried again: ${endedSaid}.` }
    }
    // Wave 159 round Y review (B1, owner item OI-Y8-1): a twin with a face but NO recorded voice consent and no grant row was
    // set up before the ledger — there is nothing recorded for this door to withdraw, and saying "no active grant" would let
    // the person believe the face is gone. OWNER RULING 28 (2026-12-23, "Require consent for both"): that face animates only
    // while its owner's ON-CAMERA consent stands, so withdrawing THAT consent (withdrawMyOnCameraConsent, on the same page)
    // switches it off — said, with support for removing it outright.
    if (withdrawn === 0 && !voiceId && likenessIds.length > 0) {
      return { ok: false, error: "This twin's face was set up before grants were recorded, so there is no recorded grant here to withdraw. Its face is used only while your on-camera consent stands: withdraw your on-camera consent on this page to switch it off, or contact support to have the face removed." }
    }
    if (withdrawn === 0) return { ok: false, error: "There was no active grant to withdraw." }
    revalidatePath("/dashboard/settings/twin-studio")
    // The grant IS withdrawn (every gate refuses it from now) — but a teardown that was partly refused is said, not hidden.
    if (firstError || stuck.length > 0) return { ok: false, withdrawn, ended, error: `Your twin grant was withdrawn, so nothing new may use it — ${endedSaid}${firstError ? `, but ending the rest was refused (${firstError}). ${whoFinishes}` : "."}${notDone}` }
    return { ok: true, withdrawn, ended, message: `Your twin grant is withdrawn everywhere — ${endedSaid}.${handedToAPerson > 0 ? ` Deleting it at the provider is with a person: ${handedToAPerson} task(s) were written for it.` : ""}` }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}

/**
 * WITHDRAW MY ON-CAMERA CONSENT (wave 159 Dec 23, lane MD2c — owner ruling 2026-12-23: "an agent can withdraw their own
 * photo-presenter on-camera consent"). The consent the agent recorded on camera (agent_did_consents, the passcode read aloud) is
 * what lets a PHOTO or VIDEO of them drive a talking avatar (lib/did/avatar-consent-gate.ts). Withdrawing it:
 *   · WHO — only the likeness owner: the agent whose agents.user_id is the session's person, in the session tenant, acting as
 *     themselves (never impersonated, never on someone's behalf). No broker override: a likeness is its owner's.
 *   · WHAT — the verified row is stamped revoked_at / revoked_by_user_id (the vocabulary of agent_voice_consents, CLAUDE.md §6),
 *     a compare-and-set on revoked_at being null, counted. Kept, never deleted: it is the evidence of what was agreed and when.
 *   · WHERE IT STOPS — every reader asks lib/did/consent.ts readOnCameraConsent, so the render door, the D-ID submit, the Simli
 *     face and Twin Studio's readiness read it as no consent at once — and (lane MD2d, P1-2) so does the ONE face judgment
 *     (lib/did/speech-route.ts resolveLikenessOwnership) for every D-ID avatar recorded for the agent: each was minted from the
 *     agent's own photo or video under this consent, so a withdrawal stops it as a twin withdrawal stops a twin, whatever its
 *     grant says. Then the same teardown the twin withdrawal runs, through the same two survivors: the open live sessions showing
 *     ANY face of the agent (its D-ID avatars and Simli faces) end (lib/did/live-session-metering.ts tearDownLikenessSessions),
 *     and every queued or failed render is cancelled (lib/remotion/registry.ts cancelQueuedRendersForLikeness) that names one of
 *     those faces, or the photo its clip recorded (P2-d — on the agent's own renders only, P2-1), or is the agent's and shows an
 *     avatar naming no face at all (a legacy clip — P1-3, `everyFaceOfOwners`, whatever the agent's presenter is now).
 *   · RETRYABLE — a second press on a consent already withdrawn re-runs the teardown only.
 * Until supabase/migrations/m1597-photo-presenter-consent-can-be-withdrawn.sql is applied the columns do not exist: the read is
 * refused and this door says "not available yet", changing nothing (fail closed). (m1597 is applied live, ledger 20261223180125.)
 */
export async function withdrawMyOnCameraConsent(): Promise<{ ok: boolean; error?: string; message?: string; withdrawn?: number; ended?: { liveSessions: number; embedSessions: number; renders: number } }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.agentId || !ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  if (ctx.actorUserId !== ctx.userId) return { ok: false, error: "Only the person whose face it is can withdraw their on-camera consent — it can't be done on their behalf." }
  const svc = createServiceClient()
  const { data: me, error: meErr } = await svc.from("agents").select("id, user_id").eq("id", ctx.agentId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (meErr) return { ok: false, error: "Your agent record could not be read right now — nothing was changed." }
  if (!me || (me as { user_id: string | null }).user_id !== ctx.userId) return { ok: false, error: "Only the person whose face it is can withdraw their on-camera consent." }
  const agentId = ctx.agentId, brokerageId = ctx.brokerageId, userId = ctx.userId
  // THE COLUMNS ABSENT (42703 / PGRST204 — isMissingWithdrawalColumn): m1597 is applied live (ledger 20261223180125), so this runs
  // only on a database that lacks revoked_at / revoked_by_user_id. It is not "not available yet" (the door is built and the live
  // database has the columns): the withdrawal could not be RECORDED there, nothing changed, and a retry will not help — so it
  // says exactly that and names support (lane MD2d, the test:ui-capability-surface C1 / C1b finding). Fail-closed, kept.
  const NOT_YET = "Your withdrawal could not be recorded — the place it is kept is missing here — so nothing was changed and your on-camera consent still stands. Contact support and they will withdraw it for you."
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof withdrawMyOnCameraConsent>>>({ brokerageId, action: "avatar.on_camera_consent.withdraw", actor: { type: "user", userId: ctx.actorUserId, agentId }, subject: { type: "agent_did_consent", id: null, ref: agentId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED" }, async () => {
    const { readOnCameraConsent, isMissingWithdrawalColumn } = await import("@/lib/did/consent")
    const before = await readOnCameraConsent(svc, agentId)
    if (before.state === "unreadable") return { ok: false, error: before.columnMissing ? NOT_YET : "Your on-camera consent could not be read right now, so nothing was changed. Try again in a moment." }
    if (before.state === "missing") return { ok: false, error: "There is no on-camera consent on file to withdraw." }
    let withdrawn = 0
    if (before.state === "verified") {
      const now = new Date().toISOString()
      const { data: stamped, error: stampErr } = await svc.from("agent_did_consents")
        .update({ revoked_at: now, revoked_by_user_id: userId, updated_at: now })
        .eq("id", before.consent.id).eq("agent_id", agentId).eq("status", "verified").is("revoked_at", null)
        .select("id")
      if (stampErr) return { ok: false, error: isMissingWithdrawalColumn(stampErr) ? NOT_YET : `Your on-camera consent could not be withdrawn right now (${String(stampErr.message).slice(0, 160)}), so it still stands. Try again in a moment.` }
      // Zero rows: another press withdrew it in between — it IS withdrawn, and the teardown below runs either way.
      withdrawn = ((stamped ?? []) as unknown[]).length
    }
    // THE TEARDOWN — what used the agent's photos, read in this tenant; a refused read is an error, never "nothing used it".
    const errors: string[] = []
    const [assets, profiles] = await Promise.all([
      svc.from("agent_avatar_assets").select("id, source_url, did_avatar_id, simli_face_id").eq("agent_id", agentId).eq("brokerage_id", brokerageId),
      svc.from("agent_voice_profiles").select("did_photo_url, did_video_url, did_avatar_id").eq("agent_id", agentId),
    ])
    if (assets.error) errors.push(`your twins could not be read to find what used your photos: ${assets.error.message}`)
    if (profiles.error) errors.push(`your profile photo could not be read to find what used it: ${profiles.error.message}`)
    const twins = (assets.data ?? []) as Array<{ source_url: string | null; did_avatar_id: string | null; simli_face_id: string | null }>
    const profileRows = (profiles.data ?? []) as Array<{ did_photo_url: string | null; did_video_url: string | null; did_avatar_id: string | null }>
    const photos = [...twins.map((t) => t.source_url), ...profileRows.flatMap((p) => [p.did_photo_url, p.did_video_url])]
      .filter((u): u is string => typeof u === "string" && u.trim().length > 0)
    // EVERY FACE MADE FROM THEM (lane MD2d, P1-2 — owner ruling 24, "exactly as a twin withdrawal does"): the Simli faces made from
    // the photos AND the D-ID avatars minted from them (app/api/did/create-avatar mints only under this consent). Each is refused
    // from now at the ONE face judgment (lib/did/speech-route.ts resolveLikenessOwnership reads this consent for an agent's avatar),
    // and here their open sessions end and their queued renders are cancelled.
    const faces = [...new Set([...twins.flatMap((t) => [t.did_avatar_id, t.simli_face_id]), ...profileRows.map((p) => p.did_avatar_id)]
      .filter((f): f is string => typeof f === "string" && f.trim().length > 0))]
    const reason = "the agent withdrew their on-camera consent"
    let liveSessions = 0, embedSessions = 0, renders = 0
    try {
      if (faces.length) {
        const { tearDownLikenessSessions } = await import("@/lib/did/live-session-metering")
        const { providerSessionClosers } = await import("@/lib/live-agent/face-render")
        const t = await tearDownLikenessSessions(svc as never, { brokerageId, likenessIds: faces, revokedByUserId: userId, reason: { code: "likeness_withdrawn", detail: reason }, closeProviderSession: providerSessionClosers() })
        liveSessions = t.liveSessionsEnded.length; embedSessions = t.embedSessionsEnded.length; errors.push(...t.errors)
      }
      // The renders: by face (whoever queued it), by recorded photo (the owner's own), and every render of the owner that shows an
      // avatar and names no face at all (lane MD2d, P1-3 — a legacy clip, whatever the agent's presenter is now, voice named or not).
      const { cancelQueuedRendersForLikeness } = await import("@/lib/remotion/registry")
      const c = await cancelQueuedRendersForLikeness(svc, { brokerageId, ownerUserIds: [userId], likenessIds: faces, photoSources: photos, everyFaceOfOwners: true, revokedByUserId: userId, reason })
      renders = c.cancelled.length; errors.push(...c.errors)
    } catch (e) {
      errors.push(`the open sessions and queued renders could not be reached: ${String((e as Error)?.message ?? e).slice(0, 200)}`)
    }
    revalidatePath("/dashboard/settings/twin-studio")
    const ended = { liveSessions, embedSessions, renders }
    const endedSaid = `${liveSessions + embedSessions} open session(s) ended and ${renders} queued render(s) cancelled`
    const stillYours = "Your consent recording stays on file as the record of what you agreed. To use your face again, record a new consent in Twin Studio."
    const head = withdrawn > 0 || before.state === "verified" ? "Your on-camera consent is withdrawn, so neither your photos and videos nor the avatars made from them can be used in a video or a live session" : "Your on-camera consent was already withdrawn. Ending what still used it was tried again"
    // EVERY error is said (lane MD2c, P1-2's rule). All of them are the teardown, which a second press re-runs.
    if (errors.length) {
      const listed = `${[...new Set(errors)].slice(0, 3).map((e) => e.slice(0, 160)).join("; ")}${new Set(errors).size > 3 ? `; and ${new Set(errors).size - 3} more` : ""}`
      return { ok: false, withdrawn, ended, error: `${head} — ${endedSaid}, but part of ending what used it was refused (${listed}). Press Withdraw again to try that part again. Every render is still refused at its door.` }
    }
    return { ok: true, withdrawn, ended, message: `${head} — ${endedSaid}. ${stillYours}` }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}

/**
 * STAFF RECORD EVIDENCE — THEY NEVER CONSENT FOR THE PERSON (DG-02). A tenant staff seat (TENANT_ADMIN_USER_TYPES — compliance,
 * admin, broker; a team lead for their own teams' agents) records what it witnessed — a signed release, an in-person recording —
 * against an agent's twin it oversees. The row is written with NO consenter, so nothing it says lets the twin speak or appear:
 * the agent confirms the grant themselves (confirmMyTwinGrant). Tenant from the session; a support session is refused.
 */
export async function recordTwinGrantEvidenceForAgent(params: GrantChoice & { twinId: string; evidenceNote: string }): Promise<{ ok: boolean; error?: string; evidenceSha256?: string }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok) return { ok: false, error: "Unauthorized" }
  if (ctx.isImpersonating || ctx.actorUserId !== ctx.userId) return { ok: false, error: "Twin evidence is recorded by staff in their own session, not while acting as someone else." }
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  if (!TENANT_ADMIN_USER_TYPES.has(String(ctx.userType ?? ""))) return { ok: false, error: "Only brokerage staff (a compliance officer or an admin seat) record evidence for an agent's twin." }
  const svc = createServiceClient()
  const { data: twin, error } = await svc.from("agent_avatar_assets").select("id, agent_id, voice_id, did_avatar_id, simli_face_id")
    .eq("id", String(params.twinId ?? "").trim()).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "That twin could not be read right now — nothing was recorded." }
  if (!twin) return { ok: false, error: "Twin not found" }
  const row = twin as { agent_id: string; voice_id?: string | null; did_avatar_id?: string | null; simli_face_id?: string | null }
  const scope = await twinApprovalScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
  if (!scope.ok) return { ok: false, error: scope.error }
  const { agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  if (!agentWorkInListScope(scope.scope, { agentId: row.agent_id })) return { ok: false, error: "That twin belongs to an agent outside the teams or offices you oversee." }
  const { data: agent, error: agentErr } = await svc.from("agents").select("id, user_id").eq("id", row.agent_id).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (agentErr || !(agent as { user_id?: string | null } | null)?.user_id) return { ok: false, error: "The twin's agent could not be confirmed — nothing was recorded." }
  const grantorUserId = String((agent as { user_id: string }).user_id)
  if (grantorUserId === ctx.userId) return { ok: false, error: "This is your own twin — confirm its grant yourself in Twin Studio." }
  const { liveAgentSpeaksThroughOurKey } = await import("@/lib/did/speech-route")
  const voiceId = liveAgentSpeaksThroughOurKey(row.voice_id) ? String(row.voice_id).trim() : null
  const likenessIds = [row.did_avatar_id, row.simli_face_id].filter((x): x is string => typeof x === "string" && x.trim().length > 0)
  const device = await requestDevice()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof recordTwinGrantEvidenceForAgent>>>({ brokerageId: ctx.brokerageId, action: "avatar.twin_grant.evidence", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null }, subject: { type: "voice_clone", id: null, ref: params.twinId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED" }, async () => {
    const { recordTwinGrantEvidence } = await import("@/lib/did/voice-consent")
    const r = await recordTwinGrantEvidence(svc, {
      brokerageId: ctx.brokerageId, agentId: row.agent_id, voiceId, grantorUserId, recordedByUserId: ctx.userId,
      evidenceNote: String(params.evidenceNote ?? ""), allowedUses: (params.uses ?? []) as import("@/lib/did/contract").ClonedVoiceUse[],
      expiresAt: params.expiresAt ?? null,
      twinGrant: {
        grantVersion: params.grantVersion, channels: (params.channels ?? []) as import("@/lib/did/contract").TwinChannel[], domains: params.domains ?? [],
        recipientClasses: (params.recipientClasses ?? []) as import("@/lib/did/contract").TwinRecipientClass[],
        scriptClasses: (params.scriptClasses ?? []) as import("@/lib/did/contract").TwinScriptClass[], likenessIds, device,
      },
    })
    if (!r.ok) return { ok: false, error: r.error }
    return { ok: true, evidenceSha256: r.evidenceSha256 }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}

export async function finalizeTwin(params: {
  twinId: string
  personality?: string
  /** Authored opening line. Empty string clears it — that is a real choice. */
  greeting?: string
  greetingSentiment?: string
  setAsDefault?: boolean
}): Promise<{ ok: boolean; error?: string }> {
  const ctx = await requireStaffWriteContextForTenant()
  if (!ctx.ok || !ctx.agentId) return { ok: false, error: "Unauthorized" }
  const sessionAgent = ctx.agentId
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof finalizeTwin>>>({ brokerageId: ctx.brokerageId, action: "avatar.twin.finalize", actor: { type: "user", userId: ctx.actorUserId, agentId: ctx.agentId }, subject: { type: "agent_avatar_asset", id: params.twinId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const supabase = createServiceClient()

  const { data: twin } = await supabase
    .from("agent_avatar_assets")
    .select("agent_id, status, approval_status, voice_id")
    .eq("id", params.twinId)
    .maybeSingle()
  if (!twin || twin.agent_id !== ctx.agentId) return { ok: false, error: "Twin not found" }

  const details: Record<string, unknown> = {}
  if (params.personality !== undefined) details.personality = params.personality
  // The greeting is REFUSED rather than truncated when it is too long, and the
  // sentiment is refused rather than defaulted when it is not in the vocabulary
  // — D-ID silently falls back on an unknown sentiment, so accepting one here
  // would store a preference that never reaches the avatar.
  if (params.greeting !== undefined) {
    const g = params.greeting.trim()
    if (g.length > 300) return { ok: false, error: "Keep the greeting under 300 characters — it is spoken aloud." }
    details.greeting = g || null
  }
  if (params.greetingSentiment !== undefined) {
    const v = params.greetingSentiment.trim()
    if (v && !isDidSentiment(v)) return { ok: false, error: "That tone isn't one D-ID supports." }
    details.greeting_sentiment = v || null
  }
  if (Object.keys(details).length > 0) {
    details.updated_at = new Date().toISOString()
    const { error: detailsErr } = await supabase.from("agent_avatar_assets").update(details).eq("id", params.twinId)
    if (detailsErr) return { ok: false, error: `Could not save the twin details: ${detailsErr.message}` }
  }

  // setDefault is only honored when the twin is ready + approved — same gate
  // as setDefaultTwin().
  if (params.setAsDefault && twin.status === "ready" && twin.approval_status === "approved") {
    const { error: clearOthersErr } = await supabase
      .from("agent_avatar_assets")
      .update({ is_default: false })
      .eq("agent_id", ctx.agentId)
      .neq("id", params.twinId)
    if (clearOthersErr) return { ok: false, error: `Could not clear the other default twins: ${clearOthersErr.message}` }

    const { error: makeDefaultErr } = await supabase
      .from("agent_avatar_assets")
      .update({ is_default: true })
      .eq("id", params.twinId)
    if (makeDefaultErr) return { ok: false, error: `Could not set the default twin: ${makeDefaultErr.message}` }

    if (twin.voice_id) {
      await syncAgentVoiceId({ agentId: sessionAgent, brokerageId: ctx.brokerageId ?? "", elevenlabsVoiceId: twin.voice_id })
    }
  }

  revalidatePath("/dashboard/settings/twin-studio")
  return { ok: true }
  }).then((r) => ("success" in r ? { ok: false as const, error: r.error ?? "Not recorded" } : r))
}
