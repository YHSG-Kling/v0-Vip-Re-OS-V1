// lib/intelligence/dry-run-cockpit.ts
//
// DRY-RUN TOMORROW (the glass cockpit) — preview every touch the AI team PLANS to send next, with
// each compliance gate shown green or blocked BEFORE anything fires. Where decision-receipts is the
// honest record of the PAST ("why did my client get this?"), this is the same shape projected
// FORWARD ("what's about to go out, and would the gates let it?"). It reuses the EXISTING pure
// consent + channel-preference gates, so the preview matches reality exactly — no second source of
// truth. A broker can watch the whole next day before it happens.
//
// Pure (no I/O), unit-tested directly; a loader assembles the inputs.

import { canDispatchToContact, honorsChannelPreference, CONSENT_NOT_LOADED, type ContactConsentState, type DispatchChannel } from "@/lib/compliance/contact-channel-gate"

export interface PlannedTouchInput {
  contactId: string | null
  contactName?: string | null
  channel: string
  scheduledAt: string
  sequenceName?: string | null
  /** the manager that will produce it (from channel attribution). */
  manager?: string | null
  /** the recipient's consent state + preferred channel (for the gate preview). */
  consent: ContactConsentState & { preferred_channel?: string | null }
  /** Wave 159 (159E1 follow-up 3): false when the loader could not read the recipient at all — "consent not loaded". */
  consentLoaded?: boolean
}

export interface PlannedTouchPreview {
  contactId: string | null
  contactName: string | null
  channel: string
  scheduledAt: string
  sequenceName: string | null
  manager: string | null
  willSend: boolean
  /** why it would be blocked (consent / preference), or "ok". */
  gate: string
  /** Wave 159 (159E1 follow-up 3): nobody could read the consent — neither "will send" nor "held by the gates". */
  consentNotLoaded: boolean
}

const DIRECT_CHANNELS = new Set(["email", "sms", "voice_drop"])

/** Preview one planned touch through the real gates. Pure. */
export function previewTouch(t: PlannedTouchInput): PlannedTouchPreview {
  let willSend = true
  let gate = "ok"
  let consentNotLoaded = false
  // portal / non-direct channels aren't consent-gated the same way; only direct channels are.
  if (DIRECT_CHANNELS.has(t.channel) && t.consentLoaded === false) {
    willSend = false; gate = CONSENT_NOT_LOADED; consentNotLoaded = true
  } else if (DIRECT_CHANNELS.has(t.channel)) {
    const consentGate = canDispatchToContact(t.consent, t.channel as DispatchChannel)
    if (consentGate.consentNotLoaded) { willSend = false; gate = CONSENT_NOT_LOADED; consentNotLoaded = true }
    else if (!consentGate.allowed) { willSend = false; gate = consentGate.reason ?? "blocked by consent" }
    else {
      const prefGate = honorsChannelPreference(t.consent.preferred_channel ?? null, t.channel as DispatchChannel)
      if (!prefGate.allowed) { willSend = false; gate = prefGate.reason ?? "blocked by channel preference" }
    }
  }
  return {
    contactId: t.contactId,
    contactName: t.contactName ?? null,
    channel: t.channel,
    scheduledAt: t.scheduledAt,
    sequenceName: t.sequenceName ?? null,
    manager: t.manager ?? null,
    willSend,
    gate,
    consentNotLoaded,
  }
}

export interface PlannedDaySummary {
  total: number
  willSend: number
  /** held by a gate that DECIDED (consent refused, preference) — never one whose record nobody could read. */
  blocked: number
  /** Wave 159 (159E1 follow-up 3): touches whose consent could not be read — the third state, counted on its own. */
  notLoaded?: number
  touches: PlannedTouchPreview[]
}

/** Build the full preview of the planned day — time-ordered, with send/blocked/not-loaded counts. Pure. */
export function assemblePlannedDay(touches: PlannedTouchInput[]): PlannedDaySummary {
  const previews = (touches ?? []).map(previewTouch).sort((a, b) => (a.scheduledAt || "").localeCompare(b.scheduledAt || ""))
  const willSend = previews.filter((p) => p.willSend).length
  const notLoaded = previews.filter((p) => p.consentNotLoaded).length
  return { total: previews.length, willSend, blocked: previews.length - willSend - notLoaded, notLoaded, touches: previews }
}
