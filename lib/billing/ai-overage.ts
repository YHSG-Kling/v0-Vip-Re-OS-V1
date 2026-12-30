// lib/billing/ai-overage.ts
// ─────────────────────────────────────────────────────────────────────────────
// AI OVERAGE — served and billed, not refused (m479; owner ruling verbatim:
// "ai is a platform covered and their tier plan determines usage to bill them
// extra if goes over a quota").
//
// ONE VOCABULARY: usage has a single canon — usage_counters, written by the
// ledger under the m474 period convention (lib/usage/period.ts). Overage is
// therefore DERIVED at read time as max(0, used − included_total), never
// accrued into a second counter — a second accrual table would be a second
// canon. included_total = plan_limits.limit_value + approved ai_quota_overrides
// (an override EXTENDS the included quota; overage starts after both).
//
// BILLING WRITETHROUGH: at period close, runAIOverageBilling() turns each
// tenant's derived overage into ONE Stripe invoice item on the brokerage's
// subscription customer. Idempotency is a DB fact, not a hope: the
// ai_overage_invoices UNIQUE(brokerage_id, period_start, metric) row is
// CLAIMED (status 'pending') before Stripe is called, and flipped to 'billed'
// only WITH the provider's invoice-item id — never billed without a provider
// result. A rerun sees the claim and cannot double-bill. If Stripe is not
// configured, the run refuses loudly and records NOTHING.
//
// TWO PROVIDER CHANNELS, ONE WRITETHROUGH (wave 87C, owner: "make video overage
// rate and option that the platform could charge on stripe billing
// subscriptions"): when platform staff have PUBLISHED a tier's overage terms to
// Stripe (a Billing Meter + a metered price on plan_limits, m669 —
// lib/billing/stripe-overage-meter.ts), the claimed overage is reported as ONE
// meter event on the tenant's subscription (deterministic identifier per
// brokerage + metric + period); otherwise — no published price, a stale rate,
// no Stripe subscription, an annual cycle, or a link that cannot be made — the
// invoice item below is the fallback. Same claim, same derivation, same ledger
// row (billing_channel says which).
//
// NOT server-only: the pure derivation is simulator-driven; the impure
// functions lazily import the service client / Stripe (the
// stripe-subscription-ops precedent).

import { currentUsagePeriod } from "@/lib/usage/period"
import { isStripeConfigured } from "@/lib/billing/stripe-subscription-ops"
import {
  chooseOverageChannel,
  linkMeteredPriceOnSubscription,
  overageMeterIdentifier,
  reportOverageMeterEvent,
  type MeteredPriceLink,
  type OverageChannel,
  type OverageStripeClient,
} from "@/lib/billing/stripe-overage-meter"

// One metric vocabulary — declared in the PURE plan-catalog module (client-safe)
export { AI_OVERAGE_METRIC, VIDEO_OVERAGE_METRIC, OVERAGE_BILLED_METRICS, type OverageBilledMetric } from "./plan-catalog"
import { AI_OVERAGE_METRIC, type OverageBilledMetric } from "./plan-catalog"

// VIDEO RIDES THE SAME WRITETHROUGH (wave 86, lane 86B — owner answer 4, the video
// feature gate: "tier-METERED — count per tier, overage flows to billing; refuse only
// when a tier explicitly excludes video"). Video creations meter `video_minutes` on
// the ONE usage canon (lib/video/video-metering.ts → logMediaUsage), and the overage
// is DERIVED and BILLED by the functions below with `metric` = VIDEO_OVERAGE_METRIC —
// the same claim-before-Stripe idempotency, the same ledger, never a second biller.
// The token-named fields (usedTokens, overageTokens, included_tokens …) carry UNITS of
// the metric being billed: tokens for AI, minutes for video. Approved
// ai_quota_overrides extend the AI quota only.

// ── PURE: the overage math contract ──────────────────────────────────────────

export interface OverageInputs {
  /** Tokens used this period (usage_counters value). */
  usedTokens: number
  /** plan_limits.limit_value for the tier. -1 = unlimited. */
  includedLimit: number
  /** Approved ai_quota_overrides extra tokens (extends the INCLUDED quota). */
  overrideTokens: number
  /** plan_limits.overage_allowed for the tier. */
  overageAllowed: boolean
  /** plan_limits.overage_rate_cents_per_1k — integer cents per 1K tokens. */
  overageRateCentsPer1k: number
}

export interface OverageDerivation {
  /** limit + override. -1 = unlimited (no overage possible). */
  includedTokens: number
  usedTokens: number
  /** max(0, used − included). Derived even when terms are off — it is the
   *  measurable fact; only the AMOUNT is gated on the terms. */
  overageTokens: number
  overageRateCents: number
  /** ceil(overageTokens × rate / 1000); 0 unless overage_allowed and rate > 0. */
  overageAmountCents: number
}

