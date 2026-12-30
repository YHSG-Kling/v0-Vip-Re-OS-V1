#!/usr/bin/env tsx
/**
 * scripts/wave159-yn-guard.ts — WAVE 159 · ROUND QZ PASS 11 · LANE YN: nothing a person must approve is sent, printed or distributed
 * undecided, and every door that sets a decision asks THE ONE decision (lib/kernel/approval-authority.ts decideContentPieceApproval).
 *
 *   YN-0  the chain runs this guard once, after test:wave159-ym (not pinned "immediately after");
 *   YN-1  a mailer: every human creation path enters it at its ONE pending spelling (lib/kernel/approval-pending.ts PIECE_PENDING);
 *         the send gate admits 'approved' alone (NULL included is refused); the mail dashboard's Approve asks THE ONE decision;
 *   YN-2  a podcast episode: every creation path enters it at its pending spelling; distribution reads 'approved' alone;
 *   YN-3  approveSocialPost moves only a still-pending post, and counts it (CLAUDE.md §3);
 *   YN-4  the blog editor (updateBlogPost) sets an approval only through THE ONE decision; a rejection and an unapproved Publish are
 *         refused in plain words;
 *   YN-5  one rejection spelling: the Command Center's blog source names the canonical rejection, and its own patch is unreachable;
 *   YN-6  the Campaign Center says a REFUSED channel read is refused ("couldn't load"), never an empty channel;
 *   YN-7  the readers that restated a pending spelling read the one predicate (admitPending / isPendingState).
 *
 * Each check is one ruling with its own POSITIVE CONTROL (a seat or a row the refusal must not catch, or a specimen the finder must
 * see), so every check is red on the start commit (038a6cae) and green after.
 *
 * DRIVES THE REAL DOORS over the in-memory database (scripts/in-memory-supabase.ts), loaded from W159YN_ROOT (default: this tree).
 * SEAMS (installed before any product module loads; never a product edit): server-only, next/cache, next/headers, next/link,
 * next/navigation, next/dynamic; the supabase clients (the in-memory database, a session seat); lib/kernel/action-ledger.ts
 * (RECORDED and passed through); lib/kernel/compliance-ledger.ts, lib/kernel/brand-compliance.ts checkBrandCompliance,
 * lib/billing/billing-access.ts (mayUseAndAfford / mayUseFeature allowed), lib/kernel/0.1-feature-access.ts incrementFeatureUsage,
 * lib/kernel/notification-engine.ts processKernelEvent (counted stand-ins); the model and provider modules (never reached).
 * SIMULATED: no live database, no row security, no CHECK or FK, no browser.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave159-yn-guard.ts
 * Red at base:  W159YN_ROOT=<export of 038a6cae> NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave159-yn-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL, fileURLToPath } from "node:url"
import { join, relative } from "node:path"
import { stripComments, blankComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT: string = process.env.W159YN_ROOT || process.cwd()
const AT_BASE: boolean = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: string): void {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 80)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${detail.slice(0, 2400)}`}`) }
}
const J = (v: unknown): string => { try { return JSON.stringify(v) } catch { return String(v) } }
const section = (s: string): void => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** Stripped source (CLAUDE.md §2: a tombstone is not a call site), literals kept. */
const code = (f: string): string => stripComments(raw(f))

