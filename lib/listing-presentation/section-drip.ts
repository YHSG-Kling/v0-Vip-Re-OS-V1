/**
 * lib/listing-presentation/section-drip.ts
 *
 * Wave 39 — the seller-facing pre-listing drip. Splits the full listing
 * presentation (CMA mixed in) into ordered SECTIONS and schedules them to drip
 * to the seller via email + portal across the window between now and the
 * listing appointment — selling the relationship + the market before the
 * meeting.
 *
 * HARD RULE: every section is seller-safe (price_withheld). The CMA section
 * presents MARKET context only and defers the home's valuation to the in-person
 * meeting (scrubbed via lib/cma/customer-facing-guard).
 *
 * DELIVERY SHAPE (the owner's ruling): ONE reel per email, each embedding a
 * clickable thumbnail, spaced across a timetable that finishes before the
 * listing appointment. planPresentationSections IS that timetable — there is
 * exactly one scheduler; deliverDueSections IS the delivery path — there is
 * exactly one sender, and it is the canonical dispatchEmail gate.
 *
 * The pure planner (planPresentationSections), the pure reel→section map
 * (planChapterReelSections) and the pure composer (composeSectionEmail) are
 * unit-tested; materialize/attach/deliver use the service client. Not
 * server-only — never import from a client component.
 */
import { createHash } from "node:crypto"
import { createServiceClient } from "@/lib/supabase/service"
import {
  redactPriceAmounts, scrubSuggestedPriceKeys, containsPriceAmount, buildSellerSafeCma,
  sellerPrivateFiguresOf, findSellerPrivateFigures,
  type PresentationLike, type SellerPrivateFigure,
} from "@/lib/cma/customer-facing-guard"
import { videoThumbnailEmbed } from "@/lib/video/video-thumbnail-embed"
import { AVATAR_WORDS_PER_MINUTE } from "@/lib/video/duration-model"
// THE resolver — one definition of "what is the playable URL + thumbnail for
// this finished video?", across BOTH engines (D-ID ai_video_projects and
// Remotion remotion_composition_renders). Type-only here so the drip cron's
// module graph is unchanged; the implementation is imported at the call site.
import type { PlayableVideo } from "@/lib/video/playable-video"
// The two receipts materialize used to compute and DISCARD (§1.2 — the reader
// half is built below). Type-only, for the same module-graph reason: the
// implementations are still reached by dynamic import inside materialize.
import type { RenderSectionsResult, MeetingReelResult } from "./section-render"
import type { NarrateResult } from "./section-narration-orchestrator"
import { arbitrateSectionDelivery } from "@/lib/ai-isa/followup-arbiter"
// The delivery arbiter lives beside this file; re-exported so its proof keeps one import root.
export { arbitrateSectionDelivery } from "@/lib/ai-isa/followup-arbiter"

export interface SectionSpec { key: string; title: string; body: Record<string, unknown> }

/** Canonical seller-facing section sequence (relationship + market sell; the
 *  home's value is deferred to the meeting). */
export const SECTION_SEQUENCE: SectionSpec[] = [
  { key: "intro",       title: "Meet Your Listing Team",   body: { kind: "intro" } },
  { key: "market",      title: "Your Market Right Now",    body: { kind: "market", shows: ["price_trend", "comparable_sales", "days_on_market"] } },
  { key: "credibility", title: "Why Sellers Choose Us",    body: { kind: "credibility" } },
  { key: "marketing",   title: "How We Sell Your Home",    body: { kind: "marketing" } },
  { key: "process",     title: "What To Expect",           body: { kind: "process" } },
  // WAVE 158 (158E): this touch is the SELLER-PREP chapter — built on the seller's own answers (their updates, systems, repairs),
  // with the market context beside it. Still price-withheld: the home's value is covered in person, never here.
  { key: "cma",         title: "Getting Your Home Ready",  body: { kind: "cma", market_only: true, chapter: "seller_prep", note: "Your home's value will be presented at our meeting." } },
  { key: "closing",     title: "Let's Talk Strategy",      body: { kind: "closing" } },
]

/** The seller's situation the chapter ORDER is chosen from (wave 159, ZD2 — RA09 / P16). Facts only; no figure travels here. */
export interface SellerOrderContext {
  /** The intake's upgrades basis — "not_answered" when the questionnaire has not been answered; null when no seller is linked. */
  intakeBasis: "seller_upgrades" | "no_upgrades" | "not_answered" | null
  /** Themes of the seller's own stated worry (seller-upgrades sellerWorryThemes), first-mentioned first. */
  worryThemes: readonly string[]
  /** The seller named repairs still needed. */
  repairsNamed: boolean
  /** The property record's year built (title slide propertyFacts), when known. */
  yearBuilt: number | null
  appointmentAt: string | null
  now: Date
}
export interface SellerChapterOrder {
  /** SECTION_SEQUENCE re-ordered (intro first, closing last), each body carrying its emphasis and why. */
  sections: SectionSpec[]
  /** One line per reason the order moved, in the seller's terms (said on the receipt). Empty = deck order, and said so. */
  why: string[]
}

/**
 * PURE (wave 159, ZD2 — RA09 / P16): THE CHAPTER ORDER AND EMPHASIS, CHOSEN FROM THE SELLER'S SITUATION — not deck order for
 * everyone. The introduction always opens and the strategy conversation always closes; between them a chapter moves EARLY when
 * this seller's situation calls for it, and is kept BRIEF when the runway is short:
 *   · short notice (the meeting within 48 hours) → the market and getting the home ready first; who we are and how we market, brief;
 *   · no questionnaire answers → the questions that shape the plan come right after the introduction (retitled, never padded);
 *   · an older home (30+ years by the record) or repairs they named → getting the home ready comes early;
 *   · their biggest worry → the chapter that answers it comes early (showings → how we sell, timing → what to expect,
 *     price → the market, condition → getting ready).
 * Ties keep deck order; with nothing to go on the order is the deck's, and `why` says so. A buyer consultation never comes here
 * (BUYER_SECTION_SEQUENCE is its own).
 * @proofSeam scripts/wave159-zd2-guard.ts (wave 159 round Z) drives sellerChapterOrder directly on fixture inputs; its production caller is in this file.
 */
export function sellerChapterOrder(ctx: SellerOrderContext): SellerChapterOrder {
  const base = new Map(SECTION_SEQUENCE.map((s, i) => [s.key, i * 10]))
  const lift = new Map<string, number>()
  const why: string[] = []
  const brief = new Set<string>()
  const retitle = new Map<string, string>()
  const reasonOf = new Map<string, string>()
  const move = (key: string, by: number, reason: string) => {
    if (by > (lift.get(key) ?? 0)) { lift.set(key, by); reasonOf.set(key, reason) }
  }
  const hours = ctx.appointmentAt ? (new Date(ctx.appointmentAt).getTime() - ctx.now.getTime()) / 3_600_000 : null
  if (hours !== null && Number.isFinite(hours) && hours > 0 && hours <= 48) {
    const h = Math.max(1, Math.round(hours))
    move("market", 45, `your meeting is ${h} hours away — what buyers near you are doing comes first`)
    move("cma", 44, `your meeting is ${h} hours away — getting the home ready comes early`)
    move("process", 15, `your meeting is ${h} hours away — what to expect, before the brief parts`)
    brief.add("credibility"); brief.add("marketing")
    why.push(`Your meeting is ${h} hours away, so the market and getting your home ready come first; who we are and how we market are kept brief.`)
  }
  if (ctx.intakeBasis === "not_answered") {
    move("cma", 50, "we have not heard your answers yet — the questions that shape your plan come right after the introduction")
    retitle.set("cma", "Questions That Shape Your Plan")
    why.push("We have not heard your answers yet, so the questions that shape your plan come right after the introduction.")
  }
  const age = ctx.yearBuilt && ctx.yearBuilt > 1700 ? ctx.now.getUTCFullYear() - ctx.yearBuilt : null
  if ((age !== null && age >= 30) || ctx.repairsNamed) {
    const r = age !== null && age >= 30 ? `your home was built in ${ctx.yearBuilt} — getting it ready comes early` : "you named repairs — getting the home ready comes early"
    move("cma", 30, r)
    why.push(`${r[0].toUpperCase()}${r.slice(1)}.`)
  }
  const WORRY_CHAPTER: Record<string, [string, string]> = {
    showings: ["marketing", "showings are your biggest worry — how showings and marketing work comes early"],
    timing: ["process", "timing is your biggest worry — what to expect, step by step, comes early"],
    price: ["market", "price is your biggest worry — what buyers near you are paying for homes like yours comes early"],
    condition: ["cma", "the home's condition is your biggest worry — getting it ready comes early"],
  }
  const theme = ctx.worryThemes.find((t) => WORRY_CHAPTER[t])
  if (theme) { const [k, r] = WORRY_CHAPTER[theme]; move(k, 40, r); brief.delete(k); why.push(`${r[0].toUpperCase()}${r.slice(1)}.`) }
  // A lifted chapter goes ahead of every unlifted one (the larger lift first); ties and the unlifted keep the deck's order.
  const middle = SECTION_SEQUENCE.filter((s) => s.key !== "intro" && s.key !== "closing")
    .sort((a, b) => (lift.get(b.key) ?? 0) - (lift.get(a.key) ?? 0) || (base.get(a.key) ?? 0) - (base.get(b.key) ?? 0))
  const ordered = [SECTION_SEQUENCE[0], ...middle, SECTION_SEQUENCE[SECTION_SEQUENCE.length - 1]]
  const sections = ordered.map((s) => ({
    ...s,
    title: retitle.get(s.key) ?? s.title,
    body: { ...s.body, emphasis: lift.has(s.key) ? "lead" : brief.has(s.key) ? "brief" : "standard", ...(reasonOf.has(s.key) ? { order_reason: reasonOf.get(s.key) } : brief.has(s.key) ? { order_reason: "kept brief — the runway before your meeting is short" } : {}) },
  }))
  return { sections, why: why.length ? why : ["Nothing in your situation calls for a different order, so the chapters keep the deck's order."] }
}

/** PURE — the property record's year built from a deck's title slide (content.propertyFacts), or null. */
function deckYearBuilt(slideDeck: unknown): number | null {
  const cover = Array.isArray(slideDeck) ? (slideDeck as Array<Record<string, any>>).find((s) => s?.layout === "title" && s?.content?.propertyFacts) : null
  const y = Number(cover?.content?.propertyFacts?.yearBuilt)
  return Number.isInteger(y) && y > 1700 ? y : null
}

// TOMBSTONE (wave 150, lane 150SZ — owner ruling "no fixed timetables anywhere"; wave-149 §4 carried C-4): the
// 7-day fallback drip window (DEFAULT_DRIP_WINDOW_DAYS) used when a presentation has NO appointment_at is gone. Its
// survivor is the arbiter: with no appointment every section is planned as due now (planPresentationSections given
// appointmentAt = now), and each section after the first asks the ONE arbiter at delivery whether to send it now or
// hold it a bounded time — deliverDueSections → arbitrateSectionDelivery (below), arbitrateFollowUp in
// lib/ai-isa/followup-arbiter.ts. A known appointment still bounds the plan (the seller's own date is a service date).
// WAVE 157 (lane 157M.1): that no-appointment mode is now SAID rather than smuggled — a caller with no appointment passes
// `appointmentAt: null` (materializePresentationSections / attachChapterReelsToSections below), and the planner returns
// exactly what it returned before for "appointmentAt = now": every section due now, the arbiter spacing them at delivery.

export interface PlanInput {
  presentationId: string
  brokerageId:    string
  contactId?:     string | null
  /** The BOOKED appointment — the real horizon. null = no appointment on file → the follow-up arbiter spaces the parts. */
  appointmentAt:  string | Date | null
  now?:           Date
  sections?:      SectionSpec[]
  bufferHoursBeforeAppt?: number
  /**
   * The least time between two planned touches. Default 12 h — the platform fatigue floor the delivery arbiter already
   * enforces on its fallback (lib/ai-isa/followup-policy.ts guardrails.minHoursBetweenTouches), so the plan never asks it
   * for something it would then refuse.
   */
  minSpacingHours?: number
  channel?:       "email" | "portal" | "both"
  /** Market narrative (price-free) merged into the CMA section. */
  marketNarrative?: string | null
  /** WAVE 158 (158E): the seller-prep plan built on the seller's own answers (lib/cma/seller-upgrades.ts sellerPrepRecommendations),
   *  merged into the `cma` (seller-prep) touch. Every string is run through the price redactor. */
  sellerPrep?: { basis: string; items: Array<{ title: string; why: string; basis: string }> } | null
  /** WAVE 158 (158E, T11): did the agent RECORD the short-notice acknowledgement for this booking (lead_time_policy.short_notice)?
   *  false → a runway too short for the full programme gets NO compressed substitute yet: every touch waits, said on the row, until
   *  the acknowledgement exists. undefined → not asked (a caller with no booking record). */
  shortNoticeAcknowledged?: boolean
  /** WAVE 159 (Y1B): the APPOINTMENT's IANA zone — chapter days are counted in it (UTC, said on the plan, when unknown). */
  timeZone?: string | null
  /** WAVE 159 (Y1B): the tenant's send window (followup-policy guardrails.quietHours); the legal 8–21 when not read. */
  sendWindow?: { startHour: number; endHour: number } | null
  /** WAVE 159 (Y1B): narration words per section key (from the approved deck) — chapters are balanced and timed by them. */
  sectionWords?: Record<string, number> | null
  /** WAVE 159 (Y1B): chapters already delivered to the seller — a re-plan numbers its chapters after them ("Chapter 3 of 4",
   *  never a second "Chapter 1"). 0 / absent for a fresh plan. */
  chapterIndexOffset?: number
}

/** WAVE 158 (158E, T11): the plan state a touch waits in until the agent acknowledges a short-notice booking (§6: one spelling). */
export const AWAITING_SHORT_NOTICE_ACK = "awaiting_short_notice_acknowledgement"

/** WAVE 158 (158E, T11) — PURE: did the booking's door record the agent's short-notice acknowledgement? A standard booking needs
 *  none (true); a short-notice stamp with short_notice.acknowledged_by_user_id is acknowledged; anything else is not (false).
 * @proofSeam scripts/wave158-e-guard.ts calls shortNoticeAcknowledgedFromPolicy directly on fixture inputs; production caller in this file: readShortNoticeAcknowledged. */
export function shortNoticeAcknowledgedFromPolicy(leadTimePolicy: unknown): boolean {
  if (!leadTimePolicy || typeof leadTimePolicy !== "object") return false
  const p = leadTimePolicy as Record<string, unknown>
  if (p.mode === "standard" && p.full_programme_available === true) return true
  const sn = p.short_notice
  return !!sn && typeof sn === "object" && typeof (sn as Record<string, unknown>).acknowledged_by_user_id === "string" && !!(sn as Record<string, unknown>).acknowledged_by_user_id
}

export interface PlannedSection {
  presentation_id: string
  brokerage_id:    string
  contact_id:      string | null
  section_key:     string
  section_order:   number
  title:           string
  body:            Record<string, unknown>
  channel:         "email" | "portal" | "both"
  price_withheld:  true
  /** 'scheduled' = a planned touch the drip delivers; 'pending' = kept on the plan but NOT sent (no runway for it). */
  status:          "scheduled" | "pending"
  scheduled_for:   string
}

// TOMBSTONE (wave 159, round Y, lane Y1B — owner addendum 2026-12-09 §1D: "may not … skip required content from the deck"):
// SHORT_RUNWAY_SECTION_PRIORITY ranked which sections a short runway KEPT; the rest were withheld. A short runway now keeps
// every section and carries them in fewer, longer chapters — survivor: planChapterCalendar / groupSectionsIntoChapters below.

export type SectionRunwayMode = "full" | "condensed" | "arbiter" | "appointment_passed"

export interface SectionRunway {
  mode: SectionRunwayMode
  /** Hours between now and (appointment − buffer); null with no appointment. */
  runwayHours: number | null
  /** How many touches the runway carries at the minimum spacing (all of them in arbiter / full mode). */
  capacity: number
  /** section_keys planned as 'scheduled', in drip order. */
  scheduledKeys: string[]
  /** section_keys kept on the plan as 'pending' — not sent, because there is no runway for them. */
  withheldKeys: string[]
  /** True only when every section is scheduled across a real booked runway. Never true for a condensed plan. */
  fullProgramme: boolean
  /** WAVE 159 (round Y, Y1B — G159-N05/N06): the CHAPTER MESSAGES the runway carries, in send order — one per appointment-local
   *  day at most, on alternate days counted back from the appointment (−1, −3, −5, …), each covering consecutive sections so the
   *  whole deck is covered. Absent in arbiter / appointment-passed mode. */
  chapters?: ChapterSlot[]
  /** The zone the days were counted in, and where it came from ("utc_fallback" when none was given or it was not a zone). */
  timeZone?: { zone: string; source: "given" | "utc_fallback" }
}

/** WAVE 159 (Y1B): one chapter message — when it goes, and which sections it carries (the first is the row that sends). */
export interface ChapterSlot {
  /** 1-based position in the series. */
  index: number
  of: number
  at: string
  /** The appointment-local calendar day it goes on (YYYY-MM-DD) and how many days before the appointment's day that is. */
  localDay: string
  daysBefore: number | null
  covers: string[]
  leadKey: string
  /** Seconds the chapter's narration needs (words ÷ pace, caption legibility, slide dwell) when the words are known. */
  estimatedSeconds: number | null
}

/** WAVE 159 (Y1B): body.plan.state of a section that rides INSIDE an earlier row's chapter message (one vocabulary, §6). It is
 *  never sent on its own; it is stamped delivered only when the chapter carrying it was actually delivered. */
export const CARRIED_IN_CHAPTER = "carried_in_chapter"
/** WAVE 159 (Y1B, addendum §1D): the normal runway — at least seven days. Shorter is short notice (fewer, longer chapters). */
export const NORMAL_RUNWAY_DAYS = 7
/** The local hour a chapter goes when the day allows it (inside the tenant's send window; clamped into it). */
const PREFERRED_CHAPTER_HOUR = 10
/** The legal send window (lib/ai-isa/followup-policy.ts LEGAL_SEND_WINDOW) — the default when a caller has not read the tenant's. */
const DEFAULT_SEND_WINDOW = Object.freeze({ startHour: 8, endHour: 21 })

// ── CHAPTER LENGTH FROM THE WORDS (Y1B, G159-N04/N05 — addendum §1C "determine duration from actual narration and reading
// speed … captions, screen legibility"). PURE; the planner, the chapter generator and the guard read ONE arithmetic.
// TOMBSTONE (wave 159 round Y, opposite-missing census 3): CHAPTER_NARRATION_WPM (135) was a second copy of the avatar's spoken
// pace, exported and imported by nobody. The survivor is lib/video/duration-model.ts:279 AVATAR_WORDS_PER_MINUTE, which every
// other avatar-narration length already reads; chapters now read it too, so the two can never drift apart.
/** Caption paging (remotion-best-practices captions: a page switches no faster than every 1.2 s, ~4 words a page). */
const CAPTION_WORDS_PER_PAGE = 4
const CAPTION_PAGE_MIN_SECONDS = 1.2
/** A deck slide stays on screen long enough to be read. */
const SLIDE_DWELL_SECONDS = 8
/** Brand bumper in front and the call to action behind. */
const CHAPTER_BOOKEND_SECONDS = 6

/** PURE. Spoken words in a narration source (markup and URLs set aside). */
function narrationWordCount(text: string | null | undefined): number {
  if (typeof text !== "string") return 0
  return text.replace(/https?:\/\/\S+/g, " ").replace(/<[^>]+>/g, " ").split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length
}

/** PURE. How long a chapter must run to say these words, caption them legibly and show these slides: whichever is longest,
 *  plus the bookends. Minutes for a real chapter — never a 10-second flash. */
function chapterDurationSeconds(words: number, slides: number): number {
  const w = Math.max(0, Math.floor(words)), s = Math.max(0, Math.floor(slides))
  const spoken = (w / AVATAR_WORDS_PER_MINUTE) * 60
  const captions = Math.ceil(w / CAPTION_WORDS_PER_PAGE) * CAPTION_PAGE_MIN_SECONDS
  const dwell = s * SLIDE_DWELL_SECONDS
  return Math.round(Math.max(spoken, captions, dwell) + CHAPTER_BOOKEND_SECONDS)
}

/** PURE. Split keys (in order) into `k` consecutive groups whose weights are as even as the order allows; every group has at
 *  least one key. Nothing is dropped and nothing is reordered — the deck is covered exactly once. */
function groupSectionsIntoChapters(keys: readonly string[], weights: readonly number[], k: number): string[][] {
  const n = keys.length
  if (n === 0) return []
  const K = Math.max(1, Math.min(n, Math.floor(k) || 1))
  const w = keys.map((_, i) => (Number.isFinite(weights[i]) && weights[i] > 0 ? weights[i] : 1))
  const total = w.reduce((a, b) => a + b, 0)
  const out: string[][] = []
  let i = 0, acc = 0
  for (let c = 0; c < K; c++) {
    const after = K - c - 1
    const target = (total * (c + 1)) / K
    const g: string[] = []
    while (i < n) {
      if (g.length > 0) {
        if (n - i <= after) break
        if (after > 0 && Math.abs(acc + w[i] - target) > Math.abs(acc - target)) break
      }
      g.push(keys[i]); acc += w[i]; i++
    }
    out.push(g)
  }
  return out
}

/** PURE: wall-clock parts of an instant in an IANA zone, or null when the name is not a zone. */
function zoneParts(ms: number, zone: string): { y: number; m: number; d: number; h: number; mi: number } | null {
  try {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date(ms))
    const g = (t: string) => Number(p.find((x) => x.type === t)?.value)
    const r = { y: g("year"), m: g("month"), d: g("day"), h: g("hour") % 24, mi: g("minute") }
    return Object.values(r).every((v) => Number.isFinite(v)) ? r : null
  } catch { return null }
}

/** PURE: the instant a local wall-clock time names in `zone` (offset corrected until it reads back; DST-safe to the minute). */
function zonedInstant(y: number, m: number, d: number, h: number, mi: number, zone: string): number {
  const want = Date.UTC(y, m - 1, d, h, mi)
  let t = want
  for (let i = 0; i < 4; i++) {
    const p = zoneParts(t, zone)
    if (!p) return NaN
    const diff = want - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi)
    if (diff === 0) break
    t += diff
  }
  return t
}

/**
 * WAVE 159 (round Y, Y1B — G159-N05 / G159-N06; addendum §1D) — PURE. The chapter calendar the REAL runway carries.
 *   · Days are counted in the APPOINTMENT's zone back from the appointment's own day, on ALTERNATE days: −1, −3, −5, −7 …
 *     (a seven-day booking gets about four chapters, one every other day). A day only exists if it is still ahead.
 *   · On each day the chapter goes at the preferred hour inside the tenant's send window, never before now + the lead time,
 *     never after appointment − buffer. A day with no lawful moment is not a chapter day — no day is invented.
 *   · One chapter per day, so a seller never receives several chapter messages at once.
 *   · The deck's sections are grouped, in order, into as many chapters as there are days (up to one each) — a short runway
 *     gets FEWER, LONGER chapters that still cover the whole deck. Nothing is dropped.
 *   · No lawful day at all while the meeting is still ahead → one chapter at the first lawful moment (or now), carrying all.
 */
function planChapterCalendar(input: {
  appointmentAtMs: number
  nowMs: number
  keys: readonly string[]
  weights?: readonly number[]
  slidesPerKey?: readonly number[]
  bufferHours?: number
  leadHours?: number
  timeZone?: string | null
  sendWindow?: { startHour: number; endHour: number } | null
}): { chapters: ChapterSlot[]; timeZone: { zone: string; source: "given" | "utc_fallback" } } {
  const given = typeof input.timeZone === "string" && input.timeZone.trim() && zoneParts(0, input.timeZone.trim()) ? input.timeZone.trim() : null
  const zone = given ?? "UTC"
  const tz = { zone, source: given ? ("given" as const) : ("utc_fallback" as const) }
  const win = input.sendWindow && input.sendWindow.endHour > input.sendWindow.startHour ? input.sendWindow : DEFAULT_SEND_WINDOW
  const latest = input.appointmentAtMs - (input.bufferHours ?? 12) * 3_600_000
  const earliest = input.nowMs + (input.leadHours ?? 12) * 3_600_000
  const ap = zoneParts(input.appointmentAtMs, zone), today = zoneParts(input.nowMs, zone)
  const dayKey = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10)
  const slots: Array<{ at: number; localDay: string; daysBefore: number | null }> = []
  if (ap && today) {
    const todayUtc = Date.UTC(today.y, today.m - 1, today.d)
    for (let back = 1; back <= 400; back += 2) {
      const day = new Date(Date.UTC(ap.y, ap.m - 1, ap.d - back))
      const y = day.getUTCFullYear(), m = day.getUTCMonth() + 1, d = day.getUTCDate()
      if (Date.UTC(y, m - 1, d) < todayUtc) break
      const open = zonedInstant(y, m, d, win.startHour, 0, zone)
      const close = zonedInstant(y, m, d, win.endHour, 0, zone) - 15 * 60_000
      const preferred = zonedInstant(y, m, d, Math.min(Math.max(PREFERRED_CHAPTER_HOUR, win.startHour), win.endHour - 1), 0, zone)
      const lo = Math.max(open, earliest), hi = Math.min(close, latest)
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo > hi) continue
      let at = Math.min(Math.max(preferred, lo), hi)
      at = Math.ceil(at / 60_000) * 60_000 > hi ? Math.floor(at / 60_000) * 60_000 : Math.ceil(at / 60_000) * 60_000
      slots.push({ at, localDay: dayKey(y, m, d), daysBefore: back })
    }
  }
  slots.sort((a, b) => a.at - b.at)
  if (slots.length === 0) {
    // No lawful alternate day before the meeting: ONE chapter at the first in-window quarter-hour still before appointment −
    // buffer, else now (the sender's quiet-hours check still holds it to the window). Never zero while the meeting is ahead.
    let at = input.nowMs
    for (let t = Math.ceil(input.nowMs / 900_000) * 900_000; t <= latest; t += 900_000) {
      const p = zoneParts(t, zone)
      if (p && p.h + p.mi / 60 >= win.startHour && p.h + p.mi / 60 < win.endHour) { at = t; break }
    }
    const p = zoneParts(at, zone)
    slots.push({ at, localDay: p ? dayKey(p.y, p.m, p.d) : new Date(at).toISOString().slice(0, 10), daysBefore: null })
  }
  const k = Math.min(input.keys.length, slots.length)
  const use = slots.slice(slots.length - k)
  const groups = groupSectionsIntoChapters(input.keys, input.weights ?? [], k)
  const idx = new Map(input.keys.map((key, i) => [key, i]))
  const known = (input.weights ?? []).some((v) => Number.isFinite(v) && v > 0)
  const chapters = groups.map((covers, i) => {
    const words = covers.reduce((a, key) => a + (Number(input.weights?.[idx.get(key)!]) || 0), 0)
    const slides = covers.reduce((a, key) => a + (Number(input.slidesPerKey?.[idx.get(key)!]) || 1), 0)
    return { index: i + 1, of: groups.length, at: new Date(use[i].at).toISOString(), localDay: use[i].localDay, daysBefore: use[i].daysBefore, covers, leadKey: covers[0], estimatedSeconds: known ? chapterDurationSeconds(words, slides) : null }
  })
  return { chapters, timeZone: tz }
}

/**
 * PURE — how a plan fits the REAL runway. THE RULE (wave 157 owner ruling 4 + the confirmed defect): touches are spaced
 * across booking → (appointment − buffer); never more of them than the runway carries at the minimum spacing; never every
 * section on the booking timestamp. Measured at base 968ce599: an appointment inside the buffer made ALL seven sections
 * due at `now` (the "immediate drip" a simulator asserted as expected) — seven emails in one tick.
 *   · no appointment (null)          → 'arbiter': every section due now, spaced by the delivery arbiter (wave-150 ruling);
 *   · appointment already passed     → nothing scheduled;
 *   · runway ≥ seven days            → 'full': one chapter every other appointment-local day (wave 159, round Y);
 *   · shorter                        → 'condensed': the days that remain, fewer and LONGER chapters, the whole deck
 *                                      covered (at least ONE chapter while the meeting is still ahead).
 */
export function describeSectionRunway(input: Pick<PlanInput, "appointmentAt" | "now" | "sections" | "bufferHoursBeforeAppt" | "minSpacingHours" | "timeZone" | "sendWindow" | "sectionWords" | "chapterIndexOffset">): SectionRunway {
  const sections = input.sections ?? SECTION_SEQUENCE
  const keys = sections.map((s) => s.key)
  const N = sections.length
  if (input.appointmentAt === null || input.appointmentAt === undefined) {
    return { mode: "arbiter", runwayHours: null, capacity: N, scheduledKeys: keys, withheldKeys: [], fullProgramme: false }
  }
  const now = input.now ?? new Date()
  const apptMs = new Date(input.appointmentAt).getTime()
  if (!Number.isFinite(apptMs)) {
    // An unreadable date is not an appointment — the arbiter mode, said.
    return { mode: "arbiter", runwayHours: null, capacity: N, scheduledKeys: keys, withheldKeys: [], fullProgramme: false }
  }
  if (apptMs <= now.getTime()) {
    return { mode: "appointment_passed", runwayHours: 0, capacity: 0, scheduledKeys: [], withheldKeys: keys, fullProgramme: false }
  }
  const bufferMs = (input.bufferHoursBeforeAppt ?? 12) * 3_600_000
  const windowMs = apptMs - bufferMs - now.getTime()
  const runwayHours = Math.max(0, Math.round((windowMs / 3_600_000) * 10) / 10)
  // WAVE 159 (round Y, Y1B — G159-N05/N06, addendum §1D). TOMBSTONE: the capacity rule that stood here — floor(runway / 12 h)
  // touches, the rest WITHHELD by SHORT_RUNWAY_SECTION_PRIORITY ("not_in_runway") — sent a seven-day booking a part every
  // twelve hours and DROPPED deck sections on short notice. Survivor: planChapterCalendar (above) — one chapter every other
  // appointment-local day, every section carried by a chapter, fewer and longer chapters when the runway is short.
  const cal = planChapterCalendar({
    appointmentAtMs: apptMs, nowMs: now.getTime(), keys,
    weights: keys.map((k) => Number(input.sectionWords?.[k]) || 0),
    bufferHours: input.bufferHoursBeforeAppt ?? 12, leadHours: Math.max(1, input.minSpacingHours ?? 12),
    timeZone: input.timeZone ?? null, sendWindow: input.sendWindow ?? null,
  })
  const normal = apptMs - now.getTime() >= NORMAL_RUNWAY_DAYS * 24 * 3_600_000
  const covered = cal.chapters.flatMap((c) => c.covers)
  // A re-plan continues the seller's numbering after the chapters they already received.
  const off = Math.max(0, Math.floor(Number(input.chapterIndexOffset) || 0))
  return {
    mode: normal ? "full" : "condensed", runwayHours, capacity: cal.chapters.length,
    scheduledKeys: keys.filter((k) => covered.includes(k)),
    withheldKeys: keys.filter((k) => !covered.includes(k)),
    fullProgramme: normal && covered.length === N,
    chapters: off ? cal.chapters.map((c) => ({ ...c, index: c.index + off, of: c.of + off })) : cal.chapters,
    timeZone: cal.timeZone,
  }
}

