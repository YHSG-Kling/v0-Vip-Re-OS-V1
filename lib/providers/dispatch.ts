/**
 * OUTBOUND DISPATCH LAYER
 * lib/providers/dispatch.ts
 *
 * Single entry point for outbound comms: email, SMS, direct mail (+ the D-ID
 * video RENDER-AND-DELIVER path). PHONE IS NOT HERE: an outbound voice call goes
 * through lib/voice/twilio-outbound.ts:placeOutboundAiCall, which owns the one
 * pre-dial gate stack (lib/voice/outbound-call-gates.ts) — see the PHONE section
 * below for why the second one was merged into it.
 * Provider selection is always resolved via kernel/providers.ts cascade:
 *   user → team → brokerage → superadmin → system default
 * Never hardcode a provider name in feature code — use these dispatchers.
 *
 * VIDEO IS NOT A CHANNEL (owner ruling). dispatchVideo is a RENDER-AND-DELIVER
 * dispatcher: it renders a D-ID avatar clip and delivers it over a real channel
 * (today: email — it takes a recipientEmail). Its de-confliction therefore spends
 * the recipient's EMAIL allowance, not a video one. "video" survives here only as
 * a providerType (which D-ID/Remotion renderer to call), never as a lane.
 *
 * direct_mail and the video renderer are SYSTEM_ONLY: superadmin-controlled, no
 * per-brokerage override.
 * SMS is supported via the existing Twilio messaging provider.
 */

// `lob` ships no TypeScript types, so it is loaded at runtime rather than
// imported. createRequire, NOT a bare `require(...)`: package.json is "type":
// "module" and the proof scripts (scripts/*.ts) load this module through tsx's
// ESM loader, where the global `require` that Next's CJS-transpiled server
// bundle provides does not exist ("ReferenceError: require is not defined in
// ES module scope" — hit by test:listing-appointment the first time a proof
// imported the dispatcher for real, wave 75). Same idiom as
// lib/providers/lob/client.ts:36 and lib/providers/hubspot/client.ts:51.
import { createRequire } from "node:module"
import { createHash, randomUUID } from "node:crypto"
const LobSDK = createRequire(import.meta.url)("lob")
import { ambientSendIntentKey } from "@/lib/outcomes/send-intent-scope"

import { resolveProvider as resolveProviderDoor, type ResolveProviderParams } from "@/lib/kernel/providers"
// placeCall is deliberately NOT imported here any more: the phone dispatcher was
// merged into lib/voice/twilio-outbound.ts:placeOutboundAiCall (see the PHONE
// section below). The raw TwiML dial still has its own live caller.
import {
  sendEmail as messagingSendEmail,
  sendSMS as messagingSendSMS,
} from "@/lib/providers/messaging"
import { logVendorUsage } from "@/lib/vendor-governance/usage-logger"
import { VENDOR_PRICING, normalizeVendorCost, DIRECT_MAIL_PIECE_COST_USD } from "@/lib/vendor-governance/cost-normalizer"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
// TOMBSTONE (wave 156, 156S): the direct ElevenLabs SDK call left this file — dispatchVideoViaDID narrates through lib/voice/elevenlabs-tts.ts synthesizeSpeech (the paid voice door).
import { assembleEmail } from "@/lib/kernel/communications/assemble-email"
import { evaluateOutboundCompliance } from "@/lib/kernel/communication-compliance"
import { checkSuppression } from "@/lib/kernel/compliance/check-suppression"
import type { ConsentPurpose } from "@/lib/kernel/compliance/require-contact-consent"
import { CAMPAIGN_PURPOSE_RULES, campaignPurposeFor, classifyEmailPrimaryPurpose, emailPublisherFor, type CampaignPurpose, type EmailPrimaryPurpose, type EmailPublisher } from "./campaign-purpose"
import { evaluateDeconflict, type DeconflictChannel } from "@/lib/kernel/deconflict"
import { DECONFLICT_GATE_KEY } from "@/lib/campaign-sequences/deferral-policy"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveUserIdForAgentRecord } from "@/lib/kernel/agent-identity"
import { ADDRESS_WAIT_LABEL, retriesItself, nextDeferredRetryAt } from "@/lib/direct-mail/address-wait"
import { retryPreconditionOf } from "@/lib/direct-mail/retry-precondition"
import { needsCassCheck, interpretLobForGate, decideSenderAddress, type MailingGateLead, type SenderAddress } from "@/lib/providers/mailing-cass-gate"
import { resolveManagerAutonomy, resolveAgentAuthorityLevel, autonomyDecision, managerForDispatch, HUMAN_APPROVED_SYSTEM_SOURCE, MACHINE_ACTOR_MANAGERS } from "@/lib/managers/autonomy-gate"
import { managerPolicyKey } from "@/lib/kernel/tenant-policy"
import { loadHeldSendExpiryPolicy, heldSendExpiryState, isRepairableHeldSendClosure, walkHeldSendHolds, classifyHeldSends, HELD_SEND_SWEEP_LIMIT, HELD_SEND_EXPIRY_POLICY_KEY, HELD_SEND_EXPIRED_UNREVIEWED } from "@/lib/kernel/held-send-expiry"
import { contentSafetyBackstop } from "@/lib/providers/content-safety"
// WAVE 159 (159I): the platform scope of this gate (dispatchPlatformEmail) — the platform's own rules, list and evidence door. Its
// footer is the ONE assembler's (assembleEmail, publisher 'platform' — 159E2), its purpose the ONE classifier's (above).
import { evaluateContentSafety } from "@/lib/compliance/content-safety-checks"
// 159I (OS-coverage P0): the platform list and the platform opt-out are read by THE suppression gate's platform scope
// (checkSuppression, imported above) — the private isEmailOnSuppressionList / platformOptedOut checks that stood here are gone.
import { resolvePlatformRoleIdentity, platformStaffCan } from "@/lib/platform/platform-staff-roster"
// TYPES ONLY (wave 159, integrator): the platform's rules and its evidence door are HANDED IN as PlatformSendPort by the
// platform-side caller. A value import of this module put the platform staff evidence door on the tenant half of the import
// graph (test:wave156-l) — this file is reachable from every tenant page.
import type { PlatformSendPort, PlatformSendKind, PlatformSendReadiness } from "@/lib/platform/platform-marketing-loop"
import { channelRefusalForRecipient } from "@/lib/ai-isa/lead-channel-policy"
import type { ManagerKey } from "@/lib/kernel/manager-registry"
import {
  withActionLedger,
  releaseStaleClaim,
  ledgerToolCall,
  governanceRecord, recordNonAction, decisionRefFromRow,
  isAiIsaSystemSource,
  settleDispatchResult,
  replayDispatchResult,
  type ActionContext,
  type ActionReasonCode,
  type NonActingClaim,
} from "@/lib/kernel/action-ledger"
import {
  DID_TALK_REALISM_CONFIG,
  DID_NATURAL_DRIVER_URL,
  ELEVENLABS_REALISM_VOICE_SETTINGS,
  // ELEVENLABS_TEXT_NORMALIZATION: applied inside synthesizeSpeech now (wave 156, 156S).
  elevenLabsModelForLane,
  estimateAvatarRenderCostUsd, elevenLabsUsdForChars,
  withNaturalPauses,
} from "@/lib/video/realism-profile"
import { presenterTypeForTwin } from "@/lib/did/agent-presenter"
import { transparentPresenterConfig, type DidSubmitEngine } from "@/lib/did/contract"
import { assetsFromProps, bareTalkingHeadPlan, bodyVisualStamp, gateVisualPlanForDispatch, planWantsKeyedPresenter, type BodyVisualPlan } from "@/lib/video/body-visual-model"

/** Provider cascade for a dispatch (lane 86C). Most sends arrive from crons, webhooks and
 *  kernel reactors with NO session, and provider_overrides is readable by platform admins only
 *  (po_select), so the cookie read resolved every tenant — BYO override or superadmin vendor —
 *  to the system default. The dispatcher's brokerageId is its callers' verified tenant (the same
 *  one every gate above reads through the service client), so the core reads on the service
 *  client and pins the user/team tiers to that brokerage itself. */
function resolveProvider(params: ResolveProviderParams) {
  return resolveProviderDoor(params, { client: createServiceClient() })
}

/** True when a governed manager is sending unattended (arms the Fair-Housing content backstop's
 *  hard-block; human-approved sends are flagged-but-allowed). */
function isAutonomousSend(args: { managerKey?: ManagerKey | null; systemSource?: string; humanApproved?: boolean }): boolean {
  const managerKey = managerForDispatch(args.managerKey, args.systemSource)
  if (!managerKey) return false
  return !(args.humanApproved === true || args.systemSource === HUMAN_APPROVED_SYSTEM_SOURCE)
}

// ─── SHARED TYPES ─────────────────────────────────────────────────────────────

interface DispatchActorContext {
  /** The brokerage this dispatch is billed / scoped to (always required) */
  brokerageId: string
  /** The user initiating the dispatch (for provider override cascade) */
  userId?: string
  /** The team for provider override cascade */
  teamId?: string
  /** Source system for vendor usage attribution, e.g. 'ai_isa', 'campaign' */
  systemSource?: string
  /**
   * Lead ID for cost attribution. Use this when the recipient is a lead record.
   * Prefer contactId when the recipient is a promoted contact record.
   * Internally, contactId takes precedence over leadId for assembleEmail().
   */
  leadId?: string
  /**
   * Contact ID for cost attribution. Use this when the recipient is a contacts
   * record (post-promotion). Takes precedence over leadId inside dispatch.
   */
  contactId?: string
  agentId?: string
  /**
   * The governed AI manager performing this send. Set ONLY for autonomous (unattended)
   * manager sends — it arms the autonomy gate: a manager on `approval_required` (broker
   * policy or eval-derived) is held and must route to the approval queue instead. Leave
   * unset for transactional / B2B / system sends (never gated).
   */
  managerKey?: ManagerKey
  /** A human approved this send (approval queue). Bypasses the autonomy gate. */
  humanApproved?: boolean
  /**
   * WAVE 158 (lane 158I, owner ruling W158-11): WHICH CAMPAIGN PURPOSE this send serves (CAMPAIGN_PURPOSES, below). It refines the
   * channel purpose `campaign` — it never loosens a gate: the consent purpose the campaign-text gate asks about comes from the
   * purpose's rule, and the send's ledger row names the purpose so analytics can tell a review ask from a lifetime touch.
   */
  campaignPurpose?: CampaignPurpose
  /**
   * WAVE 155 (lane 155R8, D 152 / eval SCOPE-001): who PROPOSED this send when it is not the caller's own deterministic code — a
   * model / inbound proposal states `trustClass` (and any recorded verification). The pure sink rule decides FIRST (dispatchEmail /
   * dispatchSms): an untrusted origin with no verification is HELD on one `comms.decision.wait` row and no gate, provider or
   * mailbox is reached. Absent = today's behavior exactly (the send's own row carries the decision record).
   */
  origin?: Pick<ActionContext, "trustClass" | "sink" | "cycle" | "dependencies"> | null // 156M: `dependencies` = the facts the proposer's boundary read NOW (a carried decision on an older version is superseded)
  /**
   * ACTION LEDGER context (wave 97, lib/kernel/action-ledger.ts). Every send is recorded whether
   * or not this is set; set it to say WHY (reasonCode) and to make the send at-most-once per
   * cycle (`cycle` — e.g. a deadline id + day — or a precomputed idempotencyKey). `subject`
   * points the row at a listing / transaction instead of the recipient. causationId defaults to
   * the kernel event being processed (lib/kernel/causation.ts).
   */
  ledger?: {
    reasonCode?: ActionReasonCode
    reasonDetail?: string
    cycle?: string
    idempotencyKey?: string
    causationId?: string
    subject?: { type: "listing" | "transaction" | "contact" | "lead" | "subscription"; id: string }
    /** Wave 100A: the playbook / campaign this send belongs to (e.g. `{ sequence_id }`), so outcome
     *  attribution (lib/intelligence/roi-ledger.ts) can answer "which campaign produced revenue". */
    detail?: Record<string, unknown>
    /** 102D: the registered tenant policy key this send ran under (e.g. `experiments` for an A/B arm).
     *  Absent → an autonomous manager send names `autonomy_tier:<manager>` (the posture the gate consulted). */
    policyKey?: string
  }
}

// ─── ACTION LEDGER — the one record of every send (lib/kernel/action-ledger.ts) ─────────────
// Wired HERE, at the egress chokepoint, so no caller changes: each exported dispatcher's body
// runs inside withActionLedger. Costs are the same per-unit figures the vendor-usage meter books.
const EMAIL_SEND_COST_USD = 0.001
// THE ONE SMS price (wave 143 integration, lane 143I finding O1): cost-normalizer's twilio_sms row — never a second literal.
const SMS_SEND_COST_USD = VENDOR_PRICING['twilio_sms'].costPerUnit
// TOMBSTONE (wave 138, lane 138A): the per-piece Lob table moved to its survivor
// lib/vendor-governance/cost-normalizer.ts DIRECT_MAIL_PIECE_COST_USD (the ONE Lob price; imported above).

function baseLedgerContextFor(
  action: string,
  channel: string,
  params: DispatchActorContext,
  recipientRef: string | null,
): ActionContext {
  // Wave 100A — the AI ISA is a SYSTEM actor: an ai_isa* send is the ISA's even when no gate-arming
  // managerKey was passed (the ledger then names brokerages.ai_isa_system_user_id, never the agent).
  const managerKey = managerForDispatch(params.managerKey, params.systemSource) ?? (isAiIsaSystemSource(params.systemSource) ? "ai_isa" : null)
  const actor: ActionContext["actor"] = managerKey && !params.humanApproved
    ? { type: "manager", managerKey, userId: params.userId ?? null }
    : params.userId ? { type: "user", userId: params.userId, agentId: params.agentId ?? null }
    : params.agentId ? { type: "agent", agentId: params.agentId }
    : { type: "system" }
  const subject = params.ledger?.subject
    ?? (params.contactId ? { type: "contact", id: params.contactId }
      : params.leadId ? { type: "lead", id: params.leadId }
      : { type: "recipient", id: null, ref: recipientRef })
  return {
    brokerageId: params.brokerageId,
    action,
    channel,
    actor,
    subject,
    reasonCode: params.ledger?.reasonCode ?? (params.humanApproved ? "HUMAN_REQUESTED" : null),
    reasonDetail: params.ledger?.reasonDetail ?? null,
    cycle: params.ledger?.cycle ?? null,
    idempotencyKey: params.ledger?.idempotencyKey ?? null,
    causationId: params.ledger?.causationId ?? null,
    riskClass: "COMMUNICATION",
    systemSource: params.systemSource ?? null,
    detail: params.ledger?.detail ?? null,
    // 102D — which policy permitted (LAW 5): the caller's named key, else the autonomy posture the
    // gate below consults for an unattended manager send (managed_agents.config.autonomy_tier). A
    // human-approved send names no tenant policy — the human did (reason HUMAN_REQUESTED).
    policyKey: params.ledger?.policyKey ?? (managerKey && !params.humanApproved ? managerPolicyKey("autonomy_tier", managerKey) : null),
    ...sendDecisionFacts(params, actor, subject, action),
  }
}

/**
 * WAVE 155 (lane 155R8, D 152) — THE ONE DECISION RECORD AT THE OUTBOUND SINK, on the send's OWN ledger row (the claim this
 * dispatcher already writes — no added round trip). What the send rests on is derived from facts the boundary holds, never from a
 * model: a person (userId, or a human-approved draft) → authorized_human; an unattended manager → tenant_policy under the autonomy
 * posture the gate consults (standing_authority); anything else → tenant_policy (the tenant's configured automation). A gate that
 * refuses rewrites the verdict at settle (dispatchLedgerHooks) with its typed reason and next trigger.
 */
function sendDecisionFacts(params: DispatchActorContext, actor: ActionContext["actor"], subject: ActionContext["subject"], action: string): Pick<ActionContext, "trustClass" | "approvalBasis" | "dependencies" | "detail"> {
  const human = params.humanApproved === true || actor.type === "user"
  const trustClass = human ? "authorized_human" : "tenant_policy"
  const approvalBasis = params.humanApproved === true ? "human_approval" : actor.type === "manager" ? "standing_authority" : "policy_permitted"
  const governance = governanceRecord({
    plane: "dispatch", verdict: "accepted", scope: { brokerageId: params.brokerageId, teamId: params.teamId ?? null, userId: params.userId ?? null },
    actor: { type: actor.type, id: actor.managerKey ?? actor.userId ?? actor.agentId ?? null }, entity: { type: subject.type, id: subject.id ?? null, version: null },
    objective: action, policyConstraints: ["sink rule (D 152): outbound send", "autonomyGate", "checkSuppression", "evaluateOutboundCompliance", "deconflictGate", "contentSafetyBackstop", "vendorBudgetPreflight"],
    rationale: `outbound send at the sink; rests on ${trustClass}`, trustClass, approvalBasis,
  })
  const campaignPurpose = campaignPurposeFor(params)
  return { trustClass, approvalBasis, dependencies: [{ type: subject.type, id: subject.id ?? null, version: null }], detail: { ...(params.ledger?.detail ?? {}), ...(campaignPurpose ? { campaign_purpose: campaignPurpose } : {}), governance } }
}

/** The ledger context each in-flight send was claimed with, keyed by its params object (read once by its own settle). */
const SEND_LEDGER_CONTEXT = new WeakMap<object, ActionContext>()
/** The de-confliction verdict (decision.arbitration — ONE accountable decider) of a refused send, keyed by its refusal. */
const DECONFLICT_ARBITRATION = new WeakMap<object, Record<string, unknown>>()

/** PURE. A refusing gate's next trigger — the refusal says what would change the answer (`none` is a recorded answer). */
function gateNextTrigger(r: DispatchResult): { kind: string; at?: string | null; event?: string | null; detail?: string | null } {
  const loser = (DECONFLICT_ARBITRATION.get(r) as { loser?: { next_trigger?: { kind: string; at?: string | null; detail?: string | null } | null } } | undefined)?.loser?.next_trigger
  if (loser) return loser
  if (r.providerKey === "compliance_gate" || r.providerKey === "consent_purpose_gate" || r.providerKey === "lead_channel_gate") return { kind: "event", event: "consent_recorded", detail: "a recorded consent / opt-in for this channel" }
  if (r.providerKey === "content_safety_gate" || r.providerKey === "autonomy_gate") return { kind: "human", detail: "a person revises or approves the message" }
  if (r.providerKey === "marketing_footer_gate") return { kind: "human", detail: "the sender's business name and postal address (and, for a brokerage, its License #) are on file and the recipient has a working unsubscribe link" }
  if (r.providerKey === "platform_publisher_gate") return { kind: "human", detail: "a member of the platform's staff sends it, to a prospective subscriber rather than a brokerage's contact or lead" }
  return { kind: "re_evaluate", detail: "the next send re-runs every gate on fresh facts" }
}

/**
 * A send whose ORIGIN was stated (params.origin): the pure sink rule (lib/kernel/action-ledger.ts ledgerToolCall) decides before
 * the dispatcher runs. HOLD / DENY → one decision row and a `sink_rule_gate` refusal (nothing else is reached); ALLOW → the dispatch
 * runs exactly as before, its own send row following. A replay of a keyed proposal never sends twice.
 */
async function originAtSink(params: DispatchActorContext, channel: "email" | "sms", run: () => Promise<DispatchResult>): Promise<DispatchResult> {
  const o = params.origin as NonNullable<DispatchActorContext["origin"]>
  const subject = params.contactId ? { type: "contact", id: params.contactId } : params.leadId ? { type: "lead", id: params.leadId } : { type: "brokerage", id: params.brokerageId }
  const r = await ledgerToolCall<DispatchResult>({
    brokerageId: params.brokerageId, action: `comms.${channel}.propose`, channel, actor: params.userId ? { type: "user", userId: params.userId } : { type: "system" },
    subject, riskClass: "COMMUNICATION", systemSource: params.systemSource ?? null, cycle: o.cycle ?? null, trustClass: o.trustClass ?? null,
    approvalBasis: o.sink?.verification?.kind === "authorized_human" ? "human_approval" : "policy_permitted", dependencies: [{ type: subject.type, id: subject.id, version: null }, ...(o.dependencies ?? [])],
    sink: o?.sink ?? null, detail: { held_send: heldSendEnvelope(params, channel) }, // 156M: a HOLD keeps what a person may later approve (approveHeldSend)
  }, run)
  if ("providerKey" in r) return r
  return { success: false, providerKey: "governance" in r ? "sink_rule_gate" : "action_ledger_gate", error: "governance" in r ? `${r.error} [${(r as { governance: { reason: string } }).governance.reason}]` : (r.error ?? "This proposal was already handled — not sent again.") }
}

// ─── THE PERSISTED SEND INTENT (wave 153, lane 153S — owner ruling B10) ─────────────────────────────────────────────────────
// A crash between the provider call and the settle used to leave the ledger row `proposed` forever (in flight to every later
// caller, settled by nobody) and, for a send with no cycle, UNKEYED — so nothing could ever reconcile or re-send it without
// risking a second message. Every governed email / SMS / mail send now carries, on its agent_action_ledger row written BEFORE
// the provider call: a STABLE idempotency key (caller's key → the ledger's own cycle derivation → the ambient intent of
// lib/outcomes/send-intent-scope.ts → a fresh per-call intent id), the tenant, the recipient ref, the channel, the policy key
// (ledger columns), a content digest, the provider account scope, and — where it fits — the REPLAY ENVELOPE recovery needs to
// re-send the SAME intent with the SAME key after a fresh pass through every gate below (redispatchSendIntent).
// Recovery itself lives on the existing unknown-settler: lib/outcomes/reconciliation-ledger.ts recoverOutcomeUnknownSends.

/** The send kinds whose intent can be replayed through this door. */
export type ReplayableSendKind = "email" | "sms" | "direct_mail"
export const SEND_INTENT_VERSION = 1
/** A replay envelope over this size is withheld (the row says so) and that intent can only be reconciled, never re-sent. */
export const SEND_INTENT_REPLAY_MAX_BYTES = 32_000

export interface SendIntentReplay {
  kind: ReplayableSendKind
  /** The dispatcher params minus `ledger` (rebuilt from `ledger` below + the row's key). */
  params: Record<string, unknown>
  ledger: Omit<NonNullable<DispatchActorContext["ledger"]>, "idempotencyKey">
}
export interface SendIntentRecord {
  v: number
  action: string
  channel: string
  content_digest: string
  provider_scope: { brokerage_id: string; team_id: string | null; user_id: string | null; send_as_user_id: string | null }
  cycle: string | null
  key_source: "caller" | "cycle" | "ambient" | "content" | "generated"
  replay: SendIntentReplay | null
  replay_withheld?: string
}

/** The ledger's own cycle derivation (lib/kernel/action-ledger.ts actionIdempotencyKey — module-private there; this is its
 *  byte-identical mirror, held equal by scripts/send-recovery-guard.ts against the ledger's real insert). */
export function ledgerKeyFromCycle(k: { brokerageId: string; subjectType: string; subjectId: string; action: string; cycle: string }): string {
  return [k.brokerageId, k.subjectType, k.subjectId, k.action, k.cycle].map((s) => String(s).trim()).join(":")
}

export function sendContentDigest(content: unknown): string {
  return createHash("sha256").update(JSON.stringify(content ?? null)).digest("hex")
}

/** A ledgered send's ActionContext WITH its persisted intent. Never mutates the caller's params.
 *  @proofSeam exported so scripts/send-recovery-guard.ts asserts key precedence, the envelope and the digest directly. */
export function intentLedgerContext(
  action: string, channel: string, params: DispatchActorContext & Record<string, unknown>, recipientRef: string | null,
  kind: ReplayableSendKind, content: unknown,
  /** 159E2: a content-addressed key for a COMMERCIAL email with no caller / cycle / ambient key (emailIntent). */
  contentKey?: string | null,
): ActionContext {
  const base = baseLedgerContextFor(action, channel, params, recipientRef)
  const callerKey = base.idempotencyKey?.trim() || null
  const cycleKey = !callerKey && base.cycle?.trim() && base.subject.id
    ? ledgerKeyFromCycle({ brokerageId: base.brokerageId, subjectType: base.subject.type, subjectId: base.subject.id, action, cycle: base.cycle })
    : null
  const ambient = !callerKey && !cycleKey ? ambientSendIntentKey(action) : null
  const contentAddressed = !callerKey && !cycleKey && !ambient && contentKey?.trim() ? contentKey.trim() : null
  const key = callerKey ?? cycleKey ?? ambient ?? contentAddressed ?? `intent:${action}:${randomUUID()}`
  const { ledger, ...rest } = params
  const { idempotencyKey: _dropped, ...ledgerRest } = ledger ?? {}
  void _dropped
  const replay: SendIntentReplay = { kind, params: rest as Record<string, unknown>, ledger: ledgerRest }
  let replayJson = ""
  try { replayJson = JSON.stringify(replay) } catch { replayJson = "" }
  const fits = replayJson.length > 0 && replayJson.length <= SEND_INTENT_REPLAY_MAX_BYTES
  const intent: SendIntentRecord = {
    v: SEND_INTENT_VERSION, action, channel,
    content_digest: sendContentDigest(content),
    provider_scope: {
      brokerage_id: params.brokerageId, team_id: params.teamId ?? null, user_id: params.userId ?? null,
      send_as_user_id: typeof params.sendAsAgentUserId === "string" ? params.sendAsAgentUserId : null,
    },
    cycle: base.cycle ?? null,
    key_source: callerKey ? "caller" : cycleKey ? "cycle" : ambient ? "ambient" : contentAddressed ? "content" : "generated",
    replay: fits ? (JSON.parse(replayJson) as SendIntentReplay) : null,
    ...(fits ? {} : { replay_withheld: replayJson ? `envelope ${replayJson.length} bytes > ${SEND_INTENT_REPLAY_MAX_BYTES}` : "envelope not serializable" }),
  }
  return { ...base, idempotencyKey: key, detail: { ...(base.detail ?? {}), send_intent: intent } }
}

/** What each channel's intent digests (the content a person would receive) — and, for mail, who wants the key back. */
type SendIntentSpec = { kind: ReplayableSendKind; content: unknown; onKey?: (key: string) => void; contentKey?: string | null; detail?: Record<string, unknown> }
function emailIntent(p: DispatchEmailParams, purpose?: EmailPrimaryPurpose): SendIntentSpec {
  const spec: SendIntentSpec = { kind: "email", content: { to: p.to, subject: p.subject, html: p.html, text: p.text ?? null, ics: p.icsAttachment?.content ?? null } }
  if (!purpose) return spec
  // 159E2 — A DUPLICATE MARKETING SEND IS RECONCILED, NOT REPEATED. A commercial email that arrives with no caller key, no cycle
  // and no ambient intent used to get a fresh random key per call, so a double-click, a retried cron tick or two workers on
  // one batch sent the same newsletter twice. Its key is now its content: tenant + recipient + digest of what they would
  // receive + the UTC day — the same message to the same person on the same day is ONE ledger claim (the second replays the
  // first's result: success, the same messageId, no provider call). A different issue, or the next day, is a new key.
  const contentKey = purpose.commercial
    ? `email-marketing:${p.brokerageId}:${String(p.to ?? "").trim().toLowerCase()}:${sendContentDigest(spec.content).slice(0, 32)}:${new Date().toISOString().slice(0, 10)}`
    : null
  const detail = { email_primary_purpose: { commercial: purpose.commercial, channel_purpose: purpose.channelPurpose, transactional_basis: purpose.transactionalBasis, why: purpose.why } }
  return { ...spec, contentKey, detail }
}
function smsIntent(p: DispatchSmsParams): SendIntentSpec {
  return { kind: "sms", content: { to: p.to, message: p.message } }
}
// ─── The mailed address (CASS) — the ONE paid Lob check, for leads and contacts (wave 160 TZC) ──
type AddressVerdict = "deliverable" | "undeliverable" | "no_verdict" | "unknown_bucket" | "claimed_elsewhere"

