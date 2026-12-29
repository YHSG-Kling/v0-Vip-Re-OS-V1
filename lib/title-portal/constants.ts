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
 * THE ONE VOCABULARY of title-issue kinds (wave 159 round QZ, lane YH — owner ruling 2026-12-26; CLAUDE.md §6). The deal page's
 * editor offers these, the server check accepts only these, and every reader words a kind from here. `label` is the agent's and
 * the title company's word; `seller` is the plain phrase a SELLER reads (wave 159 lane YA), absent on the buyer-side and
 * lender-side kinds, which therefore never reach a seller.
 */
export const TITLE_ISSUE_KINDS: Readonly<Record<string, { label: string; seller?: string }>> = {
  lien: { label: "Lien", seller: "a lien recorded on the home" },
  payoff: { label: "Seller's loan payoff", seller: "the payoff of your loan" },
  judgment: { label: "Judgment", seller: "a judgment record" },
  easement: { label: "Easement", seller: "an easement" },
  encroachment: { label: "Encroachment", seller: "an encroachment" },
  survey: { label: "Survey", seller: "the survey" },
  hoa: { label: "HOA", seller: "the HOA" },
  signature: { label: "Missing signature", seller: "a missing signature" },
  probate: { label: "Probate or estate", seller: "probate or an estate" },
  ownership: { label: "Ownership record", seller: "the ownership record" },
  // Buyer-side and lender-side requirements a title commitment raises.
  vesting: { label: "How the buyer takes title (vesting)" },
  entity_documents: { label: "Entity or trust documents" },
  loan_documents: { label: "New loan documents" },
  lender_requirement: { label: "Lender's title requirement or endorsement" },
  other: { label: "Other", seller: "another title question" },
}

export const TITLE_ISSUE_PARTIES = ["seller", "property", "buyer", "lender"] as const
export const TITLE_ISSUE_STATUSES = ["open", "resolved"] as const
export const TITLE_ISSUE_NOTE_MAX = 500
const TITLE_ISSUE_ITEMS_MAX = 50

/** Kinds whose `type` alone does not say WHOSE issue it is (a judgment or a missing signature can be the buyer's). */
const TITLE_ISSUE_TYPES_NEEDING_PARTY: ReadonlySet<string> = new Set(["judgment", "signature", "other"])
/** The `party` values that make an issue the seller's to see. Any other stated party (buyer, lender…) hides it. */
const SELLER_SIDE_PARTIES: ReadonlySet<string> = new Set(["seller", "property"])

const issueKey = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase().replace(/[\s-]+/g, "_") : "")

/** PURE. The kind this item is classified as, from the one vocabulary; null = not classified. */
export function titleIssueKind(item: TitleIssueItem): string | null {
  const k = issueKey(item.type)
  return Object.hasOwn(TITLE_ISSUE_KINDS, k) ? k : null
}

/** PURE. The note a stored item carries (the editor writes `text`; older JSON used `description`). */
export function titleIssueNote(item: TitleIssueItem): string {
  return typeof item.text === "string" ? item.text : typeof item.description === "string" ? item.description : ""
}

/** PURE. What the model may be told about a deal's title issues: each OPEN item's kind and status — no note, amount or party. */
export function titleIssuesForModel(raw: unknown): Array<{ kind: string; status: "open" }> {
  return openTitleIssues(parseTitleIssues(raw)).map((i) => ({ kind: titleIssueKind(i) ?? "unclassified", status: "open" as const }))
}

/**
 * PURE. Which OPEN issues the seller may see, each as its plain label — never its text, note, amount or code. FAIL CLOSED: an
 * item is shown only when a stored field says it is about the property or the seller — a `type` with a seller phrase in
 * TITLE_ISSUE_KINDS (with `party` "seller" or "property" for a judgment, a signature or "other"), and no `party` that names
 * anyone else. An item with no such field (plain text, an unknown kind) is withheld and counted, never guessed from its words.
 */