/** PURE — the one derivation. Unlimited included (−1) can never produce
 *  overage; override extends included before the subtraction; the amount
 *  rounds UP to the next cent (a partial 1K block is still served tokens). */
export function deriveAIOverage(i: OverageInputs): OverageDerivation {
  const usedTokens = Math.max(0, Math.floor(i.usedTokens))
  const overrideTokens = Math.max(0, Math.floor(i.overrideTokens))
  const includedTokens = i.includedLimit < 0 ? -1 : Math.max(0, Math.floor(i.includedLimit)) + overrideTokens
  const overageTokens = includedTokens < 0 ? 0 : Math.max(0, usedTokens - includedTokens)
  const overageRateCents = Math.max(0, Math.floor(i.overageRateCentsPer1k))
  const overageAmountCents =
    i.overageAllowed && overageRateCents > 0 && overageTokens > 0
      ? Math.ceil((overageTokens * overageRateCents) / 1000)
      : 0
  return { includedTokens, usedTokens, overageTokens, overageRateCents, overageAmountCents }
}

// ── READER: derived overage for one brokerage + period ───────────────────────

export type AIOverageStatus =
  | ({
      ok: true
      brokerageId: string
      planTier: string
      overageAllowed: boolean
      periodStartIso: string
      periodEndIso: string
      /** plan_limits.updated_at of the tier's terms row (null = no row: unlimited / no terms) — the VERSION of the terms that
       *  decided this period (wave 155, lane 155B2). Read-only evidence; it changes no amount. */
      planTermsVersion: string | null
    } & OverageDerivation)
  | { ok: false; error: string }

/**
 * Derived overage state for a brokerage in the UTC month containing `at`
 * (default: now → the CURRENT period; the period-close cron passes an instant
 * inside the closed period). Every Supabase read destructures error; a refusal
 * is reported as a refusal, never as a zero.
 */
export async function getAIOverageStatus(
  brokerageId: string,
  at: Date = new Date(),
  /** The billed metric (default the AI tokens; VIDEO_OVERAGE_METRIC for video minutes). */
  metric: OverageBilledMetric = AI_OVERAGE_METRIC,
  /** @proofSeam — the period-close run passes ITS client; other callers omit it. */
  svcOverride?: any,
): Promise<AIOverageStatus> {
  let svc: any = svcOverride
  if (!svc) {
    const { createServiceClient } = await import("@/lib/supabase/service")
    try {
      svc = createServiceClient()
    } catch (e: any) {
      return { ok: false, error: `service client unavailable: ${e?.message ?? String(e)}` }
    }
  }
  const { periodStartIso, periodEndIso } = currentUsagePeriod(at)

  // 1. Tier.
  const { data: brokerage, error: brokerageError } = await svc
    .from("brokerages")
    .select("plan_tier")
    .eq("id", brokerageId)
    .maybeSingle()
  if (brokerageError) return { ok: false, error: `brokerage read refused: ${brokerageError.message}` }
  if (!brokerage) return { ok: false, error: "brokerage not found" }
  const planTier = (brokerage.plan_tier as string | null) ?? "solo_agent"

  // 2. Included limit + overage terms for the tier.
  const { data: limitRow, error: limitError } = await svc
    .from("plan_limits")
    .select("limit_value, overage_allowed, overage_rate_cents_per_1k, updated_at")
    .eq("plan_tier", planTier)
    .eq("metric", metric)
    .maybeSingle()
  if (limitError) return { ok: false, error: `plan_limits read refused: ${limitError.message}` }
  // No limit row = uncapped tier (matches check-cap) — no overage possible.
  const includedLimit = limitRow ? Number(limitRow.limit_value) : -1
  const overageAllowed = !!limitRow?.overage_allowed
  const overageRateCentsPer1k = Number(limitRow?.overage_rate_cents_per_1k ?? 0)

  // 3. Approved overrides still effective INSIDE the period being read
  //    (an override extends the included quota; overage starts after both).
  //    AI tokens only — an override is a TOKEN grant; it never extends another metric.
  let overrideTokens = 0
  if (metric === AI_OVERAGE_METRIC) {
    const { data: overrides, error: overridesError } = await svc
      .from("ai_quota_overrides")
      .select("extra_tokens, effective_until")
      .eq("brokerage_id", brokerageId)
      .eq("status", "approved")
    if (overridesError) return { ok: false, error: `ai_quota_overrides read refused: ${overridesError.message}` }
    const periodStartMs = Date.parse(periodStartIso)
    overrideTokens = ((overrides ?? []) as Array<{ extra_tokens: number | null; effective_until: string | null }>)
      .filter(r => !r.effective_until || Date.parse(r.effective_until) > periodStartMs)
      .reduce((sum: number, r) => sum + Number(r.extra_tokens ?? 0), 0)
  }

  // 4. Usage. AI TOKENS come off the cost ledger (ai_tool_usage, CLAUDE.md §5) — the SAME read meter_readings.ai_tokens is
  // rebuilt from, so the meter and the invoice cannot disagree (F7: the usage_counters increment is a read-then-write that
  // loses concurrent calls, so no AI-token reader uses it). Other metrics have no ledger: their counter (m474).
  let usedTokens: number
  if (metric === AI_OVERAGE_METRIC) {
    const ledger = await readAITokenLedger(svc, brokerageId, periodStartIso, periodEndIso)
    if (!ledger.ok) return { ok: false, error: `ai_tool_usage read refused: ${ledger.error}` }
    usedTokens = sumAITokens(ledger.rows)
  } else {
    const { data: counter, error: counterError } = await svc
      .from("usage_counters")
      .select("value")
      .eq("brokerage_id", brokerageId)
      .eq("metric", metric)
      .eq("period_start", periodStartIso)
      .maybeSingle()
    if (counterError) return { ok: false, error: `usage_counters read refused: ${counterError.message}` }
    usedTokens = Number(counter?.value ?? 0) // no row = genuinely zero usage
  }

  const derived = deriveAIOverage({
    usedTokens,
    includedLimit,
    overrideTokens,
    overageAllowed,
    overageRateCentsPer1k,
  })

  return { ok: true, brokerageId, planTier, overageAllowed, periodStartIso, periodEndIso, planTermsVersion: (limitRow?.updated_at as string | null | undefined) ?? null, ...derived }
}

