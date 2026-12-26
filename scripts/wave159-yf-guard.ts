#!/usr/bin/env tsx
/**
 * scripts/wave159-yf-guard.ts — WAVE 159 · ROUND QZ PASS 11 · LANE YF: one approver list at every door, and the five rulings
 * beside it (owner, 2026-12-26).
 *
 *   YF-1  OI-P7-3  the Command Center card decides a marketing piece by THE ONE function (decideContentPieceApproval) — the
 *                  same seats the Approvals page admits, no role list of its own;
 *   YF-2  OI-P7-3  the Studio story offers Approve exactly to the seats that function admits, and says its refusal in its words;
 *   YF-3  OI-P7-3  an ad creative: the Command Center card, the Approvals page and the Studio's ad writer ask the same function;
 *   YF-4  OI-P7-4  a newsletter, blog post and podcast episode take the brokerage's publishing-policy check before approval;
 *   YF-5  OI-P7-8  a video script: its own AGENT approves it (the owner, 2026-12-26: "an agent can approve their video script"),
 *                  except a hard fair-housing finding; any other writer is refused at BOTH doors with the same refusal; the
 *                  sole seat of a solo workspace may, and the action ledger records it as a sole-seat self-approval;
 *   YF-6  OI-P7-9  the approve transition itself refuses a newsletter with no readable body or one past the reading cap, by the
 *                  card's own rule;
 *   YF-7  OI-P7-10 the Approvals page draws only the buttons the rule admits and says why in one sentence written from the code;
 *   YF-8  OI-P9-7  a standing automation policy is signed by a broker, the owner or an admin — never a compliance officer.
 *
 * Each check is ONE ruling and holds its own POSITIVE CONTROL (a seat the refusal must not catch, or a specimen the finder must
 * see), so every check is red on the pre-lane tree and green after.
 *
 * DRIVES THE REAL DOORS over the in-memory database (scripts/in-memory-supabase.ts), loaded from W159YF_ROOT (default: this
 * tree), so the same file run against an export of the start commit shows each ruling unmet there.
 * SEAMS (installed before any product module loads; never a product edit): server-only, next/cache, next/headers; the
 * supabase clients (the in-memory database, a session seat); lib/kernel/action-ledger.ts ledgerSessionAction / withActionLedger (RECORDED and passed through — the action's own
 * body runs); lib/kernel/compliance-ledger.ts (counted); and the model, the provider and the three Command Center executors
 * (counted stand-ins, never reached by these cases). SIMULATED: no live database, no row security, no CHECK or FK.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave159-yf-guard.ts
 * Red at base:  W159YF_ROOT=<export of the start commit> NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave159-yf-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL, fileURLToPath } from "node:url"
import { join, relative } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT: string = process.env.W159YF_ROOT || process.cwd()
const AT_BASE: boolean = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: string): void {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 80)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${detail.slice(0, 1400)}`}`) }
}
const J = (v: unknown): string => { try { return JSON.stringify(v) } catch { return String(v) } }
const section = (s: string): void => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** Stripped source (CLAUDE.md §2: a tombstone is not a call site), literals kept. */
const code = (f: string): string => stripComments(raw(f))

