#!/usr/bin/env tsx
/**
 * scripts/wave159-g-guard.ts — wave 159, lane 159G. LAWFUL COMMUNITY, TREND AND LOCAL-MARKET CREATIVE INTELLIGENCE
 * (the Nextdoor / Facebook-groups replacement). Owner: "if we can't use nextdoor and facebook groups then we need to find the
 * same info some other way as well as tracking." Acceptance owned: 55 (lawful local topic creation), 56 (review requests
 * neutral), 62 (no unauthorized Nextdoor / Facebook scrape). Directive lines 160–170.
 *
 * Every rule DRIVES a real product entrypoint (imported from ROOT) on the in-memory client (scripts/in-memory-supabase.ts). The
 * page transport, the Apify actor runner, the paid transport client and the model router are COUNTED seams installed through
 * registerHooks — no product file is edited, no provider is called. String scans read comment-stripped source
 * (scripts/strip-comments.ts) and every absence carries a POSITIVE CONTROL.
 *
 *  §A  T62 — the community-post cron door (app/api/cron/content-intel-community GET): a Nextdoor URL is held with ZERO page
 *      fetches, even for a tenant that recorded an authorization (manual collection only); an unknown host is held; the run
 *      names the next lawful source, which runs on its own registered schedule. Positive control: the producer called WITHOUT
 *      the door fetches through the same counting seam.
 *  §B  T62 — the Apify idea door (app/api/cron/content-intel-apify GET): a public group with a typed rights string but no
 *      recorded authorization, a stale logged-out proof, a revoked authorization, a protected-class audience, another tenant's
 *      authorization and an Ad Library source without one are all held with ZERO actor runs; the one authorized Ad Library
 *      source runs exactly once.
 *  §C  T62 — the create door (app/actions/content-intel/sources.ts createContentSource) refuses a source that can never be
 *      collected automatically, in plain words, storing nothing; a manual source is still created.
 *  §D  T62 — structure: every caller of the community producer / an idea actor decides rights first; the topic-only
 *      transport purpose is used by nobody else; the lead path's checkpoint holds nextdoor.com with zero fetches.
 *  §E  T62 — the ONE source-rights registry: Nextdoor can never be authorized; Meta Ad Library and Facebook groups can.
 *  §F  T55 — the discovery ladder: every directive rung is a row; terms dated or "NOT REACHED"; a held row names a live next
 *      source; producers and crons exist and are registered; displayed wording is plain English.
 *  §G  T55 — the topic pool card (THE ONE intake): angle, question, geography, audience, freshness, source + rights,
 *      saturation, evidence, trend score with derived uncertainty, unique value, formats; exclusions refused.
 *  §H  T55 — the loop: intake → arbiter route → Refurbish starter (recorded opportunity: spend none, approval required) →
 *      the creative step; another tenant and an unknown-rights topic start nothing.
 *  §I  T55 — first-party tracking: postcard QR scans reach their topic as DISTINCT human visitors of the campaign's own tenant.
 *  §J  T55 — four original "them first" treatments with evidence slots, provenance and fair-housing review.
 *  §K  T55 — cross-tenant patterns only with opt-in and k-anonymity.
 *  §L  T56 — review requests are screened neutral: incentive, gating and rating pressure are flagged and never pass clean.
 *
 * RUN:  W159G_ROOT=<tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-g-guard.ts
 * RED AT BASE: W159G_ROOT=<base tree> runs the same checks against the pre-wave tree; exports that did not exist there are
 * reported ABSENT and counted as failed. BLIND SPOTS: printed at the end.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159G_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── dates come from the run's own clock (never a calendar fixture judged against the real clock) ──────────────────────────
const DAY = 86_400_000
const NOW = new Date()
const iso = (offsetDays: number) => new Date(NOW.getTime() + offsetDays * DAY).toISOString()

// ── seams (installed BEFORE any product module loads) ─────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__W159G = {
  svc: null as MemClient | null,
  ctx: null as Row | null,
  snapshotCalls: [] as string[],
  actorRuns: [] as Array<{ actor: string; input: unknown }>,
  transportCalls: 0,
  modelCalls: 0,
}
const fileUrl = (rel: string) => pathToFileURL(join(ROOT, rel)).href
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__W159G.svc }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__W159G.svc }; export async function createServerClient(){ return globalThis.__W159G.svc }",
  "@/lib/identity/get-agent-context": "export async function getAgentContext(){ return globalThis.__W159G.ctx }",
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_svc, q){ const r = await q; if (r && r.error) throw new Error(r.error.message); return r }",
  // COUNTED page transport: the real checkpoint module, with its one fetch entrypoint replaced by a counter that fetches nothing.
  "@/lib/providers/scrape-checkpoint": `export * from ${JSON.stringify(fileUrl("lib/providers/scrape-checkpoint.ts"))}; export async function fetchCheckpointedSnapshot(input){ globalThis.__W159G.snapshotCalls.push(String(input && input.url)); return { status: "held_seam", reason: "counting seam — nothing fetched", costUsd: 0, html: [], provider: null, notes: [], selectNew: (r) => ({ records: [...r], skippedSeen: 0, skippedOutsideWindow: 0 }), commit: async () => ({ persisted: false, error: null }) } }`,
  // COUNTED paid transport client: any attempt is a release blocker (the real module, its paid entrypoint replaced).
  "@/lib/external/zenrows-client": `export * from ${JSON.stringify(fileUrl("lib/external/zenrows-client.ts"))}; export async function scrapeSiteWithBestProvider(){ globalThis.__W159G.transportCalls++; return { ok: false, error: "counting seam — no paid request" } }`,
  // COUNTED Apify actor runner (the shape scripts/wave154-canaries.ts L7a uses).
  "@/lib/content-intel/apify-scraper": "export const runApifyScrape = async (a) => { globalThis.__W159G.actorRuns.push({ actor: a.actor, input: a.input }); return { ok: true, called: true, error: null, items: globalThis.__W159G.actorItems ?? [] } }; export const apifySocialIdeas = async () => ({ ideas: [], excluded: 0, held: 0 })",
  // COUNTED model router (the review-request draft injects its own generate seam; any default call is counted).
  "@/lib/ai/models": `export * from ${JSON.stringify(fileUrl("lib/ai/models.ts"))}; export async function generateObjectRouted(){ globalThis.__W159G.modelCalls++; throw new Error("counting seam — no model call") }`,
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const has = (p: string) => existsSync(join(ROOT, p))
const load = async (p: string): Promise<any> => { if (!has(p)) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
async function drive<T>(fn: () => Promise<T>): Promise<{ r: T | undefined; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
async function withEnv<T>(names: Record<string, string | null>, fn: () => Promise<T>): Promise<T> {
  const prev: Record<string, string | undefined> = {}
  for (const [k, v] of Object.entries(names)) { prev[k] = process.env[k]; if (v === null) delete process.env[k]; else process.env[k] = v }
  try { return await fn() } finally { for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v } }
}
const fn = (mod: any, name: string): any => (mod && typeof mod[name] === "function" ? mod[name] : null)
const absent = (what: string) => `ABSENT in ${ROOT === process.cwd() ? "this tree" : "the tree under test"}: ${what}`

// ── ids and the world ─────────────────────────────────────────────────────────────────────────────────────────────────────
const id = () => randomUUID()
const B1 = id(), B2 = id(), U1 = id()
const DB_OPTS = { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }
function world(seed: Record<string, Row[]>): MemClient {
  const w = memSupabase({
    subscriptions: [{ brokerage_id: B1, status: "active" }, { brokerage_id: B2, status: "active" }],
    brokerages: [{ id: B1, status: "active", state: "fl" }, { id: B2, status: "active", state: "fl" }],
    lead_scraping_markets: [
      { id: id(), brokerage_id: B1, is_active: true, city: "Pace", state: "FL", zip_codes: ["32571"] },
      { id: id(), brokerage_id: B2, is_active: true, city: "Milton", state: "FL", zip_codes: ["32570"] },
    ],
    content_topic_bank: [], competitor_brokerages: [], competitor_ads: [], agent_action_ledger: [], raw_scraped_leads: [], leads: [], contacts: [],
    ...seed,
  } as never, DB_OPTS as never)
  G.__W159G.svc = w
  return w
}
/** A recorded authorization in the one gate's shape (lib/intent/movement-source-registry.ts SourceAuthorization). */
const auth = (sourceKey: string, scope: string, o: Partial<Row> = {}): Row => ({
  id: id(), sourceKey, scope, basis: "group_admin_written_permission", reference: "guard specimen permission", visibility: "public_logged_out",
  visibilityCheckedAt: iso(0), audienceLabel: "Pace homeowners", recordedBy: { userId: U1, seat: "broker", via: "session" }, recordedAt: iso(0), ...o,
})
const SNAKE = /\b[a-z][a-z0-9]*_[a-z0-9_]+\b/

