// lib/providers/outbound-sender.ts
// ─────────────────────────────────────────────────────────────────────────────
// ONE FROM ADDRESS, AND IT IS NEVER INVENTED.
//
// WHAT THE SWEEP FOUND. Five call sites each grew their own idea of who an
// email is from, and four of them ended in a fabricated address:
//
//   email-campaign-sender   agent's user email        else noreply@example.com
//   send-isa-email          OUTBOUND_EMAIL_FROM       else noreply@example.com
//   vendors/w9              SENDGRID_FROM_EMAIL       else noreply@vip-re.com
//   property-alerts         tenant credential         else SENDGRID_FROM_EMAIL
//                                                     else alerts@vip-re.com
//   messaging/sendEmail     params.from               else SENDGRID_FROM_EMAIL
//                                                     else noreply@yourdomain.com
//
// THE BUG IS NOT THE PLACEHOLDER — it is that the placeholder WINS. sendEmail
// resolves `params.from || SENDGRID_FROM_EMAIL`, so a caller that passes
// "noreply@example.com" as its own fallback OVERRIDES the tenant's real,
// verified, configured sender. A brokerage can have SendGrid fully set up and
// still have its campaign go out from example.com — and SendGrid rejects an
// unverified sender identity, so the whole campaign fails at the provider with
// an opaque 403 instead of being refused up front with a reason a human can act
// on. Only ONE of the five sites ever read platform_credentials.config
// .from_email, which is where the tenant actually configures this.
//
// Same shape as the render contract in the same pass: the OS collected the
// answer and then silently used something else.
//
// ── THE RULE ────────────────────────────────────────────────────────────────
// This resolver returns null when it cannot establish a real sender. Null means
// REFUSE. Sending as example.com is not a degraded send, it is an undeliverable
// one that also spends the tenant's provider quota and reputation to fail.
//
// F7 (wave 160) — THE MOST SPECIFIC VERIFIED SENDER. A configured address is not a verified one: every tenant address
// below was handed to the PLATFORM's SendGrid account whether or not that account had authenticated its domain. Now an
// address leaves only when its domain is authenticated on the sending account AND is this tenant's on record; the order is
// agent, team, brokerage, platform, and a fallback's From name says who the mail is for, with Reply-To to that person.
//
// PURE HELPERS + reads. The one provider read is the sending account's domain list (email-deliverability.ts).

/** Where the address came from — surfaced so a human can fix the right thing. */
export type SenderSource = "tenant_credential" | "tenant_settings" | "platform_env" | "agent_mailbox" | "caller"

export type SenderLevel = "agent" | "team" | "brokerage" | "platform"

export interface OutboundSender {
  email: string
  /** Display name, when the tenant configured one. */
  name: string | null
  source: SenderSource
  /** Whose verified address this is. */
  level?: SenderLevel
  /** The person (else the brokerage) the mail speaks for. */
  replyTo?: string | null
}

export interface ResolveSenderOptions {
  /** users.id of the person the mail speaks for. Read pinned to the tenant; another brokerage's person is refused. */
  userId?: string | null
  teamId?: string | null
  /** The address the caller asked for. Used only when it verifies like any other. */
  preferredFrom?: string | null
  /** The SendGrid key that will carry the send (default: the platform's). Verification is read on THAT account. */
  apiKey?: string | null
}

/** A sender or team id belonging to another brokerage. The tenant comes from the session, so this send is refused. */
export class ForeignSenderRefused extends Error {
  constructor(what: "sender" | "team") {
    super(`sender_refused: that ${what} does not belong to this brokerage, so nothing was sent.`)
    this.name = "ForeignSenderRefused"
  }
}

/** A sender record that could not be READ is not "not configured": the send stops with this reason, never a fallback. */
export class SenderUnreadable extends Error {
  constructor(what: string) {
    super(`sender_unreadable: the ${what} could not be read, so nothing was sent. Try again; if it persists, check Settings → Integrations.`)
    this.name = "SenderUnreadable"
  }
}

