'use server'

import { createClient } from '@/lib/supabase/server'
import { fenceUntrustedSource } from '@/lib/repurpose/refurbish-idea'
import { sourceFacebook, sourceReddit, gateSubreddits, redditPlatformGate, redditPostText, REDDIT_RUN_ESTIMATE_USD } from '@/lib/lead-pipeline/social-sourcer'
import { meterVendorSpend } from '@/lib/vendor-governance/meter-vendor'
import { analyzeLead } from '@/lib/ai/lead-analyzer'
import { processRawRecord } from '@/lib/lead-pipeline/pipeline-processor'
import { ingestRawSourceBatch } from '@/lib/kernel/scraping'
import type { NormalizedScrapedRecord } from '@/lib/lead-pipeline/raw-record-types'
import { getAgentContext } from '@/lib/identity/get-agent-context'

// ─────────────────────────────────────────────────────────────────────────────
// THE SCRAPE'S COST GOES THROUGH THE ONE VENDOR GATEWAY — meterVendorSpend (lib/vendor-governance/meter-vendor.ts).
//
// TOMBSTONE (CLAUDE.md §1, wave 155): lib/vendor-tracking.ts `trackVendorUsage` is DELETED. It was a second writer of
// vendor_usage_tracking with a caller-typed price and none of the survivor's price state, cost basis, replay fingerprint or
// person attribution — and it booked a share ONLY for a post that was banked, so the rest of a billed run (every post under
// the 0.70 confidence floor) never reached the ledger. SURVIVOR: lib/vendor-governance/meter-vendor.ts meterVendorSpend.
// What the duplicate had that the survivor lacked was nothing: `usageType`, the lead and the metadata are all survivor
// fields. What changes here is the amount — the run's whole cost is booked: a share per banked post, and the remainder once.
// The actor's cost is the client's flat per-run figure (lib/external/apify-client.ts), so it is booked as an ESTIMATE of a
// variable price; the invoice reconciles. meterVendorSpend never throws and answers false when nothing was booked — a false
// here is reported in results.errors, never read as booked.
// ─────────────────────────────────────────────────────────────────────────────
async function bookScrapeShare(a: { usageType: string; share: number; brokerageId: string; leadId?: string | null; rawRecordId?: string | null; metadata: Record<string, unknown> }): Promise<boolean> {
  if (!(a.share > 0)) return false
  return meterVendorSpend({ vendorName: 'apify', usageType: a.usageType, cost: a.share, unitCount: 1, brokerageId: a.brokerageId, priceState: 'variable', costBasis: 'estimated', systemSource: 'lead_scraping', attribution: { leadId: a.leadId ?? null, rawRecordId: a.rawRecordId ?? null }, metadata: a.metadata })
}
/** The part of a billed run no banked post carried. True when there was nothing left to book, or it was booked. */
async function bookScrapeRemainder(a: { usageType: string; runCost: number; booked: number; brokerageId: string; metadata: Record<string, unknown> }): Promise<boolean> {
  const remainder = Math.round((a.runCost - a.booked) * 1e6) / 1e6
  if (!(remainder > 0)) return true
  return meterVendorSpend({ vendorName: 'apify', usageType: a.usageType, cost: remainder, unitCount: 1, brokerageId: a.brokerageId, priceState: 'variable', costBasis: 'estimated', systemSource: 'lead_scraping', metadata: { ...a.metadata, unattributed_remainder: true } })
}

// WAVE 158 (158B follow-up): FACEBOOK_GROUP_TEMPLATES stays DELETED (six GUESSED group URLs, '{city} Moms' among them — a
// familial-status proxy). The Facebook-group loop is RESTORED behind THE source-rights gate: it reads only groups a tenant admin or
// platform staff member AUTHORIZED from their session (brokerage_settings.settings.source_authorizations), each through
// lib/lead-pipeline/social-sourcer.ts sourceFacebook → lib/intent/movement-source-registry.ts sourceRightsDecision (public, proven
// logged out, recorded basis — else a typed refusal and ZERO calls). A post becomes RawData only when it is a first-person housing
// need (readPublicStatement); anything else is a topic signal and names no one. Line count held: app/actions/lead-intelligence.ts
// cites `scrapeSocialMedia` at line 67 of this file.

const REDDIT_SUBREDDITS_BASE = [
  'RealEstate',
  'FirstTimeHomeBuyer',
  'Mortgages',
  'personalfinance',
  'RealEstateAdvice'
]

