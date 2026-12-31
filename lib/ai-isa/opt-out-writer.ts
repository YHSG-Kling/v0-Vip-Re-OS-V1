/**
 * lib/ai-isa/opt-out-writer.ts — THE ONE TCPA/DNC SUPPRESSION WRITER (wave 146, lane 146Z).
 *
 * NOT a "use server" module, on purpose. Before wave 146 the whole writer lived in
 * app/actions/ai-isa/process-opt-out.ts, a "use server" file — i.e. a PUBLIC HTTP
 * endpoint — and its webhook branch trusted the CALLER's `source` label: posting the
 * action with `source: "inbound_sms"` skipped the session entirely, so anyone holding
 * a contact or lead id could write a suppression (lane 146B Outside-lane 6, release
 * critical under ruling 20 priority 1). The split:
 *
 *   · processOptOutFromVerifiedInbound — the sessionless door. Importable only by
 *     server code; called ONLY by the signature-verified inbound doors
 *     (app/api/providers/inbound, the Twilio voice turn route, the voice relay plan,
 *     lib/communications/inbound-record.ts's processInboundCommunication). It is not
 *     reachable over HTTP because this file carries no "use server" directive.
 *   · app/actions/ai-isa/process-opt-out.ts processOptOut — the session door
 *     (agent / admin / portal / voice); it REFUSES every webhook provenance label.
 *   · writeOptOut — the shared write both doors run once the tenant is known.
 *
 * In both doors the effective brokerage is the ENTITY ROW's — never a caller param —
 * and a caller-supplied brokerageId that disagrees with the row is refused (the
 * pre-146 comment promised that re-check; the code never made it).
 */
import { createServiceClient } from "@/lib/supabase/service"
import { recordSelfHeal } from "@/lib/kernel/self-heal-ledger"
import { sentinelWrite, recordBestEffortLoss } from "@/lib/kernel/write-sentinel"
import { KernelEvent } from "@/lib/kernel/events"
// From its own module, not the lib/kernel barrel (the barrel would drag every kernel module into each importer's graph).
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import { namedChannels, namesEverything, stopRequestChannels, type OptOutChannel } from "@/lib/ai-isa/opt-out-utils"

/**
 * Inbound provenance — the doors that verified a provider signature before calling.
 * `inbound_social` (wave 146): a social DM / message STOP, which the C1 record used to
 * write as `inbound_sms` provenance for want of a value. `opt_out_source` has no CHECK.
 */
type VerifiedInboundOptOutSource = "inbound_sms" | "inbound_email" | "inbound_call" | "inbound_social"
/** Session provenance — a signed-in person recorded it. */
export type SessionOptOutSource = "portal" | "agent" | "admin" | "voice"
type OptOutSource = VerifiedInboundOptOutSource | SessionOptOutSource

export const VERIFIED_INBOUND_OPT_OUT_SOURCES: ReadonlySet<string> = new Set<VerifiedInboundOptOutSource>([
  "inbound_sms", "inbound_email", "inbound_call", "inbound_social",
])

interface OptOutWriteParams {
  entityType: "contact" | "lead"
  entityId: string
  /** "telephone" (wave 160 LP1) = automated calls AND texts, what a stop request means; e-mail and mail are untouched. */
  channel: OptOutChannel | "telephone"
  source: OptOutSource
  rawMessage?: string
  /** The request was unclear (detectOptOutIntent `ambiguous`): once the stop is saved, a person is asked to confirm it. */
  needsConfirmation?: boolean
  /** A message on a texting channel that arrives under another provenance (WhatsApp is `inbound_social`). */
  texting?: boolean
  /** The provider's message id (accepted from the doors; the writer is idempotent per person, brokerage and channel). */
  messageRef?: string | null
}

export interface OptOutResult {
  success: boolean
  channelsSuppressed: string[]
  globalDNC: boolean
  error?: string
  /**
   * Wave 148 (C16): the suppression-LIST rows (contact_suppression_list, keyed by contact AND by the person's email / phone)
   * landed for every suppressed channel. False = the flags above landed (every contact-keyed send already refuses) but an
   * address-keyed send (a number-only text, a mailing to the bare address) may not see it — said, never hidden.
   */
  listSynced?: boolean
  /** Wave 150 (150U): on a GLOBAL opt-out, how many active / paused sequence enrollments were ended as 'unsubscribed';
   *  null when not a global opt-out or when the update was refused (said in the log). */
  enrollmentsEnded?: number | null
}

type Svc = ReturnType<typeof createServiceClient>

const refused = (error: string): OptOutResult => ({ success: false, channelsSuppressed: [], globalDNC: false, error })

/** The tenant of the entity row, read on the service client; the read error is READ, never swallowed. */
export async function optOutEntityBrokerage(
  supabase: Svc,
  entityType: "contact" | "lead",
  entityId: string,
): Promise<{ brokerageId: string | null; error: string | null }> {
  const table = entityType === "contact" ? "contacts" : "leads"
  const { data, error } = await supabase.from(table).select("brokerage_id").eq("id", entityId).maybeSingle()
  if (error) return { brokerageId: null, error: error.message }
  return { brokerageId: (data as { brokerage_id?: string | null } | null)?.brokerage_id ?? null, error: null }
}

