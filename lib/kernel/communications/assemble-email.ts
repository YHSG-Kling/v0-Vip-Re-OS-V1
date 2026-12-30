/**
 * lib/kernel/communications/assemble-email.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Kernel OS mandatory email assembly order:
 *   body → user signature → unsubscribe block (sender + postal address + link) → legal disclosures
 *
 * RULE: This function MUST be called for:
 *   - manual email sends
 *   - AI-generated drafts
 *   - market update emails
 *   - newsletter and campaign email sends
 *   - ISA email follow-up
 *
 * The signature is ALWAYS below the body and ABOVE unsubscribe + legal.
 *
 * WAVE 159 (lane 159E2) — THE MARKETING FOOTER IS COMPLETE OR THE SEND DOES NOT GO. A commercial email (CAN-SPAM, FTC compliance
 * guide retrieved 2026-12-04) must identify the sender, carry a valid physical postal address, and offer a working opt-out that
 * asks for nothing beyond one page; Gmail and Yahoo's bulk-sender rules (Google Workspace help 81126, retrieved 2026-12-04) and
 * RFC 8058 add the one-click `List-Unsubscribe` + `List-Unsubscribe-Post` headers. At base the footer carried no sender name and
 * NO postal address at all (lib/kernel/compliance/consent-component.ts promised "{brand}'s postal address" in every email — it
 * was false), and a recipient with no contact row (an address-only newsletter subscriber) got no footer and no header. Now the
 * footer names the brokerage and its postal address (brokerages row, tenant-pinned), and every recipient kind has a credential:
 * the contact's own token (m910), or — for a lead, an address-only subscriber, or a commercial send to a token-less contact — the
 * signed link (lib/kernel/compliance/unsubscribe-link.ts signUnsubscribeLink). `footer.missing` says, in plain English, what a commercial send still
 * lacks; lib/providers/dispatch.ts refuses a commercial send while it is non-empty (fail closed AT THE DISPATCHER, not per
 * template).
 *
 * RE-ASSEMBLY IS IDEMPOTENT: the appended tail is wrapped in `<div data-vip-email-tail="v1">`. A body that was already assembled
 * (app/api/contacts/send-isa-email, lib/campaign-sequences/render-step.ts → dispatchEmail) has its old tail cut and a fresh one
 * built, so a message never carries two signatures and two footers (it did at base).
 *
 * TWO PUBLISHERS (159E2 resume — owner ruling OC-21). The platform (VIPAgents.ai) mailing a prospective SUBSCRIBER is not a tenant:
 * it rides a staff member's home brokerage only as a delivery key, and at base that brokerage's signature, Equal Housing line and
 * (for a marketing send) name and postal address were stamped on the platform's mail. `publisher: 'platform'` assembles the
 * platform's own: its legal name and postal address (lib/platform/product-brand.ts), no tenant signature, no License # (it is not
 * a brokerage), no real-estate disclosure, and its own signed opt-out (kind 'p'). The dispatcher decides the publisher
 * (lib/providers/campaign-purpose.ts emailPublisherFor) and admits 'platform' only from platform staff.
 */

import { createServiceClient } from '@/lib/supabase/service'
import { resolveUserTeam } from '@/lib/kernel/resolve-user-team'
import { signUnsubscribeLink, PLATFORM_UNSUBSCRIBE_SCOPE } from '@/lib/kernel/compliance/unsubscribe-link'
import type { ConsentPurpose } from '@/lib/kernel/compliance/require-contact-consent'

