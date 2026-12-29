#!/usr/bin/env tsx
/**
 * scripts/wave159-yl-guard.ts — WAVE 159 · ROUND QZ PASS 11 · LANE YL: the last approval doors join the one decision.
 *
 *   YL-0  the chain runs this guard exactly once, after test:wave159-yf;
 *   YL-1  the admin marketing-approvals console is the fourth door: a newsletter, blog post, podcast episode or mailer is decided
 *         there by THE ONE function (decideContentPieceApproval) — it refuses a seat outside reach and admits the piece's agent —
 *         and its piece path keeps no role list of its own;
 *   YL-2  the Command Center rail agrees with its door: each piece card draws Approve / Reject exactly when the door admits the
 *         viewer (the agent, the team lead and the broker_admin over the piece — and not an outside seat, roster or not), and the
 *         sentence that says who decides what waits on someone else is written from the code's role sets, never typed;
 *   YL-3  a hard fair-housing finding is never self-approved — refused for its own writer even as the sole seat of a solo
 *         workspace — and the writer is never stuck: the screen gives the reason, what needs changing and an edit box, and the
 *         change gets another compliance pass after which the writer approves it themselves (the user, 2026-12-27); an
 *         unflagged script and a warning-only script still pass;
 *   YL-4  a mailer is advertising: its approval takes the `publication` policy check — the same check, at every door;
 *   YL-5  the vendor certificate upload (app/actions/vendor-documents.ts uploadMyVendorCoiAction) leaves its ledger-shaped row
 *         by the coverage ledger's own rule, with no frozen gap added for it.
 *
 * Each check is one ruling with its own POSITIVE CONTROL (a seat the refusal must not catch, or a specimen the finder must see), so
 * every check is red on the start commit (f20569253) and green after.
 *
 * DRIVES THE REAL DOORS over the in-memory database (scripts/in-memory-supabase.ts), loaded from W159YL_ROOT (default: this tree).
 * SEAMS (installed before any product module loads; never a product edit): server-only, next/cache, next/headers, next/link,
 * next/navigation, next/dynamic; the supabase clients (the in-memory database, a session seat); lib/kernel/action-ledger.ts
 * (RECORDED and passed through); lib/kernel/compliance-ledger.ts (counted); the model and provider modules (counted stand-ins,
 * never reached); and, for the rendered Command Center rail only, the server actions its client components import (inert — the
 * guard drives the real door modules itself). SIMULATED: no live database, no row security, no CHECK or FK, no browser.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave159-yl-guard.ts
 * Red at base:  W159YL_ROOT=<export of f20569253> NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave159-yl-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL, fileURLToPath } from "node:url"
import { join, relative } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT: string = process.env.W159YL_ROOT || process.cwd()
const AT_BASE: boolean = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: string): void {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 80)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${detail.slice(0, 1600)}`}`) }
}
const J = (v: unknown): string => { try { return JSON.stringify(v) } catch { return String(v) } }
const section = (s: string): void => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** Stripped source (CLAUDE.md §2: a tombstone is not a call site), literals kept. */
const code = (f: string): string => stripComments(raw(f))
/** Comments AND string contents blanked — for scans that look for code tokens only. */
const tokens = (f: string): string => blankStrings(stripComments(raw(f)))
/** A top-level function's text: from its declaration to the next top-level declaration (a multi-line parameter type closes with
 *  a column-0 brace, so "the first \n}" is not the body's end). */
const fnText = (src: string, name: string): string => {
  const at = src.search(new RegExp(`(?:^|\\n)(?:export )?(?:async )?function ${name}\\(`))
  if (at < 0) return ""
  const rest = src.slice(at + 1)
  const end = rest.search(/\n(?:export |async function |function |const |let |type |interface |class )/)
  return end < 0 ? rest : rest.slice(0, end)
}

