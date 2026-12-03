// lib/voice/twilio-outbound.ts
// ─────────────────────────────────────────────────────────────────────────────
// OUTBOUND AI CALLS ON THE TWILIO-NATIVE LANE (owner: "no longer vapi") — the
// ISA's outbound dial rides the same turn-based serverless engine as inbound
// reception: POST /Calls.json with our answer webhook, machine detection on,
// the same reception-brain turn loop after connect. The GOVERNANCE ORDER runs
// BEFORE any Twilio request and lives in ONE place —
// lib/voice/outbound-call-gates.ts:OUTBOUND_CALL_GATES:
//   1. Autonomy boundary (a governed manager may only dial unattended within
//      its proven trust boundary; opt-in by managerKey/systemSource)
//   2. Suppression (contact flags AND contact_suppression_list — fails closed)
//   3. TCPA chokepoint (DNC / consent / quiet-hours / RND — fails closed)
//   4. De-conflict (over-touch suppression, 1 call / 7 days by default)
//   5. Vendor budget gate (over-ceiling brokerages pause outbound voice)
// Gates 1, 2 and 4 arrived in wave 8 from lib/providers/dispatch.ts:dispatchPhone
// (deleted; this function is the survivor) — until then a contact suppressed on
// the LIST rather than on the dnc_status FLAG could still be dialled here,
// because enforceTCPACompliance reads the flag and never the list.
// The call brief (objective + optional ISA persona prompt) travels in the
// voice_calls row's ai_notes as compact JSON — the answer/turn webhooks rebuild
// the brain from it per turn (serverless: the row IS the session).

import { withAiCallDisclosures } from "@/lib/communication/call-disclosures"
import type { ManagerKey } from "@/lib/kernel/manager-registry"
import { withActionLedger, isAiIsaSystemSource, isTimeoutLike, type ActionReasonCode, type LedgerClient } from "@/lib/kernel/action-ledger"

export interface OutboundCallBrief {
  engine: "twilio"
  objective: string
  contactName?: string | null
  firstMessage?: string | null
  systemPrompt?: string | null
  /** WAVE 58 — the resolved ElevenLabs voice id (buildCallContext's
   *  voiceConfig.voiceId — lib/ai-isa/build-call-context.ts) this call should
   *  speak in. That voiceConfig used to stop at buildCallContext's return
   *  value: callers threaded firstMessage/systemPrompt into placeOutboundAiCall
   *  but never voiceConfig, so the resolved agent-clone voice never reached
   *  the ANSWER webhook that actually speaks — the ConversationRelay transport
   *  switch and the AMD voice-drop <Play> both fell back to the number's own
   *  generic ai_identity_profiles cascade (resolveInboundContext) instead of
   *  the call-purpose-specific voice buildCallContext resolved. This field is
   *  the wire: encoded into ai_notes at dial time, decoded at answer time, and
   *  PREFERRED over the number's own cascade wherever a voice is chosen for
   *  THIS call (see app/api/voice/twilio/outbound/route.ts). Optional/omittable
   *  — a caller that never resolved one (or isn't AI-ISA) leaves the number's
   *  own cascade as the only source, exactly as before this field existed. */
  elevenlabsVoiceId?: string | null
}

/** PURE: serialize the brief into ai_notes (capped — it rides a text column). */
export function encodeOutboundBrief(brief: OutboundCallBrief): string {
  return JSON.stringify({
    engine: "twilio",
    objective: brief.objective.slice(0, 500),
    contactName: brief.contactName?.slice(0, 80) ?? null,
    firstMessage: brief.firstMessage?.slice(0, 300) ?? null,
    systemPrompt: brief.systemPrompt?.slice(0, 2000) ?? null,
    elevenlabsVoiceId: brief.elevenlabsVoiceId?.slice(0, 100) ?? null,
  })
}

/** PURE: rebuild the brief from ai_notes — a legacy/foreign note returns null
 *  (the turn route falls back to the reception brain, never crashes). */
