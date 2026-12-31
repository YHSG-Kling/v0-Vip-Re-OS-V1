/**
 * lib/voicedrop/orchestrate-voicedrop-send.ts
 *
 * Wave 38 — voicedrop (ringless voicemail) preset dispatcher.
 * Loads a voicedrops_preset, generates a hosted MP3 (or uses the
 * preset's pre-uploaded audio_url), and stages the drop through
 * the canonical egress.
 *
 * Provider: configurable via VOICEDROP_PROVIDER env. Default 'slybroadcast'
 * (the industry standard for real estate). Twilio doesn't ship
 * ringless natively — they require a partner integration; we route
 * through callConnector either way so the broker can swap
 * providers without code changes.
 *
 * Voice: when preset.tts_script is set (no pre-uploaded audio),
 * we synth via ElevenLabs the agent's CLONED voice (the existing
 * agent_voice_profiles.elevenlabs_voice_id from the kernel OS
 * plan). The recipient hears a voicemail in the actual agent's
 * voice — same differentiator as the per-agent direct-mail voice
 * but for audio.
 *
 * TCPA: voicedrop is regulated as a phone call. dispatchVoicedrop
 * applies the same TCPA + dnc_status + phone_opt_out gates as
 * dispatchSms.
 */
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveBrandContext } from "@/lib/branding/resolve-brand-context"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
import { evaluateOutbound } from "@/lib/kernel/compliance"
import { CAMPAIGN_DROP_HOLD_IN_FORCE, CAMPAIGN_VOICEMAIL_HELD } from "@/lib/communication/call-disclosures"
import { composeVoicemailMessage } from "@/lib/voice/twilio-outbound"

export interface OrchestrateVoicedropSendArgs {
  brokerageId: string
  presetId:    string
  contactId?:  string
  leadId?:     string
  toPhone:     string
  recipientFirstName?: string | null
  teamId?:      string | null
  agentUserId?: string | null
  systemSource?: string
  /** SITUATIONAL override — a them-first, NLP-generated voicemail script for THIS recipient's
   *  situation. When set (and the preset is TTS, not pre-recorded audio) it is synthesized
   *  instead of the preset's static tts_script, so a voice drop speaks to where the person
   *  actually is — never a generic blast. Still interpolated with {first_name/agent_name/
   *  brokerage_name} and gated by the same TCPA + compliance checks. */
  scriptOverride?: string | null
}

export interface OrchestrateVoicedropSendResult {
  success:        boolean
  providerKey?:   string
  jobId?:         string
  presetName?:    string
  audioUrl?:      string
  error?:         string
}

interface PresetRow {
  id: string
  brokerage_id: string
  name: string
  tts_script: string | null
  audio_url: string | null
  voice_id_override: string | null
  is_active: boolean
  created_by?: string | null
}

// TOMBSTONE (wave 160 LP1): `interpolate` filled {first_name}/{agent_name} into a preset's own words. The words of a
// recorded drop are fixed now — lib/voice/twilio-outbound.ts:93 composeVoicemailMessage.

