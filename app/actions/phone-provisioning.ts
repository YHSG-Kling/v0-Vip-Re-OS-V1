"use server"

/**
 * Phone Number Provisioning — brokerage-level toggle + manual add path.
 *
 * Two flows:
 *   1. AUTO: brokerage flips `auto_provision_phone_numbers = true`. When an
 *      agent is added, the system auto-purchases a Twilio number and assigns
 *      it to the agent.
 *   2. MANUAL: brokerage admin or agent clicks "Add Number" → choose
 *      between (a) purchase a new Twilio number for an area code, or
 *      (b) bring your own (BYO) — paste an existing Twilio number SID.
 *
 * Audit trail: every provisioning event logs to phone_number_events.
 */

import { createServiceClient } from "@/lib/supabase/service"
import { resolveActingContext, resolveWriteContextForTenant } from "@/lib/platform/acting-context"
import { provisionNumber, searchAvailableNumbers, suggestLocalNumbers, attachOwnedNumber } from "@/lib/voice/number-provisioning"
import { readTenantNumberProvisioning, readTelephoneSpend, parseTelephoneSpendCap, TELEPHONE_SPEND_CAP_KEY } from "@/lib/billing/phone-plan-resolve"
import { isBrokerageFinanceAdmin } from "@/lib/auth/resolve-user-role"

// ─── Brokerage-level settings ────────────────────────────────────────────────

export interface BrokeragePhoneSettings {
  autoProvisionPhoneNumbers: boolean
  defaultIsaVoiceId: string | null
  twilioSubaccountSid: string | null
  brokerageName: string | null // wave 159 round QZ (lane VB): the session's brokerage, named on the page
  canChangeSettings: boolean // lane VB: the WRITER's own rule (updateBrokeragePhoneSettings) — the finance seat, never read-only
}

export async function getBrokeragePhoneSettings(): Promise<BrokeragePhoneSettings | null> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.brokerageId) return null
  const svc = createServiceClient()
  const { data, error } = await svc
    .from("brokerages")
    .select("name, auto_provision_phone_numbers, default_isa_voice_id, twilio_subaccount_sid")
    .eq("id", ctx.brokerageId).maybeSingle()
  if (error || !data) return null // lane VB (CLAUDE.md §3): a refused read is "unavailable", never the default shown as a choice
  return {
    autoProvisionPhoneNumbers: data.auto_provision_phone_numbers ?? false, defaultIsaVoiceId: data.default_isa_voice_id ?? null,
    twilioSubaccountSid: data.twilio_subaccount_sid ?? null, brokerageName: (data as { name?: string | null }).name?.trim() || null,
    canChangeSettings: isBrokerRole(ctx.userType) && !ctx.readOnly, // a read-only act-as grant is refused by the write context
  }
}

// ─── The ISA phone voice's REAL consent state (wave 158, lane 158G — Wave 157 §9 #3) ───────────────────────────────────
// The phone-settings page had no consent box: a cloned ISA voice showed as "selected" with nothing saying whether it may
// speak on a call. This reads the SAME rule the call routes run (lib/did/speech-route.ts gateClonedVoice, use
// `ai_isa_phone`) and the SAME record the Twin Studio card shows (lib/did/voice-consent.ts readVoiceConsentRecords — one
// scope rule, consentRowInScope, Wave 157 §9 #15), with the tenant from the SESSION. It also hands the page the consent
// wording and the provider's requirement as plain data, so the client component imports no server-only module (157P).

export interface IsaVoiceConsentStatus {
  voiceId: string | null
  /** "stock" — a standard voice (needs no consent); "clone" — a cloned voice; "none" — nothing selected. */
  voiceKind: "none" | "stock" | "clone"
  /** The recorded consent for a clone (or "unknown" when it could not be read — never shown as consented). */
  consentState: "live" | "revoked" | "missing" | "expired" | "unknown" | "not_needed"
  /** The gate's answer for a CALL: may this voice speak on the phone? */
  speaksOnCalls: boolean
  /** When it may not: the gate's own reason, and the voice that answers instead. */
  refusalMessage: string | null
  neutralVoiceLabel: string | null
  allowedUses: string[]
  /** Labels for every separately grantable use, for the consent box (key → label). */
  useLabels: Record<string, string>
  wording: { version: string; attestation: string; approval: string }
  /** What the provider of the path this page clones on requires — its verbatim words where they are verified, else why it is held. */
  provider: { provider: string; product: string; kind: string; url: string; statement: string | null; usable: boolean; heldReason: string | null }
}

