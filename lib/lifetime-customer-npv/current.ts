// lib/lifetime-customer-npv/current.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE CURRENT ROW OF AN APPEND-ONLY LEDGER.
//
// lifetime_customer_npv_scores is a LEDGER, not a snapshot table: scoreContactNpv
// INSERTs a new row on every run and carries previous_score / score_delta, so the
// history of a relationship's value is deliberately kept. That design is right —
// "what did this client's NPV do over the year" is the whole point of a lifetime
// ledger — but it makes one rule mandatory for every reader:
//
//   THE CURRENT VALUE IS THE NEWEST ROW PER CONTACT. Everything older is history.
//
// Four call sites needed that rule and three of them wrote it out by hand
// (identical `latestByContact` maps in app/actions/lifetime-npv.ts,
// lib/agent-action-queue/composer.ts and the sphere rollup in scorer.ts). The
// fourth — the income engine's Rule 4, which puts sphere-nurture actions on an
// agent's queue with a dollar figure attached — did not:
//
//     .order("npv_dollars", { ascending: false }).limit(10)
//
// Ordering by VALUE across an append-only ledger reads history as if it were
// state, and it fails three ways at once. The same contact appears once per
// historical row, so the agent gets the same "PLATINUM sphere: check-in" several
// times over. Each contact is selected at their HISTORIC PEAK rather than their
// current standing, so someone whose NPV has collapsed still ranks top and still
// carries the old dollar figure into estimated_gci_impact_cents. And because the
// limit is 10 ROWS, a single well-scored contact's history can consume the entire
// rule, hiding every other client who is genuinely due.
//
// One implementation, so the rule cannot be honoured in three places and missed
// in the fourth. The dedupe is pure and exported on its own so a guard can prove
// it without a database.

import type { NpvTier } from "./scorer"
import { OWN_HISTORY_MIN_DEALS, impactBasisWords, type CommissionFigure } from "@/lib/finance/commission-leak-policy"

// ─── THE MONEY ON A LEDGER ROW (wave 159, lane 159C follow-up 4) ─────────────────────────────────────────────────────
//
// npv_dollars is numeric NOT NULL DEFAULT 0, so the row has no way to say "not estimated" in that column, and no column
// for WHERE a figure came from. The scorer prices a referral only from the agent's OWN recorded commission history (the
// ladder's fourth rung, lib/finance/commission-leak-policy.ts) and records the basis as one signal on the row's signals
// jsonb. storedNpvValue reads it back: a positive figure WITHOUT that signal — every row written before this rule, priced
// from an assumed $8,500 per referral — is shown as not estimated, never as money (fail closed).

/** The words for a lifetime value nobody can honestly price: every surface says this, never $0. */
export const NPV_NOT_ESTIMATED = "Value not estimated — no commission recorded"

/** The signal a scored row carries about its dollar figure (the ledger has no column for the basis). */
export interface NpvValueBasisSignal {
  label: string
  weight: 0
  basis: "own_history" | "not_estimated"
  deals?: number
}

/** The basis signal the scorer writes: "Referral value based on your N closed deals", or the not-estimated words. */
export function npvBasisSignal(f: CommissionFigure | null | undefined): NpvValueBasisSignal {
  return f && f.basis === "own_history" && (f.deals ?? 0) >= OWN_HISTORY_MIN_DEALS
    ? { label: `Referral value ${impactBasisWords(f)}`, weight: 0, basis: "own_history", deals: f.deals }
    : { label: NPV_NOT_ESTIMATED, weight: 0, basis: "not_estimated" }
}

/** Read a stored row's money back: whole dollars with its basis, or null and the words. `note` is the basis phrase
 *  alone ("based on your 4 closed deals"), or the not-estimated words. */
export function storedNpvValue(npvDollars: unknown, signals: unknown): { dollars: number | null; words: string; note: string } {
  const list = Array.isArray(signals) ? (signals as Array<Record<string, unknown>>) : []
  const basis = list.find((s) => s && s.basis === "own_history" && Number(s.deals) >= OWN_HISTORY_MIN_DEALS)
  const n = typeof npvDollars === "string" && npvDollars.trim() !== "" ? Number(npvDollars) : npvDollars
  if (basis && typeof n === "number" && Number.isFinite(n) && n > 0) {
    const dollars = Math.round(n)
    const note = `based on your ${Number(basis.deals)} closed deals`
    return { dollars, words: `about $${dollars.toLocaleString("en-US")} — ${note}`, note }
  }
  return { dollars: null, words: NPV_NOT_ESTIMATED, note: NPV_NOT_ESTIMATED }
}

