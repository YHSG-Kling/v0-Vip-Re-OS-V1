/**
 * lib/kernel/compliance/check-suppression.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Called before EVERY email or SMS send. Checks:
 *   1. contacts.email_unsubscribed / sms_unsubscribed flags
 *   2. contacts.email_opt_out / sms_opt_out flags (legacy columns)
 *   3. contacts.dnc_status for phone AND sms (wave 148: a text is a "call" under the TCPA — the FCC applies the National
 *      DNC protections to texts — so a DNC'd number is not texted either)
 *   4. contact_suppression_list rows by contact_id, email, or phone
 *   5. platform_suppression_list (wave 148 — the cross-tenant list lib/platform/suppression-list.ts documents as read "before
 *      any outbound channel attempt"; this gate never read it, so a spam-complaint / litigator / federal-DNC entry still sent)
 *   6. THE INFERRED-IDENTITY OUTREACH POLICY (wave 159, 159G — identityInferredOutreachPolicy below): an address the tenant
 *      holds only through an inference (a provider match on a public handle) is not contacted on that alone
 *
 * CONTRACT C16 (wave 148, lane 148B): THIS is the one suppression READ every sender rides (lib/providers/dispatch.ts email /
 * SMS / direct mail, the outbound call gates, the campaign scheduler's dispatch, the arbiter's and responder's sends through
 * dispatch) and `addSuppression` below is the one WRITE every revocation lands in (SMS STOP / revocation words, the email
 * unsubscribe link + one-click List-Unsubscribe, portal preferences, DNC). A STOP at T0 refuses every channel's send at T0+1:
 * the flags and the list row are written before the STOP is acknowledged, and every send reads them before it spends.
 *
 * Returns { suppressed: boolean, reason?: string }
 */

import { STOP_REQUEST_SOURCES } from "@/lib/kernel/compliance/active-representation"
import { createServiceClient } from '@/lib/supabase/service'
import { IDENTITY_INFERRED_OUTREACH_POLICY, inferredIdentityStamps } from '@/lib/lead-pipeline/social-identity-resolve'
import { isStaffAttestationRow } from '@/lib/contact-pipeline/staff-consent-attestation'

export type SuppressionChannel = 'email' | 'sms' | 'phone' | 'mail'

export interface CheckSuppressionParams {
  brokerageId: string
  contactId?: string | null
  /**
   * WAVE 159 (159G) — the LEAD the send is keyed to, when there is no contact. Read only by the inferred-identity outreach
   * policy (arm 6): an e-mail or a postcard to a lead is judged on the lead's own provenance. Every other arm is unchanged —
   * the flag arm still reads `contacts` only, and a lead's own suppression rows are reached through its email / phone.
   */
  leadId?: string | null
  email?: string | null
  phone?: string | null
  channel: SuppressionChannel
  /**
   * THE MAILING ADDRESS ABOUT TO BE PRINTED ON THE PIECE (channel 'mail' only).
   *
   * Added because contactId / email / phone are the WRONG THREE IDENTITIES for
   * this channel. A direct-mail recipient is identified by a mailbox, and the
   * normal recipient of an acquisition mailer — a purchased farm list, an
   * audience import — has no contact row, no lead row, no email and no phone.
   * For that person the OR list below was EMPTY, so this function returned
   * `{ suppressed: false }` having asked no question, while m493's postcard
   * carried a printed promise that they could stop it.
   *
   * Supplying these two values arms the address arm (m503's
   * `contact_suppression_list.mailing_address_key`). Omitting them changes
   * nothing for the three other channels, which have no address.
   */
  mailingStreet?: string | null
  mailingZip?: string | null
  /**
   * WAVE 159 (159E2) — A VERIFIED TRANSACTIONAL EMAIL (channel 'email' only): the statutory basis
   * (lib/providers/campaign-purpose.ts classifyEmailPrimaryPurpose → TRANSACTIONAL_EMAIL_SOURCES) the dispatcher verified.
   * CAN-SPAM's opt-out covers COMMERCIAL mail; a transactional / relationship message is exempt (FTC compliance guide,
   * retrieved 2026-12-04). So for such a send the MARKETING opt-out does not bind: the contact's email-unsubscribe flags are
   * not read, and a suppression row written by an unsubscribe link (UNSUBSCRIBE_LINK_SOURCES) is passed over. Every OTHER row
   * still binds — a bounce, an admin block, a reply that said stop, an unknown source (fail closed) — and so does the platform
   * list. Unset (every other send) → exactly the behaviour before.
   */
  transactionalBasis?: string | null
}

/**
 * The `contact_suppression_list.source` spellings written ONLY by a MARKETING unsubscribe — the footer link (verified token,
 * signed link, legacy id link), the RFC 8058 one-click POST, and the preference page reached from that link. The link sits only
 * in commercial mail's footer, so these are marketing opt-outs by construction; a verified transactional email passes over
 * them and nothing else. NOT here, deliberately: `inbound_email` — it is written both by a lead's footer opt-out
 * (applyLeadOptOut) AND by a person's emailed reply saying stop, which may have been a reply to anything; an ambiguous row binds
 * every send (fail closed).
 */
export const UNSUBSCRIBE_LINK_SOURCES: ReadonlySet<string> = new Set([
  'email_footer', 'email_one_click', 'email_footer_unverified', 'email_preference_center',
])

/** The client every read / write rides — the service client by default; an in-memory client in a proof (wave 148). */
type SuppressionClient = { from: (table: string) => any }

/**
 * PURE — the stored spellings a phone may sit under in contact_suppression_list.phone (a free-text column: a STOP writes the
 * carrier's E.164 "+15551234567", an unsubscribe page or a contact row writes "(555) 123-4567"). Asked as an `.in()` set so a
 * number-only send matches a row written in another format (the defect: `phone.eq.<raw>` matched only the identical string).
 */
