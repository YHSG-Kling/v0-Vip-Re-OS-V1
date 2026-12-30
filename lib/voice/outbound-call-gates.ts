// lib/voice/outbound-call-gates.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE PRE-DIAL GATE STACK FOR OUTBOUND AI CALLS — one ordered list, one runner.
//
// WHY THIS FILE EXISTS (wave 8, the outbound slice). Two functions used to place
// an outbound phone call and they carried DIFFERENT gates:
//
//   · lib/providers/dispatch.ts:dispatchPhone  — autonomy + checkSuppression
//     (contact flags AND contact_suppression_list) + evaluateOutboundCompliance
//     + de-conflict.  ZERO callers.  DELETED in this wave.
//   · lib/voice/twilio-outbound.ts:placeOutboundAiCall — TCPA chokepoint +
//     vendor budget + caller-ID honesty.  LIVE: this is what actually dials.
//
// The live one's TCPA gate (lib/communication/tcpa-gate.ts) reads the contact
// FLAG `contacts.dnc_status` and NEVER reads `contact_suppression_list`. So a
// contact suppressed via the LIST rather than the flag — the exact case
// dispatch.ts's own comment named — was still dialable by the AI outbound lane.
// That is a live TCPA/DNC exposure, not a tidiness problem.
//
// The three gates the orphan had and the survivor lacked are merged in here, in
// dispatch.ts's own order, and `placeOutboundAiCall` now runs THIS stack — so
// there is exactly ONE gate stack for outbound AI voice, not two.
//
// ORDER (deliberate, and asserted by scripts/outbound-call-gates-simulator.ts):
//   1. autonomy      — trust boundary. Cached posture read; refuses before any
//                      consumer data is touched. Opt-in by manager (see below).
//   1b. conversion_finality — a lead that has become a CONTACT is not a dial
//                      target. `leadId` is a first-class key in this stack and
//                      nothing asked whether it had converted. FAILS CLOSED.
//   1c. lead_channel — an UNconverted lead is never dialled (wave 91 owner ruling:
//                      leads get email and direct mail only). PURE, no read.
//   2. suppression   — checkSuppression: contact flags (dnc_status /
//                      call_stop_flag) AND contact_suppression_list,
//                      brokerage-scoped. FAILS CLOSED (an unreadable list
//                      refuses the dial). THIS is the gate that closes the hole.
//   3. tcpa          — enforceTCPACompliance: consent / quiet hours / RND /
//                      phone status, and the compliance-log row plaintiff
//                      discovery reads. FAILS CLOSED. (Unchanged; it was the
//                      survivor's gate and is not weakened — it is now merely
//                      preceded by two cheaper refusals.)
//   4. deconflict    — over-touch suppression (default: 1 call / 7 days per
//                      contact), writes deconflict_suppression_log either way.
//   5. vendor_budget — the only gate about MONEY, so it runs last: budget must
//                      never mask a consumer-protection refusal, and a
//                      compliance refusal must never spend. FAILS OPEN by
//                      design (a broken budget system may not silence a
//                      compliant, consented call).
//
// NOTHING IN THIS MODULE DIALS. It has no connector import and no Twilio URL;
// the dial lives in twilio-outbound.ts AFTER the runner returns null. That is
// why "a gate after the Twilio call" is structurally impossible here rather
// than a convention someone has to remember.
//
// Every dependency is loaded with `await import` inside its gate — the idiom
// twilio-outbound.ts already uses — so importing this module (a proof, a
// simulator) never drags `server-only` or a service-role client into the graph.

import type { ManagerKey } from "@/lib/kernel/manager-registry"

/** Refusal in `PlaceOutboundResult`'s own shape (lib/voice/twilio-outbound.ts). */
export interface OutboundCallRefusal {
  ok: false
  error: string
  blocked?: boolean
  blockReason?: string
}