/**
 * Pure: plan the seller-safe sections + their drip schedule across the REAL runway (describeSectionRunway is the rule).
 * The scheduled touches are spread evenly between `now` and `appointmentAt - buffer` so the last lands comfortably before
 * the meeting; a touch the runway cannot carry is kept as a 'pending' row naming why, never sent and never crammed onto
 * the booking timestamp. With no appointment every section is due now and the delivery arbiter spaces them. Every body
 * is scrubbed of price keys.
 */
export function planPresentationSections(input: PlanInput): PlannedSection[] {
  const sections = input.sections ?? SECTION_SEQUENCE
  const now = input.now ?? new Date()
  const channel = input.channel ?? "both"
  const runway = describeSectionRunway({ ...input, now, sections })
  const bufferMs = (input.bufferHoursBeforeAppt ?? 12) * 3_600_000
  const apptMs = input.appointmentAt === null || input.appointmentAt === undefined ? NaN : new Date(input.appointmentAt).getTime()
  // The withheld rows carry the moment they would have been needed by — the meeting's buffer edge (or now, if passed).
  const withheldAt = Number.isFinite(apptMs) ? Math.max(now.getTime(), apptMs - bufferMs) : now.getTime()
  // WAVE 159 (Y1B): which chapter carries each section. The FIRST section of a chapter is the row that sends (scheduled at the
  // chapter's time); the others ride inside it ('pending', CARRIED_IN_CHAPTER) and are never sent on their own.
  const chapterOf = new Map<string, ChapterSlot>()
  for (const c of runway.chapters ?? []) for (const key of c.covers) chapterOf.set(key, c)
  const titleOf = new Map(sections.map((s) => [s.key, s.title]))

  // T11: a compressed substitute only after the agent's recorded acknowledgement.
  const awaitingAck = runway.mode === "condensed" && input.shortNoticeAcknowledged === false
  return sections.map((s, i) => {
    const chapter = awaitingAck ? undefined : chapterOf.get(s.key)
    const arbiter = runway.mode === "arbiter"
    const scheduled = arbiter || (!!chapter && chapter.leadKey === s.key)
    const carried = !arbiter && !!chapter && chapter.leadKey !== s.key
    const at = arbiter ? now.getTime() : chapter ? Date.parse(chapter.at) : withheldAt
    // Merge the market narrative into the CMA section, then scrub any price keys.
    // The narrative is FREE TEXT (often AI-written) — the key scrub cannot see a
    // number inside it, so it goes through the text redactor first (wired
    // 2026-09-03; it used to land verbatim).
    const narrative = input.marketNarrative ? redactPriceAmounts(input.marketNarrative) : null
    const prep = s.key === "cma" && input.sellerPrep
      ? { basis: input.sellerPrep.basis, items: input.sellerPrep.items.slice(0, 8).map((it) => ({ title: redactPriceAmounts(it.title), why: redactPriceAmounts(it.why), basis: redactPriceAmounts(it.basis) })) }
      : null
    const merged = s.key === "cma" && (narrative || prep)
      ? { ...s.body, ...(narrative ? { market_narrative: narrative } : {}), ...(prep ? { seller_prep: prep } : {}) }
      : s.body
    // Every booked plan SAYS on the row which chapter carries the section (wave 159, Y1B); the arbiter plan's bodies are unchanged.
    const chapterNote = chapter ? {
      index: chapter.index, of: chapter.of, lead_key: chapter.leadKey, covers: chapter.covers, at: chapter.at,
      local_day: chapter.localDay, days_before: chapter.daysBefore, estimated_seconds: chapter.estimatedSeconds,
      time_zone: runway.timeZone?.zone ?? null, time_zone_source: runway.timeZone?.source ?? null,
    } : null
    const rawBody = runway.mode === "condensed" || runway.mode === "appointment_passed" || runway.mode === "full"
      ? {
          ...merged,
          plan: scheduled
            ? { state: "scheduled", programme: runway.mode, runway_hours: runway.runwayHours, ...(chapterNote ? { chapter: chapterNote } : {}) }
            : carried
              ? { state: CARRIED_IN_CHAPTER, programme: runway.mode, runway_hours: runway.runwayHours, chapter: chapterNote, reason: `goes inside chapter ${chapter!.index} of ${chapter!.of} ("${titleOf.get(chapter!.leadKey) ?? chapter!.leadKey}") — one message that day, never a message of its own` }
              : awaitingAck
                ? { state: AWAITING_SHORT_NOTICE_ACK, programme: runway.mode, runway_hours: runway.runwayHours, reason: "a short-notice booking gets a compressed series only after the agent records the short-notice acknowledgement" }
                : { state: "not_in_runway", programme: runway.mode, runway_hours: runway.runwayHours, reason: runway.mode === "appointment_passed" ? "the appointment has already passed" : `only ${runway.capacity} chapter(s) fit the ${runway.runwayHours}h before the meeting` },
        }
      : merged
    return {
      presentation_id: input.presentationId,
      brokerage_id:    input.brokerageId,
      contact_id:      input.contactId ?? null,
      section_key:     s.key,
      section_order:   i,
      title:           s.title,
      body:            scrubSuggestedPriceKeys(rawBody) as Record<string, unknown>,
      channel,
      price_withheld:  true as const,
      status:          scheduled ? ("scheduled" as const) : ("pending" as const),
      scheduled_for:   new Date(at).toISOString(),
    }
  })
}

// ── THE APPROVED DECK (wave 159, round Y, lane Y1B — G159-N04; addendum §1C "derive chapter boundaries and narration from that
// exact approved deck") ──────────────────────────────────────────────────────────────────────────────────────────────────
// ONE SEAM, ONE ACCESSOR. Lane Y1A owns the approved full deck: getApprovedDeck (lib/documents/presentation-deck.ts) answers
// only with the SELLER copy (seller_distribution — no value range, net, commission or payoff), only once a PERSON approved
// those exact bytes (approval bound to the version's sha256), and only with every chapter of a full listing presentation
// (FULL_DECK_SECTIONS). A newer unapproved version answers `awaiting_approval` — never the older approval. Every chapter and
// every narration in this file reads ONLY readApprovedDeck, and readApprovedDeck reads ONLY getApprovedDeck: any refusal is a
// HOLD (nothing narrated, nothing rendered, nothing sent from it).

export interface ApprovedDeckSection { key: string; title: string; order: number; narrationSource: string }
export interface ApprovedDeck { version: string; sha256: string; approvedAt: string; approvedBy: string; sections: ApprovedDeckSection[] }
export type ApprovedDeckRead = { ok: true; deck: ApprovedDeck } | { ok: false; code: string; refusal: string }

/**
 * THE SEAM (see above). Tenant-pinned (the caller's brokerage); a refused read is a refusal (fail closed), never "none". The
 * narration source is redacted once more on the way in (redactPriceAmounts) — the seller copy carries no figure, and a chapter
 * still never trusts that alone.
 */
async function readApprovedDeck(
  supabase: { from: (t: string) => any },
  presentationId: string,
  brokerageId?: string | null,
): Promise<ApprovedDeckRead> {
  if (!brokerageId) return { ok: false, code: "bad_input", refusal: "the workspace is not known, so no approved deck can be read" }
  try {
    const { getApprovedDeck } = await import("@/lib/documents/presentation-deck")
    const r = await getApprovedDeck({ brokerageId, presentationId }, { client: supabase as never })
    if (!r.ok) return { ok: false, code: r.code, refusal: r.reason }
    return {
      ok: true,
      deck: {
        version: String(r.version), sha256: r.sha256, approvedAt: r.approvedAt, approvedBy: r.approvedBy,
        sections: [...r.sections].sort((a, b) => a.order - b.order).map((sec) => ({
          key: sec.key, title: redactPriceAmounts(sec.title), order: sec.order, narrationSource: redactPriceAmounts(sec.narrationSource),
        })),
      },
    }
  } catch (e) {
    return { ok: false, code: "unreadable", refusal: `the approved deck could not be read (${(e as Error)?.message ?? String(e)})` }
  }
}

/**
 * WAVE 159 (Y1B) — WHERE EACH CHAPTER OF THE APPROVED DECK IS TOLD. The deck's nine chapters (FULL_DECK_SECTIONS) are the
 * presentation; the drip's sections are the days it is told on. Every deck chapter lands on exactly one drip section (nothing
 * dropped — addendum §1B "never shortened because the appointment is near"), and each listing drip section carries at least one.
 * A deck chapter whose drip section is not in this plan (the shorter set, an unknown key) goes with the plan's LAST section.
 */
const DECK_SECTION_TO_DRIP_KEY: Readonly<Record<string, string>> = Object.freeze({
  property_story: "intro", agent_team: "credibility", local_market: "market", comparable_sales: "market",
  marketing_plan: "marketing", selling_process: "process", cma_explanation: "cma", net_sheet: "closing", next_steps: "closing",
})

/** PURE. The approved deck's chapters each drip section tells, in deck order (every deck chapter exactly once). */
function deckSectionsByDripKey(deck: ApprovedDeck, keys: readonly string[]): Record<string, ApprovedDeckSection[]> {
  const out: Record<string, ApprovedDeckSection[]> = Object.fromEntries(keys.map((k) => [k, [] as ApprovedDeckSection[]]))
  if (keys.length === 0) return out
  for (const sec of [...deck.sections].sort((a, b) => a.order - b.order)) {
    const want = DECK_SECTION_TO_DRIP_KEY[sec.key]
    out[want && keys.includes(want) ? want : keys[keys.length - 1]].push(sec)
  }
  return out
}

/** PURE. The approved words each drip section carries — a chapter's length and balance come from them. */
function deckWordsBySectionKey(deck: ApprovedDeck, keys: readonly string[]): Record<string, number> {
  const by = deckSectionsByDripKey(deck, keys)
  return Object.fromEntries(keys.map((k) => [k, (by[k] ?? []).reduce((a, sec) => a + narrationWordCount(`${sec.title} ${sec.narrationSource}`), 0)]))
}

/** PURE. The ONLY words a narrator may speak for each drip section: its approved deck chapters' narration sources, nothing else. */
function deckNarrationBySectionKey(deck: ApprovedDeck, keys: readonly string[]): Record<string, string> {
  const by = deckSectionsByDripKey(deck, keys)
  return Object.fromEntries(keys.map((k) => [k, (by[k] ?? []).map((sec) => `${sec.title}. ${sec.narrationSource}`).join("\n\n")]))
}

/**
 * PURE. Wave 159 round Y review (C2): the idempotency key of one chapter clip. It names the PRESENTATION (two sellers with no
 * appointment, the same deck version and the same chapter index used to share one key, so seller B was e-mailed seller A's
 * avatar clip) and a stable hash of the drip sections the chapter covers (a re-plan that regroups the chapters used to reuse a
 * stale clip). A clip is never reused across presentations.
 * @proofSeam scripts/wave159-yrc-guard.ts asserts the key shape directly (review C2: presentation, appointment, deck version, position and covered sections) — deckChaptersForPlan in this file is its only product caller.
 */
export function chapterClipKey(a: { presentationId: string; appointmentId: string | null; deckVersion: string; index: number; of: number; covers: readonly string[] }): string {
  const coversHash = createHash("sha256").update([...a.covers].sort().join("|")).digest("hex").slice(0, 12)
  return `${a.presentationId}:${a.appointmentId ?? "no-appointment"}:${a.deckVersion}:${a.index}/${a.of}:${coversHash}`
}

/** One chapter clip of a plan, derived from the approved deck (deckChaptersForPlan). */
export interface DeckChapter {
  index: number; of: number; title: string; leadKey: string; covers: string[]; deckSectionKeys: string[]
  narrationSource: string; words: number; slides: number; estimatedSeconds: number
  deckVersion: string; deckSha256: string; idempotencyKey: string; at: string | null
}

/**
 * PURE (wave 159, Y1B — G159-N04 POSITIVE). The chapter clips of THIS plan, derived from the APPROVED deck: chapter i tells the
 * deck chapters of the drip sections that chapter i of the calendar covers (planChapterCalendar), in deck order. Each carries
 * the deck version + sha256, its spoken words (the approved narration source, verbatim), a duration from those words
 * (chapterDurationSeconds — minutes, never a flash) and the idempotency key (appointment, deck version, chapter). The title is
 * the drip section's curated seller title (titleOf), never a free-text deck heading.
 */
function deckChaptersForPlan(
  deck: ApprovedDeck,
  chapters: ReadonlyArray<Pick<ChapterSlot, "index" | "of" | "covers" | "leadKey"> & { at?: string | null }>,
  keys: readonly string[],
  appointmentId: string | null,
  titleOf: (key: string) => string | null = () => null,
  presentationId: string = "",
): DeckChapter[] {
  const by = deckSectionsByDripKey(deck, keys)
  return chapters.map((c) => {
    const parts = c.covers.flatMap((k) => by[k] ?? [])
    const narrationSource = parts.map((p) => `${p.title}. ${p.narrationSource}`).join("\n\n")
    const words = narrationWordCount(narrationSource)
    return {
      index: c.index, of: c.of, leadKey: c.leadKey, covers: [...c.covers], deckSectionKeys: parts.map((p) => p.key),
      title: redactPriceAmounts(titleOf(c.leadKey) ?? `Chapter ${c.index} of ${c.of}`),
      narrationSource, words, slides: parts.length, estimatedSeconds: chapterDurationSeconds(words, parts.length),
      deckVersion: deck.version, deckSha256: deck.sha256, at: c.at ?? null,
      idempotencyKey: chapterClipKey({ presentationId, appointmentId, deckVersion: deck.version, index: c.index, of: c.of, covers: c.covers }),
    }
  })
}

export type ApprovedDeckChapterPlan =
  | { ok: true; deck: ApprovedDeck; chapters: DeckChapter[]; appointmentId: string | null; source: "materialized_plan" | "calendar" }
  | { ok: false; held: true; code: string; reason: string }

/**
 * WAVE 159 (Y1B — G159-N04/N05/N06). THE CHAPTER CLIPS A PRESENTATION NEEDS, or why none may be made. Refuses (held) unless a
 * person approved the full seller deck (readApprovedDeck — awaiting_approval, not_approved, incomplete … all hold). The chapters
 * are the plan's own when the drip is already materialized (body.plan.chapter on each lead row — clips follow the plan the
 * seller is on); otherwise the calendar the drip WILL plan (describeSectionRunway over the appointment, its zone, the tenant's
 * window and the approved words). No appointment → one chapter per section. Tenant-pinned; a refused read holds.
 */
export async function planApprovedDeckChapters(
  supabase: { from: (t: string) => any },
  input: { presentationId: string; brokerageId: string; now?: Date },
): Promise<ApprovedDeckChapterPlan> {
  const deckRead = await readApprovedDeck(supabase, input.presentationId, input.brokerageId)
  if (!deckRead.ok) return { ok: false, held: true, code: deckRead.code, reason: deckRead.refusal }
  const { data: pres, error } = await supabase.from("listing_presentations").select("id, contact_id, appointment_id, appointment_at").eq("id", input.presentationId).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (error) return { ok: false, held: true, code: "unreadable", reason: `the presentation could not be read (${error.message})` }
  if (!pres) return { ok: false, held: true, code: "not_found", reason: "that presentation is not in this workspace" }
  const p = pres as { contact_id: string | null; appointment_id: string | null; appointment_at: string | null }
  const titleOf = (k: string) => SECTION_SEQUENCE.find((x) => x.key === k)?.title ?? null
  const { data: rows, error: rErr } = await supabase.from("presentation_sections").select("section_key, section_order, title, body, status, delivered_at").eq("presentation_id", input.presentationId).eq("brokerage_id", input.brokerageId).order("section_order")
  if (rErr) return { ok: false, held: true, code: "unreadable", reason: `the presentation's plan could not be read (${rErr.message})` }
  const planRows = (rows ?? []) as Array<{ section_key: string; section_order: number; title: string | null; body: Record<string, unknown> | null; status?: string | null; delivered_at?: string | null }>
  const keys = planRows.length ? planRows.map((r) => r.section_key) : SECTION_SEQUENCE.map((x) => x.key)
  const rowTitle = (k: string) => planRows.find((r) => r.section_key === k)?.title ?? titleOf(k)
  // A chapter whose message already went (or finally failed) needs no clip: the seller has it, or its sections moved on. Only the
  // chapters still to be sent are made — a new deck version never pays for, or attaches, a clip of a chapter already delivered.
  const fromPlan = new Map<number, ChapterPlanNote>()
  let planHasChapters = false
  for (const r of planRows) {
    const c = readChapterPlan(r.body)
    if (!c || c.leadKey !== r.section_key) continue
    planHasChapters = true
    if (sectionWasSent(r) || r.status === "delivered" || r.status === "viewed" || r.status === "failed") continue
    fromPlan.set(c.index, c)
  }
  if (planHasChapters && fromPlan.size === 0) return { ok: true, deck: deckRead.deck, appointmentId: p.appointment_id ?? null, source: "materialized_plan", chapters: [] }
  if (fromPlan.size) {
    const slots = [...fromPlan.values()].sort((a, b) => a.index - b.index)
    return { ok: true, deck: deckRead.deck, appointmentId: p.appointment_id ?? null, source: "materialized_plan", chapters: deckChaptersForPlan(deckRead.deck, slots, keys, p.appointment_id ?? null, rowTitle, input.presentationId) }
  }
  const calendar = await readChapterCalendarInputs(supabase as ReturnType<typeof createServiceClient>, { brokerageId: input.brokerageId, contactId: p.contact_id ?? null, appointmentId: p.appointment_id ?? null })
  const runway = describeSectionRunway({ appointmentAt: p.appointment_at, now: input.now ?? new Date(), sections: keys.map((k) => SECTION_SEQUENCE.find((x) => x.key === k) ?? { key: k, title: rowTitle(k) ?? k, body: {} }), timeZone: calendar.zone, sendWindow: calendar.window, sectionWords: deckWordsBySectionKey(deckRead.deck, keys) })
  const slots = runway.chapters ?? (runway.mode === "appointment_passed" ? [] : keys.map((k, i) => ({ index: i + 1, of: keys.length, covers: [k], leadKey: k, at: null })))
  return { ok: true, deck: deckRead.deck, appointmentId: p.appointment_id ?? null, source: "calendar", chapters: deckChaptersForPlan(deckRead.deck, slots, keys, p.appointment_id ?? null, rowTitle, input.presentationId) }
}

/** The plan-state a section row carries on body.plan: "scheduled" | "not_in_runway" | "withdrawn_cancelled" | HELD_NEEDS_SELLER_FACTS
 *  (one vocabulary, §6). */
function sectionPlanState(body: Record<string, unknown> | null | undefined): string | null {
  const p = body && typeof body === "object" ? (body as Record<string, unknown>).plan : null
  return p && typeof p === "object" ? String((p as Record<string, unknown>).state ?? "") || null : null
}

export interface ReplanResult {
  ok: boolean
  /** Outstanding rows re-planned onto the new runway. */
  replanned: number
  /** Rows already sent (delivered / viewed / failed) — receipts kept exactly as they were. */
  preserved: number
  /** Of the replanned rows, how many the new runway could not carry ('pending'). */
  withheld: number
  runway: SectionRunway | null
  error?: string
  /** WAVE 158 (158E second follow-up, T10): why NOTHING was re-planned — the booking was cancelled or the seller opted out. */
  stopped?: string
  /** Outstanding rows withdrawn (with the stop reason) instead of being re-planned. */
  withdrawn?: number
  /** WAVE 159 (159D, owner canary 45): chapter clips whose recorded words name the EARLIER appointment day, unlinked (kept on the
   *  row as chapter_video_superseded, the agent told) so they never ride after the move. */
  staleClips?: number
  /** WAVE 159 (Y1B): chapter clips set aside because the re-plan regrouped the chapter they were recorded for. */
  regroupedClips?: number
}

/**
 * WAVE 159 (159D, owner canary 45) — PURE. Do these recorded words name the appointment's day ("March 15", "Mar. 15th", "15 March",
 * "3/15"), or its weekday when the meeting moved to a different weekday? Read in the booking's own time zone (UTC when unknown).
 * A clip that does is stale after a reschedule — it would tell the seller the wrong day.
 *
 * @proofSeam scripts/wave159-d-guard.ts asserts the appointment-day rule on fixture scripts; the production caller is the section composer in this file.
 */
export function scriptNamesAppointmentDay(script: string | null | undefined, previousAt: string, nextAt: string, timeZone: string | null): boolean {
  const d = new Date(previousAt), n = new Date(nextAt)
  if (!script || !Number.isFinite(d.getTime())) return false
  const fmt = (o: Intl.DateTimeFormatOptions, at: Date) => {
    try { return new Intl.DateTimeFormat("en-US", { ...o, timeZone: timeZone || "UTC" }).format(at) } catch { return new Intl.DateTimeFormat("en-US", { ...o, timeZone: "UTC" }).format(at) }
  }
  const month = fmt({ month: "long" }, d), m3 = month.slice(0, 3), day = fmt({ day: "numeric" }, d), mNum = fmt({ month: "numeric" }, d)
  const ord = `${day}(?:st|nd|rd|th)?`
  const forms = [`\\b(?:${month}|${m3}\\.?)\\s+${ord}\\b`, `\\b${ord}\\s+(?:of\\s+)?(?:${month}|${m3})\\b`, `\\b${mNum}/${day}\\b`]
  const weekday = fmt({ weekday: "long" }, d)
  if (Number.isFinite(n.getTime()) && fmt({ weekday: "long" }, n) !== weekday) forms.push(`\\b${weekday}\\b`)
  return new RegExp(forms.join("|"), "i").test(script)
}

// ── WAVE 159 (159D, resume item 3 — "every pre-sell chapter is delivered before the appointment with quiet hours and receipts") ──
// Measured at a695bfb14: the drip sent a part the moment it fell due, whatever the hour where the seller lives — the planner spaces
// the parts evenly across the runway, so a part could fall due at 3 a.m. and go then. The SEND WINDOW is the tenant's own follow-up
// policy (lib/ai-isa/followup-policy.ts guardrails.quietHours — clamped inside the legal 8–21, never a second setting), read in the
// SELLER's own time zone (contacts.time_zone, else the booking's calendar_events.timezone_name). A part due outside it waits for the
// window to open (its row says the new time) and its receipt records the window it went in.

/** PURE: the local hour (fractional) of an instant in an IANA zone; null when the name is not a zone. */
function localHourIn(ms: number, zone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date(ms))
    const h = Number(parts.find((p) => p.type === "hour")?.value), m = Number(parts.find((p) => p.type === "minute")?.value)
    return Number.isFinite(h) && Number.isFinite(m) ? (h % 24) + m / 60 : null
  } catch { return null }
}

/**
 * WAVE 159 (159D) — PURE. Is the send window open at `at` in the seller's zone? Open → `open: true`. Closed → `open: false` and the
 * first quarter-hour at which it opens (searched two days ahead). A name that is not a time zone → `open: null` with the reason
 * (the caller says so on the receipt; nothing is guessed).
 */
function sendWindowVerdict(at: Date, zone: string, window: { startHour: number; endHour: number }): { open: true; localHour: number } | { open: false; localHour: number; opensAt: string } | { open: null; reason: string } {
  const h = localHourIn(at.getTime(), zone)
  if (h === null) return { open: null, reason: `the seller's time zone on file ("${zone}") is not a time zone` }
  const inside = (x: number) => x >= window.startHour && x < window.endHour
  if (inside(h)) return { open: true, localHour: h }
  const q = 15 * 60_000
  let t = Math.ceil((at.getTime() + 1) / q) * q
  for (let i = 0; i < 4 * 48; i++, t += q) { const x = localHourIn(t, zone); if (x !== null && inside(x)) return { open: false, localHour: h, opensAt: new Date(t).toISOString() } }
  return { open: null, reason: "the send window does not open in the next two days" }
}

/** The seller's time zone — contacts.time_zone, else the booking's calendar_events.timezone_name (tenant-pinned). A refused read
 *  is unreadable (the part is held: fail closed); nothing on file is `unknown` (said on the receipt). */
async function readSellerZone(supabase: ReturnType<typeof createServiceClient>, s: { brokerage_id: string; contact_id: string | null }, appointmentId: string | null): Promise<{ kind: "zone"; zone: string; source: "contact" | "booking" } | { kind: "unknown" } | { kind: "unreadable"; reason: string }> {
  if (s.contact_id) {
    const { data, error } = await supabase.from("contacts").select("id, time_zone").eq("id", s.contact_id).eq("brokerage_id", s.brokerage_id).maybeSingle()
    if (error) return { kind: "unreadable", reason: `the seller's time zone could not be read (${error.message})` }
    const z = (data as { time_zone?: string | null } | null)?.time_zone
    if (typeof z === "string" && z.trim()) return { kind: "zone", zone: z.trim(), source: "contact" }
  }
  if (appointmentId) {
    const { data, error } = await supabase.from("calendar_events").select("id, timezone_name").eq("id", appointmentId).eq("brokerage_id", s.brokerage_id).maybeSingle()
    if (error) return { kind: "unreadable", reason: `the booking's time zone could not be read (${error.message})` }
    const z = (data as { timezone_name?: string | null } | null)?.timezone_name
    if (typeof z === "string" && z.trim()) return { kind: "zone", zone: z.trim(), source: "booking" }
  }
  return { kind: "unknown" }
}

/** WAVE 159 (round Y, Y1B — G159-N05): what the chapter calendar is counted in — the APPOINTMENT's own zone (the booking's
 *  calendar_events.timezone_name, else the seller's contacts.time_zone) and the tenant's send window. A refused read is said and
 *  the plan falls back to UTC / the legal window, which the plan row names (time_zone_source 'utc_fallback') — the SENDER still
 *  checks the window in the seller's zone before anything leaves, and holds on a refused read. */
async function readChapterCalendarInputs(
  supabase: ReturnType<typeof createServiceClient>,
  a: { brokerageId: string; contactId: string | null; appointmentId: string | null },
): Promise<{ zone: string | null; window: { startHour: number; endHour: number } | null }> {
  let zone: string | null = null
  if (a.appointmentId) {
    const { data, error } = await supabase.from("calendar_events").select("id, timezone_name").eq("id", a.appointmentId).eq("brokerage_id", a.brokerageId).maybeSingle()
    if (error) console.error(`[section-drip] the booking's time zone could not be read for the chapter calendar (${error.message}) — counted in UTC, said on the plan`)
    const z = (data as { timezone_name?: string | null } | null)?.timezone_name
    if (typeof z === "string" && z.trim()) zone = z.trim()
  }
  if (!zone) {
    const z = await readSellerZone(supabase, { brokerage_id: a.brokerageId, contact_id: a.contactId }, null)
    if (z.kind === "zone") zone = z.zone
  }
  let window: { startHour: number; endHour: number } | null = null
  try {
    window = (await (await import("@/lib/ai-isa/followup-policy")).loadFollowupPolicy(supabase as never, a.brokerageId)).policy.guardrails.quietHours
  } catch (e) { console.error(`[section-drip] the tenant's send window could not be read for the chapter calendar (${(e as Error).message}) — the legal window is used`) }
  return { zone, window }
}

/** WAVE 159 (Y1B): the agent's notice that the seller's chapter plan was set or changed (one spelling, §6) — written by
 *  notifyAgentOfChapterPlan and carryForwardFailedChapter, both in this file; test:wave159-y1b N03 pins the value. */
const PRESELL_PLAN_CHANGED_NOTIFICATION_TYPE = "prelisting_presell_plan_changed"

/** PURE (Y1B). The agent's plain-words description of a chapter plan — no keys, no enums, no ids (shown to a person). */
function describeChapterPlanForAgent(runway: SectionRunway, titleOf: (key: string) => string, why: string): { title: string; body: string } {
  const ch = runway.chapters ?? []
  const day = (c: ChapterSlot) => c.daysBefore ? `${c.daysBefore} day${c.daysBefore === 1 ? "" : "s"} before` : "as soon as the send window allows"
  const lines = ch.map((c) => `Chapter ${c.index} (${day(c)}): ${c.covers.map(titleOf).join(", ")}${c.estimatedSeconds ? ` — about ${Math.max(1, Math.round(c.estimatedSeconds / 60))} min` : ""}`)
  const short = runway.mode !== "full"
  return {
    title: short ? `Short notice: ${ch.length} longer chapter${ch.length === 1 ? "" : "s"} will cover the whole presentation` : `${ch.length} chapters, one every other day, before the listing appointment`,
    body: `${why[0].toUpperCase()}${why.slice(1)}. ${lines.join(". ")}.${short ? " There is not time for a chapter every other day, so the seller also gets a link to watch the whole presentation whenever they like." : ""} No more than one chapter message reaches the seller on any day, and nothing already delivered is sent again.`,
  }
}

async function notifyAgentOfChapterPlan(
  supabase: ReturnType<typeof createServiceClient>,
  a: { brokerageId: string; agentUserId: string; contactId: string | null; presentationId: string; runway: SectionRunway; why: string },
): Promise<void> {
  const fallback = new Map(SECTION_SEQUENCE.map((s) => [s.key, s.title]))
  const note = describeChapterPlanForAgent(a.runway, (k) => fallback.get(k) ?? "an added part", a.why)
  const { error } = await supabase.from("notifications").insert({
    brokerage_id: a.brokerageId, user_id: a.agentUserId, contact_id: a.contactId, type: PRESELL_PLAN_CHANGED_NOTIFICATION_TYPE,
    title: note.title, body: note.body, entity_type: "listing_presentation", entity_id: a.presentationId,
    priority: a.runway.mode === "full" ? "medium" : "high", channel: "in_app",
  })
  if (error) console.error(`[section-drip] the agent was not told about the chapter plan for ${a.presentationId}: ${error.message}`)
}

/** WAVE 158 (158E second follow-up, T10) — PURE: a row that carries ANY trace of a send (delivered_at, or an e-mail attempt on its
 *  receipt) was sent, whatever its status says. It is never re-planned, so it can never be sent a second time. */
function sectionWasSent(row: { delivered_at?: string | null; body?: Record<string, unknown> | null }): boolean {
  if (row.delivered_at) return true
  const d = row.body && typeof row.body === "object" ? (row.body as Record<string, unknown>).email_delivery : null
  return !!d && typeof d === "object" && (((d as Record<string, unknown>).ok === true) || !!(d as Record<string, unknown>).message_id || !!(d as Record<string, unknown>).attempted_at)
}

/**
 * WAVE 158 (158E second follow-up, T10): may this presentation's programme be RE-PLANNED at all? No when the booking it exists for
 * was cancelled or the seller opted out of marketing (or is deleted / on the do-not-contact list) — the same facts the send side
 * stops on (readPresellStop), read fresh and tenant-pinned. Only POSITIVE evidence stops a re-plan here (a missing row is left to
 * the send side, which stops on it); a refused read refuses the re-plan (fail closed).
 */
