// lib/platform/product-brand.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE PLATFORM'S OWN BRAND KIT — the app's NAME is still being decided, so it must
// never be hardcoded (just like tenants get their brand cascade, the platform gets
// its own). Stored on the platform_settings singleton (product_brand jsonb), edited
// by platform marketing staff; every self-marketing surface (posts, reels, pitch,
// /get-started) resolves through resolveProductBrand. CTA links carry UTM params so
// the growth funnel can attribute which channel/angle produced each signup.

/**
 * THE PLATFORM'S OWN LIVE AGENT (lane 77B, owner verbatim: "the platform should
 * also offer the same ai agents like the live agent using d-id because the
 * platform can use those ai agents as a demo'd product"). The platform's
 * D-ID presenter is part of its brand kit — its face and voice — and lives
 * HERE, on the platform_settings singleton, NEVER on a tenant's twin row
 * (agent_avatar_assets / agent_voice_profiles belong to a real agent, whose
 * likeness is not the platform's to borrow). The presenter is a D-ID stock
 * Expressive (V4) avatar id (`name@avt_…` from D-ID's public gallery — no
 * likeness of a real person, so the consent gate in app/api/did/create-avatar
 * is never involved) or an `avt_…` id the platform trained under its own
 * account. `didAgentId` is the cached D-ID Agent record lib/did/platform-live-
 * agent.ts creates once and the did-agent-sync cron keeps patched.
 */
export interface ProductLiveAgent {
  /** D-ID presenter id (Expressive: `public_x@avt_…` or `avt_…`). null = not configured → the surface falls back to text chat. */
  presenterId: string | null
  /** ElevenLabs voice id for the platform agent; null = D-ID's default voice. */
  voiceId: string | null
  /** The agent's display name (what D-ID shows and what it calls itself). */
  name: string
  /** Opening line the live widget shows before the first turn. */
  greeting: string
  /** Free-text personality folded into the D-ID Agent's baseline instructions. */
  personality: string | null
  /** A pre-rendered public sample clip (mp4) the agent may play on "show me" — rendered ONCE, never per conversation. */
  demoClipUrl: string | null
  /** Cached D-ID Agent id (server-written by lib/did/platform-live-agent.ts; never edited by hand). */
  didAgentId: string | null
}

export interface ProductBrand {
  /**
   * THE PRODUCT NAME (productName) — the ONE configurable name of the software (owner OC-27, 2026-12-07: "VIPAgents.ai is the
   * software company; the product has no name yet"). Its default is a neutral placeholder until the owner chooses a name and checks
   * trademarks and domains; staff set it on the growth board's brand card. Never a subscriber's brand (The Kling Group / AXEN Realty
   * is ONE subscriber — never a platform default).
   */
  name: string
  // WAVE 159 (159I merge, owner OC-27) — TOMBSTONE: a `companyName` field lived here on lane 159I's branch. The COMPANY's name has
  // ONE spelling, the consent kernel's PLATFORM_CONTROLLER_NAME (lib/kernel/compliance/consent-component.ts:504, which /legal and
  // every form already read); the company's legal name on the platform's email is `legalName` below (159E2). Its callers moved there.
  tagline: string
  primaryColor: string
  accentColor: string
  /**
   * The platform's own LOGO file (wave 144 — lane 144H Outside-lane 7): an https URL in the platform's OWN storage, so a
   * platform book's cover carries it (lib/lead-magnets/book-publishing-produce.ts fetches a logo ONLY from that storage
   * host — any other address is reported unreadable, never fetched). null = no logo on file.
   */
  logoUrl: string | null
  /** Marketing site origin for CTAs (no trailing slash). */
  ctaUrl: string
  /** What the AI receptionist SAYS the product is (owner rule: no hardcoded
   *  prompts — the platform line's pitch is a setting like everything else). */
  voicePitch: string
  /** The platform line's opening question (the legal preamble is composed
   *  around it automatically — never part of the setting). */
  receptionGreeting: string
  /** The platform's own D-ID live agent (lane 77B). */
  liveAgent: ProductLiveAgent
  /**
   * WAVE 159 (lane 159E2, OC-21): the platform's OWN sender identity on its email to prospective subscribers. The legal business
   * name (null → the COMPANY's one spelling, consent-component.ts PLATFORM_CONTROLLER_NAME — 159I merge, OC-27: the company sends,
   * never the product), and a physical postal address with street, city, state and ZIP. Platform email never
   * borrows a tenant's: the sales rep's home brokerage is only a delivery key (lib/platform/sales-rep.ts). With no address on
   * file a platform MARKETING email is refused when it is assembled (lib/kernel/communications/assemble-email.ts, fail closed); a
   * transactional one still goes. The postal address is set by platform marketing staff in the brand kit (the growth board's
   * brand card): it is the mailing address printed on email, not a term of any agreement.
   *
   * LEGAL r4 (P1): `legalName` is READ-ONLY here. The company's registered legal name is a fact of its LEGAL RECORD
   * (platform_settings.legal_record.legalEntityName, lib/platform/platform-legal-record.ts), written only by a superadmin, because
   * the same name is the party to every platform agreement. loadProductBrand projects it onto the brand so the email keeps one
   * spelling; resolveProductBrand never reads it from the brand kit and the brand door never writes it.
   */
  legalName: string | null
  postalAddress: string | null
  // LEGAL r4 (P1) — TOMBSTONE: stateOfOrganization, mainOfficeCounty and federalDistrictCourt (legal r3c/r3e) lived here, so the
  // marketing brand door could change the governing law and the courts of the binding terms. They moved, with the legal name, to
  // the platform legal record: lib/platform/platform-legal-record.ts PlatformLegalRecord (survivor), read by
  // lib/legal/subscription-agreement.ts loadPlatformLegalFieldValues. m1612 moves the stored values.
}

