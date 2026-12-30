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

import { withAiCallDisclosures, spokenCallbackNumber } from "@/lib/communication/call-disclosures"
import { consentWordingEntry } from "@/lib/kernel/compliance/consent-component"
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
  /** The call was placed as transactional (not telemarketing): only such a call may leave a recorded voicemail (wave 160 LP1). */
  nonTelemarketing?: boolean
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
    nonTelemarketing: brief.nonTelemarketing === true,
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
      nonTelemarketing: p.nonTelemarketing === true,
    }
  } catch {
    return null
  }
}

/** PURE: the voicemail when a machine answers — FIXED words (consent-component voicemailTemplate): the AI voice, who it is
 *  for, how to stop and the number to call. TOMBSTONE (wave 160 LP1): the name-and-subject voicemail; the words live at
 *  lib/kernel/compliance/consent-component.ts:557 (voicemailTemplate).
 *
 *  `recorded` IS REQUIRED, deliberately: Twilio's Record parameter (lib/voice/call-recording.ts) captures the voicemail leg
 *  too, so no call site can reinstate "not recorded" by omission; it passes the brokerage's resolved policy. */
export function composeVoicemailMessage(
  _brief: OutboundCallBrief,
  officeName: string | null,
  opts: { recorded: boolean; callbackNumber?: string | null },
): string {
  const template = consentWordingEntry("ai_voice_call_disclosure").voicemailTemplate!
  const num = spokenCallbackNumber(opts.callbackNumber)
  const words = template
    .replace("{speaker}", officeName?.trim() || "our office")
    .replace("{call_back}", "call us back")
    .replace(" at {callback}", num ? ` at ${num}` : "")
  return withAiCallDisclosures(words, { recorded: opts.recorded }).slice(0, 450)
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
  /** 'conversation' only when the AI returns a call the person asked for (lib/voice/outbound-call-gates.ts channelPurpose). */
  channelPurpose?: "conversation" | null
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
  opts?: { client?: LedgerClient
    /** Facts the dial learned that belong on its ledger row (merged onto detail.governance at settle). */
    facts?: () => Record<string, unknown> | null },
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
    settle: (r) => ({ ...(opts?.facts?.() ? { governancePatch: opts.facts() } : {}), ...(r.ok
      ? { status: "executed", outcome: "dialed", provider: "twilio", providerRef: r.callSid, costUsd: VOICE_DIAL_COST_USD }
      : r.blocked
        ? { status: "skipped", outcome: r.blockReason ?? "gate", error: r.error }
        // "Did the provider answer?" is the ledger's ONE rule (isTimeoutLike) — an inline copy stood here and matched a bare `504`.
        : { status: isTimeoutLike(r.error) ? "unknown" : "failed", outcome: "dial_failed", provider: "twilio", error: r.error }) }),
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
    channelPurpose: params.channelPurpose ?? null,
    selfClaimed: true, // this runs inside ledgerVoiceDial's own claim
  })
  if (refusal) return refusal

  // 2. THE ACCOUNT AND THE FROM NUMBER, together, from THE sender decision a text uses (resolveTelephoneSender with
  //    `dial: true` — lib/voice/twilio-tenancy.ts; lane TR, Dec 23): the agent's own line first (contacts recognize it), else the
  //    brokerage main line, on the brokerage account — or, for a brokerage connected through Twilio Connect, the number chosen
  //    ON that account with that account's credentials. Dialing needs a real tenant number; no shared-platform fallback on this
  //    lane (caller ID honesty); a colleague's or another team's line is never borrowed, a refused read refuses the call, and an
  //    account is never paired with a number it does not hold (the line and the credentials used to be read apart:
  //    pickTelephoneLine on the tenant lines + resolveTenantTwilioCreds, which for a Connect brokerage paired a managed line
  //    with the connected account's credentials).
  const { resolveTelephoneSender } = await import("@/lib/voice/twilio-tenancy")
  const sender = await resolveTelephoneSender(svc, {
    brokerageId: params.brokerageId,
    sender: params.agentUserId ? { kind: "agent", userId: params.agentUserId } : { kind: "brokerage" },
    purpose: "voice", dial: true,
  })
  if (!sender.ok) return { ok: false, error: `${sender.message} No call was placed.` }
  const creds = sender.creds
  const fromNumber = sender.fromNumber
  // The call must be able to say a number that reaches this tenant back (wave 160 LP1); without one nothing is dialled.
  if (!spokenCallbackNumber(fromNumber)) return { ok: false, error: "No callback number could be confirmed for this call. No call was placed." }

  // The opener must say who is calling (47 CFR 64.1200(b)(1)); "your real estate office" identifies nobody.
  const { data: caller, error: callerError } = await svc.from("brokerages").select("name").eq("id", params.brokerageId).maybeSingle()
  if (callerError || !String((caller as { name?: string | null } | null)?.name ?? "").trim()) return { ok: false, error: "The brokerage's name could not be confirmed, so the call could not say who is calling. No call was placed." }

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
    from: fromNumber,
    url: `${base}/api/voice/twilio/outbound`,
    method: "POST",
    // Twilio AMD: DetectMessageEnd answers 'human'/'fax'/'unknown' at once, and for a machine only AFTER the greeting ends
    // (machine_end_beep|silence|other) — so the voicemail's AI identification is not spoken under the greeting.
    machineDetection: "DetectMessageEnd",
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
    phone_from: fromNumber,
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
      nonTelemarketing: params.transactional === true,
    }),
  }).select("id").single()
  if (insErr) {
    console.error("[twilio-outbound] voice_calls insert failed — call is live without a session row:", insErr.message)
  }

  return { ok: true, callSid: res.data.sid, voiceCallId: (row as any)?.id ?? null, fromNumber }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE AGENT-INITIATED WHISPER BRIDGE (wave 159, 159E1 — bridge-call P0 and review R-04). The platform rings the AGENT, whispers who
