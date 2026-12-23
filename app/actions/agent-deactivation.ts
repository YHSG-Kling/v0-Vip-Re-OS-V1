'use server'

// app/actions/agent-deactivation.ts
// ─────────────────────────────────────────────────────────────────────────────
// Admin user-management actions for deactivating an agent and consciously handling
// their book (the brokerage's contacts and leads to a successor; the agent's own sourced
// contacts and sphere partners HELD for them — owner, 2026-12-22, "Agent keeps them"). Gated
// to brokerage admins/brokers — a regular agent can never reassign another agent's book.

import { createServiceClient } from '@/lib/supabase/service'
import { getAgentContext } from '@/lib/identity/get-agent-context'
import { TENANT_ADMIN_USER_TYPES } from '@/lib/auth/resolve-user-role'
import { resolveAgentWorkListScope, agentWorkInListScope } from '@/lib/auth/agent-work-oversight'
import {
  planAgentDeactivation,
  executeAgentDeactivation,
  type AgentBookDisposition,
  type DeactivationPlan,
  type DeactivationResult,
  type RevokeAgentLikeness,
} from '@/lib/agents/agent-deactivation'
import {
  reassignAgentBooks,
  revertBookTransfer,
  listBookTransfers,
  type BookTransferScope,
  type BookTransferRow,
  type ReassignAgentBooksResult,
  type RevertBookTransferResult,
} from '@/lib/agents/agent-books'

// WAVE 159 (159A4, handed over by 159M). The gate was a hand-copied list — broker, broker_owner, broker_admin, admin and
// `superadmin` (a user_type no live row has; platform staff live in platform_role, CLAUDE.md §4) — and it was a ROLE, not a
// REACH: an office broker of a multi-office tenant deactivated, and moved the whole book of, ANY agent of ANY office. The seats
// now DERIVE from the roster by named subtraction (the team lead and the compliance officer never ran a deactivation here), and
// every agent a call names — the departing agent, the successor, a transfer's two agents — must sit inside the seat's ONE list
// scope (lib/auth/agent-work-oversight.ts) with write authority: the owner tenant-wide, an office broker their own offices.
const DEACTIVATION_SEATS: ReadonlySet<string> = new Set(
  [...TENANT_ADMIN_USER_TYPES].filter((t) => t !== 'team_lead' && t !== 'compliance_officer'),
)