/**
 * The SESSIONLESS door — for the signature-verified inbound routes only. Never a
 * "use server" export. The tenant is the entity row's; a caller brokerageId that
 * disagrees with it is refused (fail closed — a forged id cannot redirect the write).
 */
export async function processOptOutFromVerifiedInbound(
  params: OptOutWriteParams & { source: VerifiedInboundOptOutSource; brokerageId?: string | null },
  deps: OptOutWriteDeps = {},
): Promise<OptOutResult> {
  if (!VERIFIED_INBOUND_OPT_OUT_SOURCES.has(params.source)) return refused("not an inbound provenance")
  const supabase = deps.client ?? createServiceClient()
  const entity = await optOutEntityBrokerage(supabase, params.entityType, params.entityId)
  if (entity.error) return refused(`entity read refused: ${entity.error}`)
  if (!entity.brokerageId) return refused("Entity not found")
  if (params.brokerageId && params.brokerageId !== entity.brokerageId) return refused("Forbidden")
  return writeOptOut(supabase, entity.brokerageId, params, deps)
}

/**
 * A STOP from a person who may be a LEAD with a converted CONTACT: written on the entity AND, for a lead, on its linked
 * contact, both through writeOptOut (channel 'all'). `error` is set when ANY write was refused — the caller must not report
 * the stop as honoured (wave 160 F1a). That includes the suppression-list row (`listSynced: false`): the flags landed, so
 * every contact-keyed send already refuses, but a send keyed by the bare number or address reads only the list and would
 * still reach this person.
 */
export async function recordStopEverywhere(
  supabase: Svc,
  brokerageId: string,
  params: Omit<OptOutWriteParams, "channel">,
  deps: OptOutWriteDeps = {},
): Promise<{ error?: string }> {
  const errors: string[] = []
  const first = await writeOptOut(supabase, brokerageId, { ...params, channel: "all" }, deps)
  if (!first.success) errors.push(`${params.entityType}: ${first.error ?? "refused"}`)
  else if (first.listSynced === false) errors.push(`${params.entityType}: the suppression-list row was not written — a send to the bare number or address would still go out`)
  if (params.entityType === "lead") {
    const { data: link, error } = await supabase.from("leads").select("contact_id").eq("id", params.entityId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) errors.push(`linked contact read: ${error.message}`)
    const contactId = (link as { contact_id?: string | null } | null)?.contact_id
    if (contactId) {
      const second = await writeOptOut(supabase, brokerageId, { ...params, entityType: "contact", entityId: contactId, channel: "all" }, deps)
      if (!second.success) errors.push(`contact: ${second.error ?? "refused"}`)
      else if (second.listSynced === false) errors.push("contact: the suppression-list row was not written — a send to the bare number or address would still go out")
    }
  }
  return errors.length ? { error: errors.join(" | ") } : {}
}


/** One open Exception Center item per person (`subject`), for a person to confirm a stop request. Never throws.
 *  "unclear": calls and texts ARE stopped and the words need reading. "not_written": nothing was saved (the platform line, or
 *  a number no tenant owns) and a person records it. */
export async function raiseStopToConfirm(svc: Svc, p: { brokerageId: string | null; subject: string; words: string; why: "unclear" | "not_written" }): Promise<boolean> {
  try {
    const { data: open, error } = await svc.from("self_heal_events").select("id").eq("subject", p.subject).eq("action", "stop_request_confirm").eq("outcome", "escalated").limit(1)
    if (!error && open?.length) return true
    const reason = p.why === "unclear"
      ? "Automated calls and texts were stopped on an unclear request. A person confirms what was meant."
      : "A person asked to stop and nothing was saved. A person records it."
    await recordSelfHeal(svc, { brokerageId: p.brokerageId, domain: "data_flow", subject: p.subject, action: "stop_request_confirm", outcome: "escalated", detail: { flow: "stop_request_confirm", reason: `${reason} Their words: "${p.words.slice(0, 200)}"` } })
    return true
  } catch (e) {
    console.error(`[opt-out] the stop request for ${p.subject} was not filed for confirmation: ${e instanceof Error ? e.message : String(e)}`)
    return false
  }
}

/** Spoken after a REFUSED stop write, whether the call then ends or goes to a person (wave 160 LP1, integrator ruling: never
 *  claim or promise a removal that was not saved). raiseSpokenOptOutNotRecorded files the exception a person acts on.
 *  TOMBSTONE: OPT_OUT_HANGUP_LINE ("we won't call you again") — this line is its survivor. */
export const OPT_OUT_NOT_RECORDED_LINE = "I've noted your request and a team member will confirm it."

/** An e-mail request that could not be written on this call: handed to a person, the call stays open, phone untouched. */
export const OPT_OUT_EMAIL_HANDOFF_LINE = "I'll pass that to the team so they can remove your email."

