"use server"

/**
 * app/actions/portal-site-handoff.ts — THE PORTAL → TENANT WEBSITE HAND-OFF (wave 157, lane 157I; owner ruling 2:
 * "authenticated portal").
 *
 * The signed-in portal and the tenant's own website are different origins, and nothing crosses between them by a cross-site
 * trick. The person crosses it on purpose: "Visit our website" in their portal mints a personal link to the tenant's
 * registered site carrying THE one sealed per-recipient grant (lib/lead-intelligence/personal-site-link.ts
 * withPersonalSiteGrant — the same token format and verifier as the personal QR), which the tenant's snippet hands to the one
 * resolver. Only the CONTACT THEMSELVES may mint it (requireContactAccess isContactSelf — a staff member or an impersonation
 * session viewing the portal is refused: it would identify the wrong person), the tenant is the contact row's, and a person
 * who opted out of website recognition gets the plain site address with no grant.
 */

import { requireContactAccess } from "@/lib/portal/require-contact-access"
import { createServiceClient } from "@/lib/supabase/service"

export async function portalSiteHandoffLinkAction(contactId: string): Promise<
  { ok: true; url: string; personal: boolean; notice: string } | { ok: false; error: string }
> {
  const access = await requireContactAccess(contactId)
  if (!access.ok) return { ok: false, error: access.error === "Unauthorized" ? "Please sign in again." : "This link is not available." }
  if (!access.isContactSelf) return { ok: false, error: "Only the client can open their own website link." }

  const svc = createServiceClient()
  const { loadQrTenantHosts } = await import("@/lib/marketing/qr-governance")
  const hosts = await loadQrTenantHosts(svc, access.brokerageId)
  const host = hosts.customDomains[0] ?? hosts.websiteHosts[0] ?? null
  if (!host) return { ok: false, error: "Your agent's website is not set up yet." }
  const siteUrl = `https://${host}/`

  const { withPersonalSiteGrant, PERSONAL_SITE_LINK_NOTICE } = await import("@/lib/lead-intelligence/personal-site-link")
  const linked = await withPersonalSiteGrant(svc, { brokerageId: access.brokerageId, contactId, url: siteUrl })
  if (linked.ok) return { ok: true, url: linked.url, personal: true, notice: PERSONAL_SITE_LINK_NOTICE }
  // Opted out (or the grant could not be sealed): the plain address — the website still opens, it just does not recognize them.
  return { ok: true, url: siteUrl, personal: false, notice: PERSONAL_SITE_LINK_NOTICE }
}