async function readReplanStop(supabase: ReturnType<typeof createServiceClient>, pres: { brokerage_id: string; contact_id?: string | null; appointment_id?: string | null }): Promise<{ kind: "go" } | { kind: "stop"; reason: string } | { kind: "unreadable"; reason: string }> {
  if (pres.contact_id) {
    const { data: c, error } = await supabase.from("contacts").select("id, email_opt_out, email_unsubscribed, opted_out_at, deleted_at, dnc_status").eq("id", pres.contact_id).eq("brokerage_id", pres.brokerage_id).maybeSingle()
    if (error) return { kind: "unreadable", reason: `contact consent unreadable: ${error.message}` }
    const r = c as { email_opt_out?: boolean | null; email_unsubscribed?: boolean | null; opted_out_at?: string | null; deleted_at?: string | null; dnc_status?: boolean | null } | null
    if (r && (r.email_opt_out === true || r.email_unsubscribed === true || !!r.opted_out_at)) return { kind: "stop", reason: "contact_opted_out" }
    if (r?.deleted_at) return { kind: "stop", reason: "contact_deleted" }
    if (r?.dnc_status === true) return { kind: "stop", reason: "contact_do_not_contact" }
  }
  if (pres.appointment_id) {
    const { data: b, error } = await supabase.from("calendar_events").select("id, status, metadata").eq("id", pres.appointment_id).eq("brokerage_id", pres.brokerage_id).maybeSingle()
    if (error) return { kind: "unreadable", reason: `appointment unreadable: ${error.message}` }
    const ev = b as { status?: string | null; metadata?: Record<string, unknown> | null } | null
    if (ev && (ev.status === "cancelled" || (ev.metadata ?? {}).cancelled === true)) return { kind: "stop", reason: "appointment_cancelled" }
  }
  return { kind: "go" }
}

/**
 * RESCHEDULE (wave 157 owner ruling 6, F5 / W157-50): re-plan ONLY the outstanding sections of a presentation onto the
 * new appointment. A section already sent keeps its row, its delivered_at and its email receipt untouched; a section
 * withdrawn by a cancellation stays withdrawn; everything still waiting ('scheduled', or 'pending' for want of runway) is
 * planned again by THE planner across the new runway. Nothing is generated, bought or sent here — no CMA, no email, no
 * postal order. Also moves listing_presentations.appointment_at so the delivery arbiter reads the new date.
 */
export async function replanOutstandingSections(
  presentationId: string,
  appointmentAt: string,
  client?: ReturnType<typeof createServiceClient>,
  opts: { now?: Date } = {},
): Promise<ReplanResult> {
  const supabase = client ?? createServiceClient()
  const now = opts.now ?? new Date()
  const { data: pres, error: presErr } = await supabase
    .from("listing_presentations").select("id, brokerage_id, contact_id, appointment_id, appointment_at, agent_user_id").eq("id", presentationId).maybeSingle()
  if (presErr) return { ok: false, replanned: 0, preserved: 0, withheld: 0, runway: null, error: presErr.message }
  if (!pres?.brokerage_id) return { ok: false, replanned: 0, preserved: 0, withheld: 0, runway: null, error: "presentation not found" }

  const { data: rows, error: rowErr } = await supabase
    .from("presentation_sections")
    .select("id, section_key, section_order, title, body, status, channel, delivered_at, scheduled_for")
    .eq("presentation_id", presentationId)
    .order("section_order")
  if (rowErr) return { ok: false, replanned: 0, preserved: 0, withheld: 0, runway: null, error: rowErr.message }
  type Row = { id: string; section_key: string; section_order: number; title: string | null; body: Record<string, unknown> | null; status: string; channel: string | null; delivered_at?: string | null; scheduled_for?: string | null }
  const all = (rows ?? []) as Row[]
  // WAVE 157 (157M.3): a touch HELD FOR THE AGENT (the seller replied, or the agent took over) is the agent's to resume — not re-planned here.
  // WAVE 158 (158E second follow-up, T10): a touch with ANY trace of a send is never re-planned, whatever its status reads.
  // WAVE 159 (159D): a part the shorter packet holds for the seller's answers is not scheduled by a reschedule either — only
  // rebuildStaleSections releases it, once the creativity gate passes.
  const outstanding = all.filter((r) => (r.status === "scheduled" || r.status === "pending") && sectionPlanState(r.body) !== "withdrawn_cancelled" && sectionPlanState(r.body) !== HELD_NEEDS_SELLER_FACTS && !isHeldForAgentSection(r.body) && !sectionWasSent(r))
  const preserved = all.length - outstanding.length

  // WAVE 158 (158E second follow-up, T10): a cancelled booking's or an opted-out seller's touches are NOT re-planned — they are
  // withdrawn with the reason (the same one withdraw the send side uses), and the appointment date is not moved.
  const stop = await readReplanStop(supabase, pres as { brokerage_id: string; contact_id?: string | null; appointment_id?: string | null })
  if (stop.kind === "unreadable") return { ok: false, replanned: 0, preserved, withheld: 0, runway: null, error: `not re-planned: ${stop.reason}` }
  if (stop.kind === "stop") {
    const w = await withdrawOutstandingSections(presentationId, stop.reason, supabase, { now })
    if (!w.ok) return { ok: false, replanned: 0, preserved, withheld: 0, runway: null, stopped: stop.reason, error: `not re-planned (${stop.reason}), but the withdraw failed: ${w.error}` }
    return { ok: true, replanned: 0, preserved, withheld: 0, runway: null, stopped: stop.reason, withdrawn: w.withdrawn }
  }

  // WAVE 159 (159D, owner canary 45 — "reschedule re-arbitrates, with no stale clips"): before anything moves, a chapter clip whose
  // recorded words name the EARLIER appointment day is unlinked from its unsent part (kept as chapter_video_superseded with the
  // reason, the agent told) — the part re-plans and goes out without it. A clip that names no day keeps riding. Fail closed: words
  // that cannot be read re-plan nothing.
  const p0 = pres as { brokerage_id: string; appointment_id?: string | null; appointment_at?: string | null; agent_user_id?: string | null; contact_id?: string | null }
  let staleClips = 0
  const linked = outstanding.filter((r) => readChapterVideoLink(r.body))
  if (p0.appointment_at && linked.length && new Date(p0.appointment_at).getTime() !== new Date(appointmentAt).getTime()) {
    let zone: string | null = null
    if (p0.appointment_id) {
      const { data: ev, error: evErr } = await supabase.from("calendar_events").select("id, timezone_name").eq("id", p0.appointment_id).eq("brokerage_id", p0.brokerage_id).maybeSingle()
      if (evErr) return { ok: false, replanned: 0, preserved, withheld: 0, runway: null, error: `not re-planned: the booking's time zone could not be read (${evErr.message})` }
      zone = (ev as { timezone_name?: string | null } | null)?.timezone_name ?? null
    }
    const ids = linked.map((r) => readChapterVideoLink(r.body)!.ai_video_project_id)
    const { data: vids, error: vErr } = await supabase.from("ai_video_projects").select("id, script_content").in("id", ids).eq("brokerage_id", p0.brokerage_id)
    if (vErr) return { ok: false, replanned: 0, preserved, withheld: 0, runway: null, error: `not re-planned: the chapter clips' words could not be read (${vErr.message})` }
    const words = new Map(((vids ?? []) as Array<{ id: string; script_content?: string | null }>).map((v) => [v.id, v.script_content ?? ""]))
    for (const r of linked) {
      const link = readChapterVideoLink(r.body)!
      if (!scriptNamesAppointmentDay(words.get(link.ai_video_project_id), p0.appointment_at, appointmentAt, zone)) continue
      const { chapter_video: cv, ...rest } = (r.body ?? {}) as Record<string, unknown>
      r.body = { ...rest, chapter_video_superseded: { ...(cv as Record<string, unknown>), superseded_at: now.toISOString(), reason: "the clip names the earlier appointment day" } }
      staleClips++
    }
    if (staleClips && p0.agent_user_id) {
      const { error: nErr } = await supabase.from("notifications").insert({
        brokerage_id: p0.brokerage_id, user_id: p0.agent_user_id, contact_id: p0.contact_id ?? null, type: PRESELL_REBUILT_NOTIFICATION_TYPE,
        title: `${staleClips} chapter clip${staleClips === 1 ? "" : "s"} named the old appointment day`,
        body: `The appointment moved, and ${staleClips === 1 ? "one recorded clip says" : `${staleClips} recorded clips say`} the earlier day, so ${staleClips === 1 ? "it" : "they"} will not be sent; the parts go out without ${staleClips === 1 ? "it" : "them"}. Record ${staleClips === 1 ? "it" : "them"} again to send ${staleClips === 1 ? "it" : "them"}.`,
        entity_type: "listing_presentation", entity_id: presentationId, priority: "high", channel: "in_app",
      })
      if (nErr) console.error(`[section-drip] the agent was not told about the stale clips on ${presentationId}: ${nErr.message}`)
    }
  }

  // WAVE 159 (round Y, Y1B — G159-N03/N05): A CLIP RIDES ONLY THE CHAPTER IT WAS RECORDED FOR. A re-plan can regroup the parts
  // still owed, so what each linked clip was recorded to tell (video_metadata.plan_covers) is read now — before anything moves;
  // a refused read re-plans nothing (fail closed) — and compared with its row's NEW chapter below.
  const recordedCovers = new Map<string, string[] | null>()
  const stillLinked = outstanding.filter((r) => readChapterVideoLink(r.body))
  if (stillLinked.length) {
    const { data: meta, error: mErr } = await supabase.from("ai_video_projects").select("id, video_metadata").in("id", stillLinked.map((r) => readChapterVideoLink(r.body)!.ai_video_project_id)).eq("brokerage_id", p0.brokerage_id)
    if (mErr) return { ok: false, replanned: 0, preserved, withheld: 0, runway: null, error: `not re-planned: the chapter clips could not be read (${mErr.message})` }
    for (const v of (meta ?? []) as Array<{ id: string; video_metadata?: Record<string, unknown> | null }>) {
      const pc = v.video_metadata?.plan_covers
      recordedCovers.set(v.id, Array.isArray(pc) ? pc.map(String) : null)
    }
  }

  const { error: apptErr } = await supabase.from("listing_presentations").update({ appointment_at: new Date(appointmentAt).toISOString() }).eq("id", presentationId)
  if (apptErr) return { ok: false, replanned: 0, preserved, withheld: 0, runway: null, error: `appointment date not moved: ${apptErr.message}` }
  if (outstanding.length === 0) return { ok: true, replanned: 0, preserved, withheld: 0, runway: null }

  const specs: SectionSpec[] = outstanding.map((r) => {
    const { plan: _drop, ...body } = (r.body ?? {}) as Record<string, unknown>
    return { key: r.section_key, title: r.title ?? r.section_key, body }
  })
  // WAVE 159 (round Y, Y1B — G159-N05/N06): FRESH arbitration — the chapter calendar is counted again from the new date, in the
  // booking's (possibly new) zone, over the sections still owed; a section already delivered is never in `specs`.
  const calendar = await readChapterCalendarInputs(supabase, { brokerageId: pres.brokerage_id, contactId: pres.contact_id ?? null, appointmentId: (pres as { appointment_id?: string | null }).appointment_id ?? null })
  const deckRead = await readApprovedDeck(supabase, presentationId, pres.brokerage_id)
  const sectionWords = deckRead.ok ? deckWordsBySectionKey(deckRead.deck, all.map((r) => r.section_key)) : null
  // The seller's numbering continues after the last chapter that reached them — a re-plan never sends a second "Chapter 1".
  const chapterIndexOffset = all.reduce((m, r) => {
    const c = readChapterPlan(r.body)
    return c && c.leadKey === r.section_key && (r.status === "delivered" || r.status === "viewed") ? Math.max(m, c.index) : m
  }, 0)
  const runway = describeSectionRunway({ appointmentAt, now, sections: specs, timeZone: calendar.zone, sendWindow: calendar.window, sectionWords, chapterIndexOffset })
  // WAVE 158 (158E, T11): a reschedule onto a short runway is compressed only under the agent's recorded acknowledgement.
  const shortNoticeAcknowledged = await readShortNoticeAcknowledged(supabase, pres.brokerage_id, (pres as { appointment_id?: string | null }).appointment_id ?? null)
  const planned = planPresentationSections({ presentationId, brokerageId: pres.brokerage_id, contactId: pres.contact_id ?? null, appointmentAt, now, sections: specs, shortNoticeAcknowledged, timeZone: calendar.zone, sendWindow: calendar.window, sectionWords, chapterIndexOffset })
  // A linked clip whose recorded parts are no longer EXACTLY the chapter its row now leads (or whose row now rides inside another
  // chapter) is set aside with the reason — the seller never hears a part twice, or a chapter that is not this one. A clip recorded
  // before chapters existed (no plan_covers) is judged as it always was.
  let regroupedClips = 0
  for (let i = 0; i < outstanding.length; i++) {
    const link = readChapterVideoLink(planned[i].body)
    const recorded = link ? recordedCovers.get(link.ai_video_project_id) ?? null : null
    if (!link || !recorded) continue
    const note = readChapterPlan(planned[i].body)
    if (note && note.leadKey === outstanding[i].section_key && note.covers.length === recorded.length && note.covers.every((k, j) => k === recorded[j])) continue
    const { chapter_video: cv, ...rest } = planned[i].body as Record<string, unknown>
    planned[i] = { ...planned[i], body: { ...rest, chapter_video_superseded: { ...(cv as Record<string, unknown>), superseded_at: now.toISOString(), reason: "the chapter it was recorded for changed on the new plan" } } }
    regroupedClips++
  }

  // What a person would call "the plan" for a row — compared by meaning (instants as instants; jsonb key order ignored).
  const planOf = (status: string, at: string | null | undefined, body: Record<string, unknown> | null | undefined) => {
    const c = readChapterPlan(body)
    return JSON.stringify([status, at ? Date.parse(at) : null, sectionPlanState(body), c ? [c.index, c.of, c.covers, c.at ? Date.parse(c.at) : null] : null, readChapterVideoLink(body)?.ai_video_project_id ?? null])
  }
  let replanned = 0
  let withheld = 0
  let changed = 0
  for (let i = 0; i < outstanding.length; i++) {
    const r = outstanding[i]
    const p = planned[i]
    if (planOf(r.status, r.scheduled_for, r.body) !== planOf(p.status, p.scheduled_for, p.body)) changed++
    const { data: upd, error: updErr } = await supabase
      .from("presentation_sections")
      .update({ status: p.status, scheduled_for: p.scheduled_for, body: p.body })
      .eq("id", r.id)
      .in("status", ["scheduled", "pending"])
      .select("id")
    if (updErr) return { ok: false, replanned, preserved, withheld, runway, error: `section ${r.id} not re-planned: ${updErr.message}` }
    // A row that left 'scheduled'/'pending' between the read and this write was SENT in between — it is preserved, not counted.
    if (Array.isArray(upd) && upd.length === 1) { replanned++; if (p.status === "pending" && sectionPlanState(p.body) !== CARRIED_IN_CHAPTER) withheld++ }
  }
  // THE CHANGED PLAN IS RECORDED AND THE AGENT IS TOLD (wave 159, Y1B — addendum §1D "record and notify the agent of the
  // changed plan"): how many chapter messages remain, on which days, and that every remaining section is still covered.
  // Told only when something CHANGED — the same re-plan asked twice (an idempotent retry) writes the same rows and no second notice.
  if (replanned > 0 && changed > 0 && p0.agent_user_id && runway.chapters?.length) {
    const why = regroupedClips
      ? `the appointment moved, and ${regroupedClips === 1 ? "one recorded chapter clip no longer matches its chapter" : `${regroupedClips} recorded chapter clips no longer match their chapters`}, so ${regroupedClips === 1 ? "that chapter goes" : "those chapters go"} without a clip until recorded again`
      : "the appointment moved"
    await notifyAgentOfChapterPlan(supabase, { brokerageId: p0.brokerage_id, agentUserId: p0.agent_user_id, contactId: p0.contact_id ?? null, presentationId, runway, why })
  }
  return { ok: true, replanned, preserved, withheld, runway, ...(staleClips ? { staleClips } : {}), ...(regroupedClips ? { regroupedClips } : {}) }
}

/** WAVE 158 (158E, T11): read the booking's recorded short-notice acknowledgement (calendar_events.metadata.lead_time_policy).
 *  No booking on the presentation → undefined (not asked). A refused read → false (fail closed: no compressed substitute). */
async function readShortNoticeAcknowledged(supabase: ReturnType<typeof createServiceClient>, brokerageId: string, appointmentId: string | null): Promise<boolean | undefined> {
  if (!appointmentId) return undefined
  const { data, error } = await supabase.from("calendar_events").select("id, metadata").eq("id", appointmentId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) { console.error(`[section-drip] short-notice acknowledgement unreadable for booking ${appointmentId}: ${error.message} — no compressed series`); return false }
  return shortNoticeAcknowledgedFromPolicy((data as { metadata?: Record<string, unknown> | null } | null)?.metadata?.lead_time_policy)
}

export interface WithdrawResult { ok: boolean; withdrawn: number; preserved: number; error?: string }

/**
 * CANCEL (wave 157 owner ruling 6, F6 / W157-50): every outstanding section of the presentation leaves the drip — it
 * becomes 'pending' with body.plan.state = 'withdrawn_cancelled' and the reason, so deliverDueSections (which reads only
 * 'scheduled') never sends it, the row still exists for the record, and a later reschedule does not resurrect it. Already
 * sent sections are untouched. Counted with .select() — a cancellation that matched nothing is said, not assumed.
 */
export async function withdrawOutstandingSections(
  presentationId: string,
  reason: string,
  client?: ReturnType<typeof createServiceClient>,
  opts: { now?: Date; state?: "withdrawn_cancelled" | "withdrawn_superseded" } = {},
): Promise<WithdrawResult> {
  const supabase = client ?? createServiceClient()
  const now = opts.now ?? new Date()
  // 'withdrawn_superseded' (wave 157 round 2): the booking was REPLACED by a rebook — the parts stop NOW and are revived by
  // replanOutstandingSections when the new booking takes the prep over. 'withdrawn_cancelled' is final; a cancel overrides
  // an earlier supersede, never the reverse.
  const state = opts.state ?? "withdrawn_cancelled"
  const { data: rows, error } = await supabase
    .from("presentation_sections")
    .select("id, body, status")
    .eq("presentation_id", presentationId)
  if (error) return { ok: false, withdrawn: 0, preserved: 0, error: error.message }
  type Row = { id: string; body: Record<string, unknown> | null; status: string }
  const all = (rows ?? []) as Row[]
  let withdrawn = 0
  let preserved = 0
  for (const r of all) {
    const cur = sectionPlanState(r.body)
    if (!(r.status === "scheduled" || r.status === "pending") || cur === "withdrawn_cancelled" || cur === state) { preserved++; continue }
    const body = { ...(r.body ?? {}), plan: { state, reason, withdrawn_at: now.toISOString() } }
    const { data: upd, error: updErr } = await supabase
      .from("presentation_sections")
      .update({ status: "pending", body })
      .eq("id", r.id)
      .in("status", ["scheduled", "pending"])
      .select("id")
    if (updErr) return { ok: false, withdrawn, preserved, error: `section ${r.id} not withdrawn: ${updErr.message}` }
    if (Array.isArray(upd) && upd.length === 1) withdrawn++
    else preserved++
  }
  return { ok: true, withdrawn, preserved }
}

// ── Chapter reels ↔ sections (pure) ─────────────────────────────────────────
//
// STORAGE DECISION. presentation_sections.render_id is an FK to
// remotion_composition_renders(id) (m179, verified against the live database) —
// it holds the section's Remotion slide/CMA reel and CANNOT hold an
// ai_video_projects.id without a 23503 FK violation. Chapter reels are D-ID
// avatar renders recorded in ai_video_projects, a different table and a
// different id space, so the link lives on the section's `body` jsonb under
// `chapter_video`. Never substitute one id space for the other.

/** The reel link carried on presentation_sections.body.chapter_video. */
export interface ChapterVideoLink {
  ai_video_project_id: string
  chapter_index:       number
  chapter_title:       string
  /** WAVE 159 (Y1B, G159-N04/N03): the approved deck version + sha256 the clip was recorded from, and its idempotency key
   *  (appointment, deck version, chapter). Absent on a link written before wave 159. */
  deck_version?:       string
  deck_sha256?:        string
  idempotency_key?:    string
}

export interface ChapterReelInput {
  /** ai_video_projects.id — resolved to a playable URL at DELIVERY time, not now. */
  videoId:      string
  title:        string
  focus?:       string | null
  chapterIndex: number
  /** WAVE 159 (Y1B): the approved deck the clip was recorded from (chapter-video-generator stamps it on the project). */
  deckVersion?: string | null
  deckSha256?:  string | null
  idempotencyKey?: string | null
}

export interface ChapterReelAssignment {
  videoId:      string
  chapterIndex: number
  chapterTitle: string
  sectionKey:   string
  /** true when no canonical section was free and the reel needs its own section. */
  isNewSection: boolean
}

/**
 * The chapter focuses lib/workflow-orchestrator/chains/listing-appt-prep
 * DEFAULT_CHAPTERS emits, mapped onto the canonical seller-facing sections they
 * are the on-camera version of.
 *
 * WAVE 158 (lane 158E — owner ruling 2026-12-03: price rationale stays OUT of the drip, in the agent's meeting materials):
 * the 'pricing_strategy' / 'pricing' chapter ("How I'll Price Your Home") no longer exists in the presell — the chain no
 * longer generates it (isPresellChapterFocusAllowed below) and it has no section here. Its slot, the market-only `cma`
 * touch, now carries the SELLER-PREP chapter built on what the seller told us (their updates, systems, repairs).
 */
const CHAPTER_FOCUS_TO_SECTION_KEY: Record<string, string> = {
  intro:            "intro",
  credibility:      "credibility",
  seller_prep:      "cma",
  // WAVE 159 (Y1B): a chapter clip derived from the approved deck names its lead drip section as its focus (deckChaptersForPlan).
  cma:              "cma",
  market:           "market",
  marketing:        "marketing",
  expectations:     "process",
  process:          "process",
  closing:          "closing",
}

/** PURE — may a chapter with this focus/title ride the pre-meeting presell? Price rationale never does (owner ruling 2026-12-03). */
export function isPresellChapterFocusAllowed(ch: { focus?: string | null; title?: string | null }): boolean {
  const f = String(ch.focus ?? "").toLowerCase()
  if (f === "pricing_strategy" || f === "pricing" || f === "price" || f === "valuation") return false
  return !/\bpric(e|ing)\b|\bvalu(e|ation)\b|\bworth\b/i.test(String(ch.title ?? ""))
}

/**
 * PURE: decide which section each chapter reel is delivered on. Chapters are
 * free-form ({title, focus?}) and are NOT keyed to SECTION_SEQUENCE, so this is
 * a resolve, not a lookup:
 *   1. a known focus claims its matching section, if that section exists and is free;
 *   2. anything left takes the next free section in drip order;
 *   3. only if there are more reels than sections does a reel get its own new
 *      section — scheduled by the SAME planner, so there is still one timetable.
 * Order-stable and idempotent: a reel already linked to a section keeps it.
 */
export function planChapterReelSections(
  reels: ChapterReelInput[],
  existingSections: Array<{ section_key: string; alreadyLinkedVideoId?: string | null }>,
): ChapterReelAssignment[] {
  const taken = new Set<string>()
  const out: ChapterReelAssignment[] = new Array(reels.length)

  // Sections that already carry a reel are claimed by it — re-running must not
  // move a reel that the seller may already have received.
  for (const s of existingSections) if (s.alreadyLinkedVideoId) taken.add(s.section_key)
  reels.forEach((r, i) => {
    const held = existingSections.find((s) => s.alreadyLinkedVideoId === r.videoId)
    if (held) out[i] = { videoId: r.videoId, chapterIndex: r.chapterIndex, chapterTitle: r.title, sectionKey: held.section_key, isNewSection: false }
  })

  // Pass 1 — focus claims its own section.
  reels.forEach((r, i) => {
    if (out[i]) return
    const want = r.focus ? CHAPTER_FOCUS_TO_SECTION_KEY[r.focus] : undefined
    if (!want || taken.has(want)) return
    if (!existingSections.some((s) => s.section_key === want)) return
    taken.add(want)
    out[i] = { videoId: r.videoId, chapterIndex: r.chapterIndex, chapterTitle: r.title, sectionKey: want, isNewSection: false }
  })

  // Pass 2 — everything else takes the next free section, then overflows.
  reels.forEach((r, i) => {
    if (out[i]) return
    const free = existingSections.find((s) => !taken.has(s.section_key))
    if (free) {
      taken.add(free.section_key)
      out[i] = { videoId: r.videoId, chapterIndex: r.chapterIndex, chapterTitle: r.title, sectionKey: free.section_key, isNewSection: false }
    } else {
      const key = `chapter_${r.chapterIndex}`
      taken.add(key)
      out[i] = { videoId: r.videoId, chapterIndex: r.chapterIndex, chapterTitle: r.title, sectionKey: key, isNewSection: true }
    }
  })
  return out
}

// ── The seller-facing section email (pure) ──────────────────────────────────

export interface ComposedSectionEmail { subject: string; previewText: string; html: string; text: string }

/**
 * PURE (wave 159, ZD2 — P5): THE ONE DECISION that holds a chapter touch carrying a private seller figure. Everything the touch would
 * carry — the subject, the message (text and html), the clip's audio script and its burned-in subtitles — is screened by value against
 * THIS seller's figures, however written (digits, magnitude words, words, ranges, hedges: findSellerPrivateFigures). A hit returns the
 * hold reason — which figure and where, never the amount — and the caller sends nothing; null = clean. sendSectionEmail below is its
 * product caller; the proof drives it over the real composer's output (composeSectionEmail).
 * @proofSeam scripts/wave159-zd2-guard.ts (wave 159 round Z) drives touchPrivateFigureHold directly on fixture inputs; its production caller is in this file.
 */
export function touchPrivateFigureHold(
  touch: { email: Pick<ComposedSectionEmail, "subject" | "text" | "html">; transcript: string | null; screen: readonly string[] | null },
  figures: readonly SellerPrivateFigure[],
): string | null {
  const pieces: Array<[string, string | null | undefined]> = [["subject", touch.email.subject], ["message", touch.email.text], ["html", touch.email.html], ["clip audio script", touch.transcript], ...(touch.screen ?? []).map((t): [string, string] => ["clip subtitles", t])]
  const hits = pieces.flatMap(([where, v]) => findSellerPrivateFigures(v, figures).map((label) => `${label} in the ${where}`))
  return hits.length ? `held — a private seller figure reached this touch (${[...new Set(hits)].join("; ")}); nothing was sent (the seller's figures are reviewed in person only)` : null
}

export interface SectionEmailInput {
  agentName:       string
  brokerageName:   string
  propertyAddress: string
  sectionTitle:    string
  /** 1-based position in the drip, so the seller can see the arc. */
  step:            number
  totalSteps:      number
  portalUrl:       string
  /**
   * The reel this email exists to carry. Null when no finished reel is attached.
   *
   * `reviewPending` decides how the reel travels, never WHETHER it travels — the
   * owner's ruling is that "the videos must go out with the channel", closed
   * autonomously with no human gate. See the embed decision in composeSectionEmail.
   */
  reel:            { videoUrl: string; thumbnailUrl: string | null; reviewPending?: boolean } | null
  /** Seller-safe note from the section body (e.g. the CMA valuation deferral). */
  note?:           string | null
  /**
   * listing_presentations.presentation_type — 'buyer_consultation' switches the
   * framing copy to the buyer's home-buying plan ahead of their consultation
   * (a buyer deck has no property address and no listing appointment, so the
   * seller copy would make wrong claims to a client). Absent/anything else ⇒
   * the seller copy, unchanged.
   */
  presentationType?: string | null
  /** WAVE 158 (158E): the seller-prep items built on THIS seller's answers (body.seller_prep) — rendered as "built on what you
   *  told us". Absent on every other touch. */
  sellerPrep?: { basis: string; items: Array<{ title: string; why: string }> } | null
  /** WAVE 159 (159D, acceptance 38): the words of the video that rides this touch — its narration script — printed under the link so a
   *  seller who cannot or will not play it still gets it (the accessible transcript). Redacted and price-checked like every other line. */
  transcript?: string | null
  /** WAVE 159 (Y1B): this message is ONE CHAPTER carrying several parts of the presentation — each named, in order. */
  chapter?: { parts: Array<{ title: string; note?: string | null }> } | null
  /** WAVE 159 (Y1B, short notice): the whole presentation as one PROBED-playable video, on demand (its secure player page). */
  fullPresentationUrl?: string | null
}

/** WAVE 159 (159D) — PURE. The transcript block's plain-text form, bounded (a long script is cut at a sentence, and says so). */
function transcriptText(t: string | null | undefined): string | null {
  const v = typeof t === "string" ? redactPriceAmounts(t).replace(/\s+/g, " ").trim() : ""
  if (v.length < 20) return null
  if (v.length <= 2400) return v
  const cut = v.slice(0, 2400)
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "))
  return `${end > 600 ? cut.slice(0, end + 1) : cut} (The full words are on your plan page.)`
}

/** The seller-prep plan carried on a section body (planPresentationSections), or null. */
function readSellerPrepBody(body: Record<string, unknown> | null | undefined): SectionEmailInput["sellerPrep"] {
  const sp = body && typeof body === "object" ? (body as Record<string, unknown>).seller_prep : null
  if (!sp || typeof sp !== "object") return null
  const items = Array.isArray((sp as Record<string, unknown>).items) ? ((sp as Record<string, unknown>).items as Array<Record<string, unknown>>) : []
  const clean = items.filter((i) => typeof i?.title === "string" && typeof i?.why === "string").map((i) => ({ title: String(i.title), why: String(i.why) }))
  return clean.length ? { basis: String((sp as Record<string, unknown>).basis ?? ""), items: clean } : null
}

/**
 * PURE: compose ONE section's email — a single reel embedded as a clickable
 * thumbnail, framed against the upcoming appointment.
 *
 * SELLER-SAFE BY CONSTRUCTION. The title and note are free text (a chapter title
 * can be AI-written), so both go through redactPriceAmounts before they reach a
 * subject line or a body: the key-based scrub that protects `body` cannot see a
 * number living inside a string. No price, estimated value or suggested list
 * price is ever composed in — the number is the agent's to give at the meeting.
 */
