/**
 * SELLER-REPORTED UPGRADES → the CMA.
 *
 * The owner's CMA ruling ends with: "uses the state appraiser guidelines as well
 * as any upgrades the seller has done to the home since purchasing it (seller
 * provides)."
 *
 * No new column was needed for this. `property_upgrades` already stores exactly
 * that record — listing-scoped, brokerage-anchored, written today by
 * app/actions/intent-writers.ts logUpgrade (the voice/admin "log an upgrade"
 * intent) and read by the seller CMA page (app/actions/seller-cma.ts) and the
 * appraiser packet (lib/kernel/appraiser-packet.ts gatherSellerUpgrades). This
 * module is the third reader, so the CMA and the appraiser packet describe the
 * same upgrades from the same row rather than from two different lists.
 */

import "server-only"
import { createHash, randomBytes } from "node:crypto"
import { createServiceClient } from "@/lib/supabase/service"
import { STANDARD_TIMELINES, type StandardTimeline } from "@/constants/crm-standards"
import type { SellerUpgrade } from "./comp-types"

/**
 * Load the seller's completed/approved upgrades for a listing.
 *
 * Tenant-anchored on brokerage_id as well as listing_id: this is reachable from
 * a request-supplied listing id, and a listing id from a request body is not
 * proof of tenancy.
 *
 * Only 'completed' and 'approved' rows are returned. A 'suggested' upgrade is
 * something the system PROPOSED and the seller has not done — feeding it to a
 * valuation would value work that does not exist. 'declined' likewise.
 * (Live CHECK on property_upgrades.status: suggested | approved | completed |
 * declined — verified against pg_get_constraintdef, no widening needed.)
 *
 * Returns [] and logs on a refused read: an unreadable upgrade list is "we do
 * not know", which is what an empty list means to every caller here.
 */
