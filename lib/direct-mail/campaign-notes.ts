// lib/direct-mail/campaign-notes.ts — WHAT A MODEL MAY SAY ABOUT A PLANNED MAILING, THE PURE HALF (wave 159, lane 159C, the mail-notes follow-up).
//
// Owner (wave 159, in force): "a figure nobody entered is no figure".
//
// The new-campaign dialog's "AI Predict ROI" button asked a model for a response rate, a lead count, an appointment count, a
// closing count, a GCI, an ROI and a break-even point; handed it "industry benchmarks" to compute them from; priced the send from
// per-piece print, postage and data constants; and assumed a $500,000 home. Nobody entered any of those, and the dialog showed
// three of them as figures.
//
// What is left for a model to do is speak IN WORDS: what it is assuming about this audience and piece, what could go wrong, what
// the agent could try. This module is the pure half of that, built the way the split coach is (lib/commission/cda-coach-rule.ts):
// what is read from the request, the brief the model receives, the shape it must answer in (which has no number field), and the
// filter its words pass through. The model call lives in app/actions/ai-direct-mail.ts aiPredictCampaignROI.
//
// THE FIGURES ARE NOT HERE, AND THEY ARE NOT THE MODEL'S. The send cost the agent entered and the agent's own recorded response
// rate are read by lib/direct-mail/return-preview.ts mailReturnPreview — the one reader — and shown beside these notes.
//
// PURE: no model, no I/O, no clock.

import { z } from "zod"
// THE ONE figure filter for a model's words (LAW 2: one canonical path). Used in its strict reading — see figuresIn there.
import { filterCoachWords } from "@/lib/commission/cda-coach-rule"
import { MAIL_FORMAT_LABELS, canonicalCampaignPieceType, formatForCampaignPieceType, type CampaignPieceType } from "./piece-type"

/** How many points of each kind are kept — a bound on a model's output, not a figure shown to anyone. */
const MAX_POINTS = 4

/**
 * THE ANSWER SHAPE. Three lists of sentences and nothing else: there is no number field for a model to fill, so a rate, a count,
 * a dollar amount or an ROI has nowhere to go but into a sentence — and the filter below reads every sentence.
 */
export const CAMPAIGN_NOTES_SCHEMA = z.object({
  assumptions: z.array(z.string()),
  risks: z.array(z.string()),
  recommendations: z.array(z.string()),
})

/** What the agent entered in the dialog, read and bounded. Nothing here is assumed on the agent's behalf. */
export interface CampaignNotesRequest {
  pieceType: CampaignPieceType
  /** The piece count the agent chose — the ONE number the model is given, and the only one it may repeat. */
  quantity: number
  /** The audience the agent chose, as words ("geographic farm"). */
  audienceWords: string
}

/** The audience arrives as the dialog's option value: lower-case letters and underscores. Anything else is not an audience. */
const AUDIENCE_VALUE_RE = /^[a-z]+(?:_[a-z]+)*$/

/**
 * PURE — read the request the way a public endpoint must (every "use server" export is one, CLAUDE.md §4): a known piece type, a
 * whole positive piece count, an audience value. A request that names no piece, no count or no audience is REFUSED in words —
 * never completed with a default, because a default is a figure nobody entered.
 */
export function readCampaignNotesRequest(raw: unknown): { ok: true; request: CampaignNotesRequest } | { ok: false; error: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const pieceType = canonicalCampaignPieceType(typeof r.pieceType === "string" ? r.pieceType : null)
  if (!pieceType) return { ok: false, error: "Choose the mail piece first." }
  const quantity = r.quantity
  if (typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity <= 0) return { ok: false, error: "Enter how many pieces you plan to mail first." }
  const audience = typeof r.targetSegment === "string" ? r.targetSegment.trim() : ""
  if (!audience || audience.length > 60 || !AUDIENCE_VALUE_RE.test(audience)) return { ok: false, error: "Choose the audience first." }
  return { ok: true, request: { pieceType, quantity, audienceWords: audience.replace(/_/g, " ") } }
}

/**
 * PURE — the brief the model receives. It is handed what the agent entered and nothing else: no benchmark, no cost, no home
 * value, no commission. It is told to state no number, because a general benchmark is not this agent's figure.
 */
export function buildCampaignNotesBrief(request: CampaignNotesRequest): { system: string; prompt: string } {
  const system = [
    "You are reviewing a real-estate agent's planned direct-mail send before it goes out.",
    "HARD RULES: Answer in words only. State NO quantity of any kind — no response rate, no number of leads, appointments or closings, no dollar amount, no commission, no return on investment, no percentage, no multiple, no break-even point, no benchmark and no industry average — neither as digits nor spelled out. You have not been given this agent's past results, costs or commissions, and a general benchmark is not this agent's figure. The one number you may repeat is the piece count the agent entered.",
    "Do not predict an outcome. Say what you are assuming about this audience and this piece, what could make the send fall short, and what the agent could do about it.",
    "Plain words, short sentences, no headings, no markdown. Describe an audience by its property or situation, never by a protected class.",
  ].join("\n")
  const prompt = [
    "THE PLANNED SEND, as the agent entered it:",
    `Mail piece: ${MAIL_FORMAT_LABELS[formatForCampaignPieceType(request.pieceType)]}`,
    `Pieces to mail: ${request.quantity.toLocaleString("en-US")}`,
    `Audience: ${request.audienceWords}`,
    "",
    "Give your assumptions, the risks, and your recommendations: a few of each, one or two sentences apiece, in words only.",
  ].join("\n")
  return { system, prompt }
}

/** The model's notes after the filter: words only, and how many points were left out for stating a quantity. */
export interface CampaignNotes {
  assumptions: string[]
  risks: string[]
  recommendations: string[]
  /** Points left out because they stated a quantity nobody entered. */
  leftOut: number
  /** The sentence the dialog shows about that count — null when nothing was left out. */
  leftOutWords: string | null
}

/**
 * PURE — THE FILTER. A point is kept only when it states no quantity other than the piece count the agent entered; a point
 * carrying any other number, a money or percent mark, or the word "percent" is LEFT OUT whole (never trimmed to a half-thought)
 * and counted. Only the three lists are read: a number field a model adds on its own is never copied through.
 */
export function wordOnlyCampaignNotes(raw: unknown, request: Pick<CampaignNotesRequest, "quantity">): CampaignNotes {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const entered = new Set([String(request.quantity), request.quantity.toLocaleString("en-US")])
  let leftOut = 0
  const keep = (list: unknown): string[] => {
    const kept: string[] = []
    for (const item of Array.isArray(list) ? list : []) {
      const text = typeof item === "string" ? item.replace(/\s+/g, " ").trim() : ""
      if (!text) continue
      if (filterCoachWords(text, entered, { everyNumber: true }).withheld > 0) { leftOut++; continue }
      if (kept.length < MAX_POINTS) kept.push(text)
    }
    return kept
  }
  const assumptions = keep(r.assumptions), risks = keep(r.risks), recommendations = keep(r.recommendations)
  const leftOutWords = leftOut === 0 ? null
    : `${leftOut === 1 ? "One point was" : `${leftOut} points were`} left out because ${leftOut === 1 ? "it" : "they"} stated a number nobody entered.`
  return { assumptions, risks, recommendations, leftOut, leftOutWords }
}
