/**
 * app/api/cron/content-intel-reddit/route.ts
 *
 * Wave 16 — daily Reddit content-intelligence scrape. Iterates every active
 * content_topic_sources row of source_type='reddit' and refreshes the
 * content_topic_bank with the week's top threads.
 *
 * Daily 06:00 UTC — fresh signal hits the bank before the podcast-weekly-auto
 * cron runs Wednesday + the newsletter-video-render cron runs every 5 min.
 *
 * WAVE 154 (lane 154C — owner R1 / R9): threads go through THE ONE intake (lib/content-intel/topic-intake.ts) as REWORDED
 * topics — the thread's own title and selftext are fenced, reworded in memory (lib/content-intel/public-chatter-topics.ts)
 * and discarded (this route used to store both verbatim). Upvotes + comments are MEASURED public counts in their own unit.
 *
 * WAVE 159 ROUND Y (lane Y10 — owner ruling DG-06, gate G159-N20): THE PLATFORM'S REDDIT AUTHORIZATION IS READ FIRST. With no
 * recorded, co-signed, in-force data agreement covering this endpoint and purpose (lib/content-intel/reddit-scraper.ts
 * decideRedditAccess) the run makes ZERO Reddit requests, reads no source row, and answers with the source that runs instead
 * (topic-themes.ts nextLegalTopicSource — the compliant alternate pipeline already wired in /api/cron/local-intel). A workspace's
 * own communities (its content_topic_sources rows) are read only INSIDE the agreement: a community it does not cover is held by
 * name. Every stored topic carries the agreement it rode on (raw_data.data_license) and expires no later than its retention; a
 * thread Reddit reports deleted, and a topic past the retention, is retired at the provenance and derived-topic level.
 *
 * Auth: CRON_SECRET.
 */
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { NextResponse, type NextRequest } from "next/server"
import { verifyCronAuth } from "@/lib/cron-auth"
import { decideCronRun } from "@/lib/kernel/cron-logging"
import { createServiceClient } from "@/lib/supabase/service"
import { readRedditTopThreads, loadRedditLicenseState, decideRedditAccess, propagateRedditDeletion, redditRetentionPolicy, sweepRedditSourcedRows, type RedditRetentionPolicy, type RedditWindow } from "@/lib/content-intel/reddit-scraper"
import { rowOwnerScope, rowOwnerBrokerageId, applyRowOwnerScope, type RowOwnerScope } from "@/lib/kernel/tenant-scope"
import { competitorKeysOf } from "@/lib/content-intel/topic-themes"

/** Why the platform owns a source row with no brokerage_id (lib/kernel/tenant-scope.ts rowOwnerScope's named branch). */
const PLATFORM_SOURCE = "a platform Reddit topic source (brokerage_id IS NULL) — the platform's own, shared topic pool"

export const dynamic = "force-dynamic"
export const maxDuration = 300
export const runtime = "nodejs"

interface SourceRow {
  id:            string
  source_config: { subreddit?: string; window?: RedditWindow }
  brokerage_id:  string | null
  label:         string | null
}

/**
 * Wave 159 round Y review (B3 / B5): THE RETENTION / DELETION SWEEP. Deletion is the fail-safe direction, so it does not wait for
 * collection to be allowed: a revoked, expired or not-covering agreement stops COLLECTING and starts DELETING. Retires the
 * Reddit-derived topics past the policy's cutoff (provenance and derived topic - propagateRedditDeletion) and deletes the
 * Reddit-sourced raw lead / recruit / prospect rows past it (sweepRedditSourcedRows). `deletion_overdue` is the agreement's
 * deletionPropagationHours read: the deadline has passed and the sweep left work (a refusal, or a full batch).
 */
