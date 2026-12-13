// lib/outcomes/reconciliation.ts
// ─────────────────────────────────────────────────────────────────────────────
// OUTCOME RECONCILIATION — THE OS PROVES WHAT IT DID, OR SAYS IT CANNOT.
//
// Every manager in this OS records outcomes: sent, published, mailed, delivered.
// Those records drive the seller report, the campaign ROI board, the ISA's touch
// caps, the de-conflict allowance and the broker's trust in autonomy. And for two
// of the channels that cost real money per touch and reach a real client, the
// record was never checked against the provider:
//
//   email        RECONCILED. The SendGrid Event Webhook updates messages.status
//                with exact sg_message_id correlation (compliance_officer owns it).
//   video render RECONCILED. The poll-did-avatars cron reads provider_status.
//   SMS          NOT RECONCILED. dispatchSms returns success on Twilio's "queued",
//                and Twilio's returned status was DISCARDED. No StatusCallback was
//                registered and no webhook existed, so a carrier rejection — bad
//                number, landline, blocked, spam-filtered — was never learned. Every
//                SMS read as sent, forever.
//   direct mail  NOT RECONCILED. lob_order_id IS stored on the campaign, but nothing
//                ever read Lob's tracking, so a piece that was re-routed or returned
//                to sender read as sent, forever.
//
// The failure this closes is not a missing feature; it is a TRUTHFULNESS failure.
// An autonomous team whose proxy ("I wrote sent") drifts from its true objective
// ("the client received it") is the textbook reward-misalignment failure mode — and
// the broker cannot tell, because both look identical in the database.
//
// THE THREE HONEST STATES, and the third is the one that matters:
//
//   confirmed     the provider says it landed. The claim is proven.
//   contradicted  the provider says it did NOT land. The claim was false, and
//                 somebody has to act — the manager that made it hears about it.
//   pending       we handed it over and the provider has not reported yet. NOT
//                 confirmed. This is the state the old code called "sent".
//   unverifiable  this lane has NO truth source. Said out loud, per lane, rather
//                 than allowing a lane with no proof to look like a proven one.
//
// PURE — no I/O — so every provider status mapping and every verdict is unit-tested
// without a database or a vendor. ONE exception, said here: countCampaignDeliveryEvidence
// (bottom of the campaign section) reads through a client the CALLER passes — this file
// still imports nothing and holds no client, so it stays loadable anywhere (159K2 follow-up 3).

/**
 * The lanes an outcome can travel. Matches the dispatchers, not the UI copy.
 *
 * `video` WAS in this list and should never have been. Owner ruling: "video is
 * not a channel … video is delivered in a sms or email." The lane it described
 * was D-ID's render status — which answers "did the video get MADE", a
 * production fact, not "did it REACH anybody". Conflating the two is the exact
 * error this whole module exists to end: a finished render sitting in storage
 * that no client ever saw would have read as a confirmed outcome. A video's
 * outcome is now the outcome of the email, SMS, or portal push that carried it.
 * (D-ID render status is still tracked — by ai_video_projects.provider_status
 * and the poll-did-avatars cron, where a production fact belongs.)
 *
 * voice_drop and in_app are here because they are real delivery lanes with live
 * adapters, and the ledger should be able to say something true about them.
 */
export type OutcomeChannel =
  | "email" | "sms" | "voice_drop" | "in_app" | "direct_mail" | "social"

export type ReconciliationVerdict = "confirmed" | "contradicted" | "pending" | "unverifiable"

/**
 * WHERE THE TRUTH COMES FROM, per lane — declared, so a lane can never quietly
 * have no proof. `source: null` means exactly that and resolves to `unverifiable`.
 */
export interface TruthSource {
  /** The provider signal that is authoritative. null = no truth source exists. */
  source: string | null
  /** Provider statuses that mean IT LANDED. */
  confirms: readonly string[]
  /** Provider statuses that mean IT DID NOT. */
  contradicts: readonly string[]
  /** Provider statuses that are still in flight — explicitly NOT confirmation. */
  inFlight: readonly string[]
  /** Why this is the truth, for the next reader. */
  why: string
}