const SEARCH_KEYWORDS = [
  'need to sell ASAP',
  'moving to',
  'relocating',
  'need a bigger home',
  'ready to buy',
  'looking for house',
  'selling',
  'need realtor',
  'must sell',
  'FSBO',
  'for sale by owner'
]

export async function scrapeSocialMedia(params: {
  /** ignored — derived from session */
  brokerageId?: string | undefined
  targetCity: string
  targetState: string
}) {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, error: 'Unauthorized' }
  }

  const supabase = await createClient()

  // Admin-only: social-media scraping burns AI + scraper credits.
  const { data: u } = await supabase
    .from('users')
    .select('user_type')
    .eq('id', ctx.userId)
    .maybeSingle()
  const isAdmin = ['admin', 'broker', 'broker_owner'].includes(
    u?.user_type ?? ''
  )
  if (!isAdmin) return { success: false, error: 'Forbidden: admin only' }

  const brokerageId = ctx.brokerageId
  const { targetCity, targetState } = params

  const results = {
    facebookPosts: 0,
    redditPosts: 0,
    leadsCreated: 0,
    totalCost: 0,
    errors: [] as string[],
    refusedSources: [] as string[],
    topicSignals: 0
  }

  /** Scraper invocations that actually left the building this run — the unit
   *  `billing_usage.scraper_calls` is denominated in. Counted at the call, not
   *  derived from post counts: a scrape that returns nothing still burns a
   *  credit, and a scrape that throws burned one before it threw. */
  let scraperCalls = 0

  // WAVE 158 (158B follow-up): the AUTHORIZED Facebook groups, each through the one gate. Nothing authorized → nothing called, said.
  const { loadSourceAuthorizations } = await import('@/lib/intent/movement-signals')
  const { readPublicStatement } = await import('@/lib/acquisition-plays/public-statement')
  const { createServiceClient } = await import('@/lib/supabase/service')
  const rights = await loadSourceAuthorizations(createServiceClient() as never, brokerageId)
  if (rights.error) results.errors.push(`source authorizations: ${rights.error} — no Facebook group was read (fail closed)`)
  const groupTargets = rights.authorizations.filter((a) => a.sourceKey === 'facebook_group' && !a.revokedAt).map((a) => a.scope)
  if (groupTargets.length === 0) results.refusedSources.push('facebook_group: no_authorization_recorded — PENDING OWNER (a tenant admin or platform staff member records a source authorization for a public group)')
  for (const groupUrl of groupTargets) {
    try {
      const fb = await sourceFacebook(groupUrl, SEARCH_KEYWORDS, { city: targetCity, state: targetState } as never, { authorizations: rights.authorizations })
      if (fb.refused) { results.refusedSources.push(`${groupUrl}: ${fb.refused} — ${fb.reason}`); continue }
      scraperCalls += 1
      results.totalCost += fb.cost
      results.facebookPosts += fb.records.length
      const fbShare = fb.records.length > 0 ? fb.cost / fb.records.length : 0
      let fbBooked = 0
      for (const rec of fb.records) {
        const text = String((rec.rawPayload as Record<string, unknown> | null)?.text ?? (rec.rawPayload as Record<string, unknown> | null)?.message ?? '')
        const reading = readPublicStatement(text)
        // A popular post that is not a first-person housing need is a TOPIC signal: no person is stored from it.
        if (reading.minorAuthor) continue
        if (!(reading.firstPerson && reading.statesHousingNeed)) { results.topicSignals += 1; continue }
        const banked = await bankSocialPost(supabase, {
          channel: 'facebook_group',
          sourceRecordId: rec.sourceRecordId,
          post: rec.rawPayload,
          text,
          username: rec.username ?? null,
          city: targetCity,
          state: targetState,
          intent: reading.needKinds.join(',') || 'unknown',
          confidence: 0.75,
          brokerageId,
          extraPayload: { source_authorization_id: fb.authorizationId ?? null, quote: reading.quote ?? null },
        })
        if (banked.error) results.errors.push(`Facebook ${groupUrl}: ${banked.error}`)
        // RawData only: identity, source rights AND a contact route must all hold before the raw-lead pipeline promotes it (its own gates).
        if (banked.rawLeadId) {
          if (await bookScrapeShare({ usageType: 'facebook_group_scrape', share: fbShare, brokerageId, rawRecordId: banked.rawLeadId, metadata: { groupUrl } })) fbBooked += fbShare
          else if (fbShare > 0) results.errors.push(`Facebook ${groupUrl}: a post's share of the scrape cost was not booked`)
        }
      }
      if (!(await bookScrapeRemainder({ usageType: 'facebook_group_scrape', runCost: fb.cost, booked: fbBooked, brokerageId, metadata: { groupUrl, posts: fb.records.length } }))) {
        results.errors.push(`Facebook ${groupUrl}: the unattributed part of the scrape cost was not booked`)
      }
    } catch (error) {
      results.errors.push(`Facebook ${groupUrl}: ${String(error)}`)
    }
  }

  const redditSubreddits = [
    targetCity.toLowerCase(),
    targetState.toLowerCase(),
    ...REDDIT_SUBREDDITS_BASE.map(s => s.toLowerCase())
  ]

  // WAVE 159 (lane 159F5 — R2D-03): REDDIT STAYS (owner), THROUGH THE ONE GATE. Each subreddit is a target asked of
  // sourceRightsDecision inside lib/lead-pipeline/social-sourcer.ts sourceReddit — only the authorized, public ones are scraped,
  // and with none authorized NOTHING is called (each refusal is named below). Before the paid run, the brokerage's vendor-spend
  // ceiling is asked (lib/vendor-governance/budget-gate.ts checkVendorBudget): over the ceiling, or a ceiling that could not be
  // read, refuses this discretionary run (fail closed — a scrape is never a customer flow). A post's words reach the analysis
  // prompt only FENCED as untrusted data (lib/repurpose/refurbish-idea.ts fenceUntrustedSource — the prompt fence), and only
  // after the sourcer's first-person / minor read kept it. Before this the door called the scraper straight through.
  try {
    // WAVE 159 ROUND Y (lane Y10 — DG-06): THE PLATFORM'S REDDIT AUTHORIZATION first. With no recorded, co-signed agreement
    // covering the post search for housing-need signals, every subreddit is refused here and NOTHING is called — whatever this
    // workspace recorded (a moderator's permission is supplementary, never a substitute).
    const platformGate = await redditPlatformGate(redditSubreddits, { authorizations: rights.authorizations })
    for (const r of platformGate.refused) results.refusedSources.push(`reddit r/${r.subreddit}: ${r.reason}`)
    if (platformGate.covered.size === 0) throw new RefusedRun("the platform has no Reddit data agreement on record covering this search — nothing was scraped")
    const redditGate = gateSubreddits('reddit_intent', redditSubreddits.filter((x) => platformGate.covered.has(x.trim().replace(/^\/?r\//i, '').toLowerCase())), { authorizations: rights.authorizations })
    for (const r of redditGate.refused) results.refusedSources.push(`reddit r/${r.subreddit}: ${r.code} — ${r.reason}`)
    if (redditGate.allowed.length === 0) throw new RefusedRun('no subreddit is authorized — nothing was scraped')
    const { checkVendorBudget } = await import('@/lib/vendor-governance/budget-gate')
    const budget = await checkVendorBudget({ brokerageId, addCost: REDDIT_RUN_ESTIMATE_USD })
    if (budget.degraded) throw new RefusedRun("the brokerage's vendor-spend ceiling could not be read, so the paid Reddit run was not started")
    if (!budget.allowed) throw new RefusedRun("this run would pass the brokerage's monthly vendor-spend ceiling, so it was not started")
    const redditResult = await sourceReddit(redditSubreddits, SEARCH_KEYWORDS, { city: targetCity, state: targetState }, { authorizations: rights.authorizations })
    if (redditResult.called) scraperCalls += 1
    results.topicSignals += redditResult.topicSignals

    results.totalCost += redditResult.cost
    results.redditPosts += redditResult.records.length
    const redditShare = redditResult.records.length > 0 ? redditResult.cost / redditResult.records.length : 0
    let redditBooked = 0

    for (const rec of redditResult.records) {
      const post = (rec.rawPayload ?? {}) as Record<string, any>
      const fenced = fenceUntrustedSource(redditPostText(post), 4000)
      // Y10 (DG-06): no author reaches the model or the bank — the normalizer dropped every author field.
      const analysis = await analyzeLead({
        content: fenced.fenced,
      })

      if (analysis.confidence < 0.70) continue

      // TENANCY: brokerage_id deliberately NULL — platform raw-lead pool, not
      // tenant data (raw leads are platform-viewable and feed dedup / enrichment; a
      // tenant only ever sees its own leads); the tenant-scoped artifact is created
      // by processRawRecord(..., brokerageId).
      const banked = await bankSocialPost(supabase, {
        channel: 'reddit',
        sourceRecordId: rec.sourceRecordId,
        post,
        text: redditPostText(post),
        username: null,
        city: post.subreddit === targetCity || post.subreddit === targetState ? targetCity : null,
        state: targetState,
        intent: analysis.intent,
        confidence: analysis.confidence,
        brokerageId,
        extraPayload: { source_authorization_id: post.source_authorization_id ?? null, fenced_lines_dropped: fenced.droppedLines },
      })
      if (banked.error) results.errors.push(`Reddit: ${banked.error}`)

      if (banked.rawLeadId) {
        const pipelineResult = await processRawRecord(banked.rawLeadId, brokerageId)

        if (pipelineResult.action === 'created') {
          results.leadsCreated++
        }

        if (await bookScrapeShare({ usageType: 'reddit_scrape', share: redditShare, brokerageId, leadId: pipelineResult.leadId, rawRecordId: banked.rawLeadId, metadata: { subreddit: post.subreddit } })) redditBooked += redditShare
        else if (redditShare > 0) results.errors.push(`Reddit: a post's share of the scrape cost was not booked`)
      }
    }
    if (!(await bookScrapeRemainder({ usageType: 'reddit_scrape', runCost: redditResult.cost, booked: redditBooked, brokerageId, metadata: { posts: redditResult.records.length } }))) {
      results.errors.push('Reddit: the unattributed part of the scrape cost was not booked')
    }

  } catch (error) {
    if (error instanceof RefusedRun) results.refusedSources.push(`reddit: ${error.message}`)
    else {
      console.error('[v0] Failed to scrape Reddit:', error)
      results.errors.push(`Reddit: ${String(error)}`)
    }
  }

  // THE BILLING METER — `billing_usage.scraper_calls`.
  //
  // Recorded HERE, server-side, and NOT from the client that invoked this
  // action. The client (app/dashboard/admin/lead-intake/social-scrape-trigger.tsx)
  // is the wrong place for three reasons: it cannot see how many scraper calls
  // were actually made (only how many posts came back), a tab closed mid-run
  // records nothing while the credits are already spent, and a client-callable
  // usage writer is a `"use server"` endpoint that lets any authenticated caller
  // move their own tenant's billing meter in either direction. This is the
  // authoritative point — it is where the credits are consumed.
  //
  // Until this call `billing_usage` HAD NO WRITER AT ALL, so the tenant usage
  // bars (app/settings/billing/usage-section.tsx) and the overage projection
  // (app/components/features/admin/overage-calculator.tsx) read zero for every
  // tenant on every day. `units` is a DELTA — this run's calls, not a total.
  if (scraperCalls > 0) {
    const { recordUsageEvent } = await import('@/lib/kernel/billing')
    const metered = await recordUsageEvent({
      brokerageId,
      metric: 'scraper_calls',
      units: scraperCalls,
      actorContext: { userId: ctx.userId },
    })
    if (!metered.success) {
      // Metering must not fail the scrape (the leads are already banked), but
      // the refusal is REPORTED rather than dropped — a meter that quietly
      // stops recording is exactly the defect this write exists to end.
      console.warn('[scrape-social-media] billing_usage scraper_calls not recorded:', metered.error)
      results.errors.push(`usage metering: ${metered.error ?? 'unknown error'}`)
    }
  }

  return {
    success: true,
    ...results
  }
}

/**
 * BANK ONE SOCIAL POST — both halves, READ (lane 88F, hidden wire).
 *
 * This action inserted each post into batchdata_motivated_sellers_raw (read by the
 * motivated-seller list and the neighborhood report — kept) and then handed THAT row's
 * id to processRawRecord, which reads raw_scraped_leads (pipeline-processor.ts STEP 3:
 * "Read from raw_scraped_leads (not batchdata_motivated_sellers_raw)"). The id could never
 * be found, so no post from this door ever became a lead — and the insert's own refusal
 * was dropped too (swallowed-refusal census). The raw record now enters through THE raw
 * writer (lib/kernel/scraping.ts::ingestRawSourceBatch — viability, territory, dedup,
 * source attribution) and it is THAT row the pipeline promotes.
 */
async function bankSocialPost(
  supabase: Awaited<ReturnType<typeof createClient>>,
  args: {
    channel: 'reddit' | 'facebook_group'
    sourceRecordId: string
    post: unknown
    text: string
    username: string | null
    city: string | null
    state: string
    intent: string
    confidence: number
    brokerageId: string
    /** 158B follow-up: provenance carried onto raw_data (the authorization a revocation withdraws by). */
    extraPayload?: Record<string, unknown>
  },
): Promise<{ rawLeadId: string | null; error: string | null }> {
  // TENANCY: brokerage_id deliberately NULL on the motivated-seller pool row (see the
  // note at the Reddit call site above); the raw LEAD carries the brokerage because
  // this is an explicit brokerage-triggered scrape (ingestRawSourceBatch's own rule).
  const { error: poolErr } = await supabase
    .from('batchdata_motivated_sellers_raw')
    .insert({
      // THE POOL'S TENANT STAMP, STATED (lane 159U): the platform pool is anonymous BY RULING (see the TENANCY note above), so the
      // writer says NULL out loud. Its readers fence on this column — lead-intelligence.ts getMotivatedSellers / getDashboardStats
      // read `brokerage_id IS NULL` (any seat) or `NULL OR the session tenant` (the lead desk) — so the stamp this door writes
      // and the fence they read are one rule in two places; a door that ever stamped a tenant here would move the row out of the
      // pool every non-desk seat is allowed to see.
      brokerage_id: null,
      first_name: null,
      last_name: null,
      email: null,
      phone: null,
      residential_city: args.city,
      residential_state: args.state,
      motivation_type: args.intent,
      motivation_confidence: Math.round(args.confidence * 100),
      raw_json: args.post,
      created_at: new Date().toISOString()
    })
  if (poolErr) console.error(`[scrape-social-media] motivated-seller pool insert refused (${args.channel}):`, poolErr.message)

  const intent = args.intent.toLowerCase()
  const intentType: NormalizedScrapedRecord['intentType'] =
    /sell|fsbo|distress|motivated/.test(intent) ? 'seller'
    : /buy|relocat/.test(intent) ? 'buyer'
    : 'unknown'
  const record: NormalizedScrapedRecord = {
    sourceRecordId: args.sourceRecordId,
    source: args.channel,
    behaviorType: 'social_intent',
    intentType,
    intentSignals: intentType === 'seller' ? ['selling'] : intentType === 'buyer' ? ['looking_to_buy'] : [],
    username: args.username,
    city: args.city,
    state: args.state,
    motivationScore: Math.round(args.confidence * 100),
    rawPayload: { text: args.text.slice(0, 2000), analyzed_intent: args.intent, ...(args.extraPayload ?? {}) },
  } as NormalizedScrapedRecord
  try {
    const batch = await ingestRawSourceBatch({
      brokerageId: args.brokerageId,
      marketId: null,
      source: 'social_intent',
      sourceFamily: 'social_intent',
      sourceChannel: args.channel,
      records: [record],
      executionId: null,
    })
    return { rawLeadId: batch.rawIds[0] ?? null, error: batch.skipped_refused > 0 ? 'raw_scraped_leads insert refused' : null }
  } catch (err) {
    return { rawLeadId: null, error: err instanceof Error ? err.message : String(err) }
  }
}

/** 159F5 (R2D-03): a run the gate or the spend ceiling refused BEFORE the paid call — reported as a refused source, never an error. */
class RefusedRun extends Error {}

// ═══ WAVE 159 ROUND Y (lane Y10 — owner ruling DG-06, gate G159-N20): THE PLATFORM'S REDDIT DATA AGREEMENT — the doors ═══════════
// "The platform data/licensing owner and Compliance Officer must record an actual commercial-use contract or explicit Reddit
// authorization identifying permitted endpoints, purposes, rate limits, retention, deletion and AI usage." A platform act (no
// tenant): each door is gated by THE staff gate (lib/platform/staff-action-gate.ts gateStaffAction — users.platform_role only) and
// recorded by THE platform evidence door (lib/platform/platform-evidence.ts recordPlatformEvidence, superadmin_audit_log). The
// RECORDER holds `providers` (the platform's licensing owner); the CO-SIGNER holds `sentinel` (the platform's oversight seat) and
// must be a DIFFERENT person — the same person can never both record and co-sign. A refused evidence write is a refused act (fail
// closed: the gate reads the audit rows, so an unwritten row is an unrecorded agreement). Every export here is async (public).

type LicenseDoorResult = { success: true; licenseId: string } | { success: false; error: string }

/** The platform's licensing owner records Reddit's agreement. Nothing is collected until a second staff member co-signs it. */
export async function recordRedditPlatformLicense(input: Record<string, unknown>): Promise<LicenseDoorResult> {
  const { gateStaffAction } = await import('@/lib/platform/staff-action-gate')
  const gate = await gateStaffAction('providers')
  if (!gate.ok) return { success: false, error: gate.error }
  const { validateRedditLicenseInput, REDDIT_LICENSE_ACTIONS, REDDIT_LICENSE_TARGET_TYPE } = await import('@/lib/content-intel/reddit-scraper')
  const v = validateRedditLicenseInput(input as never)
  if (!v.ok) return { success: false, error: v.errors.join(' ') }
  const licenseId = globalThis.crypto.randomUUID()
  const a = v.value
  const { recordPlatformEvidence } = await import('@/lib/platform/platform-evidence')
  const w = await recordPlatformEvidence({ actorUserId: gate.userId, actorEmail: gate.email, action: REDDIT_LICENSE_ACTIONS.record, targetType: REDDIT_LICENSE_TARGET_TYPE, targetId: licenseId,
    details: {
      license: { agreementKind: a.agreement.kind, agreementReference: a.agreement.reference, counterparty: a.agreement.counterparty, signedOn: a.agreement.signedOn, endpoints: a.endpoints, purposes: a.purposes, subreddits: a.subreddits,
        rateLimitPerMinute: a.rateLimitPerMinute, retentionDays: a.retentionDays, deletionPropagationHours: a.deletionPropagationHours, aiUse: a.aiUse, effectiveAt: a.effectiveAt, expiresAt: a.expiresAt },
      staff_role: gate.role, capability: 'providers',
    } })
  if (!w.ok) return { success: false, error: `The agreement was not recorded: ${w.error}` }
  return { success: true, licenseId }
}

/** A second staff member co-signs (the compliance co-sign). Never the recorder; never a revoked or already co-signed agreement. */
export async function cosignRedditPlatformLicense(licenseId: string): Promise<LicenseDoorResult> {
  const { gateStaffAction } = await import('@/lib/platform/staff-action-gate')
  const gate = await gateStaffAction('sentinel')
  if (!gate.ok) return { success: false, error: gate.error }
  const { loadRedditLicenseState, REDDIT_LICENSE_ACTIONS, REDDIT_LICENSE_TARGET_TYPE } = await import('@/lib/content-intel/reddit-scraper')
  const state = await loadRedditLicenseState()
  if (state.readError) return { success: false, error: `The agreement could not be read, so it was not co-signed (${state.readError}).` }
  const lic = state.licenses.find((l) => l.licenseId === licenseId)
  if (!lic) return { success: false, error: 'No such Reddit agreement is on record.' }
  if (lic.revokedAt) return { success: false, error: 'That agreement was revoked; record a new one.' }
  if (lic.cosignedBy) return { success: false, error: 'That agreement is already co-signed.' }
  if (lic.recordedBy.userId === gate.userId) return { success: false, error: 'The person who recorded the agreement cannot also co-sign it — a second staff member must.' }
  const { recordPlatformEvidence } = await import('@/lib/platform/platform-evidence')
  const w = await recordPlatformEvidence({ actorUserId: gate.userId, actorEmail: gate.email, action: REDDIT_LICENSE_ACTIONS.cosign, targetType: REDDIT_LICENSE_TARGET_TYPE, targetId: licenseId,
    details: { license_id: licenseId, agreement_reference: lic.agreement.reference, staff_role: gate.role, capability: 'sentinel' } })
  if (!w.ok) return { success: false, error: `The co-sign was not recorded: ${w.error}` }
  return { success: true, licenseId }
}

/** Revoke the agreement (either seat). From the next request on, nothing is collected. */
export async function revokeRedditPlatformLicense(licenseId: string, reason: string): Promise<LicenseDoorResult> {
  const { gateStaffAction } = await import('@/lib/platform/staff-action-gate')
  let gate = await gateStaffAction('providers')
  if (!gate.ok) gate = await gateStaffAction('sentinel')
  if (!gate.ok) return { success: false, error: gate.error }
  const why = String(reason ?? '').trim()
  if (why.length < 10) return { success: false, error: 'Say why the agreement is revoked (at least 10 characters).' }
  const { loadRedditLicenseState, REDDIT_LICENSE_ACTIONS, REDDIT_LICENSE_TARGET_TYPE } = await import('@/lib/content-intel/reddit-scraper')
  const state = await loadRedditLicenseState()
  if (state.readError) return { success: false, error: `The agreement could not be read (${state.readError}).` }
  if (!state.licenses.some((l) => l.licenseId === licenseId && !l.revokedAt)) return { success: false, error: 'No such active Reddit agreement is on record.' }
  const { recordPlatformEvidence } = await import('@/lib/platform/platform-evidence')
  const w = await recordPlatformEvidence({ actorUserId: gate.userId, actorEmail: gate.email, action: REDDIT_LICENSE_ACTIONS.revoke, targetType: REDDIT_LICENSE_TARGET_TYPE, targetId: licenseId, details: { license_id: licenseId, reason: why, staff_role: gate.role } })
  if (!w.ok) return { success: false, error: `The revocation was not recorded: ${w.error}` }
  return { success: true, licenseId }
}

/** WAVE 159 (lane Y11, gate N27): the READER of what the three license doors above write (superadmin_audit_log) — the platform panel
 *  (app/dashboard/superadmin/platform/reddit-license-panel.tsx) lists every agreement with its co-sign / revocation state so the
 *  second seat can see what is waiting for it. Either licensing seat reads; a refused read is reported, never rendered as "none". */
export async function listRedditPlatformLicenses(): Promise<{ success: true; licenses: Array<{ licenseId: string; reference: string; counterparty: string; effectiveAt: string; expiresAt: string | null; recordedByEmail: string | null; cosigned: boolean; revoked: boolean }> } | { success: false; error: string }> {
  const { gateStaffAction } = await import('@/lib/platform/staff-action-gate')
  let gate = await gateStaffAction('providers')
  if (!gate.ok) gate = await gateStaffAction('sentinel')
  if (!gate.ok) return { success: false, error: gate.error }
  const { loadRedditLicenseState } = await import('@/lib/content-intel/reddit-scraper')
  const state = await loadRedditLicenseState()
  if (state.readError) return { success: false, error: `The agreements could not be read (${state.readError}).` }
  return { success: true, licenses: state.licenses.map((l) => ({ licenseId: l.licenseId, reference: l.agreement.reference, counterparty: l.agreement.counterparty, effectiveAt: l.effectiveAt, expiresAt: l.expiresAt, recordedByEmail: l.recordedBy.email, cosigned: !!l.cosignedBy, revoked: !!l.revokedAt })) }
}

/** Reddit (or a person) reports a thread deleted: it is retired wherever a topic cites it, and the act is recorded. */
export async function reportRedditContentDeletion(permalink: string): Promise<{ success: boolean; retired?: number; error?: string }> {
  const { gateStaffAction } = await import('@/lib/platform/staff-action-gate')
  const gate = await gateStaffAction('sentinel')
  if (!gate.ok) return { success: false, error: gate.error }
  const { propagateRedditDeletion, REDDIT_LICENSE_ACTIONS, REDDIT_LICENSE_TARGET_TYPE } = await import('@/lib/content-intel/reddit-scraper')
  const { createServiceClient } = await import('@/lib/supabase/service')
  const r = await propagateRedditDeletion(createServiceClient() as never, { permalink })
  const { recordPlatformEvidence } = await import('@/lib/platform/platform-evidence')
  const w = await recordPlatformEvidence({ actorUserId: gate.userId, actorEmail: gate.email, action: REDDIT_LICENSE_ACTIONS.deletion, targetType: REDDIT_LICENSE_TARGET_TYPE, targetId: null, details: { permalink, owners: r.owners, retired: r.retired, kept: r.kept, errors: r.errors } })
  if (!r.ok) return { success: false, retired: r.retired, error: `The deletion was not fully propagated: ${r.errors.join('; ')}` }
  if (!w.ok) return { success: false, retired: r.retired, error: `The topics were retired, but the record of it was not written: ${w.error}` }
  return { success: true, retired: r.retired }
}
