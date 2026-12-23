/**
 * proxy.ts (root) — Next.js 16 unified proxy (formerly "middleware").
 *
 * RUNTIME — corrected 2026-08-26 against the version-matched docs. This header used
 * to call the file "edge middleware", and the caches below still say "per edge
 * isolate". That is wrong for Next 16, and the difference is load-bearing:
 *
 *   "Proxy defaults to using the Node.js runtime. The `runtime` config option is not
 *    available in Proxy files. Setting the `runtime` config option in Proxy will throw
 *    an error."
 *   — https://nextjs.org/docs/app/api-reference/file-conventions/proxy  (v16.3.3)
 *
 * So on Vercel this deploys as a Node.js function, not an Edge Function. Consequences
 * that were being reasoned about backwards: createServiceClient() (plain supabase-js,
 * not the ssr package) is fully supported here and reads SUPABASE_SERVICE_ROLE_KEY from
 * the runtime environment; there is no Edge bundle-size ceiling to respect; and the
 * module-level Maps below are per Node instance, not per edge isolate. They are still
 * only TTL'd caches, so a cold instance is correct-but-slower — which is what the docs
 * mean by "you should not attempt relying on shared modules or globals."
 *
 * THIS FILE IS NOT THE SECURITY BOUNDARY, and the docs are explicit about why:
 *   "Server Functions are not separate routes in this chain. They are handled as POST
 *    requests to the route where they are used, so a Proxy matcher that excludes a path
 *    will also skip Proxy coverage. […] Always verify authentication and authorization
 *    inside each Server Function rather than relying on Proxy alone."
 *   — same page
 * That is CLAUDE.md §4 in Vercel's words. Every tenant-writing action gates on
 * lib/platform/acting-context.ts's seam for exactly this reason; the auth gate below is
 * a redirect convenience, not the authorization.
 *
 * Next 16 only allows one of middleware.ts / proxy.{js,ts}; we consolidated
 * both prior surfaces into this single file:
 *
 *   1. Wave 34 — Content-Security-Policy frame-ancestors enforcement on
 *      /embed/blog/[slug]. The embed route is designed to be iframed by
 *      the brokerage / agent on their own external site; CSP locks the
 *      allowed parent origins to (a) the platform, (b) the post's
 *      brokerage.website, (c) the post's agent.personal_website_url.
 *      Without an allowlist we fall back to frame-ancestors *  +  console
 *      warn — a hard restriction would break new brokerages on their
 *      first publish.
 *
 *   2. Auth gate — protected routes redirect to /login when the Supabase
 *      session is missing or expired.
 *
 *   3. White-label custom domains (round 24) — brokerage-tier tenants point
 *      www.theirbrokerage.com at their /site/[slug] storefront. When the
 *      request host is NOT one of the platform's own hosts (env-derived) we
 *      look up tenant_custom_domains (status='active', 60s in-memory TTL
 *      cache per Node instance) and rewrite "/" (and bare /site) to
 *      /site/[slug], and "/lm/<form>" (landing pages live INSIDE the tenant
 *      website, wave 143G) to /site/[slug]/lm/<form> — the route that proves
 *      the form is this tenant's. App/auth surfaces on a vanity host bounce to the
 *      canonical origin; a vanity host can never serve ANOTHER tenant's
 *      /site. SAFETY RULE: every custom-domain branch only RETURNS when it
 *      acts — unknown hosts and unmatched paths fall through to the
 *      pre-existing pipeline completely unchanged, and an unknown host is
 *      never rewritten onto any tenant's site.
 *
 * Routing rules below are evaluated in order so the embed CSP path always
 * runs before the auth gate (the embed surface is public; auth checks
 * would redirect it away from its iframe parent).
 */
