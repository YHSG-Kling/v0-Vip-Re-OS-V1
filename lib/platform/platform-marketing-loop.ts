// lib/platform/platform-marketing-loop.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE PLATFORM'S OWN B2B MARKETING LOOP — WAVE 159 (lane 159I).
//
// Owner: "platform marketing needs to be active." Directive 159I: one live PLATFORM-SCOPE loop
//   plan → asset → review → send / publish → receipt → lead intake → sales follow-up,
// ACTIVE as a permissioned workflow, with platform keys, billing and suppression kept apart from every tenant's, and NO real
// marketing communication until opt-ins, legal drafts, sender configuration and public deployment are ready — that state shown
// in English.
//
// WHAT ALREADY RAN (the survivors this module ties together — nothing here is a second engine):
//   plan + asset  lib/platform/product-content-autopilot.ts (Monday cron, campaign_orchestrator) → platform_social_drafts
//   review        app/actions/superadmin/platform-content.ts transitionProductDraftAction (marketing staff, draft → approved)
//   publish       app/actions/superadmin/platform-social.ts (approved drafts only, the company's own channels, permalink receipt)
//   intake        lib/platform/prospect-capture.ts → platform_prospects (site form, reception line, consented capture)
//   follow-up     lib/platform/prospect-followup.ts (daily cron, data_steward) — now sent through lib/providers/dispatch.ts
//                 dispatchPlatformEmail, the PLATFORM SCOPE of the one email dispatcher (159E2 cross-lane: it used to call the raw
//                 sender, outside the footer / unsubscribe enforcement).
// WHAT THIS MODULE ADDS: the platform send kinds and their opt-in rule, the readiness checklist that holds every real send, the
// platform B2B footer (the platform's own name, postal address and a signed unsubscribe link), the platform opt-out writer
// (platform_prospects.details.marketing_opt_out — NEVER the cross-tenant suppression list and never a tenant's), one owner and
// one next trigger per platform campaign, and the live stage counts the growth board shows.
//
// TENANT ISOLATION: nothing here reads or writes a tenant table, takes a brokerage id, or uses a tenant credential. The platform
// scope id (PLATFORM_SCOPE_ID) signs the unsubscribe link; the platform's env sender carries the mail; evidence is the platform's
// own audit log (recordPlatformEvidence).
//
// RESUME 2026-12-07 (owner rulings):
//   OC-21 — platform marketing is VIPAgents.ai winning SUBSCRIBERS (solo agents, teams, brokerages, multi-office operators). It is
//           ACCOUNTABLE to the Platform Sentinel (PLATFORM_MANAGERS.platform_sentinel — the platform-scope persona; the cron's
//           runner stays CRON_MANAGER's). THE CHANNEL RULE (platformOutreachChannel): email where permitted; with no electronic
//           permission, a letter to a lawfully sourced business address may be PROPOSED (never sent or paid for automatically, never
//           to a suppressed person, never around an opt-out); never an automated text or call.
//   OC-27 — the footer's sender is the COMPANY (brand.companyName, VIPAgents.ai) at its postal address; the product is named by the
//           one configurable brand.name (no name chosen yet). A subscriber's brand is never the platform's.

import { loadProductBrand, type ProductBrand } from "@/lib/platform/product-brand"
import { resolveConsentWordingActivation } from "@/lib/kernel/compliance/require-contact-consent"
import { resolveActivePrivacyNotice } from "@/lib/privacy/privacy-notice-evidence"
import { signUnsubscribeLink } from "@/lib/kernel/compliance/unsubscribe-link"
import { isUsableSender } from "@/lib/providers/outbound-sender"
import { PLATFORM_SCOPE_ID } from "@/lib/platform/platform-providers"
import { recordPlatformEvidence } from "@/lib/platform/platform-evidence"
import { CRON_REGISTRY, isDue, type CronEntry } from "@/lib/kernel/cron-dispatch"
import { CRON_MANAGER, MANAGERS, PLATFORM_MANAGERS } from "@/lib/kernel/manager-registry"

type Svc = { from: (table: string) => any }

// ─── SEND KINDS — what the platform may email, and on what basis ─────────────────────────────────────────────────────────────

export const PLATFORM_SEND_KINDS = ["prospect_intro", "prospect_nudge", "platform_newsletter"] as const
export type PlatformSendKind = (typeof PLATFORM_SEND_KINDS)[number]

export interface PlatformSendKindRule {
  label: string
  /** Every platform send is commercial (it promotes the product): the full footer, the opt-out, the readiness hold. */
  commercial: true
  /** True: only to a person whose recorded opt-in used APPROVED wording. False: the person's own request is the basis. */
  needsRecordedOptIn: boolean
  basis: string
}

