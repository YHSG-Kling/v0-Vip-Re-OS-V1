// lib/referrals/agent-referral.ts
//
// AGENT-TO-AGENT REFERRALS — an agent whose client is moving out of their area refers them to another
// agent in the SAME (multi-location or nationwide) brokerage, and earns a referral fee when that deal
// closes. Runs on the existing referrals table (additive columns, no parallel system) and books the fee
// on the canonical commission_distributions rail (distribution_type 'referral') via the referral-closer.
// The agent directory (grouped by location) feeds the map so an agent can find the right person to refer.

import { createServiceClient } from "@/lib/supabase/service"
import { referralFeeCents, agreedReferralPct } from "@/lib/commission/referral-payout"

type Svc = ReturnType<typeof createServiceClient>

/**
 * PURE: the referral fee owed to the referring agent = the deal commission × the agreed fee %, in dollars.
 * TOMBSTONE (wave 143, lane 143C): the arithmetic moved onto its survivor, lib/commission/referral-payout.ts:57
 * referralFeeCents (the rule the waterfall's step 03b applies); this keeps the dollar-in / dollar-out contract and the
 * [0,100] clamp the display callers rely on, and the old referral-closer booking that used it is gone.
 */
export function computeReferralFee(dealCommission: number | null, feePct: number | null): number {
  const gross = Math.max(0, Number(dealCommission ?? 0))
  const pct = Math.min(100, Math.max(0, Number(feePct ?? 0)))
  return referralFeeCents(Math.round(gross * 100), pct) / 100
}

export interface AgentDirectoryEntry {
  agentId: string
  name: string
  city: string | null
  state: string | null
  locationId: string | null
  locationName: string | null
}

export interface OutboundReferral {
  id: string
  contactName: string | null
  receivingAgentName: string | null
  status: string
  feePct: number | null
  /** The fee actually booked to this agent for the deal the referral closed on (live referral distributions; voided rows excluded). */
  earnedFee: number | null
  /** What the agreed percent would pay on the referral's own recorded value (open referrals only; null when no figure is recorded - never fabricated). */
  expectedFee: number | null
}

/**
 * The same-brokerage agents an agent can refer to, with their location (for the map / directory).
 * Excludes the requesting agent. Ordered by state then city so the map/directory groups naturally.
 */
export async function listReferralAgents(svc: Svc, params: { brokerageId: string; excludeAgentId?: string }): Promise<AgentDirectoryEntry[]> {
  // City/state live on the agent's LOCATION (agents has no city/state), so the map groups by office.
  const { data: agents } = await svc.from("agents")
    .select("id, location_id, user_id, users(first_name, last_name), locations:location_id(name, city, state)")
    .eq("brokerage_id", params.brokerageId).eq("is_active", true).not("user_id", "is", null).limit(2000)
  const out: AgentDirectoryEntry[] = []
  for (const a of (agents ?? []) as any[]) {
    if (params.excludeAgentId && a.id === params.excludeAgentId) continue
    const u = Array.isArray(a.users) ? a.users[0] : a.users
    const loc = Array.isArray(a.locations) ? a.locations[0] : a.locations
    out.push({
      agentId: a.id,
      name: [u?.first_name, u?.last_name].filter(Boolean).join(" ").trim() || "An agent",
      city: loc?.city ?? null, state: loc?.state ?? null, locationId: a.location_id ?? null, locationName: loc?.name ?? null,
    })
  }
  return out.sort((x, y) => (x.state ?? "").localeCompare(y.state ?? "") || (x.city ?? "").localeCompare(y.city ?? "") || x.name.localeCompare(y.name))
}

export interface CreateAgentReferralInput {
  brokerageId: string
  referringAgentId: string
  receivingAgentId: string
  contactId: string
  /** The agreed referral fee % — negotiated between the agents, never assumed by the platform. */
  feePct: number
  notes?: string
  /** users.id of the session that entered it — recorded on the action ledger, never the credit. */
  enteredByUserId?: string | null
}

/** Create an agent-to-agent referral. The fee % is whatever the two agents agree — the platform never
 *  assumes one. The fee is booked when the deal closes. */
