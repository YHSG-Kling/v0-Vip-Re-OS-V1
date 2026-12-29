#!/usr/bin/env tsx
/**
 * scripts/wave159-ym-guard.ts — WAVE 159 · ROUND QZ PASS 11 · LANE YM: the Campaign Center is the fifth approval door.
 *
 *   YM-0  the chain runs this guard exactly once, right after test:wave159-yl;
 *   YM-1  a newsletter, blog post, podcast episode or mailer is decided at the Campaign Center by THE ONE function
 *         (decideContentPieceApproval) with the signed-in seat — the same answer, word for word, for every seat — and released
 *         through the ONE canonical transition (scheduled, advanced, channels defaulted, a 1:1 mailer left in the drain), on the
 *         ledger; a social post and an email campaign are decided at their OWN doors (the same answer as calling that door);
 *   YM-2  the one direct write left (a paid-ad campaign, today's gate kept) reads its error and counts its rows: a refusal returns
 *         its reason, zero rows says "already decided or not found", never success;
 *   YM-3  the play (bulk) path runs the same per-item decision and returns each refusal with its reason, never a bare count;
 *   YM-4  one pending spelling per piece (§6): ONE place names it (lib/kernel/approval-pending.ts PIECE_PENDING, derived), every
 *         reader admits exactly what the writers write, a blog post at either spelling is listed by every desk and advanced on
 *         approval, and the census of the blog column's writers equals the one place's set;
 *   YM-5  the piece-kind lists derive from the kernel's ONE list (CONTENT_PIECE_KINDS) where that is a clean derive.
 *
 * Each check is one ruling with its own POSITIVE CONTROL (a seat the refusal must not catch, or a specimen the finder must see), so
 * every check is red on the start commit (5429aa67) and green after. A GAIN / LOSE table (seat × channel, at the Campaign Center)
 * is printed, not judged: run it at base and after to read who gained and who lost.
 *
 * DRIVES THE REAL DOORS over the in-memory database (scripts/in-memory-supabase.ts), loaded from W159YM_ROOT (default: this tree).
 * SEAMS (installed before any product module loads; never a product edit): server-only, next/cache, next/headers, next/link,
 * next/navigation, next/dynamic; the supabase clients (the in-memory database, a session seat; the service client can be made to
 * refuse one table's update, for YM-2); lib/kernel/action-ledger.ts (RECORDED and passed through); lib/kernel/compliance-ledger.ts
 * (counted); the model and provider modules (counted stand-ins, never reached). SIMULATED: no live database, no row security, no
 * CHECK or FK, no browser.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave159-ym-guard.ts
 * Red at base:  W159YM_ROOT=<export of 5429aa67> NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave159-ym-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL, fileURLToPath } from "node:url"
import { join, relative } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT: string = process.env.W159YM_ROOT || process.cwd()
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
/** Comments AND string contents blanked — for scans that look for code tokens only. */
const tokens = (f: string): string => blankStrings(stripComments(raw(f)))