// ── seams ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__YN = { mem: null as MemClient | null, as: null as string | null, ledger: [] as Row[], hits: [] as string[] }
const S = "globalThis.__YN"
const WITH_AUTH = `function withAuth(){ const db = ${S}.mem; return new Proxy(db, { get: (t, k) => k === "auth" ? { getUser: async () => ({ data: { user: ${S}.as ? { id: ${S}.as, email: null, user_metadata: {}, app_metadata: {} } : null }, error: null }), getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe(){} } } }) } : t[k] }) }`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export const unstable_cache = (fn) => fn",
  "next/headers": "export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){}, delete(){}, toString(){ return '' } } } export async function headers(){ return new Map([['host','app.example.test'],['x-forwarded-proto','https']]) } export async function draftMode(){ return { isEnabled: false } }",
  "@supabase/supabase-js": `${WITH_AUTH} export function createClient(){ return withAuth() }`,
  "next/link": "export default function Link(){ return null }",
  "next/navigation": "export const usePathname = () => '/dashboard'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
  "next/dynamic": "export default function dynamic(){ return function Dynamic(){ return null } }",
}
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/server.ts": `${WITH_AUTH} export async function createClient(){ return withAuth() } export { createClient as createServerClient }`,
  "lib/supabase/client.ts": `${WITH_AUTH} export function createClient(){ return withAuth() } export { createClient as createBrowserClient }`,
}
const OVERRIDE: Record<string, string> = {
  // FIXTURE MOVED (wave 160, lane PUB): an episode reads 'published' only after its host confirms it, so YN-2b's approved run has
  // a connected distributor and a host that confirms. CONTROL: the unapproved runs must not have asked the host.
  "lib/connections/resolve-scoped.ts": `export async function resolveScopedConnection(){ return { apiKey: "k", accountId: "1", config: {} } }`,
  "lib/podcast/transistor-client.ts": `export async function syndicateEpisode(){ ${S}.hits.push("podcast-host"); return { ok: true, episodeId: "ep-yn" } }`,
  "lib/kernel/action-ledger.ts": `export async function ledgerSessionAction(ctx, run){ ${S}.ledger.push({ via: "ledgerSessionAction", action: ctx && ctx.action, detail: ctx && ctx.detail, subject: ctx && ctx.subject }); return await run() } export async function withActionLedger(ctx, run){ ${S}.ledger.push({ via: "withActionLedger", action: ctx && ctx.action, detail: ctx && ctx.detail }); return await run() }`,
  "lib/kernel/compliance-ledger.ts": `export async function recordEgressComplianceDecision(){ ${S}.hits.push("recordEgressComplianceDecision"); return { recorded: true } }`,
  "lib/kernel/brand-compliance.ts": `export async function checkBrandCompliance(){ ${S}.hits.push("checkBrandCompliance"); return { passed: true, violations: [] } }`,
  "lib/billing/billing-access.ts": `export async function mayUseAndAfford(){ return { allowed: true, reason: "ok", remainingBudget: null } } export async function mayUseFeature(){ return { allowed: true } }`,
  "lib/kernel/0.1-feature-access.ts": `export async function incrementFeatureUsage(){ return { success: true } } export async function canAccessFeature(){ return { allowed: true } }`,
  "lib/kernel/notification-engine.ts": `export async function processKernelEvent(){ ${S}.hits.push("processKernelEvent") }`,
}
const AUTO_STUBS: string[] = [
  "lib/ai/index.ts", "lib/ai/generate.ts", "lib/ai/models.ts", "lib/providers/dispatch.ts", "lib/agents/marketing-agent-actions.ts",
  "lib/agents/asset-manager-actions.ts", "lib/ads/ad-manager.ts", "lib/external/apify-client.ts", "app/actions/ai-content-generation.tsx",
  "lib/podcast/transistor-client.ts", "lib/remotion/media-host.ts",
]
function exportNames(file: string): string[] {
  if (!existsSync(file)) return []
  const src = stripComments(readFileSync(file, "utf8"))
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1])
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of m[1].split(",")) { const n = part.trim().split(/\s+as\s+/).pop()?.trim(); if (n && !/^type\s/.test(part.trim())) names.add(n) }
  return [...names]
}
const stubOf = (rel: string): string => exportNames(join(ROOT, rel)).map((n) => `export const ${n} = (...a) => { ${S}.hits.push(${JSON.stringify(`${rel}#${n}`)}); return undefined }`).join("\n") + "\nexport default {}"
const dataUrl = (c: string): string => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const relOf = (url: string): string | null => {
  if (!url.startsWith("file:")) return null
  const r = relative(ROOT, fileURLToPath(url.split("?")[0]))
  return r.startsWith("..") ? null : r.split("\\").join("/")
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec.includes("?real=1")) return next(spec, ctx)
    let r: any
    const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    if (a) r = next(pathToFileURL(a).href, ctx)
    else {
      try { r = next(spec, ctx) } catch (e) {
        // An export of the start commit carries no node_modules: a bare package resolves from THIS tree's (same lockfile).
        if (!AT_BASE || /^[./]|^node:|^data:|^file:/.test(spec)) throw e
        r = next(spec, { ...ctx, parentURL: pathToFileURL(join(process.cwd(), "package.json")).href })
      }
    }
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const rel = relOf(String(r.url ?? ""))
    if (rel && REPLACE[rel] !== undefined) return { url: dataUrl(REPLACE[rel]), shortCircuit: true }
    if (rel && OVERRIDE[rel] !== undefined) return { url: dataUrl(`export * from ${JSON.stringify(String(r.url).split("?")[0] + "?real=1")}; ${OVERRIDE[rel]}`), shortCircuit: true }
    if (rel && AUTO_STUBS.includes(rel)) return { url: dataUrl(stubOf(rel)), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj-fixture.supabase.co"
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-fixture"
process.env.NEXT_PUBLIC_APP_URL = "https://app.example.test"
G.fetch = async () => { throw new Error("network blocked by the guard") }

const load = async (p: string): Promise<any> => {
  try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) {
    const err = String((e as Error)?.stack ?? e).slice(0, 900)
    console.log(`  (could not load ${p}: ${err.slice(0, 400)})`)
    return { __err: err }
  }
}
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}
const fn = (m: any, n: string): any => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string): string => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const errOf = (r: any): string => String(r?.error ?? r?.note ?? r?.reason ?? r?.__threw ?? "")

// ── the world: one tenant, two offices × two teams ────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number): string => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1)
const LA1 = id("2", 1), LA2 = id("2", 2)
const TA1 = id("3", 1), TA2 = id("3", 2)
const U = { OWNA: id("a", 1), LEADA1: id("a", 5), LEADA2: id("a", 6), AGA1: id("a", 7), AGA2: id("a", 8), COA: id("a", 10) }
const AG = { LA1: id("c", 1), LA2: id("c", 2), A1: id("c", 3), A2: id("c", 4) }
const P = {
  DM: id("7", 1), BP_DRAFT: id("7", 2), BP_REVIEW: id("7", 3), BP_OK: id("7", 4), PC_NULL: id("7", 5), PC_REVIEW: id("7", 6), PC_REJ: id("7", 7), PC_OK: id("7", 8),
  SP: id("7", 9), SP_OK: id("7", 10), SP_REJ: id("7", 11), NL: id("7", 12),
}
const T0 = "2026-12-20T10:00:00.000Z"