function suppressionPhoneVariants(phone: string | null | undefined): string[] {
  const raw = String(phone ?? '').trim()
  if (!raw) return []
  const digits = raw.replace(/\D/g, '')
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  const out = new Set<string>([raw])
  if (ten.length === 10) {
    out.add(ten); out.add(`1${ten}`); out.add(`+1${ten}`)
    out.add(`(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`)
    out.add(`${ten.slice(0, 3)}-${ten.slice(3, 6)}-${ten.slice(6)}`)
  }
  return [...out]
}

export interface SuppressionResult {
  suppressed: boolean
  reason?: string
  /**
   * WAVE 159 (159I): set ONLY by the platform scope below — which of its arms refused, so the platform dispatcher can name the
   * refusal without parsing `reason`. Never set on a tenant-scope result (its shape is unchanged).
   */
  platformArm?: 'platform_list' | 'platform_list_unreadable' | 'platform_recipient' | 'platform_unreadable' | 'platform_opt_out' | 'platform_do_not_contact'
}

/**
 * WAVE 159 (159I — the OS-coverage P0 `provider_egress:dispatchPlatformEmail`, 2026-12-07) — THE PLATFORM SCOPE OF THIS ONE GATE.
 * The platform's own marketing email (lib/providers/dispatch.ts dispatchPlatformEmail) asked a private copy of the platform-list
 * read and its own opt-out check; it now asks THIS gate, the one every tenant send asks. A platform send has no tenant: it never
 * names a brokerage, a contact or a lead, and this scope never reads a tenant table (contacts, contact_suppression_list, the address
 * list, a lead's provenance) — the platform's prospects and a tenant's contacts are different audiences and never mix. It reads:
 *   1 the platform list — the SAME arm (platformListVerdict) a tenant send reads in step 2b;
 *   2 the platform's own unsubscribe on the prospect's row — details.email_opt_out, written only by
 *     lib/platform/prospect-capture.ts markProspectEmailOptOut (the signed kind-'p' link), and details.do_not_contact.
 * Each read FAILS CLOSED, like every arm of the tenant scope.
 */
export interface PlatformSuppressionParams {
  scope: 'platform'
  /** platform_prospects.id — the platform's own prospect (never a tenant record). */
  platformProspectId: string
  email: string
  channel: 'email'
}

/**
 * PURE — has this platform prospect opted out of the platform's marketing email? The ONE reader of details.email_opt_out (moved
 * here from lib/platform/platform-marketing-loop.ts, which re-exports it, so the gate and the channel rule read the same stamp).
 */
export function platformOptedOut(details: Record<string, unknown> | null | undefined): boolean {
  return !!((details ?? {}) as { email_opt_out?: unknown }).email_opt_out
}

/**
 * PURE — does a platform_suppression_list row with this reason bind a send on this channel? `federal_dnc` is the telephone
 * registry and `sms_stop` a texted STOP (calls and texts only, both); every other reason — and an unknown or missing one (fail closed) — binds every channel.
 */
function platformReasonBinds(reason: string | null | undefined, channel: SuppressionChannel): boolean {
  if (reason === 'federal_dnc' || reason === 'sms_stop') return channel === 'sms' || channel === 'phone'
  return true
}

/**
 * THE PLATFORM LIST, asked for every identity given (step 2b of the tenant scope, and step 1 of the platform scope — one read for
 * both). Phone keyed by its last 10 digits, email lower-cased. A refused read FAILS CLOSED; null = nothing binding.
 */
async function platformListVerdict(supabase: any, emails: string[], tens: string[], channel: SuppressionChannel): Promise<{ verdict: SuppressionResult; unreadable: boolean } | null> {
  const platformReads: Array<{ what: string; q: any }> = []
  if (emails.length) platformReads.push({ what: 'email', q: supabase.from('platform_suppression_list').select('id, reason').in('email', emails) })
  if (tens.length) platformReads.push({ what: 'phone', q: supabase.from('platform_suppression_list').select('id, reason').in('phone_digits', tens) })
  for (const r of platformReads) {
    const { data: rows, error } = await r.q.limit(5)
    if (error) {
      console.error(`[checkSuppression] platform suppression list read (${r.what}) refused:`, error.message)
      return { verdict: { suppressed: true, reason: `Platform suppression list unreadable — refusing to send (${error.message})` }, unreadable: true }
    }
    const binding = ((rows ?? []) as Array<{ reason?: string | null }>).find((row) => platformReasonBinds(row.reason, channel))
    if (binding) return { verdict: { suppressed: true, reason: `Platform-suppressed: ${binding.reason}` }, unreadable: false }
  }
  return null
}

/** THE PLATFORM SCOPE (PlatformSuppressionParams): the platform list, then the platform prospect's own opt-out. No tenant table. */
async function platformScopeSuppression(p: PlatformSuppressionParams, supabase: any): Promise<SuppressionResult> {
  const email = String(p.email ?? '').trim().toLowerCase()
  if (!email.includes('@') || !p.platformProspectId) return { suppressed: true, reason: 'No platform prospect and address to check — refusing to send', platformArm: 'platform_recipient' }
  const listed = await platformListVerdict(supabase, [email], [], p.channel)
  if (listed) return { ...listed.verdict, platformArm: listed.unreadable ? 'platform_list_unreadable' : 'platform_list' }
  const { data: row, error } = await supabase.from('platform_prospects').select('id, email, details').eq('id', p.platformProspectId).maybeSingle()
  if (error) return { suppressed: true, reason: `The platform prospect's opt-out could not be read — refusing to send (${error.message})`, platformArm: 'platform_unreadable' }
  const prospect = row as { email?: string | null; details?: Record<string, unknown> | null } | null
  if (!prospect || String(prospect.email ?? '').trim().toLowerCase() !== email) return { suppressed: true, reason: "This address is not the platform prospect's — refusing to send", platformArm: 'platform_recipient' }
  if (platformOptedOut(prospect.details)) return { suppressed: true, reason: "This person unsubscribed from the platform's marketing email", platformArm: 'platform_opt_out' }
  if ((prospect.details ?? {}).do_not_contact === true) return { suppressed: true, reason: 'This person asked not to be contacted', platformArm: 'platform_do_not_contact' }
  return { suppressed: false }
}

