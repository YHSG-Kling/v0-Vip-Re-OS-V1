/**
 * lib/cma/customer-facing-guard.ts
 *
 * Wave 39 — enforces the hard business rule: a SUGGESTED LIST PRICE (or any
 * valuation of the seller's own home) is NEVER shown to the customer on a CMA /
 * pre-listing presentation. The agent reveals the price in person; everything
 * dripped to the seller beforehand sells the RELATIONSHIP + the MARKET, never a
 * number.
 *
 * Pure — no DB/network — so it is unit-tested and can be applied at every
 * customer-facing chokepoint (CMA reel inputProps, dripped presentation
 * sections, portal cards, emails).
 *
 *   · findSuggestedPriceLeaks(payload) — compliance ASSERTION: returns the
 *     paths of any leaked subject-price field (numeric). Empty = safe.
 *   · buildSellerSafeCma(presentation)  — returns a seller-safe copy with the
 *     valuation fields nulled, pricing slides removed, and price keys scrubbed.
 */

// Keys that represent a valuation/suggested price OF THE SUBJECT property.
// (Comparable SALE prices are market facts and are allowed — they are keyed
// sale_price/list_price/adjusted_price on comp rows, which are NOT matched here.)
const PRICE_LEAK_KEY_RE =
  /(?:suggested|recommended|optimal|opinion|target|asking)_?(?:list_?)?(?:price|value)|suggestedListPrice|recommendedPrice|estimated_?value(?:_?(?:mid|low|high))?|estimatedValue(?:Mid|Low|High)|estimated_?price|cma_(?:mid|low|high)_value|list_price_recommendation|ai_suggested_price/i

// Slide kinds/types that present the subject valuation.
const PRICING_SLIDE_RE = /value|pric/i

function isMeaningfulPrice(v: unknown): boolean {
  if (typeof v === "number") return v > 0
  if (typeof v === "string") {
    const n = Number(v.replace(/[$,\s]/g, ""))
    return Number.isFinite(n) && n > 0
  }
  return false
}

/**
 * Recursively find customer-visible suggested-price leaks. Returns dot-paths of
 * offending keys whose value is a meaningful price. Empty array = compliant.
 */
export function findSuggestedPriceLeaks(payload: unknown, path = ""): string[] {
  const leaks: string[] = []
  const walk = (node: unknown, p: string) => {
    if (node == null) return
    if (Array.isArray(node)) { node.forEach((v, i) => walk(v, `${p}[${i}]`)); return }
    if (typeof node === "object") {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        const childPath = p ? `${p}.${k}` : k
        if (PRICE_LEAK_KEY_RE.test(k) && isMeaningfulPrice(v)) leaks.push(childPath)
        walk(v, childPath)
      }
    }
  }
  walk(payload, path)
  return leaks
}

/** Recursively null out any object key matching a subject-price field. */
export function scrubSuggestedPriceKeys<T>(obj: T): T {
  if (obj == null) return obj
  if (Array.isArray(obj)) return obj.map((v) => scrubSuggestedPriceKeys(v)) as unknown as T
  if (typeof obj === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      out[k] = PRICE_LEAK_KEY_RE.test(k) ? null : scrubSuggestedPriceKeys(v)
    }
    return out as T
  }
  return obj
}

// ── FREE TEXT ───────────────────────────────────────────────────────────────
// findSuggestedPriceLeaks / scrubSuggestedPriceKeys are KEY-based: they protect
// structured payloads. They cannot see a number that arrives inside a STRING —
// and a section/chapter TITLE is exactly that: free text, sometimes AI-written,
// that lands in an email subject line the seller reads before the appointment.
// A title like "Pricing Your Home at $675,000" passes every key-based check.
//
// Deliberately narrow so it never mangles legitimate copy: a $-amount, or a
// bare number carrying an explicit magnitude word (500k, 1.2 million). It does
// NOT touch "3 bed", "1800 sqft" or "45 seconds".
const PRICE_TEXT_RE =
  /\$\s*\d[\d,]*(?:\.\d+)?\s*(?:k|m|mm|b|million|thousand|billion)?|\b\d[\d,]*(?:\.\d+)?\s*(?:k|m|mm|million|thousand|billion)\b/gi

