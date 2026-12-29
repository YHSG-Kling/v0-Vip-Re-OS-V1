#!/usr/bin/env tsx
/**
 * scripts/wave159-aa-guard.ts — WAVE 159 · ROUND QZ PASS 12 · LANE AA: the studio's approval card counts what THIS seat may decide,
 * by the decision each piece's own door makes, and says where each is decided (owner ruling 2026-12-26: "an agent can approve their
 * video script").
 *
 *   AA-1  the card's count for an AGENT on the capture fixture: all three waiting pieces are theirs — two in Approvals, the video
 *         script in the video library — never "2 are yours to decide" beside the agent's own script "decided by its agent";
 *   AA-2  the same count for a TEAM LEAD and a COMPLIANCE OFFICER, each equal to what the real doors do for that seat (the
 *         compliance officer with an office grant over the agent's office, and — owner, 2026-12-28, "a compliance officer role
 *         should have grants to the brokerages marketing studio" — the same pieces and count WITHOUT one; the positive control is
 *         the other office's agent, who still sees none of them);
 *   AA-3  the count follows the door both ways: a script whose words carry a hard fair-housing finding is NOT the agent's (the door
 *         refuses it, in the same words the story shows) and IS the team lead's;
 *   AA-4  the story's line is true: "You can decide this here or in Approvals" exactly where the panel offers the door's Approve
 *         (and that door writes it), "You decide this in Approvals" for the compliance officer, "in the video library" for a script;
 *   AA-5  the who-else-can-approve rules — the fair-housing exception included — live in the "Who can approve?" disclosure in plain
 *         sentences, written from the kernel's lists; the card's own sentence no longer carries them;
 *   AA-6  ONE decision: the video library's door and the Studio's catalog ask the same kernel function (decideVideoScriptApproval),
 *         and its answer equals the door's for every seat of the fixture.
 *
 * Every NEGATIVE check is red on the start commit (8db4dd7a3) and green after, and holds its own POSITIVE CONTROL.
 *
 * DRIVES THE REAL READER AND DOORS over the in-memory database (scripts/in-memory-supabase.ts) seeded from the capture fixture
 * (scripts/preview/fixtures.ts buildFixtures — read only), loaded from W159AA_ROOT (default: this tree).
 * SEAMS (installed before any product module loads; never a product edit): server-only, next/cache, next/headers; the supabase
 * clients (the in-memory database, a session seat); lib/kernel/action-ledger.ts (recorded, the action's body runs);
 * lib/kernel/compliance-ledger.ts (counted); the model, the provider and the Command Center executors (counted stand-ins, never
 * reached by these cases). SIMULATED: no live database, no row security, no CHECK or FK.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave159-aa-guard.ts
 * Red at base:  W159AA_ROOT=<export of the start commit> NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave159-aa-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL, fileURLToPath } from "node:url"
import { join, relative } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT: string = process.env.W159AA_ROOT || process.cwd()
const AT_BASE: boolean = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${J(detail).slice(0, 1600)}`}`) }
}
const J = (v: unknown): string => { try { return typeof v === "string" ? v : JSON.stringify(v) } catch { return String(v) } }
const section = (s: string): void => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** Stripped source (CLAUDE.md §2: a tombstone is not a call site), literals kept. */
const code = (f: string): string => stripComments(raw(f))