/** Every spoken stop is claimed on the action ledger (law 5). A ledger that cannot claim never blocks a protective write. */
async function ledgeredStop(
  supabase: Svc, brokerageId: string, subject: { type: string; id?: string | null; ref?: string | null }, detail: Record<string, unknown>,
  write: () => Promise<{ success: boolean; error?: string; listSynced?: boolean }>,
  said: { detail: string; system: string } = { detail: "a person on a call asked to stop", system: "voice_opt_out" },
): Promise<{ success: boolean; error?: string; listSynced?: boolean }> {
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger(
    {
      brokerageId, action: "comms.opt_out.record", actor: { type: "system" }, subject: subject as never, reasonCode: "COMPLIANCE_NOTICE",
      reasonDetail: said.detail, riskClass: "LOW_RISK_WRITE", systemSource: said.system, detail,
    },
    write,
    {
      settle: (r) => r.success ? { status: "executed", outcome: "recorded" } : { status: "failed", outcome: "refused", error: r.error },
      // A protective write runs even when the ledger refuses the claim; the refusal is said, never swallowed.
      replay: (claim) => {
        if (claim.kind === "refused") console.error(`[opt-out] the stop is written without its ledger row: ${claim.error}`)
        return write()
      },
    },
    { client: supabase as never },
  )
}

/**
 * THE STOP OF A NUMBER NOBODY IS ATTACHED TO (wave 160 LP1): there is no record to flag, so the number itself goes on the
 * tenant's suppression list (checkSuppression reads the list by number). A spoken stop covers calls and texts; a texted STOP
 * (app/api/providers/inbound/route.ts numberKeyedStop, merged here at wave 160 integration) passes the channels it named and
 * the surface it came in on.
 */
export async function recordNumberStop(supabase: Svc, p: { brokerageId: string; phone: string; rawMessage: string; channels?: ReadonlyArray<"phone" | "sms">; texted?: "sms" | "whatsapp" | "rcs" }): Promise<{ success: boolean; error?: string }> {
  const reason = !p.texted ? `Opt-out via inbound_call: "${p.rawMessage.slice(0, 120)}"` : p.texted === "sms" ? "Replied STOP" : `Replied STOP (${p.texted})`
  return ledgeredStop(supabase, p.brokerageId, { type: "phone", ref: p.phone }, { scope: "telephone", surface: p.texted ?? "call" }, async () => {
    const { addSuppression } = await import("@/lib/kernel/compliance/check-suppression")
    for (const channel of p.channels ?? (["phone", "sms"] as const)) {
      const listed = await addSuppression({
        brokerageId: p.brokerageId, contactId: null, email: null, phone: p.phone, channel,
        reason, source: p.texted ? `${p.texted}_stop` : "inbound_call",
      }, { client: supabase, writeContactFlags: false, idempotent: !!p.texted })
      if (!listed.suppressed) return { success: false, error: listed.errors.join(" | ") || "the suppression list row was not written" }
    }
    return { success: true }
  }, p.texted ? { detail: "a person replied STOP by text", system: "text_opt_out" } : undefined)
}

export type SpokenStopChannel = "telephone" | "all" | "email"
export interface SpokenStopInput {
  channel: SpokenStopChannel
  brokerageId: string
  contactId: string | null
  leadId: string | null
  /** The OTHER party's number on this leg. */
  callerPhone: string | null
  callId: string | null
  agentUserId?: string | null
  words: string
  /** The detector could not read the request for certain: stopped, and filed for a person to confirm. */
  confirm?: boolean
}
export interface SpokenStopResult {
  outcome: "recorded" | "refused" | "email_handoff"
  /** What the caller is told. Only "recorded" may name a removal. */
  say: string
}

/**
 * THE ONE SPOKEN STOP (wave 160 LP1) — both voice transports (the Gather turn route and the relay plan) call this, for the
 * detector, the key press and the model's own signal alike. The result of every write is READ; nothing is claimed that was
 * not saved. An e-mail request never touches the phone or text rails.
 */