import { NextResponse, type NextRequest } from "next/server"
import { createServerClient } from "@supabase/ssr"
import { createServiceClient } from "@/lib/supabase/service"
import { PAGE_PATH_HEADER, PROTECTED_ROUTES, classifyProxyPath, tenantPublicPage } from "@/app/constants/auth"
import { siteUrl } from "@/lib/platform/site-url"
import { isPaywalledPath, resolveRequestAccess } from "@/lib/billing/billing-access"
import { admitSsoSession, ssoIdentityOf } from "@/lib/platform/tenant-sso"

/**
 * WHOSE NAME THE TAB CARRIES (wave 159 round QZ, lane SC1). A TENANT public page (app/constants/auth.ts tenantPublicPage) is
 * forwarded with its path — after any vanity-host rewrite, so a connected domain's "/" reads as its own /site/<slug> — in
 * PAGE_PATH_HEADER, and app/layout.tsx puts the tenant's name in the title template. Any other request is forwarded
 * unchanged (undefined → NextResponse's default), so every app route keeps the platform's template. A copy of the header a
 * client sends itself is overwritten here; on a route this does not forward, the layout re-classifies the path it names and
 * reads the name from the database, so a forged header can change only the forger's own tab.
 */
function withTenantPagePath(request: NextRequest, path: string): { request: { headers: Headers } } | undefined {
  if (!tenantPublicPage(path)) return undefined
  const headers = new Headers(request.headers)
  headers.set(PAGE_PATH_HEADER, path)
  return { request: { headers } }
}