export const TRUTH_SOURCES: Record<OutcomeChannel, TruthSource> = {
  email: {
    source: "sendgrid.event_webhook",
    confirms: ["delivered", "open", "click"],
    contradicts: ["bounce", "dropped", "spamreport", "blocked"],
    inFlight: ["processed", "deferred", "queued"],
    why:
      "SendGrid's Event Webhook is the only party that knows whether the mail server " +
      "accepted the message. Correlated exactly by sg_message_id when the send stored it.",
  },
  sms: {
    source: "twilio.status_callback",
    // Twilio's own vocabulary. 'delivered' is the ONLY confirmation.
    confirms: ["delivered"],
    contradicts: ["undelivered", "failed", "canceled"],
    // 'sent' means HANDED TO THE CARRIER — not delivered. Treating it as
    // confirmation is precisely the mistake this module exists to end: the OS
    // recorded "sent" from Twilio's accept response and never asked again.
    inFlight: ["accepted", "queued", "scheduled", "sending", "sent"],
    why:
      "Twilio accepts a message and returns 'queued' immediately; carrier rejection " +
      "(bad number, landline, blocked, spam-filtered) arrives ONLY on the status " +
      "callback, minutes later. Without it every SMS reads as sent forever.",
  },
  direct_mail: {
    source: "lob.event_webhook",
    // Lob's tracking events. processed_for_delivery is the last stop before the box.
    confirms: ["postcard.processed_for_delivery", "letter.processed_for_delivery", "self_mailer.processed_for_delivery"],
    contradicts: [
      "postcard.returned_to_sender", "letter.returned_to_sender", "self_mailer.returned_to_sender",
      "postcard.deleted", "letter.deleted", "self_mailer.deleted",
    ],
    inFlight: [
      "postcard.created", "letter.created", "self_mailer.created",
      "postcard.rendered_pdf", "letter.rendered_pdf", "self_mailer.rendered_pdf",
      "postcard.in_transit", "letter.in_transit", "self_mailer.in_transit",
      "postcard.in_local_area", "letter.in_local_area", "self_mailer.in_local_area",
      "postcard.re_routed", "letter.re_routed", "self_mailer.re_routed",
    ],
    why:
      "A Lob piece takes days and can be re-routed or returned to sender. The API " +
      "call only proves Lob ACCEPTED the order; lob_order_id was stored and its " +
      "tracking never read, so a returned piece stayed 'sent'.",
  },
  social: {
    source: "social_posts.external_post_id",
    // The platform returning a post id IS the publish confirmation.
    confirms: ["published"],
    contradicts: ["failed", "rejected"],
    inFlight: ["scheduled", "draft", "publishing"],
    why:
      "A platform that returns an external_post_id has published. The id is the " +
      "receipt, and analytics-sync later reads engagement against it.",
  },
  voice_drop: {
    // The provider (slybroadcast via callConnector) DOES return a job_id, so this
    // lane is correlatable. Nothing ingests its callback yet, so declaring a
    // truth source here would leave every drop 'pending' forever and read as a
    // bug. null says the accurate thing: proof is possible, it is not wired.
    source: null,
    confirms: [],
    contradicts: [],
    inFlight: [],
    why:
      "orchestrateVoicedropSend returns the provider's job_id, so a drop CAN be " +
      "proven — but no provider callback is ingested yet, so nothing can confirm " +
      "one today. Wire the provider's status callback and this lane becomes " +
      "verifiable; until then the OS says so out loud instead of assuming delivery.",
  },
  in_app: {
    // The one lane where WE are the provider, so the truth is ours to state.
    source: "notifications.delivered_at",
    confirms: ["delivered", "read"],
    contradicts: ["failed"],
    inFlight: ["queued"],
    why:
      "The portal notification is the only touch the OS delivers end to end, so " +
      "its own ledger IS the authority: notifications.delivered_at proves it " +
      "arrived and read_at proves it was seen. No third party can contradict us, " +
      "which makes this the one lane where 'sent' and 'landed' can honestly match.",
  },
}

/** Does this lane have any way to be proven at all? */
export function isVerifiable(channel: OutcomeChannel): boolean {
  return TRUTH_SOURCES[channel].source !== null
}

/**
 * WAVE 159 (lane 159K2, follow-up 2) — AN E-MAIL CAMPAIGN'S CLAIMS NAME THE CAMPAIGN.
 *
 * The campaign sender (lib/marketing/email-campaign-sender.ts) wrote the number of messages the mail provider ACCEPTED into
 * email_campaigns.delivered_count, and the Command Center read that as "Delivered". A hand-over is not a delivery. The ledger
 * already tells the two apart per message (a claim opens `pending` at dispatch; only a provider delivery event confirms it), so
 * the claim for a campaign message now carries the campaign as its entity — and the campaign's delivered number is COUNTED from
 * its confirmed claims (lib/outcomes/provider-event-fanout.ts rollUpEmailCampaignDelivery), never written by the sender.
 * PURE. Anything that is not the campaign sender, or a campaign id that is not a uuid (entity_id is a uuid column), keeps the
 * plain per-message entity it always had.
 */
export const EMAIL_CAMPAIGN_CLAIM_ENTITY = "email_campaign" as const
/** Follow-up 3: a NEWSLETTER's claims name the newsletter too (both newsletter send paths carry metadata.newsletter_campaign_id —
 *  app/api/cron/publish-newsletters/route.ts and app/actions/ai-newsletter.ts), so its delivery is counted the same way. */
