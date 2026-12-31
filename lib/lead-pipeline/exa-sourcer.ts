// lib/lead-pipeline/exa-sourcer.ts
// Exa PUBLIC-MARKET RESEARCH source — cited public pages about a territory's housing market, its civic and employment events
// and the anonymous questions people ask about it. NEVER a people finder.
//
// REVERSED (wave 150, lane 150KLMO — owner ruling R9 / directive 150L, 2026-11-06: "Exa for public-market research with
// citations, never for people"; canary 8: "a market signal generates an attributed report/page/idea without inventing private
// people or identifying anonymous social accounts"). Until wave 150 this lane (lane 89B, 2026-09-29: "exa is also another lead
// scrapping source") searched for PEOPLE describing a home search and anchored each result on the AUTHOR HANDLE so the raw row
// could walk toward the Lead door. That is exactly what the ruling now forbids: the author is no longer read, no handle or name
// rides the record, and every result enters THE ONE RawData producer (lib/kernel/scraping.ts ingestRawSourceBatch, contract C35)
// as EVIDENCE — subject_kind 'job_civic_event' (employer expansions, WARN closures, base / campus / infrastructure, corridors,
// permits, zoning), 'market' (inventory, prices, rents, carrying-cost shifts) or 'anonymous_question' (a public question about
// the local market) — which lib/lead-pipeline/canonical-lead-eligibility.ts subjectKindLeadProblem keeps out of every Lead door
// and processRawRecord keeps away from every paid person lookup. Each record carries its citation (url, title, publisher,
// published, retrieved), the source rights the vendor contract names (source-intent-map.ts sourceRightsFor), and the C35 TTL
// for its subject kind. Only a short excerpt is kept — Exa returns pages it does not license for reuse (directive: "no
// assumption it has legal permission to reuse all page content").
//
// The populations stay (acquisition-coverage.ts SOURCE_ACQUISITION.exa_buyer_intent: buy / relocate / sell / realtor_seeking /
// investor) — each now names the MARKET question that population turns on, and the lexicon's population signals ride the record
// as topic tags so the topic bank / market twin can route the evidence. The SourceKey keeps its historical spelling (it is the
// ledger's usage_type on every Exa row already booked).
//
// Cost (exa.ai/pricing, 2026-09-29): $7 / 1k `/search` requests with 10 results included — EXA_RESULTS_PER_QUERY is 10 and a
// territory run of EXA_QUERIES_PER_POPULATION x 5 populations is about $0.07 at list price. The provider's own
// `costDollars.total` wins whenever it is present (exa-client.ts).

import { exaSearch, type ExaResult } from "@/lib/external/exa-client"
import { detectIntent } from "./social-sourcer"
import { isViableRecord, type NormalizedScrapedRecord, type RawDataSubjectKind } from "./raw-record-types"
import { intentSignalsFromText, distressSignalsFromText } from "./scrape-keywords"
import { SOURCE_ACQUISITION, type AcquisitionIntent } from "./acquisition-coverage"

// TOMBSTONE: lib/external/exa-intent-normalizer.ts merged here (its one importer); this file is the survivor.
/**
 * lib/external/exa-intent-normalizer.ts
 *
 * Exa searches for real-estate intent content using natural-language queries
 * (e.g. "homeowner thinking of selling Austin", "first-time buyer pre-approval Texas",
 * "investor 1031 exchange Phoenix"). This pure normalizer scores each Exa result for the
 * canonical intent buckets (buyer / seller / investor / agent / generic) — the SIDE of the
 * market the public content speaks to — so the research sourcer has structured signal
 * rather than raw text.
 *
 * Pure (no I/O) — runs in the scraper-simulator and is unit-testable.
 *
 * CONVERGENCE ROW 62 (wave 152, lane 152K) — THE SIDE CLASSIFIER IS SPLIT FROM THE PERSON FIELDS.
 * The side classifier (`classifyExaIntentSide`, below) is the only part lib/lead-pipeline/exa-sourcer.ts reads
 * (`.intent`). TOMBSTONE (orphan doctrine §1.3, owner R9 — "exa is to find people when it is a scraper or hunting";
 * the research sourcer never names a person): this module also attached a PERSON reading to each public result — a
 * `persona` ("first_time_buyer", "motivated_seller", "investor_1031" …, a classification of the content's AUTHOR) and
 * the street addresses it could pick out of the page (`propertyAddresses`). No product code read either; they were the
 * raw material of a person lead from research content, which R9 rules out. The person-finding Exa door, with grounded
 * evidence (URL, date, quoted basis, page-class rights, freshness), is lib/providers/exa/hunting.ts — the survivor for
 * any person reading of Exa content. Retired here: the `Persona` type, the per-pattern persona tags, `ADDRESS_RE` /
 * `extractAddresses` and the two output fields. Prices stay: an asking price on public market content is a market fact,
 * not a person field.
 */

