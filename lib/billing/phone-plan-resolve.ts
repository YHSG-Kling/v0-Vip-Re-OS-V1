// lib/billing/phone-plan-resolve.ts
// ─────────────────────────────────────────────────────────────────────────────
// The DB-backed half of phone-plan.ts: resolve a tenant's PHONE ALLOWANCE (the
// per-tier bundle + any Superadmin → Plans override) and evaluate a provisioning
// request against its month-to-date active numbers. The provisioning gate
// (lib/voice/number-provisioning.ts) and the finance P&L rollup both resolve
// through HERE so the bundle math is computed in exactly one place.
//
// Tier resolution mirrors budget-gate.ts (brokerages.plan_tier) and the tier's
// features.limits jsonb carries the owner-tunable overrides — the SAME jsonb
// calculateOverageExposure already reads for per-metric caps.

import "server-only"
import {
  resolvePhoneAllowance,
  evaluateNumberProvisioning,
  evaluatePhoneMetering,
  type PhoneAllowance,
  type NumberProvisioningVerdict,
  type PhoneMeter,
} from "./phone-plan"

type Svc = { from: (table: string) => any }

/**
 * Resolve one brokerage's phone allowance: its plan tier (brokerages.plan_tier),
 * folded with the tier catalog's features.limits overrides — STRICT: every read's
 * error is read, and a refused read is `ok:false` with the reason, never a default
 * (wave 159 round QZ, fix lane FP1 — independent review A, P2-9: a refused
 * subscription_tiers read used to resolve to the code's default bundle for the
 * tier, so the purchase door judged a paid number against an allowance the owner
 * may have overridden). A null plan_tier is the solo plan; a tier with no catalog
 * row has no overrides — both are facts read, not guesses.
 */
async function readTenantPhoneAllowance(
  svc: Svc,
  brokerageId: string,
): Promise<{ ok: true; tier: string; allowance: PhoneAllowance } | { ok: false; error: string }> {
  const { data: brokerage, error: bErr } = await svc
    .from("brokerages")
    .select("plan_tier")
    .eq("id", brokerageId)
    .maybeSingle()
  if (bErr) return { ok: false, error: `your plan could not be read (${bErr.message ?? "refused"})` }
  if (!brokerage) return { ok: false, error: "your brokerage's plan was not found" }
  const tier: string = brokerage.plan_tier ?? "solo_agent"

  // The owner-tunable overrides live on the tier catalog row (features.limits).
  const { data: tierRow, error: tErr } = await svc
    .from("subscription_tiers")
    .select("features")
    .eq("tier_name", tier)
    .maybeSingle()
  if (tErr) return { ok: false, error: `your plan's phone allowance could not be read (${tErr.message ?? "refused"})` }
  const limits = ((tierRow?.features as any)?.limits ?? null) as Record<string, unknown> | null

  return { ok: true, tier, allowance: resolvePhoneAllowance(tier, limits) }
}

/**
 * The same allowance for the surfaces that must answer something (the provisioning
 * status card, the finance P&L rollup). Fails SAFE — any read error resolves to the
 * tightest (solo) bundle rather than handing out a free upgrade, and never throws.
 * The PURCHASE door does not use this: readTelephoneSpend reads strictly and refuses.
 */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
async function resolveTenantPhoneAllowance(
  svc: Svc,
  brokerageId: string,
): Promise<{ tier: string; allowance: PhoneAllowance }> {
  try {
    const r = await readTenantPhoneAllowance(svc, brokerageId)
    if (r.ok) return { tier: r.tier, allowance: r.allowance }
  } catch {
    /* fall through to the tightest bundle */
  }
  return { tier: "solo_agent", allowance: resolvePhoneAllowance("solo_agent", null) }
}

/**
 * Count a tenant's ACTIVE provisioned numbers and evaluate whether one more may be
 * provisioned — and whether it lands inside the bundle (free) or as metered
 * overage. This is the entitlement the provisioning gate consults BEFORE any
 * Twilio purchase. Fails SAFE: a count read error is treated as 0 active so a
 * broken read never blocks a legitimate first number.
 */
