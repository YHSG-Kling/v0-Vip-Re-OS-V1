// ─── COMMISSION-LEAK POLICY (Finance Manager reaper) ─────────────────────────
// Pure policy (its one import is the canonical status columns) for the money-leak failure: a deal that CLOSED but has
// no commission recorded. The commission engine (lib/commission) is triggered on
// close, but stage-progression deliberately does NOT block the close if the calc
// fails (so the deal can close even when commission persistence errored) — leaving
// a closed transaction with no row in the canonical `commissions` table. That's
// real revenue the brokerage may never reconcile. This policy decides when a
// commission-less closed deal is past the reconciliation grace and must escalate.
//
// Pure → unit-testable (scripts/commission-leak-reaper-simulator.ts).
//
// Also the ONE reading of "the commission recorded on this deal" for revenue reports
// (recordedCommission + closedWithoutCommissionNote below), so a report and the leak
// reaper agree on what an unrecorded commission is. Proof: scripts/wave159-c-guard.ts.
//
// And the ONE ladder for an IMPACT figure shown to an agent (wave 159, lane 159C follow-up 3):
// the deal's recorded commission → its entered estimate → an entered percentage × price → the
// agent's OWN recorded history (median, OWN_HISTORY_MIN_DEALS or more) → otherwise NO figure, in
// words (IMPACT_NOT_ESTIMATED). The revenue forecast (lib/financials/revenue-projection.ts
// estimateGci) reads the first three rungs from here; the income engine's ranked actions and the
// agent action queue read all of it. The reads here are loadOwnCommissionHistory and loadOwnCommissionTotals (the agent's
// own money tiles, foldOwnCommission below), which take the caller's client and are pinned to the seat's agent AND tenant.

import { PIPELINE_COLUMN_STATUSES, TRANSACTION_STATUSES_IN_ESCROW } from "@/lib/transactions/transaction-status"

// The commission calc runs synchronously on close; a couple of days of slack
// covers manual reconciliation before we flag a genuine miss.
export const COMMISSION_LEAK_GRACE_DAYS = 2

export type CommissionLeakAction = "keep" | "escalate"

export interface CommissionLeakInput {
  /** transactions.status — only a CLOSED deal can leak commission. */
  status: string | null | undefined
  /** transactions.close_date. */
  closeDate: string | null | undefined
  /** Whether a canonical `commissions` row exists for this transaction. */
  hasCommissionRow: boolean
  /** Caller passes "now" so the policy stays deterministic/testable. */
  now: Date
}

/**
 * THE COMMISSION RECORDED ON THIS DEAL, for every report that adds revenue up (owner ruling: no
 * figure nobody entered). `transactions.commission_amount` is numeric DEFAULT 0, so 0 is "nothing
 * was recorded", not "a $0 commission". Returns the recorded amount when it is a positive finite
 * number, else null. It NEVER derives a figure from the price: a closed deal with nothing recorded
 * contributes 0 to revenue and is COUNTED by the caller, which shows that count in words
 * (closedWithoutCommissionNote) so the total is never silently low.
 * TOMBSTONE: five report folds priced the missing commission as purchase_price × 0.03 —
 * app/actions/source-analytics.ts (getSourcePerformance, and getSourceDrilldown's timeline and agent
 * rows) and lib/kernel/reporting.ts (generateSourcePerformanceReport,
 * generateTransactionPipelineReport). All five now read this.
 */
export function recordedCommission(amount: unknown): number | null {
  const n = typeof amount === "string" && amount.trim() !== "" ? Number(amount) : amount
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null
}

/**
 * The words a report shows beside a money figure when deals in it have no commission recorded.
 * "closed" (default) sits beside a revenue total; "open" beside a forecast of deals not yet closed.
 * Null when there are none (nothing to say). One wording for every surface.
 */
export function closedWithoutCommissionNote(count: unknown, deals: "closed" | "open" = "closed"): string | null {
  const n = typeof count === "number" && Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
  if (n === 0) return null
  const total = deals === "open" ? "forecast" : "revenue"
  return n === 1
    ? `1 ${deals} deal has no commission recorded, so it is not counted in this ${total}.`
    : `${n} ${deals} deals have no commission recorded, so they are not counted in this ${total}.`
}

// ─── THE IMPACT LADDER (agent-facing money: their own deals and history only) ─────────────────────────────────────

/**
 * The fewest of the agent's OWN closed deals with a recorded commission before their median stands in for an action
 * that has no figure of its own. Three is the smallest set whose middle value is neither a single deal nor the average
 * of two; below it the honest answer is "not estimated". The surface says the count ("based on your N closed deals").
 */
export const OWN_HISTORY_MIN_DEALS = 3
/** How many of the agent's most recent closed deals the history reads. */
const OWN_HISTORY_WINDOW = 50

