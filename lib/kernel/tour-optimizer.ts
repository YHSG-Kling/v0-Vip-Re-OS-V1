// lib/kernel/tour-optimizer.ts
//
// BUYER TOUR DAY OPTIMIZER — the Shopping Agent's two missing buyer-tour moves.
//
// The existing tour-planner (app/actions/tour-planner.ts) builds tours + tour_stops +
// showings, but it NEVER invokes a real optimizer (suggested times come from a rough
// count×duration guess) and it NEVER pushes a same-day recap to the buyer's portal after
// a tour completes. This module adds exactly those two capabilities — by EXTENDING the
// existing rows (tours, tour_stops, showing_routes, transparency_updates). No new tables,
// no new columns.
//
//   (1) ROUTE SEQUENCING — order a planned tour's stops by drive time (nearest-neighbor
//       over (lat,lng) using haversine), write the real sequence back to
//       tour_stops.order_index + drive_time_from_prev_minutes, set
//       tours.total_drive_time_minutes, and persist the route to showing_routes (the table
//       that already exists for exactly this).
//   (2) SAME-DAY RECAP CARD — after a tour completes, push ONE buyer-portal value card
//       (transparency_updates, update_type "tour_recap") summarizing the day (loved/liked
//       counts + per-home feedback + a warm next step), and stamp tours.report_sent_at +
//       report_url with the portal deep-link.
//
// NO FABRICATION (the hard rule): drive-time estimates are derived ONLY from real
// coordinates. The estimate is haversine miles / 30mph * 60 — an HONEST straight-line
// approximation, explicitly documented as an ESTIMATE, never a claim of real traffic.
// If a stop has NO coordinates, the runner leaves its order_index unchanged and writes
// drive_time_from_prev_minutes = NULL rather than inventing a number. The recap is
// rating-based and works regardless of coordinates.
//
// Today NO listing/tour_stop row in this schema carries latitude/longitude, so the live
// runner degrades honestly for every stop (order preserved, null drives) until a real
// coordinate source exists — and the moment one does, the same pure core sequences it.
// The pure core is fully unit-testable with synthetic coordinates (no DB).
//
// Dependency-light + NOT server-only (cron + simulator + client all import it), exactly
// like offer-net-sheet.ts and portal-value.ts.

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import type { createServiceClient } from "@/lib/supabase/service"
import type { CopyGenerator } from "@/lib/kernel/ai-copy"

type Svc = ReturnType<typeof createServiceClient>

/** Coordinate resolver seam. Sync (the simulator injects fixed coords) OR async (production
 *  geocodes via Nominatim). Callers `await` it, so both shapes work. Returns null when a
 *  stop has no resolvable coordinates — that stop degrades honestly (kept in place, null
 *  drive), never fabricated. */
export type ResolveCoords = (
  stop: { property_address?: string | null; city?: string | null; state?: string | null; zip?: string | null },
) => Promise<{ lat: number; lng: number } | null> | { lat: number; lng: number } | null

// ─── The driving-speed assumption (documented as an ESTIMATE, not a claim) ──────
//
// We translate straight-line haversine miles into minutes at a flat assumed average
// speed. This is a STARTING ESTIMATE for sequencing + agent review — it is NOT a
// traffic-aware drive time and must never be presented as one. Surfaces that show it
// label it "est." and the metadata carries estimate_basis so it is auditable.
export const ASSUMED_AVG_MPH = 30

// ─── Types ──────────────────────────────────────────────────────────────────────

export type InterestLevel = "love_it" | "like_it" | "maybe" | "no"

/** A point on the tour. lat/lng are OPTIONAL — a stop without them cannot be
 *  drive-time sequenced and degrades honestly (kept in place, null drive). */
export interface GeoStop {
  id: string
  /** Stable position in the input list — used to preserve order for un-geocoded stops. */
  order_index: number
  lat?: number | null
  lng?: number | null
  /** Carried through untouched so callers keep their row context. */
  [extra: string]: unknown
}

export interface SequencedStop {
  id: string
  /** New optimized position (0-based). */
  order_index: number
  /** Estimated drive minutes from the PREVIOUS stop in the sequence. NULL when this
   *  stop or its predecessor lacks coordinates — honesty over a fabricated number. */
  driveMinutes: number | null
  /** Straight-line miles from the previous stop, when both points are known. */
  haversineMiles: number | null
  /** Whether this stop was placed by real-coordinate sequencing (true) or left in
   *  its original order because it had no coordinates (false). */
  sequenced: boolean
  lat?: number | null
  lng?: number | null
  [extra: string]: unknown
}

export interface RecapStopRating {
  propertyAddress: string
  interestLevel: InterestLevel | null
  note?: string | null
}

export interface TourRecap {
  loved: number
  liked: number
  maybe: number
  no: number
  rated: number
  total: number
  /** Plain-language recap body built ONLY from the real ratings (no fabrication). */
  body: string
  /** Per-home feedback lines (address → interest), real ratings only. */
  perHome: string[]
  /** A warm, Fair-Housing-safe next-step sentence (deterministic fallback). */
  nextStep: string
}

// ─── Pure geo helpers ─────────────────────────────────────────────────────────────

const EARTH_RADIUS_MILES = 3958.8

function toRad(deg: number): number {
  return (deg * Math.PI) / 180
}

