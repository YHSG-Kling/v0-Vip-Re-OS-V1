/**
 * lib/content-intel/topic-bank.ts
 *
 * Query interface the autonomous content generators (podcast, newsletter,
 * blog) use to pull value-first topics from content_topic_bank. Returns
 * the freshest, highest-engagement topics for a brokerage, mixing
 * brokerage-specific topics with the platform-wide bank. The generators
 * pass the result into the AI Gateway prompt as the LEAD content; the
 * agent's listings/closings fold in as supporting 20%.
 *
 * Picking strategy:
 *   1. Brokerage-specific topics get a +15 score boost (they have local
 *      relevance the platform-wide bank can't match).
 *   2. Fresh (within 7 days) topics get a +10 boost.
 *   3. Topics in 'used' status are filtered out — we don't repeat last
 *      week's lead. The cron flips 'fresh' → 'used' when the topic seeds
 *      a generated podcast or newsletter video.
 *   4. Category filter is honored when supplied (so a podcast can ask for
 *      'finance,buyer_advice' topics while skipping 'home_improvement').
 */
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { refurbishTriggerKindForTopicSource, topicServesConsumerPool } from "./topic-intake"

export interface TopicCandidate {
  id:               string
  topic_title:      string
  value_angle:      string | null
  source_url:       string | null
  categories:       string[]
  engagement_score: number
  topic_posted_at:  string | null
  is_brokerage_local: boolean
  /** When set + matched against the recipient's location, the picker
   *  applied a +20 score boost (Wave 18 location-aware boost). */
  geo_match:        boolean
  /** WAVE 154 (lane 154G1 — directive G3): the row's OWN evidence, so a consumer can show what the number is (or "unknown").
   *  measured / proxy / unknown from THE ONE intake (raw_data.evidence); null for a row filed before the intake existed. */
  evidence_kind?:   "measured" | "proxy" | "unknown" | null
  /** The metric behind engagement_score (e.g. exa_search_relevance, priority_from_internal_count); null = not labeled. */
  evidence_metric?: string | null
  rights?:          string | null
  /** Distinct observations behind the topic (a repeated article counts once). */
  independent_observations?: number | null
  source_kind?:     string | null
  /** The Refurbish trigger this topic can offer (lib/content-intel/topic-intake.ts refurbishTriggerKindForTopicSource). */
  refurbish_trigger_kind?: string | null
}

/**
 * THE PICKER'S ORDERING POLICY, said plainly (wave 154, lane 154G1 — directive G3 "no invented universal scoring constants").
 * These lifts are a PRODUCT ORDERING CHOICE made in waves 18–82 (local before national, recent before old, the recipient's
 * place before elsewhere, in-season before off-season) — none is a measurement and none is presented as one. What IS
 * evidence enters as the row carries it: engagement_score is each row's own labeled 0–100 evidence (raw_data.evidence — a
 * proxy or a measure, or 0 when unknown, which then lifts nothing), and performance_score (0–30) is MEASURED from this
 * tenant's own outcomes by lib/content-intel/performance-aggregator.ts. The office claim ledger removes what this office
 * already published (difference from the tenant's own inventory); rights and freshness were enforced at intake.
 */
const PICKER_POLICY = Object.freeze({
  /** a topic filed for THIS brokerage over the platform-wide bank */
  tenantLocalLift: 15,
  /** a source published within freshWindowDays */
  freshLift: 10,
  freshWindowDays: 7,
  /** per day the ingest crons stopped re-observing it past freshWindowDays, capped (mirrors freshLift) */
  staleDecayPerDay: 2,
  staleDecayCap: 10,
  /** the topic's geo_relevance names the recipient's city / state / ZIP */
  geoMatchLift: 20,
  /** an undated topic with no scrape date is treated as this many days old (a stated assumption, not a measurement) */
  undatedAgeDays: 14,
  /** fewer persona samples than this and the persona score is noise (read-time re-check of the aggregator's gate) */
  minReliablePersonaSamples: 5,
})

/**
 * How long an office's claim on a topic holds. Long enough that two agents
 * working the same week cannot both take it; short enough that a genuinely
 * evergreen topic returns to the pool rather than being burned forever.
 */
export const OFFICE_CLAIM_WINDOW_DAYS = 30

/** Wave 82C — the lift an in-season topic gets (below the +10 fresh / +15 local /
 *  +20 geo boosts: the season nudges ties, it never outranks a local story). */
export const SEASONAL_BOOST = 8 // part of PICKER_POLICY below: an ordering choice, not a measurement