export const PLATFORM_SEND_KIND_RULES: Readonly<Record<PlatformSendKind, PlatformSendKindRule>> = Object.freeze({
  prospect_intro: { label: "Intro email to a person who asked about the platform", commercial: true, needsRecordedOptIn: false, basis: "the person asked about the platform themselves (site form, phone call or a consented capture)" },
  prospect_nudge: { label: "One follow-up email", commercial: true, needsRecordedOptIn: true, basis: "a recorded marketing opt-in given on approved wording" },
  platform_newsletter: { label: "Platform newsletter", commercial: true, needsRecordedOptIn: true, basis: "a recorded marketing opt-in given on approved wording" },
})

export function isPlatformSendKind(kind: unknown): kind is PlatformSendKind {
  return typeof kind === "string" && (PLATFORM_SEND_KINDS as readonly string[]).includes(kind)
}

/**
 * The platform prospect sources that are NOT the person's own request: a scraped record (lib/recruit-pipeline/recruit-processor.ts
 * `recruit_scrape_unclaimed_territory` — its own comment: "nothing auto-sends to the prospect"), a sourced public post
 * (lib/platform/prospect-sourcer.ts `reddit_os_intent`), a third party's referral (lib/platform/subscriber-referrals.ts `referral:`).
 * The intro's basis is the person's own request, so such a prospect gets no automated intro — platform staff reach them in person,
 * and only a recorded opt-in on approved wording would cover an automated email.
 */
export const PLATFORM_NOT_ASKED_SOURCE = /scrape|_intent$|^referral:/i

/** PURE — did this platform prospect ask about the platform themselves (site form, demo request, reception call, chat)? */
function platformProspectAskedThemselves(source: string | null | undefined): boolean {
  return !PLATFORM_NOT_ASKED_SOURCE.test(String(source ?? "").trim())
}

// ─── OPT-IN / OPT-OUT on the platform's own prospect row ─────────────────────────────────────────────────────────────────────

/** The store key of the platform's marketing opt-in wording (lib/kernel/compliance/consent-component.ts). */
export const PLATFORM_MARKETING_CONSENT_KEY = "platform_marketing_email_opt_in"

/** PURE — a recorded opt-in counts only when the person ticked it on wording that was APPROVED at the time (activation 'active'). */
export function platformOptInRecorded(details: Record<string, unknown> | null | undefined): boolean {
  const c = ((details ?? {}) as { marketing_consent?: Record<string, unknown> }).marketing_consent
  if (!c || c.given !== true || c.key !== PLATFORM_MARKETING_CONSENT_KEY || c.activation_state !== "active") return false
  return !Array.isArray(c.channels) || (c.channels as unknown[]).includes("email")
}

/** PURE — has this person opted out of the platform's marketing email (the platform unsubscribe link)? */
export function platformOptedOut(details: Record<string, unknown> | null | undefined): boolean {
  const o = ((details ?? {}) as { marketing_opt_out?: { at?: unknown } }).marketing_opt_out
  return !!o && typeof o.at === "string" && o.at.length > 0
}

/** The signed, no-login unsubscribe credential for a platform prospect (kind 'p', platform scope). null = no signing key. */
export function platformUnsubscribeLink(prospectId: string): string | null {
  return signUnsubscribeLink({ brokerageId: PLATFORM_SCOPE_ID, kind: "p", id: prospectId })
}

/**
 * THE PLATFORM OPT-OUT WRITER — app/api/unsubscribe (a verified kind 'p' link) is its one caller. It writes ONLY the platform's own
 * prospect row (details.marketing_opt_out). It never touches platform_suppression_list (the cross-tenant do-not-contact list every
 * tenant send reads) or any tenant's list: leaving the platform's marketing must not silence the person's own brokerage. The
 * update is COUNTED (CLAUDE.md §3) — a row that matched nothing is not reported as done.
 */