/** Buys at most ONE Lob verdict per (record, address): the action ledger's idempotency key is the claim, a concurrent or
 *  later caller reads the winner's verdict, and "no verdict" settles as a deferral so it may be asked again. A verdict is
 *  stamped on the row that holds the address (`stored`) and metered. */
async function buyAddressCheck(
  params: DispatchDirectMailParams,
  subject: { type: "lead" | "contact"; id: string },
  address: { line: string; line2?: string | null; city: string | null; state: string | null; zip: string | null },
  stored: { table: "leads" | "contacts"; id: string } | null,
  /** Filled with Lob's standardized address on a deliverable verdict — the piece prints THAT one. */
  corrected?: { patch?: Record<string, unknown> },
): Promise<AddressVerdict> {
  const line2 = address.line2?.trim() || ""
  const key = [[address.line, line2].filter(Boolean).join(" "), (address.zip ?? "").slice(0, 5)].join("|").trim().replace(/\s+/g, " ").toLowerCase()
  let spent = 0
  const claimKey = `address-check:${params.brokerageId}:${subject.id}:${createHash("sha256").update(key).digest("hex").slice(0, 32)}`
  await releaseStaleClaim(claimKey, ADDRESS_CHECK_LEASE_MS)
  return withActionLedger<AddressVerdict>(
    {
      brokerageId: params.brokerageId, action: "data.mailing_address.verify", actor: { type: "system" }, subject,
      channel: "direct_mail", systemSource: params.systemSource ?? "direct_mail_gate",
      idempotencyKey: claimKey,
    },
    async () => {
      const { verifyAddressViaLob } = await import("@/lib/external/lob-address-verify")
      const { data: lob, cost } = await verifyAddressViaLob({ primary_line: address.line, ...(line2 ? { secondary_line: line2 } : {}), city: address.city ?? undefined, state: address.state ?? undefined, zip_code: address.zip ?? undefined })
      const decision = interpretLobForGate(lob)
      spent = cost
      // METERED PER REQUEST, verdict or not (wave 160 TZC): Lob prices US verification per API request
      // (help.lob.com/address-verification/ready-to-start-av/av-pricing) and says of a 5xx or timeout only that it "may or may
      // not have received the request" (help.lob.com/developer-docs/error-reference) — no published waiver, so it is booked.
      if (cost > 0) {
        try {
          const { meterVendorSpend } = await import("@/lib/vendor-governance/meter-vendor")
          await meterVendorSpend({ vendorName: "lob", usageType: "address_verify", cost, brokerageId: params.brokerageId, systemSource: "direct_mail_gate", metadata: { [`${subject.type}Id`]: subject.id, result: decision.reason } })
        } catch { /* metering never breaks the send */ }
      }
      if (decision.action === "defer") return lob ? "unknown_bucket" : "no_verdict"
      // The unit is never lost: when Lob's standardized answer does not carry line 2, it stays on the address.
      const fixed = decision.patch.mailing_address as string | undefined
      if (line2 && fixed && !lob?.standardized?.secondary_line && !fixed.toLowerCase().includes(line2.toLowerCase())) decision.patch.mailing_address = `${fixed} ${line2}`
      if (corrected && decision.action === "proceed") corrected.patch = decision.patch
      if (stored) {
        const now = new Date().toISOString()
        const patch = { ...decision.patch, updated_at: now, ...(stored.table === "contacts" ? { mailing_address_verified_at: now } : {}) }
        const { error: lobGateErr } = await createServiceClient().from(stored.table).update(patch).eq("id", stored.id).eq("brokerage_id", params.brokerageId)
        if (lobGateErr) console.error(`[dispatch] Lob address-verify verdict NOT saved on ${stored.table}: ${lobGateErr.message}`)
      }
      return decision.action === "block" ? "undeliverable" : "deliverable"
    },
    {
      settle: (v) => v === "no_verdict" || v === "unknown_bucket"
        ? { status: "skipped", outcome: "deferred", costUsd: spent }
        : { status: "executed", outcome: v, provider: "lob", costUsd: spent },
      replay: (claim) => claim.kind === "replay" && (claim.entry.outcome === "deliverable" || claim.entry.outcome === "undeliverable")
        ? claim.entry.outcome
        : "claimed_elsewhere",
    },
  )
}

/** Longer than any Lob request lives: a claim older than this is a dead process's. */
const ADDRESS_CHECK_LEASE_MS = 5 * 60_000

/** What the sender reads on a held piece. */
function addressWaitWords(params: DispatchDirectMailParams, why: string): string {
  const precondition = retryPreconditionOf(params.metadata)
  const next = retriesItself(params.systemSource) || precondition?.kind === "caller_retries" ? ""
    : precondition ? ` It will be tried again automatically around ${nextDeferredRetryAt(new Date(), 1).toISOString().slice(11, 16)} UTC.`
    : " It is held for you — send it again from where it was made."
  return `${ADDRESS_WAIT_LABEL} — ${why}; nothing was mailed.${next}`
}

/**
 * Lob's "no" (or an address already ruled out) is REPAIRED, not waited on (owner OI-W160-15): one re-pull through the one
 * queue (contact: the signal; lead: queueLeadEnrichment), admitted by the repurchase guard once per window. While it is in
 * flight the piece is held; when nothing more can be bought a person gets ONE item per address, naming what was tried.
 */
export async function repairUndeliverableAddress(args: { brokerageId: string; contactId?: string | null; leadId?: string | null; addressLine: string | null }): Promise<DispatchResult> {
  const subjectId = (args.contactId ?? args.leadId) as string
  // The tenant is the gated dispatch context's, never the row's: a record that is not this tenant's is refused outright.
  const { data: own, error: ownError } = await createServiceClient().from(args.contactId ? "contacts" : "leads").select("id").eq("id", subjectId).eq("brokerage_id", args.brokerageId).maybeSingle()
  if (ownError || !own) return { success: false, providerKey: "contact_gate", error: "Record not found for this brokerage — nothing was mailed or looked up" }
  let pending = false
  let why = ""
  if (args.contactId) {
    const { triggerSignalRescrape } = await import("@/lib/lead-pipeline/contact-signal-rescrape")
    const task = (await triggerSignalRescrape({ contactId: args.contactId, brokerageId: args.brokerageId, signal: "address_undeliverable" })).tasks[0]
    pending = !!task?.ok
    why = task?.via === "already_enriched" ? "" : task?.error ?? task?.via ?? "no lookup ran"
  } else {
    const { queueLeadEnrichment } = await import("@/lib/enrichment/lead-enrichment-core")
    const { MAIL_ADDRESS_ENRICHMENT_TRIGGER } = await import("@/lib/enrichment/identifier-guard")
    const q = await queueLeadEnrichment({ leadId: subjectId, brokerageId: args.brokerageId, triggerType: MAIL_ADDRESS_ENRICHMENT_TRIGGER })
    pending = q.queued || q.reason === "already_queued"
    why = q.reason === "already_enriched" ? "" : ("error" in q ? q.error : null) ?? q.reason ?? ""
  }
  const held: DispatchResult = { success: false, providerKey: "address_repair_gate", deferred: true, error: "Lob says this address is undeliverable — it is being looked up again; nothing was mailed." }
  if (pending) return held
  const reason = why ? `Lob says undeliverable; no fresh lookup could run (${why}).` : "Lob says undeliverable; a fresh lookup found no other address."
  const svc = createServiceClient()
  const subject = `mail_address:${subjectId}`
  const line = String(args.addressLine ?? "").trim().toLowerCase()
  const { data: prior, error: priorError } = await svc.from("self_heal_events").select("detail").eq("brokerage_id", args.brokerageId).eq("subject", subject)
  if (priorError) console.error(`[dispatch] address escalation history unread for ${subject}: ${priorError.message}`)
  else if (!((prior ?? []) as Array<{ detail?: { address?: string } }>).some((e) => e.detail?.address === line)) {
    const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
    await recordSelfHeal(svc as never, {
      brokerageId: args.brokerageId, domain: "data_flow", subject, action: "none", outcome: "escalated",
      detail: { flow: "egress_rejected", connector: "lob", address: line, reason: `${reason} Correct or verify the address on the record.` },
    })
  }
  return { success: false, providerKey: "address_held_gate", error: `${reason} Correct or verify the address on the record; nothing was mailed.` }
}

/** A LEAD whose address a mail re-pull replaced has no verdict yet: it gets the one check instead of the flag refusal. */
export async function leadAwaitsRepairCheck(brokerageId: string, leadId: string, row: unknown): Promise<boolean> {
  const { MAIL_ADDRESS_ENRICHMENT_TRIGGER } = await import("@/lib/enrichment/identifier-guard")
  const r = row as MailingGateLead | null
  if (!r?.mailing_address || r.mailing_address_source === "lob_cass" || r.mailing_address_source === "lob_returned_to_sender") return false
  const { data, error } = await createServiceClient().from("lead_enrichment_queue").select("id").eq("brokerage_id", brokerageId).eq("lead_id", leadId).eq("trigger_type", MAIL_ADDRESS_ENRICHMENT_TRIGGER)
  return !error && (data ?? []).length > 0
}

/** Null = mail it. A CONTACT's mailed address needs a Lob verdict (on the contact row, the linked lead row that holds it,
 *  or bought now) and no verdict DEFERS. A LEAD with no contact keeps its own rule: checked once on the lead row, and a
 *  missing verdict proceeds on the flag the lead gate already required. */
async function mailedAddressGate(params: DispatchDirectMailParams, leadRow: MailingGateLead | null, corrected: { patch?: Record<string, unknown> }): Promise<DispatchResult | null> {
  const wait: DispatchResult = { success: false, providerKey: "address_check_gate", deferred: true, error: addressWaitWords(params, "no verdict yet") }

  if (!params.contactId) {
    const l = leadRow
    // Unverified here only when the lead gate let a repaired address through: then no verdict holds, as for a contact.
    const repaired = !!l && l.mailing_address_verified !== true
    if (!params.leadId || !l || !(repaired ? needsCassCheck(l, "contact") : needsCassCheck(l))) return null
    const verdict = await buyAddressCheck(params, { type: "lead", id: params.leadId },
      { line: l.mailing_address ?? "", city: l.mailing_city, state: l.mailing_state, zip: l.mailing_zip },
      { table: "leads", id: params.leadId }, corrected)
    if (verdict === "claimed_elsewhere" || verdict === "unknown_bucket" || (repaired && verdict === "no_verdict")) return wait
    if (verdict === "undeliverable") return repairUndeliverableAddress({ brokerageId: params.brokerageId, leadId: params.leadId, addressLine: l.mailing_address })
    return null
  }

  const svc = createServiceClient()
  const { data: contact, error: contactError } = await svc
    .from("contacts")
    .select("id, brokerage_id, mailing_address, mailing_city, mailing_state, mailing_zip, zip_code, mailing_address_verified, mailing_address_source")
    .eq("id", params.contactId)
    .maybeSingle()
  if (contactError) return wait
  const c = contact as (MailingGateLead & { brokerage_id: string | null; zip_code: string | null }) | null
  if (!c || c.brokerage_id !== params.brokerageId) {
    return { success: false, providerKey: "contact_gate", error: "Contact not found for this brokerage" }
  }

  const at = (line: string | null | undefined, zip: string | null | undefined) =>
    `${String(line ?? "").trim().replace(/\s+/g, " ").toLowerCase()}|${String(zip ?? "").trim().slice(0, 5)}`
  const mailed = at(params.mailingAddress, params.zip)

  // Which record holds the address being printed: the contact's own, else a lead linked to this contact.
  let row: MailingGateLead = { mailing_address: params.mailingAddress, mailing_city: params.city, mailing_state: params.state, mailing_zip: params.zip, mailing_address_verified: null, mailing_address_source: null }
  let stored: { table: "leads" | "contacts"; id: string } | null = null
  if (c.mailing_address && at(c.mailing_address, c.mailing_city || c.mailing_state || c.mailing_zip ? c.mailing_zip : c.zip_code) === mailed) {
    row = c
    stored = { table: "contacts", id: params.contactId }
  } else {
    const { data: leads, error: leadsError } = await svc
      .from("leads")
      .select("id, mailing_address, mailing_city, mailing_state, mailing_zip, mailing_address_verified, mailing_address_source")
      .eq("contact_id", params.contactId)
      .eq("brokerage_id", params.brokerageId)
    if (leadsError) return wait
    const hit = ((leads ?? []) as Array<MailingGateLead & { id: string }>).find((l) => at(l.mailing_address, l.mailing_zip) === mailed)
    if (hit) { row = hit; stored = { table: "leads", id: hit.id } }
  }

  // The re-pull is for the record that HOLDS the address — the linked lead when the contact carries none.
  const repair = () => repairUndeliverableAddress({ brokerageId: params.brokerageId, ...(stored?.table === "leads" ? { leadId: stored.id } : { contactId: params.contactId }), addressLine: params.mailingAddress })
  if (needsCassCheck(row, "contact")) {
    const verdict = await buyAddressCheck(params, { type: "contact", id: params.contactId },
      { line: params.mailingAddress, line2: params.mailingAddress2, city: params.city, state: params.state, zip: params.zip }, stored, corrected)
    if (verdict === "undeliverable") return repair()
    return verdict === "deliverable" ? null : wait
  }
  return row.mailing_address_verified === true ? null : repair()
}

function mailIntent(p: DispatchDirectMailParams, onKey: (key: string) => void): SendIntentSpec {
  return {
    kind: "direct_mail", onKey,
    content: { to: [p.recipientName, p.mailingAddress, p.mailingAddress2 ?? null, p.city, p.state, p.zip], piece: p.pieceType ?? "letter", template: p.templateId, back: p.backTemplateId ?? null, merge: p.mergeVars ?? {} },
  }
}

/** THE dispatcher's ledger context. With `intent` (every email / SMS / mail send) the row carries the persisted send intent
 *  and its stable key; `onKey` hands that key to the caller's own closure (the Lob Idempotency-Key) without shared state. */
function ledgerContextFor(
  action: string,
  channel: string,
  params: DispatchActorContext,
  recipientRef: string | null,
  intent?: SendIntentSpec,
): ActionContext {
  if (!intent) return baseLedgerContextFor(action, channel, params, recipientRef)
  const keyed = intentLedgerContext(action, channel, params as DispatchActorContext & Record<string, unknown>, recipientRef, intent.kind, intent.content, intent.contentKey ?? null)
  const ctx = intent.detail ? { ...keyed, detail: { ...(keyed.detail ?? {}), ...intent.detail } } : keyed
  if (intent.onKey && ctx.idempotencyKey) intent.onKey(ctx.idempotencyKey)
  SEND_LEDGER_CONTEXT.set(params, ctx)
  return ctx
}

/** A dispatch the LEDGER declined because an earlier attempt of the same intent is unresolved (unknown) or still claimed.
 *  Not a failure and not a send: the caller keeps its unit of work and re-asks after recovery has reconciled it.
 *  (The one predicate lives in the leaf lib/outcomes/send-intent-scope.ts so callers that must not load this module can use it.) */
export { isOutcomePendingRecovery } from "@/lib/outcomes/send-intent-scope"

/**
 * RECOVERY'S ONE RE-SEND DOOR. Re-dispatches a persisted intent with the SAME idempotency key — so the ledger's own guarded
 * re-claim (failed → proposed, attempts + 1) admits at most one worker, and the provider's Idempotency-Key (Lob) is the same —
 * through the SAME dispatcher, i.e. a FRESH pass through autonomy, suppression, consent, DNC, quiet hours, de-confliction,
 * content safety and budget. Called only by lib/outcomes/reconciliation-ledger.ts recoverOutcomeUnknownSends.
 */
export async function redispatchSendIntent(replay: SendIntentReplay | null, idempotencyKey: string): Promise<DispatchResult> {
  if (!replay || !idempotencyKey) return { success: false, providerKey: "send_recovery_gate", error: "no replay envelope / key on the intent — reconcile only" }
  const ledger = { ...(replay.ledger ?? {}), idempotencyKey }
  switch (replay.kind) {
    case "email": return dispatchEmail({ ...(replay.params as unknown as DispatchEmailParams), ledger })
    case "sms": return dispatchSms({ ...(replay.params as unknown as DispatchSmsParams), ledger })
    case "direct_mail": return dispatchDirectMail({ ...(replay.params as unknown as DispatchDirectMailParams), ledger })
    default: return { success: false, providerKey: "send_recovery_gate", error: `intent kind ${(replay as { kind?: string }).kind} is not replayable` }
  }
}

/** Lob's Idempotency-Key / metadata value for an intent key (Lob caps the header at 256 chars, a metadata value at 500). */
export function lobIntentKey(key: string): string {
  return key.length <= 256 ? key : createHash("sha256").update(key).digest("hex")
}

function dispatchLedgerHooks(costUsd: number | null, params?: object) {
  return {
    settle: (r: DispatchResult) => {
      const s = settleDispatchResult(r, costUsd)
      // 155R8: a refusing gate turns the claim's ALLOW into its own verdict (dispatch plane `gate` → DENY) with the typed reason and
      // next trigger — written on the SAME settle update (the claim's own detail, send intent included, is carried whole).
      const ctx = params ? SEND_LEDGER_CONTEXT.get(params) : undefined
      if (!ctx || r.success || !/_gate$/.test(r.providerKey)) return withDeconflictVerdict(s, params)
      const prior = (ctx.detail?.governance ?? {}) as Record<string, unknown>
      const arbitration = DECONFLICT_ARBITRATION.get(r) ?? null
      const refused = governanceRecord({
        plane: "dispatch", verdict: "gate", scope: { brokerageId: ctx.brokerageId, userId: ctx.actor.userId ?? null },
        actor: { type: ctx.actor.type, id: ctx.actor.managerKey ?? ctx.actor.userId ?? ctx.actor.agentId ?? null },
        entity: { type: ctx.subject.type, id: ctx.subject.id ?? null, version: null }, objective: ctx.action,
        policyConstraints: [`refused by ${r.providerKey}`], rationale: (r.error ?? r.providerKey).slice(0, 600),
        trustClass: (prior.trust_class as string | null) ?? ctx.trustClass ?? null, approvalBasis: (prior.approval_basis as string | null) ?? ctx.approvalBasis ?? null,
        dependencies: ctx.dependencies ?? null, nextTrigger: gateNextTrigger(r),
      })
      return { ...s, detail: { ...(ctx.detail ?? {}), refused_by: r.providerKey, governance: { ...(arbitration ? { ...refused, arbitration } : refused), ...deconflictVerdictPatch(params) } } }
    },
    replay: (claim: NonActingClaim): DispatchResult => replayDispatchResult(claim),
  }
}

// ─── Autonomy gate — enforce the Manager Trust posture on AUTONOMOUS sends ──────
// The single enforcement point for the certifiable-governance story: a manager may only
// send unattended within its proven trust boundary. Opt-in by managerKey (so existing
// callers are untouched); human-approved sends bypass; absence of a posture signal allows.
async function autonomyGate(args: {
  brokerageId: string
  managerKey?: ManagerKey | null
  humanApproved?: boolean
  systemSource?: string
  contactId?: string | null
  leadId?: string | null
  userId?: string | null
  channelPurpose?: string | null
}, channel?: "email" | "sms" | "direct_mail" | "video" | "portal" | "voice_drop" | "ai_call"): Promise<DispatchResult | null> {
  // Explicit managerKey wins; otherwise infer the owning manager from the systemSource so
  // existing autonomous senders are governed without rewiring. No manager ⇒ not gated.
  const managerKey = managerForDispatch(args.managerKey, args.systemSource)
  if (!managerKey) return null
  const humanApproved = args.humanApproved === true || args.systemSource === HUMAN_APPROVED_SYSTEM_SOURCE
  const effective = await resolveManagerAutonomy(args.brokerageId, managerKey)

  // ── ACCURACY GATE (round 36, accuracy-driven autonomy): an EXPLICIT 'autonomous' posture must
  // ALSO be backed by the domain's measured prediction-accuracy rail (lib/managers/accuracy-gate).
  // Below the bar the send stays supervised (held → approval queue) with the measured reason.
  // Consulted only for 'autonomous' + not-human-approved, so unconfigured managers and approved
  // sends are untouched; halts already resolved into `effective` above and are never overridden.
  // Fail-open on infra errors — a broken accuracy read never silently freezes outbound.
  let accuracyGate: { held: boolean; reason: string | null } | undefined
  if (effective === "autonomous" && !humanApproved) {
    try {
      const { loadAccuracyHoldForManager } = await import("@/lib/managers/accuracy-gate")
      // HOLD TELEMETRY (round 37): `record: true` arms the ledger write inside the
      // helper — every hold enforced here is ALSO appended to self_heal_events (the
      // budget-gate idiom: folds per domain into ONE Exception Center item; feeds the
      // manager-trust "autonomy throttled" rollup). Fire-and-forget, fail-open.
      accuracyGate = await loadAccuracyHoldForManager(args.brokerageId, managerKey, undefined, {
        record: true,
        systemSource: args.systemSource,
      })
    } catch { accuracyGate = undefined }
  }

  // AUTHORITY LADDER (wave 98, lane 98C): the tenant's rung for this agent kind — an autonomous send is
  // a COMMUNICATION and needs ≥3. Same cached row as the posture above; skipped for a human-approved send.
  const authorityLevel = humanApproved ? null : await resolveAgentAuthorityLevel(args.brokerageId, managerKey)
  // MACHINE ACTOR TO A CLIENT (wave 159 round QZ, lane QA; any posture since lane AU): the send needs a standing grant a person signed
  // (lib/kernel/approval-authority.ts machineGrantCoversSend) — asked only in that one case, and an unreadable grant says no.
  // "On its own" is read off the send's declared fields: a CLIENT (contactId, no leadId — lead-desk work keeps the tenant's AI
  // ISA rule), NOT a reply inside the person's own live thread (channelPurpose "conversation" — they wrote first), and NOT a
  // send that names the person initiating it (DispatchActorContext.userId, "the user initiating the dispatch").
  let machineSend: { toClient: boolean; standingGrant: boolean; grantNote: string | null } | null = null
  let coveringGrantId: string | null = null
  let coveringGrantMax: number | null = null
  const machineOnItsOwnToClient = !!args.contactId && !args.leadId && !args.userId && args.channelPurpose !== "conversation"
  // QA-20 / QA-21 (round QZ, lane AU): asked WHATEVER posture is recorded — a posture informs and never authorises
  // (autonomyDecision), so a send under an 'autonomous' setting needs the grant too, and the receipt below counts it against the
  // grant's daily cap like every other machine send under that grant.
  if (!humanApproved && MACHINE_ACTOR_MANAGERS.has(managerKey) && machineOnItsOwnToClient) {
    let covered: { covered: boolean; grantId: string | null; reason: string; maxPerDay?: number | null } = { covered: false, grantId: null, reason: "the standing grants could not be read" }
    try {
      const { machineGrantCoversSend } = await import("@/lib/kernel/approval-authority")
      // The client rides along so the grant's AUDIENCE is judged too (buyer / seller clients the signer named).
      covered = await machineGrantCoversSend(undefined, { brokerageId: args.brokerageId, channel: channel ?? "email", contactId: args.contactId ?? null })
    } catch { /* fail closed below */ }
    machineSend = { toClient: true, standingGrant: covered.covered, grantNote: covered.reason }
    coveringGrantId = covered.covered ? covered.grantId : null
    coveringGrantMax = covered.covered ? (covered.maxPerDay ?? null) : null
  }
  const decision = autonomyDecision({ managerKey, effective, humanApproved, accuracyGate, authorityLevel, machineSend })
  // THE GRANT'S DAILY CAP COUNTS THIS SEND (wave 159 round QZ, integration — independent review A, P1-A). The cap is read off
  // release receipts (lib/kernel/approval-authority.ts readMachineGrantFacts → releasedToday, action
  // MACHINE_GRANT_ACTIONS.release), and the held-draft release was their only writer, so a send this gate admitted under a grant
  // left none and the signed max_per_day never bound. The receipt is written BEFORE the send goes (a send that then fails is
  // still counted — the conservative side), and a receipt that cannot be written HOLDS the send: a cap that cannot be counted is
  // not a cap (fail closed, CLAUDE.md §4).
  // AND THE CAP IS COUNTED AFTER THE RECEIPT IS CLAIMED (wave 159 Dec 23 round B, lane MN2 — independent review A, P2-4): the
  // coverage read above saw today's EXECUTED releases, so N sends at once all saw room. Inside the claim (inserted 'proposed'
  // first), machineGrantReleaseWithinCap counts executed + in-flight releases under the grant, this one included; over the cap the
  // claim settles skipped and the send is held. Concurrent sends never exceed max_per_day.
  if (decision.allow && machineSend?.standingGrant && coveringGrantId) {
    let receipted = false
    let receiptError: string | null = null
    let capHeld: string | null = null
    try {
      const [{ withActionLedger }, { MACHINE_GRANT_ACTIONS, machineGrantReleaseWithinCap }] = await Promise.all([import("@/lib/kernel/action-ledger"), import("@/lib/kernel/approval-authority")])
      const grantId = coveringGrantId
      const now = new Date()
      const r = await withActionLedger({
        brokerageId: args.brokerageId, action: MACHINE_GRANT_ACTIONS.release, actor: { type: "manager", managerKey: "ai_isa" },
        subject: { type: "contact", id: args.contactId ?? null }, channel: channel ?? "email", systemSource: args.systemSource ?? null,
        idempotencyKey: `authority:machine_release:dispatch:${coveringGrantId}:${globalThis.crypto.randomUUID()}`,
        reasonCode: "SERVICE_NOTICE", reasonDetail: `AI ISA send to a client under standing grant ${coveringGrantId}`,
        detail: { grant_id: coveringGrantId, via: "dispatch", channel: channel ?? "email", purpose: "ai_isa", approved_by: null, max_per_day: coveringGrantMax },
      }, async (): Promise<{ ok: boolean; error?: string; capHeld?: boolean }> => {
        const cap = await machineGrantReleaseWithinCap(undefined, { brokerageId: args.brokerageId, grantId, maxPerDay: coveringGrantMax, now })
        return cap.ok ? { ok: true } : { ok: false, error: cap.reason, capHeld: true }
      }, {
        settle: (r) => (r.ok ? { status: "executed", outcome: "released_under_standing_grant" } : { status: "skipped", outcome: "daily_cap_reached" }),
        // The key is unique per send, so ANY non-acting claim means no receipt was written: a refusal says why; either way the
        // send is held, because a send the daily cap cannot count must not go.
        replay: (claim) => (claim.kind === "refused" ? { ok: false, error: claim.error } : { ok: false, error: "the receipt key was already taken" }),
      })
      receipted = r.ok
      if (!r.ok) receiptError = r.error ?? null
      if (!r.ok && (r as { capHeld?: boolean }).capHeld) capHeld = r.error ?? "the standing grant's daily cap is reached"
    } catch (e) { receipted = false; receiptError = e instanceof Error ? e.message : String(e) }
    if (capHeld) return { success: false, providerKey: "autonomy_gate", error: `Outbound held: ${capHeld} — the send waits for a person or for tomorrow` }
    if (!receipted) return { success: false, providerKey: "autonomy_gate", error: `Outbound held: the release receipt for the standing grant could not be written${receiptError ? ` (${receiptError})` : ""}, so its daily cap cannot be counted` }
    return null
  }
  if (decision.allow) return null
  return { success: false, providerKey: "autonomy_gate", error: `Outbound held: ${decision.reason}` }
}

