// GET /api/track/pixel
// Query params: b (brokerage_id), a (agent_id), s (session_id), p (page URL)
// RULE: Pixel fire = anonymous visit record only. NOT consent. NOT lead creation.

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

// 1x1 transparent GIF bytes
const TRANSPARENT_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
)

export async function GET(req: NextRequest): Promise<NextResponse> {
  const { searchParams } = req.nextUrl
  const brokerageId = searchParams.get('b') ?? ''
  const agentId     = searchParams.get('a') ?? null
  const sessionId   = searchParams.get('s') ?? ''
  const pageUrl     = searchParams.get('p') ?? ''
  const referrer    = req.headers.get('referer') ?? null

  const utmSource   = searchParams.get('utm_source')   ?? null
  const utmMedium   = searchParams.get('utm_medium')   ?? null
  const utmCampaign = searchParams.get('utm_campaign') ?? null

  // All params required at minimum: b, s
  if (!brokerageId || !sessionId) {
    return new NextResponse(TRANSPARENT_GIF, {
      status: 200,
      headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store' },
    })
  }

  try {
    const supabase = createServiceClient()
    const now = new Date().toISOString()

    // WAVE 156 (lane 156F) — THE HIT IS BOUND TO THE TENANT'S OWN REGISTERED SITE. `b` is a raw brokerage id from the
    // query string; nothing tied it to that tenant's website, so any page (or any script) could write sessions into ANY
    // tenant by naming its id. A hit is now accepted only when the page it fired from — the Referer the browser stamps on
    // the <img> request (Referrer-Policy strict-origin-when-cross-origin sends at least the origin) — is a host the
    // tenant REGISTERED: an ACTIVE verified custom domain or the website it declared (brand settings / brokerage row).
    // The host list is THE one tenant-host reader, lib/marketing/qr-governance.ts loadQrTenantHosts (a refused read
    // yields fewer hosts, i.e. more refusals). No Referer, an unparseable one, or an unregistered host → nothing written.
    const { pageHostRegisteredForTenant, privacySafeVisitUrl } = await import('@/lib/lead-intelligence/visitor-site-binding')
    if (!(await pageHostRegisteredForTenant(supabase, brokerageId, referrer))) {
      return new NextResponse(TRANSPARENT_GIF, { status: 200, headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store' } })
    }
    // WAVE 158 (158J, T56): the stored page and referrer carry no email, phone, contact / lead id or cross-site click id
    // (privacySafeVisitUrl) — an anonymous visit is tenant traffic, not a way to name the visitor.
    const storedPageUrl = privacySafeVisitUrl(pageUrl)
    const storedReferrer = privacySafeVisitUrl(referrer)

    // WAVE 156 (lane 156F) — A SESSION NEVER CHANGES TENANT. This was an `.upsert(…, { onConflict: 'session_id' })`
    // that wrote `brokerage_id: b` on EVERY hit. `session_id` is UNIQUE across the whole table, so a second pixel fire
    // carrying the same session id under ANOTHER brokerage's `b` (any page can fire it — `b` and `s` are query params)
    // MOVED the existing row into that tenant, together with the contact_id / lead_id the first tenant's identify loop
    // had stamped on it: one tenant's identified visitor, linked to its contact, re-homed in another tenant's
    // Website Visitor Tracking table and, through /api/track/identify (which takes its tenant FROM this row), matched
    // against the second tenant's contacts. It also rewrote first_seen_at on every hit. Now: read the row the unique
    // session id names; a row owned by another tenant is REFUSED (nothing written — a session id is not portable
    // between tenants); the owner's row is refreshed in place, pinned to its own id AND tenant; no row → insert.
    const { data: existing, error: readError } = await supabase
      .from('website_visitors')
      .select('id, brokerage_id, contact_id, lead_id')
      .eq('session_id', sessionId)
      .maybeSingle()
    const owned = existing as { id: string; brokerage_id: string | null; contact_id?: string | null; lead_id?: string | null } | null
    // WAVE 157 (lane 157I) — A RETURN VISIT FROM A LINKED BROWSER IS THAT PERSON'S ACTIVITY, so the same Global Privacy
    // Control signal that stops a new link (app/api/track/identify) stops a person-attributed visit: a `Sec-GPC: 1` hit on
    // a session already linked to a Contact or Lead refreshes nothing (the first-party intent watcher reads last_seen_at /
    // page_url off that row as the person's activity). An anonymous session is still counted as anonymous.
    // Policy and its "pending counsel" status: VISITOR_PRIVACY_POLICY (lib/lead-intelligence/visitor-identity-resolver.ts).
    const { readGpcSignal } = await import('@/lib/lead-intelligence/visitor-identity-resolver')
    const gpcOnLinkedSession = !!owned && !!(owned.contact_id || owned.lead_id) && readGpcSignal(req.headers)
    if (readError) {
      console.error('[track/pixel] session read refused — nothing written:', readError.message)
    } else if (owned && owned.brokerage_id !== brokerageId) {
      console.warn('[track/pixel] session id already belongs to another tenant — refused, nothing written')
    } else if (gpcOnLinkedSession) {
      // Nothing written: a person-linked session under a GPC signal records no person-attributed visit.
    } else if (owned) {
      await sentinelWrite(supabase, supabase
        .from('website_visitors')
        .update({ page_url: storedPageUrl, last_seen_at: now })
        .eq('id', owned.id)
        .eq('brokerage_id', brokerageId), { table: "website_visitors", flow: "website_visitors_write", reason: "pixel must always return the GIF" })
    } else {
      await sentinelWrite(supabase, supabase
        .from('website_visitors')
        .insert({
          brokerage_id:  brokerageId,
          agent_id:      agentId,
          session_id:    sessionId,
          page_url:      storedPageUrl,
          referrer:      storedReferrer,
          utm_source:    utmSource,
          utm_medium:    utmMedium,
          utm_campaign:  utmCampaign,
          first_seen_at: now,
          last_seen_at:  now,
        }), { table: "website_visitors", flow: "website_visitors_write", reason: "pixel must always return the GIF" })
    }
  } catch {
    // Non-fatal: pixel must always return the GIF
  }

  return new NextResponse(TRANSPARENT_GIF, {
    status: 200,
    headers: {
      'Content-Type':  'image/gif',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Pragma':        'no-cache',
    },
  })
}