// ── seams (the shape test:wave159-yf installs) ──────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__AA = { mem: null as MemClient | null, as: null as string | null, ledger: [] as Row[], hits: [] as string[], React: null as any }
const S = "globalThis.__AA"
const WITH_AUTH = `function withAuth(){ const db = ${S}.mem; return new Proxy(db, { get: (t, k) => k === "auth" ? { getUser: async () => ({ data: { user: ${S}.as ? { id: ${S}.as, email: null, user_metadata: {}, app_metadata: {} } : null }, error: null }), getSession: async () => ({ data: { session: null }, error: null }) } : t[k] }) }`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export const unstable_cache = (fn) => fn",
  "next/headers": "export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){}, delete(){}, toString(){ return '' } } } export async function headers(){ return new Map([['host','app.example.test'],['x-forwarded-proto','https']]) } export async function draftMode(){ return { isEnabled: false } }",
  "@supabase/supabase-js": `${WITH_AUTH} export function createClient(){ return withAuth() }`,
  // the component's Next-only imports (test:wave159-va stubs them the same way); never rendered here
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/marketing/studio'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
}
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/server.ts": `${WITH_AUTH} export async function createClient(){ return withAuth() } export { createClient as createServerClient }`,
}
const OVERRIDE: Record<string, string> = {
  "lib/kernel/action-ledger.ts": `export async function ledgerSessionAction(ctx, run){ ${S}.ledger.push({ via: "ledgerSessionAction", action: ctx && ctx.action, detail: ctx && ctx.detail }); return await run() } export async function withActionLedger(ctx, run){ ${S}.ledger.push({ via: "withActionLedger", action: ctx && ctx.action, detail: ctx && ctx.detail }); return await run() }`,
  "lib/kernel/compliance-ledger.ts": `export async function recordEgressComplianceDecision(){ ${S}.hits.push("recordEgressComplianceDecision"); return { recorded: true } }`,
}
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
const dataUrl = (c: string): string => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
/** tsconfig's paths: "@/components/*" is app/components first, then "@/*" (a .tsx resolves through tsx's own loader, so it is
 *  handed to `next` rather than short-circuited). */
const alias = (spec: string): string | null =>
  spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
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
    const a = spec.startsWith("@/") ? alias(spec) : null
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
const errOf = (r: any): string => String(r?.error ?? r?.reason ?? r?.__threw ?? "")

const SCRIPT_TITLE = "Three costs first-time buyers forget"
/** The hard fair-housing specimen test:wave159-yf and test:wave159-yl drive the door with (lib/video/script-compliance.ts finds it). */
const FAIR_HOUSING_SPECIMEN = "This home is perfect for Christian families only. No children allowed — adults only, please."
const CCC = "app/dashboard/marketing/studio/components/content-command-center.tsx"
const DOOR = "app/actions/video-generation.ts"
const KERNEL = "lib/kernel/approval-authority.ts"
const CATALOG = "lib/marketing/content-catalog.ts"
/** Which Command Center queue the panel's Approve of each catalog source writes through (lib/marketing/content-catalog.ts
 *  planContentAction / CATALOG_PIECE_KIND) — the door the story's button reaches. */
const CC_QUEUE: Record<string, string> = { newsletter_campaigns: "newsletter", blog_posts: "blog", podcast_episodes: "podcast", ad_creative_variations: "ad_creative", direct_mail_campaigns: "direct_mail" }