/** Great-circle distance in miles between two (lat,lng) points. Pure. */
export function haversineMiles(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Convert straight-line miles → an ESTIMATED drive time in whole minutes at the
 *  assumed average speed. This is an approximation for sequencing/review only. */
export function estimateDriveMinutes(miles: number, mph: number = ASSUMED_AVG_MPH): number {
  if (mph <= 0) return 0
  return Math.round((miles / mph) * 60)
}

function hasCoords(s: { lat?: number | null; lng?: number | null }): boolean {
  return typeof s.lat === "number" && typeof s.lng === "number" && Number.isFinite(s.lat) && Number.isFinite(s.lng)
}

// ─── PURE: nearest-neighbor route sequencing ──────────────────────────────────────

/**
 * Order stops by drive time using a nearest-neighbor heuristic over (lat,lng) points,
 * starting from `origin` (the tour's start address coordinates) when provided, else from
 * the first geocoded stop.
 *
 * HONEST DEGRADATION: stops WITHOUT coordinates cannot be sequenced. They are NOT given a
 * fabricated drive time — they keep their original relative order and are appended after
 * the geocoded, sequenced stops with driveMinutes = null. Geocoded stops are ordered
 * nearest-neighbor; each carries the ESTIMATED drive minutes from its predecessor in the
 * resulting sequence (the first sequenced stop's drive is measured from `origin` when an
 * origin is supplied, else null).
 *
 * Returns the FULL stop list, re-indexed 0..n-1 in the new order.
 */
export function sequenceStopsByDriveTime(
  stops: GeoStop[],
  origin?: { lat: number; lng: number } | null,
): SequencedStop[] {
  const geocoded = stops.filter(hasCoords)
  const ungeocoded = stops
    .filter((s) => !hasCoords(s))
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))

  // Nearest-neighbor over the geocoded stops.
  const remaining = [...geocoded]
  const ordered: GeoStop[] = []
  let cursor: { lat: number; lng: number } | null = origin ?? null

  while (remaining.length > 0) {
    let bestIdx = 0
    if (cursor) {
      let bestDist = Infinity
      for (let i = 0; i < remaining.length; i++) {
        const d = haversineMiles(cursor, { lat: remaining[i].lat as number, lng: remaining[i].lng as number })
        if (d < bestDist) {
          bestDist = d
          bestIdx = i
        }
      }
    } else {
      // No origin: anchor on the stop with the lowest original order_index so the
      // sequence is deterministic.
      bestIdx = remaining.reduce(
        (best, s, i) => ((s.order_index ?? 0) < (remaining[best].order_index ?? 0) ? i : best),
        0,
      )
    }
    const next = remaining.splice(bestIdx, 1)[0]
    ordered.push(next)
    cursor = { lat: next.lat as number, lng: next.lng as number }
  }

  // Build sequenced results with per-leg estimates.
  const result: SequencedStop[] = []
  let prev: { lat: number; lng: number } | null = origin ?? null
  let idx = 0
  for (const s of ordered) {
    const here = { lat: s.lat as number, lng: s.lng as number }
    let miles: number | null = null
    let drive: number | null = null
    if (prev) {
      miles = haversineMiles(prev, here)
      drive = estimateDriveMinutes(miles)
    }
    result.push({ ...s, order_index: idx, driveMinutes: drive, haversineMiles: miles, sequenced: true })
    prev = here
    idx += 1
  }

  // Append un-geocoded stops untouched — null drive, marked not-sequenced.
  for (const s of ungeocoded) {
    result.push({ ...s, order_index: idx, driveMinutes: null, haversineMiles: null, sequenced: false })
    idx += 1
  }

  return result
}

/** Sum of the per-leg ESTIMATED drive minutes (nulls skipped). */
export function totalEstimatedDriveMinutes(seq: SequencedStop[]): number {
  return seq.reduce((sum, s) => sum + (s.driveMinutes ?? 0), 0)
}

/** PURE. Add minutes to an "HH:MM"(:SS) clock string, wrapping at midnight. Returns
 *  "HH:MM". Invalid input → null (never fabricate a time). */
export function addMinutesToClock(hhmm: string | null | undefined, minutes: number): string | null {
  const m = /^(\d{1,2}):(\d{2})/.exec((hhmm ?? "").trim())
  if (!m) return null
  const h = Number(m[1]), min = Number(m[2])
  if (h > 23 || min > 59) return null
  const total = ((h * 60 + min + Math.round(minutes)) % 1440 + 1440) % 1440
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`
}

/**
 * PURE. Walk the clock through the SEQUENCED order and produce each stop's new suggested
 * arrival time — the same walk createTourPlan does on creation (start_time, then per stop:
 * + drive when known, arrive, + visit duration). Re-sequencing without this would leave the
 * original-order times stale. Unknown drives (un-geocoded legs) add 0 — the time is then
 * "drive not included," matching createTourPlan's own falsy-skip behavior; we never invent
 * a drive. Returns a map stopId → "HH:MM"; empty when start time is unparseable (times left
 * untouched rather than fabricated).
 */
export function recomputeStopTimes(
  sequenced: SequencedStop[],
  startTime: string | null | undefined,
  durationsByStopId: Map<string, number>,
): Map<string, string> {
  const out = new Map<string, string>()
  let cursor = addMinutesToClock(startTime, 0)
  if (!cursor) return out
  const ordered = [...sequenced].sort((a, b) => a.order_index - b.order_index)
  for (const s of ordered) {
    cursor = addMinutesToClock(cursor, s.driveMinutes ?? 0)
    if (!cursor) return out
    out.set(s.id, cursor)
    cursor = addMinutesToClock(cursor, durationsByStopId.get(s.id) ?? 30)
    if (!cursor) return out
  }
  return out
}

/**
 * A 0..1 optimization score: how much shorter the nearest-neighbor straight-line total is
 * vs the original input order's straight-line total (both over geocoded stops only). 1.0 =
 * the optimized route adds zero distance over a single point; lower numbers mean the
 * optimizer saved more vs the as-entered order. Honest: when fewer than 2 stops are
 * geocoded there is nothing to optimize, so the score is 1.0 (no claim of savings).
 */
export function optimizationScore(
  original: GeoStop[],
  sequenced: SequencedStop[],
  origin?: { lat: number; lng: number } | null,
): number {
  const origGeo = original.filter(hasCoords)
  if (origGeo.length < 2) return 1

  const legSum = (pts: Array<{ lat: number; lng: number }>): number => {
    let total = 0
    let prev = origin ?? null
    for (const p of pts) {
      if (prev) total += haversineMiles(prev, p)
      prev = p
    }
    return total
  }

  const originalMiles = legSum(
    [...origGeo]
      .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
      .map((s) => ({ lat: s.lat as number, lng: s.lng as number })),
  )
  const optimizedMiles = legSum(
    sequenced.filter((s) => s.sequenced).map((s) => ({ lat: s.lat as number, lng: s.lng as number })),
  )
  if (originalMiles <= 0) return 1
  // ratio of optimized to original; clamp to [0,1]. Lower optimized → score closer to the
  // savings; identical → 1.0.
  const ratio = optimizedMiles / originalMiles
  return Math.max(0, Math.min(1, Number(ratio.toFixed(4))))
}

// ─── PURE: same-day recap from REAL ratings ───────────────────────────────────────

const INTEREST_LABEL: Record<InterestLevel, string> = {
  love_it: "Loved",
  like_it: "Liked",
  maybe: "Maybe",
  no: "Not for us",
}

/**
 * Build the recap purely from the real per-stop ratings. Counts loved/liked/maybe/no,
 * produces per-home feedback lines and a deterministic, Fair-Housing-safe next step. No
 * fabrication — every line is drawn from a rating the buyer actually gave.
 */
export function composeTourRecap(
  stops: RecapStopRating[],
  opts: { buyerFirstName?: string | null } = {},
): TourRecap {
  const total = stops.length
  const loved = stops.filter((s) => s.interestLevel === "love_it").length
  const liked = stops.filter((s) => s.interestLevel === "like_it").length
  const maybe = stops.filter((s) => s.interestLevel === "maybe").length
  const no = stops.filter((s) => s.interestLevel === "no").length
  const rated = stops.filter((s) => s.interestLevel != null).length

  const perHome = stops
    .filter((s) => s.interestLevel != null)
    .map((s) => {
      const label = INTEREST_LABEL[s.interestLevel as InterestLevel]
      const note = s.note?.trim() ? ` — "${s.note.trim()}"` : ""
      return `${label}: ${s.propertyAddress}${note}`
    })

  // Deterministic, neutral count sentence (no protected-class / steering language).
  const name = opts.buyerFirstName?.trim()
  const greeting = name ? `${name}, ` : ""
  const countParts: string[] = []
  if (loved > 0) countParts.push(`${loved} you loved`)
  if (liked > 0) countParts.push(`${liked} you liked`)
  if (maybe > 0) countParts.push(`${maybe} maybe`)
  const countSummary =
    countParts.length > 0
      ? `Out of ${total} ${total === 1 ? "home" : "homes"} on today's tour, ${countParts.join(", ")}.`
      : `You toured ${total} ${total === 1 ? "home" : "homes"} today.`

  // Warm, neutral next step — deterministic fallback (the runner may regenerate via
  // generatePersonaCopy with this as its fallback).
  const nextStep =
    loved > 0
      ? `When you're ready, let's talk through the ${loved === 1 ? "one you loved" : "ones you loved"} and look at next steps.`
      : liked > 0
        ? `Let's keep the momentum going — reply here and we'll line up the next round on the homes that stood out.`
        : `Thanks for touring today — tell me what mattered most and I'll tune the next set to match.`

  const body = [`${greeting}${countSummary}`, ...perHome, nextStep].join("\n")

  return { loved, liked, maybe, no, rated, total, perHome, nextStep, body }
}

