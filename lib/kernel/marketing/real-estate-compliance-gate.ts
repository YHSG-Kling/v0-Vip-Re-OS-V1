/**
 * lib/kernel/marketing/real-estate-compliance-gate.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Validates social posts, ads, comments, and marketing content before publish.
 *
 * Checks (in order):
 *   1. Fair housing — protected-class language
 *   2. Prohibited guarantees / misleading claims
 *   3. Required brokerage attribution
 *   4. MLS remarks restrictions
 *   5. Customer-service / public reply rules
 *
 * Return: { passed: boolean, blockers: string[], warnings: string[] }
 *
 * Callers:
 *   - social dashboard publish/create
 *   - ad creation / approval
 *   - marketing studio publish/push
 *   - AI-generated post approval
 *   - social comment / review reply assistant
 */

import { FAIR_HOUSING_PATTERNS } from "@/lib/compliance-rules/fair-housing-patterns"
import { priceImprovementLabel } from "@/lib/listings/price-improvement-label"
import { getBrandRequirements, validateBrandCompliance } from "@/lib/brand-template-registry/brand-requirements"

export interface ComplianceGateResult {
  passed: boolean
  blockers: string[]
  warnings: string[]
}

// ── FAIR HOUSING — protected-class terms ──────────────────────────────────────
// HUD-protected classes: race, color, national origin, religion, sex,
// familial status, disability. These terms are prohibited in listing remarks
// and marketing content when used as descriptors of the property or area.
const FAIR_HOUSING_BLOCKERS: RegExp[] = [
  /\b(perfect for|great for|ideal for|suited for)\b.{0,40}\b(families|couples|singles|seniors|young|retirees|children|kids|no kids)\b/i,
  /\bno (children|kids|pets|section 8|students)\b/i,
  /\b(christian|jewish|muslim|catholic|spanish|hispanic|asian|white|black|african)\b.{0,20}\b(neighborhood|community|area|block)\b/i,
  /\b(exclusive|exclusive community|gated for)\b.{0,30}\b(executives|professionals only|couples only)\b/i,
]