// ── seams ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__YL = { mem: null as MemClient | null, as: null as string | null, ledger: [] as Row[], hits: [] as string[], React: null as any }
const S = "globalThis.__YL"
const WITH_AUTH = `function withAuth(){ const db = ${S}.mem; return new Proxy(db, { get: (t, k) => k === "auth" ? { getUser: async () => ({ data: { user: ${S}.as ? { id: ${S}.as, email: null, user_metadata: {}, app_metadata: {} } : null }, error: null }), getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe(){} } } }) } : t[k] }) }`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export const unstable_cache = (fn) => fn",
  "next/headers": "export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){}, delete(){}, toString(){ return '' } } } export async function headers(){ return new Map([['host','app.example.test'],['x-forwarded-proto','https']]) } export async function draftMode(){ return { isEnabled: false } }",
  "@supabase/supabase-js": `${WITH_AUTH} export function createClient(){ return withAuth() }`,
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/admin/command-center'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
  "next/dynamic": "export default function dynamic(){ return function Dynamic(){ return null } }",
}
/** Replaced WHOLE by resolved file (relative to ROOT). */
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/server.ts": `${WITH_AUTH} export async function createClient(){ return withAuth() } export { createClient as createServerClient }`,
  "lib/supabase/client.ts": `${WITH_AUTH} export function createClient(){ return withAuth() } export { createClient as createBrowserClient }`,
}
/** Replaced by RESOLVED FILE (relative to ROOT): the real module re-exported, only these names replaced. */
const OVERRIDE: Record<string, string> = {
  "lib/kernel/action-ledger.ts": `export async function ledgerSessionAction(ctx, run){ ${S}.ledger.push({ via: "ledgerSessionAction", action: ctx && ctx.action, detail: ctx && ctx.detail, subject: ctx && ctx.subject }); return await run() } export async function withActionLedger(ctx, run){ ${S}.ledger.push({ via: "withActionLedger", action: ctx && ctx.action, detail: ctx && ctx.detail }); return await run() }`,
  "lib/kernel/compliance-ledger.ts": `export async function recordEgressComplianceDecision(){ ${S}.hits.push("recordEgressComplianceDecision"); return { recorded: true } }`,
}
/** Counted stand-ins whose export list is read from the real file (so every importer links); never reached by these cases. */
const AUTO_STUBS: string[] = [
  "lib/ai/index.ts", "lib/ai/generate.ts", "lib/ai/models.ts", "lib/providers/dispatch.ts", "lib/agents/marketing-agent-actions.ts",
  "lib/agents/asset-manager-actions.ts", "lib/ads/ad-manager.ts", "lib/external/apify-client.ts", "app/actions/ai-content-generation.tsx",
]
function exportNames(file: string): string[] {
  const src = stripComments(readFileSync(file, "utf8"))
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1])
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of m[1].split(",")) { const n = part.trim().split(/\s+as\s+/).pop()?.trim(); if (n && !/^type\s/.test(part.trim())) names.add(n) }
  return [...names]
}
const stubOf = (rel: string): string => exportNames(join(ROOT, rel)).map((n) => `export const ${n} = (...a) => { ${S}.hits.push(${JSON.stringify(`${rel}#${n}`)}); return undefined }`).join("\n") + "\nexport default {}"
/** The rendered rail's server actions, inert (scripts/wave159-uh-guard.ts actionStub's shape): every export an async refusal. */
const actionStubOf = (rel: string): string => exportNames(join(ROOT, rel)).map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") + "\nexport default {}"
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
    // An alias is handed on as its file URL (scripts/wave159-uh-guard.ts's way), so the TypeScript loader still claims a .tsx file.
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
    // The rendered rail's client components: the server actions they import are inert (the guard drives the doors itself).
    const parent = relOf(String(ctx?.parentURL ?? "")) ?? ""
    if (rel && /^app\/actions\/.+\.tsx?$/.test(rel) && /^(app\/dashboard|app\/components|components)\//.test(parent)) return { url: dataUrl(actionStubOf(rel)), shortCircuit: true }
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
const visible = (html: string): string => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()

// ── the world: tenant A (2 offices × 2 teams), tenant B, and a one-person solo workspace (fixed uuid-shaped ids) ───────────────
const id = (p: string, n: number): string => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2), BS = id("1", 3)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3)
const TA1 = id("3", 1), TA2 = id("3", 2)
const U = {
  OWNA: id("a", 1), BRKA1: id("a", 3), BRKA2: id("a", 4), LEADA1: id("a", 5), LEADA2: id("a", 6), AGA1: id("a", 7), AGA2: id("a", 8),
  BADM1: id("a", 9), COA: id("a", 10), BRK2: id("a", 11), OWNB: id("b", 1), SOLO: id("5", 1),
}
const AG = { LA1: id("c", 1), LA2: id("c", 2), A1: id("c", 3), A2: id("c", 4), BRKA1: id("c", 6), SOLO: id("c", 9) }
const P = {
  NL: id("7", 11), BP: id("7", 14), PC: id("7", 15), DM: id("7", 16),
  VS_AG: id("8", 1), VS_AG_FH: id("8", 2), VS_SOLO: id("8", 4), VS_SOLO_FH: id("8", 5), VS_AG_WARN: id("8", 6),
}
const T0 = "2026-12-20T10:00:00.000Z"
const FAIR_HOUSING_SPECIMEN = "This home is perfect for Christian families only. No children allowed — adults only, please."
const CLEAN_SCRIPT = "Welcome to this bright three-bedroom home with a renovated kitchen and a large yard."
/** Advisory fair-housing wording (medium / low — lib/video/script-compliance.ts: "safe area", "quiet neighborhood", "walk to church"). */
const WARNING_SCRIPT = "A quiet neighborhood in a safe area, a short walk to church and the park, with a renovated kitchen."
const BODY = "<p>Prices in your neighborhood rose three percent this spring, and two new parks opened.</p>"
const PUBLICATION_POLICY = { publication_approval: { require_brokerage_approval: { publication: { basis: "brokerage_policy", source: "office manual 4.2" } } } }

