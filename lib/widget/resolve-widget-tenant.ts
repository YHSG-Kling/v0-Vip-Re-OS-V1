/**
 * lib/widget/resolve-widget-tenant.ts
 *
 * THE ONE PLACE THE WEBSITE CHAT WIDGET LEARNS WHOSE TENANT IT IS.
 *
 * The widget is public by design — a website visitor is not logged in and never
 * will be — so there is no session to resolve the tenant from. What there IS is
 * a PUBLIC HANDLE: `brokerages.slug`, the same handle `/widget/[brokerageSlug]`
 * has always been addressed by, unique platform-wide (brokerages_slug_unique).
 *
 * WHAT THIS REPLACES. /api/widget/session took `brokerage_id` and `agent_id`
 * straight off an unauthenticated POST body, handed them to the service client
 * (RLS bypassed) and stamped a chat_sessions row with them. Two consequences,
 * both real:
 *   · a brokerage that had TURNED THE WIDGET OFF still minted sessions and
 *     still spent its AI budget — widget_enabled was checked by the loader
 *     script and by nothing on the lane that is actually exposed;
 *   · `agent_id` was never checked against the brokerage, so a session (and
 *     every contact captured through it) could be attributed to an agent of a
 *     DIFFERENT brokerage. That is the tenant line, crossed by a body field.
 *
 * This mirrors /api/embed/session, which is the same class of public route done
 * correctly: resolve the config row from a public handle, refuse when it is not
 * active, and derive brokerage_id / agent_id FROM THE RESOLVED ROW.
 *
 * WHY NOT embed_widgets. That table is the D-ID avatar embed's config: it
 * requires a twin, carries enabled_modes/lead_capture/style for the avatar
 * bubble, and is EMPTY live. Routing the chat widget through it would take
 * every brokerage's website chat offline until someone created an avatar embed
 * for them. The chat widget's own config is the brokerage row (slug +
 * widget_enabled), so that is what it resolves.
 *
 * ─── TOMBSTONE (orphan doctrine §1.1, lane BT 2026-08-27) ────────────────────
 * app/api/widget/loader/route.ts (export GET) DELETED. That route served a
 * dynamic loader snippet addressed by nothing in first-party source
 * (comment-stripped, positive-controlled finder: zero mentions of
 * "/api/widget/loader"), taking the exact `brokerage_id`/`agent_id`-in-query
 * identity shape this module records replacing — and its iframe pointed at
 * `${appUrl}/widget?...`, a path with NO page.tsx (app/widget/ holds only
 * [brokerageSlug]/ and chat/), so any embed of its snippet rendered a 404
 * iframe. SURVIVOR: public/widget-loader.js — the static loader the settings
 * page distributes (app/dashboard/settings/widget/widget-settings-client.tsx),
 * which iframes /widget/chat; the widget_enabled gate the deleted route
 * performed lives on the exposed lane, right here (resolveWidgetTenant).
 */

import "server-only"
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import type { NextRequest } from "next/server"
import { derivedSigningKeys } from "@/lib/security/secret-crypto"
import { embedOriginHost, liveDomainGrant, ownershipIsLive } from "@/lib/platform/custom-domains"
import type { createServiceClient } from "@/lib/supabase/service"

export interface WidgetTenant {
  brokerageId: string
  brokerageSlug: string
  brokerageName: string
  /** agents.id — present only when it is an agent OF THIS BROKERAGE and active. */
  agentId: string | null
}

export type WidgetTenantResult =
  | { ok: true; tenant: WidgetTenant }
  | { ok: false; status: number; error: string }

/** Deliberately the same message for "no such slug" and "no such agent here":
 *  a public endpoint should not confirm which brokerage slugs exist. */
const NOT_AVAILABLE = "This chat isn't available."

