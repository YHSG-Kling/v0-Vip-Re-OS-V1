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
const FIGURE_TOKEN_RE = /(\$\s*)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(k|thousand|m|mm|million)?(?![a-z0-9])/gi

/**
 * PURE — the labels of this seller's figures that appear in free text, however written: "$432,500", "432,500", "432500",
 * "432.5k", "$433K" (a magnitude word matches the figure ROUNDED to the precision written). A bare four-digit 1900–2100 is read as
 * a year, not money. URLs are set aside (an id in a link is not a figure). Empty = clean. Never returns an amount.
 */
export function findSellerPrivateFigures(text: string | null | undefined, figures: readonly SellerPrivateFigure[]): string[] {
  if (!text || !figures.length) return []
  const t = text.replace(/https?:\/\/\S+/g, " ")
  const hits = new Set<string>()
  FIGURE_TOKEN_RE.lastIndex = 0
  for (let m = FIGURE_TOKEN_RE.exec(t); m; m = FIGURE_TOKEN_RE.exec(t)) {
    const [, dollar, intPart, dec, mag] = m
    const digits = intPart.replace(/,/g, "")
    if (!dollar && !mag && !intPart.includes(",") && /^(19|20)\d\d$/.test(digits) && !dec) continue
    const base = Number(`${digits}${dec ?? ""}`)
    if (!Number.isFinite(base)) continue
    const w = (mag ?? "").toLowerCase()
    const scale = w === "k" || w === "thousand" ? 1_000 : w === "m" || w === "mm" || w === "million" ? 1_000_000 : 1
    const value = base * scale
    // The precision the text was written to: a magnitude word rounds to its last written digit, a plain number to the dollar.
    const step = scale === 1 ? 1 : scale / 10 ** (dec ? dec.length - 1 : 0)
    for (const f of figures) if (Math.abs(f.value - value) <= Math.max(0.5, step / 2)) hits.add(f.label)
  }
  return [...hits]
}
