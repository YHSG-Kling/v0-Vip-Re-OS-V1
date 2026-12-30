/**
 * lib/kernel/email-deliverability.ts
 *
 * EMAIL DELIVERABILITY GUARD (owner rule: "guarantee that the emails don't
 * end up in someone's junk or spam folders"). Honesty first: no one can
 * GUARANTEE the inbox — what the OS can guarantee is that every
 * controllable factor is enforced: (1) the sender domain is AUTHENTICATED
 * (SPF/DKIM via SendGrid domain authentication — probed read-only on the
 * go-live board; unauthenticated domains are the #1 junk-folder cause),
 * (2) every outbound draft is LINTED for the spam-filter triggers before
 * a human releases it (pure, deterministic — the approval queue shows the
 * risk), and (3) suppression hygiene already runs (bounces/complaints
 * never re-mailed — lib/platform/suppression-list). PURE lint; the probe
 * is read-only and provider-gated. compliance_officer owns send hygiene.
 */

export interface SpamLint {
  risk: "low" | "medium" | "high"
  reasons: string[]
}

const SPAM_PHRASES = /\b(act now|buy now|limited time only|100% free|risk[- ]free|no obligation|winner|congratulations you|click here now|once in a lifetime|double your|earn extra cash|guaranteed returns?|cash bonus|be your own boss)\b/i

/** PURE: the spam-filter triggers a HUMAN can fix before release. */
export function lintSpamRisk(subject: string | null, body: string): SpamLint {
  const reasons: string[] = []
  const subj = (subject ?? "").trim()

  if (subj && subj === subj.toUpperCase() && /[A-Z]{4,}/.test(subj)) reasons.push("Subject is ALL CAPS — a classic filter trigger.")
  if ((subj.match(/!/g) ?? []).length >= 2 || (body.match(/!{2,}/g) ?? []).length > 0) reasons.push("Stacked exclamation marks read as promotional.")
  if (SPAM_PHRASES.test(`${subj} ${body}`)) reasons.push("Contains a known spam-trigger phrase (act now / 100% free / guaranteed…).")
  const links = (body.match(/https?:\/\//g) ?? []).length
  if (links > 3) reasons.push(`${links} links — link-heavy mail scores worse; keep it to 1–2.`)
  if (/\$\$\$|£££|€€€/.test(body)) reasons.push("Currency-symbol runs ($$$) trigger filters.")
  const capsWords = (body.match(/\b[A-Z]{5,}\b/g) ?? []).length
  if (capsWords >= 3) reasons.push("Multiple SHOUTED words in the body.")
  if (body.trim().length < 40) reasons.push("Very short body — thin content with a link looks like phishing.")

  const risk = reasons.length === 0 ? "low" : reasons.length <= 2 ? "medium" : "high"
  return { risk, reasons }
}

// The sending account's domain list, read through the ONE egress. F7 (wave 160): the ONE read behind both the go-live
// probe below and the sender resolver (lib/providers/outbound-sender.ts) — SendGrid's own `valid` flag is the verification
// state; nothing stores a copy of it, so a revocation is seen as soon as the short cache lapses.
type DomainList = { ok: true; domains: Array<{ domain?: string; valid?: boolean }> } | { ok: false; status?: number; error?: string }

async function readSenderDomains(apiKey: string): Promise<DomainList> {
  // Through the ONE egress (wave 139, lane 139B: was a raw fetch); the gateway's outcome row feeds SendGrid's derived health.
  const { callConnector } = await import("@/lib/agentic-os/connector-gateway")
  const res = await callConnector<Array<{ domain?: string; valid?: boolean }>>({
    connector: "sendgrid", baseUrl: "https://api.sendgrid.com/v3", path: "whitelabel/domains",
    auth: { style: "bearer", token: apiKey },
  })
  if (!res.ok) return { ok: false, status: res.status, error: res.error }
  return { ok: true, domains: Array.isArray(res.data) ? res.data : [] }
}

const AUTH_DOMAIN_TTL_MS = 60_000
const authDomainCache = new Map<string, { at: number; domains: Set<string> }>()

/** The domains this SendGrid account has authenticated, or NULL when that could not be checked (callers treat every
 *  tenant domain as unverified then — fail closed). A failed read is never cached. */
export async function listAuthenticatedSenderDomains(apiKey: string | null | undefined, now = Date.now()): Promise<Set<string> | null> {
  if (!apiKey) return null
  const hit = authDomainCache.get(apiKey)
  if (hit && now - hit.at < AUTH_DOMAIN_TTL_MS) return hit.domains
  try {
    const list = await readSenderDomains(apiKey)
    if (!list.ok) { authDomainCache.delete(apiKey); return null }
    const domains = new Set(list.domains.filter((d) => d.valid === true && d.domain).map((d) => String(d.domain).toLowerCase()))
    authDomainCache.set(apiKey, { at: now, domains })
    return domains
  } catch {
    authDomainCache.delete(apiKey)
    return null
  }
}

/** READ-ONLY: is at least one SendGrid sender domain fully authenticated
 *  (SPF+DKIM valid)? Provider-gated; never mutates anything. */
export async function probeSendgridDomainAuth(): Promise<
  | { status: "ready"; detail: string }
  | { status: "broken"; detail: string }
  | { status: "not_configured"; detail: string }
> {
  const key = process.env.SENDGRID_API_KEY
  if (!key) return { status: "not_configured", detail: "SENDGRID_API_KEY unset — email sends and domain auth are both unavailable" }
  try {
    const res = await readSenderDomains(key)
    if (!res.ok) return { status: "broken", detail: res.status ? `SendGrid domain list failed (${res.status})` : `SendGrid unreachable (${res.error})` }
    const domains = res.domains
    const valid = domains.filter((x) => x.valid === true)
    if (valid.length > 0) return { status: "ready", detail: `Authenticated sender domain: ${valid.map((v) => v.domain).join(", ")} (SPF/DKIM valid — mail is signed, the junk-folder's #1 cause eliminated)` }
    if (domains.length > 0) return { status: "broken", detail: "Sender domain exists but DNS is NOT validated — finish the CNAME records or mail lands in spam" }
    return { status: "broken", detail: "No authenticated sender domain — set up SendGrid domain authentication before any campaign" }
  } catch (e: any) {
    return { status: "broken", detail: e?.message ?? "SendGrid unreachable" }
  }
}
