// POST /api/track/visitor
//
// BUILT (orphan doctrine §1.2, wave 64C — lead-scraping audit lane).
// app/actions/lead-intelligence.ts::trackBehavior is the file's own documented
// "legitimate public visitor-tracking pixel" (see that file's header, ~L54-58)
// — it writes behavioral_signals/site_activity for an ANONYMOUS visitor on the
// brokerage's OWN website (pages viewed, calculators used, time on page) and
// deliberately takes `brokerage_id` as a plain field rather than from a
// session, because a public pixel has no session. It had ZERO callers anywhere
// in the repo (orphan-export-guard category A) — no route ever reached it.
// This route is the missing HTTP door.
//
// TENANT RESOLUTION reuses lib/widget/resolve-widget-tenant.ts — the same
// brokerage_slug → brokerageId resolver the chat widget's own public session
// mint uses, for the same reason: a public caller must never hand us a
// brokerage_id directly (CLAUDE.md §4 body-supplied-tenant IDOR shape) and get
// it trusted. Reusing it here is a deliberate widening of its use (this is
// SITE ANALYTICS, not the chat widget), not a new tenant-resolution surface —
// stated so the next reader does not mistake it for scope creep. Its
// `widget_enabled` gate doubles, imperfectly, as a general "this brokerage's
// public JS surfaces are on" switch; a brokerage that wants tracking without
// chat is a real future gap, flagged rather than solved here.
//
// No auth beyond that — same posture as /api/widget/session: public-surface
// rate limit + same-origin-when-a-browser-states-it. trackBehavior itself
// still runs its own tenant validation (isValidUUID(brokerage_id)) as a second
// gate — this route just refuses to let that value come from the caller.

import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { checkPublicRateLimit } from "@/lib/security/public-rate-limit"
import { resolveWidgetTenant, widgetCallOriginAllowed } from "@/lib/widget/resolve-widget-tenant"
import { trackBehavior } from "@/lib/lead-intelligence/track-behavior"
// WAVE 159 (lane 159E1): the visitor's website choices (the banner's cookie) and Global Privacy Control — the SAME pure decision
// the banner, the QR scan door and the QR form make.
import { siteChoicesFromCookieHeader, siteTrackingChoices } from "@/lib/kernel/compliance/consent-component"
import { readGpcSignal } from "@/lib/lead-intelligence/visitor-identity-resolver"

/**
 * WAVE 156 (lane 156F) — THE HIT IS BOUND TO THE TENANT'S OWN WIDGET PAGE. The slug is a PUBLIC handle, and
 * widgetCallOriginAllowed lets a call with NO Origin through (curl) — so anyone could name any widget-enabled tenant's
 * slug and post a visit (IP, pages, an email) into it. The one real caller is the widget page this app serves for that
 * tenant, app/widget/[brokerageSlug]/widget-chat-client.tsx, which posts same-origin from `/widget/<slug>`. So a hit is
 * accepted only when a browser stamped an Origin (it must be this app — checked by widgetCallOriginAllowed) AND the
 * Referer is that tenant's own widget page, `/widget/<the same slug>`. Anything else is refused before any write.
 * PURE — the proof (scripts/wave156-f-visitor-truth-guard.ts) drives the route.
 */
