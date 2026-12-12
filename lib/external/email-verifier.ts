/**
 * lib/external/email-verifier.ts
 *
 * Tiered email verification — cheap → expensive. Drives the canonical `email_verified` flag the
 * AI-ISA channel resolver gates on, without burning the PDL email-validate budget on every email.
 *
 *   Tier 1 (free, ~0ms)    — RFC 5322 syntax + disposable/role-account hostlist sanity.
 *   Tier 2 (free, ~50-200ms) — DNS MX lookup; an address whose domain has no MX cannot receive mail.
 *   Tier 3 ($0.01)          — PeopleDataLabs email/validate (lib/external/peopledata-client
 *                              validateEmailViaPeopleData). Authoritative; only called when Tier 1+2
 *                              pass and the caller asks for it (deep=true).
 *
 * The cascade short-circuits at the first FAIL — a syntactically invalid address never hits DNS,
 * a domain with no MX never hits PDL. Cost is bounded; speed scales with the question being asked.
 */
import { promises as dns } from "node:dns"

const DISPOSABLE_DOMAINS = new Set<string>([
  "mailinator.com", "10minutemail.com", "guerrillamail.com", "yopmail.com",
  "trashmail.com", "tempmail.com", "throwawaymail.com", "fakeinbox.com",
  "discard.email", "getnada.com", "dispostable.com",
])
// Exported (lane 73A) so lib/lead-pipeline/unknown-sender-identification.ts's automated-sender
// prefilter can REUSE the no-reply/postmaster/webmaster members here rather than hand-rolling a
// second copy (CLAUDE.md §6: one vocabulary per function) — it extends this set with bounce-
// specific local parts (mailer-daemon, bounce, autoreply…) this file has no reason to know about,
// it never redefines these three.
export const ROLE_LOCAL_PARTS = new Set<string>([
  "info", "support", "sales", "admin", "contact", "hello", "marketing",
  "office", "team", "billing", "no-reply", "noreply", "postmaster", "webmaster",
])
/**
 * Local parts that are ALWAYS machine-generated — a human never sends FROM, or reads, one of these.
 * A strict subset of "role": `info@` / `sales@` stay ROLE (deliverable, often a real small-business
 * owner), these never are. MOVED HERE by lane 85B (wave 85) from
 * lib/lead-pipeline/unknown-sender-identification.ts, where it was a file-local set, so the lead
 * identity gate (lib/lead-pipeline/canonical-lead-eligibility.ts::leadEmailProblem) and the
 * unknown-sender prefilter read ONE vocabulary (CLAUDE.md §6). It extends ROLE_LOCAL_PARTS'
 * no-reply/postmaster/webmaster members, never redefines them.
 */
export const AUTOMATED_LOCAL_PARTS: ReadonlySet<string> = new Set<string>([
  ...["noreply", "no-reply", "postmaster", "webmaster"].filter((p) => ROLE_LOCAL_PARTS.has(p)),
  "mailer-daemon", "mailerdaemon", "bounce", "bounces", "bounced",
  "autoreply", "auto-reply", "auto_reply", "donotreply", "do-not-reply", "do_not_reply",
  "notifications", "notification", "digest", "newsletter", "alerts", "updates",
  "unsubscribe", "opt-out", "optout",
])

/**
 * PURE — is this local part an automated mailbox? THE ONE RULE (lane 90B, wave 90 — lane 89E §7's
 * "noreply cost leak"): both readers of AUTOMATED_LOCAL_PARTS (the lead gate's leadEmailProblem and the
 * unknown-sender prefilter) matched the local part EXACTLY, so `esignature-noreply@google.com`,
 * `noreply-dmarc@`, `notifications-noreply@`, `no_reply@` and `noreply+abc123@` all read as a person:
 * the prefilter let them through to the classifier and PeopleData ($0.25/match) before the gate
 * refused the same address as an automated mailbox. The rule now reads the local part three ways —
 * exact, with separators collapsed (`no_reply` → `noreply`), and token-wise on `. _ - +` (any token
 * that IS an automated part). A real person's address never carries a whole `noreply`/`bounce`/
 * `mailer-daemon` token, so the false-positive surface is the surname list already excluded above.
 */