// ─── PURE: the buyer's NEXT STEP, planned from the recap (wave 159, ZD2 — RA10 / P16) ──────────────────────────────
// The recap used to END in a sentence ("let's talk through the ones you loved") and nothing planned the step. THE PLAN below is
// what the Shopping Agent hands on: which stage the buyer is at (keep shopping → a second showing → offer prep → the deal desk),
// to WHICH manager, about which homes, on a channel the buyer CONSENTED to (or none — a person decides), with the lender only when
// the buyer already works with a lender VENDOR (CLAUDE.md §4: a lender is a vendor category, never a user type) — never an
// automatic lender introduction. Leads belong to the brokerage: an unassigned buyer goes to the lead desk, never to an agent; an
// agent outside the buyer's office is never handed the buyer. The buyer's own words travel only after the fair-housing scan.

export type BuyerNextStage = "keep_shopping" | "second_showing" | "ask_lender_consent" | "offer_prep" | "deal_desk" | "lead_desk"
export type BuyerChannel = "email" | "sms" | "voice"

/** What the door read about the buyer (tenant-pinned), handed to the pure planner. */
export interface BuyerJourneyFacts {
  /** The assigned agent's USER id (agents.user_id) — null when the contact is unassigned (the brokerage's to place). */
  agentUserId: string | null
  contactLocationId: string | null
  agentLocationId: string | null
  /** The consent record's answer per channel for a property follow-up (answerConsentQuestion), with its reason. */
  consent: Record<BuyerChannel, { allowed: boolean; reason: string }>
  /** contacts.lender_status (cash | needs_pre_approval | pre_approved | unknown). */
  lenderStatus: string | null
  /** A verified pre-approval on file (checkFinancialVerification), and the lender VENDOR behind it when the record names one. */
  preApproval: { verified: boolean; expired: boolean; lenderVendorId: string | null; lenderIsLenderVendor: boolean }
  /** An accepted offer: the buyer's deal under contract. */
  underContract: { transactionId: string; stage: string } | null
  /** What the buyer said they want (their saved criteria phrases). */
  statedCriteria: string[]
}

export interface BuyerNextStepPlan {
  stage: BuyerNextStage
  /** The manager the Shopping Agent hands to (itself when the step stays in the search). */
  to: "shopping_agent" | "deal_coordinator" | "ai_isa"
  signalType: string
  /** The homes this step is about (from the buyer's own ratings). */
  homes: string[]
  why: string[]
  /** A channel the buyer consented to for this follow-up — null when none is (a person decides; nothing is sent). */
  channel: BuyerChannel | null
  channelWhy: string
  consent: Record<BuyerChannel, boolean>
  /** The lender VENDOR to bring into offer prep — only one the buyer already works with. */
  lender: { vendorId: string } | null
  /** Who may act on it: the assigned agent in the buyer's office, or nobody (the lead desk / the brokerage places them). */
  scope: { agentUserId: string | null; locationId: string | null; refused: string | null }
  /** Fair-housing-safe words for tuning the next set (the buyer's notes and criteria, scanned). */
  tuning: string[]
  /** What the fair-housing scan removed from the buyer's words before they travelled (labels, never the words). */
  fairHousingRemoved: string[]
  /** The deal under contract a deal-desk step is about (wave 159 lane QL: the intake binds to THIS deal) — null for every other stage. */
  deal: { transactionId: string; stage: string } | null
}

/**
 * PURE — plan the buyer's next step from the recap and what the door read. `scan` is the buyer-search fair-housing scanner
 * (lib/buyer-search/fair-housing.ts scanFairHousing) — required, so an unscanned word can never travel by default.
 * @proofSeam scripts/wave159-zd2-guard.ts (wave 159 round Z) drives planBuyerNextStep directly on fixture inputs; its production caller is in this file.
 */