export async function checkSuppression(
  input: CheckSuppressionParams | PlatformSuppressionParams,
  opts: { client?: SuppressionClient
    /** Wave 160 (LP1) — a PERSON'S hand dial to a party in an open deal (the caller has proven both): a stop request is passed
     *  over for the phone channel. Do-not-call, the platform list and every other suppression still refuse. */
    passSpokenStop?: boolean } = {},
): Promise<SuppressionResult> {
  const supabase: any = opts.client ?? createServiceClient()
  // WAVE 159 (159I): the platform scope never reaches a tenant arm below.
  if ('scope' in input) return platformScopeSuppression(input, supabase)
  const params: CheckSuppressionParams = input
  const transactionalEmail = params.channel === 'email' && !!params.transactionalBasis

  // The contact's OWN email / phone (wave 150): a contact-id-only send (direct mail, a queued step that carries no address)
  // still asks the platform list about the person's identities below — never only the ones the caller happened to pass.
  let contactEmail: string | null = null
  let contactPhone: string | null = null
  // The contact row as read below — arm 6 judges its provenance without a second read.
  let contactRow: InferredPolicyRecord | null = null

  // ── 1. Check contact flags ────────────────────────────────────────────────
  if (params.contactId) {
    const { data: contact, error: contactError } = await supabase
      .from('contacts')
      .select(
        'email_unsubscribed, email_opt_out, sms_unsubscribed, sms_opt_out, dnc_status, call_stop_flag, phone_opt_out, direct_mail_opt_out, email, phone, mailing_address, mailing_zip, enrichment_profile, phone_secondary, phone_secondary_opt_out, phone_secondary_dnc_status'
      )
      .eq('id', params.contactId)
      .maybeSingle()

    // FAIL CLOSED, same reasoning as the suppression-list read below: an
    // unreadable contact is "we do not know whether they opted out", and the
    // only safe rendering of that is "do not send". Previously the error was
    // not destructured, so a refused read looked exactly like a contact with
    // every consent flag clear.
    if (contactError) {
      console.error("[checkSuppression] contact consent read refused:", contactError.message)
      return {
        suppressed: true,
        reason: `Contact consent flags unreadable — refusing to send (${contactError.message})`,
      }
    }

    if (contact) {
      contactEmail = (contact as { email?: string | null }).email ?? null
      contactPhone = (contact as { phone?: string | null }).phone ?? null
      contactRow = { ...(contact as Omit<InferredPolicyRecord, 'table' | 'id'>), table: 'contacts', id: params.contactId }
      // 159E2: a VERIFIED transactional email is not bound by the marketing-unsubscribe flags (see transactionalBasis).
      if (params.channel === 'email' && !transactionalEmail) {
        if (contact.email_unsubscribed || contact.email_opt_out) {
          return { suppressed: true, reason: 'Contact has unsubscribed from email' }
        }
      }
      if (params.channel === 'sms') {
        if (contact.sms_unsubscribed || contact.sms_opt_out) {
          return { suppressed: true, reason: 'Contact has opted out of SMS' }
        }
        // A text is a call under the TCPA (the FCC applies the National DNC protections to texts): a DNC'd number is not texted.
        if (contact.dnc_status) {
          return { suppressed: true, reason: 'Contact is on DNC — no calls or texts' }
        }
      }
      if (params.channel === 'phone') {
        // `phone_opt_out` added: it is the column lib/lead-intent/lead-opt-out.ts
        // (CHANNEL_FLAG_COLUMN) and app/actions/ai-isa/process-opt-out.ts both
        // write for a phone opt-out, and this gate did not read it — so a person
        // who opted out through EITHER of those writers was still callable.
        if (contact.dnc_status || (!opts.passSpokenStop && (contact.call_stop_flag || contact.phone_opt_out))) {
          return { suppressed: true, reason: 'Contact is on DNC / call stop list' }
        }
      }
      // WAVE 159 QZ10 follow-up (lane QM1) — A SEND TO THE SECOND LINE READS THAT LINE'S OWN MARKS. m202 gave the second number
      // its own opt-out and do-not-call (each line is gated on its own), and a converted lead now carries its second number onto
      // the contact; nothing here read those marks, so a text or a call to the second line passed with only the person-level
      // flags asked. A send whose number IS the contact's second line is refused when that line opted out or is on do-not-call,
      // and refused when the marks cannot be read (fail closed — "nobody checked" is never "clear").
      if ((params.channel === 'sms' || params.channel === 'phone') && lastTen(params.phone) && lastTen(params.phone) === lastTen((contact as { phone_secondary?: unknown }).phone_secondary)) {
        const line = contact as { phone_secondary_opt_out?: unknown; phone_secondary_dnc_status?: unknown }
        if (!('phone_secondary_opt_out' in line) || !('phone_secondary_dnc_status' in line)) {
          return { suppressed: true, reason: "The second phone line's opt-out and do-not-call marks could not be read — refusing to send" }
        }
        if (line.phone_secondary_opt_out === true) return { suppressed: true, reason: "This contact's second phone line has opted out" }
        if (line.phone_secondary_dnc_status === true) return { suppressed: true, reason: "This contact's second phone line is on do-not-call — no calls or texts" }
      }
      if (params.channel === 'mail') {
        // The contact-flag gate had NO 'mail' arm at all, so `direct_mail_opt_out`
        // — the flag app/actions/ai-isa/engage-contact.ts:492/612 and
        // app/api/cron/farm-mail-weekly gate their own sends on — was invisible
        // to the shared gate. A mail opt-out recorded as a flag and not as a
        // suppression-list row passed this check.
        if (contact.direct_mail_opt_out) {
          return { suppressed: true, reason: 'Contact has opted out of direct mail' }
        }
      }
    }
  }

  // ── 2. Check contact_suppression_list ────────────────────────────────────
  // Wave 148: ONE READ PER IDENTITY instead of one `.or("contact_id.eq.<id>,email.eq.<raw>,phone.eq.<raw>")` string — a raw
  // phone like "(555) 123-4567" carries the or-grammar's own delimiters and broke the filter, and `phone.eq.<raw>` matched
  // only the identical spelling (a STOP stored "+15551234567" never matched a send to "555-123-4567"). The phone is asked in
  // every stored spelling, the email case-folded. Each read FAILS CLOSED exactly as the single read did.
  const passStop = opts.passSpokenStop === true && params.channel === 'phone'
  if (params.contactId || params.email || params.phone) {
    // 159E2: a verified transactional email reads each row's SOURCE (up to 50 per identity) so it can pass over a marketing
    // unsubscribe and still be bound by anything else; every other send reads exactly what it always read.
    const base = () => supabase
      .from('contact_suppression_list')
      .select(transactionalEmail || passStop ? 'id, suppression_reason, source' : 'id, suppression_reason')
      .eq('brokerage_id', params.brokerageId)
      .eq('channel', params.channel)
    const reads: Array<{ what: string; q: any }> = []
    if (params.contactId) reads.push({ what: 'contact', q: base().eq('contact_id', params.contactId) })
    if (params.email) {
      const e = String(params.email).trim()
      reads.push({ what: 'email', q: base().in('email', [...new Set([e, e.toLowerCase()])]) })
    }
    const phones = suppressionPhoneVariants(params.phone)
    if (phones.length) reads.push({ what: 'phone', q: base().in('phone', phones) })

    for (const r of reads) {
      const { data: listed, error: suppressionError } = await r.q.limit(transactionalEmail || passStop ? 50 : 1)
      const suppressionRows = transactionalEmail
        ? ((listed ?? []) as Array<{ source?: string | null }>).filter((row) => !UNSUBSCRIBE_LINK_SOURCES.has(String(row.source ?? '')))
        : passStop ? ((listed ?? []) as Array<{ source?: string | null }>).filter((row) => !STOP_REQUEST_SOURCES.has(String(row.source ?? '')))
        : listed

      // FAIL CLOSED. This read used to be `const { data } = await query` — the
      // error was never destructured, so a REFUSED query produced null rows and
      // fell through to `{ suppressed: false }`. A suppression check that cannot
      // read the suppression list must not report "not suppressed"; that is the
      // one answer it is certain it does not have.
      //
      // This was reachable, not theoretical. brokerage_id is a uuid column, and
      // callers reached this with brokerageId = "" (app/actions/external-services
      // resolveBrokerageId returned "" on every failure path). `.eq('brokerage_id','')`
      // is 22P02 `invalid input syntax for type uuid` — so the query errored, the
      // error was swallowed, and the send proceeded.
      if (suppressionError) {
        console.error(`[checkSuppression] suppression list read (${r.what}) refused:`, suppressionError.message)
        return {
          suppressed: true,
          reason: `Suppression list unreadable — refusing to send (${suppressionError.message})`,
        }
      }

      if (suppressionRows && suppressionRows.length > 0) {
        return {
          suppressed: true,
          reason: `Suppressed: ${suppressionRows[0].suppression_reason}`,
        }
      }
    }
  }

  // ── 2b. THE PLATFORM LIST (wave 148, C16) — cross-tenant hard suppression (spam complaint, litigator, federal DNC,
  //    explicit opt-out the ISA escalated). lib/platform/suppression-list.ts documents "Reads happen before any outbound
  //    channel attempt"; until now only the distribution engine and the predictive auto-send read it. Phone is keyed by its
  //    last 10 digits, email lower-cased (that module's own normalisation). FAIL CLOSED like every arm above.
  //
  // WAVE 150 (lane 150U — suppression EVERYWHERE): the platform list's own contract is "NO subscriber may contact this
  // person via ANY channel" (lib/platform/suppression-list.ts header). This arm asked only the identity that matched the
  // channel (an email only for email, a phone only for sms/phone) and skipped MAIL entirely — so a litigator or a
  // spam-complaint entry still received a postcard, and a person who said "stop" by text still received a marketing email
  // to the address the sender also knew. Now every identity the caller supplied is asked on every channel, and the REASON
  // decides reach: `federal_dnc` is a telephone rule (calls + texts — the TCPA's DNC registry, never email or mail); every
  // other reason (explicit opt-out, TCPA violation, spam complaint, litigator, manual admin) binds all channels.
  if (params.email || params.phone || contactEmail || contactPhone) {
    const tens = [...new Set([params.phone, contactPhone].map((ph) => String(ph ?? '').replace(/\D/g, '')).filter((d) => d.length >= 10).map((d) => d.slice(-10)))]
    const emails = [...new Set([params.email, contactEmail].map((e) => String(e ?? '').trim().toLowerCase()).filter(Boolean))]
    // 159I: the read itself is platformListVerdict (above) — the platform scope asks the same one.
    const listed = await platformListVerdict(supabase, emails, tens, params.channel)
    if (listed) return listed.verdict
  }

  // ── 3. THE ADDRESS ARM — the only identity a mail-only recipient has ──────
  //
  // Runs for channel 'mail' only, and only when the caller handed over the
  // address it is about to print. It is a SEPARATE query from the OR above on
  // purpose: the m503 column may not exist yet in a given database, and a
  // PGRST204 on this arm must not be able to break the contact/email/phone arm
  // that has always worked.
  //
  // The three "no"s this arm can return are NOT the same answer — see
  // lib/direct-mail/address-suppression.ts. Only `unreadable` fails closed;
  // `pendingMigration` cannot hide a row because no row can exist without the
  // column, and `unkeyable` means the arm was never able to ask.
  if (params.channel === 'mail' && (params.mailingStreet || params.mailingZip)) {
    const { checkAddressSuppression } = await import('@/lib/direct-mail/address-suppression')
    const addr = await checkAddressSuppression(supabase, {
      brokerageId: params.brokerageId,
      street: params.mailingStreet,
      zip: params.mailingZip,
    })
    if (addr.suppressed) {
      return { suppressed: true, reason: addr.reason ?? 'This mailing address has opted out of mail' }
    }
    if (addr.unreadable) {
      return { suppressed: true, reason: addr.reason ?? 'Address suppression list unreadable — refusing to send' }
    }
  }

  // ── 6. THE INFERRED-IDENTITY OUTREACH POLICY (wave 159, 159G) ─────────────
  // Last, so every refusal above keeps its own reason (a person who said stop is refused as having said stop). A send keyed
  // to a contact or a lead is judged on that record; an address-only send on the tenant's records that hold the address.
  const inferred = await identityInferredOutreachPolicy(supabase, params, contactRow)
  if (inferred) return inferred

  return { suppressed: false }
}