/**
 * Domains that can never receive mail, and must never be sent FROM.
 *
 * RFC 2606 / RFC 6761 reserve example.* precisely so they cannot resolve, and
 * "yourdomain.com" is a documentation placeholder. An address on any of these
 * is a bug, never a configuration choice, so it is rejected wherever it appears
 * — including when it arrives from an environment variable, because a typo'd
 * env var is exactly how a placeholder reaches production.
 */
const UNSENDABLE_DOMAINS = [
  "example.com", "example.org", "example.net", "example.edu",
  "yourdomain.com", "yourbrokerage.com", "domain.com",
  "test.com", "localhost", "invalid",
]

/** Is this address a documentation placeholder rather than a real mailbox? */
export function isUnsendableAddress(address: string | null | undefined): boolean {
  const a = (address ?? "").trim().toLowerCase()
  if (!a) return true
  // Accept "Name <addr@host>" as well as a bare address.
  const bare = a.includes("<") ? a.slice(a.lastIndexOf("<") + 1, a.lastIndexOf(">")) : a
  const at = bare.lastIndexOf("@")
  if (at <= 0 || at === bare.length - 1) return true
  const domain = bare.slice(at + 1)
  if (!domain.includes(".") && domain !== "localhost") return true
  return UNSENDABLE_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))
}

/** RFC-shaped enough to hand a provider. Deliberately permissive on the local part. */
export function isPlausibleAddress(address: string | null | undefined): boolean {
  const a = (address ?? "").trim()
  if (!a || /\s/.test(a.includes("<") ? a.slice(a.lastIndexOf("<") + 1, a.lastIndexOf(">")) : a)) return false
  const bare = a.includes("<") ? a.slice(a.lastIndexOf("<") + 1, a.lastIndexOf(">")) : a
  return /^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/.test(bare)
}

/** A usable sender is one a provider will accept AND a reply can reach. */
export function isUsableSender(address: string | null | undefined): boolean {
  return isPlausibleAddress(address) && !isUnsendableAddress(address)
}

/** "Harbour & Co. <hello@harbour.com>", or the bare address when unnamed. */
export function formatSender(sender: OutboundSender): string {
  const name = (sender.name ?? "").trim()
  return name ? `${name} <${sender.email}>` : sender.email
}

/** The bare address out of either shape, for comparisons and logging. */
export function bareAddress(address: string): string {
  const a = address.trim()
  return a.includes("<") ? a.slice(a.lastIndexOf("<") + 1, a.lastIndexOf(">")).trim() : a
}

type AnyClient = { from: (t: string) => any }

