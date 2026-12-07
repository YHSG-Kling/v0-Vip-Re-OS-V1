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
// agent action queue read all of it. The reads here are loadOwnCommissionHistory and
// loadOwnMailResponseRate; each takes the caller's client and is pinned to the seat's agent AND tenant.
//
// And the ONE estimator of what a mail send might bring back (follow-up 4): campaignReturn, at the foot
// of this file — the same rung 4 × the agent's own RECORDED response rate, or no figure and the reason.

import { PIPELINE_COLUMN_STATUSES } from "@/lib/transactions/transaction-status"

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

// ─── THE CAMPAIGN RETURN (wave 159, lane 159C follow-up 4): what a mail send might bring back ─────────────────────
//
// THE ONE ESTIMATOR of a send's return shown to an agent. Both of its inputs are RECORDED, and both are the agent's own:
//   · what a response is counted at — rung 4 of the ladder above, the agent's OWN median recorded commission
//     (loadOwnCommissionHistory; OWN_HISTORY_MIN_DEALS or more), said as "based on your N closed deals";
//   · how many respond — the responses logged against pieces the agent actually mailed (loadOwnMailResponseRate;
//     MAIL_RATE_MIN_PIECES or more).
// Either one missing → NO revenue and NO return on cost, and the reason in plain English. The send cost is the caller's
// (entered, or the print provider's quoted price); it is compared with, never produced here. Nobody records how many
// responses become a closing, so the figure is "if each expected response closes" and the sentence says exactly that.
// Proof: scripts/wave159-c-guard.ts (FU4).

/** The fewest pieces an agent must have mailed before the responses recorded on them stand as a RATE. Below 100 pieces a
 *  single response moves the rate by more than a whole percentage point — that is one person, not a rate. */
export const MAIL_RATE_MIN_PIECES = 100
/** How many of the agent's most recently created mailed campaigns the rate reads. */
const MAIL_RATE_WINDOW = 100
/** Responses are read a page at a time (a read returns at most this many rows); past the last page the count is refused. */
const MAIL_RESPONSE_PAGE = 1000
const MAIL_RESPONSE_PAGES = 20

/** What is ON RECORD about the agent's own past mail: counts, never a rate nobody recorded. */
export interface RecordedMailResponses {
  /** direct_mail_responses rows logged against the campaigns counted. */
  responses: number
  /** Pieces actually mailed on those campaigns (the sum of direct_mail_campaigns.pieces_mailed). */
  pieces: number
  /** How many mailed campaigns the two counts come from. */
  campaigns: number
}

const wholeCount = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null)

/**
 * The agent's OWN recorded mail results: their campaigns in THIS tenant with pieces mailed, and the responses logged
 * against exactly those campaigns. Agent and tenant come from the caller's session; either missing → null (fail closed).
 * Rows are re-checked after each read, so a looser client can never let another agent's or tenant's mail in. Null also
 * when a read is refused, when nothing has been mailed, or when the responses run past the last page (a count that
 * cannot be finished is not a count).
 */
export async function loadOwnMailResponseRate(
  db: { from(table: string): any },
  seat: { agentId: string | null | undefined; brokerageId: string | null | undefined },
): Promise<RecordedMailResponses | null> {
  const { agentId, brokerageId } = seat
  if (!agentId || !brokerageId) return null
  const { data: sent, error } = await db
    .from("direct_mail_campaigns")
    .select("id, agent_id, brokerage_id, pieces_mailed, created_at")
    .eq("agent_id", agentId)
    .eq("brokerage_id", brokerageId)
    .gt("pieces_mailed", 0)
    .order("created_at", { ascending: false })
    .limit(MAIL_RATE_WINDOW)
  if (error || !Array.isArray(sent)) return null
  const mine = (sent as Array<{ id: string; agent_id: string | null; brokerage_id: string | null; pieces_mailed: unknown }>)
    .filter((c) => c.agent_id === agentId && c.brokerage_id === brokerageId && (wholeCount(c.pieces_mailed) ?? 0) > 0)
  if (mine.length === 0) return null
  const ids = new Set(mine.map((c) => c.id))
  let responses = 0
  for (let page = 0; ; page++) {
    if (page === MAIL_RESPONSE_PAGES) return null
    const { data: logged, error: refused } = await db
      .from("direct_mail_responses")
      .select("id, campaign_id, brokerage_id")
      .eq("brokerage_id", brokerageId)
      .in("campaign_id", [...ids])
      .order("id", { ascending: true })
      .range(page * MAIL_RESPONSE_PAGE, (page + 1) * MAIL_RESPONSE_PAGE - 1)
    if (refused || !Array.isArray(logged)) return null
    responses += (logged as Array<{ campaign_id: string | null; brokerage_id: string | null }>)
      .filter((r) => r.brokerage_id === brokerageId && r.campaign_id != null && ids.has(r.campaign_id)).length
    if (logged.length < MAIL_RESPONSE_PAGE) break
  }
  return { responses, pieces: mine.reduce((sum, c) => sum + (wholeCount(c.pieces_mailed) ?? 0), 0), campaigns: mine.length }
}

/** What the server reads for the seat and hands to the surface that shows a send's return (both the agent's own, or null). */
export interface CampaignReturnBasis {
  history: CommissionFigure | null
  responseRate: RecordedMailResponses | null
}