export async function loadSellerUpgradesForListing(params: {
  listingId: string
  brokerageId: string
}): Promise<SellerUpgrade[]> {
  if (!params.listingId || !params.brokerageId) return []

  const svc = createServiceClient()
  const { data, error } = await svc
    .from("property_upgrades")
    .select("upgrade_description, estimated_cost, status, created_at")
    .eq("brokerage_id", params.brokerageId)
    .eq("listing_id", params.listingId)
    .in("status", ["completed", "approved"])
    .order("created_at", { ascending: false })

  if (error) {
    console.error("[cma/seller-upgrades] property_upgrades read refused:", error.message)
    return []
  }

  const upgrades: SellerUpgrade[] = []
  for (const row of data ?? []) {
    const r = row as {
      upgrade_description: string | null
      estimated_cost: number | string | null
      created_at: string | null
    }
    const description = (r.upgrade_description ?? "").trim()
    if (!description) continue
    const cost = r.estimated_cost != null ? Number(r.estimated_cost) : null
    upgrades.push({
      description,
      estimatedCost: cost != null && Number.isFinite(cost) && cost > 0 ? cost : null,
      // property_upgrades has no completion-date column — created_at is the
      // only timestamp, so it is surfaced as the date the upgrade was RECORDED.
      // The narrative says "recorded", not "completed", for exactly this reason.
      completedOn: r.created_at ? String(r.created_at).slice(0, 10) : null,
    })
  }
  return upgrades
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE SELLER INTAKE (wave 158, lane 158E). Owner ruling 2026-12-03, verbatim: "when making this listing appointment, one of
// the questions should be asked if the seller could tell what upgrades they did why owning the property and any other
// questions that could help personalize the presentation and/or cma."
//
// WHY HERE (orphan doctrine §1 + the full app import budget, common brief rule 9): this module is already THE reader of
// seller-reported upgrades for the CMA, the builder and the cma-presentation actions. The intake is the missing WRITER half
// for a seller who has no listing row yet (property_upgrades is listing-keyed) — so it extends this survivor rather than
// opening a new module on the app graph.
//
// ONE SOURCE FOR EVERY CONSUMER: the two upgrade stores (property_upgrades for a listing, seller_intakes for a booked seller)
// are read through ONE function — readSellerIntakeFacts below — by the builder, the CMA, the chapters and (lane 158H) the
// printed kit. Nothing else may read either store for "what did the seller do to the home".
//
// ONE function, ONE event from every door: openSellerIntakeForBooking is called by the ONE trigger every booking door already
// calls (lib/workflow-orchestrator/chains/listing-appt-prep.ts fireListingAppointmentSetForBooking) — seller self-booking,
// the agent's calendar, the AI ISA / voice, staff and the cron safety net reach it by construction, never by a copy.
// Store: public.seller_intakes (m1241 — the integrator applies it). Every answer carries who said it, when and through
// which door; an agent's edit is attributed and keeps the seller's words in history. Nothing is pre-filled.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** Minimal client shape (the service client in production, the in-memory stand-in in the proof). */
type IntakeDb = { from: (t: string) => any }

export const SELLER_INTAKE_DOORS = ["seller_self_booking", "agent_calendar", "ai_isa", "staff", "portal", "cron_safety_net"] as const
export type SellerIntakeDoor = (typeof SELLER_INTAKE_DOORS)[number]

/**
 * PURE — the booking door a trigger `origin` names, in the intake's one vocabulary (m1241 CHECK). An unknown origin is
 * `staff` (a person inside the tenant booked it), never a guess that it was the seller.
 * @proofSeam scripts/wave158-e-guard.ts calls sellerIntakeDoorForOrigin directly on fixture inputs; production caller in this file: openSellerIntakeForBooking.
 */
export function sellerIntakeDoorForOrigin(origin: string | null | undefined): SellerIntakeDoor {
  const o = String(origin ?? "").toLowerCase()
  if (o === "seller_self_booking" || o.startsWith("home_value")) return "seller_self_booking"
  if (o === "agent_calendar" || o.startsWith("calendar")) return "agent_calendar"
  if (o.startsWith("ai_isa") || o.includes("voice") || o.startsWith("isa")) return "ai_isa"
  if (o === "cron_safety_net") return "cron_safety_net"
  if (o.startsWith("portal")) return "portal"
  return "staff"
}

export type SellerIntakeSpeaker = "seller" | "agent" | "staff" | "ai_isa"

export type SellerIntakeQuestionKey =
  | "upgrades" | "roof_year" | "hvac_year" | "repairs_needed" | "preferred_timing" | "sale_goals"
  | "next_home_secured" | "home_strengths" | "biggest_worry" | "access_hoa" | "delivery_preference"
  // WAVE 159 (lane 159D — directive: "ask the seller about upgrades and when they were made, receipts, roof/HVAC/windows, unusual
  // features, concerns, timeline, next home, buyer constraints, best story of the home, objections and preferred viewing format").
  // Measured at a695bfb14: windows, unusual features, buyer constraints, the home's story, likely objections and the viewing format
  // were never asked by any door. Same store, same provenance, same correction path — six more optional questions.
  | "windows_year" | "unusual_features" | "buyer_constraints" | "home_story" | "likely_objections" | "showing_preference"

export interface SellerIntakeQuestion {
  key: SellerIntakeQuestionKey
  /** The question, in the seller's words — them-first, plain, never presumptuous. */
  ask: string
  /** Why we ask (shown under the question): what it changes FOR THEM. */
  why: string
  kind: "upgrades" | "year" | "text" | "choice" | "delivery"
  choices?: readonly string[]
}

export const NEXT_HOME_CHOICES = ["yes", "not_yet", "not_moving_into_another_home", "prefer_not_to_say"] as const
export const DELIVERY_FORMATS = ["video", "print", "both"] as const
export const DELIVERY_CHANNELS = ["email", "text", "mail", "in_person"] as const

/**
 * THE QUESTIONS — every one optional. Order is the order a seller sees them (progressive: one at a time on a phone).
 * Timing uses the CRM's one timeline vocabulary (constants/crm-standards.ts STANDARD_TIMELINES — buckets, never 30/60/90).
 * "What would make this a success" is asked in their words and stored as said; nothing is ever inferred from it.
 */
export const SELLER_INTAKE_QUESTIONS: readonly SellerIntakeQuestion[] = Object.freeze([
  { key: "upgrades", kind: "upgrades", ask: "What have you updated or improved while you've owned the home? Roughly when, roughly what it cost, and any receipts or photos you have.", why: "Your updates are described in your market analysis and your plan in your own words. We never put a dollar value on them unless an appraiser supports it." },
  { key: "roof_year", kind: "year", ask: "About what year was the roof put on?", why: "Buyers' inspectors look at the roof first. Knowing its age lets us plan for their questions before they come up." },
  { key: "hvac_year", kind: "year", ask: "About what year were the heating and air-conditioning systems installed?", why: "Like the roof, it shapes what we suggest you do, or don't need to do, before listing." },
  { key: "windows_year", kind: "year", ask: "About what year were the windows last replaced?", why: "Windows are one of the first things buyers ask about after the roof and the heating and air." },
  { key: "unusual_features", kind: "text", ask: "Is there anything about the home a buyer wouldn't expect — a feature, a room, the lot, something you added?", why: "What makes your home different is what we build the marketing around." },
  { key: "home_story", kind: "text", ask: "What's the best story about living in this home?", why: "A true story told in your words sells a home better than any adjective. We only use it if you say so." },
  { key: "repairs_needed", kind: "text", ask: "Is there anything you know still needs fixing?", why: "So we can talk through fix-or-disclose with you, and nothing surprises you later." },
  { key: "preferred_timing", kind: "choice", choices: STANDARD_TIMELINES, ask: "When would you ideally like to move?", why: "Your timing sets the pace of the plan." },
  { key: "sale_goals", kind: "text", ask: "What would make this sale a success for you?", why: "Your plan is built around what matters to you. Share only what you're comfortable sharing." },
  { key: "next_home_secured", kind: "choice", choices: NEXT_HOME_CHOICES, ask: "Do you already have your next home lined up?", why: "It changes how we schedule the sale. 'Prefer not to say' is a fine answer." },
  { key: "home_strengths", kind: "text", ask: "What do you love most about the home?", why: "Owners notice what buyers miss. We lead with it." },
  { key: "biggest_worry", kind: "text", ask: "What's your biggest worry about selling?", why: "We answer it directly, before and at our meeting." },
  { key: "likely_objections", kind: "text", ask: "What do you think a buyer might hesitate over?", why: "We plan the answer before a buyer raises it, so it never becomes a reason to walk away." },
  { key: "buyer_constraints", kind: "text", ask: "Anything a buyer would need to work around — a closing date, staying on after closing, items that stay or go?", why: "Terms that suit you go into the plan from the start, not at the last minute." },
  { key: "showing_preference", kind: "text", ask: "How would you prefer buyers see the home — private showings, open houses, a video walk-through first, or a mix?", why: "Your plan is built around how you want to live while the home is for sale." },
  { key: "access_hoa", kind: "text", ask: "Anything we should know about getting in, pets, or a homeowners' association?", why: "So showings and paperwork go smoothly." },
  { key: "delivery_preference", kind: "delivery", ask: "How would you like to receive things from us — short videos, printed pages, or both — and by which channel?", why: "We send what's useful to you, the way you prefer." },
])

const QUESTION_KEYS = new Set<string>(SELLER_INTAKE_QUESTIONS.map((q) => q.key))
const MAX_TEXT = 1000
const MAX_UPGRADES = 25
const MAX_PROOF = 10

export interface IntakeUpgrade { what: string; when: string | null; cost: number | null; proof: string[] }
export interface IntakeDelivery { format: (typeof DELIVERY_FORMATS)[number] | null; channel: (typeof DELIVERY_CHANNELS)[number] | null }
export type SellerIntakeValue = IntakeUpgrade[] | number | "not_sure" | string | IntakeDelivery

export interface StoredAnswer {
  value: SellerIntakeValue
  said_by: SellerIntakeSpeaker
  said_by_user_id: string | null
  door: SellerIntakeDoor
  at: string
  history?: Array<Omit<StoredAnswer, "history">>
}
export type StoredAnswers = Partial<Record<SellerIntakeQuestionKey, StoredAnswer>>

const clip = (s: unknown, n = MAX_TEXT): string | null => {
  if (typeof s !== "string") return null
  const t = s.replace(/\s+/g, " ").trim()
  return t ? t.slice(0, n) : null
}

/**
 * PURE — the ONE validator for a seller-intake submission, from any door. Only the known question keys are kept; every other
 * key (a model- or body-proposed brokerage, payee, amount, recipient, status, provenance…) is DROPPED and named, so nothing a
 * caller sends can set tenant, authority or who-said-it — those come from the row and the gated actor, never the payload.
 * A blank answer is "not answered" (dropped), never stored as a fact. `upgrades: []` is the seller saying "none".
 * @proofSeam scripts/wave158-e-guard.ts calls validateSellerIntakeAnswers directly on fixture inputs; production caller in this file: recordSellerIntakeAnswers.
 */
export function validateSellerIntakeAnswers(raw: unknown, opts: { now?: Date } = {}): { ok: true; answers: Partial<Record<SellerIntakeQuestionKey, SellerIntakeValue>>; dropped: string[] } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "The answers could not be read. Please try again." }
  const out: Partial<Record<SellerIntakeQuestionKey, SellerIntakeValue>> = {}
  const dropped: string[] = []
  const thisYear = (opts.now ?? new Date()).getUTCFullYear()
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!QUESTION_KEYS.has(k)) { dropped.push(k); continue }
    const key = k as SellerIntakeQuestionKey
    if (key === "upgrades") {
      if (!Array.isArray(v)) { dropped.push(k); continue }
      const list: IntakeUpgrade[] = []
      for (const item of v.slice(0, MAX_UPGRADES)) {
        if (!item || typeof item !== "object") continue
        const it = item as Record<string, unknown>
        const what = clip(it.what, 300)
        if (!what) continue
        const costN = typeof it.cost === "number" ? it.cost : typeof it.cost === "string" ? Number(String(it.cost).replace(/[$,\s]/g, "")) : NaN
        const proof = Array.isArray(it.proof) ? it.proof.map((p) => clip(p, 300)).filter((p): p is string => !!p).slice(0, MAX_PROOF) : []
        list.push({ what, when: clip(it.when, 40), cost: Number.isFinite(costN) && costN > 0 ? Math.round(costN) : null, proof })
      }
      out.upgrades = list
      continue
    }
    if (key === "roof_year" || key === "hvac_year" || key === "windows_year") {
      if (v === "not_sure") { out[key] = "not_sure"; continue }
      const y = typeof v === "number" ? v : typeof v === "string" ? Number(v.trim()) : NaN
      if (Number.isInteger(y) && y >= 1900 && y <= thisYear) out[key] = y
      else dropped.push(k)
      continue
    }
    if (key === "preferred_timing") {
      if (typeof v === "string" && (STANDARD_TIMELINES as readonly string[]).includes(v)) out[key] = v as StandardTimeline
      else dropped.push(k)
      continue
    }
    if (key === "next_home_secured") {
      if (typeof v === "string" && (NEXT_HOME_CHOICES as readonly string[]).includes(v)) out[key] = v
      else dropped.push(k)
      continue
    }
    if (key === "delivery_preference") {
      const d = v && typeof v === "object" ? (v as Record<string, unknown>) : {}
      const format = typeof d.format === "string" && (DELIVERY_FORMATS as readonly string[]).includes(d.format) ? (d.format as IntakeDelivery["format"]) : null
      const channel = typeof d.channel === "string" && (DELIVERY_CHANNELS as readonly string[]).includes(d.channel) ? (d.channel as IntakeDelivery["channel"]) : null
      if (format || channel) out[key] = { format, channel }
      else dropped.push(k)
      continue
    }
    const text = clip(v)
    if (text) out[key] = text
    else dropped.push(k)
  }
  return { ok: true, answers: out, dropped }
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex")