/** True when free text carries a currency amount a seller must not see pre-appointment. */
export function containsPriceAmount(text: string | null | undefined): boolean {
  if (!text) return false
  PRICE_TEXT_RE.lastIndex = 0
  return PRICE_TEXT_RE.test(text)
}

/**
 * Replace every currency amount in free text with a withheld marker. Used on
 * anything customer-facing that was authored outside the structured payload
 * (titles, notes) before it reaches a seller-facing email.
 */
export function redactPriceAmounts(text: string): string {
  if (!text) return text
  return text.replace(PRICE_TEXT_RE, "[withheld]")
}

/** Drop slides that present the subject valuation from a slide_deck. */
export function filterPricingSlides(slideDeck: unknown): unknown {
  if (!slideDeck || typeof slideDeck !== "object") return slideDeck
  const deck = slideDeck as Record<string, unknown>
  const slides = deck.slides
  if (!Array.isArray(slides)) return scrubSuggestedPriceKeys(slideDeck)
  const kept = slides.filter((s) => {
    const kind = String((s as any)?.kind ?? (s as any)?.type ?? "")
    return !PRICING_SLIDE_RE.test(kind)
  })
  return { ...deck, slides: scrubSuggestedPriceKeys(kept) }
}

export interface PresentationLike {
  cma_low_value?:  number | null
  cma_mid_value?:  number | null
  cma_high_value?: number | null
  slide_deck?:     unknown
  [k: string]:     unknown
}

/**
 * Seller-safe presentation: valuation fields nulled, pricing slides removed,
 * residual price keys scrubbed, and a price-withheld note added. The result
 * passes findSuggestedPriceLeaks (no customer-visible suggested price).
 */
