#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo is a fetchable image (sandbox host)
/**
 * scripts/wave159-g-guard.ts — wave 159, lane 159G. LAWFUL COMMUNITY, TREND AND LOCAL-MARKET CREATIVE INTELLIGENCE
 * (the Nextdoor / Facebook-groups replacement). Owner: "if we can't use nextdoor and facebook groups then we need to find the
 * same info some other way as well as tracking." Acceptance owned: 55 (lawful local topic creation), 56 (review requests
 * neutral), 62 (no unauthorized Nextdoor / Facebook scrape). Directive lines 160–170.
 *
 * Every rule DRIVES a real product entrypoint (imported from ROOT) on the in-memory client (scripts/in-memory-supabase.ts). The
 * page transport, the Apify actor runner, the paid transport client, the model router, the e-mail provider and the PeopleData
 * transport are COUNTED seams installed through registerHooks — no product file is edited, no provider is called. String scans
 * read comment-stripped source (scripts/strip-comments.ts) and every absence carries a POSITIVE CONTROL.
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
 *  §M  G159-17 "them first" (resume, owner OC-25) — Reddit STAYS: the Reddit cron door files a reworded consumer question into the
 *      ONE pool through public, credential-free access, excludes hiring and new-agent posts, stores no author and no lead; a
 *      Reddit author's OWN first-person statement is a person signal on the promotion path (consent required, nothing sent).
 *      Typed evidence: a permit is PROPERTY evidence, a PCS bulletin an AREA / TOPIC signal. Negative controls: invented person from
 *      a search, unsolicited identification, a lightly rephrased competitor post, protected-attribute targeting, forbidden scraping,
 *      stale / unmeasured trend. Three examples run source → pool → arbiter → original draft → canonical approval → suppression →
 *      results feedback (same-tenant crediting).
 *  §N  G159-17 follow-up — the EDUCATION and OMNIPRESENCE executors the arbiter names, each driven end to end. Education: a
 *      public PCS bulletin → the ONE pool → the arbiter (newsletter, pickTopics) → the cadence stager → an original issue → the
 *      canonical approval door → the REAL send door and the REAL dispatcher (only the e-mail provider is a counted seam).
 *      Omnipresence: one measured question in enough distinct observations → the arbiter (omnipresence,
 *      planOmnipresenceSchedule) → an original master → approval → a channel variant pending its own approval. At the send door
 *      an unsubscribed, a suppression-listed and an over-touched reader are refused by the dispatcher, which records the gate
 *      and the reason; a second issue inside the newsletter cooldown is deferred with its reason.
 *  §O  OC-25 / G159-17 follow-up — A HANDLE IS NOT A NAME. A public handle + the person's own statement is a person signal. The
 *      REAL raw-record pipeline (lib/lead-pipeline/pipeline-processor.ts processRawRecord) on handle-only Reddit records: dormant
 *      PeopleData makes zero lookups; with the license switched on (SIMULATED) the lookup asks for the TOP tier only; a lower
 *      match is discarded, nothing stored; a top-tier match is stored with every field stamped identity_inferred + its source,
 *      born unconsented, never written onto a held record; the REAL dispatcher still refuses a suppressed inferred e-mail.
 *      F7 (follow-up 2) — INFERRED IS NOT VERIFIED: the top-tier match is stored with email_verified / mailing_address_verified
 *      false (the adapter's likelihood-based "verified" is refused at the write), the speed-to-lead and lead-nurture planners do
 *      not pick it, and the REAL enrichment drain's re-match keeps the flags false and every inferred stamp.
 *  §P  Follow-up 2 — THE INFERRED-IDENTITY OUTREACH POLICY (identity_inferred_outreach, ONE named policy in the one suppression
 *      read): driven at the REAL send door of every channel — e-mail and text and direct mail (lib/providers/dispatch.ts), calls
 *      (lib/voice/twilio-outbound.ts placeOutboundAiCall) — with every provider a counted seam and the network refused. An
 *      inferred-only address is refused with the policy's own reason (and the ledger records it); the same address also held
 *      from a first-party form, or a person who consented or replied, passes to the normal gates; another office's form does not
 *      count. Texts and calls are refused by the policy AND, with the owner's switch flipped, still by the TCPA evidence rule.
 *      DM is reply-only by construction (structural). The switch is one value.
 *  §Q  Follow-up 3 — THE ROW'S OWN OWNER. The three content-intel writes (the Reddit and Apify crons' last-run stamp, the topic
 *      score) are pinned through lib/kernel/tenant-scope.ts rowOwnerScope / applyRowOwnerScope: a tenant (`= id`), the platform's
 *      OWN row (exactly null, a named branch, `IS NULL`), or REFUSED (empty, blank, missing). Driven on the real doors: A's source
 *      writes only A's rows, the platform's only platform rows, and an empty / missing tenant makes 0 reads, 0 runs, 0 writes.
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
// PROOF REACH (lane 159U): this guard loads lib/content-intel/topic-intake.ts at runtime (load() below), so the static import graph cannot see it; this
// erased type-only import states the dependency (no runtime effect) so scripts/opposite-missing-census.ts counts TOPIC_TREND_POLICY_WIDTH as read by a proof.
import type {} from "../lib/content-intel/topic-intake"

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
  connectorCalls: [] as Row[],
  connectorReply: null as null | ((req: Row) => unknown),
  emails: [] as Row[],
  pdlCalls: [] as Row[],
  pdlReply: null as null | ((q: Row) => unknown),
  pdlLicensed: false,
  sms: [] as Row[],
  dials: 0,
  lobVerifies: [] as Row[],
  fetchAttempts: [] as string[],
  // The owner's switch for the inferred-identity outreach policy, overridden for one run only (null = the module's own value).
  inferredOutreachMode: null as null | string,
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
  // COUNTED single egress (the Reddit producer's transport): every request is recorded as sent — the guard judges its access
  // method (no login, no credential) — and answered from a fixture; nothing leaves the process.
  "@/lib/agentic-os/connector-gateway": `export * from ${JSON.stringify(fileUrl("lib/agentic-os/connector-gateway.ts"))}; export async function callConnector(req){ const L = globalThis.__sandboxLogo?.(req); if (L) return L; globalThis.__W159G.connectorCalls.push(req); const f = globalThis.__W159G.connectorReply; return f ? f(req) : { ok: false, status: 0, error: "counting seam — no network" } }`,
  // COUNTED e-mail provider (SIMULATED): the real messaging module, its one e-mail entrypoint replaced by a counter. The dispatcher
  // above it (lib/providers/dispatch.ts dispatchEmail — every gate) is REAL; nothing is sent.
  // The text entrypoint likewise (§P): the dispatcher above it (dispatchSms — every gate) is REAL; nothing is sent.
  "@/lib/providers/messaging": `export * from ${JSON.stringify(fileUrl("lib/providers/messaging/index.ts"))}; export async function sendEmail(a){ globalThis.__W159G.emails.push(a); return { success: true, provider: "simulated_email", providerMessageId: "sim-" + globalThis.__W159G.emails.length } }; export async function sendSMS(a){ globalThis.__W159G.sms.push(a); return { success: true, messageId: "sim-sms-" + globalThis.__W159G.sms.length, status: "queued" } }`,
  // COUNTED dial (§P): the step right before a call is placed — the tenant's Twilio credentials — is a counter that answers
  // "not configured", so a call that passed every gate is counted and never dialled. The gate stack above it is REAL.
  // Lane TR (Dec 23): the dialer now takes its account AND number from the sender decision (resolveTelephoneSender, `dial: true`),
  // which reads the credentials inside the module — so that call is the counted step too (the counter would otherwise go blind).
  "@/lib/voice/twilio-tenancy": `export * from ${JSON.stringify(fileUrl("lib/voice/twilio-tenancy.ts"))}; import { resolveTelephoneSender as realResolveTelephoneSender } from ${JSON.stringify(fileUrl("lib/voice/twilio-tenancy.ts"))}; export async function resolveTenantTwilioCreds(){ globalThis.__W159G.dials++; return null }; export async function resolveTelephoneSender(svc, input){ if (input && input.dial) { globalThis.__W159G.dials++; return { ok: false, reason: "no_account", message: "SIMULATED: not configured in this proof." } } return realResolveTelephoneSender(svc, input) }`,
  // COUNTED Lob address verification (§P): the CASS check a lead postcard buys before printing.
  "@/lib/external/lob-address-verify": `export * from ${JSON.stringify(fileUrl("lib/external/lob-address-verify.ts"))}; export async function verifyAddressViaLob(a){ globalThis.__W159G.lobVerifies.push(a); return { data: null, cost: 0 } }`,
  // THE OWNER'S SWITCH (§P): the real policy module, its one switch readable per run (getter) so the TCPA evidence rule can be
  // proved with the policy off. Absent an override the module's own value is used.
  "@/lib/lead-pipeline/social-identity-resolve": `import * as R from ${JSON.stringify(fileUrl("lib/lead-pipeline/social-identity-resolve.ts"))}; export * from ${JSON.stringify(fileUrl("lib/lead-pipeline/social-identity-resolve.ts"))}; export const IDENTITY_INFERRED_OUTREACH_POLICY = { get name(){ return (R.IDENTITY_INFERRED_OUTREACH_POLICY && R.IDENTITY_INFERRED_OUTREACH_POLICY.name) || "identity_inferred_outreach" }, get mode(){ const m = globalThis.__W159G.inferredOutreachMode; return m || (R.IDENTITY_INFERRED_OUTREACH_POLICY && R.IDENTITY_INFERRED_OUTREACH_POLICY.mode) || "refuse_until_self_identified" } }`,
  // COUNTED PeopleData transport (SIMULATED): the real adapter module, its one person/enrich entrypoint replaced by a counter that
  // answers from the run's fixture (§O decides the score and whether the fixture honours the asked min_likelihood). Nothing is bought.
  "@/lib/providers/peopledata/client": `export * from ${JSON.stringify(fileUrl("lib/providers/peopledata/client.ts"))}; export async function enrichPerson(_key, q){ const G = globalThis.__W159G; G.pdlCalls.push(q); const f = G.pdlReply; return f ? f(q) : { ok: false, status: 404, data: null, error: "counting seam — no match" } }`,
  // The platform PeopleData LICENSE, switched on for one §O run only (SIMULATED): the real chooser module; its three account
  // answers (the license, the pre-pull plan, and the drain's route filter licensedContactRoute) are replaced only while
  // pdlLicensed is set — otherwise they are the module's own (dormant by declaration).
  "@/lib/ai-isa/property-lookup-rail": `import * as R from ${JSON.stringify(fileUrl("lib/ai-isa/property-lookup-rail.ts"))}; export * from ${JSON.stringify(fileUrl("lib/ai-isa/property-lookup-rail.ts"))}; export function isPlatformProviderLicensed(p, a){ return (globalThis.__W159G.pdlLicensed && p === "peopledata") || R.isPlatformProviderLicensed(p, a) }; export function decidePrePull(n){ return globalThis.__W159G.pdlLicensed && ((n && n.providers) || []).includes("peopledata") ? { stage: "go", reasons: [] } : R.decidePrePull(n) }; export function licensedContactRoute(route, a){ const r = R.licensedContactRoute ? R.licensedContactRoute(route, a) : route; return globalThis.__W159G.pdlLicensed && route && (route.providers || []).includes("peopledata") && !r.providers.includes("peopledata") ? { ...r, providers: route.providers.filter((p) => p === "peopledata" || r.providers.includes(p)) } : r }`,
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
// Type-level only: a callback that returns `any` (a dynamically imported module) inferred T as unknown through `() => Promise<T>`.
async function quiet<T>(fn: () => Promise<T> | T): Promise<Awaited<T>> {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
async function drive<T>(fn: () => Promise<T> | T): Promise<{ r: Awaited<T> | undefined; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
async function withEnv<T>(names: Record<string, string | null>, fn: () => Promise<T>): Promise<T> {
  const prev: Record<string, string | undefined> = {}
  for (const [k, v] of Object.entries(names)) { prev[k] = process.env[k]; if (v === null) delete process.env[k]; else process.env[k] = v }
  try { return await fn() } finally { for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v } }
}
/** The network is REFUSED for the run: every fetch is recorded and rejected, so a fixture person can never leave the process
 *  (§O and §P assert the record is empty — a refusal here is a finding, not a pass). */