/** A contact / lead as arm 6 reads it: its address columns and the provenance that says how each address arrived. */
interface InferredPolicyRecord {
  table: 'contacts' | 'leads'
  id: string
  email?: string | null
  phone?: string | null
  mailing_address?: string | null
  mailing_zip?: string | null
  enrichment_profile?: unknown
}

/** The address parts a send or a record carries. */
interface AddressParts {
  email?: unknown
  phone?: unknown
  mailing_address?: unknown
  mailing_zip?: unknown
}

/** The record field that carries the address each channel sends to (enrichment_profile.field_provenance key). */
const CHANNEL_ADDRESS_FIELD: Record<SuppressionChannel, 'email' | 'phone' | 'mailing_address'> = {
  email: 'email', sms: 'phone', phone: 'phone', mail: 'mailing_address',
}

/** The inbound message types (lib/communications/inbound-record.ts MESSAGE_TYPE) that are the person writing PRIVATELY to the
 *  tenant — a reply. A public comment, a mention or an ad interaction is not the person identifying themselves. */
const PRIVATE_INBOUND_MESSAGE_TYPES = ['email', 'sms', 'voice', 'social_dm', 'chat']
/** The same, for a LEAD: `lead_conversation_history.channel` holds the inbound channel itself (inbound-record.ts
 *  InboundChannel; lib/lead-intent/inbound-lead-intent.ts InboundLeadChannel adds direct_mail — a mailed reply). A public
 *  comment, a mention or an ad interaction is left out, exactly as for a contact. */