export function buildSellerSafeCma<T extends PresentationLike>(presentation: T): T & { price_withheld: true; price_note: string } {
  const scrubbed = scrubSuggestedPriceKeys(presentation) as T
  return {
    ...scrubbed,
    cma_low_value:  null,
    cma_mid_value:  null,
    cma_high_value: null,
    slide_deck:     presentation.slide_deck != null ? filterPricingSlides(presentation.slide_deck) : presentation.slide_deck,
    price_withheld: true as const,
    price_note:     "Your home's value will be presented at our meeting.",
  }
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// WAVE 159 (round Z, lane ZD2 — punch list P5): THE SELLER'S OWN FIGURES, BY VALUE. containsPriceAmount above catches a
// currency-SHAPED string ("$432,500", "500k"); it is blind to a bare "432,500" or "432500" spoken in a clip's narration, burned into
// its subtitles, printed on a box insert or rendered on the QR-served plan page. These two functions screen free text against THIS
// seller's private figures — the value range and every money field of the stored net-sheet rows — so a figure is caught however it
// is written. The hit names WHICH figure (its label), never the amount: a refusal message is itself a surface (error messages do not
// leak sensitive data). Pure — the doors that call it read the figures tenant-pinned and fail closed.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** One private figure of one seller: a label a person can read and the amount (never rendered by this module). */
export interface SellerPrivateFigure { label: string; value: number }

/** Below this a number is too common to be a seller's figure (bed counts, years, minutes) — named in every caller's blind spots. */
export const SELLER_FIGURE_FLOOR = 2_500

const NET_ROW_FIELDS: ReadonlyArray<readonly [string, string]> = [
  ["listPrice", "an option's list price"], ["estimatedSellerProceeds", "estimated proceeds"], ["estimatedClosingCosts", "estimated closing costs"],
  ["estimatedCommission", "the commission figure"], ["mortgagePayoff", "the mortgage payoff"], ["mortgage_payoff", "the mortgage payoff"],
  ["prorations", "the prorations"], ["taxProration", "the prorations"], ["tax_proration", "the prorations"],
]

/**
 * PURE — every private figure of one seller from the presentation row's own columns: cma_low/mid/high_value and every money field
 * of every stored net-sheet row (incl. the 158F option lines and the 159C estimate's cost / proceeds range). Amounts under
 * SELLER_FIGURE_FLOOR are left out (see its note). De-duplicated by value.
 */
export function sellerPrivateFiguresOf(row: { cma_low_value?: unknown; cma_mid_value?: unknown; cma_high_value?: unknown; net_sheet?: unknown } | null | undefined): SellerPrivateFigure[] {
  const out = new Map<number, string>()
  const add = (v: unknown, label: string) => {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN
    if (Number.isFinite(n) && Math.abs(n) >= SELLER_FIGURE_FLOOR && !out.has(Math.round(Math.abs(n)))) out.set(Math.round(Math.abs(n)), label)
  }
  if (!row) return []
  add(row.cma_low_value, "the low end of the value range"); add(row.cma_mid_value, "the value estimate"); add(row.cma_high_value, "the high end of the value range")
  const rows = Array.isArray(row.net_sheet) ? (row.net_sheet as Array<Record<string, unknown>>) : []
  for (const r of rows) {
    if (!r || typeof r !== "object") continue
    for (const [k, label] of NET_ROW_FIELDS) add(r[k], label)
    const opt = (r.option ?? null) as { lines?: Array<{ figure?: { amount?: unknown } }>; estimate?: { seller?: { costs?: Record<string, unknown>; proceeds?: Record<string, unknown> } } } | null
    for (const l of Array.isArray(opt?.lines) ? opt!.lines! : []) add(l?.figure?.amount, "a net-sheet line amount")
    for (const k of ["low", "base", "high"]) { add(opt?.estimate?.seller?.costs?.[k], "estimated closing costs"); add(opt?.estimate?.seller?.proceeds?.[k], "estimated proceeds") }
  }
  return [...out.entries()].map(([value, label]) => ({ label, value }))
}

// A money-shaped number: optional $, digits with or without thousands commas, optional decimals, optional magnitude word.
const FIGURE_TOKEN_RE = /(\$\s*)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(k|grand|thousand|m|mm|mil|million)?(?![a-z0-9])/gi
const MAGNITUDE: Readonly<Record<string, number>> = { k: 1_000, grand: 1_000, thousand: 1_000, m: 1_000_000, mm: 1_000_000, mil: 1_000_000, million: 1_000_000 }
const SMALL_WORDS: Readonly<Record<string, number>> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
}
const TENS_WORDS: Readonly<Record<string, number>> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }
// A range joins two written amounts; the magnitude written once ("$410-430K", "four hundred to four hundred thirty thousand") is
// read onto both ends. A hedge ("about", "around", "in the low") marks an amount written to a rounder precision than the figure.
const RANGE_JOIN_RE = /^\s*(?:-|–|—|to|and|or|through)\s*\$?\s*$/i
const HEDGE_BEFORE_RE = /(?:about|around|roughly|approximately|approx\.?|nearly|near|close to|just (?:under|over|above|below)|almost|~|in the (?:low|mid|high|upper|lower))\s*\$?\s*$/i

/** One amount written in free text, wherever it came from (digits or words). */
interface WrittenAmount { start: number; end: number; value: number; magnitude: number; approx: boolean; plainDigits: string | null; band?: number }