// they are about to speak to, then dials the CONSUMER into the call. It used to be app/actions/voice-call-bridge.ts reading
// `users.phone` (a column the user writes on their own row) and calling lib/providers/messaging placeCall with that number as the
// only party — so the ONE TCPA gate judged the AGENT's number with no contact, no tenant: the consumer's do-not-call, their
// "don't call again" (contact_suppression_list), a recorded opt-out and the lead-stage rule were never read; quiet hours ran on the
// agent's area code; the TwiML leg <Dial>ed whatever `contactPhone` its URL carried; the call rode the platform's master account;
// and a user who set their own phone to a stranger's number had the platform ring that stranger with a voice naming the contact.
// Now, in this order, NOTHING dialled before every step passes:
//   1. the target is read in the SESSION tenant (a contact by its primary key; a lead is refused by the ONE lead-stage rule —
//      leads belong to the brokerage, an agent works contacts);
//   2. the caller must REACH the contact (lib/auth/agent-work-oversight.ts assertWorksAgentRecord — an agent their own, a team
//      lead their team's, an office admin the office's, a coordinator / ISA only what is assigned to them); a compliance officer
//      oversees and never calls;
//   3. the agent leg may ring only a number the platform has VERIFIED is the user's own line for calls (verifiedVoiceLineFor);
//   4. the CONSUMER is judged by the ONE gate stack (lib/voice/outbound-call-gates.ts, liveHumanCall): suppression list and flags,
//      do-not-call, recorded opt-out and revocation, the lead-stage rule, quiet hours in the CONSUMER's zone;
//   5. the tenant's own Twilio connection (lib/voice/twilio-tenancy.ts, the route every other voice door takes) and the tenant's own
//      number as caller ID — or a refusal in words;
//   6. the call row is written BEFORE the dial (no row → no call), the answer URL carries only a short-lived signed token (lib/voice/
//      whisper-bridge-status.ts), and the consumer is judged again when the agent answers.
// Every attempt — refused or placed — is one action-ledger row (ledgerVoiceDial) naming who asked, which contact, which policy.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** Who asked — always the SESSION's seat (app/actions/voice-call-bridge.ts reads it from getAgentContext; never a body). */
export interface WhisperBridgeViewer { userId: string; brokerageId: string; userType: string | null; agentId: string | null }

/** The agent line the platform verified for calls, or a refusal in words. */
type VerifiedLine = { ok: true; number: string } | { ok: false; error: string; blockReason: string }

/**
 * THE VERIFIED-LINE QUESTION. No store records that a staff member proved a number is their own for calls: the candidates are all
 * self-written under the live row security (users.phone and agents.phone_mobile / phone_office by the person themselves,
 * ai_identity_profiles.ai_call_forward_number by any tenant member) and user_profiles.phone_verified has no writer — read live
 * 2026-12-07 (159E1). So, per review R-04, the bridge REFUSES here in words rather than ring a number nobody verified, and the
 * missing capability (a verified-for-calls staff line: a one-time code to the number, or Twilio caller-ID verification) is an
 * OWNER item. When that store exists, this is the one function that reads it.
 */