export interface OutboundCallGateContext {
  /** Tenant the call is scoped and billed to. Required — every gate is brokerage-scoped. */
  brokerageId: string
  /** The number being dialled (E.164). Also the suppression-list phone key. */
  toNumber: string
  contactId: string | null
  /** Unconverted LEAD origin, when there is one — gives the lead the same
   *  over-touch protection a contact gets (evaluateDeconflict counts lead
   *  touches from isa_outreach_log). */
  leadId?: string | null
  initiatedBy?: string | null
  /** TCPA-transactional (recipient-initiated) — relaxes express-written-consent
   *  ONLY. DNC, quiet hours, suppression and over-touch all still apply. */
  transactional?: boolean
  /** Attribution for the de-conflict audit row, and the fallback signal the
   *  autonomy gate infers a manager from (SYSTEM_SOURCE_TO_MANAGER). */
  systemSource?: string
  /** The governed AI manager placing this call. Set ONLY for autonomous
   *  (unattended) manager calls — it ARMS the autonomy gate. Leave unset for a
   *  human-initiated dial: an agent clicking "call" is not an unattended send
   *  and must never be held. Absent manager ⇒ gate is a no-op, by design. */
  managerKey?: ManagerKey | null
  /** A human approved this call (approval queue) — bypasses the autonomy gate. */
  humanApproved?: boolean
  /** Lane AU follow-up: 'conversation' when the AI returns a call the person ASKED for (the callback cron) — the same exemption a
   *  reply inside the person's own thread has at the dispatcher (dispatch.ts autonomyGate). Unset = the AI calls on its own. */
  channelPurpose?: "conversation" | null
  /** Minutes to price the budget pre-flight against. Default 3 (the figure the
   *  Twilio-native lane has always estimated for an AI ISA call). */
  estimatedMinutes?: number
  /** Wave 159 (159E1, bridge-call P0): a LIVE HUMAN is the caller — the agent-initiated whisper bridge, where the agent speaks
   *  to the consumer in their own voice. The consumer is judged by EVERY gate in this stack all the same (suppression, recorded
   *  opt-out, do-not-call, the lead-stage rule, quiet hours in the CONSUMER's zone); the one difference is the TCPA gate's
   *  autodialer / artificial-voice rule (prior express written consent), which a person dialling by hand is not subject to —
   *  and the over-touch counter, which governs AUTOMATED touches and is not a consumer-protection rule for a call a person
   *  chose to make. Unset (the default) = an AI voice; never set it for anything an AI speaks on. */
  liveHumanCall?: boolean
  /** Wave 160 (LP1): so the daily cap does not count a call against itself — its voice_calls row, or its own ledger claim. */
  excludeVoiceCallId?: string | null
  selfClaimed?: boolean
}

export type OutboundCallGateKey =
  | "autonomy"
  | "conversion_finality"
  | "lead_channel"
  | "suppression"
  | "tcpa"
  | "deconflict"
  | "vendor_budget"

export interface OutboundCallGate {
  key: OutboundCallGateKey
  /** True when this gate exists to protect the RECIPIENT (consumer protection).
   *  False for the spend ceiling. Every consumer-protection gate must precede
   *  every spend gate — the property the proof asserts, rather than a literal
   *  index. */
  consumerProtection: boolean
  run: (ctx: OutboundCallGateContext) => Promise<OutboundCallRefusal | null>
}

// ─── 1. AUTONOMY — the autonomous-send trust boundary ─────────────────────────
// ONE GATE (lane AU follow-up, wave 159 Dec 23 — architectural law 2): this was a copy of dispatch.ts:autonomyGate without its
// machine rule, so the AI ISA's own CALL to a client sat outside the standing-grant rule its email, text, portal note and voice
// drop obey. It now asks THE dispatcher's gate (autonomyHoldFor, channel 'ai_call'): only a governed MANAGER acting unattended is
// gated; a human-approved call bypasses; an explicit `autonomous` posture still waits on the accuracy rail; and the AI ISA calling a
// client on its own needs a standing grant that names 'ai_call' — a recorded posture informs and never authorises, and each call the
// grant lets through leaves the release receipt its daily cap counts. A person's own dial names no manager and is never gated.
async function runAutonomyGate(ctx: OutboundCallGateContext): Promise<OutboundCallRefusal | null> {
  const { autonomyHoldFor } = await import("@/lib/providers/dispatch")
  const held = await autonomyHoldFor({
    brokerageId: ctx.brokerageId, managerKey: ctx.managerKey ?? null, humanApproved: ctx.humanApproved,
    systemSource: ctx.systemSource, contactId: ctx.contactId, leadId: ctx.leadId ?? null,
    channelPurpose: ctx.channelPurpose === "conversation" ? "conversation" : "campaign",
  }, "ai_call")
  if (!held) return null
  return {
    ok: false,
    error: held.error ?? "Outbound held by the autonomy gate",
    blocked: true,
    blockReason: "autonomy_held",
  }
}