// ── THE ONE AI-TOKEN DERIVATION (wave 160, F7) ───────────────────────────────

export interface AITokenLedgerRow { tokens_used: number | null; cost_cents: number | null; agent_id: string | null; team_id: string | null }

/** One tenant's ledger rows for [startIso, endIso), every page or nothing. Read by the overage/invoice above and by the
 *  meter rollup (lib/finance/usage-metering.ts). */
export async function readAITokenLedger(svc: any, brokerageId: string, startIso: string, endIso: string) {
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  const { contextKey } = await import("@/lib/ai/cost-tracking")
  // context_json is TEXT live, and text has no ->> operator: the column is read whole and parsed here.
  const read = await readRosterPages<AITokenLedgerRow & { context_json?: unknown }>((from, to) =>
    svc.from("ai_tool_usage").select("tokens_used, cost_cents, agent_id, team_id, context_json")
      .eq("brokerage_id", brokerageId).gte("created_at", startIso).lt("created_at", endIso).order("id").range(from, to))
  if (!read.ok) return read
  // ONE EVENT, ONCE (F7): rows sharing a request_id are one AI call recorded twice. A row with no request_id has no identity
  // to match on and counts as written.
  const seen = new Set<string>()
  return { ...read, rows: read.rows.filter((r) => { const id = contextKey(r.context_json, "request_id"); return !id || (!seen.has(id) && !!seen.add(id)) }) }
}

/** THE used-token number: invoice, meter, usage screen, fair-use cap and platform report all read this. */
export async function readAITokensUsed(svc: any, brokerageId: string, at: Date = new Date()): Promise<{ ok: true; used: number } | { ok: false; error: string }> {
  const { periodStartIso, periodEndIso } = currentUsagePeriod(at)
  const ledger = await readAITokenLedger(svc, brokerageId, periodStartIso, periodEndIso)
  return ledger.ok ? { ok: true, used: sumAITokens(ledger.rows) } : { ok: false, error: ledger.error }
}

export const sumAITokens = (rows: ReadonlyArray<{ tokens_used: number | null }>): number => rows.reduce((n, r) => n + (Number(r.tokens_used) || 0), 0)

// ── PERIOD-CLOSE BILLING WRITETHROUGH ────────────────────────────────────────

export interface OverageBillingOutcome {
  brokerageId: string
  status: "billed" | "skipped" | "refused" | "needs_reconciliation"
  reason: string
  amountCents?: number
  overageTokens?: number
  stripeInvoiceItemId?: string
  /** Wave 87C — how the overage reached Stripe: a meter event on the tenant's
   *  subscription (the tier's published metered price) or the invoice-item
   *  fallback; channelReason says why that channel was used. */
  channel?: OverageChannel
  channelReason?: string
  stripeMeterEventIdentifier?: string
}