export async function recordPlatformMarketingOptOut(
  svc: Svc,
  prospectId: string,
  opts: { oneClick: boolean; now?: Date },
): Promise<{ ok: true; already: boolean } | { ok: false; notFound: boolean; error: string }> {
  const { data: row, error } = await svc.from("platform_prospects").select("id, details").eq("id", prospectId).maybeSingle()
  if (error) return { ok: false, notFound: false, error: error.message }
  if (!row) return { ok: false, notFound: true, error: "no such platform prospect" }
  const details = ((row as { details?: Record<string, unknown> | null }).details ?? {}) as Record<string, unknown>
  if (platformOptedOut(details)) return { ok: true, already: true }
  const at = (opts.now ?? new Date()).toISOString()
  const next = { ...details, marketing_opt_out: { at, source: opts.oneClick ? "email_one_click" : "email_footer", scope: "platform_marketing" } }
  const { data: updated, error: upErr } = await svc.from("platform_prospects").update({ details: next, updated_at: at }).eq("id", prospectId).select("id")
  if (upErr) return { ok: false, notFound: false, error: upErr.message }
  if ((updated ?? []).length === 0) return { ok: false, notFound: true, error: "the opt-out matched no row" }
  // The actor is a SYSTEM actor: superadmin_audit_log's live CHECK (superadmin_audit_log_system_actor_named) admits a row with no
  // actor_user_id only when actor_email starts with 'system:' — "public:…" was refused live, and the opt-out went unevidenced.
  await recordPlatformEvidence({ actorUserId: null, actorEmail: "system:platform_unsubscribe", action: "platform_marketing.opt_out", targetType: "platform_prospect", targetId: prospectId, details: { one_click: opts.oneClick } }, { client: svc })
  return { ok: true, already: false }
}

// ─── READINESS — every real send is HELD until all of these are true ─────────────────────────────────────────────────────────

export type PlatformReadinessKey = "opt_in_wording" | "privacy_notice" | "postal_address" | "sender" | "deployment" | "unsubscribe"

export interface PlatformReadinessCheck { key: PlatformReadinessKey; label: string; ok: boolean; detail: string }
export interface PlatformSendReadiness { ready: boolean; checks: PlatformReadinessCheck[]; summary: string }

export interface PlatformReadinessFacts {
  /** resolveConsentWordingActivation(platform_marketing_email_opt_in).state, or "unreadable". */
  optInWording: string
  optInWordingReason?: string | null
  /** resolveActivePrivacyNotice(...).state */
  privacyNotice: string
  postalAddress: string | null
  senderKeyConfigured: boolean
  senderAddressUsable: boolean
  appUrl: string | null
  vercelEnv: string | null
  unsubscribeSignable: boolean
}

const LOCAL_HOST = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:|\/|$)|\.local(:|\/|$)/i

/** PURE — the checklist, in the words a person reads. (Module-private: resolvePlatformSendReadiness is its one door.) */
function platformReadinessFrom(f: PlatformReadinessFacts): PlatformSendReadiness {
  const appUrl = (f.appUrl ?? "").trim()
  const deployed = /^https:\/\/[^/\s]+/i.test(appUrl) && !LOCAL_HOST.test(appUrl) && (!f.vercelEnv || f.vercelEnv === "production")
  const checks: PlatformReadinessCheck[] = [
    { key: "opt_in_wording", label: "Marketing opt-in wording approved", ok: f.optInWording === "active",
      detail: f.optInWording === "active" ? "Approved by the owner and counsel." : f.optInWording === "unreadable" ? "The approval record could not be read." : `Waiting for owner and counsel approval${f.optInWordingReason ? ` — ${f.optInWordingReason}` : "."}` },
    { key: "privacy_notice", label: "Privacy notice approved and published", ok: f.privacyNotice === "active",
      detail: f.privacyNotice === "active" ? "An approved notice is live." : f.privacyNotice === "unreadable" ? "The notice could not be read." : "No approved privacy notice is live yet." },
    { key: "postal_address", label: "Company postal address for email footers", ok: !!f.postalAddress,
      detail: f.postalAddress ? "On file." : "Add the company's postal address in the brand settings on this page." },
    { key: "sender", label: "Platform sending address and email key", ok: f.senderKeyConfigured && f.senderAddressUsable,
      detail: f.senderKeyConfigured && f.senderAddressUsable ? "Configured." : !f.senderKeyConfigured ? "The platform email key is not configured." : "The platform sending address is missing or a placeholder." },
    { key: "deployment", label: "Public site live on a secure production address", ok: deployed,
      detail: deployed ? "Live." : !appUrl ? "The public site address is not set." : f.vercelEnv && f.vercelEnv !== "production" ? "This is not the production deployment." : "The public site address is not a secure, public (https) address." },
    { key: "unsubscribe", label: "Unsubscribe links can be signed", ok: f.unsubscribeSignable,
      detail: f.unsubscribeSignable ? "Ready." : "The signing key for unsubscribe links is not configured." },
  ]
  const missing = checks.filter((c) => !c.ok)
  return {
    ready: missing.length === 0,
    checks,
    summary: missing.length === 0 ? "Ready to send." : `Real sends are held until: ${missing.map((c) => c.label.toLowerCase()).join("; ")}.`,
  }
}

export type PlatformReadinessEnv = { SENDGRID_API_KEY?: string; SENDGRID_FROM_EMAIL?: string; NEXT_PUBLIC_APP_URL?: string; VERCEL_ENV?: string }