// ─── 2. CONVERSION FINALITY — a converted lead is not a dial target ───────────
// Owner ruling: once a lead converts, communication ceases on the lead and only
// the CONTACT gets the actions. `leadId` is a first-class dial key here (it is
// passed by the AI-ISA qualification dial and used by the de-conflict counter),
// and nothing in this stack asked whether that lead had already converted.
//
// It REFUSES rather than re-routes, deliberately: this module cannot change the
// number, the contact or the call context — a re-route from here would place a
// call built for a lead against a contact whose consent, quiet hours and
// preferences were never evaluated. The caller re-keys to the contact and dials
// again; the refusal names the contact so it can.
//
// A dial that is ALREADY keyed to the lead's own contact is the legitimate
// contact action and passes. FAILS CLOSED — an unreadable lead refuses.
async function runConversionFinalityGate(ctx: OutboundCallGateContext): Promise<OutboundCallRefusal | null> {
  if (!ctx.leadId) return null
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { assertLeadNotConverted } = await import("@/lib/contact-promotion/conversion-finality")
  const verdict = await assertLeadNotConverted(createServiceClient(), ctx.leadId, {
    brokerageId: ctx.brokerageId,
  })
  if (verdict.allowed) return null
  // The call is already aimed at the contact this lead became — that IS the
  // contact getting the action, so it proceeds.
  if (verdict.contactId && ctx.contactId && ctx.contactId === verdict.contactId) return null
  return {
    ok: false,
    error: `Outbound blocked: ${verdict.reason}`,
    blocked: true,
    blockReason: "lead_converted",
  }
}

// ─── 2b. LEAD CHANNEL — a lead is never dialled (wave 91, lane 91B) ───────────
// Owner, verbatim: "Leads usually are non consenting so no sms or calls allowed only email and
// direct mail." Conversion finality above only refuses a CONVERTED lead; an UNconverted lead
// passed it and then met a TCPA gate that, with no contactId, checks quiet hours alone. The ONE
// predicate (lib/ai-isa/lead-channel-policy.ts::channelRefusalForRecipient) refuses a lead-keyed
// dial here, PURE and before any read — so a refusal costs nothing. A dial already re-keyed to
// the lead's contact carries a contactId and is judged by the contact's own consent (TCPA gate).
async function runLeadChannelGate(ctx: OutboundCallGateContext): Promise<OutboundCallRefusal | null> {
  const { channelRefusalForRecipient } = await import("@/lib/ai-isa/lead-channel-policy")
  const refusal = channelRefusalForRecipient({ contactId: ctx.contactId, leadId: ctx.leadId ?? null }, "voice")
  if (!refusal) return null
  return { ok: false, error: `Outbound blocked: ${refusal}`, blocked: true, blockReason: "lead_stage" }
}