export interface SellerIntakeRow {
  id: string; brokerage_id: string; contact_id: string; calendar_event_id: string | null; listing_id: string | null
  agent_user_id: string | null; status: string; opened_door: string; answers: StoredAnswers | null
  requests: Array<{ calendar_event_id: string | null; door: string; at: string }> | null; deferred_at: string | null; created_at?: string | null
}
const INTAKE_COLS = "id, brokerage_id, contact_id, calendar_event_id, listing_id, agent_user_id, status, opened_door, answers, requests, deferred_at, created_at"

export type OpenSellerIntakeResult =
  | { ok: true; status: "opened" | "reused"; intakeId: string; door: SellerIntakeDoor; sellerToken: string | null }
  | { ok: false; reason: string }

/**
 * THE ONE OPENER — called by fireListingAppointmentSetForBooking for every booking it resolves (any door). One OPEN intake per
 * seller per tenant: a second booking or a reschedule REUSES it and appends the ask to `requests` (the receipt: which door
 * asked, when, for which booking) — the seller is never asked twice and no second seller record is created (the contact is
 * the booking's own, resolved inside the tenant by the trigger). Tenant and contact come from the resolved booking row,
 * never from a body. Never throws; a refused read/write is returned in words (a booking is never undone by the intake).
 */
export async function openSellerIntakeForBooking(svc: IntakeDb, p: {
  brokerageId: string; contactId: string; calendarEventId: string | null; listingId: string | null
  agentUserId: string | null; origin: string; now?: Date
}): Promise<OpenSellerIntakeResult> {
  try {
    if (!p.brokerageId || !p.contactId) return { ok: false, reason: "no tenant or seller on the booking — no intake opened" }
    const door = sellerIntakeDoorForOrigin(p.origin)
    const at = (p.now ?? new Date()).toISOString()
    const ask = { calendar_event_id: p.calendarEventId, door, at }
    const readOpen = async () => svc.from("seller_intakes").select(INTAKE_COLS)
      .eq("brokerage_id", p.brokerageId).eq("contact_id", p.contactId).neq("status", "closed").limit(1)
    const { data, error } = await readOpen()
    if (error) return { ok: false, reason: `seller intake unreadable: ${error.message}` }
    let row = ((data ?? []) as SellerIntakeRow[])[0] ?? null
    if (!row) {
      const token = randomBytes(24).toString("base64url")
      const ins = await svc.from("seller_intakes").insert({
        brokerage_id: p.brokerageId, contact_id: p.contactId, calendar_event_id: p.calendarEventId, listing_id: p.listingId,
        agent_user_id: p.agentUserId, status: "requested", opened_door: door, answers: {}, requests: [ask],
        seller_token_hash: sha256(token), created_at: at, updated_at: at,
      }).select("id").single()
      if (!ins.error && ins.data?.id) return { ok: true, status: "opened", intakeId: String(ins.data.id), door, sellerToken: token }
      if (ins.error && !/23505|duplicate key/i.test(`${ins.error.code ?? ""} ${ins.error.message ?? ""}`)) return { ok: false, reason: `seller intake not opened: ${ins.error.message}` }
      const again = await readOpen()
      if (again.error) return { ok: false, reason: `seller intake re-read refused: ${again.error.message}` }
      row = ((again.data ?? []) as SellerIntakeRow[])[0] ?? null
      if (!row) return { ok: false, reason: "seller intake neither opened nor readable" }
    }
    const requests = Array.isArray(row.requests) ? row.requests : []
    const already = p.calendarEventId != null && requests.some((r) => r.calendar_event_id === p.calendarEventId)
    if (!already || row.calendar_event_id !== p.calendarEventId || (!row.listing_id && p.listingId)) {
      const patch: Record<string, unknown> = { updated_at: at }
      if (!already) patch.requests = [...requests, ask]
      if (p.calendarEventId) patch.calendar_event_id = p.calendarEventId
      if (!row.listing_id && p.listingId) patch.listing_id = p.listingId
      const up = await svc.from("seller_intakes").update(patch).eq("id", row.id).eq("brokerage_id", p.brokerageId).select("id")
      if (up.error) return { ok: false, reason: `seller intake not updated: ${up.error.message}` }
    }
    return { ok: true, status: "reused", intakeId: row.id, door, sellerToken: null }
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) }
  }
}