function world(opts: Parameters<typeof memSupabase>[1] = {}): MemClient {
  const usr = (uid: string, t: string, location_id: string | null = null, team_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: BA, user_type: t, platform_role: null, location_id, team_id, deleted_at: null, first_name: t, last_name: "Seat", email: `${t}.${uid.slice(-2)}@example.test` })
  const ag = (aid: string, uid: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: BA, team_id, location_id, is_active: true })
  const bp = (bid: string, title: string, publish_status: string, approval_status = "pending"): Row => ({ id: bid, brokerage_id: BA, agent_user_id: U.AGA1, team_id: TA1, visibility_scope: "agent", title, excerpt: "Excerpt", content: "Body", slug: `post-${bid.slice(-2)}`, publish_target: "hosted", publish_status, approval_status, created_by: U.AGA1, is_ai_generated: false, created_at: T0 })
  const pc = (pid: string, approval_status: string | null): Row => ({ id: pid, brokerage_id: BA, agent_id: AG.A1, title: `Episode ${pid.slice(-2)}`, description: "Weekly", audio_url: "https://cdn.example.test/ep.mp3", status: "completed", approval_status, publish_channels: [], published_at: null, scheduled_at: null, script: "Script", created_at: T0 })
  const sp = (sid: string, approval_status: string, status: string, over: Row = {}): Row => ({ id: sid, brokerage_id: BA, user_id: U.AGA1, agent_id: AG.A1, created_by: U.AGA1, platform: "facebook", post_type: "just_listed", post_brief: "FARM PLAY", content: "Open house Saturday.", media_urls: [], hashtags: [], status, approval_status, scheduled_for: null, listing_id: null, ai_generated: true, team_id: TA1, approved_by: null, approved_at: null, created_at: T0, updated_at: T0, ...over })
  return memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location", name: "Alpha Realty", ai_isa_system_user_id: null }],
    locations: [{ id: LA1, brokerage_id: BA, status: "active", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, status: "active", managing_broker_user_id: null }],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U.LEADA1, deleted_at: null, is_active: true },
      { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U.LEADA2, deleted_at: null, is_active: true },
    ],
    users: [usr(U.OWNA, "broker_owner"), usr(U.LEADA1, "team_lead", LA1, TA1), usr(U.LEADA2, "team_lead", LA2, TA2), usr(U.AGA1, "agent", LA1, TA1), usr(U.AGA2, "agent", LA2, TA2), usr(U.COA, "compliance_officer")],
    organization_members: [{ id: id("d", 1), brokerage_id: BA, user_id: U.OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null }],
    agents: [ag(AG.LA1, U.LEADA1, TA1, LA1), ag(AG.LA2, U.LEADA2, TA2, LA2), ag(AG.A1, U.AGA1, TA1, LA1), ag(AG.A2, U.AGA2, TA2, LA2)],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], agent_action_ledger: [], brokerage_settings: [],
    lifecycle_events: [], events: [], event_processing_log: [], notifications: [], compliance_audit_log: [], audit_logs: [], marketing_campaigns: [], qr_codes: [],
    direct_mail_campaigns: [{ id: P.DM, brokerage_id: BA, agent_id: AG.A1, created_by: U.AGA1, campaign_name: "Just listed on Elm", copy_text: "Just listed.", design_url: null, piece_type: "postcard", quantity: 200, per_piece_cost: null, target_audience: "farm", mailing_date: null, is_ai_generated: false, status: "planning", approval_status: "pending", approved_at: null, approved_by_user_id: null, contact_id: null, lead_id: null, created_at: T0 }],
    direct_mail_recipients: [],
    blog_posts: [bp(P.BP_DRAFT, "Five things buyers ask", "draft"), bp(P.BP_REVIEW, "What spring means for sellers", "pending_review"), bp(P.BP_OK, "Approved, not yet live", "approved", "approved")],
    podcast_episodes: [pc(P.PC_NULL, null), pc(P.PC_REVIEW, "pending_review"), pc(P.PC_REJ, "rejected"), pc(P.PC_OK, "approved")],
    podcast_distribution_channels: [{ id: id("e", 1), brokerage_id: BA, channel_name: "transistor", is_enabled: true }], podcast_distribution_log: [],
    social_posts: [sp(P.SP, "pending", "draft"), sp(P.SP_OK, "approved", "scheduled", { approved_by: U.OWNA, approved_at: T0 }), sp(P.SP_REJ, "rejected", "cancelled")],
    newsletter_campaigns: [], email_campaigns: [], ad_campaigns: [], neighbor_notification_campaigns: [], open_house_events: [],
  }, { uuidIds: true, ...opts })
}
const reset = (opts?: Parameters<typeof memSupabase>[1]): void => { G.__YN.mem = world(opts); G.__YN.ledger = []; G.__YN.hits = []; G.__YN.as = null }
const T = (t: string): Row[] => ((G.__YN.mem as MemClient).tables[t] ?? [])
const rowOf = (t: string, rid: string): Row | undefined => T(t).find((r) => r.id === rid)
const as = (uid: string | null): void => { G.__YN.as = uid }
const userTypeOf = (uid: string): string => String(T("users").find((u) => u.id === uid)?.user_type ?? "")

