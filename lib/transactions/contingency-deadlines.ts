// lib/transactions/contingency-deadlines.ts
//
// CONTINGENCY DEADLINE TRACKING — the silent-killer fix. An accepted offer's contingencies
// (offers.contingencies, a text[]) drive real deadlines, but the milestone seeder only tracks the
// STANDARD ones (inspection / financing / appraisal already become watched milestones). The
// NON-STANDARD contingencies — home-sale, HOA-doc review, title review, insurance/insurability,
// survey, attorney review — were UNTRACKED: their deadline could pass silently and stall or kill the
// deal. This turns each recognized non-standard contingency into a real row in the EXISTING
// transaction_deadlines table (NOT a parallel system), so the existing deadline-watcher escalates it
// like any other deadline. Standard contingencies are deliberately EXCLUDED here to avoid duplicating
// the milestone deadlines (no drift).
//
// The planner is PURE (unit-tested); ensureContingencyDeadlines does the idempotent I/O.

import type { SupabaseClient } from "@supabase/supabase-js"
import type { withActionLedger } from "@/lib/kernel/action-ledger"
import { OVERRIDE_REASON_MIN_CHARS } from "@/lib/kernel/status-override"
import { TRANSACTION_STATUSES_IN_ESCROW, isInEscrow } from "@/lib/transactions/transaction-status"

type Svc = SupabaseClient<any, any, any>

interface ContingencyRule { deadlineType: string; defaultDays: number }

// NON-STANDARD contingencies only. inspection / financing / appraisal / loan are intentionally
// omitted — they're already tracked as milestone deadlines (INSPECTION_DEADLINE, FINANCING_DEADLINE,
// APPRAISAL_DEADLINE), and re-seeding them here would create duplicate deadlines.
const CONTINGENCY_RULES: Record<string, ContingencyRule> = {
  home_sale:        { deadlineType: "contingency_home_sale",       defaultDays: 45 },
  hoa_review:       { deadlineType: "contingency_hoa_review",      defaultDays: 10 },
  title_review:     { deadlineType: "contingency_title_review",    defaultDays: 10 },
  insurance:        { deadlineType: "contingency_insurance",       defaultDays: 14 },
  survey:           { deadlineType: "contingency_survey",          defaultDays: 14 },
  lead_paint:       { deadlineType: "contingency_lead_paint",      defaultDays: 10 },
  well_septic:      { deadlineType: "contingency_well_septic",     defaultDays: 14 },
  attorney_review:  { deadlineType: "contingency_attorney_review", defaultDays: 5 },
}

// Map the many ways a contingency is written to a canonical rule key. Returns null for standard /
// unrecognized contingencies (which are milestone-tracked or have no default period).
export function normalizeContingencyType(raw: string): string | null {
  const s = (raw ?? "").toLowerCase().replace(/[\s-]+/g, "_").replace(/_contingency$/, "").replace(/_+/g, "_").trim()
  const alias: Record<string, string> = {
    home_sale: "home_sale", sale_of_home: "home_sale", sale_of_buyer_home: "home_sale", homesale: "home_sale",
    hoa: "hoa_review", hoa_review: "hoa_review", hoa_docs: "hoa_review", hoa_document_review: "hoa_review", condo_docs: "hoa_review",
    title: "title_review", title_review: "title_review", title_search: "title_review",
    insurance: "insurance", insurability: "insurance", homeowners_insurance: "insurance", hazard_insurance: "insurance",
    survey: "survey",
    lead_paint: "lead_paint", lead_based_paint: "lead_paint",
    well_septic: "well_septic", septic: "well_septic", well: "well_septic", well_and_septic: "well_septic",
    attorney: "attorney_review", attorney_review: "attorney_review", attorney_approval: "attorney_review",
  }
  const key = alias[s] ?? null
  return key && CONTINGENCY_RULES[key] ? key : null
}