async function ensureCompliance(args: {
  brokerageId: string
  contactId?: string
  leadId?: string
  toPhone: string
  /** users.id the drop is attributed to; absent → the contact's own agent. */
  agentUserId?: string | null
  /** The script about to be synthesized; null for pre-recorded audio, which has no text to judge. */
  spokenWords: string | null
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  // The compliance gate uses messageType='phone' to enforce TCPA
  // consent + dnc_status + phone_opt_out. Voicedrop = a phone call
  // by FCC interpretation, so we gate identically.
  //
  // Wave 91 (lane 91B) — a LEAD never gets a voicedrop (owner: "Leads usually are non consenting
  // so no sms or calls allowed only email and direct mail"). The lead branch below used to pass a
  // lead whose row happened to carry tcpa_consent, and a number-only drop returned ok with NO
  // check at all. The TCPA chokepoint's lead-stage arm (the ONE predicate + the phone lookup for
  // a keyless send) now runs first.
  {
    const { leadStageRefusal } = await import("@/lib/communication/tcpa-gate")
    const leadStage = await leadStageRefusal({
      channel: "call", phone: args.toPhone, contactId: args.contactId ?? null, leadId: args.leadId ?? null, brokerageId: args.brokerageId,
    })
    if (leadStage) return { ok: false, reason: leadStage }
  }
  // SUPPRESSION (owner ruling 27) — THE ONE gate every dispatcher asks (lib/kernel/compliance/check-suppression.ts: contact
  // opt-out / DNC / call-stop flags, the tenant's contact_suppression_list, the platform list). This rail read the contact flags only,
  // so a number the tenant had suppressed still got a drop. Fails closed on an unread list.
  const suppressionRefusal = async (): Promise<string | null> => {
    const { checkSuppression } = await import("@/lib/kernel/compliance/check-suppression")
    const s = await checkSuppression({ brokerageId: args.brokerageId, contactId: args.contactId, phone: args.toPhone, channel: "phone" })
    return s.suppressed ? `suppressed: ${s.reason ?? "on the suppression list"}` : null
  }
  if (!args.contactId && !args.leadId) {
    const suppressed = await suppressionRefusal()
    return suppressed ? { ok: false, reason: suppressed } : { ok: true }
  }
  const svc = createServiceClient()
  let kc: { id: string; tcpa_consent: boolean | null; dnc_status: boolean | null; phone_opt_out: boolean | null; status: string | null; agent_id?: string | null } | null = null
  if (args.contactId) {
    const { data, error } = await svc.from("contacts")
      .select("id, tcpa_consent, dnc_status, phone_opt_out, status, agent_id")
      .eq("id", args.contactId)
      .eq("brokerage_id", args.brokerageId)
      .maybeSingle()
    if (error) return { ok: false, reason: `recipient_unreadable: ${error.message}` }
    kc = data as typeof kc
  } else if (args.leadId) {
    // leads has NO dnc_status — call_stop_flag is the lead-stage hard voice block.
    // (Selecting dnc_status errored the whole lookup, so voicedrop to a LEAD always
    // failed recipient resolution — a phone-compliance gate that never ran.)
    const { data } = await svc.from("leads")
      .select("id, tcpa_consent, call_stop_flag, phone_opt_out, lifecycle_state")
      .eq("id", args.leadId)
      .maybeSingle()
    if (data) {
      kc = {
        id:            data.id as string,
        tcpa_consent:  (data as { tcpa_consent?: boolean | null }).tcpa_consent ?? null,
        dnc_status:    (data as { call_stop_flag?: boolean | null }).call_stop_flag ?? null,
        phone_opt_out: (data as { phone_opt_out?: boolean | null }).phone_opt_out ?? null,
        status:        (data as { lifecycle_state?: string | null }).lifecycle_state ?? null,
      }
    }
  }
  if (!kc) return { ok: false, reason: "recipient_not_found" }

  // THE SENDING SEAT (owner rulings 25 and 27) — the ONE reader (lib/kernel/seat-usage.ts), also asked at the AI ISA's release.
  const { sendingSeatRefusal } = await import("@/lib/kernel/seat-usage")
  const seatRefusal = await sendingSeatRefusal(svc as any, { brokerageId: args.brokerageId, agentId: kc.agent_id ?? null, agentUserId: args.agentUserId ?? null })
  if (seatRefusal) return { ok: false, reason: seatRefusal }

  const r = await evaluateOutbound({
    actorContext: { brokerageId: args.brokerageId, role: "agent", userId: args.brokerageId },
    messageType:  "phone",
    journeyType:  "buyer",
    persona:      "other",
    content:      args.spokenWords ?? "",
    // WAVE 157 (lane 157R.1, owner ruling D11): a ringless drop from a preset is a CAMPAIGN call — a signed representation
    // agreement never stands in for its consent (lib/kernel/compliance/active-representation.ts representationConsentCovers).
    channelPurpose: "campaign",
    contact: {
      id:            kc.id,
      first_name:    "",
      last_name:     "",
      tcpa_consent:  kc.tcpa_consent ?? false,
      dnc_status:    kc.dnc_status ?? false,
      phone_opt_out: kc.phone_opt_out ?? undefined,
      status:        kc.status ?? "",
    } as unknown as Parameters<typeof evaluateOutbound>[0]["contact"],
  }, { client: svc })
  // THE CONTENT RULES JUDGE WORDS. This gate was handed the placeholder "(voicedrop)", which the them-first pronoun ratio scores 50%
  // — so EVERY drop to a named recipient was refused. It now reads the script that will be spoken; pre-recorded audio carries no
  // text, so only its them-first ratio finding is set aside (every consent, opt-out, authority and fair-housing rule still applies).
  const violations = args.spokenWords ? r.violations : r.violations.filter((v) => !v.startsWith("ThemFirst: Content is only"))
  if (violations.length) return { ok: false, reason: `gate:${violations.join("; ")}` }

  // ── FRESH DNC/TCPA SCRUB (wave 69C carry a; §6 one gate) ──────────────────────────
  // evaluateOutbound above still checks only the STORED contacts.dnc_status, with no
  // freshness requirement — it predates the wave-68 freshness clock. The ONE place that
  // clock lives is lib/communication/tcpa-gate.ts::enforceTCPACompliance
  // (isDncTcpaVerdictFresh / evaluateFreshScrubVerdict); voicedrop is a phone call under
  // FCC interpretation (see the file header), so it now calls that SAME gate rather than
  // re-implementing a second scrub. Scoped to contactId sends — the gate's compliance
  // read targets `contacts`, and a leadId-only voicedrop has no dnc_verified_at column to
  // freshen (leads are already covered above via call_stop_flag through evaluateOutbound).
  if (args.contactId) {
    const { enforceTCPACompliance } = await import("@/lib/communication/tcpa-gate")
    const scrub = await enforceTCPACompliance({
      channel:     "call",
      phone:       args.toPhone,
      contactId:   args.contactId,
      brokerageId: args.brokerageId,
      transactional: false,
      // Wave 159 (159E1, G159-14 follow-up): a ringless drop is a CAMPAIGN message in a prerecorded (often synthesized) voice, so
      // the ONE gate judges it as one — a recorded marketing consent that names an artificial or prerecorded voice, never the flag.
      channelPurpose: "campaign",
      artificialVoice: true,
    })
    if (!scrub.allowed) return { ok: false, reason: `tcpa_gate:${scrub.blockReason ?? "blocked"}` }
  }

  const suppressed = await suppressionRefusal()
  return suppressed ? { ok: false, reason: suppressed } : { ok: true }
}

async function synthVoicemail(args: {
  brokerageId: string
  script: string
  voiceIdOverride: string | null
  agentUserId: string | null
}): Promise<string | null> {
  // ElevenLabs TTS via callConnector. When the brokerage hasn't
  // configured EL or the agent's voice clone isn't ready, return
  // null and the caller fails with no_voice.
  if (!process.env.ELEVENLABS_API_KEY) return null

  // Resolve agent's voice id from agent_voice_profiles when override
  // is null. The agent's CLONED voice is the differentiator.
  //
  // agent_voice_profiles.agent_id FKs to agents(id), but callers pass
  // users.id as `agentUserId`. The canonical helper does the lookup
  // and caches it at module scope.
  let voiceId = args.voiceIdOverride
  if (!voiceId && args.agentUserId) {
    const svc = createServiceClient()
    const { resolveUserIdToAgentRecord } = await import("@/lib/kernel/agent-identity-resolver")
    const agentRecordId = await resolveUserIdToAgentRecord(args.agentUserId, args.brokerageId)
    if (agentRecordId) {
      const { data } = await svc.from("agent_voice_profiles")
        .select("elevenlabs_voice_id")
        .eq("agent_id", agentRecordId)
        .maybeSingle()
      voiceId = (data?.elevenlabs_voice_id as string | null) ?? null
    }
  }
  if (!voiceId) return null

  // ORPHAN DOCTRINE (§1 — DUPLICATE, MERGED). This used to call ElevenLabs
  // directly with NO modelId (silently defaulting to synthesizeSpeech's
  // oldest fallback, `eleven_monolingual_v1` — never touched by the wave
  // 55/57 realism upgrades) and re-implement the "buffer → hostRenderedMedia"
  // upload inline. SURVIVOR: lib/voice/render-voice-drop.ts#renderVoiceDrop —
  // built for wave 58's AMD-voicemail <Play> path and merged onto here so the
  // ringless-drop rail gets the SAME eleven_v3 model + natural-pause pacing,
  // not a second hand-rolled synth+host implementation (§6: one vocabulary
  // for "synthesize a voicemail and host it").
  const { renderVoiceDrop } = await import("@/lib/voice/render-voice-drop")
  const rendered = await renderVoiceDrop({
    script: args.script,
    voiceId,
    brokerageId: args.brokerageId,
    storageKeyHint: `preset-${Date.now()}`,
  })
  if (!rendered.ok) {
    console.error("[voicedrop] synth failed:", rendered.error)
    return null
  }
  return rendered.audioUrl
}

export async function orchestrateVoicedropSend(
  args: OrchestrateVoicedropSendArgs,
  /** tollFreeOptOut: the shared opt-out line is live. No product caller passes it — there is no line yet. */
  deps: { tollFreeOptOut?: string | null } = {},
): Promise<OrchestrateVoicedropSendResult> {
  const svc = createServiceClient()

  const { data: presetData } = await svc.from("voicedrop_presets")
    .select("id, brokerage_id, name, tts_script, audio_url, voice_id_override, is_active, created_by")
    .eq("id", args.presetId)
    .maybeSingle()
  const preset = presetData as PresetRow | null
  if (!preset) return { success: false, error: "preset_not_found" }
  if (preset.brokerage_id !== args.brokerageId) return { success: false, error: "tenant_mismatch", presetName: preset.name }
  if (!preset.is_active) return { success: false, error: "preset_deactivated", presetName: preset.name }

  // CAMPAIGN DROP HOLD (wave 160 LP1): held BEFORE the autonomy gate, so a held drop writes no release receipt and
  // never counts against a grant's daily cap; nothing is spent or synthesized.
  // Read by someone: the campaign's releaser, then platform staff (lib/voicedrop/held-drop-exceptions.ts).
  if (CAMPAIGN_DROP_HOLD_IN_FORCE && !deps.tollFreeOptOut) {
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    await withActionLedger<OrchestrateVoicedropSendResult>(
      {
        brokerageId: args.brokerageId, action: "comms.voice_drop.send",
        actor: args.agentUserId ? { type: "user", userId: args.agentUserId } : { type: "system" },
        subject: args.contactId ? { type: "contact", id: args.contactId } : args.leadId ? { type: "lead", id: args.leadId } : { type: "phone", ref: args.toPhone },
        reasonCode: "COMPLIANCE_NOTICE", reasonDetail: CAMPAIGN_VOICEMAIL_HELD, channel: "voice_drop", riskClass: "COMMUNICATION",
        systemSource: args.systemSource ?? "voicedrop", detail: { preset_id: preset.id },
      },
      async () => ({ success: false, error: CAMPAIGN_VOICEMAIL_HELD }),
      { settle: () => ({ status: "skipped", outcome: "held_toll_free_opt_out", error: CAMPAIGN_VOICEMAIL_HELD }), replay: (claim) => { if (claim.kind === "refused") console.error(`[voicedrop] the held drop has no ledger row: ${claim.error}`); return { success: false, error: CAMPAIGN_VOICEMAIL_HELD } } },
    )
    const { openHeldDropItem } = await import("@/lib/voicedrop/held-drop-exceptions")
    await openHeldDropItem(svc, { brokerageId: args.brokerageId, presetId: preset.id, presetName: preset.name, releaserUserId: args.agentUserId ?? preset.created_by ?? null })
    return { success: false, error: CAMPAIGN_VOICEMAIL_HELD, presetName: preset.name }
  }

  // A CAMPAIGN DROP NEEDS WRITTEN CONSENT ON FILE (wave 160 LP1): a bare number carries none, even once the line is live.
  if (!args.contactId) return { success: false, error: "no_written_consent: a campaign drop goes only to a person whose written consent is on file", presetName: preset.name }

  // THE AUTONOMY GATE, FIRST SPEND-FREE STEP (QA-19, wave 159 round QZ, lane AU — architectural law 4). The voice drop was the one
  // machine channel to a client that no gate saw: the AI ISA's contact engine (app/actions/ai-isa/engage-contact.ts tryVoiceDrop,
  // systemSource 'ai_isa_contact') placed one with no standing grant and nothing counted it against a grant's daily cap. It now
  // asks THE SAME gate every dispatcher asks (lib/providers/dispatch.ts autonomyHoldFor → autonomyGate): an AI ISA drop to a
  // client needs a grant that names 'voice_drop', and the release receipt that gate writes counts it toward the grant's cap. A
  // send whose systemSource names another manager (a sequence) meets that manager's recorded posture, exactly as its email and
  // text would; a person-approved send (systemSource 'agent_client_message') names no manager and is not gated. Before synthesis,
  // before the TCPA read, before any provider: a held drop spends nothing.
  const { autonomyHoldFor } = await import("@/lib/providers/dispatch")
  const held = await autonomyHoldFor({
    brokerageId: args.brokerageId, contactId: args.contactId ?? null, leadId: args.leadId ?? null,
    systemSource: args.systemSource, channelPurpose: "campaign",
  }, "voice_drop")
  if (held) return { success: false, providerKey: held.providerKey, error: held.error ?? "held by the autonomy gate", presetName: preset.name }

  // TCPA gate next (after the autonomy gate above) — no synthesis spend on a blocked send.
  const gate = await ensureCompliance({
    brokerageId: args.brokerageId,
    contactId:   args.contactId,
    leadId:      args.leadId,
    toPhone:     args.toPhone,
    agentUserId: args.agentUserId ?? null,
    spokenWords: preset.audio_url ? null : composeVoicemailMessage({ engine: "twilio", objective: "" }, null, { recorded: false }),
  })
  if (!gate.ok) return { success: false, error: gate.reason, presetName: preset.name }

  // SPEND (owner ruling 27) — the subscription-access and vendor-budget pre-flight every dispatcher runs, after the consumer
  // protections and before synthesis or the provider (lib/providers/dispatch.ts vendorBudgetPreflight). The drop's price is unknown
  // (cost-normalizer VENDOR_PRICING.voicedrop), so the estimate is that entry's figure and the access half is what refuses a lapsed tenant.
  const { vendorBudgetPreflight } = await import("@/lib/providers/dispatch")
  const { normalizeVendorCost } = await import("@/lib/vendor-governance/cost-normalizer")
  const budget = await vendorBudgetPreflight({
    brokerageId: args.brokerageId, channel: "voice_drop", vendorKey: "voicedrop", addCost: normalizeVendorCost("voicedrop", 1), systemSource: args.systemSource,
  })
  if (budget.refusal) return { success: false, providerKey: budget.refusal.providerKey, error: budget.refusal.error, presetName: preset.name }

  const brand = await resolveBrandContext({
    brokerageId: args.brokerageId,
    teamId:      args.teamId ?? null,
    agentUserId: args.agentUserId ?? null,
  })

  if (!brand.brokerageName?.trim()) return { success: false, error: "brokerage_name_unresolved: the message could not say who it is from", presetName: preset.name }

  // Resolve audio: pre-uploaded URL wins; else synth the FIXED voicemail words. A preset's tts_script and a caller's
  // scriptOverride are not spoken (wave 160 LP1): a recorded drop says who it is for and how to stop, and nothing else.
  let audioUrl = preset.audio_url
  if (!audioUrl) {
    audioUrl = await synthVoicemail({
      brokerageId:     args.brokerageId,
      script:          composeVoicemailMessage({ engine: "twilio", objective: "" }, brand.brokerageName, { recorded: false, callbackNumber: brand.display.phone }),
      voiceIdOverride: preset.voice_id_override,
      agentUserId:     args.agentUserId ?? null,
    })
  }
  if (!audioUrl) {
    return { success: false, error: "no_audio_available", presetName: preset.name }
  }

  // Dispatch via Slybroadcast (default) through the canonical
  // connector gateway. Result captured for the bundle outcome ledger.
  const providerKey = process.env.VOICEDROP_PROVIDER ?? "slybroadcast"
  const apiKey      = process.env.VOICEDROP_API_KEY
  const fromPhone   = process.env.VOICEDROP_FROM_PHONE ?? brand.display.phone ?? ""
  if (!apiKey) {
    return { success: false, error: "voicedrop_provider_not_configured", presetName: preset.name, audioUrl }
  }

  // Slybroadcast: POST https://api.slybroadcast.com/MachineAudio.mp3
  // The exact param shape is provider-specific; we route via
  // callConnector so swapping providers is a config change, not a
  // code change.
  //
  // EVIDENCE (wave 146, lane 146I — closes lane 145D Still open 5; LAW 5 "consequential actions leave evidence"): the drop
  // is a regulated phone touch, and until now its only evidence was the vendor booking, an activities row and a kernel event
  // — no agent_action_ledger row said who/why/which provider/what happened. The provider call is now claimed → run → settled
  // through the ONE ledger wrapper (lib/kernel/action-ledger.ts withActionLedger), like every dispatch.ts send. No cycle is
  // given, so nothing is deduplicated that was not before; a ledger that cannot claim refuses the drop by name (a non-acting
  // claim is never "sent").
  type DropResponse = Awaited<ReturnType<typeof callConnector<{ job_id?: string; success?: boolean; error?: string }>>>
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const res: DropResponse = await withActionLedger<DropResponse>(
    {
      brokerageId: args.brokerageId,
      action: "comms.voice_drop.send",
      actor: args.agentUserId ? { type: "user", userId: args.agentUserId } : { type: "system" },
      subject: args.contactId ? { type: "contact", id: args.contactId } : args.leadId ? { type: "lead", id: args.leadId } : { type: "phone", ref: args.toPhone },
      reasonCode: "UNSPECIFIED",
      reasonDetail: `voice drop preset "${preset.name}" via ${args.systemSource ?? "voicedrop"}`,
      channel: "voice_drop",
      riskClass: "COMMUNICATION",
      systemSource: args.systemSource ?? "voicedrop",
      detail: { preset_id: preset.id, provider: providerKey, situational_script: !!args.scriptOverride?.trim(), tcpa_gate: "passed" },
    },
    () => callConnector<{ job_id?: string; success?: boolean; error?: string }>({
      connector: "voicedrop",
      baseUrl:   "https://www.mobile-sphere.com",
      path:      "gateway/vmb.php",
      method:    "POST",
      auth:      { style: "none" },
      bodyType:  "form",
      body: {
        c_uid:      apiKey,
        c_url:      audioUrl,
        c_callerID: fromPhone,
        c_audio:    "mp3",
        c_phone:    args.toPhone,
      },
    }),
    {
      settle: (r) => r.ok && !!r.data?.success
        ? { status: "executed", outcome: "accepted", provider: providerKey, providerRef: r.data?.job_id ?? null, costUsd: null }
        : { status: r.status === null && /timeout|timed out|abort/i.test(String(r.error ?? "")) ? "unknown" : "failed", outcome: r.ok ? "provider_refused" : "provider_error", provider: providerKey, error: String(r.data?.error ?? r.error ?? `status ${r.status ?? "none"}`) },
      replay: (claim) => ({
        ok: false, status: null, headers: {}, drift: null,
        data: { success: false, error: claim.kind === "refused" ? `action_ledger_refused: ${claim.error}` : `action_ledger_${claim.kind}: an identical drop was already claimed — not re-sent` },
        error: `action_ledger_${claim.kind}`,
      } as DropResponse),
    },
  )

  // THE SPEND (wave 139, 139C) — a delivered drop on the PLATFORM key was neither priced nor booked.
  // Slybroadcast's API price is UNKNOWN (no primary source — cost-normalizer VENDOR_PRICING.voicedrop),
  // so the drop books its ONE unit with price_state 'unknown' — counted, never a guessed dollar. The
  // provider's job id is the charge's identity (a re-booked job is skipped). Never fails the send.
  const delivered = res.ok && !!res.data?.success
  if (delivered) {
    const { meterVendorSpend } = await import("@/lib/vendor-governance/meter-vendor")
    const booked = await meterVendorSpend({
      vendorName: "voicedrop", usageType: "voicemail_drop", cost: 0, priceState: "unknown", unitCount: 1,
      brokerageId: args.brokerageId, systemSource: args.systemSource ?? "voicedrop", coverage: "platform_covered",
      idempotencyKey: res.data?.job_id ? `voicedrop:${providerKey}:${res.data.job_id}` : null,
      attribution: { leadId: args.leadId ?? null, contactId: args.contactId ?? null },
      metadata: { provider: providerKey, preset_id: preset.id },
    })
    if (!booked) console.error("[voicedrop] delivered drop NOT booked on vendor_usage_tracking")
  }

  return {
    success:     delivered,
    providerKey,
    jobId:       res.data?.job_id ?? undefined,
    audioUrl,
    presetName:  preset.name,
    error:       res.ok ? res.data?.error : `connector_${res.status ?? "error"}`,
  }
}
