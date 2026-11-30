/**
 * Buyer Broker Agreement (BBA) gate — NAR August 2024 settlement.
 *
 * Per NAR's Real Estate Buyer Agency Agreement requirement, a SIGNED BBA
 * must exist before the buyer is shown property or before an offer is
 * drafted on their behalf.
 *
 * This module is the single canonical gate. Callers:
 *   - app/actions/showings.ts:requestShowing
 *   - lib/kernel/self-book.ts (self-booked showings), lib/ai-isa/convert-buyer-lead-on-intent.ts (the AI-ISA converter)
 *   - app/actions/buyer-offers.ts:createOffer (the offer WRITER, wave 144 lane 144Z — the file this header used to name,
 *     app/actions/buyer-offer/create-offer.ts, never existed)
 *   - app/api/agent-assistant/tool-call/route.ts (voice-staged offer drafts: flags requires_bba_first)
 *
 * Fails CLOSED on errors — better to block a legitimate showing than to
 * expose the brokerage to a $5K–$50K NAR violation.
 */

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"

export interface BBAGateResult {
  /** false = caller MUST NOT proceed with the showing/offer */
  allowed:        boolean
  reason?:        string
  agreementId?:   string
  agreementType?: "exclusive" | "non_exclusive" | "showing_only" | "open"
  expiresAt?:     string | null
  /** When false, a NAR violation would occur if caller proceeds */
  narCompliant:   boolean
}

/**
 * Check whether a buyer has an ACTIVE BBA with the given agent.
 *
 * Returns allowed=true only when:
 *   - row exists in buyer_broker_agreements with status='active'
 *   - signed_at is not null
 *   - expiration_date is null OR in the future
 *   - matches the agent_id (or agent_id is null in showing_only/open scope)
 *
 * Buyer can have BBAs with multiple agents simultaneously, but each
 * (buyer, agent) pair is unique-active by index.
 */
export async function requireActiveBBA(params: {
  buyerContactId:   string
  agentId:          string
  /** When provided, also ensures the BBA was issued by this brokerage. */
  brokerageId?:     string
  /** When true, allow showing_only or open agreement types. */
  showingOnly?:     boolean
}): Promise<BBAGateResult> {
  if (!params.buyerContactId || !params.agentId) {
    return { allowed: false, reason: "buyer or agent id missing", narCompliant: false }
  }

  try {
    const svc = createServiceClient()
    let q = svc
      .from("buyer_broker_agreements")
      .select("id, agreement_type, expiration_date, signed_at, status, brokerage_id")
      .eq("buyer_contact_id", params.buyerContactId)
      .eq("agent_id", params.agentId)
      .eq("status", "active")
      .not("signed_at", "is", null)

    if (params.brokerageId) q = q.eq("brokerage_id", params.brokerageId)

    const { data, error } = await q.maybeSingle()
    if (error) {
      console.error("[bba-gate] read failed:", error)
      return { allowed: false, reason: "BBA verification failed (read error)", narCompliant: false }
    }
    if (!data) {
      return {
        allowed:      false,
        reason:       "No active buyer broker agreement signed with this agent. NAR 2024 settlement requires a signed BBA before showings or offers.",
        narCompliant: false,
      }
    }

    // Expiration check (date comparison, not timestamp — BBAs expire end-of-day)
    if (data.expiration_date) {
      const today = new Date().toISOString().slice(0, 10)
      if (data.expiration_date < today) {
        return {
          allowed:      false,
          reason:       `BBA expired on ${data.expiration_date} — needs renewal before further showings/offers.`,
          narCompliant: false,
          agreementId:  data.id as string,
          expiresAt:    data.expiration_date,
        }
      }
    }

    return {
      allowed:       true,
      agreementId:   data.id as string,
      agreementType: data.agreement_type as BBAGateResult["agreementType"],
      expiresAt:     data.expiration_date,
      narCompliant:  true,
    }
  } catch (err: any) {
    console.error("[bba-gate] exception:", err)
    return { allowed: false, reason: "BBA verification failed", narCompliant: false }
  }
}

