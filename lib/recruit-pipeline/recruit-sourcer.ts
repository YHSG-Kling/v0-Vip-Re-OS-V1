// lib/recruit-pipeline/recruit-sourcer.ts
// Sources platform-owned raw recruiting prospects (agents/teams looking to
// switch brokerages) into raw_recruit_prospects. One signal family:
//   Social/forum intent — agent communities (e.g. Reddit r/realtors) where agents
//   express dissatisfaction or intent to switch, via Apify.
// (The brokerage-review ZenRows scrape is retired — tombstone in sourceRecruitProspects.)
//
// Records are PLATFORM-OWNED: brokerage_id is left NULL and only market_id (the
// active-subscriber territory) is set. The owning brokerage is resolved at
// promotion (lib/recruit-pipeline/recruit-processor.ts) from the market's state.
//
// Identity is frequently partial in these public sources; the recruit promotion
// gate (full name + email-or-current-brokerage) filters non-viable signals, so
// this stage captures broadly and lets the gate decide.

import type { SupabaseClient } from "@supabase/supabase-js"

const SWITCH_INTENT_TERMS = [
  "thinking of switching brokerage",
  "leaving my brokerage",
  "best brokerage to switch to",
  "unhappy with my broker",
  "low commission split",
  "switching brokerages",
  "new brokerage recommendations",
]

export interface RecruitSourceParams {
  supabase: SupabaseClient
  marketId: string
  /** Market state used for license-territory matching at promotion. */
  state: string | null
  /** Agent-focused subreddits to scan for switch intent. */
  subreddits?: string[]
  /**
   * Wave 106E — the APPROVED recruiting missions' targeting (lib/kernel/missions.ts
   * recruitingTargetingFor: territory + specialization of every ACTIVE recruiting mission). Widens
   * the intent terms with "<specialization> listing agent <territory>" and stamps the match on the
   * preview so the promotion carries which need it serves. Absent / empty = the base terms only.
   */
  targeting?: Array<{ missionId: string; territory: string; specialization: string }>
  /** Y10 (DG-06): the platform's Reddit authorization record, pre-read (read on demand when absent). */
  redditPlatform?: { licenses: any[]; readError: string | null }
}

/** PURE: the search terms a targeting set adds to the base switch-intent terms. */
export function targetingSearchTerms(targeting: RecruitSourceParams["targeting"]): string[] {
  const out: string[] = []
  for (const t of targeting ?? []) {
    const terr = t.territory.trim().toLowerCase(), spec = t.specialization.trim().toLowerCase()
    if (!terr || terr === "unassigned") { if (spec) out.push(`${spec} listing agent`); continue }
    out.push(`${spec} listing agent ${terr}`, `listing agent ${terr}`)
  }
  return [...new Set(out)]
}

export interface RecruitSourceResult {
  inserted: number
  scanned: number
  errors: string[]
}

async function insertRawRecruit(
  supabase: SupabaseClient,
  row: {
    marketId: string
    source: string
    sourceRecordId: string
    rawData: Record<string, unknown>
    preview: Record<string, unknown>
  },
): Promise<boolean> {
  const { error } = await supabase.from("raw_recruit_prospects").insert({
    // Platform-owned: no brokerage_id until promotion. market_id carries the
    // active-subscriber territory this prospect was sourced for.
    brokerage_id: null,
    market_id: row.marketId,
    source: row.source,
    source_record_id: row.sourceRecordId,
    raw_data: row.rawData,
    normalized_preview: row.preview,
    processing_status: "pending",
  })
  // 23505 = unique_violation on (source, source_record_id) — already captured.
  if (error?.code === "23505") return false
  if (error) return false
  return true
}