export default async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname

  // ── 0) White-label custom domains ──────────────────────────────────────
  // Only engages when the host is NOT platform-owned; static/asset paths are
  // skipped so the tenant lookup never runs for them. Branches RETURN only when
  // they act — everything else falls through to the existing pipeline.
  const host = (request.headers.get("host") ?? "").toLowerCase().split(":")[0]
  if (
    host &&
    !isPlatformHost(host) &&
    !pathname.startsWith("/_next") &&
    !pathname.startsWith("/static") &&
    !pathname.includes(".")
  ) {
    const slug = await customDomainSiteSlug(host)
    if (slug) {
      // Dashboard/auth/app surfaces never render on a tenant vanity host —
      // redirect to the canonical app origin (same path + query).
      if (isAppOnlyPath(pathname)) {
        const canonical = siteUrl()
        if (canonical) {
          return NextResponse.redirect(new URL(`${pathname}${request.nextUrl.search}`, canonical))
        }
        // No canonical origin known (bare dev) — fall through; the auth gate
        // below still protects every protected route.
      }
      if (pathname === "/" || pathname === "/site" || pathname === "/site/") {
        return NextResponse.rewrite(new URL(`/site/${slug}`, request.url), withTenantPagePath(request, `/site/${slug}`))
      }
      // LANDING PAGES INSIDE THE TENANT WEBSITE (wave 143G): this domain's /lm/<formSlug> is served by the tenant-site
      // route (app/site/[slug]/lm/[formSlug]), which proves the form belongs to THIS domain's tenant. The bare
      // /lm/[slug] reads a form by slug alone — passed through, it would serve ANOTHER tenant's landing page under this
      // tenant's domain. The tenant is the host's mapped `slug`, never a value from the path.
      const landing = /^\/lm\/([^/]+)\/?$/.exec(pathname)
      if (landing) {
        return NextResponse.rewrite(new URL(`/site/${slug}/lm/${landing[1]}${request.nextUrl.search}`, request.url), withTenantPagePath(request, `/site/${slug}/lm/${landing[1]}`))
      }
      // EVENT REGISTRATION PAGES INSIDE THE TENANT WEBSITE (wave 149Z — lane 149F Outside-lane 1, C32): this domain's
      // /events/<uuid> is served by app/site/[slug]/events/[eventId], which proves the event belongs to THIS domain's tenant.
      // The tenant is the host's mapped `slug`, never a value from the path; only a uuid id is rewritten.
      const eventPage = /^\/events\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i.exec(pathname)
      if (eventPage) {
        return NextResponse.rewrite(new URL(`/site/${slug}/events/${eventPage[1]}${request.nextUrl.search}`, request.url), withTenantPagePath(request, `/site/${slug}/events/${eventPage[1]}`))
      }
      if (pathname.startsWith("/site/")) {
        const requested = pathname.slice("/site/".length).split("/")[0]
        if (requested !== slug) {
          // NEVER serve another tenant's site under this vanity host.
          const canonical = siteUrl()
          if (canonical) return NextResponse.redirect(new URL(pathname, canonical))
          return NextResponse.rewrite(new URL(`/site/${slug}`, request.url), withTenantPagePath(request, `/site/${slug}`))
        }
      }
      // All other public paths (/blog, /listing, /p, /recruiting, /embed…)
      // fall through path-preserving — they already exist on this app.
    }
    // Unknown host (no 'active' mapping): fall through UNCHANGED.
  }

  // ── 1) Embed-blog CSP path ─────────────────────────────────────────────
  // Per-slug allowlist resolved from blog_posts → brokerages.website +
  // users.personal_website_url. Public route; no auth check.
  if (pathname.startsWith("/embed/blog/")) {
    const slug = pathname.split("/").pop()
    const res = NextResponse.next(withTenantPagePath(request, pathname))
    if (!slug) return res

    const origins = await resolveAllowedFrameOrigins(slug).catch(() => [])
    const platformOrigin = process.env.NEXT_PUBLIC_APP_URL ?? ""
    const allowed = [
      "'self'",
      ...(platformOrigin ? [originOf(platformOrigin)] : []),
      ...origins,
    ].filter((v, i, arr) => v && arr.indexOf(v) === i)

    const csp = allowed.length > 2
      ? `frame-ancestors ${allowed.join(" ")}`
      : `frame-ancestors *`
    res.headers.set("Content-Security-Policy", csp)
    // Older browsers without CSP3 use X-Frame-Options. SAMEORIGIN is the
    // safe default when we have no allowlist; we DROP it when we DO have
    // an allowlist because X-Frame-Options can't express multiple origins
    // and CSP3 frame-ancestors supersedes it on modern browsers.
    if (allowed.length <= 2) {
      res.headers.set("X-Frame-Options", "SAMEORIGIN")
    }
    return res
  }

  // ── 2) Public route pass-through ───────────────────────────────────────
  // classifyProxyPath (app/constants/auth.ts) is the ONE decision: public
  // entries match on a path-segment boundary (lane 88E — '/v' used to make
  // /vendor/** and /video-assistant public by accident), and the sessionless
  // provider doors (Twilio, D-ID custom-LLM, the public form submit…) are
  // public by name so a provider is never answered with a 307 to /login.
  // A tenant public page also carries its path to the render, so the tab names the tenant (withTenantPagePath, above).
  if (classifyProxyPath(pathname) === "public") {
    return NextResponse.next(withTenantPagePath(request, pathname))
  }

  // ── 3) Static files + Next internals ───────────────────────────────────
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/static") ||
    pathname.includes(".")
  ) {
    return NextResponse.next()
  }

  // ── 4) Auth gate on protected routes ───────────────────────────────────
  const isProtected = classifyProxyPath(pathname) === "protected"
  if (!isProtected) return NextResponse.next()

  let response = NextResponse.next({ request: { headers: request.headers } })
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll() },
        // `headers` is the SECOND argument @supabase/ssr passes from 0.10.0 on
        // (types.d.ts `SetAllCookies`). It arrives ONLY on the call that writes
        // auth cookies, and carries:
        //   Cache-Control: private, no-cache, no-store, must-revalidate, max-age=0
        //   Expires: 0
        //   Pragma: no-cache
        // Applying it here is the whole point of the bump: this callback is the
        // one place that owns the response the refreshed JWT is written onto.
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          // NOTE: this REPLACES `response`, discarding anything set on the old
          // one — so the headers must be applied after the reassignment, not
          // before it.
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
          Object.entries(headers ?? {}).forEach(([key, value]) =>
            response.headers.set(key, value)
          )
        },
      },
    }
  )

  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) {
    return NextResponse.redirect(new URL("/login", request.url))
  }

  // ── SSO ADMISSION AT THE REQUEST BOUNDARY (wave 159 round Y review, A3) ─────────────────────────────────────────────
  // The admission gate used to live ONLY in /auth/callback. A SAML sign-in that came back anywhere else (a redirect_to the IdP
  // flow was handed that Supabase allows but that is not the callback, exchanged by the browser client on that page; a legacy
  // provider that is still registered; a refreshed token) held a session this proxy accepted for every protected route. Every
  // protected request by an SSO identity now asks the same rule — without DNS (no resolver) — and a refusal, or a gate that
  // throws, ends the session and sends the person to /login. Non-SSO identities are untouched.
  if (ssoIdentityOf(user)) {
    let admitted = false
    try {
      const admission = await admitSsoSession(createServiceClient(), user, null, Date.now())
      admitted = !admission.sso || admission.admitted
    } catch (e) {
      console.error("[proxy] SSO admission threw — refusing:", (e as Error)?.message)
    }
    if (!admitted) {
      try { await supabase.auth.signOut({ scope: "global" }) } catch (e) { console.error("[proxy] sign-out of a refused SSO session threw:", (e as Error)?.message) }
      const refusedSso = NextResponse.redirect(new URL("/login?sso=refused", request.url))
      for (const c of request.cookies.getAll()) {
        if (c.name.startsWith("sb-")) refusedSso.cookies.set(c.name, "", { path: "/", maxAge: 0 })
      }
      refusedSso.headers.set("Cache-Control", "private, no-store")
      return refusedSso
    }
  }

  // ── SESSION-LEAK GUARD, required on Vercel specifically ───────────────────
  // getUser() above can REFRESH the session, and @supabase/ssr then writes the new
  // JWT onto this response as Set-Cookie (the setAll callback right above). Supabase's
  // own SSR advanced guide, verbatim:
  //
  //   "When @supabase/ssr refreshes a session token server-side, it writes the updated
  //    JWT to the HTTP response via a Set-Cookie header. If your CDN (e.g. Vercel Edge,
  //    Cloudflare) caches that response and serves it to a different user, that user's
  //    browser will store the cached token and be signed in as the wrong person."
  //   — https://supabase.com/docs/guides/auth/server-side/advanced-guide
  //
  // This matters more here than in a normal app: a support seat acting-as a tenant is
  // the request most likely to be refreshed mid-investigation, and leaking THAT token
  // hands a tenant user platform-staff credentials.
  //
  // STATUS after the @supabase/ssr 0.8.0 → 0.10.2 bump: the automatic path now EXISTS
  // and is wired — setAll above applies the library's second-argument headers. But it
  // does NOT replace this line, and this block is deliberately KEPT. Two facts, both
  // read off the installed 0.10.2 dist:
  //
  //   1. setAll fires ONLY when auth cookies are actually written. Every server-side
  //      write routes through `applyServerStorage`, which passes the real headers
  //      (dist/main/cookies.js:344-348); the empty-header call at cookies.js:190 is in
  //      the `!isServerClient` browser branch, where there is no response to poison.
  //      So on a NON-refresh request — the overwhelming majority — setAll never runs
  //      and the library contributes no header at all.
  //   2. The Set-Cookie leak is not the only leak. Every response here is an
  //      AUTHENTICATED, TENANT-PRIVATE payload (dashboard, leads, CRM). A shared CDN
  //      caching one brokerage's response and serving it to another is a cross-tenant
  //      read that has nothing to do with token refresh, and the library never guards
  //      it. CLAUDE.md §4: fail closed.
  //
  // The library agrees at 0.10.2 — its own `setAll` JSDoc still instructs:
  //   "If your app is behind a CDN or reverse proxy (e.g. CloudFront, Vercel Edge,
  //    Cloudflare), set `Cache-Control: private, no-store` on routes that handle
  //    authentication (typically your middleware) to prevent these responses from
  //    being cached."
  //   — node_modules/@supabase/ssr/dist/main/types.d.ts, CookieMethodsServer.setAll
  //
  // So this is the unconditional FLOOR for every authenticated response. It must not
  // clobber the library's header on a refresh response: that one is strictly stronger
  // (adds no-cache/must-revalidate/max-age=0 plus Expires and Pragma), so set the
  // fallback only when setAll did not already speak.
  if (!response.headers.has("Cache-Control")) {
    response.headers.set("Cache-Control", "private, no-store")
  }

  // ── 5) Paywall at the request boundary (wave 99A, LAW 2) ─────────────────
  // The paywall used to run ONLY when the post-login route was computed
  // (lib/kernel/onboarding.ts), so a tenant whose trial lapsed mid-session — or
  // anyone who typed a dashboard URL — never met it. Every paywalled dashboard
  // request now asks the ONE resolver (lib/billing/billing-access.ts
  // resolveRequestAccess → mayUseAndAfford 'app.access'), with the tenant taken
  // from the SESSION user. Public routes, webhooks and crons returned above and
  // never reach this. A gate that throws refuses (§4 fail closed).
  if (isPaywalledPath(pathname)) {
    let gate: { allowed: boolean; reason: string; redirectTo: string | null }
    try {
      gate = await resolveRequestAccess(createServiceClient(), user.id)
    } catch (e) {
      gate = { allowed: false, reason: `paywall_threw`, redirectTo: "/dashboard/admin/billing" }
      console.error("[proxy] paywall check threw — refusing:", (e as Error)?.message)
    }
    if (!gate.allowed && gate.redirectTo) {
      const target = new URL(gate.redirectTo, request.url)
      target.searchParams.set("paywall", gate.reason.split(":")[0])
      const refused = NextResponse.redirect(target)
      // Carry any refreshed session cookie and the no-store floor onto the redirect.
      response.cookies.getAll().forEach((c) => refused.cookies.set(c))
      refused.headers.set("Cache-Control", response.headers.get("Cache-Control") ?? "private, no-store")
      return refused
    }
  }
  return response
}