async function requireAdmin() {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId || !ctx.userId) return { ok: false as const, reason: 'Unauthorized' }
  if (!DEACTIVATION_SEATS.has(ctx.userType)) return { ok: false as const, reason: 'Forbidden — admin only' }
  const listed = await resolveAgentWorkListScope(createServiceClient(), { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
  if (!listed.ok) return { ok: false as const, reason: listed.error }
  if (!listed.scope.canWrite) return { ok: false as const, reason: 'Forbidden — admin only' }
  const scope = listed.scope
  /** Every named agent must be one this seat oversees — fail closed on a blank id. */
  const reaches = (...agentIds: Array<string | null | undefined>) =>
    agentIds.every((id) => !!id && agentWorkInListScope(scope, { brokerageId: ctx.brokerageId, agentId: String(id) }))
  return { ok: true as const, brokerageId: ctx.brokerageId, actorUserId: ctx.userId, scope, reaches }
}
const OUT_OF_REACH = 'That agent is outside the offices or teams you oversee — nothing was changed.'

/**
 * WAVE 159 (159M): the provider deletion calls a departing agent's likeness needs — the platform ElevenLabs account's
 * voice deletion and the platform Simli account's face deletion — bound into the likeness-revocation door below, which
 * is what the kernel is handed (it must not import these server-only adapters, or the door's vendor path, itself). A missing key yields no deleter / a "nothing was sent" answer, and the kernel then writes a
 * human task rather than claiming a deletion. Not exported: a 'use server' export is a public endpoint.
 */
async function likenessDeletionSeams() {
  const [{ elevenLabsVoiceDeleter }, { deleteSimliFace }, { providerSessionClosers }] = await Promise.all([
    import('@/lib/providers/elevenlabs/client'),
    import('@/lib/providers/simli/faces'),
    // Z16 (wave 159 Dec 23, lane MD): the departed agent's open live sessions end through the face-render adapters' close seam.
    import('@/lib/live-agent/face-render'),
  ])
  return { deleteProviderVoice: elevenLabsVoiceDeleter(), deleteSimliFace, closeProviderSession: providerSessionClosers() }
}

/**
 * WAVE 159 (159V): THE LIKENESS-REVOCATION CAPABILITY the kernel asks for (lib/agents/agent-deactivation.ts
 * RevokeAgentLikeness; law 3: the agent module names the capability, never the vendor). Bound HERE, where the vendor
 * adapters are already composed: the ONE agent-wide door (lib/did/voice-consent.ts revokeAgentLikenessEverywhere) with
 * the deleters above. Not exported: a 'use server' export is a public endpoint.
 */
async function likenessRevocation(): Promise<RevokeAgentLikeness> {
  const [{ revokeAgentLikenessEverywhere }, seams] = await Promise.all([import('@/lib/did/voice-consent'), likenessDeletionSeams()])
  return (svc, a) => revokeAgentLikenessEverywhere(svc, { ...a, ...seams })
}

/** Resolve an agent's user_id (source_agent_id may be stored as either id). */
async function resolveAgentUserId(svc: ReturnType<typeof createServiceClient>, brokerageId: string, agentId: string) {
  const { data } = await svc.from('agents').select('user_id').eq('id', agentId).eq('brokerage_id', brokerageId).maybeSingle()
  return (data as { user_id: string | null } | null)?.user_id ?? null
}

/** READ-ONLY preview the admin UI renders before confirming a deactivation. */
export async function previewAgentDeactivation(
  agentId: string,
): Promise<{ ok: true; plan: DeactivationPlan } | { ok: false; reason: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, reason: auth.reason }
  if (!auth.reaches(agentId)) return { ok: false, reason: OUT_OF_REACH }
  const svc = createServiceClient()
  const userId = await resolveAgentUserId(svc, auth.brokerageId, agentId)
  const plan = await planAgentDeactivation(svc, { brokerageId: auth.brokerageId, agentId, userId })
  return { ok: true, plan }
}

/** Execute the deactivation: reassign the brokerage's contacts + leads + in-flight deals to the successor; HOLD the agent's own
 *  custody (their sourced contacts and sphere partners) for them — owner, 2026-12-22, "Agent keeps them"; deactivate.
 *  `agentBookDisposition` is retired by that ruling: still accepted from older clients, never read. */
export async function deactivateAgent(input: {
  agentId: string
  successorAgentId: string | null
  agentBookDisposition?: AgentBookDisposition
}): Promise<{ ok: true; result: DeactivationResult } | { ok: false; reason: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, reason: auth.reason }
  // The departing agent AND the successor the book moves to (when one is named) — before the offer, a read or a write.
  if (!auth.reaches(input?.agentId) || (input?.successorAgentId != null && !auth.reaches(input.successorAgentId))) return { ok: false, reason: OUT_OF_REACH }
  const svc = createServiceClient()
  const userId = await resolveAgentUserId(svc, auth.brokerageId, input.agentId)
  // WAVE 157 (lane 157E, ruling 2 — "deliberate removal of an included team/agent"): removing a seat the brokerage paid for is
  // the brokerage ending that sponsorship, so the departing agent is OFFERED their own plan first (nothing charged). Issued BEFORE
  // the removal and FAIL CLOSED: a removal can never skip the offer. A tenant whose paid-through date is unknown, or a seat that is
  // not a sponsored producer, issues nothing and is not blocked.
  if (userId) {
    try {
      const { issueSponsorConversionOffers } = await import('@/lib/kernel/sponsor-conversion')
      const offer = await issueSponsorConversionOffers(svc, { payerBrokerageId: auth.brokerageId, trigger: 'sponsorship_removed', scope: { kind: 'agent', userId }, actorUserId: auth.actorUserId })
      if (!offer.ok && offer.code !== 'paid_through_unknown' && offer.code !== 'payer_unreadable') {
        return { ok: false, reason: `The departing agent's own-plan offer could not be issued (${offer.code}) — nothing was removed. Try again shortly.` }
      }
    } catch (err) {
      return { ok: false, reason: `The departing agent's own-plan offer could not be issued (${(err as Error)?.message ?? 'error'}) — nothing was removed.` }
    }
  }
  const result = await executeAgentDeactivation(svc, {
    brokerageId: auth.brokerageId,
    agentId: input.agentId,
    userId,
    successorAgentId: input.successorAgentId,
    actorUserId: auth.actorUserId,
    revokeLikeness: await likenessRevocation(),
  })
  if (!result.ok) return { ok: false, reason: result.reason ?? 'deactivation failed' }
  return { ok: true, result }
}