/** Digits, with or without a magnitude word ("432,500", "$433K", "420k", "1.2 million"). */
function digitAmounts(t: string): WrittenAmount[] {
  const out: WrittenAmount[] = []
  FIGURE_TOKEN_RE.lastIndex = 0
  for (let m = FIGURE_TOKEN_RE.exec(t); m; m = FIGURE_TOKEN_RE.exec(t)) {
    const [whole, dollar, intPart, dec, mag] = m
    const digits = intPart.replace(/,/g, "")
    const base = Number(`${digits}${dec ?? ""}`)
    if (!Number.isFinite(base)) continue
    const magnitude = mag ? MAGNITUDE[mag.toLowerCase()] ?? 1 : 1
    // A bare four-digit 1900–2100 with no $ and no magnitude is a year, not money.
    const plainYear = !dollar && !mag && !intPart.includes(",") && !dec && /^(19|20)\d\d$/.test(digits)
    out.push({ start: m.index, end: m.index + whole.length, value: base * magnitude, magnitude, approx: magnitude > 1, plainDigits: plainYear ? digits : null })
  }
  return out
}

/** Amounts written out in words: "four hundred twelve thousand five hundred", "half a million", "one point two million". */
function wordAmounts(t: string): WrittenAmount[] {
  const out: WrittenAmount[] = []
  const toks: Array<{ w: string; start: number; end: number }> = []
  const re = /[a-z]+/gi
  for (let m = re.exec(t); m; m = re.exec(t)) toks.push({ w: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length })
  const isNum = (w: string | undefined) => !!w && (w in SMALL_WORDS || w in TENS_WORDS || w === "hundred" || w in MAGNITUDE)
  let i = 0
  while (i < toks.length) {
    const w = toks[i].w
    const half = (w === "half" || w === "quarter") && toks[i + 1]?.w === "a" && (toks[i + 2]?.w === "million" || toks[i + 2]?.w === "mil")
    if (half) { out.push({ start: toks[i].start, end: toks[i + 2].end, value: (w === "half" ? 0.5 : 0.25) * 1_000_000, magnitude: 1_000_000, approx: true, plainDigits: null }); i += 3; continue }
    const leadA = w === "a" && (toks[i + 1]?.w === "hundred" || toks[i + 1]?.w === "thousand" || toks[i + 1]?.w === "million")
    if (!(w in SMALL_WORDS) && !(w in TENS_WORDS) && !leadA) { i++; continue }
    let total = 0, current = 0, magnitude = 1, j = i, decimals = ""
    if (leadA) { current = 1; j = i + 1 }
    for (; j < toks.length; j++) {
      const x = toks[j].w
      if (x in SMALL_WORDS) current += SMALL_WORDS[x]
      else if (x in TENS_WORDS) current += TENS_WORDS[x]
      else if (x === "hundred") current = (current || 1) * 100
      else if (x in MAGNITUDE) { const sc = MAGNITUDE[x]; const n = (current || 1) + (decimals ? Number(`0.${decimals}`) : 0); total += n * sc; current = 0; decimals = ""; magnitude = Math.max(magnitude, sc) }
      else if (x === "point" && current > 0) {
        while (toks[j + 1] && toks[j + 1].w in SMALL_WORDS && SMALL_WORDS[toks[j + 1].w] < 10) { decimals += String(SMALL_WORDS[toks[j + 1].w]); j++ }
        // WAVE 159 (ZN follow-up): a decimal with NO magnitude after it ("two point one" percent) is that decimal — it used to drop
        // the digits after "point" and then re-read the last of them as a second amount ("two" and "one").
        if (!(toks[j + 1]?.w in MAGNITUDE)) { if (decimals) { current = Number((current + Number(`0.${decimals}`)).toFixed(decimals.length)); decimals = ""; j++ } break }
      }
      else if (x === "and" && isNum(toks[j + 1]?.w)) {
        // "four hundred AND twelve" and "four hundred and thirty-two thousand five hundred" continue the amount; "four hundred and four
        // hundred thirty thousand" (a hundreds group again before any magnitude) and "four hundred thousand and four hundred thirty
        // thousand" (the same magnitude again) are ranges — the first amount ends here.
        let k = j + 1, range = false
        while (k < toks.length && isNum(toks[k].w)) {
          const y = toks[k].w
          if (y in MAGNITUDE) { if (total > 0 && MAGNITUDE[y] >= magnitude) range = true; break }
          if (y === "hundred" && current >= 100) { range = true; break }
          k++
        }
        if (range) break
      }
      else break
    }
    const end = toks[Math.max(i, j - 1)].end
    const value = total + current
    if (value > 0) out.push({ start: toks[i].start, end, value, magnitude, approx: true, plainDigits: null })
    i = Math.max(j, i + 1)
  }
  return out
}