function hitIsFromTenantWidget(req: NextRequest, slug: unknown): boolean {
  if (typeof slug !== "string" || !slug.trim()) return false
  if (!req.headers.get("origin")) return false
  const referer = req.headers.get("referer")
  if (!referer) return false
  try {
    const path = new URL(referer).pathname.replace(/\/+$/, "")
    return path === `/widget/${encodeURIComponent(slug.trim())}` || path === `/widget/${slug.trim()}`
  } catch {
    return false
  }
}

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown"
    const verdict = checkPublicRateLimit("track-visitor", ip, { limit: 60, windowMs: 60_000 })
    if (!verdict.allowed) {
      return NextResponse.json(
        { error: "Too many events from this connection — try again shortly." },
        { status: 429, headers: { "Retry-After": String(verdict.retryAfterSeconds) } },
      )
    }

    if (!widgetCallOriginAllowed(req)) {
      return NextResponse.json({ error: "This event cannot be recorded from here." }, { status: 403 })
    }

    const body = await req.json()
    const {
      brokerage_slug,
      visitor_id,
      page_visited,
      time_spent,
      action_taken,
      search_terms,
      calculator_inputs,
      email,
      tcpa_consent,
      tcpa_consent_text,
    }: {
      brokerage_slug: string
      visitor_id: string
      page_visited: string
      time_spent: number
      action_taken?: string
      search_terms?: string[]
      calculator_inputs?: unknown
      /** CONSENTED EMAIL CAPTURE (wave 103, lane 103D; m706): an email the visitor typed on the
       *  tracked page. Stored ONLY when `tcpa_consent === true` — the ticked box becomes a
       *  contact_consent_events artifact through the one consent writer first; a bare email with
       *  no box stores nothing (trackBehavior → captureConsentedVisitorEmail, fail closed). */
      email?: string | null
      tcpa_consent?: boolean
      tcpa_consent_text?: string | null
    } = body

    if (!hitIsFromTenantWidget(req, brokerage_slug)) {
      return NextResponse.json({ error: "This event cannot be recorded from here." }, { status: 403 })
    }

    if (!visitor_id || !page_visited) {
      return NextResponse.json({ error: "visitor_id and page_visited are required" }, { status: 400 })
    }

    // WAVE 159 (lane 159E1) — ANALYTICS OFF RECORDS NO VISIT. A page view is site analytics: when the visitor's analytics choice
    // is off, or the browser sends Global Privacy Control, nothing is written and the page keeps working. The ONE exception is the
    // visitor's own identifying act — an email they typed WITH the consent box ticked — which still goes through the consent door.
    const siteChoice = siteTrackingChoices({ cookieValue: siteChoicesFromCookieHeader(req.headers.get("cookie")), gpc: readGpcSignal(req.headers) })
    const consentedEmail = typeof email === "string" && !!email.trim() && tcpa_consent === true
    if (!siteChoice.analytics && !consentedEmail) {
      return NextResponse.json({ ok: true, recorded: false })
    }

    const supabase = createServiceClient()
    // THE ONLY place brokerage_id comes from for this route — resolved from a
    // public slug, never accepted from the body.
    const resolution = await resolveWidgetTenant(supabase, { brokerageSlug: brokerage_slug })
    if (!resolution.ok) {
      return NextResponse.json({ error: resolution.error }, { status: resolution.status })
    }

    const result = await trackBehavior({
      visitor_id,
      page_visited,
      time_spent: Number(time_spent) || 0,
      action_taken,
      search_terms,
      calculator_inputs,
      ip_address: ip,
      user_agent: req.headers.get("user-agent") ?? undefined,
      brokerage_id: resolution.tenant.brokerageId,
      // The consent flag travels as the visitor set it: ONLY a literal `true` is consent.
      email_capture: typeof email === "string" && email.trim()
        ? { email, consented: tcpa_consent === true, consent_text: tcpa_consent_text ?? null }
        : undefined,
    })

    if (!result.success) {
      return NextResponse.json({ error: (result as { error?: string }).error ?? "not recorded" }, { status: 400 })
    }
    // The capture outcome is reported (stored / not, never the matched contact — this is a public
    // door and the answer must not enumerate a brokerage's contact list).
    const ec = (result as { emailCapture?: { stored: boolean; reason?: string } }).emailCapture
    return NextResponse.json(ec ? { ok: true, email_captured: ec.stored, ...(ec.stored ? {} : { email_capture_reason: ec.reason }) } : { ok: true })
  } catch (error) {
    console.error("[track/visitor] unexpected failure:", error)
    return NextResponse.json({ error: "internal error" }, { status: 500 })
  }
}