export interface PlannedContingencyDeadline { deadlineType: string; deadlineDate: string; contingency: string }

/**
 * PURE: turn an accepted offer's contingencies + the contract date into deadline rows. Only recognized
 * NON-STANDARD contingencies produce a deadline (calendar-day default period the agent can adjust);
 * deduped by deadline_type. Returns [] when there's no contract date or no trackable contingency.
 */
export function planContingencyDeadlines(
  contingencies: string[] | null | undefined,
  contractDate: string | null | undefined,
): PlannedContingencyDeadline[] {
  if (!contractDate) return []
  const base = Date.parse(`${contractDate.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(base)) return []
  const seen = new Set<string>()
  const out: PlannedContingencyDeadline[] = []
  for (const raw of contingencies ?? []) {
    const key = normalizeContingencyType(raw)
    if (!key) continue
    const rule = CONTINGENCY_RULES[key]
    if (seen.has(rule.deadlineType)) continue
    seen.add(rule.deadlineType)
    const d = new Date(base + rule.defaultDays * 86_400_000)
    out.push({ deadlineType: rule.deadlineType, deadlineDate: d.toISOString().slice(0, 10), contingency: key })
  }
  return out
}

/**
 * Seed the accepted offer's non-standard contingency deadlines into transaction_deadlines (the same
 * table the deadline-watcher escalates). Idempotent — dedupes by (transaction_id, deadline_type), so a
 * re-run (or a deadline the milestone system already owns) is never duplicated. Best-effort.
 */
export async function ensureContingencyDeadlines(
  svc: Svc,
  params: { transactionId: string; brokerageId: string },
): Promise<{ planned: number; inserted: number }> {
  const { data: txn } = await svc
    .from("transactions")
    .select("id, contract_date")
    .eq("id", params.transactionId)
    .eq("brokerage_id", params.brokerageId)
    .maybeSingle()
  if (!txn) return { planned: 0, inserted: 0 }

  const { data: offer } = await svc
    .from("offers")
    .select("contingencies")
    .eq("transaction_id", params.transactionId)
    .order("responded_at", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle()

  const plan = planContingencyDeadlines(
    (offer as { contingencies?: string[] | null } | null)?.contingencies ?? null,
    (txn as { contract_date?: string | null }).contract_date ?? null,
  )
  if (plan.length === 0) return { planned: 0, inserted: 0 }

  // Which of these deadline_types already exist for the transaction (dedupe against ourselves + any
  // milestone-owned deadline that happens to share the type)?
  const { data: existing } = await svc
    .from("transaction_deadlines")
    .select("deadline_type")
    .eq("transaction_id", params.transactionId)
    .in("deadline_type", plan.map((p) => p.deadlineType))
  const have = new Set(((existing ?? []) as Array<{ deadline_type: string }>).map((r) => r.deadline_type))

  const rows = plan
    .filter((p) => !have.has(p.deadlineType))
    .map((p) => ({
      transaction_id: params.transactionId,
      brokerage_id: params.brokerageId,
      deadline_type: p.deadlineType,
      deadline_date: p.deadlineDate,
      status: "pending" as const,
      notes: `Auto-tracked from the accepted offer's ${p.contingency.replace(/_/g, " ")} contingency (default period — adjust to the contract).`,
    }))
  if (rows.length === 0) return { planned: plan.length, inserted: 0 }

  const { error } = await svc.from("transaction_deadlines").insert(rows)
  if (error) return { planned: plan.length, inserted: 0 }
  return { planned: plan.length, inserted: rows.length }
}

