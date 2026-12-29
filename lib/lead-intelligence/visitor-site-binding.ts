/**
 * lib/lead-intelligence/visitor-site-binding.ts — is this page a site the tenant registered? (wave 156, lane 156F)
 *
 * The public tracking pixel (app/api/track/pixel/route.ts) cannot use a session: a stranger on the tenant's website
 * fires it. What binds a hit to a tenant is the tenant's OWN SITE — the hosts it registered:
 *   · ACTIVE verified custom domains (tenant_custom_domains, status 'active'), and
 *   · the website it declared (brokerage_brand_settings.website_url, brokerages.website),
 * read through THE one tenant-host reader, lib/marketing/qr-governance.ts loadQrTenantHosts (LAW 2 — no second list).
 *
 * A page host matches a registered host exactly, as its `www.` twin, or as a subdomain of it. No page host, an
 * unparseable one or no registered host at all → false (fail closed: a tenant that registered no site records nothing).
 */

type Db = { from: (table: string) => any }

function hostOf(u: string | null | undefined): string | null {
  if (!u) return null
  try {
    return new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname.toLowerCase()
  } catch {
    return null
  }
}

/** PURE — does `pageHost` belong to one of `registered`? */
function hostMatchesRegistered(pageHost: string | null, registered: readonly string[]): boolean {
  if (!pageHost) return false
  const bare = (h: string) => h.toLowerCase().replace(/^www\./, "")
  const p = bare(pageHost)
  return registered.some((r) => {
    const h = bare(r)
    return !!h && (p === h || p.endsWith(`.${h}`))
  })
}

/**
 * WAVE 158 (158J, T56) — WHAT AN ANONYMOUS VISIT MAY CARRY. The pixel stores a visit as tenant-level traffic (page, source,
 * campaign, when). A page URL or referrer can carry far more than that in its query string: an email or phone a marketing link
 * appended (`?email=…`), a contact / lead id, or a CROSS-SITE click identifier (gclid, fbclid, msclkid …) that ad networks use to
 * join this visit to the person elsewhere. None of that is needed to count traffic, and each one can name the visitor, so it is
 * removed BEFORE the row is written: identifying and cross-site parameters are dropped, any parameter whose value looks like an
 * email is dropped, the fragment is dropped. The path and the campaign parameters (utm_*) stay — they are what the aggregate reads
 * (lib/kernel/site-traffic-insights.ts). An unparseable URL is stored as nothing rather than verbatim. PURE.
 */
const IDENTIFYING_PARAMS = new Set([
  "email", "e", "mail", "phone", "tel", "mobile", "name", "first_name", "last_name", "fname", "lname", "full_name", "firstname", "lastname",
  "address", "contact_id", "contactid", "lead_id", "leadid", "uid", "user_id", "userid", "visitor_id", "token", "auth", "password",
  // cross-site click / audience identifiers
  "gclid", "gbraid", "wbraid", "dclid", "fbclid", "msclkid", "ttclid", "twclid", "li_fat_id", "yclid", "igshid", "epik", "rdt_cid",
  "sccid", "mc_eid", "_hsenc", "_hsmi", "mkt_tok", "_ga", "_gl", "_kx", "vero_id", "oly_enc_id", "oly_anon_id", "s_cid", "ef_id",
])
const EMAIL_LIKE = /[^\s@]+@[^\s@]+\.[^\s@]+/

export function privacySafeVisitUrl(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  if (!/^https?:$/.test(u.protocol)) return null
  u.username = ""
  u.password = ""
  u.hash = ""
  for (const key of [...new Set([...u.searchParams.keys()])]) {
    const value = u.searchParams.getAll(key).join(" ")
    if (IDENTIFYING_PARAMS.has(key.toLowerCase()) || EMAIL_LIKE.test(value)) u.searchParams.delete(key)
  }
  return u.toString()
}

export async function pageHostRegisteredForTenant(db: Db, brokerageId: string, pageUrl: string | null | undefined): Promise<boolean> {
  const pageHost = hostOf(pageUrl)
  if (!pageHost || !brokerageId) return false
  const { loadQrTenantHosts } = await import("@/lib/marketing/qr-governance")
  const { customDomains, websiteHosts } = await loadQrTenantHosts(db, brokerageId)
  return hostMatchesRegistered(pageHost, [...customDomains, ...websiteHosts])
}