export interface RecipientLocation {
  city?:     string | null
  state?:    string | null
  zip_code?: string | null
}

export async function pickTopics(args: {
  brokerageId:   string
  /** Filter by at least one of these categories. */
  categoriesAny?: string[]
  /** How many topics to return. The podcast wants 4-6, newsletter 2-3. */
  limit?:        number
  /** When true, automatically flip the returned topics to status='used'
   *  so a concurrent generator picks different topics. */
  markUsed?:     boolean
  /** Optional recipient location — when supplied, the picker applies a +20
   *  score boost to topics whose geo_relevance jsonb matches. Wave 18
   *  per-recipient localization. */
  recipientLocation?: RecipientLocation | null
  /** Wave 23 — optional persona key. When supplied, the picker prefers the
   *  per-(topic, persona) performance_score from
   *  content_asset_persona_performance (the persona that opened/clicked
   *  this topic's prior assets) over the global performance_score. Falls
   *  back to the global score for topics with no per-persona row OR with
   *  fewer than MIN_SAMPLES backing (suppressed during aggregation).
   *  Passed by the AI section author when authoring persona-targeted
   *  newsletter sections (Wave 20's segmentable audience path). */
  recipientPersona?: string | null
  /** Wave 26 — generalized asset attribution. When `recipientPersona` is
   *  set, the picker reads per-persona scores scoped to THIS asset type
   *  (a topic that scored hard with FTB in newsletter may score
   *  differently for podcast/listing-promo). Defaults to
   *  'newsletter_campaign' so existing callers keep prior behavior. */
  assetType?: string
  /** agents.id of whoever is generating. Recorded on the claim so the office
   *  can see WHICH agent took a topic, not merely that someone did. */
  agentId?: string | null
  /** Wave 82C — SEASONALITY. Categories in season right now (lib/video/topic-video.ts
   *  seasonalCategories): a topic overlapping them gets SEASONAL_BOOST. A lift, never a
   *  filter — an off-season topic that is winning still surfaces. */
  boostCategories?: string[]
  /** Wave 142 (lane 142E): the client seam — a caller that already holds the verified client its sweep runs
   *  on (the lead-magnet suggestion runner, an in-memory proof) passes it; default the service client. */
  client?: ReturnType<typeof createServiceClient>
}): Promise<TopicCandidate[]> {
  const svc   = args.client ?? createServiceClient()
  const limit = Math.min(args.limit ?? 6, 25)

  let q = svc.from("content_topic_bank")
    .select("id, brokerage_id, topic_title, value_angle, source_url, categories, engagement_score, performance_score, topic_posted_at, scraped_at, geo_relevance, raw_data, status, expires_at")
    .eq("status", "fresh")
    .gt("expires_at", new Date().toISOString())
    .or(`brokerage_id.is.null,brokerage_id.eq.${args.brokerageId}`)
    .order("engagement_score", { ascending: false })
    .limit(limit * 4) // overfetch so we can re-score in JS

  if (args.categoriesAny && args.categoriesAny.length > 0) {
    q = q.overlaps("categories", args.categoriesAny)
  }

  // READ THE REFUSAL (CLAUDE.md §3 — wave 145, lane 145G): a refused pool read used to be indistinguishable from an empty
  // bank, so every writer silently fell back to evergreen copy. It is said now; the fallback stays (a writer still writes).
  const { data, error: poolErr } = await q
  if (poolErr) console.error(`[topic-bank] content_topic_bank read REFUSED for ${args.brokerageId} — writers fall back to evergreen topics:`, poolErr.message)
  let rows = (data ?? []) as Array<{
    id:               string
    brokerage_id:     string | null
    topic_title:      string
    value_angle:      string | null
    source_url:       string | null
    categories:       string[]
    engagement_score: number
    performance_score: number
    topic_posted_at:  string | null
    /** Last time an ingest cron SAW this topic (every content-intel-* route
     *  re-stamps it on re-observation; promote-to-topic-bank stamps it at
     *  promotion). Distinct from topic_posted_at, which is when the SOURCE
     *  published it and never moves. */
    scraped_at:       string | null
    geo_relevance:    { cities?: string[]; states?: string[]; zip_codes?: string[] } | null
    raw_data:         { evidence?: { kind?: string; metric?: string | null } | null; intake?: { rights?: string; source_kind?: string } | null; independent_observations?: number } | null
  }>

  // ── A CIRCLE ADAPTATION BELONGS TO ITS MEMBER (wave 154, lane 154H2 — carrying lane 154G3's request) ──
  // lib/marketing/circle-tactics.ts files a member's adaptation of a shared tactic as a NEW topic whose raw_data.circle_adaptation
  // names the member (for_agent_id = agents.id, for_agent_user_id = users.id) and whose brand owner is that member. It is their
  // piece in their voice: another agent's picks skip it, and an asker with no agents.id cannot take it (fail closed).
  rows = rows.filter((r) => {
    const ad = (r.raw_data as { circle_adaptation?: { for_agent_id?: string | null } | null } | null)?.circle_adaptation
    if (!ad || typeof ad !== "object") return true
    return !!args.agentId && ad.for_agent_id === args.agentId
  })

  // ── THE PURPOSE GATE + THE TREND BAR (wave 159 round Z, lane ZD1 — PUNCHLIST P12 "check every pool consumer") ──
  // Every consumer writer reaches the pool through THIS picker, so the rule lives here once: the row must pass the ideation gate
  // (topic-intake.ts decideTopicUse — tenancy, deleted / superseded / expired, a Reddit thread's recorded agreement and retention,
  // personal details, rights) and a TREND must be actionable (a 2-thread competitor key such as "for sale by owner" stays
  // exploratory competitor intelligence and is never a writer's theme).
  const pickedAt = new Date()
  rows = rows.filter((r) => topicServesConsumerPool(r as never, { tenantId: args.brokerageId, now: pickedAt, categoriesAny: args.categoriesAny ?? null }).ok)

  // ── THE OFFICE CLAIM (m357) ────────────────────────────────────────────
  // Owner's rule: an agent in the same office cannot write an article from a
  // topic another agent there already took. The claim ledger for that already
  // existed — content_topic_uses records (topic, brokerage, asset) — and the
  // picker NEVER READ IT. The only de-duplication was
  // content_topic_bank.status='used', a flag on the topic ROW, which is wrong
  // in both directions: it does not know which office claimed the topic, and
  // for a PLATFORM-WIDE row (brokerage_id IS NULL, shared by every brokerage)
  // one office's use removed it from everyone else's pool permanently.
  //
  // Excluding on the ledger fixes both: the claim is per office, it expires,
  // and one brokerage can never drain another's bank.
  if (rows.length > 0) {
    const since = new Date(Date.now() - OFFICE_CLAIM_WINDOW_DAYS * 86_400_000).toISOString()
    const { data: claimed, error: claimErr } = await svc
      .from("content_topic_uses")
      .select("topic_id, agent_id, asset_type")
      .eq("brokerage_id", args.brokerageId)
      .gte("used_at", since)
      .in("topic_id", rows.map((r) => r.id))
    if (claimErr) {
      // Do NOT silently fall through to "nothing is claimed" — that is the
      // failure mode where two agents in one office publish the same article
      // and nobody can tell why. Say so, and keep the safer behaviour.
      console.error("[topic-bank] office claim lookup failed, topics may repeat:", claimErr.message)
    } else {
      // THE CLAIM SAYS WHO (m357), and this is where WHO is read. The owner's
      // rule is that ANOTHER agent in the office cannot take a topic this one
      // took. The asking agent's OWN claim on a DIFFERENT asset type is not
      // that conflict — it is the omnipresence fan-out (one topic → blog →
      // podcast → postcard by the same author) that lib/agents/marketing-agent.ts
      // explicitly asks for. Blocking it made an agent's own article poison
      // their own podcast for 30 days. Everything else still blocks: a claim
      // by another agent, a claim with no recorded agent (fail closed — an
      // anonymous claim is treated as someone else's), the same agent
      // repeating the same asset type, or an asker with no agents.id.
      const askerAgent    = args.agentId ?? null
      const askedAssetType = args.assetType ?? "newsletter_campaign"
      const taken = new Set<string>()
      for (const c of (claimed ?? []) as Array<{ topic_id: string; agent_id: string | null; asset_type: string | null }>) {
        const ownCrossFormat = askerAgent !== null && c.agent_id === askerAgent && c.asset_type !== askedAssetType
        if (!ownCrossFormat) taken.add(c.topic_id)
      }
      if (taken.size > 0) rows = rows.filter((r) => !taken.has(r.id))
    }
  }

  // Wave 23 — per-persona performance score lookup. ONE query over the
  // candidate set instead of per-topic round-trips inside the scoring map.
  // Falls back to the global performance_score for topics with no row.
  //
  // Code-review pass 2 — re-check persona_samples_count >= MIN_SAMPLES at
  // READ time (aggregator already gates at WRITE time, but stale rows from
  // prior aggregator runs OR rows whose underlying sample count later
  // shrinks below the floor would otherwise outrank reliable global
  // scores). Keeps the picker's reliability contract independent of
  // aggregator history.
  const MIN_RELIABLE_SAMPLES = PICKER_POLICY.minReliablePersonaSamples
  const personaPerfMap = new Map<string, number>()
  if (args.recipientPersona && rows.length > 0) {
    try {
      const { data: personaPerf } = await svc
        .from("content_asset_persona_performance")
        .select("topic_id, performance_score, persona_samples_count")
        .eq("persona", args.recipientPersona)
        .eq("asset_type", args.assetType ?? "newsletter_campaign")
        .gte("persona_samples_count", MIN_RELIABLE_SAMPLES)
        .in("topic_id", rows.map((r) => r.id))
      for (const r of (personaPerf ?? []) as Array<{ topic_id: string; performance_score: number; persona_samples_count: number }>) {
        personaPerfMap.set(r.topic_id, r.performance_score)
      }
    } catch (e) {
      console.error("[topic-bank] persona perf lookup failed:", (e as Error).message)
    }
  }

  const now = Date.now()
  const scored = rows.map((r) => {
    const isLocal = r.brokerage_id !== null
    // FRESHNESS DECAY, on the column that actually moves. topic_posted_at is
    // the source's publish date and never changes; scraped_at is the last time
    // an ingest cron re-confirmed the topic was still surfacing. A topic the
    // crons stopped seeing a week ago is a conversation that ended, however
    // recent its original post — so the scrape age decays the score (2 pts per
    // day past 7, capped at −10, mirroring the +10 fresh boost). scraped_at is
    // also the fallback age when the source gave no publish date: the old
    // hardcoded 14 assumed every undated topic was stale.
    const scrapeAgeDays = r.scraped_at ? Math.max(0, (now - Date.parse(r.scraped_at)) / 86_400_000) : null
    const ageDays = r.topic_posted_at
      ? Math.max(0, (now - Date.parse(r.topic_posted_at)) / 86_400_000)
      : (scrapeAgeDays ?? PICKER_POLICY.undatedAgeDays)
    const localBoost = isLocal ? PICKER_POLICY.tenantLocalLift : 0
    const freshBoost = ageDays <= PICKER_POLICY.freshWindowDays ? PICKER_POLICY.freshLift : 0
    const staleDecay = scrapeAgeDays !== null && scrapeAgeDays > PICKER_POLICY.freshWindowDays
      ? -Math.min(PICKER_POLICY.staleDecayCap, Math.round((scrapeAgeDays - PICKER_POLICY.freshWindowDays) * PICKER_POLICY.staleDecayPerDay))
      : 0
    const geoMatch   = matchesGeo(r.geo_relevance, args.recipientLocation)
    const geoBoost   = geoMatch ? PICKER_POLICY.geoMatchLift : 0
    // Wave 19 — performance feedback loop. content_topic_uses → engagement
    // signals → aggregator → performance_score (0..30). Winning topics
    // compound; flops decay.
    // Wave 23 — when a recipient persona is supplied AND we have a
    // per-(topic, persona) score with enough samples (sample-count gate
    // happens at aggregator write-time — missing row = noise = use global),
    // use the persona-specific score instead of the global. Same 0..30
    // scale so the rest of the math is unchanged.
    const perfBoost = (args.recipientPersona && personaPerfMap.has(r.id))
      ? personaPerfMap.get(r.id)!
      : (r.performance_score ?? 0)
    const seasonal = (args.boostCategories ?? []).length > 0 && (r.categories ?? []).some((c) => (args.boostCategories ?? []).includes(c))
    const seasonBoost = seasonal ? SEASONAL_BOOST : 0
    return {
      ...r,
      adjusted_score: r.engagement_score + localBoost + freshBoost + staleDecay + geoBoost + perfBoost + seasonBoost,
      is_brokerage_local: isLocal,
      geo_match: geoMatch,
    }
  })
  .sort((a, b) => b.adjusted_score - a.adjusted_score)
  .slice(0, limit)

  if (args.markUsed && scored.length > 0) {
    // CLAIM, DON'T CONSUME. Flipping status='used' on a PLATFORM-WIDE row
    // (brokerage_id IS NULL) took the topic away from every other brokerage
    // forever — a shared bank drained by whoever asked first. Only a row this
    // brokerage OWNS may be retired outright; a shared one is claimed in the
    // office-scoped ledger, which is what the exclusion above reads.
    const ownRows = scored.filter((t) => t.brokerage_id === args.brokerageId).map((t) => t.id)
    if (ownRows.length > 0) {
      const { error } = await svc.from("content_topic_bank")
        .update({ status: "used" })
        .in("id", ownRows)
        .eq("brokerage_id", args.brokerageId)
      if (error) console.error("[topic-bank] markUsed failed:", error.message)
    }
    const { logTopicUses } = await import("./performance-aggregator")
    await logTopicUses({
      topicIds:    scored.map((t) => t.id),
      brokerageId: args.brokerageId,
      assetType:   (args.assetType ?? "newsletter_campaign") as never,
      agentId:     args.agentId ?? null,
    })
  }

  return scored.map((s) => ({
    id:                 s.id,
    topic_title:        s.topic_title,
    value_angle:        s.value_angle,
    source_url:         s.source_url,
    categories:         s.categories,
    engagement_score:   s.engagement_score,
    topic_posted_at:    s.topic_posted_at,
    is_brokerage_local: s.is_brokerage_local,
    geo_match:          s.geo_match,
    ...evidenceOfRow(s.raw_data),
  }))
}