/** Which intake a write targets: the seller by their bearer token, or a gated person/manager by id INSIDE their tenant. */
export type IntakeTarget = { sellerToken: string } | { brokerageId: string; intakeId: string }

async function resolveIntakeTarget(svc: IntakeDb, t: IntakeTarget): Promise<{ ok: true; row: SellerIntakeRow } | { ok: false; reason: string }> {
  const q = svc.from("seller_intakes").select(INTAKE_COLS)
  // Named `intakeRows` / `intake`, not `data` / `row`: this file also reads property_upgrades into a `data` and loops it as `row`,
  // and the vocabulary guard follows row variables BY NAME — a shared name made it judge this seller_intakes status against
  // property_upgrades' CHECK, which has no "closed".
  const { data: intakeRows, error } = "sellerToken" in t
    ? await q.eq("seller_token_hash", sha256(String(t.sellerToken ?? ""))).limit(1)
    : await q.eq("id", t.intakeId).eq("brokerage_id", t.brokerageId).limit(1)
  if (error) return { ok: false, reason: `This form can't be opened right now (${error.message}). Please try again later.` }
  const intake = ((intakeRows ?? []) as SellerIntakeRow[])[0] ?? null
  // One neutral refusal for a wrong token, another tenant's id and a closed intake — no existence oracle.
  if (!intake || intake.status === "closed") return { ok: false, reason: "This link is no longer active. Please contact your agent." }
  return { ok: true, row: intake }
}

/** The seller's form for a bearer token: the questions and which ones are already answered (never another seller's answers). */
export async function sellerIntakeFormForToken(svc: IntakeDb, token: string): Promise<{ ok: true; questions: SellerIntakeQuestion[]; answered: string[] } | { ok: false; reason: string }> {
  const t = await resolveIntakeTarget(svc, { sellerToken: token })
  if (!t.ok) return t
  return { ok: true, questions: SELLER_INTAKE_QUESTIONS.map((q) => ({ ...q })), answered: Object.keys(t.row.answers ?? {}) }
}

/**
 * WAVE 158 (158E second follow-up, LAW 5): the tenant + intake a seller's bearer token PROVES — so the public door can open its
 * ledger receipt on the tenant the row resolves to (never one from the request) BEFORE the write runs. Same neutral refusal as
 * every other token read.
 */
export async function sellerIntakeScopeForToken(svc: IntakeDb, token: string): Promise<{ ok: true; intakeId: string; brokerageId: string; status: string } | { ok: false; reason: string }> {
  const t = await resolveIntakeTarget(svc, { sellerToken: token })
  if (!t.ok) return t
  return { ok: true, intakeId: t.row.id, brokerageId: t.row.brokerage_id, status: t.row.status }
}

function intakeStatusFor(answers: StoredAnswers): "partial" | "complete" {
  return SELLER_INTAKE_QUESTIONS.every((q) => answers[q.key] !== undefined) ? "complete" : "partial"
}

export type RecordIntakeResult = { ok: true; intakeId: string; recorded: SellerIntakeQuestionKey[]; dropped: string[]; status: string } | { ok: false; reason: string }

/**
 * Record answers — the seller (bearer token) or a gated agent/staff/ISA (id inside their tenant). Each answer is stored with
 * who said it, when and through which door; an edit pushes the previous answer (with ITS provenance) onto `history`, so an
 * agent's correction is attributed and the seller's words are never lost. A seller-token write is always `seller`; an
 * id-addressed write can never claim to be the seller.
 */
export async function recordSellerIntakeAnswers(svc: IntakeDb, p: {
  target: IntakeTarget; speaker: SellerIntakeSpeaker; speakerUserId: string | null; door: SellerIntakeDoor; answers: unknown; now?: Date
}): Promise<RecordIntakeResult> {
  const speaker: SellerIntakeSpeaker = "sellerToken" in p.target ? "seller" : p.speaker === "seller" ? "staff" : p.speaker
  if (speaker !== "seller" && speaker !== "ai_isa" && !p.speakerUserId) return { ok: false, reason: "Sign in to edit the seller's answers." }
  const v = validateSellerIntakeAnswers(p.answers, { now: p.now })
  if (!v.ok) return { ok: false, reason: v.error }
  const t = await resolveIntakeTarget(svc, p.target)
  if (!t.ok) return t
  const at = (p.now ?? new Date()).toISOString()
  const prev: StoredAnswers = { ...((t.row.answers ?? {}) as StoredAnswers) }
  const recorded: SellerIntakeQuestionKey[] = []
  for (const [k, value] of Object.entries(v.answers) as Array<[SellerIntakeQuestionKey, SellerIntakeValue]>) {
    const old = prev[k]
    const history = old ? [...(old.history ?? []), { value: old.value, said_by: old.said_by, said_by_user_id: old.said_by_user_id, door: old.door, at: old.at }] : []
    prev[k] = { value, said_by: speaker, said_by_user_id: speaker === "seller" ? null : p.speakerUserId, door: p.door, at, ...(history.length ? { history } : {}) }
    recorded.push(k)
  }
  if (!recorded.length) return { ok: true, intakeId: t.row.id, recorded, dropped: v.dropped, status: t.row.status }
  const status = intakeStatusFor(prev)
  const up = await svc.from("seller_intakes").update({ answers: prev, status, updated_at: at })
    .eq("id", t.row.id).eq("brokerage_id", t.row.brokerage_id).select("id")
  if (up.error) return { ok: false, reason: `Your answers weren't saved (${up.error.message}). Please try again.` }
  if (!Array.isArray(up.data) || up.data.length !== 1) return { ok: false, reason: "Your answers weren't saved. Please try again." }
  // WAVE 159 (round Y, Y1B — G159-N03): a late answer lays the booking's kit out again → a NEW, UNAPPROVED deck version; chapters
  // built from it hold until a person approves it. The answers are saved either way: a refused re-layout is logged, never thrown.
  try {
    const { reassembleKitAfterSellerIntake } = await import("@/lib/listing-presentation/meeting-kit")
    const k = await reassembleKitAfterSellerIntake(svc, { brokerageId: t.row.brokerage_id, contactId: t.row.contact_id ?? null, calendarEventId: t.row.calendar_event_id ?? null }, { now: p.now })
    if (!k.ok) console.warn("[seller-intake] kit not re-laid-out after the answers:", k.error)
    else for (const r of k.refused) console.warn("[seller-intake] kit piece refused after the answers:", r)
  } catch (e) { console.warn("[seller-intake] kit re-layout failed after the answers:", (e as Error)?.message ?? e) }
  return { ok: true, intakeId: t.row.id, recorded, dropped: v.dropped, status }
}