export async function honorSpokenStop(svc: Svc, p: SpokenStopInput): Promise<SpokenStopResult> {
  const targets = [
    ...(p.contactId ? [{ entityType: "contact" as const, entityId: p.contactId }] : []),
    ...(p.leadId ? [{ entityType: "lead" as const, entityId: p.leadId }] : []),
  ]
  // A caller with no record is stopped by number — never for an e-mail ask (F1: the number stop is channel-gated).
  const byNumber = targets.length === 0 && p.channel !== "email" && !!p.callerPhone
  let refusal: string | null = targets.length || byNumber ? null : "no record or number to write the stop on"
  let entity: { entityType: "contact" | "lead" | "number"; entityId: string } = targets[0] ?? { entityType: "number", entityId: p.callerPhone ?? "unknown" }
  const rawMessage = p.words.slice(0, 300)
  for (const target of targets) {
    try {
      const result = await ledgeredStop(svc, p.brokerageId, { type: target.entityType, id: target.entityId }, { scope: p.channel }, () =>
        processOptOutFromVerifiedInbound({ ...target, channel: p.channel, source: "inbound_call", rawMessage, brokerageId: p.brokerageId }, { client: svc }))
      if (!result.success) refusal = result.error ?? "refused"
      if (result.success && result.listSynced === false) refusal = "the suppression list row was not written"
      if (!result.success || result.listSynced === false) entity = target
    } catch (e) { refusal = e instanceof Error ? e.message : String(e); entity = target }
  }
  if (byNumber) {
    try {
      const stored = await recordNumberStop(svc, { brokerageId: p.brokerageId, phone: p.callerPhone!, rawMessage })
      if (!stored.success) refusal = stored.error ?? "refused"
    } catch (e) { refusal = e instanceof Error ? e.message : String(e) }
  }
  if (refusal) {
    await raiseSpokenOptOutNotRecorded(svc, { ...entity, brokerageId: p.brokerageId, callId: p.callId, agentUserId: p.agentUserId ?? null, error: refusal, emailRequest: p.channel === "email" })
    return p.channel === "email" ? { outcome: "email_handoff", say: OPT_OUT_EMAIL_HANDOFF_LINE } : { outcome: "refused", say: OPT_OUT_NOT_RECORDED_LINE }
  }
  if (p.confirm) await raiseStopToConfirm(svc, { brokerageId: p.brokerageId, subject: `${entity.entityType}:${entity.entityId}`, words: p.words, why: "unclear" })
  // A caller with no record: only the number is on file, plus an address they spoke — and only that is claimed.
  let emailSaved = false
  const spokenEmail = byNumber && p.channel === "all" ? /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.exec(rawMessage)?.[0] : undefined
  if (spokenEmail) {
    const { addSuppression } = await import("@/lib/kernel/compliance/check-suppression")
    const listed = await addSuppression({ brokerageId: p.brokerageId, contactId: null, email: spokenEmail.replace(/\.$/, ""), phone: null, channel: "email", reason: `Opt-out via inbound_call: "${rawMessage.slice(0, 120)}"`, source: "inbound_call" }, { client: svc, writeContactFlags: false })
    emailSaved = listed.suppressed
    if (!emailSaved) await raiseSpokenOptOutNotRecorded(svc, { ...entity, brokerageId: p.brokerageId, callId: p.callId, agentUserId: p.agentUserId ?? null, error: listed.errors.join(" | ") || "the e-mail row was not written", emailRequest: true })
  }
  return { outcome: "recorded", say: await spokenStopAck(svc, { channel: p.channel, brokerageId: p.brokerageId, contactId: p.contactId, byNumber: byNumber ? { emailSaved } : null }) }
}

/** What the caller hears AFTER the stop is written — never before. A person with an open transaction is told the truth: their
 *  agent may still call by hand about it (the hand-dial exception in lib/voice/outbound-call-gates.ts). */
export async function spokenStopAck(svc: Svc, p: { channel: SpokenStopChannel; brokerageId: string; contactId: string | null; byNumber?: { emailSaved: boolean } | null }): Promise<string> {
  if (p.channel === "email") return "Understood — I've recorded that, and we won't e-mail you again. Is there anything else I can help with?"
  if (p.byNumber && p.channel === "all") return p.byNumber.emailSaved
    ? "Understood — I've recorded that, and we won't call, text or e-mail you. Goodbye."
    : "Understood — I've recorded that, and we won't call or text you. Goodbye."
  if (p.channel === "all") return "Understood — I've recorded that, and we won't contact you again. Sorry to have bothered you. Goodbye."
  let openDeal: boolean | null = false
  if (p.contactId) {
    const { openDealFor } = await import("@/lib/kernel/compliance/active-representation")
    const deal = await openDealFor(svc as never, { brokerageId: p.brokerageId, contactId: p.contactId })
    openDeal = deal.ok ? !!deal.deal : null
  }
  if (openDeal === null) return "Understood — I've recorded that. You won't get automated calls or texts from us again. Goodbye."
  return openDeal
    ? "Understood — I've recorded that. You won't get automated calls or texts from us again. Your agent may still call you about your open transaction. Goodbye."
    : "Understood — I've recorded that, and we won't call or text you again. Sorry to have bothered you. Goodbye."
}

/**
 * A stop whose write was REFUSED — spoken on a call, or WRITTEN in a message (the inbound router): raised to the Exception
 * Center once and the humans are told. It is never closed or counted as honoured (wave 160 F1b).
 */