export type IntentBucket = "buyer" | "seller" | "investor" | "agent" | "generic"

export interface NormalizedExaIntent {
  url:       string | null
  title:     string | null
  /** Numeric scores 0..1 per bucket — bucket with the highest score wins. */
  scores:    Record<IntentBucket, number>
  intent:    IntentBucket
  /** Phrases that fired — useful for the LLM downstream + for debugging. */
  matched:   string[]
  /** Asking prices the regex picked out of text/highlights/summary (market facts — never a person field). */
  prices:    number[]
  /** Composite text the consumer can hand to an LLM. */
  context:   string
}

interface IntentPattern {
  bucket:   IntentBucket
  weight:   number
  re:       RegExp
}

const PATTERNS: IntentPattern[] = [
  // ── Buyer signals ────────────────────────────────────────────────────────
  { bucket: "buyer", weight: 0.8, re: /\b(looking\s+to\s+buy|want\s+to\s+buy|searching\s+for\s+a\s+(?:home|house|condo)|in\s+the\s+market\s+for\s+a\s+home)\b/i },
  { bucket: "buyer", weight: 0.7, re: /\b(pre[-\s]?approval|mortgage\s+pre[-\s]?qualif|got\s+pre[-\s]?approved)\b/i },
  { bucket: "buyer", weight: 0.9, re: /\b(first[-\s]?time\s+(?:home)?\s*buyer|fthb)\b/i },
  { bucket: "buyer", weight: 0.7, re: /\b(move[-\s]?up\s+buyer|upgrading\s+(?:my|our)\s+home|need\s+a\s+bigger\s+home)\b/i },
  { bucket: "buyer", weight: 0.8, re: /\b(downsiz(?:e|ing)|empty[-\s]?nester|too\s+much\s+house)\b/i },
  // ── Seller signals ──────────────────────────────────────────────────────
  { bucket: "seller", weight: 0.8, re: /\b(thinking\s+of\s+selling|considering\s+selling|want\s+to\s+sell\s+(?:my|our)\s+(?:home|house))\b/i },
  { bucket: "seller", weight: 0.7, re: /\b(home\s+value|what(?:'s|\s+is)\s+my\s+home\s+worth|comparative\s+market\s+analysis|cma)\b/i },
  { bucket: "seller", weight: 0.9, re: /\b(for\s+sale\s+by\s+owner|fsbo|sale\s+by\s+owner)\b/i },
  { bucket: "seller", weight: 0.8, re: /\b(must\s+sell|need\s+to\s+sell\s+fast|cash\s+for\s+(?:my|your)\s+house|sell\s+(?:fast|quickly)|distressed)\b/i },
  { bucket: "seller", weight: 0.7, re: /\b(expired\s+listing|listing\s+expired|relisting\s+with)\b/i },
  // ── Investor signals ────────────────────────────────────────────────────
  { bucket: "investor", weight: 0.8, re: /\b(fix\s+and\s+flip|flipping\s+(?:houses|homes)|wholesale\s+real\s+estate|wholesaler)\b/i },
  { bucket: "investor", weight: 0.8, re: /\b(buy\s+and\s+hold|rental\s+property|cash\s+flow\s+investor|cap\s+rate|brrrr)\b/i },
  { bucket: "investor", weight: 0.9, re: /\b(1031\s+exchange|like[-\s]?kind\s+exchange)\b/i },
  // ── Agent / recruiting (out of lead scope but still tag for filtering) ─
  { bucket: "agent", weight: 0.7, re: /\b(real\s+estate\s+agent|realtor|loan\s+officer|brokerage\s+is\s+hiring)\b/i },
]

const PRICE_RE   = /\$\s?([\d,]+(?:\.\d{2})?)(?:\s?([KkMm]))?/g

function extractPrices(text: string): number[] {
  const out: number[] = []
  let m: RegExpExecArray | null
  PRICE_RE.lastIndex = 0
  while ((m = PRICE_RE.exec(text)) !== null) {
    const n = parseFloat(m[1].replace(/,/g, ''))
    if (!isFinite(n)) continue
    const suffix = (m[2] ?? '').toLowerCase()
    const mult = suffix === 'k' ? 1_000 : suffix === 'm' ? 1_000_000 : 1
    const v = n * mult
    if (v >= 10_000 && v < 1_000_000_000) out.push(v)
  }
  return Array.from(new Set(out))
}

/** PURE — THE SIDE CLASSIFIER (row 62): which side of the market the content speaks to. Reads no person, names no one. */
function classifyExaIntentSide(context: string): { scores: Record<IntentBucket, number>; intent: IntentBucket; matched: string[] } {
  const scores: Record<IntentBucket, number> = { buyer: 0, seller: 0, investor: 0, agent: 0, generic: 0 }
  const matched: string[] = []
  for (const p of PATTERNS) {
    if (!p.re.test(context)) continue
    scores[p.bucket] += p.weight
    matched.push(p.re.source)
  }
  // Clamp 0..1.
  for (const k of Object.keys(scores) as IntentBucket[]) {
    scores[k] = Math.max(0, Math.min(1, scores[k]))
  }
  // Pick the winning bucket — generic when nothing fired.
  let intent: IntentBucket = "generic"
  let best = 0
  for (const k of Object.keys(scores) as IntentBucket[]) {
    if (scores[k] > best) { best = scores[k]; intent = k }
  }
  return { scores, intent, matched }
}

export function normalizeExaIntentRow(row: ExaResult): NormalizedExaIntent {
  const context = [row.title, row.summary, row.text, ...(row.highlights ?? [])]
    .filter(Boolean).join(" \n ").trim()
  const side = classifyExaIntentSide(context)
  return {
    url:               row.url,
    title:             row.title,
    scores:            side.scores,
    intent:            side.intent,
    matched:           side.matched,
    prices:            extractPrices(context),
    context:           context.slice(0, 4000),  // cap for downstream LLM prompts
  }
}


export interface ExaMarket {
  city: string | null
  state: string | null
}

/** Results per query — the base request price includes 10 (exa-client.ts::EXA_SEARCH_INCLUDED_RESULTS). */
export const EXA_RESULTS_PER_QUERY = 10
/** Queries per population per run — bounds spend (5 populations × 2 = 10 requests ≈ $0.07/territory). */
export const EXA_QUERIES_PER_POPULATION = 2
/** Recent content only — intent is time-sensitive. */
export const EXA_LOOKBACK_DAYS = 120

/** The research subject each query is about — never a person (C35 vocabulary, raw_scraped_leads.subject_kind CHECK m961). */
type ExaResearchSubject = Extract<RawDataSubjectKind, "job_civic_event" | "market" | "anonymous_question">

/** The query TEMPLATES per population — the MARKET question that population turns on; `{where}` is the territory. Two each. */
const EXA_QUERY_TEMPLATES: Record<AcquisitionIntent, ReadonlyArray<{ template: string; subject: ExaResearchSubject }>> = {
  buy:             [{ template: "{where} housing inventory and new home construction this year", subject: "market" }, { template: "first-time homebuyer assistance program announced for {where}", subject: "job_civic_event" }],
  relocate:        [{ template: "major employer expansion or new jobs announced in {where}", subject: "job_civic_event" }, { template: "military base, university campus or infrastructure expansion near {where}", subject: "job_civic_event" }],
  sell:            [{ template: "{where} home prices, listings and days on market local report", subject: "market" }, { template: "{where} property tax or homeowners insurance cost increase", subject: "market" }],
  realtor_seeking: [{ template: "questions people ask about buying or selling a home in {where}", subject: "anonymous_question" }, { template: "{where} rezoning or new subdivision approved by the city or county", subject: "job_civic_event" }],
  investor:        [{ template: "{where} rental market rents and vacancy report", subject: "market" }, { template: "WARN notice layoffs or plant closure in {where}", subject: "job_civic_event" }],
}

export interface ExaIntentQuery {
  query: string
  population: AcquisitionIntent
  subject: ExaResearchSubject
}

/** The excerpt kept from a page — enough to cite and route, never the page (no reuse license is assumed). */
const EXA_EXCERPT_CHARS = 280

/**
 * PURE — the territory's query set: every population SOURCE_ACQUISITION declares for this lane
 * (never a hand list; a population declared without a template here fails the coverage guard),
 * capped at EXA_QUERIES_PER_POPULATION each. Territory-honest: no city and no state ⇒ zero queries.
 */
export function buildExaIntentQueries(market: ExaMarket): ExaIntentQuery[] {
  const where = [market.city, market.state].filter(Boolean).join(", ")
  if (!where) return []
  const out: ExaIntentQuery[] = []
  for (const population of SOURCE_ACQUISITION.exa_buyer_intent.intents) {
    for (const t of (EXA_QUERY_TEMPLATES[population] ?? []).slice(0, EXA_QUERIES_PER_POPULATION)) {
      out.push({ query: t.template.replace(/\{where\}/g, where), population, subject: t.subject })
    }
  }
  return out
}

const hostOf = (url: string | null) => { try { return url ? new URL(url).hostname.replace(/^www\./, "") : null } catch { return null } }

/**
 * Pure: an Exa result → a CITED public-market evidence record. The author is never read; no name, handle, email or phone rides
 * the record. The subject kind is the query's (a question-shaped page is an anonymous question), stated on the envelope so the
 * ONE producer writes it and every Lead door refuses it.
 */
export function normalizeExaResult(result: ExaResult, market: ExaMarket, subject: ExaResearchSubject = "anonymous_question"): NormalizedScrapedRecord {
  const text = `${result.title ?? ""} ${result.text ?? ""}`
  const legacy = detectIntent(text)
  // The SIDE of the market the page is about (buyer / seller) — a routing tag for the topic bank, never a person's intent.
  // The weighted page classifier (exa-intent-normalizer.ts) decides when confident; the keyword detector otherwise. Only
  // its market-side BUCKET is kept: the persona, the addresses and the prices it extracts describe an author and are
  // discarded here (owner ruling R9).
  const side = normalizeExaIntentRow(result).intent
  const intentType: "buyer" | "seller" | "unknown" =
    side === "buyer" || side === "seller" ? side : legacy === "seller" ? "seller" : legacy === "buyer" ? "buyer" : "unknown"
  const lexicon = [...intentSignalsFromText(text), ...distressSignalsFromText(text)]
  const excerpt = (result.highlights?.[0] ?? result.summary ?? result.text ?? "").replace(/\s+/g, " ").trim().slice(0, EXA_EXCERPT_CHARS)
  const retrievedAt = new Date().toISOString()
  return {
    sourceRecordId: `exa-${result.id}`,
    source: "exa_buyer_intent",
    behaviorType: "market_research",
    intentType,
    intentSignals: Array.from(new Set([subject, "public_market_research", ...lexicon])),
    city: market.city,
    state: market.state,
    sourceUrl: result.url,
    rawPayload: {
      id: result.id, url: result.url, title: result.title, published: result.publishedDate, excerpt,
      publisher: hostOf(result.url),
    },
    envelope: {
      subjectKind: subject,
      externalEventId: `exa:${result.id}`,
      proofUrls: result.url ? [result.url] : [],
      evidence: {
        citation: { url: result.url, title: result.title, publisher: hostOf(result.url), published: result.publishedDate, retrieved_at: retrievedAt },
        research: "public-market research (owner ruling R9) — cited public page; never a person, never an identified account",
      },
    },
  }
}

/**
 * Research a territory's public market via Exa — every declared population's market questions (buildExaIntentQueries), each
 * result a cited evidence record. The historical name is kept: it is the cron's import and the simulators' anchor.
 */
export async function sourceExaBuyerIntent(market: ExaMarket): Promise<{ records: NormalizedScrapedRecord[]; cost: number }> {
  const queries = buildExaIntentQueries(market)
  if (queries.length === 0) return { records: [], cost: 0 }
  const since = new Date(Date.now() - EXA_LOOKBACK_DAYS * 24 * 3600 * 1000).toISOString().slice(0, 10)
  const all: NormalizedScrapedRecord[] = []
  const seen = new Set<string>()
  let cost = 0
  for (const { query, subject } of queries) {
    const r = await exaSearch({ query, numResults: EXA_RESULTS_PER_QUERY, startPublishedDate: since }).catch(() => ({ results: [] as ExaResult[], cost: 0 }))
    cost += r.cost ?? 0
    for (const result of r.results ?? []) {
      const rec = normalizeExaResult(result, market, subject)
      // The same page answers more than one population's query — one raw row, not five.
      if (seen.has(rec.sourceRecordId)) continue
      seen.add(rec.sourceRecordId)
      if (isViableRecord(rec)) all.push(rec)
    }
  }
  return { records: all, cost }
}
