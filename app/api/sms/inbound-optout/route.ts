import { NextRequest, NextResponse } from 'next/server'
import { fileUnsavedStop, raiseStopToConfirm } from '@/lib/ai-isa/opt-out-writer'
import { PLATFORM_REMOVAL_LINE } from '@/lib/communication/call-disclosures'
import { createServiceClient } from '@/lib/supabase/service'
import { addSuppression } from '@/lib/kernel/compliance/check-suppression'
import { validateTwilioSignature } from '@/lib/voice/twilio-voice'
import { recordPlatformStop, stopTenantsFor, twilioTokenCandidates } from '@/lib/voice/sms-inbound'
import { detectOptOutIntent, stopRequestChannels } from '@/lib/ai-isa/opt-out-utils'
import { processOptOutFromVerifiedInbound } from '@/lib/ai-isa/opt-out-writer'

/**
 * app/api/sms/inbound-optout/route.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Receives inbound SMS webhooks from Twilio or similar providers.
 * Detects STOP keywords per TCPA/CTIA rules and immediately suppresses
 * the phone number from future SMS sends.
 *
 * CTIA recognized STOP keywords: STOP, STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT
 *
 * ── NOT THE CANONICAL INBOUND SMS INGRESS — KEPT, ADJUDICATED UNRESOLVED ────
 * (Webhook-currency adjudication 2026-08-27, provider console unreachable.)
 * The SmsUrl this platform actually binds on every provisioned tenant number is
 * /api/providers/inbound (set at lib/voice/inbound-number-binding.ts:96, described as the
 * one messaging rail in lib/kernel/manager-registry.ts). That route PROVABLY
 * handles STOP end-to-end: it verifies the Twilio signature against the OWNING
 * SUBACCOUNT's token, resolves the tenant from the CALLED number, captures an
 * unknown texter as a contact, and runs detectOptOutIntent →
 * app/actions/ai-isa/process-opt-out.ts, whose contact-flag writes are the
 * flag arm lib/kernel/compliance/check-suppression.ts reads; lead STOPs are
 * bound to contact_suppression_list via its step 8c. NOTHING here is missing
 * there, so no merge was needed in that direction.
 *
 * WHY THIS FILE IS NOT DELETED (CLAUDE.md §1: prove reachability or write
 * "unresolved"): a Twilio number has exactly ONE SmsUrl, and this URL may
 * still be pasted into a console for a number this repo's provisioning never
 * touched. We cannot see the console from here, so reachability is UNRESOLVED
 * — and a STOP that 404s is a TCPA defect, so this fails toward keeping the
 * route. Twilio-side research (support.twilio.com "Twilio support for opt-out
 * keywords", verified 2026-08-27): Twilio itself block-lists STOP/UNSUBSCRIBE/
 * etc. (plus REVOKE/OPTOUT since the 2025-04-29 FCC ruling) and STILL passes
 * the message to the webhook, sending its own confirmation reply — so the
 * TwiML reply below is belt-and-braces, and the app-side suppression writes
 * here remain the part only we can do.
 *
 * INTEGRATOR SELF-HEAL STEP (the owner's "research the latest path" ruling):
 * audit the Twilio console — every number's SmsUrl should be the canonical
 * /api/providers/inbound published by lib/providers/webhook-contract.ts; once
 * NO number points here, delete this route with a tombstone naming
 * app/api/providers/inbound/route.ts. Until that audit, this route is carried
 * in the webhook contract as a compat duplicate of the canonical ingress.
 *
 * ── WHY THE SIGNATURE CHECK BELOW EXISTS ────────────────────────────────────
 * It had NO caller authentication at all. The handler runs on the service client
 * and matched contacts by phone ACROSS EVERY BROKERAGE, so an unauthenticated
 * POST of `From=<any phone>&Body=STOP` suppressed that person in every tenant
 * that had them — a cross-tenant write and a denial-of-communication vector, and
 * the TwiML reply told the victim it had happened. The gate is the same one the
 * canonical ingress uses (subaccount token resolved by the To number, master env
 * token as fallback) so a request Twilio really signed still passes here.
 */

// TOMBSTONE (wave 148, lane 148B — CLAUDE.md §6, C16): this route's own STOP_KEYWORDS regex (stop|stopall|unsubscribe|cancel|
// end|quit — no "revoke", no "opt out") was a second revocation vocabulary beside the survivor. It reads THE one list now:
// lib/ai-isa/opt-out-utils.ts detectOptOutIntent / REVOCATION_KEYWORDS (the carrier keywords + the FCC 2024 revocation words).

const STOP_UNSAVED_REPLY = 'We received your request but could not confirm it was saved. A team member will confirm it.'