export function isAutomatedLocalPart(local: string | null | undefined): boolean {
  const l = (local ?? "").trim().toLowerCase()
  if (!l) return false
  if (AUTOMATED_LOCAL_PARTS.has(l)) return true
  if (AUTOMATED_LOCAL_PARTS.has(l.replace(/[._+-]/g, ""))) return true
  return l.split(/[._+-]+/).some((t) => t.length > 0 && AUTOMATED_LOCAL_PARTS.has(t))
}
// RFC 5322 — pragmatic regex: local-part chars + @ + dot-separated domain labels.
const SYNTAX_RE = /^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/

export interface EmailVerificationResult {
  /** Final verdict: the address is fit to receive mail and worth contacting. */
  verified:        boolean
  /** Highest tier reached before a verdict was returned (1=syntax, 2=MX, 3=PDL). */
  tier:            1 | 2 | 3
  /** Sub-reason when verified=false. */
  reason:          string | null
  /** Coarse classification surfaced by Tier 1/2 alone. */
  isRoleAccount?:  boolean
  isDisposable?:   boolean
  /** True when the domain has at least one MX record. */
  hasMx?:          boolean
  /** When deep=true and Tier 3 ran, the underlying PDL response is here for audit. */
  pdl?:            unknown
  /** Approximate USD spend on this call (0 for Tier 1+2, ~0.01 if Tier 3 ran). */
  cost:            number
}

/** Pure: Tier 1 only — RFC sanity + disposable/role hostlist. No I/O. */
export function checkEmailSyntax(email: string): EmailVerificationResult {
  const e = (email ?? "").trim().toLowerCase()
  if (!e || !SYNTAX_RE.test(e)) {
    return { verified: false, tier: 1, reason: "Invalid email syntax (RFC 5322)", cost: 0 }
  }
  const [local, domain] = e.split("@")
  const isDisposable  = DISPOSABLE_DOMAINS.has(domain)
  const isRoleAccount = ROLE_LOCAL_PARTS.has(local)
  if (isDisposable) {
    return { verified: false, tier: 1, reason: "Disposable email domain", isDisposable, cost: 0 }
  }
  // Role accounts are deliverable but not personal — caller decides; flag, don't reject at Tier 1.
  return { verified: true, tier: 1, reason: null, isRoleAccount, isDisposable: false, cost: 0 }
}

/** Tier 2 — Tier 1 + DNS MX lookup. Free, ~50-200ms. */
export async function checkEmailMx(email: string): Promise<EmailVerificationResult> {
  const t1 = checkEmailSyntax(email)
  if (!t1.verified) return t1  // syntax/disposable fail short-circuits
  const domain = email.trim().toLowerCase().split("@")[1]
  try {
    const mx = await dns.resolveMx(domain)
    const hasMx = Array.isArray(mx) && mx.length > 0
    if (!hasMx) return { ...t1, verified: false, tier: 2, reason: "Domain has no MX record", hasMx: false }
    return { ...t1, tier: 2, hasMx: true }
  } catch (err) {
    return { ...t1, verified: false, tier: 2, reason: `MX lookup failed: ${err instanceof Error ? err.message : String(err)}`, hasMx: false }
  }
}

/** Tier 3 — Tier 1 + Tier 2 + PDL email/validate (authoritative). ~$0.01 per call. */
export async function verifyEmailDeep(email: string): Promise<EmailVerificationResult> {
  const t2 = await checkEmailMx(email)
  if (!t2.verified) return t2  // already failed — don't waste PDL budget
  const { validateEmailViaPeopleData } = await import("./peopledata-client")
  const { data, cost, held } = await validateEmailViaPeopleData(email)
  // WAVE 157 (157K): a HELD deep check (PeopleData dormant, D04) is reported as what ran — tier 2 (syntax + MX) — never as tier 3.
  if (!data && held) return { ...t2, tier: 2, cost: t2.cost, reason: `deep validation not run — ${held}` }
  if (!data) return { ...t2, tier: 3, cost: t2.cost + cost, reason: "PDL email-validate returned no data" }
  return {
    ...t2,
    tier: 3,
    verified: data.isVerified,
    reason: data.isVerified ? null : (data.reason ?? data.status ?? "PDL marked address not verified"),
    isRoleAccount: data.isRoleAccount ?? t2.isRoleAccount,
    isDisposable:  data.isDisposable  ?? t2.isDisposable,
    pdl: data.raw,
    cost: t2.cost + cost,
  }
}