/** "I'll send this later" — recorded, never nagged: the intake stays open and nothing is assumed from the silence. */
export async function deferSellerIntake(svc: IntakeDb, p: { target: IntakeTarget; now?: Date }): Promise<{ ok: true; intakeId: string } | { ok: false; reason: string }> {
  const t = await resolveIntakeTarget(svc, p.target)
  if (!t.ok) return t
  const at = (p.now ?? new Date()).toISOString()
  const answered = Object.keys(t.row.answers ?? {}).length > 0
  const up = await svc.from("seller_intakes").update({ status: answered ? t.row.status : "deferred", deferred_at: at, updated_at: at })
    .eq("id", t.row.id).eq("brokerage_id", t.row.brokerage_id).select("id")
  if (up.error) return { ok: false, reason: `That wasn't saved (${up.error.message}).` }
  // A DELETE/UPDATE that matches nothing also resolves (CLAUDE.md §3) — count it, or a receipt says "deferred" for nothing.
  if (!Array.isArray(up.data) || up.data.length !== 1) return { ok: false, reason: "That wasn't saved. Please try again." }
  return { ok: true, intakeId: t.row.id }
}

/** A new seller link (the old one stops working) — for the agent to resend. Returns the token once; only its hash is stored. */
export async function rotateSellerIntakeLink(svc: IntakeDb, p: { brokerageId: string; intakeId: string }): Promise<{ ok: true; sellerToken: string } | { ok: false; reason: string }> {
  const token = randomBytes(24).toString("base64url")
  const up = await svc.from("seller_intakes").update({ seller_token_hash: sha256(token), updated_at: new Date().toISOString() })
    .eq("id", p.intakeId).eq("brokerage_id", p.brokerageId).neq("status", "closed").select("id")
  if (up.error) return { ok: false, reason: up.error.message }
  if (!Array.isArray(up.data) || up.data.length !== 1) return { ok: false, reason: "No open intake for that seller in your brokerage." }
  return { ok: true, sellerToken: token }
}

/** The seller's open intake inside a tenant (null = none asked yet). A refused read is an error, never "no intake". */
export async function readSellerIntake(svc: IntakeDb, p: { brokerageId: string; contactId: string }): Promise<{ ok: true; intake: SellerIntakeRow | null } | { ok: false; reason: string }> {
  const { data, error } = await svc.from("seller_intakes").select(INTAKE_COLS)
    .eq("brokerage_id", p.brokerageId).eq("contact_id", p.contactId).neq("status", "closed").limit(1)
  if (error) return { ok: false, reason: error.message }
  return { ok: true, intake: ((data ?? []) as SellerIntakeRow[])[0] ?? null }
}

const DOOR_WORDS: Record<SellerIntakeDoor, string> = {
  seller_self_booking: "when booking online", agent_calendar: "to the agent at booking", ai_isa: "to the assistant on the booking call",
  staff: "to the office at booking", portal: "in the seller portal", cron_safety_net: "at booking",
}
const SPEAKER_WORDS: Record<SellerIntakeSpeaker, string> = { seller: "the seller", agent: "the agent", staff: "the office", ai_isa: "the AI assistant" }

/** PURE — "the seller, when booking online, 2026-12-03" (an agent's correction says so). */
export function describeAnswerSource(a: Pick<StoredAnswer, "said_by" | "door" | "at" | "history">): string {
  const edited = a.said_by !== "seller" && (a.history ?? []).some((h) => h.said_by === "seller")
  return `${SPEAKER_WORDS[a.said_by] ?? a.said_by}${edited ? " (correcting the seller's answer)" : ""}, ${DOOR_WORDS[a.door] ?? a.door}, ${String(a.at).slice(0, 10)}`
}

/** PURE — the intake's upgrades as SellerUpgrade[] for the CMA engine: description + when + source. [] when unanswered or "none". */
function sellerStatedUpgradesFromIntake(answers: StoredAnswers | null | undefined): SellerUpgrade[] {
  const a = answers?.upgrades
  if (!a || !Array.isArray(a.value)) return []
  const src = describeAnswerSource(a)
  return (a.value as IntakeUpgrade[]).map((u) => ({ description: u.what, estimatedCost: u.cost, completedOn: u.when, source: src }))
}

export interface SellerIntakeFacts {
  /** The seller's intake answers with provenance (null = no intake asked / not readable). */
  answers: StoredAnswers | null
  intakeStatus: string | null
  /** THE ONE upgrade list: the listing's recorded upgrades (property_upgrades) + the intake's, de-duplicated by description. */
  upgrades: SellerUpgrade[]
  /** "seller_upgrades" | "no_upgrades" | "not_answered" — whether ANY store says the seller named updates, said none, or was not asked. */
  upgradesBasis: SellerPrepPlan["basis"]
  /** Refusals on the way (an unreadable store is "not told", said here — never silently empty). */
  unreadable: string[]
}

/**
 * THE ONE READ (lane 158H reads the printed kit through this; the builder, the CMA and the chapters read it today).
 * The two stores that hold "what did the seller do to the home" — property_upgrades (listing-keyed, the voice/admin
 * logUpgrade writer) and seller_intakes (contact-keyed, every booking door) — are read HERE and nowhere else for that
 * question, so the printed intake, the deck, the CMA and the chapters cannot disagree (the integrator's finding: the
 * printed intake said "None recorded yet" while the deck listed a kitchen and a roof). Tenant-pinned on every read.
 */
export async function readSellerIntakeFacts(p: { brokerageId: string; listingId?: string | null; contactId?: string | null }, svc?: IntakeDb): Promise<SellerIntakeFacts> {
  const db = svc ?? createServiceClient()
  const unreadable: string[] = []
  let listed: SellerUpgrade[] = []
  if (p.listingId && p.brokerageId) {
    const { data, error } = await db.from("property_upgrades").select("upgrade_description, estimated_cost, status, created_at")
      .eq("brokerage_id", p.brokerageId).eq("listing_id", p.listingId).in("status", ["completed", "approved"])
    if (error) unreadable.push(`recorded upgrades: ${error.message}`)
    else listed = ((data ?? []) as Array<Record<string, any>>).map((r) => ({
      description: String(r.upgrade_description ?? "").trim(),
      estimatedCost: r.estimated_cost != null && Number(r.estimated_cost) > 0 ? Number(r.estimated_cost) : null,
      completedOn: r.created_at ? String(r.created_at).slice(0, 10) : null,
      source: `recorded on the listing${r.created_at ? `, ${String(r.created_at).slice(0, 10)}` : ""}`,
    })).filter((u) => u.description)
  }
  let answers: StoredAnswers | null = null, intakeStatus: string | null = null
  if (p.contactId && p.brokerageId) {
    const r = await readSellerIntake(db, { brokerageId: p.brokerageId, contactId: p.contactId })
    if (!r.ok) unreadable.push(`seller intake: ${r.reason}`)
    else { answers = (r.intake?.answers ?? null) as StoredAnswers | null; intakeStatus = r.intake?.status ?? null }
  }
  const stated = sellerStatedUpgradesFromIntake(answers)
  const seen = new Set(listed.map((u) => u.description.toLowerCase()))
  const upgrades = [...listed, ...stated.filter((u) => !seen.has(u.description.toLowerCase()))]
  const saidNone = Array.isArray(answers?.upgrades?.value) && (answers!.upgrades!.value as unknown[]).length === 0
  const upgradesBasis: SellerPrepPlan["basis"] = upgrades.length > 0 ? "seller_upgrades" : saidNone ? "no_upgrades" : "not_answered"
  return { answers, intakeStatus, upgrades, upgradesBasis, unreadable }
}