export function planBuyerNextStep(
  stops: readonly RecapStopRating[],
  recap: Pick<TourRecap, "loved" | "liked" | "total">,
  f: BuyerJourneyFacts,
  scan: (text: string) => { clean: string; flagged: string[] },
): BuyerNextStepPlan {
  const removed = new Set<string>()
  const tuning: string[] = []
  for (const raw of [...stops.map((s) => s.note ?? ""), ...f.statedCriteria]) {
    if (!raw || !raw.trim()) continue
    const r = scan(raw.trim())
    for (const l of r.flagged) removed.add(l)
    if (r.clean.trim()) tuning.push(r.clean.trim())
  }
  const consent: Record<BuyerChannel, boolean> = { email: !!f.consent.email?.allowed, sms: !!f.consent.sms?.allowed, voice: !!f.consent.voice?.allowed }
  const channel = (["email", "sms", "voice"] as const).find((c) => consent[c]) ?? null
  const channelWhy = channel
    ? `the buyer's consent record covers a follow-up by ${channel === "voice" ? "telephone" : channel === "sms" ? "text message" : "email"}`
    : `no consented channel for this follow-up (${(["email", "sms", "voice"] as const).map((c) => f.consent[c]?.reason).filter(Boolean)[0]?.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "on file") ?? "no consent on record"}) — the agent decides how to reach them; nothing is sent`
  const lovedHomes = stops.filter((s) => s.interestLevel === "love_it").map((s) => s.propertyAddress)
  const likedHomes = stops.filter((s) => s.interestLevel === "like_it").map((s) => s.propertyAddress)
  const base = { consent, channel, channelWhy, tuning, fairHousingRemoved: [...removed], lender: null as BuyerNextStepPlan["lender"], deal: null as BuyerNextStepPlan["deal"] }

  // Leads belong to the brokerage: an unassigned buyer is the lead desk's to qualify and place — never an agent's by default.
  if (!f.agentUserId) {
    return { ...base, stage: "lead_desk", to: "ai_isa", signalType: "buyer_recap_lead_desk", homes: [...lovedHomes, ...likedHomes], scope: { agentUserId: null, locationId: f.contactLocationId, refused: null },
      why: ["no agent is assigned to this buyer yet — leads belong to the brokerage, so the lead desk places them before an agent sees the recap"] }
  }
  // Location scope: an agent outside the buyer's office is never handed the buyer.
  if (f.contactLocationId && f.agentLocationId && f.contactLocationId !== f.agentLocationId) {
    return { ...base, stage: "lead_desk", to: "ai_isa", signalType: "buyer_recap_office_mismatch", homes: [...lovedHomes, ...likedHomes], scope: { agentUserId: null, locationId: f.contactLocationId, refused: "the assigned agent works from another office" },
      why: ["the assigned agent works from another office than the buyer's — the brokerage re-places the buyer before anyone is handed the recap"] }
  }
  const scope = { agentUserId: f.agentUserId, locationId: f.contactLocationId, refused: null }
  if (f.underContract) {
    return { ...base, deal: { transactionId: f.underContract.transactionId, stage: f.underContract.stage }, stage: "deal_desk", to: "deal_coordinator", signalType: "buyer_deal_desk_handoff", homes: lovedHomes, scope,
      why: [`the buyer's offer was accepted (stage ${f.underContract.stage.toLowerCase().replace(/_/g, " ")}) — the deal desk takes the contract to closing with the tour context`] }
  }
  if (recap.loved > 0) {
    const lenderOk = f.preApproval.verified && !f.preApproval.expired && (f.lenderStatus === "pre_approved" || f.lenderStatus === null || f.lenderStatus === "unknown")
    if (f.lenderStatus === "cash" || lenderOk) {
      const lender = lenderOk && f.preApproval.lenderVendorId && f.preApproval.lenderIsLenderVendor ? { vendorId: f.preApproval.lenderVendorId } : null
      return { ...base, lender, stage: "offer_prep", to: "deal_coordinator", signalType: "buyer_offer_prep_handoff", homes: lovedHomes, scope,
        why: [`they loved ${lovedHomes.length === 1 ? "one home" : `${lovedHomes.length} homes`} on this tour`, f.lenderStatus === "cash" ? "they are buying with cash" : "a verified pre-approval is on file", lender ? "their own lender (a lender vendor on the bench) is brought into the offer" : "no lender vendor is named on the pre-approval — the agent confirms who to coordinate with"] }
    }
    return { ...base, stage: "ask_lender_consent", to: "shopping_agent", signalType: "buyer_recap_lender_question", homes: lovedHomes, scope,
      why: [`they loved ${lovedHomes.length === 1 ? "one home" : `${lovedHomes.length} homes`}`, f.preApproval.expired ? "their pre-approval has expired" : "no verified pre-approval is on file", "the agent ASKS whether they would like a lender introduction — nobody's details go to a lender without the buyer saying yes"] }
  }
  if (recap.liked > 0) {
    return { ...base, stage: "second_showing", to: "shopping_agent", signalType: "buyer_recap_second_showing", homes: likedHomes, scope,
      why: [`they liked ${likedHomes.length === 1 ? "one home" : `${likedHomes.length} homes`} but loved none — a second look at ${likedHomes.length === 1 ? "it" : "those"} before anything else`] }
  }
  return { ...base, stage: "keep_shopping", to: "shopping_agent", signalType: "buyer_recap_retune", homes: [], scope,
    why: [recap.total ? `nothing on this tour of ${recap.total} stood out` : "the tour carried no ratings", tuning.length ? "the next set is tuned to what they wrote" : "the agent asks what mattered most"] }
}

/** Stable idempotency signature for a tour's recap (used in card metadata + audits). */
export function tourRecapSignature(tourId: string): string {
  return `tour_recap:${tourId}`
}

// ─── LIVE entrypoints ─────────────────────────────────────────────────────────────

export interface OptimizeRouteResult {
  ok: boolean
  reason?: string
  tourId: string
  stopsTotal: number
  stopsSequenced: number
  totalDriveMinutes: number
  optimizationScore: number
  routeId?: string
}

/**
 * Sequence a PLANNED tour. Loads its stops, geocodes each address via the FREE Nominatim
 * geocoder (default resolver) — any stop the geocoder can't place stays un-geocoded (kept
 * in place, null drive: honest degradation, never fabricated). Reorders the placeable
 * stops by drive time, writes tour_stops.order_index + drive_time_from_prev_minutes, sets
 * tours.total_drive_time_minutes, and persists the route to showing_routes.
 *
 * Idempotent: skips if tours.total_drive_time_minutes is already set by the optimizer
 * (the showing_routes row is the audit trail). Never throws.
 */