/** @proofSeam — production callers never pass these; the proof injects an
 *  in-memory client and a Stripe stub so the writethrough runs end to end. */
export interface OverageBillingDeps {
  svc?: any
  stripe?: OverageStripeClient & { invoiceItems: { create(params: any): Promise<{ id: string }> } }
}

/**
 * The tier's published Stripe metered price for this metric (plan_limits, m669).
 * A refused read (e.g. m669 not applied yet) is REPORTED — the caller falls back
 * to the invoice item, it never guesses a link.
 */
async function readMeteredLink(svc: any, planTier: string, metric: OverageBilledMetric): Promise<{ link: MeteredPriceLink | null; error: string | null }> {
  const { data, error } = await svc
    .from("plan_limits")
    .select("stripe_meter_id, stripe_metered_price_id, stripe_metered_rate_cents_per_1k")
    .eq("plan_tier", planTier)
    .eq("metric", metric)
    .maybeSingle()
  if (error) return { link: null, error: error.message }
  const meterId = (data?.stripe_meter_id as string | null) ?? null
  const priceId = (data?.stripe_metered_price_id as string | null) ?? null
  const rate = data?.stripe_metered_rate_cents_per_1k
  if (!meterId || !priceId || rate == null) return { link: null, error: null }
  return { link: { meterId, priceId, rateCentsPer1k: Number(rate) }, error: null }
}

export type OverageBillingRun =
  | {
      ok: true
      periodStartIso: string
      periodEndIso: string
      outcomes: OverageBillingOutcome[]
      billed: number
      skipped: number
      refused: number
      needsReconciliation: number
    }
  | { ok: false; error: string }

/**
 * Bill every brokerage's AI overage for the CLOSED period (the UTC month
 * before `now`'s month) as a Stripe invoice item on its subscription customer.
 *
 * Idempotent by construction: the ai_overage_invoices unique row is claimed
 * BEFORE Stripe is called and marked 'billed' only with the provider's
 * invoice-item id. Reruns are safe; a pending claim from a crashed run is
 * surfaced as needs_reconciliation, never silently re-billed.
 *
 * REFUSES LOUDLY when Stripe is not configured — records nothing: a billed
 * marker without a provider result must be unrepresentable.
 */
