/**
 * lib/gifting/closing-gift-policy.ts — THE CLOSING-GIFT TENANT POLICY (wave 157, lane 157N; owner decision D30).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * OWNER RULING (D30, 2026-11-30): "Gift setting MUST be offered in onboarding and editable in tenant Settings:
 * `budgeted_provider` with selected authorized vendor, per-gift budget and overall spend cap, approval/payment authority;
 * OR `manual` which creates a named agent/TC reminder task when final walkthrough is scheduled in the closing journey.
 * Unconfigured policy prompts for setup but buys nothing."
 *
 * NOTHING NEW IS STORED ELSEWHERE. The value lives in brokerage_settings.settings under the registered tenant policy key
 * `closing_gift_policy` (lib/kernel/tenant-policy.ts TENANT_POLICY_SETTINGS_KEYS), written ONLY through
 * lib/settings/brokerage-settings-merge.ts mergeBrokerageSettings — which appends an immutable tenant_policy_versions row
 * for every change (who, why, the previous value). No migration, no new table.
 *
 * THIS FILE IS PURE except for the two loaders at the foot. It owns three decisions, each deterministic:
 *   parseClosingGiftPolicy      the stored JSON → a typed policy; absent = NOT CONFIGURED (buys nothing);
 *                               a budgeted policy missing its vendor / per-gift $ / period cap / payor is INCOMPLETE and
 *                               buys nothing either (its missing fields are named, for the setup prompt).
 *   decideClosingGiftPolicyEdit WHO may change it. The tenant PRINCIPAL (a commerce admin not pinned to an office, or the
 *                               stored-tier principal team lead) sets the principal policy; an office-pinned commerce admin
 *                               may set ONLY its own office's entry, and only when the principal delegated to offices.
 *                               Another office is refused. A producing agent, a team lead who is not the principal, a
 *                               compliance officer or a manager may RECOMMEND a gift — never choose the payor, the provider
 *                               contract or the cap.
 *   decidePolicyGiftOrder       whether ONE paid gift may be ordered: policy complete → occasion eligible → deal alive →
 *                               no prior gift on this deal → the vendor is the policy's, active, of this tenant → the
 *                               recipient has not opted out and has a verified address → amount ≤ per-gift (a step or a
 *                               model can only NARROW it) → period spend + amount ≤ the cap → approval (standing approval
 *                               within budget, or a named approver's approval of THIS exact amount). Only `allow` reaches
 *                               the provider; `needs_review` makes a review item with the proposed item and exact amount.
 */

export const CLOSING_GIFT_POLICY_KEY = "closing_gift_policy"

export type ClosingGiftMode = "budgeted_provider" | "manual" | "not_configured"
export type ClosingGiftPeriod = "month" | "quarter" | "year"
export type ClosingGiftApprovalMode = "standing_within_budget" | "review_each"
export type ClosingGiftPayor = "brokerage" | "team" | "agent"
/** Occasions a PROVIDER order may be placed for. Only the deal-tied closing gift is offered (the recipient, the deal and the
 *  walkthrough anchor it); every other occasion stays on the manual Gift Studio path. */
const CLOSING_GIFT_PROVIDER_OCCASIONS = ["closing"] as const

export interface ClosingGiftPolicyBody {
  mode: ClosingGiftMode
  /** gift_vendors.id — the tenant's authorized gift vendor (the rolodex row the principal approved). */
  providerVendorId: string | null
  /** Plain-language description of the approved payment configuration (e.g. "brokerage operating card on file with the vendor"). */
  paymentSource: string | null
  perGiftUsd: number | null
  period: ClosingGiftPeriod
  periodCapUsd: number | null
  approvalMode: ClosingGiftApprovalMode
  /** users.id of the named approver for review items; null = the tenant principal approves. */
  approverUserId: string | null
  eligibleOccasions: string[]
  payor: ClosingGiftPayor | null
  /** Days the vendor needs between order and delivery — delivery is planned around it, never assumed for closing day. */
  leadTimeDays: number
}