export async function getIsaVoiceConsentStatus(): Promise<{ ok: true; status: IsaVoiceConsentStatus } | { ok: false; error: string }> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  const svc = createServiceClient()
  const { data: b, error: bErr } = await svc.from("brokerages").select("default_isa_voice_id").eq("id", ctx.brokerageId).maybeSingle()
  if (bErr) return { ok: false, error: `The brokerage's ISA voice could not be read (${bErr.message}).` }
  const voiceId = ((b as { default_isa_voice_id?: string | null } | null)?.default_isa_voice_id ?? "").trim() || null
  const { VOICE_CONSENT_WORDING, CLONED_VOICE_USE_LABELS, providerRequirementFor, providerStatementFor } = await import("@/lib/did/contract")
  const { gateClonedVoice, liveAgentSpeaksThroughOurKey } = await import("@/lib/did/speech-route")
  const { readVoiceConsentRecords } = await import("@/lib/did/voice-consent")
  const req = providerRequirementFor("elevenlabs", "ivc") // the path this page's "Record a custom voice" button uses (/v1/voices/add)
  const base: Omit<IsaVoiceConsentStatus, "voiceKind" | "consentState" | "speaksOnCalls" | "refusalMessage" | "neutralVoiceLabel" | "allowedUses"> = {
    voiceId,
    useLabels: { ...CLONED_VOICE_USE_LABELS },
    wording: { version: VOICE_CONSENT_WORDING.version, attestation: VOICE_CONSENT_WORDING.attestation, approval: VOICE_CONSENT_WORDING.approval },
    provider: {
      provider: "ElevenLabs", product: "Instant Voice Clone", kind: req?.kind ?? "unknown", url: req?.url ?? "",
      statement: req ? providerStatementFor(req, "english") : null, usable: !!req?.usableInPlatform, heldReason: req?.heldReason ?? null,
    },
  }
  if (!voiceId) return { ok: true, status: { ...base, voiceKind: "none", consentState: "not_needed", speaksOnCalls: true, refusalMessage: null, neutralVoiceLabel: null, allowedUses: [] } }
  const gate = await gateClonedVoice(svc, { voiceId, tenantId: ctx.brokerageId, use: "ai_isa_phone", direct: true })
  if (!liveAgentSpeaksThroughOurKey(voiceId)) { // a premade (standard) voice — nobody's clone
    return { ok: true, status: { ...base, voiceKind: "stock", consentState: "not_needed", speaksOnCalls: true, refusalMessage: null, neutralVoiceLabel: null, allowedUses: [] } }
  }
  if (gate.allowed && gate.kind === "stock") {
    return { ok: true, status: { ...base, voiceKind: "stock", consentState: "not_needed", speaksOnCalls: true, refusalMessage: null, neutralVoiceLabel: null, allowedUses: [] } }
  }
  const records = await readVoiceConsentRecords(svc, { brokerageId: ctx.brokerageId, voiceIds: [voiceId], viewerUserId: ctx.userId, viewerAgentId: ctx.agentId })
  const rec = records?.get(voiceId) ?? null
  return {
    ok: true,
    status: {
      ...base,
      voiceKind: "clone",
      consentState: !records ? "unknown" : rec ? rec.state : "missing",
      speaksOnCalls: gate.allowed,
      refusalMessage: gate.allowed ? null : gate.tenantMessage,
      neutralVoiceLabel: gate.allowed ? null : gate.neutralVoiceLabel,
      allowedUses: rec?.allowedUses ? [...rec.allowedUses] : [],
    },
  }
}

export async function updateBrokeragePhoneSettings(params: {
  autoProvisionPhoneNumbers?: boolean
  defaultIsaVoiceId?: string | null
}): Promise<{ success: boolean; error?: string }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }
  if (!isBrokerRole(ctx.userType)) {
    return { success: false, error: "Only broker / admin / superadmin can change phone settings" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "platform.phone_settings.update", actor: { type: "user", userId: ctx.actorUserId }, subject: { type: "brokerage", id: ctx.brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { auto_provision: params.autoProvisionPhoneNumbers ?? null, voice_changed: params.defaultIsaVoiceId !== undefined } }, async (): Promise<{ success: boolean; error?: string }> => {

  const svc = createServiceClient()
  const updates: Record<string, any> = {}
  if (params.autoProvisionPhoneNumbers !== undefined) {
    updates.auto_provision_phone_numbers = params.autoProvisionPhoneNumbers
  }
  if (params.defaultIsaVoiceId !== undefined) {
    updates.default_isa_voice_id = params.defaultIsaVoiceId
  }

  // COUNTED (CLAUDE.md §3, wave 159 round QZ, lane VB): an update that matches no row resolves with no error, which read as
  // "saved" — and the voice list would mark a choice that was never stored. Exactly one brokerage row must come back.
  const { data: saved, error } = await svc
    .from("brokerages")
    .update(updates)
    .eq("id", ctx.brokerageId)
    .select("id")

  if (error) return { success: false, error: error.message }
  if ((saved ?? []).length !== 1) return { success: false, error: "Your brokerage's phone settings were not found — nothing was changed." }
  return { success: true }
  })
}