function world(): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, deleted_at: null, first_name: t, last_name: "Seat", email: `${t}.${uid.slice(-2)}@example.test` })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const vs = (vid: string, b: string, agent_id: string, created_by: string, text: string): Row => ({ id: vid, brokerage_id: b, agent_id, created_by, approval_status: "pending_review", script_content: text, title: "Listing tour", script_type: "listing_tour", created_at: T0 })
  return memSupabase({
    brokerages: [
      { id: BA, plan_tier: "multi_location", name: "Alpha Realty", ai_isa_system_user_id: null },
      { id: BB, plan_tier: "multi_location", name: "Beta Homes", ai_isa_system_user_id: null },
      { id: BS, plan_tier: "solo_agent", name: "Solo Homes", ai_isa_system_user_id: null },
    ],
    locations: [
      { id: LA1, brokerage_id: BA, status: "active", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, status: "active", managing_broker_user_id: null },
      { id: LB1, brokerage_id: BB, status: "active", managing_broker_user_id: null },
    ],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U.LEADA1, deleted_at: null, is_active: true },
      { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U.LEADA2, deleted_at: null, is_active: true },
    ],
    users: [
      usr(U.OWNA, BA, "broker_owner"), usr(U.BRKA1, BA, "broker", LA1), usr(U.BRKA2, BA, "broker_admin", LA2), usr(U.BADM1, BA, "broker_admin", LA1),
      usr(U.BRK2, BA, "broker", LA2), usr(U.LEADA1, BA, "team_lead", LA1, TA1), usr(U.LEADA2, BA, "team_lead", LA2, TA2),
      usr(U.AGA1, BA, "agent", LA1, TA1), usr(U.AGA2, BA, "agent", LA2, TA2), usr(U.COA, BA, "compliance_officer"), usr(U.OWNB, BB, "broker_owner"),
      usr(U.SOLO, BS, "broker_owner"),
    ],
    organization_members: [
      { id: id("d", 1), brokerage_id: BA, user_id: U.OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("d", 2), brokerage_id: BB, user_id: U.OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [
      ag(AG.LA1, U.LEADA1, BA, TA1, LA1), ag(AG.LA2, U.LEADA2, BA, TA2, LA2), ag(AG.A1, U.AGA1, BA, TA1, LA1), ag(AG.A2, U.AGA2, BA, TA2, LA2),
      ag(AG.BRKA1, U.BRKA1, BA, null, LA1), ag(AG.SOLO, U.SOLO, BS, null, null),
    ],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], agent_action_ledger: [], brokerage_settings: [],
    lifecycle_events: [], events: [], event_processing_log: [], notifications: [],
    newsletter_campaigns: [{ id: P.NL, brokerage_id: BA, agent_id: AG.A1, created_by: U.AGA1, campaign_name: "Spring market update", subject_line: "Spring on your street", content: BODY, status: "draft", approval_status: "pending_review", send_date: null, created_at: T0 }],
    blog_posts: [{ id: P.BP, brokerage_id: BA, agent_user_id: U.AGA1, team_id: TA1, visibility_scope: "agent", title: "Five things buyers ask", content: "Body", publish_status: "draft", approval_status: "pending_review", created_at: T0 }],
    podcast_episodes: [{ id: P.PC, brokerage_id: BA, agent_id: AG.A1, title: "Episode 4", approval_status: "pending_review", publish_channels: null, created_at: T0 }],
    // the writers stage a mailer at approval_status 'pending' / status 'planning' (lib/ai-isa/lead-nurture.ts, lib/kernel/farm-play.ts)
    direct_mail_campaigns: [{ id: P.DM, brokerage_id: BA, agent_id: AG.A1, campaign_name: "Just listed on Elm", copy_text: "Just listed: 12 Elm Street, open Saturday.", design_url: null, piece_type: "postcard", quantity: 200, target_audience: "farm", mailing_date: null, is_ai_generated: true, status: "planning", approval_status: "pending", contact_id: null, lead_id: null, created_at: T0 }],
    video_scripts_library: [
      vs(P.VS_AG, BA, AG.A1, U.AGA1, CLEAN_SCRIPT), vs(P.VS_AG_FH, BA, AG.A1, U.AGA1, FAIR_HOUSING_SPECIMEN), vs(P.VS_AG_WARN, BA, AG.A1, U.AGA1, WARNING_SCRIPT),
      vs(P.VS_SOLO, BS, AG.SOLO, U.SOLO, CLEAN_SCRIPT), vs(P.VS_SOLO_FH, BS, AG.SOLO, U.SOLO, FAIR_HOUSING_SPECIMEN),
    ],
  }, { uuidIds: true })
}
const reset = (mutate?: (m: MemClient) => void): void => { G.__YL.mem = world(); G.__YL.ledger = []; G.__YL.hits = []; G.__YL.as = null; mutate?.(G.__YL.mem) }
const T = (t: string): Row[] => ((G.__YL.mem as MemClient).tables[t] ?? [])
const rowOf = (t: string, rid: string): Row | undefined => T(t).find((r) => r.id === rid)
const as = (uid: string | null): void => { G.__YL.as = uid }
const withPolicy = (m: MemClient): void => { m.tables.brokerage_settings = [{ id: id("f", 1), brokerage_id: BA, settings: PUBLICATION_POLICY }] }
const errOf = (r: any): string => String(r?.error ?? r?.reason ?? r?.__threw ?? "")
const userTypeOf = (uid: string): string => String(T("users").find((u) => u.id === uid)?.user_type ?? "")
const brokerageOf = (uid: string): string => String(T("users").find((u) => u.id === uid)?.brokerage_id ?? "")
/** The decision vocabulary's words for a seat (lib/kernel/approval-authority.ts DECISION_SEAT_WORDS, with its article). */
const WORDS: Record<string, string> = { broker_owner: "an owner", broker: "a broker", admin: "an admin", broker_admin: "a broker admin", team_lead: "a team lead", compliance_officer: "a compliance officer" }