export interface ClosingGiftPolicy extends ClosingGiftPolicyBody {
  /** Principal-level only: whether office managers may set their own office's entry. */
  delegateToOffices: boolean
  offices: Record<string, ClosingGiftPolicyBody>
  /** Principal-level only (round 2): whether a team lead may set their OWN team's entry (a team is a mini brokerage). */
  delegateToTeams: boolean
  teams: Record<string, ClosingGiftPolicyBody>
  setBy: string | null
  setAt: string | null
}

const UNSET_CLOSING_GIFT_POLICY: ClosingGiftPolicy = Object.freeze({
  mode: "not_configured", providerVendorId: null, paymentSource: null, perGiftUsd: null, period: "month", periodCapUsd: null,
  approvalMode: "review_each", approverUserId: null, eligibleOccasions: ["closing"], payor: null, leadTimeDays: 3,
  delegateToOffices: false, offices: {}, delegateToTeams: false, teams: {}, setBy: null, setAt: null,
}) as ClosingGiftPolicy

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null
}
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)

function parseBody(raw: Record<string, unknown>): ClosingGiftPolicyBody {
  const mode: ClosingGiftMode = raw.mode === "budgeted_provider" || raw.mode === "manual" ? raw.mode : "not_configured"
  const period: ClosingGiftPeriod = raw.period === "quarter" || raw.period === "year" ? raw.period : "month"
  const occ = Array.isArray(raw.eligible_occasions) ? (raw.eligible_occasions as unknown[]).filter((o): o is string => typeof o === "string") : ["closing"]
  const lead = Number(raw.lead_time_days)
  return {
    mode,
    providerVendorId: str(raw.provider_vendor_id),
    paymentSource: str(raw.payment_source),
    perGiftUsd: num(raw.per_gift_usd),
    period,
    periodCapUsd: num(raw.period_cap_usd),
    approvalMode: raw.approval_mode === "standing_within_budget" ? "standing_within_budget" : "review_each",
    approverUserId: str(raw.approver_user_id),
    eligibleOccasions: occ.length > 0 ? occ : ["closing"],
    payor: raw.payor === "brokerage" || raw.payor === "team" || raw.payor === "agent" ? raw.payor : null,
    leadTimeDays: Number.isFinite(lead) && lead >= 0 && lead <= 60 ? Math.floor(lead) : 3,
  }
}

/** PURE: the stored JSON → the policy. Anything absent or malformed reads NOT CONFIGURED — never a guessed spend. */
export function parseClosingGiftPolicy(raw: unknown): ClosingGiftPolicy {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...UNSET_CLOSING_GIFT_POLICY, offices: {}, teams: {} }
  const r = raw as Record<string, unknown>
  const scoped = (m: unknown): Record<string, ClosingGiftPolicyBody> => {
    const out: Record<string, ClosingGiftPolicyBody> = {}
    if (m && typeof m === "object" && !Array.isArray(m)) {
      for (const [id, v] of Object.entries(m as Record<string, unknown>)) {
        if (v && typeof v === "object" && !Array.isArray(v)) out[id] = parseBody(v as Record<string, unknown>)
      }
    }
    return out
  }
  return {
    ...parseBody(r), delegateToOffices: r.delegate_to_offices === true, offices: scoped(r.offices),
    delegateToTeams: r.delegate_to_teams === true, teams: scoped(r.teams), setBy: str(r.set_by), setAt: str(r.set_at),
  }
}

/** PURE: the stored shape of one policy body (snake_case, the JSON the settings key holds). */
export function serializeClosingGiftPolicyBody(b: ClosingGiftPolicyBody): Record<string, unknown> {
  return {
    mode: b.mode, provider_vendor_id: b.providerVendorId, payment_source: b.paymentSource, per_gift_usd: b.perGiftUsd,
    period: b.period, period_cap_usd: b.periodCapUsd, approval_mode: b.approvalMode, approver_user_id: b.approverUserId,
    eligible_occasions: b.eligibleOccasions, payor: b.payor, lead_time_days: b.leadTimeDays,
  }
}

/** PURE: which delegated entry a deal runs under — its agent's TEAM (closest), else its OFFICE, else the principal's. */
export function closingGiftPolicyScope(p: ClosingGiftPolicy, officeId: string | null, teamId: string | null = null): { level: "principal" } | { level: "team"; teamId: string } | { level: "office"; officeId: string } {
  if (teamId && p.delegateToTeams && p.teams[teamId] && p.teams[teamId].mode !== "not_configured") return { level: "team", teamId }
  if (officeId && p.delegateToOffices && p.offices[officeId] && p.offices[officeId].mode !== "not_configured") return { level: "office", officeId }
  return { level: "principal" }
}