async function verifiedVoiceLineFor(_svc: any, _viewer: WhisperBridgeViewer): Promise<VerifiedLine> {
  return {
    ok: false,
    blockReason: "agent_line_unverified",
    error: "Verify your phone for calling first — the platform only rings a number it has confirmed is yours, and no phone has been verified for calling on your account yet. Nothing was dialed.",
  }
}

/** The voice chokepoint's own result shape (a ledger replay answers in it too). */
export type WhisperBridgeResult = PlaceOutboundResult

/**
 * Place the agent-initiated whisper bridge — see the block comment above for the order. `deps` exists only for the proof
 * (scripts/wave159-e1-guard.ts drives the path past step 3 with a stand-in verified line, because no verified store exists yet);
 * the ONE product caller (the server action) passes nothing and so always meets verifiedVoiceLineFor, and the guard holds every
 * product call site to two arguments.
 */
export async function placeWhisperBridgeCall(
  svc: any,
  input: { viewer: WhisperBridgeViewer; targetId: string; context: string
    /** Wave 160 (LP1): the agent has read the stop-request warning (open-deal hand dial only). */
    acknowledgedStop?: boolean },
  deps: { verifiedAgentLine?: (svc: any, viewer: WhisperBridgeViewer) => Promise<VerifiedLine> } = {},
): Promise<WhisperBridgeResult> {
  const { viewer } = input
  const refuse = (error: string, blockReason: string): WhisperBridgeResult => ({ ok: false, error, blocked: true, blockReason })
  const { WHISPER_BRIDGE_SYSTEM_SOURCE } = await import("@/lib/voice/whisper-bridge-status")

  // 1. THE TARGET, in the session tenant. A contact first (by primary key); else a lead of this tenant.
  const { data: contactRow, error: contactErr } = await svc.from("contacts")
    .select("id, agent_id, first_name, last_name, phone, deleted_at")
    .eq("id", input.targetId).eq("brokerage_id", viewer.brokerageId).maybeSingle()
  type TargetLeadRow = { id: string; phone: string | null; contact_id: string | null }
  // A named type, not `typeof leadRow`: the initial null narrows `typeof leadRow` to null at the assignment, which made the row `never`.
  let leadRow: TargetLeadRow | null = null
  let readError: string | null = contactErr?.message ?? null
  if (!contactErr && !contactRow) {
    const { data, error } = await svc.from("leads").select("id, phone, contact_id")
      .eq("id", input.targetId).eq("brokerage_id", viewer.brokerageId).maybeSingle()
    readError = error?.message ?? null
    leadRow = (data as TargetLeadRow | null) ?? null
  }
  const contact = (contactRow as { id: string; agent_id: string | null; first_name: string | null; last_name: string | null; phone: string | null; deleted_at: string | null } | null) ?? null

  const params: PlaceOutboundParams = {
    toNumber: contact?.phone ?? leadRow?.phone ?? "",
    contactId: contact?.id ?? null,
    leadId: contact ? null : leadRow?.id ?? null,
    brokerageId: viewer.brokerageId,
    agentUserId: viewer.userId,
    initiatedBy: viewer.userId,
    objective: "Agent-initiated whisper bridge: ring the agent's verified line, brief them, then connect the contact.",
    systemSource: WHISPER_BRIDGE_SYSTEM_SOURCE,
    ledger: { reasonCode: "HUMAN_REQUESTED", reasonDetail: `whisper bridge requested by the signed-in user (${String(viewer.userType ?? "seat unknown")})` },
  }

  // What a hand dial past a stop request puts on its ledger row: the acknowledgement, the stop date and the deal.
  let handDial: Record<string, unknown> | null = null
  return ledgerVoiceDial(params, async (): Promise<WhisperBridgeResult> => {
    if (readError) return refuse(`The contact could not be read (${readError}) — nothing was dialed.`, "target_unreadable")
    if (!contact && !leadRow) return refuse("That contact is not in your brokerage — nothing was dialed.", "target_not_in_tenant")

    // A LEAD is never bridged: the ONE lead-stage rule, through the ONE stack (leads belong to the brokerage; owner ruling).
    if (!contact && leadRow) {
      const { runOutboundCallGates } = await import("@/lib/voice/outbound-call-gates")
      const refusal = await runOutboundCallGates({
        brokerageId: viewer.brokerageId, toNumber: leadRow.phone ?? "", contactId: null, leadId: leadRow.id,
        initiatedBy: viewer.userId, transactional: false, systemSource: WHISPER_BRIDGE_SYSTEM_SOURCE, liveHumanCall: true,
      })
      return refusal ? { ...refusal, blocked: true } : refuse("A lead is never called from this button — leads belong to the brokerage; an agent calls contacts. Nothing was dialed.", "lead_stage")
    }
    const c = contact!
    if (c.deleted_at) return refuse("That contact has been deleted — nothing was dialed.", "target_not_in_tenant")

    // 2. REACH. A compliance officer oversees the work and never places it.
    if (viewer.userType === "compliance_officer") {
      return refuse("A compliance officer reviews calls and does not place them — nothing was dialed.", "seat_may_not_call")
    }
    const { assertWorksAgentRecord } = await import("@/lib/auth/agent-work-oversight")
    const reach = await assertWorksAgentRecord(svc, { userId: viewer.userId, brokerageId: viewer.brokerageId, userType: viewer.userType }, { kind: "contact", id: c.id, agentId: c.agent_id }, "contact")
    if (!reach.ok) return refuse(`${reach.error} Nothing was dialed.`, reach.unreadable ? "reach_unreadable" : "not_your_contact")
    if (!c.phone) return refuse("This contact has no phone number on record — nothing was dialed.", "no_contact_phone")

    // 3. THE AGENT LEG rings only a verified line of the session user's own.
    const line = await (deps.verifiedAgentLine ?? verifiedVoiceLineFor)(svc, viewer)
    if (!line.ok) return refuse(line.error, line.blockReason)
    const { consentPhoneDigits } = await import("@/lib/kernel/compliance/require-contact-consent")
    const agentDigits = consentPhoneDigits(line.number)
    if (!agentDigits) return refuse("Your verified phone number is not a dialable number — nothing was dialed.", "agent_line_unverified")
    if (agentDigits === consentPhoneDigits(c.phone)) return refuse("Your verified phone is the contact's own number — nothing was dialed.", "agent_line_is_contact")

    // 4. THE CONSUMER, judged by the ONE stack before any leg is placed.
    const { runOutboundCallGates } = await import("@/lib/voice/outbound-call-gates")
    const refusal = await runOutboundCallGates({
      brokerageId: viewer.brokerageId, toNumber: c.phone, contactId: c.id, leadId: null,
      initiatedBy: viewer.userId, transactional: false, systemSource: WHISPER_BRIDGE_SYSTEM_SOURCE, liveHumanCall: true, selfClaimed: true,
    })
    if (refusal) return { ...refusal, blocked: true }
    // THE OPEN-DEAL WARNING (wave 160 LP1; owner, 2026-12-30): a person who asked for a stop and passed the gates is in an
    // open deal. The agent reads the request date first; only then is the call placed, with the warning whispered too.
    let stopWarning = ""
    {
      const { openDealFor, readSpokenStop, spokenStopWarning } = await import("@/lib/kernel/compliance/active-representation")
      const who = { brokerageId: viewer.brokerageId, contactId: c.id }
      const stop = await readSpokenStop(svc, who)
      if (stop) {
        const open = await openDealFor(svc, who)
        if (!open.ok || !open.deal) return refuse(`${stop.name} asked not to be called and no open transaction could be confirmed — nothing was dialed.`, "suppressed")
        stopWarning = spokenStopWarning(stop, open.deal)
        if (input.acknowledgedStop !== true) return refuse(stopWarning, "stop_warning_required")
        handDial = { open_deal_hand_dial: { acknowledged_by: viewer.userId, stop_requested_at: stop.at, deal_id: open.deal.id, deal_address: open.deal.address } }
      }
    }

    // 5. THE TENANT's caller ID and connection, together — THE sender decision every voice door and every text takes
    //    (resolveTelephoneSender, `dial: true`; lane TR): the viewer's own line, else the brokerage main line, on the brokerage
    //    account; a brokerage connected through Twilio Connect calls from the number chosen ON it with its own credentials (and a
    //    brokerage that does not share that account refuses its members). Never a colleague's line (`?? list[0]`), never an
    //    account paired with a number it does not hold. No tenant number → no call.
    const { resolveTelephoneSender } = await import("@/lib/voice/twilio-tenancy")
    const sender = await resolveTelephoneSender(svc, { brokerageId: viewer.brokerageId, sender: { kind: "agent", userId: viewer.userId }, purpose: "voice", dial: true })
    if (!sender.ok) {
      if (sender.reason === "read_failed" && sender.read === "lines") return refuse(sender.message, "tenant_number_unreadable")
      if (sender.reason === "no_number") return refuse("Your brokerage has no active phone number to call from — a call never goes out under the platform's number. Nothing was dialed.", "no_tenant_number")
      return refuse(sender.message, "tenant_telephony_unconfigured")
    }
    const creds = sender.creds
    const from = sender.fromNumber
    const base = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")
    if (!base) return refuse("The app address is not configured, so the call cannot be connected — nothing was dialed.", "app_url_missing")

    // 6. THE ROW FIRST, then the token, then the one leg.
    const whisper = `${stopWarning ? `${stopWarning} ` : ""}This is ${[c.first_name, c.last_name].filter(Boolean).join(" ") || "your contact"}, ${String(input.context ?? "").replace(/\s+/g, " ").trim().slice(0, 200)}. Connecting now.`
    const { data: vc, error: vcErr } = await svc.from("voice_calls").insert({
      brokerage_id: viewer.brokerageId, agent_id: viewer.agentId ?? null, contact_id: c.id, direction: "outbound", call_type: "agent_call",
      status: "initiated", phone_from: from, phone_to: c.phone, started_at: new Date().toISOString(),
      // Reached only past the consumer's gate stack at step 4 — `true` records a check that RAN on this call.
      compliance_passed: true, compliance_flags: [],
    }).select("id").single()
    const voiceCallId = (vc as { id?: string } | null)?.id ?? null
    if (vcErr || !voiceCallId) return refuse(`The call record could not be written (${vcErr?.message ?? "no id"}) — nothing was dialed.`, "call_row_refused")
    const markFailed = async () => {
      const { error } = await svc.from("voice_calls").update({ status: "failed" }).eq("id", voiceCallId).eq("brokerage_id", viewer.brokerageId)
      if (error) console.error("[whisper-bridge] the failed bridge could not be stamped on voice_calls:", error.message)
    }
    const { error: wErr } = await svc.from("call_whisper_logs").insert({ voice_call_id: voiceCallId, whisper_text: whisper })
    if (wErr) { await markFailed(); return refuse(`The briefing could not be stored (${wErr.message}) — nothing was dialed.`, "whisper_row_refused") }
    const { signWhisperBridgeToken } = await import("@/lib/voice/whisper-bridge-status")
    const token = await signWhisperBridgeToken({ b: viewer.brokerageId, vc: voiceCallId, c: c.id, u: viewer.userId, a: agentDigits })
    if (!token) { await markFailed(); return refuse("Call signing is not configured, so the call cannot be connected safely — nothing was dialed.", "signing_key_missing") }

    const { placeCall } = await import("@/lib/providers/twilio/client")
    const res = await placeCall(creds, {
      to: line.number,
      from,
      url: `${base}/api/twiml/whisper-bridge?step=answer&token=${encodeURIComponent(token)}`,
      method: "POST",
      timeout: 25,
      statusCallback: `${base}/api/twiml/whisper-bridge?step=status&b=${encodeURIComponent(viewer.brokerageId)}`,
      statusCallbackMethod: "POST",
    })
    if (!res.ok || !res.data?.sid) {
      await markFailed()
      return { ok: false, error: `The call could not be placed (${res.status ?? "—"}): ${res.error ?? "unknown"}` }
    }
    const { error: sidErr } = await svc.from("voice_calls").update({ vendor_call_id: res.data.sid }).eq("id", voiceCallId).eq("brokerage_id", viewer.brokerageId)
    if (sidErr) console.error("[whisper-bridge] the call sid was not stamped (the answer step stamps it):", sidErr.message)
    const { error: actErr } = await svc.from("activities").insert({
      agent_user_id: viewer.userId, agent_id: viewer.agentId ?? null, brokerage_id: viewer.brokerageId, contact_id: c.id,
      activity_type: "whisper_bridge_initiated", entity_type: "contact", entity_id: c.id,
      description: `Whisper bridge call placed: ${String(input.context ?? "").slice(0, 200)}`,
      metadata: { call_sid: res.data.sid, voice_call_id: voiceCallId },
    })
    if (actErr) console.error("[whisper-bridge] whisper_bridge_initiated activity REJECTED — the call was placed (the ledger row records it):", actErr.message)
    return { ok: true, callSid: res.data.sid, voiceCallId, fromNumber: from }
  }, { facts: () => handDial })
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