/** The first words of every "no figure" answer about a send's return. */
export const RETURN_NOT_ESTIMATED = "Return not estimated"
/** Why, when the agent's own commission history cannot price a response. */
export const RETURN_NO_COMMISSION = "no commission recorded"
/** Why, when the agent's own past mail does not make a response rate. */
export const RETURN_NO_RESPONSE_RATE = "no past response rate recorded"

export interface CampaignReturn {
  /** Projected revenue in dollars, or null = not estimated. Never 0 and never a made-up number. */
  revenue: number | null
  /** Return on the send cost in percent; null when there is no revenue figure or no send cost to compare it with. */
  roiPercent: number | null
  /** The agent's recorded rate as a fraction (responses ÷ pieces mailed); null when their past mail does not make one. */
  responseRate: number | null
  /** Whole responses this send expects at that rate; null when there is no rate or no piece count. */
  expectedResponses: number | null
  /** The sentence to print: the figure with BOTH of its bases, or RETURN_NOT_ESTIMATED and what is missing. */
  words: string
  /** One plain-English sentence per missing input, saying what it would take. Empty when there is a figure. */
  why: string[]
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`

/** Where the rate came from, in plain English: "12 responses recorded on 1,000 pieces you mailed". */
function mailRateBasisWords(r: RecordedMailResponses): string {
  return `${plural(r.responses, "response", "responses")} recorded on ${plural(r.pieces, "piece", "pieces")} you mailed`
}

/**
 * THE PROJECTION. revenue = (whole responses this send expects at the agent's recorded rate) × (the agent's own median
 * recorded commission). A history under OWN_HISTORY_MIN_DEALS, or one that is not the agent's own, is refused by the
 * ladder itself (impactFigure) even when handed in directly. No figure → revenue, roiPercent are null and `words` /
 * `why` say what is missing; a recorded rate and the responses it expects are still returned (they are counts, not money).
 */
export function campaignReturn(input: {
  /** How many pieces this send mails. */
  pieces: unknown
  /** Dollars the send costs — entered by the agent or quoted by the print provider. Only compared with. */
  sendCost?: unknown
  history: CommissionFigure | null | undefined
  responseRate: RecordedMailResponses | null | undefined
}): CampaignReturn {
  const per = impactFigure(null, input.history)
  const perResponse = per ? recordedCommission(per.amount) : null
  const rec = input.responseRate
  const responses = rec ? wholeCount(rec.responses) : null
  const mailed = rec ? wholeCount(rec.pieces) : null
  const why: string[] = []
  const missing: string[] = []
  if (!per || perResponse == null) {
    missing.push(RETURN_NO_COMMISSION)
    why.push(`It takes a commission recorded on at least ${OWN_HISTORY_MIN_DEALS} of your closed deals.`)
  }
  let rate: number | null = null
  if (!rec || responses == null || mailed == null || mailed === 0) {
    why.push(`A response rate needs at least ${MAIL_RATE_MIN_PIECES} pieces you mailed, with responses recorded on them.`)
  } else if (mailed < MAIL_RATE_MIN_PIECES) {
    why.push(`You have mailed ${plural(mailed, "piece", "pieces")}; a response rate needs at least ${MAIL_RATE_MIN_PIECES}.`)
  } else if (responses === 0) {
    why.push(`No responses are recorded on the ${plural(mailed, "piece", "pieces")} you mailed.`)
  } else if (responses > mailed) {
    why.push(`More responses than pieces mailed are on record (${responses.toLocaleString("en-US")} on ${mailed.toLocaleString("en-US")}), so they do not make a rate.`)
  } else {
    rate = responses / mailed
  }
  if (rate == null) missing.push(RETURN_NO_RESPONSE_RATE)
  const pieces = wholeCount(typeof input.pieces === "string" && input.pieces.trim() !== "" ? Number(input.pieces) : input.pieces)
  const expectedResponses = rate != null && pieces != null ? Math.round(pieces * rate) : null
  const none = (words: string): CampaignReturn => ({ revenue: null, roiPercent: null, responseRate: rate, expectedResponses, words, why })
  if (missing.length > 0) return none(`${RETURN_NOT_ESTIMATED} — ${missing.join(" and ")}`)
  if (expectedResponses == null) {
    why.push("How many pieces this send mails is not set.")
    return none(`${RETURN_NOT_ESTIMATED} — no piece count for this send`)
  }
  if (expectedResponses === 0) {
    why.push(`At your recorded rate (${mailRateBasisWords(rec!)}), ${plural(pieces!, "piece", "pieces")} expect less than one response.`)
    return none(`${RETURN_NOT_ESTIMATED} — less than one response expected`)
  }
  const revenue = expectedResponses * perResponse!
  const cost = recordedCommission(input.sendCost)
  const each = expectedResponses === 1 ? "the 1 expected response closes" : `each of the ${expectedResponses.toLocaleString("en-US")} expected responses closes`
  return {
    revenue,
    roiPercent: cost != null ? ((revenue - cost) / cost) * 100 : null,
    responseRate: rate,
    expectedResponses,
    words: `About ${usdWords(revenue)} if ${each} — ${impactBasisWords(per!)} and ${mailRateBasisWords(rec!)}`,
    why: [],
  }
}