async function runRetentionSweep(svc: ReturnType<typeof createServiceClient>, policy: RedditRetentionPolicy | null, now: Date) {
  if (!policy) return { skipped: "the agreement record is missing or could not be read, so no retention window is known - nothing was deleted" as const }
  let topicsRetired = 0
  const errors: string[] = []
  const BATCH = 200
  const { data: aged, error: agedErr } = await svc.from("content_topic_bank").select("id, source_url")
    .eq("raw_data->intake->>source_kind", "reddit_thread").lt("scraped_at", policy.cutoffIso).neq("status", "rejected").limit(BATCH)
  if (agedErr) { console.error("[content-intel-reddit] retention read refused:", agedErr.message); errors.push(`topic retention read: ${agedErr.message}`) }
  for (const url of new Set(((aged ?? []) as Array<{ source_url: string | null }>).map((r) => r.source_url).filter((u): u is string => !!u))) {
    const del = await propagateRedditDeletion(svc, { permalink: url })
    topicsRetired += del.retired
    if (!del.ok) errors.push(`topic deletion ${url}: ${del.errors.join("; ")}`)
  }
  const rows = await sweepRedditSourcedRows(svc, { cutoffIso: policy.cutoffIso })
  errors.push(...rows.errors)
  const batchFull = ((aged ?? []) as unknown[]).length >= BATCH
  const overdue = policy.deletionDueBy !== null && now.getTime() > Date.parse(policy.deletionDueBy) && (errors.length > 0 || batchFull)
  return { basis: policy.basis, retention_days: policy.retentionDays, topics_retired: topicsRetired, rows_deleted: rows.deleted, deletion_due_by: policy.deletionDueBy, deletion_overdue: overdue, errors }
}

/**
 * P20 (wave 159 round Z, lane ZD1) — THE MEASURED YIELD of each topic source kind over 60 days: topics filed (content_topic_bank, every
 * owner — counts only, no row leaves this function) and how many of them seeded a piece (content_topic_uses). Delivery is not read here
 * (it is per channel — topic-intelligence.ts deliveredTopicAssets), so `delivered` stays null and the ranking says "delivery not measured".
 * A refused read is said and the ladder's static order stands.
 */
async function measureTopicSourceKindYields(svc: ReturnType<typeof createServiceClient>, now: Date): Promise<{ kinds: Array<{ kind: string; filed: number; used: number; delivered: null }> | null; note: string }> {
  const since = new Date(now.getTime() - 60 * 86_400_000).toISOString()
  const { data: filed, error: fErr } = await svc.from("content_topic_bank").select("id, raw_data").gte("scraped_at", since).limit(2000)
  if (fErr) return { kinds: null, note: `yield unread: ${fErr.message}` }
  const rows = (filed ?? []) as Array<Record<string, unknown>>
  if (!rows.length) return { kinds: null, note: "no topic filed in 60 days to compare" }
  const kindOf = new Map<string, string>()
  for (const r of rows) { const k = (r.raw_data as { intake?: { source_kind?: unknown } } | null | undefined)?.intake?.source_kind; if (typeof r.id === "string" && typeof k === "string") kindOf.set(r.id, k) }
  const { data: uses, error: uErr } = await svc.from("content_topic_uses").select("topic_id").gte("used_at", since).in("topic_id", [...kindOf.keys()].slice(0, 1000))
  if (uErr) return { kinds: null, note: `yield unread: ${uErr.message}` }
  const usedIds = new Set(((uses ?? []) as Array<{ topic_id: string | null }>).map((u) => u.topic_id).filter((x): x is string => !!x))
  const by = new Map<string, { kind: string; filed: number; used: number; delivered: null }>()
  for (const [id, k] of kindOf) { const e = by.get(k) ?? { kind: k, filed: 0, used: 0, delivered: null }; e.filed++; if (usedIds.has(id)) e.used++; by.set(k, e) }
  return { kinds: [...by.values()], note: `${kindOf.size} topic(s) filed in 60 days` }
}