export interface AssembleEmailParams {
  bodyHtml: string
  bodyText?: string
  userId: string
  brokerageId: string
  contactId?: string | null
  /** 159E2: the recipient LEAD (leads.id) when there is no contact — a signed link, not the lead id, on a commercial send. */
  leadId?: string | null
  /** 159E2: the recipient address — the credential of last resort for an address-only commercial send (signed). */
  recipientEmail?: string | null
  /** 159E2: the dispatcher's primary-purpose verdict (campaign-purpose.ts classifyEmailPrimaryPurpose). */
  commercial?: boolean
  /**
   * 159E2 (follow-up): the consent purpose a recorded consent must COVER for this commercial message to go without the
   * "Advertisement" label (the campaign purpose's own consentPurpose, else the broad real-estate grant). Unset → the broad grant.
   */
  consentPurpose?: ConsentPurpose | null
  /** Controls whether unsubscribe block is appended */
  channelPurpose?: 'conversation' | 'campaign' | 'update' | 'transactional'
  /**
   * 159E2 (resume — OC-21): WHOSE email this is. 'tenant' (the default): the brokerage's signature waterfall, name, postal address,
   * License # and real-estate disclosures. 'platform': the platform's own identity and nothing of a tenant's (see the header).
   */
  publisher?: 'tenant' | 'platform'
}

/** 159E2: what the footer carries — and, for a commercial send, what it still lacks. */
export interface EmailFooterState {
  /** token = the contact's m910 token; signed = the signed link; legacy = an entity-id link (no one-click); none. */
  credential: 'token' | 'signed' | 'legacy' | 'none'
  unsubscribeUrl: string | null
  /** RFC 8058 one-click advertised (List-Unsubscribe-Post). */
  oneClick: boolean
  senderName: string | null
  postalAddress: string | null
  /**
   * CAN-SPAM 15 U.S.C. 7704(a)(5)(A)(i): a commercial email is identified clearly and conspicuously as an advertisement UNLESS
   * the recipient gave prior affirmative consent. `labelled` false only when a recorded consent (contact_consent_events, read
   * through require-contact-consent.ts consentScopeFor / answerConsentQuestion) names email and covers the message's purpose —
   * `consentEventId` is that row. No record, a legacy row, a narrower purpose, a lead, an address, an unreadable ledger → labelled.
   */
  advertisement: { labelled: boolean; consentEventId: string | null; basis: string }
  /** The brokerage of record's License # line ("FL License # …"): the office's, else the brokerage's (resolveBrandContext). */
  licenseLine: string | null
  /** 'not_applicable' — the platform's own email (a software company, not a brokerage: no License # applies). */
  licenseSource: 'office' | 'brokerage' | 'none' | 'not_applicable'
  /**
   * 159E2 (resume — owner ruling on the office imprint, OC-13): when the License # is the OFFICE's, the office's own name (DBA,
   * else legal name) is printed beside it — the line never reads as the parent brokerage's. null when the line is the brokerage's.
   */
  officeImprint: string | null
  /** 159E2 (resume — OC-21): whose identity the footer carries. */
  publisher: 'tenant' | 'platform'
  /** Plain English, one line per gap; EMPTY = a complete marketing footer. */
  missing: string[]
}

export interface AssembledEmail {
  html: string
  text: string
  /** Whether a user or brokerage signature was appended */
  signatureIncluded: boolean
  /** Whether an unsubscribe block was appended */
  unsubscribeIncluded: boolean
  /** Whether legal disclosures were appended */
  disclosuresIncluded: boolean
  /**
   * Wave 148 (lane 148B — C16 + CAN-SPAM / RFC 8058): the MIME headers a marketing email carries so a mailbox provider can
   * offer its own one-click "Unsubscribe": `List-Unsubscribe: <https://…/api/unsubscribe?t=…>` and, when the link carries a
   * verified credential, `List-Unsubscribe-Post: List-Unsubscribe=One-Click`. Empty for transactional mail. The provider adapter
   * (lib/providers/messaging sendEmail → SendGrid `headers`) puts them on the wire.
   */
  headers: Record<string, string>
  /** 159E2 — the footer's state (the dispatcher's fail-closed check reads `missing`). */
  footer: EmailFooterState
}

/** The wrapper every assembled tail carries — how a second assembly recognises (and replaces) the first. */
export const EMAIL_TAIL_MARKER = '<div data-vip-email-tail="v1">'