const hostOf = (v: unknown): string => String(v ?? "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, "").replace(/^.*@/, "").replace(/^www\./, "")

/**
 * Is this authenticated domain THIS tenant's? SendGrid's domain list is account-wide and records no tenant, so without this
 * one brokerage could configure a from-address on another's authenticated domain. Yes only when the brokerage's own record
 * (its email or website, a team website, or a DNS-proven custom domain) names the domain and no other brokerage's does.
 * BLIND SPOT, stated: a stored per-tenant domain-authentication record would be stronger; none exists.
 */
async function domainIsTenants(svc: AnyClient, brokerageId: string, domain: string): Promise<boolean> {
  if (!/^[a-z0-9.-]+$/.test(domain)) return false
  const reads = await Promise.all([
    svc.from("brokerages").select("id, email, website").or(`email.ilike.%@${domain},website.ilike.%${domain}%`),
    svc.from("teams").select("brokerage_id, website").ilike("website", `%${domain}%`),
    svc.from("tenant_custom_domains").select("brokerage_id, domain").eq("status", "verified").in("domain", [domain, `www.${domain}`]),
  ])
  if (reads.some((r: { error?: unknown }) => r.error)) throw new SenderUnreadable("record of which brokerage owns the sending domain")
  const owners = new Set<string>()
  for (const b of (reads[0].data ?? []) as any[]) if (hostOf(b.email) === domain || hostOf(b.website) === domain) owners.add(b.id)
  for (const t of (reads[1].data ?? []) as any[]) if (hostOf(t.website) === domain) owners.add(t.brokerage_id)
  for (const d of (reads[2].data ?? []) as any[]) if (hostOf(d.domain) === domain) owners.add(d.brokerage_id)
  return owners.size === 1 && owners.has(brokerageId)
}

function platformEnvSenders(): string[] {
  return [process.env.SENDGRID_FROM_EMAIL, process.env.OUTBOUND_EMAIL_FROM]
    .map((v) => (v ?? "").trim()).filter((v) => isUsableSender(v)).map((v) => bareAddress(v))
}

/**
 * The most specific VERIFIED sender, or null when none is established (null means REFUSE).
 *
 * agent (their SendGrid credential, their own address) → team credential → the caller's address → brokerage credential →
 * brokerage settings → the platform's SENDGRID_FROM_EMAIL / OUTBOUND_EMAIL_FROM. Every tenant level must pass
 * isUsableSender, be authenticated on the sending account, and be this tenant's domain. The next level is tried only after
 * a SUCCESSFUL read shows no verified sender; an unreadable record throws SenderUnreadable (the send stops). The agent
 * level applies only when the caller passes userId — an explicit ask, never a guess from who triggered the send. The agent's connected Gmail/Outlook path sets its own From and never consults this.
 */
export async function resolveOutboundSender(
  svc: AnyClient,
  brokerageId: string | null | undefined,
  opts: ResolveSenderOptions = {},
): Promise<OutboundSender | null> {
  const { listAuthenticatedSenderDomains } = await import("@/lib/kernel/email-deliverability")
  const env = platformEnvSenders()
  const asked = opts.preferredFrom && isUsableSender(opts.preferredFrom) ? bareAddress(opts.preferredFrom) : null
  const askedIsPlatform = !!asked && env.some((e) => e.toLowerCase() === asked.toLowerCase())
  const domains = () => listAuthenticatedSenderDomains(opts.apiKey ?? process.env.SENDGRID_API_KEY)
  const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1).toLowerCase()

  if (!brokerageId) {
    if (asked && !askedIsPlatform && (await domains())?.has(domainOf(asked))) return { email: asked, name: null, source: "caller", level: "platform" }
    return env[0] ? { email: env[0], name: null, source: "platform_env", level: "platform" } : null
  }

  const read = async (what: string, q: PromiseLike<{ data: any; error: any }>): Promise<any> => {
    let res: { data: any; error: any }
    try { res = await q } catch { throw new SenderUnreadable(what) }
    if (res.error) throw new SenderUnreadable(what)
    return res.data
  }
  const [person, firm, settings, creds] = await Promise.all([
    opts.userId ? read("sender's own record", svc.from("users").select("brokerage_id, platform_role, team_id, first_name, last_name, email").eq("id", opts.userId).maybeSingle()) : null,
    read("brokerage record", svc.from("brokerages").select("name, dba, email").eq("id", brokerageId).maybeSingle()),
    read("brokerage sender settings", svc.from("global_settings").select("from_email, from_name").eq("brokerage_id", brokerageId).maybeSingle()),
    read("brokerage sender credential", svc.from("platform_credentials").select("owner_type, owner_id, agent_user_id, config").eq("brokerage_id", brokerageId).eq("platform", "sendgrid").eq("is_active", true)),
  ])
  if (person?.brokerage_id && person.brokerage_id !== brokerageId && !person.platform_role) throw new ForeignSenderRefused("sender")
  const speaker = person && person.brokerage_id === brokerageId ? person : null

  const teamId = opts.teamId ?? speaker?.team_id ?? null
  const team = teamId ? await read("team record", svc.from("teams").select("brokerage_id, name").eq("id", teamId).maybeSingle()) : null
  if (team && team.brokerage_id !== brokerageId) throw new ForeignSenderRefused("team")

  const rows = (Array.isArray(creds) ? creds : []) as Array<{ owner_type?: string | null; owner_id?: string | null; agent_user_id?: string | null; config?: Record<string, unknown> | null }>
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null)
  const agentCred = speaker ? rows.find((r) => r.owner_type === "agent" && (r.agent_user_id === opts.userId || r.owner_id === opts.userId))?.config : null
  const teamCred = team ? rows.find((r) => r.owner_type === "team" && r.owner_id === teamId)?.config : null
  const firmCred = rows.find((r) => (!r.owner_type && !r.agent_user_id) || r.owner_type === "brokerage")?.config // an agent's account is never the brokerage's sender

  const speakerName = speaker ? text([speaker.first_name, speaker.last_name].filter(Boolean).join(" ")) : null
  const firmName = text(firm?.dba) ?? text(firm?.name)
  const via = (who: string | null) => (speakerName && who ? `${speakerName} via ${who}` : who ?? speakerName)
  const replyTo = [speaker?.email, firmCred?.from_email, settings?.from_email, firm?.email]
    .map(text).find((v) => isUsableSender(v)) ?? null

  const candidates: Array<{ email: unknown; level: SenderLevel; source: SenderSource; name: string | null }> = [
    { email: agentCred?.from_email, level: "agent", source: "tenant_credential", name: text(agentCred?.from_name) ?? speakerName },
    { email: speaker?.email, level: "agent", source: "agent_mailbox", name: speakerName },
    { email: teamCred?.from_email, level: "team", source: "tenant_credential", name: via(text(team?.name)) },
    { email: askedIsPlatform ? null : asked, level: "brokerage", source: "caller", name: via(firmName) },
    { email: firmCred?.from_email, level: "brokerage", source: "tenant_credential", name: via(text(firmCred?.from_name) ?? firmName) },
    { email: settings?.from_email, level: "brokerage", source: "tenant_settings", name: via(text(settings?.from_name) ?? firmName) },
  ]
  let verified: Set<string> | null | undefined
  for (const c of candidates) {
    const raw = text(c.email)
    if (!raw || !isUsableSender(raw)) continue
    // No sending key → no account to have verified anything on; a key whose list cannot be read is UNREADABLE.
    if (verified === undefined) {
      verified = await domains()
      if (verified === null && (opts.apiKey ?? process.env.SENDGRID_API_KEY)) throw new SenderUnreadable("sending account's authenticated-domain list")
    }
    const email = bareAddress(raw)
    const domain = domainOf(email)
    if (!verified?.has(domain)) continue
    if (!(await domainIsTenants(svc, brokerageId, domain))) continue
    return { email, name: c.name, source: c.source, level: c.level, replyTo }
  }

  // The platform's own address speaks FOR somebody: say who.
  const onBehalf = [speakerName, firmName].filter(Boolean).join(", ") || null
  return env[0] ? { email: env[0], name: onBehalf, source: "platform_env", level: "platform", replyTo } : null
}

/** The machine-readable refusal, so a caller's error is greppable. */
export const NO_SENDER_ERROR =
  "no_verified_sender: this brokerage has no verified from-address. Configure " +
  "SendGrid (Settings → Integrations) with a verified sender, or connect the " +
  "agent's own mailbox, before sending."

/**
 * The formatted sender, or undefined when none is established.
 *
 * For call sites that pass `from` straight into dispatchEmail/sendEmail:
 * undefined lets sendEmail's own resolution run and, if that also comes up
 * empty, REFUSE with NO_SENDER_ERROR. That is the correct handoff — a caller
 * substituting a placeholder here is precisely the bug, because
 * `params.from || SENDGRID_FROM_EMAIL` means the caller's guess would beat the
 * tenant's real configured sender.
 */
export function formatSenderOrUndefined(sender: OutboundSender | null): string | undefined {
  return sender ? formatSender(sender) : undefined
}