// ─── Number provisioning ─────────────────────────────────────────────────────

interface ProvisionResult {
  success: boolean
  phoneNumber?: string
  twilioSid?: string
  error?: string
  /** Did the number's Twilio webhooks get pointed at our AI voice lane? */
  bound?: boolean
  /** Honest note when the number exists/bills but the webhook bind failed. */
  bindNote?: string
  /** wave 81D: what the automatic carrier registration did after this number landed. */
  registrationNote?: string
}

/**
 * Auto-purchase a new Twilio number for an agent in the requested area code.
 * AI voice handling runs on the Twilio-native lane. Idempotent at the action layer
 * (will not re-purchase if agent already has a number assigned).
 */
export async function autoProvisionAgentPhone(params: {
  agentId: string
  areaCode?: string  // optional preferred area code
}): Promise<ProvisionResult> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }
  if (!isBrokerRole(ctx.userType)) {
    return { success: false, error: "Only broker / admin can provision numbers" }
  }

  const svc = createServiceClient()

  // Resolve agent's auth user_id (tenant_phone_numbers uses agent_user_id, not
  // agent_id). The agents.id is CALLER-SUPPLIED, so it is resolved AND
  // tenant-checked — same gate purchaseBrokerageNumberAction applies. Without
  // it a broker of tenant A could buy a Twilio number on A's bill and bind it
  // to an agent of tenant B, taking over that agent's inbound call routing.
  const { data: agent, error: agentErr } = await svc
    .from("agents")
    .select("user_id, brokerage_id")
    .eq("id", params.agentId)
    .maybeSingle()
  if (agentErr) {
    return { success: false, error: "Could not verify agent — refusing to provision" }
  }
  if (!agent?.user_id) {
    return { success: false, error: "Agent not found" }
  }
  if (agent.brokerage_id !== ctx.brokerageId) {
    return { success: false, error: "Agent belongs to a different brokerage" }
  }
  const agentUserId = agent.user_id

  // Skip if agent already has a number
  const { data: existing } = await svc
    .from("tenant_phone_numbers")
    .select("phone_number")
    .eq("agent_user_id", agentUserId)
    .eq("is_active", true)
    .maybeSingle()
  if (existing?.phone_number) {
    return { success: true, phoneNumber: existing.phone_number }
  }

  // THE SHARED CORE (lib/voice/number-provisioning.ts — keep-one, no fork):
  // search → purchase → persist → phone_number_events, with the canonical
  // credential resolution (BYO → tenant subaccount → platform master) inside.
  // The staff fleet console runs the SAME pipeline.
  const result = await provisionNumber(svc, {
    brokerageId: ctx.brokerageId,
    areaCode: params.areaCode ?? null,
    scopeType: "agent",
    agentUserId,
    agentId: params.agentId,
    eventSource: "tenant_action",
    eventNotes: "Auto-provisioned via brokerage setting",
    // A purchased number that is never bound has no VoiceUrl/SmsUrl pointing at
    // our AI lane — it rings into nothing. This path was the ONLY tenant
    // purchase lane that left it off, so every auto-provisioned agent number
    // cost real Twilio money and then could not answer a call. The sibling
    // purchaseBrokerageNumberAction has always set it; the two are now
    // consistent.
    bindToVoiceLane: true,
    // Tenant purchase → enforce the plan's phone bundle (metered overage past
    // the included count; blocked only at the runaway hard cap).
    enforceTenantAllowance: true,
    // The person who pressed it, on the purchase's ledger receipt (fix lane FP3 — the reservation).
    actorUserId: ctx.actorUserId,
  })
  if (!result.ok) return { success: false, error: result.error }
  return {
    success: true,
    phoneNumber: result.phoneNumber,
    twilioSid: result.twilioSid ?? undefined,
    // Honest: a bind failure never undoes a real purchase, so it is reported
    // rather than swallowed — the number exists and is billing either way.
    bound: result.bound,
    bindNote: result.bindNote,
    registrationNote: result.registration?.statusLine,
  }
}