// ─── BOOKS REASSIGNMENT (wave 81A, owner: "make sure the tenant can assign
//     temporarily or permanently another agents books in case an agent leaves
//     or temporarily leaves.") — same admin gate, tenant from the session, the
//     kernel does the counted writes (lib/agents/agent-books.ts). ───────────

/** Reassign an agent's whole book: temporary (auto-reverts on the daily sweep)
 *  or permanent (the deactivation survivor with disposition "reassign"). */
export async function reassignAgentBooksAction(input: {
  fromAgentId: string
  toAgentId: string
  scope: BookTransferScope
  until?: string | null
  reason?: string | null
  /** permanent only: keep the agent active (role change / restructure) — wave 82E. */
  keepActive?: boolean
}): Promise<{ ok: true; result: ReassignAgentBooksResult } | { ok: false; reason: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, reason: auth.reason }
  if (!auth.reaches(input?.fromAgentId, input?.toAgentId)) return { ok: false, reason: OUT_OF_REACH }
  const result = await reassignAgentBooks(createServiceClient(), {
    brokerageId: auth.brokerageId,
    fromAgentId: String(input?.fromAgentId ?? ''),
    toAgentId: String(input?.toAgentId ?? ''),
    scope: input?.scope,
    until: input?.until ?? null,
    reason: input?.reason ? String(input.reason).slice(0, 500) : null,
    actorUserId: auth.actorUserId,
    keepActive: input?.keepActive === true,
    // Only the permanent path that deactivates reaches executeAgentDeactivation, which is where these are used.
    revokeLikeness: input?.scope === 'permanent' && input?.keepActive !== true ? await likenessRevocation() : undefined,
  })
  if (!result.ok) return { ok: false, reason: result.error ?? 'books reassignment refused' }
  return { ok: true, result }
}

/** The tenant's transfers (active temporary first) for the revert door. */
export async function listBookTransfersAction(): Promise<{ ok: true; transfers: BookTransferRow[] } | { ok: false; reason: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, reason: auth.reason }
  const res = await listBookTransfers(createServiceClient(), auth.brokerageId)
  if (!res.ok) return { ok: false, reason: res.error ?? 'transfers could not be read' }
  // An office broker sees the transfers whose two agents both sit in the offices they oversee; the owner sees every one.
  return { ok: true, transfers: res.transfers.filter((t) => auth.reaches(t.fromAgentId, t.toAgentId)) }
}

/** Revert an open temporary transfer early (the sweep would revert it at its end date). */
export async function revertBookTransferAction(transferId: string): Promise<{ ok: true; result: RevertBookTransferResult } | { ok: false; reason: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, reason: auth.reason }
  const svc = createServiceClient()
  // The transfer's two agents must both be this seat's (read pinned to the session tenant; a refused read refuses).
  const { data: tr, error: trErr } = await svc.from('agent_book_transfers').select('from_agent_id, to_agent_id')
    .eq('id', String(transferId ?? '')).eq('brokerage_id', auth.brokerageId).maybeSingle()
  if (trErr) return { ok: false, reason: 'The transfer could not be read — nothing reverted.' }
  const pair = tr as { from_agent_id: string | null; to_agent_id: string | null } | null
  if (pair && !auth.reaches(pair.from_agent_id, pair.to_agent_id)) return { ok: false, reason: OUT_OF_REACH }
  const result = await revertBookTransfer(svc, {
    brokerageId: auth.brokerageId, transferId: String(transferId ?? ''), actorUserId: auth.actorUserId,
  })
  if (!result.ok) return { ok: false, reason: result.error ?? 'revert refused' }
  return { ok: true, result }
}