export async function evaluateTenantNumberProvisioning(
  svc: Svc,
  brokerageId: string,
): Promise<NumberProvisioningVerdict & { tier: string; allowance: PhoneAllowance }> {
  const v = await readTenantNumberProvisioning(svc, brokerageId)
  // price_not_configured (wave 140J): the money move is refused by this verdict; this is the platform incident that names
  // the missing rate (once per day per surface). It is raised HERE — on the paths that are about to buy / port a number
  // (lib/voice/number-provisioning.ts, lib/voice/number-port-in.ts) and on the hourly carrier tick
  // (lib/voice/carrier-registration-loop.ts) — and never from the broker's status card (readTenantNumberProvisioning).
  if (v.priceNotConfigured) {
    const { raisePriceNotConfiguredIncident } = await import("./price-not-configured")
    await raisePriceNotConfiguredIncident(svc, v.priceNotConfigured, { brokerageId })
  }
  return v
}

/**
 * The SAME verdict, READ ONLY (wave 155, lane 155R27): what the "Add a Number" card shows before the broker buys. It used to
 * be evaluateTenantNumberProvisioning itself, so opening the card paged platform staff "a purchase was refused" when no
 * purchase had been attempted — a read that wrote. The card still shows priceNotConfigured honestly; the incident is raised
 * when a purchase or a port is actually refused (evaluateTenantNumberProvisioning above).
 */
export async function readTenantNumberProvisioning(
  svc: Svc,
  brokerageId: string,
): Promise<NumberProvisioningVerdict & { tier: string; allowance: PhoneAllowance }> {
  const { tier, allowance } = await resolveTenantPhoneAllowance(svc, brokerageId)
  let activeNumbers = 0
  try {
    const { count } = await svc
      .from("tenant_phone_numbers")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true)
    activeNumbers = count ?? 0
  } catch {
    activeNumbers = 0
  }
  const verdict = evaluateNumberProvisioning({ allowance, activeNumbers, tier })
  return { ...verdict, tier, allowance }
}

/**
 * Fold a tenant's month-to-date phone usage against its plan bundle into an
 * included-vs-metered-overage meter — the line the finance P&L bills and the
 * tenant usage card shows. Voice minutes + active numbers come from the SAME
 * voice-usage rollup the phone-settings card already reads (usage_logs 'voice_call'
 * minutes + tenant_phone_numbers); SMS segments are counted from the unified inbox (messages
 * type='sms'). Fails SAFE — a read error meters zero usage rather than throwing.
 *
 * @param month YYYY-MM (defaults to the current calendar month).
 */
export async function loadTenantPhoneMeter(
  svc: Svc,
  brokerageId: string,
  month?: string,
): Promise<{ tier: string; allowance: PhoneAllowance; meter: PhoneMeter; month: string }> {
  const m = month ?? new Date().toISOString().slice(0, 7)
  const { tier, allowance } = await resolveTenantPhoneAllowance(svc, brokerageId)

  let voiceMinutes = 0
  let activeNumbers = 0
  let smsSegments = 0
  try {
    const { loadVoiceUsage } = await import("@/lib/voice/twilio-tenancy")
    const usage = await loadVoiceUsage(svc, brokerageId, m)
    voiceMinutes = usage.minutes
    activeNumbers = usage.activeNumbers
  } catch { /* fail-safe zero */ }

  try {
    const start = `${m}-01`
    const end = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 1)).toISOString().slice(0, 10)
    const { count } = await svc
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId)
      .eq("type", "sms")
      .gte("created_at", start)
      .lt("created_at", end)
    smsSegments = count ?? 0
  } catch { /* fail-safe zero */ }

  const meter = evaluatePhoneMetering({ allowance, voiceMinutes, smsSegments, activeNumbers, tier })
  // Overage UNITS whose rate is not configured are shown with NO amount (meter.priceNotConfigured names the gap). WAVE 155
  // (lane 155R27): this is a READ — its one caller is the tenant's meter view (app/actions/phone-provisioning.ts
  // getTenantPhoneMeterAction) — so it no longer pages platform staff: opening the meter raised the incident titled "a purchase
  // was refused" when nothing was bought or refused. An unpriced NUMBER rate is still raised on every refused purchase / port
  // and on the hourly carrier tick (evaluateTenantNumberProvisioning above). Nothing bills phone voice / SMS overage today, so
  // WHERE an unpriced voice / SMS rate should page staff from is an owner question (lane 155R27 notes), not a read's job.
  return { tier, allowance, meter, month: m }
}