export async function resolveWidgetTenant(
  supabase: ReturnType<typeof createServiceClient>,
  input: { brokerageSlug?: string | null; agentId?: string | null },
): Promise<WidgetTenantResult> {
  const slug = input.brokerageSlug?.trim()
  if (!slug) return { ok: false, status: 400, error: "brokerage_slug required" }

  const { data: brokerage, error } = await supabase
    .from("brokerages")
    .select("id, name, slug, widget_enabled, deleted_at, status")
    .eq("slug", slug)
    .maybeSingle()

  // supabase-js RESOLVES a failed query — a denial arrives as data:null with an
  // error, not as a throw. Reporting that as "not found" would hide an outage
  // behind a 404, so the two are answered differently.
  if (error) {
    console.error("[widget/tenant] brokerage lookup failed:", error.message)
    return { ok: false, status: 503, error: "Chat is temporarily unavailable." }
  }
  if (!brokerage || brokerage.deleted_at) return { ok: false, status: 404, error: NOT_AVAILABLE }

  // AN ARCHIVED WORKSPACE HAS NO CHAT OF ITS OWN (wave 143G). An independent subscriber adopted by a brokerage is archived
  // (lib/kernel/brokerage-transfer.ts) — but the chat snippet pasted on the agent's own website still carries the old slug,
  // so it kept answering and filing every new lead under a tenant nobody reads. The slug now follows the relationship: the
  // visitor is served by the brokerage that adopted this workspace (lib/tenant-site/successor.ts — proven by a COMPLETED
  // transfer request, one hop, fail closed), and the leads land where the agent now works. No completed transfer ⇒ 404.
  let host = brokerage as { id: string; name: string | null; slug: string | null; widget_enabled: boolean | null }
  if ((brokerage as { status?: string | null }).status === "archived") {
    const { resolveArchivedSiteSuccessor } = await import("@/lib/tenant-site/successor")
    const successor = await resolveArchivedSiteSuccessor(supabase, brokerage.id)
    if (!successor.ok) {
      return successor.reason === "unreadable"
        ? { ok: false, status: 503, error: "Chat is temporarily unavailable." }
        : { ok: false, status: 404, error: NOT_AVAILABLE }
    }
    host = { id: successor.successor.id, name: successor.successor.name, slug: successor.successor.slug, widget_enabled: successor.successor.widget_enabled }
  }
  if (host.widget_enabled === false) {
    return { ok: false, status: 403, error: "Chat is turned off for this website." }
  }

  const resolved: WidgetTenant = {
    brokerageId: host.id,
    brokerageSlug: host.slug as string,
    brokerageName: host.name ?? "",
    agentId: null,
  }

  const agentId = input.agentId?.trim() || null
  if (!agentId) return { ok: true, tenant: resolved }

  // agents.id, scoped to the resolved brokerage. A foreign or deactivated agent
  // FINDS NOTHING and the widget refuses rather than quietly falling back to the
  // brokerage — an agent-scoped widget that silently becomes brokerage-scoped is
  // how a deactivated agent keeps collecting leads.
  const { data: agent, error: agentError } = await supabase
    .from("agents")
    .select("id")
    .eq("id", agentId)
    .eq("brokerage_id", host.id)
    .eq("is_active", true)
    .maybeSingle()

  if (agentError) {
    console.error("[widget/tenant] agent lookup failed:", agentError.message)
    return { ok: false, status: 503, error: "Chat is temporarily unavailable." }
  }
  if (!agent) return { ok: false, status: 404, error: NOT_AVAILABLE }

  resolved.agentId = agent.id
  return { ok: true, tenant: resolved }
}

/**
 * ORIGIN ENFORCEMENT, the part of it a browser cannot forge.
 *
 * /api/embed/session enforces `allowed_domains` against an origin the CLIENT
 * states. The chat widget has no allowed-domains config to enforce (see the
 * report — nothing was invented for it), but it has something the embed lane
 * does not: BOTH of its entry points are iframes served from THIS app, so a
 * legitimate POST is same-origin and the browser stamps `Origin` itself.
 *
 * So the rule is: if a browser tells us where the call came from, it has to be
 * us. That stops any third-party page's JavaScript from minting sessions
 * against a tenant — the off-site minting attempt in the brief — while both
 * real widget clients pass unchanged. It does NOT stop a caller with no browser
 * (curl sends no Origin), which is exactly the limit the embed lane has too;
 * the per-IP throttle and the tenant gate above are what cover that.
 */
export function widgetCallOriginAllowed(req: NextRequest, opts: { requireOrigin?: boolean } = {}): boolean {
  const origin = req.headers.get("origin")
  // WAVE 159 (lane Y7A — G159-N16): the live embed's session door passes requireOrigin. Its only legitimate caller is our own
  // iframe's fetch POST, and a browser always stamps Origin on a POST — so a missing Origin there is a script, refused.
  if (!origin) return !opts.requireOrigin

  let originHost: string
  try {
    originHost = new URL(origin).host
  } catch {
    return false // an unparseable Origin is not one of ours
  }

  const allowedHosts = ownAppHosts(req.headers)
  return allowedHosts.size === 0 || allowedHosts.has(originHost)
}

type HeaderReader = { get(name: string): string | null }