/**
 * THE SAME AUTONOMY GATE for a machine message that is not carried by a channel dispatcher here — the AI ISA's in-app note to a
 * client's portal (app/actions/ai-isa/engage-contact.ts writes client_portal_messages itself). Wave 159 round QZ (lane QA): before
 * this, that note was the one AI ISA message to a client no gate saw. null = it may go; otherwise the held result, exactly as a
 * dispatcher would return it (providerKey "autonomy_gate").
 */
// QA-19 (round QZ, lane AU): and the AI ISA's VOICE DROP (lib/voicedrop/orchestrate-voicedrop-send.ts) — the same grant rule and
// the same daily cap (the receipt the gate writes counts it), so no machine channel to a client sits outside the grant.
export async function autonomyHoldFor(args: Parameters<typeof autonomyGate>[0], channel: "portal" | "voice_drop" | "ai_call"): Promise<DispatchResult | null> {
  return autonomyGate(args, channel)
}

interface DispatchResult {
  success: boolean
  providerKey: string
  messageId?: string
  error?: string
  /** Soft vendor-budget warning (≥80% of the monthly ceiling) — the send PROCEEDED. */
  budgetWarning?: string
  /** Wave 160 TZC: nothing was sent and nothing was ruled (no address verdict yet) — keep the unit of work and re-ask. */
  deferred?: boolean
}

// ─── Vendor-budget pre-flight — the platform-spend ceiling applied at the egress gate ──
// Mirrors the outbound-voice lane (lib/voice/twilio-outbound.ts, step 2): checkVendorBudget
// with the estimated cost of THIS send (cost-normalizer rates, kept in lockstep with the
// post-hoc metered figure), so Twilio SMS / SendGrid email / Lob mail get the same
// pre-spend cap that already protects D-ID / ElevenLabs / twilio-native voice.
//
// GOVERNANCE ORDER (deliberate): this runs AFTER every consumer-protection gate
// (autonomy, consent/suppression/DNC/quiet-hours, de-confliction, content safety) has
// passed and BEFORE the provider call — budget never masks a compliance refusal, and a
// compliance refusal never spends.
//
// FAIL-OPEN RULE (critical): if the budget CHECK ITSELF fails — table missing, query
// failure, module-load error — the send PROCEEDS and the failure is ledgered via
// recordSelfHeal. A broken budget system must never silence a consented client
// communication; only an AFFIRMATIVE over-ceiling verdict blocks.
export async function vendorBudgetPreflight(args: {
  brokerageId: string
  /** voice_drop: lib/voicedrop/orchestrate-voicedrop-send.ts asks THIS pre-flight before it synthesizes or places a drop (ruling 27). */
  channel: "email" | "sms" | "direct_mail" | "voice_drop"
  vendorKey: string
  /** Estimated USD cost of this send — keep in lockstep with the metered figure below. */
  addCost: number
  systemSource?: string
  /** LV-COMMS P2.6: the send goes out on a seat's or team's OWN connected account, which pays the carrier itself — the
   *  brokerage's vendor budget does not judge it. Subscription access is still required. */
  paidBySenderAccount?: boolean
}): Promise<{ refusal: DispatchResult | null; warning?: string }> {
  const channelLabel = args.channel.replace(/_/g, " ")

  // ── SUBSCRIPTION ACCESS + BUDGET — ONE ANSWER (wave 99A, LAW 2) ──────────────
  // This pre-flight used to ask checkVendorBudget alone, so a tenant whose
  // subscription had lapsed kept sending on the platform's vendor bill until a
  // human noticed. It now asks the ONE resolver (lib/billing/billing-access.ts
  // mayUseAndAfford), which composes the subscription answer with the SAME
  // checkVendorBudget it always used. The two halves keep DIFFERENT failure
  // contracts on purpose: the access half fails CLOSED (an unreadable
  // subscription is not a paying one), the budget half keeps its fail-open rule
  // below. The platform's own billing notices (BILLING_NOTICE_SOURCES — the
  // reminder that tells a lapsed tenant how to pay) ride 'billing.notice', which
  // is served whatever the subscription state.
  let verdict: import("@/lib/billing/billing-access").MayUseAndAffordDecision
  try {
    const { mayUseAndAfford, BILLING_NOTICE_SOURCES } = await import("@/lib/billing/billing-access")
    const capability = args.systemSource && BILLING_NOTICE_SOURCES.has(args.systemSource) ? "billing.notice" : "comms.send"
    verdict = await mayUseAndAfford({ brokerageId: args.brokerageId, capability, estCostUsd: args.addCost })
  } catch (e) {
    return { refusal: { success: false, providerKey: "billing_gate", error: `Outbound blocked: subscription access could not be checked (${(e as Error)?.message ?? "unknown"})` } }
  }
  if (!verdict.allowed && verdict.reason !== "vendor_budget_exhausted") {
    await recordBudgetLedgerEvent({
      brokerageId: args.brokerageId,
      subject: `subscription:${args.channel}:${args.brokerageId}`,
      outcome: "escalated",
      detail: {
        flow: "egress_subscription_blocked", channel: args.channel, connector: args.vendorKey,
        reason: `Your subscription does not currently cover ${channelLabel} sends — update billing to resume`,
        access_reason: verdict.reason,
        system_source: args.systemSource ?? "dispatch",
      },
    })
    return { refusal: { success: false, providerKey: "billing_gate", error: `Outbound blocked: subscription does not cover sends (${verdict.reason})` } }
  }

  if (args.paidBySenderAccount) return { refusal: null }

  try {
    const budget = {
      allowed: verdict.allowed,
      degraded: verdict.budgetDegraded === true,
      softWarning: verdict.softWarning === true,
      remaining: verdict.remainingBudget,
    }

    if (budget.degraded) {
      // The budget system couldn't answer (ledger read failed) — FAIL OPEN: proceed,
      // and record the breakage so it's a visible fact, never a silent hole.
      void recordBudgetLedgerEvent({
        brokerageId: args.brokerageId,
        subject: `budget_check:${args.brokerageId}`,
        outcome: "failed",
        detail: {
          flow: "vendor_budget_check_error", channel: args.channel, connector: args.vendorKey,
          reason: "Vendor-budget pre-flight could not read the spend ledger — send proceeded (fail-open)",
          system_source: args.systemSource ?? "dispatch",
        },
      })
      return { refusal: null }
    }

    if (!budget.allowed) {
      // Refusal ledger — an 'escalated' self_heal_events row is what the broker's
      // Exception Center folds into its OPEN list (the same rail the Lob no-address
      // refusal rides). The subject collapses per channel+brokerage so a burst of
      // blocked sends is ONE open exception, not a flood. PRIVACY: `reason` is
      // brokerage-visible — no dollar amounts or vendor names in it; the numbers
      // ride in separate (non-rendered) detail keys for platform staff.
      await recordBudgetLedgerEvent({
        brokerageId: args.brokerageId,
        subject: `budget:${args.channel}:${args.brokerageId}`,
        outcome: "escalated",
        detail: {
          flow: "egress_budget_blocked", channel: args.channel, connector: args.vendorKey,
          reason: `Monthly platform usage limit reached — ${channelLabel} sends are paused until the limit resets`,
          remaining_usd: budget.remaining,
          system_source: args.systemSource ?? "dispatch",
        },
      })
      return {
        refusal: {
          success: false,
          providerKey: "budget_gate",
          error: `Outbound blocked: monthly platform usage limit reached — ${channelLabel} send paused until the limit resets`,
        },
      }
    }

    return {
      refusal: null,
      warning: budget.softWarning
        ? "Approaching the monthly platform usage limit — this send proceeded; outbound may pause if the limit is reached"
        : undefined,
    }
  } catch {
    // FAIL-OPEN RULE: an error thrown by the check itself never blocks the send.
    void recordBudgetLedgerEvent({
      brokerageId: args.brokerageId,
      subject: `budget_check:${args.brokerageId}`,
      outcome: "failed",
      detail: {
        flow: "vendor_budget_check_error", channel: args.channel, connector: args.vendorKey,
        reason: "Vendor-budget pre-flight threw — send proceeded (fail-open)",
        system_source: args.systemSource ?? "dispatch",
      },
    })
    return { refusal: null }
  }
}

/** Best-effort append to the self-heal ledger — ledgering never blocks or fails a dispatch. */
async function recordBudgetLedgerEvent(evt: {
  brokerageId: string
  subject: string
  outcome: "failed" | "escalated"
  detail: Record<string, unknown>
}): Promise<void> {
  try {
    const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
    const svc = createServiceClient()
    await recordSelfHeal(svc, {
      brokerageId: evt.brokerageId,
      domain: "data_flow",
      subject: evt.subject,
      action: "none",
      outcome: evt.outcome,
      detail: evt.detail,
    })
  } catch { /* the dispatch result is the record of truth */ }
}

// ─── De-Conflict helper — single chokepoint for over-touch suppression ──────
// Runs the De-Conflict Engine and converts a suppression decision into a
// DispatchResult that callers can return as-is. Every call writes an audit
// row to deconflict_suppression_log (m113) regardless of outcome.
async function deconflictGate(args: {
  brokerageId:   string
  channel:       DeconflictChannel
  contactId?:    string | null
  leadId?:       string | null
  recipientEmail?: string | null
  recipientPhone?: string | null
  systemSource?: string; /** WAVE 156 (156M): the send's params object — its receipt (the ledger row) carries this verdict. */ receipt?: object
}): Promise<DispatchResult | null> {
  if (!args.contactId && !args.leadId && !args.recipientEmail && !args.recipientPhone) return null
  // 155B3 request 2 (done by 155R8): the requesting manager is named, so the verdict's loser is a manager, not null.
  const d = await evaluateDeconflict({ ...args, requestingManager: managerForDispatch(null, args.systemSource) })
  if (args.receipt) rememberDeconflictVerdict(args.receipt, d, args.channel, managerForDispatch(null, args.systemSource) ?? null); if (d.allowed) return null
  const refusal: DispatchResult = {
    success:     false,
    providerKey: DECONFLICT_GATE_KEY,
    error:       `Outbound deferred: ${d.reason}`,
  }
  if (d.arbitration) DECONFLICT_ARBITRATION.set(refusal, d.arbitration)
  return refusal
}

// ─── CHANNEL PURPOSE — one vocabulary for every channel ───────────────────────

/** Why a message is sent. The email assembler's vocabulary (assemble-email.ts), shared by SMS since wave 148Z (§6). */
export type ChannelPurpose = 'conversation' | 'campaign' | 'update' | 'transactional'

/** PURE. The caller's explicit purpose, else the systemSource inference the email path always used. */
export function channelPurposeFor(p: { channelPurpose?: ChannelPurpose; systemSource?: string; campaignPurpose?: CampaignPurpose }): ChannelPurpose {
  return p.channelPurpose ??
    (campaignPurposeFor({ campaignPurpose: p.campaignPurpose }) ? "campaign"
    : p.systemSource?.includes("campaign")        ? "campaign"
    : p.systemSource?.includes("nurture")        ? "update"
    : p.systemSource?.includes("transactional")  ? "transactional"
    : "conversation")
}

/**
 * PURE. WAVE 157 (lane 157R.1, owner ruling D11 + integrator round 2): the purpose a TEXT is judged under. The caller's stated
 * purpose, else "campaign" — an UNSTATED purpose is NEVER the permissive one (it needs the consent a promotional send needs; a
 * signed representation agreement does not stand in for it). The systemSource inference above stays the EMAIL assembler's
 * (footer / unsubscribe), not a consent decision. Every production SMS caller states its purpose (scripts/wave157-r1-guard.ts
 * enumerates them); a new caller that forgets is treated as promotional, never as a conversation.
 */
export function smsChannelPurpose(p: { channelPurpose?: ChannelPurpose; systemSource?: string; campaignPurpose?: CampaignPurpose }): ChannelPurpose {
  // WAVE 159 (lane 159I): a TYPED campaign purpose — stated, or named by the system source its rule lists (campaign-purpose.ts) —
  // is a campaign whatever purpose the caller states beside it. A thank-you note (system source thank_you_note → lifetime touch)
  // stated `conversation` and so skipped the consent-purpose gate below; a lifetime touch, a review request or a property alert
  // now always meets the real consent gate its rule names. An untyped send keeps its stated purpose, else campaign (157R.1).
  if (campaignPurposeFor(p)) return "campaign"
  return p.channelPurpose ?? "campaign"
}

// ─── CAMPAIGN PURPOSE — the typed refinement of `campaign` (WAVE 158, lane 158I) ─────────────────────────────────────────────
// The rule set lives in lib/providers/campaign-purpose.ts (PURE — no server-only import), moved there in the 158I follow-up so
// the review engine (lib/reputation/review-ask.ts) can consult the ONE reply hold outside the server runtime. Re-exported here, the
// same objects, for every importer of this gate.
export { CAMPAIGN_PURPOSES, CAMPAIGN_PURPOSE_RULES, campaignPurposeFor, campaignPurposeReplyHold, readLastInboundReply } from "./campaign-purpose"
export type { CampaignPurpose, CampaignPurposeRule } from "./campaign-purpose"

// ─── EMAIL ────────────────────────────────────────────────────────────────────

export interface DispatchEmailParams extends DispatchActorContext {
  /**
   * The sender. OPTIONAL on purpose: undefined means "resolve it downstream",
   * and sendEmail then walks the tenant credential / platform env cascade and
   * REFUSES if neither yields a real address. A caller that cannot establish a
   * sender must pass undefined rather than a placeholder — `params.from ||
   * SENDGRID_FROM_EMAIL` means a caller's guess would otherwise beat the
   * brokerage's own configured, verified from-address (lib/providers/outbound-sender).
   */
  from?: string
  to: string
  subject: string
  html: string
  text?: string
  /**
   * Override the channelPurpose passed to assembleEmail().
   * When omitted, purpose is inferred from systemSource.
   * Always set this explicitly when the caller knows the intent.
   */
  channelPurpose?: ChannelPurpose
  /** Where a reply goes (default: the resolved sender's person or brokerage). */
  replyTo?: string
  /**
   * SEND AS THIS AGENT (users.id) — deliver through their own connected
   * Gmail/Outlook mailbox when one exists, so the message arrives FROM the
   * agent and the client can simply hit reply.
   *
   * `lib/providers/messaging:sendEmail` has supported this since it was written
   * (`agentUserId`, tier 1, falling through to SendGrid on `no_personal_account`)
   * — but this dispatcher NEVER PASSED IT. So the one canonical governed egress
   * could not produce an agent-identity send at all: every dispatchEmail landed
   * on the tenant/platform from-address no matter whose message it was.
   *
   * OPT-IN, not inferred from `userId`. A newsletter or bulk campaign that
   * happens to carry an actor's userId must NOT start leaving that person's
   * personal mailbox; only a caller that means "this is a 1:1 message from this
   * human" sets it.
   */
  sendAsAgentUserId?: string
  /**
   * Optional calendar invite (wave 75 — listing appointments). Forwarded to
   * lib/providers/messaging:sendEmail, which attaches it as text/calendar and
   * skips the personal-mailbox tier for it (see icsAttachment's own doc there).
   * Lives on the GOVERNED dispatcher so the appointment emails never bypass
   * the egress gate (scripts/egress-send-guard-simulator.ts).
   */
  icsAttachment?: { filename: string; content: string }
  metadata?: Record<string, unknown>
  /**
   * WAVE 159 (159E2): this email carries promotional content (an offer, a listing pitch, a "while you're here" block). A
   * transactional message that sets this — or whose html marks a block with PROMOTIONAL_BLOCK_ATTR (campaign-purpose.ts) — is judged by its PRIMARY
   * purpose: marketing. It then needs the full marketing footer and honours every opt-out.
   */
  promotionalContent?: boolean
}

// 159E2: the PRIMARY purpose decides the footer (unsubscribe, sender, postal address, advertisement label, License #), the
// opt-out reach and the duplicate key — classified before anything runs. dispatchEmail runs the ONE channel-purpose inference
// (channelPurposeFor — the same one dispatchSms uses) and hands it here; the classifier adds only what that inference cannot
// see (lib/providers/campaign-purpose.ts: the transactional registry, a marked promotional block). No second spelling.
// A helper, not inline, so dispatchEmail's head stays the forwarder + the action-ledger wrapper (action-ledger-guard and
// notification-fanout-simulator read that head; inlining this block pushed the wrapper out of their window).
function emailPrimaryPurposeOf(params: DispatchEmailParams, inferred: ChannelPurpose): EmailPrimaryPurpose {
  return classifyEmailPrimaryPurpose({
    channelPurpose: params.channelPurpose, inferred, campaignPurpose: params.campaignPurpose,
    systemSource: params.systemSource, html: params.html, promotionalContent: params.promotionalContent,
  })
}

/**
 * WAVE 159 (lane 159E2 resume — owner ruling OC-21): THE PUBLISHER'S DOOR. A send whose systemSource is the platform's own
 * (campaign-purpose.ts PLATFORM_EMAIL_SOURCES) is VIPAgents.ai's email, whichever brokerage carries it as a delivery key. Refused,
 * failing closed:
 *   · a platform email to a recipient named as a brokerage's CONTACT or LEAD — the platform mails prospective subscribers, never a
 *     tenant's people;
 *   · a platform email from an actor who is not platform staff (users.platform_role, the one roster) — a tenant cannot publish as
 *     the platform; an unreadable role is a refusal;
 *   · a platform MARKETING email to an address that unsubscribed from the platform's email (platform_prospects.details.email_opt_out,
 *     the platform's own opt-out — lib/platform/prospect-capture.ts); an unreadable record is a refusal.
 * And the converse bypass: platform STAFF sending a marketing email to a bare address under a tenant label is held to the same
 * platform opt-out — changing the publisher label does not side-step it. A tenant's OWN mail is not bound by the platform's opt-out
 * (a different sender — the two systems never read each other's people); its own opt-outs bind whoever sends (checkSuppression).
 */
async function emailPublisherRefusal(params: DispatchEmailParams, purpose: EmailPrimaryPurpose, publisher: EmailPublisher): Promise<DispatchResult | null> {
  const refuse = (error: string, providerKey = "platform_publisher_gate"): DispatchResult => ({ success: false, providerKey, error })
  if (publisher === "platform" && (params.contactId || params.leadId)) return refuse("Not sent: the platform's own email goes to a prospective subscriber, never to a brokerage's contact or lead.")
  if (publisher === "tenant" && (!purpose.commercial || params.contactId || params.leadId)) return null
  const svc = createServiceClient()
  const actorIsStaff = async (): Promise<boolean | null> => {
    if (!params.userId) return false
    const { data, error } = await svc.from("users").select("platform_role").eq("id", params.userId).maybeSingle()
    if (error) { console.error(`[Dispatch] platform role read refused for ${params.userId}: ${error.message}`); return null }
    const { isPlatformStaffRole } = await import("@/lib/platform/platform-staff-roster")
    return isPlatformStaffRole((data as { platform_role?: string | null } | null)?.platform_role ?? null)
  }
  if (publisher === "platform") {
    const staff = await actorIsStaff()
    if (staff === null) return refuse("Not sent: we could not confirm the sender is on the platform's staff. Try again in a moment.")
    if (!staff) return refuse("Not sent: only the platform's own staff can send the platform's email.")
    if (!purpose.commercial) return null
  }
  const { readProspectEmailOptOut } = await import("@/lib/platform/suppression-list")
  const optedOut = await readProspectEmailOptOut(svc, params.to)
  if (optedOut === false) return null
  if (publisher === "tenant") {
    const staff = await actorIsStaff()
    if (staff === false) return null
    if (staff === null) return refuse("Not sent: we could not confirm who is sending this marketing email. Try again in a moment.")
  }
  return optedOut === null
    ? refuse("Not sent: we could not read whether this person unsubscribed from the platform's email. Try again in a moment.")
    : refuse("Outbound blocked: this person unsubscribed from the platform's marketing email.", "compliance_gate")
}