// A price BAND written as a decade of hundreds of thousands: "the low 400s", "mid-$400s", "low-to-mid 400s", "the high four hundreds".
const BAND_RE = /\b(low|lower|mid|middle|high|upper)(?:[- ]to[- ](mid|middle|high|upper))?[- ]+\$?(\d{1,3})(?:,?000)?['’]?s\b/gi
const BAND_WORD_RE = /\b(low|lower|mid|middle|high|upper)(?:[- ]to[- ](mid|middle|high|upper))?[- ]+(one|two|three|four|five|six|seven|eight|nine) hundreds\b/gi
const BAND_PART: Readonly<Record<string, [number, number]>> = { low: [0, 1 / 3], lower: [0, 1 / 3], mid: [1 / 3, 2 / 3], middle: [1 / 3, 2 / 3], high: [2 / 3, 1], upper: [2 / 3, 1] }
function bandAmounts(t: string): WrittenAmount[] {
  const out: WrittenAmount[] = []
  for (const [re, word] of [[BAND_RE, false], [BAND_WORD_RE, true]] as const) {
    re.lastIndex = 0
    for (let m = re.exec(t); m; m = re.exec(t)) {
      const n = word ? SMALL_WORDS[m[3].toLowerCase()] * 100 : Number(m[3])
      if (!(n >= 100 && n % 100 === 0) && !(n >= 1 && n <= 9)) continue
      const floor = (n >= 100 ? n : n * 100) * 1_000
      const [lo] = BAND_PART[m[1].toLowerCase()], [, hi] = BAND_PART[(m[2] ?? m[1]).toLowerCase()]
      const a = floor + lo * 100_000, b = floor + hi * 100_000
      out.push({ start: m.index, end: m.index + m[0].length, value: (a + b) / 2, magnitude: 1_000, approx: true, plainDigits: null, band: (b - a) / 2 })
    }
  }
  return out
}

/** The half-width an amount written this way stands for: to the dollar for exact digits; for a rounded amount (a magnitude word,
 *  words, a hedge), half its last written unit — trailing zeros are not significant, and at least two significant digits are read
 *  (so "$410K" covers 405,000–415,000 but a round "$400K" is not stretched to cover 450,000). */
function amountTolerance(a: WrittenAmount): number {
  if (a.band) return a.band
  if (!a.approx) return 0.5
  // A decimal written in words ("two point one") is read to its last written digit.
  if (!Number.isInteger(a.value) && Math.abs(a.value) < 1_000) return 0.5 * 10 ** -((String(a.value).split(".")[1] ?? "").length)
  const v = Math.round(Math.abs(a.value))
  if (v < 10) return 0.5
  const digits = String(v).length
  let tz = 0
  for (let x = v; x > 0 && x % 10 === 0; x = x / 10) tz++
  return Math.min(10 ** tz, 10 ** Math.max(0, digits - 2)) / 2
}

/**
 * PURE — every amount written in free text, however written: digits ("$432,500", "432500", "432.5k", "$433K", "420k", "1.2M"),
 * words ("four hundred twelve thousand five hundred", "half a million", "one point two million", "four hundred grand"), a range
 * whose magnitude is written once ("$410-430K", "410 to 430 thousand", "four hundred to four hundred thirty thousand"), and a
 * hedged amount ("about $410,000"), and a band ("the low 400s", "mid-$400s", "the high four hundreds"). URLs are set aside (an id in a link is not a figure); a bare four-digit 1900–2100 is a year.
 * Exported for the proof; the screen below is the door every surface calls.
 */
export function writtenAmounts(text: string | null | undefined): Array<{ value: number; tolerance: number }> {
  if (!text) return []
  const t = text.replace(/https?:\/\/\S+/g, " ")
  const all = [...digitAmounts(t), ...wordAmounts(t), ...bandAmounts(t)].sort((a, b) => a.start - b.start)
  for (let i = 0; i + 1 < all.length; i++) {
    const a = all[i], b = all[i + 1]
    if (a.magnitude === 1 && b.magnitude > 1 && a.value < 1_000 && RANGE_JOIN_RE.test(t.slice(a.end, b.start))) {
      a.value *= b.magnitude; a.magnitude = b.magnitude; a.approx = true; a.plainDigits = null
    }
  }
  for (const a of all) if (!a.approx && HEDGE_BEFORE_RE.test(t.slice(Math.max(0, a.start - 24), a.start))) a.approx = true
  return all.filter((a) => a.plainDigits === null).map((a) => ({ value: a.value, tolerance: amountTolerance(a) }))
}

/**
 * PURE — the labels of this seller's figures that appear in free text, however written (writtenAmounts above: digits, magnitude
 * words, words, ranges, hedges). An amount matches a figure when the figure, read to the precision the text was written to, is
 * that amount. Empty = clean. Never returns an amount.
 */
export function findSellerPrivateFigures(text: string | null | undefined, figures: readonly SellerPrivateFigure[]): string[] {
  if (!text || !figures.length) return []
  const hits = new Set<string>()
  for (const a of writtenAmounts(text)) {
    if (Math.abs(a.value) < SELLER_FIGURE_FLOOR / 2) continue
    for (const f of figures) if (Math.abs(f.value - a.value) <= a.tolerance) hits.add(f.label)
  }
  return [...hits]
}

/**
 * THE SELLER'S PRIVATE LISTING TERMS ARE NOT NARRATION (wave 160 F6). A section's narration is free text, so the key-based
 * leak finder above never sees it: a script that SAYS the list price, the commission, the net to the seller or why they must
 * sell would be voiced and dripped. Returns the matched phrases; empty = safe to voice.
 */
const PRIVATE_NARRATION_TERMS: ReadonlyArray<RegExp> = [
  /\b(?:list(?:ing)?|asking|suggested|recommended|target|sale|sales)\s+price\b[^.!?]{0,60}?\$\s?\d/i,
  /\b(?:list|price|value[ds]?|worth|sell)\b[^.!?]{0,30}?\b(?:your|the)\s+(?:home|house|property)\b[^.!?]{0,40}?\$\s?\d/i,
  /\b(?:your|the)\s+(?:home|house|property)\b[^.!?]{0,30}?\b(?:is\s+worth|valued\s+at|at)\b[^.!?]{0,15}?\$\s?\d/i,
  /\bcommission\b[^.!?]{0,30}?\d+(?:\.\d+)?\s*(?:%|percent)|\d+(?:\.\d+)?\s*(?:%|percent)\s+commission\b/i,
  /\b(?:net\s+(?:proceeds|to\s+(?:you|the\s+seller))|you(?:'ll| will)\s+net)\b[^.!?]{0,30}?\$\s?\d/i,
  /\b(?:bottom\s+line|lowest\s+(?:offer|price)\s+(?:you|we)|walk[- ]away\s+(?:price|number)|divorce|foreclosure|must\s+sell)\b/i,
]

export function findPrivateNarrationTerms(t: string): string[] {
  if (!t.trim()) return []
  return PRIVATE_NARRATION_TERMS.map((re) => t.match(re)?.[0]).filter((m): m is string => !!m)
}