// TOMBSTONE (wave 158, lane 158E second follow-up — CLAUDE.md §1 case 1): loadSellerStatedUpgrades(p, svc) lived here, a wrapper
// that returned readSellerIntakeFacts(p).upgrades and logged each unreadable store. It had no caller: its intended reader, the CMA,
// already reads the one read directly. SURVIVOR: lib/workflow-orchestrator/chains/listing-appt-prep.ts:298 (the CMA step's
// readSellerIntakeFacts call); the one thing it had that the survivor lacked — saying a refused store out loud — was merged there
// first (:301). The meeting kit (lib/listing-presentation/meeting-kit.ts:285) and the appraiser packet read the same function.

/**
 * PURE — the seller's stated facts as CITATIONS for the CMA narrative and the presentation, appended deterministically (never
 * model-written): each line names who said it, through which door and when, and says it is not independently verified. NO
 * dollar figure is printed — not the seller-stated cost, and never a value or a "price increase" (an update is valued only
 * with appraiser-supported evidence, which this intake does not hold; CLAUDE.md §5).
 */
export function sellerStatedFactLines(facts: Pick<SellerIntakeFacts, "answers" | "upgrades" | "upgradesBasis">): string[] {
  const a = facts.answers ?? {}
  const lines: string[] = []
  if (facts.upgradesBasis === "no_upgrades") lines.push(`Seller-stated (${describeAnswerSource(a.upgrades!)}): no updates since buying the home.`)
  for (const u of facts.upgrades) {
    lines.push(`Seller-stated update (${u.source ?? "the seller"}): ${u.description}${u.completedOn ? ` — ${u.completedOn}` : ""}. Not independently verified; no dollar value is assigned to it.`)
  }
  for (const [k, label] of [["roof_year", "Roof installed"], ["hvac_year", "Heating/air installed"], ["windows_year", "Windows replaced"]] as const) {
    const s = a[k]
    if (s) lines.push(`Seller-stated (${describeAnswerSource(s)}): ${label} ${s.value === "not_sure" ? "— year not known" : `about ${s.value}`}.`)
  }
  if (a.repairs_needed) lines.push(`Seller-stated repairs still needed (${describeAnswerSource(a.repairs_needed)}): ${String(a.repairs_needed.value)}.`)
  return lines
}

export interface SellerPrepItem { title: string; why: string; basis: string }
export interface SellerPrepPlan { basis: "seller_upgrades" | "no_upgrades" | "not_answered"; items: SellerPrepItem[] }

/**
 * PURE — what we suggest the seller does before listing, BUILT ON WHAT THEY TOLD US (T07/T08/T21). Three genuinely different
 * plans, never one text with a blank:
 *   · they named updates   → evidence for each update (receipts, permits, warranties, photos) and how it is shown;
 *   · they said "none"     → condition-first steps from their roof/HVAC age and the repairs they named, and presentation;
 *   · not answered yet     → the one question that most changes the plan, asked again — nothing assumed.
 * No price, no value, no "adds $X": every item cites the answer it rests on. `now` is the caller's clock (system-age math).
 */
export type SellerWorryTheme = "showings" | "timing" | "price" | "condition"
const WORRY_THEMES: ReadonlyArray<[SellerWorryTheme, RegExp]> = [
  ["showings", /\b(showings?|show(?:ing)? the (?:house|home)|strangers?|privacy|dogs?|cats?|pets?|open houses?|lockbox|keep(?:ing)? (?:it|the house|the home) (?:clean|tidy))\b/i],
  ["timing", /\b(timing|time ?line|when to (?:sell|move|list)|mov(?:e|ing)|closing date|next (?:home|house|place)|buy(?:ing)? first|sell(?:ing)? first|overlap|two mortgages|temporary housing|relocat\w*)\b/i],
  ["price", /\b(price|pricing|priced|value|worth|money|equity|under ?pric\w*|low ?ball\w*|appraisal|net|proceeds|break even)\b/i],
  ["condition", /\b(repairs?|condition|inspection|inspector|roof|foundation|old (?:house|home)|outdated|dated|fix(?:es|ing)?|leaks?|mold|termites?)\b/i],
]
/**
 * PURE (wave 159, ZD2 — RA09): the THEMES in the seller's own stated worry, in the order they appear. The words are never echoed —
 * a theme drives what we suggest and which chapter comes first (section-drip sellerChapterOrder), so the seller's phrasing (which
 * may carry a figure) never has to be quoted to be honoured.
 */
export function sellerWorryThemes(text: string | null | undefined): SellerWorryTheme[] {
  const t = typeof text === "string" ? text : ""
  if (t.trim().length < 3) return []
  return WORRY_THEMES.map(([k, re]) => [k, t.search(re)] as const).filter(([, at]) => at >= 0).sort((x, y) => x[1] - y[1]).map(([k]) => k)
}

/** What the property record says that changes the prep (the deck's title slide propertyFacts, or the kit's record). */
export interface SellerPrepProperty { yearBuilt?: number | null }