export const NEWSLETTER_CAMPAIGN_CLAIM_ENTITY = "newsletter_campaign" as const
/** Every claim entity that names a campaign. newsletter_sends is shared by both kinds (the e-mail campaign sender files its
 *  broadcast sends there under the e-mail campaign's id), so a reader keyed by campaign id asks both. */
export const CAMPAIGN_CLAIM_ENTITIES: readonly string[] = [EMAIL_CAMPAIGN_CLAIM_ENTITY, NEWSLETTER_CAMPAIGN_CLAIM_ENTITY]
const CLAIM_ENTITY_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function emailClaimEntity(p: { systemSource?: string | null; metadata?: Record<string, unknown> | null }): { entityType: string; entityId: string | null } {
  const campaignId = p.metadata?.campaign_id
  if (p.systemSource === "email_campaign" && typeof campaignId === "string" && CLAIM_ENTITY_UUID.test(campaignId)) {
    return { entityType: EMAIL_CAMPAIGN_CLAIM_ENTITY, entityId: campaignId }
  }
  const newsletterId = p.metadata?.newsletter_campaign_id
  if (p.systemSource === "newsletter" && typeof newsletterId === "string" && CLAIM_ENTITY_UUID.test(newsletterId)) {
    return { entityType: NEWSLETTER_CAMPAIGN_CLAIM_ENTITY, entityId: newsletterId }
  }
  return { entityType: "email", entityId: null }
}

/** What a reader says when a campaign was handed to the mail provider and no delivery event has arrived. */
export const DELIVERY_NOT_CONFIRMED_WORDS = "Sent, delivery not yet confirmed"

/**
 * THE ONE COUNT OF A CAMPAIGN'S DELIVERY EVIDENCE (follow-up 3) — the e-mail campaign roll-up
 * (lib/outcomes/provider-event-fanout.ts rollUpEmailCampaignDelivery), the newsletter analytics (app/actions/ai-newsletter.ts
 * getNewsletterAnalytics) and the topic ROI brief (lib/content-intel/topic-intelligence.ts) all count through here, so
 * "delivered" means one thing everywhere: claims the PROVIDER confirmed (a delivered, open or click event). `handedOver` is every
 * claim opened for the campaign — what the mail provider accepted, confirmed or not.
 * Reads through the caller's client, pinned to the caller's tenant (from ITS session — never a parameter a user supplies).
 * Fail closed: no tenant, no campaign id, a refused read or an unreadable count is a refusal, never a zero.
 * BLIND SPOT: only a message SendGrid carried opens a claim, so a send through another provider is never confirmed here.
 */
export async function countCampaignDeliveryEvidence(
  db: { from: (table: string) => any },
  p: { brokerageId: string | null | undefined; campaignId: string | null | undefined },
): Promise<{ ok: true; confirmed: number; handedOver: number } | { ok: false; refusal: string }> {
  if (!p.brokerageId) return { ok: false, refusal: "no tenant — delivery confirmations are not read without one" }
  if (!p.campaignId) return { ok: false, refusal: "no campaign — delivery confirmations are not read without one" }
  const claims = () => db.from("outcome_reconciliations").select("id", { count: "exact", head: true })
    .eq("brokerage_id", p.brokerageId).eq("channel", "email").in("entity_type", [...CAMPAIGN_CLAIM_ENTITIES]).eq("entity_id", p.campaignId)
  const [confirmed, all] = await Promise.all([claims().eq("verdict", "confirmed"), claims()])
  for (const r of [confirmed, all]) if (r?.error) return { ok: false, refusal: `the delivery confirmations could not be read: ${r.error.message ?? "refused"}` }
  const counted = (r: { count?: number | null; data?: unknown }): number | null => (typeof r?.count === "number" ? r.count : Array.isArray(r?.data) ? r.data.length : null)
  const c = counted(confirmed), a = counted(all)
  if (c === null || a === null) return { ok: false, refusal: "the delivery confirmations returned no count" }
  return { ok: true, confirmed: c, handedOver: a }
}

export interface OutcomeClaim {
  channel: OutcomeChannel
  /** The provider's own id for the thing we sent — the correlation key. */
  providerRef: string | null
  /** What the OS recorded. */
  claimedStatus: string
  claimedAt: string
}

export interface ProviderTruth {
  /** The provider's status string, verbatim — never normalised before mapping. */
  status: string
  at: string
  detail?: Record<string, unknown> | null
}

export interface Reconciliation {
  channel: OutcomeChannel
  verdict: ReconciliationVerdict
  /** True when a manager must be told: we asserted something that did not happen. */
  needsManager: boolean
  /** One line a human can act on. */
  explanation: string
  providerStatus: string | null
  /** The declared truth source, or null when the lane cannot be proven. */
  truthSource: string | null
}