export async function runAIOverageBilling(opts?: { now?: Date; metric?: OverageBilledMetric; deps?: OverageBillingDeps }): Promise<OverageBillingRun> {
  const metric: OverageBilledMetric = opts?.metric ?? AI_OVERAGE_METRIC
  const injected = opts?.deps
  if (!injected?.stripe && !isStripeConfigured()) {
    return { ok: false, error: "REFUSED: STRIPE_SECRET_KEY is not configured — AI overage billing recorded nothing (never mark billed without a provider result)" }
  }

  const now = opts?.now ?? new Date()
  // The CLOSED period: one instant before this month's canonical start, run
  // back through the one canon — no private period re-derivation.
  const cur = currentUsagePeriod(now)
  const prevInstant = new Date(Date.parse(cur.periodStartIso) - 1)
  const { periodStartIso, periodEndIso } = currentUsagePeriod(prevInstant)

  let svc: any = injected?.svc
  if (!svc) {
    const { createServiceClient } = await import("@/lib/supabase/service")
    try {
      svc = createServiceClient()
    } catch (e: any) {
      return { ok: false, error: `service client unavailable: ${e?.message ?? String(e)}` }
    }
  }
  // The PLATFORM's Stripe client (the platform is the payee — STRIPE_MONEY_PATHS
  // tenant_saas_subscription), resolved once and lazily: the unconfigured path
  // above never loads it.
  let stripeClient: OverageBillingDeps["stripe"] | null = injected?.stripe ?? null
  const platformStripe = async (): Promise<NonNullable<OverageBillingDeps["stripe"]>> => {
    if (!stripeClient) stripeClient = (await import("@/lib/stripe")).stripe as unknown as NonNullable<OverageBillingDeps["stripe"]>
    return stripeClient
  }

  // Candidates: only tenants that actually metered in the period — AI tokens by the ledger, the other metrics by counter.
  let counters: Array<{ brokerage_id: string | null }>
  if (metric === AI_OVERAGE_METRIC) {
    const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
    const used = await readRosterPages<{ brokerage_id: string | null }>((from, to) =>
      svc.from("ai_tool_usage").select("brokerage_id").gt("tokens_used", 0)
        .gte("created_at", periodStartIso).lt("created_at", periodEndIso).order("id").range(from, to))
    if (!used.ok) return { ok: false, error: `ai_tool_usage read refused: ${used.error}` }
    counters = [...new Set(used.rows.map((r) => r.brokerage_id))].map((brokerage_id) => ({ brokerage_id }))
  } else {
    const { data, error: countersError } = await svc
      .from("usage_counters")
      .select("brokerage_id, value")
      .eq("metric", metric)
      .eq("period_start", periodStartIso)
    if (countersError) {
      return { ok: false, error: `usage_counters read refused: ${countersError.message}` }
    }
    counters = data ?? []
  }

  const outcomes: OverageBillingOutcome[] = []
  const push = (o: OverageBillingOutcome) => { outcomes.push(o); return o }

  for (const row of counters) {
    const brokerageId = row.brokerage_id as string
    if (!brokerageId) continue

    const status = await getAIOverageStatus(brokerageId, prevInstant, metric, svc)
    if (!status.ok) { push({ brokerageId, status: "refused", reason: status.error }); continue }
    if (status.overageTokens <= 0) { push({ brokerageId, status: "skipped", reason: "no_overage" }); continue }
    if (!status.overageAllowed) {
      // Tokens over included with terms OFF should not exist (fair-use hard
      // blocks) — surface, never bill unagreed overage.
      push({ brokerageId, status: "skipped", reason: "overage_not_allowed_for_tier", overageTokens: status.overageTokens })
      continue
    }
    if (status.overageAmountCents <= 0) { push({ brokerageId, status: "skipped", reason: "zero_amount" }); continue }

    // Idempotency: has this (brokerage, period) already been claimed/billed?
    const { data: existing, error: existingError } = await svc
      .from("ai_overage_invoices")
      .select("id, status")
      .eq("brokerage_id", brokerageId)
      .eq("period_start", periodStartIso)
      .eq("metric", metric)
      .maybeSingle()
    if (existingError) { push({ brokerageId, status: "refused", reason: `marker read refused: ${existingError.message}` }); continue }
    if (existing?.status === "billed") { push({ brokerageId, status: "skipped", reason: "already_billed" }); continue }
    if (existing?.status === "pending") {
      // A prior run claimed the row but the provider outcome is unknown —
      // rebilling could double-charge. Human/reconciler decides.
      push({ brokerageId, status: "needs_reconciliation", reason: "pending_claim_without_provider_result" })
      continue
    }

    // The Stripe customer: the brokerage's subscription row.
    const { data: sub, error: subError } = await svc
      .from("subscriptions")
      .select("stripe_customer_id, stripe_subscription_id")
      .eq("brokerage_id", brokerageId)
      .not("stripe_customer_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (subError) { push({ brokerageId, status: "refused", reason: `subscription read refused: ${subError.message}` }); continue }
    const customerId = (sub?.stripe_customer_id as string | null) ?? null
    if (!customerId) { push({ brokerageId, status: "skipped", reason: "no_stripe_customer", overageTokens: status.overageTokens, amountCents: status.overageAmountCents }); continue }

    // CHANNEL (wave 87C): a tier whose overage terms are published to Stripe as
    // a metered price bills as a METER EVENT on the tenant's subscription;
    // anything short of that falls back to the invoice item below. Decided
    // from the DB only — no Stripe call happens before the claim.
    const linkRead = await readMeteredLink(svc, status.planTier, metric)
    let decision = chooseOverageChannel({
      link: linkRead.link,
      linkReadError: linkRead.error,
      currentRateCentsPer1k: status.overageRateCents,
      stripeSubscriptionId: (sub?.stripe_subscription_id as string | null) ?? null,
    })

    // EVIDENCE (wave 154, lane 154A3 — coverage-ledger gap row 7). From the claim to the provider result, ONE tenant's overage
    // billing is recorded on agent_action_ledger: finance_manager on the schedule, the period, the amount and the outcome
    // (billed / refused / needs_reconciliation) with the provider's reference. RECORDING-ONLY (no idempotency key): the
    // ai_overage_invoices UNIQUE(brokerage_id, period_start, metric) claim below stays the once-guard, so a ledger that cannot
    // record never blocks, repeats or changes a charge — no amount, price, channel or billing rule changed. A refused or
    // released attempt settles 'failed' (a rerun may retry, exactly as before); an in-doubt one settles 'unknown'.
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    // (the body keeps its pre-wave-154 indentation: two simulators locate the claim insert by its exact text)
    const billOne = async (): Promise<OverageBillingOutcome> => {
    // CLAIM the idempotency row BEFORE calling Stripe. A 23505 means a
    // concurrent run holds the claim — stand down.
    const { data: claim, error: claimError } = await svc
      .from("ai_overage_invoices")
      .insert({
        brokerage_id: brokerageId,
        metric,
        period_start: periodStartIso,
        period_end: periodEndIso,
        included_tokens: Math.max(0, status.includedTokens),
        used_tokens: status.usedTokens,
        overage_tokens: status.overageTokens,
        overage_rate_cents_per_1k: status.overageRateCents,
        amount_cents: status.overageAmountCents,
        stripe_customer_id: customerId,
        status: "pending",
      })
      .select("id")
      .single()
    if (claimError) {
      if (claimError.code === "23505") { return { brokerageId, status: "skipped", reason: "claimed_by_concurrent_run" } }
      return { brokerageId, status: "refused", reason: `claim insert refused: ${claimError.message}` }
    }

    // PROVIDER (a): the METER EVENT on the tenant's subscription. The metered
    // item is linked first (idempotent — added only when missing, a stale price
    // on the same meter removed so one period can never be metered twice); a
    // link that cannot be made falls back to the invoice item BEFORE any usage
    // is reported. The identifier is deterministic per brokerage + metric +
    // period, so a rerun after an ambiguous failure re-sends the SAME event.
    if (decision.channel === "meter_event" && linkRead.link) {
      const stripe = await platformStripe()
      const linked = await linkMeteredPriceOnSubscription(stripe, sub!.stripe_subscription_id as string, linkRead.link)
      if (!linked.ok) {
        decision = { channel: "invoice_item", reason: `metered_link_failed: ${linked.reason}` }
      } else {
        const identifier = overageMeterIdentifier(brokerageId, metric, periodStartIso)
        const reported = await reportOverageMeterEvent(stripe, {
          metric, stripeCustomerId: customerId, units: status.overageTokens, identifier,
        })
        if (!reported.ok) {
          const { error: releaseError } = await svc
            .from("ai_overage_invoices")
            .delete()
            .eq("id", claim.id)
            .eq("status", "pending")
          if (releaseError) {
            return { brokerageId, status: "needs_reconciliation", reason: `${reported.error} AND claim release refused: ${releaseError.message}`, channel: "meter_event", stripeMeterEventIdentifier: identifier }
          } else {
            return { brokerageId, status: "refused", reason: reported.error, channel: "meter_event" }
          }
        }
        const { error: meterMarkError } = await svc
          .from("ai_overage_invoices")
          .update({ status: "billed", billing_channel: "meter_event", stripe_meter_event_identifier: reported.identifier, billed_at: new Date().toISOString() })
          .eq("id", claim.id)
        if (meterMarkError) {
          return { brokerageId, status: "needs_reconciliation", reason: `meter event reported (${reported.identifier}) but marker update refused: ${meterMarkError.message}`, channel: "meter_event", stripeMeterEventIdentifier: reported.identifier }
        }
        return { brokerageId, status: "billed", reason: "meter_event_reported", amountCents: status.overageAmountCents, overageTokens: status.overageTokens, channel: "meter_event", channelReason: decision.reason, stripeMeterEventIdentifier: reported.identifier }
      }
    }

    // PROVIDER (b): one invoice item on the subscription customer — it lands on
    // the next subscription invoice. The fallback whenever no metered price is
    // published for the tier (or it could not be used — decision.reason says why).
    let invoiceItemId: string | null = null
    try {
      const stripe = await platformStripe()
      const item = await stripe.invoiceItems.create({
        customer: customerId,
        currency: "usd",
        amount: status.overageAmountCents,
        ...(sub?.stripe_subscription_id ? { subscription: sub.stripe_subscription_id as string } : {}),
        description: metric === AI_OVERAGE_METRIC
          ? `AI usage overage — ${status.overageTokens.toLocaleString("en-US")} tokens over the included quota (${periodStartIso.slice(0, 10)} billing period)`
          : `Video overage — ${status.overageTokens.toLocaleString("en-US")} video minutes over the included allowance (${periodStartIso.slice(0, 10)} billing period)`,
      })
      invoiceItemId = item.id
    } catch (stripeErr: any) {
      // No provider result → release the claim so a rerun can retry cleanly.
      const { error: releaseError } = await svc
        .from("ai_overage_invoices")
        .delete()
        .eq("id", claim.id)
        .eq("status", "pending")
      if (releaseError) {
        return { brokerageId, status: "needs_reconciliation", reason: `stripe refused (${stripeErr?.message ?? String(stripeErr)}) AND claim release refused: ${releaseError.message}` }
      } else {
        return { brokerageId, status: "refused", reason: `stripe invoice item refused: ${stripeErr?.message ?? String(stripeErr)}` }
      }
    }

    // OUTCOME: billed only WITH the provider result in hand.
    const { error: markError } = await svc
      .from("ai_overage_invoices")
      .update({ status: "billed", stripe_invoice_item_id: invoiceItemId, billed_at: new Date().toISOString() })
      .eq("id", claim.id)
    if (markError) {
      // The provider item EXISTS but the marker didn't flip — loud, with the
      // provider id so a human can reconcile; never retried blindly.
      return { brokerageId, status: "needs_reconciliation", reason: `billed at provider (${invoiceItemId}) but marker update refused: ${markError.message}`, stripeInvoiceItemId: invoiceItemId }
    }
    return { brokerageId, status: "billed", reason: "invoice_item_created", amountCents: status.overageAmountCents, overageTokens: status.overageTokens, stripeInvoiceItemId: invoiceItemId, channel: "invoice_item", channelReason: decision.reason }
    }
    push(await withActionLedger<OverageBillingOutcome>(
      {
        brokerageId,
        action: "billing.ai_overage.bill",
        actor: { type: "manager", managerKey: "finance_manager" },
        subject: { type: "ai_overage_period", ref: `${metric}:${periodStartIso.slice(0, 10)}` },
        reasonCode: "SUBSCRIPTION_LIFECYCLE",
        reasonDetail: `${metric} overage for the closed period ${periodStartIso.slice(0, 10)} — ${status.overageTokens} over the included quota at the tier's published rate`,
        riskClass: "FINANCIAL",
        systemSource: "ai_overage_billing",
        // THE DECISION OWNER, DERIVABLE (wave 155, lane 155B2 — wave 154 gap row 7, owner Q2). No hold was added and nothing
        // billed changed: the deterministic gate that ALREADY decided this charge is now NAMED on the row — getAIOverageStatus
        // (the tier's plan_limits terms: overage_allowed + included limit + approved ai_quota_overrides + the published rate,
        // over the CLOSED m474 period) and chooseOverageChannel (meter event vs invoice item, decided from the DB). The policy
        // version is the terms row's own updated_at — a recorded fact, not an invented policy key. No platform halt switch is
        // consulted by this run today (none exists for billing): that stays the owner's question, not a guessed gate.
        detail: {
          metric, period_start: periodStartIso, overage: status.overageTokens, amount_cents: status.overageAmountCents, plan_tier: status.planTier,
          decided_by: "getAIOverageStatus+chooseOverageChannel",
          policy_version: `plan_limits:${status.planTier}:${metric}@${status.planTermsVersion ?? "no_terms_row"}`,
          decision_basis: {
            overage_allowed: status.overageAllowed, included: status.includedTokens, used: status.usedTokens, rate_cents_per_1k: status.overageRateCents,
            period_start: periodStartIso, period_end: periodEndIso, channel: decision.channel, channel_reason: decision.reason,
          },
        },
      },
      billOne,
      {
        settle: (o) => o.status === "billed"
          ? { status: "executed", outcome: o.reason, provider: "stripe", providerRef: o.stripeInvoiceItemId ?? o.stripeMeterEventIdentifier ?? null, costUsd: null }
          : o.status === "needs_reconciliation"
            ? { status: "unknown", outcome: "needs_reconciliation", error: o.reason }
            : o.status === "skipped"
              ? { status: "skipped", outcome: o.reason }
              : { status: "failed", outcome: "refused", error: o.reason },
        // Recording-only, so a claim never refuses here; should a key ever be added, a non-acting claim bills NOTHING and says so.
        replay: (claim) => ({ brokerageId, status: claim.kind === "replay" ? "skipped" : "needs_reconciliation", reason: claim.kind === "refused" ? `ledger refused: ${claim.error}` : `ledger claim ${claim.kind}` }),
      },
      { client: svc },
    ))
  }

  return {
    ok: true,
    periodStartIso,
    periodEndIso,
    outcomes,
    billed: outcomes.filter(o => o.status === "billed").length,
    skipped: outcomes.filter(o => o.status === "skipped").length,
    refused: outcomes.filter(o => o.status === "refused").length,
    needsReconciliation: outcomes.filter(o => o.status === "needs_reconciliation").length,
  }
}

// ── READER: the BILLED ledger (the other half of the writethrough) ───────────
//
// BUILT 2026-08-26 (orphan doctrine §1.2). runAIOverageBilling() above wrote
// eleven columns into ai_overage_invoices that NOTHING read: included_tokens,
// used_tokens, overage_tokens, overage_rate_cents_per_1k, amount_cents,
// period_end, stripe_customer_id, stripe_invoice_item_id and billed_at. The
// only read on the table was the `select("id, status")` idempotency probe at
// line 251 — so the ledger recorded what each tenant was CHARGED and no
// surface, tenant or platform, could ever show it back. There was no duplicate
// reader anywhere in the tree, and §5 makes this ledger load-bearing ("a wrong
// number there is a wrong invoice"), so the missing half is BUILT rather than
// deleted. Reader for app/dashboard/admin/ai-usage/page.tsx.
//
// getAIOverageStatus() above is the PROJECTION for the period still open;
// this is the RECORD of periods already closed and charged. Different halves
// of one story — not a duplicate of each other.

export interface AIOverageInvoiceRow {
  id: string
  /** UTC month the charge covers. */
  periodStartIso: string
  periodEndIso: string
  /** Quota that was included in the tier for that period (−1 = unlimited). */
  includedTokens: number
  usedTokens: number
  overageTokens: number
  overageRateCentsPer1k: number
  amountCents: number
  /** "pending" = claimed, provider outcome unknown; "billed" = provider item in hand. */
  status: string
  stripeCustomerId: string | null
  stripeInvoiceItemId: string | null
  /** m669 — 'meter_event' (metered line on the tenant's subscription) or 'invoice_item'. */
  billingChannel: OverageChannel
  /** m669 — the deterministic meter-event identifier when billed by meter event. */
  stripeMeterEventIdentifier: string | null
  /** Set only when the provider accepted the invoice item. */
  billedAtIso: string | null
  createdAtIso: string
}

export type AIOverageBillingHistory =
  | {
      ok: true
      brokerageId: string
      rows: AIOverageInvoiceRow[]
      /** Sum of amount_cents over rows actually BILLED — pending claims are not money charged. */
      billedTotalCents: number
      billedTokensTotal: number
      /** Claims with no provider result: a human reconciles these, they are not revenue. */
      pendingCount: number
    }
  | { ok: false; error: string }

/**
 * What this brokerage has actually been CHARGED for AI overage, newest period
 * first. Reads the ledger runAIOverageBilling() writes.
 *
 * Money, so it is finance-gated at the call site exactly like the projection
 * (app/dashboard/admin/ai-usage/page.tsx) — this function takes the brokerage
 * id it is told to read and does not resolve the tenant itself; the caller
 * takes the tenant from the SESSION (§4).
 *
 * Every read destructures error: a refusal is reported as a refusal, never as
 * an empty history that reads like "you were never billed".
 */
export async function getAIOverageBillingHistory(
  brokerageId: string,
  opts?: { limit?: number },
): Promise<AIOverageBillingHistory> {
  const { createServiceClient } = await import("@/lib/supabase/service")
  let svc: ReturnType<typeof createServiceClient>
  try {
    svc = createServiceClient()
  } catch (e: any) {
    return { ok: false, error: `service client unavailable: ${e?.message ?? String(e)}` }
  }

  const limit = Math.max(1, Math.min(60, Math.floor(opts?.limit ?? 12)))
  const { data, error } = await svc
    .from("ai_overage_invoices")
    .select(
      "id, period_start, period_end, included_tokens, used_tokens, overage_tokens, overage_rate_cents_per_1k, amount_cents, status, stripe_customer_id, stripe_invoice_item_id, billing_channel, stripe_meter_event_identifier, billed_at, created_at",
    )
    .eq("brokerage_id", brokerageId)
    .eq("metric", AI_OVERAGE_METRIC)
    .order("period_start", { ascending: false })
    .limit(limit)
  if (error) return { ok: false, error: `ai_overage_invoices read refused: ${error.message}` }

  const rows: AIOverageInvoiceRow[] = (data ?? []).map(r => ({
    id: r.id as string,
    periodStartIso: r.period_start as string,
    periodEndIso: r.period_end as string,
    includedTokens: Number(r.included_tokens ?? 0),
    usedTokens: Number(r.used_tokens ?? 0),
    overageTokens: Number(r.overage_tokens ?? 0),
    overageRateCentsPer1k: Number(r.overage_rate_cents_per_1k ?? 0),
    amountCents: Number(r.amount_cents ?? 0),
    status: (r.status as string | null) ?? "pending",
    stripeCustomerId: (r.stripe_customer_id as string | null) ?? null,
    stripeInvoiceItemId: (r.stripe_invoice_item_id as string | null) ?? null,
    billingChannel: r.billing_channel === "meter_event" ? "meter_event" : "invoice_item",
    stripeMeterEventIdentifier: (r.stripe_meter_event_identifier as string | null) ?? null,
    billedAtIso: (r.billed_at as string | null) ?? null,
    createdAtIso: r.created_at as string,
  }))

  const billed = rows.filter(r => r.status === "billed")
  return {
    ok: true,
    brokerageId,
    rows,
    billedTotalCents: billed.reduce((s, r) => s + r.amountCents, 0),
    billedTokensTotal: billed.reduce((s, r) => s + r.overageTokens, 0),
    pendingCount: rows.filter(r => r.status === "pending").length,
  }
}