export const DEFAULT_PRODUCT_LIVE_AGENT: ProductLiveAgent = {
  presenterId: null,
  voiceId: null,
  name: "Guide",
  greeting: "Hi — I'm the live AI guide. I'm the same live agent every subscriber's website gets. Ask me anything about the platform, or tell me what you run and I'll show you what it would do for you.",
  personality: null,
  demoClipUrl: null,
  didAgentId: null,
}

// WAVE 159 (lane 159I, owner OC-27): the product has no name yet, so the default is a NEUTRAL placeholder ("VIP Agents" was the
// company's name standing in for the product's). The company is VIPAgents.ai (consent-component.ts PLATFORM_CONTROLLER_NAME). The
// tagline is the positioning the owner allows — built by people who work in real estate to end the switching between tools — with
// no performance number.
export const DEFAULT_PRODUCT_BRAND: ProductBrand = {
  name: "Real Estate OS",
  tagline: "Built by people who work in real estate, so the whole business runs in one place instead of across disconnected tools",
  primaryColor: "#0F172A",
  accentColor: "#F59E0B",
  logoUrl: null,
  ctaUrl: "https://vipagents.ai",
  voicePitch: "an AI-powered operating system for real-estate brokerages, teams, and agents — an accountable AI team that handles reception, follow-up, marketing, and operations in one command center",
  receptionGreeting: "Are you calling to learn about the platform, or are you already a customer who needs support?",
  liveAgent: DEFAULT_PRODUCT_LIVE_AGENT,
  legalName: null,
  postalAddress: null,
}

const HEX = /^#[0-9a-fA-F]{6}$/
/** A D-ID presenter id: the Expressive family (`avt_…`, optionally `name@avt_…`) or a gallery presenter slug. */
const PRESENTER_ID = /^[A-Za-z0-9_@.-]{3,120}$/

/** PURE: the live-agent block — bad values fall back field by field, never the whole block. */
export function resolveProductLiveAgent(raw: any): ProductLiveAgent {
  const r = raw ?? {}
  const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null)
  const presenterId = str(r.presenterId, 120)
  const demoClipUrl = str(r.demoClipUrl, 500)
  return {
    presenterId: presenterId && PRESENTER_ID.test(presenterId) ? presenterId : null,
    voiceId: str(r.voiceId, 80),
    name: str(r.name, 40) ?? DEFAULT_PRODUCT_LIVE_AGENT.name,
    greeting: str(r.greeting, 300) ?? DEFAULT_PRODUCT_LIVE_AGENT.greeting,
    personality: str(r.personality, 600),
    demoClipUrl: demoClipUrl && /^https:\/\//.test(demoClipUrl) ? demoClipUrl : null,
    didAgentId: str(r.didAgentId, 120),
  }
}

/** PURE: merge a stored product_brand jsonb over the defaults; bad values fall back. `legal` is the platform legal record's
 *  registered name (loadProductBrand passes it); the brand kit's own copy of a legal name is never read. */