// TOMBSTONE (orphan tranche 3): getActiveBBASummary deleted — a non-blocking
// read variant no surface called. The live survivors split its job more
// completely: requireActiveBBA above is the blocking gate (wired from
// showings, self-book, voice tools and the AI-ISA converter), and
// app/actions/buyer-broker-agreements.ts:getBBAForBuyerAction is the UI read
// (wired from app/components/contact/buyer-broker-agreement-panel.tsx),
// returning the FULL agreement history — active state included — where this
// summary returned a single trimmed row.

// ═══ WHO MAY CANCEL A BUYER'S AGREEMENT (wave 157, lane 157R.1 — owner ruling D10, 2026-11-30) ═══════════════════════════
// "One agent cannot cancel another agent's buyer agreement; legally authorized agent/parties/oversight only."
// The agreement is the client's contract with the BROKERAGE, carried by ONE agent (buyer_broker_agreements.agent_id). So:
//   · the agreement's own agent (the caller's agents.id — crossed from users via agents.user_id, CLAUDE.md §3);
//   · the brokerage's oversight — the operational tenant roster MINUS team_lead and compliance_officer (named subtraction,
//     never a retyped list: compliance reviews, it does not void the client's contract; a team lead is answered by the fact);
//   · the lead of the team the agreement's agent is on (teams.team_lead_id — lib/teams/team-scope.ts leadsAgentsTeam, the fact,
//     never a seat label: a team is a mini brokerage, its own board only).
// Everyone else is refused — another agent, another team's lead, any seat of another tenant (the row is read tenant-pinned, so
// another tenant's agreement is simply "not found"). The PARTIES (the buyer) have no self-service cancel door in the product; a
// buyer's withdrawal reaches the agreement through its agent or the brokerage. Fails CLOSED on any refused read.

type CancelFacts = { sameTenantRowFound: boolean; isAgreementAgent: boolean; userType: string | null; leadsAgreementAgentsTeam: boolean }
type CancelDecision = { ok: true; basis: "agreement_agent" | "brokerage_oversight" | "team_lead_of_agent" } | { ok: false; error: string }

/** PURE. The decision from the facts. */
export function buyerAgreementCancelDecision(f: CancelFacts, oversight: ReadonlySet<string>): CancelDecision {
  if (!f.sameTenantRowFound) return { ok: false, error: "Agreement not found" }
  if (f.isAgreementAgent) return { ok: true, basis: "agreement_agent" }
  if (oversight.has(String(f.userType ?? "").toLowerCase())) return { ok: true, basis: "brokerage_oversight" }
  if (f.leadsAgreementAgentsTeam) return { ok: true, basis: "team_lead_of_agent" }
  return { ok: false, error: "This buyer's agreement belongs to another agent. Only that agent, their team lead or the brokerage can cancel it." }
}

/** Read the facts for the SESSION's caller on one agreement (tenant-pinned, every error read) and decide. */
export async function decideBuyerAgreementCancelAuthority(
  svc: ReturnType<typeof createServiceClient>,
  p: { agreementId: string; brokerageId: string; userId: string; userType: string | null; agentId: string | null },
): Promise<CancelDecision> {
  if (!p.agreementId || !p.brokerageId || !p.userId) return { ok: false, error: "Agreement not found" }
  const { data: row, error } = await svc.from("buyer_broker_agreements").select("id, agent_id").eq("id", p.agreementId).eq("brokerage_id", p.brokerageId).maybeSingle()
  if (error) return { ok: false, error: `Could not confirm who holds this agreement: ${error.message}` }
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  const oversight: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead" && t !== "compliance_officer"))
  const agreementAgent = ((row ?? null) as { agent_id?: string | null } | null)?.agent_id ?? null
  const isAgreementAgent = !!row && !!p.agentId && !!agreementAgent && agreementAgent === p.agentId
  let leads = false
  if (row && !isAgreementAgent && !oversight.has(String(p.userType ?? "").toLowerCase()) && agreementAgent) {
    const { leadsAgentsTeam } = await import("@/lib/teams/team-scope")
    const l = await leadsAgentsTeam(svc, p.userId, agreementAgent)
    if (!l.ok) return { ok: false, error: `Could not confirm your team: ${l.error}` }
    leads = l.leads
  }
  return buyerAgreementCancelDecision({ sameTenantRowFound: !!row, isAgreementAgent, userType: p.userType, leadsAgreementAgentsTeam: leads }, oversight)
}