/**
 * THIS APP'S OWN HOSTS: the configured app/site URLs plus the deployment answering this request (preview URLs work without
 * config). Hosts compared, not full origins: http vs https differs between local dev, preview and production and says nothing
 * about who is calling. One reader for widgetCallOriginAllowed and the embed origin rule below.
 */
function ownAppHosts(h: HeaderReader): Set<string> {
  const hosts = new Set<string>()
  for (const raw of [process.env.NEXT_PUBLIC_APP_URL, process.env.NEXT_PUBLIC_SITE_URL]) {
    if (!raw) continue
    try { hosts.add(new URL(raw).host) } catch { /* malformed env — ignore */ }
  }
  const self = h.get("x-forwarded-host") ?? h.get("host")
  if (self) hosts.add(self)
  return hosts
}

// ─────────────────────────────────────────────────────────────────────────────
// THE EMBED'S ORIGIN, JUDGED FROM WHAT THE BROWSER SAYS (wave 159, lane 159F4 — R2C-03).
//
// /api/embed/session checked `widget.allowed_domains` against `body.origin` — a value the caller types — and an omitted
// origin skipped the check. An anonymous script minted paid live-avatar sessions for any widget and got back the live
// session id that drives the agent's cloned voice.
//
// The session POST cannot carry the visitor's page origin in a header: it comes from OUR iframe (/embed/[publicId]), so its
// Origin is this app. The header that does name the embedding page is the `Referer` the browser sets on the IFRAME'S OWN
// NAVIGATION (the loader sets referrerPolicy "origin" on the iframe, so it is always the parent's origin). So:
//   1. app/embed/[publicId]/page.tsx reads that Referer (embedParentFromHeaders), refuses to render for a widget with
//      allowed domains when the parent is absent or not listed, and seals what it judged into a short-lived ticket signed
//      with a derived server key (signEmbedOriginTicket — lib/security/secret-crypto.ts derivedSigningKeys, the same
//      primitive the unsubscribe link uses). No key configured → no ticket → no live session (fail closed).
//   2. /api/embed/session verifies the ticket (verifyEmbedOriginTicket) for THIS publicId and decides with
//      decideEmbedLiveOrigin. The body's `origin` is never consulted for authorization.
// The tenant's OWN site (the parent is this app's host — /site, /team, /p and a vanity host serving them) is always admitted.
// A widget with NO allowed domains mints no paid live session on anyone else's page: OWNER-HELD (lane 159F4 report) whether
// such a widget may run its live avatar on any site; refused meanwhile, the text chat still answers.
// HONEST LIMIT: a non-browser caller can forge a Referer as easily as a body field. What stops a script is the per-IP and
// per-widget throttles and the per-widget hourly mint bound in the session route, inside the tenant's live-avatar cap.
// ─────────────────────────────────────────────────────────────────────────────

// ── WAVE 159, round Y (lane Y7A — G159-N16 / N19): THE TICKET IS NOW A TENANT-SCOPED, SINGLE-USE EMBED CREDENTIAL ─────────
// v2 seals the widget's TENANT (brokerage id) and a random ticket id (jti) beside the judged parent, for 30 minutes. The
// session route refuses a ticket whose tenant is not the widget's, and a jti it has already minted a session for
// (embed_sessions.metadata.ticket_jti) — so one iframe load mints at most one paid live session, and a ticket lifted from one
// page load cannot be replayed from a script. A v1 ticket (no tenant, no jti) no longer verifies.
// AND A LISTED PARENT IS NOT ENOUGH ANY MORE: decideEmbedLiveOrigin admits a foreign parent only when the widget's tenant has
// PROVED it owns that exact host (lib/platform/custom-domains.ts ownershipIsLive — DNS TXT or the well-known file) and, for an
// agent's or a team's widget, has GRANTED that host to that agent / team for live voice. `allowed_domains` stays the widget's
// list of sites it may appear on; a listed host that was never proved (every legacy row) is QUARANTINED — the text chat still
// answers there, the live voice does not, and Settings → Website Embeds lists it for proof (no mass trust; nothing deleted).

const EMBED_ORIGIN_TICKET_LABEL = "embed-origin-ticket:v1"
/** How long an iframe load may wait before its live-session mint (a visitor opening the bubble later reloads the frame). */
export const EMBED_ORIGIN_TICKET_TTL_MS = 30 * 60 * 1000