export async function raiseSpokenOptOutNotRecorded(
  supabase: Svc,
  p: { brokerageId: string; entityType: "contact" | "lead" | "number"; entityId: string; callId: string | null; agentUserId?: string | null; error: string
    /** An e-mail request this call could not write: a person removes the address; calls and texts are untouched. */
    emailRequest?: boolean
    /** A written message rather than a call: its words, and the people who own consent (they get the bell). */
    message?: { words: string; channel: string; reviewerIds: readonly string[] } },
): Promise<void> {
  console.error(`[opt-out] NOT recorded for ${p.entityType} ${p.entityId} ${p.message ? "from a message" : `on call ${p.callId}`}: ${p.error}`)
  await recordBestEffortLoss(supabase, { table: p.entityType === "contact" ? "contacts" : p.entityType === "lead" ? "leads" : "contact_suppression_list", flow: p.message ? "inbound_opt_out_refused" : "voice_spoken_opt_out_refused", brokerageId: p.brokerageId, reason: "NOT tolerable: a person asked to stop and it was not written — a person must record it" }, p.error)
  for (const userId of p.message?.reviewerIds ?? []) {
    await sentinelWrite(supabase, supabase.from("notifications").insert({
      user_id: userId, brokerage_id: p.brokerageId, type: "opt_out_review_required", title: "An opt-out was NOT recorded",
      body: `A ${p.message!.channel} opt-out could not be written: "${p.message!.words.slice(0, 160)}". Record it by hand before anyone contacts this person.`,
      entity_type: p.entityType, entity_id: p.entityId, priority: "high", channel: "in_app",
    }), { table: "notifications", flow: "route_notify", brokerageId: p.brokerageId, reason: "the refusal is already on the Exception Center; this is the reviewer's copy" })
  }
  if (p.agentUserId && p.callId) {
    await sentinelWrite(supabase, supabase.from("notifications").insert({
      user_id: p.agentUserId, brokerage_id: p.brokerageId, type: "opt_out_not_recorded",
      title: p.emailRequest ? "A caller asked to be taken off e-mail — please remove the address" : "A caller asked us to stop — it was NOT recorded",
      body: p.emailRequest
        ? "The request came on a call and was not written. Find the caller's e-mail address and unsubscribe it by hand."
        : "The do-not-call write was refused during a live call. Record the opt-out by hand before anyone contacts this person again.",
      entity_type: "voice_call", entity_id: p.callId, priority: "high", channel: "in_app", is_read: false,
    }), { table: "notifications", flow: "voice_opt_out_refused_notify", brokerageId: p.brokerageId, reason: "the refusal is already on the Exception Center; this is the agent's copy" })
  }
}

/** Seams for the in-memory proofs (scripts/inbound-communication-guard.ts §I); production passes none. */
interface OptOutWriteDeps {
  client?: Svc
  /** the kernel event fan-out (default: lib/kernel processKernelEvent). */
  emit?: typeof processKernelEvent
}