// ── the ladder's integrity rule (driven on the real registry and, as a POSITIVE CONTROL, on a broken copy) ────────────────
const DIRECTIVE_RUNGS = [
  "Google Trends", "Search Console", "YouTube video search", "community calendars", "zoning agendas", "community-level market updates",
  "website search/chat FAQs", "Reddit", "permitting dashboards", "Eventbrite", "syndicated local news", "anonymous audience questions", "opt-in/aggregation",
]
function ladderProblems(rows: readonly Row[], nextLegal: (k: string) => Row | null, cronRegistry: string): string[] {
  const out: string[] = []
  for (const rung of DIRECTIVE_RUNGS) if (!rows.some((r) => String(r.directiveRung ?? "").includes(rung))) out.push(`no row for the directive rung "${rung}"`)
  for (const r of rows) {
    if (!/^(NOT REACHED )?\d{4}-\d{2}-\d{2}$/.test(String(r.terms?.read ?? ""))) out.push(`${r.key}: terms read is neither a date nor NOT REACHED (${r.terms?.read})`)
    for (const f of ["access", "rights", "latency", "usage", "statusReason"]) if (!String(r[f] ?? "").trim()) out.push(`${r.key}: no ${f}`)
    if (r.status !== "live") {
      const n = nextLegal(r.key)
      if (!n || n.status !== "live" || n.key === r.key) out.push(`${r.key}: held without a live next source`)
    }
    if (r.status === "live" && !r.producer) out.push(`${r.key}: live without a producer`)
    for (const part of String(r.producer ?? "").split(";").map((s) => s.trim()).filter(Boolean)) {
      const [file, name] = part.split(/\s+/)
      const src = existsSync(join(ROOT, file)) ? stripComments(readFileSync(join(ROOT, file), "utf8")) : null
      if (src === null) { out.push(`${r.key}: producer file ${file} does not exist`); continue }
      if (!new RegExp(`\\b(?:function|const|let)\\s+${name}\\b|export\\s*\\{[^}]*\\b${name}\\b`).test(src)) out.push(`${r.key}: ${file} defines no ${name}`)
    }
    if (r.cron) {
      if (!cronRegistry.includes(`"${r.cron}"`)) out.push(`${r.key}: cron ${r.cron} is not in the cron registry`)
      if (!existsSync(join(ROOT, "app", r.cron, "route.ts"))) out.push(`${r.key}: cron ${r.cron} has no route file`)
    }
  }
  return out
}

/** The structural finder: does every call of `callee(` in this source come after a `decision(` call? */
function callBeforeDecision(src: string, callee: string, decision: string): boolean {
  const s = blankStrings(stripComments(src))
  const calls = [...s.matchAll(new RegExp(`\\b${callee}\\(`, "g"))].map((m) => m.index ?? 0)
  if (calls.length === 0) return true
  const first = s.search(new RegExp(`\\b${decision}\\(`))
  return first >= 0 && calls.every((c) => c > first)
}
function sourceFiles(dir: string, out: string[] = []): string[] {
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) return out
  for (const e of readdirSync(abs, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue
    const rel = `${dir}/${e.name}`
    if (e.isDirectory()) sourceFiles(rel, out)
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(rel)
  }
  return out
}