export interface EmbedOriginTicket {
  publicId: string
  /** The widget's tenant (brokerages.id), sealed by the page from the widget row — never from a request. */
  brokerageId: string
  /** Random ticket id: the session route mints at most one live session per jti. */
  jti: string
  /** The embedding page's origin, from the browser's Referer on the iframe navigation (null when the browser sent none). */
  parentOrigin: string | null
  /** The parent is this app's own host (the tenant's site on the platform, or a sandbox preview on a platform host). */
  ownSite: boolean
  expiresAtMs: number
}

/** The embedding page's origin as the browser stated it on the iframe navigation (Referer), and whether it is our own host. */
export function embedParentFromHeaders(h: HeaderReader): { parentOrigin: string | null; ownSite: boolean } {
  const ref = h.get("referer")
  if (!ref) return { parentOrigin: null, ownSite: false }
  let u: URL
  try { u = new URL(ref) } catch { return { parentOrigin: null, ownSite: false } }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { parentOrigin: null, ownSite: false }
  return { parentOrigin: `${u.protocol}//${u.host}`, ownSite: ownAppHosts(h).has(u.host) }
}

function ticketSignature(key: Buffer, payload: string): string {
  return createHmac("sha256", key).update(payload).digest().subarray(0, 18).toString("base64url")
}

/** The sealed ticket, or null when no signing key is configured (the session route then refuses: fail closed). */
export function signEmbedOriginTicket(t: Omit<EmbedOriginTicket, "jti"> & { jti?: string }): string | null {
  const [key] = derivedSigningKeys(EMBED_ORIGIN_TICKET_LABEL)
  if (!key || !t.publicId || !t.brokerageId) return null
  const jti = t.jti ?? randomUUID()
  const payload = Buffer.from(JSON.stringify({ v: 2, p: t.publicId, b: t.brokerageId, j: jti, o: t.parentOrigin, s: t.ownSite ? 1 : 0, e: t.expiresAtMs })).toString("base64url")
  return `${payload}.${ticketSignature(key, payload)}`
}

/**
 * A ticket this server sealed, for THIS publicId (and, when given, THIS tenant), not yet expired — or null. Constant-time; the
 * previous key still verifies. A ticket claiming a lifetime longer than the TTL is refused too (it was not sealed by the page).
 */
export function verifyEmbedOriginTicket(token: string | null | undefined, publicId: string, nowMs: number = Date.now(), brokerageId?: string): EmbedOriginTicket | null {
  if (!token || typeof token !== "string") return null
  const dot = token.lastIndexOf(".")
  if (dot <= 0) return null
  const payload = token.slice(0, dot)
  const sig = Buffer.from(token.slice(dot + 1), "utf8")
  const signedByUs = derivedSigningKeys(EMBED_ORIGIN_TICKET_LABEL).some((key) => {
    const expected = Buffer.from(ticketSignature(key, payload), "utf8")
    return expected.length === sig.length && timingSafeEqual(expected, sig)
  })
  if (!signedByUs) return null
  let claim: { v?: number; p?: string; b?: string; j?: string; o?: string | null; s?: number; e?: number }
  try { claim = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) } catch { return null }
  if (claim.v !== 2 || claim.p !== publicId || typeof claim.e !== "number" || claim.e < nowMs) return null
  if (claim.e > nowMs + EMBED_ORIGIN_TICKET_TTL_MS + 60_000) return null
  if (typeof claim.b !== "string" || !claim.b || typeof claim.j !== "string" || claim.j.length < 16) return null
  if (brokerageId !== undefined && claim.b !== brokerageId) return null
  return { publicId, brokerageId: claim.b, jti: claim.j, parentOrigin: typeof claim.o === "string" ? claim.o : null, ownSite: claim.s === 1, expiresAtMs: claim.e }
}

export type EmbedLiveRefusal =
  | "no_ticket" | "ticket_used" | "tenant_unavailable" | "demo_workspace" | "no_allowed_domains" | "origin_not_allowed"
  | "origin_not_verified" | "origin_not_granted"

export type EmbedLiveOriginVerdict =
  | { ok: true; origin: string | null; proof: "own_site" | { domainRowId: string; host: string; grantId: string | null } }
  | { ok: false; reason: EmbedLiveRefusal; error: string }

/** One tenant_custom_domains row of the widget's tenant for the ticket's exact host (read by the session route). */
export interface EmbedDomainRow { id: string; domain: string; brokerage_id: string; status: string; verification: unknown }

