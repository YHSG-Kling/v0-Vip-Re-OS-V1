"use server"

// app/actions/meeting-kit-actions.ts — THE DOORS OF THE AGENT'S PRE-LISTING MEETING KIT (wave 157, lane 157M.2).
//
// Every export here is a public HTTP endpoint (CLAUDE.md §4) and async. The tenant, the person and their seat come from the
// SESSION (resolveWriteContext for writes — it refuses a read-only support grant — and getAgentContext for the read), never from
// the body; the body names only the appointment prep (workflow_runs.id) or a file. Who may prepare / approve for which agent is
// decided by 157D's authorizeArtifactActor (kind `meeting_kit`: the agent, the existing marketing approval rule, or lane 157B's
// grant) BEFORE any private read. Gate first, then the service client. The only outbound act is recording the approved
// booklet's in-person handover at the meeting (recordLeaveBehindHandoverAction).

import { getAgentContext } from "@/lib/identity/get-agent-context"

type Fail = { success: false; error: string }
const UUID = /^[0-9a-f-]{36}$/i

async function writer(): Promise<{ ok: true; userId: string; brokerageId: string; userType: string | null } | Fail> {
  const { resolveWriteContext } = await import("@/lib/platform/acting-context")
  const wc = await resolveWriteContext()
  if (!wc.ok || !wc.brokerageId || !wc.userId) return { success: false, error: wc.ok ? "Your workspace couldn't be confirmed. Sign in again." : wc.error }
  return { ok: true, userId: wc.userId, brokerageId: wc.brokerageId, userType: wc.userType ?? null }
}
async function service() {
  const { createServiceClient } = await import("@/lib/supabase/service")
  return createServiceClient() as any
}

export interface MeetingKitPieceView {
  piece: string; label: string; status: string; reason: string; documentId: string | null; version: number | null; sha256: string | null
  printReady: boolean | null; pageCount: number | null; openHref: string | null; approved: boolean; preparedByOther: boolean; missingFields: string[]
  /** "agent" | "manager" (prepared autonomously at the checkpoint) | "delegate" (office staff under a grant) */
  preparedKind: "agent" | "manager" | "delegate" | null
}

/** The appointment desk's print view: what is ready, what is missing and why, the checkpoint — read from the stored files. */
export async function getMeetingKitAction(runId: string): Promise<{ success: boolean; error?: string; address?: string; contactName?: string | null; checkpoint?: { at: string; localDate: string } | null; checkpointPassed?: boolean; zone?: string; zoneSource?: string; complete?: boolean; pieces?: MeetingKitPieceView[]; printPack?: { documentId: string; openHref: string | null; pageCount: number; printReady: boolean; note: string } | null; printPackNote?: string; meetingReel?: { state: string; openHref: string | null; reason: string | null } }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.userId || !ctx.brokerageId) return { success: false, error: "Sign in to open the meeting kit." }
  if (!UUID.test(String(runId ?? ""))) return { success: false, error: "Choose an appointment first." }
  const svc = await service()
  const { readMeetingKit, PRINT_PACK_NOTE } = await import("@/lib/listing-presentation/meeting-kit")
  const r = await readMeetingKit({ brokerageId: ctx.brokerageId, actorUserId: ctx.userId, actorUserType: ctx.userType ?? null, runId }, { client: svc })
  if (!r.ok) return { success: false, error: r.error }
  const { documentOpenHref } = await import("@/lib/storage/signed-doc-url")
  const { readArtifactVersions } = await import("@/lib/documents/artifact-producer")
  const pack = await readArtifactVersions(svc, ctx.brokerageId, "meeting_print_pack", r.readiness.presentationId)
  const newestPack = pack.ok ? pack.rows.find((x) => !x.record.superseded_by) ?? null : null
  return {
    success: true, address: r.facts.address, contactName: r.facts.contactName, checkpoint: r.readiness.checkpoint, checkpointPassed: r.readiness.checkpointPassed,
    zone: r.readiness.zone, zoneSource: r.readiness.zoneSource, complete: r.readiness.complete,
    pieces: r.readiness.pieces.map((p) => ({
      piece: p.piece, label: p.label, status: p.status, reason: p.reason, documentId: p.documentId, version: p.version, sha256: p.sha256, printReady: p.printReady, pageCount: p.pageCount,
      openHref: documentOpenHref(p.openRef), approved: p.status === "approved", preparedByOther: !!p.preparedBy && p.preparedBy !== r.facts.principalUserId, missingFields: p.missingFields,
      preparedKind: !p.preparedBy ? null : p.preparedBy === r.facts.principalUserId ? "agent" : p.preparedBy.startsWith("manager:") ? "manager" : "delegate",
    })),
    printPack: newestPack ? { documentId: newestPack.id, openHref: documentOpenHref(String(newestPack.row.blob_url ?? "")), pageCount: newestPack.record.page_count, printReady: newestPack.record.print_ready, note: PRINT_PACK_NOTE } : null, printPackNote: PRINT_PACK_NOTE,
    // The agent's meeting reel (read tenant-pinned inside readMeetingKit, behind the same gate). A link only when it is ready.
    meetingReel: { state: r.meetingReel.state, openHref: r.meetingReel.state === "ready" ? documentOpenHref(r.meetingReel.url) : null, reason: r.meetingReel.reason },
  }
}