export function composeSectionEmail(input: SectionEmailInput): ComposedSectionEmail {
  const buyer = input.presentationType === "buyer_consultation"
  // A buyer deck has no subject property — "about" their plan, never an address.
  const addr = buyer
    ? "your home-buying plan"
    : redactPriceAmounts(input.propertyAddress || "your home")
  const fallbackTitle = buyer ? "Your home-buying plan" : "Your listing plan"
  const title = redactPriceAmounts(input.sectionTitle || fallbackTitle).trim() || fallbackTitle
  const note = input.note ? redactPriceAmounts(input.note) : null
  const meeting = buyer ? "our consultation" : "our listing appointment"
  const prep = !buyer && input.sellerPrep?.items.length ? input.sellerPrep.items.slice(0, 6).map((i) => ({ title: redactPriceAmounts(i.title), why: redactPriceAmounts(i.why) })) : []
  const prepHeading = input.sellerPrep?.basis === "not_answered" ? "One question that would shape your plan:" : "Built on what you told us:"
  const prepHtml = prep.length ? `<p style="margin:16px 0 4px;font-weight:600">${prepHeading}</p><ul style="margin:0 0 16px;padding-left:20px">${prep.map((i) => `<li style="margin:6px 0"><strong>${escapeHtml(i.title)}</strong><br/>${escapeHtml(i.why)}</li>`).join("")}</ul>` : ""
  const prepText = prep.length ? `\n${prepHeading}\n${prep.map((i) => `- ${i.title}: ${i.why}`).join("\n")}\n` : ""

  // WAVE 159 (Y1B): a chapter names every part it carries; a short-notice chapter offers the whole presentation on demand.
  const parts = (input.chapter?.parts ?? []).slice(0, 12).map((p) => ({ title: redactPriceAmounts(p.title || "").trim(), note: p.note ? redactPriceAmounts(p.note).trim() : null })).filter((p) => p.title)
  const partsHtml = parts.length > 1 ? `<p style="margin:16px 0 4px;font-weight:600">In this chapter:</p><ul style="margin:0 0 16px;padding-left:20px">${parts.map((p) => `<li style="margin:6px 0"><strong>${escapeHtml(p.title)}</strong>${p.note ? `<br/>${escapeHtml(p.note)}` : ""}</li>`).join("")}</ul>` : ""
  const partsText = parts.length > 1 ? `\nIn this chapter:\n${parts.map((p) => `- ${p.title}${p.note ? `: ${p.note}` : ""}`).join("\n")}\n` : ""
  const fullUrl = typeof input.fullPresentationUrl === "string" && /^https?:\/\//i.test(input.fullPresentationUrl) ? input.fullPresentationUrl : null
  const fullHtml = fullUrl ? `<p style="margin:16px 0"><a href="${escapeAttr(fullUrl)}" style="color:#0F172A;font-weight:600">▶ Short on time before we meet? Watch the whole presentation</a> (it opens in your browser)</p>` : ""
  const fullText = fullUrl ? `\nShort on time before we meet? Watch the whole presentation (it opens in your browser): ${fullUrl}\n` : ""
  const unit = input.chapter ? "Chapter" : "Part"
  const subject = buyer ? `${title} — your home-buying plan` : `${title} — ${addr}`
  const previewText = input.reel
    ? `A short video from ${input.agentName} before ${meeting}.`
    : `${input.agentName} on ${title.toLowerCase()}, before ${meeting}.`

  // HOW THE REEL TRAVELS — the owner's ruling, in two parts.
  //
  //   "the videos must go out with the channel so close the loop on this
  //    autonomously"  → the video ALWAYS accompanies the send. Nothing here
  //    waits for a human, and a reel is never dropped for being unreviewed.
  //   "Thumbnail - c" → where the reel's script postcheck has not returned a
  //    clean 'passed', the section still goes and the video still goes, but as a
  //    PLAIN LINK rather than an embedded thumbnail image.
  //
  // The reason the thumbnail is the part that gives: a rendered frame is the one
  // artifact nothing in this system can inspect. redactPriceAmounts protects the
  // subject and the body, and the compositions are built price-free, but no check
  // can read a number burned into an image. A link carries the same video without
  // putting an unverifiable picture in front of a seller pre-appointment. An
  // outright 'failed' postcheck is refused earlier, in resolvePlayableVideo.
  const reviewPending = input.reel?.reviewPending === true
  const embed = input.reel
    ? reviewPending
      ? `<p style="margin:16px 0"><a href="${escapeAttr(input.reel.videoUrl)}" style="color:#0F172A;font-weight:600">▶ Watch the short video on ${escapeHtml(title.toLowerCase())}</a></p>`
      : videoThumbnailEmbed(input.reel.videoUrl, input.reel.thumbnailUrl)
    : ""
  // THE TRANSCRIPT (wave 159, 159D) — only beside a video that actually rides (a card or a text touch has no words to transcribe).
  const words = input.reel ? transcriptText(input.transcript) : null
  const transcriptHtml = words ? `<p style="margin:16px 0 4px;font-weight:600">The words of this video</p><p style="margin:0 0 16px;color:#334155;font-size:14px">${escapeHtml(words)}</p>` : ""
  const transcriptPlain = words ? `\nThe words of this video:\n${words}\n` : ""
  const approach = buyer ? "your home search" : addr
  const lede = input.reel
    ? `I recorded a short video on <strong>${escapeHtml(title.toLowerCase())}</strong> so you can see how I'll approach ${escapeHtml(approach)} before we ever sit down together.`
    : `Here's the next piece of ${buyer ? "your plan" : `the plan for ${escapeHtml(addr)}`}: <strong>${escapeHtml(title.toLowerCase())}</strong>.`

  const html = `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;color:#0F172A;line-height:1.5">
  <p style="color:#64748B;font-size:13px;margin:0 0 12px">${unit} ${input.step} of ${input.totalSteps} · before ${meeting}</p>
  <p>Hi,</p>
  <p>${lede}</p>${embed}${partsHtml}${transcriptHtml}${prepHtml}${fullHtml}
  ${note ? `<p style="background:#F8FAFC;border-left:3px solid #F59E0B;padding:10px 14px;margin:16px 0">${escapeHtml(note)}</p>` : ""}
  <p><a href="${escapeAttr(input.portalUrl)}" style="display:inline-block;background:#F59E0B;color:#0F172A;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">${buyer ? "See your plan" : "See the full plan"}</a></p>
  <p>More on the way before we meet.</p>
  <p>— ${escapeHtml(input.agentName)}<br/>${escapeHtml(input.brokerageName)}</p>
  </body></html>`

  const text =
    `${unit} ${input.step} of ${input.totalSteps} — before ${meeting}\n\n` +
    `Hi,\n\n` +
    (input.reel
      ? `I recorded a short video on ${title.toLowerCase()} so you can see how I'll approach ${approach} before we ever sit down together.\n\nWatch it: ${input.reel.videoUrl}\n`
      : `Here's the next piece of ${buyer ? "your plan" : `the plan for ${addr}`}: ${title.toLowerCase()}.\n`) +
    partsText +
    transcriptPlain +
    prepText +
    (note ? `\n${note}\n` : "") +
    fullText +
    `\n${buyer ? "See your plan" : "See the full plan"}: ${input.portalUrl}\n\nMore on the way before we meet.\n\n— ${input.agentName}\n${input.brokerageName}`

  // FAIL CLOSED (wired 2026-09-03). Everything above REDACTS; nothing asserted.
  // A redactor whose regex stops matching would ship the number silently, and
  // "0 leaks" from a broken finder is byte-identical to a clean email (CLAUDE.md
  // §2). So the finished pieces are checked with the guard's own detector, URLs
  // set aside (a portal or video path can legitimately carry digit+letter runs),
  // and a hit REFUSES the email rather than sending it. sendSectionEmail turns
  // the throw into a recorded failure on the section row.
  const withoutUrls = (t: string) => t.replace(/https?:\/\/\S+/g, "")
  const leaked = [["subject", subject], ["previewText", previewText], ["text", withoutUrls(text)], ["html", withoutUrls(html)]]
    .find(([, v]) => containsPriceAmount(v))
  if (leaked) {
    throw new Error(`section-drip: a currency amount reached the seller-facing ${leaked[0]} after redaction — email refused (price is presented in person, never dripped)`)
  }

  return { subject, previewText, html, text }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!))
}
function escapeAttr(s: string): string { return escapeHtml(s) }

export interface MaterializeResult {
  ok: boolean
  inserted: number
  error?: string
  /**
   * THE RECEIPT for the best-effort production pass that runs after the rows are
   * inserted. Both halves used to be computed and dropped on the floor:
   * `renderSectionsForPresentation` returns its refusals and
   * `narratePresentationSections` returns four deliberately DISTINCT counters —
   * `avatarNarrated` is the PLAN, `avatarSubmitted` / `avatarSkipped` are the
   * OUTCOME (section-narration-orchestrator.ts adjudicates the difference) — and
   * materialize `await`ed each and read neither. So a run that planned six
   * talking heads and submitted none was indistinguishable from one that
   * submitted six. They are carried here VERBATIM (the orchestrator's own type,
   * not a re-spelling — §6) so that difference is a fact on the receipt.
   *
   * Absent when the pass did not run (a buyer deck renders through its own
   * producer) or threw before producing one — see `productionError`.
   */
  render?: RenderSectionsResult
  narration?: NarrateResult
  /**
   * The agent's MEETING reel (wave 158): the priced, seller-safe CMAReel keyed to the presentation, enqueued at most once per
   * presentation (`reused: true` = one already existed, none was added) or the skip reason in words. It is the agent's meeting
   * material, read by the Meeting Kit — never attached to a section, never sent to the seller by this drip.
   */
  meetingReel?: MeetingReelResult
  /**
   * Why the production pass stopped, when it threw. The rows are still inserted
   * and `ok` is still true — a render failure must not fail materialization —
   * but "best-effort" is no longer a `catch {}` that erases what went wrong.
   */
  productionError?: string
  /** WAVE 159 (ZD2 — RA09): the chapter order chosen from this seller's situation, and why (absent when a caller named the sequence). */
  chapterOrder?: { keys: string[]; why: string[] }
  /** WAVE 159 (Y1B, G159-N04): narration was not synthesized — no person-approved full deck yet (the reason). */
  narrationHeld?: string
  /** WAVE 159 (Y1B): the approved deck this plan was built from (version + sha256), or why there was none. */
  approvedDeck?: { version: string; sha256: string } | { refusal: string }
  /** WAVE 159 (159D): the creativity gate's verdict for a listing deck ("shorter" → the caller files the missing-information
   *  request); absent for a buyer deck or a presentation with no seller on it. */
  creativity?: import("@/lib/cma/seller-upgrades").SellerInsightVerdict
  /** WAVE 159 (159D): the packet version every planned part was stamped with, and the deck it belongs to. */
  packet?: { version: string; deck: "buyer_consultation" | "listing" }
}

// TOMBSTONE (wave 159, round Y, lane Y1B — CLAUDE.md §1 case 3): SHORTER_PACKET_SECTION_KEYS named the five parts a thin seller's
// "shorter" series kept while two were held for answers. Addendum §1B ("seller intake is a bonus, NOT a dependency") and §1D ("may not
// skip required content from the deck") retired the shorter series. SURVIVOR: materializePresentationSections (this file) now plans
// every part for every seller; the verdict only rides the packet stamp and the agent's missing-information request.
/** WAVE 159 (159D): body.plan.state a part an EARLIER plan held for the seller's answers (kept only to release those legacy rows; no new plan writes it). */
export const HELD_NEEDS_SELLER_FACTS = "held_needs_seller_facts"

/**
 * WAVE 159 (159D) — PURE. THE VERSION OF THE PACKET a part is built from: a short fingerprint of the deck as stored (slide_deck),
 * the subject type and the seller's intake answers. A rebuilt deck or a CORRECTED answer moves it; a delivery stamp, an approval or
 * a schedule change does not (none of them is read). Key order inside JSON objects is normalised so a re-serialisation is not a
 * new version.
 *
 * @proofSeam scripts/wave159-d-guard.ts asserts the packet version moves with the seller's facts; the production callers are the planner and rebuild in this file.
 */
export function presentationPacketVersion(src: { presentationType: string | null; slideDeck: unknown; intakeAnswers: unknown }): string {
  const norm = (v: unknown): unknown => Array.isArray(v) ? v.map(norm) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])])) : v
  return createHash("sha256").update(JSON.stringify(norm({ t: src.presentationType ?? "listing", d: src.slideDeck ?? null, i: src.intakeAnswers ?? null }))).digest("hex").slice(0, 16)
}

/**
 * ONE LINE a human can read off the receipt. PURE, module-private (its only
 * reader is the log line materialize writes; the structured counters travel on
 * MaterializeResult.narration for any caller that wants them).
 *
 * Leads with the plan-versus-outcome gap because that is the number nobody could
 * see: a lane that has never produced a talking head reported `avatarNarrated`
 * for every section, and the gap between that and `avatarSubmitted` is the
 * finding. Every skip reason rides along, so "0 of 6 submitted" is never left
 * without its why.
 */
function describeNarrationReceipt(n: NarrateResult): string {
  const gap = n.avatarNarrated - n.avatarSubmitted
  const skips = n.avatarSkipped.length
    ? ` — skipped: ${n.avatarSkipped.map((s) => `${s.renderId}: ${s.reason}`).join("; ")}`
    : ""
  // Refused reads/writes (§3) ride on the same line: a refused presentation or
  // queue read is what "0 section(s)" used to hide, and a refused voiceover
  // write-back is a paid mp3 the row does not point at.
  const refusals = n.refusals.length
    ? ` — REFUSED: ${n.refusals.map((f) => `${f.step}${f.renderId ? ` ${f.renderId}` : ""}: ${f.reason}`).join("; ")}`
    : ""
  return (
    `${n.sections} section(s); planned ${n.avatarNarrated} avatar / ${n.voiceOnly} voice-only / ${n.onScreenOnly} on-screen; ` +
    `avatar submitted ${n.avatarSubmitted} of ${n.avatarNarrated} planned` +
    (gap > 0 ? ` (${gap} planned and NOT submitted)` : "") +
    `; voice clone ${n.hasVoiceClone ? "yes" : "no"}, avatar source ${n.hasAvatarSource ? "yes" : "no"}` +
    skips +
    refusals
  )
}

/**
 * Which deck a materialization is building. EXTENDED, NOT FORKED (§6): the
 * buyer-consultation lane rides the same planner, the same
 * presentation_sections table, the same Gate 2, and the same deliverer — it
 * differs only in WHICH section sequence is planned and WHICH producer renders
 * the sections, so those two facts are parameters rather than a second
 * materializer.
 */
export interface MaterializeOpts {
  /** Section sequence to plan. Defaults to the seller-facing SECTION_SEQUENCE. */
  sections?: SectionSpec[]
  /** 'buyer_consultation' routes rendering to the BuyerConsultationSlide
   *  producer (lib/buyer-consultation/consultation-render); anything else (or
   *  absent) keeps the listing lane's CMAReel + ListingSectionReel path. */
  presentationType?: string | null
  /** The caller's clock (wave 159, ZD2): the chapter order's short-notice rule and the planner read it. Absent = now. */
  now?: Date
}

/**
 * Read a listing_presentations row, plan its sections, and insert them.
 * Idempotent on (presentation_id, section_key). Schedules against the
 * presentation's appointment_at — the real runway. With no appointment_at there is no invented window: the planner's
 * 'arbiter' mode makes every section due now and the delivery arbiter spaces them (wave 157: the stale "5-day window"
 * note this line carried described a fallback retired in wave 150).
 */
export async function materializePresentationSections(
  presentationId: string,
  client?: ReturnType<typeof createServiceClient>,
  opts: MaterializeOpts = {},
): Promise<MaterializeResult> {
  const supabase = client ?? createServiceClient()

  const { data: presRow, error } = await supabase
    .from("listing_presentations")
    .select("id, brokerage_id, contact_id, appointment_at, appointment_id, cma_narrative, cma_low_value, cma_mid_value, cma_high_value, slide_deck, presentation_type")
    .eq("id", presentationId)
    .maybeSingle()
  if (error || !presRow) return { ok: false, inserted: 0, error: error?.message ?? "presentation not found" }
  if (!presRow.brokerage_id) return { ok: false, inserted: 0, error: "presentation has no brokerage_id" }

  // ROUTED BY THE ROW, NOT THE CALLER (wave 159, lane 159D — acceptance 45: "automated routing checked by subject type and deck
  // version, not a fragile name string"). Measured at a695bfb14: the buyer branch below ran only when the CALLER passed
  // presentationType 'buyer_consultation'; three callers (the booking chain, the presentation builder, the marketing agent) pass
  // nothing, so a buyer consultation reaching any of them got the seller's seven parts AND the seller market-analysis reel. The
  // row's own presentation_type now decides; a caller that disagrees with it is said and overruled.
  const { isBuyerConsultationType } = await import("./presell-policy")
  const buyerDeck = isBuyerConsultationType((presRow as { presentation_type?: string | null }).presentation_type)
  if (opts.presentationType !== undefined && isBuyerConsultationType(opts.presentationType) !== buyerDeck) {
    console.error(`[section-drip] presentation ${presentationId}: the caller asked for a ${isBuyerConsultationType(opts.presentationType) ? "buyer" : "listing"} deck but the row is a ${buyerDeck ? "buyer consultation" : "listing presentation"} — the row decides`)
  }
  let sections = opts.sections
  if (buyerDeck && !sections) sections = (await import("@/lib/buyer-consultation/consultation-render")).BUYER_SECTION_SEQUENCE
  opts = { ...opts, sections, presentationType: buyerDeck ? "buyer_consultation" : ((presRow as { presentation_type?: string | null }).presentation_type ?? null) }

  // THE SELLER-SAFE COPY, FIRST (wired 2026-09-03). Everything a section body
  // is derived from below is read off `pres`, and `pres` is the presentation
  // with its valuation fields nulled, any pricing slides dropped from
  // slide_deck and residual price keys scrubbed (lib/cma/customer-facing-guard
  // buildSellerSafeCma). The agent-facing row is untouched; only this rail's
  // view of it is seller-safe by construction, so a future section that
  // embeds the deck cannot carry the suggested price.
  const pres = buildSellerSafeCma(presRow as PresentationLike & { brokerage_id: string | null; contact_id: string | null; appointment_at: string | null; cma_narrative: string | null })

  const brokerageId = presRow.brokerage_id as string

  // No appointment on file → no invented window: null is the planner's 'arbiter' mode (every section due now, spaced by the
  // arbiter at delivery). A booked appointment is the real horizon, and a short one is condensed, never blasted.
  const appointmentAt = pres.appointment_at ?? null
  // WAVE 158 (158E): the seller-prep touch is built on what THIS seller told us — the ONE read of their facts (listing deck only).
  let sellerPrep: PlanInput["sellerPrep"] = null
  let creativity: import("@/lib/cma/seller-upgrades").SellerInsightVerdict | null = null
  let intakeAnswers: unknown = null
  let orderFacts: Pick<SellerOrderContext, "intakeBasis" | "worryThemes" | "repairsNamed"> = { intakeBasis: null, worryThemes: [], repairsNamed: false }
  if (!buyerDeck && pres.contact_id) {
    const { readSellerIntakeFacts, sellerPrepRecommendations, arbitrateSellerInsights, sellerWorryThemes } = await import("@/lib/cma/seller-upgrades")
    const facts = await readSellerIntakeFacts({ brokerageId, contactId: pres.contact_id as string }, supabase)
    for (const u of facts.unreadable) console.error(`[section-drip] seller facts for ${presentationId} unreadable: ${u}`)
    sellerPrep = sellerPrepRecommendations(facts, { property: { yearBuilt: deckYearBuilt((presRow as { slide_deck?: unknown }).slide_deck) } })
    intakeAnswers = facts.answers
    orderFacts = { intakeBasis: facts.upgradesBasis, worryThemes: sellerWorryThemes(typeof facts.answers?.biggest_worry?.value === "string" ? facts.answers.biggest_worry.value : null), repairsNamed: !!facts.answers?.repairs_needed }
    // THE CREATIVITY GATE (wave 159, 159D — directive: "the arbiter must refuse generic filler"). Fewer than three different,
    // evidenced insights about THIS seller → the shorter, high-value set (the parts that stand on facts we hold: the introduction,
    // the market, the questions that would shape the plan, the process and the meeting) and a missing-information request the
    // caller files for the agent. Never the full seven parts padded with generic copy. The market fact is price-free by construction.
    // A market read that fails is SAID and counts as no market insight — it never fails the materialization.
    let mk: Awaited<ReturnType<typeof import("./section-render").premeetingMarketFacts>> = null
    try {
      const { premeetingMarketFacts } = await import("./section-render")
      mk = await premeetingMarketFacts(presentationId, supabase)
    } catch (e) {
      console.error(`[section-drip] presentation ${presentationId}: market facts for the creativity gate unreadable (${e instanceof Error ? e.message : String(e)}) — no market insight counted`)
    }
    creativity =arbitrateSellerInsights(facts, { market: mk ? { comparableCount: mk.comparableCount, medianDaysOnMarket: mk.medianDaysOnMarket, source: mk.attribution || "recorded sales in the agent's market analysis" } : null })
    // WAVE 159 (round Y, Y1B — addendum §1B "Seller intake is a bonus, NOT a dependency … do not block or defer … seller presell
    // campaign waiting for the answers", §1D "may not … skip required content from the deck"): a thin seller no longer gets a
    // SHORTER series with two parts held for answers that may never come. Every part of the programme is planned and told; the
    // chapters speak only the approved deck (whose missing facts are marked discussion items), so no generic filler is added.
    // The verdict stays on the packet stamp and the missing-information request is still filed for the agent — as information.
  }
  // THE CHAPTER ORDER, CHOSEN FROM THIS SELLER'S SITUATION (wave 159, ZD2 — RA09 / P16): a listing deck whose caller named no
  // sequence is ordered and weighted by sellerChapterOrder; a caller's own sequence and a buyer consultation are never re-ordered.
  let chapterOrder: SellerChapterOrder | null = null
  if (!buyerDeck && !sections) {
    chapterOrder = sellerChapterOrder({ ...orderFacts, yearBuilt: deckYearBuilt((presRow as { slide_deck?: unknown }).slide_deck), appointmentAt, now: opts.now ?? new Date() })
    sections = chapterOrder.sections
    console.log(`[section-drip] presentation ${presentationId} chapter order — ${chapterOrder.sections.map((x) => x.key).join(" → ")}: ${chapterOrder.why.join(" ")}`)
  }
  const packetVersion = presentationPacketVersion({ presentationType: opts.presentationType ?? null, slideDeck: (presRow as { slide_deck?: unknown }).slide_deck ?? null, intakeAnswers })
  const shortNoticeAcknowledged = await readShortNoticeAcknowledged(supabase, brokerageId, (presRow as { appointment_id?: string | null }).appointment_id ?? null)
  // WAVE 159 (round Y, Y1B — G159-N04/N05): the chapter calendar is counted in the APPOINTMENT's zone inside the tenant's send
  // window, and balanced by the APPROVED deck's words when a person has approved it (no approval → even weights, said).
  const calendar = await readChapterCalendarInputs(supabase, { brokerageId, contactId: pres.contact_id ?? null, appointmentId: (presRow as { appointment_id?: string | null }).appointment_id ?? null })
  const approvedDeck = buyerDeck ? null : await readApprovedDeck(supabase, presentationId, brokerageId)
  const planKeys = (sections ?? SECTION_SEQUENCE).map((s) => s.key)
  const plannedRaw = planPresentationSections({
    sellerPrep,
    shortNoticeAcknowledged,
    ...(opts.now ? { now: opts.now } : {}),
    presentationId,
    brokerageId,
    contactId:       pres.contact_id ?? null,
    appointmentAt,
    sections,
    marketNarrative: pres.cma_narrative ?? null,
    timeZone:        calendar.zone,
    sendWindow:      calendar.window,
    sectionWords:    approvedDeck?.ok ? deckWordsBySectionKey(approvedDeck.deck, planKeys) : null,
  })
  // THE PACKET STAMP (wave 159, 159D — "same exact active presentation version", "corrected answer re-render", "no stale links"):
  // every part carries the version of the packet it was built from and which deck it belongs to. The sender compares it with the
  // ACTIVE version before anything leaves (deliverDueSections) and rebuilds a stale part instead of sending it.
  // THE PARTS THE SHORTER PACKET HOLDS stay on the plan as 'pending' rows that say why and what is missing — never sent, never
  // padded with generic copy. When the seller's answers arrive the packet version moves, the sender rebuilds, and
  // rebuildStaleSections releases them onto the remaining runway once the gate passes.
  const deckStamp = approvedDeck?.ok ? { version: approvedDeck.deck.version, sha256: approvedDeck.deck.sha256, approved_at: approvedDeck.deck.approvedAt } : null
  const planned = plannedRaw.map((p) => ({ ...p, body: { ...p.body, ...(deckStamp ? { approved_deck: deckStamp } : {}), packet:{ version: packetVersion, deck: buyerDeck ? "buyer_consultation" : "listing", built_at: new Date().toISOString(), ...(creativity ? { creativity: { verdict: creativity.verdict, insights: creativity.insights.length, kinds: creativity.insights.map((i) => i.kind), rule: creativity.rule } } : {}) } } }))

  const { data: inserted, error: insErr } = await supabase
    .from("presentation_sections")
    .upsert(planned, { onConflict: "presentation_id,section_key", ignoreDuplicates: true })
    .select("id")
  if (insErr) return { ok: false, inserted: 0, error: insErr.message }

  // Best-effort: render EVERY section as an animated video. Which producer
  // depends on the deck (see MaterializeOpts) — buyer decks render each section
  // as a BuyerConsultationSlide; listing decks render every section as a
  // branded ListingSectionReel slide (wave 158: the priced CMAReel is queued
  // separately as the agent's meeting reel, attached to no section). A
  // render failure must not fail section materialization — the section still
  // drips (as a card until rendered).
  //
  // BEST-EFFORT IS NOT THE SAME AS UNRECORDED. Each producer's own receipt is
  // kept and returned (MaterializeResult.render / .narration), and a throw is
  // named rather than swallowed — the sections still drip either way.
  let render: RenderSectionsResult | undefined
  let narration: NarrateResult | undefined
  let meetingReel: MeetingReelResult | undefined
  let productionError: string | undefined
  let narrationHeld: string | undefined
  try {
    if (opts.presentationType === "buyer_consultation") {
      // The buyer producer handles its own narration (script + avatar request
      // per slide) — the listing narration orchestrator would size scripts and
      // spend TTS against a composition these renders don't play.
      const { renderBuyerConsultationSlides } = await import("@/lib/buyer-consultation/consultation-render")
      await renderBuyerConsultationSlides(presentationId, supabase)
    } else {
      const { renderSectionsForPresentation, renderMeetingCmaReelForPresentation } = await import("./section-render")
      render = await renderSectionsForPresentation(presentationId, supabase)
      // THE MEETING REEL (wave 158): the priced CMAReel is the agent's meeting material, so it is queued here — once per
      // presentation (the producer reuses a queued / rendering / finished one) — and read back by the Meeting Kit. It is NOT
      // attached to a section and this drip never sends it. Its own catch: a throw is a skip on the receipt, never a lost
      // narration pass or a failed enrollment.
      try {
        meetingReel = await renderMeetingCmaReelForPresentation(presentationId, supabase)
      } catch (e) {
        meetingReel = { ok: false, skipped: `meeting reel threw: ${e instanceof Error ? e.message : String(e)}` }
      }
      if (meetingReel.ok) {
        console.log(`[section-drip] presentation ${presentationId} meeting reel — ${meetingReel.reused ? "already queued or ready, no second reel" : "queued"} (render ${meetingReel.renderId})`)
      } else {
        console.warn(`[section-drip] presentation ${presentationId} meeting reel — not queued: ${meetingReel.skipped}`)
      }
      // Then narrate: the agent's cloned voice (+ avatar when available) over each
      // section. Degrades gracefully — no clone → on-screen copy only; the video
      // still renders. Best-effort; never blocks materialization.
      // WAVE 159 (round Y, Y1B — G159-N04 NEGATIVE): narration is DERIVED FROM THE APPROVED DECK, so it is never synthesized
      // (no paid voice, no avatar job) before a person has approved the full deck as built. Held, and said on the receipt; the
      // narrated chapters are produced from the approved deck once it exists (ensureApprovedDeckChapters).
      if (!approvedDeck?.ok) {
        narrationHeld = approvedDeck ? approvedDeck.refusal : "the approved deck was not read"
        console.warn(`[section-drip] presentation ${presentationId} narration HELD — ${narrationHeld}`)
      }
      const { narratePresentationSections } = await import("./section-narration-orchestrator")
      if (approvedDeck?.ok) narration = await narratePresentationSections(presentationId, supabase, { deckNarration: deckNarrationBySectionKey(approvedDeck.deck, planned.map((p) => p.section_key)) })
      // THE READER (§1.2). The orchestrator has reported plan and outcome as two
      // numbers since the avatar lane was lit, and this was the only caller —
      // it awaited the result and dropped it, so the two could disagree by six
      // and nothing anywhere would say so. Logged as one line here, and carried
      // out on the receipt for whoever holds it.
      if (narration) {
        const line = describeNarrationReceipt(narration)
        if (narration.avatarNarrated > narration.avatarSubmitted || narration.refusals.length > 0) {
          console.warn(`[section-drip] presentation ${presentationId} narration — ${line}`)
        } else {
          console.log(`[section-drip] presentation ${presentationId} narration — ${line}`)
        }
      }
      if (render.refused > 0) {
        console.warn(`[section-drip] presentation ${presentationId} render — ${render.rendered} rendered, ${render.skipped} skipped, ${render.refused} refused by contract: ${render.refusals.join("; ")}`)
      }
    }
  } catch (e) {
    productionError = e instanceof Error ? e.message : String(e)
    console.error(`[section-drip] presentation ${presentationId} — section render/narration pass threw (${productionError}); sections are inserted and will drip as cards`)
  }

  return {
    ok: true,
    inserted: inserted?.length ?? 0,
    packet: { version: packetVersion, deck: buyerDeck ? "buyer_consultation" : "listing" },
    ...(creativity ? { creativity } : {}),
    ...(render ? { render } : {}),
    ...(narration ? { narration } : {}),
    ...(meetingReel ? { meetingReel } : {}),
    ...(productionError ? { productionError } : {}),
    ...(narrationHeld ? { narrationHeld } : {}),
    ...(chapterOrder ? { chapterOrder: { keys: chapterOrder.sections.map((x) => x.key), why: chapterOrder.why } } : {}),
    ...(approvedDeck ? { approvedDeck: approvedDeck.ok ? { version: approvedDeck.deck.version, sha256: approvedDeck.deck.sha256 } : { refusal: approvedDeck.refusal } } : {}),
  }
}


// ── Attach the chapter reels to the drip ────────────────────────────────────

export interface AttachChapterReelsResult {
  ok:            boolean
  attached:      number
  newSections:   number
  /** videoIds that could not be placed, with the reason. Never silently dropped. */
  unattached:    Array<{ videoId: string; reason: string }>
  error?:        string
}

/**
 * Route the presentation's chapter reels INTO the section drip: each reel is
 * linked to exactly one section, so the timetable that already exists delivers
 * it as its own email. Replaces the `activities` /
 * activity_type='scheduled_video_touchpoint' rows nothing ever consumed.
 *
 * The link stores the ai_video_projects.id, NOT a URL: at attach time the D-ID
 * render is usually still in flight, and the playable bucket URL only exists
 * once poll-did-videos completes the row — days before the appointment, which
 * is exactly when the drip reads it back.
 *
 * Idempotent: a section that already carries this reel keeps it, and re-running
 * neither duplicates nor reshuffles a reel the seller may already have received.
 */