export async function GET(req: NextRequest) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const cronDoor = await decideCronRun({ cron_name: "content-intel-reddit", cron_path: "/app/api/cron/content-intel-reddit/route.ts" }) // cron decision door (155R1)
  if (cronDoor.held) return NextResponse.json({ success: true, held: true, decision: cronDoor.decision })

  const svc = createServiceClient()
  // N20 · THE PLATFORM AUTHORIZATION, before anything else is read: none recorded (or unreadable) = zero requests.
  const runStartedAt = new Date()
  const license = await loadRedditLicenseState(svc)
  const platformGate = decideRedditAccess(license, { now: runStartedAt, endpoint: "subreddit_top_listing", purpose: "topic_research", subreddit: null })
  if (!platformGate.allowed) {
    const { nextLegalTopicSource, topicSourceYieldsFromKinds, rankTopicSourcesByYield } = await import("@/lib/content-intel/topic-themes")
    // P20 (wave 159 round Z, lane ZD1): the source that runs instead is chosen by MEASURED yield (topics each running source filed in
    // 60 days, and how many seeded a piece) — counts only, platform-wide; too few to compare = the ladder's static order. Zero Reddit requests.
    const yields = await measureTopicSourceKindYields(svc, runStartedAt)
    const next = nextLegalTopicSource("reddit_public", yields.kinds ? topicSourceYieldsFromKinds(yields.kinds) : null)
    const yieldRank = yields.kinds ? rankTopicSourcesByYield(topicSourceYieldsFromKinds(yields.kinds)) : null
    // B5: collection is refused, DELETION is not - a revoked or expired agreement is when the sweep matters most.
    const retention = await runRetentionSweep(svc, redditRetentionPolicy(license, runStartedAt), runStartedAt)
    return NextResponse.json({
      success: true, held: true, requests: 0, sources_processed: 0, retention,
      authorization: { code: platformGate.code, reason: platformGate.reason },
      runs_instead: next ? { source: next.label, cron: next.cron, chosen_by: yieldRank?.choice?.key === next.key ? yieldRank.choice.why : `the ladder's order (${yields.note})` } : { source: platformGate.alternate, cron: null },
    })
  }
  const { data: sources, error } = await svc
    .from("content_topic_sources")
    .select("id, source_config, brokerage_id, label")
    .eq("source_type", "reddit")
    .eq("is_active", true)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const results: Array<{ source_id: string; subreddit: string; fetched: number; inserted: number; updated: number; excluded: number; held: number; deleted_at_source?: number; not_covered?: string; error?: string }> = []
  let requests = 0
  const { intakeTopicIdeas } = await import("@/lib/content-intel/topic-intake")
  const { deriveRewordedTopic, fenceUntrusted, observationDigest } = await import("@/lib/content-intel/public-chatter-topics")

  // ACTIVE-TERRITORY PRE-CHECK (wave 92, lane 92B — owner: "checking the active territories before
  // scrapping and pulling data will cutdown on runs"): a tenant's own topic source runs only for a
  // live tenant; a PLATFORM source (brokerage_id null) is not tenant-bound and always runs.
  const { resolveActivePullGate } = await import("@/lib/lead-pipeline/scrape-territories")
  const pullGate = await resolveActivePullGate(svc)
  for (const s of (sources ?? []) as SourceRow[]) {
    // WAVE 159 (159G): THE SOURCE ROW'S OWN OWNER, read first. It is a tenant, or the platform's own source (brokerage_id IS
    // NULL, the named branch). A blank or missing value is REFUSED here, before any pull, read or write. It never falls
    // through to the platform's rows.
    let owner: RowOwnerScope
    try { owner = rowOwnerScope(s.brokerage_id, "content-intel-reddit source", PLATFORM_SOURCE) } catch (e) {
      results.push({ source_id: s.id, subreddit: s.source_config?.subreddit ?? "", fetched: 0, inserted: 0, updated: 0, excluded: 0, held: 0, error: (e as Error).message })
      continue
    }
    if (owner.kind === "tenant" && !pullGate.check({ brokerageId: owner.brokerageId }).allowed) continue
    const sub = s.source_config?.subreddit ?? null
    const win: RedditWindow = (s.source_config?.window as RedditWindow) ?? "week"
    if (!sub) continue

    let fetched = 0, inserted = 0, updated = 0, excluded = 0, held = 0, deletedAtSource = 0
    let runError: string | undefined
    try {
      // The workspace's community choice, INSIDE the platform agreement (a community it does not cover is held by name).
      const read = await readRedditTopThreads({ subreddit: sub, window: win, limit: 25, purpose: "topic_research", state: license, client: svc })
      if (!read.ok) {
        if (read.code !== "fetch_failed") { results.push({ source_id: s.id, subreddit: sub, fetched: 0, inserted: 0, updated: 0, excluded: 0, held: 0, not_covered: read.reason }); continue }
        requests++
        throw new Error(read.reason)
      }
      requests++
      const threads = read.threads
      fetched = threads.length
      // Deleted / removed at the source: retired wherever a topic cites it (provenance + the reworded topic).
      for (const permalink of read.removedPermalinks) {
        const del = await propagateRedditDeletion(svc, { permalink })
        deletedAtSource += del.retired
        if (!del.ok) runError = `${runError ? `${runError}; ` : ""}deletion not propagated: ${del.errors.join("; ")}`
      }
      const now = new Date()
      const retentionEnds = new Date(now.getTime() + read.retentionDays * 86_400_000).toISOString()
      const ideas = []
      for (const t of threads) {
        // The thread's words are untrusted and never stored: fenced, reworded, discarded.
        const fenced = fenceUntrusted(`${t.title}. ${t.selftext ?? ""}`)
        const d = await deriveRewordedTopic(fenced, { geoLabel: null, sourceKind: "reddit_thread" })
        if (d.status === "excluded") { excluded++; continue }
        if (d.status === "held") { held++; continue }
        ideas.push({
          sourceKind: "reddit_thread", sourceId: s.id, title: d.title, angle: d.angle, categories: [...new Set([...d.categories, ...(t.categories ?? [])])],
          sourceUrl: t.permalink, publishedAt: new Date(t.created_utc * 1000).toISOString(), observedAt: now.toISOString(),
          evidence: { kind: "measured" as const, metric: "reddit_upvotes_plus_comments", value: (t.upvotes ?? 0) + (t.comments ?? 0), unit: "count", note: `r/${t.subreddit} public counts` },
          rights: "public_read_reworded" as const,
          // Retention: never past the agreement's window (the intake keeps the earlier of this and the kind's own window).
          expiresAt: retentionEnds,
          brief: { observation_key: observationDigest(fenced), transport: "reddit_api", consumer_question: d.consumerQuestion, topic_concept: d.title, theme_keys: d.themeKeys, competitor_keys: competitorKeysOf(fenced), subreddit: t.subreddit, rewording: d.status,
            // PROVENANCE (N20): the agreement this topic rode on.
            data_license: { license_id: read.licenseId, agreement_reference: read.agreementReference, endpoint: "subreddit_top_listing", purpose: "topic_research", ai_use: read.aiUse, retention_days: read.retentionDays } },
        })
      }
      // Upsert by the intake's dedup key; an already-used topic stays used; a replay is one observation.
      const r = await intakeTopicIdeas(svc, { brokerageId: rowOwnerBrokerageId(owner), ideas, now })
      inserted = r.inserted
      updated = r.merged
      excluded += r.excluded.length
      if (!r.ok) runError = r.refused ?? r.errors.slice(0, 3).join("; ")
      // WAVE 159 (159G): the stamp is pinned to the source row's own owner (applyRowOwnerScope: the tenant, or IS NULL for the
      // platform's own source) and COUNTED. An update that matches nothing also resolves, so a check that selected rows but never
      // counted them read a lost stamp as a recorded one.
      const lastRunQ = svc.from("content_topic_sources").update({ last_run_at: now.toISOString() }).eq("id", s.id)
      const { data: lastRunRows, error: lastRunErr } = await applyRowOwnerScope(lastRunQ, owner).select("id")
      if (lastRunErr || (lastRunRows ?? []).length !== 1) runError = `${runError ? `${runError}; ` : ""}last_run_at not recorded: ${lastRunErr?.message ?? `${(lastRunRows ?? []).length} rows matched`}`
    } catch (e) {
      runError = (e as Error).message
      console.error(`[content-intel-reddit] ${sub} failed:`, (e as Error).message)
    }

    results.push({ source_id: s.id, subreddit: sub, fetched, inserted, updated, excluded, held, deleted_at_source: deletedAtSource, ...(runError ? { error: runError } : {}) })
  }

  // RETENTION (N20): a Reddit-derived topic older than the agreement's retention is retired the same way a deleted one is - and
  // (B3) the Reddit-sourced raw lead / recruit / prospect rows with it. The same sweep runs when collection is refused (above).
  const retention = await runRetentionSweep(svc, { basis: "retention_window", cutoffIso: new Date(runStartedAt.getTime() - platformGate.retentionDays * 86_400_000).toISOString(), retentionDays: platformGate.retentionDays, deletionDueBy: null }, runStartedAt)

  // Stale sweep — flip topics past expires_at to 'stale' so the picker stops returning them.
  await sentinelWrite(svc, svc.from("content_topic_bank")
    .update({ status: "stale" })
    .eq("status", "fresh")
    .lt("expires_at", new Date().toISOString()), { table: "content_topic_bank", flow: "content_topic_bank_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

  return NextResponse.json({
    territory_gate: pullGate.tally,
    ran_at: new Date().toISOString(),
    authorization: { license_id: platformGate.licenseId, agreement_reference: platformGate.agreementReference },
    requests,
    retention,
    sources_processed: results.length,
    results,
  })
}