/** A refused STOP write: say a team member will confirm it only when the exception is on file; otherwise answer 503. */
async function stopNotSaved(svc: ReturnType<typeof createServiceClient>, tenants: string[], phone: string, why: string): Promise<NextResponse> {
  const filed = await Promise.all(tenants.map((brokerageId) => fileUnsavedStop(svc, { brokerageId, phone, why })))
  if (!filed.every(Boolean)) return NextResponse.json({ error: 'Could not record opt-out' }, { status: 503 })
  return new NextResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Message>${STOP_UNSAVED_REPLY}</Message></Response>`, { status: 200, headers: { 'Content-Type': 'text/xml' } })
}

const PERSON_WILL_CONFIRM_REPLY = 'We received your request. A team member will confirm it.'

const STOP_REPLY =
  'You have been successfully unsubscribed. You will receive no more messages from this number. Reply START to re-subscribe.'

export async function POST(req: NextRequest) {
  try {
    const body = await req.text()
    const params = new URLSearchParams(body)

    const from    = params.get('From')    ?? params.get('from')
    const msgBody = params.get('Body')    ?? params.get('body') ?? ''
    const to      = params.get('To')      ?? params.get('to')   ?? ''

    if (!from) {
      return NextResponse.json({ error: 'Missing From number' }, { status: 400 })
    }

    // ── Caller verification (X-Twilio-Signature) ────────────────────────────
    // Signed over the exact form params Twilio POSTed, so the object is built
    // from the parsed body rather than from the three fields read above.
    const signedParams: Record<string, string> = {}
    for (const [k, v] of params.entries()) signedParams[k] = v

    const signature = req.headers.get('x-twilio-signature')
    const svcForAuth = createServiceClient()
    const tokens = await twilioTokenCandidates(svcForAuth, signedParams)
    if (tokens.length === 0) {
      console.error('[sms-optout] no Twilio auth token available for To=%s — refusing', to)
      return NextResponse.json({ error: 'Not configured' }, { status: 503 })
    }
    if (!tokens.some((t) => validateTwilioSignature(t, req.url, signedParams, signature))) {
      console.warn('[sms-optout] invalid X-Twilio-Signature for To=%s — refused', to)
      return new NextResponse('invalid signature', { status: 403 })
    }


    const optOut = detectOptOutIntent(msgBody)
    if (!optOut.isOptOut || optOut.confidence !== 'high') {
      return NextResponse.json({ success: true, action: 'pass_through' })
    }

    // STOP keyword detected — suppress immediately
    const supabase = createServiceClient()

    // C16 — ONE WRITER (wave 148, lane 148B). The STOP is written through the ONE opt-out writer (lib/ai-isa/opt-out-writer.ts
    // processOptOutFromVerifiedInbound → writeOptOut: the contact's flags for every channel the word revokes — a bare STOP is
    // channel "all", the survivor's ruling — AND, since wave 148, one contact_suppression_list row per channel keyed by the
    // contact and the number). TOMBSTONE: this route used to suppress SMS ONLY through its own addSuppression loop, matched
    // contacts in EVERY tenant by an exact `phone.eq.<raw>` (a stored "(555) 123-4567" never matched the carrier's
    // "+15551234567"), so the same STOP left email / calls / mail open and missed reformatted numbers. Now: the tenant that owns
    // the To number (resolveTenantByOwnNumber) when it resolves, every contact of it whose phone_digits match the sender.
    const fromDigits = from.replace(/\D/g, '')
    const ten = fromDigits.length === 11 && fromDigits.startsWith('1') ? fromDigits.slice(1) : fromDigits
    const digitForms = ten.length === 10 ? [ten, `1${ten}`] : [fromDigits]
    // LV-COMMS 2c: ONLY the tenants this number is or was of — never every tenant that happens to know the sender.
    let tenants: string[]
    try { tenants = await stopTenantsFor(supabase, to) }
    catch (e) {
      console.error('[sms-optout] number lookup refused:', (e as Error).message)
      return NextResponse.json({ error: 'Could not process opt-out' }, { status: 503 })
    }
    if (tenants.length === 0) {
      const { data: numberOwner, error: numberOwnerError } = await supabase
        .from('phone_number_events').select('brokerage_id').eq('phone_number', to).not('brokerage_id', 'is', null)
        .order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (numberOwnerError) {
        console.error('[sms-optout] number-owner lookup refused:', numberOwnerError.message)
        return NextResponse.json({ error: 'Could not process opt-out' }, { status: 503 })
      }
      if (numberOwner?.brokerage_id) tenants = [numberOwner.brokerage_id as string]
    }
    if (tenants.length === 0) {
      // The platform's own number: recorded on the platform list. Anything else is nobody's, and no success is claimed.
      const added = await recordPlatformStop(to, from, msgBody)
      if (added?.forPerson) return new NextResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Message>${PERSON_WILL_CONFIRM_REPLY}</Message></Response>`, { status: 200, headers: { 'Content-Type': 'text/xml' } })
      if (added?.added) return new NextResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Message>${STOP_REPLY}</Message></Response>`, { status: 200, headers: { 'Content-Type': 'text/xml' } })
      if (added) return NextResponse.json({ error: 'Could not record opt-out' }, { status: 503 })
      console.warn(`[sms-optout] STOP from ${from} to unattributable number ${to} — not suppressed`)
      return new NextResponse(`<?xml version="1.0" encoding="UTF-8"?><Response></Response>`, { status: 200, headers: { 'Content-Type': 'text/xml' } })
    }

    let contactsQuery = supabase.from('contacts').select('id, brokerage_id, phone').in('phone_digits', digitForms)
    contactsQuery = contactsQuery.in('brokerage_id', tenants)
    const { data: contacts, error: contactsError } = await contactsQuery
    if (contactsError) {
      console.error('[sms-optout] contact lookup refused:', contactsError.message)
      return NextResponse.json({ error: 'Could not process opt-out' }, { status: 503 })
    }
    // WAVE 150 (lane 150U): an OPEN LEAD's STOP is written to the lead too (a converted lead's contact is matched above).
    let openLeadsQuery = supabase.from('leads').select('id, brokerage_id').in('phone_digits', digitForms).is('contact_id', null)
    openLeadsQuery = openLeadsQuery.in('brokerage_id', tenants)
    const { data: openLeads, error: openLeadsError } = await openLeadsQuery
    if (openLeadsError) {
      console.error('[sms-optout] open-lead lookup refused:', openLeadsError.message)
      return NextResponse.json({ error: 'Could not process opt-out' }, { status: 503 })
    }

    const rawMessage = `STOP keyword received: "${msgBody.trim().slice(0, 200)}"`
    // An e-mail or mail ask never touches the number's texts and calls.
    const channels = optOut.channel === 'email' || optOut.channel === 'direct_mail' ? [] : stopRequestChannels(msgBody).filter((c): c is 'sms' | 'phone' => c === 'sms' || c === 'phone')
    const messageRef = params.get('MessageSid')
      const results = [] as Array<{ success: boolean; error?: string; listSynced?: boolean }>
      for (const l of (openLeads ?? []) as Array<{ id: string; brokerage_id: string }>) {
        results.push(await processOptOutFromVerifiedInbound({ entityType: 'lead', entityId: l.id, brokerageId: l.brokerage_id, channel: optOut.channel, source: 'inbound_sms', rawMessage, messageRef, needsConfirmation: optOut.ambiguous }))
      }
      for (const c of (contacts ?? []) as Array<{ id: string; brokerage_id: string }>) {
        results.push(await processOptOutFromVerifiedInbound({ entityType: 'contact', entityId: c.id, brokerageId: c.brokerage_id, channel: optOut.channel, source: 'inbound_sms', rawMessage, messageRef, needsConfirmation: optOut.ambiguous }))
      }
    const refused = results.filter((r) => !r.success)
    if (refused.length > 0) {
      console.error(`[sms-optout] ${refused.length}/${results.length} STOP suppression(s) REFUSED for ${from}:`, refused.map((r) => r.error ?? 'unknown').join(' | '))
      return stopNotSaved(supabase, tenants, from, refused.map((r) => r.error ?? 'unknown').join(' | '))
    }
    const unsynced = results.filter((r) => r.listSynced === false).length
    if (unsynced > 0) console.error(`[sms-optout] ${unsynced} STOP(s) landed on the flags but NOT on the suppression list — number-only sends may not see them`)

    // A tenant of this number with no record of the sender: the number-keyed list row IS its suppression.
    const covered = new Set([...(contacts ?? []), ...(openLeads ?? [])].map((r: { brokerage_id: string }) => r.brokerage_id))
    for (const brokerageId of tenants.filter((t) => !covered.has(t))) {
      for (const channel of channels) {
        const r = await addSuppression({ brokerageId, phone: from, channel, reason: rawMessage, source: 'sms_stop' }, { idempotent: true })
        if (!r.suppressed) {
          console.error(`[sms-optout] STOP suppression for unknown number ${from} REFUSED:`, r.errors.join(' | ') || '(no error reported)')
          return stopNotSaved(supabase, tenants, from, r.errors.join(' | ') || 'no error reported')
        }
      }
      if (optOut.ambiguous) await raiseStopToConfirm(supabase, { brokerageId, subject: `number:${from}`, words: msgBody, why: 'unclear' })
      // An e-mail or mail ask from a number with no record: we hold no address, so a person finds it. Never claimed.
      if (!channels.length || stopRequestChannels(msgBody).length > channels.length) await raiseStopToConfirm(supabase, { brokerageId, subject: `number:${from}:address`, words: msgBody, why: 'not_written' })
    }

    // Return Twilio-compatible TwiML response. The words name only what was saved.
    const words = channels.length ? STOP_REPLY : covered.size === 0 ? PLATFORM_REMOVAL_LINE
      : optOut.channel === 'email' ? 'We have recorded that. We will not email you again.' : 'We have recorded that. We will not mail you again.'
    return new NextResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Message>${words}</Message></Response>`, { status: 200, headers: { 'Content-Type': 'text/xml' } })
  } catch (err: any) {
    console.error('[v0] SMS opt-out handler error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