/**
 * Manually add an existing phone number (BYO). Used when auto-provisioning
 * is OFF or for ports-in. Caller passes the phone number + optional Twilio
 * SID if the brokerage already owns it.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * SECURITY — why this path proves ownership (w2s3)
 *
 * This endpoint takes a phone number as a FREE STRING from the caller and,
 * before this pass, wrote it straight into `tenant_phone_numbers` with no
 * proof that the brokerage owned it and no check that anyone else already
 * had it. `tenant_phone_numbers` has **no unique constraint** on
 * `phone_number` or `phone_digits` (verified live on hrvaqgvukzxfskkcrwbt —
 * only pkey, the brokerage FK, and two CHECKs).
 *
 * Both inbound routing paths resolve the tenant from the dialled number by
 *   `.eq("phone_digits", digits).eq("is_active", true).maybeSingle()`
 * (`lib/voice/twilio-voice.ts:resolveInboundContext`,
 *  `lib/voice/sms-inbound.ts`), and both do `const { data: num }` with no
 * `error` destructure. `.maybeSingle()` ERRORS when more than one row
 * matches, so `num` comes back undefined and the resolver returns `null`.
 *
 * So any authenticated agent — this action deliberately allows a plain agent
 * to add their own number, the lowest-privilege role — could insert a row
 * claiming a phone number already active for a DIFFERENT brokerage and
 * blackhole that brokerage's inbound calls and SMS. If the victim's row was
 * later deactivated, the attacker's row became the sole match and inherited
 * the routing.
 *
 * Two guards close it: a global active-number collision check (fails closed),
 * and a real ownership proof against the brokerage's resolved Twilio account.
 * ─────────────────────────────────────────────────────────────────────────
 */
export async function manuallyAddAgentPhone(params: {
  agentId: string
  phoneNumber: string
  twilioSid?: string
  source?: "manually_added" | "ported_in"
}): Promise<ProvisionResult> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }

  // Both broker and the agent themselves may add their own number
  const isBroker = isBrokerRole(ctx.userType)
  if (!isBroker && ctx.agentId !== params.agentId) {
    return { success: false, error: "You can only add a number for your own profile" }
  }

  // Normalise once — the core re-derives the same digits; this early check
  // keeps the refusal ahead of any read.
  const digits = String(params.phoneNumber ?? "").replace(/\D/g, "")
  if (digits.length < 10 || digits.length > 15) {
    return { success: false, error: "Enter a valid phone number" }
  }

  const svc = createServiceClient()

  // Resolve auth user_id for this agent. Tenant-checked for the same reason as
  // autoProvisionAgentPhone — and here the stakes are higher: the core
  // DEACTIVATES whatever active number the target agent already has. Un-scoped,
  // a broker of tenant A could silently cut over another tenant's agent line to
  // a number A controls.
  const { data: agent, error: agentErr } = await svc
    .from("agents")
    .select("user_id, brokerage_id")
    .eq("id", params.agentId)
    .maybeSingle()
  if (agentErr) {
    return { success: false, error: "Could not verify agent — refusing to add number" }
  }
  if (!agent?.user_id) {
    return { success: false, error: "Agent not found" }
  }
  if (agent.brokerage_id !== ctx.brokerageId) {
    return { success: false, error: "Agent belongs to a different brokerage" }
  }
  // WAVE 159 (lane 159A4, reach audit): the finance roster is a list of user types, not a reach — an office-1 broker cut over an
  // office-2 agent's line. A broker adds a number only for an agent their reach covers (the ONE rule; the agent for themselves).
  if (isBroker && ctx.agentId !== params.agentId) {
    const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
    const reach = await assertOverseesAgentWork(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, { agentId: params.agentId }, "agent's phone line")
    if (!reach.ok) return { success: false, error: reach.error }
  }

  // Wave 83D — the two guards (global collision, ownership proof on the SDK),
  // the row, the webhook bind, the phone_number_events line and the automatic
  // carrier-registration kickoff now live in ONE core,
  // lib/voice/number-provisioning.ts attachOwnedNumber, because the port-in
  // cron lands completed ports through the very same sequence.
  const r = await attachOwnedNumber(svc, {
    brokerageId: ctx.brokerageId,
    phoneNumber: params.phoneNumber,
    scopeType: "agent",
    agentUserId: agent.user_id,
    agentId: params.agentId,
    source: params.source === "ported_in" ? "ported_in" : "manually_added",
    eventSource: "tenant_action",
  })
  if (!r.ok) return { success: false, error: r.error }
  return { success: true, phoneNumber: r.phoneNumber, twilioSid: r.twilioSid ?? undefined, bound: r.bound, bindNote: r.bindNote, registrationNote: r.registrationNote }
}

// TOMBSTONE (wave 83D): verifyNumberOwnedByTenant — the ownership proof — moved
// to lib/voice/number-provisioning.ts attachOwnedNumber (GUARD 2), now on the
// Twilio SDK (lib/providers/twilio/client.ts findIncomingPhoneNumber) instead of
// a hand-built connector request. Same refusals, same "take the SID from
// Twilio's answer" rule; the port-in cron needed it without a session.