/** PURE: the policy a deal runs under (closingGiftPolicyScope). */
export function effectiveClosingGiftPolicy(p: ClosingGiftPolicy, officeId: string | null, teamId: string | null = null): ClosingGiftPolicyBody {
  const s = closingGiftPolicyScope(p, officeId, teamId)
  return s.level === "team" ? p.teams[s.teamId] : s.level === "office" ? p.offices[s.officeId] : p
}

/** PURE: what a budgeted policy is still missing before it may buy anything (empty = complete). */
export function missingForBudgetedProvider(b: ClosingGiftPolicyBody): string[] {
  if (b.mode !== "budgeted_provider") return []
  const miss: string[] = []
  if (!b.providerVendorId) miss.push("an authorized gift vendor")
  if (!b.paymentSource) miss.push("the approved payment configuration")
  if (b.perGiftUsd == null) miss.push("a dollar amount per gift")
  if (b.periodCapUsd == null) miss.push(`a ${b.period}ly spending cap`)
  if (!b.payor) miss.push("who pays (brokerage, team or agent)")
  if (b.perGiftUsd != null && b.periodCapUsd != null && b.perGiftUsd > b.periodCapUsd) miss.push("a per-gift amount no larger than the cap")
  return miss
}

/** PURE: the onboarding / settings readiness — not configured until a mode is chosen AND (for budgeted) it is complete. */
export function closingGiftPolicyReady(p: ClosingGiftPolicy): { ready: boolean; mode: ClosingGiftMode; missing: string[] } {
  if (p.mode === "not_configured") return { ready: false, mode: p.mode, missing: ["a choice: budgeted provider or manual reminder"] }
  const missing = missingForBudgetedProvider(p)
  return { ready: missing.length === 0, mode: p.mode, missing }
}

// ── WHO MAY CHANGE IT ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface GiftPolicyEditor {
  /** users.user_type is in BROKERAGE_FINANCE_ADMIN_USER_TYPES (keeps the brokerage's books — NOT team_lead, whose authority is
   *  their own team via ledTeamIds, or the account via isPrincipalTeamLead) — resolved by the caller. */
  isCommerceAdmin: boolean
  /** lib/auth/resolve-user-role.ts resolveTenantPrincipalTeamLead isPrincipal (stored team / solo tier, leads the one team). */
  isPrincipalTeamLead: boolean
  /** lib/kernel/resolve-user-office.ts — null = not pinned to an office (brokerage-wide). */
  officeId: string | null
  /** teams.id the seat LEADS (teams.team_lead_id = the session user, live teams of THIS tenant) — never a body value. */
  ledTeamIds?: string[]
}

export type GiftPolicyEditTarget = { level: "principal" } | { level: "office"; officeId: string } | { level: "team"; teamId: string }

export type GiftPolicyEditDecision = { allowed: true; as: "principal" | "office_manager" | "team_lead" } | { allowed: false; reason: string }

/** PURE: may this seat write this level of the closing-gift policy? Fails closed. */
export function decideClosingGiftPolicyEdit(editor: GiftPolicyEditor, target: GiftPolicyEditTarget, current: ClosingGiftPolicy): GiftPolicyEditDecision {
  const isPrincipal = (editor.isCommerceAdmin && !editor.officeId) || editor.isPrincipalTeamLead
  if (target.level === "principal") {
    if (isPrincipal) return { allowed: true, as: "principal" }
    if (editor.isCommerceAdmin && editor.officeId) return { allowed: false, reason: "The closing-gift payor, provider and spending cap are set by the account principal. Your seat manages one office — you can set that office's policy only if the principal delegates it." }
    return { allowed: false, reason: "You can recommend a gift on a deal, but the closing-gift payor, provider and spending cap are chosen by the account principal (the owner or broker who may commit the account to pay)." }
  }
  if (target.level === "team") {
    if (!target.teamId) return { allowed: false, reason: "No team was named." }
    if (isPrincipal) return { allowed: true, as: "principal" }
    if (!(editor.ledTeamIds ?? []).includes(target.teamId)) return { allowed: false, reason: "That is another team's closing-gift policy — only that team's lead or the account principal can change it." }
    if (!current.delegateToTeams) return { allowed: false, reason: "The account principal has not delegated the closing-gift policy to teams — ask them to change it, or to delegate it." }
    return { allowed: true, as: "team_lead" }
  }
  if (!target.officeId) return { allowed: false, reason: "No office was named." }
  if (isPrincipal) return { allowed: true, as: "principal" }
  if (!editor.isCommerceAdmin) return { allowed: false, reason: "You can recommend a gift on a deal, but an office's closing-gift policy is set by the principal or that office's manager." }
  if (editor.officeId !== target.officeId) return { allowed: false, reason: "That is another office's closing-gift policy — only that office's manager or the account principal can change it." }
  if (!current.delegateToOffices) return { allowed: false, reason: "The account principal has not delegated the closing-gift policy to offices — ask them to change it, or to delegate it." }
  return { allowed: true, as: "office_manager" }
}