async function main(): Promise<void> {
  console.log(`\nwave159-aa-guard — the studio's approval card counts what this seat may decide, by each piece's own door (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const FX = await load("scripts/preview/fixtures.ts")
  const CAT = await load(CATALOG)
  const AUTH = await load(KERNEL)
  const CC = await load("app/actions/command-center.ts")
  const VG = await load(DOOR)
  G.__AA.React = await import("react")
  const C = await load(CCC)
  const seam = C?.contentCommandCenterProofSeam ?? {}
  const tallyOf = fn(seam, "approvalTally"), line = fn(seam, "decisionsEmptyLine"), sayOf = fn(seam, "storyDecision"), blockedOf = fn(seam, "storyBlocked")
  const P = FX?.PERSONAS ?? {}
  if (!fn(FX, "buildFixtures") || !P.agent) { check("the capture fixture loads", false, FX?.__err); return finish() }

  const world = (mutate?: (m: MemClient) => void): MemClient => { const m = memSupabase(FX.buildFixtures(), { uuidIds: true }); G.__AA.mem = m; G.__AA.as = null; G.__AA.ledger = []; mutate?.(m); return m }
  const as = (uid: string | null): void => { G.__AA.as = uid }
  /** The compliance officer's office leadership grant over the agent's office — how a multi-location admin gets offices
   *  (lib/kernel/resolve-user-office.ts resolveHierarchyScope; the fixture grants the office broker the same row). Without it the
   *  capture fixture's compliance officer is "multi-location admin without a leadership grant or office — own work only". */
  const officeGrant = (m: MemClient): void => {
    ;(m.tables.organization_members ??= []).push({ id: FX.fx("a4", 90), brokerage_id: P.compliance.brokerageId, user_id: P.compliance.userId, scope_kind: "location", location_id: P.agent.locationId, team_id: null, access_level: "leadership", source: "admin_grant", revoked_at: null, joined_at: new Date().toISOString() })
  }
  const flagScript = (m: MemClient): void => { for (const r of m.tables.video_scripts_library ?? []) if (r.title === SCRIPT_TITLE) r.script_content = `${SCRIPT_TITLE}. ${FAIR_HOUSING_SPECIMEN}` }
  /** The Studio's own read for a seat — the real reader (resolveCatalogViewer → readContentCatalog), its waiting pieces. */
  const studio = async (p: any, mutate?: (m: MemClient) => void): Promise<{ rows: any[]; err: string | null; seen?: unknown }> => {
    const m = world(mutate); as(p.userId)
    const resolve = fn(CAT, "resolveCatalogViewer"), read = fn(CAT, "readContentCatalog")
    if (!resolve || !read) return { rows: [], err: absent("readContentCatalog") }
    let v: any = null
    const out: any = await quiet(async () => { v = await resolve(m, { userId: p.userId, brokerageId: p.brokerageId, userType: p.userType }); return read(m, v, {}) })
    if (out?.__threw) return { rows: [], err: out.__threw }
    const all = (out?.rows ?? []) as any[]
    return { rows: all.filter((r) => r.lifecycle?.stage === "awaiting_approval"), err: null, seen: { scope: v?.scope?.kind, refusal: v?.refusal, agents: v?.memberAgentIds, rows: all.length, stages: all.map((r) => `${r.sourceType}:${r.lifecycle?.stage}`).slice(0, 30) } }
  }
  /** What the piece's REAL door does for this seat, on a fresh copy of the fixture: the panel's Approve (the Command Center card's
   *  door, approveAgentAction) for a marketing piece; the video library's updateScriptApprovalStatus for a script. */
  const doorApproves = async (p: any, row: any, mutate?: (m: MemClient) => void): Promise<{ wrote: boolean; said: string }> => {
    const m = world(mutate); as(p.userId)
    const st = () => (m.tables[row.sourceType] ?? []).find((x: Row) => x.id === row.sourceId)
    const before = J(st())
    if (row.sourceType === "video_scripts_library") {
      if (!fn(VG, "updateScriptApprovalStatus")) return { wrote: false, said: absent("updateScriptApprovalStatus") }
      const r: any = await quiet(() => VG.updateScriptApprovalStatus(row.sourceId, "", "approved"))
      return { wrote: !r?.__threw && st()?.approval_status === "approved", said: errOf(r) }
    }
    const queue = CC_QUEUE[row.sourceType]
    if (!queue || !fn(CC, "approveAgentAction")) return { wrote: false, said: queue ? absent("approveAgentAction") : `no panel door for ${row.sourceType}` }
    const r: any = await quiet(() => CC.approveAgentAction({ queue, actionId: row.sourceId }))
    return { wrote: r?.ok === true && J(st()) !== before, said: errOf(r) }
  }
  const tally = (rows: any[], queue: Set<string> | null | undefined = new Set()) => (tallyOf ? tallyOf(rows, queue) : null)

  // ═══ AA-1 — the agent ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("AA-1 · the agent (Jordan Reyes): every waiting piece is theirs, and the card says where each is decided")
  const ag = await studio(P.agent)
  const agT = tally(ag.rows)
  const agLine = line && agT ? line(ag.rows.length, agT.yours, agT.elsewhere, agT.where) : null
  const agDoors: Array<{ title: string; source: string; mine: boolean | null; door: boolean; said: string }> = []
  for (const r of ag.rows) { const d = await doorApproves(P.agent, r); agDoors.push({ title: r.title, source: r.sourceType, mine: r.decision ? r.decision.mine : null, door: d.wrote, said: d.said }) }
  console.log(`  · the agent's waiting pieces: ${J(agDoors.map((d) => `${d.source}: ${d.title} → door ${d.door ? "approves" : `refuses (${d.said.slice(0, 80)})`}`))}`)
  check("AA-1 NEGATIVE (red at base) — for the agent, all three waiting pieces are counted theirs — two in Approvals, the video script in the video library by name — and the line says so: \"3 pieces are waiting for your approval — 2 in Approvals and 1 in the video library (“Three costs first-time buyers forget”).\" — never \"2 are yours to decide\" beside their own script",
    !ag.err && ag.rows.length === 3 && ag.rows.every((r) => !!r.decision) && agT?.yours === 3 && agT?.where?.approvals === 2 && agT?.where?.story === 0 && J(agT?.where?.videoLibrary) === J([SCRIPT_TITLE])
      && agLine === `3 pieces are waiting for your approval — 2 in Approvals and 1 in the video library (“${SCRIPT_TITLE}”).` && !/yours to decide|The other one/.test(agLine ?? ""),
    { err: ag.err, rows: ag.rows.map((r) => [r.sourceType, r.title, r.decision ?? "NO DECISION"]), tally: agT ?? absent("approvalTally"), line: agLine })
  check("AA-1 NEGATIVE (red at base) — that count IS the doors' answer: each of the agent's three pieces is approved by its own real door for the agent (the panel's Approve for the newsletter and the ad, the video library for the script), and the count is the same whether the Approvals queue was read empty, not read, or could not be read — it does not come from that list",
    agDoors.length === 3 && agDoors.every((d) => d.door && d.mine === true) && !!agT && J(tally(ag.rows, undefined)) === J(agT) && J(tally(ag.rows, null)) === J(agT), agDoors)
  // POSITIVE CONTROL: the base reading (the queue's count, the script as someone else's) is what the finder rejects
  check("AA-1 POSITIVE CONTROL — the start commit's reading of the same card is the one the check above refuses (\"2 are yours to decide\" naming the agent's own script as decided by \"its agent\")",
    /yours to decide|The other one/.test(`3 pieces are awaiting approval — 2 are yours to decide. The other one, “${SCRIPT_TITLE}”, is a video script: its agent approves it in the video library`))

  // ═══ AA-2 — the team lead and the compliance officer ═══════════════════════════════════════════════════════════════════
  section("AA-2 · the team lead (Priya Nandakumar) and the compliance officer (Grace Halvorsen): the count is the doors' answer for each")
  const per: Record<string, unknown> = {}
  for (const key of ["teamLead", "compliance"] as const) {
    const p = P[key]
    const grant = key === "compliance" ? officeGrant : undefined
    const s = await studio(p, grant)
    const t = tally(s.rows)
    const doors: Array<{ title: string; source: string; places: unknown; door: boolean; said: string }> = []
    for (const r of s.rows) { const d = await doorApproves(p, r, grant); doors.push({ title: r.title, source: r.sourceType, places: r.decision?.mine ? r.decision.places : r.decision ?? null, door: d.wrote, said: d.said }) }
    per[key] = { rows: s.rows.length, tally: t, doors, line: line && t ? line(s.rows.length, t.yours, t.elsewhere, t.where) : null, err: s.err, seen: s.seen }
  }
  const tl = per.teamLead as any, co = per.compliance as any
  const coBare = await studio(P.compliance)
  const coBareT = tally(coBare.rows)
  // RULE MOVED BY THE OWNER (2026-12-28: "a compliance officer role should have grants to the brokerages marketing studio"). This
  // check pinned the reading the owner then replaced — the grant-less compliance officer saw only their own work. The rule now: the
  // compliance seat holds the brokerage's marketing without a grant row (lib/marketing/content-catalog.ts resolveCatalogViewer,
  // lib/kernel/approval-authority.ts decideMarketingApproval). The narrowing it used to prove is proved on a seat that keeps it.
  const cedar = P.agentCedar ? await studio(P.agentCedar) : null
  check("AA-2 POSITIVE CONTROL — the one scope rule still narrows: the Cedar Hills office's agent (no grant) sees none of the Harbor agent's waiting pieces (own work only) and the card claims nothing",
    !!cedar && !cedar.err && cedar.rows.length === 0 && (cedar.seen as any)?.scope === "agent" && !!line && line(0, 0, 0, tally([])?.where) === "Nothing is waiting on your decision.", cedar?.seen ?? "no agentCedar persona")
  check("AA-2 NEGATIVE (owner, 2026-12-28) — the capture fixture's compliance officer holds NO office grant on a two-office tenant and the Studio still shows the brokerage's marketing: scope brokerage, the same waiting pieces and the same count as a compliance officer WITH an office grant over the agent's office",
    !coBare.err && (coBare.seen as any)?.scope === "brokerage" && coBare.rows.length >= 3 && J(coBare.rows.map((r) => r.sourceId).sort()) === J(((await studio(P.compliance, officeGrant)).rows).map((r: any) => r.sourceId).sort())
      && J(coBareT) === J(co.tally), { seen: coBare.seen, tally: coBareT, withGrant: co.tally })
  check("AA-2 NEGATIVE (red at base) — the team lead over the agent's team: every waiting piece of the team is counted theirs, each where its door decides it, and each of those doors approves it for the team lead",
    !tl.err && tl.rows >= 3 && tl.tally?.yours === tl.rows && tl.doors.every((d: any) => d.door) && tl.tally?.where?.videoLibrary?.includes(SCRIPT_TITLE) && /^\d+ pieces are waiting for your approval — /.test(tl.line ?? ""), tl)
  const coNl = co.doors.find((d: any) => d.source === "newsletter_campaigns"), coScript = co.doors.find((d: any) => d.source === "video_scripts_library")
  const pointer = fn(AUTH, "complianceDecisionPointer") ? AUTH.complianceDecisionPointer("newsletter") : null
  check("AA-2 NEGATIVE (red at base) — the compliance officer with an office grant over the agent's office: the newsletter and the ad are counted theirs ON THE APPROVALS PAGE (the panel's door refuses them, in the kernel's own pointer to that page), the script theirs in the video library (whose door approves it for them); the line counts all of them",
    !co.err && co.rows >= 3 && co.tally?.yours === co.rows && J(coNl?.places) === J(["approvals"]) && !coNl?.door && coNl?.said === pointer
      && J(coScript?.places) === J(["video_library"]) && coScript?.door === true && co.tally?.where?.approvals === co.rows - 1 && /^\d+ pieces are waiting for your approval — \d+ in Approvals and 1 in the video library/.test(co.line ?? ""), { co, pointer })

  // ═══ AA-3 — the count follows the door both ways ═══════════════════════════════════════════════════════════════════════
  section("AA-3 · a script whose words carry a hard fair-housing finding: not the agent's (the door refuses, in the story's words), still the team lead's")
  {
    const fh = await studio(P.agent, flagScript)
    const t = tally(fh.rows)
    const script = fh.rows.find((r) => r.sourceType === "video_scripts_library")
    const door = script ? await doorApproves(P.agent, script, flagScript) : { wrote: true, said: "" }
    const story = sayOf && script ? sayOf(script, new Set()) : null
    const flagLine = line && t ? line(fh.rows.length, t.yours, t.elsewhere, t.where) : null
    check("AA-3 POSITIVE CONTROL (red at base) — the agent's flagged script is NOT counted theirs: the card says \"3 pieces are awaiting approval — 2 are yours to decide: 2 in Approvals. The other one, “…”, is someone else's to decide.\", its story says the door's own refusal, and the door refuses with exactly those words",
      !!script && script.decision?.mine === false && t?.yours === 2 && !door.wrote && door.said.length > 0 && script.decision?.reason === door.said && story?.kind === "elsewhere" && story?.text === door.said
        && flagLine === `3 pieces are awaiting approval — 2 are yours to decide: 2 in Approvals. The other one, “${SCRIPT_TITLE}”, is someone else's to decide.`, { decision: script?.decision, door, story, flagLine })
    const tlFh = await studio(P.teamLead, flagScript)
    const tlScript = tlFh.rows.find((r) => r.sourceType === "video_scripts_library")
    const tlDoor = tlScript ? await doorApproves(P.teamLead, tlScript, flagScript) : { wrote: false, said: "no row" }
    check("AA-3 POSITIVE CONTROL (red at base) — the same flagged script IS the team lead's (someone over its agent): counted theirs in the video library, and the door approves it for them",
      tlScript?.decision?.mine === true && J(tlScript?.decision?.places) === J(["video_library"]) && tlDoor.wrote, { decision: tlScript?.decision, tlDoor })
  }

  // ═══ AA-4 — the story's line is true ═══════════════════════════════════════════════════════════════════════════════════
  section("AA-4 · the story says where the viewer decides it — \"here or in Approvals\" only above the door's own working buttons")
  {
    const nl = ag.rows.find((r) => r.sourceType === "newsletter_campaigns")
    const said = sayOf && nl ? sayOf(nl, new Set()) : null
    const approve = (nl?.actions ?? []).find((a: any) => a.kind === "approve")
    const door = nl ? await doorApproves(P.agent, nl) : { wrote: false, said: "no row" }
    check("AA-4 NEGATIVE (red at base) — the agent's newsletter story says \"You can decide this here or in Approvals.\" (with the Approvals link) above its Approve and Reject, and that Approve's door writes the approval for the agent — the line is true",
      said?.kind === "here_or_approvals" && said?.text === "You can decide this here or in Approvals." && said?.link?.href === "/approvals" && approve?.writer === "approve_queue"
        && (nl?.actions ?? []).some((a: any) => a.kind === "reject") && door.wrote, { said, actions: nl?.actions, door })
    const coRows = (await studio(P.compliance, officeGrant)).rows
    const coNlRow = coRows.find((r) => r.sourceType === "newsletter_campaigns")
    const coSaid = sayOf && coNlRow ? sayOf(coNlRow, new Set()) : null
    const coBlocked = blockedOf && coNlRow ? blockedOf(coNlRow, new Set()) : null
    check("AA-4 POSITIVE CONTROL (red at base) — where the panel offers no Approve (the compliance officer's newsletter) the story says \"You decide this in Approvals.\" and does not also list the panel's refusal; the agent's script says \"You decide this in the video library.\" with a link to the library, a page that exists",
      !!coNlRow && !(coNlRow.actions ?? []).some((a: any) => a.kind === "approve") && coSaid?.text === "You decide this in Approvals." && coSaid?.link?.href === "/approvals" && Array.isArray(coBlocked) && !coBlocked.some((b: any) => b.kind === "approve")
        && (() => { const s = ag.rows.find((r) => r.sourceType === "video_scripts_library"); const w = sayOf && s ? sayOf(s, new Set()) : null; return w?.text === "You decide this in the video library." && w?.link?.href === "/dashboard/videos/library" && existsSync(join(ROOT, "app/dashboard/videos/library/page.tsx")) })(),
      { coSaid, coBlocked, actions: coNlRow?.actions })
    const ccc = code(CCC)
    const OLD = /It is in your approval queue — you decide it there\./
    check("AA-4 NEGATIVE (red at base) — the story draws that line from storyDecision (one decision with the card), and the sentence that sat above the working buttons is gone from the component; the card's next-step row links the video library when a script is the viewer's",
      /const said = selected \? storyDecision\(selected, queueIds \?\? null\) : null/.test(ccc) && /\{said\.text\}/.test(ccc) && !OLD.test(ccc)
        && /const tally = approvalTally\(shown, queueIds\)/.test(ccc) && /\{tally\.where\.videoLibrary\.length \? \(\s*<a href=\{VIDEO_LIBRARY_HREF\} data-ccc-video-library=""/.test(ccc) && /const VIDEO_LIBRARY_HREF = "\/dashboard\/videos\/library"/.test(ccc))
    check("AA-4 POSITIVE CONTROL — the old-sentence finder sees it in the start commit's story", OLD.test(`<p className="text-sm" data-ccc-story-queue="">\n  It is in your approval queue — you decide it there.{" "}`))
  }

  // ═══ AA-5 — the rules behind "Who can approve?" ══════════════════════════════════════════════════════════════════════════
  section("AA-5 · who else can approve, the fair-housing exception included, in plain sentences behind \"Who can approve?\"")
  {
    const rule = typeof seam.APPROVAL_RULE_LINE === "string" ? seam.APPROVAL_RULE_LINE : ""
    const sentences: string[] = String(rule).split(/(?<=\.)\s+/).filter(Boolean)
    const NOUN: Record<string, string> = { newsletter: "newsletter", blog: "blog post", podcast: "podcast episode", direct_mail: "mailer", ad_creative: "ad" }
    const kinds: string[] = Array.isArray(AUTH?.CONTENT_PIECE_KINDS) ? [...AUTH.CONTENT_PIECE_KINDS] : []
    const listed = fn(AUTH, "approvalsPageListsPiece")
    const coSentence = sentences.find((x) => /compliance officer/i.test(x)) ?? ""
    const kindsTrue = !!listed && kinds.length === 5 && kinds.every((k) => (listed(k) ? new RegExp(`\\b${NOUN[k]}\\b`).test(coSentence) : !new RegExp(`\\b${NOUN[k]}\\b`).test(coSentence)))
    const fhSentence = sentences.find((x) => /fair-housing/.test(x)) ?? ""
    check("AA-5 NEGATIVE (red at base) — the disclosure says each rule as its own plain sentence: the agent and the team lead or broker over them; the compliance officer on the Approvals page for exactly the kinds that page lists (the kernel's approvalsPageListsPiece) and a video script in the video library; a script whose words carry a fair-housing problem goes to someone over its agent, or its agent changes the flagged wording; the first decision and the publication policy",
      sentences.length >= 4 && sentences.every((x) => x.length <= 200 && /\.$/.test(x)) && /agent who made a piece can approve it/.test(rule) && /team lead or broker over that agent/.test(rule)
        && kindsTrue && /on the Approvals page/.test(coSentence) && /a video script in the video library/.test(coSentence)
        && /fair-housing problem goes to someone over its agent/.test(fhSentence) && /changes the flagged wording and approves the new version/.test(fhSentence) && /first decision counts/.test(rule) && /publication policy/.test(rule),
      { sentences, coSentence, kinds })
    const decider = fn(seam, "elsewhereDecider")
    const scriptWords = decider ? decider({ sourceType: "video_scripts_library" }) : null
    const RULES = /fair-housing|team lead|compliance officer|broker over/
    check("AA-5 NEGATIVE (red at base) — the card's own sentence no longer carries those rules: a script it names says only where it is decided (the video library), and a piece its door refuses the viewer is \"someone else's to decide\" — the rules wait behind \"Who can approve?\"",
      typeof scriptWords === "string" && /video library/.test(scriptWords) && !RULES.test(scriptWords) && !!tallyOf
        && tallyOf([{ title: "x", sourceType: "newsletter_campaigns", sourceId: "x", lifecycle: { stage: "awaiting_approval" }, decision: { mine: false, reason: "r" } }], new Set()).elsewhere[0]?.decider === "is someone else's to decide"
        && /\{awaitingShown > 0 \? <details[^>]*><summary[^>]*>[^]*?Who can approve\?<\/summary><p[^>]*data-ccc-approval-rule="">\{APPROVAL_RULE_LINE\}<\/p><\/details> : null\}/.test(code(CCC)), scriptWords)
    check("AA-5 POSITIVE CONTROL — the rules finder sees them in the start commit's card sentence",
      RULES.test("is a video script: its agent approves it in the video library, and so can a team lead or broker over that agent, or the compliance officer — someone over the agent when its words carry a fair-housing problem"))
  }

  // ═══ AA-6 — ONE decision for a video script ═══════════════════════════════════════════════════════════════════════════
  section("AA-6 · the video library's door and the Studio's catalog ask ONE kernel function, and it answers as the door does")
  {
    const door = code(DOOR)
    const at = door.indexOf("export async function updateScriptApprovalStatus")
    const body = at < 0 ? "" : door.slice(at, door.indexOf("\nexport ", at + 10))
    const inline = (s: string) => /assertOverseesAgentWork\(|isAdminOrBroker\(|scriptSelfApprovalVerdict\(/.test(s)
    check("AA-6 NEGATIVE (red at base) — the door asks decideVideoScriptApproval and throws its refusal, holding no copy of the reach rule, the role gate or the writer rule of its own; the catalog asks the same function for every waiting script",
      /authority\.decideVideoScriptApproval\(supabase, \{/.test(body) && /if \(!decided\.ok\) throw new Error\(decided\.reason\)/.test(body) && !inline(body)
        && /decideVideoScriptApproval\(db as never, \{/.test(code(CATALOG)) && /export async function decideVideoScriptApproval\(/.test(code(KERNEL)), body.slice(0, 200))
    check("AA-6 POSITIVE CONTROL — the inline-copy finder sees the start commit's door steps", inline(`const reach = await assertOverseesAgentWork(supabase, { userId }, owner, "script")\nif (!isAdminOrBroker({ user_type: callerType })) {`))
    const decide = fn(AUTH, "decideVideoScriptApproval")
    const rows: unknown[] = []
    let agree = !!decide
    for (const [key, flagged] of [["agent", false], ["agent", true], ["agentCedar", false], ["teamLead", true], ["compliance", false], ["officeBroker", false], ["owner", false]] as const) {
      const p = P[key]
      if (!p || !decide) { agree = false; continue }
      const mut = flagged ? flagScript : undefined
      const m = world(mut)
      const script = (m.tables.video_scripts_library ?? []).find((r: Row) => r.title === SCRIPT_TITLE)
      const { scriptHardFairHousingFlags } = await load("lib/video/script-compliance.ts")
      const d: any = await quiet(() => decide(m, { brokerageId: p.brokerageId, viewer: { userId: p.userId, userType: p.userType }, script: { agentId: script?.agent_id ?? null, createdBy: script?.created_by ?? null },
        hardFairHousingFlags: scriptHardFairHousingFlags(String(script?.script_content ?? "")), decision: "approve" }))
      const dr = await doorApproves(p, { sourceType: "video_scripts_library", sourceId: script?.id }, mut)
      const same = d?.ok === dr.wrote && (d?.ok || d?.reason === dr.said)
      if (!same) agree = false
      rows.push({ seat: key, flagged, fn: d?.ok === true ? true : (d?.reason ?? d?.__threw ?? null), door: dr.wrote || dr.said })
    }
    const seen = rows as Array<{ fn: unknown; door: unknown }>
    check("AA-6 NEGATIVE (red at base) — for every seat of the fixture (the agent, the agent with a flagged script, an agent of the other office, the team lead with the flagged script, the compliance officer, the office broker, the owner) the function's answer IS the door's: approved where it approves, the same refusal word for word where it refuses. POSITIVE CONTROL: both outcomes occur",
      agree && seen.some((r) => r.fn === true) && seen.some((r) => typeof r.fn === "string" && r.fn !== "true"), rows)
  }
  finish()
}

function finish(): void {
  console.log(`\nBLIND SPOTS: the in-memory database runs no row security, CHECK or FK; the component is driven through its pure helpers and read as stripped source, never rendered in a browser; the compliance officer's Approvals-page decision also needs a current compliance grant (lib/auth/agent-work-oversight.ts withComplianceWrite), which this screen does not read — its place is the kernel's own pointer (complianceDecisionPointer); a piece whose door this screen asks no rule of (a social post, a video render, a clip) is still counted from the viewer's Approvals queue; the compliance officer's office grant in AA-2 is seeded here (the capture fixture holds none for that seat).`)
  console.log(`\n${failed === 0 ? "WAVE159_AA_PASS" : "WAVE159_AA_FAIL"} — ${passed} passed, ${failed} failed${AT_BASE ? " (BASE tree)" : ""}`)
  if (fails.length) console.log(`  failed: ${fails.join(" | ")}`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_AA_FAIL — the guard itself threw"); process.exit(1) })