// ═══ THE BUYER (A PARTY) ASKS TO CANCEL — A REQUEST, NOT A ONE-CLICK VOID (wave 157, 157R.1 — D10 round 2) ═══════════════
// "Only the legally authorized agent, THE PARTIES and authorized oversight may" cancel. The buyer is a party, so the buyer can
// START it from their portal. A signed agreement ends by its own terms, so the buyer's click records a REQUEST — who asked
// (the portal user and the contacts.id they were proven to be), when, and their stated reason — on the contact's timeline
// (activities: follow_up, pending, entity buyer_broker_agreement) and notifies the agreement's agent and the brokerage's
// oversight. The agreement's status does NOT change here; it changes through the existing termination flow (cancelBBAAction,
// by the agent or oversight), which then closes this request. Until then the buyer's portal shows the request as pending.
// Tenant and person come from the PORTAL SESSION (requireContactAccess, isContactSelf) — never from the body.

const BBA_CANCEL_REQUEST_KIND = "bba_cancellation_request"
type Svc = ReturnType<typeof createServiceClient>

/** The open (pending) cancellation request for one agreement, or null. A refused read is an error, never "none". */
export async function readOpenBuyerAgreementCancelRequest(svc: Svc, p: { brokerageId: string; contactId: string; agreementId: string }): Promise<{ ok: true; request: { id: string; requestedAt: string; reason: string } | null } | { ok: false; error: string }> {
  const { data, error } = await svc.from("activities").select("id, created_at, description, metadata, status")
    .eq("brokerage_id", p.brokerageId).eq("contact_id", p.contactId).eq("entity_type", "buyer_broker_agreement").eq("entity_id", p.agreementId)
    .eq("activity_type", "follow_up").eq("status", "pending").limit(20)
  if (error) return { ok: false, error: `Your request could not be read: ${error.message}` }
  const row = ((data ?? []) as Array<{ id: string; created_at: string; description: string | null; metadata: Record<string, unknown> | null }>).find((r) => r.metadata?.kind === BBA_CANCEL_REQUEST_KIND)
  return { ok: true, request: row ? { id: row.id, requestedAt: row.created_at, reason: row.description ?? "" } : null }
}