// ═══ THE THREE STANDARD CONTINGENCIES: what the contract has, what was removed, and what the listing reads ══════════════════
// (wave 159 round QZ, lane YI — owner, verbatim, 2026-12-26: "Listing status after a compliance-gate deal should go
// active-under contract.") The deal already carries every fact (scripts/schema-snapshot.ts transactions): the period in days
// (inspection_period_days m387, appraisal_contingency_days, financing_contingency_days — nullable integers, so 0 is told from
// NULL), the deadline (*_deadline, m214), the removal moment (*_contingency_removed_at, m214) and financing_type. The days and
// deadlines are written by the offer bridge (lib/transactions/contract-terms.ts copyContractTerms + offer-bridge.ts
// deriveContractDeadlines); the removal moment by recordContingencyRemoval below, the deal page's "Mark removed" — the ONE writer.

const STANDARD_CONTINGENCIES = [
  { kind: "inspection", label: "Inspection", days: "inspection_period_days", deadline: "inspection_deadline", removedAt: "inspection_contingency_removed_at" },
  { kind: "appraisal", label: "Appraisal", days: "appraisal_contingency_days", deadline: "appraisal_deadline", removedAt: "appraisal_contingency_removed_at" },
  { kind: "financing", label: "Financing", days: "financing_contingency_days", deadline: "financing_deadline", removedAt: "financing_contingency_removed_at" },
] as const

type StandardContingencyKind = (typeof STANDARD_CONTINGENCIES)[number]["kind"]

/** Every column the contingency state reads, for a select list (financing_type first: financing is not a contingency of a cash deal).
 *  SPELLED AS ONE LITERAL on purpose: the column-grant census (scripts/packet-register.ts resolveSelectText, behind
 *  scripts/wave159-b-guard.ts §H) reads a select list held in an imported string constant, and a list it cannot read is counted as
 *  a possible reader of listings' private columns. It is exactly STANDARD_CONTINGENCIES' columns in order, after financing_type —
 *  scripts/wave159-yi-guard.ts YI2 holds the two equal. */
export const DEAL_CONTINGENCY_COLUMNS: string = "financing_type, inspection_period_days, inspection_deadline, inspection_contingency_removed_at, appraisal_contingency_days, appraisal_deadline, appraisal_contingency_removed_at, financing_contingency_days, financing_deadline, financing_contingency_removed_at"

/** The deal's contingency facts as a row carries them (any subset; an absent column reads as "not recorded"). */
export type DealContingencyFacts = Record<string, unknown>

export interface ContingencyState {
  kind: StandardContingencyKind
  label: string
  days: number | null
  deadline: string | null
  removedAt: string | null
  /** The contract has it: its days are above 0 or its deadline is set (financing: and the deal is not cash), or a removal is on file. */
  inContract: boolean
  /** Explicitly waived: its days are 0 (the schema tells 0 from NULL; the bridge then derives the contract date as the deadline). */
  waived: boolean
  /** In the contract and no removal recorded. A deadline that passed with no removal STAYS open — removal is a signed act. */
  open: boolean
  deadlinePassed: boolean
}

const whole = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const calendarDay = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null)

/** PURE — the three standard contingencies of one deal. `today` is a calendar day (YYYY-MM-DD); a deadline before it has passed. */
export function dealContingencyStates(deal: DealContingencyFacts | null | undefined, today: string = new Date().toISOString().slice(0, 10)): ContingencyState[] {
  const row = deal ?? {}
  const cash = String(row.financing_type ?? "").trim().toLowerCase() === "cash"
  return STANDARD_CONTINGENCIES.map((c) => {
    const days = whole(row[c.days])
    const deadline = calendarDay(row[c.deadline])
    const removed = row[c.removedAt]
    const removedAt = removed === null || removed === undefined || removed === "" ? null : String(removed)
    const applies = !(c.kind === "financing" && cash)
    const waived = applies && days === 0 && !removedAt
    const inContract = applies && !waived && ((days !== null && days > 0) || deadline !== null || removedAt !== null)
    const open = inContract && !removedAt
    return { kind: c.kind, label: c.label, days, deadline, removedAt, inContract, waived, open, deadlinePassed: open && deadline !== null && deadline < today }
  })
}

export type UnderContractLabel = "Active Under Contract" | "Pending" | "Under Contract"