// ─── 3. SUPPRESSION — the list-aware gate the live lane never had ─────────────
// checkSuppression reads BOTH the contact flags (dnc_status / call_stop_flag)
// and contact_suppression_list, brokerage-scoped, and FAILS CLOSED on a refused
// read (supabase-js resolves a refused query, so both reads destructure `error`
// and a read failure returns suppressed=true).
//
// FIXED AT THE SURVIVOR, not ported: dispatchPhone only ran this when it had a
// contactId or leadId, so a number-only dial skipped the suppression list
// entirely. Here the check always runs — `toNumber` is always present and is
// itself a suppression-list key, so a phone suppressed with no contact row
// attached is caught.
async function runSuppressionGate(ctx: OutboundCallGateContext): Promise<OutboundCallRefusal | null> {
  const { checkSuppression } = await import("@/lib/kernel/compliance/check-suppression")
  const ask = {
    brokerageId: ctx.brokerageId,
    contactId: ctx.contactId ?? null,
    email: null,
    phone: ctx.toNumber ?? null,
    channel: "phone" as const,
  }
  const suppression = await checkSuppression(ask)
  if (!suppression.suppressed) return null
  // THE OPEN-DEAL HAND DIAL (owner, 2026-12-30): a person dialling a party to an open transaction is not stopped by that
  // party's own stop request — everything else still refuses (lib/kernel/compliance/active-representation.ts).
  if (ctx.liveHumanCall === true && ctx.contactId) {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { openDealFor, readSpokenStop } = await import("@/lib/kernel/compliance/active-representation")
    const svc = createServiceClient()
    const who = { brokerageId: ctx.brokerageId, contactId: ctx.contactId }
    const stop = await readSpokenStop(svc as never, who)
    if (stop) {
      const open = await openDealFor(svc as never, who)
      if (!open.ok || !open.deal) {
        return { ok: false, blocked: true, blockReason: "suppressed", error: `Outbound blocked: ${stop.name} asked not to be called and ${open.ok ? "has no open transaction with your brokerage" : "their transactions could not be read"}.` }
      }
      if (!(await checkSuppression(ask, { passSpokenStop: true })).suppressed) return null
    }
  }
  return {
    ok: false,
    error: `Outbound blocked: ${suppression.reason}`,
    blocked: true,
    blockReason: "suppressed",
  }
}

// ─── 3. TCPA — the survivor's own chokepoint, unchanged ───────────────────────
// Consent / quiet hours / RND staleness / phone status, and the
// outbound_message_compliance_log row that exists for plaintiff discovery and
// state RE commission audits. Fails closed.
async function runTcpaGate(ctx: OutboundCallGateContext): Promise<OutboundCallRefusal | null> {
  const { enforceTCPACompliance } = await import("@/lib/communication/tcpa-gate")
  const gate = await enforceTCPACompliance({
    channel: "call",
    phone: ctx.toNumber,
    contactId: ctx.contactId,
    leadId: ctx.leadId ?? null,
    brokerageId: ctx.brokerageId,
    initiatedBy: ctx.initiatedBy ?? null,
    excludeVoiceCallId: ctx.excludeVoiceCallId ?? null,
    selfClaimed: ctx.selfClaimed === true,
    // ISA IS A SYSTEM AI ISA (wave 101C): the TCPA log names the ISA's system user for an
    // unattended ISA dial, the agent on whose line it rode as on_behalf_of.
    systemSource: ctx.systemSource ?? null,
    humanApproved: ctx.humanApproved === true,
    transactional: ctx.transactional ?? false,
    // WAVE 158 (158J): this stack dials the AI ISA — its voice is an AI (or the agent's cloned) voice, an "artificial voice"
    // under FCC 24-17. The TCPA gate refuses when the contact's governing voice consent names only a person's call.
    // Wave 159 (159E1): only a caller that says a live human speaks (the agent's whisper bridge) is judged as a person's call —
    // do-not-call, recorded opt-out, revocation and quiet hours still apply to it in full (lib/communication/tcpa-gate.ts).
    ...(ctx.liveHumanCall === true ? { liveHumanCall: true } : { artificialVoice: true }),
  })
  if (gate.allowed) return null
  return {
    ok: false,
    error: gate.message ?? "TCPA gate blocked the call",
    blocked: true,
    blockReason: gate.blockReason,
  }
}

// ─── 4. DE-CONFLICT — over-touch suppression ──────────────────────────────────
// The De-Conflict Engine counts this contact's (or lead's) recent PHONE touches
// across every ledger the platform owns and defers one call too many. Default
// policy: 1 call / 7 days. Writes one deconflict_suppression_log row either way,
// which is what the broker cockpit reads.
async function runDeconflictGate(ctx: OutboundCallGateContext): Promise<OutboundCallRefusal | null> {
  if (!ctx.contactId && !ctx.leadId && !ctx.toNumber) return null
  // Wave 159 (159E1): a live human's own call is not an automated touch — the over-touch policy paces what the platform sends,
  // and re-judging the bridge at answer time would otherwise count the call's own first leg against itself.
  if (ctx.liveHumanCall === true) return null
  const { evaluateDeconflict } = await import("@/lib/kernel/deconflict")
  const { DECONFLICT_GATE_KEY } = await import("@/lib/campaign-sequences/deferral-policy")
  const decision = await evaluateDeconflict({
    brokerageId: ctx.brokerageId,
    channel: "phone",
    contactId: ctx.contactId ?? null,
    leadId: ctx.leadId ?? null,
    recipientPhone: ctx.toNumber ?? null,
    systemSource: ctx.systemSource ?? "twilio_outbound",
  })
  if (decision.allowed) return null
  return {
    ok: false,
    error: `Outbound deferred: ${decision.reason}`,
    blocked: true,
    blockReason: DECONFLICT_GATE_KEY,
  }
}