export async function dispatchEmail(params: DispatchEmailParams): Promise<DispatchResult> {
  // 155R8: a stated origin passes the sink rule first; the dispatcher then re-enters with the SAME params (a forwarder — the WHY is the caller's).
  if (params.origin) { const forwarded: DispatchEmailParams = { ...params, origin: null }; return originAtSink(params, "email", () => dispatchEmail(forwarded)) }
  const purpose = emailPrimaryPurposeOf(params, channelPurposeFor(params))
  return withActionLedger(ledgerContextFor("comms.email.send", "email", params, params.to, emailIntent(params, purpose)), async () => {
  // The body runs inside the action ledger (claim → gates + send → settle). Not re-indented on purpose.
  // ── AUTONOMY GATE: hold an autonomous send from a manager outside its trust boundary ──
  const autonomyHeld = await autonomyGate(params, "email")
  if (autonomyHeld) return autonomyHeld
  // ── COMPLIANCE GATE: Check if contact is eligible for outbound ───────────────
  if (params.contactId || params.leadId) {
    const recipientId = params.contactId || params.leadId

    // Final straggler gate (1/2): comprehensive suppression check — contact flags
    // (email_unsubscribed + legacy email_opt_out) AND contact_suppression_list,
    // brokerage-scoped. The contact-flag-only gate below misses list-only entries.
    const suppression = await checkSuppression({
      brokerageId: params.brokerageId,
      contactId: params.contactId ?? null,
      // 159G: a lead-keyed e-mail is judged on the lead's own provenance by the inferred-identity outreach policy.
      leadId: params.contactId ? null : (params.leadId ?? null),
      email: params.to ?? null,
      phone: null,
      channel: "email",
      // 159E2: a VERIFIED transactional email is not bound by a MARKETING unsubscribe (CAN-SPAM); every other row still binds.
      transactionalBasis: purpose.transactionalBasis,
    })
    if (suppression.suppressed) {
      console.warn(`[Dispatch] Email blocked for ${recipientId}: ${suppression.reason}`)
      return {
        success: false,
        providerKey: "compliance_gate",
        error: `Outbound blocked: ${suppression.reason}`,
      }
    }

    // Declared at their first use (159E2): the recipient read below is the first thing that needs the client or the table.
    const supabase = await createServiceClient()
    const table = params.contactId ? "contacts" : "leads"
    const { data: recipient, error: recipientError } = await supabase
      .from(table)
      .select("*")
      .eq("id", recipientId)
      .maybeSingle()

    if (!recipientError && recipient) {
      const complianceResult = await evaluateOutboundCompliance({
        contact: recipient,
        channel: "email",
        content: params.subject,
        actorContext: {
          brokerageId: params.brokerageId,
          // ONE ISA predicate (lib/kernel/action-ledger.ts isAiIsaSystemSource — ghost_recovery and
          // lead_action_plan are the ISA too); a HUMAN-approved draft keeps the human (wave 101C).
          actorType: isAiIsaSystemSource(params.systemSource) && params.humanApproved !== true ? "ai_isa" : "system",
          userId: params.userId,
        },
        transactionalEmailBasis: purpose.transactionalBasis,
      })

      if (!complianceResult.allowed) {
        console.warn(
          `[Dispatch] Email blocked for ${recipientId}: ${complianceResult.primaryReason}`
        )
        return {
          success: false,
          providerKey: "compliance_gate",
          error: `Outbound blocked: ${complianceResult.primaryReason}`,
        }
      }
    }

    // ── WAVE 158 (158J) — A CAMPAIGN EMAIL READS THE RECORD'S WITHDRAWALS ───────────────────────────────────────────────
    // The ONE promotional-contact decision (require-contact-consent.ts decidePromotionalContact), revocation half: a global
    // opt-out (`opt_out_channels` 'all'), a withdrawn email consent, or an unreadable record stops a campaign email. Whether an
    // email campaign also needs an affirmative opt-in is the owner's question (CAN-SPAM is an opt-out regime) — not decided here.
    if (params.contactId && purpose.channelPurpose === "campaign") {
      const { readPromotionalContactDecision } = await import("@/lib/kernel/compliance/require-contact-consent")
      const emailDecision = await readPromotionalContactDecision(supabase, { brokerageId: params.brokerageId, contactId: params.contactId, channel: "email", promotional: false })
      if (!emailDecision.allowed) {
        console.warn(`[Dispatch] campaign email blocked for ${recipientId}: ${emailDecision.basis}`)
        return { success: false, providerKey: "consent_purpose_gate", error: `Outbound blocked: ${emailDecision.reason}` }
      }
    }

    // ── De-Conflict gate (over-touch suppression) ────────────────────────────
    const deferred = await deconflictGate({
      brokerageId:    params.brokerageId,
      channel:        "email",
      contactId:      params.contactId ?? null,
      leadId:         params.leadId ?? null,
      recipientEmail: params.to ?? null,
      systemSource:   params.systemSource, receipt: params,
    })
    if (deferred) return deferred
  } else if (params.to) {
    // C16 (wave 148, lane 148B): A SEND KEYED ONLY BY THE ADDRESS still reads the ONE suppression list. This gate used to run
    // only when the caller named a contact or a lead, so an email to an address someone had unsubscribed (a list row keyed by
    // email — the STOP / unsubscribe writers key rows by the address too) went out whenever the caller omitted the id.
    const byAddress = await checkSuppression({ brokerageId: params.brokerageId, contactId: null, email: params.to, phone: null, channel: "email", transactionalBasis: purpose.transactionalBasis })
    if (byAddress.suppressed) {
      console.warn(`[Dispatch] Email blocked for ${params.to}: ${byAddress.reason}`)
      return { success: false, providerKey: "compliance_gate", error: `Outbound blocked: ${byAddress.reason}` }
    }
  }

  // ── 159E2 (resume — OC-21): WHOSE email this is, and the platform publisher's door (emailPublisherRefusal) — after every
  // recipient opt-out above (which binds whoever publishes), before the provider is chosen or the body assembled ──────────────
  const publisher = emailPublisherFor(params)
  const publisherRefused = await emailPublisherRefusal(params, purpose, publisher)
  if (publisherRefused) return publisherRefused

  const { providerKey } = await resolveProvider({
    providerType: "email",
    actorContext: {
      userId: params.userId ?? params.brokerageId,
      brokerageId: params.brokerageId,
      teamId: params.teamId,
    },
  })

  // ── Kernel OS: assemble body → signature → unsubscribe → legal ─────────────
  // Prefer an explicit channelPurpose from the caller; fall back to systemSource inference — ONE inference for every
  // channel (channelPurposeFor, below; wave 148Z moved it out of this body so SMS reads the same vocabulary, §6).
  // 159E2: the PRIMARY-purpose verdict (classifyEmailPrimaryPurpose) — the stated purpose unless the content or the kind of send
  // says it is marketing (a newsletter, a drip, a promo block inside a transaction notice).
  const channelPurpose: ChannelPurpose = purpose.channelPurpose

  // IDENTITY CLASS. assembleEmail looks up `users` by this id to run the
  // signature waterfall (user → team → brokerage). params.agentId is an
  // AGENTS id, so passing it matched no users row: tiers 1 and 2 were skipped
  // and every such send silently fell through to the BROKERAGE signature —
  // exactly the fallback-to-brokerage the OS is not supposed to have. The
  // third branch was worse still: a brokerages id passed as a users id.
  // Nothing is lost by dropping it, because assembleEmail reaches the
  // brokerage tier on its own from the brokerageId argument below.
  const signatureUserId =
    params.userId ??
    (params.agentId
      ? await resolveUserIdForAgentRecord(createServiceClient(), params.agentId)
      : null)

  const built = await assembleEmail({
    bodyHtml:       params.html ?? "",
    bodyText:       params.text,
    userId:         signatureUserId ?? "",
    brokerageId:    params.brokerageId,
    // 159E2: the contact and the lead travel separately — a lead's footer carries a signed credential, not its id in a
    // contacts-shaped slot — and the address is the credential of last resort for an address-only marketing send.
    contactId:      params.contactId ?? null,
    leadId:         params.contactId ? null : (params.leadId ?? null),
    recipientEmail: params.to ?? null,
    commercial:     purpose.commercial,
    // 159E2 (follow-up): what a recorded consent must cover to excuse the "Advertisement" label — the campaign purpose's own
    // consent purpose (CAMPAIGN_PURPOSE_RULES), else the broad real-estate grant.
    consentPurpose: (() => { const typed = campaignPurposeFor(params); return typed ? CAMPAIGN_PURPOSE_RULES[typed].consentPurpose : "real_estate_services" })(),
    channelPurpose,
    // 159E2 (resume — OC-21): the platform's own email carries the platform's identity, never the delivery brokerage's.
    publisher,
  }).catch((e: unknown) => {
    console.error(`[Dispatch] email assembly failed (${purpose.commercial ? "marketing send refused" : "raw body sent"}): ${e instanceof Error ? e.message : String(e)}`)
    return null
  })

  // ── 159E2 — THE MARKETING FOOTER GATE: a commercial email without a complete, working footer does not go ─────────────────
  // CAN-SPAM: a working opt-out, the sender's identity, a valid physical postal address, and identification as an advertisement
  // unless a recorded consent excuses it; the brokerage of record's License # (follow-up); RFC 8058 + the Gmail / Yahoo bulk-
  // sender rule: a one-click List-Unsubscribe. Enforced HERE, once, for every template — not trusted to each sender. Fails
  // closed: an assembly that threw, or a footer missing any part, is a refusal that names what is missing in plain English.
  if (purpose.commercial && (!built || built.footer.missing.length > 0)) {
    const lacking = built ? built.footer.missing.join("; ") : "the email footer could not be built"
    console.warn(`[Dispatch] marketing email refused for ${params.to}: ${lacking}`)
    return { success: false, providerKey: "marketing_footer_gate", error: `Not sent: a marketing email must carry a working unsubscribe link, the sender's name and postal address${publisher === "platform" ? "" : ", and the brokerage's License #"} — missing ${lacking}.` }
  }
  const assembled = built ?? {
    html:                 params.html ?? "",
    text:                 params.text ?? "",
    headers:              {} as Record<string, string>,
  }

  // ── FAIR-HOUSING CONTENT BACKSTOP — re-scan the FINAL assembled content at the chokepoint.
  const fhEmail = await contentSafetyBackstop({
    brokerageId: params.brokerageId, channel: "email",
    parts: [params.subject, assembled.text, params.text, assembled.html],
    isAutonomous: isAutonomousSend(params), contactId: params.contactId ?? null,
    actorUserId: params.userId ?? null, systemSource: params.systemSource, humanApproved: params.humanApproved === true,
  })
  if (fhEmail.blocked) return { success: false, providerKey: "content_safety_gate", error: `Outbound blocked: ${fhEmail.reason}` }

  // ── VENDOR-BUDGET PRE-FLIGHT — after every consumer-protection gate, before the
  //    provider call. addCost matches the $/email figure metered below. Fail-open.
  const emailBudget = await vendorBudgetPreflight({
    brokerageId: params.brokerageId,
    channel: "email",
    vendorKey: "sendgrid",
    addCost: normalizeVendorCost("sendgrid", 1),
    systemSource: params.systemSource,
  })
  if (emailBudget.refusal) return emailBudget.refusal

  let result: DispatchResult

  // ONE provider call for both branches. `providerKey` still records which
  // provider the cascade selected; the SMTP-relay branch is not wired yet and
  // falls through to the same sender, so duplicating the call only made it
  // possible for the two copies to drift (and one of them already had).
  //
  // `agentUserId` is what makes an agent-identity send possible at all — see
  // DispatchEmailParams.sendAsAgentUserId. `raw.provider` is the provider that
  // ACTUALLY sent (gmail / outlook / sendgrid), which is not necessarily the one
  // the cascade selected, so it wins in the reported providerKey.
  {
    const raw = await messagingSendEmail({
      from:        params.from,
      // F7: the tenant and the person this mail speaks for (the signature's own), for the verified-sender cascade. The
      // platform's own mail carries no tenant identity.
      // The agent's own sender only when the send ASKS for it (sendAsAgentUserId) — never guessed from who triggered it (F7).
      ...(publisher === "platform" ? {} : { brokerageId: params.brokerageId, senderUserId: params.sendAsAgentUserId ?? null, senderTeamId: params.teamId }),
      replyTo: params.replyTo,
      to:          params.to,
      subject:     params.subject,
      html:        assembled.html,
      text:        assembled.text,
      agentUserId: params.sendAsAgentUserId,
      icsAttachment: params.icsAttachment,
      // C16 (wave 148): the List-Unsubscribe / List-Unsubscribe-Post headers assembleEmail built for a non-transactional
      // send — the mailbox provider's own one-click unsubscribe (CAN-SPAM's "easy way out", RFC 8058).
      headers: assembled.headers,
    })
    result = {
      success: raw.success,
      providerKey: raw.provider ?? providerKey,
      // THE EVIDENCE OF A SEND. This was dropped on the floor: the email branch
      // returned no messageId at all, so no caller could ever record WHICH
      // message the provider accepted — the SMS and direct-mail branches both
      // carry their provider reference and this one did not.
      messageId: raw.providerMessageId ?? undefined,
      error: raw.error,
      budgetWarning: emailBudget.warning,
    }
  }

  // ── OUTCOME RECONCILIATION: open a PENDING claim, not a fact (wave 145, lane 145Z — lane 145I's open loop
  // `outcome-claim-missing:email`). SendGrid's 202 says "accepted", not "delivered"; the claim is opened against the
  // X-Message-Id it returned, and the EXISTING SendGrid Event Webhook (app/api/webhooks/sendgrid-events) proves or
  // contradicts it through the same ledger SMS and direct mail use (lib/outcomes/reconciliation-ledger.ts). Only a send
  // SendGrid carried is claimed: an agent-mailbox send (gmail / outlook) emits no SendGrid events, so a claim on it could
  // never be proven. Fire-and-forget: a ledger failure must never fail a send that already happened.
  if (result.success && result.messageId && result.providerKey === "sendgrid") {
    const providerRef = result.messageId
    void (async () => {
      const { recordOutcomeClaim } = await import("@/lib/outcomes/reconciliation-ledger")
      // WAVE 159 (159K2 follow-up 2): a campaign message's claim names its campaign, so the campaign's delivered number is
      // COUNTED from the provider's confirmations (lib/outcomes/reconciliation.ts emailClaimEntity) — the sender no longer writes it.
      const { emailClaimEntity } = await import("@/lib/outcomes/reconciliation")
      await recordOutcomeClaim({
        brokerageId: params.brokerageId,
        channel: "email",
        providerRef,
        claimedStatus: "processed",
        ...emailClaimEntity(params),
        contactId: params.contactId ?? null,
        leadId: params.leadId ?? null,
        claimedByManager: "campaign_orchestrator",
      })
    })().catch(() => {})
  }

  // Record usage — fire and forget (non-blocking) — ONLY for a send the provider ACCEPTED.
  // Lane 93D live walk: a client-welcome refused `no_verified_sender` (nothing left the
  // building) still booked a SendGrid email to vendor_usage_tracking — and that ledger feeds
  // vendor-budget pre-flight and the cost/overage surfaces (§5: a wrong number there is a
  // wrong invoice). A refused send spent nothing; it is not a cost row.
  if (result.success) void logVendorUsage({
    vendorName: providerKey,
    usageType: "emails",
    unitCount: 1,
    estimatedCost: EMAIL_SEND_COST_USD,
    systemSource: params.systemSource ?? "dispatch",
    brokerageId: params.brokerageId,
    agentId: params.agentId,
    // NOT `?? params.contactId`. vendor_usage_tracking.lead_id FKs leads(id) —
    // a contacts.id put here raises 23503, and logVendorUsage is fire-and-forget,
    // so the cost row for that send was silently dropped. The contact identity
    // has its own home in metadata.contact_id, immediately below.
    leadId: params.leadId,
    metadata: {
      to: params.to,
      subject: params.subject,
      provider_key: providerKey,
      // The provider that ACTUALLY carried it. When the agent's own mailbox
      // took the send this is 'gmail'/'outlook' and no SendGrid quota was
      // spent — the cost row above is still keyed to the resolved vendor so the
      // ledger's vocabulary stays stable, and this records the truth beside it.
      sending_provider: result.providerKey,
      provider_message_id: result.messageId ?? null,
      contact_id: params.contactId,
      ...(params.metadata ?? {}),
    },
  })

  return result
  }, dispatchLedgerHooks(EMAIL_SEND_COST_USD, params))
}

// ─── PLATFORM SCOPE — the platform's OWN B2B email, through this one gate (WAVE 159, lane 159I) ─────────────────────────────
// 159E2 cross-lane: lib/platform/prospect-followup.ts sent the platform's marketing mail through the RAW sender, outside the
// footer / unsubscribe enforcement above. This is the platform scope of the same dispatcher — not a second one: it never takes a
// tenant id (dispatchEmail's withActionLedger needs one, and a tenant is never invented to fit — LAW 5's platform door is
// superadmin_audit_log), never reads a tenant table, and never uses a tenant credential or a tenant's vendor budget (platform billing
// stays platform). Its gates, in order, each a refusal in plain English:
//   0 WHO ASKED (159I, the OS-coverage P0 `provider_egress:dispatchPlatformEmail` — this lane added this function in e4a574871 and
//     fixes it here, where it lives): a REQUIRED initiator, never inferred. Platform staff whose own users row resolves
//     (platform-staff-roster.ts resolvePlatformRoleIdentity) to a role holding the 'marketing' capability (platformStaffCan), AND
//     whose session gate (lib/auth/platform-guard.ts requirePlatformCapability('marketing', { requireWrite: true }) — the override layer
//     lives there) said so for that same user; or ONE of the platform's registered automations (platform-marketing-loop.ts
//     PLATFORM_SEND_AUTOMATIONS), verified by the cron secret. A tenant seat, an anonymous caller and a model on its own match
//     neither and are refused. Then the ACCOUNTABLE MANAGER must resolve from the registry (platformAccountableManager — never a
//     literal written here).
//   1 the send kind is registered (lib/platform/platform-marketing-loop.ts PLATFORM_SEND_KIND_RULES)
//   2-4 THE ONE SUPPRESSION GATE, platform scope (check-suppression.ts checkSuppression({ scope: 'platform' }) — the gate every
//     tenant send asks): the platform list (the same arm as a tenant send's step 2b), the recipient is the platform prospect named
//     by its own row, and the platform's own unsubscribe (details.email_opt_out, written only by prospect-capture.ts
//     markProspectEmailOptOut) or do-not-contact. Fails closed. Never a tenant table — the audiences never mix.
//   5 a recorded opt-in on APPROVED wording, where the kind needs one — or where the person did not ask themselves (found / referred);
//     asked of the ONE channel rule (platform-marketing-loop.ts platformOutreachChannel, owner OC-21), never re-spelled here
//   6 READINESS — opt-in wording, privacy notice, postal address, sender, deployment, signing key: a real send is HELD until all hold
//   7 the platform's footer, by the ONE assembler (assemble-email.ts assembleEmail, publisher 'platform' — 159E2: the company's
//     legal name and postal address, the Advertisement label, a signed one-click opt-out of kind 'p'), on the purpose the ONE
//     classifier gives the kind's source (campaign-purpose.ts classifyEmailPrimaryPurpose) — a footer missing a part refuses
//   8 the content backstop (fair housing, guarantees) on the final text
//   9 THE DECISION, recorded BEFORE the provider is called (platform_marketing.send_decided): the accountable manager, who asked,
//     the policy that permitted it, the audience and the cost. A refused record refuses the send — no decision, no send.
//  10 the send, through the platform's env sender (no brokerage id → never a tenant's credential), then the receipt as evidence.
// LAW 5's withActionLedger cannot carry this act: agent_action_ledger.brokerage_id is NOT NULL (read live 2026-12-07) and a tenant is
// never invented to fit. Both rows go to the platform's evidence door (platform-evidence.ts recordPlatformEvidence, superadmin_audit_log).

export interface DispatchPlatformEmailParams {
  to: string
  subject: string
  /** Plain text. The gate escapes it into the html — a composed or model-written body never reaches html raw. */
  text: string
  kind: PlatformSendKind
  /** platform_prospects.id — the platform's own prospect, never a tenant record. */
  prospectId: string
  systemSource: string
  metadata?: Record<string, unknown>
  /**
   * The email the caller already assembled through the ONE assembler as the PLATFORM's (assembleEmail, publisher 'platform' — the
   * follow-up ladder does, to count a refused footer before it dispatches). Re-checked here, never trusted: not the platform's, or a
   * footer missing anything, is a refusal. Absent → assembled here.
   */
  assembled?: { html: string; text: string; headers: Record<string, string>; footer: { publisher: string; missing: string[] } }
  /** WHO ASKED — required (gate 0). There is no default: a call without one is refused. */
  initiator: PlatformSendInitiator
}

/**
 * Who may cause a platform marketing send (159I). Closed: anything else — a tenant seat, an anonymous caller, a model on its own —
 * is refused. `platform_staff` carries the session gate's own verdict for that user (requirePlatformCapability('marketing',
 * { requireWrite: true })), and the dispatcher re-reads the user's row besides; `platform_automation` names a registered automation
 * whose route verified the cron secret.
 */
export type PlatformSendInitiator =
  | { kind: "platform_staff"; userId: string; capabilityGate: { ok: boolean; userId: string | null; role: string | null; access?: "read" | "write" } }
  | { kind: "platform_automation"; key: string; verifiedBy: "cron_secret" }

type PlatformSendAuthority =
  | { ok: true; actorUserId: string | null; actorEmail: string | null; record: Record<string, unknown> }
  | { ok: false; error: string }

/** Gate 0 — who asked. Fails closed: an unreadable row, an unknown kind or a missing initiator is a refusal. */
async function platformSendAuthority(initiator: PlatformSendInitiator | undefined, svc: { from: (table: string) => any }, systemSource: string, PLATFORM_SEND_AUTOMATIONS: ReadonlySet<string>): Promise<PlatformSendAuthority> {
  const who = initiator as { kind?: unknown } | undefined
  if (!who || typeof who !== "object") return { ok: false, error: "Not sent: nobody with the authority to send the platform's marketing email asked for it." }
  if (who.kind === "platform_automation") {
    const a = initiator as Extract<PlatformSendInitiator, { kind: "platform_automation" }>
    if (a.verifiedBy !== "cron_secret" || !PLATFORM_SEND_AUTOMATIONS.has(a.key)) return { ok: false, error: "Not sent: this automation is not one the platform has registered to send its marketing email." }
    return { ok: true, actorUserId: null, actorEmail: `system:${systemSource}`, record: { kind: "platform_automation", automation: a.key, verified_by: "cron_secret" } }
  }
  if (who.kind === "platform_staff") {
    const s = initiator as Extract<PlatformSendInitiator, { kind: "platform_staff" }>
    const userId = String(s.userId ?? "").trim()
    if (!userId) return { ok: false, error: "Not sent: nobody with the authority to send the platform's marketing email asked for it." }
    const { data, error } = await svc.from("users").select("id, user_type, platform_role").eq("id", userId).maybeSingle()
    if (error) return { ok: false, error: "Not sent: the sender's platform permissions could not be read." }
    const row = data as { user_type?: string | null; platform_role?: string | null } | null
    const role = row ? resolvePlatformRoleIdentity(row.user_type, row.platform_role) : null
    if (!role) return { ok: false, error: "Not sent: only platform staff may send the platform's marketing email, and this account is not platform staff." }
    if (!platformStaffCan(role, "marketing")) return { ok: false, error: "Not sent: this staff role does not hold the platform's marketing permission." }
    const g = s.capabilityGate
    if (!g || g.ok !== true || g.userId !== userId || g.role !== role || g.access !== "write") return { ok: false, error: "Not sent: the marketing permission was not confirmed for this person's session." }
    return { ok: true, actorUserId: userId, actorEmail: null, record: { kind: "platform_staff", user_id: userId, role, capability: "marketing", access: "write" } }
  }
  return { ok: false, error: "Not sent: nobody with the authority to send the platform's marketing email asked for it." }
}

export interface PlatformDispatchDeps {
  client?: { from: (table: string) => any }
  /** The provider seam (default: the messaging sender this gate already owns). */
  send?: typeof messagingSendEmail
  /** A readiness verdict the caller already resolved this run (the sweep resolves it once). */
  readiness?: PlatformSendReadiness
  /**
   * THE PLATFORM SEND PORT — lib/platform/platform-marketing-loop.ts PLATFORM_SEND_PORT (the platform's send rules, readiness,
   * accountable manager and its evidence door), handed in by the platform-side caller. Optional in the type, required in effect:
   * without it dispatchPlatformEmail REFUSES before anything is read (no evidence door → no decision on file → no send).
   */
  platform?: PlatformSendPort
}

export async function dispatchPlatformEmail(params: DispatchPlatformEmailParams, deps: PlatformDispatchDeps = {}): Promise<DispatchResult & { held?: boolean }> {
  const svc = deps.client ?? createServiceClient()
  const refuse = (providerKey: string, error: string): DispatchResult => {
    console.warn(`[Dispatch] platform email refused (${providerKey}) for prospect ${params.prospectId}: ${error}`)
    return { success: false, providerKey, error }
  }
  // The platform's rules and its evidence door come from the caller (PlatformDispatchDeps.platform). None → refused before
  // anything is read. The local names are the platform module's own, so every gate below reads as it is documented above.
  const port = deps.platform
  if (!port || typeof port.recordEvidence !== "function") return refuse("platform_send_port", "Not sent: the platform's send rules and evidence door were not provided, so this send could not be judged or recorded.")
  const {
    recordEvidence: recordPlatformEvidence, sendKindRules: PLATFORM_SEND_KIND_RULES, isSendKind: isPlatformSendKind, optInRecorded: platformOptInRecorded,
    outreachChannel: platformOutreachChannel, bodyHtml: platformBodyHtml, resolveReadiness: resolvePlatformSendReadiness, accountableManager: platformAccountableManager,
  } = port
  // 0 — who asked, then who answers for it (both before the audience is read).
  const authority = await platformSendAuthority(params.initiator, svc, params.systemSource, port.automations)
  if (!authority.ok) return refuse("platform_send_authority", authority.error)
  const accountable = platformAccountableManager()
  if (!accountable) return refuse("platform_send_authority", "Not sent: no manager is accountable for the platform's marketing email.")

  if (!isPlatformSendKind(params.kind)) return refuse("platform_send_kind", "Not sent: this is not a kind of email the platform sends.")
  const rule = PLATFORM_SEND_KIND_RULES[params.kind]
  const to = String(params.to ?? "").trim().toLowerCase()
  if (!to.includes("@")) return refuse("platform_recipient", "Not sent: there is no email address.")

  // 2-4 — THE ONE SUPPRESSION GATE, platform scope: the platform list, the named prospect's own row, its unsubscribe / do-not-contact.
  const suppression = await checkSuppression({ scope: "platform", platformProspectId: params.prospectId, email: to, channel: "email" }, { client: svc as never })
  if (suppression.suppressed) {
    if (suppression.platformArm === "platform_list") return refuse("platform_suppression_gate", "Not sent: this address is on the platform's do-not-contact list.")
    if (suppression.platformArm === "platform_list_unreadable") return refuse("platform_suppression_gate", "Not sent: the platform's do-not-contact list could not be read, so nothing is sent.")
    if (suppression.platformArm === "platform_opt_out") return refuse("platform_marketing_opt_out", "Not sent: this person unsubscribed from the platform's marketing email.")
    if (suppression.platformArm === "platform_do_not_contact") return refuse("platform_marketing_opt_out", "Not sent: this person asked not to be contacted.")
    if (suppression.platformArm === "platform_unreadable") return refuse("platform_recipient", "Not sent: the prospect's unsubscribe could not be read, so nothing is sent.")
    return refuse("platform_recipient", "Not sent: the address is not this prospect's.")
  }

  const { data: row, error: rowErr } = await svc.from("platform_prospects").select("id, email, source, details").eq("id", params.prospectId).maybeSingle()
  if (rowErr) return refuse("platform_recipient", `Not sent: the prospect could not be read (${rowErr.message}).`)
  const prospect = row as { id: string; email: string | null; source: string | null; details: Record<string, unknown> | null } | null
  if (!prospect || String(prospect.email ?? "").trim().toLowerCase() !== to) return refuse("platform_recipient", "Not sent: the address is not this prospect's.")
  const optIn = platformOptInRecorded(prospect.details)
  // OC-21: is EMAIL permitted? The one channel rule answers (the suppression gate cleared the list and the opt-out just above).
  const channel = platformOutreachChannel({ kind: params.kind, details: prospect.details, source: prospect.source, hasEmail: true, suppressed: false, brand: {} })
  if (channel.channel !== "email") {
    if (rule.needsRecordedOptIn) return refuse("platform_opt_in_gate", `Not sent: a ${rule.label.toLowerCase()} needs ${rule.basis}, and none is on file.`)
    return refuse("platform_opt_in_gate", "Not sent: this person did not ask about the platform themselves (they were found or referred), so an automated email needs a recorded opt-in. Platform staff reach them in person.")
  }

  const readiness = deps.readiness ?? await resolvePlatformSendReadiness(svc)
  if (!readiness.ready) {
    return { success: false, held: true, providerKey: "platform_send_held", error: `Held, not sent: ${readiness.summary}` }
  }

  // 159I merge: the purpose is campaign-purpose.ts's verdict on the kind's source, and the footer is assemble-email.ts's — one each.
  const purpose = classifyEmailPrimaryPurpose({ systemSource: rule.source })
  const built = params.assembled ?? await assembleEmail({
    bodyHtml: platformBodyHtml(params.text), bodyText: params.text, userId: "", brokerageId: "", recipientEmail: to,
    commercial: purpose.commercial, channelPurpose: purpose.channelPurpose, publisher: "platform",
  }).catch((e: unknown) => { console.error(`[Dispatch] platform email assembly failed: ${e instanceof Error ? e.message : String(e)}`); return null })
  if (!built || built.footer.publisher !== "platform") return refuse("marketing_footer_gate", "Not sent: the email could not be assembled as the platform's own.")
  const lacking = purpose.commercial ? built.footer.missing : []
  if (lacking.length > 0) return refuse("marketing_footer_gate", `Not sent: a marketing email must carry a working unsubscribe link, the company's name and its postal address — missing ${lacking.join("; ")}.`)

  const flagged = evaluateContentSafety(`${params.subject}\n${params.text}`).filter((v) => v.severity === "high")
  if (flagged.length > 0) {
    await recordPlatformEvidence({ actorUserId: authority.actorUserId, actorEmail: authority.actorEmail, action: "platform_marketing.content_blocked", targetType: "platform_prospect", targetId: params.prospectId, details: { kind: params.kind, flags: flagged.map((v) => ({ category: v.category, phrase: v.phrase })) } }, { client: svc })
    return refuse("content_safety_gate", `Not sent: the wording needs a person's review (${flagged.map((v) => v.category.replace(/_/g, " ")).join(", ")}).`)
  }

  // 9 — THE DECISION, recorded before the provider is called: who answers for it, who asked, the policy that permitted it, the
  // audience and the cost. A refused record refuses the send (no decision on file → no send).
  const decided = await recordPlatformEvidence({
    actorUserId: authority.actorUserId, actorEmail: authority.actorEmail, action: "platform_marketing.send_decided", targetType: "platform_prospect", targetId: params.prospectId,
    details: {
      decision: "allow",
      accountable_manager: { key: accountable.key, label: accountable.label },
      initiator: authority.record,
      policy: {
        rule: "platform_send_kind_rules", kind: params.kind, kind_label: rule.label, basis: channel.reason, needs_recorded_opt_in: rule.needsRecordedOptIn,
        opt_in_recorded: optIn, suppression: "clear (checkSuppression, platform scope)", readiness: "ready",
        purpose: { commercial: purpose.commercial, channel_purpose: purpose.channelPurpose }, footer: "complete", content_safety: "clear",
      },
      audience: { scope: "platform", type: "platform_prospect", id: params.prospectId },
      cost: { estimated_usd: EMAIL_SEND_COST_USD, billed_to: "platform" },
    },
  }, { client: svc })
  if (!decided.ok) return refuse("platform_decision_gate", "Not sent: the decision to send could not be recorded, so nothing was sent.")

  const raw = await (deps.send ?? messagingSendEmail)({ to, subject: params.subject, html: built.html, text: built.text, headers: built.headers })
  const result: DispatchResult = { success: raw.success, providerKey: raw.provider ?? "sendgrid", messageId: raw.providerMessageId ?? undefined, error: raw.error }
  if (raw.success) {
    // THE RECEIPT, on the platform's own evidence door — the provider's message id, the kind, and the platform's cost estimate
    // (platform billing; nothing is booked to a tenant's vendor ledger or budget).
    await recordPlatformEvidence({ actorUserId: authority.actorUserId, actorEmail: authority.actorEmail, action: "platform_marketing.email_sent", targetType: "platform_prospect", targetId: params.prospectId, details: { kind: params.kind, subject: params.subject, provider: result.providerKey, provider_message_id: result.messageId ?? null, estimated_cost_usd: EMAIL_SEND_COST_USD, opt_in_recorded: optIn, initiator: authority.record, accountable_manager: accountable.key, ...(params.metadata ?? {}) } }, { client: svc })
  }
  return result
}

// ─── SMS ──────────────────────────────────────────────────────────────────────