// ─── Tenant-facing "Add a Number": allowance status → search → purchase ──────
// The AI-call settings had no way to CREATE a new number (only a BYO manual-add
// and the auto-provision toggle). These wire the search+purchase flow to the ONE
// provisioning core with the plan-allowance gate ON (bundle → metered overage →
// hard cap), so a broker can buy a number and see exactly what it costs.

export interface PhoneAllowanceStatus {
  tier: string
  activeNumbers: number
  includedNumbers: number
  maxNumbers: number | null
  /** Is the NEXT number inside the bundle or billable overage? */
  nextBilling: "included" | "overage"
  /** Monthly USD-cents the next number adds when it's overage (0 when included).
   *  null = the overage rate is NOT CONFIGURED (price_not_configured) — the next
   *  number cannot be bought until the platform publishes the rate. */
  nextMonthlyOverageCents: number | null
  /** The plan's monthly charge for EACH number beyond the included count (null = no price is set, so an overage number is
   *  refused) — what numberOverageSentence (lib/billing/phone-plan.ts) words on both phone pages (wave 159 round QZ, lane TF). */
  overageNumberCents: number | null
  /** Can another number be provisioned at all (false at the hard cap, or when
   *  the next number is overage and its rate is not configured)? */
  canAddNumber: boolean
  capReason?: string
  /** True when `canAddNumber` is false because of price_not_configured, not the cap. */
  priceNotConfigured?: boolean
  /** Wave 159 QZ (lane QC2): the monthly telephone spending cap the finance seat recorded (cents; null = none). */
  spendCapCents?: number | null
  /** True when `canAddNumber` is false because the next number is PAID and no spending cap is recorded. */
  spendCapRequired?: boolean
}

/** Surface the plan's number allowance so the "Add a Number" card can show
 *  "3 of 5 included · the next is +$2.50/mo" before the broker buys. */
export async function getPhoneAllowanceStatusAction(): Promise<
  { success: true; status: PhoneAllowanceStatus } | { success: false; error: string }
> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.brokerageId) return { success: false, error: "Unauthorized" }
  // R2C-17 (wave 159, 159F4): the plan's prices and overage are the brokerage's billing — read by the seats that may buy a
  // number (isBrokerRole, the same roster as the purchase door below), never by a contact, vendor or lender seat (CLAUDE.md §5).
  if (!isBrokerRole(ctx.userType)) return { success: false, error: "Only a broker or admin of your brokerage can see the phone plan's billing." }
  const svc = createServiceClient()
  // READ ONLY (wave 155, lane 155R27): the card never pages staff; a refused purchase does (evaluateTenantNumberProvisioning).
  const v = await readTenantNumberProvisioning(svc, ctx.brokerageId)
  // QZ08 (wave 159 round QZ, lane QC2): the card says BEFORE the buy what the purchase door will refuse — a paid number with no
  // monthly telephone spending cap recorded, or one the cap does not fit (lib/billing/phone-plan-resolve.ts readTelephoneSpend).
  const spend = v.allowed ? await readTelephoneSpend(svc, ctx.brokerageId) : null
  const spendRefusal = spend && !spend.ok ? spend.error : spend && spend.ok && !spend.verdict.allowed ? spend.verdict.reason : null
  return {
    success: true,
    status: {
      tier: v.tier,
      activeNumbers: v.activeNumbers,
      includedNumbers: v.includedNumbers,
      maxNumbers: v.maxNumbers,
      nextBilling: v.billing,
      nextMonthlyOverageCents: v.monthlyOverageCents,
      overageNumberCents: v.allowance.overageNumberCents,
      canAddNumber: v.allowed && !spendRefusal,
      capReason: !v.allowed ? v.reason : spendRefusal ?? undefined,
      priceNotConfigured: v.priceNotConfigured ? true : undefined,
      spendCapCents: spend && spend.ok ? spend.verdict.capCents : null,
      spendCapRequired: spend && spend.ok && spend.verdict.capRequired ? true : undefined,
    },
  }
}

/**
 * RECORD THE MONTHLY TELEPHONE SPENDING CAP (cents; null clears it) — the ceiling every PAID number (beyond the plan's included
 * count) must fit before the purchase door buys it (lib/voice/number-provisioning.ts provisionNumber → readTelephoneSpend). The
 * brokerage's FINANCE seat only (isBrokerRole — the same roster that may buy a number), the tenant from the SESSION. Written to
 * brokerages.billing_metadata.telephone_spend_cap_cents beside seat_spend_cap_cents (the same carry-bag), the update COUNTED,
 * the change evidenced on the action ledger (who, from what, to what).
 */