async function main(): Promise<void> {
  console.log(`\nwave159-yl-guard — the last approval doors join the one decision (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__YL.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  const AUTH = await load("lib/kernel/approval-authority.ts")
  const MA = await load("app/actions/marketing-ai-approvals.ts")
  const CC = await load("app/actions/command-center.ts")
  const SRC = await load("lib/kernel/approval-sources.ts")
  const VG = await load("app/actions/video-generation.ts")
  const ROLES = await load("lib/auth/resolve-user-role.ts")
  const OV = await load("lib/auth/agent-work-oversight.ts")
  const con = async (uid: string, kind: string, pid: string): Promise<any> => { as(uid); return fn(MA, "approveMarketingAssetAction") ? quiet(() => MA.approveMarketingAssetAction(kind, pid)) : { ok: false, error: absent("approveMarketingAssetAction") } }
  const conReject = async (uid: string, kind: string, pid: string): Promise<any> => { as(uid); return fn(MA, "rejectMarketingAssetAction") ? quiet(() => MA.rejectMarketingAssetAction(kind, pid, "Off-brand claim in the headline")) : { ok: false, error: absent("rejectMarketingAssetAction") } }
  const ccApprove = async (uid: string, queue: string, pid: string): Promise<any> => { as(uid); return fn(CC, "approveAgentAction") ? quiet(() => CC.approveAgentAction({ queue, actionId: pid })) : { ok: false, error: absent("approveAgentAction") } }
  const ccReject = async (uid: string, queue: string, pid: string): Promise<any> => { as(uid); return fn(CC, "rejectAgentAction") ? quiet(() => CC.rejectAgentAction({ queue, actionId: pid })) : { ok: false, error: absent("rejectAgentAction") } }

  // ═══ YL-0 — the chain runs this guard once, after yf ═══════════════════════════════════════════════════════════════════════
  section("YL-0 · the guard chain runs test:wave159-yl exactly once, after test:wave159-yf")
  {
    const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return {} } })() as { scripts?: Record<string, string> }
    const order = (chain: string): { yl: number[]; yf: number[] } => {
      const steps = chain.split("&&").map((x) => x.trim())
      const at = (name: string) => steps.flatMap((x, i) => (new RegExp(`^npm run ${name}$`).test(x) ? [i] : []))
      return { yl: at("test:wave159-yl"), yf: at("test:wave159-yf") }
    }
    const rule = (chain: string, script: string | undefined) => { const o = order(chain); return o.yl.length === 1 && o.yf.length === 1 && o.yl[0] > o.yf[0] && /scripts\/wave159-yl-guard\.ts/.test(script ?? "") }
    const real = rule(pkg.scripts?.guard ?? "", pkg.scripts?.["test:wave159-yl"])
    const controls = !rule("npm run test:wave159-yl && npm run test:wave159-yf", "tsx scripts/wave159-yl-guard.ts") && !rule("npm run test:wave159-yf && npm run test:wave159-yl && npm run test:wave159-yl", "tsx scripts/wave159-yl-guard.ts") && rule("npm run test:wave159-yf && npm run test:x && npm run test:wave159-yl", "tsx scripts/wave159-yl-guard.ts")
    check("YL-0 (red at base) — package.json's guard chain runs test:wave159-yl exactly once and after test:wave159-yf, and the script runs this file. POSITIVE CONTROLS: the rule fails a chain with yl before yf and one with yl twice, and passes one with a step between them",
      real && controls, J({ order: order(pkg.scripts?.guard ?? ""), script: pkg.scripts?.["test:wave159-yl"] ?? null, controls }))
  }

  // ═══ YL-1 — the console is the fourth door ═════════════════════════════════════════════════════════════════════════════════
  section("YL-1 · the admin marketing-approvals console decides a piece by THE ONE function, with no role list of its own")
  {
    const st = (t: string, pid: string) => rowOf(t, pid)?.approval_status
    reset(); const outNl = await con(U.BRKA2, "newsletter", P.NL); const outNlHeld = outNl?.ok === false && st("newsletter_campaigns", P.NL) === "pending_review"
    reset(); const outLead = await con(U.LEADA2, "blog", P.BP); const outLeadHeld = outLead?.ok === false && st("blog_posts", P.BP) === "pending_review"
    reset(); const outRoster = await con(U.BRK2, "podcast", P.PC); const outRosterHeld = outRoster?.ok === false && st("podcast_episodes", P.PC) === "pending_review"
    reset(); const outRej = await conReject(U.BRKA2, "newsletter", P.NL); const outRejHeld = outRej?.ok === false && st("newsletter_campaigns", P.NL) === "pending_review"
    reset(); const agNl = await con(U.AGA1, "newsletter", P.NL); const agNlOk = agNl?.ok === true && st("newsletter_campaigns", P.NL) === "approved"
    reset(); const agDm = await con(U.AGA1, "direct_mail", P.DM); const agDmOk = agDm?.ok === true && st("direct_mail_campaigns", P.DM) === "approved"
    reset(); const ldBp = await con(U.LEADA1, "blog", P.BP); const ldBpOk = ldBp?.ok === true && st("blog_posts", P.BP) === "approved"
    reset(); const agRej = await conReject(U.AGA1, "podcast", P.PC); const agRejOk = agRej?.ok === true && st("podcast_episodes", P.PC) === "rejected"
    reset(); const coNl = await con(U.COA, "newsletter", P.NL); const coNlHeld = coNl?.ok === false && st("newsletter_campaigns", P.NL) === "pending_review"
    reset(); const coDm = await con(U.COA, "direct_mail", P.DM); const coDmHeld = coDm?.ok === false && st("direct_mail_campaigns", P.DM) === "pending"
    // The same answer as THE ONE function, word for word, for the refused seat.
    const decide = fn(AUTH, "decideContentPieceApproval")
    reset(); const oneOut: any = decide ? await quiet(() => decide({ brokerageId: BA, viewer: { userId: U.BRKA2, userType: "broker_admin" }, kind: "newsletter", id: P.NL, decision: "approve", client: G.__YL.mem })) : { ok: false, reason: absent("decideContentPieceApproval") }
    const sameAnswer = oneOut?.ok === false && errOf(outNl) === errOf(oneOut)
    // The CO pointer is true per kind: the Approvals page lists a newsletter, not a mailer.
    const pointerTrue = /Approvals page/.test(errOf(coNl)) && !/Approvals page/.test(errOf(coDm)) && /mailer/.test(errOf(coDm))
    // NO ROLE LIST: the piece path of the console (the helpers the two exported actions route a piece to) names no role set.
    const src = tokens("app/actions/marketing-ai-approvals.ts")
    const piecePath = (s: string) => ["decidePieceAtConsole", "approvePieceAtConsole", "rejectPieceAtConsole"].map((n) => fnText(s, n)).join("\n")
    const roleFree = (s: string) => { const p = piecePath(s); return p.length > 0 && /decideContentPieceApproval\(/.test(p) && !/requireAdmin\(|requireTenantAdminOrSoloOwner\(|isAdminOrBroker\(|_USER_TYPES\b|\.has\(\s*(?:auth|seat)\.userType/.test(p) }
    const routed = /export async function approveMarketingAssetAction\([\s\S]{0,400}?approvePieceAtConsole\(/.test(src) && /export async function rejectMarketingAssetAction\([\s\S]{0,400}?rejectPieceAtConsole\(/.test(src)
    const roleControl = !roleFree(src.replace("const seat = await requireCaller()", "const seat = await requireAdmin()"))
    check("YL-1 (red at base) — the console REFUSES a seat outside reach (the other office's broker admin for agent A1's newsletter, the other team's lead for the blog post, and a ROSTER broker of the other office for the podcast episode — each held, nothing written; a rejection too) with THE ONE function's own words, and points a compliance officer to the page that is true for the kind (the Approvals page for a newsletter; for a mailer, that no page records it); the piece path keeps no role list. POSITIVE CONTROLS: the piece's own agent approves the newsletter and the mailer and rejects the podcast episode, the team lead over them approves the blog post, and the role-list finder flags a copy that asks requireAdmin",
      outNlHeld && outLeadHeld && outRosterHeld && outRejHeld && agNlOk && agDmOk && ldBpOk && agRejOk && coNlHeld && coDmHeld && sameAnswer && pointerTrue && routed && roleFree(src) && roleControl,
      J({ outsideBrokerAdmin: errOf(outNl), outsideLead: errOf(outLead), outsideRosterBroker: errOf(outRoster), outsideReject: errOf(outRej), agentNewsletter: agNl?.ok ?? errOf(agNl), agentMailer: agDm?.ok ?? errOf(agDm), leadBlog: ldBp?.ok ?? errOf(ldBp), agentReject: agRej?.ok ?? errOf(agRej), coNewsletter: errOf(coNl), coMailer: errOf(coDm), one: errOf(oneOut), routed, roleFree: roleFree(src) }))
  }

  // ═══ YL-2 — the rail agrees with its door ══════════════════════════════════════════════════════════════════════════════════
  section("YL-2 · the Command Center rail: each piece card draws Approve / Reject exactly when the door admits the viewer")
  {
    const EF = await load("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
    const CL = await load("app/dashboard/admin/command-center/command-center-client.tsx")
    const railFor = fn(EF, "decisionRailFor"), Rail = fn(CL, "DecisionRail"), Provider = fn(CL, "DecisionQueueProvider")
    const askCard = fn(SRC, "pieceDecisionsAtCard"), sentence = fn(AUTH, "commandCenterDecidersSentence")
    const act = (over: Row): Row => ({ brokerageId: BA, status: "proposed", managerKey: "campaign_orchestrator", managerLabel: "Campaign Orchestrator", proposedAt: T0, ageHours: 30, slaLevel: "ok", rationale: null, compliance: { status: "clear", findings: [] }, managedAgentSessionId: null, ...over })
    const NL = act({ id: P.NL, queue: "newsletter", actionType: "approve_newsletter", actionInput: { campaign_name: "Spring market update", subject_line: "Spring on your street", body: BODY, content: BODY } })
    const SOCIAL = act({ id: id("9", 1), queue: "social", actionType: "publish_social_post", actionInput: { content: "Open house Saturday." } })
    /** The page's assembly (app/dashboard/admin/command-center/page.tsx): the door's answer per piece → the rail → the sentence. */
    const railOf = async (uid: string, actions: Row[], mutate?: (m: MemClient) => void): Promise<{ authority: any; actions: any[]; html: string }> => {
      reset(mutate); as(uid)
      if (!railFor || !Rail || !Provider) return { authority: null, actions: [], html: "" }
      const pieces = askCard ? await quiet(() => askCard({ userId: uid, brokerageId: brokerageOf(uid), userType: userTypeOf(uid) }, actions.map((a) => ({ id: a.id, queue: a.queue })))) : null
      const r = railFor({ actions, userType: userTypeOf(uid), isPlatform: false, delegated: null, approvalsPage: [], pieces: pieces && !(pieces as any).__threw ? pieces : null })
      const waitingOn: string[] = r.authority?.waitingOnQueues ?? []
      const deciders = sentence && waitingOn.length ? await quiet(() => sentence(waitingOn)) : null
      const authority = { ...r.authority, deciders: typeof deciders === "string" ? deciders : null }
      const html = render(h(Provider, { initial: r.actions, live: authority.mode === "decide" }, h(Rail, { authority, heldSendTotals: null, autoHandled: null })))
      return { authority, actions: r.actions, html }
    }
    /** The buttons drawn on one card (its <article>), by their words. */
    const cardButtons = (html: string, cardId: string): string[] => {
      const at = html.indexOf(`id="decision-${cardId}-title"`)
      if (at < 0) return []
      const start = html.lastIndexOf("<article", at), end = html.indexOf("</article>", at)
      return [...html.slice(start, end).matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map((m) => visible(m[1]))
    }
    const SEATS = [
      { uid: U.AGA1, label: "the piece's own agent", admitted: true },
      { uid: U.LEADA1, label: "the team lead over that agent", admitted: true },
      { uid: U.BADM1, label: "the broker admin whose office covers the agent", admitted: true },
      { uid: U.OWNA, label: "the owner", admitted: true },
      { uid: U.BRKA2, label: "the other office's broker admin", admitted: false },
      { uid: U.LEADA2, label: "the other team's lead", admitted: false },
      { uid: U.BRK2, label: "a roster broker of the other office", admitted: false },
    ]
    const rows: Row[] = []
    for (const s of SEATS) {
      const r = await railOf(s.uid, [NL])
      const b = cardButtons(r.html, P.NL)
      reset(); const ap = await ccApprove(s.uid, "newsletter", P.NL); const apOk = ap?.ok === true && rowOf("newsletter_campaigns", P.NL)?.approval_status === "approved"
      reset(); const rj = await ccReject(s.uid, "newsletter", P.NL); const rjOk = rj?.ok === true && rowOf("newsletter_campaigns", P.NL)?.approval_status === "rejected"
      rows.push({ seat: s.label, want: s.admitted, mode: r.authority?.mode ?? null, approveDrawn: b.includes("Approve"), rejectDrawn: b.includes("Reject"), doorApproves: apOk, doorRejects: rjOk, doorWhy: apOk ? null : errOf(ap) })
    }
    const agree = rows.every((r) => r.approveDrawn === r.doorApproves && r.rejectDrawn === r.doorRejects && r.approveDrawn === r.want && r.rejectDrawn === r.want)
    // Under the brokerage's publication policy the agent's own newsletter: the door admits Reject only, and the card says why.
    const pol = await railOf(U.AGA1, [NL], withPolicy)
    const polButtons = cardButtons(pol.html, P.NL)
    const polWhy = /brokerage approves publication/i.test(visible(pol.html))
    const partial = !polButtons.includes("Approve") && polButtons.includes("Reject") && polWhy
    // The outside seat holds no draft: the newsletter is counted as waiting on someone else (counts, never content).
    const out = rows.find((r) => r.seat === "the other office's broker admin")
    const outRail = await railOf(U.BRKA2, [NL, SOCIAL])
    const noDraft = !visible(outRail.html).includes("Spring on your street") && outRail.actions.length === 0
    // THE SENTENCE, FROM THE CODE: for what waits on someone else, the pieces' clause names the reach rule's seats (a team lead and
    // every office-admin seat), the other items' clause names exactly the Command Center door's roster — each in the decision words.
    const roster: string[] = ROLES.AGENT_ACTION_APPROVER_USER_TYPES instanceof Set ? [...ROLES.AGENT_ACTION_APPROVER_USER_TYPES] : []
    const tenantAdmins: string[] = ROLES.TENANT_ADMIN_USER_TYPES instanceof Set ? [...ROLES.TENANT_ADMIN_USER_TYPES] : []
    const officeAdmins: string[] = OV.OFFICE_ADMIN_USER_TYPES instanceof Set ? [...OV.OFFICE_ADMIN_USER_TYPES] : []
    const said = visible(/<p\b[^>]*data-deciders=""[^>]*>([\s\S]*?)<\/p>/.exec(outRail.html)?.[1] ?? "")
    const rosterClause = /In the Command Center [^.]*\./.exec(said)?.[0] ?? ""
    const pieceClause = /A newsletter[^.]*\./.exec(said)?.[0] ?? ""
    const namesExactly = (s: string, seats: string[], others: string[]) => seats.length > 0 && seats.every((x) => s.includes(WORDS[x] ?? `<${x}>`)) && others.filter((x) => !seats.includes(x)).every((x) => !s.includes(WORDS[x] ?? `<${x}>`))
    const fromCode = namesExactly(rosterClause, roster, tenantAdmins) && officeAdmins.length > 0 && officeAdmins.every((x) => pieceClause.includes(WORDS[x])) && pieceClause.includes(WORDS.team_lead) && /mailer/.test(pieceClause)
    const sentenceControl = !namesExactly("In the Command Center a broker or an admin decides these.", roster, tenantAdmins) && !namesExactly(`In the Command Center ${roster.map((x) => WORDS[x]).join(", ")} or a team lead decides these.`, roster, tenantAdmins)
    // …and never typed: the client holds no copy of the roster sentence (stripped source; the finder sees the base constant).
    const typed = (s: string) => /["'`]In the Command Center [^"'`]*decides[^"'`]*["'`]/.test(s) || /\bCOMMAND_CENTER_DECIDERS_SENTENCE\b/.test(blankStrings(s))
    const clientSrc = code("app/dashboard/admin/command-center/command-center-client.tsx")
    const notTyped = !typed(clientSrc) && typed('const COMMAND_CENTER_DECIDERS_SENTENCE = "In the Command Center a broker, the brokerage owner or an admin decides these, so their drafts are not sent to your screen."')
    // THE PAGE WIRES IT: the door's answer per piece is asked for every tenant seat and handed to the rail; the sentence is the kernel's.
    const page = tokens("app/dashboard/admin/command-center/page.tsx")
    const wired = (s: string) => /pieceDecisionsAtCard\(\{ userId: user\.id, brokerageId, userType \}/.test(s) && /decisionRailFor\(\{[^}]*\bpieces\b[^}]*\}\)/.test(s) && /commandCenterDecidersSentence\(/.test(s)
    const wiredControl = !wired(page.replace(/pieceDecisionsAtCard\(/g, "pieceDecisionsSkipped("))
    check("YL-2 (red at base) — for agent A1's newsletter the rail draws Approve and Reject on the card for exactly the seats whose door (approveAgentAction / rejectAgentAction) admits them — the agent, the team lead over them, the broker admin of their office and the owner — and for no outside seat (the other office's broker admin, the other team's lead, a roster broker of the other office: no card, no draft); under the publication policy the agent's card draws Reject only and says why; the who-decides sentence is the kernel's, naming the door roster for other items and the reach rule's seats for a piece, typed nowhere; the page wires it. POSITIVE CONTROLS: the seat-finder fails a sentence that drops a roster seat or adds a team lead, the typed-copy finder sees the base constant, and the wiring scan fails a page that does not ask the door",
      agree && partial && !!out && noDraft && fromCode && sentenceControl && notTyped && wired(page) && wiredControl,
      J({ rows, policy: { buttons: polButtons, why: polWhy }, outside: { actions: outRail.actions.length, mode: outRail.authority?.mode ?? null, line: outRail.authority?.line ?? null }, rosterClause, pieceClause, roster, officeAdmins, notTyped, wired: wired(page) }))
  }

  // ═══ YL-3 — a hard fair-housing finding is never self-approved; the writer is never stuck ════════════════════════════════════
  section("YL-3 · a hard fair-housing finding: refused for its own writer even as the sole seat; the edit box and the second pass clear it")
  {
    const SC = await load("lib/video/script-compliance.ts")
    const RE = await load("lib/compliance-rules/rule-evaluators.ts")
    const lib = async (uid: string, sid: string): Promise<any> => { as(uid); return fn(VG, "updateScriptApprovalStatus") ? quiet(() => VG.updateScriptApprovalStatus(sid, "", "approved")) : { __threw: absent("updateScriptApprovalStatus") } }
    const conS = async (uid: string, sid: string): Promise<any> => { as(uid); return fn(MA, "approveMarketingAssetAction") ? quiet(() => MA.approveMarketingAssetAction("video_script", sid)) : { ok: false, error: absent("approveMarketingAssetAction") } }
    const sheet = async (uid: string, sid: string): Promise<any> => { as(uid); return fn(VG, "getVideoScriptById") ? quiet(() => VG.getVideoScriptById(sid)) : null }
    const revise = async (uid: string, sid: string, text: string): Promise<any> => { as(uid); return fn(VG, "reviseVideoScriptContent") ? quiet(() => VG.reviseVideoScriptContent(sid, text)) : { ok: false, error: absent("reviseVideoScriptContent") } }
    const st = (sid: string) => rowOf("video_scripts_library", sid)?.approval_status
    // the sole seat's own flagged script — refused at BOTH doors, nothing approved, and the reason gives the way through
    reset(); const soloLib = await lib(U.SOLO, P.VS_SOLO_FH); const soloLibHeld = !!soloLib?.__threw && st(P.VS_SOLO_FH) === "pending_review"
    reset(); const soloCon = await conS(U.SOLO, P.VS_SOLO_FH); const soloConHeld = soloCon?.ok === false && st(P.VS_SOLO_FH) === "pending_review"
    const why = errOf(soloLib)
    const wayThrough = /hard fair-housing finding/i.test(why) && /not stuck/i.test(why) && /edit box/i.test(why) && /approve/i.test(why) && why === errOf(soloCon)
    // the screen says it before the button: the by-id read carries the same verdict and the findings (what needs changing)
    reset(); const shown = await sheet(U.SOLO, P.VS_SOLO_FH)
    const sheetSays = shown?.writer_approval?.refused === true && shown.writer_approval.reason === why && (shown.writer_approval.hardFairHousingFindings ?? []).length > 0
    // the edit box and the second pass: still flagged → saved, still refused; clean → the writer approves it themselves
    reset()
    const still = await revise(U.SOLO, P.VS_SOLO_FH, `${FAIR_HOUSING_SPECIMEN} Updated kitchen.`)
    const stillHeld = still?.ok === true && still.writerApproval?.refused === true && (still.writerApproval?.hardFairHousingFindings ?? []).length > 0 && st(P.VS_SOLO_FH) === "pending_review"
    const cleared = await revise(U.SOLO, P.VS_SOLO_FH, CLEAN_SCRIPT)
    const clearedOk = cleared?.ok === true && cleared.writerApproval?.refused === false && (cleared.writerApproval?.hardFairHousingFindings ?? []).length === 0 && rowOf("video_scripts_library", P.VS_SOLO_FH)?.script_content === CLEAN_SCRIPT
    const afterEdit = await lib(U.SOLO, P.VS_SOLO_FH); const selfApproved = !afterEdit?.__threw && st(P.VS_SOLO_FH) === "approved"
    const evidence = T("lifecycle_events").some((e) => e.entity_id === P.VS_SOLO_FH && /fair_housing_edit/.test(J(e.metadata)))
    // the edit door has the approval door's gate: another agent may not change agent A1's script
    reset(); const otherEdit = await revise(U.AGA2, P.VS_AG_FH, CLEAN_SCRIPT); const otherHeld = otherEdit?.ok === false && rowOf("video_scripts_library", P.VS_AG_FH)?.script_content === FAIR_HOUSING_SPECIMEN
    // the library page draws the reason, what needs changing, and the edit box wired to the second pass; no Approve while refused
    const pageSrc = code("app/dashboard/videos/library/page.tsx")
    const drawn = (s: string) => /data-writer-approval="refused"/.test(s) && /data-flagged-edit=""/.test(s) && /<Textarea\b/.test(s.slice(s.indexOf('data-flagged-edit=""'))) && /reviseVideoScriptContent\(/.test(s) && /!selectedScript\.writer_approval\?\.refused &&/.test(s)
    const drawnControl = !drawn(pageSrc.replace(/data-flagged-edit=""/g, ""))
    // CONTROLS: an unflagged script (the sole seat's, the agent's) and a WARNING-only script still pass — the owner's rule holds
    reset(); const soloClean = await lib(U.SOLO, P.VS_SOLO); const soloCleanOk = !soloClean?.__threw && st(P.VS_SOLO) === "approved"
    reset(); const agClean = await lib(U.AGA1, P.VS_AG); const agCleanOk = !agClean?.__threw && st(P.VS_AG) === "approved"
    reset(); const agWarn = await lib(U.AGA1, P.VS_AG_WARN); const agWarnOk = !agWarn?.__threw && st(P.VS_AG_WARN) === "approved"
    const hard = fn(SC, "detectFairHousingRedFlags"), evalRules = fn(RE, "evaluateRegulatoryCompliance")
    const warnHard = hard ? [...hard(WARNING_SCRIPT, "buyer"), ...hard(WARNING_SCRIPT, "seller")] : ["?"]
    const warnFound = evalRules ? (evalRules({ content_type: "social", channel_intent: "buyer", raw_content: WARNING_SCRIPT, context: {} }) as any[]).filter((v) => /Fair Housing|Protected Class/i.test(String(v.rule_name))) : []
    const isWarning = warnHard.length === 0 && warnFound.length > 0 && warnFound.every((v) => v.severity !== "high")
    const specimenHard = hard ? [...hard(FAIR_HOUSING_SPECIMEN, "buyer"), ...hard(FAIR_HOUSING_SPECIMEN, "seller")].length > 0 : false
    reset(); const leadFh = await lib(U.LEADA1, P.VS_AG_FH); const leadFhOk = !leadFh?.__threw && st(P.VS_AG_FH) === "approved"
    check("YL-3 (red at base) — the sole seat of a solo workspace is REFUSED approval of its own script with a hard fair-housing finding at the video library AND the admin console (nothing approved), in one sentence that says they are not stuck and names the edit box; the script sheet says it before the button with what needs changing and draws the edit box (no Approve while refused); a change that keeps the wording is saved and still refused, a change that clears the scan lets the writer approve it themselves, and the change leaves a lifecycle row; another agent may not change the script. POSITIVE CONTROLS: an unflagged script (the sole seat's and the agent's) and a warning-only script (advisory wording the hard finder does not flag, the rule set does) are approved by their writer, a team lead over the agent approves the flagged one, the specimen is hard, and the page scan fails a sheet without the edit box",
      soloLibHeld && soloConHeld && wayThrough && sheetSays && stillHeld && clearedOk && selfApproved && evidence && otherHeld && drawn(pageSrc) && drawnControl
        && soloCleanOk && agCleanOk && agWarnOk && isWarning && specimenHard && leadFhOk,
      J({ soloLibrary: why || st(P.VS_SOLO_FH), soloConsole: errOf(soloCon) || soloCon?.ok, wayThrough, sheet: shown?.writer_approval ?? null, stillFlagged: still?.writerApproval ?? errOf(still), cleared: cleared?.writerApproval ?? errOf(cleared), afterEdit: afterEdit?.__threw ?? "approved", evidence, otherAgent: errOf(otherEdit), drawn: drawn(pageSrc), soloClean: soloClean?.__threw ?? "ok", agentClean: agClean?.__threw ?? "ok", agentWarning: agWarn?.__threw ?? "ok", warnHard, warnFound: warnFound.map((v) => `${v.rule_name}:${v.severity}`), specimenHard, leadFh: leadFh?.__threw ?? "ok" }))
  }

  // ═══ YL-4 — a mailer takes the publication check ═══════════════════════════════════════════════════════════════════════════
  section("YL-4 · direct mail is advertising: its approval takes the publication policy check, the same check at every door")
  {
    const dm = () => rowOf("direct_mail_campaigns", P.DM)?.approval_status
    reset(withPolicy); const agCard = await ccApprove(U.AGA1, "direct_mail", P.DM); const agCardHeld = agCard?.ok === false && dm() === "pending"
    reset(withPolicy); const agCon = await con(U.AGA1, "direct_mail", P.DM); const agConHeld = agCon?.ok === false && dm() === "pending"
    reset(withPolicy); const nlCard = await ccApprove(U.AGA1, "newsletter", P.NL)
    reset(withPolicy); const ownCard = await ccApprove(U.OWNA, "direct_mail", P.DM); const ownOk = ownCard?.ok === true && dm() === "approved"
    reset(); const freeCard = await ccApprove(U.AGA1, "direct_mail", P.DM); const freeOk = freeCard?.ok === true && dm() === "approved"
    reset(withPolicy); const agRej = await ccReject(U.AGA1, "direct_mail", P.DM); const agRejOk = agRej?.ok === true && dm() === "rejected"
    // the same check, not a copy: the mailer's refusal is the newsletter's word for word, and the kernel maps the kind to one entry
    const same = /brokerage approves publication/i.test(errOf(agCard)) && errOf(agCard) === errOf(nlCard) && errOf(agCard) === errOf(agCon)
    const kernel = tokens("lib/kernel/approval-authority.ts"), kernelLits = code("lib/kernel/approval-authority.ts")
    const oneEntry = (s: string) => /CONTENT_PIECE_POLICY_KIND[^=]*=\s*\{[^}]*direct_mail:\s*"publication"/.test(s)
    // no door keeps a copy: neither the console nor the card's source asks the policy check itself — the kernel does, once
    const doorCode = tokens("app/actions/marketing-ai-approvals.ts") + tokens("app/actions/command-center.ts") + tokens("lib/kernel/approval-sources.ts")
    const noCopy = !/\brequirePublishApprover\(|\bbrokerageRequirement\(/.test(doorCode) && /\brequirePublishApprover\(/.test(kernel)
    const entryControl = !oneEntry(kernelLits.replace(/direct_mail:\s*"publication"/, "direct_mail: null"))
    check("YL-4 (red at base) — with the brokerage's publication policy recorded, the agent's own mailer is REFUSED approval at the Command Center card and at the console, nothing written, by the same check and the same words as the newsletter's (requirePublishApprover, kind publication — one kernel entry, no copy); the agent may still reject it. POSITIVE CONTROLS: the owner approves the mailer under the policy, the agent approves it where no policy is recorded, and the entry finder fails a kernel whose mailer has no policy kind",
      agCardHeld && agConHeld && ownOk && freeOk && agRejOk && same && oneEntry(kernelLits) && noCopy && entryControl,
      J({ agentCard: errOf(agCard) || agCard?.ok, agentConsole: errOf(agCon) || agCon?.ok, newsletterCard: errOf(nlCard), owner: ownCard?.ok ?? errOf(ownCard), noPolicy: freeCard?.ok ?? errOf(freeCard), reject: agRej?.ok ?? errOf(agRej), oneEntry: oneEntry(kernelLits) }))
  }

  // ═══ YL-5 — the vendor certificate upload leaves evidence, by the ledger's own rule ═════════════════════════════════════════
  section("YL-5 · uploadMyVendorCoiAction leaves a ledger-shaped row on its path, as its sibling vendor upload does — no frozen gap")
  {
    const body = (src: string, name: string) => fnText(src, name)
    const vd = tokens("app/actions/vendor-documents.ts"), vp = tokens("app/actions/vendor-portal.ts")
    /** The coverage ledger's evidence for a document upload: an emitKernelEvent call on the path, after the row is written. */
    const leaves = (b: string) => { const ins = b.search(/\.from\(\s*"?[\s\S]{0,40}?\)\s*\.insert\(|\.insert\(/), em = b.search(/\bemitKernelEvent\(/); return ins >= 0 && em > ins }
    const coi = body(vd, "uploadMyVendorCoiAction"), sibling = body(vp, "uploadVendorJobDocument")
    const sameEvent = /KernelEvent\.DOCUMENT_UPLOADED/.test(coi) && /KernelEvent\.DOCUMENT_UPLOADED/.test(sibling)
    const control = !leaves(coi.replace(/\bemitKernelEvent\(/g, "skipKernelEvent("))
    const baseline = raw("scripts/os-coverage-ledger-baseline.json")
    const noFrozenGap = baseline.length > 0 && !/uploadMyVendorCoiAction/.test(baseline)
    const doc = raw("docs/architecture/OS-ARBITRATION-COVERAGE.md")
    check("YL-5 (red at base) — uploadMyVendorCoiAction writes its certificate row and then the same DOCUMENT_UPLOADED lifecycle row its sibling vendor upload writes (app/actions/vendor-portal.ts uploadVendorJobDocument — classified working), so the coverage ledger reads evidence on its path; the frozen-gap baseline does not name it, and the checked coverage document is present (test:os-coverage-ledger judges the rows themselves). POSITIVE CONTROLS: the sibling carries the same row, and the finder fails a copy whose emit is renamed",
      leaves(coi) && leaves(sibling) && sameEvent && control && noFrozenGap && doc.length > 0,
      J({ coi: leaves(coi), sibling: leaves(sibling), sameEvent, noFrozenGap }))
  }

  console.log(`\n${failed === 0 ? "PASS" : "FAIL"} — wave159-yl-guard: ${passed} passed, ${failed} failed${AT_BASE ? ` (modules from ${ROOT})` : ""}`)
  console.log("BLIND SPOTS: no browser and no live database — the rail is rendered with react-dom/server over the in-memory database; the screen plans are not captured here; the coverage ledger's own rows are judged by test:os-coverage-ledger.")
  if (failed) { console.log("  failed:\n    " + fails.join("\n    ")); process.exit(1) }
}
main().catch((e) => { console.error(e); process.exit(1) })