/** The live checklist (the two legal reads, the brand's postal address, the platform sender, the deployment, the signing key). */
export async function resolvePlatformSendReadiness(
  svc: Svc,
  opts: { env?: PlatformReadinessEnv; brand?: ProductBrand } = {},
): Promise<PlatformSendReadiness> {
  const env = opts.env ?? (process.env as PlatformReadinessEnv)
  let optInWording = "unreadable", optInWordingReason: string | null = null, privacyNotice = "unreadable"
  try {
    const w = await resolveConsentWordingActivation(svc as never, PLATFORM_MARKETING_CONSENT_KEY)
    optInWording = w.state
    optInWordingReason = w.state === "held" ? w.reason : null
  } catch (e) { optInWordingReason = e instanceof Error ? e.message : String(e) }
  try { privacyNotice = (await resolveActivePrivacyNotice(svc)).state } catch { privacyNotice = "unreadable" }
  const brand = opts.brand ?? await loadProductBrand(svc)
  return platformReadinessFrom({
    optInWording, optInWordingReason, privacyNotice,
    postalAddress: brand.postalAddress ?? null,
    senderKeyConfigured: !!(env.SENDGRID_API_KEY ?? "").trim(),
    senderAddressUsable: isUsableSender(env.SENDGRID_FROM_EMAIL),
    appUrl: env.NEXT_PUBLIC_APP_URL ?? null,
    vercelEnv: env.VERCEL_ENV ?? null,
    unsubscribeSignable: platformUnsubscribeLink("00000000-0000-4000-8000-000000000159") !== null,
  })
}

// ─── THE PLATFORM B2B FOOTER ──────────────────────────────────────────────────────────────────────────────────────────────────

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}

/**
 * PURE — the platform's email: the body (ESCAPED — a composed or model-written body never reaches html raw), then the B2B footer:
 * "Advertisement" unless a recorded opt-in covers it, why the person is receiving it, the COMPANY's name and postal address (OC-27:
 * VIPAgents.ai sends it — brand.companyName — and the product is named by the one configurable brand.name), and a signed no-login
 * unsubscribe link with an RFC 8058 one-click header. `missing` names, in plain English, what a send lacks — the dispatcher refuses a
 * send with anything missing. No real-estate License line: the platform is a software company writing to a business, not a
 * brokerage advertising a property.
 */