export interface CommissionFigure {
  /** Dollars. */
  amount: number
  /** Where it came from: the deal's recorded commission, its entered estimate, its entered rate × price, or the agent's own history. */
  basis: "recorded" | "entered_estimate" | "entered_rate" | "own_history"
  /** own_history only: how many closed deals the median came from. */
  deals?: number
}

/** What the deal (or listing) itself carries. Every field is optional; nothing is ever assumed in its place. */
export interface DealCommissionFacts {
  commission_amount?: unknown
  estimated_commission?: unknown
  /** An ENTERED percentage (3 means 3 %): transactions.commission_percentage, or the listing's commission_rate. */
  commission_percent?: unknown
  /** The price that percentage applies to: purchase_price, or a listing's list_price. */
  price?: unknown
}

/** Rungs 1–3: the deal's own records. Null when it has none — never a rate nobody entered. */
export function dealCommissionFigure(d: DealCommissionFacts | null | undefined): CommissionFigure | null {
  if (!d) return null
  const recorded = recordedCommission(d.commission_amount)
  if (recorded != null) return { amount: recorded, basis: "recorded" }
  const estimate = recordedCommission(d.estimated_commission)
  if (estimate != null) return { amount: estimate, basis: "entered_estimate" }
  const pct = recordedCommission(d.commission_percent)
  const price = recordedCommission(d.price)
  if (pct != null && pct <= 100 && price != null) return { amount: price * (pct / 100), basis: "entered_rate" }
  return null
}

/** Rung 4: the MEDIAN of the agent's own recorded commissions, only with OWN_HISTORY_MIN_DEALS or more (read through
 *  loadOwnCommissionHistory, the one door to it). */
function ownHistoryFigure(recordedAmounts: readonly unknown[]): CommissionFigure | null {
  const xs = recordedAmounts.map(recordedCommission).filter((n): n is number => n != null).sort((a, b) => a - b)
  if (xs.length < OWN_HISTORY_MIN_DEALS) return null
  const mid = Math.floor(xs.length / 2)
  return { amount: xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2, basis: "own_history", deals: xs.length }
}

/** The whole ladder: the deal's own records, else the agent's own history, else null (say IMPACT_NOT_ESTIMATED). */
export function impactFigure(deal: DealCommissionFacts | null | undefined, history: CommissionFigure | null | undefined): CommissionFigure | null {
  return dealCommissionFigure(deal) ?? (history?.basis === "own_history" && (history.deals ?? 0) >= OWN_HISTORY_MIN_DEALS ? history : null)
}

/**
 * The agent's OWN commission history: their closed deals (the canonical closed column) in THIS tenant with a recorded
 * commission. Both the agent and the tenant come from the caller's session; either missing → null (fail closed, no
 * history). Rows are re-checked after the read so a looser client can never let another agent's or tenant's deal in.
 */
export async function loadOwnCommissionHistory(
  // The structural slice of a supabase client the read needs (no import, so client bundles stay light).
  db: { from(table: string): any },
  seat: { agentId: string | null | undefined; brokerageId: string | null | undefined },
): Promise<CommissionFigure | null> {
  const { agentId, brokerageId } = seat
  if (!agentId || !brokerageId) return null
  const closed = [...PIPELINE_COLUMN_STATUSES.closed] as string[]
  const { data, error } = await db
    .from("transactions")
    .select("commission_amount, status, agent_id, brokerage_id, close_date")
    .eq("agent_id", agentId)
    .eq("brokerage_id", brokerageId)
    .in("status", closed)
    .order("close_date", { ascending: false })
    .limit(OWN_HISTORY_WINDOW)
  if (error || !Array.isArray(data)) return null
  const mine = (data as Array<{ commission_amount: unknown; status: string | null; agent_id: string | null; brokerage_id: string | null }>)
    .filter((r) => r.agent_id === agentId && r.brokerage_id === brokerageId && closed.includes(String(r.status)))
  return ownHistoryFigure(mine.map((r) => r.commission_amount))
}

/** The words for "there is no figure": every surface says this, never $0 and never a made-up number. */
export const IMPACT_NOT_ESTIMATED = "Impact not estimated — no commission recorded"

