// lib/voice/inbound-number-binding.ts
// ─────────────────────────────────────────────────────────────────────────────
// INBOUND CALL IDENTITY + BINDING (Twilio-native lane — the single voice engine).
// Historically this module also created Vapi assistants and imported numbers into
// Vapi; that legacy lane is retired (VAPI fully removed). What remains is the
// engine-agnostic INBOUND IDENTITY the reception brain reads (assistant name,
// welcome message, tone, cloned voice, office-hours behavior) plus the toggle
// that binds a tenant's numbers to our own Twilio reception webhook when
// ai_answer_calls is ON. (Filename kept for now to avoid churn on its importers;
// it no longer touches Vapi.)

export interface BusinessHours {
  timezone?: string | null
  start?: string | null // "09:00"
  end?: string | null   // "18:00"
  days?: number[] | null // 1=Mon … 7=Sun
}

export interface InboundIdentity {
  assistantName: string | null
  welcomeMessage: string | null
  /** Wave 75 — brand voice + KB + business processes + office hours +
   *  service areas, resolved ONCE by resolveInboundContext via
   *  lib/ai-isa/brand-playbook-context.ts::loadBrandPlaybookContext and
   *  threaded through to buildQualificationPrompt's `brand` input. Typed as
   *  `unknown` here to avoid this identity-binding module importing the AI-ISA
   *  playbook module (reception-brain.ts, the consumer, imports the real type). */
  brand?: unknown
  tone: string | null
  brokerageName: string | null
  agentName: string | null
  prohibitedLanguage: string[] | null
  elevenlabsVoiceId: string | null
  forwardNumber: string | null
  /** The office's own line, spoken in every AI call's notice (wave 160 LP1). */
  callbackNumber?: string | null
  /** 'always' = the AI owns every call; 'after_hours' = office hours → offer an
   *  immediate transfer to the human, after hours → full reception. */
  answerMode?: "always" | "after_hours" | null
  businessHours?: BusinessHours | null
}

const DAY_NAMES = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

/** PURE: the hour-aware behavior rule for the reception prompt. The reception
 *  brain gets the office hours in plain language and branches in-conversation,
 *  no re-provisioning at 9am/6pm. Empty when mode is 'always' (AI owns every
 *  call). {{now}} is substituted with the current time per turn. */
export function composeBusinessHoursRule(mode: string | null | undefined, hours: BusinessHours | null | undefined): string {
  if (mode !== "after_hours" || !hours?.start || !hours?.end) return ""
  const days = (hours.days ?? [1, 2, 3, 4, 5]).map((d) => DAY_NAMES[d] ?? "").filter(Boolean).join(", ")
  const tz = hours.timezone ?? "the office's local time"
  return [
    `OFFICE HOURS: ${hours.start}–${hours.end} (${tz}), ${days}. The current time is {{now}}.`,
    `DURING office hours: greet briefly, then offer to connect the caller to the agent right away. Take a message and full contact details only if they'd rather not be transferred.`,
    `OUTSIDE office hours: handle the call fully yourself — qualify what they need, book showings or appointments, and reassure them the agent will follow up first thing next business day. Never tell a caller to call back later.`,
  ].join("\n")
}

/**
 * Bind a tenant's number to the Twilio-native lane: set the number's VoiceUrl
 * to our inbound webhook via the TENANT's own creds (subaccount/BYO). No Vapi
 * import, no assistant object — the reception brain builds the prompt live per
 * call from the AI identity profile, so editing the profile IS re-provisioning.
 *
 * MOVED VERBATIM (wave 157, lane 157P) from lib/voice/twilio-voice.ts (tombstone there): the binding writes one number's
 * webhooks and needs none of the call lane — living in the lane made every page that provisions a number (the CRM page
 * among them) compile the whole reception brain, tool round and call actions (28 modules) to reach these 40 lines.
 */