/**
 * PURE: reconcile what we CLAIMED against what the provider SAYS.
 *
 * No truth yet is `pending`, never `confirmed` — the whole point. An unrecognised
 * provider status is also `pending` rather than guessed either way: inventing a
 * verdict from a status we do not model would put a fabricated proof in the ledger,
 * which is worse than an honest "not yet".
 */
export function reconcile(
  claim: OutcomeClaim,
  truth: ProviderTruth | null,
): Reconciliation {
  const spec = TRUTH_SOURCES[claim.channel]
  const base = { channel: claim.channel, truthSource: spec.source }

  if (spec.source === null) {
    return {
      ...base,
      verdict: "unverifiable",
      needsManager: false,
      explanation: `The ${claim.channel} lane has no provider signal that could prove this — recorded as unverifiable rather than assumed.`,
      providerStatus: null,
    }
  }
  if (!truth) {
    return {
      ...base,
      verdict: "pending",
      needsManager: false,
      explanation: `Handed to the provider; ${spec.source} has not reported yet. Not confirmed.`,
      providerStatus: null,
    }
  }

  const status = truth.status.trim().toLowerCase()
  if (spec.confirms.some((s) => s.toLowerCase() === status)) {
    return {
      ...base,
      verdict: "confirmed",
      needsManager: false,
      explanation: `Proven by ${spec.source}: ${truth.status}.`,
      providerStatus: truth.status,
    }
  }
  if (spec.contradicts.some((s) => s.toLowerCase() === status)) {
    return {
      ...base,
      verdict: "contradicted",
      // THE loop trigger. We told the brokerage this happened; it did not.
      needsManager: true,
      explanation: `We recorded "${claim.claimedStatus}" but ${spec.source} reports ${truth.status} — the touch did not land.`,
      providerStatus: truth.status,
    }
  }
  if (spec.inFlight.some((s) => s.toLowerCase() === status)) {
    return {
      ...base,
      verdict: "pending",
      needsManager: false,
      explanation: `${spec.source} reports ${truth.status} — still in flight, not delivery.`,
      providerStatus: truth.status,
    }
  }
  // Unmodelled status: honestly pending. Never guessed.
  return {
    ...base,
    verdict: "pending",
    needsManager: false,
    explanation: `${spec.source} reported "${truth.status}", which this OS does not model yet — held as pending rather than guessed.`,
    providerStatus: truth.status,
  }
}

/**
 * PURE: is a claim OVERDUE — handed over long enough ago that silence is itself a
 * finding? A provider that never reports is indistinguishable from a lost message
 * unless somebody counts the clock.
 *
 * Windows are per-lane and reflect how the provider actually behaves: Twilio
 * callbacks land in minutes, SendGrid in minutes, a Lob piece takes days.
 */
export const OVERDUE_HOURS: Record<OutcomeChannel, number> = {
  email: 24,
  sms: 6,
  // No callback is ingested yet, so a drop can never clear on its own. Held at
  // the SMS window so it surfaces as overdue quickly rather than aging quietly.
  voice_drop: 6,
  // We deliver it ourselves; if it has not landed in an hour, something is wrong
  // on OUR side, and that is the fastest thing in this table to notice.
  in_app: 1,
  direct_mail: 24 * 14,
  social: 6,
}

export function isOverdue(
  channel: OutcomeChannel,
  claimedAt: string,
  now: Date = new Date(),
): boolean {
  const t = Date.parse(claimedAt)
  if (Number.isNaN(t)) return false // never call an unparseable timestamp overdue
  return now.getTime() - t > OVERDUE_HOURS[channel] * 3_600_000
}

/** PURE: the headline a broker reads. Counts, not adjectives. */
export interface ReconciliationSummary {
  total: number
  confirmed: number
  contradicted: number
  pending: number
  unverifiable: number
  /** confirmed / (confirmed + contradicted) — the PROVEN rate over what we know. */
  provenRatePct: number | null
}

export function summarizeReconciliations(
  items: ReadonlyArray<{ verdict: ReconciliationVerdict }>,
): ReconciliationSummary {
  const s: ReconciliationSummary = {
    total: items.length, confirmed: 0, contradicted: 0, pending: 0, unverifiable: 0,
    provenRatePct: null,
  }
  for (const i of items) s[i.verdict]++
  const decided = s.confirmed + s.contradicted
  // Deliberately excludes pending: a rate that counts unreported sends as
  // successes is the same optimism this module removes.
  s.provenRatePct = decided > 0 ? Math.round((s.confirmed / decided) * 1000) / 10 : null
  return s
}

// ─── SETTLING an agent_action_ledger row stuck at 'unknown' (wave 98, lane 98B) ────────────
// PURE half of lib/outcomes/reconciliation-ledger.ts settleUnknownActions — see its header.
// Match by provider_ref first (cannot be wrong); else by tenant + person + channel inside the
// action's window. confirmed / pending / unverifiable → executed (the provider took it);
// contradicted → failed; no claim after UNKNOWN_ABANDON_HOURS → failed / reconcile_no_evidence;
// younger and unmatched → null (stay unknown — the provider may still report).