export function decodeOutboundBrief(aiNotes: string | null | undefined): OutboundCallBrief | null {
  if (!aiNotes) return null
  try {
    const p = JSON.parse(aiNotes)
    if (p?.engine !== "twilio" || typeof p?.objective !== "string" || !p.objective) return null
    return {
      engine: "twilio",
      objective: p.objective,
      contactName: typeof p.contactName === "string" ? p.contactName : null,
      firstMessage: typeof p.firstMessage === "string" ? p.firstMessage : null,
      systemPrompt: typeof p.systemPrompt === "string" ? p.systemPrompt : null,
      elevenlabsVoiceId: typeof p.elevenlabsVoiceId === "string" ? p.elevenlabsVoiceId : null,
    }
  } catch {
    return null
  }
}

/** PURE: the honest voicemail when a machine answers — identifies the AI and
 *  the office, states the reason briefly, never fakes a human callback.
 *
 *  `recorded` IS REQUIRED, deliberately. It used to be hardcoded `false`, which
 *  was true only while `voice_calls.recording_url` had no writer at all. With
 *  the recording producer live (lib/voice/call-recording.ts), Twilio's Record
 *  parameter captures the AMD/voicemail leg too — so a hardcoded `false` would
 *  make this the one spoken output in the system that tells the callee the call
 *  is not recorded while it is being recorded. Making the flag a required
 *  parameter means no call site can reinstate that by omission; it must pass the
 *  brokerage's resolved policy. See disclosureCoversRecording. */
export function composeVoicemailMessage(
  brief: OutboundCallBrief,
  officeName: string | null,
  opts: { recorded: boolean },
): string {
  const office = officeName ?? "our office"
  const base = `${brief.contactName ? `Hi ${brief.contactName}, ` : "Hi, "}this is the AI assistant calling from ${office}. ${brief.objective.slice(0, 160)} We'll follow up — no need to call back unless it's convenient. Thank you!`
  return withAiCallDisclosures(base, { recorded: opts.recorded }).slice(0, 450)
}

export interface PlaceOutboundParams {
  toNumber: string
  contactId: string | null
  brokerageId: string
  /** Whose line/identity dials — the contact's assigned agent when known. */
  agentUserId?: string | null
  initiatedBy?: string | null
  objective: string
  contactName?: string | null
  firstMessage?: string | null
  systemPrompt?: string | null
  /** The resolved ElevenLabs voice id for THIS call — see OutboundCallBrief's
   *  own field for the full wiring note. Typically buildCallContext's
   *  voiceConfig?.voiceId. Omit to leave the number's own ai_identity_profiles
   *  cascade as the only voice source (unchanged pre-wave-58 behavior). */
  elevenlabsVoiceId?: string | null
  transactional?: boolean
  /** Unconverted LEAD origin, when the dial came from a lead rather than a
   *  promoted contact — gives the lead the same over-touch protection
   *  (de-conflict counts lead touches from isa_outreach_log). */
  leadId?: string | null
  /** Attribution for the de-conflict audit row; also the signal the autonomy
   *  gate infers a governed manager from (SYSTEM_SOURCE_TO_MANAGER). */
  systemSource?: string
  /** The governed AI manager placing this call. Set ONLY for AUTONOMOUS
   *  (unattended) manager dials — it arms the autonomy gate. Deliberately
   *  unset by default: an agent clicking "call" in the UI is a human decision
   *  and must never be held by an autonomy posture. */
  managerKey?: ManagerKey | null
  /** A human approved this call (approval queue) — bypasses the autonomy gate. */
  humanApproved?: boolean
  /** ACTION LEDGER context (wave 98, lib/kernel/action-ledger.ts) — same shape as
   *  DispatchActorContext.ledger. Every dial is recorded whether or not this is set; set it to
   *  say WHY and to make the dial at-most-once per `cycle`. */
  ledger?: { reasonCode?: ActionReasonCode; reasonDetail?: string; cycle?: string; idempotencyKey?: string }
}

/** Twilio-native voice ~$0.014/min outbound; one dial is booked at a nominal minute — the
 *  real per-minute cost lands on voice_calls / vendor usage when the call completes. */
const VOICE_DIAL_COST_USD = 0.014

export type PlaceOutboundResult =
  | { ok: true; callSid: string; voiceCallId: string | null; fromNumber: string }
  | { ok: false; error: string; blocked?: boolean; blockReason?: string }