export function resolveProductBrand(raw: any, legal?: { legalEntityName?: string | null } | null): ProductBrand {
  const r = raw ?? {}
  return {
    name: (typeof r.name === "string" && r.name.trim()) ? r.name.trim().slice(0, 60) : DEFAULT_PRODUCT_BRAND.name,
    tagline: (typeof r.tagline === "string" && r.tagline.trim()) ? r.tagline.trim().slice(0, 140) : DEFAULT_PRODUCT_BRAND.tagline,
    primaryColor: HEX.test(r.primaryColor ?? "") ? r.primaryColor : DEFAULT_PRODUCT_BRAND.primaryColor,
    accentColor: HEX.test(r.accentColor ?? "") ? r.accentColor : DEFAULT_PRODUCT_BRAND.accentColor,
    // https only, bounded; anything else falls back to no logo (never a guessed URL)
    logoUrl: (typeof r.logoUrl === "string" && /^https:\/\/\S+$/.test(r.logoUrl.trim()) && r.logoUrl.trim().length <= 500) ? r.logoUrl.trim() : DEFAULT_PRODUCT_BRAND.logoUrl,
    ctaUrl: (typeof r.ctaUrl === "string" && /^https?:\/\//.test(r.ctaUrl)) ? r.ctaUrl.replace(/\/$/, "") : DEFAULT_PRODUCT_BRAND.ctaUrl,
    voicePitch: (typeof r.voicePitch === "string" && r.voicePitch.trim()) ? r.voicePitch.trim().slice(0, 600) : DEFAULT_PRODUCT_BRAND.voicePitch,
    receptionGreeting: (typeof r.receptionGreeting === "string" && r.receptionGreeting.trim()) ? r.receptionGreeting.trim().slice(0, 300) : DEFAULT_PRODUCT_BRAND.receptionGreeting,
    liveAgent: resolveProductLiveAgent(r.liveAgent),
    // The registered legal name comes from the platform legal record only (legal r4, P1) — never from the brand kit.
    legalName: (typeof legal?.legalEntityName === "string" && legal.legalEntityName.trim()) ? legal.legalEntityName.trim().replace(/\s+/g, " ").slice(0, 120) : DEFAULT_PRODUCT_BRAND.legalName,
    // Plain text, bounded, whitespace collapsed; anything else is "not on file" (never a guessed address).
    postalAddress: (typeof r.postalAddress === "string" && r.postalAddress.trim()) ? r.postalAddress.trim().replace(/\s+/g, " ").slice(0, 300) : DEFAULT_PRODUCT_BRAND.postalAddress,
  }
}

/** The brand kit as it is STORED: everything but the projection of the legal record (the brand door writes only this). */
export function storedProductBrand(brand: ProductBrand): Omit<ProductBrand, "legalName"> {
  const { legalName: _projected, ...stored } = brand
  return stored
}

/** PURE: the attributed get-started CTA — UTMs let the funnel see which channel/angle converts. */
export function brandCta(brand: ProductBrand, utmSource: string, utmCampaign: string): string {
  return `${brand.ctaUrl}/get-started?utm_source=${encodeURIComponent(utmSource)}&utm_campaign=${encodeURIComponent(utmCampaign)}`
}

/** Load the platform brand (singleton row; defaults when unset), with the registered legal name projected from the platform legal
 *  record (lib/platform/platform-legal-record.ts). A legal record that cannot be read leaves the name not on file — the email then
 *  signs with the company's one spelling (consent-component.ts PLATFORM_CONTROLLER_NAME), never with a brand-kit copy. */
export async function loadProductBrand(svc: any): Promise<ProductBrand> {
  try {
    const { data } = await svc.from("platform_settings").select("product_brand").limit(1).maybeSingle()
    const { loadPlatformLegalRecord } = await import("@/lib/platform/platform-legal-record")
    const legal = await loadPlatformLegalRecord(svc)
    return resolveProductBrand((data as any)?.product_brand, legal.ok ? legal.record : null)
  } catch {
    return DEFAULT_PRODUCT_BRAND
  }
}

// ── THE TAB ON A TENANT'S PUBLIC PAGE (wave 159 round QZ, lane SC1d) ───────────────────────────────────────────────
// The root layout's title template carries the PLATFORM's name ("%s · <platform>", app/layout.tsx) and its description is the
// platform's pitch. A TENANT's public page — a brokerage's storefront, careers page, agent page, form, kiosk, open house, post,
// video page — is the brokerage's, not ours (the review: a visitor read "… · <platform>" in the tab). Each such page returns
// this from its OWN generateMetadata: an ABSOLUTE title (Next skips the parent template), its own description or none, and the
// tenant's name as the home-screen title. The tenant's name comes from the page's existing public read under its public rule
// (a draft, an inactive form or an unpublished post names nobody); with no tenant read the page's own words stand alone.
// The root layout reads no request header for this — every app route keeps the platform's template and its rendering mode.

/** The neutral word a tenant page's tab falls back to — the word those pages already used when their tenant was not found. */
const TENANT_PAGE_FALLBACK_TITLE = "Real Estate"

const tabWords = (v: string | null | undefined): string => String(v ?? "").replace(/\s+/g, " ").trim()

/** PURE. The metadata a TENANT public page owns: "<page words> · <tenant>" as an ABSOLUTE title (the tenant alone when the
 *  page names nothing, the words alone when no tenant was read — never the platform's name), the page's own description or
 *  NONE (null overrides the platform's pitch inherited from the root), and the tenant as the home-screen title. */
export function tenantPageMetadata(words: string | null | undefined, tenantName: string | null | undefined, description: string | null = null): {
  title: { absolute: string }
  description: string | null
  appleWebApp: { capable: true; statusBarStyle: "default"; title: string }
} {
  const w = tabWords(words), n = tabWords(tenantName)
  const absolute = w && n ? (w === n || w.endsWith(` · ${n}`) ? w : `${w} · ${n}`) : w || n || TENANT_PAGE_FALLBACK_TITLE
  return {
    title: { absolute },
    description: tabWords(description) || null,
    appleWebApp: { capable: true, statusBarStyle: "default", title: n || w || TENANT_PAGE_FALLBACK_TITLE },
  }
}

// ── TOPIC POOL — reels/posts pull topics from competitor watching + trends ─────

export const TOPIC_SOURCES = ["manual", "competitor", "trend"] as const

export interface ContentTopic {
  id?: string
  source: string
  topic: string
  competitor?: string | null
  url?: string | null
}

export type TopicValidation = { ok: true; value: { source: string; topic: string; competitor: string | null; url: string | null } } | { ok: false; error: string }

export function validateTopic(input: ContentTopic): TopicValidation {
  const topic = (input.topic ?? "").trim()
  if (topic.length < 8) return { ok: false, error: "Topic must be at least 8 characters" }
  const source = (TOPIC_SOURCES as readonly string[]).includes(input.source) ? input.source : "manual"
  return { ok: true, value: { source, topic: topic.slice(0, 240), competitor: (input.competitor ?? "").trim() || null, url: (input.url ?? "").trim() || null } }
}

/**
 * PURE: turn a watched topic into an HONEST angle — we speak to the conversation
 * without disparaging a competitor or inventing claims. The proof line is always
 * about OUR architecture, never about their product.
 */
export function topicToAngle(topic: string, brand: ProductBrand): { hook: string; proof: string } {
  const t = topic.trim().replace(/\s+/g, " ").slice(0, 140)
  return {
    hook: `Everyone's talking about ${t}. Here's the part that matters.`,
    proof: `Features come and go — what compounds is an accountable AI TEAM: every handoff owned, every send compliance-gated at the wire, one command center from lead to lifetime client. That's what ${brand.name} is.`,
  }
}

/**
 * The brand tile's letters: the tenant's own initials (first letters of its first two words, "Larkhaven Realty Group" →
 * "LR"), or the product's initial when no tenant name was read — the reviewer saw the product's "R" on every tenant's rail.
 * ONE rule for every surface that draws a tenant's mark without a logo: the navigation rail
 * (app/components/layout/sidebar.tsx) and the Academy command strip (app/academy/components/os/academy-command-strip.tsx).
 * Moved here from the sidebar (wave 159 round QZ, lane FQ6 integration) because the strip needed the same letters and a
 * component module is not a library; this file was already imported by both.
 */
export function brandTileInitials(tenantName: string | null | undefined, productName: string): string {
  const words = String(tenantName ?? "").trim().split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w))
  if (!words.length) return productName.trim().charAt(0).toUpperCase()
  return words.slice(0, 2).map((w) => w.replace(/[^A-Za-z0-9]/g, "").charAt(0).toUpperCase()).join("")
}