// ─── 5. VENDOR BUDGET — the survivor's spend ceiling, unchanged ───────────────
// Over-ceiling tenants pause outbound voice. FAILS OPEN on its own breakage:
// a budget system that cannot answer must never silence a compliant call, and
// only an AFFIRMATIVE over-ceiling verdict blocks. Last in the stack because it
// is the only gate about money.
async function runVendorBudgetGate(ctx: OutboundCallGateContext): Promise<OutboundCallRefusal | null> {
  try {
    const { checkVendorBudget } = await import("@/lib/vendor-governance/budget-gate")
    const { estimatePlatformVendorCost } = await import("@/lib/vendor-governance/meter-vendor")
    const budget = await checkVendorBudget({
      brokerageId: ctx.brokerageId,
      addCost: estimatePlatformVendorCost("twilio_voice", ctx.estimatedMinutes ?? 3),
    })
    if (!budget.allowed) {
      return {
        ok: false,
        error: "Vendor budget exceeded — outbound voice paused",
        blocked: true,
        blockReason: "vendor_budget_exceeded",
      }
    }
  } catch { /* budget read failure never blocks a compliant call */ }
  return null
}

/**
 * THE stack. Order is the contract — see the header. Exported as data so a proof
 * can assert the ordering property (every consumer-protection gate before the
 * spend gate) against the real list rather than against the spelling of a
 * function body.
 */
export const OUTBOUND_CALL_GATES: readonly OutboundCallGate[] = [
  { key: "autonomy",            consumerProtection: true,  run: runAutonomyGate },
  { key: "conversion_finality", consumerProtection: true,  run: runConversionFinalityGate },
  { key: "lead_channel",        consumerProtection: true,  run: runLeadChannelGate },
  { key: "suppression",        consumerProtection: true,  run: runSuppressionGate },
  { key: "tcpa",                consumerProtection: true,  run: runTcpaGate },
  { key: "deconflict",          consumerProtection: true,  run: runDeconflictGate },
  { key: "vendor_budget",       consumerProtection: false, run: runVendorBudgetGate },
]

/** The declared order, for readiness surfaces and proofs. READER (lane 81E,
 *  2026-09-24): lib/voice/isa-readiness.ts carries it as
 *  IsaCallingReadiness.dialGates, and /dashboard/voice/isa renders it beside
 *  the readiness answer — so the surface shows the order the executor runs
 *  rather than a hand-typed copy. scripts/outbound-call-gates-simulator.ts,
 *  conversion-finality-simulator.ts and voice-lane-simulator.ts assert the
 *  ordering property (consumer-protection gates before spend) on it. */
export const OUTBOUND_CALL_GATE_ORDER: readonly OutboundCallGateKey[] =
  OUTBOUND_CALL_GATES.map((g) => g.key)

/**
 * Run every pre-dial gate in order and return the FIRST refusal, or null when
 * the call may proceed. Short-circuits: a refusal means no later gate runs, so
 * a compliance refusal never reaches the spend ceiling and never dials.
 *
 * `gates` is a test seam (the proof injects synthetic gates to prove the
 * short-circuit); production callers pass one argument.
 */
export async function runOutboundCallGates(
  ctx: OutboundCallGateContext,
  gates: readonly OutboundCallGate[] = OUTBOUND_CALL_GATES,
): Promise<OutboundCallRefusal | null> {
  for (const gate of gates) {
    const refusal = await gate.run(ctx)
    if (refusal) return refusal
  }
  return null
}