/** Ledger channel → outcome_reconciliations.channel. Channels with no claim lane are absent. */
const LEDGER_TO_OUTCOME_CHANNEL: Readonly<Record<string, OutcomeChannel>> = Object.freeze({
  email: "email", sms: "sms", direct_mail: "direct_mail", social: "social", voice_drop: "voice_drop", portal: "in_app", push: "in_app",
})
export const UNKNOWN_MATCH_WINDOW_MIN = 15
export const UNKNOWN_ABANDON_HOURS = 72

export interface UnknownActionRow { id: string; channel: string | null; subject_type: string; subject_id: string | null; provider_ref: string | null; created_at: string; detail?: Record<string, unknown> | null; /** wave 157 (157C): the ledger action — a social publish is never abandoned to failed. */ action?: string | null }
export interface ClaimRow { id: string; channel: string; provider_ref: string | null; contact_id: string | null; lead_id: string | null; claimed_at: string; verdict: ReconciliationVerdict }
export interface UnknownSettlement { status: "executed" | "failed"; outcome: string; providerRef: string | null; error: string | null }

/** PURE. Decide one 'unknown' row against the claims read for its tenant. null = leave it unknown. */
/** @proofSeam exported so scripts/action-ledger-guard.ts asserts the settle rules (ref match, window match, contradiction, abandon, too-young) on the pure function directly. */
export function settleUnknownAction(row: UnknownActionRow, claims: readonly ClaimRow[], now: Date): UnknownSettlement | null {
  const ch = row.channel ? LEDGER_TO_OUTCOME_CHANNEL[row.channel] : undefined
  const startedAt = Date.parse(row.created_at)
  let match: ClaimRow | undefined
  if (row.provider_ref) match = claims.find((c) => c.provider_ref === row.provider_ref && (!ch || c.channel === ch))
  if (!match && ch && row.subject_id && (row.subject_type === "contact" || row.subject_type === "lead")) {
    const until = startedAt + UNKNOWN_MATCH_WINDOW_MIN * 60_000
    match = claims.find((c) => {
      const t = Date.parse(c.claimed_at)
      const person = row.subject_type === "contact" ? c.contact_id === row.subject_id : c.lead_id === row.subject_id
      return c.channel === ch && person && Number.isFinite(t) && t >= startedAt && t <= until
    })
  }
  if (match) {
    return match.verdict === "contradicted"
      ? { status: "failed", outcome: "reconciled_contradicted", providerRef: match.provider_ref, error: "the provider reported it did not land" }
      : { status: "executed", outcome: `reconciled_${match.verdict}`, providerRef: match.provider_ref, error: null }
  }
  // WAVE 153 (lane 153S): a persisted SEND intent is send recovery's (recoverOutcomeUnknownSends) — it is reconciled, re-sent
  // or held as a visible exception there, and never abandoned to 'failed' here (owner B10: outcome unknown is neither failed
  // nor delivered, and "a later cycle may act again" is exactly the silent second solicitation the ruling forbids).
  if (isSendRecoveryHeld(row.detail)) return null
  // WAVE 157 (lane 157C round 2, owner D17 ruling 4): a SOCIAL PUBLISH whose outcome is unknown is never relabelled 'failed' after
  // the abandon window — that let a person's later reschedule post it a second time. It stays 'unknown' ("check the destination")
  // until lib/social/coordinated-posting.ts reconciles it against the provider (the publish cron, or the retry door).
  if (row.action === "marketing.social.publish") return null
  // WAVE 159 round Z (lane ZB, Z19): a provider SIDE EFFECT whose outcome is unknown (a dial, a payout, a signature request, an
  // order, a filing, a render) — or any row send recovery already made a person's exception — is never relabelled 'failed'
  // either: its retry reuses the same idempotency key, and the ledger re-claims a 'failed' key, so the label WAS the second
  // act. It stays 'unknown' until provider evidence settles it; past the window settleUnknownActions hands it to a person once.
  if (isUnknownOutcomeHeld(row)) return null
  if (Number.isFinite(startedAt) && now.getTime() - startedAt >= UNKNOWN_ABANDON_HOURS * 3_600_000) {
    return { status: "failed", outcome: "reconcile_no_evidence", providerRef: row.provider_ref, error: `no provider record within ${UNKNOWN_ABANDON_HOURS}h proves this left — settled failed; a later cycle may act again` }
  }
  return null
}