/** The row's own evidence fields for a candidate (null where the row predates THE ONE intake — never a guess). */
function evidenceOfRow(raw: { evidence?: { kind?: string; metric?: string | null } | null; intake?: { rights?: string; source_kind?: string } | null; independent_observations?: number } | null): Pick<TopicCandidate, "evidence_kind" | "evidence_metric" | "rights" | "independent_observations" | "source_kind" | "refurbish_trigger_kind"> {
  const k = raw?.evidence?.kind
  const sourceKind = raw?.intake?.source_kind ?? null
  return {
    evidence_kind: k === "measured" || k === "proxy" || k === "unknown" ? k : null,
    evidence_metric: raw?.evidence?.metric ?? null,
    rights: raw?.intake?.rights ?? null,
    independent_observations: typeof raw?.independent_observations === "number" ? raw.independent_observations : null,
    source_kind: sourceKind,
    refurbish_trigger_kind: refurbishTriggerKindForTopicSource(sourceKind),
  }
}

/** Does the topic's geo_relevance match the recipient's location?
 *  Geo-tagged topics that DON'T match still pass (returns false here just
 *  to deny the boost) — they're not excluded, just not boosted. The picker
 *  treats geo as a positive lift, not an exclusion filter (a Miami subscriber
 *  is fine receiving a "national rate news" topic; they just get a Miami-
 *  specific one first when available). */