// ── WHETHER ONE PAID GIFT MAY BE ORDERED ──────────────────────────────────────────────────────────────────────────────

export interface PolicyGiftOrderFacts {
  policy: ClosingGiftPolicyBody
  occasion: string
  deal: { exists: boolean; status: string | null; lost: boolean }
  /** The gift row already on this deal for this recipient (status), or null. */
  priorGiftStatus: string | null
  vendor: { id: string; isActive: boolean; brokerageMatches: boolean } | null
  recipient: { exists: boolean; optedOut: boolean; hasAddress: boolean; addressVerified: boolean }
  /** The proposal's own price (the Gift Studio pick, capped by the policy). */
  proposedAmountUsd: number
  /** What a workflow step or a model may add — it can only NARROW: a lower cap, or `autoPay: false` forcing review. */
  narrow?: { amountCapUsd?: number | null; autoPay?: boolean | null }
  periodSpentUsd: number
  /** A named approver's approval of an exact amount for THIS gift — null when none. */
  approval: { approvedBy: string; amountUsd: number; byAuthorizedApprover: boolean; /** Round 3: the end of the spending period the review item was proposed in — an approval after it is stale. */ expiresAt?: string | null } | null
  /** The decision time (ISO) the expiry is judged against — the caller's clock, read once per decision. */
  nowIso?: string
}

export type PolicyGiftOrderDecision =
  | { verdict: "allow"; amountUsd: number; approvalBasis: "standing_within_budget" | "explicit_approval" }
  | { verdict: "needs_review"; amountUsd: number; reason: string }
  | { verdict: "hold"; reason: string; code: string }
  | { verdict: "refuse"; reason: string; code: string }

/** States of an existing gift row that mean "this deal's gift is already in motion or done" — no second order. */
const GIFT_IN_MOTION_STATUSES = new Set(["ordering", "outcome_unknown", "ordered", "confirmed", "shipped", "delivered", "pending", "sent"])