/** Resolve (brokerage.website + agent.personal_website_url) origins for a
 *  blog post by slug. Returns origin strings ("https://x.com") only. */
async function resolveAllowedFrameOrigins(slug: string): Promise<string[]> {
  const svc = createServiceClient()
  const { data: post } = await svc.from("blog_posts")
    .select("brokerage_id, agent_user_id")
    .eq("slug", slug)
    .maybeSingle()
  const p = post as { brokerage_id: string | null; agent_user_id: string | null } | null
  if (!p) return []

  const [brokerageR, userR] = await Promise.all([
    p.brokerage_id
      ? svc.from("brokerages").select("website").eq("id", p.brokerage_id).maybeSingle()
      : Promise.resolve({ data: null } as { data: null }),
    p.agent_user_id
      ? svc.from("users").select("personal_website_url").eq("id", p.agent_user_id).maybeSingle()
      : Promise.resolve({ data: null } as { data: null }),
  ])

  const out: string[] = []
  const broker = brokerageR.data as { website: string | null } | null
  const usr    = userR.data as { personal_website_url: string | null } | null
  if (broker?.website) {
    const o = originOf(broker.website)
    if (o) out.push(o)
  }
  if (usr?.personal_website_url) {
    const o = originOf(usr.personal_website_url)
    if (o) out.push(o)
  }
  return out
}