/**
 * THE ONE LABEL RULE for a home under contract (owner ruling 2026-12-26) — the public listing page, the seller portal and every
 * agent-facing listing badge that shows `pending` read it here, and nowhere else:
 *   · any contingency OPEN                                   → "Active Under Contract";
 *   · contingencies recorded and every one removed or waived → "Pending";
 *   · the deal records nothing about contingencies, or no deal could be read → "Under Contract" (fail closed: we cannot tell).
 * `listings.status` stays `pending` throughout — one value (lib/listings/listing-status-sync.ts statusForStage); these are words.
 */
export function underContractLabel(deal: DealContingencyFacts | null | undefined): UnderContractLabel {
  const states = dealContingencyStates(deal)
  if (states.some((s) => s.open)) return "Active Under Contract"
  if (states.some((s) => s.inContract || s.waived)) return "Pending"
  return "Under Contract"
}

/**
 * The contingency facts of each listing's deal IN ESCROW (under contract, pending, clear to close), newest first, pinned to the
 * listing's own brokerage. Reads the contingency columns and nothing financial. The caller chooses the client: the public pages
 * use the service client on a listing they already showed; an agent's screen uses the session's. A refused read is returned
 * as `error` and every label then reads "Under Contract" — never a guess.
 */
export async function readListingContractFacts(
  db: Svc,
  brokerageId: string | null | undefined,
  listingIds: string[],
): Promise<{ byListing: Record<string, DealContingencyFacts>; error: string | null }> {
  const ids = [...new Set(listingIds.filter(Boolean))]
  if (!brokerageId || ids.length === 0) return { byListing: {}, error: null }
  try {
    const { data, error } = await db
      .from("transactions")
      .select(`listing_id, status, ${DEAL_CONTINGENCY_COLUMNS}`)
      .eq("brokerage_id", brokerageId)
      .in("listing_id", ids)
      .in("status", [...TRANSACTION_STATUSES_IN_ESCROW])
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
    if (error) return { byListing: {}, error: error.message }
    const byListing: Record<string, DealContingencyFacts> = {}
    for (const r of (data ?? []) as unknown as DealContingencyFacts[]) {
      const id = String(r.listing_id ?? "")
      if (id && !byListing[id]) byListing[id] = r
    }
    return { byListing, error: null }
  } catch (e) {
    return { byListing: {}, error: e instanceof Error ? e.message : String(e) }
  }
}

export type ContingencyRemovalResult =
  | { ok: true; removedAt: string | null; states: ContingencyState[]; label: UnderContractLabel }
  | { ok: false; error: string }

/**
 * RECORD A CONTINGENCY REMOVAL — or undo one, with its reason (owner ruling 2026-12-26). The deal page's "Mark removed" / "Undo"
 * (app/actions/transactions.ts recordDealContingencyRemoval, behind the deal desk gate). Rules:
 *   · only a contingency the contract HAS (dealContingencyStates.inContract), only on a deal in escrow;
 *   · the moment is the SERVER's clock (`now`), never the caller's;
 *   · the write is pinned to the tenant AND compare-and-set on the column (remove: still NULL; undo: still set), and COUNTED —
 *     a write that matched no row is said, never success (CLAUDE.md §3);
 *   · evidence through withActionLedger (law 5): who, which contingency, before and after, the reason for an undo.
 * Never throws.
 */