/** PURE: the deterministic allow / needs_review / hold / refuse for one paid gift. */
export function decidePolicyGiftOrder(f: PolicyGiftOrderFacts): PolicyGiftOrderDecision {
  const p = f.policy
  if (p.mode !== "budgeted_provider") return { verdict: "refuse", code: "policy_not_budgeted", reason: p.mode === "manual" ? "This account's closing-gift policy is a manual reminder — nothing is ordered automatically." : "The closing-gift policy has not been set up — nothing is ordered until the account principal chooses one in Settings." }
  const missing = missingForBudgetedProvider(p)
  if (missing.length > 0) return { verdict: "refuse", code: "policy_incomplete", reason: `The budgeted closing-gift policy is missing ${missing.join(", ")} — nothing is ordered until it is completed in Settings.` }
  if (!(CLOSING_GIFT_PROVIDER_OCCASIONS as readonly string[]).includes(f.occasion) || !p.eligibleOccasions.includes(f.occasion)) return { verdict: "refuse", code: "occasion_not_eligible", reason: `A ${f.occasion.replace(/_/g, " ")} gift is not an occasion this policy orders from the provider.` }
  if (!f.deal.exists) return { verdict: "refuse", code: "no_deal", reason: "There is no deal in this account to anchor the closing gift to." }
  if (f.deal.lost) return { verdict: "refuse", code: "deal_cancelled", reason: "This deal is cancelled — no closing gift is ordered." }
  if (f.priorGiftStatus && GIFT_IN_MOTION_STATUSES.has(f.priorGiftStatus)) return { verdict: "refuse", code: "already_gifted", reason: `A closing gift for this client on this deal is already ${f.priorGiftStatus.replace(/_/g, " ")} — no second order.` }
  if (!f.vendor || f.vendor.id !== p.providerVendorId || !f.vendor.brokerageMatches) return { verdict: "refuse", code: "vendor_not_authorized", reason: "The gift vendor is not the one this account authorized — nothing is ordered." }
  if (!f.vendor.isActive) return { verdict: "refuse", code: "vendor_inactive", reason: "The authorized gift vendor is marked inactive — reactivate it or choose another in Settings." }
  if (!f.recipient.exists) return { verdict: "hold", code: "no_recipient", reason: "No client is recorded on this deal to receive a gift." }
  if (f.recipient.optedOut) return { verdict: "refuse", code: "recipient_opted_out", reason: "The client has opted out of mailed items — no gift is sent." }
  if (!f.recipient.hasAddress) return { verdict: "hold", code: "address_missing", reason: "The client has no mailing address on file — collect it before a gift can be ordered." }
  if (!f.recipient.addressVerified) return { verdict: "hold", code: "address_unverified", reason: "The client's mailing address has not been verified — verify it before a paid gift is shipped to it." }
  const caps = [p.perGiftUsd as number, f.proposedAmountUsd]
  if (f.narrow?.amountCapUsd != null && Number.isFinite(f.narrow.amountCapUsd) && f.narrow.amountCapUsd >= 0) caps.push(f.narrow.amountCapUsd)
  const amountUsd = Math.round(Math.min(...caps) * 100) / 100
  if (!(amountUsd > 0)) return { verdict: "refuse", code: "no_amount", reason: "No positive gift amount fits inside the policy." }
  if (f.periodSpentUsd + amountUsd > (p.periodCapUsd as number)) return { verdict: "refuse", code: "period_cap_exceeded", reason: `This ${p.period}'s closing-gift spend ($${f.periodSpentUsd.toFixed(2)} of $${(p.periodCapUsd as number).toFixed(2)}) leaves no room for a $${amountUsd.toFixed(2)} gift.` }
  if (f.approval) {
    if (!f.approval.byAuthorizedApprover) return { verdict: "refuse", code: "approver_not_authorized", reason: "The approval did not come from this account's named gift approver or principal." }
    if (f.approval.expiresAt && f.nowIso && f.nowIso >= f.approval.expiresAt) return { verdict: "needs_review", amountUsd, reason: `That approval expired at the end of the ${p.period} it was proposed in (${f.approval.expiresAt.slice(0, 10)}) — the gift is proposed again at today's amount and needs a fresh approval.` }
    if (Math.round(f.approval.amountUsd * 100) !== Math.round(amountUsd * 100)) return { verdict: "needs_review", amountUsd, reason: `The approved amount ($${f.approval.amountUsd.toFixed(2)}) is not this gift's amount ($${amountUsd.toFixed(2)}) — it needs a fresh approval.` }
    return { verdict: "allow", amountUsd, approvalBasis: "explicit_approval" }
  }
  if (p.approvalMode === "standing_within_budget" && f.narrow?.autoPay !== false) return { verdict: "allow", amountUsd, approvalBasis: "standing_within_budget" }
  return { verdict: "needs_review", amountUsd, reason: p.approvalMode === "review_each" ? "This account reviews each closing gift before it is ordered." : "This step asked for a review before paying." }
}

// ── A PURCHASE A PERSON MADE OUTSIDE THE PLATFORM (round 2) ──────────────────────────────────────────────────────────

export type AttestedPurchaseDecision =
  | { verdict: "book"; basis: "within_caps" | "approver_approved" }
  | { verdict: "needs_approval"; reason: string }
  | { verdict: "refuse"; reason: string; code: string }