async function noNetwork<T>(f: () => Promise<T> | T): Promise<Awaited<T>> {
  const f0 = globalThis.fetch
  globalThis.fetch = (async (input: unknown) => {
    G.__W159G.fetchAttempts.push(String((input as { url?: string } | null)?.url ?? input))
    throw new Error("wave159-g-guard: network refused — nothing leaves the process")
  }) as typeof fetch
  try { return await f() } finally { globalThis.fetch = f0 }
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
    // Wave 159 (lane QD): a paid data purchase needs an APPROVED CAP (no cap ⇒ no paid call) — each tenant carries a priced plan tier.
    brokerages: [{ id: B1, logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, status: "active", state: "fl", plan_tier: "brokerage" }, { id: B2, logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, status: "active", state: "fl", plan_tier: "brokerage" }],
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
/**
 * WAVE 159 ROUND Y (lane Y10 — owner ruling DG-06, SUPERSEDING the OC-25 "keep Reddit for scraping content and users" ruling this
 * guard's §M / §Q were written under): an automated Reddit read now runs ONLY inside the platform's recorded, CO-SIGNED Reddit data
 * agreement (lib/content-intel/reddit-scraper.ts decideRedditAccess — two superadmin_audit_log rows: the licensing owner records,
 * a second staff member co-signs). The topic door's positives below therefore seed that record; WITHOUT it the same door makes ZERO
 * Reddit requests (driven, with a positive control, in scripts/wave159-y10-guard.ts N20). Fixed past dates — no clock.
 */
function redditPlatformLicenseRows(subreddits: string[]): Row[] {
  const licenseId = id()
  const license = {
    agreementKind: "commercial_data_agreement", agreementReference: "W159G-FIXTURE-0001", counterparty: "Fixture counterparty", signedOn: "2026-01-02T00:00:00.000Z",
    endpoints: ["subreddit_top_listing"], purposes: ["topic_research"], subreddits, rateLimitPerMinute: 60, retentionDays: 30, deletionPropagationHours: 24,
    aiUse: "derived_topics_only", effectiveAt: "2026-01-02T00:00:00.000Z", expiresAt: null,
  }
  return [
    { id: id(), action: "platform.data_license.reddit.recorded", actor_user_id: id(), actor_email: null, target_type: "platform_data_license", target_id: licenseId, created_at: "2026-01-02T00:00:00.000Z", details: { license_id: licenseId, license, staff_role: "providers" } },
    { id: id(), action: "platform.data_license.reddit.cosigned", actor_user_id: id(), actor_email: null, target_type: "platform_data_license", target_id: licenseId, created_at: "2026-01-03T00:00:00.000Z", details: { license_id: licenseId, staff_role: "sentinel" } },
  ]
}
/**
 * EXACT COUNTS for the in-memory client. scripts/in-memory-supabase.ts ignores `select(cols, { count: "exact", head })` — every
 * such query reads `count: undefined`, which the over-touch cap, the newsletter cooldown and the stager's once-a-day check all read
 * as ZERO (measured in §N's first run: a reader with three e-mails in the window was mailed a fourth). This wraps one world so a
 * counted select returns the number of matching rows (and no rows when `head` is set). The count is taken after `.limit()` — no
 * counted query driven here sets one.
 */
function withCounts(m: MemClient): MemClient {
  const from0 = (m as any).from
  ;(m as any).from = (table: string) => {
    const b = from0(table)
    let counted = false, head = false
    const sel = b.select, then0 = b.then
    b.select = (c?: string, o?: { count?: string; head?: boolean }) => { if (o?.count) { counted = true; head = o.head === true } return sel(c) }
    b.then = (res: (v: any) => unknown, rej?: (e: unknown) => unknown) => then0((r: any) => res(counted && !r.error ? { ...r, count: Array.isArray(r.data) ? r.data.length : 0, data: head ? null : r.data } : r), rej)
    return b
  }
  return m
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
/**
 * The structural finder for THE GATE (§O): inside identityInferredOutreachPolicy every `return` is `null` (step aside) or
 * `refuse(` (whose result is `suppressed: true`); its one call site returns only a truthy verdict; and the stamp reader
 * (inferredIdentityStamps) is called nowhere else in the gate. Reads stripped source with strings blanked.
 */
function policyOnlyRefuses(src: string): string[] {
  const s = blankStrings(stripComments(src))
  const start = s.search(/\basync function identityInferredOutreachPolicy\s*\(/)
  if (start < 0) return ["no identityInferredOutreachPolicy in the gate"]
  const endAt = s.indexOf("\n}\n", start)
  const end = endAt < 0 ? s.length : endAt
  const body = s.slice(start, end)
  const out: string[] = []
  for (const m of body.matchAll(/\breturn\b[ \t]*([^\n]*)/g)) {
    if (!/^(null\b|refuse\()/.test(m[1].trim())) out.push(`the policy returns something other than null or a refusal: return ${m[1].trim().slice(0, 60)}`)
  }
  if (!/const refuse = \([^)]*\)[^=\n]*=>\s*\(\{\s*suppressed: true,/.test(body)) out.push("the policy's refusal does not build suppressed: true")
  const declAt = s.indexOf("identityInferredOutreachPolicy(", start)
  const sites = [...s.matchAll(/\bidentityInferredOutreachPolicy\(/g)].map((m) => m.index ?? 0).filter((i) => i !== declAt)
  if (sites.length !== 1) out.push(`the policy is called from ${sites.length} places (expected exactly one)`)
  else if (!/const (\w+) = await identityInferredOutreachPolicy\([^)]*\)\s*if \(\1\) return \1\b/.test(s.slice(Math.max(0, sites[0] - 40), sites[0] + 200))) {
    out.push("the call site does something other than return the refusal")
  }
  for (const m of s.matchAll(/\binferredIdentityStamps\(/g)) if ((m.index ?? 0) < start || (m.index ?? 0) > end) out.push("the stamp is read outside the policy")
  return out
}

/**
 * The structural finder for THE DRAIN (§O): every use of `identityInferred` in enrichment-orchestrator.ts is its declaration,
 * a `!identityInferred && …` that forces a "verified" flag false, or the provenance layer that re-stamps the match as inferred
 * with the prior inferred stamps spread LAST. Reads stripped source with strings blanked.
 */
function drainOnlyForcesFalse(src: string): string[] {
  const s = blankStrings(stripComments(src))
  const uses = [...s.matchAll(/\bidentityInferred\b/g)].map((m) => m.index ?? 0)
  if (uses.length === 0) return ["the drain never reads the inferred stamp"]
  const out: string[] = []
  for (const at of uses) {
    const around = s.slice(Math.max(0, at - 6), at + 160)
    const ok = /^const identityInferred = Object\.keys\(priorInferred\)\.length > 0/.test(s.slice(at - 6))
      || (s[at - 1] === "!" && /^identityInferred && /.test(s.slice(at, at + 20)))
      // a provider's 'verified' flag ANDed with "not inferred" (the drain keeps `mvRaw === true` first — conversion-gate's rule)
      || (s[at - 1] === "!" && /const (?:mailingVerified|emailFlagVerified): boolean = [^\n;]*=== true && !$/.test(s.slice(Math.max(0, at - 160), at)))
      || /^identityInferred\s*\?\s*\{\s*\.\.\.stampFieldProvenance\([^}]*\),\s*\.\.\.priorInferred\s*\}/.test(s.slice(at, at + 200))
    if (!ok) out.push(`a use that neither forces a flag false nor keeps the stamp: …${around.replace(/\s+/g, " ").slice(0, 90)}…`)
  }
  return out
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

  // ══ §M G159-17 — them first: ONE verified pool; Reddit stays (OC-25); typed evidence; the negative controls; three examples ═══
  section("§M G159-17 — one verified pool (Reddit stays, OC-25), typed evidence, the negative controls, three source → draft → approval → results examples")
  {
    const ms = await load("lib/intent/movement-signals.ts").catch(() => null)
    const classify = fn(ms, "classifyEvidenceSignal"), refer = fn(ms, "referEvidenceSignal")
    const ti = await load("lib/content-intel/topic-intelligence.ts").catch(() => null)
    const arbiter = fn(ti, "routeTopicEvidence")
    const rr = await load("lib/repurpose/refurbish-run.ts").catch(() => null)
    const start = fn(rr, "startTopicRefurbish")
    const agg = await load("lib/content-intel/performance-aggregator.ts").catch(() => null)
    const sup = await load("lib/kernel/compliance/check-suppression.ts").catch(() => null)
    const checkSup = fn(sup, "checkSuppression")
    const sma = await load("app/actions/social-media-automation.ts").catch(() => null)
    const approve = fn(sma, "approveSocialPost")
    const intakeIdeas = fn(intake, "intakeTopicIdeas")
    const C = (o: Row) => (classify ? classify({ brokerageId: B1, reference: `ref-${id()}`, observedAt: iso(0), marketingConsent: "unknown", capturedBy: "automation", rights: "public_read", sourceAccess: "public", ...o }, NOW) : null)

    // ── M1 · the Reddit TOPIC door (app/api/cron/content-intel-reddit GET) — permitted access only, ideas reworded, promotion excluded
    const A1 = id(), UO = id(), UX = id(), RS = id(), MS = id(), C1 = id(), C2 = id(), C3 = id()
    const w = world({
      users: [
        { id: U1, brokerage_id: B1, user_type: "agent", status: "active", deleted_at: null },
        { id: UO, brokerage_id: B1, user_type: "broker_owner", status: "active", deleted_at: null },
        { id: UX, brokerage_id: B2, user_type: "broker_owner", status: "active", deleted_at: null },
      ],
      agents: [{ id: A1, user_id: U1, brokerage_id: B1 }],
      social_media_accounts: [
        { id: id(), brokerage_id: B1, agent_id: A1, platform: "linkedin", is_active: true },
        { id: id(), brokerage_id: B1, agent_id: A1, platform: "facebook", is_active: true },
      ],
      content_topic_sources: [
        { id: RS, brokerage_id: B1, source_type: "reddit", is_active: true, label: "r/Pensacola", source_config: { subreddit: "Pensacola", window: "week" }, last_run_at: null },
        { id: MS, brokerage_id: B1, source_type: "manual", is_active: true, label: "guard", source_config: {} },
      ],
      content_topic_uses: [], social_posts: [], repurposed_content_log: [], notifications: [], newsletter_campaigns: [], newsletter_video_renders: [],
      contacts: [
        { id: C1, contact_id: id(), brokerage_id: B1, email: "reader-one@guard.invalid" },
        { id: C2, contact_id: id(), brokerage_id: B1, email: "reader-two@guard.invalid", email_unsubscribed: true },
        { id: C3, contact_id: id(), brokerage_id: B1, email: "reader-three@guard.invalid" },
      ],
      contact_suppression_list: [{ id: id(), brokerage_id: B1, contact_id: C3, email: "reader-three@guard.invalid", channel: "email", reason: "unsubscribed" }],
      platform_suppression_list: [],
      // Y10 (DG-06): the platform's co-signed Reddit agreement covering this community for topic research (see redditPlatformLicenseRows).
      superadmin_audit_log: redditPlatformLicenseRows(["pensacola"]),
    })
    const SELF = "We keep hearing different things about flood zones and insurance quotes near the river."
    const child = (d: Row) => ({ data: { over_18: false, stickied: false, url: "https://www.reddit.com/r/Pensacola", created_utc: Math.floor(NOW.getTime() / 1000) - 2 * 86_400, subreddit: "Pensacola", ...d } })
    G.__W159G.connectorCalls = []
    G.__W159G.connectorReply = () => ({ ok: true, status: 200, data: { data: { children: [
      child({ id: "r1", title: "First-time buyers: what should we ask about flood insurance before making an offer in Pace?", selftext: SELF, ups: 412, num_comments: 96, permalink: "/r/Pensacola/comments/r1/flood/" }),
      child({ id: "r2", title: "We're hiring agents! Join our growing team at Bayside Realty", selftext: "Top splits, great culture — apply today.", ups: 3, num_comments: 0, permalink: "/r/Pensacola/comments/r2/hiring/" }),
      child({ id: "r3", title: "Please welcome our newest agent Alex to the Bayside Realty family!", selftext: "Proud to grow our team.", ups: 5, num_comments: 1, permalink: "/r/Pensacola/comments/r3/welcome/" }),
    ] } } })
    const reddit = await load("app/api/cron/content-intel-reddit/route.ts").catch((e) => ({ __err: (e as Error).message }))
    const { r: rb, threw: rt } = await drive(async () => withEnv({ CRON_SECRET: "w159g-seam" }, async () => (await (reddit as any).GET(new Request("https://guard.invalid/api/cron/content-intel-reddit", { headers: { authorization: "Bearer w159g-seam" } }) as never) as Response).json()))
    G.__W159G.connectorReply = null
    const rres = (((rb as any)?.results ?? []) as Row[])[0]
    const redditTopics = (w.tables.content_topic_bank as Row[]).filter((t) => t.raw_data?.intake?.source_kind === "reddit_thread")
    check("OC-25 POSITIVE · Reddit STAYS: the Reddit door ran and filed the consumer question into THE ONE pool (one topic, reworded)", !rt && redditTopics.length === 1 && rres?.fetched === 3, { threw: rt, result: rres, topics: redditTopics.map((t) => t.topic_title) })
    const permitted = (q: Row) => q?.auth?.style === "none" && String(q?.baseUrl) === "https://www.reddit.com" && /\/top\.json$/.test(String(q?.path)) && !Object.keys(q?.headers ?? {}).some((h) => /^(authorization|cookie)$/i.test(h))
    const calls = G.__W159G.connectorCalls as Row[]
    check("OC-25 · permitted access only: every Reddit request is the public listing with NO credential, NO cookie and NO login", calls.length === 1 && calls.every(permitted), calls.map((q) => ({ auth: q?.auth, path: q?.path, headers: Object.keys(q?.headers ?? {}) })))
    check("OC-25 POSITIVE CONTROL · the same access rule catches a credentialed request", !permitted({ ...calls[0], auth: { style: "bearer" }, headers: { Authorization: "Bearer planted" } }))
    const stored = JSON.stringify(w.tables.content_topic_bank)
    check("G159-17 NEGATIVE · hiring posts and new-agent announcements are excluded from viral-idea promotion (nothing stored from them)", (rres?.excluded ?? 0) >= 2 && !/hiring|newest agent|join our/i.test(stored), { excluded: rres?.excluded })
    check("G159-17 · ideas, never copy: the thread's own words are not stored, and the stored title passes the product's near-copy rule", !!redditTopics[0] && !stored.includes(SELF) && fn(intake, "rewordedNearCopyProblem")?.(redditTopics[0].topic_title, `First-time buyers: what should we ask about flood insurance before making an offer in Pace? ${SELF}`) === null, redditTopics[0]?.topic_title)
    check("OC-25 · the topic path is never a person: ZERO Raw Lead / Lead / Contact writes, no author handle kept", !w.writes.some((x: Row) => ["raw_scraped_leads", "leads"].includes(String(x.table)) && x.op !== "delete") && !/"author|"username|u\//.test(stored))
    // Wave 159 round Y review (B3/B5): the rule is that the topic path CREATES no person. The Reddit cron now also runs the retention
    // sweep, whose only write to raw_scraped_leads is a DELETE of an aged Reddit-sourced row (it removes a person, never makes one),
    // so a delete is not a "write" for this rule; any insert/upsert/update still fails it.
    const srcRow = (w.tables.content_topic_sources as Row[]).find((s) => s.id === RS)
    check("G159-17 · the door's last-run stamp is pinned to the source's own tenant and counted (recorded once, no error)", !!srcRow?.last_run_at && !rres?.error, { last_run_at: srcRow?.last_run_at, error: rres?.error })

    // ── M2 · OC-25 person path: a person signal ONLY from the person's own words; no invented or guessed identity
    const own = C({ sourceKind: "public_post", sourceKey: "pp_reddit_relocation", text: "We just got PCS orders to Eglin and need to sell our house in Pace before July.", author: { handle: "eglin_bound" }, sourceUrl: "https://www.reddit.com/r/Pensacola/comments/r9/pcs/", publishedAt: iso(-2) })
    check("OC-25 POSITIVE · a Reddit author's OWN first-person housing statement (own declared PCS context) is a person signal on the promotion path, consent required, nothing sent", own?.scope === "person_signal" && own?.disposition === "promotion_path" && own?.referral?.consentRequired === true && own?.referral?.sends === false && own?.referral?.manager === "ai_isa", own ? { scope: own.scope, disposition: own.disposition, code: own.reasonCode } : absent("classifyEvidenceSignal"))
    check("OC-25 · its identity is the author's own statement — no name, no guessed match (identity method recorded)", own?.envelope?.identity_confidence?.match === "record_key" && own?.envelope?.identity_confidence?.method === "the author's own statement" && !/"(full_?name|first_?name|last_?name|email|phone)"/.test(JSON.stringify(own?.envelope ?? {})), own?.envelope?.identity_confidence)
    const google = C({ sourceKind: "public_post", sourceKey: "pp_web_mention_life_event", text: "Jane Doe on Elm Street in Pace is moving to Texas next month.", sourceUrl: "https://www.google.com/search?q=pace+moving", publishedAt: iso(-1) })
    check("G159-17 NEGATIVE · an invented person from a Google search (a third party named by someone else) is NOT a person signal", google?.scope !== "person_signal" && google?.disposition === "raw_data_hold" && !google?.referral, google ? { scope: google.scope, disposition: google.disposition, code: google.reasonCode } : null)
    const unattributed = C({ sourceKind: "public_post", sourceKey: "pp_reddit_relocation", text: "We need to sell our house in Pace this summer.", author: null, sourceUrl: "https://www.reddit.com/r/Pensacola/comments/r8/x/", publishedAt: iso(-1) })
    check("G159-17 NEGATIVE · unsolicited identification: a statement with no author of its own is never tied to anyone (RawData, no referral)", unattributed?.disposition === "raw_data_hold" && unattributed?.reasonCode === "attribution_incomplete" && !unattributed?.referral, unattributed ? { disposition: unattributed.disposition, code: unattributed.reasonCode } : null)

    // ── M3 · typed evidence: a permit starts as PROPERTY evidence; a PCS bulletin is an AREA / TOPIC signal
    const permit = C({ sourceKind: "permit_record", rights: "public_record", addressKey: "123-elm-st-pace-fl", address: "123 Elm St, Pace FL" })
    check("G159-17 · a permit with no person the tenant holds is PROPERTY evidence only — never a person, never moving intent", permit?.scope === "property_signal" && permit?.disposition === "property_record" && !permit?.referral, permit ? { scope: permit.scope, disposition: permit.disposition } : null)
    const linked = C({ sourceKind: "permit_record", rights: "public_record", addressKey: "123-elm-st-pace-fl", marketingConsent: "granted", personLink: { subject: { type: "contact", id: C1 }, method: "parcel_owner_match", confidence: 0.95, threshold: 0.9 } })
    check("G159-17 · even linked to a consented contact, a permit means 'renovated — the property-prep guide', and the framing forbids implying a move", linked?.referral?.behaviour === "property_prep_guide" && /never say or imply that they are moving/i.test(String(linked?.referral?.framing)) && linked?.disposition !== "promotion_path", linked?.referral)
    const bulletin = C({ sourceKind: "base_bulletin", rights: "public_record", text: "PCS season: the base housing office expects heavy summer moves.", area: "Pace", territoryKey: "city:pace-fl", publishedAt: iso(-3), personLink: { subject: { type: "contact", id: C1 }, method: "rank_and_unit_guess", confidence: 0.99, threshold: 0.5 } })
    check("G159-17 · a PCS bulletin is an AREA / TOPIC signal: the offered person link is IGNORED (never a person, never a soldier)", bulletin?.scope === "market_or_topic_signal" && bulletin?.disposition === "topic_pool" && bulletin?.reasonCode === "bulletin_never_a_person" && bulletin?.envelope?.identity_confidence?.match === "none", bulletin ? { scope: bulletin.scope, code: bulletin.reasonCode, identity: bulletin.envelope?.identity_confidence } : null)
    const filedPcs = refer && bulletin ? await quiet(() => refer(w, { brokerageId: B1, sourceKind: "base_bulletin", reference: "bulletin-1", observedAt: iso(0), publishedAt: iso(-3), rights: "public_record", sourceAccess: "public", area: "Pace", territoryKey: "city:pace-fl", marketingConsent: "not_applicable", capturedBy: "automation" }, bulletin, { intakeTopics: intakeIdeas, topicSourceId: MS, now: NOW })) : null
    const pcsTopic = (w.tables.content_topic_bank as Row[]).find((t) => t.raw_data?.intake?.source_kind === "local_relocation_question")
    check("G159-17 POSITIVE · the bulletin is filed into THE ONE pool as a relocation explainer for everyone (names no one)", filedPcs?.status === "topic_filed" && !!pcsTopic && !JSON.stringify(pcsTopic).includes(C1) && !/eglin_bound|soldier|\bsgt\b/i.test(JSON.stringify(pcsTopic)), filedPcs)
    const trendObs = { sourceKind: "market_data", rights: "public_record", area: "Pace", territoryKey: "zip:32571", publishedAt: iso(-2), trend: { count: 9, priorCount: 3, windowDays: 30, datasetKey: "santa-rosa-permits" } }
    const trend = C(trendObs)
    const filedTrend = refer && trend ? await quiet(() => refer(w, { brokerageId: B1, reference: "permit-trend-1", observedAt: iso(0), marketingConsent: "not_applicable", capturedBy: "automation", sourceAccess: "public", ...trendObs }, trend, { intakeTopics: intakeIdeas, topicSourceId: MS, now: NOW })) : null
    const permitTopic = (w.tables.content_topic_bank as Row[]).find((t) => t.raw_data?.intake?.source_kind === "local_permit_trend")
    check("G159-17 POSITIVE · a MEASURED permit trend (counts only, no address, no owner) is filed into the pool", filedTrend?.status === "topic_filed" && !!permitTopic && !/123 elm|123-elm/i.test(JSON.stringify(permitTopic)), filedTrend)
    const educ = (t: Row | undefined) => (t && arbiter ? arbiter(t, NOW) : null)
    check("G159-17 · the arbiter picks EDUCATION for the permit trend and the bulletin (newsletter first, video / article alternates)", educ(permitTopic)?.route === "newsletter" && educ(pcsTopic)?.route === "newsletter", { permit: educ(permitTopic)?.route, pcs: educ(pcsTopic)?.route })

    // ── M4 · the remaining negative controls
    check("G159-17 NEGATIVE · a hot trend with no measured figure is not a trend (unknown, never invented virality)", C({ ...trendObs, trend: { count: 2, priorCount: 3, windowDays: 30, datasetKey: "x" } })?.reasonCode === "no_measured_trend")
    check("G159-17 NEGATIVE · a stale trend window is refused as current", C({ ...trendObs, publishedAt: iso(-60) })?.reasonCode === "stale_trend")
    const staleTopic = permitTopic ? { ...permitTopic, expires_at: iso(-1) } : undefined
    check("G159-17 NEGATIVE · the arbiter REFUSES a pooled hot topic whose freshness window ended (no action)", educ(staleTopic)?.route === "no_action", educ(staleTopic)?.why)
    check("G159-17 NEGATIVE · forbidden scraping: a closed Facebook group and a login-gated Nextdoor post are refused outright", C({ sourceKind: "group_post", sourceAccess: "closed_group", text: "Anyone selling in Pace?" })?.reasonCode === "closed_or_login_gated_group" && C({ sourceKind: "public_post", sourceAccess: "login_gated", text: "We are selling our house in Pace." })?.reasonCode === "closed_or_login_gated_group")
    const prot = C({ ...trendObs, audience: { segment: "church-goers" } }), neutral = C({ ...trendObs, audience: { segment: "homeowners" } })
    check("G159-17 NEGATIVE · protected-attribute targeting is refused (POSITIVE CONTROL: the same evidence with a neutral audience is filed)", prot?.reasonCode === "protected_class_audience" && neutral?.disposition === "topic_pool", { prot: prot?.reasonCode, neutral: neutral?.disposition })
    const pct2 = await load("lib/content-intel/public-chatter-topics.ts").catch(() => null)
    const derive = fn(pct2, "deriveRewordedTopic"), fence = fn(pct2, "fenceUntrusted")
    // A competitor post WITH a real-estate theme (curb appeal / staging), so the negative is judged by the near-copy rule and not by
    // an earlier "no theme" hold (measured: a theme-less ad pitch is held before any rewording — that would pass this check blind).
    const AD = "Selling your home in Pace this spring? Our proven 10-step plan starts with curb appeal and staging so homes sell fast and for top dollar."
    const light = derive && fence ? await derive(fence(AD), { sourceKind: "meta_ad_creative", geoLabel: "Pace", reword: async () => ({ title: "Selling your house in Pace this spring? Our proven 10-step plan starts with curb appeal and staging so houses sell quickly." }) }) : null
    const fresh = derive && fence ? await derive(fence(AD), { sourceKind: "meta_ad_creative", geoLabel: "Pace", reword: async () => ({ title: "What a spring listing timeline in Pace looks like, week by week" }) }) : null
    check("G159-17 NEGATIVE · a competitor post LIGHTLY REPHRASED is refused by the near-copy rule (the rephrase is never the topic)", !!light && light.status === "rule_derived" && /^model rewording refused/.test(String((light as Row).note ?? "")) && !String((light as Row).title ?? "").includes("10-step plan"), light)
    check("G159-17 POSITIVE CONTROL · a genuinely original idea from the same competitor post is accepted (same theme, same door)", (fresh as Row)?.status === "reworded", fresh)

    // ── M5 · THREE distinct source → topic → arbiter → original draft → approval → suppression → results examples
    const intakeOne = async (idea: Row) => { const r = intakeIdeas ? await quiet(() => intakeIdeas(w, { brokerageId: B1, ideas: [idea], now: NOW })) : null; return (w.tables.content_topic_bank as Row[]).find((t) => t.id === r?.rows?.[0]?.id) }
    const qTopic = await intakeOne({ sourceKind: "website_question", sourceId: MS, title: "What does a new roof change when you sell a home in Pace?", categories: ["seller_advice"], geo: { city: "Pace", state: "FL", label: "Pace" }, observedAt: iso(0), evidence: { kind: "measured", metric: "distinct_askers_30d", value: 14, unit: "count" }, rights: "first_party", brief: { consumer_question: "Does a new roof help when I sell my house in Pace?" } })
    const sTopic = await intakeOne({ sourceKind: "google_trends", sourceId: MS, title: "Property tax notices in Santa Rosa County", categories: ["finance"], geo: { city: "Milton", state: "FL", label: "Santa Rosa County" }, observedAt: iso(0), evidence: { kind: "measured", metric: "interest_over_time", value: 68, unit: "score_0_100" }, rights: "licensed", brief: { observation_key: "trend-tax-1", consumer_question: "How do I read my property tax notice and when can I appeal?" } })
    const DRAFTS: Record<string, string> = {
      reddit_thread: "Shopping near the river this spring? Before an offer goes in, ask the seller for any elevation certificate, get a flood quote on that exact address, and ask whether the current policy can transfer. Three calls now save a surprise at closing. #FirstHome",
      website_question: "Replaced the roof recently? Keep the final inspection sign-off and the wind-mitigation report together. Buyers' insurers ask for both, and having them ready shortens the back-and-forth once an offer arrives. #HomeSelling",
      google_trends: "Your tax bill is two numbers multiplied: the assessed value and the millage your city and schools set. Here is how to read the notice, when the appeal window opens and which exemptions to ask about. #PropertyTax",
    }
    const examples: Array<{ label: string; topic: Row | undefined; territory: "active" | "none" }> = [
      { label: "public Reddit question", topic: redditTopics[0], territory: "active" },
      { label: "community question asked on the site", topic: qTopic, territory: "none" },
      { label: "search trend", topic: sTopic, territory: "active" },
    ]
    // The arbiter's two other picks, on the same pooled rows: a MEASURED topic seen in enough DISTINCT observations earns
    // Omnipresence; a competitor concept earns Refurbish (an original piece) and never Omnipresence, however measured.
    const minObs = Number(ti?.TOPIC_ROUTE_POLICY?.omnipresenceMinObservations ?? NaN)
    const widely = sTopic ? { ...sTopic, raw_data: { ...sTopic.raw_data, independent_observations: minObs } } : undefined
    const fewer = sTopic ? { ...sTopic, raw_data: { ...sTopic.raw_data, independent_observations: minObs - 1 } } : undefined
    const rival = sTopic ? { ...sTopic, raw_data: { ...sTopic.raw_data, independent_observations: minObs + 5, intake: { ...sTopic.raw_data?.intake, source_kind: "meta_ad_creative" } } } : undefined
    check("G159-17 · the arbiter picks OMNIPRESENCE for a measured topic seen in enough distinct observations (POSITIVE CONTROL: one fewer stays education)",
      Number.isFinite(minObs) && educ(widely)?.route === "omnipresence" && educ(fewer)?.route === "newsletter", { minObs, widely: educ(widely)?.route, fewer: educ(fewer)?.route })
    check("G159-17 · the arbiter picks REFURBISH for a competitor concept (an original piece) — never Omnipresence, however often it was seen", educ(rival)?.route === "refurbish", educ(rival)?.why)
    const posts: Row[] = []
    for (const ex of examples) {
      const t = ex.topic
      const kind = String(t?.raw_data?.intake?.source_kind ?? "")
      const decided = educ(t)
      // The OFFICE CLAIM (content_topic_uses.agent_id, m357) — how the sessionless creative step resolves an accountable sender.
      ;(w.tables.content_topic_uses as Row[]).push({ id: id(), topic_id: t?.id, brokerage_id: B1, agent_id: A1, asset_type: "marketing_plan_item", asset_id: null, used_at: iso(0) })
      const res = start && t ? await quiet(() => start(w, { brokerageId: B1, topicId: t.id, now: NOW, territory: ex.territory }, { creative: {
        generate: async () => DRAFTS[kind] ?? "",
        entitle: async () => ({ allowed: true, reason: "guard: entitled" }),
        voice: async () => ({ voiceBriefText: "Warm, plain and local.", voiceVersion: "guard-v1", themFirstText: "Answer the reader's own question first." }),
        compliance: async () => ({ allowed: true, reason: null }),
        countUse: async () => {},
      } })) : null
      const post = (w.tables.social_posts as Row[]).find((p) => p.post_brief?.topic_id === t?.id)
      if (post) posts.push(post)
      const ledger = (w.tables.agent_action_ledger as Row[]).filter((r) => JSON.stringify(r).includes(String(t?.id)))
      check(`G159-17 EXAMPLE (${ex.label}) · pool → arbiter (${decided?.route ?? "none"}) → Refurbish → ONE original draft PENDING approval, recorded under campaign orchestrator`,
        !!t && !!decided && decided.route !== "no_action" && res?.started === true && post?.status === "draft" && post?.approval_status === "pending" && ledger.length >= 1 && ledger.every((r) => JSON.stringify(r).includes("campaign_orchestrator")),
        { route: decided?.route, start: res ? { route: res.route, reason: String(res.reason).slice(0, 200) } : null, post: post ? { status: post.status, approval: post.approval_status } : null, ledgerRows: ledger.length })
    }
    check("G159-17 · the three drafts are the drafted ORIGINALS (no source wording), one per topic", posts.length === 3 && new Set(posts.map((p) => p.post_brief?.topic_id)).size === 3 && !posts.some((p) => String(p.content).includes(SELF)), posts.map((p) => String(p.content).slice(0, 60)))
    // APPROVAL — the canonical door (app/actions/social-media-automation.ts approveSocialPost): another office is refused, the owner approves.
    const approveAs = async (ctx: Row, postId: string) => { G.__W159G.ctx = ctx; return (await drive(async () => approve(postId))).r as Row | undefined }
    const p0 = posts[0]
    const foreign = approve && p0 ? await approveAs({ isAuthenticated: true, brokerageId: B2, userId: UX, agentId: null, userType: "broker_owner" }, p0.id) : null
    check("G159-17 NEGATIVE · another office's owner cannot approve the draft (it stays pending)", !!p0 && (foreign as Row)?.success === false && (w.tables.social_posts as Row[]).find((p) => p.id === p0.id)?.approval_status === "pending", foreign)
    const approvals: Row[] = []
    for (const p of posts) approvals.push((approve ? await approveAs({ isAuthenticated: true, brokerageId: B1, userId: U1, agentId: A1, userType: "agent" }, p.id) : null) ?? { success: false, error: absent("approveSocialPost") })
    const approvedNow = posts.map((p) => (w.tables.social_posts as Row[]).find((x) => x.id === p.id))
    check("G159-17 POSITIVE · each draft is APPROVED by a person with authority through the canonical door (approved and scheduled, never self-approved by a job)", approvals.length === 3 && approvals.every((a) => a?.success === true) && approvedNow.every((p) => p?.approval_status === "approved" && p?.approved_by === U1), approvals.map((a) => a?.error ?? "ok"))
    // SUPPRESSION — the ONE suppression read every sender rides (C16): the education route's e-mail audience drops the suppressed.
    const sup1 = checkSup ? await quiet(() => checkSup({ brokerageId: B1, contactId: C1, channel: "email" }, { client: w })) : null
    const sup2 = checkSup ? await quiet(() => checkSup({ brokerageId: B1, contactId: C2, channel: "email" }, { client: w })) : null
    const sup3 = checkSup ? await quiet(() => checkSup({ brokerageId: B1, contactId: C3, email: "reader-three@guard.invalid", channel: "email" }, { client: w })) : null
    check("G159-17 · suppression holds on the send gate: an unsubscribed reader and a listed reader are refused, the consenting reader passes", sup1?.suppressed === false && sup2?.suppressed === true && sup3?.suppressed === true, { c1: sup1, c2: sup2, c3: sup3 })
    // RESULTS FEEDBACK — the approved posts' engagement reaches each topic's score; a forged use row of another tenant earns nothing.
    for (const p of approvedNow) if (p) p.engagement_data = { likes: 30, comments: 6, shares: 2 }
    // content_topic_uses.used_at is a column DEFAULT (now()) the in-memory client does not apply; the claim rows logTopicUses wrote get it here.
    for (const u of w.tables.content_topic_uses as Row[]) if (u.used_at === undefined) u.used_at = iso(0)
    const TB2 = id()
    ;(w.tables.content_topic_bank as Row[]).push({ id: TB2, brokerage_id: B2, topic_title: "Forged claim", performance_score: 0 })
    ;(w.tables.content_topic_uses as Row[]).push({ id: id(), topic_id: TB2, brokerage_id: B2, asset_type: "social_post", asset_id: approvedNow[0]?.id, used_at: iso(0) })
    // …and the other direction: tenant B2's use row naming B1's Reddit-example TOPIC, with B2's OWN (same-tenant) heavily engaged post.
    const XP = id()
    ;(w.tables.social_posts as Row[]).push({ id: XP, brokerage_id: B2, status: "published", approval_status: "approved", content: "another office's post", engagement_data: { likes: 10_000 } })
    ;(w.tables.content_topic_uses as Row[]).push({ id: id(), topic_id: examples[0].topic?.id, brokerage_id: B2, asset_type: "social_post", asset_id: XP, used_at: iso(0) })
    const { threw: at } = agg?.aggregatePerformance ? await drive(async () => agg.aggregatePerformance()) : { threw: absent("aggregatePerformance") }
    const scores = examples.map((ex) => (w.tables.content_topic_bank as Row[]).find((t) => t.id === ex.topic?.id)?.performance_score)
    check("G159-17 · results feedback: each example's approved post engagement lands in its topic's performance score", !at && scores.every((s) => typeof s === "number" && s > 0), { threw: at, scores })
    check("G159-17 NEGATIVE · another tenant's use row naming an approved post earns its topic NOTHING (same-tenant rule on social results)", !at && (w.tables.content_topic_bank as Row[]).find((t) => t.id === TB2)?.performance_score === 0 && scores.every((s) => typeof s === "number" && s > 0))
    check("G159-17 NEGATIVE · another tenant's use row naming THIS tenant's topic adds nothing to it: the Reddit example scores exactly like its two siblings with the same engagement (POSITIVE CONTROL: they are > 0)",
      !at && typeof scores[0] === "number" && scores[0] > 0 && scores[0] === scores[1] && scores[0] === scores[2], { scores })
    G.__W159G.ctx = null
  }

  // ══ §N G159-17 (follow-up) — the EDUCATION and OMNIPRESENCE executors end to end; suppression and fatigue at the REAL send door ══
  section("§N G159-17 — the education (newsletter) and omnipresence executors end to end; suppression and fatigue at the REAL send door")
  {
    const ms = await load("lib/intent/movement-signals.ts").catch(() => null)
    const classify = fn(ms, "classifyEvidenceSignal"), refer = fn(ms, "referEvidenceSignal")
    const ti = await load("lib/content-intel/topic-intelligence.ts").catch(() => null)
    const arbiter = fn(ti, "routeTopicEvidence")
    const intakeIdeas = fn(intake, "intakeTopicIdeas"), nearCopy = fn(intake, "rewordedNearCopyProblem")
    const stage = fn(await load("lib/marketing/newsletter-cadence.ts").catch(() => null), "stageNewsletterFromCadence")
    const author = fn(await load("lib/kernel/content-creators.ts").catch(() => null), "createNewsletterCampaign")
    const approveContent = fn(await load("lib/kernel/approval-sources.ts").catch(() => null), "approveContentSource")
    const sendDoor = await load("app/api/cron/publish-newsletters/route.ts").catch((e) => ({ __err: (e as Error).message }))
    const rr = await load("lib/repurpose/refurbish-run.ts").catch(() => null)
    const start = fn(rr, "startTopicRefurbish"), refurbishPass = fn(rr, "runTopicRefurbishPass")
    const approveSocial = fn(await load("app/actions/social-media-automation.ts").catch(() => null), "approveSocialPost")
    const followup = await load("lib/ai-isa/followup-policy.ts").catch(() => null)

    const A1 = id(), UO = id(), UX = id(), MS = id()
    const C_OK = id(), C_UNSUB = id(), C_LISTED = id(), C_TIRED = id(), C_QUIET = id()
    // Each reader below saved "marketing e-mail: yes" on their own preferences card, except C_QUIET (never touched it: marketing defaults OFF).
    const OPTED_IN = { notification_preferences: { marketing: true } }
    const contact = (cid: string, email: string, o: Row = {}): Row => ({ id: cid, contact_id: id(), brokerage_id: B1, email, unsubscribe_token: `tok-${cid.slice(0, 8)}`, metadata: OPTED_IN, ...o })
    const subscriber = (cid: string, email: string): Row => ({ id: id(), brokerage_id: B1, agent_id: A1, contact_id: cid, email, status: "subscribed", contact: null })
    const w = withCounts(world({
      // The brokerage of record carries what a marketing footer must name (CAN-SPAM: sender, postal address, License #).
      brokerages: [
        { id: B1, logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, name: "Guard Bay Realty", address: "100 Main St", city: "Pace", state: "FL", zip: "32571", license_number: "CQ0000001", license_state: "FL", status: "active", plan_tier: "brokerage" },
        { id: B2, logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, name: "Other Office Realty", status: "active", state: "FL", plan_tier: "brokerage" },
      ],
      users: [
        { id: U1, brokerage_id: B1, user_type: "agent", status: "active", deleted_at: null },
        { id: UO, brokerage_id: B1, user_type: "broker_owner", status: "active", deleted_at: null },
        { id: UX, brokerage_id: B2, user_type: "broker_owner", status: "active", deleted_at: null },
      ],
      agents: [{ id: A1, user_id: U1, brokerage_id: B1 }],
      feature_flags: [{ feature_key: "newsletter_engine", enabled: true, superadmin_only: false, solo_agent_access: true, team_access: true, brokerage_access: true, multi_location_access: true, solo_agent_limit: null, team_limit: null, brokerage_limit: null, multi_location_limit: null, beta: false, deprecated: false, sunset_date: null, rollout_percentage: 100 }],
      feature_access_overrides: [], feature_usage_tracking: [],
      social_media_accounts: [
        { id: id(), brokerage_id: B1, agent_id: A1, platform: "linkedin", is_active: true },
        { id: id(), brokerage_id: B1, agent_id: A1, platform: "facebook", is_active: true },
      ],
      content_topic_sources: [{ id: MS, brokerage_id: B1, source_type: "manual", is_active: true, label: "guard", source_config: {} }],
      content_topic_uses: [], social_posts: [], repurposed_content_log: [], notifications: [],
      newsletter_campaigns: [], newsletter_sections: [], newsletter_sends: [], newsletter_video_renders: [], newsletter_scheduled_sends: [],
      newsletter_subscribers: [
        subscriber(C_OK, "reader-ok@guard.invalid"), subscriber(C_UNSUB, "reader-unsub@guard.invalid"),
        subscriber(C_LISTED, "reader-listed@guard.invalid"), subscriber(C_TIRED, "reader-tired@guard.invalid"), subscriber(C_QUIET, "reader-quiet@guard.invalid"),
      ],
      contacts: [
        contact(C_OK, "reader-ok@guard.invalid"),
        contact(C_UNSUB, "reader-unsub@guard.invalid", { email_unsubscribed: true }),
        contact(C_LISTED, "reader-listed@guard.invalid"),
        contact(C_TIRED, "reader-tired@guard.invalid"),
        contact(C_QUIET, "reader-quiet@guard.invalid", { metadata: null }),
      ],
      contact_suppression_list: [{ id: id(), brokerage_id: B1, contact_id: C_LISTED, email: "reader-listed@guard.invalid", channel: "email", suppression_reason: "unsubscribed", source: "unsubscribe_link" }],
      platform_suppression_list: [],
      // FATIGUE: three e-mails already reached this reader inside the 14-day window (the email cap is 3 / 14 days).
      email_sends: [1, 3, 5].map((d) => ({ id: id(), brokerage_id: B1, contact_id: C_TIRED, sent_at: iso(-d) })),
      deconflict_suppression_log: [], qr_codes: [], outcome_reconciliations: [], self_heal_events: [],
    }))
    G.__W159G.emails = []

    // ── N1 · EDUCATION: a public PCS bulletin → the ONE pool → the arbiter (newsletter) → the newsletter executor (pickTopics) ─────
    const bulletinObs = { sourceKind: "base_bulletin", rights: "public_record", text: "PCS season: the base housing office expects heavy summer moves.", area: "Pace", territoryKey: "city:pace-fl", publishedAt: iso(-3) }
    const bulletin = classify ? classify({ brokerageId: B1, reference: "bulletin-n1", observedAt: iso(0), marketingConsent: "not_applicable", capturedBy: "automation", sourceAccess: "public", ...bulletinObs }, NOW) : null
    const filed = refer && bulletin ? await quiet(() => refer(w, { brokerageId: B1, reference: "bulletin-n1", observedAt: iso(0), marketingConsent: "not_applicable", capturedBy: "automation", sourceAccess: "public", ...bulletinObs }, bulletin, { intakeTopics: intakeIdeas, topicSourceId: MS, now: NOW })) : null
    const eduTopic = (w.tables.content_topic_bank as Row[]).find((t) => t.raw_data?.intake?.source_kind === "local_relocation_question")
    const eduRoute = eduTopic && arbiter ? arbiter(eduTopic, NOW) : null
    check("G159-17 EDUCATION · a public bulletin is pooled through THE ONE intake and the arbiter names the NEWSLETTER executor (pickTopics, asset newsletter_campaign)",
      filed?.status === "topic_filed" && !!eduTopic && eduRoute?.route === "newsletter" && /pickTopics/.test(String(eduRoute?.executor)), { filed: filed?.status, route: eduRoute?.route, executor: eduRoute?.executor })
    const staged = stage ? await quiet(() => stage({ brokerageId: B1, agentsId: A1 }, w, { now: NOW })) : null
    const camp = () => (w.tables.newsletter_campaigns as Row[]).find((c) => c.id === staged?.campaignId)
    check("G159-17 EDUCATION · the executor stages ONE gated issue whose subject IS the pooled topic (picked from the pool, not typed) — a draft waiting for a person",
      staged?.staged === true && camp()?.subject_line === eduTopic?.topic_title && camp()?.status === "draft" && camp()?.approval_status === "pending_review" && camp()?.is_ai_generated === true && camp()?.agent_id === A1,
      { staged, campaign: camp() ? { subject: camp()!.subject_line, status: camp()!.status, approval: camp()!.approval_status } : null, topic: eduTopic?.topic_title })
    // THE ORIGINAL DRAFT — the creator (lib/kernel/content-creators.ts createNewsletterCampaign, edit-in-place on the staged issue). The
    // copy below stands in for the model's output (SIMULATED); the creator, its section decomposer and the topic-use ledger are real.
    const SECTIONS = [
      { type: "intro", section_type: "intro", title: "Moving season, answered", content: "<p>If orders are taking you away from Pace this summer, the calendar matters more than the price. Here is the order of steps that keeps a sale from colliding with a report date.</p>" },
      { type: "market", section_type: "market_update", title: "A simple timeline", content: "<p>Eight weeks out: a pre-listing walk-through and a repair list. Six weeks: photos and pricing. Four weeks: on the market, with a closing date set after your move, so you are never paying two housing costs at once.</p>" },
      { type: "cta", section_type: "cta", title: "Ask us anything", content: "<p>Reply with your report date and we will send a week-by-week plan for your street.</p>" },
    ]
    const authored = author && staged?.campaignId ? await quiet(() => author({ ctx: { userId: U1, brokerageId: B1, agentId: A1 }, client: w, campaignId: staged.campaignId, title: `Moving season in Pace — ${NOW.toISOString().slice(0, 10)}`, subjectLine: staged.subject, content: SECTIONS, aiAuthored: true, seedTopicIds: [eduTopic?.id] })) : null
    const secs = (w.tables.newsletter_sections as Row[]).filter((s) => s.newsletter_id === staged?.campaignId)
    const body = secs.map((s) => String(s.content ?? "")).join(" ")
    check("G159-17 EDUCATION · the ORIGINAL draft is filed on the staged issue (sections decomposed, the bulletin's own words nowhere in it, near-copy rule passes) and still waits for approval",
      authored?.success === true && secs.length === SECTIONS.length && !body.includes(bulletinObs.text) && nearCopy?.(body.replace(/<[^>]+>/g, " "), bulletinObs.text) === null && camp()?.approval_status === "pending_review",
      { authored: authored?.success ?? authored, error: authored?.error, sections: secs.length, approval: camp()?.approval_status })
    await quiet(() => new Promise((r) => setTimeout(r, 20)))
    check("G159-17 EDUCATION · the issue is recorded as a use of its topic (the results loop can credit the topic for this newsletter)",
      (w.tables.content_topic_uses as Row[]).some((u) => u.topic_id === eduTopic?.id && u.asset_type === "newsletter_campaign" && u.asset_id === staged?.campaignId && u.brokerage_id === B1))

    // ── N2 · nothing leaves before approval; the canonical approval door (lib/kernel/approval-sources.ts approveContentSource) ──────
    const runDoor = async () => {
      const out = await drive(async () => withEnv({ CRON_SECRET: "w159g-seam", NEWSLETTER_FROM_DOMAIN: "mail.guard.invalid", NEXT_PUBLIC_APP_URL: "https://app.guard.invalid" }, async () =>
        (await ((sendDoor as any).GET(new Request("https://app.guard.invalid/api/cron/publish-newsletters", { headers: { authorization: "Bearer w159g-seam" } }) as never)) as Response).json()))
      return out
    }
    const pre = (sendDoor as any)?.GET ? await runDoor() : { r: null, threw: absent("publish-newsletters GET") }
    check("G159-17 EDUCATION · the REAL send door sends NOTHING while the issue waits for approval (0 provider calls, 0 send rows)",
      !pre.threw && G.__W159G.emails.length === 0 && (w.tables.newsletter_sends as Row[]).length === 0, { threw: pre.threw, processed: (pre.r as Row)?.campaigns_processed })
    const foreignApproval = approveContent && staged?.campaignId ? await quiet(() => approveContent("newsletter", staged.campaignId, { userId: UX, brokerageId: B2, isSuperadmin: false, userType: "broker_owner" })) : null
    check("G159-17 NEGATIVE · another office's owner cannot approve the issue (refused; it stays pending)", foreignApproval?.ok === false && camp()?.approval_status === "pending_review", foreignApproval)
    const approval = approveContent && staged?.campaignId ? await quiet(() => approveContent("newsletter", staged.campaignId, { userId: U1, brokerageId: B1, isSuperadmin: false, userType: "agent" })) : null
    check("G159-17 EDUCATION · the owning agent APPROVES through the canonical door: approved + scheduled with a send date (what the send door reads)",
      approval?.ok === true && camp()?.approval_status === "approved" && camp()?.status === "scheduled" && !!camp()?.send_date, { approval, campaign: camp() ? { status: camp()!.status, approval: camp()!.approval_status, send_date: camp()!.send_date } : null })

    // ── N3 · the REAL send door with the REAL dispatcher: suppression and fatigue refuse at dispatch and say why ──────────────────
    // The issue's video is rendered by another pipeline; its completed render row is seeded (SIMULATED) so the composition gate passes.
    ;(w.tables.newsletter_video_renders as Row[]).push({ id: id(), brokerage_id: B1, agent_id: A1, newsletter_campaign_id: staged?.campaignId, status: "completed", video_url: "https://cdn.guard.invalid/issue.mp4" })
    const sent1 = await runDoor()
    const result1 = (((sent1.r as Row)?.results ?? []) as Row[]).find((x) => x.campaign_id === staged?.campaignId)
    const sendRow = (cid: string) => (w.tables.newsletter_sends as Row[]).find((s) => s.campaign_id === staged?.campaignId && s.contact_id === cid)
    const ledgerFor = (cid: string) => (w.tables.agent_action_ledger as Row[]).filter((r) => r.action === "comms.email.send" && r.subject_id === cid)
    const refusal = (cid: string) => { const r = ledgerFor(cid)[0]; return r ? { status: r.status, by: r.detail?.refused_by ?? null, why: String(r.detail?.governance?.rationale ?? "") } : null }
    const emailed = (G.__W159G.emails as Row[]).map((e) => String(e.to))
    check("G159-17 SEND DOOR · POSITIVE CONTROL: the consenting reader is mailed through the REAL dispatcher (every gate passed) and the send is recorded 'sent' — exactly one provider call",
      !sent1.threw && emailed.length === 1 && emailed[0] === "reader-ok@guard.invalid" && sendRow(C_OK)?.status === "sent" && ledgerFor(C_OK).some((r) => r.status === "executed") && result1?.outcome === "sent",
      { threw: sent1.threw, emailed, result: result1 })
    const footer = String((G.__W159G.emails as Row[])[0]?.html ?? "")
    check("G159-17 SEND DOOR · the e-mail that went carries the marketing footer the dispatcher requires (Advertisement, sender, postal address, License #, a working unsubscribe link)",
      /Advertisement/.test(footer) && footer.includes("Guard Bay Realty") && /32571/.test(footer) && /License #/.test(footer) && /\/unsubscribe\?c=/.test(footer), footer.slice(-700))
    for (const [label, cid, gate, why] of [
      ["an UNSUBSCRIBED reader (contact flag)", C_UNSUB, "compliance_gate", /unsubscrib|opt/i],
      ["a reader on the SUPPRESSION LIST", C_LISTED, "compliance_gate", /suppress|unsubscrib/i],
      ["an over-touched reader (FATIGUE: 3 e-mails in 14 days)", C_TIRED, "deconflict_gate", /Over-touch: 3 email touches in last 14d/],
    ] as Array<[string, string, string, RegExp]>) {
      const r = refusal(cid)
      check(`G159-17 SEND DOOR · NEGATIVE: ${label} is REFUSED by the dispatcher, recorded 'suppressed', and the dispatcher's own record says which gate and why`,
        sendRow(cid)?.status === "suppressed" && r?.by === gate && why.test(r?.why ?? ""), { send: sendRow(cid)?.status, refusal: r })
    }
    const tiredLog = (w.tables.deconflict_suppression_log as Row[]).find((l) => l.contact_id === C_TIRED)
    check("G159-17 SEND DOOR · the fatigue refusal is also in the over-touch audit log the broker cockpit reads (outcome suppressed, the count and the cap)",
      !!tiredLog && tiredLog.outcome !== "allowed" && tiredLog.touches_in_window === 3 && tiredLog.policy_max === 3 && /Over-touch/.test(String(tiredLog.reason)), tiredLog)
    check("G159-17 SEND DOOR · a reader who never said yes to marketing e-mail is not mailed either (the door's own preference layer; recorded 'suppressed', the dispatcher never reached)",
      sendRow(C_QUIET)?.status === "suppressed" && ledgerFor(C_QUIET).length === 0 && !emailed.includes("reader-quiet@guard.invalid"))

    // ── N4 · CAMPAIGN FATIGUE: a second topic-born issue inside the newsletter cooldown is DEFERRED at the door with its reason ───
    const before = G.__W159G.emails.length
    const trendObs = { sourceKind: "market_data", rights: "public_record", area: "Pace", territoryKey: "zip:32571", publishedAt: iso(-2), trend: { count: 9, priorCount: 3, windowDays: 30, datasetKey: "santa-rosa-permits" } }
    const trend = classify ? classify({ brokerageId: B1, reference: "permit-trend-n4", observedAt: iso(0), marketingConsent: "not_applicable", capturedBy: "automation", sourceAccess: "public", ...trendObs }, NOW) : null
    if (refer && trend) await quiet(() => refer(w, { brokerageId: B1, reference: "permit-trend-n4", observedAt: iso(0), marketingConsent: "not_applicable", capturedBy: "automation", sourceAccess: "public", ...trendObs }, trend, { intakeTopics: intakeIdeas, topicSourceId: MS, now: NOW }))
    const staged2 = stage ? await quiet(() => stage({ brokerageId: B1, agentsId: A1 }, w, { now: NOW })) : null
    if (author && staged2?.campaignId) await quiet(() => author({ ctx: { userId: U1, brokerageId: B1, agentId: A1 }, client: w, campaignId: staged2.campaignId, title: "Permits in Pace", subjectLine: staged2.subject, content: [{ type: "intro", section_type: "intro", title: "Why your street is busy", content: "<p>More renovation permits were issued this month than last. Here is what a busy permit month means for a seller and what to ask a contractor.</p>" }], aiAuthored: true, seedTopicIds: [] }))
    if (approveContent && staged2?.campaignId) await quiet(() => approveContent("newsletter", staged2.campaignId, { userId: U1, brokerageId: B1, isSuperadmin: false, userType: "agent" }))
    ;(w.tables.newsletter_video_renders as Row[]).push({ id: id(), brokerage_id: B1, agent_id: A1, newsletter_campaign_id: staged2?.campaignId, status: "completed", video_url: "https://cdn.guard.invalid/issue-2.mp4" })
    const camp2 = () => (w.tables.newsletter_campaigns as Row[]).find((c) => c.id === staged2?.campaignId)
    const approved2 = camp2()?.approval_status === "approved" && camp2()?.status === "scheduled"
    const sent2 = await runDoor()
    const cooldown = (w.tables.deconflict_suppression_log as Row[]).find((l) => l.channel === "newsletter" && l.outcome === "suppressed_cooldown")
    check("G159-17 CAMPAIGN FATIGUE · a second approved topic-born issue inside the newsletter cooldown (1 per 7 days) is DEFERRED at the door: 0 new provider calls, the reason on the issue and in the audit log",
      approved2 && !sent2.threw && camp2()?.status === "deferred" && /^broadcast_cap:Broadcast cooldown: 1 newsletter sends in last 7d/.test(String(camp2()?.defer_reason)) && G.__W159G.emails.length === before && (w.tables.newsletter_sends as Row[]).every((s) => s.campaign_id !== staged2?.campaignId) && !!cooldown,
      { approved2, staged2, status: camp2()?.status, defer_reason: camp2()?.defer_reason, emails: G.__W159G.emails.length - before, cooldown: cooldown?.reason })
    const replay = await runDoor()
    check("G159-17 SEND DOOR · a later tick sends nothing twice (the sent issue is not re-mailed; the deferred one waits for a person)", !replay.threw && G.__W159G.emails.length === before && (w.tables.newsletter_sends as Row[]).filter((s) => s.campaign_id === staged?.campaignId).length === 5)

    // ── N5 · OMNIPRESENCE: a measured topic seen in enough distinct observations → the arbiter (omnipresence) → an original master →
    //        approval → the variant producer (planOmnipresenceSchedule) → a channel variant PENDING its own approval → approved ──────
    const minObs = Number(ti?.TOPIC_ROUTE_POLICY?.omnipresenceMinObservations ?? NaN)
    const omniIdea = (k: number): Row => ({ sourceKind: "google_trends", sourceId: MS, title: "Homeowners insurance renewals in Santa Rosa County", categories: ["finance"], geo: { city: "Milton", state: "FL", label: "Santa Rosa County" }, observedAt: iso(0), evidence: { kind: "measured", metric: "interest_over_time", value: 71, unit: "score_0_100" }, rights: "licensed", brief: { observation_key: `trend-ins-${k}`, consumer_question: "Why did my homeowners insurance renewal go up, and what can I ask my insurer?" } })
    for (let k = 1; k <= minObs; k++) if (intakeIdeas) await quiet(() => intakeIdeas(w, { brokerageId: B1, ideas: [omniIdea(k)], now: NOW }))
    const omniTopic = (w.tables.content_topic_bank as Row[]).find((t) => t.raw_data?.intake?.source_kind === "google_trends")
    const omniRoute = omniTopic && arbiter ? arbiter(omniTopic, NOW) : null
    check("G159-17 OMNIPRESENCE · the same measured question seen in enough DISTINCT observations is ONE pool row, and the arbiter names the OMNIPRESENCE executor (planOmnipresenceSchedule)",
      Number.isFinite(minObs) && (w.tables.content_topic_bank as Row[]).filter((t) => t.raw_data?.intake?.source_kind === "google_trends").length === 1 && omniTopic?.raw_data?.independent_observations === minObs && omniRoute?.route === "omnipresence" && /planOmnipresenceSchedule/.test(String(omniRoute?.executor)),
      { observations: omniTopic?.raw_data?.independent_observations, route: omniRoute?.route, executor: omniRoute?.executor })
    ;(w.tables.content_topic_uses as Row[]).push({ id: id(), topic_id: omniTopic?.id, brokerage_id: B1, agent_id: A1, asset_type: "marketing_plan_item", asset_id: null, used_at: iso(0) })
    const MASTER = "Insurance renewal up again? Ask your insurer three things: which discount a wind-mitigation report earns, whether a higher hurricane deductible changes the premium, and what a roof-age letter would save. #HomeInsurance"
    const VARIANT = "Renewal notice higher than last year? Before you shop around, ask for the wind-mitigation discount, price a higher hurricane deductible and request a roof-age letter. Small paperwork, real savings."
    const prompts: string[] = []
    const seams = {
      // SIMULATED model: the first call writes the master, every later call the channel variant.
      generate: async (p: unknown) => { prompts.push(JSON.stringify(p ?? "")); return prompts.length === 1 ? MASTER : VARIANT },
      entitle: async () => ({ allowed: true, reason: "guard: entitled" }),
      voice: async () => ({ voiceBriefText: "Warm, plain and local.", voiceVersion: "guard-v1", themFirstText: "Answer the reader's own question first." }),
      compliance: async () => ({ allowed: true, reason: null }),
      countUse: async () => {},
    }
    const started = start && omniTopic ? await quiet(() => start(w, { brokerageId: B1, topicId: omniTopic.id, now: NOW, territory: "active" }, { creative: seams })) : null
    const master = (w.tables.social_posts as Row[]).find((p) => p.post_brief?.topic_id === omniTopic?.id && p.post_brief?.role === "master")
    check("G159-17 OMNIPRESENCE · the starter files ONE original master PENDING approval that names the channels its variants are for (route both — refurbish + omnipresence)",
      started?.started === true && started?.route === "both" && master?.status === "draft" && master?.approval_status === "pending" && Array.isArray(master?.post_brief?.variants_wanted) && master.post_brief.variants_wanted.length >= 1,
      { started: started ? { route: started.route, started: started.started, reason: String(started.reason).slice(0, 200) } : null, master: master ? { status: master.status, wanted: master.post_brief?.variants_wanted } : null })
    const passDeps = { creative: seams }
    const early = refurbishPass ? await quiet(() => refurbishPass(w, B1, { now: NOW, max: 0 }, passDeps)) : null
    check("G159-17 OMNIPRESENCE · NEGATIVE: no variant is made from a master nobody approved yet", (early?.variants ?? -1) === 0 && !(w.tables.social_posts as Row[]).some((p) => p.post_brief?.role === "variant"), early)
    const approveSocialAs = async (ctx: Row, postId: string) => { G.__W159G.ctx = ctx; return (await drive(async () => approveSocial(postId))).r as Row | undefined }
    const mOk = approveSocial && master ? await approveSocialAs({ isAuthenticated: true, brokerageId: B1, userId: U1, agentId: A1, userType: "agent" }, master.id) : null
    const made = refurbishPass ? await quiet(() => refurbishPass(w, B1, { now: NOW, max: 0 }, passDeps)) : null
    const variants = (w.tables.social_posts as Row[]).filter((p) => p.post_brief?.role === "variant" && p.post_brief?.master_post_id === master?.id)
    const policyRead = fn(followup, "loadFollowupPolicy") ? await quiet(() => followup.loadFollowupPolicy(w, B1)) : null
    const gapHours = Number((policyRead as Row | null)?.policy?.guardrails?.minHoursBetweenTouches ?? NaN)
    const slotOf = (p: Row | undefined) => Date.parse(String(p?.scheduled_for ?? p?.scheduled_at ?? ""))
    check("G159-17 OMNIPRESENCE · once the master is APPROVED, the variant producer files one channel-native variant per wanted platform, PENDING its own approval, spaced by the tenant's touch gap",
      mOk?.success === true && (made?.variants ?? 0) === master?.post_brief?.variants_wanted?.length && variants.length === master?.post_brief?.variants_wanted?.length && variants.every((v) => v.status === "draft" && v.approval_status === "pending" && master.post_brief.variants_wanted.includes(v.platform)) && Number.isFinite(gapHours) && variants.every((v) => slotOf(v) - NOW.getTime() >= gapHours * 3_600_000 - 60_000),
      { approved: mOk?.success, made, gapHours, variants: variants.map((v) => ({ platform: v.platform, status: v.status, approval: v.approval_status, at: v.scheduled_for ?? v.scheduled_at })) })
    check("G159-17 OMNIPRESENCE · the variant is written FROM the approved master (its words are the variant's source) and is its own channel copy, not the master pasted",
      prompts.length === 1 + variants.length && !!master && (prompts[1] ?? "").includes(String(master.content).slice(0, 60)) && variants.every((v) => String(v.content) !== String(master.content) && String(v.content).startsWith("Renewal notice")), { prompts: prompts.length, variant: variants.map((v) => String(v.content).slice(0, 60)) })
    const again = refurbishPass ? await quiet(() => refurbishPass(w, B1, { now: NOW, max: 0 }, passDeps)) : null
    check("G159-17 OMNIPRESENCE · a replayed pass makes nothing twice (one ledger claim per master)", (again?.variants ?? -1) === 0 && (w.tables.social_posts as Row[]).filter((p) => p.post_brief?.master_post_id === master?.id).length === variants.length)
    const v0 = variants[0]
    const vForeign = approveSocial && v0 ? await approveSocialAs({ isAuthenticated: true, brokerageId: B2, userId: UX, agentId: null, userType: "broker_owner" }, v0.id) : null
    const vOk = approveSocial && v0 ? await approveSocialAs({ isAuthenticated: true, brokerageId: B1, userId: U1, agentId: A1, userType: "agent" }, v0.id) : null
    check("G159-17 OMNIPRESENCE · the variant is approved through the canonical door by the tenant's own person (another office is refused first)",
      vForeign?.success === false && vOk?.success === true && (w.tables.social_posts as Row[]).find((p) => p.id === v0?.id)?.approval_status === "approved", { vForeign, vOk })
    G.__W159G.ctx = null
  }

  // ══ §O OC-25 / G159-17 (follow-up) — a handle is not a name: the PeopleData lookup of a public social handle ═══════════════════════
  section("§O OC-25 — a public handle + own statement stays a person signal; a provider match is kept only at the top tier, stamped, and gated")
  // The inferred lead the REAL pipeline (and the REAL drain) wrote — §P judges the outreach policy on exactly that record.
  let o3Lead: Row | null = null
  {
    const sir = await load("lib/lead-pipeline/social-identity-resolve.ts").catch(() => null)
    const decide = fn(sir, "decideHandleIdentityMatch")
    const TOP = Number(sir?.HANDLE_IDENTITY_TOP_LIKELIHOOD ?? NaN), CAP = String(sir?.IDENTITY_INFERRED_CAPABILITY ?? "")
    const pp = await load("lib/lead-pipeline/pipeline-processor.ts").catch((e) => ({ __err: (e as Error).message }))
    const processRaw = fn(pp, "processRawRecord")
    const dispatch = await load("lib/providers/dispatch.ts").catch(() => null)
    const ms = await load("lib/intent/movement-signals.ts").catch(() => null)

    // O1 · the person signal: the author's own first-person statement under their own public handle.
    const STATEMENT = "We just got PCS orders to Eglin and need to sell our house in Pace before July."
    const own = fn(ms, "classifyEvidenceSignal")?.({ brokerageId: B1, reference: "reddit-o1", observedAt: iso(0), marketingConsent: "unknown", capturedBy: "automation", sourceAccess: "public", sourceKind: "public_post", sourceKey: "pp_reddit_relocation", text: STATEMENT, author: { handle: "eglin_bound" }, sourceUrl: "https://www.reddit.com/r/Pensacola/comments/o1/pcs/", publishedAt: iso(-1) }, NOW)
    check("OC-25 PERSON SIGNAL · a public handle + the person's OWN first-person statement is a person signal for the Lead Desk (promotion path, the ISA, consent required, nothing sent) — no name attached",
      own?.scope === "person_signal" && own?.disposition === "promotion_path" && own?.referral?.manager === "ai_isa" && own?.referral?.consentRequired === true && own?.referral?.sends === false && !/"(full_?name|first_?name|last_?name|email|phone)"/.test(JSON.stringify(own?.envelope ?? {})),
      own ? { scope: own.scope, disposition: own.disposition } : absent("classifyEvidenceSignal"))

    // O2 · the rule, pure: the provider's TOP tier is kept and stamped; anything below — or unscored — is discarded.
    const v10 = decide?.({ provider: "peopledata", likelihood: TOP, profileUrl: "https://www.instagram.com/eglin_bound" })
    const v9 = decide?.({ provider: "peopledata", likelihood: TOP - 1, profileUrl: "https://www.instagram.com/eglin_bound" })
    const vNone = decide?.({ provider: "peopledata", likelihood: null, profileUrl: "https://www.instagram.com/eglin_bound" })
    check("OC-25 RULE · a handle match is kept ONLY at the provider's top tier (10 of 10 on PeopleData's scale) and carries the identity_inferred stamp with its source; one below the top, or unscored, is discarded",
      TOP === 10 && v10?.keep === true && v10.stamp?.capability === CAP && CAP === "person.identity_inferred" && v10.stamp?.source === "peopledata" && v9?.keep === false && /discarded, nothing stored/.test(String(v9?.reason)) && vNone?.keep === false,
      { TOP, v10, v9, vNone })

    // O3 · THE REAL raw-record pipeline (lib/lead-pipeline/pipeline-processor.ts processRawRecord) on a handle-only social record.
    // RE-POINTED (wave 159 round Y, lane Y10 — owner ruling DG-06 + the integrator: "ZERO automated Reddit calls and no
    // handle→person resolution", SUPERSEDING the OC-25 ruling this section was written under): a REDDIT handle is never looked up
    // at all now (lib/lead-pipeline/social-identity-resolve.ts NO_HANDLE_IDENTITY_SOURCES — driven, with its positive control, in
    // scripts/wave159-y10-guard.ts N20). The inference rules this section proves (top tier only, discard below it, stamp
    // identity_inferred, born unconsented, inferred is not verified) still bind every handle source that MAY be resolved, so the
    // same records are now an Instagram handle (instagram_intent). Every assertion is unchanged.
    // The platform PeopleData account is dormant by declaration — first proved here (zero lookups) — then switched ON for the run
    // (SIMULATED license) so the path that would run after activation is the one judged.
    // F7: the person carries a structured street address, so PeopleData's own mapping calls BOTH the e-mail and the address
    // "verified" on its likelihood alone (the positive control below proves it does).
    const PERSON = { id: "pdl-sim-1", full_name: "dana rivera", first_name: "dana", last_name: "rivera", emails: [{ address: "dana.rivera@guard-mail.com", type: "personal" }], phone_numbers: ["+18505550142"], birth_year: 1986, sex: "female", job_title: "nurse", location_locality: "pace", location_region: "florida", location_street_address: "14 harbor view dr", location_postal_code: "32571" }
    const rawRow = (rid: string, handle: string): Row => ({ id: rid, brokerage_id: B1, source: "instagram_intent", source_channel: "instagram_intent", source_origin: "brokerage", processing_status: "pending", created_at: iso(0), observed_at: iso(0), signal_at: iso(-1), raw_data: { text: STATEMENT }, normalized_preview: { username: handle, city: "Pace", state: "FL", intentType: "selling", intentSignals: ["selling"], sourceUrl: "https://www.instagram.com/p/o1pcs/" }, lead_id: null, error_message: null })
    const R0 = id(), R1 = id(), R2 = id(), R3 = id(), R4 = id(), CH = id()
    const w = world({
      users: [{ id: U1, brokerage_id: B1, user_type: "agent", status: "active", deleted_at: null }],
      raw_scraped_leads: [rawRow(R0, "eglin_bound"), rawRow(R1, "pace_mover"), rawRow(R2, "navarre_seller"), rawRow(R3, "milton_family"), rawRow(R4, "held_contact")],
      leads: [], lead_deduplication_log: [], person_identities: [], person_identity_evidence: [], vendor_usage_tracking: [],
      contacts: [{ id: CH, contact_id: id(), brokerage_id: B1, first_name: "Robin", last_name: "Held", email: "robin.held@guard-mail.com", phone: null, deleted_at: null }],
      contact_suppression_list: [{ id: id(), brokerage_id: B1, contact_id: null, email: "dana.rivera@guard-mail.com", channel: "email", suppression_reason: "unsubscribed", source: "unsubscribe_link" }],
      platform_suppression_list: [],
    })
    G.__W159G.pdlCalls = []; G.__W159G.emails = []
    // The provider fixture: `score` is what PeopleData would score this handle; it answers only at or above the asked
    // min_likelihood, exactly as the API does — unless `ignoreFloor` (a NEGATIVE CONTROL: a provider that answers below it).
    const reply = (score: number, person: Row, ignoreFloor = false) => (q: Row) =>
      (ignoreFloor || score >= Number(q.minLikelihood ?? 0)) ? { ok: true, status: 200, data: { status: 200, likelihood: score, data: person }, error: null } : { ok: false, status: 404, data: null, error: "no match at or above min_likelihood" }
    G.__W159G.fetchAttempts = []
    const run = async (rid: string) => drive(() => noNetwork(() => processRaw(rid, B1)))
    const rawOf = (rid: string) => (w.tables.raw_scraped_leads as Row[]).find((r) => r.id === rid)
    const leadOf = (rid: string) => (w.tables.leads as Row[]).find((l) => Array.isArray(l.source_raw_ids) && l.source_raw_ids.includes(rid))
    // Any table but the suppression list the run seeded with the e-mail (O4's "the person said stop").
    const anywhere = (needle: string) => Object.entries(w.tables).some(([t, rows]) => t !== "contact_suppression_list" && JSON.stringify(rows ?? []).toLowerCase().includes(needle))

    // dormant by declaration: zero lookups, nothing stored, the record stays raw with its handle and its words
    G.__W159G.pdlReply = reply(10, PERSON)
    const d0 = processRaw ? await run(R0) : { r: undefined, threw: absent("processRawRecord") }
    check("OC-25 · TODAY the platform PeopleData account is dormant: a handle-only social record makes ZERO lookups, stores no name, and stays raw with its handle and its own words",
      !d0.threw && G.__W159G.pdlCalls.length === 0 && !leadOf(R0) && rawOf(R0)?.processing_status === "insufficient_identity_for_promotion" && rawOf(R0)?.normalized_preview?.username === "eglin_bound" && rawOf(R0)?.raw_data?.text === STATEMENT && !anywhere("rivera"),
      { threw: d0.threw, lookups: G.__W159G.pdlCalls.length, status: rawOf(R0)?.processing_status })

    G.__W159G.pdlLicensed = true
    try {
      // a provider that would match only at 8: asked for the top tier, it answers nothing — no bill, nothing stored
      G.__W159G.pdlCalls = []; G.__W159G.pdlReply = reply(8, PERSON)
      const d1 = await run(R1)
      const asked = (G.__W159G.pdlCalls as Row[])[0]
      check("OC-25 · the handle lookup asks for the TOP tier only (min_likelihood 10, by profile URL, no name/e-mail/phone sent); a lower match is not returned — nothing billed, nothing stored, the record stays raw",
        !d1.threw && G.__W159G.pdlCalls.length === 1 && asked?.minLikelihood === TOP && asked?.profile === "https://www.instagram.com/pace_mover" && !asked?.name && !asked?.email && !asked?.phone && !leadOf(R1) && rawOf(R1)?.processing_status === "insufficient_identity_for_promotion" && !anywhere("rivera"),
        { threw: d1.threw, asked, status: rawOf(R1)?.processing_status })

      // NEGATIVE CONTROL: a provider that answers BELOW the asked tier anyway — the match is discarded before anything is built
      G.__W159G.pdlCalls = []; G.__W159G.pdlReply = reply(8, PERSON, true)
      const d2 = await run(R2)
      check("OC-25 NEGATIVE · a lower-confidence match that arrives anyway is DISCARDED, not stored: no lead, no name / e-mail / phone on any row, the record stays raw",
        !d2.threw && G.__W159G.pdlCalls.length === 1 && !leadOf(R2) && rawOf(R2)?.processing_status === "insufficient_identity_for_promotion" && !rawOf(R2)?.normalized_preview?.demographics && !anywhere("rivera") && !anywhere("8505550142"),
        { threw: d2.threw, status: rawOf(R2)?.processing_status, leaked: anywhere("rivera") })

      // the top tier: stored, and every field it lands says it was inferred, from whom
      G.__W159G.pdlCalls = []; G.__W159G.pdlReply = reply(10, PERSON)
      const d3 = await run(R3)
      const lead = leadOf(R3)
      const fp = (lead?.enrichment_profile?.field_provenance ?? {}) as Record<string, Row>
      const landed = ["first_name", "last_name", "email", "phone"]
      check("OC-25 · a TOP-TIER match is stored, and every field it lands (name, e-mail, phone, the profile's own) is stamped identity_inferred with its source — never an ordinary enrichment stamp (POSITIVE CONTROL for the leak finder above: it now finds the name)",
        !d3.threw && !!lead && lead.email === "dana.rivera@guard-mail.com" && anywhere("rivera") && anywhere("8505550142") && landed.every((k) => fp[k]?.capability === CAP && fp[k]?.source === "peopledata") && Object.values(fp).every((s) => s?.capability !== "person.enrich_identity") && rawOf(R3)?.normalized_preview?.identity_inferred?.capability === CAP,
        { threw: d3.threw, lead: !!lead, stamps: Object.fromEntries(Object.entries(fp).map(([k, s]) => [k, `${s?.source}/${s?.capability}`])), raw: rawOf(R3)?.normalized_preview?.identity_inferred })
      const evidence = ((w.tables.person_identity_evidence as Row[] | undefined) ?? []).filter((l) => [R3, lead?.id].includes(l.entity_id))
      check("OC-25 · the inferred identity is born UNCONSENTED and its person evidence says identity_inferred too (who inferred it, at what confidence)",
        lead?.lifecycle_state === "unconsented" && evidence.length === 2 && evidence.every((l) => l.detail?.identity_inferred?.capability === CAP && l.detail?.identity_inferred?.source === "peopledata" && l.detail?.identity_inferred?.matchConfidence === 1),
        { lifecycle: lead?.lifecycle_state, evidence: evidence.map((l) => ({ type: l.entity_type, flagged: l.detail?.identity_inferred ?? null })) })
      const card = fn(await load("lib/lead-pipeline/enrichment-column-map.ts").catch(() => null), "fieldProvenanceForDisplay")?.(lead?.enrichment_profile, { includeFinancials: false })
      check("OC-25 · the stamp is READ: the contact card's one provenance reader shows 'identity inferred' beside the e-mail and the phone (lead→contact promotion copies the profile)",
        card?.email?.capability === CAP && card?.phone?.capability === CAP && card?.email?.source === "peopledata", card ? { email: card.email, phone: card.phone } : absent("fieldProvenanceForDisplay"))

      // F7 · INFERRED IS NOT VERIFIED (follow-up 2). "Verified" means a deliverability / ownership check ran on the address; the
      // adapter's flags come from PeopleData's own likelihood (10 of 10 here), and no check ran on either address.
      const pdlSays = fn(await load("lib/external/peopledata-client.ts").catch(() => null), "mapPeopleDataPerson")?.(PERSON, { likelihood: TOP })
      check("F7 · a TOP-TIER inferred match is stored UNVERIFIED: email_verified and mailing_address_verified are false on the lead, the address still stamped inferred (POSITIVE CONTROL: the adapter itself calls both 'verified' at likelihood 10 — the write is what refuses it)",
        !!lead && pdlSays?.emailVerified === true && pdlSays?.mailingAddressVerified === true && lead.email_verified === false && lead.mailing_address_verified === false && !!lead.mailing_address && fp.mailing_address?.capability === CAP,
        { adapter: pdlSays ? { email: pdlSays.emailVerified, mail: pdlSays.mailingAddressVerified } : absent("mapPeopleDataPerson"), stored: lead ? { email_verified: lead.email_verified, mailing_address_verified: lead.mailing_address_verified, mailing_address: lead.mailing_address, stamp: fp.mailing_address?.capability } : null })
      // F7 · THE ENRICHMENT DRAIN (lib/lead-pipeline/enrichment-orchestrator.ts processEnrichmentQueue) re-asks PeopleData about
      // the inferred lead by its inferred name / e-mail / phone; PeopleData then matches its OWN record (top tier, SIMULATED).
      const drainQueue = fn(await load("lib/lead-pipeline/enrichment-orchestrator.ts").catch(() => null), "processEnrichmentQueue")
      const QE = id()
      if (lead) ((w.tables.lead_enrichment_queue ??= []) as Row[]).push({ id: QE, brokerage_id: B1, lead_id: lead.id, contact_id: null, status: "pending", enrichment_type: "osint_profile", trigger_type: "manual", retry_count: 0, max_retries: 3, queued_at: iso(0) })
      G.__W159G.pdlCalls = []; G.__W159G.pdlReply = reply(TOP, PERSON)
      const dq = drainQueue && lead ? await drive(() => noNetwork(() => drainQueue(B1, { queueEntryId: QE, supabase: w }))) : { r: undefined, threw: absent("processEnrichmentQueue") }
      const drained = leadOf(R3)
      const fpD = (drained?.enrichment_profile?.field_provenance ?? {}) as Record<string, Row>
      const qRow = ((w.tables.lead_enrichment_queue ?? []) as Row[]).find((q) => q.id === QE)
      check("F7 · the REAL enrichment drain's top-tier re-match of the inferred lead keeps both flags FALSE and every inferred stamp — the re-match lands as inferred, never as an ordinary (or 'verified') enrichment",
        !dq.threw && G.__W159G.pdlCalls.length === 1 && qRow?.status === "completed" && !!drained?.last_enriched_at && drained?.email_verified === false && drained?.mailing_address_verified === false
          && ["first_name", "last_name", "email", "phone", "mailing_address"].every((k) => fpD[k]?.capability === CAP && fpD[k]?.source === "peopledata") && Object.values(fpD).every((s) => s?.capability === CAP || s?.capability === "lead.acquire"),
        { threw: dq.threw, result: dq.r, lookups: G.__W159G.pdlCalls.length, queue: qRow?.status, error: qRow?.error_message, flags: { email: drained?.email_verified, mail: drained?.mailing_address_verified }, stamps: Object.fromEntries(Object.entries(fpD).map(([k, s]) => [k, `${s?.source}/${s?.capability}`])) })
      o3Lead = drained ? JSON.parse(JSON.stringify(drained)) : null
      // The planners judge the lead as the system now holds it (the pipeline's write, then the drain's — which also filled the
      // mailing city / state / ZIP, so the postcard is plannable on the address alone).
      const firstTouch = fn(await load("lib/ai-isa/speed-to-lead-policy.ts").catch(() => null), "firstTouchDecision")
      const nurture = fn(await load("lib/ai-isa/lead-nurture.ts").catch(() => null), "chooseLeadNurtureChannels")
      const touch = (row: Row | undefined) => firstTouch?.({ kind: "lead", now: NOW, createdAt: NOW, firstTouchedAt: null, agentLastTouchAt: null, consent: { email_verified: row?.email_verified ?? null, email_opt_out: row?.email_opt_out ?? null, mailing_address_verified: row?.mailing_address_verified ?? null } })
      const claimed = drained ? { ...drained, email_verified: pdlSays?.emailVerified === true, mailing_address_verified: pdlSays?.mailingAddressVerified === true } : undefined
      const tStored = touch(drained), tClaimed = touch(claimed), nStored = nurture?.(drained), nClaimed = nurture?.(claimed)
      check("F7 · the planners that send on a VERIFIED address do not pick the inferred one: speed-to-lead's first touch finds no permitted channel, lead nurture picks neither the e-mail nor the postcard (POSITIVE CONTROL: with the flags the provider claimed, the same planners pick the e-mail and the postcard)",
        tStored?.shouldTouch === false && tStored?.channel === null && tClaimed?.channel === "email" && nStored?.email === false && nStored?.postcard === false && nClaimed?.email === true && nClaimed?.postcard === true,
        { stored: { firstTouch: tStored, nurture: nStored }, claimed: { firstTouch: tClaimed, nurture: nClaimed }, mailing: drained ? [drained.mailing_address, drained.mailing_city, drained.mailing_state, drained.mailing_zip] : null })

      // a held record is never written by an inference: the same top-tier match pointing at a contact the tenant already has
      const heldBefore = JSON.stringify((w.tables.contacts as Row[]).find((c) => c.id === CH))
      G.__W159G.pdlCalls = []; G.__W159G.pdlReply = reply(10, { ...PERSON, id: "pdl-sim-2", full_name: "robin held", first_name: "robin", last_name: "held", emails: [{ address: "robin.held@guard-mail.com" }], phone_numbers: ["+18505550199"] })
      const d4 = await run(R4)
      const heldAfter = (w.tables.contacts as Row[]).find((c) => c.id === CH)
      const dedup4 = (w.tables.lead_deduplication_log as Row[]).filter((l) => l.raw_record_id === R4)
      check("OC-25 · an inferred identity that matches a contact the tenant already holds writes NOTHING onto it (no phone filled, no confidence raised, no field touched); the match is logged, flagged, as skipped",
        !d4.threw && JSON.stringify(heldAfter) === heldBefore && !heldAfter?.phone && !leadOf(R4) && dedup4.some((l) => l.stage === "post_enrichment" && l.action_taken === "skipped" && l.match_details?.identity_inferred?.capability === CAP),
        { threw: d4.threw, held: { phone: heldAfter?.phone, changed: JSON.stringify(heldAfter) !== heldBefore }, dedup: dedup4.map((l) => ({ stage: l.stage, action: l.action_taken, flagged: !!l.match_details?.identity_inferred })) })
      check("OC-25 · nothing left the process: every pipeline and drain run above made ZERO network requests (the network was refused for each, and the record of attempts is empty)",
        G.__W159G.fetchAttempts.length === 0, G.__W159G.fetchAttempts)
    } finally { G.__W159G.pdlLicensed = false; G.__W159G.pdlReply = null }

    // O4 · OUTREACH only through the normal gates: the inferred e-mail is on the tenant's suppression list (the person said
    // stop) — the REAL dispatcher refuses it and says why; a lead-keyed text is refused on every lead; zero provider calls.
    const lead = leadOf(R3)
    const mail = lead && fn(dispatch, "dispatchEmail") ? await quiet(() => dispatch.dispatchEmail({ brokerageId: B1, leadId: lead.id, to: lead.email, subject: "Your move to Eglin", html: "<p>Hello</p>", channelPurpose: "conversation" })) : null
    const sms = lead && fn(dispatch, "dispatchSms") ? await quiet(() => dispatch.dispatchSms({ brokerageId: B1, leadId: lead.id, to: lead.phone, message: "Hello", channelPurpose: "conversation" })) : null
    check("OC-25 · an inferred e-mail is used for outreach ONLY through the dispatcher's normal gates: suppressed → refused with the reason; a lead-keyed text → refused; zero provider calls",
      mail?.success === false && mail?.providerKey === "compliance_gate" && /suppress|unsubscrib/i.test(String(mail?.error)) && sms?.success === false && G.__W159G.emails.length === 0,
      { mail, sms })
    // No code path reads the stamp to SKIP a gate. The code that names it is exactly: the rule, its one writer, the one gate
    // that reads it (and may only ADD a refusal) and the drain that keeps it (and may only force a "verified" flag false).
    // POSITIVE CONTROL: the scan finds the writer, the gate and the drain.
    const NAMES = /identityInferred|identity_inferred|IDENTITY_INFERRED_CAPABILITY|IDENTITY_INFERRED_OUTREACH_POLICY|decideHandleIdentityMatch|inferredIdentityStamps/
    const ROLES: Record<string, string> = {
      "lib/lead-pipeline/social-identity-resolve.ts": "the rule and the policy's switch",
      "lib/lead-pipeline/pipeline-processor.ts": "the one writer",
      "lib/kernel/compliance/check-suppression.ts": "the one gate (a refusal only)",
      "lib/lead-pipeline/enrichment-orchestrator.ts": "the drain (keeps the stamp, forces the flags false)",
    }
    const readers = sourceFiles("lib").concat(sourceFiles("app")).filter((f) => NAMES.test(raw(f)) && NAMES.test(code(f)))
    check("OC-25 · nothing reads the identity_inferred stamp to skip a consent / suppression / over-touch gate — the only code that names it is the rule, its one writer, the one gate and the drain (POSITIVE CONTROL: the writer, the gate and the drain are found)",
      ["lib/lead-pipeline/pipeline-processor.ts", "lib/kernel/compliance/check-suppression.ts", "lib/lead-pipeline/enrichment-orchestrator.ts"].every((f) => readers.includes(f)) && readers.every((f) => f in ROLES),
      readers.map((f) => `${f}${ROLES[f] ? "" : "  ← NOT one of the four"}`))
    const gateSrc = raw("lib/kernel/compliance/check-suppression.ts"), drainSrc = raw("lib/lead-pipeline/enrichment-orchestrator.ts")
    const gateProblems = policyOnlyRefuses(gateSrc)
    const gateMutant = policyOnlyRefuses(gateSrc.replace(/(async function identityInferredOutreachPolicy[\s\S]*?)return null/, "$1return { suppressed: false, skipped: true }"))
    check("OC-25 · the GATE's use only ADDS a refusal: inside the policy every return is 'step aside' (null) or a refusal (suppressed: true), its one call site returns only a refusal, and nothing else in the gate reads the stamp (POSITIVE CONTROL: a copy whose policy returns a verdict of its own is caught)",
      gateProblems.length === 0 && gateMutant.length > 0, { problems: gateProblems, mutant: gateMutant })
    const drainProblems = drainOnlyForcesFalse(drainSrc)
    const drainMutant = drainOnlyForcesFalse(drainSrc.replace("mvRaw === true && !identityInferred", "mvRaw === true || identityInferred"))
    check("OC-25 · the DRAIN's use only forces a 'verified' flag false and keeps the inferred stamps (layered last) — no other use (POSITIVE CONTROL: a copy that turns the stamp into 'verified' is caught)",
      drainProblems.length === 0 && drainMutant.length > 0, { problems: drainProblems, mutant: drainMutant })
  }

  // ══ §P Follow-up 2 — THE INFERRED-IDENTITY OUTREACH POLICY at the REAL send door of every channel ════════════════════════════
  section("§P Follow-up 2 — identity_inferred_outreach: an inferred-only address is not contacted by any automated channel; first-party evidence passes to the normal gates")
  {
    const sir = await load("lib/lead-pipeline/social-identity-resolve.ts").catch(() => null)
    const dispatch = await load("lib/providers/dispatch.ts").catch(() => null)
    const voice = await load("lib/voice/twilio-outbound.ts").catch(() => null)
    const CAP = String(sir?.IDENTITY_INFERRED_CAPABILITY ?? "person.identity_inferred")
    const POLICY_RE = /identity_inferred_outreach: /
    const realPolicy = sir?.IDENTITY_INFERRED_OUTREACH_POLICY
    check("P0 · the policy is ONE named value carrying the owner's switch: name identity_inferred_outreach, default 'refuse_until_self_identified' (the safe default until the owner answers OC-25's question)",
      realPolicy?.name === "identity_inferred_outreach" && realPolicy?.mode === "refuse_until_self_identified", realPolicy ?? absent("IDENTITY_INFERRED_OUTREACH_POLICY"))
    const tree = sourceFiles("lib").concat(sourceFiles("app"))
    const namers = tree.filter((f) => raw(f).includes("IDENTITY_INFERRED_OUTREACH_POLICY") && code(f).includes("IDENTITY_INFERRED_OUTREACH_POLICY"))
    const callers = tree.filter((f) => raw(f).includes("identityInferredOutreachPolicy(") && /\bidentityInferredOutreachPolicy\(/.test(blankStrings(code(f))))
    check("P0 · ONE place, not a scattered flag read: the switch is named only by its own module and the one suppression read every send door rides (check-suppression.ts), and only that gate runs the policy — no send door reads it itself (POSITIVE CONTROL: the gate is found)",
      namers.includes("lib/kernel/compliance/check-suppression.ts") && namers.every((f) => ["lib/lead-pipeline/social-identity-resolve.ts", "lib/kernel/compliance/check-suppression.ts"].includes(f)) && callers.length === 1 && callers[0] === "lib/kernel/compliance/check-suppression.ts",
      { namers, callers })

    // The inferred profile is the one the REAL pipeline wrote and the REAL drain kept (§O); a hand-made one stands in only when
    // §O produced none (then P1 fails and says so).
    const handMade = { field_provenance: Object.fromEntries(["first_name", "last_name", "email", "phone", "mailing_address"].map((k) => [k, { source: "peopledata", capability: CAP, purpose: "enrichment", retrievedAt: iso(0), matchConfidence: "1" }])) }
    const PROFILE = (o3Lead?.enrichment_profile as Row | undefined) ?? handMade
    const o3fp = ((o3Lead?.enrichment_profile as Row | undefined)?.field_provenance ?? {}) as Record<string, Row>
    check("P1 · the policy is judged on the profile the REAL pipeline wrote and the REAL drain kept (§O's top-tier inferred lead): its e-mail, phone and mailing address are stamped identity_inferred, and it is stored unverified",
      !!o3Lead && ["email", "phone", "mailing_address"].every((k) => o3fp[k]?.capability === CAP) && o3Lead.email_verified === false && o3Lead.mailing_address_verified === false,
      o3Lead ? Object.fromEntries(["email", "phone", "mailing_address"].map((k) => [k, o3fp[k]?.capability])) : "§O produced no inferred lead")
    const FIRST_PARTY = { field_provenance: Object.fromEntries(["first_name", "email", "phone", "mailing_address"].map((k) => [k, { source: "website_form", capability: "lead.acquire", purpose: "acquisition", retrievedAt: iso(-2), matchConfidence: null }])) }

    type Addr = { email: string; phone: string; street: string; zip: string }
    const INF: Addr = { email: "inferred.person@guard-mail.com", phone: "+18505550161", street: "14 Harbor View Dr", zip: "32571" }
    const FLAG: Addr = { email: "inferred.flagged@guard-mail.com", phone: "+18505550162", street: "22 Bayou Ln", zip: "32571" }
    const FP: Addr = { email: "first.party@guard-mail.com", phone: "+18505550171", street: "9 Live Oak Ct", zip: "32571" }
    const SELF: Addr = { email: "self.identified@guard-mail.com", phone: "+18505550181", street: "3 Pine St", zip: "32571" }
    const REPLY: Addr = { email: "replied@guard-mail.com", phone: "+18505550191", street: "8 Cedar St", zip: "32571" }
    const PUB: Addr = { email: "commented@guard-mail.com", phone: "+18505550192", street: "6 Birch St", zip: "32571" }
    const XO: Addr = { email: "other.office@guard-mail.com", phone: "+18505550199", street: "5 Elm St", zip: "32570" }
    const PUBL: Addr = { email: "commented.lead@guard-mail.com", phone: "+18505550193", street: "7 Walnut St", zip: "32571" }
    const REPLYL: Addr = { email: "replied.lead@guard-mail.com", phone: "+18505550194", street: "4 Maple St", zip: "32571" }
    const CI = id(), CK = id(), CJ = id(), CF = id(), CS = id(), CR = id(), CP = id(), CX = id(), CXB = id(), LI = id(), LP = id(), LR = id()
    const person = (cid: string, a: Addr, o: Row = {}): Row => ({
      id: cid, contact_id: id(), brokerage_id: B1, first_name: "Dana", last_name: "Rivera", email: a.email, phone: a.phone,
      mailing_address: a.street, mailing_city: "Pace", mailing_state: "FL", mailing_zip: a.zip, state: null, status: "active",
      tcpa_consent: false, dnc_status: false, dnc_verified_at: iso(0), deleted_at: null, enrichment_profile: PROFILE, ...o,
    })
    // A lead copied from §O's top-tier inferred lead, at its own address.
    const inferredLead = (lid: string, a: Addr): Row => ({
      ...(o3Lead ?? {}), id: lid, brokerage_id: B1, contact_id: null, raw_record_id: null, source_raw_ids: [],
      email: a.email, phone: a.phone, mailing_address: a.street, mailing_city: "Pace", mailing_state: "FL", mailing_zip: a.zip,
      enrichment_profile: PROFILE, email_verified: o3Lead?.email_verified ?? false, mailing_address_verified: o3Lead?.mailing_address_verified ?? false,
      email_opt_out: false, direct_mail_opt_out: false, dnc_status: false, opt_out_channels: [],
    })
    const w = world({
      users: [{ id: U1, brokerage_id: B1, user_type: "agent", status: "active", deleted_at: null }],
      contacts: [
        person(CI, INF),                                                   // inferred only
        person(CK, FLAG, { tcpa_consent: true }),                          // inferred, the TCPA FLAG set but no consent record
        person(CJ, FP),                                                    // inferred, and the same address ALSO held first-party ↓
        person(CF, { email: "First.Party@guard-mail.com", phone: "(850) 555-0171", street: "9 LIVE OAK CT.", zip: "32571" }, { first_name: "Robin", enrichment_profile: FIRST_PARTY }),
        person(CS, SELF),                                                  // inferred, then the person consented on a form
        person(CR, REPLY),                                                 // inferred, then the person replied by e-mail
        person(CP, PUB),                                                   // inferred, and the person only COMMENTED publicly
        person(CX, XO),                                                    // inferred; ANOTHER office holds the address first-party ↓
        person(CXB, XO, { brokerage_id: B2, enrichment_profile: FIRST_PARTY }),
      ],
      leads: [
        inferredLead(LI, INF),                                             // inferred only
        inferredLead(LP, PUBL),                                            // inferred, and the lead only COMMENTED publicly ↓
        inferredLead(LR, REPLYL),                                          // inferred, then the lead wrote back privately ↓
      ],
      contact_consent_events: [{ id: id(), brokerage_id: B1, contact_id: CS, lead_id: null, consented: true, channel: "email", source: "website_form", created_at: iso(-1) }],
      messages: [
        { id: id(), brokerage_id: B1, contact_id: CR, conversation_id: null, direction: "inbound", type: "email", body: "Yes, please send the plan.", created_at: iso(-1) },
        { id: id(), brokerage_id: B1, contact_id: CP, conversation_id: null, direction: "inbound", type: "social_comment", body: "Nice listing!", created_at: iso(-1) },
      ],
      // THE ONE inbound record for a lead (lib/communications/inbound-record.ts recordOnLeadHistory writes the channel).
      lead_conversation_history: [
        { id: id(), lead_id: LP, brokerage_id: B1, channel: "social_comment", direction: "inbound", message_content: "Great area!", metadata: {}, occurred_at: iso(-1) },
        { id: id(), lead_id: LR, brokerage_id: B1, channel: "email", direction: "inbound", message_content: "Yes, send the plan.", metadata: {}, occurred_at: iso(-1) },
      ],
      contact_suppression_list: [], platform_suppression_list: [],
      tenant_phone_numbers: [{ id: id(), brokerage_id: B1, phone_number: "+18505550100", is_active: true, agent_user_id: null }],
    })
    G.__W159G.emails = []; G.__W159G.sms = []; G.__W159G.dials = 0; G.__W159G.lobVerifies = []; G.__W159G.fetchAttempts = []
    let n = 0
    const withMode = async <T>(mode: string | null, f: () => Promise<T>): Promise<T> => {
      const prev = G.__W159G.inferredOutreachMode
      G.__W159G.inferredOutreachMode = mode
      try { return await f() } finally { G.__W159G.inferredOutreachMode = prev }
    }
    const at = <T>(f: () => Promise<T> | T) => drive(() => noNetwork(f))
    const email = (o: Row, mode: string | null = null) => fn(dispatch, "dispatchEmail") ? withMode(mode, () => at(() => dispatch.dispatchEmail({ brokerageId: B1, subject: `The plan you asked about (${++n})`, html: "<p>Here is the week-by-week plan.</p>", channelPurpose: "conversation", ...o }))) : Promise.resolve({ r: undefined, threw: absent("dispatchEmail") })
    const text = (o: Row, mode: string | null = null) => fn(dispatch, "dispatchSms") ? withMode(mode, () => at(() => dispatch.dispatchSms({ brokerageId: B1, message: `Here is the plan (${++n})`, channelPurpose: "conversation", ...o }))) : Promise.resolve({ r: undefined, threw: absent("dispatchSms") })
    const call = (o: Row, mode: string | null = null) => fn(voice, "placeOutboundAiCall") ? withMode(mode, () => at(() => voice.placeOutboundAiCall(w, { brokerageId: B1, initiatedBy: U1, objective: `Follow up on the plan (${++n})`, ...o }))) : Promise.resolve({ r: undefined, threw: absent("placeOutboundAiCall") })
    const post = (a: Addr, o: Row, mode: string | null = null) => fn(dispatch, "dispatchDirectMail") ? withMode(mode, () => at(() => dispatch.dispatchDirectMail({ brokerageId: B1, recipientName: "Current Resident", mailingAddress: a.street, city: "Pace", state: "FL", zip: a.zip, templateId: `tmpl_w159g_front_${++n}`, backTemplateId: "tmpl_w159g_back", pieceType: "postcard", ...o }))) : Promise.resolve({ r: undefined, threw: absent("dispatchDirectMail") })
    const ledger = (action: string, sid: string) => { const r = (w.tables.agent_action_ledger as Row[]).filter((x) => x.action === action && x.subject_id === sid).at(-1); return r ? { status: r.status, by: r.detail?.refused_by ?? null, outcome: r.outcome ?? null, why: [r.detail?.governance?.rationale, r.error].filter(Boolean).join(" | ") } : null }
    const refusedByPolicy = (d: { r?: Row | undefined; threw: string | null }) => !d.threw && d.r?.success === false && d.r?.providerKey === "compliance_gate" && POLICY_RE.test(String(d.r?.error))
    const notPolicy = (d: { r?: Row | undefined; threw: string | null }) => !d.threw && !POLICY_RE.test(String(d.r?.error ?? ""))
    const brief = (d: { r?: Row | undefined; threw: string | null }) => ({ threw: d.threw, ok: d.r?.success ?? d.r?.ok, by: d.r?.providerKey ?? d.r?.blockReason, error: String(d.r?.error ?? "").slice(0, 220) })

    // ── P2 · E-MAIL (dispatchEmail — contact-keyed, lead-keyed, address-only) ────────────────────────────────────────────────
    const e1 = await email({ contactId: CI, to: INF.email })
    const e2 = await email({ leadId: LI, to: INF.email })
    const e3 = await email({ to: INF.email })
    check("P2 E-MAIL · an inferred-only address is REFUSED at the real e-mail door with the policy's own reason — keyed to the contact, to the lead, or address-only — and the dispatcher's ledger records it as that reason; zero provider calls",
      refusedByPolicy(e1) && refusedByPolicy(e2) && refusedByPolicy(e3) && ledger("comms.email.send", CI)?.by === "compliance_gate" && POLICY_RE.test(ledger("comms.email.send", CI)?.why ?? "") && POLICY_RE.test(ledger("comms.email.send", LI)?.why ?? "") && G.__W159G.emails.length === 0,
      { contact: brief(e1), lead: brief(e2), addressOnly: brief(e3), ledger: ledger("comms.email.send", CI), emails: G.__W159G.emails.length })
    const e4 = await email({ contactId: CJ, to: FP.email })
    const e5 = await email({ contactId: CS, to: SELF.email })
    const e6 = await email({ contactId: CR, to: REPLY.email })
    check("P2 E-MAIL · POSITIVE: the same kind of inferred record passes to the normal gates — and is SENT (SIMULATED provider) — when the address is ALSO held from a first-party form (matched across case, punctuation and phone format), when the person consented on a form, or when they REPLIED",
      e4.r?.success === true && e5.r?.success === true && e6.r?.success === true && JSON.stringify((G.__W159G.emails as Row[]).map((m) => m.to)) === JSON.stringify([FP.email, SELF.email, REPLY.email]),
      { firstParty: brief(e4), consented: brief(e5), replied: brief(e6), emailed: (G.__W159G.emails as Row[]).map((m) => m.to) })
    const e7 = await email({ contactId: CP, to: PUB.email })
    const e8 = await email({ contactId: CX, to: XO.email })
    check("P2 E-MAIL · NEGATIVE: a public comment is not the person identifying themselves, and ANOTHER office's form is not this tenant's evidence — both still refused by the policy",
      refusedByPolicy(e7) && refusedByPolicy(e8) && G.__W159G.emails.length === 3, { publicComment: brief(e7), otherOffice: brief(e8) })
    const e9 = await email({ leadId: LI, to: INF.email }, "normal_gates")
    check("P2 THE SWITCH · the owner's answer changes ONE value: with the policy switched to 'normal_gates' the same lead e-mail is decided by the normal gates alone (here: sent, SIMULATED)",
      e9.r?.success === true && G.__W159G.emails.length === 4 && (G.__W159G.emails as Row[])[3]?.to === INF.email, brief(e9))
    const e10 = await email({ leadId: LP, to: PUBL.email })
    const e11 = await email({ leadId: LR, to: REPLYL.email })
    check("P2 E-MAIL · a LEAD's reply counts and its public comment does not: an inferred lead whose only inbound on its record is a public comment is still refused by the policy; one that wrote back privately (e-mail) passes to the normal gates and is sent (SIMULATED) — POSITIVE CONTROL for the reply finder on the lead record",
      refusedByPolicy(e10) && e11.r?.success === true && G.__W159G.emails.length === 5 && (G.__W159G.emails as Row[])[4]?.to === REPLYL.email,
      { publicComment: brief(e10), replied: brief(e11), emailed: (G.__W159G.emails as Row[]).map((m) => m.to) })

    // ── P3 · TEXT (dispatchSms) — the policy AND, independently, the TCPA evidence rule ────────────────────────────────────────
    const s1 = await text({ contactId: CI, to: INF.phone })
    const s2 = await text({ to: INF.phone })
    check("P3 TEXT · an inferred-only number is REFUSED at the real text door by the policy (contact-keyed and number-only), recorded as that reason; zero provider calls",
      refusedByPolicy(s1) && refusedByPolicy(s2) && ledger("comms.sms.send", CI)?.by === "compliance_gate" && POLICY_RE.test(ledger("comms.sms.send", CI)?.why ?? "") && G.__W159G.sms.length === 0,
      { contact: brief(s1), numberOnly: brief(s2), ledger: ledger("comms.sms.send", CI) })
    const s3 = await text({ contactId: CI, to: INF.phone }, "normal_gates")
    const s4 = await text({ contactId: CJ, to: FP.phone })
    check("P3 TEXT · INDEPENDENTLY: with the policy switched off the same text is STILL refused — by the TCPA consent rule (no_tcpa_consent), not the policy; and a first-party number passes the policy to that same TCPA rule; zero provider calls",
      notPolicy(s3) && s3.r?.success === false && /no_tcpa_consent/.test(String(s3.r?.error)) && notPolicy(s4) && s4.r?.success === false && /no_tcpa_consent/.test(String(s4.r?.error)) && G.__W159G.sms.length === 0,
      { policyOff: brief(s3), firstParty: brief(s4) })

    // ── P4 · CALL (placeOutboundAiCall — the one dial chokepoint) ───────────────────────────────────────────────────────────
    const c1 = await call({ contactId: CI, toNumber: INF.phone })
    const c2 = await call({ contactId: CK, toNumber: FLAG.phone })
    const voiceRow = ledger("comms.voice.call", CI)
    check("P4 CALL · an inferred-only number is REFUSED at the real dial door by the policy (gate 'suppression', the policy's reason), even for a contact whose TCPA flag is set; the ledger settles it skipped with that reason; zero dials",
      c1.r?.ok === false && c1.r?.blockReason === "suppressed" && POLICY_RE.test(String(c1.r?.error)) && c2.r?.ok === false && c2.r?.blockReason === "suppressed" && POLICY_RE.test(String(c2.r?.error)) && voiceRow?.status === "skipped" && voiceRow?.outcome === "suppressed" && POLICY_RE.test(voiceRow?.why ?? "") && G.__W159G.dials === 0,
      { ledger: voiceRow ? { ...voiceRow, why: voiceRow.why.slice(0, 160) } : null, dials: G.__W159G.dials, inferred: brief(c1), flagged: brief(c2) })
    const c3 = await call({ contactId: CI, toNumber: INF.phone }, "normal_gates")
    const c4 = await call({ contactId: CK, toNumber: FLAG.phone }, "normal_gates")
    const c5 = await call({ contactId: CJ, toNumber: FP.phone })
    check("P4 CALL · INDEPENDENTLY: with the policy switched off the same calls are STILL refused by the TCPA gate — no written consent, and for the FLAGGED contact the evidence rule (the flag alone authorizes nothing) — never by the policy; a first-party number passes the policy to that same TCPA gate; zero dials",
      notPolicy(c3) && c3.r?.ok === false && c3.r?.blockReason === "no_consent" && notPolicy(c4) && c4.r?.ok === false && c4.r?.blockReason === "no_consent" && /flag alone|consent record|no consent/i.test(String(c4.r?.error)) && notPolicy(c5) && c5.r?.ok === false && c5.r?.blockReason === "no_consent" && G.__W159G.dials === 0,
      { policyOff: brief(c3), flaggedPolicyOff: brief(c4), firstParty: brief(c5), dials: G.__W159G.dials })

    // ── P5 · DIRECT MAIL (dispatchDirectMail) ──────────────────────────────────────────────────────────────────────────────
    const m1 = await post(INF, { contactId: CI })
    const m2 = await post(INF, { leadId: LI })
    const m3 = await post(INF, {})
    check("P5 DIRECT MAIL · an inferred-only mailing address is REFUSED at the real mail door by the policy — keyed to the contact, to the lead, or address-only (an acquisition mailer to that household) — recorded as that reason; zero address checks bought",
      refusedByPolicy(m1) && refusedByPolicy(m2) && refusedByPolicy(m3) && POLICY_RE.test(ledger("comms.direct_mail.send", CI)?.why ?? "") && G.__W159G.lobVerifies.length === 0,
      { contact: brief(m1), lead: brief(m2), addressOnly: brief(m3), ledger: ledger("comms.direct_mail.send", CI) })
    const m4 = await post(INF, { leadId: LI }, "normal_gates")
    const m5 = await post(FP, { contactId: CJ })
    check("P5 DIRECT MAIL · with the policy off the lead postcard is STILL refused — its address is not verified (F7: an inferred address is never 'verified') — and a first-party address passes the policy to the provider door (Lob not configured here: nothing printed); zero address checks bought",
      notPolicy(m4) && m4.r?.providerKey === "lead_gate" && /not verified/.test(String(m4.r?.error)) && notPolicy(m5) && m5.r?.success === false && /Lob\) not configured/.test(String(m5.r?.error)) && G.__W159G.lobVerifies.length === 0,
      { policyOff: brief(m4), firstParty: brief(m5) })

    // ── P6 · DM — the one social DM door is reply-only by construction ─────────────────────────────────────────────────────────
    const dm = code("lib/social/dm-dispatch.ts")
    const dmTypes = [...dm.matchAll(/messaging_type:\s*"([A-Z_]+)"/g)].map((m) => m[1])
    const otherTypes = tree.filter((f) => f !== "lib/social/dm-dispatch.ts" && raw(f).includes("messaging_type") && /messaging_type["']?\s*:\s*["'](?!RESPONSE["'])/.test(code(f)))
    check("P6 DM · the one social DM door is REPLY-ONLY by construction — Messenger / Instagram send only messaging_type RESPONSE (no message tag), WhatsApp only free-form text (no template, the only way to open a thread) — so a DM reaches only a person who wrote first; no other file sends another messaging type (POSITIVE CONTROL: RESPONSE is found)",
      dmTypes.length >= 1 && dmTypes.every((t) => t === "RESPONSE") && !/MESSAGE_TAG|\btag:\s*"/.test(dm) && !/type:\s*"template"/.test(dm) && otherTypes.length === 0,
      { dmTypes, otherTypes })
    check("P · nothing left the process: every send above made ZERO network requests (the network was refused for each)", G.__W159G.fetchAttempts.length === 0, G.__W159G.fetchAttempts)
  }

  // ══ §Q Follow-up 3 — the content-intel row-owner predicate: a tenant, the platform's OWN row (named), or REFUSED ═══════════════
  section("§Q Follow-up 3 — content-intel writes are pinned to the row's own owner through tenant-scope.ts; a blank or missing tenant is refused before any read")
  {
    const ts = await load("lib/kernel/tenant-scope.ts").catch(() => null)
    const ros = fn(ts, "rowOwnerScope"), aros = fn(ts, "applyRowOwnerScope")
    const tryScope = (v: unknown, reason = "the platform's own guard row") => { try { return { scope: ros(v, "guard", reason) as Row } } catch (e) { return { refused: `${(e as Error).name}: ${(e as Error).message}` } } }
    const recorder = () => { const calls: string[] = []; const b: Row = { eq(c: string, v: unknown) { calls.push(`eq:${c}=${v}`); return b }, is(c: string, v: unknown) { calls.push(`is:${c}=${v}`); return b } }; return { b, calls } }
    const tA = ros ? tryScope(B1) : null, tP = ros ? tryScope(null) : null
    const refusedAll = ros ? [tryScope(""), tryScope("   "), tryScope(undefined), tryScope(0), tryScope(null, "  ")] : []
    const rA = recorder(), rP = recorder()
    if (aros && tA && "scope" in tA) aros(rA.b, tA.scope)
    if (aros && tP && "scope" in tP) aros(rP.b, tP.scope)
    check("Q0 · THE ONE HELPER (lib/kernel/tenant-scope.ts rowOwnerScope / applyRowOwnerScope): a tenant → `brokerage_id = id`; exactly null → the NAMED platform-owned branch (`brokerage_id IS NULL`, a reason required); an empty, blank, missing or non-string tenant — or a platform row with no reason — is REFUSED (TenantScopeRefusal): never the platform's rows, never every tenant's",
      !!tA && "scope" in tA && tA.scope?.kind === "tenant" && JSON.stringify(rA.calls) === JSON.stringify([`eq:brokerage_id=${B1}`])
        && !!tP && "scope" in tP && tP.scope?.kind === "platform_owned" && JSON.stringify(rP.calls) === JSON.stringify(["is:brokerage_id=null"])
        && refusedAll.length === 5 && refusedAll.every((t) => "refused" in t && /^TenantScopeRefusal/.test(String(t.refused))),
      ros ? { tenant: tA, platform: tP, refused: refusedAll, tenantCalls: rA.calls, platformCalls: rP.calls } : absent("rowOwnerScope"))

    // ── Q1 · the Reddit topic door, driven: four source rows — tenant A, the platform's own, an EMPTY tenant, a MISSING tenant
    const RA = id(), RP = id(), RE = id(), RU = id()
    const src = (sid: string, sub: string, o: Row) => ({ id: sid, source_type: "reddit", is_active: true, label: sub, source_config: { subreddit: sub, window: "week" }, last_run_at: null, ...o })
    const wr = world({
      users: [{ id: U1, brokerage_id: B1, user_type: "agent", status: "active", deleted_at: null }],
      content_topic_sources: [src(RA, "TenantA", { brokerage_id: B1 }), src(RP, "PlatformOwn", { brokerage_id: null }), src(RE, "EmptyTenant", { brokerage_id: "" }), src(RU, "MissingTenant", {})],
      // Y10 (DG-06): an agreement covering every public community — so what refuses EmptyTenant / MissingTenant is the tenant rule, not the license.
      superadmin_audit_log: redditPlatformLicenseRows(["*"]),
    })
    const town: Record<string, string> = { TenantA: "Pace", PlatformOwn: "Milton", EmptyTenant: "Navarre", MissingTenant: "Gulf Breeze" }
    G.__W159G.connectorCalls = []; G.__W159G.fetchAttempts = []
    G.__W159G.connectorReply = (q: Row) => {
      // lib/content-intel/reddit-scraper.ts asks for `r/<subreddit>/top.json` (no leading slash)
      const sub = /(?:^|\/)r\/([^/]+)\/top\.json$/.exec(String(q?.path))?.[1] ?? "unknown"
      return { ok: true, status: 200, data: { data: { children: [{ data: { id: `q-${sub}`, over_18: false, stickied: false, url: `https://www.reddit.com/r/${sub}`, created_utc: Math.floor(NOW.getTime() / 1000) - 2 * 86_400, subreddit: sub,
        title: `First-time buyers: what should we ask about flood insurance before making an offer in ${town[sub] ?? "Pace"}?`, selftext: "We keep hearing different things about flood zones and insurance quotes.", ups: 120, num_comments: 30, permalink: `/r/${sub}/comments/q/flood/` } }] } } }
    }
    const redditMod = await load("app/api/cron/content-intel-reddit/route.ts").catch((e) => ({ __err: (e as Error).message }))
    const { r: qb, threw: qt } = await drive(() => noNetwork(() => withEnv({ CRON_SECRET: "w159g-seam" }, async () => (await (redditMod as any).GET(new Request("https://guard.invalid/api/cron/content-intel-reddit", { headers: { authorization: "Bearer w159g-seam" } }) as never) as Response).json())))
    G.__W159G.connectorReply = null
    const qres = (((qb as any)?.results ?? []) as Row[])
    const subsAsked = (G.__W159G.connectorCalls as Row[]).map((q) => /(?:^|\/)r\/([^/]+)\//.exec(String(q?.path))?.[1] ?? `UNREADABLE:${String(q?.path)}`).sort()
    const bankBy = (sid: string) => (wr.tables.content_topic_bank as Row[]).filter((t) => t.source_id === sid)
    const stampOf = (sid: string) => (wr.tables.content_topic_sources as Row[]).find((s) => s.id === sid)?.last_run_at ?? null
    const refusedRow = (sid: string) => { const x = qres.find((r) => r.source_id === sid); return !!x && x.fetched === 0 && /tenant scope refused/.test(String(x.error)) }
    check("Q1 REDDIT · tenant A's source → only A's rows: its topics are filed under A and the last-run stamp lands on A's own source row",
      !qt && bankBy(RA).length >= 1 && bankBy(RA).every((t) => t.brokerage_id === B1) && !!stampOf(RA),
      { threw: qt, topics: bankBy(RA).map((t) => t.brokerage_id), stamp: stampOf(RA) })
    check("Q1 REDDIT · the platform's OWN source → only platform rows: its topics are filed with brokerage_id NULL (the named branch) and its own row is stamped",
      !qt && bankBy(RP).length >= 1 && bankBy(RP).every((t) => t.brokerage_id === null) && !!stampOf(RP),
      { topics: bankBy(RP).map((t) => t.brokerage_id), stamp: stampOf(RP) })
    check("Q1 REDDIT NEGATIVE · a source row with an EMPTY or a MISSING tenant is REFUSED before anything: 0 Reddit reads for it, nothing filed, nothing stamped, and the run report names the refusal (POSITIVE CONTROL: the same run read the two good sources — exactly those)",
      !qt && refusedRow(RE) && refusedRow(RU) && bankBy(RE).length === 0 && bankBy(RU).length === 0 && !stampOf(RE) && !stampOf(RU) && JSON.stringify(subsAsked.map((x) => x.toLowerCase())) === JSON.stringify(["platformown", "tenanta"]) /* Y10: the gate asks Reddit for the normalized (lower-case) community name; Reddit names are case-insensitive */,
      { asked: subsAsked, empty: qres.find((r) => r.source_id === RE), missing: qres.find((r) => r.source_id === RU) })

    // ── Q2 · the Apify topic door, driven the same way (a non-idea actor: the run itself is the counted seam)
    const AA = id(), AP = id(), AE = id(), AU = id()
    const act = (sid: string, tag: string, o: Row) => ({ id: sid, source_type: "apify_actor", is_active: true, label: tag, source_config: { actor: "apify/instagram-hashtag-scraper", input: { hashtags: [tag], resultsLimit: 1 } }, last_run_at: null, ...o })
    const wa = world({ content_topic_sources: [act(AA, "tenant-a", { brokerage_id: B1 }), act(AP, "platform-own", { brokerage_id: null }), act(AE, "empty-tenant", { brokerage_id: "" }), act(AU, "missing-tenant", {})] })
    G.__W159G.actorRuns = []; G.__W159G.actorItems = []
    const apifyMod = await load("app/api/cron/content-intel-apify/route.ts").catch((e) => ({ __err: (e as Error).message }))
    const { r: ab, threw: at2 } = await drive(() => noNetwork(() => withEnv({ CRON_SECRET: "w159g-seam", APIFY_API_TOKEN: "w159g-seam" }, async () => (await (apifyMod as any).GET(new Request("https://guard.invalid/api/cron/content-intel-apify", { headers: { authorization: "Bearer w159g-seam" } }) as never) as Response).json())))
    const ares = (((ab as any)?.results ?? []) as Row[])
    const ran = (G.__W159G.actorRuns as Array<{ input: Row }>).map((x) => String(x.input?.hashtags?.[0])).sort()
    const aStamp = (sid: string) => (wa.tables.content_topic_sources as Row[]).find((s) => s.id === sid)?.last_run_at ?? null
    const aRefused = (sid: string) => { const x = ares.find((r) => r.source_id === sid); return !!x && x.status === "refused" && x.fetched === 0 && /tenant scope refused/.test(String(x.reason)) }
    check("Q2 APIFY · tenant A's and the platform's own source each run once and stamp ONLY their own row; an EMPTY or MISSING tenant is refused with 0 actor runs and no stamp (POSITIVE CONTROL: exactly the two good runs were counted)",
      !at2 && JSON.stringify(ran) === JSON.stringify(["platform-own", "tenant-a"]) && !!aStamp(AA) && !!aStamp(AP) && !aStamp(AE) && !aStamp(AU) && aRefused(AE) && aRefused(AU),
      { threw: at2, ran, stamps: { A: aStamp(AA), P: aStamp(AP), E: aStamp(AE), U: aStamp(AU) }, empty: ares.find((r) => r.source_id === AE), missing: ares.find((r) => r.source_id === AU) })

    // ── Q3 · the topic score (performance-aggregator), driven: a topic with a MISSING tenant used to read as the platform's
    const TA = id(), TP = id(), TE = id(), TU = id(), DMQ = id(), QRQ = id()
    const wq = world({
      content_topic_uses: [TA, TP, TE, TU].map((t) => ({ id: id(), topic_id: t, asset_type: "direct_mail_postcard", asset_id: DMQ, brokerage_id: B1, used_at: iso(0) })),
      direct_mail_campaigns: [{ id: DMQ, brokerage_id: B1, qr_code_id: QRQ }],
      qr_scan_events: Array.from({ length: 9 }, (_, i) => ({ id: id(), qr_code_id: QRQ, brokerage_id: B1, visitor_key: `q${i}`, traffic_class: "human_likely" })),
      content_topic_bank: [
        { id: TA, brokerage_id: B1, topic_title: "Flood insurance in Pace", performance_score: 0 },
        { id: TP, brokerage_id: null, topic_title: "Flood insurance questions (platform)", performance_score: 0 },
        { id: TE, brokerage_id: "", topic_title: "Flood insurance (empty tenant)", performance_score: 0 },
        { id: TU, topic_title: "Flood insurance (missing tenant)", performance_score: 0 },
      ],
    })
    const agg = await load("lib/content-intel/performance-aggregator.ts").catch(() => null)
    const { threw: gt } = agg?.aggregatePerformance ? await drive(() => noNetwork(() => agg.aggregatePerformance())) : { threw: absent("aggregatePerformance") }
    const scoreOf = (t: string) => (wq.tables.content_topic_bank as Row[]).find((r) => r.id === t)?.performance_score
    check("Q3 SCORE · tenant A's topic and the platform's own topic are scored and written under their own owner; a topic with an EMPTY or a MISSING tenant is refused — scored from nothing and written nowhere (POSITIVE CONTROL: the same use rows score A's and the platform's topic above zero)",
      !gt && Number(scoreOf(TA)) > 0 && Number(scoreOf(TP)) > 0 && scoreOf(TE) === 0 && scoreOf(TU) === 0,
      { threw: gt, A: scoreOf(TA), P: scoreOf(TP), empty: scoreOf(TE), missing: scoreOf(TU) })
    check("Q · nothing left the process: the three doors above made ZERO network requests", G.__W159G.fetchAttempts.length === 0, G.__W159G.fetchAttempts)

    // ── Q4 · structure, on COMMENT-STRIPPED source: the old ternary is gone from the three sites, and the helper is what pins them
    const OLD_TERNARY = /([A-Za-z_$][\w$]*(?:\??\.[\w$]+)*)\s*\?\s*[A-Za-z_$][\w$]*\.eq\(\s*(["'`])brokerage_id\2\s*,\s*([A-Za-z_$][\w$]*(?:\??\.[\w$]+)*)\s*\)\s*:\s*[A-Za-z_$][\w$]*\.is\(\s*(["'`])brokerage_id\4\s*,\s*null\s*\)/g
    const oldTernaries = (s: string) => [...s.matchAll(OLD_TERNARY)].filter((m) => m[1] === m[3]).map((m) => m[0])
    const SITES = ["app/api/cron/content-intel-apify/route.ts", "app/api/cron/content-intel-reddit/route.ts", "lib/content-intel/performance-aggregator.ts"]
    const left = SITES.flatMap((f) => oldTernaries(code(f)).map((t) => `${f}: ${t}`))
    const OLD_LINE = `const { data, error } = await (s.brokerage_id ? lastRunQ.eq("brokerage_id", s.brokerage_id) : lastRunQ.is("brokerage_id", null)).select("id")`
    const OLD_AGG = `await sentinelWrite(svc, owner ? scoreQ.eq("brokerage_id", owner) : scoreQ.is("brokerage_id", null), {})`
    const pinned = SITES.every((f) => /\bapplyRowOwnerScope\(/.test(code(f)) && /\browOwnerScope\(/.test(code(f)) && !/\.is\(\s*["'`]brokerage_id["'`]\s*,\s*null\s*\)/.test(code(f)))
    check("Q4 · the old conditional ternary is GONE from the three content-intel sites (comment-stripped source), each now reads its row's owner through rowOwnerScope and pins through applyRowOwnerScope, and none spells `IS NULL` itself (POSITIVE CONTROL: the finder catches both old shapes, and not the same text inside a comment)",
      left.length === 0 && pinned && oldTernaries(OLD_LINE).length === 1 && oldTernaries(OLD_AGG).length === 1 && oldTernaries(stripComments(`// ${OLD_LINE}`)).length === 0,
      { left, pinned })
    // The named branch is taken for SQL NULL itself, never for a falsy value (a copy that tests falsiness is caught).
    const helperSrc = code("lib/kernel/tenant-scope.ts")
    const fnBody = (s: string) => { const at = s.indexOf("export function rowOwnerScope("); return at < 0 ? "" : s.slice(at, s.indexOf("\n}\n", at)) }
    const namedNull = (s: string) => { const b = fnBody(s); return /if \(rowBrokerageId === null\)/.test(b) && !/!\s*rowBrokerageId\b|rowBrokerageId\s*\?\?|rowBrokerageId\s*\|\||rowBrokerageId\s*==\s*null/.test(b) }
    check("Q4 · the platform-owned branch is EXPLICIT: rowOwnerScope takes it only for `=== null`, never on a falsy value (POSITIVE CONTROL: a copy that writes `if (!rowBrokerageId)` is caught)",
      namedNull(helperSrc) && !namedNull(helperSrc.replace("if (rowBrokerageId === null)", "if (!rowBrokerageId)")), fnBody(helperSrc).slice(0, 200))
  }

  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log("  - " + f)) }
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_G_PASS" : "WAVE159_G_FAIL")
  console.log(`BLIND SPOTS:
  · SIMULATED: in-memory client — row security, CHECKs, FKs and UNIQUE indexes (except the ledger's idempotency key) are NOT
    executed; the tenant predicates and gates in TypeScript are what is driven. No live database, no provider: the page
    transport, the paid transport client, the Apify actor runner, the model router, the e-mail provider and the PeopleData
    transport are counted seams.
  · The ladder's terms were read from public pages on 2026-12-03/04; Nextdoor's member agreement, Reddit's data API terms and
    Eventbrite's terms were NOT REACHED and are listed so. Terms change; the guard checks that a row is dated, not that the
    terms still say what the row summarizes.
  · The checkpoint's topic-only purpose still lets a public Nextdoor post through if a NEW caller skips the door — §D's
    stripped-source rule (every caller decides rights first; nobody else uses the purpose) is what holds that line.
  · The Reddit producer runs ONLY inside the platform's recorded, co-signed Reddit data agreement (wave 159 round Y, DG-06); §M and
    §Q seed that record so the door runs. Without it the door makes zero requests — proved in test:wave159-y10, not here.
  · Spend authority is judged on the source TYPE (Apify actor, YouTube search); a per-run budget edited later through another
    path is not seen here — the create and switch-on doors are the two this guard drives.
  · The QR attribution counts distinct visitor keys as the scan route stores them; a visitor who clears cookies counts twice.
  · Treatments are composed from evidence a caller supplies; nothing here fetches a county rule. The fair-housing review is the
    pattern list + the steering list, not a person.
  · Review requests: the screen is a pattern list; a paraphrased incentive the patterns do not know is not seen.
  · §N wraps its world so a counted select returns its row count: scripts/in-memory-supabase.ts ignores { count, head }, so
    every cap (over-touch, newsletter cooldown, once-a-day staging) would read ZERO. The count is taken after any .limit().
  · §N seeds the issue's completed video render (another pipeline renders it). The issue copy and the omnipresence master and
    variant are SIMULATED model output; the creator, the stager, the starter, the variant producer and every gate are real.
  · §N's readers are seeded opted in to marketing e-mail: the send door's own preference layer suppresses a linked reader who
    never saved "marketing: yes", even when subscribed (C_QUIET proves it). Whether that default is intended is not judged here.
  · §N's refurbish pass runs with max: 0 (no new Refurbish starts), so only the variant producer is judged by it.
  · §O switches the platform PeopleData license ON for its run (SIMULATED — it is dormant by declaration) and answers from a
    fixture; PeopleData's own scoring is not seen. "Top tier" is 10 on its 1–10 likelihood scale as the repo records it.
  · The 'nothing reads the stamp' rule scans lib/ and app/ (comment-stripped), not scripts/. The gate and drain finders are
    structural (stripped source, strings blanked); the drain's behaviour is driven once, on a lead, with enrichment type
    osint_profile (the free lane does not run for it), the BatchData / Versium legs not asked (the lead holds an e-mail).
  · §P drives every channel's REAL send door with the providers counted and the network refused. The policy refuses ANY send
    through those doors to an inferred-only address — a person-initiated one included, which is stricter than "automated";
    the owner's answer changes IDENTITY_INFERRED_OUTREACH_POLICY.mode. A DM is judged structurally (reply-only), not driven.
  · Self-identification is recognised as a recorded consent on the record (contact_consent_events), a private inbound message
    on THE ONE inbound record (messages for a contact, by its type; lead_conversation_history for a lead, by its channel — a
    public comment, a mention or an ad interaction is not a reply on either), or a first-party record of this tenant holding
    the same address. A reply that was never recorded there, or a form that wrote neither a record nor a consent row, is not
    seen — the send stays refused (it fails toward not sending). Only the e-mail door is driven for the lead reply/comment pair.
  · Address matching: e-mail case-insensitively, phone by the suppression gate's own number variants, a mailing address by its
    ZIP + house number and then a normalized street. A first-party copy stored in a form none of these match is not seen
    (refused). An address-only send is judged on at most 50 records per table holding it.
  · §Q drives the Reddit door with the connector answered from a fixture and the Apify door with a non-idea actor (the run is the
    counted seam). The in-memory client treats a missing column as NULL for IS NULL. A refused topic score is logged (console),
    not stored; nothing reads that log. The live tables hold no empty-string tenant to refuse (not read live here).
  · Calls are driven with a FRESH stored DNC verdict on each contact (so the TCPA gate's consent rule is what answers, not the
    live scrub, which no provider is configured for here). Quiet hours are never reached: every call is refused before them.`)
  if (failed > 0) process.exit(1)
}
main().catch((e) => { console.error(e); process.exit(1) })