/** The shared write — run by both doors once the tenant is proven. */
export async function writeOptOut(supabase: Svc, brokerageId: string, params: OptOutWriteParams, deps: OptOutWriteDeps = {}): Promise<OptOutResult> {
  const { entityType, entityId, channel, source, rawMessage } = params
  const channelsSuppressed: string[] = []
  let globalDNC = false
  const now = new Date().toISOString()

  // THE ONE STOP RULE (opt-out-utils stopRequestChannels): a texted or spoken stop = texts + calls, plus only the channels the
  // words name. The e-mail / social / signed-in doors keep their own scope. The SMS route quotes the words inside a label.
  const words = String(rawMessage ?? "").replace(/^STOP keyword received[^:]*: "([\s\S]*)"$/, "$1").replace(/^\[(?:whatsapp|rcs)\] /, "")
  const stop = (source === "inbound_sms" || source === "inbound_call" || params.texting) && (channel === "all" || channel === "sms" || channel === "phone" || channel === "telephone")
    ? stopRequestChannels(words) : channel === "telephone" ? (["sms", "phone"] as const).slice() : null

  // Determine scope of suppression. TOMBSTONE (§1.1): this writer's own "everything" list; SURVIVOR
  // lib/ai-isa/opt-out-utils.ts namesEverything.
  const isGlobal = stop ? stop.length === 4 : channel === "all" || namesEverything(rawMessage)
  // EVIDENCE ONLY: the written channels (e-mail, mail) the person's own words name go on the record. What is suppressed is
  // decided above, by the one stop rule; this never narrows or widens it.
  const channelsNamed = namedChannels(words)

  // IDEMPOTENT ON THE MESSAGE (LV-COMMS): a redelivery that finds its own tag on every channel writes nothing at all.
  const tag = params.messageRef ? `[msg:${params.messageRef}/${entityId}]` : null
  if (tag) {
    const scope = isGlobal ? ["email", "sms", "phone", "direct_mail"] : [...(stop ?? [channel])]
    const seen = await Promise.all(scope.map(async (c) => {
      const { data, error } = await supabase.from("contact_suppression_list").select("id").eq("brokerage_id", brokerageId).eq("channel", c === "direct_mail" ? "mail" : c)
        .ilike("suppression_reason", `%${tag.replace(/[\\%_]/g, (x) => `\\${x}`)}%`).limit(1).maybeSingle()
      return !error && !!data
    }))
    if (seen.every(Boolean)) return { success: true, channelsSuppressed: scope, globalDNC: isGlobal, listSynced: true, enrollmentsEnded: null }
  }

  // IDEMPOTENT PER (person, brokerage, channel): a second stop from someone already stopped adds no list or consent row.
  const listName: Record<string, string> = { email: "email", sms: "sms", phone: "phone", direct_mail: "mail" }
  const listed_ = async (listChannel: string, phone: string | null, email: string | null): Promise<boolean> => {
    let q = supabase.from("contact_suppression_list").select("id").eq("brokerage_id", brokerageId).eq("channel", listChannel)
    if (entityType === "contact") q = q.eq("contact_id", entityId)
    else if (phone) q = q.eq("phone", phone)
    else if (email) q = q.eq("email", email)
    else return false
    const { data, error } = await q.limit(1).maybeSingle()
    return !error && !!data
  }

  const updates: Record<string, unknown> = {
    opted_out_at: now,
    opt_out_reason: rawMessage?.slice(0, 500) ?? `Opt-out via ${source}`,
    opt_out_source: source,
    updated_at: now,
  }

  const table = entityType === "contact" ? "contacts" : "leads"

  if (stop && !isGlobal) {
    // Not opted_out_at / dnc_status unless e-mail or mail is named too: those stop every hand dial (the open-deal rule).
    if (stop.length === 2) delete updates.opted_out_at
    const column = { sms: "sms_opt_out", phone: "phone_opt_out", email: "email_opt_out", direct_mail: "direct_mail_opt_out" }
    for (const ch of stop) { updates[column[ch]] = true; channelsSuppressed.push(ch) }
    updates.call_stop_flag = true // the second spelling of a phone stop (outbound-predicates CHANNEL_OPT_OUT_COLUMNS)
    const { data: current, error: currentError } = await supabase.from(table).select("opt_out_channels").eq("id", entityId).eq("brokerage_id", brokerageId).maybeSingle()
    if (currentError) console.error(`[processOptOut] opt_out_channels read refused — the flags are still written, the channel list is not appended: ${currentError.message}`)
    if (current) updates.opt_out_channels = [...new Set([...((current as { opt_out_channels?: string[] }).opt_out_channels ?? []), ...stop])]
  } else if (isGlobal) {
    updates.dnc_status = true
    updates.email_opt_out = true
    updates.sms_opt_out = true
    updates.phone_opt_out = true
    updates.direct_mail_opt_out = true
    updates.opt_out_channels = ["email", "sms", "phone", "direct_mail"]
    // contacts table has isa_reengage_allowed; leads table does not
    if (entityType === "contact") {
      updates.isa_reengage_allowed = false
    }
    channelsSuppressed.push("email", "sms", "phone", "direct_mail")
    globalDNC = true
  } else if (stop) {
    const column = { sms: "sms_opt_out", phone: "phone_opt_out", email: "email_opt_out", direct_mail: "direct_mail_opt_out" }
    for (const c of stop) { updates[column[c]] = true; channelsSuppressed.push(c) }
    updates.call_stop_flag = true // the second spelling of a phone stop (outbound-predicates CHANNEL_OPT_OUT_COLUMNS)
    const { data: current, error: currentError } = await supabase.from(table).select("opt_out_channels").eq("id", entityId).eq("brokerage_id", brokerageId).maybeSingle()
    if (currentError) console.error(`[processOptOut] opt_out_channels read refused — the flags are still written: ${currentError.message}`)
    if (current) updates.opt_out_channels = [...new Set([...((current as { opt_out_channels?: string[] }).opt_out_channels ?? []), ...stop])]
  } else {
    const channelColumn: Partial<Record<OptOutChannel, string>> = {
      email: "email_opt_out",
      sms: "sms_opt_out",
      phone: "phone_opt_out",
      direct_mail: "direct_mail_opt_out",
    }
    const col = channelColumn[channel as OptOutChannel]
    if (col) {
      // An e-mail or mail stop is that channel only: opted_out_at would stop the telephone too.
      if (channel === "email" || channel === "direct_mail") delete updates.opted_out_at
      updates[col] = true
      channelsSuppressed.push(channel)
      // Append channel to opt_out_channels array via fetch-and-update
      // (Supabase does not expose array append in a single update call)
      const { data: current, error: currentError } = await supabase
        .from(table)
        .select("opt_out_channels")
        .eq("id", entityId)
        .eq("brokerage_id", brokerageId)
        .maybeSingle()
      // Wave 150 (150U): read, not swallowed. The FLAG below still lands (it is the suppression); only the provenance
      // array is not appended, and that is said rather than silently lost.
      if (currentError) console.error(`[processOptOut] opt_out_channels read refused — the ${channel} flag is still written, the channel list is not appended: ${currentError.message}`)

      if (current) {
        const existing: string[] = (current as { opt_out_channels?: string[] }).opt_out_channels ?? []
        if (!existing.includes(channel)) {
          updates.opt_out_channels = [...existing, channel]
        }
      }
    }
  }

  // The suppression itself. COUNTED (CLAUDE.md §3): an UPDATE that matches nothing
  // resolves exactly like one that worked, and "opted out" must never be reported for a
  // row that was not written.
  const { data: updated, error: updateError } = await supabase
    .from(table)
    .update(updates)
    .eq("id", entityId)
    .eq("brokerage_id", brokerageId)
    .select("id")

  if (updateError) {
    console.error("[processOptOut] DB update failed:", updateError)
    return refused(updateError.message)
  }
  if (!updated || updated.length === 0) return refused("suppression matched no row in this brokerage")
  if (params.needsConfirmation) await raiseStopToConfirm(supabase, { brokerageId, subject: `${entityType}:${entityId}`, words: rawMessage ?? "", why: "unclear" })

  // C16 — SUPPRESSION SYNC (wave 148, lane 148B). The flags above bind every CONTACT-keyed send; the ONE suppression list
  // (contact_suppression_list via addSuppression — lib/kernel/compliance/check-suppression.ts) is what binds a send keyed by
  // the bare ADDRESS: a number-only text, an email to the address with no contact id, a provider adapter that only knows the
  // recipient. A STOP written to the flags alone left those senders blind. One list row per suppressed channel, keyed by the
  // contact (contacts only — the list's contact_id FKs contacts) AND the person's email / phone; the consent ledger row is
  // addSuppression's (a withdrawal the scope answer reads). Flags are not re-written (writeContactFlags: false).
  let listSynced = true
  {
    const { data: who, error: whoErr } = await supabase.from(table).select("email, phone").eq("id", entityId).eq("brokerage_id", brokerageId).maybeSingle()
    if (whoErr) { listSynced = false; console.error("[processOptOut] identity read for the suppression list refused:", whoErr.message) }
    const LIST_CHANNEL: Record<string, "email" | "sms" | "phone" | "mail"> = { email: "email", sms: "sms", phone: "phone", direct_mail: "mail" }
    const { addSuppression } = await import("@/lib/kernel/compliance/check-suppression")
    for (const ch of channelsSuppressed) {
      const listChannel = LIST_CHANNEL[ch]
      if (!listChannel) continue
      const email = listChannel === "email" ? ((who as { email?: string | null } | null)?.email ?? null) : null
      const phone = listChannel === "sms" || listChannel === "phone" ? ((who as { phone?: string | null } | null)?.phone ?? null) : null
      if (entityType === "lead" && !email && !phone) continue
      if (await listed_(listChannel, phone, email)) continue
      const listed = await addSuppression({
        brokerageId,
        contactId: entityType === "contact" ? entityId : null,
        email, phone,
        channel: listChannel,
        reason: `Opt-out via ${source}${rawMessage ? `: "${rawMessage.slice(0, 120)}"` : ""}${tag ? ` ${tag}` : ""}`,
        source,
      }, { client: supabase, writeContactFlags: false })
      if (!listed.suppressed) { listSynced = false; console.error(`[processOptOut] suppression-list row for ${ch} NOT written: ${listed.errors.join(" | ") || "unknown"}`) }
    }
  }

  // DOWNSTREAM JOURNEYS (wave 150, lane 150U — "consent/STOP/unsubscribe … across downstream journeys"). The kernel event
  // emitted below (CONTACT_DNC_SET / CONTACT_CHANNEL_OPT_OUT) has NO consumer in the tree — the comment "downstream
  // automation stops automatically" described a wish. Every SEND was still refused at T0+1 (dispatch → checkSuppression),
  // but a person who revoked EVERYTHING stayed 'active' in their campaign sequences: the scheduler kept stepping them,
  // drafting and logging refusals, and a later re-grant on one channel would have resumed a journey they left. A GLOBAL
  // opt-out now ends this person's active / paused sequence enrollments as 'unsubscribed' (a live CHECK value), keyed by
  // the entity's own column. A single-channel opt-out leaves the journey running — its other channels are still lawful
  // and the send gate refuses the revoked one. Read + counted; a refusal is said, never a failed opt-out (the flags and
  // the list above ARE the suppression).
  let enrollmentsEnded: number | null = null
  if (globalDNC) {
    const { data: ended, error: endError } = await supabase
      .from("sequence_enrollments")
      .update({ status: "unsubscribed", completed_at: now })
      .eq(entityType === "contact" ? "contact_id" : "lead_id", entityId)
      .eq("brokerage_id", brokerageId)
      .in("status", ["active", "paused"])
      .select("id")
    if (endError) console.error(`[processOptOut] sequence enrollments NOT ended after a global opt-out (${entityType} ${entityId}): ${endError.message}`)
    else enrollmentsEnded = (ended ?? []).length
  }

  // Compliance audit — always write, never block on failure.
  //
  // "Never block on failure" was the intent; dropping the result was the
  // implementation. supabase-js resolves a rejected insert, so a failed write to
  // the OPT-OUT audit record — the row proving the OS honored a consumer's
  // request to be left alone — produced no error, no log, and no row. bestEffort
  // keeps it non-blocking AND makes the failure visible, which is what
  // "tolerated" is supposed to mean.
  //
  // sentinelWrite rather than bestEffort: `supabase` here is createServiceClient(),
  // so the loss reaches self_heal_events and the weekly repair digest RANKS it,
  // instead of a console.warn nobody greps. The split is a precondition, not a
  // preference — on a user-scoped client the ledger insert is RLS-refused and the
  // sentinel would be WEAKER (lib/kernel/write-sentinel.ts).
  await sentinelWrite(
    supabase,
    supabase
    .from("compliance_events")
    .insert({
      brokerage_id: brokerageId,
      gate_name: "opt_out_processor",
      allowed: false,
      violations: [`Opt-out received via ${source}: ${channel}`, ...(channelsNamed.length ? [`Channels the person named: ${channelsNamed.join(", ")}`] : [])],
      blocked_reason: `Contact opted out of ${channel} via ${source}`,
      actor_role: "system",
      entity_type: entityType,
      entity_id: entityId,
      message_type: channel,
    }),
    {
      table: "compliance_events",
      flow: "opt_out_audit",
      brokerageId,
      reason: "opt-out compliance audit row — the suppression itself is written above and error-checked; this is the proof-of-honoring echo, and it must never block a consumer's request to be left alone",
    },
  )

  // Agent notification via activities (uses notes: text, not metadata)
  const { data: entity, error: entityError } = await supabase
    .from(table)
    .select("agent_id, first_name, last_name")
    .eq("id", entityId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  // Wave 150 (150U): the suppression above is written; a refused read here only loses the agent's timeline row — said.
  if (entityError) console.error("[processOptOut] owner read for the opt-out activity refused — suppression applied, no timeline row:", entityError.message)

  if (entity?.agent_id) {
    const notesPayload = JSON.stringify({
      opt_out_channel: channel,
      source,
      global_dnc: globalDNC,
      channels_suppressed: channelsSuppressed,
      channels_named: channelsNamed,
    })

    // THE consumer-facing compliance record of an opt-out. This is the row a
    // broker would hand a regulator to show the request was received and acted
    // on, so it does not get to fail quietly.
    const { error: optOutActivityError } = await supabase
      .from("activities")
      .insert({
        agent_id: entity.agent_id,
        contact_id: entityType === "contact" ? entityId : null,
        brokerage_id: brokerageId,
        activity_type: globalDNC ? "contact_dnc_set" : "contact_channel_opt_out",
        title: globalDNC
          ? `${entity.first_name} opted out of ALL communications`
          : `${entity.first_name} opted out of ${channel}`,
        description: rawMessage
          ? `Message received: "${rawMessage.slice(0, 200)}"`
          : `Opt-out recorded via ${source}`,
        status: "completed",
        priority: "high",
        notes: notesPayload,
      })
    if (optOutActivityError) {
      console.error("[processOptOut] opt-out activity REJECTED — the suppression is applied but has no timeline record:", optOutActivityError.message)
    }
  }

  // Kernel event — downstream automation stops automatically
  await (deps.emit ?? processKernelEvent)({
    event: globalDNC ? KernelEvent.CONTACT_DNC_SET : KernelEvent.CONTACT_CHANNEL_OPT_OUT,
    brokerageId,
    entityType,
    entityId,
    // wave 154 (lane 154H2, lane 154H request 3): the channels this opt-out suppressed ride the event, so the reactor's follow-on
    // branch (lib/kernel/event-reactor.ts "(154H) FOLLOW-ONS ANSWER TO REAL EVENTS") cancels exactly those without a re-read.
    metadata: { channels: channelsSuppressed },
  })

  return { success: true, channelsSuppressed, globalDNC, listSynced, enrollmentsEnded }
}

/** A caller objected to the recording (wave 160 LP1): stop it on the tenant's account; a failure is said and raised. */
export async function honorRecordingObjection(svc: Svc, p: { brokerageId: string; callSid: string; callId: string | null; agentUserId?: string | null }): Promise<string> {
  const { RECORDING_STOPPED_LINE, RECORDING_STOP_FAILED_LINE } = await import("@/lib/communication/call-disclosures")
  let error = "no Twilio connection for this brokerage"
  try {
    const { resolveTenantTwilioCreds } = await import("@/lib/voice/twilio-tenancy")
    const creds = await resolveTenantTwilioCreds(svc, p.brokerageId)
    if (creds) {
      const { stopRecordingOnCall } = await import("@/lib/voice/call-recording")
      const res = await stopRecordingOnCall(creds, p.callSid)
      if (res.ok) return RECORDING_STOPPED_LINE
      error = res.error ?? `status ${res.status}`
    }
  } catch (e) { error = e instanceof Error ? e.message : String(e) }
  await recordBestEffortLoss(svc, { table: "voice_calls", flow: "voice_recording_objection", brokerageId: p.brokerageId, reason: "NOT tolerable: a caller objected to recording and it was not stopped — a person must delete the recording" }, error)
  return RECORDING_STOP_FAILED_LINE
}

/** A STOP whose write was REFUSED: the exception a person confirms it from. False = it could not be filed either, so nothing
 *  may be promised to the sender. */
export async function fileUnsavedStop(svc: any, at: { brokerageId: string; phone: string; why: string }): Promise<boolean> {
  const { error } = await svc.from("self_heal_events").insert({
    brokerage_id: at.brokerageId, domain: "data_flow", subject: `stop_not_saved:${at.brokerageId}:${at.phone}`, action: "none", outcome: "escalated",
    detail: { flow: "stop_not_saved", reason: "A texted STOP could not be saved. Confirm it with the sender and record the opt-out.", phone: at.phone, error: at.why },
  })
  if (error) console.error(`[opt-out] the unsaved STOP could NOT be filed: ${error.message}`)
  return !error
}