export interface DispatchSmsParams extends DispatchActorContext {
  to: string
  message: string
  /**
   * TCPA-transactional send (e.g. a reminder for a showing the recipient
   * THEMSELVES booked): relaxes the express-written-consent rule the same way
   * the inner sendSMS transactional contract did, while every other gate —
   * suppression list, DNC, quiet hours, opt-out, de-conflict, content safety,
   * budget — still applies. Set ONLY for genuinely recipient-initiated
   * transactional moments; never for marketing or outreach.
   */
  transactional?: boolean
  /**
   * WAVE 148 (148Z — lane 148B Still open 3, owner ruling 3): why this text is sent, in the ONE channel-purpose
   * vocabulary the email path uses (inferred from systemSource when omitted — channelPurposeFor). A `campaign` text is
   * MARKETING: it must be covered by a consent whose recorded PURPOSES include marketing, not merely by a phone grant —
   * a person who ticked only the C15 service-delivery box gets the service they asked for by text, never a campaign.
   */
  channelPurpose?: ChannelPurpose
  /** The consent purpose a campaign text must be covered for (default: the broad real-estate marketing grant). */
  consentPurpose?: ConsentPurpose
  metadata?: Record<string, unknown>
}

/**
 * The consent-scope answers that REFUSE a campaign text (lib/kernel/compliance/require-contact-consent.ts
 * answerConsentQuestion). purpose_not_covered is the defect this closes (a marketing text to a service-only consent);
 * withdrawn / channel_opt_out are belt-and-braces beside the suppression gate; unreadable fails CLOSED (§4). legacy_record /
 * no_record / channel_not_named DEFER to the TCPA gate above (express written consent on the contact) — a pre-m889 row
 * records no purpose to judge, and the record says nothing it did not record. Since wave 159 (159E1, R2D-01) the gate's ONE
 * decision (decidePromotionalContact) refuses that deferral for a promotional send ('no_scope_recorded' — no scope recorded is
 * no marketing permission) and never weighs a staff attestation as consent ('staff_attestation').
 */
const CAMPAIGN_SMS_REFUSING_BASES: ReadonlySet<string> = new Set(["purpose_not_covered", "withdrawn", "channel_opt_out", "unreadable"])

/** The users.id whose line a dispatched text belongs to (see "WHOSE LINE" in dispatchSms). agents.id ≠ users.id: an agent
 *  is crossed through agents.user_id, inside this tenant only. null = no seat (the team, else the brokerage, sends). */
async function sendingSeatOf(params: DispatchSmsParams, contactAgentId: string | null, contactUnread: string | null): Promise<{ ok: true; userId: string | null } | { ok: false; error: string }> {
  if (params.userId && params.userId !== params.brokerageId) {
    const { data: presser, error: presserError } = await (await createServiceClient()).from("users").select("brokerage_id").eq("id", params.userId).maybeSingle()
    if (presserError) return { ok: false, error: `the sender's seat could not be read (${presserError.message}). Nothing was sent.` }
    // Someone with no seat in THIS tenant (platform staff) has no line here: the team, else the brokerage, sends.
    return { ok: true, userId: presser?.brokerage_id === params.brokerageId ? params.userId : null }
  }
  const agentId = params.agentId ?? contactAgentId
  if (!agentId) return contactUnread ? { ok: false, error: `the conversation's owner could not be read (${contactUnread}). Nothing was sent.` } : { ok: true, userId: null }
  const svc = await createServiceClient()
  const { data, error } = await svc.from("agents").select("user_id").eq("id", agentId).eq("brokerage_id", params.brokerageId).maybeSingle()
  if (error) return { ok: false, error: `the sending agent could not be read (${error.message}). Nothing was sent.` }
  return { ok: true, userId: (data?.user_id as string | null) ?? null }
}

/** The refusal causes that hold for the WHOLE brokerage (registration, number, account, a refused read) — one notice per cause,
 *  never one per contact (lane TR2c: a sequence over N contacts wrote N notices to every admin). The seat causes below are one
 *  per sending seat. A refusal naming no cause stays one per contact. */
const TENANT_WIDE_SENDER_CAUSES: Readonly<Record<string, string>> = { not_registered: "texting registration is not finished", no_number: "no sending number", no_account: "no texting account to send from", read_failed: "the sending line could not be read", no_tenant: "no brokerage on the send" }
const SEAT_SENDER_CAUSES: Readonly<Record<string, string>> = { seat_inactive: "the sending seat is inactive", connection_needs_number: "a connection needs a number", connection_unusable: "a connection cannot be used" }

/** A text nobody pressed send on, refused for want of a usable line (lane TR2b): no screen shows that error, so the contact's
 *  agent and the brokerage's admins are told — one unread notice per cause (above). Never changes what is sent. */
async function tellAPersonTheTextDidNotLeave(params: DispatchSmsParams, contactAgentId: string | null, why: string, cause: string): Promise<void> {
  try {
    const svc = await createServiceClient()
    const agentId = params.agentId ?? contactAgentId
    const tenantWide = TENANT_WIDE_SENDER_CAUSES[cause]
    const seatCause = SEAT_SENDER_CAUSES[cause]
    const entityId = tenantWide ? params.brokerageId : seatCause && agentId ? agentId : params.contactId ?? params.brokerageId
    const entityType = tenantWide ? "brokerage" : seatCause && agentId ? "agent" : params.contactId ? "contact" : "brokerage"
    const title = tenantWide || seatCause ? `Automatic texts are not leaving — ${tenantWide ?? seatCause}` : "An automatic text was not sent"
    // Two audiences, two unread dedupes (lane TR3): an unread admin copy never silences the affected agent's own notice.
    const unread = (forEntity: string, userId: string | null) => {
      let q = svc.from("notifications").select("id").eq("brokerage_id", params.brokerageId).eq("type", "sms_sender_refused").eq("entity_id", forEntity).eq("title", title).eq("is_read", false)
      if (userId) q = q.eq("user_id", userId)
      return q.limit(1)
    }
    const n = {
      type: "sms_sender_refused", title, body: `${why} (${params.systemSource ?? "automated text"})`,
      entityType, entityId, priority: "high" as const,
    }
    const admins = await unread(entityId, null)
    let told = !admins.error && (admins.data ?? []).length > 0 ? 1 : 0
    if (!told) {
      const { notifyBrokerageAdmins } = await import("@/lib/notifications/brokerage-admins")
      told = await notifyBrokerageAdmins(svc as never, params.brokerageId, n)
    }
    if (agentId) {
      const { data: agent } = await svc.from("agents").select("user_id").eq("id", agentId).eq("brokerage_id", params.brokerageId).maybeSingle()
      if (agent?.user_id) {
        // A tenant-wide cause keys the agent's copy by the agent, so it never stands in for the admins' copy.
        const own = tenantWide ? { entity_type: "agent", entity_id: agentId } : { entity_type: entityType, entity_id: entityId }
        const mine = await unread(own.entity_id, agent.user_id)
        if (!mine.error && (mine.data ?? []).length > 0) return
        const { error } = await svc.from("notifications").insert({
          user_id: agent.user_id, brokerage_id: params.brokerageId, type: n.type, title: n.title, body: n.body.slice(0, 480),
          ...own, priority: n.priority, channel: "in_app", is_read: false,
        })
        if (error) console.error(`[Dispatch] the agent was NOT told a text did not leave: ${error.message}`)
        else return
      }
    }
    if (told === 0) console.error(`[Dispatch] NOBODY was told a text did not leave for brokerage ${params.brokerageId}: ${why}`)
  } catch (err) {
    console.error("[Dispatch] telling a person about a refused text failed:", err instanceof Error ? err.message : err)
  }
}

export async function dispatchSms(params: DispatchSmsParams): Promise<DispatchResult> {
  if (params.origin) { const forwarded: DispatchSmsParams = { ...params, origin: null }; return originAtSink(params, "sms", () => dispatchSms(forwarded)) }
  // The body below runs inside the action ledger (claim → gates + send → settle). Not re-indented on purpose.
  return withActionLedger(ledgerContextFor("comms.sms.send", "sms", params, params.to, smsIntent(params)), async () => {
  // ── LEAD-STAGE REFUSAL (wave 91, lane 91B) — owner: "Leads usually are non consenting so no
  //    sms or calls allowed only email and direct mail." A LEAD-keyed SMS (leadId, no contactId)
  //    used to reach evaluateOutboundCompliance on the LEAD row and then the TCPA gate with no
  //    contactId, whose consent block never runs. Refused first, by the ONE predicate, before any
  //    read or spend. The TCPA gate below carries the same predicate for number-only sends.
  const leadStage = channelRefusalForRecipient({ contactId: params.contactId ?? null, leadId: params.leadId ?? null }, "sms")
  if (leadStage) return { success: false, providerKey: "lead_channel_gate", error: `Outbound blocked: ${leadStage}` }

  // ── AUTONOMY GATE: hold an autonomous send from a manager outside its trust boundary ──
  const autonomyHeld = await autonomyGate(params, "sms")
  if (autonomyHeld) return autonomyHeld
  // Wave 159 (lane TR2): the agent who owns this contact — read from the recipient row below — and whether that read ran.
  let ownerAgentId: string | null = null
  let ownerUnread: string | null = null
  // ── COMPLIANCE GATE: Check if contact is eligible for SMS ──────────────────
  if (params.contactId || params.leadId) {
    const supabase = await createServiceClient()
    const recipientId = params.contactId || params.leadId
    const table = params.contactId ? "contacts" : "leads"

    // Final straggler gate (1/2): comprehensive suppression check — contact flags
    // (sms_unsubscribed + legacy sms_opt_out) AND contact_suppression_list,
    // brokerage-scoped. The contact-flag-only gate below misses list-only entries.
    const suppression = await checkSuppression({
      brokerageId: params.brokerageId,
      contactId: params.contactId ?? null,
      email: null,
      phone: params.to ?? null,
      channel: "sms",
    })
    if (suppression.suppressed) {
      console.warn(`[Dispatch] SMS blocked for ${recipientId}: ${suppression.reason}`)
      return {
        success: false,
        providerKey: "compliance_gate",
        error: `Outbound blocked: ${suppression.reason}`,
      }
    }

    const { data: recipient, error: recipientError } = await supabase
      .from(table)
      .select("*")
      .eq("id", recipientId)
      .maybeSingle()

    if (params.contactId) {
      if (recipientError) ownerUnread = recipientError.message
      else if (recipient?.brokerage_id === params.brokerageId) ownerAgentId = recipient.agent_id ?? null
    }

    if (!recipientError && recipient) {
      const complianceResult = await evaluateOutboundCompliance({
        contact: recipient,
        channel: "sms",
        content: params.message, channelPurpose: smsChannelPurpose(params), // 156N via 156M: a campaign text never rides a representation as consent; 157R.1: unstated → campaign
        actorContext: {
          brokerageId: params.brokerageId,
          // ONE ISA predicate (lib/kernel/action-ledger.ts isAiIsaSystemSource — ghost_recovery and
          // lead_action_plan are the ISA too); a HUMAN-approved draft keeps the human (wave 101C).
          actorType: isAiIsaSystemSource(params.systemSource) && params.humanApproved !== true ? "ai_isa" : "system",
          userId: params.userId,
        },
      })

      // Transactional carve-out: a consent-rule refusal is waived for
      // recipient-initiated transactional sends (TCPA treats these as outside
      // EWC) — every OTHER refusal reason still blocks.
      const onlyConsentRefusal =
        params.transactional === true &&
        complianceResult.primaryReason === "no_tcpa_consent"
      if (!complianceResult.allowed && !onlyConsentRefusal) {
        console.warn(
          `[Dispatch] SMS blocked for ${recipientId}: ${complianceResult.primaryReason}`
        )
        return {
          success: false,
          providerKey: "compliance_gate",
          error: `Outbound blocked: ${complianceResult.primaryReason}`,
        }
      }
    }

    // ── CONSENT PURPOSE GATE (wave 148, 148Z — lane 148B Still open 3) ──────────────────────────────────────────────
    // The TCPA gate above asks "may we text this person at all" (contacts.tcpa_consent, set by ANY phone grant — a C15
    // service-delivery box included). A CAMPAIGN text asks more: does a recorded consent naming SMS cover a MARKETING
    // purpose? Answered by the ONE consent-scope reader (consentScopeFor → answerConsentQuestion, the reader the arbiter
    // already uses), never a sibling. A transactional send is outside this gate (recipient-initiated, its own contract).
    if (params.contactId && params.transactional !== true && smsChannelPurpose(params) === "campaign") {
      const { consentScopeFor, answerConsentQuestion } = await import("@/lib/kernel/compliance/require-contact-consent")
      const scope = await consentScopeFor(supabase, { brokerageId: params.brokerageId, contactId: params.contactId })
      // WAVE 158 (158I): a stated campaign purpose names the consent purpose it needs (a property alert asks listing_alerts).
      const purposeRule = campaignPurposeFor(params)
      const answer = answerConsentQuestion(scope, { channel: "sms", purpose: params.consentPurpose ?? (purposeRule ? CAMPAIGN_PURPOSE_RULES[purposeRule].consentPurpose : "real_estate_services") })
      if (CAMPAIGN_SMS_REFUSING_BASES.has(answer.basis)) {
        console.warn(`[Dispatch] campaign SMS blocked for ${recipientId}: ${answer.basis}`)
        return { success: false, providerKey: "consent_purpose_gate", error: `Outbound blocked: ${answer.reason}` }
      }
    }

    // ── De-Conflict gate (over-touch suppression) ────────────────────────────
    const deferred = await deconflictGate({
      brokerageId:    params.brokerageId,
      channel:        "sms",
      contactId:      params.contactId ?? null,
      leadId:         params.leadId ?? null,
      recipientPhone: params.to ?? null,
      systemSource:   params.systemSource, receipt: params,
    })
    if (deferred) return deferred
  } else if (params.to) {
    // C16 (wave 148, lane 148B): a NUMBER-ONLY text still reads the ONE suppression list (and the platform list) — a STOP
    // from that number at T0 is a list row keyed by the number, so the send at T0+1 refuses even with no contact id.
    const byNumber = await checkSuppression({ brokerageId: params.brokerageId, contactId: null, email: null, phone: params.to, channel: "sms" })
    if (byNumber.suppressed) {
      console.warn(`[Dispatch] SMS blocked for ${params.to}: ${byNumber.reason}`)
      return { success: false, providerKey: "compliance_gate", error: `Outbound blocked: ${byNumber.reason}` }
    }
  }

  // ── FAIR-HOUSING CONTENT BACKSTOP ─────────────────────────────────────────────
  const fhSms = await contentSafetyBackstop({
    brokerageId: params.brokerageId, channel: "sms", parts: [params.message],
    isAutonomous: isAutonomousSend(params), contactId: params.contactId ?? null,
    actorUserId: params.userId ?? null, systemSource: params.systemSource, humanApproved: params.humanApproved === true,
  })
  if (fhSms.blocked) return { success: false, providerKey: "content_safety_gate", error: `Outbound blocked: ${fhSms.reason}` }

  const { providerKey } = await resolveProvider({
    providerType: "sms",
    actorContext: {
      userId: params.userId ?? params.brokerageId,
      brokerageId: params.brokerageId,
      teamId: params.teamId,
    },
  })

  // ── WHOSE LINE (wave 159, lane TR2) — the seat this text is attributed to reaches THE sender decision
  // (resolveTelephoneSender), which alone picks the number: the seat's own account or line, else its team's, else the
  // brokerage's. A person sending (userId) texts as themselves; an unattended send texts as the agent who owns the
  // conversation (agentId, else the contact's agent). Nobody else's line is ever chosen. A seat that cannot be READ
  // refuses: the send is never quietly moved to the brokerage line because a read failed.
  const seat = await sendingSeatOf(params, ownerAgentId, ownerUnread)
  if (!seat.ok) return { success: false, providerKey: "sender_gate", error: `Outbound blocked: ${seat.error}` }

  // Whose account pays (P2.6): asked of THE sender decision. A refusal here is not judged — the send below states it.
  let ownAccount = false
  try {
    const { resolveSMSProviderForActor } = await import("@/lib/providers/messaging/resolve-sms-provider")
    const chosen = await resolveSMSProviderForActor({ brokerageId: params.brokerageId, userId: seat.userId, teamId: params.teamId ?? null })
    ownAccount = !chosen.isEnvFallback && (chosen.resolvedScope === "user" || chosen.resolvedScope === "team")
  } catch { ownAccount = false }

  // ── VENDOR-BUDGET PRE-FLIGHT — after every consumer-protection gate, before the
  //    provider call. addCost matches the $/segment figure metered below. Fail-open.
  const smsBudget = await vendorBudgetPreflight({
    brokerageId: params.brokerageId,
    channel: "sms",
    vendorKey: "twilio_sms",
    addCost: normalizeVendorCost("twilio_sms", 1),
    systemSource: params.systemSource,
    paidBySenderAccount: ownAccount,
  })
  if (smsBudget.refusal) return smsBudget.refusal

  // Only Twilio is supported for SMS today. contactId/brokerageId/transactional
  // are forwarded so the inner TCPA gate keeps full attribution and applies its
  // own transactional contract (DNC/quiet-hours/opt-out always enforced).
  const raw = await messagingSendSMS({
    to: params.to,
    message: params.message,
    contactId: params.contactId,
    leadId: params.leadId ?? null,
    brokerageId: params.brokerageId,
    senderUserId: seat.userId,
    senderTeamId: params.teamId ?? null,
    transactional: params.transactional,
    // ISA IS A SYSTEM AI ISA (wave 101C): the TCPA log names the ISA for an unattended ISA SMS.
    systemSource: params.systemSource,
    humanApproved: params.humanApproved === true,
    // Wave 159 (159E1, G159-14 follow-up): the ONE gate judges the same purpose this dispatcher stated — a campaign text needs a
    // recorded marketing consent for this number (evidence), never the legacy flag.
    channelPurpose: params.transactional === true ? null : smsChannelPurpose(params),
  })

  const result: DispatchResult = {
    success: raw.success,
    providerKey,
    messageId: raw.messageId,
    error: raw.error,
    budgetWarning: smsBudget.warning,
  }
  if (raw.senderRefused && !params.userId) await tellAPersonTheTextDidNotLeave(params, ownerAgentId, raw.error ?? "No usable sending line.", raw.senderRefused)

  // ── OUTCOME RECONCILIATION: open a PENDING claim, not a fact ────────────────
  // Twilio's response says "queued". Recording that as sent-and-done is what left
  // every carrier rejection invisible. The claim is opened against the sid, and the
  // StatusCallback (app/api/webhooks/twilio-sms-status) proves or contradicts it.
  // Fire-and-forget: a ledger failure must never fail a send that already happened.
  if (raw.success && raw.messageId) {
    void (async () => {
      const { recordOutcomeClaim } = await import("@/lib/outcomes/reconciliation-ledger")
      await recordOutcomeClaim({
        brokerageId: params.brokerageId,
        channel: "sms",
        providerRef: raw.messageId!,
        // The provider's OWN word for where it is, not our optimistic label.
        claimedStatus: raw.status ?? "queued",
        entityType: "sms",
        contactId: params.contactId ?? null,
        leadId: params.leadId ?? null,
        claimedByManager: "campaign_orchestrator",
      })
    })().catch(() => {})
  }

  // Accepted sends only (lane 93D, same defect as the email branch above: a refused
  // or gate-blocked SMS was metered at $0.0075 as if Twilio had carried it).
  if (raw.success && !ownAccount) void logVendorUsage({
    vendorName: providerKey,
    usageType: "sms_messages",
    unitCount: 1,
    estimatedCost: SMS_SEND_COST_USD,
    systemSource: params.systemSource ?? "dispatch",
    brokerageId: params.brokerageId,
    agentId: params.agentId,
    // leads(id) only — see the note on the email path above.
    leadId: params.leadId,
    metadata: {
      to: params.to,
      provider_key: providerKey,
      contact_id: params.contactId,
      ...(params.metadata ?? {}),
    },
  })

  return result
  }, dispatchLedgerHooks(SMS_SEND_COST_USD, params))
}

// ─── PHONE (outbound call) — MERGED AWAY (wave 8) ─────────────────────────────
// `dispatchPhone` used to live here. It had ZERO callers while the platform's
// ONLY live outbound-dial path was — and remains —
//
//     SURVIVOR: lib/voice/twilio-outbound.ts:placeOutboundAiCall
//
// The two were not redundant, they were COMPLEMENTARY, which is the dangerous
// kind of duplicate: each gate the orphan had and the survivor lacked was a hole
// in the lane that actually dials. `enforceTCPACompliance` (the survivor's
// consent gate) reads the contact FLAG `contacts.dnc_status` and never reads
// `contact_suppression_list`, so a contact suppressed on the LIST alone could
// still be dialled by the AI outbound lane. dispatchPhone's own comment named
// that failure mode and its `checkSuppression` call was the only thing closing
// it — on a code path nothing ever executed.
//
// GATES CARRIED ACROSS to the survivor, in lib/voice/outbound-call-gates.ts:
//   · autonomyGate     → OUTBOUND_CALL_GATES[0] "autonomy"    (trust boundary)
//   · checkSuppression → OUTBOUND_CALL_GATES[1] "suppression" (contact flags AND
//     contact_suppression_list, brokerage-scoped, fails closed) — the fix
//   · deconflictGate   → OUTBOUND_CALL_GATES[3] "deconflict"  (over-touch)
// NOT carried: `evaluateOutboundCompliance` and this file's generic
// vendorBudgetPreflight — the survivor already runs enforceTCPACompliance (a
// stricter, logging consent chokepoint) and its own checkVendorBudget, and
// neither was weakened by the merge.
//
// The generic TwiML dial itself was not deleted: lib/providers/messaging:placeCall
// still exists behind its own TCPA gate and is used by the warm/whisper bridge
// (app/actions/voice-call-bridge.ts), which dials the AGENT's own line.
//
// ─── DIRECT MAIL (superadmin-controlled, system-only) ────────────────────────
// direct_mail is SYSTEM_ONLY in kernel/providers.ts — resolveProvider always
// returns the system default (lob) and ignores per-brokerage overrides.

export type DirectMailPieceType = "letter" | "postcard" | "self_mailer"

export interface DispatchDirectMailParams extends DispatchActorContext {
  recipientName: string
  mailingAddress: string
  mailingAddress2?: string
  city: string
  state: string
  zip: string
  /** Lob template id. For letters/self-mailers this is the document; for postcards it is the FRONT. */
  templateId: string
  /** Postcard BACK / self-mailer OUTSIDE template id. WAVE 150 (lane 150QTV, applying lane 150R Outside-lane 1 — owner ruling R5):
   *  never defaults to the front; a postcard without one takes the global postcard-back format template
   *  (lib/direct-mail/piece-type.ts routeMailFormat), and a back equal to the front is REFUSED. */
  backTemplateId?: string
  /** WAVE 150 (lane 150R Outside-lane 1): the TENANT's return address (MailBrandFacts.returnAddress, the brand cascade), so a
   *  letter's window never shows the platform's address. WAVE 151 (lane 151H — owner: "the rendered pieces should not use the
   *  platform return address"): absent → the tenant's sender address is RESOLVED here (lib/direct-mail/piece-type.ts
   *  resolveTenantSenderAddress) and every candidate passes the ONE sender gate (lib/providers/mailing-cass-gate.ts
   *  decideSenderAddress); the platform's LOB_RETURN_ADDRESS_ID is recognized and REFUSED, never substituted. */
  fromAddress?: SenderAddress | null
  /** Mail piece type — Lob supports more than letters. Defaults to "letter". */
  pieceType?: DirectMailPieceType
  /** Postcard size: "4x6" | "6x9" | "6x11" (default "4x6"). Letters ignore this. */
  size?: string
  /** Color print (default false for letters, true for postcards). */
  color?: boolean
  mergeVars?: Record<string, string>
  metadata?: Record<string, unknown>
}

