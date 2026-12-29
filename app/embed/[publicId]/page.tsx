/**
 * /embed/[publicId]
 *
 * The iframe loaded by /api/embed/script. Mounts the EmbedWidget — a public,
 * anon-friendly variant of AgentsWidget with lead-capture flow built in.
 *
 * No Supabase auth here — visitors are unauthenticated. The session route
 * authorizes the live agent against a website the tenant PROVED it owns and
 * granted to the widget's agent / team (wave 159 round Y, lane Y7A) + cap-checks
 * the brokerage's tier limits before issuing a D-ID client_key. A listed website
 * that was never proved gets the text chat only.
 */

import { notFound } from "next/navigation"
import { headers } from "next/headers"
import { createServiceClient } from "@/lib/supabase/service"
import { embedParentFromHeaders, signEmbedOriginTicket, EMBED_ORIGIN_TICKET_TTL_MS } from "@/lib/widget/resolve-widget-tenant"
import { checkPublicRateLimit, callerIpFrom } from "@/lib/security/public-rate-limit"
import { EmbedWidget } from "./embed-widget"
import { normalizeEnabledModes } from "@/lib/embed/widget-modes"
import { tenantPageMetadata } from "@/lib/platform/product-brand"

export const dynamic = "force-dynamic"

interface PageProps {
  params: Promise<{ publicId: string }>
  searchParams: Promise<{ v?: string; origin?: string; ref?: string; page?: string }>
}

// A tenant's public page: an absolute title and no platform pitch (wave 159 round QZ, lane SC1d — tenantPageMetadata).
export const metadata = tenantPageMetadata("Chat", null)

export default async function EmbedPage({ params, searchParams }: PageProps) {
  const { publicId } = await params
  const { v: visitorId, ref: referrer, page: pageUrl } = await searchParams

  if (!publicId || !visitorId) notFound()

  const supabase = createServiceClient()
  const { data: widget } = await supabase
    .from("embed_widgets")
    .select("public_id, label, welcome_message, enabled_modes, lead_capture_mode, lead_capture_fields, allowed_domains, style, is_active, brokerage_id, agent_id")
    .eq("public_id", publicId)
    .maybeSingle()

  if (!widget || !widget.is_active) notFound()

  // Origin allowlist enforcement at iframe-load time. The script-tag check
  // protects the bubble; this guards against someone embedding the iframe
  // directly via <iframe src="…/embed/abc">.
  // WAVE 159 (159F4 — R2C-03): judged from the browser's own Referer on THIS navigation (the embedding page), never the
  // `origin` query parameter, which anyone can type and an omitted one skipped the check. The judgment is sealed into a
  // signed ticket the session route verifies before it mints a paid live session (lib/widget/resolve-widget-tenant.ts).
  const allowed = (widget.allowed_domains ?? []) as string[]
  const h = await headers()
  const parent = embedParentFromHeaders(h)
  if (allowed.length > 0 && !parent.ownSite && (!parent.parentOrigin || !allowed.includes(parent.parentOrigin))) {
    notFound()
  }
  // WAVE 159 round Y (lane Y7A — G159-N16): the ticket is the embed's short-lived credential — sealed with the widget's TENANT
  // (from the widget row, never the request) and a single-use id, and minted at most 30 times a minute per caller address
  // (lib/security/public-rate-limit.ts, the one public-door limiter). Over the limit the frame still renders — the text chat
  // answers — but no credential is sealed, so no live session can be minted from it. Whether a listed parent may run the
  // live agent is the session route's decision (proof + grant), not this page's.
  const ticketRate = checkPublicRateLimit("embed-ticket-ip", callerIpFrom(h), { limit: 30, windowMs: 60_000 })
  const originTicket = ticketRate.allowed
    ? signEmbedOriginTicket({ publicId, brokerageId: widget.brokerage_id, parentOrigin: parent.parentOrigin, ownSite: parent.ownSite, expiresAtMs: Date.now() + EMBED_ORIGIN_TICKET_TTL_MS })
    : null

  // C15 (wave 148, lane 148B — owner recommendation: "the embed widget gets the consent component"): the consent names the
  // widget's BROKERAGE, read here exactly as /api/embed/capture re-renders it — the shown words are the stored words.
  const { resolveConsentBrand } = await import("@/lib/contact-pipeline/contact-capture")
  const consentBrandName = await resolveConsentBrand(supabase, { agentId: (widget as { agent_id?: string | null }).agent_id ?? null, brokerageId: widget.brokerage_id })

  return (
    <html lang="en">
      <head>
        <title>{`Chat with ${widget.label}`}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no" />
        <style>{`
          html, body { margin: 0; padding: 0; height: 100%; background: #fff; font-family: system-ui, -apple-system, sans-serif; }
          #root { height: 100%; }
        `}</style>
      </head>
      <body>
        <div id="root">
          <EmbedWidget
            publicId={publicId}
            visitorId={visitorId}
            origin={parent.parentOrigin}
            originTicket={originTicket}
            referrer={referrer ?? null}
            pageUrl={pageUrl ?? null}
            welcomeMessage={widget.welcome_message ?? null}
            enabledModes={normalizeEnabledModes(widget.enabled_modes)}
            leadCaptureMode={widget.lead_capture_mode as "immediate" | "after_first_message" | "optional"}
            leadCaptureFields={widget.lead_capture_fields as string[]}
            label={widget.label ?? "Chat"}
            consentBrandName={consentBrandName}
            style={widget.style as Record<string, any>}
          />
        </div>
      </body>
    </html>
  )
}