/**
 * PURE: a person attests they bought the closing gift themselves (the provider is not connected). It is counted against the
 * SAME per-gift and period caps as a provider order. Within both → booked. Over either → the policy's approver (or the
 * principal) must approve that exact amount — never a silent overage.
 */
export function decideAttestedGiftPurchase(f: {
  policy: ClosingGiftPolicyBody; amountUsd: number; periodSpentUsd: number; dealLost: boolean
  approval: { byAuthorizedApprover: boolean; amountUsd: number } | null
}): AttestedPurchaseDecision {
  const p = f.policy
  if (p.mode !== "budgeted_provider") return { verdict: "refuse", code: "policy_not_budgeted", reason: "This account's closing gifts are not paid under a budgeted policy — there is no account expense to record." }
  const missing = missingForBudgetedProvider(p)
  if (missing.length > 0) return { verdict: "refuse", code: "policy_incomplete", reason: `The budgeted closing-gift policy is missing ${missing.join(", ")}.` }
  if (f.dealLost) return { verdict: "refuse", code: "deal_cancelled", reason: "This deal is cancelled — no closing-gift purchase is recorded against it." }
  if (!(Number.isFinite(f.amountUsd) && f.amountUsd > 0)) return { verdict: "refuse", code: "no_amount", reason: "Enter the amount you actually paid." }
  const over = f.amountUsd > (p.perGiftUsd as number) || f.periodSpentUsd + f.amountUsd > (p.periodCapUsd as number)
  if (!over) return { verdict: "book", basis: "within_caps" }
  if (f.approval) {
    if (!f.approval.byAuthorizedApprover) return { verdict: "refuse", code: "approver_not_authorized", reason: "Only this account's gift approver or principal can approve a purchase over the caps." }
    if (Math.round(f.approval.amountUsd * 100) !== Math.round(f.amountUsd * 100)) return { verdict: "needs_approval", reason: "The approval is for a different amount." }
    return { verdict: "book", basis: "approver_approved" }
  }
  return { verdict: "needs_approval", reason: f.amountUsd > (p.perGiftUsd as number)
    ? `$${f.amountUsd.toFixed(2)} is over the $${(p.perGiftUsd as number).toFixed(2)} per-gift amount — the account's gift approver must approve it before it is booked.`
    : `$${f.amountUsd.toFixed(2)} would take this ${p.period}'s closing-gift spend past the $${(p.periodCapUsd as number).toFixed(2)} cap — the account's gift approver must approve it before it is booked.` }
}

/** PURE (round 3): the END of the spending period containing `at` — the natural expiry of an approval proposed then. */
export function closingGiftPeriodEnd(period: ClosingGiftPeriod, at: Date): string {
  const y = at.getUTCFullYear(), m = at.getUTCMonth()
  const end = period === "year" ? new Date(Date.UTC(y + 1, 0, 1)) : period === "quarter" ? new Date(Date.UTC(y, m - (m % 3) + 3, 1)) : new Date(Date.UTC(y, m + 1, 1))
  return end.toISOString()
}

/** PURE: the start of the current spending period (UTC) for a cap. */
export function closingGiftPeriodStart(period: ClosingGiftPeriod, now: Date): string {
  const y = now.getUTCFullYear(), m = now.getUTCMonth()
  const start = period === "year" ? new Date(Date.UTC(y, 0, 1)) : period === "quarter" ? new Date(Date.UTC(y, m - (m % 3), 1)) : new Date(Date.UTC(y, m, 1))
  return start.toISOString()
}

// ── LOADERS (the only I/O here) ───────────────────────────────────────────────────────────────────────────────────────

/** Read the tenant's closing-gift policy. A REFUSED read is returned as such — the callers buy nothing on it (fail closed). */
export async function loadClosingGiftPolicy(svc: any, brokerageId: string): Promise<{ ok: true; policy: ClosingGiftPolicy } | { ok: false; error: string }> {
  if (!brokerageId) return { ok: false, error: "No account to read the closing-gift policy for." }
  const { data, error } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: `The closing-gift policy could not be read (${error.message}).` }
  const settings = ((data as { settings?: Record<string, unknown> | null } | null)?.settings ?? {}) as Record<string, unknown>
  return { ok: true, policy: parseClosingGiftPolicy(settings[CLOSING_GIFT_POLICY_KEY]) }
}