// ═════════════════════════════════════════════════════════════════════════════
// THE TELEPHONE SPENDING CAP (wave 159 round QZ, lane QC2 — gate QZ08: "no unintended spend").
// A number beyond the plan's included count is PAID — overageNumberCents every month, on the tenant's invoice. Before this
// the tenant purchase door (lib/voice/number-provisioning.ts provisionNumber) bought it with no ceiling at all: the plan's
// maxNumbers is a runaway backstop, not a budget, and it is null on the larger tiers. Now a paid number is bought only under a
// MONTHLY TELEPHONE SPENDING CAP that the brokerage's finance seat recorded (brokerages.billing_metadata.telephone_spend_cap_cents
// — the same carry-bag as seat_spend_cap_cents; set by app/actions/phone-provisioning.ts setTelephoneSpendCapAction), and only
// when the monthly total of every paid number, this one included, fits it. No cap recorded is a refusal in words — never "no
// limit". A number inside the bundle needs no cap (it costs nothing extra). FAIL CLOSED: a count or a cap that cannot be read
// refuses the purchase (the allowance read above counts a refused read as zero, which would price a paid number as included).
// ═════════════════════════════════════════════════════════════════════════════

/** brokerages.billing_metadata key — ONE spelling, read by the purchase door, the cap setter and the presence board. */
export const TELEPHONE_SPEND_CAP_KEY = "telephone_spend_cap_cents" as const

/** The recorded monthly telephone spending cap (cents), or null when none is recorded. */
export function parseTelephoneSpendCap(billingMetadata: unknown): number | null {
  const v = billingMetadata && typeof billingMetadata === "object" ? (billingMetadata as Record<string, unknown>)[TELEPHONE_SPEND_CAP_KEY] : null
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null
}

export interface TelephoneSpendVerdict {
  /** True when the number(s) being added land beyond the plan's included count. */
  paid: boolean
  allowed: boolean
  /** True when the refusal is "no cap recorded" (the finance seat sets one), not "over the cap". */
  capRequired: boolean
  capCents: number | null
  perNumberCents: number | null
  /** Monthly cents of EVERY paid number once these are added (0 inside the bundle; null when no rate is set). */
  projectedMonthlyCents: number | null
  /** Tenant-facing sentence when refused (names no provider). */
  reason: string | null
}

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`

/** PURE. May `adding` more numbers be bought under this plan and this cap? */
export function judgeTelephoneSpend(p: { activeNumbers: number; includedNumbers: number; overageNumberCents: number | null; capCents: number | null; adding?: number }): TelephoneSpendVerdict {
  const adding = Math.max(1, Math.floor(p.adding ?? 1))
  const paidCount = Math.max(0, Math.max(0, p.activeNumbers) + adding - Math.max(0, p.includedNumbers))
  const base = { capCents: p.capCents, perNumberCents: p.overageNumberCents }
  if (paidCount === 0) return { ...base, paid: false, allowed: true, capRequired: false, projectedMonthlyCents: 0, reason: null }
  if (p.overageNumberCents === null) {
    return { ...base, paid: true, allowed: false, capRequired: false, projectedMonthlyCents: null, reason: "A number beyond the ones your plan includes has no price set yet, so none can be added — nothing was bought." }
  }
  const projected = paidCount * p.overageNumberCents
  if (p.capCents === null) {
    return { ...base, paid: true, allowed: false, capRequired: true, projectedMonthlyCents: projected, reason: `This number would be paid beyond your plan (${usd(p.overageNumberCents)} a month). Your brokerage's finance admin must set a monthly telephone spending cap first — nothing was bought.` }
  }
  if (projected > p.capCents) {
    return { ...base, paid: true, allowed: false, capRequired: false, projectedMonthlyCents: projected, reason: `Paid numbers would come to ${usd(projected)} a month, over your ${usd(p.capCents)} monthly telephone spending cap — nothing was bought. Raise the cap or release a number first.` }
  }
  return { ...base, paid: true, allowed: true, capRequired: false, projectedMonthlyCents: projected, reason: null }
}

/**
 * THE RESERVATION (wave 159 round QZ, fix lane FP3 — FP1 B12). The cap was CHECKED and not RESERVED: two purchases pressed at once
 * each counted the active numbers before either number was saved, each fit the cap alone, and both were bought — together over
 * it. Now every tenant purchase runs inside the action ledger (lib/voice/number-provisioning.ts provisionNumber) under this action
 * name, its claim carrying `detail.reserved_numbers`, and this read counts every OTHER claim still in flight as already bought —
 * the paid-egress shape (lib/vendor-governance/paid-egress.ts reservePaidEgressBudget): each door INSERTS its claim before it
 * READS the others, so of two concurrent purchases at least one sees the other; both may refuse when only one fits (the
 * conservative side), never both pass. A purchase that ends settles its claim (executed once its number row is saved — the
 * active count then holds it; skipped when nothing was bought — that is the release). A claim not touched for
 * TELEPHONE_RESERVATION_HOLD_MINUTES holds nothing (a run that died). The claims are paged to the end; a refused read refuses.
 */