/** Strip HTML tags for plain-text fallback */
function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

type BrokerageIdentityRow = { name?: string | null; dba?: string | null; address?: string | null; address_line2?: string | null; city?: string | null; state?: string | null; zip?: string | null }

/** PURE — the sender's business name and a mailable postal address (street + city/state + a 5-digit ZIP), or null each.
 *  Exported (wave 159 round Y, lane Y2): the Design Studio's printed and email newsletter read the sender's address by THIS rule
 *  from the same row (lib/design-studio/design-store.ts prepareExport), so the page and the email footer can never disagree. */
export function senderIdentityFrom(row: BrokerageIdentityRow | null): { senderName: string | null; postalAddress: string | null } {
  const t = (v: string | null | undefined) => String(v ?? '').trim()
  const senderName = t(row?.dba) || t(row?.name) || null
  const street = [t(row?.address), t(row?.address_line2)].filter(Boolean).join(', ')
  const locality = [t(row?.city), [t(row?.state), t(row?.zip)].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  const composed = [street, locality].filter(Boolean).join(', ')
  const postalAddress = street && /\b\d{5}(?:-\d{4})?\b/.test(composed) ? composed : null
  return { senderName, postalAddress }
}

/**
 * 159E2 (follow-up) — THE ADVERTISEMENT IDENTIFICATION, keyed off the RECORDED consent. The label is dropped only when the
 * recipient is a contact whose newest email consent row is a grant that names email and covers this message's purpose (the
 * one scope reader, require-contact-consent.ts — never a second reading of the ledger). Every other case keeps the label: no
 * record, a pre-scope (legacy) row, a narrower purpose, a lead or a bare address (no consent record to read here), and a ledger
 * that could not be read (fail closed — an unread record is never prior consent).
 */
async function advertisementIdentification(
  supabase: ReturnType<typeof createServiceClient>,
  p: { brokerageId: string; contactId?: string | null; consentPurpose?: ConsentPurpose | null },
): Promise<EmailFooterState['advertisement']> {
  if (!p.contactId) return { labelled: true, consentEventId: null, basis: 'no consent record: the recipient is not a contact' }
  try {
    const { consentScopeFor, answerConsentQuestion } = await import('@/lib/kernel/compliance/require-contact-consent')
    const scope = await consentScopeFor(supabase, { brokerageId: p.brokerageId, contactId: p.contactId })
    const answer = answerConsentQuestion(scope, { channel: 'email', purpose: p.consentPurpose ?? 'real_estate_services' })
    return answer.allowed && answer.basis === 'consent_record' && answer.consentEventId
      ? { labelled: false, consentEventId: answer.consentEventId, basis: answer.reason }
      : { labelled: true, consentEventId: null, basis: answer.reason }
  } catch (e) {
    return { labelled: true, consentEventId: null, basis: `the consent record could not be read (${e instanceof Error ? e.message : String(e)})` }
  }
}

/**
 * 159E2 (follow-up) — THE BROKERAGE OF RECORD'S LICENSE LINE through the one brand cascade (lib/branding/resolve-brand-context.ts,
 * office tier included: the sending agent's office when it holds its own License #, else the brokerage's). A refused or failed
 * read yields no line, and the dispatcher then refuses the commercial send (fail closed), saying so.
 */
type LicenseState = { line: string | null; source: EmailFooterState['licenseSource']; office: string | null }

/** OI-W160-13: the logo header of a tenant's marketing email (marked so a second assembly replaces it). */
const EMAIL_LOGO_MARKER = '<div data-vip-email-logo="v1">'
const EMAIL_LOGO_BLOCK = /<div data-vip-email-logo="v1">[\s\S]*?<\/div>\s*/g

async function brokerageLicenseFor(p: { brokerageId: string; userId: string }): Promise<LicenseState> {
  try {
    const { resolveBrandContext } = await import('@/lib/branding/resolve-brand-context')
    const brand = await resolveBrandContext({ brokerageId: p.brokerageId, agentUserId: p.userId || null })
    const line = brand.display.brokerageLicenseLine ?? null
    // 159E2 (resume): the OFFICE's line carries the office's name (the same cascade read — resolveBrandContext officeName).
    const office = brand.source.brokerageLicense === 'office'
    return line ? { line, source: office ? 'office' : 'brokerage', office: office ? (String(brand.officeName ?? '').trim() || null) : null } : { line: null, source: 'none', office: null }
  } catch (e) {
    console.error(`[assemble-email] License line read failed for ${p.brokerageId}: ${e instanceof Error ? e.message : String(e)}`)
    return { line: null, source: 'none', office: null }
  }
}

/** PURE — a free-text postal address (the platform brand kit's) is mailable only with a numbered street part and a 5-digit ZIP. */
function mailablePostalAddress(v: string | null | undefined): string | null {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ')
  return s.length >= 12 && /\d/.test(s.split(',')[0] ?? '') && /\b\d{5}(?:-\d{4})?\b/.test(s) ? s : null
}

/**
 * 159E2 (resume — OC-21): the PLATFORM's own sender identity, from the ONE platform brand kit (lib/platform/product-brand.ts). An
 * unreadable kit yields the defaults — the product name and NO postal address — so a platform marketing send is then refused,
 * never sent under a tenant's address or none.
 * WAVE 159 (159I merge, owner OC-27): the SENDER is the COMPANY, never the product — the kit's legal name, else the company's one
 * spelling (consent-component.ts PLATFORM_CONTROLLER_NAME, VIPAgents.ai). The product has no chosen name yet: `name` is the one
 * configurable product name, used only to say what the email is about. (Lane 159I's own platform footer, assemblePlatformEmail in
 * lib/platform/platform-marketing-loop.ts, was merged onto this one and deleted.)
 */
async function platformSender(supabase: ReturnType<typeof createServiceClient>): Promise<{ name: string; senderName: string; postalAddress: string | null }> {
  try {
    const [{ loadProductBrand }, { PLATFORM_CONTROLLER_NAME }] = await Promise.all([import('@/lib/platform/product-brand'), import('@/lib/kernel/compliance/consent-component')])
    const b = await loadProductBrand(supabase)
    return { name: b.name, senderName: b.legalName ?? PLATFORM_CONTROLLER_NAME, postalAddress: mailablePostalAddress(b.postalAddress) }
  } catch (e) {
    console.error(`[assemble-email] platform brand read failed: ${e instanceof Error ? e.message : String(e)}`)
    return { name: 'the platform', senderName: '', postalAddress: null }
  }
}

/**
 * TENANT mail's signature: agent → team → brokerage waterfall (moved here unchanged by 159E2 resume so the platform's mail can
 * skip it whole — a staff member's home brokerage signature never rides the platform's email).
 */
async function tenantSignature(supabase: ReturnType<typeof createServiceClient>, params: { userId: string; brokerageId: string }): Promise<{ html: string; text: string }> {
  // Kernel OS multi-tier order (most-specific wins):
  //   1. Per-user signature (users.email_signature) — solo agent or team member override
  //   2. Team-level signature (teams.branding_override.email_signature_html) — team tier
  //   3. Brokerage-level signature (brokerage_brand_settings.email_signature_html) — brokerage / multi-location default
  let signatureHtml = ''
  let signatureText = ''

  // 1. Try per-user signature
  const { data: userRow, error: userSigError } = await supabase
    .from('users')
    .select('email_signature')
    .eq('id', params.userId)
    .maybeSingle()

  // supabase-js RESOLVES a refused read, so an unchecked error here would look
  // exactly like "this user has no signature" and silently fall through the
  // whole waterfall to the brokerage default.
  if (userSigError) {
    console.error(`[assemble-email] user signature read REFUSED for ${params.userId}: ${userSigError.message}`)
  }

  // TIER 2 COULD NEVER FIRE. This used to read `users.team_id` and branch on it,
  // but team membership is NOT recorded there for anyone: MEASURED, all 18 users
  // in the live brokerage have `users.team_id = NULL`, including the team lead
  // himself. So the team-tier signature was unreachable for every user in the
  // product — a waterfall rung with no water.
  //
  // `lib/kernel/resolve-user-team.ts:resolveUserTeam` is the canonical answer to
  // "which team is this user on", with a four-source precedence: the team they
  // LEAD (teams.team_lead_id — a FACT, and the only source that is populated
  // today), then users.team_id, then team_members, then agents.team_id. Using it
  // here is the difference between a tier that exists and a tier that runs.
  const teamOfUser = await resolveUserTeam(supabase, params.userId)

  if (userRow?.email_signature) {
    signatureHtml = userRow.email_signature
    signatureText = stripHtml(userRow.email_signature)
  } else if (teamOfUser.teamId) {
    // 2. Team-level signature lives inside teams.branding_override JSONB
    const { data: team } = await supabase
      .from('teams')
      .select('branding_override')
      .eq('id', teamOfUser.teamId)
      .maybeSingle()

    const teamSig = (team?.branding_override as any)?.email_signature_html
    if (teamSig) {
      signatureHtml = teamSig
      signatureText = stripHtml(teamSig)
    }
  }

  if (!signatureHtml) {
    // 3. Fall back to brokerage-level signature
    const { data: brandSettings } = await supabase
      .from('brokerage_brand_settings')
      .select('email_signature_html')
      .eq('brokerage_id', params.brokerageId)
      .maybeSingle()

    if (brandSettings?.email_signature_html) {
      signatureHtml = brandSettings.email_signature_html
      signatureText = stripHtml(brandSettings.email_signature_html)
    }
  }
  return { html: signatureHtml, text: signatureText }
}

export async function assembleEmail(params: AssembleEmailParams): Promise<AssembledEmail> {
  const supabase = createServiceClient()

  // ── An already-assembled body: cut its tail, assemble once (see header) ──
  const tailAt = params.bodyHtml.indexOf(EMAIL_TAIL_MARKER)
  const bodyHtml = (tailAt >= 0 ? params.bodyHtml.slice(0, tailAt).trimEnd() : params.bodyHtml).replace(EMAIL_LOGO_BLOCK, '')
  const bodyText = tailAt >= 0 ? stripHtml(bodyHtml) : (params.bodyText ?? stripHtml(bodyHtml))

  // ── 159E2 (resume — OC-21): WHOSE email this is ──────────────────────────────────────────────────────────────────────────
  const platform = params.publisher === 'platform'
  const platformId = platform ? await platformSender(supabase) : null

  // ── Load signature: agent → team → brokerage waterfall (tenantSignature) — TENANT mail only ──────────────────────────────
  const { html: signatureHtml, text: signatureText } = platform ? { html: '', text: '' } : await tenantSignature(supabase, params)

  // ── Build unsubscribe block ───────────────────────────────────────────────
  // Only for conversation, campaign, and update channels (not transactional)
  let unsubscribeHtml = ''
  let unsubscribeText = ''

  const needsUnsubscribe =
    !params.channelPurpose || params.channelPurpose !== 'transactional'

  const headers: Record<string, string> = {}
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL ?? 'https://app.vipagentos.com').replace(/\/+$/, '')
  let credential: EmailFooterState['credential'] = 'none'
  let unsubUrl: string | null = null
  let senderName: string | null = null
  let postalAddress: string | null = null
  // 159E2 (follow-up): a COMMERCIAL message's identification — the advertisement label (unless a recorded consent covers it) and
  // the brokerage of record's License # line. Neither is read for a conversation or a transactional message.
  let advertisement: EmailFooterState['advertisement'] = { labelled: false, consentEventId: null, basis: 'not a marketing message' }
  let license: LicenseState = { line: null, source: platform ? 'not_applicable' : 'none', office: null }
  if (params.commercial && platform) {
    // The PLATFORM keeps no consent record for a prospective subscriber, so its marketing is always identified as an advertisement;
    // and it is a software company, not a brokerage — no License # applies (license stays 'not_applicable').
    advertisement = { labelled: true, consentEventId: null, basis: 'no consent record: the platform emailing a prospective subscriber' }
  } else if (params.commercial) {
    ;[advertisement, license] = await Promise.all([
      advertisementIdentification(supabase, { brokerageId: params.brokerageId, contactId: params.contactId, consentPurpose: params.consentPurpose }),
      brokerageLicenseFor({ brokerageId: params.brokerageId, userId: params.userId }),
    ])
  }

  if (needsUnsubscribe && platformId) {
    // THE PLATFORM'S OWN SENDER AND POSTAL ADDRESS (159E2 resume — OC-21): the platform brand kit, never a tenant's row.
    senderName = platformId.senderName || null
    postalAddress = platformId.postalAddress
  } else if (needsUnsubscribe) {
    // THE SENDER AND ITS POSTAL ADDRESS (159E2): the tenant's own brokerages row, by its key. A refused read is logged and
    // leaves both null — a commercial send is then refused at the dispatcher, never sent without them.
    const { data: firm, error: firmErr } = await supabase
      .from('brokerages')
      .select('name, dba, address, address_line2, city, state, zip')
      .eq('id', params.brokerageId)
      .maybeSingle()
    if (firmErr) console.error(`[assemble-email] brokerage identity read refused for ${params.brokerageId}: ${firmErr.message}`)
    ;({ senderName, postalAddress } = senderIdentityFrom(firmErr ? null : (firm as BrokerageIdentityRow | null)))
  }

  if (needsUnsubscribe) {

    // THE VERIFIED LINK (wave 148, C16): the contact's own unsubscribe token (m910 contacts.unsubscribe_token) — a credential
    // that is not an entity id. Read with `*` so a database without m910 yields "no token" (the legacy contactId link, which
    // app/api/unsubscribe still honours), never a refused read. A refused read is logged and falls back the same way.
    // 159E2: tenant-pinned — another tenant's contact id yields no row, never that tenant's token.
    let token: string | null = null
    if (params.contactId && !platform) {
      const { data: tokRow, error: tokErr } = await supabase.from('contacts').select('*').eq('id', params.contactId).eq('brokerage_id', params.brokerageId).maybeSingle()
      if (tokErr) console.error(`[assemble-email] unsubscribe token read refused for ${params.contactId} (fallback link used): ${tokErr.message}`)
      else token = ((tokRow as { unsubscribe_token?: string | null } | null)?.unsubscribe_token ?? null)
    }
    // The pair (contact id = WHICH row, token = the SECRET) — the route reads the row by its primary key and compares the
    // token in constant time; the id alone proves nothing.
    let oneClickUrl: string | null = null
    // 159E2: a COMMERCIAL send to a recipient with no token signs a credential (contact → lead → address); a non-commercial
    // one keeps the legacy id link exactly as before. The PLATFORM's mail signs its own kind ('p', the platform scope) for the
    // address — its opt-out is the platform's, recorded on the platform's prospect record, never on a tenant's list.
    const signed = platform
      ? (params.recipientEmail ? signUnsubscribeLink({ brokerageId: PLATFORM_UNSUBSCRIBE_SCOPE, kind: 'p', id: params.recipientEmail.trim().toLowerCase() }) : null)
      : token || !params.commercial ? null
      : params.contactId ? signUnsubscribeLink({ brokerageId: params.brokerageId, kind: 'c', id: params.contactId })
      : params.leadId ? signUnsubscribeLink({ brokerageId: params.brokerageId, kind: 'l', id: params.leadId })
      : params.recipientEmail ? signUnsubscribeLink({ brokerageId: params.brokerageId, kind: 'e', id: params.recipientEmail.trim().toLowerCase() })
      : null
    if (token && params.contactId) {
      credential = 'token'
      unsubUrl = `${baseUrl}/unsubscribe?c=${params.contactId}&t=${encodeURIComponent(token)}&channel=email`
      oneClickUrl = `${baseUrl}/api/unsubscribe?c=${params.contactId}&t=${encodeURIComponent(token)}&channel=email`
    } else if (signed) {
      credential = 'signed'
      unsubUrl = `${baseUrl}/unsubscribe?s=${encodeURIComponent(signed)}&channel=email`
      oneClickUrl = `${baseUrl}/api/unsubscribe?s=${encodeURIComponent(signed)}&channel=email`
    } else if (params.contactId && !platform) {
      credential = 'legacy'
      unsubUrl = `${baseUrl}/unsubscribe?contactId=${params.contactId}&channel=email`
      oneClickUrl = `${baseUrl}/api/unsubscribe?contactId=${params.contactId}&channel=email`
    } else if (params.leadId && !platform) {
      // A lead's id in the legacy slot — app/api/unsubscribe resolves leads.id on that path (its defect 3).
      credential = 'legacy'
      unsubUrl = `${baseUrl}/unsubscribe?contactId=${params.leadId}&channel=email`
      oneClickUrl = `${baseUrl}/api/unsubscribe?contactId=${params.leadId}&channel=email`
    }

    if (unsubUrl && oneClickUrl) {
      headers['List-Unsubscribe'] = `<${oneClickUrl}>`
      // RFC 8058: one-click is advertised only with a verified credential (the legacy id-shaped URL is not a credential a
      // mailbox provider should be able to fire on the person's behalf without the confirmation page).
      if (credential === 'token' || credential === 'signed') headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click'

      // CONSENT IS NEVER FABRICATED (ruling 3): the footer used to assert "you opted in" to every recipient — including people
      // who never did (a staff-entered contact, an imported list). It now says only what is true.
      const who = senderName && postalAddress ? `${senderName}, ${postalAddress}` : senderName ?? postalAddress ?? ''
      // 159E2 (resume): why the person is receiving it — the platform's mail says it is the platform's, about its software.
      // 159I merge (OC-27): from the COMPANY (the sender above), about the PRODUCT (its one configurable name).
      const reason = platformId
        ? `You are receiving this email from ${platformId.senderName || 'the platform'} about ${platformId.name}, its software for real-estate businesses.`
        : 'You are receiving this email because you are in touch with us about real estate.'
      // 159E2 (resume — the office imprint): an OFFICE's License # is printed with the office's own name beside it.
      const licenseText = license.line ? (license.office ? `${license.office} · ${license.line}` : license.line) : null
      // 159E2 (follow-up): "Advertisement" opens the footer, in bold, on its own line (clear and conspicuous) — and the
      // brokerage of record's License # sits under the sender and its postal address.
      unsubscribeHtml = `
<div style="margin-top:24px;padding-top:16px;border-top:1px solid #e5e7eb;text-align:center;font-size:12px;color:#6b7280;">
  ${advertisement.labelled ? `<p style="font-size:13px;font-weight:700;color:#374151;">Advertisement</p>\n  ` : ''}<p>${escapeHtml(reason)}</p>
  ${who ? `<p>${escapeHtml(who)}</p>\n  ` : ''}${licenseText ? `<p>${escapeHtml(licenseText)}</p>\n  ` : ''}<p><a href="${unsubUrl}" style="color:#6b7280;text-decoration:underline;">Unsubscribe or manage your email preferences</a> — no login needed, and it takes effect immediately.</p>
</div>`

      unsubscribeText = `\n\n---\n${advertisement.labelled ? 'ADVERTISEMENT\n' : ''}${reason}${who ? `\n${who}` : ''}${licenseText ? `\n${licenseText}` : ''}\nUnsubscribe or manage your email preferences (no login needed, takes effect immediately): ${unsubUrl}`
    }
  }

  const oneClick = headers['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click'
  const missing: string[] = []
  if (!unsubUrl) missing.push('an unsubscribe link (this recipient has no unsubscribe credential)')
  else if (!oneClick) missing.push('a one-click unsubscribe (the recipient has no verified unsubscribe credential, or no signing key is configured)')
  if (!/^https:\/\//i.test(baseUrl)) missing.push('an https unsubscribe address')
  if (!senderName) missing.push(platform ? "the platform's business name" : "the brokerage's business name")
  if (!postalAddress) missing.push(platform ? "the platform's physical postal address (street, city, state and ZIP, set in the platform brand kit)" : "the brokerage's physical postal address (street, city, state and ZIP)")
  // The License # binds a BROKERAGE's marketing only — the platform is not a brokerage ('not_applicable').
  if (params.commercial && !platform && !license.line) missing.push("the brokerage's License # (a license number and licensing state for the brokerage or its office)")
  if (params.commercial && license.source === 'office' && !license.office) missing.push("the office's name beside its License # (a legal name or DBA for the office)")
  // The label is dropped ONLY on a recorded consent row; a commercial message reaching here unlabelled otherwise is refused.
  if (params.commercial && !advertisement.labelled && !advertisement.consentEventId) missing.push('the advertisement label (no recorded consent excuses it)')

  // OI-W160-13: a tenant's marketing email opens with the brokerage or team logo. None on file → named in `missing`, so the
  // dispatcher holds the send. A body that already shows that logo (a newsletter layout) is not given a second one.
  let logoHtml = ''
  if (params.commercial && !platform) {
    const { resolveBrandLogo } = await import('@/lib/branding/resolve-brand-context')
    const logoUrl = await resolveBrandLogo({ brokerageId: params.brokerageId, agentUserId: params.userId || null })
    if (!logoUrl) missing.push('your logo (add it under Settings, Branding)')
    else if (!(await (await import('@/lib/branding/logo-readable')).logoFileReadable(logoUrl, params.brokerageId))) missing.push('a readable logo (your logo file can\'t be read; re-upload your logo so we can verify it)')
    else if (!bodyHtml.includes(logoUrl)) logoHtml = `${EMAIL_LOGO_MARKER}<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(senderName ?? '')}" style="max-height:56px;max-width:220px;margin-bottom:16px;" /></div>`
  }

  // ── Load legal disclosures ────────────────────────────────────────────────
  // A BROKERAGE's real-estate disclosures — never on the platform's own mail (a software company's email is not a listing ad).
  const legalDisclosureHtml = platform ? '' : `
<div style="margin-top:8px;font-size:11px;color:#9ca3af;text-align:center;line-height:1.4;">
  <p>Equal Housing Opportunity. All information is deemed reliable but not guaranteed.</p>
</div>`

  const legalDisclosureText = platform ? '' : '\n\nEqual Housing Opportunity. All information is deemed reliable but not guaranteed.'

  // ── Assemble in Kernel OS order ───────────────────────────────────────────
  // body → signature → unsubscribe → legal (the tail wrapped so a second assembly replaces it, never doubles it)
  const tailHtml = [signatureHtml, unsubscribeHtml, legalDisclosureHtml].filter(Boolean).join('\n\n')
  const htmlParts = [
    logoHtml,
    bodyHtml,
    `${EMAIL_TAIL_MARKER}\n${tailHtml}\n</div>`,
  ].filter(Boolean)

  const textParts = [
    bodyText,
    signatureText,
    unsubscribeText,
    legalDisclosureText,
  ].filter(Boolean)

  return {
    html: htmlParts.join('\n\n'),
    text: textParts.join('\n\n'),
    signatureIncluded: !!signatureHtml,
    unsubscribeIncluded: !!unsubUrl,
    disclosuresIncluded: !platform,
    headers,
    footer: { credential, unsubscribeUrl: unsubUrl, oneClick, senderName, postalAddress, advertisement, licenseLine: license.line, licenseSource: license.source, officeImprint: license.office, publisher: platform ? 'platform' : 'tenant', missing },
  }
}