// ─── THE TENANT'S MARK — folded from lib/branding/tenant-mark.ts, wave 159 round QZ: one module per domain / import cap ─────────
// TOMBSTONE: lib/branding/tenant-mark.ts is gone. Its whole body (the header below, TenantMark, tenantInitials, safeBrandColor,
// readableTextOn, tenantMarkFrom and the private safeLogoUrl) moved here unchanged; its one import was brandTileInitials, which
// is defined above in this file, so the import line was dropped and nothing else changed. Still PURE and client-safe — this
// file has no imports. Readers: app/portal/[contactId]/layout.tsx, app/portal/[contactId]/properties/page.tsx and the client
// card app/components/portal/HomeCover.tsx import it from this file.
// lib/branding/tenant-mark.ts — WAVE 159 round QZ (lane FQ3).
//
// The tenant's MARK on a client-facing surface where no photo or logo was supplied: its logo when it has a safe one, else
// its initials over its brand color. PURE and client-safe (its one import is the import-free lib/platform/product-brand.ts),
// so the portal's server pages, its client cards and scripts/wave159-r1-fq13-guard.ts all call the same code.
//
// Why: every home card on the buyer portal drew an empty grey box with a house glyph where the photo belongs (the owner's
// "incomplete placeholder art"), and the portal header named the brokerage in grey text with no mark at all. The owner's
// rule for placeholder art: a real image, or a TITLED cover — the title over the brand color, plus the tenant logo or
// initials — never a grey box with an icon.
//
// The initials are THE rail brand tile's rule (lib/platform/product-brand.ts brandTileInitials — the first letters of the
// first two words), called, never restated: one rule for the rail, the Academy strip and every client-facing cover.