export async function setTelephoneSpendCapAction(capCents: number | null): Promise<{ ok: true; capCents: number | null } | { ok: false; error: string }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  if (!isBrokerRole(ctx.userType)) return { ok: false, error: "Only the brokerage's finance admin (owner, broker or admin) can set the telephone spending cap." }
  const cap = capCents === null ? null : Math.floor(Number(capCents))
  if (cap !== null && (!Number.isFinite(cap) || cap < 0 || cap > 10_000_000)) return { ok: false, error: "The cap must be a dollar amount between $0 and $100,000 a month." }
  const brokerageId = ctx.brokerageId
  const svc = createServiceClient()
  type BillingRow = { billing_metadata?: Record<string, unknown> | null; updated_at?: string | null }
  const readBilling = () => svc.from("brokerages").select("billing_metadata, updated_at").eq("id", brokerageId).maybeSingle()
  const { data: b, error: bErr } = await readBilling()
  if (bErr || !b) return { ok: false, error: `Your plan could not be read${bErr ? ` (${bErr.message})` : ""} — the cap was not changed.` }
  const before = ((b as BillingRow).billing_metadata ?? {}) as Record<string, unknown>
  const withCap = (current: Record<string, unknown>): Record<string, unknown> => {
    const next: Record<string, unknown> = { ...current }
    if (cap === null) delete next[TELEPHONE_SPEND_CAP_KEY]
    else next[TELEPHONE_SPEND_CAP_KEY] = cap
    return next
  }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const r = await withActionLedger<{ ok: true; capCents: number | null } | { ok: false; error: string }>({
    brokerageId, action: "telephone.spend_cap.set", actor: { type: "user", userId: ctx.actorUserId },
    subject: { type: "brokerage", id: brokerageId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED",
    // Each press is its own action (the seat-spend cap's shape, app/actions/billing.ts setSeatSpendCapAction): a key makes a
    // refused claim refuse the change instead of running unledgered.
    idempotencyKey: `telephone:spend_cap:${brokerageId}:${globalThis.crypto.randomUUID()}`,
    detail: { from_cents: parseTelephoneSpendCap(before), to_cents: cap },
  }, async () => {
    // COMPARE-AND-SET (wave 159 round QZ, fix lane FP3 — FP1 note 1; the A4 shape of app/actions/billing.ts setSeatSpendCapAction).
    // billing_metadata is one jsonb many writers share (the seat-spend cap, the provisioning record, the setup-fee waiver, plan
    // presence). This door wrote back the WHOLE object it read before the ledger claim, erasing any key another writer landed in
    // between — the seat-spend cap among them. The cap is now merged onto the CURRENT object and written only while
    // brokerages.updated_at is still the version that object was read at (stamped with lib/settings/brokerage-settings-merge.ts
    // nextVersion). Matched nothing → re-read (a refused re-read refuses) and merge again, a bounded number of times; still
    // moving → refuse in words. Never a blind overwrite.
    const { nextVersion } = await import("@/lib/settings/brokerage-settings-merge")
    let row = b as BillingRow
    for (let attempt = 0; attempt < 4; attempt++) {
      let q = svc.from("brokerages").update({ billing_metadata: withCap((row.billing_metadata ?? {}) as Record<string, unknown>), updated_at: nextVersion(row.updated_at, new Date()) }).eq("id", brokerageId)
      q = row.updated_at == null ? q.is("updated_at", null) : q.eq("updated_at", row.updated_at)
      const { data: up, error: upErr } = await q.select("id")
      if (upErr) return { ok: false as const, error: `The cap was refused (${upErr.message}).` }
      if ((up ?? []).length === 1) return { ok: true as const, capCents: cap }
      const { data: again, error: againErr } = await readBilling()
      if (againErr || !again) return { ok: false as const, error: `Your plan could not be re-read${againErr ? ` (${againErr.message})` : ""} — the cap was not changed.` }
      row = again as BillingRow
    }
    return { ok: false as const, error: "Your billing record kept changing while the cap was being saved — nothing was overwritten. Try again." }
  }, {
    settle: (res) => res.ok ? { status: "executed", outcome: cap === null ? "cleared" : "set", providerRef: null, error: null } : { status: "failed", outcome: "refused", error: res.error },
    replay: (claim) => ({ ok: false, error: `The cap change could not be evidenced (${claim.kind === "refused" ? claim.error : claim.kind}) — the cap was not changed.` }),
  }, { client: svc })
  return r.ok ? { ok: true, capCents: r.capCents } : { ok: false, error: r.error }
}