export async function optimizeTourRoute(
  tourId: string,
  client?: Svc,
  opts: { now?: Date; resolveCoords?: ResolveCoords } = {},
): Promise<OptimizeRouteResult> {
  const supabase = client ?? (await import("@/lib/supabase/service")).createServiceClient()
  const now = opts.now ?? new Date()
  const base: OptimizeRouteResult = {
    ok: false,
    tourId,
    stopsTotal: 0,
    stopsSequenced: 0,
    totalDriveMinutes: 0,
    optimizationScore: 1,
  }

  const { data: tour } = await supabase
    .from("tours")
    .select("id, brokerage_id, agent_id, contact_id, tour_date, start_time, start_address, status, total_drive_time_minutes")
    .eq("id", tourId)
    .maybeSingle()
  if (!tour) return { ...base, reason: "tour_not_found" }

  // IDEMPOTENCY — the optimizer already ran (it set total_drive_time_minutes). Skip.
  if ((tour as any).total_drive_time_minutes != null) {
    return { ...base, ok: true, reason: "already_optimized" }
  }

  // Select the address parts the geocoder needs (no coordinate columns exist on this
  // schema, so coordinates come from the resolveCoords seam — the real Nominatim geocoder
  // in production, fixed coords from the simulator).
  const { data: rows } = await supabase
    .from("tour_stops")
    .select("id, order_index, property_address, city, state, zip, listing_id, suggested_duration_minutes")
    .eq("tour_id", tourId)
    .order("order_index", { ascending: true })

  const stopRows = (rows ?? []) as any[]
  if (stopRows.length === 0) return { ...base, reason: "no_stops" }
  base.stopsTotal = stopRows.length

  // Default resolver: the real FREE Nominatim geocoder (cached + rate-respecting), so an
  // address actually becomes coordinates in production. The simulator injects its own
  // resolver (no network in tests). No fabrication: a stop the geocoder can't place stays
  // un-geocoded (kept in place, null drive).
  //
  // THE STREET HAS TO SURVIVE THE HANDOFF. createCachedGeocoder takes
  // `AddressParts` — { address, city, state, zip } — and a tour_stops row spells
  // its street `property_address`. Passing the row straight through type-checked
  // (city/state/zip overlap, and every AddressParts field is optional) while
  // SILENTLY DROPPING the street: buildGeocodeQuery saw only "city, state, zip",
  // so every stop in one town geocoded to the same town centroid, every leg
  // measured ~0 miles and the "optimized" order was whatever the tie-break gave.
  // The adapter below names the mapping, so the two spellings meet in one place.
  const geocodeParts =
    opts.resolveCoords ?? (await import("@/lib/external/nominatim-geocode")).createCachedGeocoder()
  const resolve: ResolveCoords = (stop) =>
    (geocodeParts as (p: Record<string, unknown>) => Promise<{ lat: number; lng: number } | null> | { lat: number; lng: number } | null)({
      // The WHOLE row goes through — an injected resolver (the simulators') keys
      // on the row's own id — with `address` ADDED as the alias Nominatim reads.
      ...(stop as Record<string, unknown>),
      address: stop.property_address ?? null,
    })

  const geoStops: GeoStop[] = []
  for (const r of stopRows) {
    const resolved = await resolve(r)
    geoStops.push({
      id: r.id,
      order_index: r.order_index ?? 0,
      lat: resolved?.lat ?? null,
      lng: resolved?.lng ?? null,
      property_address: r.property_address,
    })
  }

  // ORIGIN = the agent's meeting point (tours.start_address) — the designed flow: the
  // agent says where the tour STARTS, and the sequence is computed from there. Geocoded
  // through the same resolver (cached). Null when un-geocodable → the sequence anchors on
  // the first entered stop instead (honest fallback, documented in sequenceStopsByDriveTime).
  const startAddress = ((tour as any).start_address ?? "").toString().trim()
  const origin = startAddress ? await resolve({ property_address: startAddress }) : null

  const sequenced = sequenceStopsByDriveTime(geoStops, origin)
  const score = optimizationScore(geoStops, sequenced, origin)
  const totalDrive = totalEstimatedDriveMinutes(sequenced)
  const sequencedCount = sequenced.filter((s) => s.sequenced).length
  base.stopsSequenced = sequencedCount
  base.totalDriveMinutes = totalDrive
  base.optimizationScore = score

  // Recompute each stop's suggested arrival time for the NEW order — same clock walk
  // createTourPlan uses (start_time, + drive when known, + visit duration). Without this,
  // re-sequencing would leave the original-order times stale.
  const durations = new Map<string, number>(
    stopRows.map((r: any) => [r.id as string, Number(r.suggested_duration_minutes ?? 30)]),
  )
  const times = recomputeStopTimes(sequenced, (tour as any).start_time ?? null, durations)

  // Persist the new order + per-leg ESTIMATED drives + recomputed times. Un-geocoded
  // stops keep their (re-indexed, original-relative) order with null drive.
  for (const s of sequenced) {
    await sentinelWrite(supabase, supabase
      .from("tour_stops")
      .update({
        order_index: s.order_index,
        drive_time_from_prev_minutes: s.driveMinutes, // null when un-geocoded — no fabrication
        ...(times.has(s.id) ? { suggested_time: times.get(s.id) } : {}),
      })
      .eq("id", s.id)
      .eq("tour_id", tourId), { table: "tour_stops", flow: "tour_stops_write", reason: "route order/drive-time annotation; recomputed on the next optimize" })
  }

  // tours.total_drive_time_minutes — the idempotency stamp + the agent-review number.
  await sentinelWrite(supabase, supabase
    .from("tours")
    .update({ total_drive_time_minutes: totalDrive, updated_at: now.toISOString() })
    .eq("id", tourId), { table: "tours", flow: "tours_write", reason: "drive-time total / idempotency stamp; recomputed on the next optimize" })

  // Persist the route to showing_routes (the table that exists for exactly this).
  // agent_id on showing_routes FKs agents.id, and so does tours.agent_id (scripts/schema-fk-map.ts: tours.agent_id →
  // agents). Wave 159: this used to look the agents row up BY user_id with the tour's agents.id — two disjoint id
  // spaces (CLAUDE.md §3), so it never matched and the route row was never written. Confirm the agents row is in the
  // tour's tenant, by its own id. If we can't, we still optimized tour_stops + tours — the showing_routes row is the
  // audit trail, best-effort.
  let routeId: string | undefined
  let agentRowId: string | null = null
  if ((tour as any).agent_id) {
    const { data: agentRow } = await supabase
      .from("agents")
      .select("id")
      .eq("id", (tour as any).agent_id)
      .eq("brokerage_id", (tour as any).brokerage_id)
      .maybeSingle()
    agentRowId = (agentRow as any)?.id ?? null
  }
  if (agentRowId) {
    const orderedPayload = sequenced.map((s) => ({
      tour_stop_id: s.id,
      order_index: s.order_index,
      drive_minutes_est: s.driveMinutes,
      haversine_miles: s.haversineMiles,
      sequenced: s.sequenced,
      property_address: (s as any).property_address ?? null,
    }))
    const estMiles = sequenced.reduce((sum, s) => sum + (s.haversineMiles ?? 0), 0)
    const { data: route, error: routeInsErr } = await supabase
      .from("showing_routes")
      .insert({
        agent_id: agentRowId,
        brokerage_id: (tour as any).brokerage_id,
        route_date: (tour as any).tour_date ?? now.toISOString().slice(0, 10),
        showings: { tour_id: tourId, stop_count: stopRows.length },
        optimized_order: orderedPayload,
        total_duration: totalDrive,
        estimated_miles: Number(estMiles.toFixed(2)),
        optimization_score: score,
        route_notes: `Tour ${tourId} — nearest-neighbor route. Drive times are ESTIMATES at ${ASSUMED_AVG_MPH}mph straight-line (haversine), not traffic-aware. ${sequencedCount}/${stopRows.length} stops had coordinates; the rest kept their entered order.`,
      })
      .select("id")
      .maybeSingle()
    if (routeInsErr) console.error(`[tour-optimizer] showing route NOT persisted: ${routeInsErr.message}`)
    routeId = (route as any)?.id
  }

  return { ...base, ok: true, routeId }
}

export interface PushRecapResult {
  ok: boolean
  reason?: string
  tourId: string
  pushed: boolean
  cardId?: string
  loved: number
  liked: number
  total: number
  /** Wave 159 (lane AL): the seller side — the buyer said on this tour that they also need to sell (the existing-contact door's answer). */
  sellerHandoff?: { status: string; reason: string; recordId: string | null }
}

/** PURE (wave 159, lane AL). Words in the AGENT's tour notes saying the buyer also needs to sell ("we need to sell our house first",
 *  "selling our condo", "list my townhouse"). tour_stops.buyer_note is written by staff (app/actions/tour-planner.ts rateTourStop /
 *  completeTour), so this is the agent relaying the buyer — the caller files it as such, never as the buyer's own statement (Dec 23
 *  review C, P1-4). NOT matched: a negation ("we don't need to sell", "not selling our home"), selling someone ON something ("sell them
 *  on the school district"), and a remark about the HOME or THE sellers ("this one is going to sell fast", "the sellers need to sell").
 *  Returns the matched words only (never the whole note — the rest of it is not evidence of this, and may name protected classes). */