/** What a cover or a header needs to draw the tenant's mark. Plain data — it crosses from a server page to a client card. */
export interface TenantMark {
  name: string
  /** https or same-origin only, else null (a tenant-supplied URL is never trusted as a scheme). */
  logoUrl: string | null
  /** A #rgb / #rrggbb brand color; the neutral navy when none was set or the value is not a color. */
  color: string
}

const DEFAULT_MARK_COLOR = "#0F172A"

/** "Larkhaven Realty Group" → "LR"; "" → "" (no product letter stands in for a tenant here: a cover with no name draws no mark).
 *  TOMBSTONE (lane R1): the restated body of brandTileInitials that lane FQ3 wrote here is gone — survivor
 *  lib/platform/product-brand.ts brandTileInitials, called with an empty product name. */
export function tenantInitials(name: string | null | undefined): string {
  return brandTileInitials(name, "")
}

/** A logo URL the page may load: an https URL or a same-origin path — never another scheme. */
function safeLogoUrl(url: unknown): string | null {
  const s = typeof url === "string" ? url.trim() : ""
  return /^https:\/\/\S+$/i.test(s) || /^\/(?!\/)\S*$/.test(s) ? s : null
}

/** A listing photo a card may draw: a non-empty URL that is not the stock "/placeholder…" art — else null, and the card draws the
 *  TITLED cover (app/components/portal/HomeCover.tsx) instead. ONE rule (wave 159 round QZ, lane TE) for the cover and for the
 *  card body beside it: the body repeats the address only under a PHOTO, because the titled cover already prints it. */
export function listingPhotoUrl(url: unknown): string | null {
  const s = typeof url === "string" ? url.trim() : ""
  return s && !s.startsWith("/placeholder") ? s : null
}

/** A brand color the page may paint: #rgb or #rrggbb, else the neutral navy. */
export function safeBrandColor(color: unknown): string {
  const s = typeof color === "string" ? color.trim() : ""
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(s) ? s : DEFAULT_MARK_COLOR
}

/** PURE — the color the tenant's public website paints its header in, from the stored brokerages.primary_color, by the website's
 *  own rule (app/site/[slug]/page.tsx: a #rrggbb value, else the neutral navy). `isSet` says whether the tenant chose it. Wave 159
 *  round QZ, lane TD: the branding settings showed "#3B82F6" and "#10B981" — form defaults no record held — beside "The branding
 *  you save here updates it", while the live website was the tenant's dark teal. The settings now show what the website shows. */
export function siteBrandColor(stored: unknown): { color: string; isSet: boolean } {
  const s = typeof stored === "string" ? stored.trim() : ""
  return /^#[0-9a-f]{6}$/i.test(s) ? { color: s, isSet: true } : { color: DEFAULT_MARK_COLOR, isSet: false }
}

/** The text color that reads on `hex` (WCAG relative luminance): white on a dark brand color, near-black on a light one. */
export function readableTextOn(hex: string): "#FFFFFF" | "#0F172A" {
  const c = safeBrandColor(hex).slice(1)
  const full = c.length === 3 ? c.split("").map((x) => x + x).join("") : c
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
  // white wins when its contrast is at least the dark text's: (1.05)/(L+0.05) ≥ (L+0.05)/(0.0089+0.05)
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.0589 ? "#FFFFFF" : "#0F172A"
}

/** The mark from the one brand cascade's answer (lib/branding/resolve-brand-context.ts) — null when there was none. */
export function tenantMarkFrom(brand: { displayName?: string | null; visual?: { logoUrl?: string | null; primaryColor?: string | null } | null } | null | undefined): TenantMark | null {
  const name = String(brand?.displayName ?? "").trim()
  if (!brand || !name) return null
  return { name, logoUrl: safeLogoUrl(brand.visual?.logoUrl), color: safeBrandColor(brand.visual?.primaryColor) }
}