export interface EmbedLiveOriginInput {
  /** verifyEmbedOriginTicket(…, widget.brokerageId) — already bound to the widget's tenant. */
  ticket: EmbedOriginTicket | null
  /** A session was already minted under this ticket's jti. */
  ticketAlreadyUsed: boolean
  widget: { brokerageId: string; agentId: string | null; teamId: string | null; allowedDomains: readonly string[] }
  /** The widget's tenant: open for business (not deleted, archived, cancelled or suspended) and whether it is a demo. */
  tenant: { open: boolean; isDemo: boolean }
  /** The tenant's NON-REMOVED rows for the ticket's exact host (empty when none). */
  domainRows: readonly EmbedDomainRow[]
  now: Date
}

const SETTINGS_PLACE = "Settings → Website Embeds"

/**
 * May this iframe load mint a paid live session (the agent's face, voice or clone) for this widget? Fail closed, in order:
 * a valid tenant-bound ticket not yet used; a tenant that is open; then either the platform's own host (the tenant's site
 * or a sandbox preview — never a third-party page) or a parent that the widget LISTS, whose exact host the widget's tenant
 * PROVED and — for an agent's or a team's widget — GRANTED to that agent / team for live voice. A demo workspace never runs
 * live on a page outside the platform. Nothing here reads a request body.
 */
export function decideEmbedLiveOrigin(input: EmbedLiveOriginInput): EmbedLiveOriginVerdict {
  const { ticket, widget, tenant, now } = input
  if (!ticket || ticket.brokerageId !== widget.brokerageId) {
    return { ok: false, reason: "no_ticket", error: "This chat could not confirm which website it is on. Reload the page and try again." }
  }
  if (input.ticketAlreadyUsed) {
    return { ok: false, reason: "ticket_used", error: "This chat window has already started its live conversation. Reload the page to start a new one." }
  }
  if (!tenant.open) {
    return { ok: false, reason: "tenant_unavailable", error: "This chat isn't available right now." }
  }
  if (ticket.ownSite) return { ok: true, origin: ticket.parentOrigin, proof: "own_site" }
  if (tenant.isDemo) {
    return { ok: false, reason: "demo_workspace", error: "This is a demonstration account, so its live video conversation runs only on the platform's own pages." }
  }
  if (widget.allowedDomains.length === 0) {
    return {
      ok: false, reason: "no_allowed_domains",
      error: `This chat has no approved websites yet, so it cannot start a live video conversation here. The account's administrator can add this website in ${SETTINGS_PLACE}.`,
    }
  }
  const host = embedOriginHost(ticket.parentOrigin)
  // EXACT host: the listed entry is normalized the same way and compared for equality — never a suffix or a prefix.
  const listed = !!host && widget.allowedDomains.some((d) => embedOriginHost(d) === host)
  if (!host || !listed) {
    return { ok: false, reason: "origin_not_allowed", error: `This website is not approved for this chat. The account's administrator can approve it in ${SETTINGS_PLACE}.` }
  }
  const row = input.domainRows.find((r) => r.domain === host && r.brokerage_id === widget.brokerageId && r.status !== "removed")
  const verification = (row?.verification ?? {}) as { ownership?: unknown; grants?: unknown }
  if (!row || !ownershipIsLive(verification.ownership, now)) {
    return {
      ok: false, reason: "origin_not_verified",
      error: `This website hasn't been verified for live video yet, so the text chat is shown instead. The account's administrator can verify it in ${SETTINGS_PLACE}.`,
    }
  }
  if (!widget.agentId && !widget.teamId) {
    return { ok: true, origin: `https://${host}`, proof: { domainRowId: row.id, host, grantId: null } }
  }
  const grant = widget.teamId
    ? liveDomainGrant(verification.grants, { kind: "team", id: widget.teamId }, "voice", now)
    : liveDomainGrant(verification.grants, { kind: "agent", id: widget.agentId }, "voice", now)
  if (!grant) {
    return {
      ok: false, reason: "origin_not_granted",
      error: `This website is verified, but it hasn't been approved for this agent's live video. The account's administrator can approve it in ${SETTINGS_PLACE}.`,
    }
  }
  return { ok: true, origin: `https://${host}`, proof: { domainRowId: row.id, host, grantId: grant.id } }
}

/** A tenant is open for business: not deleted, not deactivated, and not archived, cancelled or suspended. */
export function embedTenantOpen(row: { status?: string | null; deleted_at?: string | null; is_active?: boolean | null } | null | undefined): boolean {
  if (!row || row.deleted_at || row.is_active === false) return false
  return !["archived", "cancelled", "suspended"].includes(String(row.status ?? "active"))
}