// ── seams ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__YF = { mem: null as MemClient | null, as: null as string | null, ledger: [] as Row[], hits: [] as string[] }
const S = "globalThis.__YF"
const WITH_AUTH = `function withAuth(){ const db = ${S}.mem; return new Proxy(db, { get: (t, k) => k === "auth" ? { getUser: async () => ({ data: { user: ${S}.as ? { id: ${S}.as, email: null, user_metadata: {}, app_metadata: {} } : null }, error: null }), getSession: async () => ({ data: { session: null }, error: null }) } : t[k] }) }`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export const unstable_cache = (fn) => fn",
  "next/headers": "export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){}, delete(){}, toString(){ return '' } } } export async function headers(){ return new Map([['host','app.example.test'],['x-forwarded-proto','https']]) } export async function draftMode(){ return { isEnabled: false } }",
  "@supabase/supabase-js": `${WITH_AUTH} export function createClient(){ return withAuth() }`,
}
/** Replaced WHOLE by resolved file (relative to ROOT). The session client is never the real module: it loads @supabase/ssr, whose
 *  CommonJS build require()s @supabase/supabase-js — a data: stand-in cannot be require()d. */
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/server.ts": `${WITH_AUTH} export async function createClient(){ return withAuth() } export { createClient as createServerClient }`,
}
/** Replaced by RESOLVED FILE (relative to ROOT): the real module re-exported, only these names replaced. */
const OVERRIDE: Record<string, string> = {
  "lib/kernel/action-ledger.ts": `export async function ledgerSessionAction(ctx, run){ ${S}.ledger.push({ via: "ledgerSessionAction", action: ctx && ctx.action, detail: ctx && ctx.detail, subject: ctx && ctx.subject, actor: ctx && ctx.actor, riskClass: ctx && ctx.riskClass }); return await run() } export async function withActionLedger(ctx, run){ ${S}.ledger.push({ via: "withActionLedger", action: ctx && ctx.action, detail: ctx && ctx.detail }); return await run() }`,
  "lib/kernel/compliance-ledger.ts": `export async function recordEgressComplianceDecision(){ ${S}.hits.push("recordEgressComplianceDecision"); return { recorded: true } }`,
}
/** Counted stand-ins whose export list is read from the real file (so every importer links); never reached by these cases. */
const AUTO_STUBS: string[] = [
  "lib/ai/index.ts", "lib/ai/generate.ts", "lib/ai/models.ts", "lib/providers/dispatch.ts", "lib/agents/marketing-agent-actions.ts",
  "lib/agents/asset-manager-actions.ts", "lib/ads/ad-manager.ts", "lib/external/apify-client.ts",
  // the content-generation server actions the email door imports: a model door, never reached here (wave159-f5 stubs it too)
  "app/actions/ai-content-generation.tsx",
]
function exportNames(file: string): string[] {
  const src = stripComments(readFileSync(file, "utf8"))
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1])
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of m[1].split(",")) { const n = part.trim().split(/\s+as\s+/).pop()?.trim(); if (n && !/^type\s/.test(part.trim())) names.add(n) }
  return [...names]
}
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
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    if (a) r = { url: pathToFileURL(a).href, shortCircuit: true }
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
    if (rel && AUTO_STUBS.includes(rel)) {
      const lines = exportNames(join(ROOT, rel)).map((n) => `export const ${n} = (...a) => { ${S}.hits.push(${JSON.stringify(`${rel}#${n}`)}); return undefined }`)
      return { url: dataUrl(lines.join("\n") + "\nexport default {}"), shortCircuit: true }
    }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj-fixture.supabase.co"
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-fixture"
process.env.NEXT_PUBLIC_APP_URL = "https://app.example.test"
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

// ── the world: tenant A (2 offices × 2 teams), tenant B, and a one-person solo workspace (fixed uuid-shaped ids) ───────────────
const id = (p: string, n: number): string => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2), BS = id("1", 3)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3)
const TA1 = id("3", 1), TA2 = id("3", 2)
const U = {
  OWNA: id("a", 1), BRKA1: id("a", 3), BRKA2: id("a", 4), LEADA1: id("a", 5), LEADA2: id("a", 6),
  AGA1: id("a", 7), AGA2: id("a", 8), BADM1: id("a", 9), COA: id("a", 10), OWNB: id("b", 1), SOLO: id("5", 1), SOLO_ADMIN: id("5", 2),
}
const AG = { LA1: id("c", 1), LA2: id("c", 2), A1: id("c", 3), A2: id("c", 4), BRKA1: id("c", 6), SOLO: id("c", 9) }
const P = {
  NL: id("7", 11), NL_EMPTY: id("7", 12), NL_LONG: id("7", 13), BP: id("7", 14), PC: id("7", 15), DM: id("7", 16),
  CMP: id("7", 17), ACV: id("7", 18),
  VS_AG: id("8", 1), VS_AG_FH: id("8", 2), VS_BRK: id("8", 3), VS_SOLO: id("8", 4),
}
const T0 = "2026-12-20T10:00:00.000Z"
const FAIR_HOUSING_SPECIMEN = "This home is perfect for Christian families only. No children allowed — adults only, please."
const CLEAN_SCRIPT = "Welcome to this bright three-bedroom home with a renovated kitchen and a large yard."
const BODY = "<p>Prices in your neighborhood rose three percent this spring, and two new parks opened.</p>"
const PUBLICATION_POLICY = { publication_approval: { require_brokerage_approval: { publication: { basis: "brokerage_policy", source: "office manual 4.2" } } } }

function world(): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, deleted_at: null, first_name: t, last_name: "Seat", email: `${t}.${uid.slice(-2)}@example.test` })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const nl = (nid: string, content: unknown): Row => ({ id: nid, brokerage_id: BA, agent_id: AG.A1, created_by: U.AGA1, campaign_name: "Spring market update", subject_line: "Spring on your street", content, status: "draft", approval_status: "pending_review", send_date: null, created_at: T0 })
  const vs = (vid: string, b: string, agent_id: string, created_by: string, text: string): Row => ({ id: vid, brokerage_id: b, agent_id, created_by, approval_status: "pending_review", script_content: text, title: "Listing tour", created_at: T0 })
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
      usr(U.LEADA1, BA, "team_lead", LA1, TA1), usr(U.LEADA2, BA, "team_lead", LA2, TA2), usr(U.AGA1, BA, "agent", LA1, TA1), usr(U.AGA2, BA, "agent", LA2, TA2),
      usr(U.COA, BA, "compliance_officer"), usr(U.OWNB, BB, "broker_owner"), usr(U.SOLO, BS, "broker_owner"),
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
    newsletter_campaigns: [nl(P.NL, BODY), nl(P.NL_EMPTY, ""), nl(P.NL_LONG, `<p>${"the market moved again this week ".repeat(1700)}</p>`)],
    blog_posts: [{ id: P.BP, brokerage_id: BA, agent_user_id: U.AGA1, team_id: TA1, visibility_scope: "agent", title: "Five things buyers ask", content: "Body", publish_status: "draft", approval_status: "pending_review", created_at: T0 }],
    podcast_episodes: [{ id: P.PC, brokerage_id: BA, agent_id: AG.A1, title: "Episode 4", approval_status: "pending_review", publish_channels: null, created_at: T0 }],
    ad_campaigns: [{ id: P.CMP, brokerage_id: BA, agent_user_id: U.AGA1, team_id: null, visibility_scope: "agent", name: "Spring listings", created_at: T0 }],
    ad_creative_variations: [{ id: P.ACV, brokerage_id: BA, ad_campaign_id: P.CMP, variation_name: "A", headline: "See it this weekend", primary_text: "Open house Saturday", approval_status: "draft", created_at: T0 }],
    video_scripts_library: [
      vs(P.VS_AG, BA, AG.A1, U.AGA1, CLEAN_SCRIPT), vs(P.VS_AG_FH, BA, AG.A1, U.AGA1, FAIR_HOUSING_SPECIMEN),
      vs(P.VS_BRK, BA, AG.A1, U.BRKA1, CLEAN_SCRIPT), vs(P.VS_SOLO, BS, AG.SOLO, U.SOLO, CLEAN_SCRIPT),
    ],
  }, { uuidIds: true })
}
const reset = (mutate?: (m: MemClient) => void): void => { G.__YF.mem = world(); G.__YF.ledger = []; G.__YF.hits = []; G.__YF.as = null; mutate?.(G.__YF.mem) }
const T = (t: string): Row[] => ((G.__YF.mem as MemClient).tables[t] ?? [])
const rowOf = (t: string, rid: string): Row | undefined => T(t).find((r) => r.id === rid)
const wrote = (t: string): number => (G.__YF.mem as MemClient).writes.filter((w) => w.table === t && w.op !== "insert" && w.matched > 0).length
const as = (uid: string | null): void => { G.__YF.as = uid }
const withPolicy = (m: MemClient): void => { m.tables.brokerage_settings = [{ id: id("f", 1), brokerage_id: BA, settings: PUBLICATION_POLICY }] }
const errOf = (r: any): string => String(r?.error ?? r?.reason ?? r?.__threw ?? "")
const userTypeOf = (uid: string): string => String(T("users").find((u) => u.id === uid)?.user_type ?? "")
const brokerageOf = (uid: string): string => String(T("users").find((u) => u.id === uid)?.brokerage_id ?? "")

