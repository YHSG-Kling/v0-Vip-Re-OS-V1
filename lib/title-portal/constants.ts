/**
 * Pure constants + types for the title-portal. Lives outside the
 * "use server" action file so consumer pages/components can import
 * without RPC overhead and without triggering "Server Actions must be
 * async functions" / "Only async functions allowed" build errors.
 *
 * Also THE one title-issue parser and reader (wave 159 round QZ, lane YA — owner ruling 2026-12-26 on OI-P10-2, "Title issues
 * and the seller should see"): the agent's deal page (app/actions/multi-persona.ts trackTitleIssues) and the seller's home
 * (app/actions/portal-seller.ts getSellerDashboardData) read a deal's open title issues through readTitleIssues below. They
 * live here, not in either action file, because a "use server" module may export only async functions, and a reader that
 * takes a client is no HTTP endpoint. Nothing here imports a server-only module.
 */

import type { SupabaseClient } from "@supabase/supabase-js"

export const TITLE_VISIBLE_MILESTONES = [
  "title_search_ordered",
  "title_commitment_issued",
  "closing_scheduled",
  "closed",
  "funding_confirmed",
] as const

export const TITLE_STATUS_OPTIONS = [
  { value: "title_search", label: "Title Search in Progress" },
  { value: "commitment_issued", label: "Commitment Issued" },
  { value: "closing_ready", label: "Closing Ready" },
  { value: "closed", label: "Closed" },
] as const

export type TitleStatus = typeof TITLE_STATUS_OPTIONS[number]["value"]

// ─── THE ONE TITLE-ISSUE PARSER AND READER ────────────────────────────────────

/**
 * One stored title issue. `transaction_title_escrow.title_issues` is a TEXT column holding a JSON array of these, or plain text.
 * `type` is the field the title portal's own issue list prints (app/portal/title/[transactionId]/page.tsx); `party` says whose
 * issue it is where the kind alone does not.
 */
type TitleIssueItem = {
  text?: unknown
  description?: unknown
  type?: unknown
  party?: unknown
  status?: unknown
  severity?: unknown
}

const isItem = (v: unknown): v is TitleIssueItem => !!v && typeof v === "object" && !Array.isArray(v)

/**
 * PURE. The column's items. Moved here from trackTitleIssues (app/actions/multi-persona.ts), which parsed it inline: a JSON array
 * is its items; plain text is ONE open, moderate issue (as before); empty is none.
 */
export function parseTitleIssues(raw: unknown): TitleIssueItem[] {
  if (Array.isArray(raw)) return raw.filter(isItem)
  if (typeof raw !== "string" || !raw.trim()) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed.filter(isItem)
    if (isItem(parsed)) return [parsed]
  } catch {
    // plain text: below
  }
  return [{ text: raw, status: "open", severity: "moderate" }]
}

/** PURE. The issues not yet resolved — the rule trackTitleIssues has always applied. */
export function openTitleIssues(items: readonly TitleIssueItem[]): TitleIssueItem[] {
  return items.filter((i) => i.status !== "resolved")
}

/**
 * The kinds of title issue a SELLER may see — about the property or about the seller — and the plain words each is said in
 * (owner ruling 2026-12-26, OI-P10-2; the integrator's wording ruling under the owner's delegation). Keyed on the stored item's
 * `type`. No title-issue label vocabulary existed before this one. Buyer-side and lender-side kinds are not in it, so they never
 * reach a seller.
 */
const SELLER_TITLE_ISSUE_LABELS: Readonly<Record<string, string>> = {
  lien: "a lien recorded on the home",
  payoff: "the payoff of your loan",
  judgment: "a judgment record",
  easement: "an easement",
  encroachment: "an encroachment",
  survey: "the survey",
  hoa: "the HOA",
  signature: "a missing signature",
  probate: "probate or an estate",
  ownership: "the ownership record",
}

/** Kinds whose `type` alone does not say WHOSE issue it is (a judgment or a missing signature can be the buyer's). */
const TITLE_ISSUE_TYPES_NEEDING_PARTY: ReadonlySet<string> = new Set(["judgment", "signature"])
/** The `party` values that make an issue the seller's to see. Any other stated party (buyer, lender…) hides it. */
const SELLER_SIDE_PARTIES: ReadonlySet<string> = new Set(["seller", "property"])

const issueKey = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase().replace(/[\s-]+/g, "_") : "")

/**
 * PURE. Which OPEN issues the seller may see, each as its plain label — never its text, note, amount or code. FAIL CLOSED: an
 * item is shown only when a stored field says it is about the property or the seller — a `type` in SELLER_TITLE_ISSUE_LABELS
 * (with `party` "seller" or "property" for a judgment or a signature), and no `party` that names anyone else. An item with no such
 * field (plain text, an unknown kind) is withheld and counted, never guessed from its words.
 */
export function sellerTitleIssueLabels(items: readonly TitleIssueItem[]): { labels: string[]; withheld: number } {
  const labels: string[] = []
  let withheld = 0
  for (const item of openTitleIssues(items)) {
    const type = issueKey(item.type)
    const party = issueKey(item.party)
    const label = SELLER_TITLE_ISSUE_LABELS[type]
    const sellers = party ? SELLER_SIDE_PARTIES.has(party) : !TITLE_ISSUE_TYPES_NEEDING_PARTY.has(type)
    if (label && sellers) labels.push(label)
    else withheld++
  }
  return { labels, withheld }
}

/**
 * THE one read of a deal's title issues. `brokerageId` pins the tenant when the caller reads with the service client after its
 * own gate; null leaves the caller's session client, and its RLS, to scope the read. A refused read is `ok: false`, never an
 * empty list (CLAUDE.md §3: supabase-js resolves a refusal). No record is no issues.
 */
export async function readTitleIssues(
  client: SupabaseClient<any, any, any>,
  transactionId: string,
  brokerageId: string | null,
): Promise<{ ok: true; issues: TitleIssueItem[] } | { ok: false; error: string }> {
  const base = client.from("transaction_title_escrow").select("title_issues").eq("transaction_id", transactionId)
  const { data, error } = await (brokerageId ? base.eq("brokerage_id", brokerageId) : base).limit(1)
  if (error) return { ok: false, error: error.message }
  const row = (data ?? [])[0] as { title_issues?: unknown } | undefined
  return { ok: true, issues: parseTitleIssues(row?.title_issues ?? null) }
}