export async function attachChapterReelsToSections(
  presentationId: string,
  allReels: ChapterReelInput[],
  client?: ReturnType<typeof createServiceClient>,
): Promise<AttachChapterReelsResult> {
  const supabase = client ?? createServiceClient()
  const empty: AttachChapterReelsResult = { ok: true, attached: 0, newSections: 0, unattached: [] }
  // WAVE 158 (158E): a price-rationale reel (legacy or caller-supplied) never rides the presell — it stays unattached, said.
  const reels = allReels.filter((r) => isPresellChapterFocusAllowed(r))
  const priceReels = allReels.filter((r) => !isPresellChapterFocusAllowed(r))
  const priceUnattached = priceReels.map((r) => ({ videoId: r.videoId, reason: "price rationale stays in the meeting materials, never the pre-meeting presell" }))
  if (reels.length === 0) return { ...empty, unattached: priceUnattached }

  const { data: pres, error: presErr } = await supabase
    .from("listing_presentations")
    .select("id, brokerage_id, contact_id, appointment_at")
    .eq("id", presentationId)
    .maybeSingle()
  if (presErr) return { ...empty, ok: false, error: presErr.message }
  if (!pres) return { ...empty, ok: false, error: "presentation not found" }
  if (!pres.brokerage_id) return { ...empty, ok: false, error: "presentation has no brokerage_id" }

  const { data: sectionRows, error: secErr } = await supabase
    .from("presentation_sections")
    .select("id, section_key, section_order, body, status, delivered_at")
    .eq("presentation_id", presentationId)
    .order("section_order")
  if (secErr) return { ...empty, ok: false, error: secErr.message }

  const sections = (sectionRows ?? []) as Array<{ id: string; section_key: string; section_order: number; body: Record<string, unknown> | null; status?: string | null; delivered_at?: string | null }>
  if (sections.length === 0) return { ...empty, ok: false, error: "presentation has no materialized sections" }

  // WAVE 159 (round Y, Y1B — G159-N03 clip half): UNRELEASED CLIPS FOLLOW A NEW DECK VERSION. A part not yet sent whose clip was
  // recorded from a different approved deck version than the reels arriving now gives its slot up to the new version's clip; a
  // part already sent keeps its clip and its receipt untouched (never resent, never rewritten).
  const incomingVersion = reels.find((r) => r.deckVersion)?.deckVersion ?? null
  const staleLink = (s: (typeof sections)[number]) => {
    const l = readChapterVideoLink(s.body)
    return !!incomingVersion && !!l?.deck_version && l.deck_version !== incomingVersion && !sectionWasSent(s) && s.status !== "delivered" && s.status !== "viewed" && s.status !== "failed"
  }
  // A slot no new clip may take: a part already sent (or finally failed) — its message and receipt are never rewritten — and a part
  // that rides INSIDE another part's chapter message (it is never sent on its own, so a clip linked to it would never play).
  const CLOSED_SLOT = "closed:sent-or-carried"
  const closedSlot = (s: (typeof sections)[number]) => sectionWasSent(s) || s.status === "delivered" || s.status === "viewed" || s.status === "failed" || sectionPlanState(s.body) === CARRIED_IN_CHAPTER
  const byKey = new Map(sections.map((s) => [s.section_key, s]))
  const plan = planChapterReelSections(
    reels,
    sections.map((s) => ({
      section_key:          s.section_key,
      alreadyLinkedVideoId: staleLink(s) ? null : (readChapterVideoLink(s.body)?.ai_video_project_id ?? (closedSlot(s) ? CLOSED_SLOT : null)),
    })),
  )

  let attached = 0
  let newSections = 0
  const unattached: Array<{ videoId: string; reason: string }> = [...priceUnattached]

  // Overflow reels (more chapters than canonical sections) get their own
  // sections — planned by planPresentationSections, the SAME scheduler, across
  // the SAME now→appointment window. One timetable, no second scheduler.
  const overflow = plan.filter((a) => a.isNewSection)
  if (overflow.length) {
    const appointmentAt = pres.appointment_at ?? null
    const planned = planPresentationSections({
      presentationId,
      brokerageId: pres.brokerage_id,
      contactId:   pres.contact_id ?? null,
      appointmentAt,
      sections: overflow.map((a) => ({
        key: a.sectionKey,
        // A chapter title is free text (often AI-written) and becomes this
        // section's email subject — redact any amount before it is persisted.
        title: redactPriceAmounts(a.chapterTitle).trim() || `Chapter ${a.chapterIndex + 1}`,
        body:  { kind: "chapter_reel", chapter_index: a.chapterIndex },
      })),
    })
    const startOrder = sections.length
    const { data: ins, error: insErr } = await supabase
      .from("presentation_sections")
      .upsert(
        planned.map((p, i) => ({ ...p, section_order: startOrder + i })),
        { onConflict: "presentation_id,section_key", ignoreDuplicates: true },
      )
      .select("id, section_key, section_order, body")
    if (insErr) {
      for (const a of overflow) unattached.push({ videoId: a.videoId, reason: `overflow section insert failed: ${insErr.message}` })
    } else {
      newSections = ins?.length ?? 0
      for (const r of (ins ?? []) as Array<{ id: string; section_key: string; section_order: number; body: Record<string, unknown> | null }>) {
        byKey.set(r.section_key, r)
      }
    }
  }

  for (const a of plan) {
    const target = byKey.get(a.sectionKey)
    if (!target) {
      if (!unattached.some((u) => u.videoId === a.videoId)) {
        unattached.push({ videoId: a.videoId, reason: `section '${a.sectionKey}' does not exist` })
      }
      continue
    }
    const existing = readChapterVideoLink(target.body)
    if (existing?.ai_video_project_id === a.videoId) { attached++; continue }

    const src = reels.find((r) => r.videoId === a.videoId)
    const link: ChapterVideoLink = {
      ai_video_project_id: a.videoId,
      chapter_index:       a.chapterIndex,
      chapter_title:       a.chapterTitle,
      ...(src?.deckVersion ? { deck_version: src.deckVersion } : {}),
      ...(src?.deckSha256 ? { deck_sha256: src.deckSha256 } : {}),
      ...(src?.idempotencyKey ? { idempotency_key: src.idempotencyKey } : {}),
    }
    // Only the LINK is written. The canonical section title (SECTION_SEQUENCE)
    // is curated seller-facing copy and stays as it is — the chapter's own
    // title is kept on the link for attribution, and the redacted form is what
    // titles an overflow section above.
    const nextBody = {
      ...(target.body ?? {}),
      chapter_video: { ...link, chapter_title: redactPriceAmounts(link.chapter_title) },
    }
    const { error: updErr } = await supabase
      .from("presentation_sections")
      .update({ body: nextBody })
      .eq("id", target.id)
    if (updErr) { unattached.push({ videoId: a.videoId, reason: updErr.message }); continue }
    attached++
  }

  return { ok: true, attached, newSections, unattached }
}

/**
 * PURE. Wave 159 round Y review (C2): does the clip a section is linked to belong to THIS presentation and tell exactly the
 * sections THIS chapter covers? `meta` is the clip's video_metadata. A clip carrying a deck stamp (made by the approved-deck
 * generator) must name its presentation and its covers — absent either, it is refused (fail closed); a clip made before chapters
 * existed (no deck stamp) is judged only on what it does record. Returns the reason it must not ride, or null.
 * @proofSeam scripts/wave159-yrc-guard.ts calls clipRefusalReason directly; production caller in this file: deliverDueSections.
 */
export function clipRefusalReason(meta: Record<string, unknown> | null | undefined, presentationId: string, planCovers: readonly string[] | null, deckStamped: boolean): string | null {
  const recordedPresentation = typeof meta?.presentation_id === "string" ? meta.presentation_id : null
  if (recordedPresentation ? recordedPresentation !== presentationId : deckStamped) {
    return recordedPresentation ? "the clip was recorded for another presentation" : "the clip does not name the presentation it was recorded for"
  }
  if (planCovers) {
    const pc = meta?.plan_covers
    if (Array.isArray(pc)) {
      const a = pc.map(String).sort().join("|")
      const b = [...planCovers].sort().join("|")
      if (a !== b) return "the clip was recorded for different sections than this chapter covers"
    } else if (deckStamped) return "the clip does not record which sections it covers"
  }
  return null
}

/** Read the chapter-reel link off a section body, tolerating a malformed jsonb. */
function readChapterVideoLink(body: unknown): ChapterVideoLink | null {
  if (!body || typeof body !== "object") return null
  const cv = (body as Record<string, unknown>).chapter_video
  if (!cv || typeof cv !== "object") return null
  const id = (cv as Record<string, unknown>).ai_video_project_id
  if (typeof id !== "string" || !id) return null
  return {
    ai_video_project_id: id,
    chapter_index:       Number((cv as Record<string, unknown>).chapter_index ?? 0),
    chapter_title:       String((cv as Record<string, unknown>).chapter_title ?? ""),
    ...(typeof (cv as Record<string, unknown>).deck_version === "string" ? { deck_version: String((cv as Record<string, unknown>).deck_version) } : {}),
    ...(typeof (cv as Record<string, unknown>).deck_sha256 === "string" ? { deck_sha256: String((cv as Record<string, unknown>).deck_sha256) } : {}),
    ...(typeof (cv as Record<string, unknown>).idempotency_key === "string" ? { idempotency_key: String((cv as Record<string, unknown>).idempotency_key) } : {}),
  }
}

// ── Resolving a section's reel at delivery time ─────────────────────────────

/**
 * A section's reel is just a playable video, resolved by the ONE resolver every
 * sender in the OS uses (lib/video/playable-video). This module used to carry
 * its own copy of that lookup; the copy is gone rather than left to drift, and
 * the type is an alias so callers still read in the drip's own vocabulary.
 */
export type SectionReel = PlayableVideo

/**
 * WAVE 158 (158E second follow-up, T13) — PURE. Why a video the resolver calls READY could still not be opened by the seller it
 * is e-mailed to, or null. The resolver judges the RENDER (finished, with an output); this judges the ADDRESS that would ride the
 * touch: a private stored reference (docref://, granted a door at send) or a public http(s) address. An empty address, a
 * non-web scheme (file:, s3:, a bare storage path), loopback / private / link-local hosts and single-label host names are
 * unreachable from an inbox — such a video is NOT ready for this touch, the touch goes with its alternate, and the receipt
 * claims no video. NOT a network probe: an address that is public in shape but returns 404 is not seen here (said in the guard).
 * @proofSeam scripts/wave158-e-guard.ts calls touchVideoUnreachableReason directly on fixture inputs; production caller in this file: reachableForTouch.
 */
export function touchVideoUnreachableReason(url: unknown, isPrivateRef?: (v: string) => boolean): string | null {
  const v = typeof url === "string" ? url.trim() : ""
  if (!v) return "the video has no address"
  if (isPrivateRef && isPrivateRef(v)) return null
  let u: URL
  try { u = new URL(v) } catch { return "the video's address is not a web address" }
  if (u.protocol !== "https:" && u.protocol !== "http:") return `a ${u.protocol} address cannot be opened from an e-mail`
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "")
  if (!h || h === "localhost" || /\.(localhost|local|internal)$/.test(h)) return `${h || "an empty host"} is not reachable from the seller's inbox`
  if (/^(127|10|0)\./.test(h) || /^169\.254\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h === "::1" || /^f[cd][0-9a-f]{0,2}:/.test(h) || /^fe80:/.test(h)) return `${h} is a private address, not reachable from the seller's inbox`
  if (!h.includes(".") && !h.includes(":")) return `${h} is not a public host name`
  return null
}

/** A READY video whose address the seller cannot open is not ready for this touch (T13): it becomes `none`, with the reason. */
function reachableForTouch(reel: SectionReel, isPrivateRef: (v: string) => boolean): SectionReel {
  if (reel.state !== "ready") return reel
  const why = touchVideoUnreachableReason(reel.videoUrl, isPrivateRef)
  return why ? { state: "none", reason: `the video cannot be opened by the seller (${why})` } : reel
}

// TOMBSTONE (wave 157, lane 157M.3): resolveSectionReel (one resolvePlayableVideo call over BOTH references, first READY wins)
// lived here. Its survivor is chooseTouchVideo (below, after deliverDueSections): the same resolver, called per candidate so that
// each video is also checked to be THIS agent's and tenant's and released under the tenant's recorded mode — with the same
// "ready beats pending" precedence (a ready branded card goes rather than stalling behind a rendering chapter reel).

// ── Delivery ────────────────────────────────────────────────────────────────

export interface DeliverResult {
  delivered:     number
  considered:    number
  portalPosted:  number
  emailsSent:    number
  emailsFailed:  number
  /** Due sections held back because their reel is still rendering. */
  waitingOnReel: number
  /** Due sections the arbiter chose to hold a bounded time (rescheduled, never dropped). */
  heldByArbiter: number
  /**
   * ORPHAN DOCTRINE §1.2 — BUILD THE MISSING HALF (no duplicate existed).
   *
   * `presentation_sections.delivered_at` was stamped by the claim below (:866)
   * and read by NOBODY — none of the four other readers of this table selects
   * it. So the drip could stamp a delivery and then stop dead, and every
   * subsequent tick returned `considered: 0, delivered: 0`, which is
   * byte-identical to "there was nothing due". A seller's pre-appointment
   * timetable could stall silently between part 2 and part 7 with the
   * appointment coming, and the cron log said the run was clean.
   */
  lastDeliveredAt: string | null
  /** Presentations with an OVERDUE section whose last delivery is > 3 days old. */
  stalledPresentations: number
  /**
   * WAVE 157 (157M.3, owner rulings 4–6). What the send side decided, each counted — never folded into "delivered":
   *   heldForApproval — due touches holding (bounded) for a likeness approval the tenant chose to wait for;
   *   alternates      — touches that went with an AUTHORIZED alternate (branded card / text) because the video could not go;
   *   withdrawn       — outstanding touches withdrawn because the Contact opted out or the appointment was cancelled;
   *   heldForAgent    — due touches held for the agent because the seller replied or the agent took over (not consumed);
   *   notReleasable   — due rows carrying a plan state this drip does not release (e.g. held_sender_departed);
   *   entitlementRefused — due rows the send entitlement refused BEFORE any claim (the reason is on the row);
   *   stopUnreadable  — presentations whose opt-out / cancellation could not be read: NOTHING was sent for them (fail closed).
   */
  heldForApproval: number
  alternates:      number
  withdrawn:       number
  heldForAgent:    number
  notReleasable:   number
  entitlementRefused: number
  stopUnreadable:  number
  /** WAVE 159 (159D): parts held because they were built from an older packet (and rebuilt from the active one instead). */
  staleRebuilt?:   number
  /** WAVE 159 (159D): parts held because their deck stamp disagrees with the presentation's subject type (a seller part on a buyer
   *  consultation, or the reverse) — never sent. */
  wrongDeck?:      number
  /** WAVE 159 (159D, resume item 3): due parts that fell outside the tenant's send window in the seller's zone — moved to the moment
   *  the window opens (never sent at night, never dropped). */
  heldQuietHours?: number
  /** WAVE 159 (round Y, Y1B — G159-N05/N06): due chapters moved to the seller's next day because they already had one today. */
  heldDailyCap?: number
  /** WAVE 159 (round Y, Y1B — G159-N03 clip half): chapters whose clip was recorded from a deck version that is no longer the
   *  approved one (or the deck is awaiting a person's approval) — held, never sent with the old clip. */
  heldAwaitingDeck?: number
  /** Chapters whose message did not go: the lead row reads 'failed' (never 'delivered') and the sections it carried are moved on. */
  chaptersFailed?: number
  error?:        string
}

/**
 * How long a due section will wait for its reel to finish rendering before it
 * is delivered WITHOUT the embed. Matches VIDEO_STALE_HOURS.generating in
 * lib/video/video-pipeline-reaper-policy: past that the reaper considers the
 * render stalled, and a seller's touch must not be held hostage to it — the
 * whole timetable exists to land before the appointment.
 */
const REEL_WAIT_HOURS = 3

// ── WAVE 159 (lane 159D): THE ACTIVE PACKET and the rebuild of a part built from an older one ────────────────────────────────
// Directive pre-send checks: "same exact active presentation version", "corrected answer re-render", "no stale links". Measured at
// a695bfb14: a part was rendered once at materialize and sent days later from whatever it held — a rebuilt deck or a seller's
// corrected answer never reached the parts still waiting, and a chapter reel recorded from the old deck rode out anyway.
type ActivePacket = { ok: true; version: string; deck: "buyer_consultation" | "listing" } | { ok: false; reason: string }

/** The ACTIVE packet version of a presentation, tenant-pinned: the deck as stored now and the seller's answers now. A refused read is
 *  never "unchanged" — the caller holds the part (fail closed). Exported for the box kit (box-kit-pieces.ts): the printed QR's
 *  version and the link reader's "current" are this one number, so a corrected answer makes an old printed code stale. */
export async function readActivePacket(supabase: ReturnType<typeof createServiceClient>, presentationId: string, brokerageId: string): Promise<ActivePacket> {
  const { data: p, error } = await supabase.from("listing_presentations").select("id, brokerage_id, contact_id, slide_deck, presentation_type").eq("id", presentationId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, reason: `the presentation could not be read (${error.message})` }
  if (!p) return { ok: false, reason: "the presentation is not in this workspace" }
  const { isBuyerConsultationType } = await import("./presell-policy")
  const buyer = isBuyerConsultationType((p as { presentation_type?: string | null }).presentation_type)
  let answers: unknown = null
  if (!buyer && (p as { contact_id?: string | null }).contact_id) {
    const { readSellerIntakeFacts } = await import("@/lib/cma/seller-upgrades")
    const f = await readSellerIntakeFacts({ brokerageId, contactId: (p as { contact_id: string }).contact_id }, supabase)
    const refused = f.unreadable.filter((u) => u.startsWith("seller intake"))
    if (refused.length) return { ok: false, reason: `the seller's answers could not be read (${refused.join("; ")})` }
    answers = f.answers
  }
  return { ok: true, version: presentationPacketVersion({ presentationType: buyer ? "buyer_consultation" : ((p as { presentation_type?: string | null }).presentation_type ?? null), slideDeck: (p as { slide_deck?: unknown }).slide_deck ?? null, intakeAnswers: answers }), deck: buyer ? "buyer_consultation" : "listing" }
}

type DuplicateSeries = { kind: "unique" } | { kind: "duplicate"; reason: string } | { kind: "unreadable"; reason: string }

/** Another RELEASED presentation of the same deck kind for the same appointment that has already delivered a part? Tenant-pinned;
 *  a refused read holds (fail closed). The DB key that will make this structural is the OWNER SQL PACKET m1354. */
async function readDuplicateSeries(supabase: ReturnType<typeof createServiceClient>, s: DueSectionRow, appointmentId: string): Promise<DuplicateSeries> {
  const { data: mine, error: mErr } = await supabase.from("listing_presentations").select("id, presentation_type").eq("id", s.presentation_id).eq("brokerage_id", s.brokerage_id).maybeSingle()
  if (mErr) return { kind: "unreadable", reason: mErr.message }
  const { data: others, error } = await supabase.from("listing_presentations").select("id, presentation_type, delivery_approved_at").eq("brokerage_id", s.brokerage_id).eq("appointment_id", appointmentId).neq("id", s.presentation_id).not("delivery_approved_at", "is", null)
  if (error) return { kind: "unreadable", reason: error.message }
  const { isBuyerConsultationType } = await import("./presell-policy")
  const myBuyer = isBuyerConsultationType((mine as { presentation_type?: string | null } | null)?.presentation_type)
  const same = ((others ?? []) as Array<{ id: string; presentation_type: string | null }>).filter((o) => isBuyerConsultationType(o.presentation_type) === myBuyer).map((o) => o.id)
  if (!same.length) return { kind: "unique" }
  const { data: sent, error: sErr } = await supabase.from("presentation_sections").select("id, presentation_id").eq("brokerage_id", s.brokerage_id).in("presentation_id", same).not("delivered_at", "is", null).limit(1)
  if (sErr) return { kind: "unreadable", reason: sErr.message }
  return (sent ?? []).length ? { kind: "duplicate", reason: "another released series for this same appointment has already started — one series per appointment" } : { kind: "unique" }
}

export interface RebuildStaleResult { ok: boolean; rebuilt: number; chapterLinksDropped: number; released: number; activeVersion: string | null; error?: string; render?: RenderSectionsResult; productionError?: string }

/** The notification an agent gets when parts waiting to go out were rebuilt from a newer packet (a corrected answer, a rebuilt deck). */
export const PRESELL_REBUILT_NOTIFICATION_TYPE = "prelisting_presell_rebuilt"

/**
 * WAVE 159 (159D): REBUILD THE PARTS THAT HAVE NOT GONE OUT from the ACTIVE packet. Each unsent part stamped with another version
 * gets the new stamp, the seller-prep items recomputed from the seller's answers as they stand now, its render link cleared (the
 * old render is never sent — no stale link), and a chapter reel recorded from the older packet unlinked (kept on the row as
 * `chapter_video_superseded`, said to the agent — never silently dropped). Then the deck's own producer renders every part that has
 * no render (idempotent). A part already sent is never touched. Tenant-pinned on every read and write; counted updates.
 * Callers: deliverDueSections (a stale part comes due) and the booking chain after a corrected answer.
 *
 * @proofSeam scripts/wave159-d-guard.ts drives the stale-section rebuild on its fake client; the production caller is the drip runner in this file.
 */
export async function rebuildStaleSections(presentationId: string, client?: ReturnType<typeof createServiceClient>, opts: { now?: Date } = {}): Promise<RebuildStaleResult> {
  const supabase = client ?? createServiceClient()
  const now = opts.now ?? new Date()
  const none = (error: string): RebuildStaleResult => ({ ok: false, rebuilt: 0, chapterLinksDropped: 0, released: 0, activeVersion: null, error })
  const { data: pres, error } = await supabase.from("listing_presentations").select("id, brokerage_id, contact_id, agent_user_id, property_address, appointment_at, slide_deck").eq("id", presentationId).maybeSingle()
  if (error || !pres?.brokerage_id) return none(error?.message ?? "presentation not found")
  const brokerageId = pres.brokerage_id as string
  const active = await readActivePacket(supabase, presentationId, brokerageId)
  if (!active.ok) return none(active.reason)
  const { data: rows, error: rErr } = await supabase.from("presentation_sections").select("id, status, section_key, title, body, delivered_at").eq("presentation_id", presentationId).eq("brokerage_id", brokerageId).in("status", ["scheduled", "pending"])
  if (rErr) return none(`the waiting parts could not be read (${rErr.message})`)
  let prep: { basis: string; items: Array<{ title: string; why: string; basis: string }> } | null = null
  let facts: import("@/lib/cma/seller-upgrades").SellerIntakeFacts | null = null
  if (active.deck === "listing" && pres.contact_id) {
    const { readSellerIntakeFacts, sellerPrepRecommendations } = await import("@/lib/cma/seller-upgrades")
    facts = await readSellerIntakeFacts({ brokerageId, contactId: pres.contact_id as string }, supabase)
    const plan = sellerPrepRecommendations(facts, { now, property: { yearBuilt: deckYearBuilt((pres as { slide_deck?: unknown }).slide_deck) } })
    prep = { basis: plan.basis, items: plan.items.slice(0, 8).map((it) => ({ title: redactPriceAmounts(it.title), why: redactPriceAmounts(it.why), basis: redactPriceAmounts(it.basis) })) }
  }
  let rebuilt = 0, dropped = 0
  const titles: string[] = []
  type WaitingRow = { id: string; status: string; section_key: string; title: string | null; body: Record<string, unknown> | null; delivered_at: string | null }
  const bodies = new Map<string, Record<string, unknown>>()
  for (const r of (rows ?? []) as WaitingRow[]) {
    if (sectionWasSent(r)) continue
    const body = { ...(r.body ?? {}) } as Record<string, unknown>
    const packet = (body.packet && typeof body.packet === "object" ? body.packet : {}) as Record<string, unknown>
    if (packet.version === active.version) continue
    body.packet = { ...packet, version: active.version, deck: active.deck, rebuilt_at: now.toISOString(), rebuilt_from: typeof packet.version === "string" ? packet.version : null }
    if (prep && "seller_prep" in body) body.seller_prep = prep
    if (body.chapter_video) { body.chapter_video_superseded = { ...(body.chapter_video as Record<string, unknown>), reason: "recorded from an earlier version of the plan" }; delete body.chapter_video; dropped++ }
    const { data: up, error: uErr } = await supabase.from("presentation_sections").update({ body, render_id: null }).eq("id", r.id).eq("brokerage_id", brokerageId).eq("status", r.status).select("id")
    if (uErr) { console.error(`[section-drip] part ${r.id} could not be rebuilt (${uErr.message}) — it stays held`); continue }
    if (Array.isArray(up) && up.length === 1) { rebuilt++; titles.push(r.title ?? r.section_key); bodies.set(r.id, body) }
  }
  // THE HELD PARTS COME BACK when the seller's answers now carry three different, evidenced insights (the creativity gate passes):
  // the hold is lifted and the outstanding parts are re-planned onto the remaining runway by the ONE re-planner. Never before.
  let released = 0
  const held = ((rows ?? []) as WaitingRow[]).filter((r) => !sectionWasSent(r) && sectionPlanState(bodies.get(r.id) ?? r.body) === HELD_NEEDS_SELLER_FACTS)
  if (facts && held.length) {
    // WAVE 159 (Y1B — addendum §1B): a part an earlier plan held "for the seller's answers" is released whatever the answers say —
    // the intake is a bonus, never a dependency. (No new plan holds a part for them; this clears rows an earlier plan wrote.)
    {
      for (const r of held) {
        const { plan: _hold, ...rest } = (bodies.get(r.id) ?? r.body ?? {}) as Record<string, unknown>
        const { data: up, error: uErr } = await supabase.from("presentation_sections").update({ body: rest, render_id: null }).eq("id", r.id).eq("brokerage_id", brokerageId).eq("status", "pending").select("id")
        if (uErr) { console.error(`[section-drip] held part ${r.id} could not be released (${uErr.message}) — it stays held`); continue }
        if (Array.isArray(up) && up.length === 1) { released++; titles.push(r.title ?? r.section_key) }
      }
      if (released > 0) {
        if (pres.appointment_at) {
          const rp = await replanOutstandingSections(presentationId, String(pres.appointment_at), supabase, { now })
          if (!rp.ok) console.error(`[section-drip] the released parts of ${presentationId} were not re-planned: ${rp.error}`)
        } else {
          const { error: sErr } = await supabase.from("presentation_sections").update({ status: "scheduled", scheduled_for: now.toISOString() }).eq("presentation_id", presentationId).eq("brokerage_id", brokerageId).eq("status", "pending").in("id", held.map((h) => h.id))
          if (sErr) console.error(`[section-drip] the released parts of ${presentationId} were not scheduled: ${sErr.message}`)
        }
      }
    }
  }
  let render: RenderSectionsResult | undefined
  let productionError: string | undefined
  if (rebuilt > 0 || released > 0) {
    try {
      if (active.deck === "buyer_consultation") await (await import("@/lib/buyer-consultation/consultation-render")).renderBuyerConsultationSlides(presentationId, supabase)
      else {
        render = await (await import("./section-render")).renderSectionsForPresentation(presentationId, supabase)
        // WAVE 159 (Y1B — G159-N04): a rebuilt part is narrated ONLY from the approved deck; no approved deck → no voice (held).
        const deckRead = await readApprovedDeck(supabase, presentationId, brokerageId)
        if (deckRead.ok) await (await import("./section-narration-orchestrator")).narratePresentationSections(presentationId, supabase, { deckNarration: deckNarrationBySectionKey(deckRead.deck, SECTION_SEQUENCE.map((x) => x.key)) })
        else console.warn(`[section-drip] presentation ${presentationId} — rebuilt parts are not narrated: ${deckRead.refusal}`)
      }
    } catch (e) { productionError = e instanceof Error ? e.message : String(e) }
    if (pres.agent_user_id) {
      const { error: nErr } = await supabase.from("notifications").insert({
        brokerage_id: brokerageId, user_id: pres.agent_user_id, contact_id: pres.contact_id ?? null, type: PRESELL_REBUILT_NOTIFICATION_TYPE,
        title: `${rebuilt} pre-meeting part${rebuilt === 1 ? " was" : "s were"} rebuilt from the latest answers`,
        body: `The seller's answers or the presentation changed, so ${Array.from(new Set(titles)).join(", ")} will go out from the current version — never the old one.${released ? ` ${released} part${released === 1 ? "" : "s"} held for the seller's answers ${released === 1 ? "is" : "are"} now back on the plan.` : ""}${dropped ? ` ${dropped} avatar clip${dropped === 1 ? " was" : "s were"} recorded from the earlier version and will not be sent; record ${dropped === 1 ? "it" : "them"} again to send ${dropped === 1 ? "it" : "them"}.` : ""}${productionError ? ` The new versions could not be rendered yet (${productionError}); the parts go out as cards until they are.` : ""}`,
        entity_type: "listing_presentation", entity_id: presentationId, priority: dropped ? "high" : "medium", channel: "in_app",
      })
      if (nErr) console.error(`[section-drip] the agent was not told about the rebuild of ${presentationId}: ${nErr.message}`)
    }
  }
  return { ok: true, rebuilt, chapterLinksDropped: dropped, released, activeVersion: active.version, ...(render ? { render } : {}), ...(productionError ? { productionError } : {}) }
}

interface DueSectionRow {
  id:              string
  presentation_id: string
  brokerage_id:    string
  contact_id:      string | null
  title:           string | null
  section_key:     string
  section_order:   number
  channel:         string | null
  render_id:       string | null
  body:            Record<string, unknown> | null
  scheduled_for:   string | null
}

interface PresentationContext {
  propertyAddress: string
  agentName:       string
  fromEmail:       string | null
  brokerageName:   string
  sectionCount:    number
  /** listing_presentations.presentation_type — 'buyer_consultation' switches
   *  the email framing + portal link to the buyer's journey. */
  presentationType: string | null
  /** WAVE 157 (157M.3): the presentation's agent (agents.id and users.id) — a reel must be THIS agent's; the alternate notice goes to them. */
  agentId:         string | null
  agentUserId:     string | null
  /** WAVE 159 (ZD2, P5): THIS seller's private figures (value range + net-sheet money fields) — read to SCREEN, never rendered. */
  privateFigures:  SellerPrivateFigure[]
}

/**
 * Deliver every section whose scheduled_for has arrived, on the channel the row
 * asks for. `channel` is written by the planner and until now was read by
 * nothing: a section marked 'email' or 'both' posted a portal card and no email
 * ever left. It now does both.
 *
 *   · portal | both → seller-facing portal card (writePortalUpdate).
 *   · email  | both → ONE email carrying THIS section's reel as a clickable
 *     thumbnail, sent through the canonical dispatchEmail gate (suppression +
 *     consent + compliance + de-conflict). There is no second sender.
 *
 * GATE 2 is unchanged: the inner join on listing_presentations keeps sections
 * out of the drip until a human stamped delivery_approved_at.
 *
 * ORDER OF OPERATIONS. A due section whose reel is still rendering is left
 * 'scheduled' and retried next tick (bounded by REEL_WAIT_HOURS) — an email
 * whose entire point is the video should not go out without it. Once past that
 * check the row is CLAIMED (scheduled → delivered, atomic status guard) before
 * any channel work, so overlapping cron ticks cannot double-send.
 *
 * A FAILED EMAIL IS NEVER RE-OPENED, AND NEVER REPORTED DELIVERED (wave 159, round Y, Y1B — owner: "never report undelivered
 * chapters as delivered"). The claim stays the only thing making a double-send impossible (a dispatch that failed AFTER the
 * provider accepted is indistinguishable from one that never left — re-opening the row would risk sending twice), and each
 * section owns a slot on a timetable that ends before the appointment, so it is not retried. WAS: the row stayed 'delivered'
 * whatever happened. NOW: a part whose message did not go and whose portal card did not land reads 'failed' (a final state the
 * drip never resends — sectionWasSent) and is not counted in `delivered`; a portal card that DID land keeps the row 'delivered'
 * with the email's failure on the receipt; the sections a failed CHAPTER carried move into the next chapter (or off the plan)
 * and the agent is told (carryForwardFailedChapter). The outcome is always written onto the row (body.email_delivery).
 */