/** The sentence a forecast (or the gap built on it) carries when sphere contacts have no value estimated. Null = none. */
export function sphereLeftOutNote(count: unknown): string | null {
  const n = typeof count === "number" && Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
  if (n === 0) return null
  return n === 1
    ? "1 sphere contact has no referral value estimated — no commission recorded — so it is not counted in this forecast."
    : `${n} sphere contacts have no referral value estimated — no commission recorded — so they are not counted in this forecast.`
}

/** The left-out sentence a persisted gap analysis carries in its diagnostics (written by the gap analyzer). */
export function projectionNoteFromDiagnostics(diagnostics: unknown): string | null {
  const d = diagnostics && typeof diagnostics === "object" ? (diagnostics as Record<string, unknown>) : null
  const note = d?.sphere_note
  return typeof note === "string" && note.trim() !== "" ? note : null
}

// ─── WHAT THE SPHERE DOLLARS ARE BASED ON (lane 159C follow-up 4, merged onto the survivor above) ────────────────────
// The left-out sentence says what the sphere slice does NOT count. These say what the dollars it DOES count are based on,
// so every surface that shows the slice says its basis, or says it is not estimated. Each counted contact's value carries
// its own basis signal (npvBasisSignal), so the deal counts come from the rows themselves — never assumed.

/** The words when the ledger read was refused: the slice is then NOT a measured $0, and the surface says so. */
export const SPHERE_UNREADABLE_NOTE = "Sphere referrals are not counted in this forecast — your lifetime customer scores could not be read."

/** The deal count on a stored row's own-history basis signal (3 or more), or null when it has none. */
export function basisDealsOf(signals: unknown): number | null {
  const list = Array.isArray(signals) ? (signals as Array<Record<string, unknown>>) : []
  const basis = list.find((s) => s && s.basis === "own_history" && Number(s.deals) >= OWN_HISTORY_MIN_DEALS)
  return basis ? Math.floor(Number(basis.deals)) : null
}

/**
 * The basis of the sphere dollars, in one sentence: how much, over how long, from how many contacts, and that each was
 * valued from the agent's OWN recorded commissions "based on your N closed deals". Null when nothing is counted (the
 * left-out sentence, if any, then says the rest). Contacts scored on different days can carry different deal counts:
 * then the sentence names the range rather than picking one.
 */
export function sphereBasisNote(input: { dollars: unknown; counted: unknown; horizonDays: unknown; deals: readonly unknown[] }): string | null {
  const counted = typeof input.counted === "number" && Number.isFinite(input.counted) ? Math.max(0, Math.floor(input.counted)) : 0
  const deals = [...new Set(input.deals.map(Number).filter((n) => Number.isFinite(n) && n >= OWN_HISTORY_MIN_DEALS).map(Math.floor))].sort((a, b) => a - b)
  const dollars = typeof input.dollars === "number" && Number.isFinite(input.dollars) && input.dollars >= 0 ? Math.round(input.dollars) : null
  if (counted === 0 || deals.length === 0 || dollars === null) return null
  const horizon = typeof input.horizonDays === "number" && Number.isFinite(input.horizonDays) ? Math.max(1, Math.round(input.horizonDays)) : 90
  const basis = deals.length === 1
    ? `based on your ${deals[0]} closed deals`
    : `based on your ${deals[0]} to ${deals[deals.length - 1]} closed deals (as each contact was last scored)`
  return `Sphere referrals add about $${dollars.toLocaleString("en-US")} over the next ${horizon} days from ${counted} lifetime customer${counted === 1 ? "" : "s"} — each valued from your own recorded commissions, ${basis}.`
}

/** Said for a persisted analysis whose sphere dollars were saved WITHOUT their basis sentence (written before it was). */
export const SPHERE_BASIS_NOT_SAVED = "The sphere referrals in this projection were saved before their basis was recorded — recompute it to see what they are based on."

/**
 * The basis sentence a persisted gap analysis carries in its diagnostics (written by the gap analyzer), or null when it
 * counts no sphere dollars. A row that holds sphere dollars but no basis sentence is never left unlabelled: it gets
 * SPHERE_BASIS_NOT_SAVED.
 */
export function projectionBasisFromDiagnostics(diagnostics: unknown): string | null {
  const d = diagnostics && typeof diagnostics === "object" ? (diagnostics as Record<string, unknown>) : null
  const note = d?.sphere_basis_note
  if (typeof note === "string" && note.trim() !== "") return note
  const raw = d?.sphere_referral_dollars
  const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? SPHERE_BASIS_NOT_SAVED : null
}

/** The diagnostics keys about the sphere slice: printed as their sentences, never as a bare number. */
export const SPHERE_DIAGNOSTIC_KEYS: readonly string[] = ["sphere_referral_dollars", "sphere_note", "sphere_basis_note", "sphere_contacts_not_estimated", "sphere_contacts_counted", "sphere_unreadable"]