// ─── SEND RECOVERY — the PURE half (wave 153, lane 153S — owner ruling B10) ──────────────────────────────────────────────────
// "crash mid-send is marked 'outcome unknown' and need to be re-sent automatically" — and never a blind duplicate. The LIVE
// half is lib/outcomes/reconciliation-ledger.ts recoverOutcomeUnknownSends (mounted on the reaper net beside the unknown
// settler; no new cron, no new table — agent_action_ledger + outcome_reconciliations are the survivors).
//
// THE LADDER, per row at 'unknown' that carries a persisted send intent (lib/providers/dispatch.ts intentLedgerContext):
//   (a) reconcile — the provider's own evidence first (outcome_reconciliations by ref / window; a status query where the
//       provider documents one);
//   (b) the provider confirms accepted → record it, NEVER resend;
//   (c) the provider PROVES it never accepted → retry automatically with the SAME key, after a fresh relevance check
//       (reply / cancelled campaign / inactive bundle) and a fresh pass through every dispatch gate;
//   (d) the provider documents idempotent creation on that key (inside its window) → retry with the same key;
//   (e) neither provable → no second solicitation: a VISIBLE exception (Exception Center, self_heal_events escalated) and
//       the row stays 'unknown' — never failed, never delivered.

/** How long a claim may sit 'proposed' before its process is presumed dead. Above every serverless max duration in use
 *  (route budgets are minutes, not a quarter hour), so a slow-but-alive send is never re-claimed under it. */
export const SEND_LEASE_TTL_MINUTES = 15
/** Recovery passes per intent before an unprovable / unreachable outcome becomes an exception. */
export const MAX_RECOVERY_ATTEMPTS = 6
/** Bounded backoff between recovery passes: 15 min · 2^n, capped at 6 h. */
export function recoveryBackoffMs(attempt: number): number {
  return Math.min(6 * 3_600_000, SEND_LEASE_TTL_MINUTES * 60_000 * 2 ** Math.max(0, attempt))
}

export interface ProviderRecoveryCapability {
  /** (a) the provider's documented way to ask "did you take it?". */
  reconcile: "status_query" | "webhook_only" | "none"
  /** (c) a successful status query that finds nothing PROVES non-acceptance (only meaningful with status_query wired). */
  provesNonAcceptance: boolean
  /** (d) documented idempotent creation on a caller key, and its window. */
  idempotentCreate: { header: string; windowHours: number } | null
  /** The query is implemented here (false = documented by the provider, not wired yet → treated as no query). */
  wired: boolean
  doc: string
  note: string
}

/** Per provider — every capability cites the provider's own documentation; nothing is assumed. */
export const SEND_RECOVERY_CAPABILITIES: Readonly<Record<string, ProviderRecoveryCapability>> = Object.freeze({
  twilio_sms: {
    reconcile: "status_query", provesNonAcceptance: true, idempotentCreate: null, wired: true,
    doc: "https://www.twilio.com/docs/messaging/api/message-resource#read-multiple-message-resources",
    note: "Message list filtered by To + DateSent is the account's message log; Message create documents no idempotency key (I-Twilio-Idempotency-Token is on Twilio's OWN webhooks to us)",
  },
  telnyx_sms: {
    reconcile: "none", provesNonAcceptance: false, idempotentCreate: null, wired: false,
    doc: "https://developers.telnyx.com/api/messaging/send-message",
    note: "retrieve-by-id only for an id we hold; no recipient search on the Messaging API and no idempotency key on send",
  },
  bandwidth_sms: {
    reconcile: "status_query", provesNonAcceptance: false, idempotentCreate: null, wired: false,
    doc: "https://dev.bandwidth.com/apis/messaging/#tag/Messages/operation/listMessages",
    note: "List Messages (destinationTn, fromDateTime) is documented but not wired here",
  },
  sendgrid_email: {
    reconcile: "webhook_only", provesNonAcceptance: false, idempotentCreate: null, wired: true,
    doc: "https://www.twilio.com/docs/sendgrid/for-developers/tracking-events/event",
    note: "v3 mail/send documents no idempotency key and the Email Activity API is a paid add-on; the Event Webhook proves acceptance, nothing proves non-acceptance",
  },
  personal_email: {
    reconcile: "status_query", provesNonAcceptance: false, idempotentCreate: null, wired: false,
    doc: "https://developers.google.com/gmail/api/reference/rest/v1/users.messages/list",
    note: "Gmail users.messages.list / Graph sentItems are documented but not wired; an email intent can leave by the agent's mailbox OR SendGrid, so a dead claim does not say which carrier to ask",
  },
  lob_direct_mail: {
    reconcile: "status_query", provesNonAcceptance: true, idempotentCreate: { header: "Idempotency-Key", windowHours: 24 }, wired: true,
    doc: "https://docs.lob.com/#tag/Idempotent-Requests",
    note: "Idempotency-Key on create (24h window); list endpoints filter by metadata (https://docs.lob.com/#tag/Letters/operation/letters_list)",
  },
  web_push: {
    reconcile: "none", provesNonAcceptance: false, idempotentCreate: null, wired: false,
    doc: "https://www.rfc-editor.org/rfc/rfc8030#section-5.4",
    note: "RFC 8030 Topic replaces only an UNDELIVERED message; no receipt lookup on the push services used",
  },
  social: { reconcile: "none", provesNonAcceptance: false, idempotentCreate: null, wired: false, doc: "https://developers.facebook.com/docs/graph-api/reference/page/feed/", note: "platform publish APIs document no idempotency key" },
  voice: { reconcile: "status_query", provesNonAcceptance: false, idempotentCreate: null, wired: false, doc: "https://www.twilio.com/docs/voice/api/call-resource#read-multiple-call-resources", note: "Call list (To, StartTime) is documented but not wired; a call is never re-placed automatically" },
  voice_drop: { reconcile: "none", provesNonAcceptance: false, idempotentCreate: null, wired: false, doc: "lib/voicedrop/orchestrate-voicedrop-send.ts", note: "no status query or idempotency key wired for the voicedrop carrier" },
  unknown: { reconcile: "none", provesNonAcceptance: false, idempotentCreate: null, wired: false, doc: "-", note: "a channel or carrier with no recovery capability on record" },
})