/**
 * Place an outbound AI call on the Twilio-native lane. Same ledger, one gate
 * stack: every pre-dial gate runs first (autonomy → suppression → TCPA →
 * de-conflict → vendor budget, all in lib/voice/outbound-call-gates.ts), then
 * the tenant's own number + creds (BYO → subaccount → master), machine
 * detection, honest errors — a failed dial never fabricates a voice_calls row
 * claiming success.
 */
export async function placeOutboundAiCall(svc: any, params: PlaceOutboundParams): Promise<PlaceOutboundResult> {
  // ACTION LEDGER (wave 98, lane 98B) — the ONE voice chokepoint (every outbound dial in the
  // tree calls this function), wired here exactly as lib/providers/dispatch.ts wires email/SMS/
  // mail: claim → dial → settle. A gate refusal (`blocked`) settles 'skipped'; a timeout 'unknown'.
  return ledgerVoiceDial(params, () => placeOutboundAiCallUnledgered(svc, params))
}

/**
 * The ledger half of the voice chokepoint — claim → `dial()` → settle — split out so the proof
 * drives it with an in-memory ledger and a fake dial (the real dial needs Twilio + the gate stack).
 * @proofSeam exported so scripts/action-ledger-guard.ts proves one voice dial = one ledger row, a duplicate cycle dials once, and a gate refusal settles 'skipped'.
 */
export function ledgerVoiceDial(
  params: PlaceOutboundParams,
  dial: () => Promise<PlaceOutboundResult>,
  opts?: { client?: LedgerClient },
): Promise<PlaceOutboundResult> {
  // Wave 100A — an ai_isa* / ghost_recovery dial is the AI ISA's (a SYSTEM actor), not the agent's
  // whose id rides initiatedBy; the ledger names the ISA's system user (lib/kernel/action-ledger.ts).
  const managerKey = params.managerKey ?? (isAiIsaSystemSource(params.systemSource) ? "ai_isa" : null)
  const autonomous = !!managerKey && !params.humanApproved
  return withActionLedger<PlaceOutboundResult>({
    brokerageId: params.brokerageId,
    action: "comms.voice.call",
    channel: "voice",
    actor: autonomous ? { type: "manager", managerKey, userId: params.initiatedBy ?? null }
      : params.initiatedBy ? { type: "user", userId: params.initiatedBy }
      : { type: "system" },
    subject: params.contactId ? { type: "contact", id: params.contactId }
      : params.leadId ? { type: "lead", id: params.leadId }
      : { type: "recipient", id: null, ref: params.toNumber },
    reasonCode: params.ledger?.reasonCode ?? (params.humanApproved || (!autonomous && params.initiatedBy) ? "HUMAN_REQUESTED" : null),
    reasonDetail: params.ledger?.reasonDetail ?? params.objective.slice(0, 200),
    cycle: params.ledger?.cycle ?? null,
    idempotencyKey: params.ledger?.idempotencyKey ?? null,
    riskClass: "COMMUNICATION",
    systemSource: params.systemSource ?? null,
  }, dial, {
    settle: (r) => r.ok
      ? { status: "executed", outcome: "dialed", provider: "twilio", providerRef: r.callSid, costUsd: VOICE_DIAL_COST_USD }
      : r.blocked
        ? { status: "skipped", outcome: r.blockReason ?? "gate", error: r.error }
        // "Did the provider answer?" is the ledger's ONE rule (isTimeoutLike) — an inline copy stood here and matched a bare `504`.
        : { status: isTimeoutLike(r.error) ? "unknown" : "failed", outcome: "dial_failed", provider: "twilio", error: r.error },
    replay: (claim) => claim.kind === "replay"
      ? { ok: true, callSid: claim.entry.provider_ref ?? "", voiceCallId: null, fromNumber: "" }
      : { ok: false, blocked: true, blockReason: "action_ledger_gate", error: claim.kind === "unknown" ? "An earlier dial's outcome is unknown — not redialed; reconcile it first" : claim.kind === "in_flight" ? "An identical dial is already in flight" : claim.error },
  }, opts)
}