export async function deliverDueSections(
  opts: {
    now?: Date; limit?: number; decide?: import("@/lib/ai-isa/followup-arbiter").ArbiterDecide
    /** WAVE 159 (Y1B, G159-N05): how a video's stored file is fetched for the playback probe (readVideoRendition). Production: the
     *  platform fetch. A proof passes a SIMULATED one — no proof ever reaches a real host. */
    probeFetch?: (url: string, init?: RequestInit) => Promise<Response>
  } = {},
  client?: ReturnType<typeof createServiceClient>,
): Promise<DeliverResult> {
  const supabase = client ?? createServiceClient()
  const now = opts.now ?? new Date()
  const nowIso = now.toISOString()
  const result: DeliverResult = {
    delivered: 0, considered: 0, portalPosted: 0, emailsSent: 0, emailsFailed: 0,
    waitingOnReel: 0, heldByArbiter: 0, lastDeliveredAt: null, stalledPresentations: 0,
    heldForApproval: 0, alternates: 0, withdrawn: 0, heldForAgent: 0, notReleasable: 0, entitlementRefused: 0, stopUnreadable: 0,
    staleRebuilt: 0, wrongDeck: 0, heldQuietHours: 0, heldDailyCap: 0, heldAwaitingDeck: 0, chaptersFailed: 0,
  }
  const deckByPresentation = new Map<string, ApprovedDeckRead>()
  const zoneByPresentation = new Map<string, Awaited<ReturnType<typeof readSellerZone>>>()
  const windowByBrokerage = new Map<string, { startHour: number; endHour: number }>()
  const activePacketByPresentation = new Map<string, ActivePacket>()
  const rebuiltPresentations = new Set<string>()
  const duplicateByPresentation = new Map<string, DuplicateSeries>()

  // GATE 2: a section is delivered only after a human RELEASED its presentation
  // (listing_presentations.delivery_approved_at). An inner join + not-null filter
  // keeps held (un-reviewed) presentations out of the drip entirely.
  const { data: due, error: dueErr } = await supabase
    .from("presentation_sections")
    .select("id, presentation_id, brokerage_id, contact_id, title, section_key, section_order, channel, render_id, body, scheduled_for, listing_presentations!inner(delivery_approved_at, appointment_at, appointment_id)")
    .eq("status", "scheduled")
    .lte("scheduled_for", nowIso)
    .not("listing_presentations.delivery_approved_at", "is", null)
    .order("scheduled_for", { ascending: true })
    .limit(opts.limit ?? 25)
  if (dueErr) return { ...result, error: dueErr.message }

  const rows = (due ?? []) as unknown as DueSectionRow[]
  result.considered = rows.length

  // §1.2 — THE READER for delivered_at. Computed BEFORE this tick's own claims
  // so it describes the state the tick INHERITED, which is what a stall is.
  const stall = await readDripStall(supabase, now)
  result.lastDeliveredAt = stall.lastDeliveredAt
  result.stalledPresentations = stall.stalledPresentations

  const presCache = new Map<string, PresentationContext | null>()

  // What the arbiter reads: when each presentation's previous part went out (a refused read is said and the arbiter is asked
  // without it — never read as "nothing was sent"). One model budget per tick (the platform's per-run ceiling).
  const lastDeliveryByPresentation = new Map<string, string>()
  const presIds = [...new Set(rows.map((r) => r.presentation_id))]
  if (presIds.length) {
    const { data: prior, error: priorErr } = await supabase.from("presentation_sections").select("presentation_id, delivered_at").in("presentation_id", presIds).not("delivered_at", "is", null)
    if (priorErr) console.error(`[section-drip] previous deliveries unreadable (${priorErr.message}) — the arbiter decides without them`)
    for (const p of (prior ?? []) as Array<{ presentation_id: string; delivered_at: string | null }>) {
      if (p.delivered_at && (lastDeliveryByPresentation.get(p.presentation_id) ?? "") < p.delivered_at) lastDeliveryByPresentation.set(p.presentation_id, p.delivered_at)
    }
  }
  const arbiterBudget = { remaining: (await import("@/lib/ai-isa/followup-policy")).platformFollowupPolicy().arbiter.maxDecisionsPerRun }

  // WAVE 159 (round Y, Y1B — G159-N05/N06 NEGATIVE: "never more than one chapter message to the seller per day"): when each
  // SELLER last received a part (any presentation of theirs), read once per tick for the contacts due. A refused read holds every
  // part of this tick (fail closed) — a cap that cannot be checked is not a cap that passed.
  const lastDeliveryByContact = new Map<string, string>()
  let dailyCapUnreadable: string | null = null
  const dueContacts = [...new Set(rows.map((r) => r.contact_id).filter((c): c is string => !!c))]
  if (dueContacts.length) {
    const { data: cPrior, error: cErr } = await supabase.from("presentation_sections").select("contact_id, delivered_at").in("contact_id", dueContacts).not("delivered_at", "is", null).gte("delivered_at", new Date(now.getTime() - 48 * 3_600_000).toISOString())
    if (cErr) dailyCapUnreadable = cErr.message
    for (const p of (cPrior ?? []) as Array<{ contact_id: string | null; delivered_at: string | null }>) {
      if (p.contact_id && p.delivered_at && (lastDeliveryByContact.get(p.contact_id) ?? "") < p.delivered_at) lastDeliveryByContact.set(p.contact_id, p.delivered_at)
    }
  }

  // WAVE 157 (157M.3) — per-presentation facts the send side reads once per tick: the tenant's recorded release mode, whether the
  // seller may still be marketed to (opt-out / cancelled appointment), and which likeness renders a person reviewed at release.
  const { loadPresellPolicy } = await import("./presell-policy")
  const policyByBrokerage = new Map<string, Awaited<ReturnType<typeof loadPresellPolicy>>["policy"]>()
  const stopByPresentation = new Map<string, PresellStop>()
  const reviewedByPresentation = new Map<string, Map<string, string | null>>()
  const entitlementByBrokerage = new Map<string, { allowed: boolean; reason: string }>()

  for (const s of rows) {
    const channel = s.channel ?? "both"
    const wantsEmail = channel === "email" || channel === "both"
    const wantsPortal = channel === "portal" || channel === "both"
    const presJoin = (s as unknown as { listing_presentations?: PresJoin | PresJoin[] }).listing_presentations
    const pj = (Array.isArray(presJoin) ? presJoin[0] : presJoin) ?? null
    const appointmentAt = pj?.appointment_at ?? null

    // WAVE 158 (158E second follow-up, T10): a row carrying a trace of a send is NEVER sent again, whatever its status reads (a
    // status write that did not land, a re-plan that predates this rule). Counted as not releasable and said.
    if (sectionWasSent(s as unknown as { body?: Record<string, unknown> | null })) {
      console.error(`[section-drip] section ${s.id} reads 'scheduled' but its receipt says it was already sent — not sent again`)
      result.notReleasable++
      continue
    }

    // ── F6 / W157-50: AFTER AN OPT-OUT OR A CANCELLATION, ZERO NEW MARKETING TOUCHES ──────────────────────────────────────
    // Read fresh, tenant-pinned, BEFORE anything leaves: the Contact's marketing consent and the booking itself. A stop
    // withdraws EVERY outstanding section through the one withdraw function (157M.1), with the reason, once per presentation.
    // A read that is refused sends nothing (fail closed) and is counted.
    if (!stopByPresentation.has(s.presentation_id)) stopByPresentation.set(s.presentation_id, await readPresellStop(supabase, s, pj?.appointment_id ?? null))
    const stop = stopByPresentation.get(s.presentation_id)!
    if (stop.kind === "unreadable") { result.stopUnreadable++; continue }
    if (stop.kind === "stop") {
      if (!stop.withdrawn) {
        stop.withdrawn = true
        const w = await withdrawOutstandingSections(s.presentation_id, stop.reason, supabase, { now })
        if (!w.ok) console.error(`[section-drip] presentation ${s.presentation_id} — ${stop.reason}, but the withdraw failed: ${w.error}`)
        result.withdrawn += w.withdrawn
      }
      continue
    }

    // A PLAN STATE THIS DRIP DOES NOT KNOW IS NOT RELEASABLE (157J's held_sender_departed, and any later one): only an unplanned
    // row or plan.state 'scheduled' may go. Two lanes can never disagree into a send.
    const planState = sectionPlanState(s.body)
    if (planState !== null && planState !== "scheduled") { result.notReleasable++; continue }

    // THE SAME EXACT ACTIVE PACKET (wave 159, 159D). A part stamped at materialize is compared with the presentation's ACTIVE packet
    // (deck as stored now + the seller's answers now). A different deck kind never goes (a seller part on a buyer consultation); an
    // older version is rebuilt from the active one — never sent — and goes on a later tick from the new render. A refused read holds
    // the part (fail closed). A part with no stamp predates wave 159 and is judged by the checks it always had (said in the guard).
    // ONE SERIES PER APPOINTMENT (wave 159, 159D — "one reel per section and appointment"). Until the owner applies the unique key
    // (supabase/migrations/m1354, OWNER SQL PACKET), the sender enforces it: when ANOTHER released presentation of the same deck
    // kind for the same appointment has already delivered parts, this one's parts never go (counted as not releasable, said).
    if (pj?.appointment_id) {
      if (!duplicateByPresentation.has(s.presentation_id)) duplicateByPresentation.set(s.presentation_id, await readDuplicateSeries(supabase, s, pj.appointment_id))
      const dup = duplicateByPresentation.get(s.presentation_id)!
      if (dup.kind === "unreadable") { result.stopUnreadable++; continue }
      if (dup.kind === "duplicate") { console.error(`[section-drip] section ${s.id} held — ${dup.reason}`); result.notReleasable++; continue }
    }
    const stamp = (s.body as Record<string, any> | null)?.packet
    if (stamp && typeof stamp === "object" && typeof stamp.version === "string") {
      if (!activePacketByPresentation.has(s.presentation_id)) activePacketByPresentation.set(s.presentation_id, await readActivePacket(supabase, s.presentation_id, s.brokerage_id))
      const active = activePacketByPresentation.get(s.presentation_id)!
      if (!active.ok) { console.error(`[section-drip] section ${s.id} held — ${active.reason}`); result.stopUnreadable++; continue }
      if (stamp.deck !== active.deck) { console.error(`[section-drip] section ${s.id} belongs to a ${stamp.deck === "buyer_consultation" ? "buyer consultation" : "listing"} deck but its presentation is a ${active.deck === "buyer_consultation" ? "buyer consultation" : "listing presentation"} — never sent`); result.wrongDeck = (result.wrongDeck ?? 0) + 1; continue }
      if (stamp.version !== active.version) {
        if (!rebuiltPresentations.has(s.presentation_id)) {
          rebuiltPresentations.add(s.presentation_id)
          const rb = await rebuildStaleSections(s.presentation_id, supabase, { now })
          if (!rb.ok) console.error(`[section-drip] presentation ${s.presentation_id} — parts from an older version are held and could not be rebuilt: ${rb.error}`)
        }
        result.staleRebuilt = (result.staleRebuilt ?? 0) + 1
        continue
      }
    }

    if (!presCache.has(s.presentation_id)) presCache.set(s.presentation_id, await loadPresentationContext(s.presentation_id, supabase))
    const ctx0 = presCache.get(s.presentation_id) ?? null

    // ENTITLEMENT BEFORE THE CLAIM (157J): the ONE send gate dispatchEmail asks (mayUseAndAfford 'comms.send') is asked HERE, before
    // a part is claimed or a portal card posted, so a lapsed sponsorship never uses a part up. A refused part stays unclaimed and
    // says why on the row. A gate that cannot be asked refuses (fail closed).
    if (!entitlementByBrokerage.has(s.brokerage_id)) {
      let verdict: { allowed: boolean; reason: string }
      try {
        const { mayUseAndAfford } = await import("@/lib/billing/billing-access")
        const v = await mayUseAndAfford({ brokerageId: s.brokerage_id, capability: "comms.send", estCostUsd: 0 })
        verdict = { allowed: v.allowed, reason: v.reason }
      } catch (e) { verdict = { allowed: false, reason: `the send entitlement could not be checked (${(e as Error).message})` } }
      entitlementByBrokerage.set(s.brokerage_id, verdict)
    }
    const ent = entitlementByBrokerage.get(s.brokerage_id)!
    if (!ent.allowed) {
      result.entitlementRefused++
      if ((s.body as Record<string, any> | null)?.send_gate?.reason !== ent.reason) {
        const { error: gErr } = await supabase.from("presentation_sections").update({ body: { ...(s.body ?? {}), send_gate: { refused_at: now.toISOString(), reason: ent.reason } } }).eq("id", s.id).eq("status", "scheduled")
        if (gErr) console.error(`[section-drip] the entitlement refusal could not be recorded on section ${s.id}: ${gErr.message}`)
      }
      continue
    }

    // A PERSON'S REPLY OR AN AGENT'S TAKEOVER STOPS THE NEXT AUTOMATED PART (157J; owner rule 4). Read from what the product keeps:
    // the thread (messages — inbound since the previous part; a person's own outbound) and the human-ownership marker
    // (loadConversationOwnership). The part is HELD for the agent (pending, the reason on the row — not consumed), the agent is
    // told once, and resumePresellForAgent puts it back on the plan. An unreadable thread holds (fail closed).
    if (s.contact_id) {
      const held = await holdForHumanIfNeeded(supabase, s, ctx0, lastDeliveryByPresentation.get(s.presentation_id) ?? null, now)
      if (held === "unreadable") { result.stopUnreadable++; continue }
      if (held) { result.heldForAgent++; continue }
    }

    if (!policyByBrokerage.has(s.brokerage_id)) policyByBrokerage.set(s.brokerage_id, (await loadPresellPolicy(supabase, s.brokerage_id)).policy)
    const policy = policyByBrokerage.get(s.brokerage_id)!
    if (!reviewedByPresentation.has(s.presentation_id)) reviewedByPresentation.set(s.presentation_id, await readReviewedLikenessRenders(supabase, s))

    // QUIET HOURS (wave 159, 159D — resume item 3). The tenant's send window, in the seller's own zone. Closed → the part's row
    // moves to the moment it opens (counted, never sent at night, never dropped). A refused zone read holds (fail closed). No zone
    // on file → not checked, and the receipt says so rather than claiming a window it could not read.
    if (!zoneByPresentation.has(s.presentation_id)) zoneByPresentation.set(s.presentation_id, await readSellerZone(supabase, s, pj?.appointment_id ?? null))
    const zone = zoneByPresentation.get(s.presentation_id)!
    if (zone.kind === "unreadable") { console.error(`[section-drip] section ${s.id} held — ${zone.reason}`); result.stopUnreadable++; continue }
    let sendWindow: Record<string, unknown> = { checked: false, reason: "the seller's time zone is not on file (contact or booking) — the send window could not be read in it" }
    if (zone.kind === "zone") {
      if (!windowByBrokerage.has(s.brokerage_id)) windowByBrokerage.set(s.brokerage_id, (await (await import("@/lib/ai-isa/followup-policy")).loadFollowupPolicy(supabase as never, s.brokerage_id)).policy.guardrails.quietHours)
      const win = windowByBrokerage.get(s.brokerage_id)!
      const v = sendWindowVerdict(now, zone.zone, win)
      if (v.open === false) {
        const { data: moved, error: mvErr } = await supabase.from("presentation_sections").update({ scheduled_for: v.opensAt }).eq("id", s.id).eq("status", "scheduled").select("id")
        if (mvErr || !Array.isArray(moved) || moved.length !== 1) console.error(`[section-drip] section ${s.id} is outside the send window but its new time did not land (${mvErr?.message ?? "matched no row"}) — it stays due and waits for the window`)
        result.heldQuietHours = (result.heldQuietHours ?? 0) + 1
        continue
      }
      sendWindow = v.open === true
        ? { checked: true, zone: zone.zone, zone_source: zone.source, start_hour: win.startHour, end_hour: win.endHour, local_hour: Math.floor(v.localHour) }
        : { checked: false, reason: v.reason }
    }

    // ONE CHAPTER MESSAGE A DAY (wave 159, Y1B). A seller who already received a part today (their own day, in their zone; UTC
    // when none is on file) gets this one on their next day when the window opens — the row says the new time; nothing is crammed.
    if (s.contact_id) {
      if (dailyCapUnreadable) { console.error(`[section-drip] section ${s.id} held — the seller's deliveries today could not be read (${dailyCapUnreadable})`); result.stopUnreadable++; continue }
      const nextDay = nextSendDayIfAlreadySent(now, lastDeliveryByContact.get(s.contact_id) ?? null, zone.kind === "zone" ? zone.zone : "UTC", windowByBrokerage.get(s.brokerage_id) ?? null)
      if (nextDay) {
        const { data: moved, error: mvErr } = await supabase.from("presentation_sections").update({ scheduled_for: nextDay }).eq("id", s.id).eq("status", "scheduled").select("id")
        if (mvErr || !Array.isArray(moved) || moved.length !== 1) console.error(`[section-drip] section ${s.id} waits for the seller's next day (they already had a part today) but its new time did not land (${mvErr?.message ?? "matched no row"})`)
        result.heldDailyCap = (result.heldDailyCap ?? 0) + 1
        continue
      }
    }

    // ── WHAT RIDES THIS TOUCH (W157-46 / W157-53 / F7 / F8) ────────────────────────────────────────────────────────────────
    // Each candidate video (the chapter reel, the section's own card) is resolved by THE resolver (resolvePlayableVideo — sent
    // only on 'ready'), checked to be THIS agent's and THIS tenant's, and judged releasable under the recorded mode. A video
    // that cannot go is suppressed and the touch goes with an AUTHORIZED alternate, said on the row and to the agent.
    let reel: SectionReel = { state: "none", reason: "email channel not requested" }
    let video: TouchVideoRecord | null = null
    let playback: TouchPlayback | null = null
    if (wantsEmail) {
      const chosen = await chooseTouchVideo(supabase, s, ctx0, policy, reviewedByPresentation.get(s.presentation_id)!, { now, appointmentAt })
      if (chosen.decision.action === "hold") {
        if (chosen.decision.artifactState === "held_for_approval") result.heldForApproval++
        else result.waitingOnReel++
        continue
      }
      reel = chosen.reel
      video = { decision: chosen.decision, source: reel.state === "ready" ? reel.source : null }
      // THE CLIP FOLLOWS THE APPROVED DECK (wave 159, Y1B — G159-N03 clip half; integrator: "treat awaiting_approval as hold").
      // A chapter clip recorded from an approved deck version goes only while that exact version (and sha256) is still the
      // approved deck. A newer version awaiting a person, a refused read, or a different approved version → the chapter HOLDS
      // (unclaimed, counted) until the new version's clip is linked — never sent with the old clip.
      const clipLink = reel.state === "ready" && reel.source === "ai_video_project" ? readChapterVideoLink(s.body) : null
      // Wave 159 round Y review (C2): the linked clip must be THIS presentation's and must tell exactly the sections this chapter
      // covers (video_metadata.presentation_id / plan_covers). A clip that does not match never rides — the touch goes as text,
      // said on the receipt; a refused read of the clip's row refuses it too (fail closed).
      if (clipLink) {
        const { data: clipRow, error: clipErr } = await supabase.from("ai_video_projects").select("id, video_metadata").eq("id", clipLink.ai_video_project_id).eq("brokerage_id", s.brokerage_id).maybeSingle()
        const chapterNow = readChapterPlan(s.body as Record<string, unknown> | null)
        const why = clipErr ? `the clip could not be read (${clipErr.message})`
          : !clipRow ? "the clip is not in this workspace"
          : clipRefusalReason((clipRow as { video_metadata?: Record<string, unknown> | null }).video_metadata ?? null, s.presentation_id, chapterNow ? chapterNow.covers : null, Boolean(clipLink.deck_version))
        if (why) {
          console.warn(`[section-drip] section ${s.id} — its linked clip does not ride: ${why}`)
          reel = { state: "none", reason: `the linked clip was refused (${why})` }
          video = { decision: { ...chosen.decision, action: "send_alternate", alternate: "text_only", artifactState: "failed", holdUntil: null, reason: `the linked clip was refused (${why}) — it was not sent` }, source: null }
        }
      }
      if (clipLink?.deck_version && reel.state === "ready") {
        if (!deckByPresentation.has(s.presentation_id)) deckByPresentation.set(s.presentation_id, await readApprovedDeck(supabase, s.presentation_id, s.brokerage_id))
        const d = deckByPresentation.get(s.presentation_id)!
        if (!d.ok || d.deck.version !== clipLink.deck_version || (clipLink.deck_sha256 && d.deck.sha256 !== clipLink.deck_sha256)) {
          console.warn(`[section-drip] section ${s.id} held — its clip was recorded from deck version ${clipLink.deck_version}; ${d.ok ? `version ${d.deck.version} is the approved deck now` : d.refusal}`)
          result.heldAwaitingDeck = (result.heldAwaitingDeck ?? 0) + 1
          continue
        }
      }
      // A CLIP IS PLAYABLE ONLY WHEN ITS FILE SAYS SO (wave 159, Y1B — G159-N05 NEGATIVE "fake playback claims are refused"). A
      // status column's 'ready' is a created job, not a clip: the stored file is probed (lib/video/playable-video.ts
      // readVideoRendition — container, tracks, MEASURED duration, the thumbnail FILE, a sealed player page). A file that does not
      // answer as a video never rides: the touch goes as text, said on the receipt, and the agent is told.
      if (reel.state === "ready") {
        playback = await probeTouchVideo(supabase, s, reel, { now, fetchImpl: opts.probeFetch })
        if (!playback.verified) {
          reel = { state: "none", reason: playback.reason }
          video = { decision: { ...chosen.decision, action: "send_alternate", alternate: "text_only", artifactState: "failed", holdUntil: null, reason: `the video could not be verified playable (${playback.reason}) — it was not sent` }, source: null }
        }
      }
    }

    // THE ARBITER decides whether this part goes now or waits a bounded time (the plan's date is only its proposal).
    // A hold RESCHEDULES the row (still 'scheduled'), counted and read back — never a silent skip.
    const timing = await arbitrateSectionDelivery(supabase, s, { now, appointmentAt, lastDeliveredAt: lastDeliveryByPresentation.get(s.presentation_id) ?? null, sectionCount: null }, { decide: opts.decide, budget: arbiterBudget })
    if (!timing.deliver && timing.holdUntil) {
      const { data: held, error: holdErr } = await supabase.from("presentation_sections").update({ scheduled_for: timing.holdUntil }).eq("id", s.id).eq("status", "scheduled").select("id")
      if (holdErr || !Array.isArray(held) || held.length !== 1) console.error(`[section-drip] the arbiter held section ${s.id} but the reschedule did not land (${holdErr?.message ?? "matched no row"}) — it stays due and is asked again next tick`)
      else result.heldByArbiter++
      continue
    }

    // Claim the row (scheduled → delivered) so an overlapping tick can't double-send.
    const { data: claimed, error: claimErr } = await supabase
      .from("presentation_sections")
      .update({ status: "delivered", delivered_at: new Date().toISOString() })
      .eq("id", s.id)
      .eq("status", "scheduled")
      .select("id")
      .maybeSingle()
    if (claimErr) { console.error(`[section-drip] could not claim section ${s.id}: ${claimErr.message}`); continue }
    if (!claimed) continue
    result.delivered++
    // The next due part of the SAME presentation in this tick reads this delivery (the arbiter's fatigue fact and the floor).
    lastDeliveryByPresentation.set(s.presentation_id, new Date().toISOString())
    if (s.contact_id) lastDeliveryByContact.set(s.contact_id, now.toISOString())

    let portalLanded = false
    if (wantsPortal && s.contact_id) {
      try {
        const { writePortalUpdate } = await import("@/lib/kernel/event-fanout")
        const { KernelEvent } = await import("@/lib/kernel/events")
        await writePortalUpdate(
          {
            event:       KernelEvent.PRESENTATION_SECTION_DELIVERED,
            brokerageId: s.brokerage_id,
            entityType:  "listing_presentation",
            entityId:    s.presentation_id,
            metadata:    { section_title: s.title ?? "Your listing plan" },
          } as Parameters<typeof writePortalUpdate>[0],
          [s.contact_id],
        )
        result.portalPosted++
        portalLanded = true
      } catch (e) {
        console.error(`[section-drip] portal card failed for section ${s.id}: ${(e as Error).message}`)
      }
    }

    // Wave 159 round Y review (C7): the sections this chapter CARRIES land with their lead chapter whatever the channel. This
    // used to be `if (!wantsEmail) continue` BEFORE the carried-section handling, so on a portal-only plan the carried sections
    // stayed 'pending' forever. A portal-only chapter has no message to wait for: its card landing IS the delivery.
    const chapterPlan = readChapterPlan(s.body)
    if (!wantsEmail) {
      const portalCarried = await readCarriedSections(supabase, s, chapterPlan)
      if (portalCarried.length) {
        if (portalLanded) {
          for (const m of portalCarried) {
            const { data: up, error: mErr } = await supabase.from("presentation_sections")
              .update({ status: "delivered", delivered_at: now.toISOString(), body: { ...(m.body ?? {}), portal_delivery: { attempted_at: now.toISOString(), ok: true, carried_in: s.section_key, chapter_index: chapterPlan?.index ?? null } } })
              .eq("id", m.id).eq("status", "pending").select("id")
            if (mErr || !Array.isArray(up) || up.length !== 1) console.error(`[section-drip] section ${m.id} rode chapter ${chapterPlan?.index} on the portal but its receipt did not land (${mErr?.message ?? "matched no row"})`)
          }
        } else {
          result.chaptersFailed = (result.chaptersFailed ?? 0) + 1
          await carryForwardFailedChapter(supabase, s, portalCarried, ctx0, now)
        }
      }
      continue
    }

    // ── EMAIL ───────────────────────────────────────────────────────────────
    // WAVE 159 (Y1B): the sections this chapter CARRIES (planned inside it, still waiting) — read fresh, this presentation only.
    const carried: CarriedSection[] = await readCarriedSections(supabase, s, chapterPlan)
    let outcome: SectionEmailOutcome
    if (!s.contact_id) {
      outcome = { ok: false, error: "section has no contact_id — nobody to email" }
    } else {
      outcome = ctx0
        ? await sendSectionEmail(s, ctx0, reel, supabase, { playback, chapter: chapterPlan, carried, compressed: (s.body as Record<string, any> | null)?.plan?.programme === "condensed", now, probeFetch: opts.probeFetch })
        : { ok: false, error: "presentation context unresolvable — no send" }
    }

    if (outcome.ok) result.emailsSent++
    else {
      result.emailsFailed++
      console.error(`[section-drip] section ${s.id} (${s.section_key}) email NOT sent: ${outcome.error ?? "unknown"}`)
    }
    const wentWithAlternate = video?.decision.action === "send_alternate"
    if (outcome.ok && wentWithAlternate) result.alternates++

    // THE NEXT TRIGGER (wave 159, 159D — "every send has durable per-section receipt and next trigger"): read back what this
    // presentation still has waiting, so the receipt names the next part and when it is planned, or says this was the LAST part
    // before the appointment (a terminal outcome), or that the remaining parts are held. A refused read is said, never "none".
    const nextTrigger = await readNextTrigger(supabase, s, appointmentAt)

    // Record the outcome ON THE ROW. The row is already 'delivered' (see the
    // header) — without this, a failed touch would be indistinguishable from a
    // successful one forever. The `video` block says what rode the touch, and a
    // touch that did not send claims no video at all.
    const { error: stampErr } = await supabase
      .from("presentation_sections")
      .update({
        body: {
          ...(s.body ?? {}),
          email_delivery: {
            attempted_at: now.toISOString(),
            ok:           outcome.ok,
            to:           outcome.to ?? null,
            message_id:   outcome.messageId ?? null,
            error:        outcome.ok ? null : (outcome.error ?? "unknown"),
            // WAVE 159 (159D): the packet version this part was sent from, the page its button opened, the transcript, what comes next.
            packet_version: typeof (s.body as Record<string, any> | null)?.packet?.version === "string" ? (s.body as Record<string, any>).packet.version : null,
            portal_url:   outcome.ok ? (outcome.portalUrl ?? null) : null,
            transcript:   outcome.ok ? (outcome.transcript ?? { included: false, reason: "no video rode this touch" }) : null,
            next_trigger: nextTrigger,
            // WAVE 159 (159D, resume item 3): the send window this part went in, in the seller's zone (or why it was not read).
            send_window:  sendWindow,
            reel:         outcome.reel ?? (reel.state === "ready" ? reel.source : "none"),
            video: video ? {
              state:          !outcome.ok ? "not_sent" : video.decision.action === "send_reel" ? "reel_sent" : "alternate_sent",
              alternate:      outcome.ok ? video.decision.alternate : null,
              artifact_state: video.decision.artifactState,
              reason:         video.decision.reason,
              // WAVE 158 (158E): THE RECEIPT — the exact URL that rode the touch, and that the resolver verified it playable.
              // WAVE 159 (Y1B): "verified" now means the FILE was probed (readVideoRendition). The url stays the grant-free stored
              // reference; the sealed player link rode in the message only and is NEVER stored (no grant in a stored row).
              url:               outcome.ok && reel.state === "ready" ? reel.videoUrl : null,
              verified_playable: outcome.ok && reel.state === "ready" && playback?.verified === true,
            } : null,
            playback:     playback ? (playback.verified
              ? { verified: true, probed_at: playback.probedAt, duration_seconds: playback.durationSeconds, thumbnail_checked: !!playback.thumbnailUrl, player_link: playback.playerUrl ? (outcome.ok && outcome.videoLink === playback.playerUrl ? "sealed for this seller and sent in the message (never stored)" : "sealed, not sent") : "none — the stored link rode", privacy: playback.privacy }
              : { verified: false, probed_at: playback.probedAt, reason: playback.reason }) : null,
            // WAVE 159 (Y1B): the chapter this message was, the sections it carried, and the full-presentation offer (or why not).
            chapter:      chapterPlan ? { index: chapterPlan.index, of: chapterPlan.of, covers: [s.section_key, ...carried.map((c) => c.section_key)], planned_covers: chapterPlan.covers, local_day: chapterPlan.localDay } : null,
            full_presentation: outcome.ok ? (outcome.fullPresentation ?? null) : null,
          },
        },
        // NEVER REPORT AN UNDELIVERED CHAPTER AS DELIVERED (wave 159, Y1B): an email-only part (or one whose portal card did not
        // land) whose message did not go reads 'failed' — never resent (a failed send may have reached the provider), never
        // counted as delivered. A portal card that DID land keeps the row 'delivered' and the email's failure stays on the receipt.
        ...(!outcome.ok && !portalLanded ? { status: "failed" } : {}),
      })
      .eq("id", s.id)
    if (stampErr) console.error(`[section-drip] could not record email outcome on section ${s.id}: ${stampErr.message}`)
    if (!outcome.ok && !portalLanded) result.delivered = Math.max(0, result.delivered - 1)

    // THE SECTIONS THIS CHAPTER CARRIED (wave 159, Y1B). Sent → each is stamped delivered with the message that carried it.
    // Not sent → none is; they move into the NEXT chapter still planned (or, with none left, back off the plan with the reason,
    // and the agent is told). A carried section is never reported delivered on a message that did not go.
    if (carried.length) {
      if (outcome.ok) {
        for (const m of carried) {
          const { data: up, error: mErr } = await supabase.from("presentation_sections")
            .update({ status: "delivered", delivered_at: now.toISOString(), body: { ...(m.body ?? {}), email_delivery: { attempted_at: now.toISOString(), ok: true, carried_in: s.section_key, chapter_index: chapterPlan?.index ?? null, message_id: outcome.messageId ?? null, to: outcome.to ?? null } } })
            .eq("id", m.id).eq("status", "pending").select("id")
          if (mErr || !Array.isArray(up) || up.length !== 1) console.error(`[section-drip] section ${m.id} rode chapter ${chapterPlan?.index} but its receipt did not land (${mErr?.message ?? "matched no row"})`)
        }
      } else {
        result.chaptersFailed = (result.chaptersFailed ?? 0) + 1
        await carryForwardFailedChapter(supabase, s, carried, ctx0, now)
      }
    } else if (!outcome.ok && chapterPlan) {
      result.chaptersFailed = (result.chaptersFailed ?? 0) + 1
    }

    // TELL THE AGENT which alternate went and why (F7: the owner of the failed artifact is notified; the funnel keeps going).
    if (outcome.ok && wentWithAlternate && video && ctx0?.agentUserId) {
      const alt = video.decision.alternate === "branded_card" ? "with the branded section card" : "as a text email"
      const { error: nErr } = await supabase.from("notifications").insert({
        brokerage_id: s.brokerage_id, user_id: ctx0.agentUserId, contact_id: s.contact_id,
        type: PRESELL_ALTERNATE_NOTIFICATION_TYPE,
        title: `"${s.title ?? s.section_key}" went ${alt}`,
        body: `${video.decision.reason}. The seller's pre-listing programme continues; no video was claimed for this touch.`,
        entity_type: "listing_presentation", entity_id: s.presentation_id, priority: "medium", channel: "in_app",
      })
      if (nErr) console.error(`[section-drip] the agent was not told about the alternate on section ${s.id}: ${nErr.message}`)
    }
  }

  return result
}