/**
 * This period's phone METER — included-vs-overage for voice minutes, SMS
 * segments and active numbers, with the billable overage in cents.
 *
 * ─── THE BILLING HALF OF THE PHONE BUNDLE (wave 26 wire) ────────────────────
 * lib/billing/phone-plan-resolve.ts has always carried two halves. The
 * PROVISIONING half (evaluateTenantNumberProvisioning, "may this tenant add
 * another number") was wired — it gates the action above and
 * lib/voice/number-provisioning.ts. The METERING half (loadTenantPhoneMeter,
 * "what did this tenant actually use against its bundle, and what is billable")
 * had NO caller anywhere, and it is the only consumer of evaluatePhoneMetering —
 * so the entire included-vs-overage phone meter, the line the finance P&L bills
 * and the tenant usage card was written for, was computed by nothing.
 *
 * Tenant from the SESSION (resolveActingContext), never a parameter — same gate
 * as getPhoneAllowanceStatusAction beside it. Fails safe to zero usage on an
 * unreadable rollup by construction (see loadTenantPhoneMeter).
 *
 * @param month optional "YYYY-MM"; defaults to the current calendar month.
 */
export async function getTenantPhoneMeterAction(month?: string): Promise<
  | { success: true; tier: string; meter: Awaited<ReturnType<typeof import("@/lib/billing/phone-plan-resolve").loadTenantPhoneMeter>>["meter"]; month: string }
  | { success: false; error: string }
> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.brokerageId) return { success: false, error: "Unauthorized" }
  // R2C-17: the billable overage is the brokerage's billing — the purchasing roster only (see getPhoneAllowanceStatusAction).
  if (!isBrokerRole(ctx.userType)) return { success: false, error: "Only a broker or admin of your brokerage can see the phone plan's billing." }
  // Refuse a malformed month rather than silently metering the wrong period.
  if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return { success: false, error: "Month must be YYYY-MM." }
  }
  const { loadTenantPhoneMeter } = await import("@/lib/billing/phone-plan-resolve")
  const svc = createServiceClient()
  const m = await loadTenantPhoneMeter(svc, ctx.brokerageId, month)
  return { success: true, tier: m.tier, meter: m.meter, month: m.month }
}

export interface NumberCandidateView {
  phoneNumber: string
  locality: string | null
  region: string | null
}

/** Search purchasable numbers for the tenant (broker/admin only). Honest about
 *  a not-configured carrier — never fakes candidates. */
export async function searchBrokerageNumbersAction(params: {
  areaCode?: string
  locality?: string
}): Promise<{ success: true; candidates: NumberCandidateView[] } | { success: false; error: string; notConfigured?: boolean }> {
  // READ — this only ASKS the carrier what is purchasable; nothing is bought and
  // no row is written (that is purchaseBrokerageNumberAction, below, which stays
  // on the writer entry point). The READER seam, so a read_only act-as grant can
  // see the same inventory a full grant sees (§5). Same tenant, same broker-role
  // predicate, same service client — nothing is widened but the grant mode.
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.brokerageId) return { success: false, error: "Unauthorized" }
  if (!isBrokerRole(ctx.userType)) return { success: false, error: "Only broker / admin can search numbers" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const signedIn = { ...ctx, brokerageId: ctx.brokerageId }; const r = await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "telephony.number_inventory.search", actor: { type: "user", userId: ctx.actorUserId }, subject: { type: "brokerage", id: ctx.brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (ctx = signedIn): ReturnType<typeof searchBrokerageNumbersAction> => {

  const svc = createServiceClient()
  const res = await searchAvailableNumbers(svc, ctx.brokerageId, {
    areaCode: params.areaCode ?? null,
    locality: params.locality ?? null,
    limit: 10,
  })
  if (!res.ok) return { success: false, error: res.error, notConfigured: res.notConfigured }
  return {
    success: true,
    candidates: res.candidates.map((c) => ({ phoneNumber: c.phoneNumber, locality: c.locality, region: c.region })),
  }
  }); return "candidates" in r ? r : { success: false, error: r.error ?? "Not recorded", ...("notConfigured" in r && r.notConfigured ? { notConfigured: true } : {}) }
}

export interface LocalNumberSuggestionView {
  phoneNumber: string
  locality: string | null
  region: string | null
  rungLabel: string
  inAreaCode: boolean
  tollFree: boolean
  registrationLane: "10dlc" | "tollfree"
  /** Wave 83D — miles from the geocoded office (null when either side has no point). */
  distanceMiles: number | null
}

/** Wave 82D — LOCAL numbers nearest the tenant: its own area code first (from
 *  the office phone on file, a named location, or a typed area code), nearby
 *  fallback, toll-free only when asked. READ (nothing bought), same reader
 *  seam + broker-role gate as searchBrokerageNumbersAction; the tenant is the
 *  session's. */