// ── seams ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__YM = { mem: null as MemClient | null, as: null as string | null, ledger: [] as Row[], hits: [] as string[], failUpdateOn: null as string | null, db: null as any }
const S = "globalThis.__YM"
const WITH_AUTH = `function withAuth(){ const db = ${S}.mem; return new Proxy(db, { get: (t, k) => k === "auth" ? { getUser: async () => ({ data: { user: ${S}.as ? { id: ${S}.as, email: null, user_metadata: {}, app_metadata: {} } : null }, error: null }), getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe(){} } } }) } : t[k] }) }`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export const unstable_cache = (fn) => fn",
  "next/headers": "export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){}, delete(){}, toString(){ return '' } } } export async function headers(){ return new Map([['host','app.example.test'],['x-forwarded-proto','https']]) } export async function draftMode(){ return { isEnabled: false } }",
  "@supabase/supabase-js": `${WITH_AUTH} export function createClient(){ return withAuth() }`,
  "next/link": "export default function Link(){ return null }",
  "next/navigation": "export const usePathname = () => '/dashboard/admin/campaign-center'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
  "next/dynamic": "export default function dynamic(){ return function Dynamic(){ return null } }",
}
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.db() }`,
  "lib/supabase/server.ts": `${WITH_AUTH} export async function createClient(){ return withAuth() } export { createClient as createServerClient }`,
  "lib/supabase/client.ts": `${WITH_AUTH} export function createClient(){ return withAuth() } export { createClient as createBrowserClient }`,
}
const OVERRIDE: Record<string, string> = {
  "lib/kernel/action-ledger.ts": `export async function ledgerSessionAction(ctx, run){ ${S}.ledger.push({ via: "ledgerSessionAction", action: ctx && ctx.action, detail: ctx && ctx.detail, subject: ctx && ctx.subject }); return await run() } export async function withActionLedger(ctx, run){ ${S}.ledger.push({ via: "withActionLedger", action: ctx && ctx.action, detail: ctx && ctx.detail }); return await run() }`,
  "lib/kernel/compliance-ledger.ts": `export async function recordEgressComplianceDecision(){ ${S}.hits.push("recordEgressComplianceDecision"); return { recorded: true } }`,
}
const AUTO_STUBS: string[] = [
  "lib/ai/index.ts", "lib/ai/generate.ts", "lib/ai/models.ts", "lib/providers/dispatch.ts", "lib/agents/marketing-agent-actions.ts",
  "lib/agents/asset-manager-actions.ts", "lib/ads/ad-manager.ts", "lib/external/apify-client.ts", "app/actions/ai-content-generation.tsx",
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

/** @proofSeam the service client the doors see: the in-memory database, or — for YM-2 only — one whose UPDATE on one table is
 *  refused the way PostgREST refuses it (a resolved { data: null, error }), so the door's error read can be driven. */
G.__YM.db = (): any => {
  const m = G.__YM.mem as MemClient
  const refused = G.__YM.failUpdateOn as string | null
  if (!refused) return m
  const refusal = { data: null, error: { message: `permission denied for table ${refused}`, code: "42501" } }
  const chain: any = new Proxy({}, { get: (_t, k) => (k === "then" ? (res: any, rej: any) => Promise.resolve(refusal).then(res, rej) : () => chain) })
  return new Proxy(m, {
    get: (t: any, k) => {
      if (k !== "from") { const v = t[k]; return typeof v === "function" ? v.bind(t) : v }
      return (table: string) => {
        const b = t.from(table)
        if (table !== refused) return b
        return new Proxy(b, { get: (bt: any, bk) => (bk === "update" ? () => chain : typeof bt[bk] === "function" ? bt[bk].bind(bt) : bt[bk]) })
      }
    },
  })
}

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

// ── the world: tenant A (2 offices × 2 teams), tenant B (fixed uuid-shaped ids) ─────────────────────────────────────────────────
const id = (p: string, n: number): string => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2)
const TA1 = id("3", 1), TA2 = id("3", 2)
const U = {
  OWNA: id("a", 1), BRKA1: id("a", 3), BRKA2: id("a", 4), LEADA1: id("a", 5), LEADA2: id("a", 6), AGA1: id("a", 7), AGA2: id("a", 8),
  COA: id("a", 10), OWNB: id("b", 1),
}
const AG = { LA1: id("c", 1), LA2: id("c", 2), A1: id("c", 3), A2: id("c", 4), BRKA1: id("c", 6) }
const P = {
  NL: id("7", 11), BP_DRAFT: id("7", 14), BP_REVIEW: id("7", 17), BP_PUB: id("7", 18), PC: id("7", 15), DM: id("7", 16), DM_1TO1: id("7", 19),
  DM_A2: id("7", 20), SP: id("7", 21), EM: id("7", 22), AD: id("7", 23), NF: id("7", 24), CONTACT: id("7", 25),
}
const T0 = "2026-12-20T10:00:00.000Z"
const BODY = "<p>Prices in your neighborhood rose three percent this spring, and two new parks opened.</p>"
const PUBLICATION_POLICY = { publication_approval: { require_brokerage_approval: { publication: { basis: "brokerage_policy", source: "office manual 4.2" } } } }

function world(): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, deleted_at: null, first_name: t, last_name: "Seat", email: `${t}.${uid.slice(-2)}@example.test` })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const dm = (did: string, agent: string, name: string, over: Row = {}): Row => ({ id: did, brokerage_id: BA, agent_id: agent, campaign_name: name, copy_text: "Just listed: 12 Elm Street.", design_url: null, piece_type: "postcard", quantity: 200, target_audience: "farm", mailing_date: null, is_ai_generated: true, status: "planning", approval_status: "pending", contact_id: null, lead_id: null, created_at: T0, ...over })
  const bp = (bid: string, title: string, publish_status: string): Row => ({ id: bid, brokerage_id: BA, agent_user_id: U.AGA1, team_id: TA1, visibility_scope: "agent", title, excerpt: "Excerpt", content: "Body", publish_status, approval_status: "pending", created_by: U.AGA1, is_ai_generated: true, created_at: T0 })
  return memSupabase({
    brokerages: [
      { id: BA, plan_tier: "multi_location", name: "Alpha Realty", ai_isa_system_user_id: null },
      { id: BB, plan_tier: "multi_location", name: "Beta Homes", ai_isa_system_user_id: null },
    ],
    locations: [
      { id: LA1, brokerage_id: BA, status: "active", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, status: "active", managing_broker_user_id: null },
    ],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U.LEADA1, deleted_at: null, is_active: true },
      { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U.LEADA2, deleted_at: null, is_active: true },
    ],
    users: [
      usr(U.OWNA, BA, "broker_owner"), usr(U.BRKA1, BA, "broker", LA1), usr(U.BRKA2, BA, "broker_admin", LA2),
      usr(U.LEADA1, BA, "team_lead", LA1, TA1), usr(U.LEADA2, BA, "team_lead", LA2, TA2),
      usr(U.AGA1, BA, "agent", LA1, TA1), usr(U.AGA2, BA, "agent", LA2, TA2), usr(U.COA, BA, "compliance_officer"), usr(U.OWNB, BB, "broker_owner"),
    ],
    organization_members: [
      { id: id("d", 1), brokerage_id: BA, user_id: U.OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("d", 2), brokerage_id: BB, user_id: U.OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [ag(AG.LA1, U.LEADA1, BA, TA1, LA1), ag(AG.LA2, U.LEADA2, BA, TA2, LA2), ag(AG.A1, U.AGA1, BA, TA1, LA1), ag(AG.A2, U.AGA2, BA, TA2, LA2), ag(AG.BRKA1, U.BRKA1, BA, null, LA1)],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], agent_action_ledger: [], brokerage_settings: [],
    lifecycle_events: [], events: [], event_processing_log: [], notifications: [], compliance_audit_log: [], audit_logs: [],
    // FARM PLAY pieces of agent A1 (team TA1, office LA1), one of agent A2 (team TA2, office LA2), and the channels a play spans.
    newsletter_campaigns: [{ id: P.NL, brokerage_id: BA, agent_id: AG.A1, created_by: U.AGA1, campaign_name: "FARM PLAY spring update", subject_line: "Spring on your street", content: BODY, status: "draft", approval_status: "pending_review", send_date: null, is_ai_generated: true, created_at: T0 }],
    // The writers stage a blog post at publish_status 'draft' (the stagers) OR 'pending_review' (the bench, the editor's "submit for review").
    blog_posts: [bp(P.BP_DRAFT, "Five things buyers ask", "draft"), bp(P.BP_REVIEW, "What spring means for sellers", "pending_review"), bp(P.BP_PUB, "Already live", "published")],
    podcast_episodes: [{ id: P.PC, brokerage_id: BA, agent_id: AG.A1, title: "Episode 4", description: "Weekly", audio_url: null, status: "completed", approval_status: "pending_review", publish_channels: null, is_ai_generated: true, script: "Script", created_at: T0 }],
    podcast_distribution_channels: [{ id: id("e", 1), brokerage_id: BA, channel_name: "transistor", is_enabled: true }],
    direct_mail_campaigns: [
      dm(P.DM, AG.A1, "Just listed on Elm"),
      dm(P.DM_1TO1, AG.A1, "Welcome kit", { contact_id: P.CONTACT, target_audience: "welcome_kit" }),
      dm(P.DM_A2, AG.A2, "FARM PLAY Oak Street"),
    ],
    social_posts: [{ id: P.SP, brokerage_id: BA, user_id: U.AGA1, agent_id: AG.A1, created_by: U.AGA1, platform: "facebook", post_type: "just_listed", post_brief: "FARM PLAY", content: "Open house Saturday.", media_urls: [], hashtags: [], status: "draft", approval_status: "pending", scheduled_for: null, listing_id: null, ai_generated: true, team_id: TA1, created_at: T0, updated_at: T0 }],
    email_campaigns: [{ id: P.EM, brokerage_id: BA, agent_id: AG.A1, created_by: U.AGA1, campaign_name: "FARM PLAY email", subject_line: "Spring", preview_text: "", content: BODY, template_id: null, audience_segment_id: null, audience_filter: null, campaign_format: "one_off", status: "draft", approval_status: "pending", send_date: null, created_at: T0, updated_at: T0 }],
    ad_campaigns: [{ id: P.AD, brokerage_id: BA, agent_user_id: U.AGA1, campaign_name: "FARM PLAY ads", status: "draft", targeting_config: {}, created_at: T0 }],
    neighbor_notification_campaigns: [{ id: P.NF, brokerage_id: BA, status: "awaiting_seller_permission", listing_id: null, created_at: T0 }],
    open_house_events: [],
  }, { uuidIds: true })
}
const reset = (mutate?: (m: MemClient) => void): void => { G.__YM.mem = world(); G.__YM.ledger = []; G.__YM.hits = []; G.__YM.as = null; G.__YM.failUpdateOn = null; mutate?.(G.__YM.mem) }
const T = (t: string): Row[] => ((G.__YM.mem as MemClient).tables[t] ?? [])
const rowOf = (t: string, rid: string): Row | undefined => T(t).find((r) => r.id === rid)
const as = (uid: string | null): void => { G.__YM.as = uid }
const withPolicy = (m: MemClient): void => { m.tables.brokerage_settings = [{ id: id("f", 1), brokerage_id: BA, settings: PUBLICATION_POLICY }] }
const errOf = (r: any): string => String(r?.note ?? r?.error ?? r?.reason ?? r?.refused ?? r?.__threw ?? "")
const userTypeOf = (uid: string): string => String(T("users").find((u) => u.id === uid)?.user_type ?? "")
const SEATS: Array<[string, string]> = [["agent (own)", U.AGA1], ["team_lead (own team)", U.LEADA1], ["team_lead (other team)", U.LEADA2], ["broker (own office)", U.BRKA1], ["broker_admin (other office)", U.BRKA2], ["broker_owner", U.OWNA], ["compliance_officer", U.COA], ["agent (another)", U.AGA2]]
/** The kernel's piece kind for the channel, and the row whose decision state the channel shows. */
const PIECES: Array<{ channel: string; kind: string; pid: string; table: string; col: string; pending: string }> = [
  { channel: "newsletter", kind: "newsletter", pid: P.NL, table: "newsletter_campaigns", col: "approval_status", pending: "pending_review" },
  { channel: "blog", kind: "blog", pid: P.BP_REVIEW, table: "blog_posts", col: "approval_status", pending: "pending" },
  { channel: "podcast", kind: "podcast", pid: P.PC, table: "podcast_episodes", col: "approval_status", pending: "pending_review" },
  { channel: "direct_mail", kind: "direct_mail", pid: P.DM, table: "direct_mail_campaigns", col: "approval_status", pending: "pending" },
]

async function main(): Promise<void> {
  console.log(`\nwave159-ym-guard — the Campaign Center is the fifth approval door (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const CCA = await load("app/dashboard/admin/campaign-center/actions.ts")
  const CCK = await load("lib/kernel/campaign-center.ts")
  const AUTH = await load("lib/kernel/approval-authority.ts")
  const MA = await load("app/actions/marketing-ai-approvals.ts")
  const SRC = await load("lib/kernel/approval-sources.ts")
  const AQ = await load("lib/kernel/approval-queue-aggregator.ts")
  const PEND = await load("lib/kernel/approval-pending.ts")
  const SOC = await load("app/actions/social-media-automation.ts")
  const EML = await load("app/actions/email-campaigns.ts")
  const item = async (uid: string | null, channel: string, pid: string): Promise<any> => { as(uid); return fn(CCA, "approveCampaignItemAction") ? quiet(() => CCA.approveCampaignItemAction(channel, pid)) : { ok: false, note: absent("approveCampaignItemAction") } }
  const play = async (uid: string | null, name: string): Promise<any> => { as(uid); return fn(CCA, "approveCampaignPlayAction") ? quiet(() => CCA.approveCampaignPlayAction(name)) : { approved: 0, needsAttention: 0, refused: absent("approveCampaignPlayAction") } }
  const decide = fn(AUTH, "decideContentPieceApproval")
  const one = async (uid: string, kind: string, pid: string): Promise<any> => (decide ? quiet(() => decide({ brokerageId: BA, viewer: { userId: uid, userType: userTypeOf(uid) }, kind, id: pid, decision: "approve", client: G.__YM.mem })) : { ok: false, reason: absent("decideContentPieceApproval") })

  // ═══ YM-0 — the chain runs this guard once, right after yl ═══════════════════════════════════════════════════════════════════
  section("YM-0 · the guard chain runs test:wave159-ym exactly once, right after test:wave159-yl")
  {
    const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return {} } })() as { scripts?: Record<string, string> }
    const order = (chain: string): { ym: number[]; yl: number[] } => {
      const steps = chain.split("&&").map((x) => x.trim())
      const at = (name: string) => steps.flatMap((x, i) => (new RegExp(`^npm run ${name}$`).test(x) ? [i] : []))
      return { ym: at("test:wave159-ym"), yl: at("test:wave159-yl") }
    }
    const rule = (chain: string, script: string | undefined) => { const o = order(chain); return o.ym.length === 1 && o.yl.length === 1 && o.ym[0] === o.yl[0] + 1 && /scripts\/wave159-ym-guard\.ts/.test(script ?? "") }
    const real = rule(pkg.scripts?.guard ?? "", pkg.scripts?.["test:wave159-ym"])
    const S1 = "tsx scripts/wave159-ym-guard.ts"
    const controls = !rule("npm run test:wave159-ym && npm run test:wave159-yl", S1) && !rule("npm run test:wave159-yl && npm run test:wave159-ym && npm run test:wave159-ym", S1)
      && !rule("npm run test:wave159-yl && npm run test:x && npm run test:wave159-ym", S1) && rule("npm run test:a && npm run test:wave159-yl && npm run test:wave159-ym && npm run test:b", S1)
    check("YM-0 (red at base) — package.json's guard chain runs test:wave159-ym exactly once, as the step right after test:wave159-yl, and the script runs this file. POSITIVE CONTROLS: the rule fails a chain with ym before yl, one with ym twice and one with a step between them, and passes ym right after yl",
      real && controls, J({ order: order(pkg.scripts?.guard ?? ""), script: pkg.scripts?.["test:wave159-ym"] ?? null, controls }))
  }

  // ═══ GAIN / LOSE — printed, not judged ═══════════════════════════════════════════════════════════════════════════════════════
  section(`GAIN / LOSE at the Campaign Center (${AT_BASE ? "BASE tree" : "this tree"}) — approve, per seat × channel; "ok" or the refusal's first words`)
  {
    const cols: Array<[string, string]> = [["newsletter", P.NL], ["blog", P.BP_REVIEW], ["podcast", P.PC], ["direct_mail", P.DM], ["social", P.SP], ["email", P.EM], ["ad", P.AD]]
    for (const [label, uid] of SEATS) {
      const cells: string[] = []
      for (const [ch, pid] of cols) { reset(); const r = await item(uid, ch, pid); cells.push(`${ch}=${r?.ok === true ? "ok" : `✗ ${errOf(r).slice(0, 48)}`}`) }
      reset(withPolicy); const pol = await item(uid, "newsletter", P.NL)
      console.log(`  ${label.padEnd(28)} ${cells.join(" | ")} || newsletter under a publication policy=${pol?.ok === true ? "ok" : `✗ ${errOf(pol).slice(0, 48)}`}`)
    }
  }

  // ═══ YM-1 — the fifth door decides by THE ONE function, and its channels' own doors ═══════════════════════════════════════════
  section("YM-1 · the Campaign Center decides a piece by THE ONE function with the session seat, and a social post / an email at their own doors")
  {
    // (a) every seat × every piece: the door's answer IS the one function's answer (admitted, or refused in the same words).
    const rows: Array<Record<string, unknown>> = []
    for (const [label, uid] of SEATS) for (const p of PIECES) {
      reset(); const o: any = await one(uid, p.kind, p.pid)
      reset(); const r: any = await item(uid, p.channel, p.pid)
      const oneSays = o?.ok === true ? (o.via === "compliance_write" ? "pointer" : "ok") : "refused"
      const doorSays = r?.ok === true ? "ok" : /Approvals page|no page records/i.test(errOf(r)) ? "pointer" : "refused"
      const wrote = rowOf(p.table, p.pid)?.[p.col] !== p.pending
      const sameWords = oneSays !== "refused" || errOf(r) === String(o?.reason ?? "")
      rows.push({ seat: label, piece: p.kind, one: oneSays, door: doorSays, wrote, sameWords, why: doorSays === "ok" ? null : errOf(r).slice(0, 90) })
    }
    const agree = rows.every((x) => x.one === x.door && x.sameWords && (x.door === "ok") === x.wrote)
    const controls = rows.some((x) => x.door === "ok") && rows.some((x) => x.door === "refused") && rows.some((x) => x.door === "pointer")
    // (b) under the brokerage's publication policy the agent's own newsletter is refused with the policy's words; the owner approves.
    reset(withPolicy); const agPol = await item(U.AGA1, "newsletter", P.NL); reset(withPolicy); const ownPol = await item(U.OWNA, "newsletter", P.NL)
    const policy = agPol?.ok === false && /brokerage approves publication/i.test(errOf(agPol)) && ownPol?.ok === true
    check("YM-1a (red at base) — for every seat and every piece (newsletter, blog post, podcast episode, mailer) the Campaign Center gives THE ONE function's answer: admitted and written, refused in its words and nothing written, or — a compliance officer — pointed to the recorded write; under a recorded publication policy the agent's own newsletter is refused with the policy's words. POSITIVE CONTROLS: some seats are admitted (the piece's agent, the team lead over them, the owner), some refused (another team's lead, the other office's broker admin, another agent), and the owner approves under the policy",
      agree && controls && policy, J({ disagree: rows.filter((x) => !(x.one === x.door && x.sameWords && (x.door === "ok") === x.wrote)), policy: { agent: errOf(agPol), owner: ownPol?.ok ?? errOf(ownPol) } }))

    // (c) the ONE canonical transition: a newsletter is scheduled, a blog post at either spelling advanced, a podcast's channels
    // defaulted, an audience mailer marked for print and a 1:1 mailer LEFT in the drain ('planning') — and the release is on the ledger.
    reset(); const nl = await item(U.OWNA, "newsletter", P.NL); const nlRow = rowOf("newsletter_campaigns", P.NL)
    const ledgered = G.__YM.ledger.some((l: Row) => l.action === "marketing.piece.approve" && l.subject?.id === P.NL)
    reset(); const bd = await item(U.OWNA, "blog", P.BP_DRAFT); const bdRow = rowOf("blog_posts", P.BP_DRAFT)
    reset(); const br = await item(U.OWNA, "blog", P.BP_REVIEW); const brRow = rowOf("blog_posts", P.BP_REVIEW)
    reset(); const pc = await item(U.OWNA, "podcast", P.PC); const pcRow = rowOf("podcast_episodes", P.PC)
    reset(); const d1 = await item(U.OWNA, "direct_mail", P.DM_1TO1); const d1Row = rowOf("direct_mail_campaigns", P.DM_1TO1)
    reset(); const da = await item(U.OWNA, "direct_mail", P.DM); const daRow = rowOf("direct_mail_campaigns", P.DM)
    const transition = nl?.ok === true && nlRow?.approval_status === "approved" && nlRow?.status === "scheduled" && ledgered
      && bd?.ok === true && bdRow?.publish_status === "approved" && br?.ok === true && brRow?.publish_status === "approved"
      && pc?.ok === true && pcRow?.approval_status === "approved" && Array.isArray(pcRow?.publish_channels) && pcRow.publish_channels.includes("transistor")
      && d1?.ok === true && d1Row?.approval_status === "approved" && d1Row?.status === "planning" && da?.ok === true && daRow?.status === "approved"
    check("YM-1b (red at base) — an approved piece leaves the Campaign Center through the ONE canonical transition: the newsletter is scheduled, a blog post at 'draft' and one at 'pending_review' both advance to publish_status 'approved', the podcast episode's channels default to the enabled ones, the 1:1 mailer stays at 'planning' (the drain mails it) while the audience mailer is marked approved for print, and the release is on the action ledger. POSITIVE CONTROL: every one of them is approved",
      transition, J({ nl: [nl?.ok ?? errOf(nl), nlRow?.status], ledgered, blogDraft: [bd?.ok ?? errOf(bd), bdRow?.publish_status], blogReview: [br?.ok ?? errOf(br), brRow?.publish_status], podcast: [pc?.ok ?? errOf(pc), pcRow?.publish_channels], oneToOne: [d1?.ok ?? errOf(d1), d1Row?.status], audience: [da?.ok ?? errOf(da), daRow?.status] }))

    // (d) a social post and an email campaign: the Campaign Center's answer is the channel's OWN door's answer, for every seat.
    const own: Array<Record<string, unknown>> = []
    for (const [label, uid] of SEATS) {
      reset(); as(uid); const sDirect: any = fn(SOC, "approveSocialPost") ? await quiet(() => SOC.approveSocialPost(P.SP)) : { success: false, error: absent("approveSocialPost") }
      reset(); const sDoor = await item(uid, "social", P.SP)
      reset(); as(uid); const eDirect: any = fn(EML, "updateEmailCampaign") ? await quiet(() => EML.updateEmailCampaign(P.EM, "", { approvalStatus: "approved" })) : { success: false, error: absent("updateEmailCampaign") }
      reset(); const eDoor = await item(uid, "email", P.EM)
      const co = userTypeOf(uid) === "compliance_officer"
      own.push({ seat: label, social: [sDirect?.success === true, sDoor?.ok === true, errOf(sDirect) === errOf(sDoor) || sDirect?.success === true], email: co ? ["pointer", /Studio/.test(errOf(eDoor)) && eDoor?.ok === false] : [eDirect?.success === true, eDoor?.ok === true, errOf(eDirect) === errOf(eDoor) || eDirect?.success === true] })
    }
    const ownAgree = own.every((x) => { const s = x.social as unknown[], e = x.email as unknown[]; return s[0] === s[1] && s[2] === true && (e[0] === "pointer" ? e[1] === true : e[0] === e[1] && e[2] === true) })
    const ownControls = own.some((x) => (x.social as unknown[])[1] === true) && own.some((x) => (x.social as unknown[])[1] === false) && own.some((x) => (x.email as unknown[])[0] === true)
    reset(); const sAgent = await item(U.AGA1, "social", P.SP); const spRow = rowOf("social_posts", P.SP)
    const stranded = sAgent?.ok !== true || spRow?.status === "scheduled"
    check("YM-1c (red at base) — a social post and an email campaign are decided at the Campaign Center by their OWN doors (approveSocialPost: C5; updateEmailCampaign: the publication approver within reach): for every seat the answer is the door's own, admitted or refused in its words, and a compliance officer is pointed to the Studio's recorded email decision; an approved social post leaves scheduled, not stranded at 'draft'. POSITIVE CONTROLS: some seats are admitted and some refused at the social door, and some seat is admitted at the email door",
      ownAgree && ownControls && stranded, J({ own, socialAfter: spRow?.status }))
  }

  // ═══ YM-2 — the one direct write reads its error and counts its rows ═══════════════════════════════════════════════════════════
  section("YM-2 · a paid-ad campaign (today's gate kept): the write reads the error, counts the rows, and says which")
  {
    reset(); const first = await item(U.OWNA, "ad", P.AD); const firstOk = first?.ok === true && rowOf("ad_campaigns", P.AD)?.status === "approved"
    const again = await item(U.OWNA, "ad", P.AD)
    const zeroRows = again?.ok === false && /already decided|not found/i.test(errOf(again))
    reset(); G.__YM.failUpdateOn = "ad_campaigns"; const denied = await item(U.OWNA, "ad", P.AD); G.__YM.failUpdateOn = null
    const reason = denied?.ok === false && /permission denied/.test(errOf(denied)) && rowOf("ad_campaigns", P.AD)?.status === "draft"
    reset(); const agentAd = await item(U.AGA1, "ad", P.AD); const keptGate = agentAd?.ok === false && /whole brokerage/.test(errOf(agentAd)) && rowOf("ad_campaigns", P.AD)?.status === "draft"
    const updBody = (src: string) => { const at = src.search(/(?:^|\n)async function upd\(/); return at < 0 ? "" : src.slice(at, at + 900) }
    const reads = (src: string) => { const b = updBody(src); return /const\s*\{\s*data\s*,\s*error\s*\}\s*=\s*await[\s\S]{0,160}\.update\(/.test(b) && /if\s*\(\s*error\s*\)/.test(b) && /\.length\s*===\s*0/.test(b) }
    const kernel = tokens("lib/kernel/campaign-center.ts")
    const control = !reads(kernel.replace(/const\s*\{\s*data\s*,\s*error\s*\}/, "const { data }"))
    check("YM-2 (red at base) — the paid-ad write (`upd`) reads its error and counts its rows: approving the draft ad works; approving it AGAIN says 'already decided, or not found' (zero rows, never success); a refused write returns the database's reason and writes nothing; and today's gate is kept and named for a seat whose reach is not the whole brokerage. POSITIVE CONTROLS: the owner's first approval succeeds, and the finder fails a copy of `upd` that reads only `data`",
      firstOk && zeroRows && reason && keptGate && reads(kernel) && control, J({ first: first?.ok ?? errOf(first), again: errOf(again), denied: errOf(denied), agent: errOf(agentAd), reads: reads(kernel) }))
  }

  // ═══ YM-3 — the play path: the same per-item decision, every refusal with its reason ═════════════════════════════════════════
  section("YM-3 · approving a whole play runs the same per-item decision and returns each refusal with its reason")
  {
    reset(); const lead: any = await play(U.LEADA1, "Farm Play")
    const refusals: any[] = Array.isArray(lead?.refusals) ? lead.refusals : []
    const reasonOf = (pid: string) => String(refusals.find((x) => x.id === pid)?.reason ?? "")
    const after = { nl: rowOf("newsletter_campaigns", P.NL)?.approval_status, a2: rowOf("direct_mail_campaigns", P.DM_A2)?.approval_status }
    reset(); const perItem = await item(U.LEADA1, "direct_mail", P.DM_A2)
    const leadOk = lead?.refused === undefined && lead?.approved >= 1 && after.nl === "approved"
      && refusals.length === lead?.needsAttention && refusals.every((x) => typeof x.reason === "string" && x.reason.length > 0)
      && reasonOf(P.DM_A2) === errOf(perItem) && reasonOf(P.DM_A2).length > 0 && /seller/i.test(reasonOf(P.NF)) && /whole brokerage/.test(reasonOf(P.AD))
      && after.a2 === "pending"
    reset(); const owner: any = await play(U.OWNA, "Farm Play")
    const ownerRefusals: any[] = Array.isArray(owner?.refusals) ? owner.refusals : []
    const ownerOk = owner?.refused === undefined && rowOf("direct_mail_campaigns", P.DM_A2)?.approval_status === "approved" && rowOf("ad_campaigns", P.AD)?.status === "approved" && ownerRefusals.some((x) => x.id === P.NF)
    const btn = tokens("app/dashboard/admin/campaign-center/approve-buttons.tsx"), btnLits = code("app/dashboard/admin/campaign-center/approve-buttons.tsx")
    const shows = (s: string) => /result\.refusals/.test(s) && /\{r\.reason\}/.test(s)
    const btnControl = !shows(btn.replace(/\{r\.reason\}/g, "{r.channel}"))
    const mn2Kept = /result\?\.refused\s*&&/.test(btnLits) && /\{result\.refused\}/.test(btnLits)
    check("YM-3 (red at base) — the team lead over agent A1 approves the Farm Play: A1's newsletter is approved, and every item not approved comes back with its reason — agent A2's mailer with the SAME words its own button gives (outside reach; left pending), the neighbor farm with the seller's permission, the ad campaign with today's tenant-wide gate — and the count of items needing a step is the number of reasons; the play button lists them, and still shows a whole-call refusal (MN2b). POSITIVE CONTROLS: the owner's play approves A2's mailer and the ad, and still returns the neighbor farm's reason; the finder fails a button that shows no reason",
      leadOk && ownerOk && shows(btn) && btnControl && mn2Kept, J({ flags: { leadOk, ownerOk, shows: shows(btn), btnControl, mn2Kept }, after, lead: { approved: lead?.approved, needsAttention: lead?.needsAttention, refused: lead?.refused, refusals }, perItem: errOf(perItem), owner: { approved: owner?.approved, refusals: ownerRefusals.map((x) => x.id) } }))
  }

  // ═══ YM-4 — one pending spelling per piece ═══════════════════════════════════════════════════════════════════════════════════
  section("YM-4 · one pending spelling per piece: ONE place names it, every reader derives it, every writer's spelling is admitted")
  {
    // (a) the one place: every piece's values come from the module's named constants — never a restated literal.
    const pend = code("lib/kernel/approval-pending.ts")
    const mapText = (src: string) => { const at = src.indexOf("export const PIECE_PENDING"); return at < 0 ? "" : src.slice(at, src.indexOf("\n}", at) + 2) }
    const derived = (src: string) => { const m = mapText(src); return m.length > 0 && ["newsletter", "blog", "podcast", "direct_mail", "social", "email"].every((k) => new RegExp(`\\b${k}:\\s*\\{`).test(m)) && !/values:\s*\[?\s*"/.test(m) && !/value:\s*"/.test(m) }
    const mapControl = !derived(pend.replace("values: BLOG_PENDING_PUBLISH_STATUSES", 'values: ["draft"]'))
    const PP = PEND?.PIECE_PENDING as Record<string, { table: string; column: string; values: readonly string[] }> | undefined
    check("YM-4a (red at base) — ONE place names each piece's pending spelling (lib/kernel/approval-pending.ts PIECE_PENDING — newsletter, blog post, podcast episode, mailer, social post, email campaign), every value taken from the module's named constants, never restated. POSITIVE CONTROL: the finder fails a copy whose blog entry spells its own literal",
      derived(pend) && mapControl && !!PP && PP.blog?.values.includes("draft") && PP.blog?.values.includes("pending_review"), J({ derived: derived(pend), blog: PP?.blog ?? null }))

    // (b) no reader of a piece's pending state spells it: a literal pending value filtered on the piece's pending column is a copy.
    const PRE = ["pending", "pending_review", "draft"]
    const TABLES: Array<[string, string]> = PP ? Object.values(PP).map((p) => [p.table, p.column]) : [["newsletter_campaigns", "approval_status"], ["blog_posts", "publish_status"], ["podcast_episodes", "approval_status"], ["direct_mail_campaigns", "approval_status"], ["social_posts", "approval_status"], ["email_campaigns", "approval_status"]]
    const READERS = ["lib/kernel/campaign-center.ts", "app/actions/marketing-ai-approvals.ts", "lib/kernel/approval-sources.ts", "lib/kernel/approval-queue-aggregator.ts", "lib/managers/cross-referral.ts"]
    const copies = (file: string, src: string): string[] => {
      const out: string[] = []
      for (const [table, col] of TABLES) {
        for (const m of src.matchAll(new RegExp(`"${table}"`, "g"))) {
          const rest = src.slice(m.index! + table.length + 2)
          const stop = rest.search(/\.from\(|\btable:\s*"/)
          const w = stop < 0 ? rest.slice(0, 2400) : rest.slice(0, stop)
          for (const f of w.matchAll(new RegExp(`\\.(?:eq|in|neq)\\(\\s*"${col}"\\s*,\\s*\\[?\\s*"(\\w+)"`, "g"))) if (PRE.includes(f[1])) out.push(`${file}: ${table}.${col} = '${f[1]}'`)
        }
      }
      return out
    }
    const found = READERS.flatMap((f) => copies(f, code(f)))
    const specimen = code("lib/kernel/campaign-center.ts").replace(/"direct_mail_campaigns"\)/, `"direct_mail_campaigns").eq("approval_status", "pending_review")`)
    const readerControl = copies("specimen", specimen).length > 0
    check("YM-4b (red at base) — no approval desk spells a piece's pending state itself: the Campaign Center, the admin console, the Command Center sources, the Approvals page and the SLA mirror filter each piece's pending column only through the one place (no literal 'pending' / 'pending_review' / 'draft'). POSITIVE CONTROL: the finder flags a copy of the Campaign Center that filters a mailer at a literal 'pending_review'",
      found.length === 0 && readerControl && READERS.every((f) => raw(f).length > 0), J({ found }))

    // (c) every desk lists a blog post at EITHER spelling its writers write, and none lists a published one; the console lists the
    // mailer at the spelling its writers write; approving a 'pending_review' post advances it (it was stranded).
    const ids = (v: unknown): string => J(v)
    reset(); const ccData: any = fn(CCK, "loadCampaignCenter") ? await quiet(() => CCK.loadCampaignCenter(BA)) : null
    reset(); as(U.OWNA); const con: any = fn(MA, "listPendingMarketingAssetsAction") ? await quiet(() => MA.listPendingMarketingAssetsAction()) : null
    reset(); const cmd: any = fn(SRC, "loadContentApprovalActions") ? await quiet(() => SRC.loadContentApprovalActions(G.__YM.mem, { scope: { kind: "tenant", brokerageId: BA }, limit: 50, now: new Date("2026-12-21T10:00:00.000Z") })) : null
    reset(); const page: any = fn(AQ, "aggregatePendingApprovals") ? await quiet(() => AQ.aggregatePendingApprovals(BA, null)) : null
    const both = (v: unknown) => ids(v).includes(P.BP_DRAFT) && ids(v).includes(P.BP_REVIEW) && !ids(v).includes(P.BP_PUB)
    reset(); const tr: any = fn(AQ, "applyMarketingAssetApproval") ? await quiet(() => AQ.applyMarketingAssetApproval("blog", P.BP_REVIEW, { userId: U.OWNA })) : null
    const advanced = tr?.ok === true && rowOf("blog_posts", P.BP_REVIEW)?.publish_status === "approved"
    const consoleMailer = ids(con).includes(P.DM)
    check("YM-4c (red at base) — every desk lists a blog post at EITHER spelling its writers write ('draft' and 'pending_review') and none lists a published one: the Campaign Center, the admin console, the Command Center sources and the Approvals page; the console lists the mailer at 'pending' (it read 'pending_review', which no mailer writer writes); and the ONE transition advances a 'pending_review' post to 'approved' (the cadence cron ships only 'approved'). POSITIVE CONTROL: the published post is listed by none",
      both(ccData) && both(con) && both(cmd) && both(page) && consoleMailer && advanced,
      J({ cc: both(ccData), console: both(con), commandCenter: both(cmd), approvalsPage: both(page), consoleMailer, advanced: [tr?.ok ?? errOf(tr), rowOf("blog_posts", P.BP_REVIEW)?.publish_status] }))

    // (d) the census of the blog column's writers (code; the live database has no trigger and no function that writes it): every
    // value a writer writes before a person decides is in the one place's set, and the set holds nothing no writer writes.
    const DECIDED = new Set(["approved", "scheduled", "published", "archived", "rejected"])
    const walk = (dir: string, out: string[] = []): string[] => {
      const abs = join(ROOT, dir)
      if (!existsSync(abs)) return out
      for (const e of readdirSync(abs, { withFileTypes: true })) {
        const rel = `${dir}/${e.name}`
        if (e.isDirectory()) { if (!/^(node_modules|\.next)$/.test(e.name)) walk(rel, out) } else if (/\.(ts|tsx)$/.test(e.name)) out.push(rel)
      }
      return out
    }
    // A `publish_status:` literal is a blog_posts write when the NEAREST table named around it (`.from("…")` or `table: "…"`,
    // either direction, the statement's own) is blog_posts — social_publish_log has a publish_status column too. The creators
    // (createBlogPostDraft, saveBlogPost) take it as `publishStatus:`.
    const census = (files: Array<[string, string]>): Map<string, string[]> => {
      const seen = new Map<string, string[]>()
      const add = (v: string, where: string) => { if (!seen.has(v)) seen.set(v, []); seen.get(v)!.push(where) }
      for (const [f, src] of files) {
        const marks = [...src.matchAll(/(?:\.from\(\s*|\btable:\s*)"(\w+)"/g)].map((m) => ({ at: m.index!, table: m[1] }))
        const nearest = (at: number) => marks.reduce<{ at: number; table: string } | null>((best, m) => (Math.abs(m.at - at) <= 1500 && (!best || Math.abs(m.at - at) < Math.abs(best.at - at)) ? m : best), null)
        for (const x of src.matchAll(/\bpublish_status:\s*(?:"(\w+)"|[\w.$]+\s*\?\s*"(\w+)"\s*:\s*"(\w+)"|[\w.$]+\s*\?\?\s*"(\w+)")/g)) {
          if (nearest(x.index!)?.table !== "blog_posts") continue
          for (const v of [x[1], x[2], x[3], x[4]]) if (v) add(v, f)
        }
        if (/\b(?:createBlogPostDraft|saveBlogPost)\(/.test(src)) for (const x of src.matchAll(/\bpublishStatus:\s*"(\w+)"/g)) add(x[1], f)
      }
      return seen
    }
    const files: Array<[string, string]> = [...walk("app"), ...walk("lib")].filter((f) => f !== "lib/kernel/approval-pending.ts" && /publish_status:|publishStatus:/.test(raw(f))).map((f) => [f, code(f)])
    const seen = census(files)
    const preDecision = [...seen.keys()].filter((v) => !DECIDED.has(v)).sort()
    const set = [...(PP?.blog?.values ?? [])].sort()
    const sameSet = J(preDecision) === J(set)
    const sawTernary = (seen.get("pending_review") ?? []).includes("lib/kernel/marketing-bench.ts") && (seen.get("draft") ?? []).length > 0
    const censusControl = J([...census([["specimen.ts", `svc.from("blog_posts").insert({ publish_status: auto ? "approved" : "held_for_review" }); svc.from("social_publish_log").insert({ publish_status: "queued" })`]]).keys()].sort()) === J(["approved", "held_for_review"])
    check("YM-4d (red at base) — the census of blog_posts.publish_status's writers (app/ and lib/, comments stripped; no trigger or function writes it live) finds exactly the one place's pending set among the values written before a person decides — 'draft' (the stagers, the editor's new post) and 'pending_review' (the bench) — so every reader admits exactly what the writers write. POSITIVE CONTROLS: the census reads the bench's ternary, it reports a specimen writer's new spelling, and it does not count the social publish log's column",
      sameSet && sawTernary && censusControl, J({ preDecision, set, writers: Object.fromEntries([...seen.entries()].map(([k, v]) => [k, [...new Set(v)].slice(0, 6)])) }))
  }

  // ═══ YM-5 — the piece-kind lists derive from the kernel's ONE list ═══════════════════════════════════════════════════════════
  section("YM-5 · the piece-kind lists derive from the kernel's ONE list (CONTENT_PIECE_KINDS) where that is a clean derive")
  {
    const kinds: readonly string[] | undefined = AUTH?.CONTENT_PIECE_KINDS
    const queues: ReadonlySet<string> | undefined = SRC?.CONTENT_PIECE_QUEUES
    const isPiece = fn(AUTH, "isContentPieceKind")
    const sameMembers = !!kinds && !!queues && queues.size === kinds.length && kinds.every((k) => queues.has(k))
    const srcTok = tokens("lib/kernel/approval-sources.ts")
    const derivedQueues = (s: string) => /CONTENT_PIECE_QUEUES\s*:[^=]*=\s*new Set<ContentQueue>\(\s*CONTENT_PIECE_KINDS\s*\)/.test(s)
    const queueControl = !derivedQueues(srcTok.replace(/new Set<ContentQueue>\(\s*CONTENT_PIECE_KINDS\s*\)/, 'new Set<ContentQueue>(["newsletter"])'))
    const conTok = tokens("app/actions/marketing-ai-approvals.ts"), ccTok = tokens("lib/kernel/campaign-center.ts")
    const noConsoleCopy = !/\bCONSOLE_PIECE_KIND\b/.test(conTok) && /isContentPieceKind\(kind\)/.test(conTok)
    const ccCode = code("lib/kernel/campaign-center.ts")
    const noCcCopy = /isContentPieceKind\(channel\)/.test(ccTok) && !/newsletter:\s*"newsletter"/.test(ccCode)
    const adIsNotCreative = !!isPiece && isPiece("ad") === false && isPiece("ad_creative") === true && isPiece("direct_mail") === true && isPiece("video") === false
    check("YM-5 (red at base) — the kernel exports ONE list of the pieces its decision rules on (CONTENT_PIECE_KINDS) and the doors derive theirs from it: the Command Center's CONTENT_PIECE_QUEUES is built from it (same members), and the admin console and the Campaign Center ask isContentPieceKind instead of keeping a map of their own (the console's CONSOLE_PIECE_KIND is gone); a Campaign Center 'ad' (an ad campaign) is not the ad_creative piece. POSITIVE CONTROLS: the derive finder fails a copy built from a literal list, and the kernel admits 'ad_creative' and 'direct_mail' but not 'ad' or 'video'",
      sameMembers && derivedQueues(srcTok) && queueControl && noConsoleCopy && noCcCopy && adIsNotCreative, J({ kinds, queues: queues ? [...queues] : null, derivedQueues: derivedQueues(srcTok), noConsoleCopy, noCcCopy, adIsNotCreative }))
  }

  console.log(`\n${failed === 0 ? "PASS" : "FAIL"} — wave159-ym-guard: ${passed} passed, ${failed} failed${AT_BASE ? ` (modules from ${ROOT})` : ""}`)
  console.log("BLIND SPOTS: no browser and no live database (no row security, CHECK or FK); the Campaign Center page itself is still gated isAdminOrBroker and is not rendered here; the blog census counts a `publish_status:` literal whose nearest named table is blog_posts, and the creators' `publishStatus:` — an assignment (`updateData.publish_status = …`) and the editor's step table (\"Submit for Review\" → 'pending_review') is not parsed, the bench's is; the remaining duplicate kind lists (the Approvals page's four: APPROVALS_PAGE_PIECE_KINDS, APPROVALS_PAGE_KIND, the client's APPROVALS_PAGE_QUEUES; MARKETING_ASSET_QUEUES) are listed in report 159YM, not derived.")
  if (failed) { console.log("  failed:\n    " + fails.join("\n    ")); process.exit(1) }
}
main().catch((e) => { console.error(e); process.exit(1) })