// ── WAVE 159 (round Y, lane Y1B) — the chapter message's own reads (pure where they can be) ─────────────────────────────

/** The chapter a lead row carries on body.plan.chapter (planPresentationSections), or null for an un-chaptered row. */
export interface ChapterPlanNote { index: number; of: number; leadKey: string; covers: string[]; at: string | null; localDay: string | null; daysBefore: number | null; estimatedSeconds: number | null; timeZone: string | null }
/** PURE. */
function readChapterPlan(body: Record<string, unknown> | null | undefined): ChapterPlanNote | null {
  const plan = body && typeof body === "object" ? (body as Record<string, unknown>).plan : null
  const c = plan && typeof plan === "object" ? (plan as Record<string, unknown>).chapter : null
  if (!c || typeof c !== "object") return null
  const r = c as Record<string, unknown>
  const covers = Array.isArray(r.covers) ? (r.covers as unknown[]).map(String).filter(Boolean) : []
  const index = Number(r.index), of = Number(r.of)
  if (!Number.isInteger(index) || !Number.isInteger(of) || index < 1 || covers.length === 0) return null
  return {
    index, of, leadKey: String(r.lead_key ?? covers[0]), covers,
    at: typeof r.at === "string" ? r.at : null, localDay: typeof r.local_day === "string" ? r.local_day : null,
    daysBefore: Number.isFinite(Number(r.days_before)) && r.days_before !== null ? Number(r.days_before) : null,
    estimatedSeconds: Number.isFinite(Number(r.estimated_seconds)) && r.estimated_seconds !== null ? Number(r.estimated_seconds) : null,
    timeZone: typeof r.time_zone === "string" ? r.time_zone : null,
  }
}

/** A section that rides inside a chapter message (plan state CARRIED_IN_CHAPTER), as the sender reads it. */
interface CarriedSection { id: string; section_key: string; section_order: number; title: string | null; body: Record<string, unknown> | null; status: string; delivered_at: string | null }

/**
 * PURE (G159-N05/N06 — "never more than one chapter message per seller per day"). When the seller already received a part on
 * this local day (their zone; UTC when none is on file), the moment the send window opens on their NEXT day; else null.
 */
function nextSendDayIfAlreadySent(now: Date, lastIso: string | null, zone: string, window: { startHour: number; endHour: number } | null): string | null {
  if (!lastIso) return null
  const last = Date.parse(lastIso)
  if (!Number.isFinite(last)) return null
  const z = zoneParts(0, zone) ? zone : "UTC"
  const a = zoneParts(now.getTime(), z), b = zoneParts(last, z)
  if (!a || !b || a.y !== b.y || a.m !== b.m || a.d !== b.d) return null
  const win = window && window.endHour > window.startHour ? window : DEFAULT_SEND_WINDOW
  const next = new Date(Date.UTC(a.y, a.m - 1, a.d + 1))
  const at = zonedInstant(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), win.startHour, 0, z)
  return Number.isFinite(at) ? new Date(at).toISOString() : null
}

/** The sections a chapter CARRIES (planned inside it, still waiting), read fresh for this presentation only; a refused read is said
 *  and returns none (they stay owed). Shared by the e-mail path and the portal-only path (Wave 159 round Y review, C7). */
async function readCarriedSections(supabase: ReturnType<typeof createServiceClient>, s: DueSectionRow, chapterPlan: ChapterPlanNote | null): Promise<CarriedSection[]> {
  if (!chapterPlan || chapterPlan.covers.length <= 1) return []
  const { data: mem, error: memErr } = await supabase.from("presentation_sections").select("id, section_key, section_order, title, body, status, delivered_at").eq("presentation_id", s.presentation_id).eq("brokerage_id", s.brokerage_id).in("section_key", chapterPlan.covers.filter((k) => k !== s.section_key)).eq("status", "pending")
  if (memErr) console.error(`[section-drip] the sections chapter ${chapterPlan.index} carries could not be read (${memErr.message}) — it goes with its own part only, and the rest stay owed`)
  return ((mem ?? []) as CarriedSection[]).filter((m) => sectionPlanState(m.body) === CARRIED_IN_CHAPTER && !sectionWasSent(m)).sort((a, b) => a.section_order - b.section_order)
}

/**
 * A CHAPTER THAT DID NOT GO (Y1B). The sections it carried were never delivered, so none is reported delivered: they move into
 * the NEXT chapter still planned for this presentation (its covers grow, said on each row), or — with no later chapter before the
 * meeting — come off the plan with the reason. Either way the agent is told. A refused read or write is said, never silent.
 */
async function carryForwardFailedChapter(supabase: ReturnType<typeof createServiceClient>, s: DueSectionRow, carried: CarriedSection[], ctx: PresentationContext | null, now: Date): Promise<void> {
  const failed = readChapterPlan(s.body)
  const { data, error } = await supabase.from("presentation_sections").select("id, section_key, body, scheduled_for, status, delivered_at").eq("presentation_id", s.presentation_id).eq("brokerage_id", s.brokerage_id).eq("status", "scheduled").order("scheduled_for", { ascending: true })
  if (error) { console.error(`[section-drip] chapter ${failed?.index} of ${s.presentation_id} did not go and the next chapter could not be read (${error.message}) — its sections stay owed`); return }
  const next = ((data ?? []) as Array<{ id: string; section_key: string; body: Record<string, unknown> | null; delivered_at: string | null }>).find((r) => r.id !== s.id && !!readChapterPlan(r.body) && !sectionWasSent(r))
  const keys = carried.map((c) => c.section_key)
  let where = "they come off the plan — no later chapter remains before the meeting"
  if (next) {
    const np = readChapterPlan(next.body)!
    const covers = [...np.covers, ...keys.filter((k) => !np.covers.includes(k))]
    const nb = (next.body ?? {}) as Record<string, any>
    const { data: up, error: nErr } = await supabase.from("presentation_sections").update({ body: { ...nb, plan: { ...nb.plan, chapter: { ...nb.plan.chapter, covers } } } }).eq("id", next.id).eq("status", "scheduled").select("id")
    if (nErr || !Array.isArray(up) || up.length !== 1) { console.error(`[section-drip] the sections of failed chapter ${failed?.index} could not move into the next chapter (${nErr?.message ?? "matched no row"})`); return }
    where = `they now go inside chapter ${np.index} of ${np.of}`
    for (const m of carried) {
      const mb = (m.body ?? {}) as Record<string, any>
      const { error: mErr } = await supabase.from("presentation_sections").update({ body: { ...mb, plan: { ...mb.plan, state: CARRIED_IN_CHAPTER, chapter: { ...(mb.plan?.chapter ?? {}), index: np.index, of: np.of, lead_key: np.leadKey, covers, at: np.at }, reason: `moved into chapter ${np.index} of ${np.of} — the chapter that carried it could not be sent` } } }).eq("id", m.id).eq("status", "pending").select("id")
      if (mErr) console.error(`[section-drip] section ${m.id} could not be moved into chapter ${np.index} (${mErr.message})`)
    }
  } else {
    for (const m of carried) {
      const mb = (m.body ?? {}) as Record<string, any>
      const { error: mErr } = await supabase.from("presentation_sections").update({ body: { ...mb, plan: { state: "not_in_runway", programme: mb.plan?.programme ?? null, reason: "the chapter carrying it could not be sent and no later chapter remains before the meeting" } } }).eq("id", m.id).eq("status", "pending").select("id")
      if (mErr) console.error(`[section-drip] section ${m.id} could not be taken off the plan (${mErr.message})`)
    }
  }
  if (ctx?.agentUserId) {
    const { error: nErr } = await supabase.from("notifications").insert({
      brokerage_id: s.brokerage_id, user_id: ctx.agentUserId, contact_id: s.contact_id, type: PRESELL_PLAN_CHANGED_NOTIFICATION_TYPE,
      title: `Chapter ${failed?.index ?? ""} did not reach the seller`.replace(/\s+/g, " "),
      body: `The message for "${s.title ?? "this chapter"}" could not be sent, so ${carried.map((c) => `"${c.title ?? "an added part"}"`).join(", ")} ${carried.length === 1 ? "was" : "were"} not delivered either — ${where}. Nothing was reported as delivered.`,
      entity_type: "listing_presentation", entity_id: s.presentation_id, priority: "high", channel: "in_app",
    })
    if (nErr) console.error(`[section-drip] the agent was not told that chapter ${failed?.index} did not go: ${nErr.message}`)
  }
  void now
}

/** What the playback probe found for the video riding a touch (lib/video/playable-video.ts readVideoRendition). */
export type TouchPlayback =
  | { verified: true; durationSeconds: number; thumbnailUrl: string | null; playerUrl: string | null; privacy: string; probedAt: string; source: string }
  | { verified: false; reason: string; probedAt: string }

/**
 * A CLIP IS PLAYABLE ONLY WHEN ITS FILE SAYS SO (G159-N05 NEGATIVE). The video riding a touch is read through THE rendition
 * reader: the stored file is probed (container, tracks, MEASURED duration), the thumbnail FILE is checked, and the secure player
 * link is sealed for THIS recipient. A created job, a status column or a URL is not a clip. Never throws.
 */
async function probeTouchVideo(
  supabase: ReturnType<typeof createServiceClient>,
  s: DueSectionRow,
  reel: SectionReel,
  o: { now: Date; fetchImpl?: (url: string, init?: RequestInit) => Promise<Response> },
): Promise<TouchPlayback> {
  const probedAt = o.now.toISOString()
  if (reel.state !== "ready") return { verified: false, reason: "no finished video rides this touch", probedAt }
  try {
    const link = readChapterVideoLink(s.body)
    const ref = reel.source === "ai_video_project" ? (link ? { videoProjectId: link.ai_video_project_id } : null) : (s.render_id ? { renderId: s.render_id } : null)
    if (!ref) return { verified: false, reason: "the video riding this touch is not linked on the part", probedAt }
    const { readVideoRendition } = await import("@/lib/video/playable-video")
    const r = await readVideoRendition(ref, { client: supabase as never, fetchImpl: o.fetchImpl as never, now: o.now, recipientContactId: s.contact_id })
    if (!r.playable) return { verified: false, reason: r.reason, probedAt }
    if (!(r.durationSeconds > 0)) return { verified: false, reason: "the stored file does not say how long it is", probedAt }
    return { verified: true, durationSeconds: r.durationSeconds, thumbnailUrl: r.thumbnailUrl, playerUrl: r.playerUrl, privacy: r.privacy, probedAt, source: r.source }
  } catch (e) {
    return { verified: false, reason: `the video could not be checked (${(e as Error)?.message ?? String(e)})`, probedAt }
  }
}

// ── WAVE 157 (lane 157M.3) — the send side's reads, each tenant-pinned and fail-closed ───────────────────────────────────

/** The one vocabulary of a touch HELD FOR THE AGENT on presentation_sections.body.delivery_decision.state (§6). */
const SECTION_HELD_FOR_AGENT_STATES = ["held_seller_replied", "paused_agent_takeover"] as const
/** The notification an agent gets when a touch went with an authorized alternate instead of its video. */
export const PRESELL_ALTERNATE_NOTIFICATION_TYPE = "prelisting_presell_alternate"
/** The notification an agent gets when the seller replied / the agent took over and the next automated part is held for them. */
const PRESELL_HELD_FOR_AGENT_NOTIFICATION_TYPE = "prelisting_presell_held_for_agent"

/** True when the touch is held for the agent's decision — it is not sent and not re-planned until the agent resumes it. */
function isHeldForAgentSection(body: Record<string, unknown> | null | undefined): boolean {
  const d = body && typeof body === "object" ? (body as Record<string, unknown>).delivery_decision : null
  return !!d && typeof d === "object" && (SECTION_HELD_FOR_AGENT_STATES as readonly string[]).includes(String((d as Record<string, unknown>).state))
}

/**
 * 157J / owner rule 4 — has a PERSON entered the conversation since the previous automated part? (a) the seller replied (an inbound
 * message after the previous part), or (b) the agent took over (a person's own outbound in the live window, or the human-ownership
 * marker the inbound responder records) — both read by the arbiter's own reader, loadConversationOwnership. If so the due part is
 * HELD for the agent: pending, the reason on the row (not consumed), the agent told ONCE per reply / takeover.
 */
async function holdForHumanIfNeeded(supabase: ReturnType<typeof createServiceClient>, s: DueSectionRow, ctx: PresentationContext | null, lastDeliveredAt: string | null, now: Date): Promise<boolean | "unreadable"> {
  const { loadConversationOwnership } = await import("@/lib/ai-isa/followup-arbiter")
  const own = await loadConversationOwnership(supabase, { brokerageId: s.brokerage_id, contactId: s.contact_id, conversationId: null, now })
  if (!own.ok) { console.error(`[section-drip] conversation unreadable for section ${s.id} (${own.reason}) — held`); return "unreadable" }
  const o = own.ownership
  // The previous part: this tick's / the table's last delivery of the presentation (an inbound before it was answered by it).
  const since = lastDeliveredAt
  const replied = !!since && !!o.lastInboundAt && o.lastInboundAt > since
  const tookOver = (!!o.humanOwnedUntil && Date.parse(o.humanOwnedUntil) > now.getTime()) || (!!o.humanEngagedAt && (!since || o.humanEngagedAt > since))
  if (!replied && !tookOver) return false
  const state = tookOver ? "paused_agent_takeover" : "held_seller_replied"
  const reason = tookOver ? (o.ownedReason ?? "a person on the team is in the conversation — the automated parts pause until the agent resumes them") : "the seller wrote back since the previous part — the agent answers before any automated part goes"
  const { data: h, error: hErr } = await supabase.from("presentation_sections")
    .update({ status: "pending", body: { ...(s.body ?? {}), delivery_decision: { state, reason, at: now.toISOString(), reply_at: o.lastInboundAt ?? null } } })
    .eq("id", s.id).eq("status", "scheduled").select("id")
  if (hErr || !Array.isArray(h) || h.length !== 1) { console.error(`[section-drip] section ${s.id} could not be held for the agent (${hErr?.message ?? "matched no row"}) — not sent`); return true }
  if (ctx?.agentUserId) {
    // Once per reply / takeover: a notice already raised for this presentation since that moment is not repeated.
    const mark = (tookOver ? o.humanEngagedAt ?? o.humanOwnedUntil : o.lastInboundAt) ?? now.toISOString()
    const { data: prior, error: pErr } = await supabase.from("notifications").select("id").eq("brokerage_id", s.brokerage_id).eq("user_id", ctx.agentUserId).eq("type", PRESELL_HELD_FOR_AGENT_NOTIFICATION_TYPE).eq("entity_id", s.presentation_id).gte("created_at", mark).limit(1)
    if (!pErr && (prior ?? []).length === 0) {
      const { error: nErr } = await supabase.from("notifications").insert({
        brokerage_id: s.brokerage_id, user_id: ctx.agentUserId, contact_id: s.contact_id, type: PRESELL_HELD_FOR_AGENT_NOTIFICATION_TYPE,
        title: tookOver ? "Pre-listing touches paused — you're in the conversation" : "Your seller replied — the next pre-listing part is waiting for you",
        body: `${reason}. "${s.title ?? s.section_key}" was not sent. Resume the programme from the appointment desk when you're ready.`,
        entity_type: "listing_presentation", entity_id: s.presentation_id, priority: "high", channel: "in_app", created_at: now.toISOString(),
      })
      if (nErr) console.error(`[section-drip] the agent was not told about the held part on section ${s.id}: ${nErr.message}`)
    }
  }
  return true
}

/**
 * The AGENT resumes the parts held for them: the hold is cleared (who and when stays on the row) and THE re-planner places them
 * on the remaining runway — never all at once. The caller gated the session (the presentation's agent or a tenant admin) and
 * passes the session tenant. Counted.
 */
export async function resumePresellForAgent(
  client: ReturnType<typeof createServiceClient>,
  a: { brokerageId: string; presentationId: string; actorUserId: string; now: Date },
): Promise<{ ok: boolean; resumed: number; replan?: ReplanResult; error?: string }> {
  const { data: pres, error } = await client.from("listing_presentations").select("id, appointment_at").eq("id", a.presentationId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error) return { ok: false, resumed: 0, error: `presentation unreadable: ${error.message}` }
  if (!pres) return { ok: false, resumed: 0, error: "That presentation is not in your brokerage." }
  const { data: rows, error: rErr } = await client.from("presentation_sections").select("id, body, status").eq("presentation_id", a.presentationId).eq("status", "pending")
  if (rErr) return { ok: false, resumed: 0, error: rErr.message }
  let resumed = 0
  for (const r of (rows ?? []) as Array<{ id: string; body: Record<string, unknown> | null }>) {
    if (!isHeldForAgentSection(r.body)) continue
    const { delivery_decision: d, ...rest } = (r.body ?? {}) as Record<string, unknown>
    const { data: u, error: uErr } = await client.from("presentation_sections").update({ body: { ...rest, resumed: { by: a.actorUserId, at: a.now.toISOString(), held: d } } }).eq("id", r.id).eq("status", "pending").select("id")
    if (uErr) return { ok: false, resumed, error: uErr.message }
    if (Array.isArray(u) && u.length === 1) resumed++
  }
  if (!pres.appointment_at) return { ok: true, resumed }
  const replan = await replanOutstandingSections(a.presentationId, pres.appointment_at, client, { now: a.now })
  return { ok: replan.ok, resumed, replan, error: replan.error }
}

interface PresJoin { delivery_approved_at?: string | null; appointment_at?: string | null; appointment_id?: string | null }
type PresellStop = { kind: "go" } | { kind: "unreadable"; reason: string } | { kind: "stop"; reason: string; withdrawn: boolean }

/**
 * F6 / W157-50 — may this seller still receive MARKETING touches? No when the Contact opted out of email (or is deleted / on the
 * do-not-contact list) or the booking the programme exists for was cancelled. Both read fresh and tenant-pinned; a refused read
 * is `unreadable` (nothing is sent). Transactional servicing (an appointment confirmation, a reply to the seller) never comes
 * through this drip, so it is untouched by a stop here.
 */
async function readPresellStop(supabase: ReturnType<typeof createServiceClient>, s: DueSectionRow, appointmentId: string | null): Promise<PresellStop> {
  if (s.contact_id) {
    const { data: c, error } = await supabase.from("contacts").select("id, email_opt_out, email_unsubscribed, opted_out_at, deleted_at, dnc_status").eq("id", s.contact_id).eq("brokerage_id", s.brokerage_id).maybeSingle()
    if (error) return { kind: "unreadable", reason: `contact consent unreadable: ${error.message}` }
    const r = c as { email_opt_out?: boolean | null; email_unsubscribed?: boolean | null; opted_out_at?: string | null; deleted_at?: string | null; dnc_status?: boolean | null } | null
    if (!r) return { kind: "stop", reason: "contact_not_found_in_tenant", withdrawn: false }
    if (r.email_opt_out === true || r.email_unsubscribed === true || !!r.opted_out_at) return { kind: "stop", reason: "contact_opted_out", withdrawn: false }
    if (r.deleted_at) return { kind: "stop", reason: "contact_deleted", withdrawn: false }
    if (r.dnc_status === true) return { kind: "stop", reason: "contact_do_not_contact", withdrawn: false }
  }
  if (appointmentId) {
    const { data: b, error } = await supabase.from("calendar_events").select("id, status, metadata, entity_type, entity_id").eq("id", appointmentId).eq("brokerage_id", s.brokerage_id).maybeSingle()
    if (error) return { kind: "unreadable", reason: `appointment unreadable: ${error.message}` }
    const ev = b as { status?: string | null; metadata?: Record<string, unknown> | null; entity_type?: string | null; entity_id?: string | null } | null
    if (!ev || ev.status === "cancelled" || (ev.metadata ?? {}).cancelled === true) return { kind: "stop", reason: "appointment_cancelled", withdrawn: false }
    // WAVE 158 (158E, T12) — THE MEETING ALREADY DECIDED SOMETHING: a recorded outcome (signed, chose another agent, not selling,
    // needs more time …) means the meeting this pre-meeting series exists for has happened. Nothing more of it is sent.
    const outcome = presellMeetingOutcome(ev.metadata)
    if (outcome) return { kind: "stop", reason: outcome === "listing_agreement_signed" ? "listing_agreement_signed" : outcome === "chose_another_agent" || outcome === "not_selling" ? "seller_declined" : "meeting_already_held", withdrawn: false }
    // THE LISTING MOVED ON: signed, live, closed or cancelled. The listing is the booking's entity, else metadata.listing_id, else
    // the listing whose appointment_event_id is this booking. A refused read sends nothing (fail closed).
    let listingId = ev.entity_type === "listing" && ev.entity_id ? ev.entity_id : typeof ev.metadata?.listing_id === "string" ? (ev.metadata.listing_id as string) : null
    let status: string | null = null
    if (listingId) {
      const { data: l, error: lErr } = await supabase.from("listings").select("id, status").eq("id", listingId).eq("brokerage_id", s.brokerage_id).maybeSingle()
      if (lErr) return { kind: "unreadable", reason: `listing unreadable: ${lErr.message}` }
      status = (l as { status?: string | null } | null)?.status ?? null
    } else {
      const { data: ls, error: lErr } = await supabase.from("listings").select("id, status").eq("appointment_event_id", appointmentId).eq("brokerage_id", s.brokerage_id).limit(1)
      if (lErr) return { kind: "unreadable", reason: `listing unreadable: ${lErr.message}` }
      const l = ((ls ?? []) as Array<{ id: string; status?: string | null }>)[0]
      if (l) { listingId = l.id; status = l.status ?? null }
    }
    const listingStop = presellListingStop(status)
    if (listingStop) return { kind: "stop", reason: listingStop, withdrawn: false }
  }
  return { kind: "go" }
}

/** WAVE 158 (158E): the meeting decision recorded on the booking (calendar_events.metadata.meeting_outcome), or null.
 * @proofSeam scripts/wave158-e-guard.ts calls presellMeetingOutcome directly on fixture inputs; production caller in this file: readPresellStop. */
export function presellMeetingOutcome(metadata: Record<string, unknown> | null | undefined): string | null {
  const m = (metadata ?? {}).meeting_outcome
  if (typeof m === "string" && m.trim()) return m.trim()
  if (m && typeof m === "object" && typeof (m as Record<string, unknown>).decision === "string") return String((m as Record<string, unknown>).decision)
  return null
}

/** WAVE 158 (158E, T12): why a listing's status ends the pre-meeting series, or null while it is still pre-agreement (draft / no
 *  listing yet). listing_signed → signed; active, coming_soon, pending → already marketed; sold, cancelled, withdrawn, expired,
 *  off_market → closed or cancelled. An unknown status stops too (fail closed — a status this drip does not know is not "go").
 * @proofSeam scripts/wave158-e-guard.ts calls presellListingStop directly on fixture inputs; production caller in this file: readPresellStop. */
export function presellListingStop(status: string | null | undefined): string | null {
  if (status === null || status === undefined || status === "draft") return null
  if (status === "listing_signed") return "listing_agreement_signed"
  if (status === "active" || status === "coming_soon" || status === "pending") return "listing_already_live"
  if (status === "sold" || status === "cancelled" || status === "withdrawn" || status === "expired" || status === "off_market") return "listing_closed_or_cancelled"
  return `listing_status_unknown:${status}`
}

/** The Remotion renders a PERSON was shown when releasing the programme (action_input.video_renders) — a likeness card in it is released. */
async function readReviewedLikenessRenders(supabase: ReturnType<typeof createServiceClient>, s: DueSectionRow): Promise<Map<string, string | null>> {
  const { data, error } = await supabase.from("marketing_agent_actions").select("action_input, approved_by, result")
    .eq("brokerage_id", s.brokerage_id).eq("action_type", "approve_prelisting_delivery").contains("action_input", { presentation_id: s.presentation_id }).eq("status", "succeeded").limit(1)
  if (error) { console.error(`[section-drip] release review unreadable for ${s.presentation_id}: ${error.message} — no likeness render counts as reviewed`); return new Map() }
  const row = ((data ?? []) as Array<{ action_input: Record<string, unknown> | null; approved_by: string | null; result: Record<string, unknown> | null }>)[0]
  // Released by the recorded autonomous mode → nobody was SHOWN anything; only a person's release counts as a review.
  if (!row || !row.approved_by) return new Map()
  // WAVE 158 (158E): the review binds the EXACT revision the person was shown — render id AND the output URL it played then.
  const vids = Array.isArray(row.action_input?.video_renders) ? (row.action_input!.video_renders as Array<{ render_id?: string | null; output_url?: string | null }>) : []
  return new Map(vids.filter((v) => typeof v.render_id === "string").map((v) => [v.render_id as string, typeof v.output_url === "string" ? v.output_url : null] as const))
}

/** WAVE 158 (158E): the agent's voice consent read AT SEND — presell-policy's readLikenessConsentAtSend asks the ONE gate. */
async function consentAtSendFor(supabase: ReturnType<typeof createServiceClient>, voiceId: string | null): ReturnType<typeof import("./presell-policy").readLikenessConsentAtSend> {
  const { readLikenessConsentAtSend } = await import("./presell-policy")
  return readLikenessConsentAtSend(supabase, voiceId)
}

interface TouchVideoRecord { decision: import("./presell-policy").TouchVideoDecision; source: string | null }

interface CandidateEval {
  kind: "chapter" | "card"
  state: "ready" | "in_progress" | "none"
  releasable: boolean
  reason: string
  artifactState: import("./presell-policy").TouchArtifactState
  reel: SectionReel
  likenessRef: string | null
}

/**
 * THE TOUCH'S VIDEO, decided (W157-46 / W157-53 / F7 / F8). Every candidate goes through THE resolver (resolvePlayableVideo) — a
 * script, a queued or a failed render is never 'ready' — and is checked to be this presentation's tenant and agent (a wrong-agent
 * or wrong-tenant reel is suppressed, never sent). A likeness the recorded mode has not released raises its assigned approval and
 * is suppressed; the touch then goes with the authorized alternate (presell-policy decideTouchVideo). Ready wins over pending.
 */