// ── PROHIBITED GUARANTEES / MISLEADING CLAIMS ─────────────────────────────────
const MISLEADING_BLOCKERS: RegExp[] = [
  /\b(guaranteed|we guarantee|100%|you will|you'll)\b.{0,30}\b(sell|profit|return|appreciation|growth)\b/i,
  /\bguaranteed (sale|profit|price|offer)\b/i,
  /\bbest (deal|price|rate|value) in (town|the area|the state|the country)\b/i,
]

// ── WARNINGS — items to review but not hard-block ────────────────────────────
const WARNING_PATTERNS: { pattern: RegExp; message: string }[] = [
  {
    pattern: /\b(luxury|prestigious|exclusive|high-end)\b/i,
    message: 'Review "luxury/exclusive" language for fair-housing compliance with state rules.',
  },
  {
    pattern: /\b(motivated seller|must sell|desperate)\b/i,
    message: '"Motivated seller" language can attract lowball offers — confirm agent approved.',
  },
  {
    // OWNER RULING — the public word for a lowered list price is a PRICE
    // IMPROVEMENT (lib/listings/price-improvement-label.ts). "price reduced"
    // used to sit in the lowball-offer warning above, which said nothing about
    // the wording; it moves here so the whole family is caught and the message
    // names the replacement. WARNING, not a blocker: §5 — warnings pass through
    // and only a hard fair-housing flag escalates to a human.
    pattern: /\bprice[ -](reduc\w*|cut|cuts|drop|drops|dropped)\b|\breduced[ -]price\b/i,
    message: `Public copy says "${priceImprovementLabel("noun")}", not a price reduction/cut/drop — rewrite before publishing.`,
  },
  {
    pattern: /\b(school district|near (great|top|best) schools)\b/i,
    message: 'School proximity claims require factual backing — verify before publishing.',
  },
  {
    pattern: /\b(safe|quiet|low crime|family[-\s]?friendly neighborhood)\b/i,
    message: 'Neighborhood characterization can implicate fair housing — use objective terms.',
  },
  {
    pattern: /\bcall (me|us) now\b/i,
    message: 'Direct call CTAs require TCPA opt-in compliance when used in paid ads.',
  },
]

// ── SOLICITATION PROHIBITION — Do Not Contact / opt-out language ──────────────
// These patterns indicate content that may be directed at contacts who have
// opted out of solicitation (state DNC lists, NAR Code of Ethics Art. 16)
const SOLICITATION_BLOCKERS: RegExp[] = [
  /\b(listed with|currently listed with|already (working with|have) an agent)\b/i,
  /\b(your current agent|your listing agent|your realtor)\b.{0,40}\b(switch|change|replace|instead|better)\b/i,
  /\bnot happy with your (agent|realtor|broker)\b/i,
]

const SOLICITATION_WARNINGS: { pattern: RegExp; message: string }[] = [
  {
    pattern: /\b(thinking of (selling|buying)|considering (a move|selling|buying))\b/i,
    message:
      'Content appears to target prospects who may already be represented — confirm no active-agency conflict before publishing.',
  },
]

// ── MLS REMARKS RESTRICTIONS ─────────────────────────────────────────────────
const MLS_BLOCKERS: RegExp[] = [
  /\b(call for price|price upon request|contact agent for price)\b/i,   // most MLS boards forbid omitting price
  /\b(www\.|https?:\/\/|\.com|\.net)\b/i,   // URLs typically banned in public remarks
  /\b(text|email|call)\b.{0,10}\b[\w._%+-]+@[\w.-]+\.[a-z]{2,}\b/i, // email in remarks often MLS-prohibited
]

// MLS warnings (not hard blocks — board-dependent)
const MLS_WARNINGS: { pattern: RegExp; message: string }[] = [
  {
    pattern: /\b(showing[s]? by appointment only)\b/i,
    message: 'Some MLS boards require all lockbox/showing instructions be in ShowingTime, not public remarks.',
  },
]

interface GateParams {
  content: string
  contentType: 'social_post' | 'ad' | 'listing_remarks' | 'comment_reply' | 'newsletter' | 'blog'
  brokerageName?: string
  /** Whether brokerage attribution is required (default true for ads and social) */
  requireAttribution?: boolean
}

/** Orchestrator-facing params used by createSocialPost and similar callers */
export interface RunComplianceGateParams {
  content: string
  brokerageId: string | null
  authorUserId: string
  contentType: 'social_post' | 'ad' | 'listing_remarks' | 'comment_reply' | 'newsletter' | 'blog'
  platforms?: string[]
  /** The listing the content is about: its OWN state's rules apply even where the brokerage holds no licence or territory. */
  listingId?: string | null
  /** The images or video the piece carries: a social post with any is visual marketing. */
  mediaUrls?: string[] | null
  /** What the piece is, when the caller knows better than contentType + media. */
  piece?: MarketingPiece | null
  /** The team the piece belongs to. Absent: the author agent's team (membership, else the one they lead). */
  teamId?: string | null
  /** Whose piece it is, when the caller (`authorUserId`) is only approving it — the logo is the author's. */
  pieceAgentUserId?: string | null
}

/** OI-W160-13 (owner): every VISUAL piece carries the brokerage or team logo; text carries the brokerage's name. */
export type MarketingPiece = 'video' | 'image_post' | 'carousel' | 'ad_creative' | 'flyer' | 'mailer' | 'email_header' | 'landing_page' | 'presell_chapter' | 'text_post' | 'sms'
/** Platforms that carry no text-only post. */
const MEDIA_ONLY_PLATFORM = /^(instagram|tiktok|youtube|pinterest)/i

/** The visual piece a gate call is about, or null for text (and for listing remarks, replies and blog text). */
function visualPieceOf(p: RunComplianceGateParams): MarketingPiece | null {
  if (p.piece) return p.piece === 'text_post' || p.piece === 'sms' ? null : p.piece
  if (p.contentType === 'ad') return 'ad_creative'
  if (p.contentType === 'newsletter') return 'email_header'
  if (p.contentType === 'social_post' && (p.mediaUrls?.length || p.platforms?.some((x) => MEDIA_ONLY_PLATFORM.test(x)))) return 'image_post'
  return null
}

/** The hold, in words, when a visual piece has no logo to carry — or null when it has one. */
async function logoHold(params: RunComplianceGateParams): Promise<string | null> {
  const piece = visualPieceOf(params)
  if (!piece || !params.brokerageId) return null
  let logoUrl: string | null = null
  let unread = ''
  try {
    const { resolveBrandContext } = await import('@/lib/branding/resolve-brand-context')
    const brand = await resolveBrandContext({ brokerageId: params.brokerageId, teamId: params.teamId ?? null, agentUserId: params.pieceAgentUserId || params.authorUserId || null })
    logoUrl = brand.visual.logoUrl
    unread = brand.readErrors?.join('; ') ?? ''
  } catch (e) {
    unread = (e as Error)?.message ?? String(e)
  }
  if (logoUrl) {
    const { logoFileReadable, LOGO_UNREADABLE } = await import('@/lib/branding/logo-readable')
    if (!(await logoFileReadable(logoUrl, params.brokerageId))) return LOGO_UNREADABLE
  }
  const judged = validateBrandCompliance(
    { raw_content: params.content, metadata: { logo_url: logoUrl } },
    getBrandRequirements({ content_type: piece, channel_intent: '', audience_scope: 'public' }),
  )
  if (!judged.missing_elements.includes('brokerage_logo')) return null
  return `Add your logo: this ${piece.replace(/_/g, ' ')} is held because no brokerage or team logo is on file${unread ? ` (the brand could not be fully read: ${unread})` : ''}. Upload it under Settings, Branding, then run it again.`
}

/** OI-W160-13 for a PUBLIC PAGE (render or publish time): the same hold the gate applies, or null when a logo is on file
 *  (or the page is the platform's own — no brokerage). */
export async function publicPageLogoHold(brokerageId: string | null, piece: 'landing_page' | 'presell_chapter', agentUserId: string | null = null): Promise<string | null> {
  return logoHold({ content: '', brokerageId, authorUserId: agentUserId ?? '', contentType: 'blog', piece })
}

/** Orchestrator-facing result — enriches ComplianceGateResult with action fields */
export interface RunComplianceGateResult {
  passed: boolean
  violations: Array<{ rule: string; severity: 'blocker' | 'warning'; detail: string }>
  requiresHumanReview: boolean
  /** "No state rule on file" and "mentions a protected class" notes: shown on the draft and to the approver, never a reason to hold on their own. */
  advisories?: string[]
}

/**
 * Entry point for server-action callers.
 * Resolves brokerage name from DB then delegates to realEstateComplianceGate.
 */
export async function runComplianceGate(
  params: RunComplianceGateParams
): Promise<RunComplianceGateResult> {
  let brokerageName: string | undefined
  let stateCode: string | null = null
  if (params.brokerageId) {
    const { createServiceClient } = await import('@/lib/supabase/service')
    const supabase = createServiceClient()
    const { data } = await supabase
      .from('brokerages')
      .select('name')
      .eq('id', params.brokerageId)
      .maybeSingle()
    brokerageName = data?.name ?? undefined
    stateCode = await (await import('@/lib/compliance-rules/state-fair-housing')).resolveBrokerageState(params.brokerageId)
  }

  let listingRefusal: string | null = null
  if (params.listingId && params.brokerageId) {
    const { createServiceClient } = await import('@/lib/supabase/service')
    const { data, error } = await createServiceClient().from('listings').select('state').eq('id', params.listingId).eq('brokerage_id', params.brokerageId).maybeSingle()
    if (error) listingRefusal = `the listing's state could not be read: ${error.message}`
    else stateCode = (data as { state?: string | null } | null)?.state || stateCode
  }

  const result = await realEstateComplianceGate({
    content: params.content,
    contentType: params.contentType,
    brokerageName,
    requireAttribution: params.contentType === 'ad' || params.contentType === 'social_post',
  })

  // State-specific protected classes (source-of-income, marital status, …) extend the
  // national Fair Housing blockers — surfaced as warnings so the human stays the decider,
  // matching the client-message dissent path (one complete rule set across all gates).
  // Two different things: a HIT is a state class the content trips (a person reviews it); an ADVISORY says no rule is
  // on file for a state yet. The advisory is shown and never holds a post by itself — the same meaning it has in
  // lib/compliance-rules/compliance-engine.ts (one meaning at both doors).
  const stateWarnings: string[] = []
  const stateAdvisories: string[] = []
  const stateUnverified = new Set<string>()
  let stateCheckRefusal: string | null = null
  try {
    const { evaluateStateProtectedClasses, formatStateFairHousingAdvisory } = await import('@/lib/compliance-rules/state-fair-housing')
    const state = await evaluateStateProtectedClasses({ content: params.content, stateCode, brokerageId: params.brokerageId })
    for (const v of state.violations) stateWarnings.push(formatStateFairHousingAdvisory(v))
    stateAdvisories.push(...state.advisories)
    for (const u of state.unverified) stateUnverified.add(u)
    if (listingRefusal) throw new Error(listingRefusal)
  } catch (e) {
    stateCheckRefusal = `State Fair Housing rules could not be checked: ${(e as Error)?.message ?? String(e)}`
  }

  const noLogo = await logoHold(params)

  const violations: RunComplianceGateResult['violations'] = [
    ...(noLogo ? [{ rule: 'logo_missing', severity: 'blocker' as const, detail: noLogo }] : []),
    ...result.blockers.map((b) => ({ rule: 'blocker', severity: 'blocker' as const, detail: b })),
    ...(stateCheckRefusal ? [{ rule: 'blocker', severity: 'blocker' as const, detail: stateCheckRefusal }] : []),
    ...result.warnings.map((w) => ({ rule: 'warning', severity: 'warning' as const, detail: w })),
    ...stateWarnings.map((w) => ({ rule: 'state_fair_housing', severity: 'warning' as const, detail: w })),
    ...stateAdvisories.map((w) => ({ rule: stateUnverified.has(w) ? 'state_rules_not_verified' : 'state_class_mention', severity: 'warning' as const, detail: w })),
  ]

  return {
    passed: result.passed && !stateCheckRefusal && !noLogo,
    violations,
    advisories: stateAdvisories,
    requiresHumanReview: result.warnings.length > 0 || stateWarnings.length > 0,
  }
}

export async function realEstateComplianceGate(params: GateParams): Promise<ComplianceGateResult> {
  const blockers: string[] = []
  const warnings: string[] = []
  const { content, contentType } = params

  // ── 1. Fair housing ───────────────────────────────────────────────────────
  for (const pattern of FAIR_HOUSING_BLOCKERS) {
    if (pattern.test(content)) {
      blockers.push(
        `Fair Housing violation detected: content appears to describe the property or area in terms of protected classes. Review and remove before publishing.`
      )
      break  // one message per category to avoid flooding
    }
  }
  // Canonical shared Fair Housing patterns — the same set the messaging gate
  // enforces (lib/compliance-rules/fair-housing-patterns). Surfaces the specific
  // phrase + a compliant rewrite. Uses .match() (global-flagged patterns).
  for (const rule of FAIR_HOUSING_PATTERNS) {
    if (content.match(rule.pattern)) {
      blockers.push(
        `Fair Housing: avoid "${rule.phrase}" — use e.g. "${rule.fix}" (${rule.reference}).`
      )
      break
    }
  }

  // ── 2. Misleading claims ──────────────────────────────────────────────────
  for (const pattern of MISLEADING_BLOCKERS) {
    if (pattern.test(content)) {
      blockers.push(
        `Prohibited guarantee or misleading claim detected. Remove language that promises specific financial outcomes.`
      )
      break
    }
  }

  // ── 3. Brokerage attribution ──────────────────────────────────────────────
  const needsAttribution =
    params.requireAttribution !== false &&
    (contentType === 'ad' || contentType === 'social_post')

  if (needsAttribution && params.brokerageName) {
    const nameInContent = content.toLowerCase().includes(params.brokerageName.toLowerCase())
    if (!nameInContent) {
      warnings.push(
        `Brokerage attribution: "${params.brokerageName}" does not appear in the content. Most state licensing laws require brokerage name in ads.`
      )
    }
  }

  // ── 4. MLS restrictions (listing remarks only) ────────────────────────────
  if (contentType === 'listing_remarks') {
    for (const pattern of MLS_BLOCKERS) {
      if (pattern.test(content)) {
        blockers.push(
          `MLS restriction: content contains elements typically prohibited in public remarks (hidden price, URL, or contact info). Check your MLS rules.`
        )
        break
      }
    }
    for (const mw of MLS_WARNINGS) {
      if (mw.pattern.test(content)) {
        warnings.push(mw.message)
      }
    }
  }

  // ── 5. Customer-service / public reply rules ──────────────────────────────
  if (contentType === 'comment_reply') {
    if (/\b(sue|legal action|attorney|lawyer)\b/i.test(content)) {
      blockers.push(
        'Public reply contains legal threat language. This must be handled through legal counsel, not public channels.'
      )
    }
    if (/\b(they|he|she|their)\b.{0,30}\b(lied|fraud|criminal|dishonest)\b/i.test(content)) {
      blockers.push(
        'Public reply contains language that may constitute defamation. Remove before publishing.'
      )
    }
  }

  // ── 6. Solicitation prohibition (all outward-facing types) ───────────────
  if (contentType !== 'listing_remarks' && contentType !== 'comment_reply') {
    for (const pattern of SOLICITATION_BLOCKERS) {
      if (pattern.test(content)) {
        blockers.push(
          'Solicitation prohibition: content appears to target prospects who may already be represented by another agent. This violates NAR Code of Ethics Article 16 and most state license laws. Remove before publishing.'
        )
        break
      }
    }
    for (const sw of SOLICITATION_WARNINGS) {
      if (sw.pattern.test(content)) {
        warnings.push(sw.message)
      }
    }
  }

  // ── 7. General warnings for all types ────────────────────────────────────
  for (const w of WARNING_PATTERNS) {
    if (w.pattern.test(content)) {
      warnings.push(w.message)
    }
  }

  return {
    passed: blockers.length === 0,
    blockers,
    warnings,
  }
}