/** The capability for a ledger row: its channel + the carrier recovery resolved for it (SMS by the actor's resolver). */
export function recoveryCapabilityKey(channel: string | null, carrier: string | null): string {
  if (channel === "sms") return carrier && SEND_RECOVERY_CAPABILITIES[`${carrier}_sms`] ? `${carrier}_sms` : "unknown"
  if (channel === "email") return carrier === "sendgrid" ? "sendgrid_email" : "personal_email"
  if (channel === "direct_mail") return "lob_direct_mail"
  if (channel === "push") return "web_push"
  if (channel === "social") return "social"
  if (channel === "voice" || channel === "phone") return "voice"
  if (channel === "voice_drop" || channel === "voicedrop") return "voice_drop"
  return "unknown"
}

export type RecoveryProbe =
  | { kind: "accepted"; providerRef: string | null }
  | { kind: "not_accepted" }
  | { kind: "indeterminate"; why: string }
  | { kind: "unavailable"; why: string }

export type SendRecoveryDecision =
  | { action: "settle_accepted"; providerRef: string | null }
  | { action: "retry"; basis: "never_accepted" | "idempotent_create" }
  | { action: "cancel"; why: string }
  | { action: "backoff"; why: string }
  | { action: "exception"; why: string }

// ─── Z19 — THE SIDE-EFFECT DOORS (wave 159 round Z, lane ZB) ─────────────────────────────────────────────────────────────────
// Every ledger action that sends, posts, pays, signs, files, orders or renders through a provider. Each door's own claim already
// refuses to act on an 'unknown' receipt (withActionLedger → kind "unknown", or the door's own provider lookup); what made a
// second act possible was the 72h abandon rule turning that 'unknown' into 'failed', which the ledger then re-claims under the
// SAME key. A door listed here keeps 'unknown' until provider evidence (a reconciled_* match) settles it; past the abandon
// window it is escalated ONCE to a person (settleUnknownActions — the Exception Center reads self_heal_events). A new provider
// side effect joins this list, or its unknown outcome is abandoned like a plain write.
export const UNKNOWN_OUTCOME_SIDE_EFFECT_ACTIONS: Readonly<Record<string, { act: "send" | "post" | "pay" | "sign" | "file" | "order" | "render"; reconciledBy: string }>> = Object.freeze({
  "comms.voice.call": { act: "send", reconciledBy: "send recovery makes it a person's exception, and the dialer refuses to repeat an unknown call" },
  "marketing.social.publish": { act: "post", reconciledBy: "the social reconciler checks the destination network" },
  "vendor.payout.transfer": { act: "pay", reconciledBy: "the payout is re-sent only under its own Stripe idempotency key, after its reconcile" },
  "transaction.buyer_agreement.dispatch_for_signature": { act: "sign", reconciledBy: "a person (the e-sign provider console)" },
  "transaction.title_order.create": { act: "file", reconciledBy: "a person (the title vendor)" },
  "reputation.closing_gift.provider_order": { act: "order", reconciledBy: "the gift provider's idempotency key; a person confirms" },
  "listing.prelisting_box_kit.ship": { act: "order", reconciledBy: "the box-kit order's own outcome-unknown read; a person confirms" },
  "video.did.render": { act: "render", reconciledBy: "the D-ID job id on the receipt; a person confirms" },
})

/** PURE. Must the 72h abandon rule leave this unknown row alone? A send intent (send recovery owns it), a row send recovery
 *  already made a visible exception (a person owns it), or a provider side effect from UNKNOWN_OUTCOME_SIDE_EFFECT_ACTIONS.
 *  Module-private: settleUnknownAction is its one caller (scripts/wave159-zb-guard.ts drives it through settleUnknownActions). */
