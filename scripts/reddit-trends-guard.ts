#!/usr/bin/env tsx
/**
 * scripts/reddit-trends-guard.ts — REDDIT TRENDS for competitors and real estate (owner, 2026-12-11: "we can use this github idea
 * [k5rs4n/reddit-trends-tracker] and instead of tracking ai, track competitors/real estate, etc.").
 *
 *   R1  the labels: competitorKeysOf names the brands a thread names (portals, iBuyers, brokerages, FSBO) and nothing for a thread
 *       that names none; "open door policy" is not Opendoor
 *   R2  the producer (topic-themes.ts redditTrendThemes): a competitor named in ≥ 2 threads this week is a theme, one thread is
 *       not; a real-estate theme RISING (≥ 3 this week and ≥ 1.5× last week, or new) is a theme, a flat one is not; rows outside
 *       the two windows are dropped and counted; the theme carries counts, subreddits and public engagement — never a thread's
 *       words — and its angle forbids disparaging any company
 *   R3  behavioural: the ONE topic-intelligence pass (runTopicIntelligencePass) reads the Reddit rows the gated read filed (this
 *       tenant's and the platform's shared pool, never another tenant's) and files the trend themes through the ONE intake
 *   R4  structural, on STRIPPED source with a positive control: the Reddit cron tags each thread with competitor_keys from the
 *       fenced text at read time; the trends add no Reddit request (no fetch, no reddit-scraper import, in the producer or the pass)
 *
 * Behavioural over scripts/in-memory-supabase.ts with the real modules. RED AT BASE: the producer and the labels do not exist
 * there (the import fails → REDDIT_TRENDS_FAIL). Last line REDDIT_TRENDS_PASS n/0 or REDDIT_TRENDS_FAIL.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"

let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; console.log(`  ✗ ${name}`); if (detail !== undefined) console.log(`      ${JSON.stringify(detail).slice(0, 600)}`) }
}
const code = (f: string) => blankStrings(stripComments(readFileSync(join(process.cwd(), f), "utf8")))

;(async () => {
  let T: any, TI: any
  try {
    T = await import("../lib/content-intel/topic-themes")
    TI = await import("../lib/content-intel/topic-intelligence")
  } catch (e) { check("the modules load", false, (e as Error).message) }
  if (!T?.redditTrendThemes || !T?.competitorKeysOf) { check("topic-themes exports redditTrendThemes and competitorKeysOf", false); console.log("REDDIT_TRENDS_FAIL"); process.exit(1) }

  console.log("\n[R1 · labels]")
  const keys = (s: string) => T.competitorKeysOf({ text: s }) as string[]
  check("R1 a thread naming Zillow's Zestimate, Opendoor and a flat-fee MLS listing is labelled zillow, opendoor, flat_fee",
    JSON.stringify(keys("Is the Zestimate ever right? Opendoor offered us less than a flat-fee MLS listing would net.").sort()) === JSON.stringify(["flat_fee", "opendoor", "zillow"]))
  check("R1 a thread naming no brand gets no label; \"open door policy\" is not Opendoor", keys("How long should we wait before listing after the roof is replaced?").length === 0 && keys("Our HOA has an open door policy").length === 0)

  console.log("\n[R2 · the producer]")
  const NOW = new Date("2026-12-11T12:00:00Z")
  const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString()
  const row = (d: number, raw: Record<string, unknown>, n = 0) => ({ topic_posted_at: ago(d), source_url: `https://www.reddit.com/r/RealEstate/comments/t${d}_${n}/x/`, raw_data: { subreddit: "RealEstate", evidence: { value: 40 }, ...raw } })
  const rows = [
    row(1, { competitor_keys: ["zillow"], theme_keys: ["pricing"] }, 1), row(2, { competitor_keys: ["zillow"], theme_keys: ["pricing"] }, 2),
    row(3, { competitor_keys: ["redfin"], theme_keys: ["pricing"] }, 3),                       // Redfin: one thread → quiet
    row(1, { theme_keys: ["flood_insurance"] }, 4), row(2, { theme_keys: ["flood_insurance"] }, 5), row(4, { theme_keys: ["flood_insurance"] }, 6),
    row(9, { theme_keys: ["flood_insurance"] }, 7),                                             // flood: 3 now vs 1 before → rising
    row(10, { theme_keys: ["pricing"] }, 8), row(11, { theme_keys: ["pricing"] }, 9), row(12, { theme_keys: ["pricing"] }, 10), // pricing: 3 vs 3 → flat
    row(20, { theme_keys: ["pricing"], competitor_keys: ["zillow"] }, 11),                      // outside both windows
    { topic_posted_at: null, source_url: null, raw_data: { theme_keys: ["pricing"] } },
  ]
  const r = T.redditTrendThemes(rows, NOW)
  const titles = r.themes.map((t: any) => t.title)
  const z = r.themes.find((t: any) => /^Zillow/.test(t.title))
  const fl = r.themes.find((t: any) => /flood insurance/.test(t.title))
  check("R2 Zillow (2 threads this week) is a competitor theme; Redfin (1) is not", !!z && !titles.some((t: string) => /Redfin/.test(t)), titles)
  check("R2 flood insurance (3 this week, 1 last week) is RISING; pricing (3 against 3) is not", !!fl && !titles.some((t: string) => /pricing/i.test(t)), titles)
  check("R2 the evidence is counts, subreddits and public engagement — Zillow: 2 this window, 0 prior; flood: 3 and 1; community_interest, theme only",
    z?.evidence?.engagement?.metrics?.threads_this_window === 2 && fl?.evidence?.engagement?.metrics?.threads_prior_window === 1 && fl?.evidence?.engagement?.metrics?.threads_this_window === 3
      && r.themes.every((t: any) => t.evidence.source_class === "community_interest" && t.evidence.theme_only === true && t.evidence.private_metrics === false && /^reddit_trend:/.test(t.evidence.theme_key)), r.themes.map((t: any) => t.evidence.engagement))
  check("R2 rows outside the two windows and rows with no date are dropped and counted", (r.dropped.outside_window ?? 0) === 1 && (r.dropped.no_posted_at ?? 0) === 1, r.dropped)
  check("R2 a competitor theme's angle forbids disparaging or misstating any company", !!z && /Never disparage, misstate or mock any company/.test(z.valueAngle))
  // DG-06 (review 2026-12-11): a thread deleted or removed at Reddit, or past its licence's retention, leaves the count.
  const opendoor = (d: number, n: number, over: Record<string, unknown> = {}) => ({ ...row(d, { competitor_keys: ["opendoor"] }, 100 + n), ...over })
  const gone = [
    opendoor(1, 1, { status: "rejected" }), opendoor(2, 2, { status: "stale" }),
    opendoor(1, 3, { status: "used", raw_data: { competitor_keys: ["opendoor"], provenance: [], source_removals: [{ disposition: "deleted" }] } }),
    opendoor(2, 4, { expires_at: ago(0.5) }),
  ]
  const rGone = T.redditTrendThemes([...rows, ...gone], NOW)
  check("R2 NEGATIVE threads rejected or stale at source, a `used` row whose provenance a removal emptied, and a row past its retention are NOT counted: four such Opendoor threads make no theme",
    !rGone.themes.some((t: any) => /Opendoor/.test(t.title)) && (rGone.dropped.removed_at_source ?? 0) === 3 && (rGone.dropped.past_retention ?? 0) === 1, { titles: rGone.themes.map((t: any) => t.title), dropped: rGone.dropped })
  const kept = [opendoor(1, 5, { status: "new", expires_at: ago(-3) }), opendoor(2, 6, { status: "used", raw_data: { competitor_keys: ["opendoor"], provenance: [{ urls: ["https://x"] }], source_removals: [{ disposition: "deleted" }] } })]
  check("R2 POSITIVE CONTROL two live Opendoor threads (one inside its retention, one `used` row that still has a source after a removal) DO make the theme",
    T.redditTrendThemes([...rows, ...kept], NOW).themes.some((t: any) => /^Opendoor/.test(t.title)))

  console.log("\n[R3 · the one pass files them]")
  const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002"
  // Wave 159 round Z (lane ZD1, gate Z13): each thread is filed the way the licensed cron files it — with the agreement it rode on
  // (raw_data.data_license); the pass now leaves out a thread with no recorded agreement or past its retention (counted in dropped).
  const bank = (brokerage_id: string | null, d: number, ck: string[], n: number): Row => ({ id: `r-${brokerage_id ?? "p"}-${n}`, source_id: "reddit-src", brokerage_id, topic_title: "reworded", topic_posted_at: ago(d), source_url: `https://www.reddit.com/r/RealEstate/comments/${brokerage_id ?? "p"}${n}/x/`, expires_at: ago(-30), status: "fresh", categories: [], raw_data: { intake: { source_kind: "reddit_thread", first_observed_at: ago(d) }, data_license: { license_id: "lic-r3", retention_days: 30 }, competitor_keys: ck, theme_keys: [], subreddit: "RealEstate", evidence: { value: 10 } } })
  // Opendoor: one thread in A's own pool + one in the platform's shared pool = 2 → a theme for A. Offerpad: two threads in B's pool only → never A's.
  const db = memSupabase({ content_topic_sources: [], content_topic_bank: [bank(A, 1, ["opendoor"], 1), bank(null, 2, ["opendoor"], 2), bank(B, 1, ["offerpad"], 3), bank(B, 2, ["offerpad"], 4)] })
  const res = await TI.runTopicIntelligencePass(db, A, { now: NOW, maxIdeas: 0 })
  const filed = (db as any).tables.content_topic_bank.filter((x: Row) => x.brokerage_id === A && x.raw_data?.intake?.source_kind === "topic_intelligence")
  const filedTitles = filed.map((x: Row) => x.topic_title)
  check("R3 the pass files Opendoor for A (A's thread + the platform's shared pool) through the ONE intake", filedTitles.some((t: string) => /^Opendoor/.test(t)), { filedTitles, errors: res.errors, dropped: res.dropped, inserted: res.inserted, bank: (db as any).tables.content_topic_bank.map((x: Row) => [x.brokerage_id, x.raw_data?.intake?.source_kind, x.topic_title]) })
  check("R3 another tenant's Reddit threads never reach A (Offerpad is B's alone)", !filedTitles.some((t: string) => /Offerpad/.test(t)), filedTitles)

  console.log("\n[R4 · structure]")
  const cron = code("app/api/cron/content-intel-reddit/route.ts")
  check("R4 the Reddit cron labels each thread from the fenced text at read time (competitor_keys: competitorKeysOf(fenced))", /competitor_keys:\s*competitorKeysOf\(\s*fenced\s*\)/.test(cron))
  const trendSrc = (() => { const s = code("lib/content-intel/topic-themes.ts"); const i = s.indexOf("export function redditTrendThemes"); return i < 0 ? "" : s.slice(i, s.indexOf("\n}\n", i)) })()
  const passSrc = code("lib/content-intel/topic-intelligence.ts")
  const noRequest = (s: string) => !/\bfetch\s*\(|reddit-scraper|readRedditTopThreads|authorizeRedditCall/.test(s)
  check("R4 the trends make no Reddit request: the producer and the pass call no fetch and import no Reddit reader", trendSrc.length > 200 && noRequest(trendSrc) && noRequest(passSrc))
  check("R4 [control] the finder flags a planted Reddit read and a fetch, and not a comment naming one", !noRequest(`await readRedditTopThreads({})`) && !noRequest(`const r = await fetch(u)`) && noRequest(code("scripts/strip-comments.ts").slice(0, 0) + blankStrings(stripComments("// readRedditTopThreads is not called here\nconst a = 1"))))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed ? "REDDIT_TRENDS_FAIL" : `REDDIT_TRENDS_PASS ${passed}/0`)
  process.exit(failed ? 1 : 0)
})().catch((e) => { console.error(e); console.log("REDDIT_TRENDS_FAIL"); process.exit(1) })
