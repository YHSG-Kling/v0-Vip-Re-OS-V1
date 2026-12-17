// POST /api/widget/capture-lead
// Called by the widget client when the visitor submits the capture form
// (name / email / phone / intent). Phone provided = TCPA consent; email needs its OWN ticked box
// (email_consent — wave 104, lane 104E) or the submission is refused.
// Creates/merges a contact record (never a lead) and assigns agent from session
// or brokerage primary fallback. Updates chat_session.capture_state → 'captured'.
//
// TOMBSTONE (lane 86C, orphan doctrine §1.1): /api/widget/capture — this route's public twin,
// kept for waves only because "an off-repo caller cannot be disproved" — is DELETED on the
// owner's ruling (2026-09-27: "this platform os has not yet been pushed in production", so no
// deployed integration can exist). Everything it had that this survivor lacked was merged here
// first: the consent audit row, the CONTACT_CAPTURED lifecycle event and the fail-closed
// session read (lane M3), and the agents-class owner below (86C). An OFF-SITE form — the
// capability an external twin would have served — is the 85E lead-magnet embed:
// lib/lead-magnets/embed-snippet.ts posting to app/api/lead-magnets/submissions/route.ts.

import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'
import { captureConsentedContact, resolveCapturedLanguage, consentGrantsFromComponent, resolveConsentBrand } from '@/lib/contact-pipeline/contact-capture'
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { KernelEvent } from '@/lib/kernel/events'