export async function recordContingencyRemoval(
  svc: Svc,
  input: { brokerageId: string; transactionId: string; actorUserId: string; kind: string; action: "remove" | "undo"; reason?: string | null; now?: Date },
  deps: { ledger: typeof withActionLedger },
): Promise<ContingencyRemovalResult> {
  try {
    const spec = STANDARD_CONTINGENCIES.find((c) => c.kind === input.kind)
    if (!spec) return { ok: false, error: `Unknown contingency '${String(input.kind)}' — inspection, appraisal or financing.` }
    if (input.action !== "remove" && input.action !== "undo") return { ok: false, error: "Record a removal, or undo one." }
    if (!input.actorUserId) return { ok: false, error: "A contingency removal is recorded by a signed-in person." }
    const reason = (input.reason ?? "").trim()
    if (input.action === "undo" && reason.length < OVERRIDE_REASON_MIN_CHARS) {
      return { ok: false, error: `Tell us why the removal is being undone (at least ${OVERRIDE_REASON_MIN_CHARS} characters).` }
    }
    const { data: row, error } = await svc.from("transactions").select(`id, status, updated_at, ${DEAL_CONTINGENCY_COLUMNS}`)
      .eq("id", input.transactionId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (error) return { ok: false, error: `the deal could not be read: ${error.message}` }
    if (!row) return { ok: false, error: "Transaction not found in your brokerage" }
    const facts = row as unknown as DealContingencyFacts
    if (!isInEscrow(String(facts.status ?? ""))) return { ok: false, error: "This deal is not under contract, so no contingency removal is recorded on it." }
    const now = (input.now ?? new Date()).toISOString()
    const before = dealContingencyStates(facts, now.slice(0, 10)).find((s) => s.kind === spec.kind)!
    if (input.action === "remove") {
      if (!before.inContract) return { ok: false, error: `The contract has no ${spec.label.toLowerCase()} contingency on file (no days and no deadline), so there is nothing to remove.` }
      if (before.removedAt) return { ok: false, error: `The ${spec.label.toLowerCase()} contingency is already recorded as removed.` }
    } else if (!before.removedAt) return { ok: false, error: `The ${spec.label.toLowerCase()} contingency is not recorded as removed, so there is nothing to undo.` }
    const after = input.action === "remove" ? now : null
    type W = { ok: true } | { ok: false; error: string }
    const w = await deps.ledger<W>(
      {
        brokerageId: input.brokerageId, action: "transaction.contingency_removal.record",
        actor: { type: "user", userId: input.actorUserId },
        subject: { type: "transaction", id: input.transactionId }, reasonCode: "HUMAN_REQUESTED",
        reasonDetail: `${spec.kind} ${input.action}${reason ? `: ${reason}` : ""}`.slice(0, 500),
        idempotencyKey: `contingency_removal:${input.transactionId}:${spec.kind}:${input.action}:${String(facts.updated_at ?? "v0")}`,
        riskClass: "LEGAL", systemSource: "contingency-removal",
        detail: { kind: spec.kind, action: input.action, column: spec.removedAt, before: before.removedAt, after, reason: reason || null, deadline: before.deadline, deadline_passed: before.deadlinePassed },
      },
      async () => {
        let q = svc.from("transactions").update({ [spec.removedAt]: after, updated_at: now })
          .eq("id", input.transactionId).eq("brokerage_id", input.brokerageId)
        q = input.action === "remove" ? q.is(spec.removedAt, null) : q.not(spec.removedAt, "is", null)
        const { data: moved, error: wErr } = await q.select("id")
        if (wErr) return { ok: false, error: wErr.message }
        if ((moved?.length ?? 0) !== 1) return { ok: false, error: "the deal did not change — someone else changed this contingency first, or the deal is not in your brokerage" }
        return { ok: true }
      },
      {
        settle: (x) => (x.ok ? { status: "executed", outcome: `contingency_${input.action}:${spec.kind}` } : { status: "failed", outcome: "not_changed", error: x.error }),
        replay: (claim) => ({ ok: false, error: claim.kind === "refused" ? `not recorded, nothing changed (${claim.error})` : "this change was already recorded" }),
      },
      { client: svc as never },
    )
    if (!w.ok) return { ok: false, error: w.error }
    const merged = { ...facts, [spec.removedAt]: after }
    return { ok: true, removedAt: after, states: dealContingencyStates(merged, now.slice(0, 10)), label: underContractLabel(merged) }
  } catch (e) {
    return { ok: false, error: `threw: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/**
 * PURE — MAY THIS HOME INVITE BACKUP OFFERS? (owner, 2026-12-29, typed into the Pilot A lane, verbatim "active under contract does not mean that the property is still being shown or accepting back up offers. it means that there are contigecies that need to be cleared first"). It is the SELLER's choice, recorded by the listing agent on
 * `listings.metadata.backup_offers` ({ accepting, set_by, set_at }); the default is no. Only while the home is under contract
 * with a contingency OPEN ("Active Under Contract"). Pending, any other status, and a deal that could not be read invite none.
 */
export function invitesBackupOffers(listing: { status?: string | null; metadata?: unknown }, label: UnderContractLabel): boolean {
  const flag = (listing.metadata as { backup_offers?: { accepting?: unknown } } | null | undefined)?.backup_offers
  return listing.status === "pending" && label === "Active Under Contract" && flag?.accepting === true
}

/**
 * NO SHOWINGS ON A HOME UNDER CONTRACT (owner, 2026-12-29, typed into the Pilot A lane, verbatim "active under contract does
 * not mean that the property is still being shown or accepting back up offers. it means that there are contigecies that need
 * to be cleared first"). Showings come back only when the home returns to Active, or when the SELLER accepts backup offers
 * AND the agent has opened showings for them (`metadata.backup_offers.showings`). Every door that offers or books a showing
 * asks readShowingHold.
 */
export const UNDER_CONTRACT_SHOWING_LINE = "Under contract — contingencies being cleared"

/** PURE. The heading over a held home's contact card: the owner's line only while a contingency is open. */
export function underContractHeading(label: UnderContractLabel): string {
  return label === "Active Under Contract" ? UNDER_CONTRACT_SHOWING_LINE : "This home is under contract"
}

/** PURE. Why this under-contract home takes no showing, or null when the backup exception opens it. Call it only for a home under contract. */
export function underContractShowingHold(listing: { metadata?: unknown }, label: UnderContractLabel): string | null {
  const flag = (listing.metadata as { backup_offers?: { showings?: unknown } } | null | undefined)?.backup_offers
  if (flag?.showings === true && invitesBackupOffers({ status: "pending", metadata: listing.metadata }, label)) return null
  const head = label === "Active Under Contract" ? UNDER_CONTRACT_SHOWING_LINE : label === "Pending" ? "Pending — every contingency is cleared" : "Under contract"
  return `${head}. This home is under contract, so it is not open for showings. Use the question form on its page to ask about it.`
}

/**
 * THE ONE DOOR CHECK: null when a showing may be offered or booked. A home is under contract when its row reads `pending`, or
 * its row still reads active / coming_soon while a deal on it is in escrow. A read that fails REFUSES (fail closed). A listing
 * this caller's tenant does not have answers null — the caller's own tenant gate refuses it.
 */
export async function readShowingHold(db: Svc, listingId: string | null | undefined, brokerageId: string | null | undefined): Promise<string | null> {
  if (!listingId) return null
  const unread = "Whether this home is under contract could not be checked, so no showing was offered or booked. Please try again."
  try {
    let q = db.from("listings").select("id, brokerage_id, status, metadata").eq("id", listingId)
    if (brokerageId) q = q.eq("brokerage_id", brokerageId)
    const { data, error } = await q.maybeSingle()
    if (error) return unread
    const listing = data as { brokerage_id: string | null; status: string | null; metadata?: unknown } | null
    if (!listing || !["pending", "active", "coming_soon"].includes(String(listing.status))) return null
    const facts = await readListingContractFacts(db, listing.brokerage_id, [listingId])
    if (facts.error) return unread
    const deal = facts.byListing[listingId] ?? null
    if (listing.status !== "pending" && !deal) return null
    return underContractShowingHold(listing, underContractLabel(deal))
  } catch {
    return unread
  }
}