export function sellerPrepRecommendations(facts: Pick<SellerIntakeFacts, "answers" | "upgrades" | "upgradesBasis">, opts: { now?: Date; property?: SellerPrepProperty | null } = {}): SellerPrepPlan {
  const a = facts.answers ?? {}
  const year = (opts.now ?? new Date()).getUTCFullYear()
  const items: SellerPrepItem[] = []
  const age = (k: "roof_year" | "hvac_year") => { const v = a[k]?.value; return typeof v === "number" ? year - v : null }
  const roofAge = age("roof_year"), hvacAge = age("hvac_year")
  if (facts.upgradesBasis === "seller_upgrades") {
    const proofByWhat = new Map(((Array.isArray(a.upgrades?.value) ? a.upgrades!.value : []) as IntakeUpgrade[]).map((u) => [u.what.toLowerCase(), u.proof.length]))
    for (const u of facts.upgrades.slice(0, 6)) {
      const hasProof = (proofByWhat.get(u.description.toLowerCase()) ?? 0) > 0
      items.push({
        title: `Gather the paperwork for your ${u.description.toLowerCase()}${u.completedOn ? ` (${u.completedOn})` : ""}`,
        why: hasProof ? "You already have receipts or photos, so buyers can see the work as you described it." : "Receipts, permits, warranties or before-and-after photos let buyers see the work instead of taking it on trust.",
        basis: `your update: ${u.description}`,
      })
    }
    items.push({ title: "Your updates, described in your own words", why: "In the listing and in your market analysis, as facts you told us. We won't put a dollar figure on them unless an appraiser supports it.", basis: "your list of updates" })
  } else if (facts.upgradesBasis === "no_upgrades") {
    if (roofAge !== null) items.push({ title: roofAge >= 15 ? `Your roof is about ${roofAge} years old — consider a roof inspection before listing` : `Your roof is about ${roofAge} years old — keep any roof paperwork handy`, why: "Buyers' inspectors look here first; knowing first lets you decide on your terms.", basis: "your roof year" })
    if (hvacAge !== null) items.push({ title: hvacAge >= 12 ? `Your heating and air are about ${hvacAge} years old — a service visit and receipt help` : "A recent service receipt for your heating and air helps", why: "It answers a common buyer question before it is asked.", basis: "your heating/air year" })
    if (a.repairs_needed) items.push({ title: "Decide together: fix or disclose", why: `You mentioned: ${String(a.repairs_needed.value)}. We'll weigh each item with you at the meeting.`, basis: "your repairs answer" })
    items.push({ title: "Condition and presentation carry your listing", why: "With no recent updates, a clean, bright, uncluttered home and honest disclosures do the most for you. We'll walk the home with you and pick the few things worth doing.", basis: "you told us there were no updates" })
  } else {
    items.push({ title: "Tell us about any updates you've made", why: "It's the one answer that changes your plan the most: what we highlight, and what we suggest before listing.", basis: "not answered yet" })
    if (a.repairs_needed) items.push({ title: "Decide together: fix or disclose", why: `You mentioned: ${String(a.repairs_needed.value)}.`, basis: "your repairs answer" })
  }
  // WAVE 159 (ZD2 — RA09 / P16): the PROPERTY's facts and the seller's stated WORRY change the list — not one fixed prep list for
  // every seller. One item per source (the kit's gate counts a basis once): the home's age from the property record, and the
  // first theme of their biggest worry, said back as a theme (their words are never quoted, so a figure in them cannot travel).
  const built = opts.property?.yearBuilt
  if (typeof built === "number" && Number.isInteger(built) && built > 1700 && built <= year && year - built >= 30) {
    items.push(built < 1978
      ? { title: `Your home was built in ${built} — a pre-listing inspection, and the lead-based paint disclosure`, why: "A home of that age is where a buyer's inspector looks hardest, and homes built before 1978 carry a required lead-based paint disclosure. Knowing first lets you fix, disclose or plan on your terms.", basis: `the property record: built ${built}` }
      : { title: `Your home was built in ${built} — consider a pre-listing inspection`, why: "A home of that age is where a buyer's inspector looks hardest. Knowing first lets you fix, disclose or plan on your terms.", basis: `the property record: built ${built}` })
  }
  const worryTheme = sellerWorryThemes(typeof a.biggest_worry?.value === "string" ? a.biggest_worry.value : null)[0]
  const WORRY_ITEM: Record<SellerWorryTheme, Omit<SellerPrepItem, "basis">> = {
    showings: { title: "Showings on your terms", why: "You told us showings are a worry. Before the first one we agree the windows, the notice you need, and a plan for pets and valuables." },
    timing: { title: "Your move and the sale, lined up", why: "You told us the timing worries you. We work the listing date back from where you need to be, and talk through your options if the next home is not secured." },
    price: { title: "How the price is set — together, in person", why: "You told us the price worries you. We walk through the recorded sales with you at the meeting; no number is set without you." },
    condition: { title: "Know what a buyer's inspector will notice", why: "You told us the home's condition worries you. We walk it with you and decide together what to fix and what to disclose." },
  }
  if (worryTheme) items.push({ ...WORRY_ITEM[worryTheme], basis: "your biggest worry" })
  return { basis: facts.upgradesBasis, items }
}

/**
 * PURE — the few things THIS seller told us that a chapter may speak to (integrator ruling: each chapter uses at least one
 * thing this seller actually told us, or says less). Only answers the seller (or a person correcting them) gave; never a guess.
 */
export function sellerChapterFacts(facts: Pick<SellerIntakeFacts, "answers" | "upgrades" | "upgradesBasis">): {
  strengths: string | null; worry: string | null; goal: string | null; timing: string | null; nextHome: string | null
  /** Seller-stated upgrades; [] ONLY when they told us they made none; null when they have not answered. */
  upgrades: string[] | null; prefersPrint: boolean
  /** WAVE 159 (159D): the home's story, what a buyer would not expect, what may give a buyer pause, terms to work around, how the seller wants buyers to see it. */
  story: string | null; features: string | null; objections: string | null; constraints: string | null; showing: string | null
} {
  const a = facts.answers ?? {}
  const t = (k: SellerIntakeQuestionKey) => (typeof a[k]?.value === "string" ? String(a[k]!.value) : null)
  const d = a.delivery_preference?.value as IntakeDelivery | undefined
  return {
    story: t("home_story"), features: t("unusual_features"), objections: t("likely_objections"), constraints: t("buyer_constraints"), showing: t("showing_preference"),
    strengths: t("home_strengths"), worry: t("biggest_worry"), goal: t("sale_goals"),
    timing: t("preferred_timing"), nextHome: t("next_home_secured"),
    upgrades: facts.upgradesBasis === "not_answered" ? null : facts.upgrades.map((u) => u.description), prefersPrint: d?.format === "print",
  }
}

// ── WAVE 159 (lane 159D) — THE CREATIVITY GATE: "creative quality is a business gate, not word count" ──────────────────────────
// Directive: "The arbiter must refuse generic filler: at least three verifiably different, consequential seller-specific insights
// and their implications … If facts are insufficient, create a high-value shorter packet plus a request for missing information;
// never disguise missing facts with generic copy." Measured at a695bfb14: the seller's seven-part series was planned and sent the
// same seven parts whether the seller had told us ten things or nothing — the printed booklet had a personalisation threshold
// (meeting-kit evaluatePersonalisation) and the digital series had none.
//
// PURE. An INSIGHT is one dimension of THIS seller's situation (each dimension counted once — "verifiably different"), resting on
// a recorded answer with its provenance or a named market source ("with evidence"), carrying what it changes in the plan
// ("consequential"). An answer that says nothing ("n/a", "none", "not sure", one letter) is not an insight. A model never decides
// this — the dimensions are fixed and the evidence is the stored provenance. Caller: section-drip materializePresentationSections.