async function main() {
  console.log(`wave159-g-guard — tree under test: ${ROOT}`)
  const pct = await load("lib/content-intel/public-chatter-topics.ts").catch(() => null)
  const reg = await load("lib/intent/movement-source-registry.ts").catch(() => null)
  const themes = await load("lib/content-intel/topic-themes.ts").catch(() => null)
  const intake = await load("lib/content-intel/topic-intake.ts").catch(() => null)
  const cronRegistry = code("lib/kernel/cron-dispatch.ts")

  // ══ §A T62 — the community-post cron door ════════════════════════════════════════════════════════════════════════════════
  section("§A T62 — the community-post cron door holds Nextdoor with ZERO page fetches and names the next lawful source")
  {
    const ND = "https://nextdoor.com/p/AbCdEf1234"
    const src = (brokerage: string, urls: string[]) => ({ id: id(), brokerage_id: brokerage, source_type: "manual", is_active: true, label: "community posts", source_config: { community_post_urls: urls, max_run_usd: 1, geo_relevance: { cities: ["Pace"], states: ["FL"] } } })
    const S1 = src(B1, [ND]), S2 = src(B2, [ND]), S3 = src(B1, ["https://forum.example.org/p/abcd1234"])
    const w = world({
      content_topic_sources: [S1, S2, S3],
      // B2 RECORDED an authorization for Nextdoor (public, checked logged out today) — a manual-only source still never opens.
      brokerage_settings: [{ brokerage_id: B2, settings: { source_authorizations: [auth("nextdoor_intent", "nextdoor.com/p/")] } }],
    })
    G.__W159G.snapshotCalls = []
    const routeMod = await load("app/api/cron/content-intel-community/route.ts").catch((e) => ({ __err: (e as Error).message }))
    const { r: body, threw } = await drive(async () => withEnv({ CRON_SECRET: "w159g-seam" }, async () => (await (routeMod as any).GET(new Request("https://guard.invalid/api/cron/content-intel-community", { headers: { authorization: "Bearer w159g-seam" } }) as never) as Response).json()))
    const results = ((body as any)?.results ?? []) as Row[]
    const byId = (s: Row) => results.find((x) => x.source_id === s.id)
    check("T62 POSITIVE CONTROL · the door ran for real: three configured sources reported, nothing thrown", !threw && (body as any)?.sources_processed === 3, { threw, body: JSON.stringify(body)?.slice(0, 300) })
    check("T62 NEGATIVE · ZERO page fetches for every Nextdoor / unknown-host URL across both tenants", G.__W159G.snapshotCalls.length === 0 && G.__W159G.transportCalls === 0, G.__W159G.snapshotCalls)
    check("T62 NEGATIVE · the unauthorized Nextdoor source is held_rights: manual collection only", byId(S1)?.status === "held_rights" && /manual collection only/i.test(String(byId(S1)?.reason)), byId(S1))
    check("T62 NEGATIVE · a tenant that RECORDED a Nextdoor authorization is still held (it can never be authorized)", byId(S2)?.status === "held_rights" && /cannot be authorized/i.test(String(byId(S2)?.reason)), byId(S2))
    check("T62 NEGATIVE · a host with no rights key is held (fail closed), not fetched", byId(S3)?.status === "held_rights", byId(S3))
    const next = byId(S1)?.next_legal_source as Row | undefined
    const nextRow = (themes?.TOPIC_DISCOVERY_LADDER ?? []).find((r: Row) => r.key === next?.key)
    check("T62 · the held run names the next lawful source — a LIVE ladder row whose schedule is a registered cron", !!next && nextRow?.status === "live" && !!nextRow?.cron && cronRegistry.includes(`"${nextRow.cron}"`) && String(next.runs).includes(nextRow.cron), next ?? absent("next_legal_source on the run report"))
    check("T62 NEGATIVE · no topic row and no research ledger claim came from the held sources", (w.tables.content_topic_bank as Row[]).length === 0 && !(w.tables.agent_action_ledger as Row[]).some((r) => String(r.action ?? "").includes("community_topic")))
    // POSITIVE CONTROL: the SAME counting seam sees a fetch when the producer is called WITHOUT the door.
    G.__W159G.snapshotCalls = []
    const research = fn(pct, "researchCommunityPostTopics")
    await drive(async () => research(w, { brokerageId: B1, urls: [ND] }, { snapshot: { ledgerClient: w, spendGate: () => ({ allowed: true, reason: "guard" }) } }))
    check("T62 POSITIVE CONTROL · the producer called without the door reaches the counting page transport (1 call)", G.__W159G.snapshotCalls.length === 1, G.__W159G.snapshotCalls)
  }

  // ══ §B T62 — the Apify idea door ═════════════════════════════════════════════════════════════════════════════════════════
  section("§B T62 — the Apify idea door: no recorded authorization → zero actor runs; the authorized Ad Library source runs once")
  {
    const grp = (brokerage: string, slug: string) => ({ id: id(), brokerage_id: brokerage, source_type: "apify_actor", is_active: true, label: slug, source_config: { actor: "apify/facebook-groups-scraper", input: { startUrls: [{ url: `https://www.facebook.com/groups/${slug}` }], resultsLimit: 2 }, visibility: "public", rights: "public_read_reworded", max_run_usd: 1 } })
    const ads = (brokerage: string) => ({ id: id(), brokerage_id: brokerage, source_type: "apify_actor", is_active: true, label: "ad library", source_config: { actor: "apify/facebook-ads-scraper", input: { startUrls: [{ url: "https://www.facebook.com/ads/library/?q=pace%20realtor" }], resultsLimit: 2 }, rights: "public_read_reworded", max_run_usd: 1, geo_relevance: { cities: ["Pace"], states: ["FL"] } } })
    const A1 = grp(B1, "pace-public"), A2 = grp(B1, "stale-proof"), A3 = grp(B1, "revoked"), A4 = grp(B1, "pace-christian-moms"), A5 = grp(B1, "b2-only"), A6 = ads(B2), A7 = ads(B1)
    const w = world({
      content_topic_sources: [A1, A2, A3, A4, A5, A6, A7],
      brokerage_settings: [
        { brokerage_id: B1, settings: { source_authorizations: [
          auth("meta_ad_library", "facebook.com/ads/library", { basis: "official_api_contract", audienceLabel: "Meta Ad Library" }),
          auth("facebook_group", "facebook.com/groups/stale-proof", { visibilityCheckedAt: iso(-40) }),
          auth("facebook_group", "facebook.com/groups/revoked", { revokedAt: iso(-1), revokeReason: "the group admin withdrew permission" }),
          auth("facebook_group", "facebook.com/groups/pace-christian-moms", { audienceLabel: "Christian moms of Pace" }),
        ] } },
        { brokerage_id: B2, settings: { source_authorizations: [auth("facebook_group", "facebook.com/groups/b2-only")] } },
      ],
    })
    G.__W159G.actorRuns = []
    G.__W159G.actorItems = [{ adArchiveID: "9101", pageID: "p9", collationId: "c9", startDateFormatted: iso(-3).slice(0, 10), snapshot: { title: "Is your homeowners insurance premium about to change?", body: { text: "What drives wind and flood insurance costs, and the questions to ask before renewal." }, displayFormat: "IMAGE" } }]
    const routeMod = await load("app/api/cron/content-intel-apify/route.ts").catch((e) => ({ __err: (e as Error).message }))
    const { r: body, threw } = await drive(async () => withEnv({ CRON_SECRET: "w159g-seam", APIFY_API_TOKEN: "w159g-seam" }, async () => (await (routeMod as any).GET(new Request("https://guard.invalid/api/cron/content-intel-apify", { headers: { authorization: "Bearer w159g-seam" } }) as never) as Response).json()))
    const results = ((body as any)?.results ?? []) as Row[]
    const byId = (s: Row) => results.find((x) => x.source_id === s.id)
    const held = (s: Row, re: RegExp) => byId(s)?.status === "held_rights" && re.test(String(byId(s)?.reason))
    check("T62 POSITIVE · the authorized Ad Library source made exactly ONE actor run, and it was that source's", !threw && G.__W159G.actorRuns.length === 1 && G.__W159G.actorRuns[0].actor === "apify/facebook-ads-scraper" && byId(A7)?.status === "ok", { threw, runs: G.__W159G.actorRuns, a7: byId(A7) })
    check("T62 NEGATIVE · a public group with a TYPED rights string but no recorded authorization is held (0 runs)", held(A1, /no source authorization is recorded/i), byId(A1))
    check("T62 NEGATIVE · a logged-out proof older than the proof window is held (visibility not proven)", held(A2, /not proven public/i), byId(A2))
    check("T62 NEGATIVE · a revoked authorization is held", held(A3, /revoked/i), byId(A3))
    check("T62 NEGATIVE · a community selected by a protected class is held, whatever authorization is on file", held(A4, /protected class/i), byId(A4))
    check("T62 NEGATIVE · another tenant's authorization opens nothing here (tenant from the source row, never shared)", held(A5, /no source authorization is recorded/i), byId(A5))
    check("T62 NEGATIVE · an Ad Library source with no recorded authorization is held", held(A6, /no source authorization is recorded/i), byId(A6))
    check("T62 · every held idea source names the next lawful source", [A1, A2, A3, A4, A5, A6].every((s) => !!byId(s)?.next_legal_source?.key), [A1, A6].map((s) => byId(s)?.next_legal_source ?? null))
    check("T62 · ideas only: the authorized run wrote ZERO Raw Lead / Lead / Contact rows", w.writes.filter((x: Row) => ["raw_scraped_leads", "leads", "contacts"].includes(String(x.table))).length === 0)
    G.__W159G.actorItems = []
  }

  // ══ §C T62 — the create door ═════════════════════════════════════════════════════════════════════════════════════════════
  section("§C T62 — the create door refuses a never-collectable source in plain words and stores nothing")
  {
    const w = world({ content_topic_sources: [] })
    const actions = await load("app/actions/content-intel/sources.ts").catch(() => null)
    const create = fn(actions, "createContentSource")
    G.__W159G.ctx = { isAuthenticated: true, brokerageId: B1, userId: U1 }
    const { r: refused } = await drive(async () => create({ type: "manual", label: "Nextdoor posts", config: { community_post_urls: ["https://nextdoor.com/p/AbCdEf1234"], max_run_usd: 1 } }))
    const rowsAfterRefusal = (w.tables.content_topic_sources as Row[]).length
    check("T62 NEGATIVE · a Nextdoor post source is refused at creation and NOTHING is stored", (refused as any)?.ok === false && rowsAfterRefusal === 0, { refused, rowsAfterRefusal })
    const msg = String((refused as any)?.error ?? "")
    const pageLabel = /Save a topic idea/.test(code("app/dashboard/marketing/content-intel/page.tsx"))
    check("T62 · the refusal is plain English (no snake_case key) and points at a section the page really has", msg.length > 0 && !SNAKE.test(msg) && /Save a topic idea/.test(msg) && pageLabel, msg)
    const { r: ok } = await drive(async () => create({ type: "manual", label: "Office topic seeds", config: {} }))
    const rows = w.tables.content_topic_sources as Row[]
    const seeds = rows.filter((r) => r.label === "Office topic seeds")
    check("T62 POSITIVE CONTROL · a plain manual source is still created, pinned to the session's tenant", (ok as any)?.ok === true && seeds.length === 1 && seeds[0].brokerage_id === B1, { ok, rows: rows.length })
    G.__W159G.ctx = { isAuthenticated: false, brokerageId: null, userId: null }
    const { r: anon } = await drive(async () => create({ type: "manual", label: "x", config: {} }))
    check("T62 · fail closed: no session, no source", (anon as any)?.ok === false && !(w.tables.content_topic_sources as Row[]).some((r) => r.label === "x"), anon)
    // SPEND AUTHORITY (security pass): a source that costs money per run obligates the brokerage — an agent seat may not add or
    // re-enable one; a commerce admin may (the canonical tier, TENANT_COMMERCE_ADMIN_USER_TYPES).
    const adSrc = { type: "apify_actor", label: "Ad Library ideas", config: { actor: "apify/facebook-ads-scraper", input: { startUrls: [{ url: "https://www.facebook.com/ads/library/?q=pace" }], resultsLimit: 2 }, max_run_usd: 1 } }
    G.__W159G.ctx = { isAuthenticated: true, brokerageId: B1, userId: U1, userType: "agent" }
    const { r: agentPaid } = await drive(async () => create(adSrc))
    const paidRows = () => (w.tables.content_topic_sources as Row[]).filter((r) => r.label === "Ad Library ideas")
    check("T62 NEGATIVE · an agent seat cannot add a paid source (nothing stored; plain words)", (agentPaid as any)?.ok === false && paidRows().length === 0 && !SNAKE.test(String((agentPaid as any)?.error)), agentPaid)
    // Each case measures its OWN change (a delta / a reset), so a control never inherits a negative's outcome.
    G.__W159G.ctx = { isAuthenticated: true, brokerageId: B1, userId: U1, userType: "broker_owner" }
    const paidBefore = paidRows().length
    const { r: ownerPaid } = await drive(async () => create(adSrc))
    const paidId = (ownerPaid as any)?.id as string | undefined
    const paidRow = () => (w.tables.content_topic_sources as Row[]).find((r) => r.id === paidId)
    check("T62 POSITIVE CONTROL · the office owner adds the same paid source", (ownerPaid as any)?.ok === true && paidRows().length === paidBefore + 1 && paidRow()?.brokerage_id === B1, ownerPaid)
    const toggle = fn(actions, "toggleContentSource")
    const switchOff = () => { const r = paidRow(); if (r) r.is_active = false }
    switchOff()
    G.__W159G.ctx = { isAuthenticated: true, brokerageId: B1, userId: U1, userType: "agent" }
    const { r: agentOn } = await drive(async () => toggle(paidId, true))
    check("T62 NEGATIVE · an agent seat cannot switch a paid source back on", !!paidRow() && (agentOn as any)?.ok === false && paidRow()?.is_active === false, agentOn)
    switchOff()
    G.__W159G.ctx = { isAuthenticated: true, brokerageId: B2, userId: U1, userType: "broker_owner" }
    const { r: foreign } = await drive(async () => toggle(paidId, true))
    check("T62 NEGATIVE · another office's owner cannot toggle it (the update is tenant-pinned AND counted)", !!paidRow() && (foreign as any)?.ok === false && paidRow()?.is_active === false, foreign)
    switchOff()
    G.__W159G.ctx = { isAuthenticated: true, brokerageId: B1, userId: U1, userType: "broker_owner" }
    const { r: ownerOn } = await drive(async () => toggle(paidId, true))
    check("T62 POSITIVE CONTROL · the office's own owner switches it on", (ownerOn as any)?.ok === true && paidRow()?.is_active === true, ownerOn)
  }

  // ══ §D T62 — structure ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("§D T62 — structure: every collection door decides rights first; the topic-only transport purpose has one user")
  {
    const files = [...sourceFiles("app"), ...sourceFiles("lib")].filter((f) => f !== "lib/content-intel/public-chatter-topics.ts")
    const offenders: string[] = []
    const purposeUsers: string[] = []
    for (const f of files) {
      const t = raw(f)
      if (!/researchCommunityPostTopics|runApifyScrape|COMMUNITY_TOPIC_RESEARCH_PURPOSE/.test(t)) continue
      const s = stripComments(t)
      if (/\bresearchCommunityPostTopics\(/.test(s) && !callBeforeDecision(t, "researchCommunityPostTopics", "ideaCollectionRightsDecision")) offenders.push(`${f}: community producer called before (or without) the rights decision`)
      if (/\bapifyIdeaActorFor\b/.test(s) && /\brunApifyScrape\(/.test(s) && !callBeforeDecision(t, "runApifyScrape", "ideaCollectionRightsDecision")) offenders.push(`${f}: idea actor run before (or without) the rights decision`)
      if (/\bCOMMUNITY_TOPIC_RESEARCH_PURPOSE\b/.test(blankStrings(s)) && f !== "lib/providers/scrape-checkpoint.ts") purposeUsers.push(f)
    }
    check("T62 · every caller of the community producer and of an idea actor decides rights first (stripped source)", offenders.length === 0, offenders)
    check("T62 · the topic-only transport purpose is used by no file but the checkpoint and the gated producer", purposeUsers.length === 0, purposeUsers)
    const specimen = `export async function GET(){ const r = await researchCommunityPostTopics(svc, {}); const v = ideaCollectionRightsDecision({}) }`
    const specimen2 = `// ideaCollectionRightsDecision(x) is mentioned only in a comment\nexport async function GET(){ await researchCommunityPostTopics(svc, {}) }`
    check("T62 POSITIVE CONTROL · the finder catches a door that decides AFTER the call, and one whose decision is only a comment", !callBeforeDecision(specimen, "researchCommunityPostTopics", "ideaCollectionRightsDecision") && !callBeforeDecision(specimen2, "researchCommunityPostTopics", "ideaCollectionRightsDecision"))
    // The lead path's manual and scheduled Nextdoor readers ride the checkpoint under the person purpose: nextdoor.com is held.
    const ck = await import(fileUrl("lib/providers/scrape-checkpoint.ts")).catch(() => null)
    const calls: string[] = []
    const store = new Map<string, any>()
    const deps = {
      fetcher: async (url: string) => { calls.push(url); return { ok: true, html: "<html><body><p>public post</p></body></html>", provider: "zyte", cost: 0.001, costBasis: "final", statusCode: 200, vendorStatus: null, headers: {}, notModified: false, error: null } },
      robots: async () => ({ status: 404, text: null }),
      store: { load: async (k: string) => (store.has(k) ? { id: k, state: store.get(k) } : undefined), save: async (_id: string | null, st: any) => { store.set(st.key, st); return { ok: true, id: st.key, error: null } } },
      spendGate: () => ({ allowed: true, reason: "guard budget" }), configuredProviders: ["zyte"], now: () => NOW,
    }
    const person = ck ? await quiet(() => ck.fetchCheckpointedSnapshot({ url: "https://nextdoor.com/city/fl/pace/", scope: { brokerageId: B1, marketId: null, purpose: "real_estate_need_chatter", lane: "nextdoor_manual" } }, deps)) : null
    check("T62 · the lead path's checkpoint holds nextdoor.com under the person purpose with ZERO fetches", !!person && person.status !== "fetched_changed" && calls.length === 0, person ? { status: person.status, reason: String(person.reason).slice(0, 160), calls } : absent("scrape-checkpoint"))
    const topic = ck ? await quiet(() => ck.fetchCheckpointedSnapshot({ url: "https://nextdoor.com/p/AbCdEf1234", scope: { brokerageId: B1, marketId: null, purpose: ck.COMMUNITY_TOPIC_RESEARCH_PURPOSE, lane: "guard" } }, deps)) : null
    check("T62 POSITIVE CONTROL · the same checkpoint and counting fetcher DO fetch under the topic purpose — which is why the door gate in §A is load-bearing", !!topic && calls.length === 1, topic ? { status: topic.status, calls } : null)
  }

  // ══ §E T62 — the one source-rights registry ══════════════════════════════════════════════════════════════════════════════
  section("§E T62 — the ONE source-rights registry")
  {
    const never = fn(reg, "sourceNeverAuthorizable"), offered = fn(reg, "authorizableSources")
    check("T62 · Nextdoor can never be authorized for automated collection (its terms allow manual collection only)", !!never && typeof never("nextdoor_intent") === "string" && /manual collection only/i.test(never("nextdoor_intent")))
    const keys = offered ? (offered() as Row[]).map((r) => r.sourceKey) : []
    check("T62 · Meta Ad Library takes a recorded authorization (an official API grant) — it is a gated source, not an open one", !!reg?.SOURCE_AUTHORIZATION_REQUIRED?.meta_ad_library && keys.includes("meta_ad_library"), reg?.SOURCE_AUTHORIZATION_REQUIRED ? Object.keys(reg.SOURCE_AUTHORIZATION_REQUIRED) : absent("SOURCE_AUTHORIZATION_REQUIRED"))
    check("T62 POSITIVE CONTROL · a public Facebook group IS authorizable (the gate refuses by rule, not by platform name)", keys.includes("facebook_group") && never?.("facebook_group") === null)
    const decide = fn(pct, "ideaCollectionRightsDecision")
    const v = decide ? decide({ sourceKey: null, targets: ["https://x.example/p/1"], authorizations: [], now: NOW }) : null
    check("T62 · a target with no rights key is refused by the topic doors' decision (fail closed)", !!v && v.allowed === false, v ?? absent("ideaCollectionRightsDecision"))
  }

  // ══ §F T55 — the discovery ladder ════════════════════════════════════════════════════════════════════════════════════════
  section("§F T55 — the discovery ladder: every rung, dated terms, a live next source for every held row, registered producers")
  {
    const rows: Row[] = themes?.TOPIC_DISCOVERY_LADDER ? [...themes.TOPIC_DISCOVERY_LADDER] : []
    const nextLegal = fn(themes, "nextLegalTopicSource") ?? (() => null)
    check("T55 · the ladder exists as a registry", rows.length > 0, absent("lib/content-intel/topic-themes.ts TOPIC_DISCOVERY_LADDER"))
    const problems = rows.length ? ladderProblems(rows, nextLegal, cronRegistry) : ["no ladder"]
    check("T55 · every directive rung has a row; terms dated or NOT REACHED; every held row resolves to a LIVE next source; producers and crons exist and are registered", problems.length === 0, problems)
    const broken = [...rows, { key: "planted", directiveRung: "x", access: "a", rights: "b", latency: "c", usage: "d", statusReason: "e", terms: { read: "someday" }, status: "owner_held", producer: "lib/content-intel/no-such-file.ts ghost", cron: "/api/cron/no-such-cron", next: "planted" }]
    const caught = ladderProblems(broken, (k: string) => (k === "planted" ? null : nextLegal(k)), cronRegistry)
    check("T55 POSITIVE CONTROL · the same rule catches a planted row (undated terms, missing producer, unregistered cron, no live next source)", ["terms read", "producer file", "not in the cron registry", "held without a live next source"].every((p) => caught.some((c) => c.includes(p))), caught)
    const heldKeys = rows.filter((r) => r.status === "held_unauthorized" || r.status === "manual_only").map((r) => r.key)
    check("T55 · Nextdoor, Facebook groups and the Meta Ad Library are listed HELD (never live) with their authorization key", ["nextdoor", "facebook_groups", "meta_ad_library"].every((k) => heldKeys.includes(k) && !!rows.find((r) => r.key === k)?.authorizationKey), heldKeys)
    const labels = themes?.DISCOVERY_STATUS_LABELS ?? {}
    const shown = rows.flatMap((r) => [r.label, r.usage, r.latency, r.statusReason, labels[r.status] ?? ""]).join("\n")
    const hit = shown.match(SNAKE)?.[0] ?? null
    check("T55 · the page's ladder wording is plain English (no snake_case key in any displayed field)", rows.length > 0 && hit === null && rows.every((r) => !!labels[r.status]), hit)
    check("T55 POSITIVE CONTROL · the plain-English finder catches a planted key", SNAKE.test(`${shown}\nheld: nextdoor_intent`))
  }

  // ══ §G T55 — the topic pool card ═════════════════════════════════════════════════════════════════════════════════════════
  section("§G T55 — the topic pool card through THE ONE intake; exclusions refused")
  const intakeIdeas = fn(intake, "intakeTopicIdeas")
  const WIDTH = intake?.TOPIC_TREND_POLICY_WIDTH as Record<string, number> | undefined
  {
    const w = world({ content_topic_sources: [{ id: "src-1", brokerage_id: B1, source_type: "manual", is_active: true, label: "guard" }] })
    const trend = (obs: string, value: number) => ({
      sourceKind: "google_trends", title: "Homeowners insurance costs in Pace", angle: "What moves a homeowners insurance renewal here, and what to ask before it arrives",
      categories: ["finance"], geo: { city: "Pace", state: "FL", label: "Pace" }, observedAt: iso(0), sourceId: "src-1",
      evidence: { kind: "measured", metric: "interest_over_time", value, unit: "score_0_100" }, rights: "licensed",
      brief: { observation_key: obs, consumer_question: "Why is my homeowners insurance renewal going up in Pace?", proof_needed: "the state insurance office's published rate filings with their date" },
    })
    const first = intakeIdeas ? await quiet(() => intakeIdeas(w, { brokerageId: B1, ideas: [trend("obs-1", 72)], now: NOW })) : null
    const row = () => (w.tables.content_topic_bank as Row[])[0]
    const card = row()?.raw_data?.pool_card as Row | undefined
    const fields = ["angle", "public_question", "geography", "audience", "freshness", "source", "saturation", "evidence", "trend", "unique_value", "formats"]
    check("T55 POSITIVE · a lawful local trend lands with a pool card carrying every directive field", !!first?.ok && !!card && fields.every((f) => card[f] !== undefined && card[f] !== null), card ? fields.filter((f) => card[f] === undefined || card[f] === null) : absent("raw_data.pool_card"))
    const u1 = card?.trend?.uncertainty
    check("T55 · the trend score is the stated 0–100 figure, its uncertainty DERIVED from the policy width over √observations", !!WIDTH && card?.trend?.score === 72 && u1 === Math.round((WIDTH.measured / Math.sqrt(1)) * 10) / 10, { trend: card?.trend, width: WIDTH ?? absent("TOPIC_TREND_POLICY_WIDTH") })
    check("T55 · geography, source and rights are labelled for a person (plain English)", card?.geography?.label === "Pace" && !!card?.source?.rights_label && !SNAKE.test(`${card?.source?.label} ${card?.source?.rights_label} ${card?.audience} ${card?.saturation?.level}`), card ? { geography: card.geography, source: card.source, audience: card.audience } : null)
    await quiet(() => intakeIdeas(w, { brokerageId: B1, ideas: [trend("obs-2", 60)], now: NOW }))
    const merged = row()?.raw_data?.pool_card as Row | undefined
    check("T55 · an INDEPENDENT second observation narrows the uncertainty (√2) and keeps the strongest score; first-seen is kept", !!WIDTH && merged?.trend?.observations === 2 && merged?.trend?.uncertainty === Math.round((WIDTH.measured / Math.sqrt(2)) * 10) / 10 && merged?.trend?.score === 72 && merged?.freshness?.first_seen === card?.freshness?.first_seen, merged?.trend)
    await quiet(() => intakeIdeas(w, { brokerageId: B1, ideas: [{ ...trend("obs-3", 0), sourceKind: "meta_ad_creative", rights: "public_read_reworded", evidence: { kind: "unknown" }, dedupKey: row()?.raw_data?.dedup_key }], now: NOW }))
    const sat = row()?.raw_data?.pool_card?.saturation
    check("T55 · a competitor piece on the same subject moves the pool's saturation (counted, never a market-wide claim)", sat?.competing_pieces_seen === 1 && sat?.level === "some", sat)
    const w2 = world({ content_topic_sources: [{ id: "src-2", brokerage_id: B1, source_type: "manual", is_active: true, label: "guard" }] })
    await quiet(() => intakeIdeas?.(w2, { brokerageId: B1, ideas: [{ ...trend("obs-u", 0), title: "Flood zone questions in Pace", sourceId: "src-2", evidence: { kind: "unknown" } }], now: NOW }))
    const unk = (w2.tables.content_topic_bank as Row[])[0]?.raw_data?.pool_card?.trend
    check("T55 · with no measured figure the trend score is NULL — unknown, never invented virality", !!unk && unk.score === null && unk.uncertainty === null, unk ?? absent("pool_card.trend"))
    const idea = (title: string, extra: Row = {}) => ({ sourceKind: "website_question", title, observedAt: iso(0), sourceId: "src-2", evidence: { kind: "unknown" }, rights: "first_party", ...extra })
    const ex = intakeIdeas ? await quiet(() => intakeIdeas(w2, { brokerageId: B1, ideas: [
      idea("We're hiring agents — join our growing team today!"), idea("Please welcome our newest agent, Alex, to the Bayside family"),
      idea("Proud to be named the number one brokerage in the county again"), idea("What does a roof permit change when you sell?", { rights: "unknown" }),
      idea("What does a roof permit change when you sell a home in Pace?"),
    ], now: NOW })) : null
    const reasons = ((ex?.excluded ?? []) as Row[]).map((e) => e.reason)
    check("T55 NEGATIVE · hiring, new-agent joins and brokerage self-congratulation are refused before storage", ["recruitment_pitch", "competitor_agent_joining", "competitor_brand_self_promotion"].every((r) => reasons.includes(r)), reasons)
    check("T55 NEGATIVE · a topic with unknown source rights is refused", reasons.includes("rights_unknown"), reasons)
    check("T55 POSITIVE CONTROL · the consumer question in the same batch is stored", ex?.inserted === 1, { inserted: ex?.inserted, reasons })
  }

  // ══ §H T55 — the loop ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§H T55 — intake → arbiter → Refurbish starter (recorded, no spend, approval required) → the creative step")
  {
    const w = world({ content_topic_sources: [{ id: "src-3", brokerage_id: B1, source_type: "manual", is_active: true, label: "guard" }] })
    const r = intakeIdeas ? await quiet(() => intakeIdeas(w, { brokerageId: B1, ideas: [{
      sourceKind: "website_question", title: "What does a roof permit change when you sell a home in Pace?", categories: ["seller_advice"], geo: { city: "Pace", state: "FL", label: "Pace" },
      observedAt: iso(0), sourceId: "src-3", evidence: { kind: "measured", metric: "distinct_askers_30d", value: 14, unit: "count" }, rights: "first_party",
    }], now: NOW })) : null
    const topic = (w.tables.content_topic_bank as Row[])[0]
    const ti = await load("lib/content-intel/topic-intelligence.ts").catch(() => null)
    const route = topic && fn(ti, "routeTopicEvidence") ? ti.routeTopicEvidence(topic, NOW) : null
    check("T55 POSITIVE · the first-party question is stored and the arbiter routes it to original creative", !!r?.ok && !!topic && !!route && route.route !== "no_action", { route, intake: r?.ok })
    const rr = await load("lib/repurpose/refurbish-run.ts").catch(() => null)
    const start = fn(rr, "startTopicRefurbish")
    const recorded: Row[] = [], executed: Row[] = []
    const deps = {
      connectedPlatforms: async () => ["linkedin", "facebook"],
      record: async (_s: unknown, row: Row) => { recorded.push(row); return { recorded: true } },
      execute: async (_s: unknown, a: Row) => { executed.push(a); return { started: true, reason: "guard creative step: one original master filed as a draft" } },
    }
    const res = start && topic ? await quiet(() => start(w, { brokerageId: B1, topicId: topic.id, now: NOW, territory: "none" }, deps)) : null
    const opp = recorded[0]?.detail?.opportunity
    check("T55 · the opportunity is RECORDED before the creative step: campaign orchestrator, spend none, first publication approval-required", recorded.length === 1 && recorded[0]?.actor?.managerKey === "campaign_orchestrator" && opp?.spend === "none" && opp?.first_publication === "approval_required", { res, opp })
    check("T55 · the creative step runs once, on the first-party rights, routed to an original master plus Omnipresence (two connected platforms)", executed.length === 1 && executed[0].rights === "first_party" && executed[0].route === "both" && res?.started === true, executed)
    const other = start && topic ? await quiet(() => start(w, { brokerageId: B2, topicId: topic.id, now: NOW, territory: "none" }, deps)) : null
    check("T55 NEGATIVE · another tenant's starter cannot reach the topic (nothing recorded, nothing drafted)", other?.route === "hold" && recorded.length === 1 && executed.length === 1, other)
    const bad = { id: id(), brokerage_id: B1, topic_title: "Roof permits in Pace", status: "fresh", expires_at: iso(5), raw_data: { intake: { source_kind: "website_question" }, provenance: [{ rights: "unknown", source_kind: "website_question" }], creative_brief: { source_rights: "unknown" } } }
    ;(w.tables.content_topic_bank as Row[]).push(bad)
    const unk = start ? await quiet(() => start(w, { brokerageId: B1, topicId: bad.id, now: NOW, territory: "none" }, deps)) : null
    check("T55 NEGATIVE · a topic with unknown source rights starts nothing (held before any record or draft)", unk?.route === "hold" && /rights/i.test(String(unk?.reason)) && recorded.length === 1 && executed.length === 1, unk)
    const loop = code("lib/repurpose/refurbish-run.ts")
    const adImport = /from\s+["']@\/lib\/ads\/|import\(\s*["']@\/lib\/ads\//
    check("T55 · no automatic paid ads: the loop imports no ad-launch module", loop.length > 0 && !adImport.test(loop))
    check("T55 POSITIVE CONTROL · the ad-import finder catches a planted import", adImport.test(`import { launchCampaign } from "@/lib/ads/ad-manager"`))
  }

  // ══ §I T55 — first-party tracking: QR scans ══════════════════════════════════════════════════════════════════════════════
  section("§I T55 — postcard QR scans reach their topic as distinct human visitors of the campaign's own tenant")
  {
    // Driven ONLY through the scheduled door (aggregatePerformance); the distinct-visitor counter is module-private. The rule is
    // proven by EQUALITY, never by a hardcoded score: the noisy world must score exactly like a clean world of the same 9
    // visitors, and a clean world with MORE visitors must score differently (so the equality is not a flat, blind score).
    const TQ = id(), TQ2 = id(), DM = id(), QR = id()
    const agg = await load("lib/content-intel/performance-aggregator.ts").catch(() => null)
    // traffic_class is the live CHECK's vocabulary (scripts/check-vocabularies.ts: bot / human_likely / repeat).
    const clean = (n: number) => Array.from({ length: n }, (_, i) => ({ id: id(), qr_code_id: QR, brokerage_id: B1, visitor_key: `v${i}`, traffic_class: "human_likely" }))
    const noisy: Row[] = []
    for (let i = 0; i < 9; i++) for (let k = 0; k <= i % 3; k++) noisy.push({ id: id(), qr_code_id: QR, brokerage_id: B1, visitor_key: `v${i}`, traffic_class: k === 0 ? "human_likely" : "repeat" })
    for (let i = 0; i < 50; i++) noisy.push({ id: id(), qr_code_id: QR, brokerage_id: B1, visitor_key: `bot${i}`, traffic_class: "bot" })
    for (let i = 0; i < 30; i++) noisy.push({ id: id(), qr_code_id: QR, brokerage_id: B2, visitor_key: `x${i}`, traffic_class: "human_likely" })
    for (let i = 0; i < 5; i++) noisy.push({ id: id(), qr_code_id: QR, brokerage_id: B1, visitor_key: null, traffic_class: "human_likely" })
    const run = async (scans: Row[]) => {
      const w = world({
        content_topic_uses: [
          { id: id(), topic_id: TQ, asset_type: "direct_mail_postcard", asset_id: DM, brokerage_id: B1, used_at: iso(0) },
          // ANOTHER tenant's use row naming B1's campaign (a forged / mis-filed claim) must earn that tenant's topic nothing.
          { id: id(), topic_id: TQ2, asset_type: "direct_mail_postcard", asset_id: DM, brokerage_id: B2, used_at: iso(0) },
        ],
        direct_mail_campaigns: [{ id: DM, brokerage_id: B1, qr_code_id: QR }],
        qr_scan_events: scans,
        content_topic_bank: [{ id: TQ, brokerage_id: B1, topic_title: "Roof permits in Pace", performance_score: 0 }, { id: TQ2, brokerage_id: B2, topic_title: "Roof permits in Milton", performance_score: 0 }],
      })
      const { threw } = agg?.aggregatePerformance ? await drive(async () => agg.aggregatePerformance()) : { threw: absent("aggregatePerformance") }
      const scoreOf = (t: string) => (w.tables.content_topic_bank as Row[]).find((r) => r.id === t)?.performance_score
      return { w, threw, score: scoreOf(TQ), foreign: scoreOf(TQ2) }
    }
    const n = await run(noisy), c9 = await run(clean(9)), c40 = await run(clean(40))
    check("T55 · the scheduled aggregator folds the postcard's QR visitors into the topic's performance score (it read no scan before)", !n.threw && typeof n.score === "number" && n.score > 0, { threw: n.threw, score: n.score })
    check("T55 · repeats count once and bot, visitorless and other-tenant scans add NOTHING: the noisy postcard scores exactly like 9 clean visitors", !n.threw && !c9.threw && typeof n.score === "number" && n.score > 0 && n.score === c9.score, { noisy: n.score, clean9: c9.score })
    check("T55 POSITIVE CONTROL · the score is not flat: 40 clean visitors score differently from 9", typeof c9.score === "number" && typeof c40.score === "number" && c40.score !== c9.score, { clean9: c9.score, clean40: c40.score })
    check("T55 NEGATIVE · another tenant's use row naming the campaign earns its topic NOTHING (the positive control is the score above)", !n.threw && n.foreign === 0 && typeof n.score === "number" && n.score > 0, { score: n.score, foreign: n.foreign })
    check("T55 · counts only: the aggregator wrote no visitor key anywhere (POSITIVE CONTROL: the same finder sees it in the scans read)", !JSON.stringify(n.w.writes).includes("\"v1\"") && JSON.stringify(n.w.tables.qr_scan_events).includes("\"v1\""))
  }

  // ══ §J T55 — the four "them first" treatments ════════════════════════════════════════════════════════════════════════════
  section("§J T55 — four original \"them first\" treatments: evidence slots, provenance, next step, fair-housing review")
  {
    const tf = await load("lib/marketing/them-first-draft-brief.ts").catch(() => null)
    const list: Row[] = tf?.THEM_FIRST_TOPIC_TREATMENTS ? [...tf.THEM_FIRST_TOPIC_TREATMENTS] : []
    const compose = fn(tf, "composeThemFirstTreatment")
    check("T55 · four treatments, each with a required evidence slot, a practical next step, formats and a guardrail", list.length === 4 && list.every((t) => t.slots?.some((s: Row) => s.required) && !!t.nextStep && t.formats?.length > 0 && !!t.guardrail), list.map((t) => t.key))
    const empty = compose ? compose("roof_permit_selling", { simulated: true }) : null
    check("T55 NEGATIVE · with no evidence a treatment is NEEDS EVIDENCE (nothing invented), names the missing county, and stays SIMULATED", empty?.status === "needs_evidence" && empty?.missing?.includes("the county name") && empty?.simulated === true && empty?.evidence?.length === 0, empty ? { status: empty.status, missing: empty.missing } : absent("composeThemFirstTreatment"))
    const ev = (fact: string, sourceName: string) => ({ fact, sourceName, sourceUrl: "https://www.santarosa.fl.gov/permits", observedAt: iso(-2), rights: "public_citation" })
    const full = compose ? compose("roof_permit_selling", { county: "Santa Rosa County", evidence: { permit_rule: ev("Re-roofing a house requires a county building permit and a final inspection before close-out.", "Santa Rosa County Building Inspections"), inspection_insurance: ev("Insurers commonly ask for a wind mitigation report after a roof replacement.", "Florida Office of Insurance Regulation") } }) : null
    check("T55 POSITIVE · with sourced facts the treatment is READY FOR AN ORIGINAL DRAFT, each fact carrying its source and date", full?.status === "ready_for_draft" && full?.provenance?.length === full?.evidence?.length && full?.evidence?.length >= 1 && full?.fairHousing?.reviewed === true && full?.basis === "generic_safe", full ? { status: full.status, provenance: full.provenance } : null)
    const named = compose ? compose("pcs_timeline_listing", { evidence: { local_market_pace: ev("Sgt. Miller's family listed in 12 days after orders arrived.", "local news") } }) : null
    check("T55 NEGATIVE · a slot that names a service member is refused (general community guidance, never a named soldier)", named?.status === "needs_evidence" && named?.missing?.some((m: string) => /names a person/.test(m)), named ? named.missing : null)
    const steer = compose ? compose("local_event_traffic", { evidence: { event_fact: ev("Pace Fall Festival, Saturday at Pace Park — police said crime near the park is low.", "Santa Rosa County events calendar") } }) : null
    check("T55 NEGATIVE · steering in the evidence holds the treatment for a person's fair-housing review", steer?.status === "held_for_review" && steer?.fairHousing?.high?.length > 0, steer ? steer.fairHousing : null)
    const clean = compose ? compose("local_event_traffic", { evidence: { event_fact: ev("Pace Fall Festival, Saturday 9 a.m.–4 p.m. at Pace Park; Woodbine Road closes near the park.", "Santa Rosa County events calendar") } }) : null
    check("T55 POSITIVE CONTROL · the same treatment with a neutral event fact is ready for a draft", clean?.status === "ready_for_draft", clean ? { status: clean.status, high: clean.fairHousing?.high } : null)
  }

  // ══ §K T55 — cross-tenant patterns ═══════════════════════════════════════════════════════════════════════════════════════
  section("§K T55 — cross-tenant strategy patterns only with opt-in, anonymized, k-anonymous")
  {
    const nb = await load("lib/intelligence/network-benchmarks.ts").catch(() => null)
    const w = world({ brokerage_settings: [{ brokerage_id: B2, settings: { network_benchmarks_opt_in: { opted_in: true } } }] })
    const optIn = fn(nb, "readNetworkOptIn")
    const a = optIn ? await optIn(w, B1) : null, b = optIn ? await optIn(w, B2) : null
    check("T55 · opt-in is OFF by default and on only by an explicit opted-in setting", a === false && b === true, { a, b })
    const contrib = (n: number) => Array.from({ length: n }, (_, i) => ({ tenant: `tenant-${i}-${B1}`, metric: "content_performance", segment: { content_kind: "local_guide" }, numerator: 4, denominator: 10, events: 10 }))
    const publish = fn(nb, "publishBenchmarkCells")
    const four = publish ? publish(contrib(4), { start: iso(-90).slice(0, 10), end: iso(0).slice(0, 10) }) : null
    const five = publish ? publish(contrib(5), { start: iso(-90).slice(0, 10), end: iso(0).slice(0, 10) }) : null
    check("T55 NEGATIVE · four offices publish NO pattern (below the tenant floor)", four?.cells?.length === 0 && four?.suppressed?.belowTenants === 1, four?.suppressed)
    check("T55 POSITIVE · five offices publish one rounded cell that names no office", five?.cells?.length === 1 && !JSON.stringify(five?.cells).includes(B1), five?.cells?.[0])
  }

  // ══ §L T56 — review requests neutral ═════════════════════════════════════════════════════════════════════════════════════
  section("§L T56 — review requests: incentive, gating and rating pressure are flagged; a neutral ask passes")
  {
    const pol = await load("lib/reputation/review-ask-policy.ts").catch(() => null)
    const screen = fn(pol, "screenReviewAskCopy")
    const codes = (body: string) => (screen ? (screen({ body }) as Row[]).map((v) => v.code) : [])
    check("T56 NEGATIVE · an incentive for a review is flagged", codes("Leave us a review and we'll send you a $25 gift card as a thank-you!").includes("incentive"))
    check("T56 NEGATIVE · review gating (happy clients to the site, unhappy ones to us privately) is flagged", codes("If you loved working with us, please leave a review. If not, tell us privately first so we can fix it.").includes("gating"))
    check("T56 NEGATIVE · rating pressure is flagged", codes("Please give us 5 stars on Google — it means the world!").includes("rating_pressure"))
    const compose = fn(pol, "composeManualReviewAsk")
    const ask = compose ? compose({ firstName: "Pat", address: "12 Oak St", url: "https://g.page/r/guard-specimen/review" }) : null
    check("T56 POSITIVE CONTROL · the neutral manual ask passes the same screen clean", !!ask && screen?.(ask)?.length === 0, ask)
    // The drafted ask: the model's draft is screened and a flagged draft is returned WITH its violations (staged for a person).
    const AG = id(), TX = id(), C = id()
    const w = world({
      transactions: [{ id: TX, brokerage_id: B1, contact_id: C, property_address: "12 Oak St", deal_type: "sale", close_date: iso(-5).slice(0, 10) }],
      contacts: [{ id: C, contact_id: id(), brokerage_id: B1, first_name: "Pat", last_name: "Buyer" }],
      agents: [{ id: AG, brokerage_id: B1, user_id: U1 }], users: [{ id: U1, brokerage_id: B1, first_name: "Ann", last_name: "Agent" }],
      review_requests: [], ai_assistant_notes: [],
    })
    const rd = await load("lib/reputation/review-request-draft.ts").catch(() => null)
    const draft = fn(rd, "draftReviewRequest")
    const prompts: string[] = []
    const gen = (message: string) => async (a: { prompt: string }) => { prompts.push(a.prompt); return { object: { subject: "Thank you", message, keyPoints: [], personalizedOpener: "", softAsk: "", directAsk: "" } } }
    const input = { brokerageId: B1, transactionId: TX, agentId: AG, platform: "google", channel: "email", reviewUrl: "https://g.page/r/guard-specimen/review" }
    const bad = draft ? await quiet(() => draft(w, input, { generate: gen("Leave a 5-star review and get a $50 gift card!"), senderVoiceBlock: async () => null })) : null
    check("T56 NEGATIVE · an incentivized draft is retried once and still comes back FLAGGED (never staged clean)", (bad as any)?.success === true && ((bad as any)?.violations ?? []).length > 0 && prompts.length === 2, { violations: (bad as any)?.violations, prompts: prompts.length })
    check("T56 · the drafting prompt carries the neutral-ask rules", prompts.length > 0 && Array.isArray(pol?.REVIEW_ASK_PROMPT_RULES) && pol.REVIEW_ASK_PROMPT_RULES.every((r: string) => prompts[0].includes(r)))
    prompts.length = 0
    const good = draft ? await quiet(() => draft(w, { ...input }, { generate: gen("Thank you for trusting me with your move. If you have a moment, I'd value an honest review: https://g.page/r/guard-specimen/review"), senderVoiceBlock: async () => null })) : null
    check("T56 POSITIVE CONTROL · a neutral draft passes in one attempt with no violations", (good as any)?.success === true && ((good as any)?.violations ?? []).length === 0 && prompts.length === 1, { violations: (good as any)?.violations, prompts: prompts.length })
    check("T56 · no model was called outside the injected seam", G.__W159G.modelCalls === 0)
  }

  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log("  - " + f)) }
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_G_PASS" : "WAVE159_G_FAIL")
  console.log(`BLIND SPOTS:
  · SIMULATED: in-memory client — row security, CHECKs, FKs and UNIQUE indexes (except the ledger's idempotency key) are NOT
    executed; the tenant predicates and gates in TypeScript are what is driven. No live database, no provider: the page
    transport, the paid transport client, the Apify actor runner and the model router are counted seams.
  · The ladder's terms were read from public pages on 2026-12-03/04; Nextdoor's member agreement, Reddit's data API terms and
    Eventbrite's terms were NOT REACHED and are listed so. Terms change; the guard checks that a row is dated, not that the
    terms still say what the row summarizes.
  · The checkpoint's topic-only purpose still lets a public Nextdoor post through if a NEW caller skips the door — §D's
    stripped-source rule (every caller decides rights first; nobody else uses the purpose) is what holds that line.
  · The Reddit producer runs on public listing JSON with no API agreement on record (ladder status "terms not verified"); it is
    listed, not gated, here.
  · Spend authority is judged on the source TYPE (Apify actor, YouTube search); a per-run budget edited later through another
    path is not seen here — the create and switch-on doors are the two this guard drives.
  · The QR attribution counts distinct visitor keys as the scan route stores them; a visitor who clears cookies counts twice.
  · Treatments are composed from evidence a caller supplies; nothing here fetches a county rule. The fair-housing review is the
    pattern list + the steering list, not a person.
  · Review requests: the screen is a pattern list; a paraphrased incentive the patterns do not know is not seen.`)
  if (failed > 0) process.exit(1)
}
main().catch((e) => { console.error(e); process.exit(1) })