export async function bindNumberToTwilioLane(
  svc: any,
  numberRowId: string,
): Promise<{ ok: true } | { ok: false; error: string; notConfigured?: boolean }> {
  const { data: row } = await svc.from("tenant_phone_numbers")
    .select("id, brokerage_id, phone_number, twilio_number_sid, is_active")
    .eq("id", numberRowId).maybeSingle()
  if (!row) return { ok: false, error: "Number row not found" }
  const n = row as any
  if (!n.is_active) return { ok: false, error: "Number is inactive" }
  if (!n.twilio_number_sid) return { ok: false, error: "Number has no Twilio SID on file — re-provision it first" }

  const { resolveTenantTwilioCreds } = await import("@/lib/voice/twilio-tenancy")
  const creds = await resolveTenantTwilioCreds(svc, n.brokerage_id)
  if (!creds) return { ok: false, error: "Twilio not configured — nothing was changed.", notConfigured: true }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL
  if (!appUrl) return { ok: false, error: "NEXT_PUBLIC_APP_URL not set — can't register the webhook URL" }
  const base = appUrl.replace(/\/$/, "")

  // Official Twilio SDK adapter (lib/providers/twilio/client.ts) — same
  // POST /IncomingPhoneNumbers/{sid}.json endpoint, same price.
  const { updateIncomingPhoneNumber } = await import("@/lib/providers/twilio/client")
  const res = await updateIncomingPhoneNumber(creds, n.twilio_number_sid, {
    voiceUrl: `${base}/api/voice/twilio/inbound`, voiceMethod: "POST",
    // Texts to the tenant's line ride the EXISTING provider-inbound ingress
    // (opt-out detection + unified inbox); the status callback closes any
    // ledger row a mid-call hangup left open.
    smsUrl: `${base}/api/providers/inbound`, smsMethod: "POST",
    statusCallback: `${base}/api/voice/twilio/status`, statusCallbackMethod: "POST",
  })
  if (!res.ok) return { ok: false, error: `Twilio VoiceUrl update failed (${res.status ?? "—"}): ${res.error ?? "unknown"}` }

  const { sentinelWrite } = await import("@/lib/kernel/write-sentinel")
  await sentinelWrite(svc, svc.from("phone_number_events").insert({
    brokerage_id: n.brokerage_id, phone_number: n.phone_number,
    event_type: "webhooks_bound", source: "inbound_binding",
    notes: "Number bound to the Twilio-native AI lane (VoiceUrl → /api/voice/twilio/inbound; SmsUrl → /api/providers/inbound; StatusCallback → /api/voice/twilio/status)",
  }), { table: "phone_number_events", flow: "phone_number_events_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
  return { ok: true }
}

export interface ApplyBindingResult {
  ok: boolean
  applied: boolean
  numbersBound?: number
  error?: string
  notConfigured?: boolean
}

/** The toggle made real: when ai_answer_calls is ON for a profile, bind every
 *  active number in the profile's scope to our own Twilio reception webhook —
 *  no vendor assistant object; the reception brain builds the prompt live from
 *  this profile, so editing the profile IS re-provisioning. When the toggle is
 *  OFF, nothing is changed (numbers keep working as plain lines). */
export async function applyInboundCallBinding(svc: any, profileId: string): Promise<ApplyBindingResult> {
  const { data: profile } = await svc.from("ai_identity_profiles")
    .select("id, brokerage_id, scope_type, scope_id, ai_answer_calls")
    .eq("id", profileId).maybeSingle()
  if (!profile) return { ok: false, applied: false, error: "Profile not found" }
  const p = profile as any
  if (!p.ai_answer_calls) return { ok: true, applied: false }

  // Twilio-native lane: no assistant to ensure — bind the scope's numbers.
  let nq = svc.from("tenant_phone_numbers").select("id").eq("brokerage_id", p.brokerage_id).eq("is_active", true)
  if (p.scope_type === "agent") {
    const { data: agent } = await svc.from("agents").select("user_id").eq("id", p.scope_id).maybeSingle()
    const userId = (agent as any)?.user_id
    if (!userId) return { ok: false, applied: false, error: "Agent has no user account" }
    nq = nq.eq("agent_user_id", userId)
  } else {
    nq = nq.eq("scope_type", "brokerage")
  }
  const { data: nums } = await nq.limit(10)
  let bound = 0
  let lastErr: string | undefined
  for (const num of (nums ?? []) as any[]) {
    const r = await bindNumberToTwilioLane(svc, num.id)
    if (r.ok) bound += 1
    else lastErr = r.error
  }
  if (bound === 0 && lastErr) return { ok: false, applied: false, error: lastErr }
  return { ok: true, applied: true, numbersBound: bound }
}