function isUnknownOutcomeHeld(row: { action?: string | null; detail?: Record<string, unknown> | null }): boolean {
  if (isSendRecoveryHeld(row.detail)) return true
  const rec = row.detail?.["send_recovery"] as { exception?: unknown } | undefined
  if (rec && rec.exception) return true
  return !!row.action && Object.prototype.hasOwnProperty.call(UNKNOWN_OUTCOME_SIDE_EFFECT_ACTIONS, row.action)
}

/** PURE. The ONE escalation a held side effect earns: past the abandon window, not owned by another recoverer (send recovery's
 *  intent or exception, the social reconciler), and not escalated before. Returns the plain-English reason, or null. */
export function unknownOutcomeEscalation(row: UnknownActionRow, now: Date): string | null {
  if (!row.action || !Object.prototype.hasOwnProperty.call(UNKNOWN_OUTCOME_SIDE_EFFECT_ACTIONS, row.action)) return null
  if (row.action === "marketing.social.publish" || isSendRecoveryHeld(row.detail) || row.detail?.["send_recovery"]) return null
  if ((row.detail?.["unknown_hold"] as { escalated_at?: unknown } | undefined)?.escalated_at) return null
  const startedAt = Date.parse(row.created_at)
  if (!Number.isFinite(startedAt) || now.getTime() - startedAt < UNKNOWN_ABANDON_HOURS * 3_600_000) return null
  const door = UNKNOWN_OUTCOME_SIDE_EFFECT_ACTIONS[row.action]
  return `outcome unknown for ${UNKNOWN_ABANDON_HOURS}h: no provider record proves this ${door.act} happened or did not — it is NOT retried automatically; a person checks (${door.reconciledBy}) and then repeats or closes it`
}

/** Is this ledger detail a send intent recovery owns (so the 72h abandon rule must leave it alone)? */
export function isSendRecoveryHeld(detail: Record<string, unknown> | null | undefined): boolean {
  const intent = detail?.["send_intent"] as { v?: number } | undefined
  return !!intent && typeof intent.v === "number"
}

/**
 * PURE. One row's recovery decision. The order IS the safety argument:
 *   provider says accepted → record (never resend, even if the person replied since);
 *   relevance says stop (replied / campaign cancelled / bundle off) → cancel, nothing sent;
 *   provider proves never-accepted (a wired query that can) → retry, same key;
 *   provider documents idempotent creation and we are inside its window → retry, same key (the provider dedupes);
 *   provider unreachable / rate-limited → bounded backoff, then exception;
 *   otherwise → exception (no second solicitation).
 * A retry also needs the replay envelope; without one the intent can be reconciled but never re-sent.
 * @proofSeam exported so scripts/send-recovery-guard.ts asserts the ladder on the pure function directly.
 */
export function decideSendRecovery(input: {
  capability: ProviderRecoveryCapability
  probe: RecoveryProbe
  relevance: { cancel: string | null; unreadable: string | null }
  attempts: number
  ageHours: number
  hasReplay: boolean
}): SendRecoveryDecision {
  const { capability: cap, probe } = input
  if (probe.kind === "accepted") return { action: "settle_accepted", providerRef: probe.providerRef }
  if (input.relevance.cancel) return { action: "cancel", why: input.relevance.cancel }
  const exhausted = input.attempts >= MAX_RECOVERY_ATTEMPTS
  if (input.relevance.unreadable) {
    return exhausted ? { action: "exception", why: `relevance could not be checked (${input.relevance.unreadable}); not re-sent` } : { action: "backoff", why: `relevance unreadable: ${input.relevance.unreadable}` }
  }
  if (probe.kind === "unavailable") {
    return exhausted ? { action: "exception", why: `the provider could not be asked after ${input.attempts} passes (${probe.why}); not re-sent` } : { action: "backoff", why: probe.why }
  }
  const proven = probe.kind === "not_accepted" && cap.wired && cap.reconcile === "status_query" && cap.provesNonAcceptance
  if (proven && input.hasReplay) return { action: "retry", basis: "never_accepted" }
  const idem = cap.idempotentCreate
  if (idem && input.ageHours < idem.windowHours && input.hasReplay) return { action: "retry", basis: "idempotent_create" }
  if (proven) return { action: "exception", why: "the provider proves it never accepted, but the intent carries no replay envelope; a person must resend it" }
  const why = probe.kind === "indeterminate" ? probe.why
    : idem && input.ageHours >= idem.windowHours ? `past the provider's ${idem.windowHours}h idempotency window with no proof it never accepted`
    : `${cap.reconcile === "none" || !cap.wired ? "no wired provider query can prove" : "the provider's evidence cannot prove"} whether it took this send (${cap.note})`
  return { action: "exception", why: `outcome unknown: ${why}; not re-sent (no silent second solicitation)` }
}