export async function dispatchDirectMail(
  params: DispatchDirectMailParams
): Promise<DispatchResult> {
  // The body below runs inside the action ledger (claim → gates + send → settle). Not re-indented on purpose.
  const mailCost = DIRECT_MAIL_PIECE_COST_USD[params.pieceType ?? "letter"] ?? null
  let mailIntentKey: string | null = null
  return withActionLedger(ledgerContextFor("comms.direct_mail.send", "direct_mail", params, `${params.mailingAddress}, ${params.zip}`, mailIntent(params, (k) => { mailIntentKey = k })), async () => {
  // ── AUTONOMY GATE: hold an autonomous send from a manager outside its trust boundary ──
  const autonomyHeld = await autonomyGate(params, "direct_mail")
  if (autonomyHeld) return autonomyHeld

  // ── SUPPRESSION GATE — "stop mailing me" is a thing this dispatcher can now hear ──
  // dispatchEmail (:320) and dispatchSms (:539) both consult checkSuppression before
  // they spend. This dispatcher consulted NEITHER checkSuppression NOR
  // evaluateOutboundCompliance: it gated on address verification, CASS deliverability,
  // de-confliction and a Fair-Housing scan — on everything except whether the recipient
  // had asked to stop. A lead or contact who opted out of mail was still mailed, and
  // the send looked clean at every gate it did have.
  //
  // Channel is "mail" because that is what the LIVE CHECK on
  // contact_suppression_list.channel admits (email | sms | phone | mail) — verified
  // against the database, not guessed from the dispatcher's own vocabulary.
  //
  // Placed BEFORE the verification and CASS gates on purpose: a suppressed recipient
  // must not cost a Lob address-verification call to find that out.
  //
  // ── WHY THIS GATE NO LONGER REQUIRES AN ENTITY ID ────────────────────────
  //
  // It used to be `if (params.contactId || params.leadId)`, so a send that named
  // NEITHER — the mail-only recipient of an acquisition mailer, the purchased
  // farm list, the audience import — skipped the suppression gate entirely.
  // That is not an edge case: it is the recipient direct mail exists to reach,
  // and m493 prints an opt-out code on the piece we send them. We were printing
  // a promise on paper posted to a stranger's house and then not consulting the
  // list they had asked to be put on.
  //
  // The address IS the identity (m503's contact_suppression_list.mailing_address_key,
  // read through checkSuppression's address arm), and `params.mailingAddress` +
  // `params.zip` are on EVERY call — they are what gets printed. So the gate now
  // runs unconditionally; the entity-keyed reads below stay behind their own id
  // checks exactly as before.
  {
    const supSvc = createServiceClient()
    let supEmail: string | null = null
    let supPhone: string | null = null
    if (params.leadId) {
      // The address-keyed arm of checkSuppression is the only one that can fire for a
      // LEAD — its flag arm reads `contacts`. Without these two values a lead's own
      // suppression rows are unreachable and the gate would pass vacuously.
      const { data: supLead, error: supLeadError } = await supSvc
        .from("leads")
        .select("email, phone, dnc_status, direct_mail_opt_out, opt_out_channels")
        .eq("id", params.leadId)
        .maybeSingle()
      if (supLeadError) {
        // FAIL CLOSED. supabase-js RESOLVES a refusal, so treating this as "no
        // suppression" is exactly how a refused read becomes a mailed opt-out.
        return {
          success: false,
          providerKey: "compliance_gate",
          error: `Outbound blocked: suppression precheck could not be read (${supLeadError.message})`,
        }
      }
      const supRow = supLead as {
        email?: string | null
        phone?: string | null
        dnc_status?: boolean | null
        direct_mail_opt_out?: boolean | null
        opt_out_channels?: string[] | null
      } | null
      supEmail = supRow?.email ?? null
      supPhone = supRow?.phone ?? null

      // THE ROW'S OWN FLAGS, read BEFORE the identifier-keyed arm — because for the
      // lead this channel exists to reach there may be no identifier at all.
      // checkSuppression matches suppression rows by email or phone; a MAIL-ONLY lead
      // (address, no email, no phone) has neither, so that arm cannot fire and the gate
      // would pass vacuously while `direct_mail_opt_out` sits true on the row. Proved
      // live: a mail-only lead with dnc_status=t, direct_mail_opt_out=t and
      // opt_out_channels={email,sms,phone,direct_mail} produced ZERO keyable
      // suppression rows. The flags ARE the record for that lead, so they are read here.
      if (supRow?.dnc_status === true || supRow?.direct_mail_opt_out === true) {
        console.warn(`[Dispatch] direct mail blocked for lead ${params.leadId}: lead row carries a mail opt-out`)
        return {
          success: false,
          providerKey: "compliance_gate",
          error: "Outbound blocked: this lead has opted out of mail",
        }
      }
      const { optOutListStops } = await import("@/lib/kernel/compliance/outbound-predicates")
      if (optOutListStops(supRow?.opt_out_channels, "direct_mail")) {
        // Both spellings, and the global `all`, are read by THE ONE opt_out_channels vocabulary
        // (lib/kernel/compliance/outbound-predicates.ts optOutListStops; wave 159 Dec 23, lane ID): the lead row's list says
        // "direct_mail", contact_suppression_list.channel says the CHECK-admitted "mail" — honouring only one of them is how
        // a recorded opt-out becomes an unhonoured one. TOMBSTONE: the inline `c === "direct_mail" || c === "mail"` test.
        console.warn(`[Dispatch] direct mail blocked for lead ${params.leadId}: mail is in opt_out_channels`)
        return {
          success: false,
          providerKey: "compliance_gate",
          error: "Outbound blocked: this lead has opted out of mail",
        }
      }
    }
    const mailSuppression = await checkSuppression({
      brokerageId: params.brokerageId,
      contactId:   params.contactId ?? null,
      // 159G: a lead-keyed piece is judged on the lead's own provenance by the inferred-identity outreach policy.
      leadId:      params.contactId ? null : (params.leadId ?? null),
      email:       supEmail,
      phone:       supPhone,
      channel:     "mail",
      // THE ADDRESS ARM. These are the values about to be handed to Lob and
      // printed on the piece, so gating on them asks the only question that can
      // be asked about a household with no CRM record: "did this mailbox tell us
      // to stop?" Normalized inside the arm — a raw address cannot be compared.
      mailingStreet: params.mailingAddress,
      mailingZip:    params.zip,
    })
    if (mailSuppression.suppressed) {
      console.warn(
        `[Dispatch] direct mail blocked for ${params.contactId ?? params.leadId ?? `address ${params.zip}`}: ${mailSuppression.reason}`,
      )
      return {
        success: false,
        providerKey: "compliance_gate",
        error: `Outbound blocked: ${mailSuppression.reason}`,
      }
    }
  }

  // ── Lead consent + verification gate ──────────────────────────────────────
  // Wave 36 — leads are unconsented for most channels; the only outbound
  // touches permitted to a lead row are direct_mail and email. For mail
  // specifically, we additionally require `mailing_address_verified=true`
  // on the lead so we don't pay Lob for an undeliverable piece. The gate
  // lives inside dispatch (not just at the trigger) so every caller —
  // workflow adapters, AI-ISA, marketing-agent resolutions — is covered.
  let leadRow: MailingGateLead | null = null
  if (params.leadId) {
    const svc = createServiceClient()
    const { data: lead } = await svc
      .from("leads")
      .select("brokerage_id, mailing_address_verified, mailing_address_source, mailing_address, mailing_city, mailing_state, mailing_zip")
      .eq("id", params.leadId)
      .maybeSingle()
    const l = lead as (MailingGateLead & { brokerage_id: string | null }) | null
    if (!l) {
      return { success: false, providerKey: "lead_gate", error: "Lead not found" }
    }
    if (l.brokerage_id !== params.brokerageId) {
      return { success: false, providerKey: "lead_gate", error: "Lead/brokerage tenant mismatch" }
    }
    if (l.mailing_address_verified !== true && !(await leadAwaitsRepairCheck(params.brokerageId, params.leadId!, l))) {
      return {
        success:     false,
        providerKey: "lead_gate",
        error:       "Lead mailing address not verified — Lob send blocked. Run lob-address-verify first.",
      }
    }
    // The paid CASS check runs at the mailpiece itself (mailedAddressGate), after every free gate and check has passed.
    leadRow = l
  }

  // ── De-Conflict gate (over-touch suppression) ────────────────────────────
  // Lob postcards/letters land in mailboxes — physical touches count too.
  // The default policy caps 1 piece / 30 days per contact OR lead (lead postcards
  // are a real nurture channel — they get the same physical-mail over-touch cap).
  if (params.contactId || params.leadId) {
    const deferred = await deconflictGate({
      brokerageId:  params.brokerageId,
      channel:      "mail",
      contactId:    params.contactId ?? null,
      leadId:       params.leadId ?? null,
      systemSource: params.systemSource, receipt: params,
    })
    if (deferred) return deferred
  }

  // ── FAIR-HOUSING CONTENT BACKSTOP — scan the personalized mail copy (mergeVars) ──
  const fhMail = await contentSafetyBackstop({
    brokerageId: params.brokerageId, channel: "direct_mail",
    parts: Object.values(params.mergeVars ?? {}),
    isAutonomous: isAutonomousSend(params), contactId: params.contactId ?? null,
    actorUserId: params.userId ?? null, systemSource: params.systemSource, humanApproved: params.humanApproved === true,
  })
  if (fhMail.blocked) return { success: false, providerKey: "content_safety_gate", error: `Outbound blocked: ${fhMail.reason}` }

  const { providerKey } = await resolveProvider({
    providerType: "direct_mail",
    actorContext: {
      userId: params.userId ?? params.brokerageId,
      brokerageId: params.brokerageId,
      teamId: params.teamId,
    },
  })
  // providerKey will always be 'lob' until a superadmin override exists

  // Real Lob integration (letters / postcards / self-mailers). Feature code calls
  // dispatchDirectMail; if Lob keys are absent it returns a clean unconfigured error.
  const lobApiKey = process.env.LOB_API_KEY
  if (!lobApiKey) {
    // No verdict can be bought and no piece printed: a DEFERRAL (wave 160 TZC) — a held approved piece, never a failed one.
    const result: DispatchResult = {
      success: false,
      providerKey: "provider_config_gate",
      deferred: true,
      error: addressWaitWords(params, "Direct mail provider (Lob) not configured. Add LOB_API_KEY to environment variables"),
    }
    return result
  }

  const lob = LobSDK(lobApiKey)
  const pieceType: DirectMailPieceType = params.pieceType ?? "letter"
  const to = {
    name: params.recipientName,
    address_line1: params.mailingAddress,
    ...(params.mailingAddress2 ? { address_line2: params.mailingAddress2 } : {}),
    address_city: params.city,
    address_state: params.state,
    address_zip: params.zip,
    address_country: "US",
  }
  // ── THE SENDER GATE (wave 151, lane 151H). TOMBSTONE: this fell back to the platform's saved Lob address
  // (`: process.env.LOB_RETURN_ADDRESS_ID`) whenever a caller passed no complete tenant address — which was every rendered
  // piece (orchestrate-send set `fromAddress` only on its static-template branch) and five callers that never passed one. The
  // owner's rule is absolute: a tenant mailing never carries the platform's return address. So: a caller's candidate, else the
  // tenant's resolved sender address, judged by the ONE gate; a missing / incomplete / unverified / platform address REFUSES
  // the piece BY NAME before any spend. LOB_RETURN_ADDRESS_ID is read only so the gate can recognize and refuse it.
  let senderCandidate: SenderAddress | null = params.fromAddress ?? null
  if (!senderCandidate) {
    const { resolveTenantSenderAddress } = await import("@/lib/direct-mail/piece-type")
    const resolved = await resolveTenantSenderAddress({ brokerageId: params.brokerageId, teamId: params.teamId ?? null, agentUserId: params.userId ?? null })
    senderCandidate = resolved.address
    if (!senderCandidate && resolved.refusal) return { success: false, providerKey, error: `Not mailed — ${resolved.refusal}` }
  }
  const senderGate = decideSenderAddress(senderCandidate, { platformLobAddressId: process.env.LOB_RETURN_ADDRESS_ID })
  if (!senderGate.ok) return { success: false, providerKey, error: `Not mailed — sender address refused (${senderGate.code}): ${senderGate.reason}` }
  const from = senderGate.from
  const mergeVars = params.mergeVars ?? {}
  // WAVE 150 (lane 150R Outside-lane 1): the dispatcher's at-most-once rests on the action ledger; Lob's own Idempotency-Key is
  // passed as the SDK create(params, headers) second argument.
  // WAVE 153 (lane 153S): EVERY mail intent is keyed now (intentLedgerContext), so the header is always the ledger row's key —
  // a recovery re-send of the same intent inside Lob's idempotency window returns the ORIGINAL piece instead of printing a
  // second one — and the same key rides the piece's metadata, so recovery can ask Lob "did this intent become a piece?"
  // (list filtered by metadata) when the process died before the piece id was written.
  const lobKey = mailIntentKey ? lobIntentKey(mailIntentKey) : null
  const lobHeaders: Record<string, string> = lobKey ? { "Idempotency-Key": lobKey } : {}
  const lobMetadata: Record<string, string> = lobKey ? { intent_key: lobKey.slice(0, 500) } : {}
  // R5 — a BACK is never the FRONT. The postcard back is the caller's distinct id, else the global postcard-back format
  // template; the self-mailer outside must be given and distinct. Refused before any spend.
  let back: string | null = null
  if (pieceType === "postcard" || pieceType === "self_mailer") {
    if (params.backTemplateId) back = params.backTemplateId
    else if (pieceType === "postcard") {
      const { routeMailFormat } = await import("@/lib/direct-mail/piece-type")
      const r = routeMailFormat("postcard")
      back = r.ok ? r.templates.backTemplateId ?? null : null
    }
    if (!back || back === params.templateId) {
      return { success: false, providerKey, error: `Lob ${pieceType === "postcard" ? "postcard back" : "self-mailer outside"} template missing or identical to the front — every side needs its own template (set LOB_POSTCARD_BACK_TEMPLATE_ID / pass a distinct backTemplateId); nothing was mailed.` }
    }
  }

  // Approx Lob per-piece cost by type (telemetry only; reconciled against Lob invoices).
  const COST: Record<DirectMailPieceType, number> = DIRECT_MAIL_PIECE_COST_USD

  // Budget gate — Lob is the priciest platform-paid vendor. The SAME shared
  // pre-flight the email/SMS/phone dispatchers run: month-to-date vendor-spend
  // ceiling BEFORE incurring spend, so a runaway agent or bulk mail send can't
  // blow past the brokerage's plan-tier budget on the most expensive channel.
  // addCost is the per-piece figure BY MAIL SIZE (letter/postcard/self-mailer)
  // and matches the figure metered into vendor_usage_tracking below. A blocked
  // send is ledgered (Exception Center); a broken budget check FAILS OPEN.
  const mailBudget = await vendorBudgetPreflight({
    brokerageId: params.brokerageId,
    channel: "direct_mail",
    vendorKey: "lob",
    addCost: COST[pieceType],
    systemSource: params.systemSource,
  })
  if (mailBudget.refusal) return mailBudget.refusal

  // LAST gate before the mailpiece, because it is the only one that costs money.
  const corrected: { patch?: Record<string, unknown> } = {}
  const addressHeld = await mailedAddressGate(params, leadRow, corrected)
  if (addressHeld) return addressHeld
  if (corrected.patch) {
    // Print Lob's standardized address, not the one it corrected.
    const p = corrected.patch as { mailing_address?: string; mailing_city?: string; mailing_state?: string; mailing_zip?: string }
    if (p.mailing_address) { to.address_line1 = p.mailing_address; delete (to as { address_line2?: string }).address_line2 }
    if (p.mailing_city) to.address_city = p.mailing_city
    if (p.mailing_state) to.address_state = p.mailing_state
    if (p.mailing_zip) to.address_zip = p.mailing_zip
    // The recipient row records what was actually mailed, so a returned piece is compared against that.
    const person = params.contactId ? { column: "contact_id", id: params.contactId } : params.leadId ? { column: "lead_id", id: params.leadId } : null
    if (person) {
      const { error: recErr } = await createServiceClient().from("direct_mail_recipients")
        .update({ address_line1: to.address_line1, city: to.address_city, state: to.address_state, zip: to.address_zip })
        .eq("brokerage_id", params.brokerageId).eq(person.column, person.id).eq("address_line1", params.mailingAddress).eq("delivery_status", "pending")
      if (recErr) console.error(`[dispatch] corrected address NOT written to the recipient row: ${recErr.message}`)
    }
  }

  let data: { id?: string }
  try {
    if (pieceType === "postcard") {
      data = await lob.postcards.create({
        to,
        from,
        front: params.templateId,
        back,
        size: params.size ?? "4x6",
        merge_variables: mergeVars,
        ...(lobKey ? { metadata: lobMetadata } : {}),
      }, lobHeaders)
    } else if (pieceType === "self_mailer") {
      data = await lob.selfMailers.create({
        to,
        from,
        inside: params.templateId,
        outside: back,
        size: params.size ?? "6x18_bifold",
        merge_variables: mergeVars,
        color: params.color ?? true,
        ...(lobKey ? { metadata: lobMetadata } : {}),
      }, lobHeaders)
    } else {
      data = await lob.letters.create({
        to,
        from,
        file: params.templateId,
        merge_variables: mergeVars,
        color: params.color ?? false,
        ...(lobKey ? { metadata: lobMetadata } : {}),
      }, lobHeaders)
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    return { success: false, providerKey, error: `Lob API error: ${msg}` }
  }

  void logVendorUsage({
    vendorName: providerKey,
    usageType: "pieces_mailed",
    unitCount: 1,
    estimatedCost: COST[pieceType],
    systemSource: params.systemSource ?? "dispatch",
    brokerageId: params.brokerageId,
    agentId: params.agentId,
    leadId: params.leadId,
    metadata: {
      lob_id: data.id,
      piece_type: pieceType,
      template_id: params.templateId,
      provider_key: providerKey,
      ...(params.metadata ?? {}),
    },
  })

  // ── OUTCOME RECONCILIATION: a Lob ACCEPT is not a delivery ─────────────────
  // A physical piece takes days and can be re-routed or returned to sender. The
  // claim opens pending against the Lob piece id; app/api/webhooks/lob-events
  // proves or contradicts it as the piece moves.
  void (async () => {
    const { recordOutcomeClaim } = await import("@/lib/outcomes/reconciliation-ledger")
    await recordOutcomeClaim({
      brokerageId: params.brokerageId,
      channel: "direct_mail",
      // Lob's SDK types id as optional; a piece with no id cannot be reconciled, so
      // the claim records that honestly rather than coercing a fake reference.
      providerRef: data.id ?? null,
      claimedStatus: "accepted_by_lob",
      entityType: "direct_mail",
      contactId: params.contactId ?? null,
      leadId: params.leadId ?? null,
      claimedByManager: "campaign_orchestrator",
    })
  })().catch(() => {})

  return { success: true, providerKey, messageId: data.id, budgetWarning: mailBudget.warning }
  }, dispatchLedgerHooks(mailCost, params))
}

// ─── VIDEO (superadmin-controlled, system-only) ───────────────────────────────
// video is SYSTEM_ONLY and the engine is PLATFORM-LOCKED to D-ID + ElevenLabs —
// agent's own avatar (did_photo_url / did_video_url) + cloned voice
// (elevenlabs_voice_id) from agent_voice_profiles. HeyGen is NOT a selectable or
// reachable path: there is no HeyGen branch.

export interface DispatchVideoParams extends DispatchActorContext {
  /** Rendered narration script (the D-ID avatar reads this). */
  templateId: string
  recipientEmail: string
  recipientName?: string
  scriptVars?: Record<string, string>
  metadata?: Record<string, unknown>
  /**
   * The ElevenLabs-mapped language code (lib/video/multilingual-reel.ts
   * localeToElevenLabsLanguage output — DEFAULT_LANGUAGE "en" or unset means
   * "let ElevenLabs auto-detect from the text", the prior behavior BYTE-FOR-
   * BYTE). ADDITIVE: omitting this changes nothing for any existing caller.
   *
   * BUILT to close a measured gap (lib/kernel/manager-registry.ts
   * multilingual_reels entry, "NOT DELIVERED, STATED PLAINLY", wave 26):
   * commissionMultilingualReel stamped ai_video_projects.video_metadata with
   * tts_model / tts_language_code and NOTHING downstream ever read them — this
   * TTS call is that reader.
   *
   * NOT forwarded as ElevenLabs' `language_code` request param below (wave 52
   * research finding — see dispatchVideoViaDID's TTS call): `eleven_multilingual_v2`,
   * the model this call always uses, is not on ElevenLabs' language-enforcement
   * allowlist (only Turbo v2.5 / Flash v2.5 are) — sending it there risks a 400.
   * The field is kept on this type as the resolved-language record callers
   * (welcome-avatar-video.ts, intro-video-reactor.ts) already build their
   * scripts in — translateReelScript / the generatePersonaCopy `language`
   * directive is what actually makes the *text* non-English; multilingual_v2
   * then auto-detects the language correctly from that text with no param
   * needed.
   */
  ttsLanguageCode?: string | null
  /**
   * WAVE 80C — the BODY VISUAL this avatar clip serves (lib/video/body-visual-
   * model.ts). A caller that composites the clip into a Remotion body passes
   * the staged plan; when a segment is `avatar_pip` the D-ID request asks for
   * a KEYED (transparent webm) presenter — `background.color:false` on /clips,
   * `TransparentBackground` on V4 — so Remotion composites the person over the
   * body's background / b-roll / photos. A photo-sourced /talks render has no
   * transparent output and stays opaque (recorded in the usage metadata).
   * Absent → this is a bare talking head, planned as one full-frame presenter
   * (bareTalkingHeadPlan) and gated the same way: PLAN BEFORE SEND.
   */
  bodyVisualPlan?: BodyVisualPlan | null
}

export async function dispatchVideo(params: DispatchVideoParams): Promise<DispatchResult> {
  // ── AUTONOMY GATE: hold an autonomous send from a manager outside its trust boundary ──
  const autonomyHeld = await autonomyGate(params, "video")
  if (autonomyHeld) return autonomyHeld
  // ── De-Conflict gate (over-touch suppression) ────────────────────────────
  // OWNER RULING: video is NOT a channel. The channels are email / phone /
  // voicedrop / in-app / sms / blog / direct mail / ad / newsletter / podcast —
  // a video is DELIVERED IN an sms or an email. This function takes a
  // recipientEmail and sends over email, so the send consumes the CONTACT'S
  // EMAIL ALLOWANCE and is counted against it. A "video" cap counted nothing:
  // no ledger stores 'video' as a distinct budget, so it capped one imaginary
  // lane while the real email lane stayed uncounted for this send.
  //
  // NOT REINVENTED HERE: the old comment claimed a "1 video / 21 days" render
  // budget. D-ID render cost IS real, but it is a SPEND control, not an
  // over-touch control, and the platform already meters renders (usageType:
  // "video_renders" below). Adding a second cap shaped like a channel is how
  // the video-as-channel drift started; a render budget belongs on the metering
  // side and is the owner's call, not something to smuggle back in here.
  if (params.contactId) {
    const deferred = await deconflictGate({
      brokerageId:  params.brokerageId,
      channel:      "email",
      contactId:    params.contactId,
      recipientEmail: params.recipientEmail,
      systemSource: params.systemSource, receipt: params,
    })
    if (deferred) return deferred
  }

  const { providerKey } = await resolveProvider({
    providerType: "video",
    actorContext: {
      userId: params.userId ?? params.brokerageId,
      brokerageId: params.brokerageId,
      teamId: params.teamId,
    },
  })

  // BUSINESS RULE (platform-locked): the avatar/explainer video engine is D-ID +
  // ElevenLabs ONLY. No provider selection, no HeyGen cost-fallback.
  return dispatchVideoViaDID({ params, providerKey })
}

// ─── D-ID + ElevenLabs path (default per plan) ────────────────────────────────
async function dispatchVideoViaDID({
  params,
  providerKey,
}: {
  params: DispatchVideoParams
  providerKey: string
}): Promise<DispatchResult> {
  const didApiKey = process.env.DID_API_KEY
  const elApiKey = process.env.ELEVENLABS_API_KEY

  if (!didApiKey || !elApiKey) {
    return {
      success: false,
      providerKey,
      error:
        "Video provider (D-ID + ElevenLabs) not configured. Set DID_API_KEY and ELEVENLABS_API_KEY in the platform Settings → Providers page.",
    }
  }

  // Resolve agent's D-ID + ElevenLabs identity profile.
  // agent_voice_profiles.agent_id FKs to agents(id), NOT users(id).
  // Callers pass users.id (params.userId), so we resolve through the
  // canonical helper so future producers don't re-discover the gotcha.
  const { createServiceClient } = await import("@/lib/supabase/service")
  const supabase = createServiceClient()

  // IDENTITY CLASS. params.agentId is ALREADY an agents id — feeding it to a
  // users→agents resolver looked up `agents WHERE user_id = <an agents id>`,
  // matched nothing, and returned the misleading "Voice clone not set up" for
  // an agent whose clone existed. Only params.userId needs resolving.
  let agentRecordId: string | null = params.agentId ?? null
  if (!agentRecordId) {
    if (!params.userId) {
      return { success: false, providerKey, error: "Cannot generate video — agent ID missing" }
    }
    const { resolveUserIdToAgentRecord } = await import("@/lib/kernel/agent-identity-resolver")
    agentRecordId = await resolveUserIdToAgentRecord(params.userId, params.brokerageId)
  }
  if (!agentRecordId) {
    return { success: false, providerKey, error: "Voice clone not set up. The agent must complete Settings → Voice & Avatar before videos can be generated." }
  }

  // WAVE 57: `did_avatar_id` added to the select — see this file's realism-
  // profile.ts companion note (§ D-ID V4 EXPRESSIVE — REACHABILITY FINDING).
  // Without it this call could never see that an agent has upgraded to a V4
  // Expressive presenter (an "@avt_"-marked id) and would silently keep using
  // the older /talks or /clips path for every outreach video regardless.
  const { data: didProfile } = await supabase
    .from("agent_voice_profiles")
    .select("elevenlabs_voice_id, did_photo_url, did_video_url, did_avatar_id, default_expression, expression_intensity")
    .eq("agent_id", agentRecordId)
    .maybeSingle()

  if (!didProfile?.elevenlabs_voice_id) {
    return {
      success: false,
      providerKey,
      error: "Voice clone not set up. The agent must complete Settings → Voice & Avatar before videos can be generated.",
    }
  }

  const sourceUrl = didProfile.did_video_url ?? didProfile.did_photo_url
  if (!sourceUrl) {
    return {
      success: false,
      providerKey,
      error: "Avatar not set up. The agent must upload a headshot or video clip in Settings → Voice & Avatar.",
    }
  }

  const isVideoSource = !!didProfile.did_video_url

  // ── VIDEO-SOURCED AVATAR CONSENT GATE (wave 72D — lib/did/avatar-consent-
  // gate.ts's header has the full gap this closes) ──────────────────────────
  // `did_video_url` is written straight through POST /api/agent/update-video-
  // profile with NO consent check — a video used to drive a talking avatar
  // requires D-ID's verified on-camera consent statement
  // (lib/did/consent.ts::consentRequiredFor("video")), same as
  // app/api/did/create-avatar already enforces for the persistent-avatar path.
  // A V4 expressive presenter uses `avatar_id`, not this raw sourceUrl — that
  // avatar was already gated at creation time (create-avatar mints it, never
  // this dispatch), so the check applies to every non-V4 source: the video AND,
  // since wave 159 round QZ, the photo (`did_photo_url` is written with no
  // consent step either; consentRequiredFor is true for both kinds). Refused
  // BEFORE the ElevenLabs TTS call so a refused render does not also spend TTS
  // cost on audio nobody can use.
  if (presenterTypeForTwin(didProfile.did_avatar_id) !== "expressive") {
    const { requireConsentForVideoAvatarSource } = await import("@/lib/did/avatar-consent-gate")
    const consentCheck = await requireConsentForVideoAvatarSource(supabase, agentRecordId, sourceUrl, { agentsOwnFace: true })
    if (!consentCheck.ok) {
      return { success: false, providerKey: "did", error: consentCheck.refusal.message }
    }
  }

  // Render the script with template variables filled in.
  const renderedScript = (params.scriptVars ? Object.entries(params.scriptVars) : []).reduce(
    (acc, [k, v]) => acc.replace(new RegExp(`{{\\s*${k}\\s*}}`, "g"), String(v ?? "")),
    String(params.templateId ?? "")
  ) || JSON.stringify(params.scriptVars ?? {})

  // ─── PLAN BEFORE SEND (wave 80C — owner: "if the script is going to need
  // visuals ai agent plans this before sending") ─────────────────────────────
  // The ONE gate every provider door runs (lib/video/body-visual-model.ts
  // gateVisualPlanForDispatch), BEFORE the ElevenLabs and D-ID spend below. A
  // composited clip brings the director's plan; a bare outreach talking head
  // is planned here as one full-frame presenter over the spoken script — so
  // an empty script, a plan whose assets are missing, or b-roll on a no-b-roll
  // purpose is refused with the reason, never rendered.
  const visualPlan = params.bodyVisualPlan ?? bareTalkingHeadPlan(renderedScript)
  const visualGate = gateVisualPlanForDispatch(visualPlan, {
    avatarClip: true, brollClips: 0, propertyPhotos: 0, screenshots: 0,
    ...(params.bodyVisualPlan ? assetsFromProps((params.metadata?.input_props as Record<string, unknown> | undefined) ?? {}, { avatarClip: true }) : {}),
  })
  if (!visualGate.ok) {
    return { success: false, providerKey: "did", error: `Video not sent — ${visualGate.reason}` }
  }
  const keyedWanted = planWantsKeyedPresenter(visualPlan)

  // ─── 1. Generate audio via ElevenLabs TTS ───────────────────────────────────
  // REALISM (wave 55): `voice_settings` was never sent on this call — every
  // avatar video's voice rode ElevenLabs' bare API default (stability 0.5,
  // similarity_boost 0.75, style 0), not a value anyone chose for a cloned
  // agent voice speaking to camera. ELEVENLABS_REALISM_VOICE_SETTINGS is the
  // ONE tuned constant (lib/video/realism-profile.ts — see its header for the
  // 2026-09-11 research), the same one lib/voice/elevenlabs-tts.ts's default
  // now uses, so this is not a second, differently-tuned answer to "what
  // sounds real" (§6). `apply_text_normalization: "auto"` is ElevenLabs'
  // documented middle ground for spelling out prices/dates correctly without
  // paying the latency cost on every short avatar-video line.
  //
  // WAVE 57 UPGRADE: model_id is now `elevenLabsModelForLane("avatar_narration",
  // …)` (lib/video/realism-profile.ts — eleven_v3, same billed rate as
  // multilingual_v2, see that file's research header) instead of a hardcoded
  // "eleven_multilingual_v2" literal — the exact §6 "second spelling of a
  // model choice" this repo's own doctrine forbids. withNaturalPauses inserts
  // v3 audio-tag pacing at sentence/paragraph boundaries — safe here because
  // this call has NO caption/subtitle consumer (script.type is "audio", so
  // D-ID never derives subtitles from renderedScript; captions for this
  // outreach-email video, if any, are a separate concern this dispatch does
  // not touch).
  const avatarTtsModel = elevenLabsModelForLane("avatar_narration", params.ttsLanguageCode)
  const pacedScript = withNaturalPauses(renderedScript, avatarTtsModel)
  // Same SDK adapter lib/voice/elevenlabs-tts.ts's buffered path uses
  // (lib/providers/elevenlabs/client.ts) — one TTS egress, same price.
  const ttsRes = await (await import("@/lib/voice/elevenlabs-tts")).synthesizeSpeech({ // wave 156 (156S): THE paid TTS door
    voiceId: didProfile.elevenlabs_voice_id,
    voiceUse: "video_narration", // wave 158 (158G): the cloned-voice gate's use
    text: pacedScript,
    modelId: avatarTtsModel,
    voiceSettings: ELEVENLABS_REALISM_VOICE_SETTINGS,
    brokerageId: params.brokerageId, idempotencyKey: (params.ledger?.idempotencyKey ?? (params.ledger?.cycle ? `did_dispatch:${params.brokerageId}:${params.contactId ?? params.recipientEmail}:${params.ledger.cycle}` : null)) ? `${params.ledger?.idempotencyKey ?? `did_dispatch:${params.brokerageId}:${params.contactId ?? params.recipientEmail}:${params.ledger?.cycle}`}:tts` : null, // budget, a receipt, characters booked once; a replayed send gets the SAME audio back, uncharged
    // `language_code` is DELIBERATELY NEVER sent here (wave 52 research
    // finding, DispatchVideoParams.ttsLanguageCode doc above, reconfirmed
    // for v3 in realism-profile.ts's wave-57 header): ElevenLabs only
    // enforces language_code on eleven_turbo_v2_5 / eleven_flash_v2_5 — v3,
    // like multilingual_v2 before it, either 400s or silently ignores it.
    // renderedScript is already IN the target language (the caller
    // translated it — translateReelScript / generatePersonaCopy's `language`
    // directive), so the model's own text auto-detection selects the
    // language, with nothing extra to pass here.
  })

  if (!ttsRes.success || !ttsRes.audioBuffer) {
    return { success: false, providerKey: "did", error: `ElevenLabs TTS error: ${ttsRes.error ?? ttsRes.errorCode ?? "unknown"}` }
  }

  // For D-ID we need a hosted audio URL — write to Supabase storage.
  const audioPath = `isa-videos/${agentRecordId}/${Date.now()}.mp3`
  const { error: uploadError } = await supabase.storage
    .from("media")
    .upload(audioPath, new Uint8Array(ttsRes.audioBuffer), { contentType: "audio/mpeg", upsert: false })
  if (uploadError) {
    return { success: false, providerKey: "did", error: `Failed to host audio: ${uploadError.message}` }
  }
  const { data: pub } = supabase.storage.from("media").getPublicUrl(audioPath)
  const audioUrl = pub.publicUrl

  // ─── 2. Submit to D-ID ──────────────────────────────────────────────────────
  // driver_expressions controls facial affect — without it the avatar reads
  // monotone, which is the #1 reason talking-head videos feel "uncanny" in
  // real-estate marketing. Default is a warm "happy" at 0.7 intensity (per
  // m112); per-agent override is read from agent_voice_profiles.
  const expression = (didProfile as { default_expression?: string }).default_expression ?? "happy"
  const intensity  = Number((didProfile as { expression_intensity?: number }).expression_intensity ?? 0.7)
  const driverExpressions = {
    expressions: [{ start_frame: 0, expression, intensity }],
  }

  // REALISM (wave 55): DID_TALK_REALISM_CONFIG is the ONE tuned `config` base
  // (lib/video/realism-profile.ts — stitch/fluent/pad_audio/result_format,
  // see its header for the 2026-09-11 D-ID docs research) spread into BOTH
  // branches. Before this fix the two branches disagreed on the same realism
  // concern (§6): the video-driven `/clips` branch had neither `fluent` nor
  // `pad_audio`, so a video-sourced avatar rendered with a visible jump-cut at
  // the loop point and a mid-viseme freeze on its last frame while the
  // photo-driven `/talks` branch already asked for one of the two (fluent)
  // but padded 0 seconds — no settling time before the cut either. Both now
  // get the SAME base config; `driver_url` and `driver_expressions` stay
  // per-branch/per-agent, which is a genuine difference (a custom driver video
  // needs no driver bank pick) and not a realism-setting drift.
  // WAVE 57: V4 EXPRESSIVE branch. presenterTypeForTwin (lib/did/agent-
  // presenter.ts — the ONE "@avt_" detector, §6, already used by
  // lib/did/index.ts's generateVideo()) tells us when this agent's
  // did_avatar_id is a V4 digital-twin presenter rather than a bare photo/
  // driver-video source. DID_TALK_REALISM_CONFIG (stitch/fluent/pad_audio) is
  // a TalksConfig shape that does not exist on V4's /expressives request at
  // all — see this file's realism-profile.ts companion note — so it is
  // deliberately NOT spread into this branch; only `result_format` carries
  // over, which is the one V4 config field this repo's research confirmed.
  const isV4Expressive = presenterTypeForTwin(didProfile.did_avatar_id) === "expressive"
  const expressiveSentimentFor: Record<string, string> = { happy: "happy", neutral: "neutral", serious: "serious", surprise: "surprise" }

  // WAVE 80C — the keyed presenter, ONE spelling (lib/did/contract.ts
  // transparentPresenterConfig): `background.color:false` + webm on /clips,
  // `TransparentBackground` + webm on V4, nothing on /talks (a photo render
  // has no alpha — the fallback is recorded below, never silent).
  const engine: DidSubmitEngine = isV4Expressive ? "expressives" : isVideoSource ? "clips" : "talks"
  const keyed = transparentPresenterConfig(engine, keyedWanted)

  const didPayload = isV4Expressive
    ? {
        avatar_id: (didProfile as { did_avatar_id?: string }).did_avatar_id,
        script: { type: "audio", audio_url: audioUrl },
        sentiment_id: expressiveSentimentFor[expression] ?? "neutral",
        ...keyed.body,
        config: { result_format: DID_TALK_REALISM_CONFIG.result_format, ...keyed.config },
      }
    : isVideoSource
    ? {
        source_url: sourceUrl,
        script: { type: "audio", audio_url: audioUrl },
        ...keyed.body,
        config: { ...DID_TALK_REALISM_CONFIG, driver_expressions: driverExpressions, ...keyed.config },
      }
    : {
        source_url: sourceUrl,
        script: { type: "audio", audio_url: audioUrl },
        driver_url: DID_NATURAL_DRIVER_URL,
        config: { ...DID_TALK_REALISM_CONFIG, driver_expressions: driverExpressions },
      }

  // THE PAID DOOR (wave 156, lane 156S) — lib/vendor-governance/paid-egress.ts runPaidEgress around the D-ID submit: the
  // tenant's vendor budget BEFORE D-ID is reached, an action receipt, the render booked ONCE on success under the send's
  // idempotency key (a retried send replays the job it already bought), and nothing booked for a refused submit. The TTS
  // characters are booked by the voice door above, so this books the D-ID leg only (WAVE 58's script-derived estimate,
  // minus the ElevenLabs share it used to fold in — the ledger feeds the overage invoice, §5, and must not count it twice).
  const didLedgerKey = params.ledger?.idempotencyKey ?? (params.ledger?.cycle ? `did_dispatch:${params.brokerageId}:${params.contactId ?? params.recipientEmail}:${params.ledger.cycle}` : null)
  // THE RECEIPT PLAN (wave 159 round QZ, lane QK — Z15): a personal video narrated by our voice door first (the hosted audio above),
  // then rendered — the plan names ONE voice row (voice.tts.synthesize, already booked) and the render; this receipt says so.
  const { speechReceiptPlan, stampSpeechPlan } = await import("@/lib/did/speech-route")
  const personalVideoPlan = speechReceiptPlan("did_personal_video", { route: "standalone_tts_then_did" })
  const didPaid = await (await import("@/lib/vendor-governance/paid-egress")).runPaidEgress<import("@/lib/agentic-os/connector-gateway").GatewayResponse<{ id?: string }>>({
    brokerageId: params.brokerageId, vendor: "did", usageType: "video_renders", action: "video.did.render", units: 1,
    estimatedCostUsd: Math.max(0, Math.round((estimateAvatarRenderCostUsd(pacedScript) - elevenLabsUsdForChars(pacedScript.length)) * 10000) / 10000),
    subject: { type: params.contactId ? "contact" : "did_talk", id: params.contactId ?? null, ref: engine },
    actor: params.userId ? { type: "user", userId: params.userId } : { type: "system" },
    idempotencyKey: didLedgerKey, systemSource: params.systemSource ?? "dispatch",
    metadata: {
      agent_id: params.agentId ?? null, lead_id: params.leadId ?? null,
      mode: isV4Expressive ? "expressive" : isVideoSource ? "clip" : "talk",
      recipient_email: params.recipientEmail,
      provider_key: "did",
      // Wave 80C — what the body plan asked for and what the engine could do.
      body_visual: bodyVisualStamp(visualPlan),
      transparent_requested: keyedWanted,
      transparent: keyed.resultFormat === "webm",
      result_format: keyed.resultFormat,
      ...(keyed.fallbackReason ? { transparent_fallback_reason: keyed.fallbackReason } : {}),
      ...(params.metadata ?? {}),
      ...stampSpeechPlan(personalVideoPlan),
    },
  }, () => callConnector<{ id?: string }>({
    connector: "did",
    baseUrl: "https://api.d-id.com",
    path: isV4Expressive ? "/expressives" : isVideoSource ? "/clips" : "/talks",
    method: "POST",
    auth: { style: "basic", username: didApiKey, password: "" },
    body: didPayload,
  }), (r) => ({ ok: r.ok && !!r.data?.id, providerRef: r.data?.id ?? null, error: r.ok ? null : (r.error ?? `HTTP ${r.status}`) }))
  if (!didPaid.ran && didPaid.reason === "budget_refused") {
    return { success: false, providerKey: "did", error: `Vendor budget exceeded — D-ID render paused (${didPaid.detail})` }
  }
  const didRes = didPaid.ran ? didPaid.result : { ok: !!didPaid.providerRef, status: null, data: didPaid.providerRef ? { id: didPaid.providerRef } : null, error: didPaid.providerRef ? null : didPaid.detail }

  if (!didRes.ok) {
    return { success: false, providerKey: "did", error: `D-ID API error: ${didRes.error ?? `HTTP ${didRes.status}`}` }
  }

  const didData = didRes.data ?? {}
  return { success: true, providerKey: "did", messageId: didData.id }
}

// ─────────────────────────────────────────────────────────────────────────────
// WEB SEARCH — search enrichment + intent discovery (wave 82 lane A)
// ─────────────────────────────────────────────────────────────────────────────
// Owner verbatim (wave 82): "osint is supposed to be a free provider for intent behavior
// acquisition and a free search enrichment. exa can also be used for these". Not a send — a
// PROVIDER dispatch like the others: one door, a tenant to attribute to, the spend booked.
// Exa is the rung (exa.ai/docs/reference/pricing, 2026-09-25: /search $7 per 1k requests up to
// 10 results + $1/1k pages per content type; $10/month free-tier credit ≈ 1,400 searches — so
// low-volume enrichment is effectively free, and never unmetered). The KEYLESS free OSINT lane
// (Nominatim / Overpass / Census, lib/external/osint-free.ts) answers PLACE questions and runs
// first in the enrichment drain; it holds no people index, so a person-mention search starts
// here. PLATFORM-PAID: booked to vendor_usage_tracking via meterVendorSpend (vendor "exa"),
// brokerage-attributed for telemetry, never a tenant meter.

export interface DispatchWebSearchParams {
  /** Tenant the spend is attributed to — resolved server-side by the caller (§4). */
  brokerageId: string | null
  query: string
  numResults?: number
  startPublishedDate?: string
  includeDomains?: string[]
  /** `estimate_comparison` (wave 83C): lib/marketing/estimate-web-search.ts
   *  finding what realtor.com / redfin.com / homes.com publish for a tenant's
   *  territory property — booked like the other two, never a screenshot. */
  /** `provider_setup_research` (wave 138B): lib/agentic-os/connector-healer.ts researching a
   *  failing-but-UP provider's current docs / changelog / status page — cost-capped by the healer. */
  purpose: "search_enrichment" | "intent_acquisition" | "estimate_comparison" | "provider_setup_research"
  metadata?: Record<string, unknown>
}

export interface DispatchWebSearchResult {
  ok: boolean
  provider: "exa" | "none"
  results: import("@/lib/external/exa-client").ExaResult[]
  costUsd: number
  reason: string
}

export async function dispatchWebSearch(params: DispatchWebSearchParams): Promise<DispatchWebSearchResult> {
  if (!params.brokerageId) {
    return { ok: false, provider: "none", results: [], costUsd: 0, reason: "no tenant — a tenant-less billed web search is refused (§4)" }
  }
  if (!params.query?.trim()) {
    return { ok: false, provider: "none", results: [], costUsd: 0, reason: "empty query" }
  }
  if (!process.env.EXA_API_KEY) {
    return { ok: false, provider: "none", results: [], costUsd: 0, reason: "Exa not configured (EXA_API_KEY unset) — no search provider" }
  }
  const { exaSearch } = await import("@/lib/external/exa-client")
  const r = await exaSearch({
    query: params.query.trim(),
    numResults: Math.max(1, Math.min(params.numResults ?? 10, 25)),
    startPublishedDate: params.startPublishedDate,
    includeDomains: params.includeDomains,
  })
  if (r.cost > 0) {
    const { meterVendorSpend } = await import("@/lib/vendor-governance/meter-vendor")
    await meterVendorSpend({
      vendorName: "exa",
      usageType: params.purpose,
      cost: r.cost,
      brokerageId: params.brokerageId,
      systemSource: params.purpose,
      metadata: { results: r.results.length, ...(params.metadata ?? {}) },
    }).catch(() => false)
  }
  return { ok: true, provider: "exa", results: r.results, costUsd: r.cost, reason: `${r.results.length} result(s) from Exa` }
}

// ─── WAVE 156 (lane 156M) — THE SEND RECEIPT CARRIES THE ARBITER'S VERDICT ──────────────────────────────────────────────────
// lib/kernel/manager-registry.ts `arbiter_decision_contract` named this as STILL PARTIAL: "the send dispatcher does not yet copy the
// deconflict verdict onto its ledger row". The de-confliction engine (lib/kernel/deconflict/index.ts evaluateDeconflict — the ONE decider
// for a contact's touches, decider ai_isa) runs INSIDE the claimed send; its verdict, allowed OR refused, is remembered against the send's
// params object and written onto the SAME settle the send already makes (governancePatch on success / a non-gate failure, merged into the
// refusing gate's record otherwise) — no extra round trip, nothing else the claim wrote is lost. A send the gate never ran for (no
// recipient key) carries no verdict: absent, never a guessed "allowed".

/** The verdict each in-flight send's de-confliction returned, keyed by its params object (read once by its own settle). */
const DECONFLICT_VERDICT = new WeakMap<object, Record<string, unknown>>()

/** Remember a de-confliction verdict for the send whose params object is `receipt`. The accountable decider is the engine's own. */
function rememberDeconflictVerdict(receipt: object, d: Awaited<ReturnType<typeof evaluateDeconflict>>, channel: string, requestingManager: string | null): void {
  DECONFLICT_VERDICT.set(receipt, {
    allowed: d.allowed, conflict_class: "same_contact", decider: "ai_isa", survivor: "lib/kernel/deconflict/index.ts evaluateDeconflict",
    channel, requesting_manager: requestingManager, touches_in_window: d.touchesInWindow, policy_max: d.policyMax, window_days: d.windowDays,
    fatigue_risk: d.fatigueRisk ?? null, fatigue_steps: d.fatigueSteps ?? 0, reason: d.reason ?? null,
  })
}

/** The `{ deconflict }` governance keys for a send's receipt (empty when the gate did not run for it). */
function deconflictVerdictPatch(params: object | undefined): Record<string, unknown> {
  const v = params ? DECONFLICT_VERDICT.get(params) : undefined
  return v ? { deconflict: v } : {}
}

/** A settle the dispatcher returns unchanged today, with the verdict merged onto the claimed record (lib/kernel/action-ledger.ts withGovernancePatch). */
function withDeconflictVerdict(s: ReturnType<typeof settleDispatchResult>, params: object | undefined): ReturnType<typeof settleDispatchResult> {
  const patch = deconflictVerdictPatch(params)
  return patch.deconflict ? { ...s, governancePatch: patch } : s
}

// ─── WAVE 156 (lane 156M, round 2) — A HELD SEND IS RELEASED CARRYING THE APPROVAL'S DECISION ─────────────────────────────────
// Before this, a stated-origin send the sink HELD ("a person verifies") wrote one `comms.decision.wait` row and nothing could act on
// it: the hold named a human next trigger with no door behind it. Now:
//   1. the hold row keeps the send's envelope (heldSendEnvelope — the same params the dispatcher would have used, minus origin / ledger);
//   2. approveHeldSend: an authorized person's approval is ONE decision row (plane approval, verdict approved → ALLOW) on THIS tenant, with
//      an expiry and the conversation head it saw (thread_head: the newest message id for the contact) as its known fact;
//   3. releaseApprovedSend: re-reads the approval and the hold tenant-pinned, re-reads the thread head FRESH, and re-dispatches the held
//      send CARRYING decisionRefFromRow(approval) — so the sink (lib/kernel/action-ledger.ts sinkRule) refuses an expired approval or one
//      superseded by a newer message; another tenant's approval is never found by the pinned read. The release is keyed on the approval
//      (cycle `release:<approval id>`), so a double click sends at most once; every gate of the dispatcher runs again on fresh facts.
// The caller resolves the tenant and the approver from the SESSION (CLAUDE.md §4) and checks the approver's authority first.

/** What a person may approve later: the held send's own params, minus origin / ledger. Withheld (null) above the replay size cap. */
function heldSendEnvelope(params: DispatchActorContext, channel: "email" | "sms"): { kind: "email" | "sms"; params: Record<string, unknown> } | null {
  const { origin: _o, ledger: _l, ...rest } = params as unknown as Record<string, unknown>
  void _o; void _l
  try {
    const json = JSON.stringify(rest)
    return json.length <= SEND_INTENT_REPLAY_MAX_BYTES ? { kind: channel, params: JSON.parse(json) as Record<string, unknown> } : null
  } catch { return null }
}

/** The fact a send approval rests on: the newest message in the contact's thread (tenant-pinned). null = refused / unreadable. */
async function threadHeadFact(svc: { from: (t: string) => any }, brokerageId: string, contactId: string | null, asOf?: string | null): Promise<{ type: string; id: string | null; version: string } | null> {
  if (!contactId) return { type: "thread_head", id: null, version: "no_contact" }
  // `asOf` (round 3): the head the HELD proposal was drafted against — a message after it means the thread moved on.
  let q = svc.from("messages").select("id, created_at").eq("brokerage_id", brokerageId).eq("contact_id", contactId)
  if (asOf) q = q.lte("created_at", asOf)
  const { data, error } = await q.order("created_at", { ascending: false }).limit(1)
  if (error) return null
  const top = Array.isArray(data) && data[0] ? (data[0] as { id: string }) : null
  return { type: "thread_head", id: contactId, version: top?.id ?? "empty" }
}

// ─── WAVE 159 (lane 159J, gate G159-20 — "ownership transfer / role revocation invalidates a stale action") ───────────────────
// A PERSISTED send (a held send an approver releases later, or a crash-mid-send intent the recovery net re-dispatches) carries the
// sender it was written for. Before this, both replay doors re-dispatched that envelope as it was: an agent who LEFT (agents.is_active
// false — lib/agents/agent-deactivation.ts) or whose Contact was TRANSFERRED to another agent (contacts.agent_id moved) still had the
// message go out from their own mailbox, days later, to a person who now belongs to someone else (owner ruling OC-6: an agent acts on
// THEIR Contacts, never another agent's). Every other gate ran again on the replay; this one fact was never re-read.
// Now both replay doors ask replaySenderStanding first: the sender's seat and the Contact's current owner, read FRESH and
// tenant-pinned. A stale envelope is never sent — the release closes the hold (superseded) and the recovery net cancels the intent
// (recovery_cancelled, said in words). An unreadable fact refuses (fail closed). A fresh send is unchanged: its caller resolved the
// sender from the record a moment ago.

/** The facts a replayed sender is judged on (read by replaySenderStanding; PURE input). */
export interface ReplaySenderFacts {
  brokerageId: string
  /** The agent mailbox the envelope speaks from (sendAsAgentUserId — STRICT: the seat must still stand). */
  sendAsUserId: string | null
  /** An SMS line's user (provider_scope.user_id — LENIENT: refused only when that user's agent seat exists and is inactive). */
  lineUserId?: string | null
  /** The sender's agents row in THIS tenant (null = no seat here). */
  senderSeat: { id: string; isActive: boolean | null } | null
  /** The line user's agents row in this tenant (lenient check). */
  lineSeat?: { id: string; isActive: boolean | null } | null
  /** The Contact the send is addressed to: undefined = not a contact send; null = the contact is gone from this tenant. */
  contact?: { agentId: string | null } | null
}

/** PURE. Whether a persisted send may still speak for its sender. `stale` is a plain-English reason, or null when it stands.
 *  Module-private: its one caller is replaySenderStanding below, which scripts/wave159-j-guard.ts drives case by case. */
function replaySenderVerdict(f: ReplaySenderFacts): { stale: string | null } {
  if (f.sendAsUserId) {
    if (!f.senderSeat) return { stale: "the agent it was written to come from no longer has a seat in this brokerage" }
    if (f.senderSeat.isActive === false) return { stale: "the agent it was written to come from was deactivated" }
  }
  if (f.lineUserId && f.lineSeat && f.lineSeat.isActive === false) return { stale: "the agent whose line it was written to go out on was deactivated" }
  if (f.contact === null) return { stale: "the contact it was addressed to is no longer in this brokerage" }
  if (f.sendAsUserId && f.senderSeat && f.contact && f.contact.agentId && f.contact.agentId !== f.senderSeat.id) {
    return { stale: "the contact was transferred to another agent after it was written" }
  }
  return { stale: null }
}

/**
 * The sender's standing for a REPLAYED send, read fresh and tenant-pinned (agents by user_id + brokerage; the contact by its primary
 * key + brokerage — contacts.id, never contact_id). `unreadable` = a refused read (the caller fails closed). Never throws.
 * @proofSeam driven by scripts/wave159-j-guard.ts through releaseApprovedSend and recoverOutcomeUnknownSends.
 */
export async function replaySenderStanding(
  svc: { from: (t: string) => any },
  a: { brokerageId: string; sendAsUserId: string | null; lineUserId?: string | null; subjectType: string | null; subjectId: string | null },
): Promise<{ stale: string | null; unreadable: string | null }> {
  try {
    const seatOf = async (userId: string): Promise<{ seat: { id: string; isActive: boolean | null } | null; error: string | null }> => {
      const { data, error } = await svc.from("agents").select("id, is_active").eq("user_id", userId).eq("brokerage_id", a.brokerageId).maybeSingle()
      if (error) return { seat: null, error: `sender seat read refused: ${error.message}` }
      const r = data as { id?: string; is_active?: boolean | null } | null
      return { seat: r?.id ? { id: r.id, isActive: r.is_active ?? null } : null, error: null }
    }
    let senderSeat: ReplaySenderFacts["senderSeat"] = null
    if (a.sendAsUserId) {
      const s = await seatOf(a.sendAsUserId)
      if (s.error) return { stale: null, unreadable: s.error }
      senderSeat = s.seat
    }
    let lineSeat: ReplaySenderFacts["lineSeat"] = null
    if (a.lineUserId && a.lineUserId !== a.sendAsUserId) {
      const s = await seatOf(a.lineUserId)
      if (s.error) return { stale: null, unreadable: s.error }
      lineSeat = s.seat
    } else if (a.lineUserId) lineSeat = senderSeat
    let contact: ReplaySenderFacts["contact"] = undefined
    if (a.subjectType === "contact" && a.subjectId) {
      const { data, error } = await svc.from("contacts").select("id, agent_id").eq("id", a.subjectId).eq("brokerage_id", a.brokerageId).maybeSingle()
      if (error) return { stale: null, unreadable: `contact owner read refused: ${error.message}` }
      const c = data as { id?: string; agent_id?: string | null } | null
      contact = c?.id ? { agentId: c.agent_id ?? null } : null
    }
    const v = replaySenderVerdict({ brokerageId: a.brokerageId, sendAsUserId: a.sendAsUserId, lineUserId: a.lineUserId ?? null, senderSeat, lineSeat, contact })
    return { stale: v.stale, unreadable: null }
  } catch (e) {
    return { stale: null, unreadable: e instanceof Error ? e.message : String(e) }
  }
}

/** The approval TTL: a person's approval of a held send is valid for this long, then a fresh decision is needed. */
export const HELD_SEND_APPROVAL_TTL_MINUTES = 24 * 60

/**
 * A person approves ONE held send. Refused when the hold is not this tenant's, is not a held `comms.*.propose`, kept no envelope, or the
 * thread cannot be read. Idempotent per hold (one approval row; a second approve returns the same decision). Never sends.
 */
export async function approveHeldSend(
  svc: { from: (t: string) => any },
  a: { brokerageId: string; holdId: string; approverUserId: string; authority: string; ttlMinutes?: number; now?: Date },
): Promise<{ ok: true; approvalId: string } | { ok: false; error: string }> {
  if (!a.brokerageId || !a.holdId || !a.approverUserId || !a.authority?.trim()) return { ok: false, error: "approval_incomplete: tenant, hold, approver and authority are required" }
  const { data: hold, error } = await svc.from("agent_action_ledger").select("id, action, status, subject_type, subject_id, detail, created_at").eq("id", a.holdId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error) return { ok: false, error: `hold_read_refused: ${error.message}` }
  const h = hold as { id: string; action: string; status: string; subject_type: string; subject_id: string | null; detail: Record<string, any> | null; created_at?: string | null } | null
  if (!h) return { ok: false, error: "hold_not_found: no held send with that id in this tenant" }
  if (h.action !== "comms.decision.wait" || h.status !== "skipped" || !/^comms\.(?:sms|email)\.propose$/.test(String(h.detail?.proposed_action ?? ""))) return { ok: false, error: "not_a_held_send: only a held outbound proposal can be approved here" }
  if (!h.detail?.held_send) return { ok: false, error: "no_envelope: the hold kept no send to release (too large, or held before 156M) — the proposal must be made again" }
  const closed = await heldSendClosure(svc, a.brokerageId, h.id)
  if (closed) return { ok: false, error: `hold_closed: this held send was already ${closed} — it is not sent` }
  const now = a.now ?? new Date()
  // WAVE 157 (157R.2, D08): a hold past the tenant's review window is never approved into a send — it EXPIRES (durably, here, on
  // the approver's attempt) and the queue offers the repair path (repairExpiredHeldSend) against the conversation as it stands now.
  const policy = await loadHeldSendExpiryPolicy(svc, a.brokerageId)
  if (heldSendExpiryState(h.created_at ?? null, now, policy.days).expired) {
    const ex = await expireHeldSend(svc, { brokerageId: a.brokerageId, holdId: h.id, now, policyDays: policy.days, trigger: "approval attempt", attemptedByUserId: a.approverUserId })
    return { ok: false, error: ex.ok ? `hold_expired: this held send passed its ${policy.days}-day review window unreviewed — it was not sent; re-draft it against the current conversation` : `hold_expired: ${ex.error}` }
  }
  const contactId = h.subject_type === "contact" ? h.subject_id : null
  const head = await threadHeadFact(svc, a.brokerageId, contactId, h.created_at ?? null)
  if (!head) return { ok: false, error: "thread_unreadable: the conversation could not be read — nothing approved (fail closed)" }
  const expiresAt = new Date(now.getTime() + (a.ttlMinutes ?? HELD_SEND_APPROVAL_TTL_MINUTES) * 60_000).toISOString()
  const verification = { kind: "authorized_human" as const, userId: a.approverUserId, authority: a.authority.trim(), at: now.toISOString() }
  const key = `${a.brokerageId}:held_send_approval:${h.id}`
  const r = await recordNonAction({
    brokerageId: a.brokerageId, domain: "comms", decision: "send_touch", actor: { type: "user", userId: a.approverUserId }, subject: { type: h.subject_type, id: h.subject_id },
    reasonCode: "HUMAN_REQUESTED", reasonDetail: `approved the held ${String(h.detail.proposed_action)} (hold ${h.id})`, idempotencyKey: key,
    detail: { approves: h.id, governance: governanceRecord({
      plane: "approval", verdict: "approved", scope: { brokerageId: a.brokerageId, userId: a.approverUserId }, actor: { type: "user", id: a.approverUserId },
      entity: { type: h.subject_type, id: h.subject_id, version: null }, objective: String(h.detail.proposed_action), rationale: `an authorized person approved the held send (${a.authority.trim()})`,
      trustClass: "authorized_human", approvalBasis: "human_approval", dependencies: [head], expiresAt, verification,
      approver: { required: true, userIds: [a.approverUserId], expiresAt },
    }) },
  }, { client: svc })
  if (r.id) return { ok: true, approvalId: r.id }
  // 23505: already approved — return the existing approval (one per hold).
  const { data: prior } = await svc.from("agent_action_ledger").select("id").eq("brokerage_id", a.brokerageId).eq("idempotency_key", key).maybeSingle()
  const id = (prior as { id?: string } | null)?.id ?? null
  return id ? { ok: true, approvalId: id } : { ok: false, error: `approval_not_recorded: ${r.error ?? "unknown"}` }
}

/**
 * Release the held send an approval names, CARRYING that approval's decision reference through the sink. The approval and the hold are
 * read tenant-pinned (another tenant's approval → `approval_gate` refusal, nothing else read); the thread head is read fresh, so an
 * approval made before a newer message is SUPERSEDED at the sink; an expired approval is refused there too. At most once per approval.
 */
export async function releaseApprovedSend(svc: { from: (t: string) => any }, a: { brokerageId: string; approvalId: string }): Promise<DispatchResult> {
  const refuse = (error: string): DispatchResult => ({ success: false, providerKey: "approval_gate", error })
  const { data: row, error } = await svc.from("agent_action_ledger").select("id, brokerage_id, action, actor_user_id, actor_manager_key, detail").eq("id", a.approvalId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error) return refuse(`approval_read_refused: ${error.message}`)
  if (!row || (row as { action: string }).action !== "comms.decision.send_touch") return refuse("approval_not_found: no send approval with that id in this tenant")
  const decision = decisionRefFromRow(row as never)
  if (!decision) return refuse("approval_not_a_permission: the row is not an ALLOW decision")
  const holdId = String((row as { detail?: Record<string, any> }).detail?.approves ?? "")
  const { data: hold, error: hErr } = await svc.from("agent_action_ledger").select("id, subject_type, subject_id, detail").eq("id", holdId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (hErr || !hold) return refuse(`hold_not_found: ${hErr?.message ?? "the held send is gone"}`)
  const h = hold as { subject_type: string; subject_id: string | null; detail: Record<string, any> | null }
  const env = h.detail?.held_send as { kind: "email" | "sms"; params: Record<string, unknown> } | undefined
  if (!env?.params) return refuse("no_envelope: the hold kept no send to release")
  // WAVE 159 (159J, G159-20): the envelope speaks for its sender only while that sender still stands — re-read fresh, before any send.
  const standing = await replaySenderStanding(svc, {
    brokerageId: a.brokerageId,
    sendAsUserId: typeof env.params.sendAsAgentUserId === "string" ? env.params.sendAsAgentUserId : null,
    lineUserId: env.kind === "sms" && typeof env.params.userId === "string" ? env.params.userId : null,
    subjectType: h.subject_type, subjectId: h.subject_id,
  })
  if (standing.unreadable) return refuse(`thread_unreadable: ${standing.unreadable} — not released (fail closed)`)
  if (standing.stale) {
    const approverId = (row as { actor_user_id?: string | null }).actor_user_id ?? decision.decider
    await declineHeldSend(svc, { brokerageId: a.brokerageId, holdId, deciderUserId: approverId, reason: "superseded" })
    return { success: false, providerKey: "stale_sender_gate", error: `Not sent — ${standing.stale}. It is closed; ask for a new draft from the contact's current agent.` }
  }
  const head = await threadHeadFact(svc, a.brokerageId, h.subject_type === "contact" ? h.subject_id : null)
  if (!head) return refuse("thread_unreadable: the conversation could not be read — not released (fail closed)")
  const approver = (row as { actor_user_id?: string | null }).actor_user_id ?? decision.decider
  const origin: NonNullable<DispatchActorContext["origin"]> = {
    trustClass: (h.detail?.governance?.trust_class as string | null) ?? null, cycle: `release:${a.approvalId}`, dependencies: [head],
    sink: { decision, verification: { kind: "authorized_human", userId: approver, authority: `send approval ${a.approvalId}` } },
  }
  const params = { ...env.params, brokerageId: a.brokerageId, origin }
  // The WHY of a released send is the person's approval (HUMAN_REQUESTED); the approval id is the unit of once.
  const out = env.kind === "sms"
    ? await dispatchSms({ ...(params as unknown as DispatchSmsParams), ledger: { reasonCode: "HUMAN_REQUESTED", reasonDetail: `released by send approval ${a.approvalId}` } })
    : await dispatchEmail({ ...(params as unknown as DispatchEmailParams), ledger: { reasonCode: "HUMAN_REQUESTED", reasonDetail: `released by send approval ${a.approvalId}` } })
  // Round 3: an approval the sink found SUPERSEDED (the thread moved on) or EXPIRED can never send — the hold is CLOSED (a terminal
  // decision row), so it leaves the approval queue instead of sitting there forever.
  const stale = out.providerKey === "sink_rule_gate" ? /\[decision_superseded\]/.test(out.error ?? "") ? "superseded" : /\[decision_expired\]/.test(out.error ?? "") ? "expired" : null : null
  if (stale) await declineHeldSend(svc, { brokerageId: a.brokerageId, holdId, deciderUserId: approver, reason: stale })
  return stale ? { ...out, error: stale === "superseded" ? "Not sent — the conversation moved on since this was drafted. It is closed; the newest message gets its own answer." : "Not sent — this approval lapsed before it could go out. It is closed; ask for a new draft if it is still needed." } : out
}

/** Whether a hold has reached a terminal decline (`declined` / `superseded` / `expired`); null = still open. */
async function heldSendClosure(svc: { from: (t: string) => any }, brokerageId: string, holdId: string): Promise<string | null> {
  const { data } = await svc.from("agent_action_ledger").select("id, detail").eq("brokerage_id", brokerageId).eq("idempotency_key", `${brokerageId}:held_send_decline:${holdId}`).maybeSingle()
  const d = data as { detail?: Record<string, unknown> | null } | null
  return d ? String(d.detail?.decline_reason ?? "declined") : null
}

/**
 * A person DECLINES a held send (or the release found it stale): ONE terminal decision row (`comms.decision.do_nothing`, detail
 * `declines` + `decline_reason`), idempotent per hold. A hold that was already approved and released is refused (it went out).
 * Tenant-pinned; never sends.
 */
export async function declineHeldSend(
  svc: { from: (t: string) => any },
  a: { brokerageId: string; holdId: string; deciderUserId: string; reason?: "declined" | "superseded" | "expired" },
): Promise<{ ok: true; declined: string } | { ok: false; error: string }> {
  const { data: hold, error } = await svc.from("agent_action_ledger").select("id, action, subject_type, subject_id, detail").eq("id", a.holdId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error) return { ok: false, error: `hold_read_refused: ${error.message}` }
  const h = hold as { id: string; action: string; subject_type: string; subject_id: string | null; detail: Record<string, any> | null } | null
  if (!h || h.action !== "comms.decision.wait") return { ok: false, error: "hold_not_found: no held send with that id in this tenant" }
  const reason = a.reason ?? "declined"
  if (reason === "declined") {
    const { data: sent } = await svc.from("agent_action_ledger").select("id").eq("brokerage_id", a.brokerageId).eq("idempotency_key", `${a.brokerageId}:held_send_approval:${h.id}`).maybeSingle()
    if (sent) return { ok: false, error: "already_approved: this held send was approved — declining it now changes nothing" }
  }
  const r = await recordNonAction({
    brokerageId: a.brokerageId, domain: "comms", decision: "do_nothing", actor: { type: "user", userId: a.deciderUserId }, subject: { type: h.subject_type, id: h.subject_id },
    reasonCode: "HUMAN_REQUESTED", reasonDetail: `held ${String(h.detail?.proposed_action ?? "send")} closed (${reason})`, idempotencyKey: `${a.brokerageId}:held_send_decline:${h.id}`,
    detail: { declines: h.id, decline_reason: reason, governance: governanceRecord({
      plane: "approval", verdict: reason === "declined" ? "rejected" : "expired", scope: { brokerageId: a.brokerageId, userId: a.deciderUserId }, actor: { type: "user", id: a.deciderUserId },
      entity: { type: h.subject_type, id: h.subject_id, version: null }, objective: String(h.detail?.proposed_action ?? "comms.send"),
      rationale: reason === "declined" ? "an authorized person declined the held send" : `the held send's approval was ${reason} at release — it can never send`,
      trustClass: "authorized_human", approvalBasis: "human_approval", nextTrigger: { kind: "none" },
    }) },
  }, { client: svc })
  return r.recorded ? { ok: true, declined: reason } : { ok: false, error: `decline_not_recorded: ${r.error ?? "unknown"}` }
}

// ─── WAVE 157 (lane 157R.2, owner ruling D08 / W157-32) — A HELD SEND NEVER VANISHES AND NEVER AUTO-SENDS ─────────────────────
// Before: the approval queue read only holds younger than 30 days (lib/kernel/command-center.ts loadHeldSendActions `since`), so an
// unreviewed hold silently left the queue on day 30 and stayed open forever — never sent, never closed, never seen again.
// Now:
//   1. THE POLICY — `held_send_expiry` { days } in brokerage_settings.settings (a registered, versioned tenant policy key,
//      lib/kernel/tenant-policy.ts). 30 days is the owner's initial default; a tenant value is clamped to [7, 90] (the restriction);
//      an unreadable setting reads as the default and says so.
//   2. EXPIRY IS DURABLE — at the policy age the hold is CLOSED by ONE terminal decision row on the SAME key a decline uses
//      (`<tenant>:held_send_decline:<hold>`, decline_reason `expired_unreviewed`): who (the deterministic rule, actor system), when,
//      why (policy days, the hold's age, what triggered the check). It is never sent: approveHeldSend refuses a hold past the policy
//      age and records the expiry itself; the approval-push cron (app/api/cron/approval-push) records it for every tenant.
//   3. EXPIRED STAYS VISIBLE AND REPAIRABLE — the approval queue lists an expired hold (status `expired`) until a person repairs it
//      (repairExpiredHeldSend: a NEW hold carrying the envelope — optionally re-drafted — bound to the conversation as it stands
//      NOW, which then goes through the normal approve → release path and every gate again) or dismisses it
//      (dismissExpiredHeldSend). Nothing ages out of the approver's view without a recorded act.
// The window itself (policy key, default, restriction, the pure expiry rule) is lib/kernel/held-send-expiry.ts.

/**
 * Record ONE hold's expiry — the terminal row on the decline key (so approve / decline / the queue all read it as closed), never a
 * send. Refused when the hold is not this tenant's held send, is not yet past the policy age, or was already approved (it went out).
 * Idempotent: a second expiry of the same hold is the 23505 replay and reports `already`.
 */
export async function expireHeldSend(
  svc: { from: (t: string) => any },
  a: { brokerageId: string; holdId: string; now: Date; policyDays: number; trigger: string; attemptedByUserId?: string | null },
): Promise<{ ok: true; expired: true; already: boolean } | { ok: false; error: string }> {
  const { data: hold, error } = await svc.from("agent_action_ledger").select("id, action, status, subject_type, subject_id, detail, created_at").eq("id", a.holdId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error) return { ok: false, error: `hold_read_refused: ${error.message}` }
  const h = hold as { id: string; action: string; status: string; subject_type: string; subject_id: string | null; detail: Record<string, any> | null; created_at?: string | null } | null
  if (!h || h.action !== "comms.decision.wait" || !h.detail?.held_send) return { ok: false, error: "hold_not_found: no held send with that id in this tenant" }
  const st = heldSendExpiryState(h.created_at ?? null, a.now, a.policyDays)
  if (!st.expired) return { ok: false, error: "not_expired: this held send is still inside its review window" }
  const closed = await heldSendClosure(svc, a.brokerageId, h.id)
  if (closed) return closed === HELD_SEND_EXPIRED_UNREVIEWED ? { ok: true, expired: true, already: true } : { ok: false, error: `hold_closed: this held send was already ${closed}` }
  // Round 2: an approval whose release never went out (a later gate refused, the provider failed) did NOT send — such a hold stays
  // in the queue and must be able to expire too, or the sweep would count it as remaining forever. Only a RELEASED send is refused.
  const cls = await classifyHeldSends(svc, a.brokerageId, [h.id])
  if (!cls.ok) return { ok: false, error: `hold_state_unreadable: ${cls.error}` }
  if (cls.states.get(h.id)?.released) return { ok: false, error: "already_released: this held send was approved and went out — it is not expired" }
  const why = `held ${String(h.detail.proposed_action ?? "send")} expired unreviewed after ${a.policyDays} days (policy ${HELD_SEND_EXPIRY_POLICY_KEY}; held ${st.ageDays} days; checked by ${a.trigger}) — never sent`
  const r = await recordNonAction({
    brokerageId: a.brokerageId, domain: "comms", decision: "do_nothing", actor: { type: "system", userId: null }, subject: { type: h.subject_type, id: h.subject_id },
    reasonCode: "NO_ACTION_NEEDED", reasonDetail: why, idempotencyKey: `${a.brokerageId}:held_send_decline:${h.id}`, policyKey: HELD_SEND_EXPIRY_POLICY_KEY,
    detail: { declines: h.id, decline_reason: HELD_SEND_EXPIRED_UNREVIEWED, expiry: { policy_key: HELD_SEND_EXPIRY_POLICY_KEY, policy_days: a.policyDays, held_at: h.created_at ?? null, expired_at: st.expiresAt, recorded_at: a.now.toISOString(), age_days: st.ageDays, trigger: a.trigger, attempted_by: a.attemptedByUserId ?? null }, governance: governanceRecord({
      plane: "approval", verdict: "expired", scope: { brokerageId: a.brokerageId }, actor: { type: "system", id: null },
      entity: { type: h.subject_type, id: h.subject_id, version: null }, objective: String(h.detail.proposed_action ?? "comms.send"),
      rationale: why, trustClass: "tenant_policy", approvalBasis: "policy_permitted", policyConstraints: [HELD_SEND_EXPIRY_POLICY_KEY],
      verification: { kind: "deterministic", check: `held_send_expiry: age >= ${a.policyDays} days` },
      nextTrigger: { kind: "human", detail: "repair (re-draft against the current conversation) or dismiss in the approval queue" },
    }) },
  }, { client: svc })
  if (!r.recorded) return { ok: false, error: `expiry_not_recorded: ${r.error ?? "unknown"}` }
  return { ok: true, expired: true, already: !r.id }
}

/**
 * The sweep (approval-push cron). Round 2 (integrator item 1): walks EVERY held send of the tenant at least the window old (keyset
 * pages, no time floor), classifies them by their own keys, and expires up to HELD_SEND_SWEEP_LIMIT open ones per run, oldest first.
 * The rest are COUNTED and returned as `remaining` — the next run carries on; a run that hit its limit never reports done. Never sends.
 */
export async function expireAgedHeldSends(svc: { from: (t: string) => any }, a: { brokerageId: string; now: Date; trigger?: string; limit?: number }): Promise<{ expired: number; remaining: number; done: boolean; policyDays: number; scanned: number; errors: string[] }> {
  const policy = await loadHeldSendExpiryPolicy(svc, a.brokerageId)
  const cutoff = new Date(a.now.getTime() - policy.days * 86_400_000).toISOString()
  const due: Array<{ id: string; created_at: string }> = []
  const errors: string[] = []
  const walked = await walkHeldSendHolds(svc, a.brokerageId, "id, detail, created_at", async (rows) => {
    if (rows.length === 0) return
    const cls = await classifyHeldSends(svc, a.brokerageId, rows.map((r) => r.id))
    if (!cls.ok) { errors.push(`held-send sweep state read refused: ${cls.error}`); return }
    for (const r of rows) { const st = cls.states.get(r.id); if (st && st.closure === null && !st.released) due.push({ id: r.id, created_at: String(r.created_at ?? "") }) }
  }, { createdAtOrBefore: cutoff })
  if (!walked.ok) errors.push(`held-send sweep read refused: ${walked.error}`)
  due.sort((x, y) => x.created_at.localeCompare(y.created_at) || x.id.localeCompare(y.id))
  const limit = Math.max(1, a.limit ?? HELD_SEND_SWEEP_LIMIT)
  let expired = 0, failed = 0
  for (const row of due.slice(0, limit)) {
    const r = await expireHeldSend(svc, { brokerageId: a.brokerageId, holdId: row.id, now: a.now, policyDays: policy.days, trigger: a.trigger ?? "approval-push cron" })
    if (r.ok) { if (!r.already) expired++ } else if (!/^(hold_closed|already_released)/.test(r.error)) { failed++; errors.push(`${row.id}: ${r.error}`) }
  }
  const remaining = Math.max(0, due.length - limit) + failed
  return { expired, remaining, done: remaining === 0 && errors.length === 0, policyDays: policy.days, scanned: walked.scanned, errors }
}

/** Has this expired hold been resolved by a person (repaired into a new hold, or dismissed)? */
async function heldSendResolution(svc: { from: (t: string) => any }, brokerageId: string, holdId: string): Promise<"repaired" | "dismissed" | null> {
  const { data } = await svc.from("agent_action_ledger").select("idempotency_key").eq("brokerage_id", brokerageId).in("idempotency_key", [`${brokerageId}:held_send_repair:${holdId}`, `${brokerageId}:held_send_dismiss:${holdId}`])
  const keys = ((data ?? []) as Array<{ idempotency_key?: string | null }>).map((r) => String(r.idempotency_key ?? ""))
  return keys.some((k) => k.endsWith(`:held_send_repair:${holdId}`)) ? "repaired" : keys.some((k) => k.endsWith(`:held_send_dismiss:${holdId}`)) ? "dismissed" : null
}

/**
 * Where ONE hold stands for the approval queue's two doors (approve / decline): its closure (null = open), whether a person already
 * repaired or dismissed it, and whether it is past its window. Tenant-pinned; reads only.
 */
export async function heldSendQueueState(svc: { from: (t: string) => any }, a: { brokerageId: string; holdId: string; now: Date }): Promise<{ found: boolean; closure: string | null; resolution: "repaired" | "dismissed" | null; expiredByPolicy: boolean; policyDays: number }> {
  const policy = await loadHeldSendExpiryPolicy(svc, a.brokerageId)
  const { data: hold, error } = await svc.from("agent_action_ledger").select("id, action, detail, created_at").eq("id", a.holdId).eq("brokerage_id", a.brokerageId).maybeSingle()
  const h = hold as { id: string; action: string; detail: Record<string, any> | null; created_at?: string | null } | null
  if (error || !h || h.action !== "comms.decision.wait" || !h.detail?.held_send) return { found: false, closure: null, resolution: null, expiredByPolicy: false, policyDays: policy.days }
  return {
    found: true, closure: await heldSendClosure(svc, a.brokerageId, h.id), resolution: await heldSendResolution(svc, a.brokerageId, h.id),
    expiredByPolicy: heldSendExpiryState(h.created_at ?? null, a.now, policy.days).expired, policyDays: policy.days,
  }
}

/**
 * REPAIR an expired hold: a person re-drafts (optionally edits the body) and re-queues it as a NEW hold, bound to the conversation
 * as it stands NOW (the new hold's own time is the thread head an approval will bind to). It does NOT send: the new hold goes
 * through approveHeldSend → releaseApprovedSend and every gate of the dispatcher again. Once per expired hold.
 */
export async function repairExpiredHeldSend(
  svc: { from: (t: string) => any },
  a: { brokerageId: string; holdId: string; userId: string; editedBody?: string | null },
): Promise<{ ok: true; newHoldId: string } | { ok: false; error: string }> {
  if (!a.brokerageId || !a.holdId || !a.userId) return { ok: false, error: "repair_incomplete: tenant, hold and person are required" }
  const { data: hold, error } = await svc.from("agent_action_ledger").select("id, action, subject_type, subject_id, actor_manager_key, system_source, detail").eq("id", a.holdId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error) return { ok: false, error: `hold_read_refused: ${error.message}` }
  const h = hold as { id: string; action: string; subject_type: string; subject_id: string | null; actor_manager_key?: string | null; system_source?: string | null; detail: Record<string, any> | null } | null
  if (!h || h.action !== "comms.decision.wait" || !h.detail?.held_send) return { ok: false, error: "hold_not_found: no held send with that id in this tenant" }
  const closed = await heldSendClosure(svc, a.brokerageId, h.id)
  if (!closed) return { ok: false, error: "hold_open: this held send has not expired — approve or decline it instead" }
  if (!isRepairableHeldSendClosure(closed)) return { ok: false, error: `hold_closed: this held send was ${closed} by a person — draft a new message instead` }
  if (await heldSendResolution(svc, a.brokerageId, h.id)) return { ok: false, error: "already_resolved: this expired message was already repaired or dismissed" }
  const env = h.detail.held_send as { kind: "email" | "sms"; params: Record<string, unknown> }
  const body = typeof a.editedBody === "string" && a.editedBody.trim() ? a.editedBody.trim() : null
  const escaped = body ? body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>") : ""
  const params = { ...env.params, ...(body ? (env.kind === "sms" ? { message: body } : { text: body, html: escaped }) : {}) }
  const r = await recordNonAction({
    brokerageId: a.brokerageId, domain: "comms", decision: "wait", actor: { type: "user", userId: a.userId }, subject: { type: h.subject_type, id: h.subject_id },
    reasonCode: "HUMAN_REQUESTED", reasonDetail: `re-drafted the expired held ${String(h.detail.proposed_action ?? "send")} (hold ${h.id}) against the current conversation — awaiting approval`,
    idempotencyKey: `${a.brokerageId}:held_send_repair:${h.id}`,
    detail: { ...h.detail, held_send: { kind: env.kind, params: JSON.parse(JSON.stringify(params)) }, repairs: h.id, edited_by_person: !!body, governance: governanceRecord({
      plane: "approval", verdict: "pending", scope: { brokerageId: a.brokerageId, userId: a.userId }, actor: { type: "user", id: a.userId },
      entity: { type: h.subject_type, id: h.subject_id, version: null }, objective: String(h.detail.proposed_action ?? "comms.send"),
      rationale: `an authorized person re-queued an expired held send${body ? " with an edited body" : ""}; it is approved against the conversation as it stands now`,
      trustClass: body ? "authorized_human" : (h.detail.governance?.trust_class as string | null) ?? null,
      approver: { required: true }, nextTrigger: { kind: "human", detail: "approve or decline in the approval queue" },
    }) },
  }, { client: svc })
  if (r.id) return { ok: true, newHoldId: r.id }
  return { ok: false, error: r.recorded ? "already_resolved: this expired message was already repaired" : `repair_not_recorded: ${r.error ?? "unknown"}` }
}

/** DISMISS an expired hold: a person acknowledges it will not be sent. One terminal row; it leaves the queue with a record. */
export async function dismissExpiredHeldSend(
  svc: { from: (t: string) => any },
  a: { brokerageId: string; holdId: string; userId: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: hold, error } = await svc.from("agent_action_ledger").select("id, action, subject_type, subject_id, detail").eq("id", a.holdId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error) return { ok: false, error: `hold_read_refused: ${error.message}` }
  const h = hold as { id: string; action: string; subject_type: string; subject_id: string | null; detail: Record<string, any> | null } | null
  if (!h || h.action !== "comms.decision.wait" || !h.detail?.held_send) return { ok: false, error: "hold_not_found: no held send with that id in this tenant" }
  const closed = await heldSendClosure(svc, a.brokerageId, h.id)
  if (!closed || !isRepairableHeldSendClosure(closed)) return { ok: false, error: closed ? `hold_closed: this held send was already ${closed}` : "hold_open: this held send has not expired — decline it instead" }
  if (await heldSendResolution(svc, a.brokerageId, h.id)) return { ok: false, error: "already_resolved: this expired message was already repaired or dismissed" }
  const r = await recordNonAction({
    brokerageId: a.brokerageId, domain: "comms", decision: "do_nothing", actor: { type: "user", userId: a.userId }, subject: { type: h.subject_type, id: h.subject_id },
    reasonCode: "HUMAN_REQUESTED", reasonDetail: `dismissed the expired held ${String(h.detail.proposed_action ?? "send")} (hold ${h.id}) — not sent`,
    idempotencyKey: `${a.brokerageId}:held_send_dismiss:${h.id}`,
    detail: { resolves: h.id, resolution: "dismissed", governance: governanceRecord({
      plane: "approval", verdict: "rejected", scope: { brokerageId: a.brokerageId, userId: a.userId }, actor: { type: "user", id: a.userId },
      entity: { type: h.subject_type, id: h.subject_id, version: null }, objective: String(h.detail.proposed_action ?? "comms.send"),
      rationale: "an authorized person dismissed the expired held send", trustClass: "authorized_human", approvalBasis: "human_approval", nextTrigger: { kind: "none" },
    }) },
  }, { client: svc })
  return r.recorded ? { ok: true } : { ok: false, error: `dismiss_not_recorded: ${r.error ?? "unknown"}` }
}