async function placeOutboundAiCallUnledgered(svc: any, params: PlaceOutboundParams): Promise<PlaceOutboundResult> {
  // 1. THE GATE STACK — every deterministic refusal, cheapest first, money last,
  //    all of it BEFORE anything that dials. A refusal short-circuits, so a
  //    suppressed or non-consenting recipient never reaches the budget read and
  //    never reaches Twilio. Refusals already carry a real reason string.
  const { runOutboundCallGates } = await import("@/lib/voice/outbound-call-gates")
  const refusal = await runOutboundCallGates({
    brokerageId: params.brokerageId,
    toNumber: params.toNumber,
    contactId: params.contactId,
    leadId: params.leadId ?? null,
    initiatedBy: params.initiatedBy ?? null,
    transactional: params.transactional ?? false,
    systemSource: params.systemSource,
    managerKey: params.managerKey ?? null,
    humanApproved: params.humanApproved,
  })
  if (refusal) return refusal

  // 2. FROM number: the agent's own line first (contacts recognize it), else
  //    any active brokerage line — dialing needs a real tenant number; no
  //    shared-platform fallback on this lane (caller ID honesty).
  let numQ = svc.from("tenant_phone_numbers")
    .select("id, phone_number, agent_user_id")
    .eq("brokerage_id", params.brokerageId).eq("is_active", true)
  const { data: numbers } = await numQ
  const list = (numbers ?? []) as Array<{ phone_number: string; agent_user_id: string | null }>
  const fromRow = (params.agentUserId ? list.find((n) => n.agent_user_id === params.agentUserId) : null)
    ?? list.find((n) => !n.agent_user_id) ?? list[0]
  if (!fromRow?.phone_number) {
    return { ok: false, error: "No active tenant phone number to dial from — provision a number first. No call was placed." }
  }

  const { resolveTenantTwilioCreds } = await import("@/lib/voice/twilio-tenancy")
  const creds = await resolveTenantTwilioCreds(svc, params.brokerageId)
  if (!creds) return { ok: false, error: "Twilio not configured for this tenant — no call was placed." }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL
  if (!appUrl) return { ok: false, error: "NEXT_PUBLIC_APP_URL not set — the answer webhook can't be registered. No call was placed." }
  const base = appUrl.replace(/\/$/, "")

  // 2b. RECORDING POSTURE — opt-in per brokerage, DEFAULT OFF (all-party-consent
  //     states + a TCPA surface: the broker, not the platform, answers for a
  //     recorded conversation). recordingDialParams returns {} when the tenant
  //     has not opted in, so a non-opted dial body is byte-identical to what it
  //     was before recording existed. The spoken side needs no change: the
  //     opener from buildOutboundPrompt already carries the recording
  //     announcement on every call (ANNOUNCED ⊇ RECORDED — see
  //     lib/voice/call-recording.ts).
  const { resolveCallRecordingPolicy, recordingDialParams } = await import("@/lib/voice/call-recording")
  const recordingPolicy = await resolveCallRecordingPolicy(svc, params.brokerageId)

  // 3. Dial. Official Twilio SDK adapter (lib/providers/twilio/client.ts) —
  //    same POST /Calls.json endpoint, same price. recordingDialParams still
  //    returns Twilio's own REST field spelling (Record/RecordingChannels/…)
  //    because lib/security/audio-source-allowlist.ts's header names it as
  //    part of the documented recording-producer chain; translated to the
  //    SDK's camelCase params right here rather than changing that function's
  //    contract for its one caller.
  const { placeCall } = await import("@/lib/providers/twilio/client")
  const recParams = recordingDialParams(recordingPolicy, base)
  const res = await placeCall(creds, {
    to: params.toNumber,
    from: fromRow.phone_number,
    url: `${base}/api/voice/twilio/outbound`,
    method: "POST",
    machineDetection: "Enable",
    statusCallback: `${base}/api/voice/twilio/status`,
    statusCallbackMethod: "POST",
    ...(recParams.Record === "true"
      ? {
          record: true,
          recordingChannels: recParams.RecordingChannels as "mono" | "dual",
          recordingTrack: recParams.RecordingTrack as "inbound" | "outbound" | "both",
          recordingStatusCallback: recParams.RecordingStatusCallback,
          recordingStatusCallbackMethod: recParams.RecordingStatusCallbackMethod as "GET" | "POST",
          recordingStatusCallbackEvent: recParams.RecordingStatusCallbackEvent?.split(" "),
        }
      : {}),
  })
  if (!res.ok || !res.data?.sid) {
    return { ok: false, error: `Twilio dial failed (${res.status ?? "—"}): ${res.error ?? "unknown"}` }
  }

  // 4. The ledger row IS the session — the answer/turn webhooks rebuild the
  //    brain from ai_notes. Insert failure is surfaced (the call is live but
  //    the turn webhook can't run without its session row).
  const { data: row, error: insErr } = await svc.from("voice_calls").insert({
    brokerage_id: params.brokerageId,
    contact_id: params.contactId,
    direction: "outbound",
    call_type: "ai_isa_call",
    status: "initiated",
    phone_from: fromRow.phone_number,
    phone_to: params.toNumber,
    started_at: new Date().toISOString(),
    // THE ONLY HONEST WRITER OF THIS COLUMN, and it is reached only past the
    // whole gate stack at step 1 (autonomy → suppression/DNC → TCPA consent and
    // quiet hours → de-conflict → budget). A refusal returns above, so `true`
    // here records a check that RAN on this call.
    //
    // Three surfaces render this as a compliance verdict — the agent's call
    // history (app/components/dashboard/voice/VoiceCallHistoryTable.tsx:156, a
    // green shield), the voice-intelligence board and the superadmin tenant call
    // log — and NOTHING in the tree wrote it, while the column carried DEFAULT
    // true. Every call on every lane therefore displayed "compliance passed"
    // having been checked by nobody, and the red `=== false` branch on those
    // surfaces was unreachable. m510 drops that default so a lane with no gate
    // says NOTHING (null → "—") instead of claiming a pass.
    compliance_passed: true,
    // The companion column the voice-intelligence board reads beside the verdict
    // (app/dashboard/voice-intelligence/page.tsx:50) — text[], no default, and
    // written by nobody either. An EMPTY array is the honest partner of a pass:
    // "the stack ran and raised nothing". It is not the same statement as NULL,
    // which every other lane still writes and which means "no stack ran here" —
    // a blocking flag never reaches this line at all, because the gate returns.
    compliance_flags: [],
    vendor_call_id: res.data.sid, // vendor call id (Twilio CallSid on this lane)
    ai_notes: encodeOutboundBrief({
      engine: "twilio",
      objective: params.objective,
      contactName: params.contactName ?? null,
      firstMessage: params.firstMessage ?? null,
      systemPrompt: params.systemPrompt ?? null,
      elevenlabsVoiceId: params.elevenlabsVoiceId ?? null,
    }),
  }).select("id").single()
  if (insErr) {
    console.error("[twilio-outbound] voice_calls insert failed — call is live without a session row:", insErr.message)
  }

  return { ok: true, callSid: res.data.sid, voiceCallId: (row as any)?.id ?? null, fromNumber: fromRow.phone_number }
}

/**
 * Terminate a live Twilio call from the agent UI ("End Call"). Resolves the
 * tenant's creds and POSTs Status=completed to the call resource. Best-effort:
 * a call Twilio already ended returns non-2xx, which is not a hard failure (the
 * caller still closes the ledger row). No stub — a missing-creds/tenant case is
 * surfaced honestly.
 */
export async function endOutboundAiCall(
  svc: any, brokerageId: string, callSid: string,
): Promise<{ ok: boolean; error?: string }> {
  const { resolveTenantTwilioCreds } = await import("@/lib/voice/twilio-tenancy")
  const creds = await resolveTenantTwilioCreds(svc, brokerageId)
  if (!creds) return { ok: false, error: "Twilio not configured for this tenant" }
  // Official Twilio SDK adapter — same POST /Calls/{sid}.json endpoint.
  const { hangupCall } = await import("@/lib/providers/twilio/client")
  const res = await hangupCall(creds, callSid)
  if (!res.ok) return { ok: false, error: `Twilio hangup failed (${res.status ?? "—"}): ${res.error ?? "unknown"}` }
  return { ok: true }
}