export async function createAgentReferral(svc: Svc, input: CreateAgentReferralInput): Promise<{ ok: boolean; referralId?: string; error?: string }> {
  if (input.referringAgentId === input.receivingAgentId) return { ok: false, error: "An agent can't refer to themselves." }
  // ONE rule for "an agreed fee percent" (wave 143, lane 143C): the same predicate the waterfall's step 03b pays on -
  // a referral created here can never be one the engine would skip for having no valid percent.
  const feePct = agreedReferralPct(input.feePct)
  if (feePct === null) return { ok: false, error: "Enter the agreed referral fee (1-100%)." }
  // WAVE 159 DEC 23 (lane ID, owner directive §5 "one referral workflow"). TOMBSTONE — what stood here read for an open hand-off
  // (error unread) and inserted the referrals row directly, with the contact id and the receiving agent id from the request body
  // unchecked against the tenant. The survivor is THE ONE referral workflow, lib/referrals/referral-record.ts recordReferral →
  // runReferralIntake's agent-to-agent hand-off branch: the contact and the receiving agent are read in THIS tenant (fail closed),
  // one OPEN hand-off per (client, referring agent) is still the rule (existingReferralFor), the row is written by the one insert
  // (insertReferralRecord: referring_agent_id + referral_fee_pct), on the action ledger, and REFERRAL_RECEIVED is emitted once.
  const { recordReferral } = await import("@/lib/referrals/referral-record")
  const recorded = await recordReferral(svc as never, {
    brokerageId: input.brokerageId,
    channel: "staff_referral",
    enteredByUserId: input.enteredByUserId ?? null,
    referrer: {},
    referringAgentId: input.referringAgentId,
    referralFeePct: feePct,
    referredContactId: input.contactId,
    referred: {},
    requestedAgentId: input.receivingAgentId, // the agent who now works the client
    referralSource: "agent_referral",
    // referrals.status CHECK: received/contacted/qualified/assigned/under_contract/closed/lost —
    // a fresh referral starts 'received' (the closer treats anything not closed/lost as open).
    status: "received",
    notes: input.notes ?? null,
  })
  for (const w of recorded.warnings) console.warn(`[createAgentReferral] ${w}`)
  if (!recorded.ok || !recorded.referralId) return { ok: false, error: recorded.reason ?? "The referral could not be recorded." }
  // The same open hand-off already existed (or this exact one replayed): that row, nothing new — no second edge, no second look.
  if (recorded.duplicate || recorded.replay) return { ok: true, referralId: recorded.referralId }
  const referralId = recorded.referralId

  // RELATIONSHIP GRAPH (wave 102, lane 102B): the hand-off IS a referred_by fact (contact → the
  // referring agent). The graph's `agent` entity is a USERS id (agents.id and users.id are disjoint,
  // §3), so the agents row is crossed once; a missing user is logged, never invented.
  try {
    const { data: refAgent, error: refAgentErr } = await svc.from("agents").select("user_id").eq("id", input.referringAgentId).maybeSingle()
    if (refAgentErr) console.error(`[createAgentReferral] referring agent read refused — no referred_by edge: ${refAgentErr.message}`)
    else if (refAgent?.user_id) {
      const { upsertRelationship } = await import("@/lib/kernel/relationship-graph")
      const edge = await upsertRelationship(svc, {
        brokerageId: input.brokerageId,
        from: { type: "contact", id: input.contactId },
        to: { type: "agent", id: refAgent.user_id as string },
        type: "referred_by",
        evidence: { source: "referrals", confidence: 0.9, observed_at: new Date().toISOString() },
      })
      if (!edge.ok && !edge.degraded) console.error(`[createAgentReferral] referred_by edge not written: ${edge.error}`)
    }
  } catch (e) {
    console.error("[createAgentReferral] relationship edge derivation failed (non-blocking)", e)
  }

  // ── THE FEE SECOND-LOOK (round 41, referral_fee_economics — deliberative): the
  // agreed fee is real money booked on the canonical commission rail at close, so
  // the Sphere raises the terms INTO Finance's domain for the governed argument —
  // the relationship value the fee protects vs the margin the receiving side's
  // commission can carry (the transaction_vendor_selection second-look idiom).
  // Best-effort + deduped per referral over the bus ledger; the referral itself is
  // never blocked by the bus.
  try {
    const { raiseReferralDeduped } = await import("@/lib/managers/cross-referral")
    await raiseReferralDeduped({
      brokerageId: input.brokerageId,
      fromManager: "sphere_of_influence",
      toManager: "finance_manager",
      collabDomain: "referral_fee_economics",
      entityType: "referral",
      entityId: referralId,
      ask: `An agent-to-agent referral was created with a ${feePct}% agreed fee. Argue the terms: the relationship value the fee protects (the referring agent's ledger) vs the margin the receiving side's commission can carry at close.`,
      payload: { referral_fee_pct: feePct },
      dedupe: { agent_referral_id: referralId },
    }, svc)
  } catch (err) {
    console.error("[createAgentReferral] deliberative referral failed (non-blocking):", err)
  }

  return { ok: true, referralId }
}
