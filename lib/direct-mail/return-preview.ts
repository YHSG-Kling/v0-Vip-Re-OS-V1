// lib/direct-mail/return-preview.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE MAIL CAMPAIGN RETURN PREVIEW (wave 159, lane 159C follow-up 4 — owner ruling: a figure nobody entered is no
// figure). The new-campaign dialog used to project revenue from a per-audience table of "average commissions"
// ($10,000–$18,000, falling back to $12,000) and a per-audience table of response rates (0.8 %–3.5 %), and it counted
// every response as one closed commission. None of those numbers was entered or recorded by anyone.
//
// What the preview may show now, in order:
//   · COST — the quantity and the per-piece cost the agent typed in the dialog (entered).
//   · RESPONSES — this quantity × the agent's OWN recorded response rate: responses recorded against their past
//     campaigns in this tenant ÷ the pieces those campaigns mailed, only with MAIL_RATE_MIN_RESPONSES or more responses
//     on record (said as "based on your N pieces mailed"). Otherwise no number, in words.
//   · RETURN — never a figure: nothing records which mail responses became closed deals, so a revenue or ROI number
//     would need a conversion rate nobody entered. The words say so.
//
// Pure, plus one loader that takes the CALLER's client (no import of a server client, so the dialog can import the
// pure half). The loader is pinned to the seat's agent AND tenant and re-checks every row after the read.

/** The fewest responses on record before the agent's own response rate stands in for this mailing (the same "three
 *  recorded events, not one or two" floor as the commission ladder's own-history rung). */
export const MAIL_RATE_MIN_RESPONSES = 3

/** The words for a return nobody can honestly project. */
export const MAIL_RETURN_NOT_ESTIMATED = "Return not estimated — no record ties a mail response to a closed deal"

/** The agent's own mailing record: pieces their past campaigns mailed and the responses recorded against them. */
export interface OwnMailRecord {
  piecesMailed: number
  responses: number
  campaigns: number
}

export interface MailReturnPreview {
  /** quantity × per-piece cost, both entered in the dialog; null when either is missing. */
  costDollars: number | null
  /** The agent's own recorded response rate (a fraction), or null = not estimated. */
  responseRate: number | null
  /** This quantity × that rate, or null = not estimated. */
  responses: number | null
  /** "about 6 responses — based on your 1,200 pieces mailed (14 responses recorded)", or why there is no number. */
  responseWords: string
  /** Always the words: no recorded conversion from a response to a closed deal exists. */
  returnWords: string
}

const positive = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null
}

export function mailReturnPreview(
  input: { quantity: unknown; perPieceCost: unknown },
  record: OwnMailRecord | null | undefined,
): MailReturnPreview {
  const quantity = positive(input.quantity)
  const perPiece = positive(input.perPieceCost)
  const costDollars = quantity != null && perPiece != null ? Math.round(quantity * perPiece * 100) / 100 : null

  const pieces = positive(record?.piecesMailed)
  const recorded = Math.max(0, Math.floor(Number(record?.responses ?? 0)) || 0)
  let responseRate: number | null = null
  let responses: number | null = null
  let responseWords: string
  if (pieces != null && recorded >= MAIL_RATE_MIN_RESPONSES && recorded <= pieces) {
    responseRate = recorded / pieces
    if (quantity != null) {
      responses = Math.round(quantity * responseRate)
      responseWords = `about ${responses.toLocaleString("en-US")} response${responses === 1 ? "" : "s"} — based on your ${Math.round(pieces).toLocaleString("en-US")} pieces mailed (${recorded.toLocaleString("en-US")} responses recorded)`
    } else {
      responseWords = "Responses not estimated — enter how many pieces to mail"
    }
  } else {
    responseWords = `Responses not estimated — fewer than ${MAIL_RATE_MIN_RESPONSES} responses recorded on your past mailings`
  }
  return { costDollars, responseRate, responses, responseWords, returnWords: MAIL_RETURN_NOT_ESTIMATED }
}

/** Responses are read a page at a time. One request returns at most the API's row cap (1,000 by default) whatever
 *  `.limit()` asks for, so a single read of a longer list comes back cut short with no error — and a short count would
 *  read as a lower response rate than the one on record. */
const MAIL_RESPONSE_PAGE = 1000
/** The most pages read. A record longer than that cannot be counted in full → null (no rate), never a partial count. */
const MAIL_RESPONSE_MAX_PAGES = 20

/**
 * The agent's own mailing record in THIS tenant, read with the caller's client. Agent and tenant come from the
 * caller's session; either missing → null (fail closed: no record, so no rate). A refused read → null, never zeros.
 * Responses are counted by id across pages (ordered by id), so a row is counted once however the pages fall, and the
 * read stops at the first page that brings nothing new.
 */
export async function loadOwnMailRecord(
  db: { from(table: string): any },
  seat: { agentId: string | null | undefined; brokerageId: string | null | undefined },
): Promise<OwnMailRecord | null> {
  const { agentId, brokerageId } = seat
  if (!agentId || !brokerageId) return null
  const { data: camps, error } = await db
    .from("direct_mail_campaigns")
    .select("id, agent_id, brokerage_id, pieces_mailed")
    .eq("agent_id", agentId)
    .eq("brokerage_id", brokerageId)
    .gt("pieces_mailed", 0)
    .limit(1000)
  if (error || !Array.isArray(camps)) return null
  const mine = (camps as Array<{ id: string; agent_id: string | null; brokerage_id: string | null; pieces_mailed: unknown }>)
    .filter((c) => c.agent_id === agentId && c.brokerage_id === brokerageId && positive(c.pieces_mailed) != null)
  if (mine.length === 0) return { piecesMailed: 0, responses: 0, campaigns: 0 }
  const ids = mine.map((c) => c.id)
  const idSet = new Set(ids)
  const seen = new Set<string>()
  let responses = 0
  let from = 0
  let complete = false
  for (let page = 0; page < MAIL_RESPONSE_MAX_PAGES; page++) {
    const read: { data: unknown; error: unknown } = await db
      .from("direct_mail_responses")
      .select("id, campaign_id, brokerage_id")
      .eq("brokerage_id", brokerageId)
      .in("campaign_id", ids)
      .order("id", { ascending: true })
      .range(from, from + MAIL_RESPONSE_PAGE - 1)
    if (read.error || !Array.isArray(read.data)) return null
    const rows = read.data as Array<{ id: unknown; campaign_id: string | null; brokerage_id: string | null }>
    let fresh = 0
    for (const r of rows) {
      if (typeof r.id !== "string" || seen.has(r.id)) continue
      seen.add(r.id)
      fresh++
      if (r.brokerage_id === brokerageId && r.campaign_id != null && idSet.has(r.campaign_id)) responses++
    }
    if (fresh === 0) { complete = true; break }
    from += rows.length
  }
  if (!complete) return null
  const piecesMailed = mine.reduce((s, c) => s + (positive(c.pieces_mailed) ?? 0), 0)
  return { piecesMailed, responses, campaigns: mine.length }
}