function originOf(url: string): string {
  try { return new URL(url).origin } catch { return "" }
}

// ── White-label custom-domain helpers ────────────────────────────────────────

/** Auth/marketing paths that must never render on a vanity host (protected
 *  routes are appended — they redirect too, and the auth gate still backstops). */
const APP_ONLY_PATH_PREFIXES = [
  "/login", "/signup", "/forgot-password", "/reset-password", "/auth",
  "/get-started", "/onboarding", "/pricing", "/api/auth",
]

function isAppOnlyPath(pathname: string): boolean {
  return (
    APP_ONLY_PATH_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`)) ||
    PROTECTED_ROUTES.some((p) => pathname.startsWith(p))
  )
}

/** The platform's own hosts — requests on these NEVER hit the custom-domain
 *  branch, so existing routing is untouched. Env-derived (the product domain
 *  is a setting, never hardcoded): NEXT_PUBLIC_APP_URL host (+ its www/apex
 *  twin — env drift between www and apex must not brick the app), Vercel
 *  deployment hosts, *.vercel.app previews, localhost. */
let platformHostsCache: Set<string> | null = null
function platformHosts(): Set<string> {
  if (platformHostsCache) return platformHostsCache
  const hosts = new Set<string>(["localhost", "127.0.0.1"])
  const candidates = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null,
    process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : null,
  ]
  for (const c of candidates) {
    if (!c) continue
    try {
      const h = new URL(c).hostname.toLowerCase()
      hosts.add(h)
      hosts.add(h.startsWith("www.") ? h.slice(4) : `www.${h}`)
    } catch { /* unparseable env value — skip */ }
  }
  platformHostsCache = hosts
  return hosts
}

function isPlatformHost(host: string): boolean {
  if (platformHosts().has(host)) return true
  if (host.endsWith(".localhost")) return true
  if (host === "vercel.app" || host.endsWith(".vercel.app")) return true
  return false
}

/** host → brokerage site slug for ACTIVE custom domains, cached in-memory per
 *  Node instance (60s TTL, negatives cached too; 5s on lookup failure so a
 *  transient DB error can't pin a bad answer). Middleware talks to Supabase
 *  the same way the embed-CSP path above does — createServiceClient. */
const DOMAIN_CACHE_TTL_MS = 60_000
const DOMAIN_CACHE_ERROR_TTL_MS = 5_000
const DOMAIN_CACHE_MAX = 500
const domainSlugCache = new Map<string, { slug: string | null; expires: number }>()

async function customDomainSiteSlug(host: string): Promise<string | null> {
  const now = Date.now()
  const hit = domainSlugCache.get(host)
  if (hit && hit.expires > now) return hit.slug

  let slug: string | null = null
  let ttl = DOMAIN_CACHE_TTL_MS
  try {
    const svc = createServiceClient()
    const { data } = await svc
      .from("tenant_custom_domains")
      .select("brokerage_id, brokerages(slug)")
      .eq("domain", host)
      .eq("status", "active")
      .maybeSingle()
    const joined = (data as { brokerages?: { slug?: string | null } | Array<{ slug?: string | null }> } | null)?.brokerages
    const raw = Array.isArray(joined) ? joined[0]?.slug : joined?.slug
    slug = raw && typeof raw === "string" ? raw : null
  } catch {
    // Missing env / transient DB failure — behave like an unknown host
    // (fall through unchanged) and retry soon.
    slug = null
    ttl = DOMAIN_CACHE_ERROR_TTL_MS
  }

  if (domainSlugCache.size >= DOMAIN_CACHE_MAX) domainSlugCache.clear()
  domainSlugCache.set(host, { slug, expires: now + ttl })
  return slug
}

export const config = {
  matcher: [
    /*
     * Match all request paths except static files. Internal static + image
     * paths and common asset extensions are excluded so the edge function
     * doesn't run for every favicon / image request.
     */
    "/((?!_next/static|_next/image|favicon.ico|icon.*\\.png|icon\\.svg|apple-icon\\.png|.*\\.(?:jpg|jpeg|gif|png|svg|ico|webp)).*)",
  ],
}