const usdWords = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`

/** Where a figure came from, in plain English. */
export function impactBasisWords(f: CommissionFigure): string {
  switch (f.basis) {
    case "recorded": return "the commission recorded on this deal"
    case "entered_estimate": return "the commission estimate entered on this deal"
    case "entered_rate": return "the commission rate entered × the price"
    case "own_history": return `based on your ${f.deals ?? OWN_HISTORY_MIN_DEALS} closed deals`
  }
}

/**
 * The ONE sentence a stored action carries about its money (appended to its description, since the row has no
 * column for the basis). storedImpact reads exactly this sentence back.
 */
export function impactSentence(f: CommissionFigure | null | undefined): string {
  return f ? `Impact about ${usdWords(f.amount)} — ${impactBasisWords(f)}.` : `${IMPACT_NOT_ESTIMATED}.`
}

const IMPACT_SENTENCE_RE = /\s*(?:Impact about (\$[\d,]+) — ([^.]+)\.|Impact not estimated — no commission recorded\.)\s*$/

/**
 * Read a stored action's money back: { dollars, words, description } where `description` is the text without the
 * impact sentence. A positive figure counts only when its basis sentence is there — a figure stored WITHOUT one (a
 * row written before this rule, priced from an assumed rate) is shown as not estimated, never as money (fail closed).
 * 0 is the column DEFAULT and means "not estimated", the same reading as transactions.commission_amount.
 */
export function storedImpact(cents: unknown, description: string | null | undefined): {
  /** Whole dollars, or null = not estimated. */
  dollars: number | null
  /** What to print: "about $6,000 — based on your 3 closed deals", or IMPACT_NOT_ESTIMATED. */
  words: string
  /** The basis phrase alone ("based on your 3 closed deals"), or IMPACT_NOT_ESTIMATED when there is no figure. */
  note: string
  /** The description without the impact sentence (so a surface printing `words` does not say it twice). */
  description: string | null
} {
  const text = typeof description === "string" ? description : ""
  const m = IMPACT_SENTENCE_RE.exec(text)
  const rest = m ? text.slice(0, m.index).trimEnd() : text
  const c = typeof cents === "string" && cents.trim() !== "" ? Number(cents) : cents
  const positive = typeof c === "number" && Number.isFinite(c) && c > 0
  if (positive && m && m[1]) {
    const dollars = Math.round((c as number) / 100)
    return { dollars, words: `about ${usdWords(dollars)} — ${m[2]}`, note: m[2], description: rest || null }
  }
  return { dollars: null, words: IMPACT_NOT_ESTIMATED, note: IMPACT_NOT_ESTIMATED, description: rest || null }
}

// ─── THE AGENT'S OWN MONEY TILES (wave 159, lane FB) ─────────────────────────────────────────────────────────────────────
// The agent home showed "YTD Gross $0 · Pending Commission $0" (getAgentStats hard-coded both: "Would need commissions
// table") while Coaching said "$22,572 GCI year-to-date" for the same agent. Both now fold the agent's own deals HERE:
// "year-to-date gross" is the RECORDED commission (recordedCommission) on the agent's deals in the canonical CLOSED column
// this year, and "pending commission" is the ladder's own-deal rungs (dealCommissionFigure) over the agent's deals IN
// ESCROW. The agent home's tiles (app/actions/agents.ts getAgentStats) and the coaching brief's production line
// (lib/intelligence/agent-scorecard.ts) both read it. A figure nobody recorded is null plus a sentence, never $0.
// (Kept below impactFigure and loadOwnCommissionHistory: lib/lifetime-customer-npv/scorer.ts cites both at file:line.)

/** One of the agent's own deals, as the money fold reads it (transactions columns; every field optional). */
interface OwnDealMoneyRow {
  id?: string | null
  status?: string | null
  close_date?: string | null
  estimated_close_date?: string | null
  property_address?: string | null
  commission_amount?: unknown
  estimated_commission?: unknown
  commission_percentage?: unknown
  purchase_price?: unknown
}

export interface OwnCommissionTotals {
  /** Σ the RECORDED commission on deals closed since `since`. Null = such deals exist and none has a commission recorded. */
  ytdGross: number | null
  /** Deals in the canonical closed column since `since` (recorded or not). */
  ytdClosings: number
  /** Of those, how many have no commission recorded (not counted in ytdGross, and said so in ytdNote). */
  ytdUnrecorded: number
  /** What to show beside the figure, or null when there is nothing to add. */
  ytdNote: string | null
  /** Σ the ladder's own-deal rungs over deals in escrow. Null = deals in escrow and none carries a figure. */
  pending: number | null
  /** The deals in escrow (soonest expected close first), each with its figure or null. */
  pendingDeals: Array<{ id: string | null; address: string | null; closeDate: string | null; figure: CommissionFigure | null }>
  pendingUnestimated: number
  pendingNote: string | null
}

const CLOSED_COLUMN = new Set<string>(PIPELINE_COLUMN_STATUSES.closed as readonly string[])
const IN_ESCROW = new Set<string>(TRANSACTION_STATUSES_IN_ESCROW as readonly string[])

/**
 * PURE — the agent's own money tiles from their own deals. `since` is a YYYY-MM-DD (the first day of the year for
 * "year to date"). Never derives a closed deal's commission from its price; never shows $0 for a figure nobody entered.
 * @proofSeam scripts/wave159-fb-guard.ts drives it with closed, unrecorded and in-escrow deals.
 */
export function foldOwnCommission(rows: readonly OwnDealMoneyRow[] | null | undefined, since: string): OwnCommissionTotals {
  const all = Array.isArray(rows) ? rows : []
  const closed = all.filter((r) => CLOSED_COLUMN.has(String(r.status ?? "").toLowerCase()) && !!r.close_date && String(r.close_date).slice(0, 10) >= since)
  let ytdSum = 0
  let ytdUnrecorded = 0
  for (const r of closed) {
    const recorded = recordedCommission(r.commission_amount)
    if (recorded == null) ytdUnrecorded++
    else ytdSum += recorded
  }
  const ytdRecorded = closed.length - ytdUnrecorded
  const ytdGross = closed.length === 0 ? 0 : ytdRecorded === 0 ? null : ytdSum
  const ytdNote = closed.length === 0 ? "No deals closed yet this year." : closedWithoutCommissionNote(ytdUnrecorded, "closed")

  const escrow = all
    .filter((r) => IN_ESCROW.has(String(r.status ?? "").toLowerCase()))
    .map((r) => ({
      id: r.id ?? null,
      address: r.property_address ?? null,
      closeDate: r.estimated_close_date ?? null,
      figure: dealCommissionFigure({ commission_amount: r.commission_amount, estimated_commission: r.estimated_commission, commission_percent: r.commission_percentage, price: r.purchase_price }),
    }))
    .sort((a, b) => (a.closeDate ?? "9999").localeCompare(b.closeDate ?? "9999"))
  const pendingUnestimated = escrow.filter((d) => d.figure == null).length
  const pendingSum = escrow.reduce((s, d) => s + (d.figure?.amount ?? 0), 0)
  const pending = escrow.length === 0 ? 0 : pendingUnestimated === escrow.length ? null : pendingSum
  const pendingNote = escrow.length === 0 ? "No deals in escrow right now." : closedWithoutCommissionNote(pendingUnestimated, "open")
  return { ytdGross, ytdClosings: closed.length, ytdUnrecorded, ytdNote, pending, pendingDeals: escrow, pendingUnestimated, pendingNote }
}

/** The first day of `now`'s calendar year (UTC), as foldOwnCommission's `since`. */
function yearStartOf(now: Date = new Date()): string {
  return `${now.getUTCFullYear()}-01-01`
}

/**
 * The agent's OWN money tiles, read: their closed and in-escrow deals in THIS tenant. Both the agent and the tenant come from
 * the caller's session; either missing → refused. A refused read is `{ ok: false }` — the caller shows "could not be read",
 * never a confident zero (CLAUDE.md §3). Rows are re-checked after the read so a looser client cannot let another agent in.
 */
export async function loadOwnCommissionTotals(
  db: { from(table: string): any },
  seat: { agentId: string | null | undefined; brokerageId: string | null | undefined },
  now: Date = new Date(),
): Promise<{ ok: true; totals: OwnCommissionTotals } | { ok: false; error: string }> {
  const { agentId, brokerageId } = seat
  if (!agentId || !brokerageId) return { ok: false, error: "No agent on this session." }
  // EVERY DEAL THE TILES COUNT, PAGED (wave 159 round QZ, fix lane FP1 — independent review B). One unordered read of every
  // closed and in-escrow deal the agent ever had, capped at 1,000: an agent with a long history saw this year's closings and
  // their open escrows silently dropped — a confident $0. Now two reads, each narrowed to what the tiles fold (closings since
  // the first of the year; deals in escrow now), ordered and paged to the end (readRosterPages); a refused page refuses.
  type DealRow = OwnDealMoneyRow & { agent_id?: string | null; brokerage_id?: string | null }
  const since = yearStartOf(now)
  const deals = () => db
    .from("transactions")
    .select("id, status, close_date, estimated_close_date, property_address, commission_amount, estimated_commission, commission_percentage, purchase_price, agent_id, brokerage_id")
    .eq("agent_id", agentId)
    .eq("brokerage_id", brokerageId)
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  const [closed, escrow] = await Promise.all([
    readRosterPages<DealRow>((from, to) => deals().in("status", [...CLOSED_COLUMN]).gte("close_date", since).order("id", { ascending: true }).range(from, to)),
    readRosterPages<DealRow>((from, to) => deals().in("status", [...IN_ESCROW]).order("id", { ascending: true }).range(from, to)),
  ])
  if (!closed.ok) return { ok: false, error: `Your deals could not be read: ${closed.error}` }
  if (!escrow.ok) return { ok: false, error: `Your deals could not be read: ${escrow.error}` }
  const mine = [...closed.rows, ...escrow.rows].filter((r) => r.agent_id === agentId && r.brokerage_id === brokerageId)
  return { ok: true, totals: foldOwnCommission(mine, since) }
}

export function classifyCommissionLeak(input: CommissionLeakInput): CommissionLeakAction {
  const status = (input.status ?? "").toLowerCase().trim()
  if (status !== "closed") return "keep" // only closed deals owe a commission record
  if (input.hasCommissionRow) return "keep" // commission was recorded — no leak
  if (!input.closeDate) return "keep" // closed but no date → can't age it; don't guess

  const closed = Date.parse(input.closeDate)
  if (Number.isNaN(closed)) return "keep"

  const graceMs = COMMISSION_LEAK_GRACE_DAYS * 24 * 60 * 60 * 1000
  return input.now.getTime() - closed > graceMs ? "escalate" : "keep"
}

// ─── A CLOSED DEAL WITHOUT AN ACCOUNTED-FOR COMMISSION IS AN EXCEPTION (wave 159, lane Y3) ──────────────────────────────────
// Owner addendum 2026-12-09 §2A: "If the closed deal has no commission record or a zero/blank unexplained amount, set
// COMMISSION_EXCEPTION / CLOSED — PAYOUT REVIEW … Never fabricate a payout or fill from a presumed percentage … freeze suspicious
// payouts pending required authority … A closed deal should never have no commission."
//
// classifyCommissionLeak above asked ONE question (does any agent_commissions row exist?). judgeClosedDealCommission asks the
// whole reconciliation — the executed agreement (the rate the engine priced on), the contract (the deal's own recorded rate),
// the CDA / closing statement, approved concessions, the commission ledger, referral / fee obligations, receipts and status —
// and returns ONE verdict. It is PURE: the facts are read by lib/finance/commission-leak-reaper.ts loadClosedDealCommissionFacts
// (tenant-pinned, every error read) and the verdict decides; it never derives a figure and never writes one.
//
// NO NEW STATE VOCABULARY. transactions.status keeps its CHECKed value 'closed' (no CHECK value is added): the exception state
// is the action ledger's `finance.commission_exception.raise` row (append-only, service-role writes only — m687), the durable
// resolution task (transaction_tasks.category 'commission_exception'), and the reaper net's existing notification type
// 'commission_unrecorded'. COMMISSION_EXCEPTION is the state's name in the ledger detail; CLOSED — PAYOUT REVIEW is what a person
// reads.

const COMMISSION_EXCEPTION_STATE = "COMMISSION_EXCEPTION" as const
export const COMMISSION_EXCEPTION_LABEL = "CLOSED — PAYOUT REVIEW"
/** The resolution task's deadline, in days from the moment the exception is raised. */
export const COMMISSION_EXCEPTION_RESOLUTION_DAYS = 2
/** A closed deal with no recorded receipt of the commission this many days after closing is a late title / attorney receipt. */
const COMMISSION_RECEIPT_OVERDUE_DAYS = 10
/** Two recorded gross figures within a dollar of each other agree (rounding across documents, never a material difference). */
const COMMISSION_AGREEMENT_TOLERANCE_DOLLARS = 1

type CommissionExceptionKind =
  | "facts_unreadable"
  | "commission_missing"
  | "commission_zero_unexplained"
  | "rate_presumed"
  | "amount_conflict"
  | "duplicate_payable"
  | "referral_unrecorded"
  | "obligation_changed"
  | "receipt_overdue"
  | "settlement_unmatched"
  | "settlement_amount_conflict"

/** Which findings FREEZE every payout on the deal until they are resolved. A late receipt does not: the payout release gate
 *  already refuses to pay out funds the brokerage has not received (lib/kernel/financial.ts payoutFundsGate). */
const COMMISSION_EXCEPTION_FREEZES: Readonly<Record<CommissionExceptionKind, boolean>> = Object.freeze({
  facts_unreadable: true,
  commission_missing: true,
  commission_zero_unexplained: true,
  rate_presumed: true,
  amount_conflict: true,
  duplicate_payable: true,
  referral_unrecorded: true,
  obligation_changed: true,
  receipt_overdue: false,
  settlement_unmatched: true,
  settlement_amount_conflict: true,
})

/** One earnings record (agent_commissions) on the deal, as the reconciler reads it. */
interface ClosedDealPayableFact {
  id: string
  agentId: string | null
  side: string | null
  status: string | null
  gross: unknown
  /** The payee's own recorded figures (agent_commissions.agent_commission, .net_to_agent). A record whose gross is blank but
   *  which records the payee a positive share still carries a commission — it is not a zero one. Never used to DERIVE a gross. */
  payeeAmounts?: unknown[]
  approvedAt?: string | null
  paidAt?: string | null
  depositReceivedAt?: string | null
  paymentInitiatedAt?: string | null
  paymentReceivedAt?: string | null
  reconciledAt?: string | null
}

export interface ClosedDealCommissionFacts {
  now: Date
  /** Plain-English names of the facts that could NOT be read. Any one of them fails the verdict CLOSED. */
  unreadable: string[]
  deal: {
    status: string | null
    stage: string | null
    closeDate: string | null
    /** transactions.commission_percentage — the CONTRACT's recorded rate on the deal. */
    dealRate: unknown
    /** transactions.commission_final_source — the broker-signed CDA or the uploaded final CD locked the amount. */
    finalSource: string | null
  } | null
  payables: ClosedDealPayableFact[]
  /** Where the latest calculation's GROSS RATE came from (commission_calculations.engine_inputs.applied.resolved_from). */
  rateResolvedFrom: string | null
  cda: { agentId: string | null; status: string | null; gross: unknown; brokerApprovedAt: string | null; changesRequestedAt: string | null } | null
  /** Referral obligations linked to the deal (referrals.transaction_id) that carry a fee. */
  referralObligations: Array<{ id: string; feePct: unknown; amount: unknown }>
  /** Live (not voided) referral lines on the deal's waterfall (commission_distributions.distribution_type 'referral'). */
  referralLinesLive: number
  /** Concessions / adjustments a person APPROVED, with the moment they were decided. */
  approvedAdjustments: Array<{ id: string; decidedAt: string | null }>
  /** The zero-fee attestation, already VERIFIED by the reader (attestor seat, not an agent on the deal, evidence still valid). */
  zeroFee: { valid: boolean; attestationId: string | null; problems: string[] } | null
  /** The attestation could not be READ. An attestation can only EXCUSE a finding, so an unread one is treated as absent (never
   *  as an excuse) and is reported as unreadable only where it could have excused a finding that fired. */
  zeroFeeUnreadable?: boolean
  /** WAVE 159 Dec 23 (lane MN — Z20 / RA12): the deal's ATTESTED SETTLEMENT PAYMENTS (commission_settlement_payments, written only
   *  by lib/commission/settlement-ledger.ts), as the reader netted them against the deal's settlement graph. Integer CENTS. null /
   *  absent = the ledger is not in this database (m1120) — a REFUSED read is never this: it is named in `unreadable`. */
  settlement?: {
    /** Each payment line (edge key) the payments name: net cents recorded on it (a reversal is its own negative row, so a fully
     *  reversed payment nets to 0), and what the deal's CURRENT settlement graph says that line owes — null when no line of the
     *  graph owes it (a payment that matches no record). */
    edges: Array<{ key: string; netCents: number; owedCents: number | null }>
    /** Net cents the BROKERAGE recorded paying out on this deal (brokerage → payee / team legs). */
    brokeragePaidOutCents: number
  } | null
}

/** PURE — the settlement payment lines that carry money (net of reversals). */
function settlementLinesWithMoney(f: ClosedDealCommissionFacts): Array<{ key: string; netCents: number; owedCents: number | null }> {
  return (f.settlement?.edges ?? []).filter((e) => Number.isFinite(e.netCents) && e.netCents !== 0)
}

/** The findings a standing zero-commission attestation excuses — and so the only ones an unread attestation can matter to. */
const EXCUSED_BY_ZERO_FEE_ATTESTATION: ReadonlySet<CommissionExceptionKind> = new Set<CommissionExceptionKind>(["commission_missing", "commission_zero_unexplained", "rate_presumed", "referral_unrecorded"])

interface ClosedDealCommissionFinding { kind: CommissionExceptionKind; freezes: boolean; sentence: string }

export interface ClosedDealCommissionVerdict {
  verdict: "not_closed" | "reconciled" | "zero_fee_attested" | "exception"
  /** COMMISSION_EXCEPTION for an exception; otherwise the verdict in capitals. */
  state: string
  /** What a person reads. */
  label: string
  findings: ClosedDealCommissionFinding[]
  freeze: boolean
  /** Stable over the same findings — the exception's idempotency signature (kinds only; never an amount). */
  signature: string
  receipts: { payables: number; depositReceived: number; paymentRecorded: number; paymentReceived: number; reconciled: number }
}

/** The closed-equivalent deal statuses (a deal is also closed when its stage is CLOSED) — one vocabulary, read by the reaper too. */
export const CLOSED_STATUSES = new Set(["closed", "funded"])
const isoMs = (v: string | null | undefined): number | null => {
  if (!v) return null
  const t = Date.parse(v)
  return Number.isNaN(t) ? null : t
}

const SENTENCE: Record<CommissionExceptionKind, string> = {
  facts_unreadable: "Some of this deal's commission records could not be read, so the commission cannot be confirmed.",
  commission_missing: "This deal closed with no commission recorded.",
  commission_zero_unexplained: "This deal closed with a zero or blank commission and nothing on file explains it.",
  rate_presumed: "The commission was priced from the brokerage's default rate — nothing on this deal (contract, executed agreement or signed CDA) states the rate.",
  amount_conflict: "The approved CDA and the commission ledger disagree on the gross commission.",
  duplicate_payable: "The same agent has more than one commission record for the same side of this deal.",
  referral_unrecorded: "A referral fee is owed on this deal but no referral line is on its commission ledger.",
  obligation_changed: "The deal's payout obligations changed after the commission was approved.",
  receipt_overdue: "The commission has not been recorded as received from title or the closing attorney.",
  settlement_unmatched: "Money is recorded as paid through settlement on this deal that no commission record or payout line accounts for.",
  settlement_amount_conflict: "The settlement payments recorded on this deal disagree with its commission ledger by more than a dollar.",
}

/** PURE — the closed-deal commission verdict. Never derives, presumes or returns an amount. */
export function judgeClosedDealCommission(f: ClosedDealCommissionFacts): ClosedDealCommissionVerdict {
  const receipts = {
    payables: f.payables.length,
    depositReceived: f.payables.filter((p) => !!p.depositReceivedAt).length,
    paymentRecorded: f.payables.filter((p) => (p.status ?? "").toLowerCase() === "paid" || !!p.paidAt).length,
    paymentReceived: f.payables.filter((p) => !!p.paymentReceivedAt).length,
    reconciled: f.payables.filter((p) => !!p.reconciledAt).length,
  }
  const out = (verdict: ClosedDealCommissionVerdict["verdict"], findings: ClosedDealCommissionFinding[]): ClosedDealCommissionVerdict => {
    const kinds = [...new Set(findings.map((x) => x.kind))].sort()
    const state = verdict === "exception" ? COMMISSION_EXCEPTION_STATE : verdict.toUpperCase()
    const label = verdict === "exception" ? COMMISSION_EXCEPTION_LABEL
      : verdict === "zero_fee_attested" ? "Closed — zero commission, attested"
      : verdict === "reconciled" ? "Closed — commission reconciled"
      : "Not closed"
    return { verdict, state, label, findings, freeze: findings.some((x) => x.freezes), signature: kinds.join("+") || verdict, receipts }
  }
  const find = (kind: CommissionExceptionKind, extra?: string): ClosedDealCommissionFinding =>
    ({ kind, freezes: COMMISSION_EXCEPTION_FREEZES[kind], sentence: extra ? `${SENTENCE[kind]} ${extra}` : SENTENCE[kind] })

  // A deal that cannot be read is never "not closed" by default — it fails closed.
  if (!f.deal) {
    if (f.unreadable.length > 0) return out("exception", [find("facts_unreadable", `(${f.unreadable.join(", ")})`)])
    // WAVE 159 Dec 23 (lane MN — Z20): money recorded as paid against a deal this brokerage does not have matches no deal.
    if (settlementLinesWithMoney(f).length > 0) return out("exception", [find("settlement_unmatched", "No deal of this brokerage carries it.")])
    return out("not_closed", [])
  }
  const closed = CLOSED_STATUSES.has((f.deal.status ?? "").toLowerCase()) || f.deal.stage === "CLOSED"
  // WAVE 159 Dec 23 (lane MN — Z20 / RA12): money recorded as paid on a deal that has NOT closed matches no closed deal — the one
  // exception a not-closed deal can carry (an attested payment is recorded only after a closing; one standing on an open deal is
  // a payment that matches no deal of record). A deal with no settlement money is "not closed", exactly as before.
  if (!closed) {
    if (settlementLinesWithMoney(f).length > 0) return out("exception", [find("settlement_unmatched", "The deal it is recorded against has not closed.")])
    return out("not_closed", [])
  }

  const findings: ClosedDealCommissionFinding[] = []

  const zeroFeeOk = f.zeroFee?.valid === true
  const zeroFeeNote = f.zeroFee && !f.zeroFee.valid && f.zeroFee.problems.length > 0 ? `A zero-commission attestation is on file but does not stand: ${f.zeroFee.problems.join("; ")}.` : undefined
  const blank = f.payables.filter((p) => recordedCommission(p.gross) === null && !(p.payeeAmounts ?? []).some((a) => recordedCommission(a) !== null))
  if (f.payables.length === 0) {
    if (!zeroFeeOk) findings.push(find("commission_missing", zeroFeeNote))
  } else {
    if (blank.length > 0 && !zeroFeeOk) findings.push(find("commission_zero_unexplained", zeroFeeNote))

    const bySeat = new Map<string, number>()
    // Wave 159 round Y review (C9): an agent's seat is (agent, side). A payable with NO agent (a referral, a transaction fee)
    // has no seat to collide on — agent_commissions records no payee type — so it is keyed by its RECORDED figures: two
    // non-agent payables on one side are duplicates only when they record the same amounts, never merely because both lack an agent.
    for (const p of f.payables) {
      const side = (p.side ?? "unspecified").toLowerCase()
      const k = p.agentId ? `${p.agentId}|${side}` : `none|${side}|${recordedCommission(p.gross) ?? "blank"}|${(p.payeeAmounts ?? []).map((a) => recordedCommission(a) ?? "blank").join(",")}`
      bySeat.set(k, (bySeat.get(k) ?? 0) + 1)
    }
    if ([...bySeat.values()].some((n) => n > 1)) findings.push(find("duplicate_payable"))

    const cdaApproved = !!f.cda && (f.cda.status ?? "") === "approved" && !!f.cda.brokerApprovedAt
    if (f.rateResolvedFrom === "brokerage_default" && recordedCommission(f.deal.dealRate) === null && !cdaApproved && !f.deal.finalSource && !zeroFeeOk) {
      findings.push(find("rate_presumed"))
    }

    if (cdaApproved) {
      const cdaGross = recordedCommission(f.cda!.gross)
      const rows = f.cda!.agentId ? f.payables.filter((p) => p.agentId === f.cda!.agentId) : f.payables
      const ledgerGross = rows.reduce((s, p) => s + (recordedCommission(p.gross) ?? 0), 0)
      if (cdaGross !== null && rows.length > 0 && Math.abs(cdaGross - ledgerGross) > COMMISSION_AGREEMENT_TOLERANCE_DOLLARS) findings.push(find("amount_conflict"))
    }

    const approvedAt = f.payables
      .filter((p) => ["approved", "paid"].includes((p.status ?? "").toLowerCase()))
      .map((p) => isoMs(p.approvedAt ?? null)).filter((x): x is number => x !== null)
    const firstApproval = approvedAt.length > 0 ? Math.min(...approvedAt) : null
    const anyApproved = f.payables.some((p) => ["approved", "paid"].includes((p.status ?? "").toLowerCase()))
    const cdaReopened = !!f.cda && ["changes_requested", "rejected"].includes(f.cda.status ?? "")
    const cdaChangedAfter = firstApproval !== null && (isoMs(f.cda?.changesRequestedAt ?? null) ?? -Infinity) > firstApproval
    const adjustedAfter = firstApproval !== null && f.approvedAdjustments.some((a) => (isoMs(a.decidedAt) ?? -Infinity) > firstApproval)
    if (anyApproved && (cdaReopened || cdaChangedAfter || adjustedAfter)) findings.push(find("obligation_changed"))
  }

  // WAVE 159 Dec 23 (lane MN — Z20 / RA12): THE SETTLEMENT LEDGER IS PART OF THE RECONCILIATION. A commission paid through
  // settlement (lib/commission/settlement-ledger.ts recordSettlementPayment) used to be invisible here: the reconciler read the
  // earnings record and never the attested payments. Two findings, both freezing, neither excused by a zero-fee attestation
  // (money that moved is never "explained" as a zero) and neither ever deriving a figure:
  //   · settlement_unmatched — money recorded on the deal with NO commission record, or on a payment line the deal's current
  //     settlement graph does not owe (the waterfall was recalculated or corrected after the money moved);
  //   · settlement_amount_conflict — a line paid more than it owes, or the brokerage recorded paying out more than the commission
  //     ledger's gross, beyond the same one-dollar tolerance the CDA comparison uses. Compared in integer cents.
  // A closed deal with NEITHER a commission record NOR a settlement payment is commission_missing above, unchanged.
  const carrying = settlementLinesWithMoney(f)
  if (carrying.length > 0) {
    const toleranceCents = COMMISSION_AGREEMENT_TOLERANCE_DOLLARS * 100
    const unmatched = carrying.filter((e) => e.owedCents === null)
    if (f.payables.length === 0 || unmatched.length > 0) {
      findings.push(find("settlement_unmatched", f.payables.length === 0 ? "No commission record exists for it." : `(${unmatched.length} payment line${unmatched.length === 1 ? "" : "s"} not owed on this deal.)`))
    }
    const overpaid = carrying.filter((e) => e.owedCents !== null && e.netCents - e.owedCents > toleranceCents)
    const ledgerGrossCents = Math.round(f.payables.reduce((sum, p) => sum + (recordedCommission(p.gross) ?? 0), 0) * 100)
    const paidOutBeyondGross = f.payables.length > 0 && (f.settlement?.brokeragePaidOutCents ?? 0) - ledgerGrossCents > toleranceCents
    if (overpaid.length > 0 || paidOutBeyondGross) findings.push(find("settlement_amount_conflict"))
  }

  const feeOwed = f.referralObligations.filter((r) => recordedCommission(r.feePct) !== null || recordedCommission(r.amount) !== null)
  if (feeOwed.length > 0 && f.referralLinesLive === 0 && !zeroFeeOk) findings.push(find("referral_unrecorded"))

  const closedMs = isoMs(f.deal.closeDate)
  const received = receipts.depositReceived + receipts.paymentRecorded + receipts.paymentReceived + receipts.reconciled > 0
  if (f.payables.length > 0 && !received && closedMs !== null && f.now.getTime() - closedMs > COMMISSION_RECEIPT_OVERDUE_DAYS * 86_400_000) {
    findings.push(find("receipt_overdue"))
  }

  const unreadable = f.zeroFeeUnreadable && findings.some((x) => EXCUSED_BY_ZERO_FEE_ATTESTATION.has(x.kind))
    ? [...f.unreadable, "the zero-commission attestation"]
    : f.unreadable
  if (unreadable.length > 0) findings.unshift(find("facts_unreadable", `(${unreadable.join(", ")})`))

  if (findings.length > 0) return out("exception", findings)
  return out(zeroFeeOk && (f.payables.length === 0 || blank.length > 0) ? "zero_fee_attested" : "reconciled", [])
}