/** Assemble (or refresh) the kit from what the appointment's run stored. A piece that cannot be laid out honestly says why. */
export async function assembleMeetingKitAction(input: { runId: string; includeApprovedPricing?: boolean; printPack?: boolean }): Promise<{ success: boolean; error?: string; pieces?: Array<{ piece: string; ok: boolean; state: string; reason: string | null; reused: boolean }> }> {
  const w = await writer()
  if (!("ok" in w)) return w
  if (!UUID.test(String(input?.runId ?? ""))) return { success: false, error: "Choose an appointment first." }
  const { assembleMeetingKit } = await import("@/lib/listing-presentation/meeting-kit")
  const r = await assembleMeetingKit({ brokerageId: w.brokerageId, actorUserId: w.userId, actorUserType: w.userType, runId: input.runId, booklet: { includeApprovedPricing: input.includeApprovedPricing === true }, printPack: input.printPack === true }, { client: await service() })
  if (!r.ok) return { success: false, error: r.error }
  return { success: true, pieces: r.pieces.map((p) => ({ piece: p.piece, ok: p.ok, state: p.state, reason: p.reason, reused: p.reused })) }
}

/** The agent handed the APPROVED leave-behind to the seller at the meeting — recorded as a delivery (receipt = the appointment). */
export async function recordLeaveBehindHandoverAction(input: { runId: string; documentId: string }): Promise<{ success: boolean; error?: string; held?: boolean; alreadyRecorded?: boolean }> {
  const w = await writer()
  if (!("ok" in w)) return w
  if (!UUID.test(String(input?.runId ?? "")) || !UUID.test(String(input?.documentId ?? ""))) return { success: false, error: "Choose the appointment and the booklet first." }
  const { recordLeaveBehindHandover } = await import("@/lib/listing-presentation/meeting-kit")
  const r = await recordLeaveBehindHandover({ brokerageId: w.brokerageId, actorUserId: w.userId, actorUserType: w.userType, runId: input.runId, documentId: input.documentId }, { client: await service() })
  return r.ok ? { success: true, alreadyRecorded: r.reused } : { success: false, error: r.error, held: r.held }
}

/** Approve the kit file you previewed (bound to its checksum). A file prepared on the agent's behalf is approved by the agent. */
export async function approveMeetingKitPieceAction(input: { documentId: string; sha256: string }): Promise<{ success: boolean; error?: string; held?: boolean; state?: string }> {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const w = await writer()
  if (!("ok" in w)) return w
  if (!UUID.test(String(input?.documentId ?? ""))) return { success: false, error: "Choose a file first." }
  const { approveMeetingKitPiece } = await import("@/lib/listing-presentation/meeting-kit")
  const r = await approveMeetingKitPiece({ brokerageId: w.brokerageId, documentId: input.documentId, approverUserId: w.userId, approverUserType: w.userType, expectSha256: String(input.sha256 ?? "") }, { client: await service() })
  return r.ok ? { success: true, state: r.state } : { success: false, error: r.error, held: r.held }
}