function matchesGeo(
  geo: { cities?: string[]; states?: string[]; zip_codes?: string[] } | null,
  loc: RecipientLocation | null | undefined,
): boolean {
  if (!geo || !loc) return false
  const city  = (loc.city  ?? "").trim().toLowerCase()
  const state = (loc.state ?? "").trim().toUpperCase()
  const zip   = (loc.zip_code ?? "").trim()
  if ((geo.cities ?? []).some((c) => c.trim().toLowerCase() === city && city !== "")) return true
  if ((geo.states ?? []).some((s) => s.trim().toUpperCase() === state && state !== "")) return true
  if ((geo.zip_codes ?? []).some((z) => z.trim() === zip && zip !== "")) return true
  return false
}

/**
 * Render a topic list for inclusion in an AI Gateway prompt. Each topic is
 * the LEAD value the generator should build around; the agent's listings
 * fold in as supporting context only.
 */
export function renderTopicsForPrompt(topics: TopicCandidate[]): string {
  if (topics.length === 0) {
    return "(no topics in bank — fall back to evergreen real-estate education: closing-cost basics, home-inspection tips, mortgage-rate context)"
  }
  return topics.map((t, i) =>
    `${i + 1}. ${t.topic_title}` +
    (t.value_angle ? `\n   Angle: ${t.value_angle}` : "") +
    (t.categories.length > 0 ? `\n   Tags: ${t.categories.join(", ")}` : "") +
    (t.is_brokerage_local ? `\n   (LOCAL TO THIS BROKERAGE)` : "") +
    // Wave 144 (lane 144G): a VERIFIED LOCAL FACT (lib/content-intel/local-intel.ts) carries its
    // source — the writer credits and links it and never copies the publisher's text.
    (t.categories.includes("local_intel") && t.source_url ? `\n   Source (credit + link, never copy): ${t.source_url}` : "")
  ).join("\n\n")
}