async function chooseTouchVideo(
  supabase: ReturnType<typeof createServiceClient>,
  s: DueSectionRow,
  ctx: PresentationContext | null,
  policy: import("./presell-policy").PresellPolicy,
  reviewedRenders: Map<string, string | null>,
  t: { now: Date; appointmentAt: string | null },
): Promise<{ reel: SectionReel; decision: import("./presell-policy").TouchVideoDecision }> {
  const P = await import("./presell-policy")
  const { resolvePlayableVideo } = await import("@/lib/video/playable-video")
  const { parseDocumentRef } = await import("@/lib/storage/signed-doc-url")
  const isPrivateRef = (v: string) => parseDocumentRef(v) !== null
  const evals: CandidateEval[] = []
  const chapterId = readChapterVideoLink(s.body)?.ai_video_project_id ?? null

  if (chapterId) {
    const { data: v, error } = await supabase.from("ai_video_projects").select("id, brokerage_id, agent_id, approval_status, approved_at, completed_at, video_provider, provider_avatar_id, provider_voice_id").eq("id", chapterId).maybeSingle()
    const row = v as { brokerage_id?: string | null; agent_id?: string | null; approval_status?: string | null; approved_at?: string | null; completed_at?: string | null; video_provider?: string | null; provider_avatar_id?: string | null; provider_voice_id?: string | null } | null
    if (error || !row) evals.push({ kind: "chapter", state: "none", releasable: false, reason: `the chapter video is unreadable (${error?.message ?? "no row"})`, artifactState: "failed", reel: { state: "none", reason: "unreadable" }, likenessRef: null })
    else if (row.brokerage_id !== s.brokerage_id || (ctx?.agentId && row.agent_id && row.agent_id !== ctx.agentId)) {
      evals.push({ kind: "chapter", state: "none", releasable: false, reason: "the chapter video belongs to another agent or tenant — it is never sent", artifactState: "wrong_attribution", reel: { state: "none", reason: "wrong attribution" }, likenessRef: null })
    } else {
      const reel = reachableForTouch(await resolvePlayableVideo({ videoProjectId: chapterId }, supabase), isPrivateRef)
      const likeness = P.artifactCarriesLikeness({ source: "ai_video_project", videoProvider: row.video_provider, providerAvatarId: row.provider_avatar_id, providerVoiceId: row.provider_voice_id })
      // WAVE 158 (158E): the approval binds the revision it saw — a render that completed AFTER the approval is a new revision.
      const revisionCurrent = !(row.approved_at && row.completed_at && Date.parse(row.completed_at) > Date.parse(row.approved_at))
      // THE TWIN GRANT FIRST (DG-02, presell-policy readTwinGrantAtSend): no approval and no tenant mode can carry a likeness its
      // owner has not granted for this reach.
      // Refused → suppressed, no approval raised (a person cannot release past the owner's grant), the touch goes with its alternate.
      const grant = likeness && reel.state === "ready" ? await P.readTwinGrantAtSend(supabase, { tenantId: s.brokerage_id, speakerUserId: ctx?.agentUserId ?? null, voiceId: row.provider_voice_id ?? null, likenessId: row.provider_avatar_id ?? null, now: t.now }) : null
      if (grant && !grant.ok) {
        evals.push({ kind: "chapter", state: reel.state, releasable: false, reason: grant.reason, artifactState: "not_configured", reel, likenessRef: null })
      } else {
        const consentAtSend = likeness && policy.likeness === "autonomous_with_consent" ? await consentAtSendFor(supabase, row.provider_voice_id ?? null) : null
        const verdict = P.decideArtifactRelease({ likeness, approvalStatus: row.approval_status, revisionCurrent, consentAtSend, reviewPending: reel.state === "ready" && reel.reviewPending === true, policy })
        evals.push({
          kind: "chapter", state: reel.state, releasable: reel.state === "ready" && verdict.approved,
          reason: reel.state === "none" ? `the chapter video is not playable (${reel.reason})` : verdict.approved ? verdict.reason : verdict.reason,
          artifactState: reel.state === "none" ? "failed" : row.approval_status === "rejected" ? "rejected" : !verdict.approved ? "held_for_approval" : "ready",
          reel, likenessRef: likeness && !verdict.approved && row.approval_status !== "rejected" ? chapterId : null,
        })
      }
    }
  }
  if (s.render_id) {
    const { data: r, error } = await supabase.from("remotion_composition_renders").select("id, brokerage_id, agent_user_id, used_did_avatar, used_voiceover, input_props").eq("id", s.render_id).maybeSingle()
    const row = r as { brokerage_id?: string | null; agent_user_id?: string | null; used_did_avatar?: boolean | null; used_voiceover?: boolean | null; input_props?: Record<string, unknown> | null } | null
    if (error || !row) evals.push({ kind: "card", state: "none", releasable: false, reason: `the section card is unreadable (${error?.message ?? "no row"})`, artifactState: "failed", reel: { state: "none", reason: "unreadable" }, likenessRef: null })
    else if (row.brokerage_id !== s.brokerage_id || (ctx?.agentUserId && row.agent_user_id && row.agent_user_id !== ctx.agentUserId)) {
      evals.push({ kind: "card", state: "none", releasable: false, reason: "the section card belongs to another agent or tenant — it is never sent", artifactState: "wrong_attribution", reel: { state: "none", reason: "wrong attribution" }, likenessRef: null })
    } else {
      const reel = reachableForTouch(await resolvePlayableVideo({ renderId: s.render_id }, supabase), isPrivateRef)
      const likeness = P.artifactCarriesLikeness({ source: "remotion_render", usedDidAvatar: row.used_did_avatar, usedVoiceover: row.used_voiceover, voiceoverUrl: typeof row.input_props?.voiceoverUrl === "string" ? (row.input_props.voiceoverUrl as string) : null })
      // WAVE 158 (158E): reviewed means THIS revision — the output URL the person was shown is the one that would be sent.
      const reviewedUrl = reviewedRenders.get(s.render_id)
      const revisionCurrent = typeof reviewedUrl === "string" && reel.state === "ready" ? reviewedUrl === reel.videoUrl : undefined
      const voiceId = typeof row.input_props?.narrationVoiceId === "string" ? (row.input_props.narrationVoiceId as string) : null
      // THE TWIN GRANT (DG-02) — the card names its narration voice; it records no face id (section cards render no avatar).
      const grant = likeness && reel.state === "ready" ? await P.readTwinGrantAtSend(supabase, { tenantId: s.brokerage_id, speakerUserId: ctx?.agentUserId ?? null, voiceId, likenessId: null, now: t.now }) : null
      if (grant && !grant.ok) {
        evals.push({ kind: "card", state: reel.state, releasable: false, reason: grant.reason, artifactState: "not_configured", reel, likenessRef: null })
      } else {
        const consentAtSend = likeness && policy.likeness === "autonomous_with_consent" ? await consentAtSendFor(supabase, voiceId) : null
        const verdict = P.decideArtifactRelease({ likeness, reviewedInRelease: reviewedRenders.has(s.render_id), revisionCurrent, consentAtSend, reviewPending: reel.state === "ready" && reel.reviewPending === true, policy })
        evals.push({ kind: "card", state: reel.state, releasable: reel.state === "ready" && verdict.approved, reason: reel.state === "none" ? `the section card is not playable (${reel.reason})` : verdict.reason, artifactState: reel.state === "none" ? "failed" : !verdict.approved ? "held_for_approval" : "ready", reel, likenessRef: null })
      }
    }
  }

  const chapter = evals.find((e) => e.kind === "chapter") ?? null
  const card = evals.find((e) => e.kind === "card") ?? null
  const cardSendable = !!card && card.releasable
  let primary: CandidateEval | null = null
  if (chapter && chapter.releasable) primary = chapter
  else if (chapter) primary = chapter
  else primary = card
  // The chapter reel is the touch's video; the section's own card is its authorized alternate (and the video when no chapter exists).
  const decision = !primary
    ? P.decideTouchVideo({ primary: { state: "none", releasable: false, reason: "no video was produced for this touch (no avatar or voice configured, or no render queued)", artifactState: "not_configured" }, brandedCardReady: false, policy, now: t.now, dueAt: s.scheduled_for, appointmentAt: t.appointmentAt, waitHours: REEL_WAIT_HOURS })
    : P.decideTouchVideo({ primary: { state: primary.state, releasable: primary.releasable, reason: primary.reason, artifactState: primary.artifactState }, brandedCardReady: primary.kind === "chapter" && cardSendable, policy, now: t.now, dueAt: s.scheduled_for, appointmentAt: t.appointmentAt, waitHours: REEL_WAIT_HOURS })

  // A likeness the recorded mode has not released: a person is TOLD (assigned task, racing this touch), or — once the touch has
  // gone with its alternate — the approval closes on the record (one reel per touch; the video is never sent late).
  if (chapter?.likenessRef && ctx) {
    const A = await import("./presell-approvals")
    if (decision.action === "hold") {
      await A.ensurePresellApprovalTask(supabase, {
        brokerageId: s.brokerage_id, presentationId: s.presentation_id, contactId: s.contact_id, agentId: ctx.agentId, agentUserId: ctx.agentUserId,
        kind: "likeness_release", ref: chapter.likenessRef, deadlineIso: decision.holdUntil, proposedAt: s.scheduled_for, now: t.now,
        title: `Approve the "${s.title ?? s.section_key}" video for ${ctx.propertyAddress}`,
        detail: "This pre-listing video uses your cloned face or voice, and your brokerage's mode needs a person to release it. The touch is waiting for it; if it is not approved in time the touch goes with a branded card or as text.",
      })
    } else {
      await A.closePresellApprovalTask(supabase, { brokerageId: s.brokerage_id, kind: "likeness_release", ref: chapter.likenessRef, outcome: "cancelled", note: "the touch went with its alternate", now: t.now })
    }
  }

  const reel: SectionReel = decision.action === "send_reel" && primary ? primary.reel
    : decision.action === "send_alternate" && decision.alternate === "branded_card" && card ? card.reel
    : { state: "none", reason: decision.reason }
  return { reel, decision }
}

/** The real signals the arbiter may skip a touch on: the seller WROTE BACK since the previous part (a person answers that, not the
 *  next automated part), and how many parts the seller opened in the portal. Refused reads are said and read as "unknown". */
async function readSectionSignals(supabase: ReturnType<typeof createServiceClient>, s: DueSectionRow, lastDeliveredAt: string | null): Promise<{ sellerRepliedSinceLastPart: boolean | null; portalViews: number | null }> {
  let replied: boolean | null = false
  if (s.contact_id && lastDeliveredAt) {
    const { data, error } = await supabase.from("messages").select("id").eq("brokerage_id", s.brokerage_id).eq("contact_id", s.contact_id).eq("direction", "inbound").gte("created_at", lastDeliveredAt).limit(1)
    if (error) { console.error(`[section-drip] reply signal unreadable for section ${s.id}: ${error.message}`); replied = null }
    else replied = (data ?? []).length > 0
  }
  const { data: v, error: vErr } = await supabase.from("presentation_sections").select("id").eq("presentation_id", s.presentation_id).not("viewed_at", "is", null)
  return { sellerRepliedSinceLastPart: replied, portalViews: vErr ? null : (v ?? []).length }
}

/**
 * ORPHAN DOCTRINE §1.2 — the reader `presentation_sections.delivered_at` never
 * had. Answers two questions the drip could not previously answer about itself:
 *
 *   · when did this rail last deliver ANYTHING (its pulse), and
 *   · how many presentations have a section that came due more than a day ago
 *     while their last delivery is older than STALL_DAYS — a timetable that
 *     started and then stopped, which is the failure a seller notices and the
 *     cron log could not show.
 *
 * §3: both reads destructure `{ data, error }`. A refused read reports zero
 * stalls AND a null pulse, and the null pulse is what marks the answer unknown
 * rather than clean.
 */
const STALL_DAYS = 3

async function readDripStall(
  supabase: ReturnType<typeof createServiceClient>,
  now: Date,
): Promise<{ lastDeliveredAt: string | null; stalledPresentations: number }> {
  const staleBefore = new Date(now.getTime() - STALL_DAYS * 86_400_000).toISOString()
  const overdueBefore = new Date(now.getTime() - 86_400_000).toISOString()

  const [deliveredRes, overdueRes] = await Promise.all([
    supabase
      .from("presentation_sections")
      .select("presentation_id, delivered_at")
      .not("delivered_at", "is", null)
      .order("delivered_at", { ascending: false })
      .limit(2000),
    supabase
      .from("presentation_sections")
      .select("presentation_id")
      .eq("status", "scheduled")
      .lte("scheduled_for", overdueBefore)
      .limit(2000),
  ])
  if (deliveredRes.error) {
    console.error(`[section-drip] delivered_at sweep unreadable: ${deliveredRes.error.message}`)
    return { lastDeliveredAt: null, stalledPresentations: 0 }
  }
  if (overdueRes.error) {
    console.error(`[section-drip] overdue sweep unreadable: ${overdueRes.error.message}`)
    return { lastDeliveredAt: null, stalledPresentations: 0 }
  }

  const deliveredRows = (deliveredRes.data ?? []) as Array<{ presentation_id: string; delivered_at: string }>
  // Rows arrive newest-first, so the FIRST stamp seen per presentation is its latest.
  const latestByPresentation = new Map<string, string>()
  for (const r of deliveredRows) {
    if (!latestByPresentation.has(r.presentation_id)) latestByPresentation.set(r.presentation_id, r.delivered_at)
  }
  const lastDeliveredAt = deliveredRows[0]?.delivered_at ?? null

  const overduePresentations = new Set(
    ((overdueRes.data ?? []) as Array<{ presentation_id: string }>).map((r) => r.presentation_id),
  )
  let stalledPresentations = 0
  for (const pid of overduePresentations) {
    const last = latestByPresentation.get(pid)
    // A drip that has delivered NOTHING is not stalled — it has not started;
    // gate 2 holds it, and calling that a stall would cry wolf every tick.
    if (last && last < staleBefore) stalledPresentations++
  }
  return { lastDeliveredAt, stalledPresentations }
}

// ── WAVE 159 (lane 159D): the receipt's transcript and next trigger ───────────────────────────────────────────────────────────

/** What the receipt says about the words of the video that rode a touch. */
export interface TranscriptReceipt { included: boolean; reason: string | null; captions: boolean | null; source: "chapter_script" | "narration_script" | "caption_script" | null }

/**
 * The words of the video riding this touch, read tenant-pinned from where its producer stored them: a chapter reel's script
 * (ai_video_projects.script_content, with its captions flag) or a section render's narration (remotion_composition_renders
 * input_props.narrationScript, else the caption script it burns in). Null text = none could be read, with the reason.
 */
async function readTouchTranscript(supabase: ReturnType<typeof createServiceClient>, s: DueSectionRow, reel: SectionReel): Promise<{ text: string | null; screen?: string[]; receipt: TranscriptReceipt }> {
  const miss = (reason: string): { text: null; receipt: TranscriptReceipt } => ({ text: null, receipt: { included: false, reason, captions: null, source: null } })
  if (reel.state !== "ready") return miss("no video rode this touch")
  if (reel.source === "ai_video_project") {
    const link = readChapterVideoLink(s.body)
    if (!link) return miss("the chapter reel's record is not linked on the part")
    const { data, error } = await supabase.from("ai_video_projects").select("script_content, captions_enabled").eq("id", link.ai_video_project_id).eq("brokerage_id", s.brokerage_id).maybeSingle()
    if (error) return miss(`the chapter script could not be read (${error.message})`)
    const text = typeof (data as { script_content?: unknown } | null)?.script_content === "string" ? String((data as { script_content: string }).script_content) : null
    if (!text?.trim()) return miss("the chapter reel has no stored script")
    return { text, receipt: { included: true, reason: null, captions: (data as { captions_enabled?: boolean | null }).captions_enabled ?? null, source: "chapter_script" } }
  }
  if (!s.render_id) return miss("the part's render is not linked")
  const { data, error } = await supabase.from("remotion_composition_renders").select("input_props").eq("id", s.render_id).eq("brokerage_id", s.brokerage_id).maybeSingle()
  if (error) return miss(`the narration could not be read (${error.message})`)
  const props = ((data as { input_props?: Record<string, unknown> | null } | null)?.input_props ?? {}) as Record<string, unknown>
  const narration = typeof props.narrationScript === "string" && props.narrationScript.trim() ? props.narrationScript : null
  const caption = typeof props.captionScript === "string" && props.captionScript.trim() ? props.captionScript : null
  if (!narration && !caption) return miss("the render has no narration or caption script")
  // WAVE 159 (ZD2, P5): the burned-in subtitles are screened too — the caption script AND the timed cue texts the frame shows.
  const cueText = Array.isArray(props.captionsCues) ? (props.captionsCues as Array<{ text?: unknown }>).map((c) => (typeof c?.text === "string" ? c.text : "")).join(" \n ") : ""
  return { text: (narration ?? caption)!, screen: [caption ?? "", cueText, Array.isArray(props.bullets) ? (props.bullets as unknown[]).filter((b) => typeof b === "string").join(" \n ") : ""].filter(Boolean), receipt: { included: true, reason: null, captions: Array.isArray(props.captionsCues) ? (props.captionsCues as unknown[]).length > 0 : caption !== null, source: narration ? "narration_script" : "caption_script" } }
}

/** What the receipt names as the presentation's next step after this part. */
type NextTrigger =
  | { kind: "next_part"; section_key: string; title: string | null; scheduled_for: string | null }
  | { kind: "terminal"; outcome: "last_part_before_appointment" | "last_part_no_appointment"; appointment_at: string | null }
  | { kind: "held_parts"; held: number; reason: string }
  | { kind: "unknown"; reason: string }

async function readNextTrigger(supabase: ReturnType<typeof createServiceClient>, s: DueSectionRow, appointmentAt: string | null): Promise<NextTrigger> {
  const { data, error } = await supabase.from("presentation_sections").select("id, section_key, title, status, scheduled_for, section_order").eq("presentation_id", s.presentation_id).eq("brokerage_id", s.brokerage_id).in("status", ["scheduled", "pending"]).order("scheduled_for", { ascending: true })
  if (error) return { kind: "unknown", reason: `the waiting parts could not be read (${error.message})` }
  const waiting = ((data ?? []) as Array<{ id: string; section_key: string; title: string | null; status: string; scheduled_for: string | null }>).filter((r) => r.id !== s.id)
  const next = waiting.find((r) => r.status === "scheduled")
  if (next) return { kind: "next_part", section_key: next.section_key, title: next.title, scheduled_for: next.scheduled_for }
  if (waiting.length) return { kind: "held_parts", held: waiting.length, reason: "the remaining parts are kept on the plan but not scheduled (no runway, a stale version or a person holding them)" }
  return { kind: "terminal", outcome: appointmentAt ? "last_part_before_appointment" : "last_part_no_appointment", appointment_at: appointmentAt }
}

/** Resolve everything a section email needs from its presentation, once per presentation. */
async function loadPresentationContext(
  presentationId: string,
  supabase: ReturnType<typeof createServiceClient>,
): Promise<PresentationContext | null> {
  const { data: pres, error } = await supabase
    .from("listing_presentations")
    .select("id, brokerage_id, agent_id, agent_user_id, property_address, presentation_type, cma_low_value, cma_mid_value, cma_high_value, net_sheet")
    .eq("id", presentationId)
    .maybeSingle()
  if (error) { console.error(`[section-drip] presentation ${presentationId} unreadable: ${error.message}`); return null }
  if (!pres?.brokerage_id) return null

  // agent_user_id is the USERS class (listing_presentations FKs users.id) —
  // resolve the sender from it, never substitute an agents.id or contacts.id.
  let agentName = "Your Agent"
  let fromEmail: string | null = null
  if (pres.agent_user_id) {
    const { data: u, error: uErr } = await supabase
      .from("users").select("first_name, last_name, email").eq("id", pres.agent_user_id).maybeSingle()
    if (uErr) console.error(`[section-drip] agent user ${pres.agent_user_id} unreadable: ${uErr.message}`)
    const uu = u as { first_name?: string | null; last_name?: string | null; email?: string | null } | null
    const full = [uu?.first_name, uu?.last_name].filter(Boolean).join(" ").trim()
    if (full) agentName = full
    fromEmail = uu?.email ?? null
  }

  const { data: brk, error: brkErr } = await supabase
    .from("brokerages").select("name").eq("id", pres.brokerage_id).maybeSingle()
  if (brkErr) console.error(`[section-drip] brokerage ${pres.brokerage_id} unreadable: ${brkErr.message}`)

  const { count, error: cntErr } = await supabase
    .from("presentation_sections")
    .select("id", { count: "exact", head: true })
    .eq("presentation_id", presentationId)
  if (cntErr) console.error(`[section-drip] section count unreadable for ${presentationId}: ${cntErr.message}`)

  return {
    propertyAddress: pres.property_address ?? "your home",
    agentName,
    fromEmail,
    brokerageName:   (brk as { name?: string | null } | null)?.name ?? "Your Brokerage",
    sectionCount:    count ?? 0,
    presentationType: (pres as { presentation_type?: string | null }).presentation_type ?? null,
    agentId:         (pres as { agent_id?: string | null }).agent_id ?? null,
    agentUserId:     pres.agent_user_id ?? null,
    privateFigures:  sellerPrivateFiguresOf(pres as Parameters<typeof sellerPrivateFiguresOf>[0]),
  }
}

/** Compose + send ONE section's email through the canonical dispatch gate. */
type SectionEmailOutcome = {
  ok: boolean; to?: string | null; messageId?: string | null; error?: string; reel?: string; transcript?: TranscriptReceipt; portalUrl?: string | null
  /** WAVE 159 (Y1B): the link the video rode as (the sealed player page when the probe minted one), and the full-presentation offer. */
  videoLink?: string | null
  fullPresentation?: Record<string, unknown> | null
}

/**
 * WAVE 159 (Y1B, short notice — addendum §1D "an on-demand link to the complete presentation"). The whole presentation as ONE
 * video (lane 159V's FullListingPresentation render for this presentation), offered only when its stored file is PROBED playable
 * for this recipient; otherwise the receipt says why it was not offered. Never throws.
 */
async function readFullPresentationOffer(supabase: ReturnType<typeof createServiceClient>, s: DueSectionRow, o: { now: Date; fetchImpl?: (url: string, init?: RequestInit) => Promise<Response> }): Promise<{ offered: true; url: string; duration_seconds: number } | { offered: false; reason: string }> {
  try {
    const { data, error } = await supabase.from("remotion_composition_renders").select("id, render_status").eq("brokerage_id", s.brokerage_id).eq("composition_id", "FullListingPresentation").eq("entity_type", "listing_presentation").eq("entity_id", s.presentation_id).eq("render_status", "succeeded").limit(1)
    if (error) return { offered: false, reason: `the full presentation could not be read (${error.message})` }
    const row = ((data ?? []) as Array<{ id: string }>)[0]
    if (!row) return { offered: false, reason: "the full presentation has not been rendered yet — the plan page carries every part" }
    const { readVideoRendition } = await import("@/lib/video/playable-video")
    const r = await readVideoRendition({ renderId: row.id }, { client: supabase as never, fetchImpl: o.fetchImpl as never, now: o.now, recipientContactId: s.contact_id })
    if (!r.playable) return { offered: false, reason: `the full presentation is not playable (${r.reason})` }
    if (!r.playerUrl) return { offered: false, reason: "no secure player link could be made for the full presentation" }
    return { offered: true, url: r.playerUrl, duration_seconds: r.durationSeconds }
  } catch (e) {
    return { offered: false, reason: `the full presentation could not be checked (${(e as Error)?.message ?? String(e)})` }
  }
}

async function sendSectionEmail(
  s: DueSectionRow,
  ctx: PresentationContext,
  reel: SectionReel,
  supabase: ReturnType<typeof createServiceClient>,
  extra: { playback?: TouchPlayback | null; chapter?: ChapterPlanNote | null; carried?: CarriedSection[]; compressed?: boolean; now?: Date; probeFetch?: (url: string, init?: RequestInit) => Promise<Response> } = {},
): Promise<SectionEmailOutcome> {
  if (!s.contact_id) return { ok: false, error: "section has no contact_id" }
  const carried = extra.carried ?? []

  const { data: contact, error: cErr } = await supabase
    .from("contacts").select("email").eq("id", s.contact_id).maybeSingle()
  if (cErr) return { ok: false, error: `contact unreadable: ${cErr.message}` }
  const to = (contact as { email?: string | null } | null)?.email ?? null
  if (!to) return { ok: false, error: "contact has no email address" }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL
  if (!appUrl) {
    return { ok: false, to, error: "NEXT_PUBLIC_APP_URL is not configured — refusing to email a portal link that resolves nowhere" }
  }
  const { isBuyerConsultationType, sellerDigitalPacketUrl } = await import("./presell-policy")
  const isBuyerDeck = isBuyerConsultationType(ctx.presentationType)
  // A buyer deck's "plan" lives on the buyer's own journey portal, not the
  // seller's listing-plan page. The seller's button opens THE seller packet — the same address the printed QR and the box kit's QR
  // resolve to (presell-policy sellerDigitalPacketUrl, wave 159).
  const portalUrl = isBuyerDeck
    ? `${appUrl.replace(/\/$/, "")}/portal/${s.contact_id}/journey`
    : sellerDigitalPacketUrl(appUrl, s.presentation_id)
  if (!portalUrl) return { ok: false, to, error: "NEXT_PUBLIC_APP_URL is not a web address — refusing to email a plan link that resolves nowhere" }
  // THE WORDS OF THE VIDEO (wave 159, 159D — acceptance 38): the transcript rides with the video; its absence is on the receipt.
  const tr = await readTouchTranscript(supabase, s, reel)

  let bodyNote = typeof (s.body ?? {})["note"] === "string" ? String((s.body as Record<string, unknown>).note) : null
  // F14 (wave 157, lanes 157M.2 + 157M.3): the seller's MARKET touch states the SAME verified local facts in the SAME brand voice
  // as the printed leave-behind — read through the one seller-facing source (meeting-kit readSellerFacingSources), tenant-pinned
  // by the presentation's own brokerage. Price-free by construction; the composer's price guard still runs. An unreadable source
  // falls back to the section's own note (never an invented fact).
  if ((s.section_key === "market" || carried.some((c) => c.section_key === "market")) && !isBuyerDeck) {
    try {
      const kit = await import("./meeting-kit")
      const subj = await kit.resolveKitSubject(supabase as never, { brokerageId: s.brokerage_id, presentationId: s.presentation_id })
      if (subj.ok) {
        const f = await kit.loadMeetingKitFacts(supabase as never, { brokerageId: s.brokerage_id, run: subj.run, presentation: subj.presentation, principalUserId: subj.principalUserId })
        if (f.ok) {
          const note = kit.sellerSectionMarketNote(await kit.readSellerFacingSources(supabase as never, f.facts))
          if (note) bodyNote = bodyNote ? `${note} ${bodyNote}` : note
        }
      }
    } catch (e) {
      console.error(`[section-drip] the seller-facing market facts were unreadable for section ${s.id} — the section's own note is used: ${(e as Error).message}`)
    }
  }
  // WAVE 159 (Y1B): the video rides as a LINK to its secure player page (minted for THIS recipient by the probe) with the
  // thumbnail whose FILE was found — never an inline player, never a thumbnail nobody checked.
  const pb = extra.playback && extra.playback.verified ? extra.playback : null
  const videoLink = reel.state === "ready" ? (pb?.playerUrl ?? reel.videoUrl) : null
  // SHORT NOTICE: the whole presentation, on demand — offered only when it is PROBED playable (else the receipt says why).
  const fullPresentation = extra.compressed && !isBuyerDeck ? await readFullPresentationOffer(supabase, s, { now: extra.now ?? new Date(), fetchImpl: extra.probeFetch }) : null
  const chapter = extra.chapter
  let email: ComposedSectionEmail
  try {
    email = composeSectionEmail({
      agentName:       ctx.agentName,
      brokerageName:   ctx.brokerageName,
      propertyAddress: ctx.propertyAddress,
      sectionTitle:    s.title ?? s.section_key,
      // A chapter message counts CHAPTERS ("Chapter 2 of 4"), never the sections it carries.
      step:            chapter ? chapter.index : s.section_order + 1,
      totalSteps:      chapter ? chapter.of : Math.max(ctx.sectionCount, s.section_order + 1),
      portalUrl,
      reel:            reel.state === "ready" && videoLink
        ? { videoUrl: videoLink, thumbnailUrl: pb ? pb.thumbnailUrl : reel.thumbnailUrl, reviewPending: reel.reviewPending }
        : null,
      note:            bodyNote,
      presentationType: ctx.presentationType,
      sellerPrep:      readSellerPrepBody(s.body) ?? carried.map((c) => readSellerPrepBody(c.body)).find((x) => !!x) ?? null,
      transcript:      tr.text,
      chapter:         chapter ? { parts: [{ title: s.title ?? s.section_key, note: null }, ...carried.map((c) => ({ title: c.title ?? c.section_key, note: typeof c.body?.note === "string" ? String(c.body.note) : null }))] } : null,
      fullPresentationUrl: fullPresentation?.offered ? fullPresentation.url : null,
    })
  } catch (e) {
    // The composer REFUSED (a price amount survived redaction). Recorded on the
    // row by the caller as a failed send — never retried into the seller's inbox.
    return { ok: false, to, error: e instanceof Error ? e.message : String(e) }
  }
  // WAVE 159 (ZD2 — P5): THE SELLER'S OWN FIGURES, BY VALUE, ACROSS EVERYTHING THIS TOUCH CARRIES. The composer's check is
  // currency-SHAPED; a bare "432,500" in the clip's audio script (spoken even when the transcript is too short to print), its
  // burned-in subtitles or the message itself passes it. Each is screened against THIS seller's figures; a hit HOLDS the touch —
  // nothing is sent — and the recorded reason names which figure and where, never the amount.
  {
    const held = touchPrivateFigureHold({ email, transcript: tr.text, screen: tr.screen ?? null }, ctx.privateFigures)
    if (held) return { ok: false, to, error: held }
  }

  try {
    // OUTSIDE THE SESSION (wave 154, lane 154M): a personal video addressed to THIS contact is a stored reference; the outgoing
    // body carries the door with a personal-video share grant (lib/storage/signed-doc-url.ts grantDoorLinksInText). No secret -> no send.
    const { grantDoorLinksInText } = await import("@/lib/storage/signed-doc-url")
    const { encryptSecret, decryptSecret, isEncrypted } = await import("@/lib/security/secret-crypto")
    const { siteUrl } = await import("@/lib/platform/site-url")
    const shareOpts = { brokerageId: s.brokerage_id, recipientContactId: s.contact_id, sealer: { seal: encryptSecret, open: decryptSecret, isSealed: isEncrypted }, origin: siteUrl() }
    const sharedHtml = await grantDoorLinksInText(supabase as never, email.html, shareOpts)
    if (!sharedHtml.ok) return { ok: false, to, error: `the reel link could not be shared: ${sharedHtml.reason}` }
    const sharedText = await grantDoorLinksInText(supabase as never, email.text, shareOpts)
    if (!sharedText.ok) return { ok: false, to, error: `the reel link could not be shared: ${sharedText.reason}` }
    const { dispatchEmail } = await import("@/lib/providers/dispatch")
    const res = await dispatchEmail({
      brokerageId:    s.brokerage_id,
      contactId:      s.contact_id,
      // undefined (not a placeholder) when the agent has no mailbox: sendEmail
      // then walks the tenant credential cascade and REFUSES if nothing real
      // resolves. A guess here would beat the brokerage's verified sender.
      from:           ctx.fromEmail ?? undefined,
      to,
      subject:        email.subject,
      html:           sharedHtml.text,
      text:           sharedText.text,
      channelPurpose: "update",
      systemSource:   "prelisting_drip",
      metadata: {
        presentation_id: s.presentation_id,
        section_key:     s.section_key,
        reel_source:     reel.state === "ready" ? reel.source : null,
        ...(chapter ? { chapter_index: chapter.index, chapter_of: chapter.of, chapter_covers: [s.section_key, ...carried.map((c) => c.section_key)] } : {}),
      },
    })
    // W157-35 (lane 157D): A DELIVERY IS RECORDED BY THE DOOR THAT DELIVERS — once the provider ACCEPTED, every stored artifact
    // the granted body links is recorded as delivered to this contact (idempotent per version + recipient + channel).
    if (res.success && res.messageId) {
      try {
        const { recordArtifactDeliveriesInSentBody } = await import("@/lib/documents/artifact-producer")
        const rec = await recordArtifactDeliveriesInSentBody(supabase as never, { brokerageId: s.brokerage_id, body: `${sharedHtml.text}\n${sharedText.text}`, channel: "email", recipient: `contact:${s.contact_id}`, providerMessageId: res.messageId, actorUserId: null, actorUserType: null, door: "email:section_drip" })
        if (rec.skipped.length) console.error(`[section-drip] artifact delivery not recorded for section ${s.id}: ${rec.skipped.join("; ")}`)
      } catch (e) {
        console.error(`[section-drip] artifact delivery recorder unavailable for section ${s.id}: ${(e as Error).message}`)
      }
    }
    return {
      ok:        !!res.success,
      to,
      messageId: res.messageId ?? null,
      error:     res.success ? undefined : (res.error ?? `refused by ${res.providerKey}`),
      reel:      reel.state === "ready" ? reel.source : "none",
      transcript: tr.receipt.included && !email.text.includes("The words of this video") ? { ...tr.receipt, included: false, reason: "the script was too short to print" } : tr.receipt,
      portalUrl,
      videoLink,
      // The RECEIPT never stores a sealed link (scripts/document-links-sign-on-read-guard.ts: no grant in any stored row) — the
      // offer is recorded as offered + its measured length; the link itself rode only in the message.
      fullPresentation: fullPresentation ? (fullPresentation.offered ? { offered: true, duration_seconds: fullPresentation.duration_seconds } : { ...fullPresentation }) : null,
    }
  } catch (e) {
    return { ok: false, to, error: (e as Error).message, reel: reel.state === "ready" ? reel.source : "none" }
  }
}