function buyerSellerIntentWords(notes: readonly (string | null | undefined)[]): string | null {
  const HOME = String.raw`(?:current\s+|own\s+|old\s+)?(?:home|house|place|condo|townhouse|townhome)`
  // Between the subject and the verb, only words that keep the subject the person ("we'll ALSO need to…"); any other word (a
  // negation, "think this one is") breaks the match. After "sell", an object that is their home, or the sentence ends.
  const BETWEEN = String.raw`(?:\s+(?:really|also|still|will|would|definitely|probably|just|actually|both|all|may|might|eventually|first))*`
  const AFTER_SELL = String.raw`(?=\s+(?:our|my)\s+${HOME}\b|\s+(?:first|too|also|as\s+well|before|soon|eventually)\b|\s*(?:[.!?,;:)]|$))`
  const SAYS = [
    new RegExp(String.raw`\b(?:we|i)(?:'(?:ll|d|re|m|ve))?${BETWEEN}\s+(?:need|have|want|plan(?:ning)?|(?:are\s+|am\s+)?going|got)\s+to\s+sell${AFTER_SELL}(?:\s+(?:our|my)\s+${HOME})?`, "i"),
    new RegExp(String.raw`\b(?:sell|selling|list|listing)\s+(?:our|my)\s+${HOME}\b`, "i"),
  ]
  const NEGATED = /(?:\b(?:not|never|no)\b|n't\b)/i
  for (const n of notes) {
    const text = String(n ?? "")
    for (const re of SAYS) {
      const m = text.match(re)
      if (!m || m.index === undefined) continue
      // A negation in the three words before the match ("we are NOT selling our home", "I DON'T think we need to sell").
      const before = text.slice(0, m.index).trim().split(/\s+/).slice(-3).join(" ")
      if (NEGATED.test(before)) continue
      return m[0].trim().slice(0, 160)
    }
  }
  return null
}

/**
 * The facts the next-step plan rests on, read tenant-pinned (wave 159, ZD2 — RA10). Every refusal is READ: an unreadable contact
 * returns `{ ok: false }` (no plan, no hand-off — nobody checked ≠ checked and fine); an unreadable consent record answers every
 * channel "not allowed" with its reason; an unreadable agent, vendor or deal row is treated as absent and said in `notes`.
 * @proofSeam scripts/wave159-zd2-guard.ts (wave 159 round Z) drives readBuyerJourneyFacts directly on fixture inputs; its production caller is in this file.
 */
export async function readBuyerJourneyFacts(
  supabase: Svc,
  a: { brokerageId: string; contactId: string; now?: Date },
): Promise<{ ok: true; facts: BuyerJourneyFacts; notes: string[] } | { ok: false; reason: string }> {
  const notes: string[] = []
  const { data: c, error: cErr } = await supabase.from("contacts").select("id, agent_id, location_id, lender_status").eq("id", a.contactId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (cErr) return { ok: false, reason: `the buyer could not be read (${cErr.message})` }
  if (!c) return { ok: false, reason: "the buyer is not in this workspace" }
  const contact = c as { agent_id: string | null; location_id: string | null; lender_status: string | null }
  let agentUserId: string | null = null, agentLocationId: string | null = null
  if (contact.agent_id) {
    const { data: ag, error: agErr } = await supabase.from("agents").select("user_id, location_id, is_active").eq("id", contact.agent_id).eq("brokerage_id", a.brokerageId).maybeSingle()
    if (agErr) notes.push(`the assigned agent could not be read (${agErr.message}) — treated as unassigned`)
    else if (ag && (ag as { is_active?: boolean | null }).is_active !== false) { agentUserId = (ag as { user_id: string | null }).user_id ?? null; agentLocationId = (ag as { location_id: string | null }).location_id ?? null }
  }
  const { consentScopeFor, answerConsentQuestion } = await import("@/lib/kernel/compliance/require-contact-consent")
  const scope = await consentScopeFor(supabase as never, { brokerageId: a.brokerageId, contactId: a.contactId })
  const consent = Object.fromEntries((["email", "sms", "voice"] as const).map((ch) => {
    const ans = answerConsentQuestion(scope, { channel: ch, purpose: "property_inquiry" })
    return [ch, { allowed: ans.allowed, reason: ans.reason }]
  })) as BuyerJourneyFacts["consent"]
  const { checkFinancialVerification } = await import("@/lib/buyer-lifecycle/financial-verification")
  const fin = await checkFinancialVerification({ contactId: a.contactId, asOfDate: a.now }).catch((e: unknown) => { notes.push(`the pre-approval record could not be read (${e instanceof Error ? e.message : String(e)})`); return null })
  const verified = !!fin?.isVerified && (fin.verificationType === "pre_approval" || fin.verificationType === "proof_of_funds")
  const expired = !!fin?.expiresAt && fin.expiresAt.getTime() < (a.now ?? new Date()).getTime()
  const vendorRef = (fin?.signals ?? []).map((x) => (x.metadata as Record<string, unknown> | undefined)?.lender_vendor_id).find((v) => typeof v === "string") as string | undefined
  let lenderIsLenderVendor = false
  if (vendorRef) {
    const { data: v, error: vErr } = await supabase.from("vendors").select("id, category, status").eq("id", vendorRef).eq("brokerage_id", a.brokerageId).maybeSingle()
    if (vErr) notes.push(`the lender vendor could not be read (${vErr.message})`)
    const { isLenderVendorCategory } = await import("@/lib/kernel/lender-linkage")
    lenderIsLenderVendor = !!v && isLenderVendorCategory((v as { category: string | null }).category)
  }
  const { data: deal, error: dErr } = await supabase.from("transactions").select("id, stage").eq("brokerage_id", a.brokerageId).eq("contact_id", a.contactId).in("stage", ["UNDER_CONTRACT", "INSPECTION", "APPRAISAL", "FINANCING_PENDING", "CLOSING_PREP"]).limit(1).maybeSingle()
  if (dErr) notes.push(`the buyer's deals could not be read (${dErr.message}) — no deal-desk hand-off`)
  // What the buyer SAID they want, in their own words (recordStatedCriteriaTurn's utterance ledger), newest first.
  const { data: crit, error: crErr } = await supabase.from("buyer_criteria_utterances").select("literal_text, created_at").eq("brokerage_id", a.brokerageId).eq("contact_id", a.contactId).order("created_at", { ascending: false }).limit(5)
  if (crErr) notes.push(`the buyer's stated criteria could not be read (${crErr.message})`)
  const statedCriteria = ((crit ?? []) as Array<{ literal_text?: string | null }>).map((r) => r.literal_text ?? "").filter((x) => typeof x === "string" && x.trim())
  return {
    ok: true, notes,
    facts: {
      agentUserId, contactLocationId: contact.location_id ?? null, agentLocationId, consent, lenderStatus: contact.lender_status ?? null,
      preApproval: { verified, expired, lenderVendorId: vendorRef ?? null, lenderIsLenderVendor },
      underContract: deal ? { transactionId: (deal as { id: string }).id, stage: String((deal as { stage: string }).stage) } : null,
      statedCriteria,
    },
  }
}

/**
 * PURE (wave 159, ZD2 — P16): the recap's LAST LINE, written from the planned step — what the buyer reads as their next step.
 * Buyer-facing words only: no manager names, no lead-desk talk, no lender pushed (the lender line is a QUESTION), no figure.
 */
function buyerFacingNextStep(plan: Pick<BuyerNextStepPlan, "stage" | "homes">): string {
  const one = plan.homes.length === 1 ? plan.homes[0] : null
  switch (plan.stage) {
    case "offer_prep": return one ? `If ${one} is the one, the next step is talking through an offer together — whenever you're ready.` : `If one of the homes you loved is the one, the next step is talking through an offer together — whenever you're ready.`
    case "ask_lender_consent": return `Before an offer, it helps to have financing lined up — are you already working with a lender, or would you like an introduction?`
    case "second_showing": return one ? `Want a second look at ${one}? Reply here and we'll set one up.` : `Want a second look at the homes you liked? Reply here and we'll set those up.`
    case "deal_desk": return `Your closing team has today's notes, so everything you saw carries forward to closing.`
    case "lead_desk": return `Thanks for touring today — we'll be in touch about what comes next.`
    default: return `Thanks for touring today — tell me what mattered most and I'll tune the next set to match.`
  }
}

/**
 * After a tour COMPLETES, build the recap from the stops' real ratings, push ONE buyer-
 * portal value card (transparency_updates, update_type "tour_recap"), and stamp
 * tours.report_sent_at + report_url IF NOT ALREADY SET.
 *
 * Idempotent on the CARD, not on report_sent_at: finalizeTour() stamps report_sent_at at
 * LOCK-IN when it sends the buyer the confirmed itinerary report — keying the recap on
 * that column would silently skip every tour that went through the designed flow. So we
 * key on the recap card itself (transparency_updates, update_type "tour_recap",
 * metadata.tour_id) and never clobber finalizeTour's stamp. Never throws.
 */
export async function pushTourRecap(
  tourId: string,
  client?: Svc,
  opts: { now?: Date; copyGenerator?: CopyGenerator; reassess?: typeof import("@/lib/intent/movement-signals").reassessExistingContact } = {},
): Promise<PushRecapResult> {
  const supabase = client ?? (await import("@/lib/supabase/service")).createServiceClient()
  const now = opts.now ?? new Date()
  const base: PushRecapResult = { ok: false, tourId, pushed: false, loved: 0, liked: 0, total: 0 }

  const { data: tour } = await supabase
    .from("tours")
    .select("id, brokerage_id, contact_id, status, report_sent_at, report_url")
    .eq("id", tourId)
    .maybeSingle()
  if (!tour) return { ...base, reason: "tour_not_found" }
  if (!(tour as any).contact_id || !(tour as any).brokerage_id) return { ...base, reason: "missing_owner" }

  // IDEMPOTENCY — a recap card for THIS tour already exists (any day). Skip.
  const { data: existingCard } = await supabase
    .from("transparency_updates")
    .select("id")
    .eq("contact_id", (tour as any).contact_id)
    .eq("update_type", "tour_recap")
    .contains("metadata", { tour_id: tourId })
    .limit(1)
    .maybeSingle()
  if (existingCard) {
    return { ...base, ok: true, reason: "already_recapped" }
  }

  const { data: stopRows } = await supabase
    .from("tour_stops")
    .select("property_address, buyer_interest_level, buyer_note, order_index")
    .eq("tour_id", tourId)
    .order("order_index", { ascending: true })

  const ratings: RecapStopRating[] = (stopRows ?? []).map((r: any) => ({
    propertyAddress: r.property_address ?? "a home on your tour",
    interestLevel: (r.buyer_interest_level ?? null) as InterestLevel | null,
    note: r.buyer_note ?? null,
  }))

  // Resolve buyer first name for warmth (best-effort).
  let buyerFirstName: string | null = null
  const { data: contact } = await supabase
    .from("contacts")
    .select("first_name")
    .eq("id", (tour as any).contact_id)
    .maybeSingle()
  buyerFirstName = (contact as any)?.first_name ?? null

  const recap = composeTourRecap(ratings, { buyerFirstName })
  // THE NEXT STEP, PLANNED (wave 159, ZD2 — RA10 / P16): what the Shopping Agent hands on, to whom, on which consented channel.
  const journey = await readBuyerJourneyFacts(supabase, { brokerageId: (tour as any).brokerage_id, contactId: (tour as any).contact_id, now })
  const { scanFairHousing } = await import("@/lib/buyer-search/fair-housing")
  const plan = journey.ok ? planBuyerNextStep(ratings, recap, journey.facts, (t) => scanFairHousing(t)) : null
  if (!journey.ok) console.error(`[tour-optimizer] tour ${tourId}: no next-step plan — ${journey.reason}`)
  base.loved = recap.loved
  base.liked = recap.liked
  base.total = recap.total

  // PERSONA-AWARE next step — deterministic fallback = recap.nextStep. Fair-Housing safe.
  const { generatePersonaCopy, loadContactPersona } = await import("@/lib/kernel/ai-copy")
  const persona = await loadContactPersona(supabase, (tour as any).contact_id).catch(() => ({ audience: "buyer" as const }))
  const facts = [
    `The buyer toured ${recap.total} ${recap.total === 1 ? "home" : "homes"} today`,
    recap.loved > 0 ? `They loved ${recap.loved}` : "They are still weighing options",
    recap.liked > 0 ? `They liked ${recap.liked}` : "No clear favorites yet",
    "This is a friendly recap with a low-pressure next step",
    ...(plan ? [`The planned next step: ${buyerFacingNextStep(plan)}`] : []),
  ]
  const warmNextStep = (
    await generatePersonaCopy(
      {
        goal: "a short, warm one-sentence next step closing out a same-day tour recap for the buyer (no pressure, no protected-class or lifestyle language)",
        facts,
        channel: "portal",
        persona: { ...persona, audience: "buyer", situation: "buyer who just finished a home tour" },
        words: 30,
      },
      { body: plan ? buyerFacingNextStep(plan) : recap.nextStep },
      { generator: opts.copyGenerator },
    )
  ).body

  const summary = [
    recap.body.split("\n")[0], // the count sentence
    ...recap.perHome,
    warmNextStep,
  ].join("\n")

  const title =
    recap.loved > 0
      ? `Your tour recap — ${recap.loved} home${recap.loved === 1 ? "" : "s"} you loved`
      : `Your tour recap — ${recap.total} home${recap.total === 1 ? "" : "s"} today`

  const portalUrl = `/portal/${(tour as any).contact_id}/showings`

  const { pushPortalValueCard } = await import("@/lib/kernel/portal-value")
  const pushed = await pushPortalValueCard(
    {
      brokerageId: (tour as any).brokerage_id,
      contactId: (tour as any).contact_id,
      title,
      summary,
      updateType: "tour_recap",
      now,
      metadata: {
        tour_id: tourId,
        signature: tourRecapSignature(tourId),
        loved: recap.loved,
        liked: recap.liked,
        maybe: recap.maybe,
        no: recap.no,
        rated: recap.rated,
        total: recap.total,
        per_home: recap.perHome,
        portal_url: portalUrl,
        buyer_safe: true,
        next_step_plan: plan ? { stage: plan.stage, to: plan.to, homes: plan.homes, why: plan.why, channel: plan.channel, channel_why: plan.channelWhy, consent: plan.consent, lender_vendor_id: plan.lender?.vendorId ?? null, scope: plan.scope, tuning: plan.tuning, fair_housing_removed: plan.fairHousingRemoved } : { unavailable: journey.ok ? null : journey.reason },
      },
    },
    supabase,
  )
  // The hand-off: a manager signal carrying the plan's context and consent (never the lead desk's scores, never another
  // buyer's data). A step that stays with the Shopping Agent is its own work, recorded on the card above.
  if (plan && plan.to !== "shopping_agent") {
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    const sig = await publishManagerSignal({
      brokerageId: (tour as any).brokerage_id, fromManager: "shopping_agent", toManager: plan.to, signalType: plan.signalType,
      message: `Tour recap → ${plan.stage.replace(/_/g, " ")}: ${plan.why[0]}`, entityType: "tour", entityId: tourId, contactId: (tour as any).contact_id,
      payload: { stage: plan.stage, homes: plan.homes, why: plan.why, channel: plan.channel, consent: plan.consent, lender_vendor_id: plan.lender?.vendorId ?? null, scope: plan.scope, tuning: plan.tuning, ...(plan.deal ? { transaction_id: plan.deal.transactionId, deal_stage: plan.deal.stage } : {}) },
    }, supabase)
    if (!sig.ok) console.error(`[tour-optimizer] tour ${tourId}: the ${plan.stage} hand-off was not filed — ${sig.reason}`)
  }

  // THE SELLER SIDE (wave 159, lane AL): a buyer who, the agent's tour notes say, also needs to sell opens the seller path ONCE through
  // the canonical existing-contact door (reassessExistingContact, seller_appointment_request — one C9 record on the SAME contact:
  // never a new lead or contact, so the contact's agent stays the agent of record). Idempotent on the tour (the record's reference).
  // The notes are the AGENT's (Dec 23 review C, P1-4): the record is filed as the agent relaying the buyer (notedBy "agent" — an
  // inference from staff's note, lower than the person's own words) and captured by staff, never as reported by the buyer themselves.
  const sellerWords = buyerSellerIntentWords(ratings.map((r) => r.note))
  let sellerHandoff: PushRecapResult["sellerHandoff"]
  if (sellerWords) {
    const reassess = opts.reassess ?? (await import("@/lib/intent/movement-signals")).reassessExistingContact
    const r = await reassess(supabase as never, {
      brokerageId: (tour as any).brokerage_id, contactId: (tour as any).contact_id, capturedBy: "staff",
      change: { kind: "seller_appointment_request", referenceId: `tour:${tourId}`, notedBy: "agent", summary: `the buyer's agent noted on a home tour that the buyer may also need to sell ("${sellerWords}") — the agent's note, not the buyer's own words`, at: now.toISOString(), quote: sellerWords },
    }).catch((e: unknown) => ({ status: "refused" as const, reason: e instanceof Error ? e.message : String(e), recordId: null }))
    sellerHandoff = { status: r.status, reason: r.reason, recordId: r.recordId ?? null }
    if (r.status === "refused") console.error(`[tour-optimizer] tour ${tourId}: the seller side was not opened — ${r.reason}`)
  }

  // Stamp tours.report_sent_at + report_url ONLY when unset — finalizeTour() already
  // stamps them at lock-in for the itinerary report, and that record must not be
  // overwritten. (The recap's own idempotency is the card above, not this column.)
  if ((tour as any).report_sent_at == null) {
    const { error: reportStampErr } = await supabase
      .from("tours")
      .update({ report_sent_at: now.toISOString(), report_url: (tour as any).report_url ?? portalUrl })
      .eq("id", tourId)
    if (reportStampErr) console.error(`[tour-optimizer] tour report NOT stamped sent: ${reportStampErr.message}`)
  }

  return { ...base, ok: true, pushed: pushed.pushed, cardId: pushed.id, ...(sellerHandoff ? { sellerHandoff } : {}) }
}

// ─── RUNNER (brokerage sweep — used by the cron) ──────────────────────────────────

export interface TourOptimizerResult {
  toursOptimized: number
  recapsPushed: number
  routesPersisted: number
}

/**
 * Sweep a brokerage: (a) optimize routes for tours in status 'planned' not yet optimized,
 * and (b) push recaps for recently completed tours that have no recap card yet (card-keyed
 * idempotency — report_sent_at belongs to finalizeTour's lock-in itinerary report).
 * Idempotent at the per-tour level. Never throws on a single tour.
 */
export async function runTourOptimizer(
  brokerageId: string,
  opts: { now?: Date; copyGenerator?: CopyGenerator; resolveCoords?: ResolveCoords } = {},
  client?: Svc,
): Promise<TourOptimizerResult> {
  const supabase = client ?? (await import("@/lib/supabase/service")).createServiceClient()
  const now = opts.now ?? new Date()
  const result: TourOptimizerResult = { toursOptimized: 0, recapsPushed: 0, routesPersisted: 0 }

  // (a) Planned tours not yet optimized.
  const { data: planned } = await supabase
    .from("tours")
    .select("id")
    .eq("brokerage_id", brokerageId)
    .eq("status", "planned")
    .is("total_drive_time_minutes", null)
    .limit(200)
  for (const t of (planned ?? []) as any[]) {
    try {
      const r = await optimizeTourRoute(t.id, supabase, { now, resolveCoords: opts.resolveCoords })
      if (r.ok && r.reason !== "already_optimized") {
        result.toursOptimized += 1
        if (r.routeId) result.routesPersisted += 1
      }
    } catch {
      /* per-tour failure must not break the sweep */
    }
  }

  // (b) RECENT completed tours — the recap window. NOT keyed on report_sent_at
  // (finalizeTour stamps that at lock-in for the itinerary report); pushTourRecap's own
  // card-existence check is the idempotency, so re-sweeping a recapped tour is a no-op.
  // 14-day lookback bounds the sweep: a same-day recap has no business landing weeks late.
  const recapSince = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const { data: completed } = await supabase
    .from("tours")
    .select("id")
    .eq("brokerage_id", brokerageId)
    .eq("status", "completed")
    .gte("tour_date", recapSince)
    .limit(200)
  for (const t of (completed ?? []) as any[]) {
    try {
      const r = await pushTourRecap(t.id, supabase, { now, copyGenerator: opts.copyGenerator })
      if (r.ok && r.reason !== "already_recapped") result.recapsPushed += 1
    } catch {
      /* per-tour failure must not break the sweep */
    }
  }

  return result
}