/** THE RULING'S LIST for tenant A's agent-A1 piece (team TA1, office LA1): the agent, the team lead over that team, an admin whose
 *  office reaches it, the owner — and no seat outside reach. */
const SEATS: Array<{ uid: string; label: string; admitted: boolean }> = [
  { uid: U.AGA1, label: "the piece's own agent", admitted: true },
  { uid: U.LEADA1, label: "the team lead over that agent", admitted: true },
  { uid: U.BRKA1, label: "the office-1 broker (the agent's office)", admitted: true },
  { uid: U.BADM1, label: "the office-1 broker admin (the agent's office)", admitted: true },
  { uid: U.OWNA, label: "the owner", admitted: true },
  { uid: U.LEADA2, label: "another team's lead", admitted: false },
  { uid: U.BRKA2, label: "the office-2 broker admin", admitted: false },
  { uid: U.AGA2, label: "another agent", admitted: false },
]

async function main(): Promise<void> {
  console.log(`\nwave159-yf-guard — one approver list at every door, and five rulings beside it (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const AUTH = await load("lib/kernel/approval-authority.ts")
  const CC = await load("app/actions/command-center.ts")
  const AQ = await load("lib/kernel/approval-queue-aggregator.ts")
  const CAT = await load("lib/marketing/content-catalog.ts")
  const decide = fn(AUTH, "decideContentPieceApproval")
  const one = async (uid: string, kind: string, pid: string, decision: "approve" | "reject" = "approve"): Promise<any> =>
    decide ? quiet(() => decide({ brokerageId: brokerageOf(uid), viewer: { userId: uid, userType: userTypeOf(uid) }, kind, id: pid, decision, client: G.__YF.mem })) : { ok: false, reason: absent("decideContentPieceApproval") }
  const ccApprove = async (uid: string, queue: string, pid: string): Promise<any> => { as(uid); return fn(CC, "approveAgentAction") ? quiet(() => CC.approveAgentAction({ queue, actionId: pid })) : { ok: false, error: absent("approveAgentAction") } }
  const ccReject = async (uid: string, queue: string, pid: string): Promise<any> => { as(uid); return fn(CC, "rejectAgentAction") ? quiet(() => CC.rejectAgentAction({ queue, actionId: pid })) : { ok: false, error: absent("rejectAgentAction") } }
  const qctx = (uid: string) => ({ brokerageId: brokerageOf(uid), agentScopeId: null, reviewerUserId: uid, viewer: { userId: uid, userType: userTypeOf(uid) } })
  const apApprove = async (uid: string, prefixed: string): Promise<any> => { as(uid); return fn(AQ, "cascadeApprove") ? quiet(() => AQ.cascadeApprove(prefixed, qctx(uid))) : { success: false, error: absent("cascadeApprove") } }
  const apReject = async (uid: string, prefixed: string): Promise<any> => { as(uid); return fn(AQ, "cascadeReject") ? quiet(() => AQ.cascadeReject(prefixed, qctx(uid))) : { success: false, error: absent("cascadeReject") } }
  const studioRow = async (uid: string, key: string): Promise<{ row: any; err: string | null }> => {
    as(uid)
    const resolve = fn(CAT, "resolveCatalogViewer"), read = fn(CAT, "readContentCatalog")
    if (!resolve || !read) return { row: null, err: absent("readContentCatalog") }
    const out: any = await quiet(async () => { const v = await resolve(G.__YF.mem, { userId: uid, brokerageId: brokerageOf(uid), userType: userTypeOf(uid) }); return read(G.__YF.mem, v) })
    if (out?.__threw) return { row: null, err: out.__threw }
    return { row: ((out?.rows ?? []) as any[]).find((r) => r.key === key) ?? null, err: null }
  }

  // ═══ YF-1 — OI-P7-3: the Command Center card decides a piece by the one function ═══════════════════════════════════════════
  section("YF-1 · OI-P7-3 — the Command Center card, a newsletter: the same seats as the Approvals page, by the one function")
  {
    const rows: Row[] = []
    for (const s of SEATS) {
      reset(); const fnSays = await one(s.uid, "newsletter", P.NL)
      reset(); const cc = await ccApprove(s.uid, "newsletter", P.NL); const ccApproved = rowOf("newsletter_campaigns", P.NL)?.approval_status === "approved"
      reset(); const ap = await apApprove(s.uid, `nl:${P.NL}`); const apApproved = rowOf("newsletter_campaigns", P.NL)?.approval_status === "approved"
      rows.push({ seat: s.label, want: s.admitted, one: fnSays?.ok === true, cc: cc?.ok === true && ccApproved, ap: ap?.success === true && apApproved, ccWhy: cc?.ok ? null : errOf(cc), oneWhy: fnSays?.ok ? null : errOf(fnSays) })
    }
    // The compliance officer decides a piece only where the recorded, version-checked write runs (the Approvals page): the one
    // function names that path, and the card says where instead of deciding.
    reset(); const coOne = await one(U.COA, "newsletter", P.NL)
    reset(); const coCc = await ccApprove(U.COA, "newsletter", P.NL); const coWrote = rowOf("newsletter_campaigns", P.NL)?.approval_status !== "pending_review"
    // a blog post too: the agent and the team lead GAIN the card's decision (the roster refused them before)
    reset(); const bpAg = await ccApprove(U.AGA1, "blog", P.BP); const bpAgOk = bpAg?.ok === true && rowOf("blog_posts", P.BP)?.publish_status !== "draft"
    reset(); const bpOut = await ccApprove(U.LEADA2, "blog", P.BP); const bpOutHeld = rowOf("blog_posts", P.BP)?.publish_status === "draft"
    reset(); const rjAg = await ccReject(U.AGA1, "newsletter", P.NL); const rjOk = rjAg?.ok === true && rowOf("newsletter_campaigns", P.NL)?.approval_status === "rejected"
    const agree = rows.every((r) => r.one === r.want && r.cc === r.want && r.ap === r.want)
    const controls = rows.some((r) => r.want && r.cc) && rows.some((r) => !r.want && !r.cc)
    check("YF-1 (red at base) — the Command Center card admits exactly the seats THE ONE function and the Approvals page admit for a newsletter: the piece's own agent, the team lead over that agent, the office broker whose office covers it and the owner; another team's lead, the other office's broker admin and another agent are refused. A blog post the same (the agent gains it; another team's lead is refused), the agent may reject their own, and the compliance officer is sent to the Approvals page with nothing decided. POSITIVE CONTROL: at least one seat is admitted and one refused at every door",
      agree && controls && coOne?.ok === true && coOne?.via === "compliance_write" && coCc?.ok === false && /Approvals page/.test(errOf(coCc)) && !coWrote && bpAgOk && bpOut?.ok === false && bpOutHeld && rjOk,
      J({ rows, co: { one: coOne?.via ?? errOf(coOne), cc: errOf(coCc), wrote: coWrote }, blog: { agent: bpAg?.ok ?? errOf(bpAg), otherLead: errOf(bpOut) }, reject: rjAg?.ok ?? errOf(rjAg) }))
  }

  // ═══ YF-2 — OI-P7-3: the Studio story offers Approve as the one function answers ═════════════════════════════════════════
  section("YF-2 · OI-P7-3 — the Studio story: Approve is offered exactly to the seats the one function admits, its refusal in its own words")
  {
    const key = `newsletter_campaigns:${P.NL}`
    const rows: Row[] = []
    for (const s of SEATS) {
      reset(); const fnSays = await one(s.uid, "newsletter", P.NL)
      reset(); const { row, err } = await studioRow(s.uid, key)
      const offered = !!row?.actions?.some((a: any) => a.kind === "approve" && a.writer === "approve_queue")
      const why = (row?.blocked ?? []).find((b: any) => b.kind === "approve")?.reason ?? null
      rows.push({ seat: s.label, want: s.admitted, visible: !!row, offered, why, oneWhy: fnSays?.ok ? null : errOf(fnSays), err })
    }
    reset(); const co = await studioRow(U.COA, key)
    const coOffered = !!co.row?.actions?.some((a: any) => a.kind === "approve")
    const coWhy = (co.row?.blocked ?? []).find((b: any) => b.kind === "approve")?.reason ?? ""
    const visible = rows.filter((r) => r.visible)
    const agree = visible.every((r) => r.offered === r.want && (r.want || (r.why !== null && r.why === r.oneWhy)))
    const controls = rows.find((r) => r.seat === "the piece's own agent")?.visible === true && rows.find((r) => r.seat === "the owner")?.visible === true && visible.some((r) => r.offered)
    check("YF-2 (red at base) — the story's Approve (writer approve_queue → the Command Center door) is offered to every seat that sees the piece and that THE ONE function admits, and to no other; a refused seat reads that function's own reason; the compliance officer is pointed to Approvals. POSITIVE CONTROL: the agent and the owner both see the piece, and at least one seat is offered Approve",
      agree && controls && !coOffered && (!co.row || /Approvals/.test(coWhy)),
      J({ rows, compliance: { visible: !!co.row, offered: coOffered, why: coWhy, err: co.err } }))
  }

  // ═══ YF-3 — OI-P7-3: an ad creative, at the card, the Approvals page and the Studio's ad writer ══════════════════════════
  section("YF-3 · OI-P7-3 — an ad creative: the Command Center card, the Approvals page and the Studio's ad writer ask the same function")
  {
    const ADC = await load("lib/ads/ad-creator.ts")
    const adReject = async (uid: string): Promise<any> => { as(uid); return fn(ADC, "rejectCreativeVariation") ? quiet(() => ADC.rejectCreativeVariation("", P.ACV, "", "off brand")) : { success: false, error: absent("rejectCreativeVariation") } }
    const status = () => rowOf("ad_creative_variations", P.ACV)?.approval_status
    reset(); const ccAg = await ccApprove(U.AGA1, "ad_creative", P.ACV); const ccAgOk = ccAg?.ok === true && status() === "approved"
    reset(); const ccOut = await ccApprove(U.LEADA2, "ad_creative", P.ACV); const ccOutHeld = status() === "draft"
    reset(); const apAg = await apApprove(U.AGA1, `acv:${P.ACV}`); const apAgOk = apAg?.success === true && status() === "approved"
    reset(); const apOut = await apApprove(U.LEADA2, `acv:${P.ACV}`); const apOutHeld = status() === "draft"
    reset(); const rjOut = await adReject(U.LEADA2); const rjOutHeld = status() === "draft"
    reset(); const rjAg = await adReject(U.AGA1); const rjAgOk = rjAg?.success === true && status() === "rejected"
    reset(); const oneOut = await one(U.LEADA2, "ad_creative", P.ACV, "reject")
    check("YF-3 (red at base) — the campaign's own agent approves its creative at the Command Center card (the roster refused them) and on the Approvals page; another team's lead is refused at both, AND is refused at the Studio's ad reject door, which admitted any seat of the brokerage — each with THE ONE function's answer. POSITIVE CONTROL: the agent's own rejection at that door is written",
      ccAgOk && ccOut?.ok === false && ccOutHeld && apAgOk && apOut?.success === false && apOutHeld && rjOut?.success === false && rjOutHeld && rjAgOk && oneOut?.ok === false && errOf(rjOut) === errOf(oneOut),
      J({ ccAgent: ccAg?.ok ?? errOf(ccAg), ccOtherLead: errOf(ccOut), apAgent: apAg?.success ?? errOf(apAg), apOtherLead: errOf(apOut), studioRejectOtherLead: errOf(rjOut), studioRejectAgent: rjAg?.success ?? errOf(rjAg), one: errOf(oneOut) }))
  }

  // ═══ YF-4 — OI-P7-4: newsletters, blog posts and podcasts take the publishing-policy check ═══════════════════════════════
  section("YF-4 · OI-P7-4 — a newsletter, a blog post and a podcast episode take the brokerage's publishing-policy check before approval")
  {
    const pieces: Array<{ kind: string; prefix: string; queue: string; pid: string; table: string; approved: (r: Row | undefined) => boolean }> = [
      { kind: "newsletter", prefix: "nl", queue: "newsletter", pid: P.NL, table: "newsletter_campaigns", approved: (r) => r?.approval_status === "approved" },
      { kind: "blog", prefix: "bp", queue: "blog", pid: P.BP, table: "blog_posts", approved: (r) => !!r && r.publish_status !== "draft" },
      { kind: "podcast", prefix: "pc", queue: "podcast", pid: P.PC, table: "podcast_episodes", approved: (r) => r?.approval_status === "approved" },
    ]
    const out: Row[] = []
    for (const p of pieces) {
      reset(withPolicy); const agAp = await apApprove(U.AGA1, `${p.prefix}:${p.pid}`); const agApHeld = !p.approved(rowOf(p.table, p.pid))
      reset(withPolicy); const agCc = await ccApprove(U.AGA1, p.queue, p.pid); const agCcHeld = !p.approved(rowOf(p.table, p.pid))
      reset(withPolicy); const ownAp = await apApprove(U.OWNA, `${p.prefix}:${p.pid}`); const ownOk = ownAp?.success === true && p.approved(rowOf(p.table, p.pid))
      reset(); const freeAp = await apApprove(U.AGA1, `${p.prefix}:${p.pid}`); const freeOk = freeAp?.success === true && p.approved(rowOf(p.table, p.pid))
      reset(withPolicy); const agRj = await apReject(U.AGA1, `${p.prefix}:${p.pid}`)
      out.push({ kind: p.kind, agentApprovals: agAp?.success === false && agApHeld, agentCard: agCc?.ok === false && agCcHeld, why: errOf(agAp), cardWhy: errOf(agCc), ownerUnderPolicy: ownOk, agentWithoutPolicy: freeOk, agentRejects: agRj?.success === true, ownWhy: ownOk ? null : errOf(ownAp), freeWhy: freeOk ? null : errOf(freeAp) })
    }
    const sameCheck = out.every((o) => /brokerage approves publication/.test(String(o.why)) && o.why === o.cardWhy)
    check("YF-4 (red at base) — with the brokerage's publication policy recorded, the agent's own newsletter, blog post and podcast episode are REFUSED approval at the Approvals page and at the Command Center card, by the ad's own check (requirePublishApprover, kind publication — the same refusal at both doors), nothing written; the agent may still reject. POSITIVE CONTROL: the owner approves each under the policy, and the agent approves each where no policy is recorded",
      out.every((o) => o.agentApprovals && o.agentCard && o.ownerUnderPolicy && o.agentWithoutPolicy && o.agentRejects) && sameCheck, J(out))
  }

  // ═══ YF-5 — OI-P7-8 (+ the owner's 2026-12-26 message): who approves a video script ════════════════════════════════════════
  section("YF-5 · OI-P7-8 — a video script: its agent approves it; any other writer is refused at both doors; the sole seat is recorded")
  {
    const VG = await load("app/actions/video-generation.ts")
    const MA = await load("app/actions/marketing-ai-approvals.ts")
    const lib = async (uid: string, sid: string): Promise<any> => { as(uid); return fn(VG, "updateScriptApprovalStatus") ? quiet(() => VG.updateScriptApprovalStatus(sid, "", "approved")) : { __threw: absent("updateScriptApprovalStatus") } }
    const con = async (uid: string, sid: string): Promise<any> => { as(uid); return fn(MA, "approveMarketingAssetAction") ? quiet(() => MA.approveMarketingAssetAction("video_script", sid)) : { ok: false, error: absent("approveMarketingAssetAction") } }
    const st = (sid: string) => rowOf("video_scripts_library", sid)?.approval_status
    const ledgered = (door: string) => (G.__YF.ledger as Row[]).find((l) => /sole_seat_self_approval/.test(String(l.action)) && l.detail?.sole_seat_self_approval === true && l.detail?.door === door && l.subject?.type === "video_script")
    reset(); const agOwn = await lib(U.AGA1, P.VS_AG); const agOwnOk = !agOwn?.__threw && st(P.VS_AG) === "approved"
    reset(); const agFh = await lib(U.AGA1, P.VS_AG_FH); const agFhHeld = !!agFh?.__threw && st(P.VS_AG_FH) === "pending_review"
    reset(); const leadFh = await lib(U.LEADA1, P.VS_AG_FH); const leadFhOk = !leadFh?.__threw && st(P.VS_AG_FH) === "approved"
    reset(); const agOther = await lib(U.AGA2, P.VS_AG); const agOtherHeld = !!agOther?.__threw && st(P.VS_AG) === "pending_review"
    reset(); const brkLib = await lib(U.BRKA1, P.VS_BRK); const brkLibHeld = !!brkLib?.__threw && st(P.VS_BRK) === "pending_review"
    reset(); const brkCon = await con(U.BRKA1, P.VS_BRK); const brkConHeld = brkCon?.ok === false && st(P.VS_BRK) === "pending_review"
    reset(); const ownCon = await con(U.OWNA, P.VS_BRK); const ownConOk = ownCon?.ok === true && st(P.VS_BRK) === "approved"
    reset(); const soloLib = await lib(U.SOLO, P.VS_SOLO); const soloLibOk = !soloLib?.__threw && st(P.VS_SOLO) === "approved" && !!ledgered("video_library")
    reset(); const soloCon = await con(U.SOLO, P.VS_SOLO); const soloConOk = soloCon?.ok === true && st(P.VS_SOLO) === "approved" && !!ledgered("marketing_approvals_console")
    reset((m) => { m.tables.users.push({ id: U.SOLO_ADMIN, brokerage_id: BS, user_type: "admin", platform_role: null, location_id: null, team_id: null, deleted_at: null, first_name: "Second", last_name: "Seat" }) })
    const notSolo = await lib(U.SOLO, P.VS_SOLO); const notSoloHeld = !!notSolo?.__threw && st(P.VS_SOLO) === "pending_review"
    const sameRefusal = !!brkLib?.__threw && errOf(brkLib) === errOf(brkCon) && /someone else must approve it/.test(errOf(brkCon))
    check("YF-5 (red at base) — the script's own AGENT approves it at the video library (the owner: \"an agent can approve their video script\"), except a script with a hard fair-housing finding, which the team lead over them approves; a broker who wrote a script is refused at the library AND at the admin console with the SAME refusal; the sole seat of a solo workspace approves its own at both doors and the action ledger records each as a sole-seat self-approval. POSITIVE CONTROLS: another agent is refused another agent's script, the owner approves the broker's script at the console, and a second admin seat in the solo workspace ends the exception",
      agOwnOk && agFhHeld && leadFhOk && agOtherHeld && brkLibHeld && brkConHeld && sameRefusal && ownConOk && soloLibOk && soloConOk && notSoloHeld,
      J({ agentOwn: agOwn?.__threw ?? st(P.VS_AG), agentFairHousing: agFh?.__threw ?? "admitted", leadFairHousing: leadFh?.__threw ?? st(P.VS_AG_FH), otherAgent: agOther?.__threw ?? "admitted", brokerLibrary: errOf(brkLib), brokerConsole: errOf(brkCon), ownerConsole: ownCon?.ok ?? errOf(ownCon), soloLibrary: soloLib?.__threw ?? (ledgered("video_library") ? "ledgered" : "NOT ledgered"), soloConsole: errOf(soloCon) || (ledgered("marketing_approvals_console") ? "ledgered" : "NOT ledgered"), secondSeat: notSolo?.__threw ?? "admitted" }))
  }

  // ═══ YF-6 — OI-P7-9: nothing is approved unread, at the transition itself ══════════════════════════════════════════════════
  section("YF-6 · OI-P7-9 — the approve transition refuses a newsletter with no readable body or one past the reading cap, by the card's rule")
  {
    const apply = fn(AQ, "applyMarketingAssetApproval")
    const tr = async (pid: string): Promise<any> => apply ? quiet(() => apply("newsletter", pid, { userId: U.OWNA })) : { ok: false, error: absent("applyMarketingAssetApproval") }
    reset(); const empty = await tr(P.NL_EMPTY); const emptyHeld = empty?.ok === false && wrote("newsletter_campaigns") === 0 && /No body is stored/.test(errOf(empty))
    reset(); const long = await tr(P.NL_LONG); const longHeld = long?.ok === false && wrote("newsletter_campaigns") === 0 && /longer than/.test(errOf(long))
    reset(); const viaAp = await apApprove(U.OWNA, `nl:${P.NL_EMPTY}`); const viaApHeld = viaAp?.success === false && rowOf("newsletter_campaigns", P.NL_EMPTY)?.approval_status === "pending_review"
    reset(); const viaCc = await ccApprove(U.OWNA, "newsletter", P.NL_EMPTY); const viaCcHeld = viaCc?.ok === false && rowOf("newsletter_campaigns", P.NL_EMPTY)?.approval_status === "pending_review"
    reset(); const whole = await tr(P.NL); const wholeOk = whole?.ok === true && rowOf("newsletter_campaigns", P.NL)?.approval_status === "approved"
    reset(); const rj = await apReject(U.OWNA, `nl:${P.NL_EMPTY}`); const rjOk = rj?.success === true
    // ONE RULE, NOT A COPY: the card's hold and the transition's both ask newsletterUnreadHold; neither file keeps a cap of its own.
    const card = blankStrings(code("app/dashboard/admin/command-center/command-center-client.tsx")), agg = blankStrings(code("lib/kernel/approval-queue-aggregator.ts")), src = blankStrings(code("lib/kernel/approval-sources.ts"))
    const ownCap = (s: string) => /\b50_?000\b/.test(s) || /\bNEWSLETTER_READING_CAP\s*=/.test(s)
    const oneRule = /newsletterUnreadHold\(/.test(card) && /newsletterUnreadHold\(/.test(agg) && /newsletterReadableBody\(/.test(src) && !ownCap(card) && !ownCap(agg) && !ownCap(src)
      && ownCap("const NEWSLETTER_READING_CAP = 50_000") && !/newsletterUnreadHold\(/.test("const hold = body.text ? null : 1")
    check("YF-6 (red at base) — the approve transition every door shares refuses an issue with NO readable body and one PAST the reading cap, writing nothing, and so do the Approvals page and the Command Center card on top of it; the card's hold and the transition ask ONE rule (newsletterUnreadHold over newsletterReadableBody) and no file keeps a cap of its own. POSITIVE CONTROLS: an issue with its whole body is approved, the empty one may still be rejected, and the copy-finder sees a cap in a specimen",
      emptyHeld && longHeld && viaApHeld && viaCcHeld && wholeOk && rjOk && oneRule,
      J({ empty: errOf(empty) || empty?.ok, long: errOf(long) || long?.ok, approvals: errOf(viaAp) || viaAp?.success, card: errOf(viaCc) || viaCc?.ok, whole: whole?.ok ?? errOf(whole), reject: rj?.success ?? errOf(rj), oneRule }))
  }

  // ═══ YF-7 — OI-P7-10: the Approvals page says why a button is missing ═════════════════════════════════════════════════════
  section("YF-7 · OI-P7-10 — the Approvals page draws only the buttons the rule admits, and one sentence from the code says why")
  {
    const buttons = fn(AQ, "approvalsPageButtons")
    const item = (pref: string, pid: string, queue: string): Row => ({ id: `${pref}:${pid}`, queue, source: queue, title: "Spring market update", createdAt: T0 })
    const ask = async (uid: string, items: Row[], mutate?: (m: MemClient) => void): Promise<any[] | null> => {
      reset(mutate)
      if (!buttons) return null
      const r: any = await quiet(() => buttons({ userId: uid, brokerageId: brokerageOf(uid), userType: userTypeOf(uid) }, items))
      return Array.isArray(r) ? r : null
    }
    const reserved = await ask(U.AGA1, [item("nl", P.NL, "newsletter")], withPolicy)
    const outside = await ask(U.LEADA2, [item("nl", P.NL, "newsletter")])
    const owner = await ask(U.OWNA, [item("nl", P.NL, "newsletter")], withPolicy)
    const own = await ask(U.AGA1, [item("nl", P.NL, "newsletter")])
    const r0 = reserved?.[0], o0 = outside?.[0], w0 = owner?.[0], a0 = own?.[0]
    // "Write it from the code": every seat the code names is in the sentence, in the decision vocabulary.
    const OA = (await load("lib/auth/agent-work-oversight.ts")).OFFICE_ADMIN_USER_TYPES as ReadonlySet<string> | undefined
    const ORG = (await load("lib/kernel/org-recipients.ts")).ORG_STAFF_ROLES as readonly string[] | undefined
    const WORDS: Record<string, string> = { broker_owner: "an owner", broker: "a broker", admin: "an admin", broker_admin: "a broker admin", team_lead: "a team lead", compliance_officer: "a compliance officer" }
    const names = (s: string, seats: Iterable<string> | undefined) => !!seats && [...seats].length > 0 && [...seats].every((x) => s.includes(WORDS[x] ?? `<${x}>`))
    const rNote = String(r0?.decisionNote ?? ""), oNote = String(o0?.decisionNote ?? "")
    const sentenceOk = names(rNote, ORG) && /publication policy/.test(rNote) && /reject/.test(rNote)
      && names(oNote, OA) && oNote.includes(WORDS.team_lead) && oNote.includes(WORDS.compliance_officer) && /own agent/.test(oNote) && !names("approving is for a broker", OA)
    // the page draws only what the item carries, and the note under it
    const page = code("app/approvals/page.tsx")
    const gated = (s: string) => /item\.actions\.includes\("approve"\)/.test(s) && /canApprove \?/.test(s) && /canReject \?/.test(s) && /\{item\.decisionNote \?/.test(s)
    check("YF-7 (red at base) — under the publication policy the agent is drawn Reject only, with one sentence naming the roster seats the policy reserves approval for; another team's lead is drawn no button, with a sentence naming exactly the seats the rule admits (own agent, a team lead, every office-admin seat the code holds, the compliance officer); the page draws only the item's buttons and the sentence under it. POSITIVE CONTROLS: the owner under the policy and the agent without one keep both buttons and no sentence, and the seat-finder fails a sentence that leaves seats out",
      !!r0 && J(r0.actions) === J(["reject"]) && !!o0 && Array.isArray(o0.actions) && o0.actions.length === 0 && sentenceOk
        && !!w0 && w0.actions === undefined && w0.decisionNote === undefined && !!a0 && a0.actions === undefined && a0.decisionNote === undefined
        && gated(page) && !gated(page.replace(/canApprove \?/g, "true ?")),
      J({ reserved: r0 && { actions: r0.actions, note: r0.decisionNote }, outside: o0 && { actions: o0.actions, note: o0.decisionNote }, owner: w0 && { actions: w0.actions, note: w0.decisionNote }, own: a0 && { actions: a0.actions, note: a0.decisionNote }, page: gated(page), loaded: !!buttons }))
  }

  // ═══ YF-8 — OI-P9-7: a standing automation policy is signed by a broker, the owner or an admin ════════════════════════════
  section("YF-8 · OI-P9-7 — a standing automation policy: a broker, the owner or an admin signs; a compliance officer never")
  {
    const signer = fn(AUTH, "standingPolicySignerPermitted")
    const sign = async (uid: string, act?: string): Promise<any> => { reset(); return signer ? quiet(() => (act ? signer(G.__YF.mem, BA, uid, act) : signer(G.__YF.mem, BA, uid))) : { ok: false, reason: absent("standingPolicySignerPermitted") } }
    const co = await sign(U.COA), ownr = await sign(U.OWNA), brk = await sign(U.BRKA1), adm = await sign(U.BRKA2), ag = await sign(U.AGA1), coRevoke = await sign(U.COA, "revoke")
    // the door: the signer check runs first, so the same empty class reads the SIGNER refusal for the compliance officer only
    const EC = await load("app/actions/email-campaigns.ts")
    const record = fn(EC, "recordStandingEmailAutomationPolicy")
    const door = async (uid: string): Promise<any> => { reset(); as(uid); return record ? quiet(() => record({ purposes: [], templateIds: [], senders: [], maxRecipients: 0, effectiveFrom: T0, expiresAt: T0 })) : { success: false, error: absent("recordStandingEmailAutomationPolicy") } }
    const coDoor = await door(U.COA), ownDoor = await door(U.OWNA)
    const listOf = (reason: string) => (/only (.*?) of the brokerage signs/.exec(reason)?.[1] ?? "")
    const coList = listOf(errOf(co))
    const D = (AUTH as any)?.DECISION_DOMAINS
    const machineTexts = [String(D?.routine_message?.machine ?? ""), String(D?.campaign?.machine ?? "")]
    const ccLine = code("app/dashboard/admin/command-center/command-center-client.tsx")
    const ccSays = /It does not cover voice drops, so those are held for a person\. A broker, the brokerage owner or an admin/.test(ccLine) && !/A broker, admin or compliance officer can add them/.test(ccLine)
    check("YF-8 (red at base) — the compliance officer is refused as a SIGNER of a standing automation policy, by the kernel and at the record door (nothing stored), and the refusal names the signer seats — a broker, an owner, an admin — and not the compliance officer among them; the decision texts and the Command Center's line say the same. POSITIVE CONTROLS: the owner, the office broker and the broker admin may sign, an agent may not, the compliance officer may still REVOKE one (it commits nothing), and the owner's attempt at the door is NOT the signer refusal",
      co?.ok === false && /signs a standing automation policy/.test(errOf(co)) && /broker/.test(coList) && /owner/.test(coList) && /admin/.test(coList) && !/compliance officer/.test(coList)
        && ownr?.ok === true && brk?.ok === true && adm?.ok === true && ag?.ok === false && coRevoke?.ok === true
        && coDoor?.success === false && /signs a standing automation policy/.test(errOf(coDoor)) && T("brokerage_settings").length === 0 && ownDoor?.success === false && !/signs a standing automation policy/.test(errOf(ownDoor))
        && machineTexts.every((t) => t.length > 0 && /the brokerage owner/.test(t) && !/compliance officer/.test(t)) && ccSays,
      J({ co: errOf(co), owner: ownr?.ok ?? errOf(ownr), broker: brk?.ok ?? errOf(brk), brokerAdmin: adm?.ok ?? errOf(adm), agent: ag?.ok ?? errOf(ag), coRevoke: coRevoke?.ok ?? errOf(coRevoke), coDoor: errOf(coDoor), ownerDoor: errOf(ownDoor), machineTexts, ccSays }))
  }

  console.log(`\n${failed === 0 ? "PASS" : "FAIL"} — wave159-yf-guard: ${passed} passed, ${failed} failed${AT_BASE ? ` (modules from ${ROOT})` : ""}`)
  if (failed) { console.log("  failed:\n    " + fails.join("\n    ")); process.exit(1) }
}
main().catch((e) => { console.error(e); process.exit(1) })