export async function suggestLocalNumbersAction(params: {
  areaCode?: string
  locationId?: string
  includeTollFree?: boolean
}): Promise<{ success: true; candidates: LocalNumberSuggestionView[]; anchor: string; areaCode: string | null } | { success: false; error: string; notConfigured?: boolean }> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.brokerageId) return { success: false, error: "Unauthorized" }
  if (!isBrokerRole(ctx.userType)) return { success: false, error: "Only broker / admin can search numbers" }

  const svc = createServiceClient()
  const res = await suggestLocalNumbers(svc, ctx.brokerageId, {
    areaCode: params.areaCode ?? null, locationId: params.locationId ?? null, includeTollFree: params.includeTollFree === true, limit: 12,
  })
  if (!res.ok) return { success: false, error: res.error, notConfigured: res.notConfigured }
  return {
    success: true, anchor: res.anchor, areaCode: res.areaCode,
    candidates: res.candidates.map((c) => ({ phoneNumber: c.phoneNumber, locality: c.locality, region: c.region, rungLabel: c.rungLabel, inAreaCode: c.inAreaCode, tollFree: c.tollFree, registrationLane: c.registrationLane, distanceMiles: c.distanceMiles })),
  }
}

/** Purchase a specific number for the brokerage (or a named agent). Runs the ONE
 *  provisioning core with the plan-allowance gate ON, so the buy is bundled or
 *  metered-overage, and blocked only at the hard cap. */
export async function purchaseBrokerageNumberAction(params: {
  phoneNumber: string
  /** Optional: assign to a specific agent (agents.id); else brokerage-scoped inventory. */
  agentId?: string
  /** Wave 159 QZ (lane QC2): or to a team of this brokerage (teams.id) … */
  teamId?: string
  /** … or to an office (locations.id) — refused before any purchase until owner packet m1495 is applied. */
  locationId?: string
}): Promise<
  | { success: true; phoneNumber: string; billing: "included" | "overage"; monthlyOverageCents: number; /** wave 82D: the carrier-registration kickoff line (10DLC for local, toll-free verification for 8xx). */ registration: string | null }
  | { success: false; error: string; capReached?: boolean; spendCapRequired?: boolean; packetPending?: string }
> {
  if ([params.agentId, params.teamId, params.locationId].filter(Boolean).length > 1) return { success: false, error: "A number belongs to one owner — an agent, a team or an office. Choose one; nothing was bought." }
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId) return { success: false, error: "Unauthorized" }
  if (!isBrokerRole(ctx.userType)) return { success: false, error: "Only broker / admin can purchase numbers" }

  const svc = createServiceClient()

  // If an agent was named, resolve their auth user_id for the agent-scoped row.
  let agentUserId: string | null = null
  if (params.agentId) {
    const { data: agent } = await svc.from("agents").select("user_id, brokerage_id").eq("id", params.agentId).maybeSingle()
    if (!agent?.user_id) return { success: false, error: "Agent not found" }
    if ((agent as any).brokerage_id !== ctx.brokerageId) return { success: false, error: "Agent belongs to a different brokerage" }
    agentUserId = agent.user_id
  }

  const result = await provisionNumber(svc, {
    brokerageId: ctx.brokerageId,
    phoneNumber: params.phoneNumber,
    // An office's number is the brokerage's line for that office (locationId names it — owner packet m1495).
    scopeType: params.agentId ? "agent" : params.teamId ? "team" : "brokerage",
    agentUserId,
    agentId: params.agentId ?? null,
    teamId: params.teamId ?? null,
    locationId: params.locationId ?? null,
    eventSource: "tenant_action",
    eventNotes: "Purchased via Add-a-Number in AI call settings",
    bindToVoiceLane: true,
    enforceTenantAllowance: true,
    actorUserId: ctx.actorUserId,
  })
  if (!result.ok) return { success: false, error: result.error, capReached: result.capReached, spendCapRequired: result.spendCapRequired, packetPending: result.packetPending }
  return {
    success: true,
    phoneNumber: result.phoneNumber,
    billing: result.billing ?? "included",
    monthlyOverageCents: result.monthlyOverageCents ?? 0,
    registration: result.registration ? `${result.registration.lane === "10dlc" ? "A2P 10DLC" : "Toll-free verification"}: ${result.registration.statusLine}${result.registration.reason ? ` — ${result.registration.reason}` : ""}` : null,
  }
}

// ─── helpers ─────────────────────────────────────────────────────────────────

// TOMBSTONE: local isBrokerRole (["admin","broker","broker_owner","broker_admin"])
// was the BROKERAGE_FINANCE_ADMIN_USER_TYPES roster restated — phone
// provisioning is billing (monthlyOverageCents), same tier a2p-registration.ts
// used it for. resolve-user-role.ts:539 isBrokerageFinanceAdmin (imported
// above) is that roster's one predicate (§1/§6 SAME BODY census round 3,
// 2026-09-09).
function isBrokerRole(t?: string | null) {
  return isBrokerageFinanceAdmin({ user_type: t })
}