export const TELEPHONE_NUMBER_PURCHASE_ACTION = "telephony.number.purchase" as const
const TELEPHONE_RESERVATION_HOLD_MINUTES = 15

/**
 * The spend verdict from live rows: the plan's bundle and rate (the same resolver the allowance uses), the ACTIVE number count,
 * the numbers other purchases have RESERVED and not yet saved (above), and the recorded cap — each read with its error checked.
 * A refused read is `ok:false` (the purchase door refuses), never a guess. `ownIdempotencyKey` is the calling purchase's own
 * claim, left out of what is held.
 */
export async function readTelephoneSpend(
  svc: Svc,
  brokerageId: string,
  adding = 1,
  opts: { ownIdempotencyKey?: string | null; now?: Date } = {},
): Promise<{ ok: true; verdict: TelephoneSpendVerdict; activeNumbers: number; includedNumbers: number; heldNumbers: number } | { ok: false; error: string }> {
  // STRICT (fix lane FP1 — review A, P2-9): this verdict is what the purchase door buys on, so a plan or allowance that cannot be
  // read refuses — it never falls back to a default bundle.
  const plan = await readTenantPhoneAllowance(svc, brokerageId)
  if (!plan.ok) return { ok: false, error: `${plan.error.charAt(0).toUpperCase()}${plan.error.slice(1)} — nothing was bought.` }
  const { allowance } = plan
  const { data: b, error: bErr } = await svc.from("brokerages").select("billing_metadata").eq("id", brokerageId).maybeSingle()
  if (bErr || !b) return { ok: false, error: `Your telephone spending cap could not be read${bErr ? ` (${bErr.message})` : ""} — nothing was bought.` }
  // The numbers OTHER purchases have reserved and not yet saved (the reservation above).
  const now = opts.now ?? new Date()
  const windowStart = new Date(now.getTime() - TELEPHONE_RESERVATION_HOLD_MINUTES * 60_000).toISOString()
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  type Claim = { idempotency_key: string | null; detail: Record<string, unknown> | null; created_at: string | null; updated_at: string | null }
  const claims = await readRosterPages<Claim>((from, to) => svc.from("agent_action_ledger")
    .select("id, idempotency_key, detail, created_at, updated_at")
    .eq("brokerage_id", brokerageId).eq("action", TELEPHONE_NUMBER_PURCHASE_ACTION).eq("status", "proposed")
    .not("detail->>reserved_numbers", "is", null)
    .or(`created_at.gte.${windowStart},updated_at.gte.${windowStart}`)
    .order("id", { ascending: true }).range(from, to))
  if (!claims.ok) return { ok: false, error: `The numbers already being bought could not be read (${claims.error}) — nothing was bought.` }
  const at = (v: unknown) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? Date.parse(v) : 0)
  let heldNumbers = 0
  for (const c of claims.rows) {
    if (opts.ownIdempotencyKey && c.idempotency_key === opts.ownIdempotencyKey) continue
    const n = Math.floor(Number(c.detail?.reserved_numbers))
    if (!(n > 0)) continue
    if (now.getTime() - Math.max(at(c.created_at), at(c.updated_at)) > TELEPHONE_RESERVATION_HOLD_MINUTES * 60_000) continue
    heldNumbers += n
  }
  // ORDER (review of 4d50bbdd2): the in-flight claims are read BEFORE the active numbers are counted. A purchase saves its number
  // row and only then settles its claim, so one that finishes between the two reads is still seen — held in the first read or
  // active in the second (at worst both: the conservative side). Counted the other way round, it fell between them and was missed.
  const { count, error: countErr } = await svc
    .from("tenant_phone_numbers")
    .select("id", { count: "exact", head: true })
    .eq("brokerage_id", brokerageId)
    .eq("is_active", true)
  if (countErr) return { ok: false, error: `Your active numbers could not be counted (${countErr.message}) — nothing was bought.` }
  const activeNumbers = count ?? 0
  const verdict = judgeTelephoneSpend({
    activeNumbers: activeNumbers + heldNumbers, includedNumbers: allowance.includedNumbers, overageNumberCents: allowance.overageNumberCents,
    capCents: parseTelephoneSpendCap((b as { billing_metadata?: unknown }).billing_metadata), adding,
  })
  return { ok: true, verdict, activeNumbers, includedNumbers: allowance.includedNumbers, heldNumbers }
}