export function sellerTitleIssueLabels(items: readonly TitleIssueItem[]): { labels: string[]; withheld: number } {
  const labels: string[] = []
  let withheld = 0
  for (const item of openTitleIssues(items)) {
    const type = titleIssueKind(item)
    const party = issueKey(item.party)
    const label = type ? TITLE_ISSUE_KINDS[type].seller : undefined
    const sellers = party ? SELLER_SIDE_PARTIES.has(party) : !TITLE_ISSUE_TYPES_NEEDING_PARTY.has(type ?? "")
    if (label && sellers) labels.push(label)
    else withheld++
  }
  return { labels, withheld }
}

/**
 * PURE. THE server check on a title-issue list before it is written (app/actions/transactions.ts addTitleEscrow /
 * updateTitleEscrow). `incoming` is the JSON array (or its text); `storedRaw` is what the column holds now. Each new or changed
 * item needs a kind and a party from the lists, a note of at most TITLE_ISSUE_NOTE_MAX characters and a status of open or
 * resolved. An item ALREADY on the record (same kind, party and note — a legacy plain-text value is one with no kind) is kept as
 * it is, classified or not, so nothing on file is lost; and an item is resolved, never deleted. Only the four fields (and a
 * legacy severity) are written — anything else in the body, a tenant id included, is dropped. Refuses with the reason.
 */
export function checkTitleIssues(incoming: unknown, storedRaw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const refuse = (error: string) => ({ ok: false as const, error })
  let list: unknown = incoming
  if (typeof incoming === "string") {
    try { list = JSON.parse(incoming) } catch { return refuse("Title issues are recorded as a list of items, each with a kind and a party.") }
  }
  if (!Array.isArray(list) || !list.every(isItem)) return refuse("Title issues are recorded as a list of items, each with a kind and a party.")
  if (list.length > TITLE_ISSUE_ITEMS_MAX) return refuse(`A deal can list at most ${TITLE_ISSUE_ITEMS_MAX} title issues.`)
  const stored = parseTitleIssues(storedRaw)
  if (list.length < stored.length) return refuse("A recorded title issue cannot be removed — mark it resolved instead.")
  const identity = (i: TitleIssueItem) => JSON.stringify([issueKey(i.type), issueKey(i.party), titleIssueNote(i).trim()])
  const onFile = new Map<string, number>()
  for (const s of stored) onFile.set(identity(s), (onFile.get(identity(s)) ?? 0) + 1)
  const out: Array<Record<string, string>> = []
  for (const [n, item] of list.entries()) {
    const which = `Title issue ${n + 1}`
    const status = item.status === undefined ? "open" : item.status
    if (status !== "open" && status !== "resolved") return refuse(`${which}: the status must be open or resolved.`)
    const note = titleIssueNote(item).trim()
    const held = onFile.get(identity(item)) ?? 0
    let type = issueKey(item.type)
    let party = issueKey(item.party)
    if (held > 0) onFile.set(identity(item), held - 1)
    else {
      if (!titleIssueKind(item)) return refuse(`${which}: choose a kind from the list.`)
      if (!(TITLE_ISSUE_PARTIES as readonly string[]).includes(party)) return refuse(`${which}: choose whose issue it is — seller, property, buyer or lender.`)
      // Classifying a long legacy value keeps its words: the limit is on NEW words only.
      if (note.length > TITLE_ISSUE_NOTE_MAX && !stored.some((i) => titleIssueNote(i).trim() === note)) return refuse(`${which}: keep the note under ${TITLE_ISSUE_NOTE_MAX} characters.`)
    }
    const severity = item.severity === "critical" || item.severity === "moderate" ? item.severity : null
    out.push({ ...(type ? { type } : {}), ...(party ? { party } : {}), text: note, status, ...(severity ? { severity } : {}) })
  }
  return { ok: true, value: JSON.stringify(out) }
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