export function assemblePlatformEmail(a: { brand: ProductBrand; bodyText: string; signedLink: string | null; baseUrl: string; optInRecorded: boolean }): { html: string; text: string; headers: Record<string, string>; missing: string[] } {
  const base = a.baseUrl.trim().replace(/\/+$/, "")
  const name = (a.brand.companyName ?? "").trim()
  const product = a.brand.name.trim()
  const postal = (a.brand.postalAddress ?? "").trim()
  const unsubUrl = a.signedLink && base ? `${base}/unsubscribe?s=${encodeURIComponent(a.signedLink)}&channel=email` : null
  const oneClickUrl = a.signedLink && base ? `${base}/api/unsubscribe?s=${encodeURIComponent(a.signedLink)}&channel=email` : null
  const missing: string[] = []
  if (!unsubUrl) missing.push("an unsubscribe link (no signing key, or no public site address)")
  if (!/^https:\/\//i.test(base)) missing.push("an https unsubscribe address")
  if (!name) missing.push("the company's name")
  if (!postal) missing.push("the company's postal address")
  const headers: Record<string, string> = oneClickUrl ? { "List-Unsubscribe": `<${oneClickUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : {}
  const why = `You are receiving this because you asked ${name || "us"} about ${product || "our software"}.`
  const bodyHtml = a.bodyText.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("\n")
  const footerHtml = `
<div style="margin-top:24px;padding-top:16px;border-top:1px solid #e5e7eb;text-align:center;font-size:12px;color:#6b7280;">
  ${a.optInRecorded ? "" : `<p style="font-size:13px;font-weight:700;color:#374151;">Advertisement</p>\n  `}<p>${escapeHtml(why)}</p>
  ${postal ? `<p>${escapeHtml(`${name}, ${postal}`)}</p>\n  ` : ""}${unsubUrl ? `<p><a href="${escapeHtml(unsubUrl)}" style="color:#6b7280;text-decoration:underline;">Unsubscribe from ${escapeHtml(name)} marketing email</a> — no login needed, and it takes effect immediately.</p>` : ""}
</div>`
  const text = `${a.bodyText}\n\n---\n${a.optInRecorded ? "" : "ADVERTISEMENT\n"}${why}${postal ? `\n${name}, ${postal}` : ""}${unsubUrl ? `\nUnsubscribe (no login needed, takes effect immediately): ${unsubUrl}` : ""}`
  return { html: `${bodyHtml}\n${footerHtml}`, text, headers, missing }
}

// ─── THE CHANNEL RULE (owner OC-21, 2026-12-07) ───────────────────────────────────────────────────────────────────────────────
// Owner: "e-mail where permitted; where there is no electronic consent the arbiter may propose lawfully sourced, unsuppressed DIRECT
// MAIL (correct postal identity; never used to get around an all-channel opt-out); never an unsolicited automated text or call."
// The rule has exactly three answers — email, a PROPOSED letter, or nothing. A text or a call is not an answer it can give.

/** The plain-English rule the growth board shows beside the loop. */
export const PLATFORM_CHANNEL_RULE = "Email goes only to a person who asked about the product or opted in on approved wording. Without that, a letter to a lawfully sourced business address may be proposed for platform staff to approve — never to someone on the do-not-contact list and never to get around an opt-out. Nothing is printed or paid for automatically, and the platform never texts or calls a prospect automatically."

/** Where a business mailing address on a platform prospect may come from: the person's own word, or a public record of the business. */
const LAWFUL_POSTAL_SOURCES: Readonly<Record<string, string>> = Object.freeze({
  provided_by_person: "the business address the person gave",
  public_license_record: "the business address on their public real estate License record",
  business_registry: "the business address on a public business registry",
})

/** The business mailing address on a prospect row (details.business_mailing_address), judged: lawful, unusable, or absent. */
function businessMailingAddress(details: Record<string, unknown> | null | undefined): { lawful: true; sourceLabel: string } | { lawful: false; problem: string } | null {
  const a = ((details ?? {}) as { business_mailing_address?: unknown }).business_mailing_address
  if (!a || typeof a !== "object") return null
  const r = a as Record<string, unknown>
  const s = (k: string) => (typeof r[k] === "string" ? (r[k] as string).trim() : "")
  if (!s("line1") || !s("city") || !/^[A-Za-z]{2}$/.test(s("state")) || !/^\d{5}(-\d{4})?$/.test(s("zip"))) return { lawful: false, problem: "The business address on file is incomplete." }
  const source = s("source")
  if (!Object.prototype.hasOwnProperty.call(LAWFUL_POSTAL_SOURCES, source)) return { lawful: false, problem: "The business address on file has no lawful source recorded, so it is not used (a scraped address never is)." }
  return { lawful: true, sourceLabel: LAWFUL_POSTAL_SOURCES[source] }
}

/**
 * PURE — THE CHANNEL RULE for one platform touch. Order: the do-not-contact list (unreadable → nothing, fail closed) → an opt-out,
 * which covers EVERY channel (a letter is never the way around it) → email where permitted (a recorded opt-in on approved wording,
 * or — for the intro only — the person's own request) → for a first introduction only, a PROPOSED letter to a lawfully sourced
 * business address, carrying the company's own name and postal address → otherwise nothing (platform staff may reach out in person).
 */
export function platformOutreachChannel(a: {
  kind: PlatformSendKind
  details: Record<string, unknown> | null | undefined
  source: string | null | undefined
  hasEmail: boolean
  /** The platform do-not-contact list's answer for this person's email and phone; null = it could not be read. */
  suppressed: boolean | null
  brand: Pick<ProductBrand, "companyName" | "postalAddress">
}): { channel: "email" | "direct_mail" | "none"; proposalOnly: boolean; reason: string } {
  const none = (reason: string) => ({ channel: "none" as const, proposalOnly: false, reason })
  if (a.suppressed === null) return none("The do-not-contact list could not be read, so nothing is sent or proposed.")
  if (a.suppressed) return none("This person is on the platform's do-not-contact list.")
  const d = (a.details ?? {}) as Record<string, unknown>
  if (platformOptedOut(d) || d.do_not_contact === true) return none("This person opted out of the platform's marketing; no other channel is used to get around that.")
  const rule = PLATFORM_SEND_KIND_RULES[a.kind]
  const optIn = platformOptInRecorded(d)
  if (a.hasEmail && (optIn || (!rule.needsRecordedOptIn && platformProspectAskedThemselves(a.source)))) {
    return { channel: "email", proposalOnly: false, reason: `Email is permitted: ${optIn ? "a recorded marketing opt-in given on approved wording" : rule.basis}.` }
  }
  if (a.kind !== "prospect_intro") return none("There is no permission to email, and a letter is only ever proposed for a first introduction.")
  const addr = businessMailingAddress(d)
  if (!addr) return none("There is no permission to email and no business mailing address on file. Platform staff may reach out in person; the platform never texts or calls automatically.")
  if (!addr.lawful) return none(`There is no permission to email. ${addr.problem}`)
  const company = (a.brand.companyName ?? "").trim(), postal = (a.brand.postalAddress ?? "").trim()
  if (!company || !postal) return none("There is no permission to email, and a letter cannot be proposed until the company's name and postal address are on file — a letter must say who sent it.")
  return { channel: "direct_mail", proposalOnly: true, reason: `There is no permission to email. A letter from ${company} to ${addr.sourceLabel} is proposed for platform staff to approve; nothing is printed or paid for automatically.` }
}

/**
 * OC-21 — THE LETTER PROPOSER, the channel rule's one alternative to email. The daily follow-up sweep runs it after the email intro
 * rung (lib/platform/prospect-followup.ts runProspectFollowupSweep — the email ladder keeps its two rungs). A 'new' prospect past
 * the human window, never touched, with a business mailing address on file and no proposal yet, no open handoff and no callback.
 * Every identifier is checked against the platform do-not-contact list (a read that fails answers "unreadable" → nothing); the ONE
 * rule decides; only a `direct_mail` answer is recorded — on the prospect's own row (details.direct_mail_proposal: the update is
 * COUNTED and lands only on a row that has none, so a second run proposes nothing new) and in the platform's evidence. No print
 * order, no mail provider, no spend: platform staff decide. Returns how many were proposed and whether the candidates were readable.
 */
export async function proposePlatformLetters(
  svc: Svc,
  a: { brand: Pick<ProductBrand, "companyName" | "postalAddress">; now: Date; createdBefore: string; batch: number },
): Promise<{ proposed: number; unreadable: boolean }> {
  const nowIso = a.now.toISOString()
  const { data, error } = await svc.from("platform_prospects")
    .select("id, email, phone, source, details")
    .eq("status", "new")
    .eq("followup_count", 0)
    .not("details->>business_mailing_address", "is", null)
    .is("details->>direct_mail_proposal", null)
    .is("details->human_handoff", null)
    .is("details->callback", null)
    .lt("created_at", a.createdBefore)
    .order("created_at", { ascending: true })
    .limit(a.batch)
  if (error) { console.error(`[platform-marketing-loop] letter candidates unreadable — none proposed this run: ${error.message}`); return { proposed: 0, unreadable: true } }
  const { isSuppressedAny } = await import("@/lib/platform/suppression-list")
  let proposed = 0
  for (const p of (data ?? []) as Array<{ id: string; email: string | null; phone: string | null; source: string | null; details: Record<string, unknown> | null }>) {
    const suppressed = await isSuppressedAny({ email: p.email, phone: p.phone ?? null }, svc).catch(() => null)
    const decision = platformOutreachChannel({ kind: "prospect_intro", details: p.details, source: p.source, hasEmail: !!p.email, suppressed, brand: a.brand })
    if (decision.channel !== "direct_mail") continue
    const details = (p.details ?? {}) as Record<string, unknown>
    const addressSource = ((details.business_mailing_address ?? {}) as Record<string, unknown>).source ?? null
    const proposal = { status: "proposed", proposed_at: nowIso, kind: "prospect_intro_letter", address_source: addressSource, reason: decision.reason, approved: false, printed: false }
    const { data: stamped, error: stampErr } = await svc.from("platform_prospects")
      .update({ details: { ...details, direct_mail_proposal: proposal }, updated_at: nowIso })
      .eq("id", p.id)
      .is("details->>direct_mail_proposal", null)
      .select("id")
    if (stampErr || ((stamped ?? []) as unknown[]).length === 0) { console.error(`[platform-marketing-loop] letter proposal NOT recorded for ${p.id}: ${stampErr?.message ?? "matched no row"}`); continue }
    await recordPlatformEvidence({ actorUserId: null, actorEmail: "system:prospect_followup", action: "platform_marketing.direct_mail_proposed", targetType: "platform_prospect", targetId: p.id, details: { kind: "prospect_intro_letter", address_source: addressSource, reason: decision.reason, sent: false, spend_usd: 0 } }, { client: svc })
    proposed++
  }
  return { proposed, unreadable: false }
}

// ─── ONE OWNER AND ONE NEXT TRIGGER PER PLATFORM CAMPAIGN ─────────────────────────────────────────────────────────────────────

export const PLATFORM_CAMPAIGNS = [
  { key: "prospect_followup", name: "Prospect follow-up emails", cronPath: "/api/cron/platform-prospect-followup", stage: "Sales follow-up" },
  { key: "weekly_product_content", name: "Weekly product posts and video", cronPath: "/api/cron/platform-product-autopilot", stage: "Plan and asset" },
] as const

/** PURE — the next minute (UTC) a 5-field schedule is due after `now`, within the horizon; null when it never is. */
function nextCronRunAt(schedule: string, now: Date, horizonDays = 8): Date | null {
  const start = new Date(now.getTime())
  start.setUTCSeconds(0, 0)
  for (let i = 1; i <= horizonDays * 24 * 60; i++) {
    const at = new Date(start.getTime() + i * 60_000)
    if (isDue(schedule, at)) return at
  }
  return null
}

export interface PlatformCampaignOwnership {
  key: string; name: string; stage: string
  /** The ONE accountable manager (OC-21: the Platform Sentinel) — its key is never rendered; its label is. */
  ownerKey: string | null; owner: string | null
  /** The manager the cron registry names to RUN the schedule (CRON_MANAGER) — the worker, not the accountable owner. */
  runnerKey: string | null; runner: string | null
  nextTriggerAt: string | null
  ok: boolean; problem: string | null
}

/** The platform's accountable manager (OC-21 / G159-15): VIPAgents.ai's own business answers to the Platform Sentinel. */
const PLATFORM_ACCOUNTABLE: "platform_sentinel" = "platform_sentinel"

/**
 * PURE — every active platform campaign has EXACTLY ONE accountable owner (the Platform Sentinel, PLATFORM_MANAGERS), ONE manager
 * that runs its schedule (CRON_MANAGER) and ONE next trigger (its one schedule's next run). A campaign whose cron is unregistered,
 * registered twice, unaccountable, run by nobody or never due is reported with the problem in plain English — an orphaned follow-on
 * is visible on the board, never silent. (Module-private: loadPlatformMarketingLoop is its one door.)
 */
function platformCampaignOwnership(
  now: Date,
  registry: readonly CronEntry[] = CRON_REGISTRY,
  runners: Readonly<Record<string, string>> = CRON_MANAGER,
  accountable: Readonly<Record<string, { label: string }>> = PLATFORM_MANAGERS,
  campaigns: ReadonlyArray<{ key: string; name: string; cronPath: string; stage: string }> = PLATFORM_CAMPAIGNS,
): PlatformCampaignOwnership[] {
  return campaigns.map((c) => {
    const entries = registry.filter((e) => e.path === c.cronPath)
    const owner = accountable[PLATFORM_ACCOUNTABLE]?.label ?? null
    const runnerKey = runners[c.cronPath] ?? null
    const runner = runnerKey ? ((MANAGERS as Record<string, { label: string }>)[runnerKey]?.label ?? null) : null
    const next = entries.length === 1 ? nextCronRunAt(entries[0].schedule, now) : null
    const problem = entries.length === 0 ? "Its schedule is not registered, so it never runs."
      : entries.length > 1 ? "It is scheduled more than once."
      : !owner ? "No one is accountable for it."
      : !runner ? "No manager runs its schedule."
      : !next ? "Its schedule never comes due."
      : null
    return { key: c.key, name: c.name, stage: c.stage, ownerKey: owner ? PLATFORM_ACCOUNTABLE : null, owner, runnerKey, runner, nextTriggerAt: next ? next.toISOString() : null, ok: problem === null, problem }
  })
}

// ─── THE LOOP, LIVE — what the growth board shows ─────────────────────────────────────────────────────────────────────────────

/** `owner` is the ONE accountable manager (the Platform Sentinel); `runBy` is who does the stage's work (a manager or staff). */
export interface PlatformLoopStage { key: string; label: string; count: number | null; detail: string; owner: string; runBy: string }
export interface PlatformLoopView {
  stages: PlatformLoopStage[]; readiness: PlatformSendReadiness; campaigns: PlatformCampaignOwnership[]; heldSendsThisWeek: number | null
  /** OC-21: letters PROPOSED in the last 30 days for people with no electronic permission (none sent or paid for automatically). */
  directMailProposals: number | null
  channelRule: string
}

const DAY_MS = 86_400_000
const managerLabel = (key: string | null | undefined): string => (key ? (MANAGERS as Record<string, { label: string }>)[key]?.label : null) ?? "Platform staff"

export async function loadPlatformMarketingLoop(svc: Svc, now: Date = new Date()): Promise<PlatformLoopView> {
  const iso = (ms: number) => new Date(ms).toISOString()
  const nowMs = now.getTime()
  const rows = async (q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Array<Record<string, unknown>> | null> => {
    try { const { data, error } = await q; return error ? null : ((data ?? []) as Array<Record<string, unknown>>) } catch { return null }
  }
  const [drafts, posted, emails, fresh, working, held, letters] = await Promise.all([
    rows(svc.from("platform_social_drafts").select("id, status, media_type, video_url, scheduled_for").in("status", ["draft", "approved"]).limit(1000)),
    rows(svc.from("platform_social_drafts").select("id, permalink").eq("status", "posted").gte("updated_at", iso(nowMs - 30 * DAY_MS)).limit(1000)),
    // The RECEIPT is the one dispatcher's (platform_marketing.email_sent, written only when the provider accepted the send) — it covers
    // every platform email kind; the ladder's own intro_sent / nudge_sent rows would miss the newsletter and double-count nothing new.
    rows(svc.from("superadmin_audit_log").select("id").eq("action", "platform_marketing.email_sent").gte("created_at", iso(nowMs - 30 * DAY_MS)).limit(1000)),
    rows(svc.from("platform_prospects").select("id").gte("created_at", iso(nowMs - 30 * DAY_MS)).limit(1000)),
    rows(svc.from("platform_prospects").select("id, status").in("status", ["contacted", "demo_scheduled", "trial"]).limit(1000)),
    rows(svc.from("superadmin_audit_log").select("id").eq("action", "platform_marketing.sends_held").gte("created_at", iso(nowMs - 7 * DAY_MS)).limit(1000)),
    rows(svc.from("superadmin_audit_log").select("id").eq("action", "platform_marketing.direct_mail_proposed").gte("created_at", iso(nowMs - 30 * DAY_MS)).limit(1000)),
  ])
  const readiness = await resolvePlatformSendReadiness(svc)
  const unread = "Could not be read just now."
  const weekAhead = nowMs + 7 * DAY_MS
  const planned = drafts?.filter((d) => { const t = Date.parse(String(d.scheduled_for ?? "")); return Number.isFinite(t) && t >= nowMs && t <= weekAhead }) ?? null
  const assetsReady = drafts?.filter((d) => d.status === "draft" && (d.media_type !== "video" || !!d.video_url)) ?? null
  const waitingVideo = drafts?.filter((d) => d.status === "draft" && d.media_type === "video" && !d.video_url).length ?? 0
  const inReview = drafts?.filter((d) => d.status === "draft") ?? null
  const approved = drafts?.filter((d) => d.status === "approved") ?? null
  const withReceipt = posted?.filter((p) => !!p.permalink) ?? null
  // OC-21 / G159-15: every stage answers to ONE accountable manager, the Platform Sentinel; the worker is named beside it. The two
  // cron-run stages take their worker from the cron registry's own owner (CRON_MANAGER), never a second hand-kept list.
  const accountable = (PLATFORM_MANAGERS as Record<string, { label: string }>)[PLATFORM_ACCOUNTABLE]?.label ?? "Nobody is accountable yet"
  const runnerOf = (key: string) => managerLabel((CRON_MANAGER as Record<string, string>)[PLATFORM_CAMPAIGNS.find((c) => c.key === key)?.cronPath ?? ""])
  const contentRunner = runnerOf("weekly_product_content"), followupRunner = runnerOf("prospect_followup")
  const staff = "Platform marketing staff"
  const stages: PlatformLoopStage[] = [
    { key: "plan", label: "Plan", count: planned?.length ?? null, owner: accountable, runBy: contentRunner,
      detail: planned ? "Posts on the calendar for the next seven days (written every Monday)." : unread },
    { key: "asset", label: "Asset", count: assetsReady?.length ?? null, owner: accountable, runBy: managerLabel("asset_manager"),
      detail: assetsReady ? `Drafts with their text or video ready${waitingVideo ? `; ${waitingVideo} still waiting for a video` : ""}.` : unread },
    { key: "review", label: "Review", count: inReview?.length ?? null, owner: accountable, runBy: staff,
      detail: inReview ? "Drafts waiting for a marketing staff member to approve or discard." : unread },
    { key: "publish", label: "Send / publish", count: approved?.length ?? null, owner: accountable, runBy: staff,
      detail: approved ? `Approved posts waiting to be posted to the company's own channels. Email: ${readiness.ready ? "ready to send" : "held — see the checklist"}.` : unread },
    { key: "receipt", label: "Receipt", count: withReceipt && emails ? withReceipt.length + emails.length : null, owner: accountable, runBy: contentRunner,
      detail: withReceipt && emails ? `In the last 30 days: ${withReceipt.length} posts with a live link, ${emails.length} emails the provider accepted.` : unread },
    { key: "intake", label: "Lead intake", count: fresh?.length ?? null, owner: accountable, runBy: followupRunner,
      detail: fresh ? "New prospective subscribers in the last 30 days (site form, phone line, consented capture). They are the platform's, never a subscriber's leads." : unread },
    { key: "followup", label: "Sales follow-up", count: working?.length ?? null, owner: accountable, runBy: followupRunner,
      detail: working ? "Prospects being worked: contacted, demo booked or on a trial." : unread },
  ]
  return { stages, readiness, campaigns: platformCampaignOwnership(now), heldSendsThisWeek: held ? held.length : null, directMailProposals: letters ? letters.length : null, channelRule: PLATFORM_CHANNEL_RULE }
}