/** Record a buyer's cancellation REQUEST on their OWN agreement and notify its agent + oversight. Idempotent per agreement. */
export async function recordBuyerAgreementCancelRequest(svc: Svc, p: { brokerageId: string; contactId: string; requesterUserId: string; agreementId: string; reason: string; now?: Date }): Promise<{ ok: true; requestId: string; existing: boolean; notified: number } | { ok: false; error: string }> {
  const reason = String(p.reason ?? "").trim()
  if (reason.length < 5) return { ok: false, error: "Tell your agent briefly why you want to cancel (at least 5 characters)." }
  // THEIR OWN agreement only: pinned to the session's tenant AND to the contacts.id (buyer_broker_agreements.buyer_contact_id holds contacts.id, the PK — not contacts.contact_id).
  const { data: agr, error: agrErr } = await svc.from("buyer_broker_agreements").select("id, agent_id, status")
    .eq("id", p.agreementId).eq("brokerage_id", p.brokerageId).eq("buyer_contact_id", p.contactId).maybeSingle()
  if (agrErr) return { ok: false, error: "Your agreement could not be read right now — nothing was sent. Try again in a moment." }
  if (!agr) return { ok: false, error: "Agreement not found" }
  const status = String((agr as { status?: string | null }).status ?? "")
  if (!["draft", "pending_signature", "active"].includes(status)) return { ok: false, error: `This agreement is already ${status || "closed"}.` }
  const open = await readOpenBuyerAgreementCancelRequest(svc, p)
  if (!open.ok) return open
  if (open.request) return { ok: true, requestId: open.request.id, existing: true, notified: 0 }
  const nowIso = (p.now ?? new Date()).toISOString()
  const agentId = (agr as { agent_id?: string | null }).agent_id ?? null
  const { data: ins, error: insErr } = await svc.from("activities").insert({
    brokerage_id: p.brokerageId, contact_id: p.contactId, agent_id: agentId, activity_type: "follow_up", status: "pending", priority: "high",
    title: "Buyer asked to cancel their buyer agreement", description: reason.slice(0, 2000),
    entity_type: "buyer_broker_agreement", entity_id: p.agreementId,
    metadata: { kind: BBA_CANCEL_REQUEST_KIND, requested_by_user_id: p.requesterUserId, requested_by_contact_id: p.contactId, requested_at: nowIso, agreement_status_at_request: status },
  }).select("id")
  if (insErr || !(ins ?? []).length) return { ok: false, error: "Your request could not be recorded — nothing was sent. Try again in a moment." }
  const requestId = ((ins ?? []) as Array<{ id: string }>)[0].id
  // Who hears it: the agreement's agent (agents.user_id — agents.id and users.id are disjoint) and the brokerage's oversight.
  const recipients = new Set<string>()
  if (agentId) {
    const { data: ag, error: agErr } = await svc.from("agents").select("user_id").eq("id", agentId).eq("brokerage_id", p.brokerageId).maybeSingle()
    if (agErr) console.error(`[bba-cancel-request] the agent could not be resolved: ${agErr.message}`)
    const uid = (ag as { user_id?: string | null } | null)?.user_id
    if (uid) recipients.add(uid)
  }
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  const oversight = [...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead" && t !== "compliance_officer")
  const { data: admins, error: adminErr } = await svc.from("users").select("id").eq("brokerage_id", p.brokerageId).in("user_type", oversight).limit(25)
  if (adminErr) console.error(`[bba-cancel-request] oversight could not be resolved: ${adminErr.message}`)
  for (const a of (admins ?? []) as Array<{ id: string }>) recipients.add(a.id)
  let notified = 0
  if (recipients.size) {
    const rows = [...recipients].map((user_id) => ({
      user_id, brokerage_id: p.brokerageId, type: "buyer_agreement_cancellation_requested", title: "A buyer asked to cancel their agreement",
      body: `Reason given: ${reason.slice(0, 500)}`, entity_type: "buyer_broker_agreement", entity_id: p.agreementId, contact_id: p.contactId,
      activity_id: requestId, priority: "high", channel: "in_app", is_read: false,
    }))
    const { data: n, error: nErr } = await svc.from("notifications").insert(rows).select("id")
    if (nErr) console.error(`[bba-cancel-request] notifications refused (the request itself stands on the timeline): ${nErr.message}`)
    notified = (n ?? []).length
  }
  return { ok: true, requestId, existing: false, notified }
}

/** The existing termination flow closes the request it answers (cancelBBAAction, after a successful cancel). */
export async function closeBuyerAgreementCancelRequests(svc: Svc, p: { brokerageId: string; agreementId: string; outcome: string }): Promise<number> {
  const { data, error } = await svc.from("activities").update({ status: "completed", outcome: p.outcome, completed_at: new Date().toISOString() })
    .eq("brokerage_id", p.brokerageId).eq("entity_type", "buyer_broker_agreement").eq("entity_id", p.agreementId).eq("activity_type", "follow_up").eq("status", "pending").select("id")
  if (error) { console.error(`[bba-cancel-request] the request could not be closed: ${error.message}`); return 0 }
  return (data ?? []).length
}