/** Every .ts/.tsx under a root folder of the tree (node_modules / .next skipped). */
const walk = (dir: string, out: string[] = []): string[] => {
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) return out
  for (const e of readdirSync(abs, { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`
    if (e.isDirectory()) { if (!/^(node_modules|\.next)$/.test(e.name)) walk(rel, out) } else if (/\.(ts|tsx)$/.test(e.name)) out.push(rel)
  }
  return out
}
/** @proofSeam test:wave159-yn ↔ lib/kernel/marketing.ts createDirectMailCampaign / lib/kernel/content-creators.ts createPodcastEpisode
 *  (the inserts it reads): every `.from("<table>").insert(` / `.upsert(` site in a file, with its argument text (comments blanked,
 *  string contents kept; the balanced parenthesis found on a copy whose strings are blanked, so a ")" inside a literal cannot end
 *  it). A payload that is not an object literal is returned as such — a blind spot, said by name. */
function insertSites(file: string, src: string, table: string): Array<{ file: string; at: number; arg: string; literal: boolean }> {
  const C = blankComments(src), B = blankStrings(C)
  const out: Array<{ file: string; at: number; arg: string; literal: boolean }> = []
  const re = new RegExp(`\\.from\\(\\s*["'\`]${table}["'\`]\\s*\\)\\s*\\.(?:insert|upsert)\\(`, "g")
  for (const m of C.matchAll(re)) {
    const open = m.index! + m[0].length - 1
    let depth = 0, end = -1
    for (let i = open; i < B.length; i++) { if (B[i] === "(") depth++; else if (B[i] === ")") { depth--; if (depth === 0) { end = i; break } } }
    const arg = C.slice(open + 1, end < 0 ? open + 1 : end).trim()
    out.push({ file, at: C.slice(0, m.index!).split("\n").length, arg, literal: /^[[{]/.test(arg) })
  }
  return out
}
/** @proofSeam test:wave159-yn ↔ lib/onboarding/onboarding-decisions.ts / lib/ai-isa/lead-nurture.ts / lib/kernel/manager-signals.ts (the
 *  reads it judges): an `.eq("<column>", "<v>")` or `.in("<column>", [..."<v>"...])` whose NEAREST preceding `.from("…")` is the
 *  piece's table and whose value is one of the piece's pending spellings — a restated pending literal. Comments stripped. */
function restatedPendingReads(src: string, table: string, column: string, values: readonly string[]): string[] {
  const C = blankComments(src)
  const out: string[] = []
  const vals = values.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")
  const re = new RegExp(`\\.(?:eq|in)\\(\\s*["'\`]${column}["'\`]\\s*,\\s*\\[?[^)]*?["'\`](?:${vals})["'\`]`, "g")
  for (const m of C.matchAll(re)) {
    const before = C.slice(0, m.index!)
    const f = [...before.matchAll(/\.from\(\s*["'`](\w+)["'`]\s*\)/g)].pop()
    if (f && f[1] === table) out.push(`${table} @${before.split("\n").length}: ${m[0].slice(0, 80)}`)
  }
  return out
}

async function main(): Promise<void> {
  console.log(`\nwave159-yn-guard — nothing undecided is sent, printed or distributed; every decision door asks THE ONE decision (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const PEND = await load("lib/kernel/approval-pending.ts")
  const PP = PEND?.PIECE_PENDING as Record<string, { table: string; column: string; values: readonly string[]; ready?: { column: string; value: string } }> | undefined
  const AUTH = await load("lib/kernel/approval-authority.ts")
  const decide = fn(AUTH, "decideContentPieceApproval")
  const one = async (uid: string, kind: string, pid: string): Promise<any> => (decide ? quiet(() => decide({ brokerageId: BA, viewer: { userId: uid, userType: userTypeOf(uid) }, kind, id: pid, decision: "approve", client: G.__YN.mem })) : { ok: false, reason: absent("decideContentPieceApproval") })
  /** The pending-spelling regex for a piece: the literal values and the approval-pending.ts constant names that equal one of them. */
  const pendingValueRe = (kind: string): RegExp => {
    const values = PP?.[kind]?.values ?? []
    const names = Object.entries(PEND ?? {}).filter(([, v]) => typeof v === "string" && values.includes(v as string)).map(([k]) => k)
    const alt = [...values.map((v) => `["'\`]${v}["'\`]`), ...names.map((n) => `\\b${n}\\b`)].join("|") || "(?!)"
    return new RegExp(`\\bapproval_status\\s*:\\s*(?:${alt})\\s*[,}\\n]`)
  }

  // ═══ YN-0 — the chain runs this guard once, after ym ════════════════════════════════════════════════════════════════════════
  section("YN-0 · the guard chain runs test:wave159-yn exactly once, after test:wave159-ym")
  {
    const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return {} } })() as { scripts?: Record<string, string> }
    const order = (chain: string): { yn: number[]; ym: number[] } => {
      const steps = chain.split("&&").map((x) => x.trim())
      const at = (name: string) => steps.flatMap((x, i) => (new RegExp(`^npm run ${name}$`).test(x) ? [i] : []))
      return { yn: at("test:wave159-yn"), ym: at("test:wave159-ym") }
    }
    const rule = (chain: string, script: string | undefined) => { const o = order(chain); return o.yn.length === 1 && o.ym.length === 1 && o.yn[0] > o.ym[0] && /scripts\/wave159-yn-guard\.ts/.test(script ?? "") }
    const real = rule(pkg.scripts?.guard ?? "", pkg.scripts?.["test:wave159-yn"])
    const S1 = "tsx scripts/wave159-yn-guard.ts"
    const controls = !rule("npm run test:wave159-yn && npm run test:wave159-ym", S1) && !rule("npm run test:wave159-ym && npm run test:wave159-yn && npm run test:wave159-yn", S1)
      && !rule("npm run test:wave159-ym && npm run test:x", S1) && rule("npm run test:wave159-ym && npm run test:x && npm run test:wave159-yn", S1) && !rule("npm run test:wave159-ym && npm run test:wave159-yn", "tsx scripts/other.ts")
    check("YN-0 (red at base) — package.json's guard chain runs test:wave159-yn exactly once, AFTER test:wave159-ym (any distance), and the script runs this file. POSITIVE CONTROLS: the rule fails a chain with yn before ym, one with yn twice, one without yn and a script that runs another file, and passes yn two steps after ym",
      real && controls, J({ order: order(pkg.scripts?.guard ?? ""), script: pkg.scripts?.["test:wave159-yn"] ?? null, controls }))
  }

  // ═══ YN-1 — a mailer ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YN-1 · a mailer enters at its pending spelling, prints only at 'approved', and the mail dashboard's Approve asks THE ONE decision")
  const MKT = await load("lib/kernel/marketing.ts")
  const PT = await load("lib/direct-mail/piece-type.ts")
  const CCK = await load("lib/kernel/campaign-center.ts")
  const DM = await load("app/actions/direct-mail.ts")
  {
    // (a) THE ONE CREATOR (every session / voice / neighbor door files through it) enters the row at the pending spelling, and the
    // Campaign Center — which reads PIECE_PENDING.direct_mail — lists it. CONTROL: a seeded pending row is listed by the same read.
    reset(); as(U.AGA1)
    const create = fn(MKT, "createDirectMailCampaign")
    const made: any = create ? await quiet(() => create({ ctx: { userId: U.AGA1, brokerageId: BA }, campaignName: "Open house this Saturday", targetAudience: "farm", quantity: 50, client: G.__YN.mem })) : { success: false, error: absent("createDirectMailCampaign") }
    const madeId = String(made?.data?.campaignId ?? "")
    const madeRow = madeId ? rowOf("direct_mail_campaigns", madeId) : undefined
    const atPending = !!madeRow && (PP?.direct_mail?.values ?? []).includes(String(madeRow.approval_status))
    const load1 = fn(CCK, "loadCampaignCenter")
    const listed: any = load1 ? await quiet(() => load1(BA, G.__YN.mem)) : null
    const ids = new Set(((listed?.items ?? []) as Row[]).filter((i) => i.channel === "direct_mail").map((i) => i.id))
    const gate = fn(PT, "campaignSendGate")
    const okBudget = { allowed: true, reason: "ok", remainingBudget: 100 }
    const gateOnMade = gate && madeRow ? gate({ approvalStatus: madeRow.approval_status, status: madeRow.status, pieces: 1, unitCostUsd: 1, budget: okBudget }) : null
    check("YN-1a (red at base) — a mailer filed through THE ONE creator (lib/kernel/marketing.ts createDirectMailCampaign — the session, voice and neighbor doors' path) enters at the mailer's ONE pending spelling, so the approval desk lists it and the send gate refuses it until it is decided. POSITIVE CONTROL: the seeded pending mailer is listed by the same read",
      made?.success === true && atPending && ids.has(madeId) && ids.has(P.DM) && gateOnMade?.ok === false && gateOnMade?.code === "not_approved",
      J({ made: made?.success ?? errOf(made), approval_status: madeRow?.approval_status ?? null, listed: [...ids], gate: gateOnMade }))

    // (b) the census of every mailer insert in app/, lib/, services/: each human-gated creator writes the pending spelling. The
    // automatic arms (owner STOP — an earlier ruling sends them autonomously) and the dead service method are named exclusions.
    const AUTOMATIC: Record<string, string> = {
      "lib/farm-mail/dispatch-farm-mail.ts": "the record of a piece already dispatched by the autonomous farm-mail arm",
      "lib/direct-mail/listing-lifecycle-mail-reactor.ts": "the record of a piece already dispatched by the listing-lifecycle reactor",
      "lib/workflow-orchestrator/chains/listing-appt-prep.ts": "the record of the listing-appointment kit mail (listings area)",
      "lib/ai-isa/direct-mail-trigger.ts": "the AI ISA's 1:1 trigger, which dispatches as it files",
    }
    const DEAD: Record<string, RegExp> = { "services/supabaseService.ts": /\.createDirectMailCampaign\(/ }
    const files = [...walk("app"), ...walk("lib"), ...walk("services")].filter((f) => /direct_mail_campaigns/.test(raw(f)))
    const sites = files.flatMap((f) => insertSites(f, raw(f), "direct_mail_campaigns"))
    const pendRe = pendingValueRe("direct_mail")
    const judged = sites.filter((s) => !AUTOMATIC[s.file] && !DEAD[s.file])
    const wrong = judged.filter((s) => !s.literal || !pendRe.test(s.arg)).map((s) => `${s.file}:${s.at}`)
    // DEAD is an exclusion only while nothing calls it as a member (the kernel creator is called bare).
    const deadCalled = Object.entries(DEAD).filter(([, re]) => [...walk("app"), ...walk("lib"), ...walk("hooks"), ...walk("components")].some((f) => re.test(blankStrings(blankComments(raw(f))))))
    const automaticSeen = Object.keys(AUTOMATIC).every((f) => sites.some((s) => s.file === f))
    const specimen = insertSites("specimen.ts", `svc.from("direct_mail_campaigns").insert({ brokerage_id: b, status: "planning", note: "a ) in a string" })\nsvc.from('direct_mail_campaigns').insert({ approval_status: DIRECT_MAIL_PENDING_APPROVAL_STATUS, status: "planning" })`, "direct_mail_campaigns")
    const finderControl = specimen.length === 2 && !pendRe.test(specimen[0].arg) && /a \) in a string/.test(specimen[0].arg) && pendRe.test(specimen[1].arg)
    check(`YN-1b (red at base) — every human-gated mailer creator in app/, lib/ and services/ writes approval_status at the ONE pending spelling (${judged.length} of ${sites.length} insert sites judged; excluded BY NAME: ${Object.keys(AUTOMATIC).length} automatic arms — owner item, an earlier ruling sends them autonomously — and 1 dead service method, proven uncalled). POSITIVE CONTROLS: the finder reads a specimen insert without approval_status as wrong (a ")" inside a string does not end it) and one written with the constant as right; every excluded automatic arm is still an insert site, and the one creator (lib/kernel/marketing.ts) is among those judged`,
      judged.some((s) => s.file === "lib/kernel/marketing.ts") && wrong.length === 0 && deadCalled.length === 0 && automaticSeen && finderControl,
      J({ wrong, judged: judged.map((s) => `${s.file}:${s.at}`), deadCalled: deadCalled.map(([f]) => f), automaticSeen, finderControl }))

    // (c) the send gate admits 'approved' alone — NULL / empty / any other value refused, by name.
    const refusedAll = !!gate && ([null, undefined, "", "pending", "pending_review", "rejected", "needs_changes", "auto_approved", "fell_back"] as Array<string | null | undefined>)
      .every((a) => { const g = gate({ approvalStatus: a, status: "planning", pieces: 3, unitCostUsd: 1, budget: okBudget }); return g.ok === false && g.code === "not_approved" && /not approved/i.test(g.reason) })
    const approved = gate ? gate({ approvalStatus: "approved", status: "planning", pieces: 3, unitCostUsd: 1, budget: okBudget }) : null
    check("YN-1c (red at base) — the send gate (lib/direct-mail/piece-type.ts campaignSendGate, asked by sendCampaign before piece 0) admits approval_status 'approved' alone: NULL, empty, pending, pending_review, rejected, needs_changes and any other value (auto_approved, fell_back) are refused not_approved, in words that say it is not approved. POSITIVE CONTROL: an approved campaign within budget passes with its estimate",
      refusedAll && approved?.ok === true && approved.estimatedCostUsd === 3, J({ approved }))

    // (d) the mail dashboard's Approve (updateMailCampaign status 'approved') gives THE ONE decision's answer for every seat, through
    // the one canonical transition, on the ledger; and it is not folded into an edit.
    const upd = fn(DM, "updateMailCampaign")
    const seats: Array<[string, string]> = [["agent (own)", U.AGA1], ["team lead (own team)", U.LEADA1], ["team lead (other team)", U.LEADA2], ["agent (another)", U.AGA2], ["compliance officer", U.COA], ["owner", U.OWNA]]
    const rows: Row[] = []
    for (const [label, uid] of seats) {
      reset(); const o: any = await one(uid, "direct_mail", P.DM)
      reset(); as(uid); const r: any = upd ? await quiet(() => upd(P.DM, { status: "approved" })) : { success: false, error: absent("updateMailCampaign") }
      const after = rowOf("direct_mail_campaigns", P.DM)
      const oneSays = o?.ok === true ? (o.via === "compliance_write" ? "pointer" : "ok") : "refused"
      const doorSays = r?.success === true ? "ok" : oneSays === "pointer" && /compliance officer/i.test(errOf(r)) ? "pointer" : "refused"
      const wrote = after?.approval_status !== "pending" || after?.status !== "planning"
      const sameWords = oneSays !== "refused" || errOf(r) === String(o?.reason ?? "")
      const ledgered = G.__YN.ledger.some((l: Row) => l.action === "marketing.piece.approve" && l.detail?.door === "mail_dashboard")
      rows.push({ seat: label, one: oneSays, door: doorSays, wrote, sameWords, ledgered, approval: after?.approval_status, why: errOf(r).slice(0, 90) })
    }
    const agree = rows.every((x) => x.one === x.door && x.sameWords && (x.door === "ok") === x.wrote && (x.door === "ok") === x.ledgered)
    const controls = rows.some((x) => x.door === "ok" && x.approval === "approved") && rows.some((x) => x.door === "refused")
    reset(); as(U.AGA1); const first: any = upd ? await quiet(() => upd(P.DM, { status: "approved" })) : null
    const again: any = upd ? await quiet(() => upd(P.DM, { status: "approved" })) : null
    reset(); as(U.AGA1); const folded: any = upd ? await quiet(() => upd(P.DM, { status: "approved", quantity: 999 })) : null
    const foldedHeld = rowOf("direct_mail_campaigns", P.DM)?.quantity === 200 && rowOf("direct_mail_campaigns", P.DM)?.approval_status === "pending"
    reset(); as(U.AGA1); const edit: any = upd ? await quiet(() => upd(P.DM, { campaignName: "Renamed" })) : null
    check("YN-1d (red at base) — the mail dashboard's Approve (updateMailCampaign { status: 'approved' }) gives THE ONE decision's answer for every seat — admitted and released through the canonical transition on the ledger (door 'mail_dashboard'), refused in its words with nothing written, or the compliance officer pointed elsewhere; a second Approve says already decided; an approval folded into an edit is refused whole. POSITIVE CONTROLS: the piece's own agent is admitted and the row reads approved; another team's lead and another agent are refused; a plain edit still saves",
      agree && controls && first?.success === true && again?.success === false && /already decided/i.test(errOf(again)) && folded?.success === false && foldedHeld && edit?.success === true && rowOf("direct_mail_campaigns", P.DM)?.campaign_name === "Renamed",
      J({ disagree: rows.filter((x) => !(x.one === x.door && x.sameWords && (x.door === "ok") === x.wrote && (x.door === "ok") === x.ledgered)), rows: rows.map((x) => `${x.seat}: one=${x.one} door=${x.door}`), again: errOf(again), folded: errOf(folded), edit: edit?.success ?? errOf(edit) }))
  }

  // ═══ YN-2 — a podcast episode ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("YN-2 · a podcast episode enters at its pending spelling and is distributed only at 'approved'")
  {
    const sites = [...walk("app"), ...walk("lib")].filter((f) => /podcast_episodes/.test(raw(f))).flatMap((f) => insertSites(f, raw(f), "podcast_episodes"))
    const pendRe = pendingValueRe("podcast")
    const wrong = sites.filter((s) => !s.literal || !pendRe.test(s.arg)).map((s) => `${s.file}:${s.at}`)
    const sawCreators = ["lib/kernel/content-creators.ts", "app/actions/learning-modules.ts", "lib/podcast/auto-producer.ts"].every((f) => sites.some((s) => s.file === f))
    const specimen = insertSites("specimen.ts", `svc.from("podcast_episodes").insert({ status: "draft" })`, "podcast_episodes")
    check(`YN-2a (red at base) — every podcast_episodes insert in app/ and lib/ (${sites.length} sites: the one creator, the learning-module publisher, the auto-producer) writes approval_status at the episode's ONE pending spelling, so the desk lists it once its audio is generated. POSITIVE CONTROLS: all three known creators are found, and the finder reads a specimen insert without approval_status as wrong`,
      sites.length >= 3 && sawCreators && wrong.length === 0 && specimen.length === 1 && !pendRe.test(specimen[0].arg), J({ wrong, sites: sites.map((s) => `${s.file}:${s.at}`) }))

    const PG = await load("app/actions/podcast-generation.ts")
    const pub = fn(PG, "publishPodcastEpisode")
    const tries: Row[] = []
    for (const [label, pid] of [["no approval recorded (NULL)", P.PC_NULL], ["pending review", P.PC_REVIEW], ["rejected", P.PC_REJ]] as Array<[string, string]>) {
      reset(); as(U.AGA1)
      const r: any = pub ? await quiet(() => pub(pid, ["transistor"])) : { success: false, error: absent("publishPodcastEpisode") }
      const row = rowOf("podcast_episodes", pid)
      tries.push({ label, ok: r?.success === true, held: row?.status === "completed" && !row?.published_at && T("podcast_distribution_log").length === 0, why: errOf(r).slice(0, 100) })
    }
    const askedWhileRefused = G.__YN.hits.filter((h: string) => h === "podcast-host").length
    reset(); as(U.AGA1)
    const okRun: any = pub ? await quiet(() => pub(P.PC_OK, ["transistor"])) : null
    const okRow = rowOf("podcast_episodes", P.PC_OK)
    check("YN-2b (red at base) — the Publish door (publishPodcastEpisode) refuses an episode that is not approved — no approval recorded, pending review or rejected — before anything is written or sent, and says it is not approved. POSITIVE CONTROL: the agent's own APPROVED episode is published (status 'published', published_at stamped)",
      tries.every((t) => !t.ok && t.held && /not approved/i.test(String(t.why))) && askedWhileRefused === 0 && okRun?.success === true && okRow?.status === "published" && !!okRow?.published_at,
      J({ tries, ok: okRun?.success ?? errOf(okRun), okRow: okRow?.status }))
  }

  // ═══ YN-3 — approveSocialPost ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("YN-3 · approveSocialPost moves only a still-pending post, and counts it")
  {
    const SOC = await load("app/actions/social-media-automation.ts")
    const approve = fn(SOC, "approveSocialPost")
    const run = async (pid: string): Promise<any> => { as(U.AGA1); return approve ? quiet(() => approve(pid)) : { success: false, error: absent("approveSocialPost") } }
    reset(); const reOk: any = await run(P.SP_OK); const okRow = rowOf("social_posts", P.SP_OK)
    reset(); const reRej: any = await run(P.SP_REJ); const rejRow = rowOf("social_posts", P.SP_REJ)
    reset(); const fresh: any = await run(P.SP); const freshRow = rowOf("social_posts", P.SP)
    const twice: any = await run(P.SP)
    check("YN-3 (red at base) — approveSocialPost refuses a post that is not awaiting a person: an APPROVED post keeps its first approver and time, a REJECTED post stays rejected, and a second approval of the same post says already decided (the write is held to the pending state and its rows counted). POSITIVE CONTROL: the agent's own pending draft is approved and scheduled",
      reOk?.success === false && /already decided/i.test(errOf(reOk)) && okRow?.approved_by === U.OWNA && okRow?.approved_at === T0
      && reRej?.success === false && rejRow?.approval_status === "rejected" && rejRow?.status === "cancelled"
      && fresh?.success === true && freshRow?.approval_status === "approved" && freshRow?.status === "scheduled" && twice?.success === false,
      J({ approved: [errOf(reOk), okRow?.approved_by], rejected: [errOf(reRej), rejRow?.approval_status], fresh: [fresh?.success ?? errOf(fresh), freshRow?.status], twice: errOf(twice) }))
  }

  // ═══ YN-4 — the blog editor ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YN-4 · the blog editor sets an approval only through THE ONE decision; rejection and unapproved Publish are refused")
  {
    const BLOG = await load("app/actions/blog.ts")
    const upd = fn(BLOG, "updateBlogPost")
    const run = async (uid: string, pid: string, u: Row): Promise<any> => { as(uid); return upd ? quiet(() => upd(uid, pid, u)) : { success: false, error: absent("updateBlogPost") } }
    const rows: Row[] = []
    for (const [label, uid] of [["agent (own)", U.AGA1], ["team lead (own team)", U.LEADA1], ["team lead (other team)", U.LEADA2], ["agent (another)", U.AGA2], ["owner", U.OWNA]] as Array<[string, string]>) {
      reset(); const o: any = await one(uid, "blog", P.BP_REVIEW)
      reset(); const r: any = await run(uid, P.BP_REVIEW, { publishStatus: "approved" })
      const after = rowOf("blog_posts", P.BP_REVIEW)
      const oneSays = o?.ok === true ? (o.via === "compliance_write" ? "pointer" : "ok") : "refused"
      const doorSays = r?.success === true ? "ok" : "refused"
      const wrote = after?.publish_status !== "pending_review"
      const ledgered = G.__YN.ledger.some((l: Row) => l.action === "marketing.piece.approve" && l.detail?.door === "blog_editor")
      rows.push({ seat: label, one: oneSays, door: doorSays, wrote, ledgered, sameWords: oneSays !== "refused" || errOf(r) === String(o?.reason ?? ""), publish: after?.publish_status, approval: after?.approval_status })
    }
    const agree = rows.every((x) => x.one === x.door && x.sameWords && (x.door === "ok") === x.wrote && (x.door === "ok") === x.ledgered)
    const controls = rows.some((x) => x.door === "ok" && x.publish === "approved" && x.approval === "approved") && rows.some((x) => x.door === "refused")
    check("YN-4a (red at base) — the blog editor's Approve (updateBlogPost { publishStatus: 'approved' }) gives THE ONE decision's answer for every seat: admitted and released through the canonical transition on the ledger (door 'blog_editor': publish_status and approval_status both 'approved'), or refused in its words with nothing written. POSITIVE CONTROLS: the post's own agent is admitted; another team's lead and another agent are refused",
      agree && controls, J({ disagree: rows.filter((x) => !(x.one === x.door && x.sameWords && (x.door === "ok") === x.wrote && (x.door === "ok") === x.ledgered)), rows: rows.map((x) => `${x.seat}: one=${x.one} door=${x.door} ${x.publish}`) }))

    reset(); const rej: any = await run(U.AGA1, P.BP_REVIEW, { publishStatus: "rejected" }); const rejRow = rowOf("blog_posts", P.BP_REVIEW)
    reset(); const pubDraft: any = await run(U.AGA1, P.BP_DRAFT, { publishStatus: "published" }); const draftRow = rowOf("blog_posts", P.BP_DRAFT)
    reset(); const folded: any = await run(U.AGA1, P.BP_REVIEW, { publishStatus: "approved", title: "Edited at the same time" }); const foldedRow = rowOf("blog_posts", P.BP_REVIEW)
    reset(); const submit: any = await run(U.AGA1, P.BP_DRAFT, { publishStatus: "pending_review" }); const submitRow = rowOf("blog_posts", P.BP_DRAFT)
    reset(); const pubOk: any = await run(U.AGA1, P.BP_OK, { publishStatus: "published" }); const pubOkRow = rowOf("blog_posts", P.BP_OK)
    check("YN-4b (red at base) — the editor refuses, in plain words and with nothing written, a rejection (pointed to the Approvals page, where the reason is recorded), a Publish of a post nobody approved, and an approval folded into an edit. POSITIVE CONTROLS: 'submit for review' still moves a draft to pending_review, and Publish of an APPROVED post publishes it",
      rej?.success === false && /Approvals page/.test(errOf(rej)) && rejRow?.publish_status === "pending_review"
      && pubDraft?.success === false && /not approved/i.test(errOf(pubDraft)) && draftRow?.publish_status === "draft"
      && folded?.success === false && foldedRow?.title === "What spring means for sellers" && foldedRow?.publish_status === "pending_review"
      && submit?.success === true && submitRow?.publish_status === "pending_review" && pubOk?.success === true && pubOkRow?.publish_status === "published",
      J({ reject: [errOf(rej), rejRow?.publish_status], publishDraft: [errOf(pubDraft), draftRow?.publish_status], folded: [errOf(folded), foldedRow?.title], submit: submit?.success ?? errOf(submit), publishApproved: pubOk?.success ?? errOf(pubOk) }))
  }

  // ═══ YN-5 — one rejection spelling ═════════════════════════════════════════════════════════════════════════════════════════════
  section("YN-5 · one rejection spelling for a blog post (§6)")
  {
    const SRC = await load("lib/kernel/approval-sources.ts")
    const blog = SRC?.CONTENT_SOURCES?.blog
    const canonical = PEND?.BLOG_REJECTED_PUBLISH_STATUS
    const sourceSays = blog && typeof blog.reject === "function" ? blog.reject("u")?.publish_status : undefined
    // Reachability: rejectContentSource returns through the canonical transition for every MARKETING_ASSET_QUEUES queue BEFORE `src.reject(`.
    const body = (() => { const c = blankComments(raw("lib/kernel/approval-sources.ts")); const i = c.indexOf("export async function rejectContentSource"); return i < 0 ? "" : c.slice(i, c.indexOf("\nexport ", i + 10) < 0 ? undefined : c.indexOf("\nexport ", i + 10)) })()
    const setLit = (blankComments(raw("lib/kernel/approval-sources.ts")).match(/MARKETING_ASSET_QUEUES\s*=\s*new Set<ContentQueue>\(\[([^\]]*)\]\)/)?.[1] ?? "")
    const inSet = (q: string) => new RegExp(`["']${q}["']`).test(setLit)
    const early = body.indexOf("MARKETING_ASSET_QUEUES.has(queue)"), canon = body.indexOf("applyMarketingAssetRejection("), patch = body.indexOf("src.reject(")
    const unreachableForBlog = inSet("blog") && early >= 0 && canon > early && patch > canon
    const reachableForSocial = !inSet("social") && patch >= 0
    check("YN-5 (red at base) — the Command Center's blog source names the ONE rejection spelling (lib/kernel/approval-pending.ts BLOG_REJECTED_PUBLISH_STATUS, the value applyMarketingAssetRejection writes), and its own patch is proven unreachable for a blog post: rejectContentSource returns through the canonical transition for every MARKETING_ASSET_QUEUES queue — blog among them — before it reaches `src.reject`. POSITIVE CONTROL: a social post is not in that set, so the same finder sees `src.reject` still reachable for it",
      typeof canonical === "string" && sourceSays === canonical && unreachableForBlog && reachableForSocial, J({ sourceSays, canonical, unreachableForBlog, reachableForSocial, setLit }))
  }

  // ═══ YN-6 — a refused channel read ═════════════════════════════════════════════════════════════════════════════════════════════
  section("YN-6 · the Campaign Center says a refused channel read is refused, never an empty channel")
  {
    const loadCC = fn(CCK, "loadCampaignCenter"), playCC = fn(CCK, "approveCampaignPlay")
    reset({ refuse: { blog_posts: "permission denied for table blog_posts" } })
    const bad: any = loadCC ? await quiet(() => loadCC(BA, G.__YN.mem)) : null
    const play: any = playCC ? await quiet(() => playCC({ brokerageId: BA, userId: U.OWNA, userType: "broker_owner" }, "Farm Play", {}, G.__YN.mem)) : null
    reset()
    const good: any = loadCC ? await quiet(() => loadCC(BA, G.__YN.mem)) : null
    const refusedBlog = Array.isArray(bad?.refused) && bad.refused.length === 1 && bad.refused[0].channel === "blog" && /permission denied/.test(bad.refused[0].reason)
    const playSaid = Array.isArray(play?.refusals) && play.refusals.some((r: Row) => r.channel === "blog" && /couldn't load/i.test(r.reason))
    const page = code("app/dashboard/admin/campaign-center/page.tsx")
    const pageSays = /data\.refused/.test(page) && /Couldn&apos;t load|Couldn't load/.test(page) && /data\.total === 0 && data\.refused\.length === 0/.test(page)
    const goodControl = Array.isArray(good?.refused) && good.refused.length === 0 && ((good?.items ?? []) as Row[]).some((i) => i.channel === "blog")
    check("YN-6 (red at base) — when one channel's read is REFUSED, loadCampaignCenter names it (channel + the refusal's reason) beside what did load, the page renders \"Couldn't load …\" and never \"Nothing staged\" while a channel is refused, and a play's one-click approval reports that channel as needing a step instead of skipping it. POSITIVE CONTROL: with nothing refused, the list is empty and the blog drafts are listed",
      refusedBlog && playSaid && pageSays && goodControl, J({ refused: bad?.refused ?? null, play: play?.refusals ?? errOf(play), pageSays, good: good?.refused ?? null }))
  }

  // ═══ YN-7 — readers that restated a pending spelling ═══════════════════════════════════════════════════════════════════════════
  section("YN-7 · the readers that restated a pending spelling read the one predicate")
  {
    const v = (k: string) => PP?.[k]?.values ?? []
    const findings: Record<string, string[]> = {
      "lib/onboarding/onboarding-decisions.ts": [...restatedPendingReads(raw("lib/onboarding/onboarding-decisions.ts"), "social_posts", "approval_status", v("social")), ...restatedPendingReads(raw("lib/onboarding/onboarding-decisions.ts"), "newsletter_campaigns", "approval_status", v("newsletter"))],
      "lib/ai-isa/lead-nurture.ts": restatedPendingReads(raw("lib/ai-isa/lead-nurture.ts"), "direct_mail_campaigns", "approval_status", v("direct_mail")),
      "lib/kernel/manager-signals.ts": restatedPendingReads(raw("lib/kernel/manager-signals.ts"), "direct_mail_campaigns", "approval_status", v("direct_mail")),
    }
    const usesOne = /admitPending\([\s\S]{0,260}?"social"\)/.test(code("lib/onboarding/onboarding-decisions.ts")) && /admitPending\([\s\S]{0,260}?"newsletter"\)/.test(code("lib/onboarding/onboarding-decisions.ts"))
      && /admitPending\([\s\S]{0,320}?ai_isa_seller_nurture[\s\S]{0,40}?"direct_mail"\)/.test(code("lib/ai-isa/lead-nurture.ts")) && /admitPending\([\s\S]{0,320}?ai_isa_lead_intro[\s\S]{0,40}?"direct_mail"\)/.test(code("lib/kernel/manager-signals.ts"))
    const control = restatedPendingReads(`svc.from("social_posts").select("id").eq("approval_status", "pending")\n// svc.from("social_posts").eq("approval_status", "pending")\nsvc.from("email_campaigns").eq("approval_status", "pending")`, "social_posts", "approval_status", ["pending"]).length === 1
    // The Studio catalog's blog map: both pre-decision spellings read "awaiting approval", as every desk lists them.
    const CAT = await load("lib/marketing/content-catalog.ts")
    const blogSrc = ((CAT?.CONTENT_CATALOG_SOURCES ?? []) as Row[]).find((s) => s.table === "blog_posts")
    const st = (publish_status: string): string => { try { return String(blogSrc?.map({ id: "b", publish_status })?.status) } catch (e) { return `threw ${(e as Error).message}` } }
    const catalog = v("blog").length > 0 && v("blog").every((p) => st(p) === "awaiting_approval")
    const catalogControl = st("approved") === "ready" && st("published") === "posted" && st("rejected") === "rejected"
    check("YN-7 (red at base) — the readers that restated a pending spelling read the ONE predicate: the onboarding facts' social and newsletter counts and the two AI-ISA mailer dedupe reads (lead nurture, the lead-intro signal) go through admitPending with no pending literal of their own, and the Studio catalog reads a blog post at EITHER pre-decision spelling as awaiting approval. POSITIVE CONTROLS: the finder catches a specimen restated read (and not a commented-out one or another table's), and the catalog still reads approved / published / rejected as ready / posted / rejected",
      Object.values(findings).every((f) => f.length === 0) && usesOne && control && catalog && catalogControl,
      J({ findings, usesOne, control, catalog: v("blog").map((p) => [p, st(p)]), catalogControl }))
  }

  console.log(`\n${failed === 0 ? "PASS" : "FAIL"} — wave159-yn-guard: ${passed} passed, ${failed} failed${AT_BASE ? ` (modules from ${ROOT})` : ""}`)
  console.log("BLIND SPOTS: no browser and no live database (no row security, CHECK or FK); the mail dashboard, the blog editor and the Campaign Center page are not rendered (their wiring is read from source); the insert census sees `.from(\"<table>\").insert(` / `.upsert(` sites only (an insert through a helper, an RPC or a trigger is invisible — none exists live for these tables, read 2026-12-27) and judges an object-literal payload only; the automatic mail arms are EXCLUDED by name (owner item), not judged.")
  if (failed) { console.log("  failed:\n    " + fails.join("\n    ")); process.exit(1) }
}
main().catch((e) => { console.error(e); process.exit(1) })