export async function sourceRecruitProspects(params: RecruitSourceParams): Promise<RecruitSourceResult> {
  const result: RecruitSourceResult = { inserted: 0, scanned: 0, errors: [] }

  // ── Social/forum agent-switch intent (Reddit agent communities) ─────────
  const subreddits = params.subreddits?.length ? params.subreddits : ["realtors", "RealEstate"]
  // 106E: an approved recruiting mission's targeting is a search criterion, not a second scraper.
  const targetingTerms = targetingSearchTerms(params.targeting)
  const terms = [...SWITCH_INTENT_TERMS, ...targetingTerms]
  const targetingMatch = (text: string) => (params.targeting ?? []).find((t) => {
    const terr = t.territory.trim().toLowerCase()
    return (terr && terr !== "unassigned" && text.includes(terr)) || text.includes(`${t.specialization.trim().toLowerCase()} listing agent`)
  }) ?? null
  try {
    // WAVE 159 ROUND Y (lane Y10 — owner ruling DG-06; the integrator: "ZERO automated Reddit calls and no handle→person
    // resolution"): THE PLATFORM'S REDDIT AUTHORIZATION first (lib/content-intel/reddit-scraper.ts decideRedditAccess — purpose
    // "Agent recruiting signals", the post-search endpoint). A community the recorded, co-signed agreement does not cover is never
    // searched; none covered = ZERO calls and the refusal is named. The author handle is never kept (below).
    // Wave 159 round Y review (B3): authorizeRedditCall (license + rate slot), never the pure decideRedditAccess alone.
    const { loadRedditLicenseState, authorizeRedditCall } = await import("@/lib/content-intel/reddit-scraper")
    const platformState = params.redditPlatform ?? await loadRedditLicenseState()
    const decisions: Array<{ s: string; d: Awaited<ReturnType<typeof authorizeRedditCall>> }> = []
    for (const s of subreddits) decisions.push({ s, d: await authorizeRedditCall({ state: platformState as never, now: new Date(), endpoint: "subreddit_post_search", purpose: "recruit_signal", subreddit: s }) })
    const covered = decisions.filter((x) => x.d.allowed).map((x) => x.s)
    const firstRefusal = decisions.find((x) => !x.d.allowed)?.d
    if (covered.length === 0) {
      result.errors.push(`reddit_agent_switch held: ${firstRefusal && !firstRefusal.allowed ? firstRefusal.reason : "no community to search"}`)
      return result
    }
    const { scrapeRedditPosts } = await import("@/lib/external/apify-client")
    const reddit = await scrapeRedditPosts({
      subreddits: covered,
      keywords: terms,
      limit: 50,
    }).catch(() => ({ posts: [] as Array<Record<string, any>> }))

    for (const post of reddit.posts ?? []) {
      result.scanned++
      const text = `${post.title ?? ""} ${post.body ?? ""}`.toLowerCase()
      const matched = terms.find((t) => text.includes(t))
      if (!matched) continue
      const targeted = targetingMatch(text)
      // Y10 (DG-06): the post's author fields are dropped before anything is stored — no handle, no person.
      const { withoutRedditAuthor } = await import("@/lib/lead-pipeline/social-sourcer")
      const ok = await insertRawRecruit(params.supabase, {
        marketId: params.marketId,
        source: "reddit_agent_switch",
        sourceRecordId: `reddit-recruit-${post.post_id ?? post.url ?? `${Date.now()}-${Math.random()}`}`,
        rawData: { post: withoutRedditAuthor(post), matched_term: matched },
        preview: {
          // Reddit handles are usually pseudonymous — name/email rarely present,
          // so most of these are filtered by the promotion identity gate.
          firstName: null,
          lastName: null,
          state: params.state,
          currentBrokerage: null,
          switchSignal: matched,
          // Y10 (DG-06): a Reddit handle is never kept as a person's identity.
          handle: null,
          sourceUrl: post.url ?? null,
          // 106E: which approved recruiting mission (territory + specialization) this signal serves.
          targeting: targeted ? { missionId: targeted.missionId, territory: targeted.territory, specialization: targeted.specialization } : null,
        },
      })
      if (ok) result.inserted++
    }
  } catch (err) {
    result.errors.push(`reddit_agent_switch: ${err instanceof Error ? err.message : String(err)}`)
  }

  // TOMBSTONE (wave 153, lane 153T — owner ruling B3; CLAUDE.md §1): a "Job-board / brokerage-review" section scraped each
  // `reviewUrls` page through the ZenRows transport DIRECTLY (no purpose, robots, terms or spend checkpoint) and wrote a
  // raw_recruit_prospects row carrying NO person (first/last name null). B3 limits Zyte / ZenRows to public real-estate-need
  // chatter and FSBO; agent recruiting is neither. Its only caller passed `brokerage_review_urls`, a key no
  // lead_scraping_motivated_params column carries, so it never ran. Survivor: the Reddit switch-intent lane above (this file,
  // recruit-sourcer.ts:91, Apify). (Wave 159 round Y, Y10 — DG-06: that lane no longer keeps the author handle; a Reddit switch
  // signal is an anonymous market signal, and the promotion identity gate refuses it by design.)
  return result
}