// The widget capture label, verbatim (C8 wording hash). A change to the label is a new version here.
const WIDGET_CONSENT_TEXT = 'I agree to receive emails about my real estate needs. Adding a phone number means you also agree to calls or texts.'
const WIDGET_CONSENT_VERSION = 'chat_widget:v1'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const {
      session_token,
      first_name,
      last_name,
      email,
      phone,
      intent_type,
      notes,
      tcpa_consent,
      email_consent,
      visitor_id,
    }: {
      session_token: string
      first_name?: string | null
      last_name?: string | null
      email?: string | null
      phone?: string | null
      intent_type?: 'buyer' | 'seller' | 'unknown'
      notes?: string | null
      tcpa_consent?: boolean
      /** THE SEPARATE EMAIL-CONSENT BOX (wave 104, lane 104E; owner answer 1, 2026-10-05). The phone consent of a cached
       *  pre-148 widget is its explicit `tcpa_consent === true` tick (never a phone number alone); this is the email channel's own
       *  consent. FAIL CLOSED: an email arrives only with `email_consent === true` (a ticked box, never a
       *  default) — otherwise the submission is refused (422) and no contact, artifact or signal is written. */
      email_consent?: boolean
      /** THE ONE CONSENT COMPONENT's submission (C15 — wave 148, lane 148B). Present → it is the consent record (the wording
       *  re-rendered here); the legacy email box / phone rule apply only to a cached pre-148 widget. */
      consent?: unknown
      /** The widget's tracking cookie (vip_visitor_id) — the behavioral signal /api/track/visitor
       *  opened for this visitor. With it, the consent artifact written below also lets the ONE
       *  capture door stamp the consented email onto that signal and fire the identify loop
       *  (wave 103, lane 103D; m706). Optional: an older embed sends none and loses nothing else. */
      visitor_id?: string | null
    } = body

    if (!session_token) {
      return NextResponse.json({ error: 'session_token required' }, { status: 400 })
    }

    if (!email && !phone) {
      return NextResponse.json({ error: 'email or phone required' }, { status: 422 })
    }
    // Fail closed (CLAUDE.md §4): an email without its own ticked consent box is refused BEFORE any write.
    const emailConsentGiven = email_consent === true
    const hasC15 = body.consent !== undefined && body.consent !== null
    if (!hasC15 && email && !emailConsentGiven) {
      return NextResponse.json({ error: 'email_consent required when an email is provided' }, { status: 422 })
    }

    const supabase = createServiceClient()

    // ── Validate session ──────────────────────────────────────────────────
    // MERGED FROM THE SIBLING DOOR (§1.1 — /api/widget/capture, the unaddressed
    // twin of this wired route): read the ERROR before reading the absence.
    // supabase-js RESOLVES a refused read (CLAUDE.md §3), so without this a DB
    // refusal was byte-identical to "made-up token" and answered 403 for what
    // is really an outage. The twin also carried the consent audit row and the
    // CONTACT_CAPTURED lifecycle event this route was missing — both merged
    // below, so the wired door is no longer the poorer of the two.
    const { data: session, error: sessionError } = await supabase
      .from('chat_sessions')
      .select('id, brokerage_id, agent_id, status')
      .eq('widget_session_token', session_token)
      .maybeSingle()

    if (sessionError) {
      console.error('[Widget/capture-lead] session lookup failed:', sessionError.message)
      return NextResponse.json(
        { error: 'Capture is temporarily unavailable' },
        { status: 503 },
      )
    }
    if (!session || session.status === 'closed') {
      return NextResponse.json({ error: 'Invalid or closed session' }, { status: 403 })
    }

    // ── captureContact — dedup → merge/create → enrich → score ───────────
    // Widget form fill constitutes TCPA consent.
    // agentUserId from session; captureContact will resolve brokerage primary if null.
    // CONSENT IS NEVER FABRICATED (wave 148 — ruling 3). TOMBSTONE: `tcpa_consent !== false` read a MISSING field as a TCPA
    // consent ("default true"). A phone consent is now what the visitor ticked: a C15 box, or (a cached pre-148 widget) the
    // label's own phone rule with `tcpa_consent === true` — never an absent field.
    const widgetBrand = await resolveConsentBrand(supabase, { agentId: null, brokerageId: session.brokerage_id })
    const widgetC15 = consentGrantsFromComponent(body.consent, { door: 'chat_widget', brandName: widgetBrand, provided: { email: !!email, phone: !!phone } })
    if (hasC15 && !widgetC15.submission?.service_delivery) {
      return NextResponse.json({ error: 'Please tick the first consent box (the service follow-up) so we can follow up.' }, { status: 422 })
    }
    const widgetConsents = widgetC15.submission
      ? widgetC15.grants
      : [
          { family: 'phone' as const, given: tcpa_consent === true, text: WIDGET_CONSENT_TEXT, textVersion: WIDGET_CONSENT_VERSION },
          { family: 'email' as const, given: !!email && emailConsentGiven, text: WIDGET_CONSENT_TEXT, textVersion: WIDGET_CONSENT_VERSION },
        ]
    const consentGiven = widgetConsents.some((g) => g.family === 'phone' && g.given)
    const consentNow = new Date().toISOString()

    // ── C8 (wave 147, lane 147A — owner ruling 1): the consented submission → CONTACT + consent record + arbiter ─────
    // The two boxes are two consent grants on ONE contract (the merged /api/widget/capture artifacts, wave 104E): the email box,
    // and the phone rule ("adding a phone number means you also agree to calls or texts" — the label's own words). The wording is
    // the label the visitor saw (app/widget/[brokerageSlug]/widget-chat-client.tsx, widget-capture-consent), hashed on the record.
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null
    const userAgent = req.headers.get('user-agent') ?? null
    const intake = await captureConsentedContact({
      brokerageId: session.brokerage_id,
      // chat_sessions.agent_id is an AGENTS id (FK agents(id), live) — the agents-class contract (CLAUDE.md §3).
      ownerAgentId: session.agent_id ?? null,
      source: 'website_widget',
      first_name: first_name ?? null,
      last_name: last_name ?? null,
      email: email ?? null,
      phone: consentGiven ? (phone ?? null) : null,
      preferred_channel: consentGiven ? 'phone' : 'email',
      rawPayload: { session_token, intent_type, notes },
      // TIER 3 OF resolveContactLanguage — THE ONE resolver (§6).
      language: resolveCapturedLanguage(null, req.headers.get('accept-language')),
      consents: widgetConsents,
      intake: {
        channel: 'chat_widget', sourceUrl: '/api/widget/capture-lead',
        evidence: { ...widgetC15.evidence, ...(widgetC15.wordingHash ? { wording_hash: widgetC15.wordingHash } : {}), chat_session_id: session.id, ip, user_agent: userAgent, intent_type: intent_type ?? null },
        formOwner: { table: 'chat_sessions', id: session.id },
      },
    })
    if (!intake.ok || !intake.contactId) {
      return NextResponse.json({ error: intake.reason ?? 'Capture failed' }, { status: intake.refused === 'not_identifiable' ? 400 : 500 })
    }
    const contactId = intake.contactId
    const action = intake.replay ? 'merged' : (intake.action ?? 'merged')
    if (consentGiven && !intake.consentEventIds.phone) console.warn('[Widget/capture-lead] TCPA consent artifact not recorded (contact already captured)')
    const emailConsentEventId = intake.consentEventIds.email
    if (email && emailConsentGiven && !emailConsentEventId) console.warn('[Widget/capture-lead] email consent artifact not recorded (contact already captured; visitor email NOT stamped)')

    // ── CONSENTED EMAIL CAPTURE on the visitor's behavioral signal (wave 103, lane 103D; m706) ──
    // The SAME door as the tracking pixel: trackBehavior (the behavioral_signals writer) takes the
    // EMAIL artifact persistContactConsent just wrote — by id, read back in this tenant — and stores
    // the email on the visitor's signal, then the identify loop links the signal to the contact
    // captured above. Keyed on the EMAIL artifact only (104E): the TCPA artifact is phone consent and
    // no longer stands in for it. No artifact (refused ledger write) or no visitor id → nothing is
    // stored; the capture itself is already done and is never gated on this.
    if (emailConsentEventId && email && typeof visitor_id === 'string' && visitor_id.trim()) {
      try {
        const { trackBehavior } = await import('@/lib/lead-intelligence/track-behavior')
        const tracked = await trackBehavior({
          visitor_id: visitor_id.trim(),
          page_visited: '/api/widget/capture-lead',
          time_spent: 0,
          action_taken: 'widget_capture_form',
          ip_address: ip ?? undefined,
          user_agent: userAgent ?? undefined,
          brokerage_id: session.brokerage_id,
          email_capture: { email, consent_event_id: emailConsentEventId },
        })
        const ec = (tracked as { emailCapture?: { stored: boolean; reason?: string } }).emailCapture
        if (!tracked.success || (ec && !ec.stored)) console.warn(`[Widget/capture-lead] visitor email not stamped on the signal: ${(tracked as { error?: string }).error ?? ec?.reason ?? 'unknown'}`)
      } catch (e) {
        console.warn('[Widget/capture-lead] visitor signal capture threw (contact already captured):', e instanceof Error ? e.message : String(e))
      }
    }

    // ── Update session with contact_id and capture state ─────────────────
    await sentinelWrite(supabase, supabase
      .from('chat_sessions')
      .update({
        capture_state: 'captured',
        contact_id: contactId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', session.id), { table: "chat_sessions", flow: "chat_sessions_write", reason: "session capture-state stamp; the contact is already captured" })

    // ── Emit lifecycle event (merged from /api/widget/capture) ────────────
    // The kernel's CONTACT_CAPTURED consumers (notification engine, timeline)
    // saw captures from every other intake but not from the wired widget door.
    await sentinelWrite(
      supabase,
      supabase.from('lifecycle_events').insert({
        brokerage_id: session.brokerage_id,
        entity_type: 'contact',
        entity_id: contactId,
        event_type: KernelEvent.CONTACT_CAPTURED,
        metadata: { source: 'website_widget', action },
      }),
      {
        table: 'lifecycle_events',
        flow: 'widget_capture_lifecycle_event',
        brokerageId: session.brokerage_id,
        reason:
          'the contact and its session link are already written; a lifecycle row must not turn a captured lead into a 500 the visitor sees',
      },
    )

    // ── Log activity note if provided ─────────────────────────────────────
    if (notes) {
      await sentinelWrite(
        supabase,
        supabase.from('activities').insert({
          activity_type: 'widget_capture',
          contact_id: contactId,
          brokerage_id: session.brokerage_id,
          title: 'Widget lead capture',
          description: notes,
        }),
        {
          table: 'activities',
          flow: 'widget_capture_note',
          brokerageId: session.brokerage_id,
          reason:
            "this is a PUBLIC widget endpoint and the contact plus the chat_sessions link are already written above; a note row must not turn a captured lead into a 500 the visitor sees",
        },
      )
    }

    return NextResponse.json({ success: true, contact_id: contactId, action })
  } catch (err: any) {
    console.error('[Widget/capture-lead] Unhandled error:', err?.message)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