/** The minimum number of distinct, evidenced insights before the full series may go (directive: "at least three"). */
export const PRESELL_INSIGHT_THRESHOLD = 3
export type SellerInsightKind = "documented_updates" | "systems_age" | "timing_and_next_home" | "worry_or_objection" | "distinct_strengths" | "buyer_terms" | "showing_plan" | "market_mechanism"
export interface SellerInsight { kind: SellerInsightKind; fact: string; evidence: string; implication: string }
export interface SellerInsightVerdict {
  verdict: "full" | "shorter"
  insights: SellerInsight[]
  /** The questions whose answers would add a dimension — the missing-information request (plain English, never a key). */
  missing: string[]
  rule: string
}
/** Market facts a caller already read (counts, dates, days on market — never a price) and their named source. */
export interface SellerInsightMarket { comparableCount: number; medianDaysOnMarket: number | null; source: string | null }

const FILLER_ANSWER = /^\s*(n\/?a|na|none|no|nothing|not sure|unsure|idk|don'?t know|-+|\.+|\?+|tbd|ok|yes)\s*\.?\s*$/i
const saidText = (a: StoredAnswer | undefined): string | null => {
  if (!a) return null
  if (typeof a.value === "string") { const v = a.value.trim(); return v.length >= 3 && !FILLER_ANSWER.test(v) ? v : null }
  return null
}

export function arbitrateSellerInsights(facts: Pick<SellerIntakeFacts, "answers" | "upgrades" | "upgradesBasis">, opts: { market?: SellerInsightMarket | null; now?: Date } = {}): SellerInsightVerdict {
  const a = facts.answers ?? {}
  const out: SellerInsight[] = []
  const seen = new Set<string>()
  const push = (i: SellerInsight) => { const k = i.fact.toLowerCase().replace(/\s+/g, " ").trim(); if (seen.has(k)) return; seen.add(k); out.push(i) }
  const first = (...ks: SellerIntakeQuestionKey[]): { text: string; answer: StoredAnswer } | null => {
    for (const k of ks) { const t = saidText(a[k]); if (t) return { text: t, answer: a[k]! } }
    return null
  }
  if (facts.upgradesBasis === "seller_upgrades" && facts.upgrades.length) {
    const dated = facts.upgrades.filter((u) => u.completedOn)
    push({ kind: "documented_updates", fact: facts.upgrades.slice(0, 3).map((u) => `${u.description}${u.completedOn ? ` (${u.completedOn})` : ""}`).join("; "), evidence: facts.upgrades[0].source ?? "the seller", implication: dated.length ? "The marketing leads with this work, shown with its paperwork, and the comparison adjusts for it." : "The marketing names this work; dates and receipts would let buyers see it instead of taking it on trust." })
  }
  const year = (opts.now ?? new Date()).getUTCFullYear()
  const systems = (["roof_year", "hvac_year", "windows_year"] as const).filter((k) => typeof a[k]?.value === "number")
  if (systems.length) {
    const words: Record<string, string> = { roof_year: "roof", hvac_year: "heating and air", windows_year: "windows" }
    push({ kind: "systems_age", fact: systems.map((k) => `${words[k]} about ${year - Number(a[k]!.value)} years old`).join(", "), evidence: describeAnswerSource(a[systems[0]]!), implication: "It decides what a buyer's inspector looks at first, and whether a pre-listing inspection or a service receipt is worth it for you." })
  }
  // The two CHOICE answers are read as their choice (a "yes" is an answer here, never filler); "prefer not to say" adds nothing.
  const NEXT_HOME_WORDS: Record<string, string> = { yes: "next home already lined up", not_yet: "next home not lined up yet", not_moving_into_another_home: "not moving into another home" }
  const tl = typeof a.preferred_timing?.value === "string" ? `wants to move in ${String(a.preferred_timing.value).replace(/_/g, " ")}` : null
  const nh = typeof a.next_home_secured?.value === "string" ? NEXT_HOME_WORDS[String(a.next_home_secured.value)] ?? null : null
  if (tl || nh) push({ kind: "timing_and_next_home", fact: [tl, nh].filter(Boolean).join("; "), evidence: describeAnswerSource((tl ? a.preferred_timing : a.next_home_secured)!), implication: "It sets the launch date, the closing window and whether to ask for time to stay on after closing." })
  const worry = first("biggest_worry", "likely_objections")
  if (worry) push({ kind: "worry_or_objection", fact: worry.text, evidence: describeAnswerSource(worry.answer), implication: "We answer it in the plan before a buyer or the process raises it." })
  const strength = first("home_story", "unusual_features", "home_strengths")
  if (strength) push({ kind: "distinct_strengths", fact: strength.text, evidence: describeAnswerSource(strength.answer), implication: "The photos, the video walk-through and the first line of the listing are built around it." })
  const terms = first("buyer_constraints")
  if (terms) push({ kind: "buyer_terms", fact: terms.text, evidence: describeAnswerSource(terms.answer), implication: "These terms go into the offer instructions from day one, so no buyer is surprised at the end." })
  const showing = first("showing_preference")
  if (showing) push({ kind: "showing_plan", fact: showing.text, evidence: describeAnswerSource(showing.answer), implication: "The showing schedule is built around how you want to live while the home is for sale." })
  const m = opts.market
  if (m && m.comparableCount >= 3 && m.source) push({ kind: "market_mechanism", fact: `${m.comparableCount} comparable sales near you${m.medianDaysOnMarket !== null ? `, typically ${m.medianDaysOnMarket} days on the market` : ""}`, evidence: m.source, implication: "It sets how fast buyers decide here, which shapes the launch week and how we read the first offers." })
  const kinds = new Set(out.map((i) => i.kind))
  const ask = (k: SellerIntakeQuestionKey) => SELLER_INTAKE_QUESTIONS.find((q) => q.key === k)?.ask ?? "one more question"
  const missing: string[] = []
  if (!kinds.has("documented_updates")) missing.push(ask("upgrades"))
  if (!kinds.has("systems_age")) missing.push(ask("roof_year"))
  if (!kinds.has("timing_and_next_home")) missing.push(ask("preferred_timing"))
  if (!kinds.has("worry_or_objection")) missing.push(ask("biggest_worry"))
  if (!kinds.has("distinct_strengths")) missing.push(ask("home_story"))
  if (!kinds.has("market_mechanism")) missing.push("At least three recent comparable sales from a named source (the agent's market analysis)")
  const full = kinds.size >= PRESELL_INSIGHT_THRESHOLD
  return { verdict: full ? "full" : "shorter", insights: out, missing: full ? [] : missing, rule: `at least ${PRESELL_INSIGHT_THRESHOLD} different seller-specific insights, each resting on a recorded answer or a named market source (have ${kinds.size})` }
}