/** The shape every reader needs; individual callers select supersets of this. */
export interface LedgerRow {
  contact_id: string
  computed_at?: string
  [key: string]: unknown
}

/**
 * Collapse an append-only ledger to one row per contact.
 *
 * REQUIRES the input to be ordered newest-first — which is what the shared
 * loader guarantees and what every hand-written copy of this relied on. Kept as
 * a precondition rather than re-sorting here because the ordering belongs in the
 * query (it is indexed) and silently re-sorting would hide a caller that forgot
 * it. `assertOrdered` makes that precondition checkable in tests.
 */
export function latestByContact<T extends LedgerRow>(rows: readonly T[]): T[] {
  const seen = new Map<string, T>()
  for (const r of rows) {
    if (!r?.contact_id) continue
    if (!seen.has(r.contact_id)) seen.set(r.contact_id, r)
  }
  return Array.from(seen.values())
}

// TOMBSTONE (§1.3, 2026-09-08): isNewestFirst lived here; it was already
// documented as "used by the guard, not at runtime" (no product caller, ever).
// Moved to survivor scripts/lifetime-ledger-guard.ts (module-private there,
// beside the only proof that named it).

/**
 * Rank CURRENT ledger rows by value.
 *
 * Deliberately dedupe-then-rank, never rank-then-limit: ranking the raw ledger
 * by npv_dollars is the exact defect this module exists to remove.
 *
 * The value is the STORED one (storedNpvValue): a row with no figure is UNKNOWN, not $0. Unknown rows rank AFTER every
 * priced row and, among themselves, by npv_score (the relationship score, which is not money) — said here, so "not
 * estimated" is never silently read as "worth nothing".
 */
export function topByValue<T extends LedgerRow & { npv_dollars?: unknown; signals?: unknown; npv_score?: unknown }>(
  rows: readonly T[], limit: number,
): T[] {
  const value = (r: T) => storedNpvValue(r.npv_dollars, r.signals).dollars
  return latestByContact(rows)
    .slice()
    .sort((a, b) => {
      const va = value(a), vb = value(b)
      if (va != null && vb != null) return vb - va
      if (va != null) return -1
      if (vb != null) return 1
      return Number(b.npv_score ?? 0) - Number(a.npv_score ?? 0)
    })
    .slice(0, Math.max(0, limit))
}

type AnyClient = { from: (t: string) => any }

export interface CurrentLedgerQuery {
  agentId: string
  brokerageId?: string | null
  /** Only rows whose next touchpoint falls on or before this date (YYYY-MM-DD). */
  dueOnOrBefore?: string | null
  /** Restrict to these tiers. */
  tiers?: readonly NpvTier[] | null
  /** Ignore ledger rows computed before this instant (ISO). */
  computedSince?: string | null
  /**
   * How many LEDGER ROWS to pull before deduping — not how many contacts come
   * back. It must be generous, because history consumes it: a contact scored
   * weekly for a year is 52 rows. Callers cap CONTACTS after the dedupe.
   */
  scanLimit?: number
  columns?: string
}

const DEFAULT_COLUMNS =
  "id, contact_id, agent_id, npv_score, npv_dollars, signals, tier, recommended_action, " +
  "recommended_cadence, next_touchpoint_due, score_delta, computed_at"

/**
 * The current ledger for an agent: newest row per contact, already deduped.
 *
 * Never throws — a failed read returns [], because every consumer of this is an
 * additive surface (an action queue, a forecast, a panel) and none of them
 * should take down the page over a ledger read.
 */
export async function loadCurrentLedger<T extends LedgerRow = LedgerRow>(
  svc: AnyClient, q: CurrentLedgerQuery,
): Promise<T[]> {
  try {
    let query = svc.from("lifetime_customer_npv_scores")
      .select(q.columns ?? DEFAULT_COLUMNS)
      .eq("agent_id", q.agentId)
    // Tenant scope when the caller has it — the ledger is per-brokerage and an
    // agent id alone is not a tenant boundary.
    if (q.brokerageId) query = query.eq("brokerage_id", q.brokerageId)
    if (q.dueOnOrBefore) {
      query = query.not("next_touchpoint_due", "is", null).lte("next_touchpoint_due", q.dueOnOrBefore)
    }
    if (q.tiers && q.tiers.length > 0) query = query.in("tier", q.tiers as string[])
    if (q.computedSince) query = query.gte("computed_at", q.computedSince)

    const { data } = await query
      .order("computed_at", { ascending: false })
      .limit(q.scanLimit ?? 2000)

    return latestByContact((data ?? []) as T[])
  } catch {
    return []
  }
}