const PRIVATE_INBOUND_LEAD_CHANNELS = ['email', 'sms', 'whatsapp', 'voice', 'portal', 'social_dm', 'direct_mail']

const lowerTrim = (v: unknown): string => String(v ?? '').trim().toLowerCase()
const lastTen = (v: unknown): string => String(v ?? '').replace(/\D/g, '').slice(-10)
const streetKey = (v: unknown): string => lowerTrim(v).replace(/[.,#]/g, ' ').replace(/\s+/g, ' ').trim()
const zip5 = (v: unknown): string => String(v ?? '').replace(/\D/g, '').slice(0, 5)

/** The comparison key of one address on one channel ('' when the parts do not make one). */
function addressKey(field: 'email' | 'phone' | 'mailing_address', r: AddressParts): string {
  if (field === 'email') return lowerTrim(r.email)
  if (field === 'phone') return lastTen(r.phone)
  const street = streetKey(r.mailing_address), zip = zip5(r.mailing_zip)
  return street && zip ? `${street}|${zip}` : ''
}

/** The tenant's live contacts and leads that hold this address (key-matched), each with its provenance. */
async function tenantHoldersOf(
  supabase: any,
  brokerageId: string,
  field: 'email' | 'phone' | 'mailing_address',
  address: AddressParts,
): Promise<{ rows: InferredPolicyRecord[]; error: string | null }> {
  const key = addressKey(field, address)
  const rows: InferredPolicyRecord[] = []
  for (const table of ['contacts', 'leads'] as const) {
    let q = supabase.from(table).select('id, email, phone, mailing_address, mailing_zip, enrichment_profile').eq('brokerage_id', brokerageId)
    if (table === 'contacts') q = q.is('deleted_at', null) // a deleted contact is not an address the tenant holds
    if (field === 'email') {
      // Case-insensitive equality: the LIKE wildcards in an address are escaped (lib/contact-pipeline/contact-capture.ts).
      q = q.ilike('email', String(address.email ?? '').trim().replace(/[\\%_]/g, (c) => `\\${c}`))
    } else if (field === 'phone') {
      q = q.in('phone', suppressionPhoneVariants(String(address.phone ?? '')))
    } else {
      q = q.ilike('mailing_zip', `${zip5(address.mailing_zip)}%`)
      const house = /^\s*(\d+)/.exec(String(address.mailing_address ?? ''))?.[1]
      if (house) q = q.ilike('mailing_address', `${house}%`)
    }
    const { data, error } = await q.limit(50)
    if (error) return { rows: [], error: error.message }
    for (const h of (data ?? []) as Array<Omit<InferredPolicyRecord, 'table'>>) {
      if (addressKey(field, h) === key) rows.push({ ...h, table, id: String(h.id) })
    }
  }
  return { rows, error: null }
}

/**
 * THE INFERRED-IDENTITY OUTREACH POLICY — ONE named policy (lib/lead-pipeline/social-identity-resolve.ts
 * IDENTITY_INFERRED_OUTREACH_POLICY holds its name and the owner's switch), enforced here, in the one suppression read every
 * channel's send door rides.
 *
 * REFUSES when the address this send would use is held by the tenant ONLY as an inference — every record that holds it (the
 * contact / lead the send names, or, for an address-only send, the tenant's records) carries the `person.identity_inferred`
 * field_provenance stamp for it (a top-tier provider match on a public handle, wave 159) — and the person has not identified
 * themselves:
 *   (a) their own recorded consent on such a record (contact_consent_events, consented — a form, a sign-up), or
 *   (b) the same address held by another contact or lead of this tenant under a stamp that is not an inference (a form
 *       submission, an import, the person's own entry), or
 *   (c) a private message from them on such a record — a reply (THE ONE inbound record, lib/communications/inbound-record.ts:
 *       `messages` for a contact, `lead_conversation_history` for a lead).
 * With any of them — or when the address was never an inference — the policy steps aside and the normal consent / TCPA /
 * suppression / over-touch gates decide, exactly as for any address. FAILS CLOSED: a read it needs and cannot make refuses.
 * The refusal reason starts with the policy's name, so the ledger records it as its own reason.
 */
async function identityInferredOutreachPolicy(
  supabase: any,
  params: CheckSuppressionParams,
  contactRow: InferredPolicyRecord | null,
): Promise<SuppressionResult | null> {
  const POLICY = IDENTITY_INFERRED_OUTREACH_POLICY
  if (POLICY.mode !== 'refuse_until_self_identified') return null
  const refuse = (why: string): SuppressionResult => ({ suppressed: true, reason: `${POLICY.name}: ${why}` })
  const field = CHANNEL_ADDRESS_FIELD[params.channel]
  const inferredStamp = (r: InferredPolicyRecord) => inferredIdentityStamps(r.enrichment_profile)[field]

  // The records the send names: the contact row arm 1 already read, and the lead.
  const named: InferredPolicyRecord[] = []
  if (contactRow) named.push(contactRow)
  if (params.leadId) {
    const { data: lead, error } = await supabase
      .from('leads')
      .select('email, phone, mailing_address, mailing_zip, enrichment_profile')
      .eq('id', params.leadId)
      .eq('brokerage_id', params.brokerageId)
      .maybeSingle()
    if (error) return refuse(`the lead's identity provenance is unreadable — refusing to send (${error.message})`)
    if (lead) named.push({ ...(lead as Omit<InferredPolicyRecord, 'table' | 'id'>), table: 'leads', id: params.leadId })
  }

  // The address this send uses: the caller's, else the named record's own.
  const passed: AddressParts = { email: params.email, phone: params.phone, mailing_address: params.mailingStreet, mailing_zip: params.mailingZip }
  const address: AddressParts | undefined = addressKey(field, passed) ? passed : named.find((r) => addressKey(field, r) !== '')
  if (!address) return null
  const key = addressKey(field, address)

  // Who holds it: the named records that do; for an address-only send (or an address no named record holds), the tenant's.
  const namedHolders = named.filter((r) => addressKey(field, r) === key)
  let holders = namedHolders
  if (holders.length === 0) {
    const found = await tenantHoldersOf(supabase, params.brokerageId, field, address)
    if (found.error) return refuse(`the tenant's records for this address are unreadable — refusing to send (${found.error})`)
    holders = found.rows
  }
  const inferred = holders.filter((r) => !!inferredStamp(r))
  // Never an inference, or also held by a record that is not one — not this policy's send.
  if (inferred.length === 0 || inferred.length < holders.length) return null

  // (a) the person's own recorded consent, or (c) a private message from them, on a record that holds the address.
  for (const r of inferred) {
    // Wave 159 (159E1, R2D-01): a STAFF ATTESTATION (the seam's isStaffAttestationRow) is a staff member's statement, not the person
    // identifying themselves — it is read and set aside, never counted as (a).
    const consent = await supabase
      .from('contact_consent_events')
      .select('id, consented, consent_source, evidence')
      .eq('brokerage_id', params.brokerageId)
      .eq(r.table === 'contacts' ? 'contact_id' : 'lead_id', r.id)
      .eq('consented', true)
      .limit(50)
    if (consent.error) return refuse(`the consent record is unreadable — refusing to send (${consent.error.message})`)
    if (((consent.data ?? []) as Array<{ consented?: boolean | null; consent_source?: string | null; evidence?: Record<string, unknown> | null }>).some((row) => !isStaffAttestationRow(row))) return null
    const inbound = r.table === 'contacts'
      ? await supabase.from('messages').select('id').eq('brokerage_id', params.brokerageId).eq('contact_id', r.id).eq('direction', 'inbound').in('type', PRIVATE_INBOUND_MESSAGE_TYPES).limit(1)
      : await supabase.from('lead_conversation_history').select('id').eq('brokerage_id', params.brokerageId).eq('lead_id', r.id).eq('direction', 'inbound').in('channel', PRIVATE_INBOUND_LEAD_CHANNELS).limit(1)
    if (inbound.error) return refuse(`the record of messages from this person is unreadable — refusing to send (${inbound.error.message})`)
    if ((inbound.data ?? []).length > 0) return null
  }

  // (b) for a send that names its record: the same address held by ANOTHER record of this tenant that is not an inference.
  if (namedHolders.length > 0) {
    const found = await tenantHoldersOf(supabase, params.brokerageId, field, address)
    if (found.error) return refuse(`the tenant's other records for this address are unreadable — refusing to send (${found.error})`)
    const namedIds = new Set(named.map((r) => `${r.table}:${r.id}`))
    if (found.rows.some((h) => !namedIds.has(`${h.table}:${h.id}`) && !inferredStamp(h))) return null
  }

  const stamp = inferredStamp(inferred[0])
  const source = typeof stamp?.source === 'string' ? stamp.source : 'a provider'
  const what = field === 'email' ? 'e-mail address' : field === 'phone' ? 'phone number' : 'mailing address'
  return refuse(
    `this ${what} reached the tenant only through an inference (a ${source} match on a public handle, stamped person.identity_inferred) — ` +
    `no automated outreach on the inference alone until the person identifies themselves (a form, a sign-up, a reply) or the tenant holds the same ${what} from another source`,
  )
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * THE RESULT OF A CONSENT WITHDRAWAL. It used to be `void`.
 *
 * `addSuppression` performs THREE writes and, until this change, destructured
 * NONE of them and returned `Promise<void>`. supabase-js RESOLVES a refusal —
 * it does not throw — so every refusal these three writes could produce was
 * discarded and every caller was told the same thing a landed suppression tells
 * them: nothing at all.
 *
 * That is not an abstract fault. It is the mechanism recorded in
 * app/api/unsubscribe/route.ts:29-42: the route passed `contacts.contact_id`
 * where `contact_suppression_list.contact_id` is a FOREIGN KEY onto
 * `contacts(id)`, the insert was refused for FK violation, the refusal vanished
 * here, and the endpoint returned `{ success: true }` to a person it had not
 * unsubscribed. The `contacts` update had the mirror fault — `.eq('id', <the
 * other uuid>)` matches ZERO rows, which supabase-js also reports as success —
 * so this function reported a landed opt-out while writing nothing anywhere.
 *
 * What is being swallowed is a CONSENT WITHDRAWAL, so "we could not tell" and
 * "we did it" must never be the same value. Hence:
 *   · `suppressed` is true ONLY when the suppression-list row is known to exist;
 *   · `contactFlagsUpdated` distinguishes "not attempted" (null, no contactId)
 *     from "refused / matched no row" (false) — the zero-rows case is checked by
 *     selecting the updated ids back, because a zero-row UPDATE is not an error;
 *   · `errors` carries every refusal in write order, so a caller can log the
 *     real reason instead of guessing.
 *
 * BACKWARD COMPATIBLE by construction: this only widens `void` to a value.
 * Existing `await addSuppression({...})` call sites that ignore the return keep
 * compiling unchanged (verified: lib/direct-mail/mail-unsubscribe.ts:264 is
 * exactly that shape and is another lane's file this wave).
 * ─────────────────────────────────────────────────────────────────────────────
 */
export interface AddSuppressionResult {
  /** TRUE only when the `contact_suppression_list` row is KNOWN to have landed. */
  suppressed: boolean
  /** The suppression row's id, when the insert returned one. */
  suppressionId?: string
  /** null = not attempted (no contactId). true/false = landed / refused-or-missed. */
  contactFlagsUpdated: boolean | null
  /** The `contact_consent_events` audit row. */
  consentEventRecorded: boolean
  /** Every refusal, in write order. Empty iff nothing was refused. */
  errors: string[]
  /** The first refusal, for callers that only want a message. */
  error?: string
}

/**
 * `contact_consent_events.consent_type` — the value per channel.
 *
 * VERIFIED AGAINST THE LIVE CHECK VOCABULARY BEFORE CHOOSING, as required:
 * `contact_consent_events` does NOT appear in scripts/check-vocabularies.ts
 * (the digest-verified cache of every single-column CHECK in public — 434
 * tables / 754 columns, generated 2026-08-19). The column therefore carries NO
 * CHECK constraint; scripts/add-compliance-rail-tables.sql:44 declares it plain
 * `text NOT NULL` and lists example values in a COMMENT, not a constraint. So
 * the vocabulary CAN express mail, and NO MIGRATION IS NEEDED for it.
 *
 * THE DEFECT THIS ENDS: the value was computed as
 *   `params.channel === 'email' ? 'email_unsubscribe' : 'sms_stop'`
 * — a two-way branch over a FOUR-member channel union. A MAIL opt-out and a
 * PHONE/DNC request were both ledgered as `sms_stop`. The compliance ledger is
 * the artefact that has to survive an audit, and it was recording the wrong
 * channel for two of the four channels this module accepts.
 *
 * `email_unsubscribe` and `sms_stop` are kept as the spellings they already are
 * — live rows carry them — and the two missing channels are added rather than
 * the whole vocabulary being restyled, so no existing ledger row is orphaned by
 * a rename. (lib/kernel/crm.ts spelled sms `sms_opt_out`; that function never
 * ran, so it wrote no rows and there is nothing to reconcile — see the tombstone
 * there.)
 */
const CONSENT_TYPE_BY_CHANNEL: Record<SuppressionChannel, string> = {
  email: 'email_unsubscribe',
  sms:   'sms_stop',
  phone: 'phone_opt_out',
  mail:  'mail_opt_out',
}

/**
 * Add a contact to the suppression list and update the contact row.
 * Called by the unsubscribe route, the SMS STOP handler, and the direct-mail
 * opt-out applier.
 *
 * RETURNS A RESULT — see AddSuppressionResult above. Callers MUST check it
 * before telling a person they have been suppressed.
 */
export async function addSuppression(params: {
  brokerageId: string
  contactId?: string | null
  email?: string | null
  phone?: string | null
  channel: SuppressionChannel
  reason: string
  source: string   // 'email_footer' | 'sms_stop' | 'manual' | 'admin'
}, opts: {
  /** Wave 148: the client the three writes ride (the caller's service client; an in-memory client in a proof). */
  client?: SuppressionClient
  /** Wave 148: false when the caller ALREADY wrote the contact's opt-out flags in the same act (lib/ai-isa/opt-out-writer.ts
   *  writeOptOut) — only the list row and the ledger row are written here. Default true (unchanged). */
  writeContactFlags?: boolean
  /** LV-COMMS: a number-keyed STOP delivered again adds no second row (same brokerage, channel and number). */
  idempotent?: boolean
} = {}): Promise<AddSuppressionResult> {
  const supabase: any = opts.client ?? createServiceClient()
  const now = new Date().toISOString()
  const errors: string[] = []

  if (opts.idempotent && params.phone && !params.contactId) {
    const { data: had, error: hadError } = await supabase.from('contact_suppression_list').select('id')
      .eq('brokerage_id', params.brokerageId).eq('channel', params.channel).eq('phone', params.phone).limit(1).maybeSingle()
    if (!hadError && had?.id) return { suppressed: true, contactFlagsUpdated: null, errors: [] } as unknown as AddSuppressionResult
  }

  // ── WRITE 1 — the suppression-list row. This is the one `checkSuppression`
  //    reads, so it is the one that decides whether the opt-out BINDS.
  const { data: inserted, error: insertError } = await supabase
    .from('contact_suppression_list')
    .insert({
      brokerage_id:      params.brokerageId,
      contact_id:        params.contactId ?? null,
      email:             params.email ?? null,
      phone:             params.phone ?? null,
      channel:           params.channel,
      suppression_reason: params.reason,
      source:            params.source,
      created_at:        now,
    })
    .select('id')
    .maybeSingle()

  if (insertError) {
    console.error('[addSuppression] suppression row REFUSED:', insertError.message)
    errors.push(`contact_suppression_list: ${insertError.message}`)
  }
  const suppressed = !insertError && !!inserted?.id

  // ── WRITE 2 — the contact's own opt-out flags.
  let contactFlagsUpdated: boolean | null = null
  if (params.contactId && opts.writeContactFlags !== false) {
    const updates: Record<string, unknown> = { updated_at: now }
    if (params.channel === 'email') {
      updates.email_unsubscribed    = true
      updates.email_unsubscribed_at = now
      updates.email_opt_out         = true   // keep legacy in sync
    }
    if (params.channel === 'sms') {
      updates.sms_unsubscribed    = true
      updates.sms_unsubscribed_at = now
      updates.sms_opt_out         = true
    }
    if (params.channel === 'phone') {
      updates.call_stop_flag = true
      // `dnc_status` and `phone_opt_out` were NOT written. `checkSuppression`
      // reads dnc_status, and lib/lead-intent/lead-opt-out.ts + the AI-ISA
      // opt-out processor both key phone on `phone_opt_out`. Writing one of
      // three left the other two readers seeing a contact who never objected.
      updates.dnc_status     = true
      updates.phone_opt_out  = true
    }
    if (params.channel === 'mail') {
      // 'mail' had NO arm here at all — a direct-mail opt-out updated no contact
      // flag whatsoever. `direct_mail_opt_out` is the flag the two live mail
      // senders actually gate on (app/actions/ai-isa/engage-contact.ts:492 and
      // :612, app/api/cron/farm-mail-weekly), so a person who opted out of mail
      // kept receiving mail from both of them.
      updates.direct_mail_opt_out = true
    }

    // `.eq('id', …)` and NOTHING ELSE. `contacts.id` is the primary key, so it
    // already identifies exactly one row in exactly one tenant; adding a
    // brokerage predicate here cannot narrow a PK lookup and can only turn a
    // legitimate opt-out into a zero-row miss when the caller's brokerageId and
    // the contact's disagree. The caller resolved this id; we honour it.
    //
    // `.select('id')` is the point: a zero-row UPDATE is NOT an error in
    // PostgREST. Without reading the affected rows back, `.eq('id', <a uuid
    // that matches nobody>)` — the exact defect app/api/unsubscribe/route.ts
    // documents — is indistinguishable from a successful write.
    const { data: touched, error: updateError } = await supabase
      .from('contacts')
      .update(updates)
      .eq('id', params.contactId)
      .select('id')

    if (updateError) {
      console.error('[addSuppression] contact flag update REFUSED:', updateError.message)
      errors.push(`contacts: ${updateError.message}`)
      contactFlagsUpdated = false
    } else if (!Array.isArray(touched) || touched.length === 0) {
      console.error(
        `[addSuppression] contact flag update matched NO ROW for contacts.id=${params.contactId} — ` +
          'the id is not a contacts primary key (contacts.contact_id is a DIFFERENT uuid)',
      )
      errors.push(`contacts: update matched no row for id ${params.contactId}`)
      contactFlagsUpdated = false
    } else {
      contactFlagsUpdated = true
    }
  }

  // ── WRITE 3 — the consent ledger row. This is the audit artefact.
  const { error: consentError } = await supabase.from('contact_consent_events').insert({
    contact_id:     params.contactId ?? null,
    brokerage_id:   params.brokerageId,
    consent_type:   CONSENT_TYPE_BY_CHANNEL[params.channel],
    consent_text:   `${params.source}: ${params.reason}`,
    consent_source: params.source,
    consented:      false,   // opt-out
    created_at:     now,
  })
  if (consentError) {
    console.error('[addSuppression] consent event REFUSED:', consentError.message)
    errors.push(`contact_consent_events: ${consentError.message}`)
  }

  return {
    suppressed,
    ...(inserted?.id ? { suppressionId: inserted.id as string } : {}),
    contactFlagsUpdated,
    consentEventRecorded: !consentError,
    errors,
    ...(errors.length > 0 ? { error: errors[0] } : {}),
  }
}
