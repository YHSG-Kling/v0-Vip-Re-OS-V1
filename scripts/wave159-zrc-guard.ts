#!/usr/bin/env tsx
/**
 * scripts/wave159-zrc-guard.ts — test:wave159-zrc · WAVE 159 · ROUND Z · REVIEW REPAIRS · LANE ZRC (findings C2, C3, C4, C6, C7, C8).
 *
 * WHAT IT PROVES, through the REAL product code (never a copy of it), one POSITIVE and one NEGATIVE per finding:
 *   C2  the design studio's conflict MERGE BASE survives a second refusal. A merge or keep-mine save that meets ANOTHER newer save
 *       moves only "theirs"; the base stays the common ancestor this tab's edit started from. DRIVEN: the editor's own pure
 *       mergeForConflict / conflictAfterRefusal over a three-revision fixture (base → their first save → their second save, and
 *       this tab's unsaved edit) — the second merge keeps BOTH editors' changes. Positive control: the base the old code chose (the
 *       previous "theirs") really does drop the other tab's first-round changes in this fixture.
 *   C4  a version RESTORE that meets a newer save opens no merge: it offers "Load the latest save" and "Load latest, then restore"
 *       (reload, then restore that version again) — never Keep mine / Merge and save, which would save the pre-restore copy over the
 *       other save and restore nothing. DRIVEN (restoreConflict / conflictChoices) + the wiring in stripped source.
 *   C7  the caret and the slider take the PLATFORM token (caret-vip-champagne, accent-vip-champagne), not a hex. DRIVEN: the real
 *       Tailwind 4 compiler over app/globals.css, fed the candidates the real oxide scanner finds in the editor — the compiled
 *       caret-color / accent-color are var(--vip-champagne), and no hex reaches either property.
 *   C8  every radio group in the editor (Seg, the swatches, the blend modes, the icons) is ONE tab stop with arrow keys that move
 *       and choose, and the key never also nudges the selected layer. DRIVEN: Seg and Swatches rendered (renderToStaticMarkup —
 *       exactly one tabindex="0" per group, on the checked option) and radioKeyDown driven with fixture key events.
 *   C3  the Command Center's decision card words a door answer BY ITS STATUS: refused vs failed vs did-not-go-ahead, reading the
 *       reason where each path puts it (res.error, else res.result.error / res.result.reason). DRIVEN: the REAL door
 *       (app/actions/command-center.ts approveAgentAction / rejectAgentAction) over the in-memory database — a client message whose
 *       send FAILED, a scoped action the executor SKIPPED (ok, but nothing went ahead), a stale and a cross-tenant item REFUSED —
 *       each answer fed to the card's own decisionOutcomeOf. Positive control: the old card logic (ok → "Approved", else
 *       res.error ?? a generic line) reproduces both defects on these exact answers.
 *   C6  the coaching page COUNTS the buyer cards the coaching door refused and says "N buyers could not be read" — no name, no id —
 *       and never "No active buyers in pipeline" when buyers exist but could not be read. DRIVEN: the REAL page (CoachingPage) over
 *       the in-memory database with the coaching door answering per contact, its element tree read and rendered.
 *   C9  (wave 159 round QZ, lane SC1 — the round-QZ capture: "/dashboard/coaching — every width shows an error page"; the cause was
 *       getSellerCoaching → generateTextRouted throwing "AI_GATEWAY_API_KEY is not configured" out of the page, repaired by lane FR-C
 *       with no regression check) coaching with NO AI provider makes no model call and does not throw. DRIVEN: the REAL seller and
 *       buyer engines over the in-memory database with the counted model seam — a miss answers the static playbook (ai_generated
 *       false), a stale row is served as it stands, model calls 0; the REAL page with the REAL seller engine renders its seller card
 *       and its one AI-off line; a seller playbook that throws is counted, never the page. Positive control: with a provider set the
 *       same misses DO reach the model seam, and the throwing fixture really throws.
 *
 * SEAMS, installed before any product module loads (the shape of scripts/wave159-zc-guard.ts): server-only, next/cache,
 * next/headers, next/link, next/navigation; lib/supabase/{server,service,client} → the in-memory client; lib/teams/team-scope; the
 * model, the dispatcher, the action-ledger reservation and the compliance ledger (counted, never reached for real);
 * approveClientMessage / rejectClientMessage and the marketing executor (answers set per check); every OTHER server-action module
 * is an inert stub (the door under test is the real one). For the coaching PAGE only (the importer is checked): getAgentContext,
 * the coaching loop's reads, the seller coaching generator and the buyer coaching door are fixtures. SIMULATED: no live database,
 * no row security, no provider, no model. Fixed values only — nothing reads the wall clock — and nothing is written inside the
 * repository (the headless render, when run, writes under os.tmpdir() / the lane scratchpad, never here).
 *
 * BLIND SPOTS (published beside the numbers, CLAUDE.md §2):
 *   · C2/C4/C8 drive the editor's PURE rules and two of its controls; the dialog itself is a stateful client component and is not
 *     rendered here (the lane's headless screenshots LOOK at it; this guard holds the wiring by stripped-source scans).
 *   · C3 drives the door's client-message and scoped-executor paths; the social, content-source and held-send paths are covered by
 *     the same pure decisionOutcomeOf on their answer SHAPES (read from the door's source), not driven end to end here.
 *   · C7 compiles the editor's candidates against app/globals.css only — a hex written as an inline style is not a utility and is
 *     not judged (the editor's inline hex values are tenant brand-colour fallbacks, not platform chrome).
 *   · C6 renders the server page to static markup: the client component's effects (and its later fetches) do not run.
 *
 * Red at base:  W159ZRC_ROOT=<pre-repair tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zrc-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zrc-guard.ts
 * Last line:    WAVE159_ZRC_PASS | WAVE159_ZRC_FAIL
 */
import { registerHooks, createRequire } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname, resolve } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159ZRC_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 80)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))               // strings kept (JSX attribute values, labels)
const calls = (f: string) => blankStrings(stripComments(raw(f))) // strings blanked (a quoted name is not code)

const EDITOR = "app/dashboard/marketing/studio/components/design-studio-editor.tsx"
const CC_CLIENT = "app/dashboard/admin/command-center/command-center-client.tsx"
const COACH_PAGE = "app/dashboard/coaching/page.tsx"
const DOOR = "app/actions/command-center.ts"

// ── seams ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__ZRC = {
  mem: null as MemClient | null, seat: null as string | null, React: null as any, model: 0, dispatch: 0, compliance: 0,
  acm: [] as unknown[][], rcm: [] as unknown[][], exec: [] as unknown[][],
  acmAnswer: { status: "sent", result: {} } as unknown, execAnswer: { status: "succeeded", result: {} } as unknown,
  ctx: { agentId: null as string | null, brokerageId: null as string | null }, buyer: (_i: unknown) => ({ success: false, error: "unset" }) as unknown,
  seller: (..._a: unknown[]) => ({ coaching_headline: "Seller coaching", suggested_talking_points: [], common_objections: [], next_action_prompt: "", success_signals: [], risk_signals: [] }) as unknown,
}
const Z = G.__ZRC
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const S = "globalThis.__ZRC"
/** `export * from <the real module>` + these overrides (a local export wins over the star). */
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": `export async function createClient(){ return ${S}.mem }; export async function createServerClient(){ return ${S}.mem }`,
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/client.ts": `export const createClient = () => ${S}.mem`,
  "lib/teams/team-scope.ts": `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${S}.model++; return { text: "{}" } }; export async function generateObjectRouted(){ ${S}.model++; return { object: {} } }; export async function streamTextRouted(){ ${S}.model++; return { textStream: (async function*(){ yield "x" })() } }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${S}.model++; return { data: null } }; export async function generateAIText(){ ${S}.model++; return { text: "stub" } }; export async function generateChatResponse(){ ${S}.model++; return { text: "stub" } }; export async function generateAIObject(){ ${S}.model++; return { success: true, object: {} } }`,
  "lib/providers/dispatch.ts": `export async function dispatchEmail(){ ${S}.dispatch++; return { ok: false, error: "fixture: no provider" } }; export async function dispatchSms(){ ${S}.dispatch++; return { ok: false, error: "fixture: no provider" } }`,
  "lib/kernel/action-ledger.ts": `export async function ledgerSessionAction(spec, fn){ return await fn() }`,
  "lib/kernel/compliance-ledger.ts": `export async function recordEgressComplianceDecision(){ ${S}.compliance++; return { recorded: true } }`,
  "lib/agents/agent-client-messages.ts": `export async function approveClientMessage(...a){ ${S}.acm.push(a); return ${S}.acmAnswer }; export async function rejectClientMessage(...a){ ${S}.rcm.push(a); return { ok: true } }`,
  "lib/agents/marketing-agent-actions.ts": `export async function executeAction(...a){ ${S}.exec.push(a); return ${S}.execAnswer }`,
}
/** For the coaching PAGE's own imports only (the importer is checked, so no other module is handed these). */
const PAGE_SEAMS: Record<string, string> = {
  "@/lib/identity/get-agent-context": `export async function getAgentContext(){ return { ...${S}.ctx } }`,
  "@/lib/kernel/agent-coaching": `export async function getAgentWeeklyReport(){ return null }; export async function listMyCoachingMoments(){ return [] }; export async function listClientsSharedWithMe(){ return [] }; export async function listTeamCoachingMoments(){ return { ok: true, teams: 0, rows: [] } }`,
  "@/lib/seller-coaching/coaching-generator": `export async function getSellerCoaching(...a){ return ${S}.seller(...a) }`,
  "@/app/actions/buyer-coaching": `export async function getBuyerCoaching(i){ return ${S}.buyer(i) }`,
  "@/app/actions/assistant": `export async function getCoachingTips(){ return { tips: [] } }`,
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect (fixture)') }; export function notFound(){ throw new Error('notFound (fixture)') }",
}
/** Every other server-action module: its exported names, as inert async refusals (the importing file only needs them to exist). */
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "fixture stub" })`).join("\n") || "export {}"
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
/** tsconfig's aliases: `@/components/*` is app/components first, then components/; every other `@/x` is the repo root. */
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (PAGE_SEAMS[spec] !== undefined && String(ctx?.parentURL ?? "").split("?")[0] === realUrl(COACH_PAGE)) return { url: dataUrl(PAGE_SEAMS[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && path !== realUrl(DOOR) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    return { url: dataUrl(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`), shortCircuit: true }
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
async function quiet<R>(f: () => Promise<R>): Promise<{ r: R | undefined; threw: string | null }> {
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return { r: await f(), threw: null } } catch (x) { return { r: undefined, threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}
/** What a person reads: the text nodes, plus the attributes a screen reader or a tooltip speaks. */
function visibleText(html: string): string {
  const attrs = [...html.matchAll(/\s(?:aria-label|title|alt|placeholder)="([^"]*)"/g)].map((m) => m[1]).join(" ")
  return (html.replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ") + " " + attrs).replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ")
}
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi
const LEAKS = (t: string) => ({ snake: [...t.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)].map((m) => m[0]), uuid: [...t.matchAll(UUID_RE)].map((m) => m[0]) })
const leakFree = (t: string) => { const l = LEAKS(t); return l.snake.length === 0 && l.uuid.length === 0 }

// ── the world (the ZC shape, cut down: two tenants, an owner in each, client messages and marketing actions) ──────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2), LA1 = id("2", 1), LB1 = id("2", 3), TA1 = id("3", 1), TB1 = id("3", 3)
const U_OWNA = id("a", 1), U_AGA1 = id("a", 7), U_OWNB = id("b", 1), U_AGB1 = id("b", 4)
const AGA1 = id("c", 3), AGB1 = id("c", 7)
const C_A1 = id("e", 1), C_B1 = id("e", 4)
const M_A1 = id("6", 1), M_B1 = id("6", 3)
const MK_OPEN = id("8", 1), MK_DONE = id("8", 2)
const T0 = "2026-11-30T12:00:00.000Z"
const BUYERS = [
  { id: id("d", 1), first: "Ann", last: "Archer" }, { id: id("d", 2), first: "Bob", last: "Baker" },
  { id: id("d", 3), first: "Cal", last: "Carter" }, { id: id("d", 4), first: "Dee", last: "Dawson" },
]

function fresh(opts: { refuse?: Record<string, string>; buyers?: typeof BUYERS } = {}): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, first_name: `F${uid.slice(-2)}`, last_name: "Fixture", email: `u${uid.slice(-2)}@example.test` })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const contact = (cid: string, b: string, agent_id: string, location_id: string, team_id: string, first: string, last = "Client", buyer_stage: string | null = null): Row =>
    ({ id: cid, contact_id: cid, brokerage_id: b, agent_id, location_id, team_id, first_name: first, last_name: last, buyer_stage, contact_persona: null, email: `${first.toLowerCase()}@example.test`, phone: "+15550000000", sms_opt_out: false, email_opt_out: false, deleted_at: null, created_at: T0, updated_at: T0 })
  const msg = (mid: string, b: string, contactId: string): Row =>
    ({ id: mid, brokerage_id: b, status: "proposed", channel: "email", recipient_contact_id: contactId, recipient_lead_id: null, entity_type: "contact", entity_id: contactId, audience: "seller", agent_kind: "deal_coordinator", subject: "Update", body: "Fixture body.", rationale: "Why now: the inspection response is due Friday.", proposed_at: T0, created_at: T0, managed_agent_session_id: null })
  const m = memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location", name: "Alder Realty" }, { id: BB, plan_tier: "multi_location", name: "Birch Homes" }],
    locations: [{ id: LA1, brokerage_id: BA, status: "active", managing_broker_user_id: null }, { id: LB1, brokerage_id: BB, status: "active", managing_broker_user_id: null }],
    teams: [{ id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: null, deleted_at: null }, { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: null, deleted_at: null }],
    users: [usr(U_OWNA, BA, "broker_owner"), usr(U_AGA1, BA, "agent", LA1, TA1), usr(U_OWNB, BB, "broker_owner"), usr(U_AGB1, BB, "agent", LB1, TB1)],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [ag(AGA1, U_AGA1, BA, TA1, LA1), ag(AGB1, U_AGB1, BB, TB1, LB1)],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], listings: [],
    contacts: [contact(C_A1, BA, AGA1, LA1, TA1, "Ann"), contact(C_B1, BB, AGB1, LB1, TB1, "Eve"),
      ...(opts.buyers ?? []).map((b) => contact(b.id, BA, AGA1, LA1, TA1, b.first, b.last, "touring"))],
    agent_client_messages: [msg(M_A1, BA, C_A1), msg(M_B1, BB, C_B1)],
    marketing_agent_actions: [{ id: MK_OPEN, brokerage_id: BA, status: "proposed" }, { id: MK_DONE, brokerage_id: BA, status: "approved" }],
    agent_action_ledger: [], proactive_interventions: [], smart_assistant_suggestions: [], learning_modules: [],
  }, { uuidIds: true, refuse: opts.refuse }) as any
  m.auth = { getUser: async () => ({ data: { user: Z.seat ? { id: Z.seat, email: "seat@example.test", user_metadata: {} } : null }, error: null }) }
  m.rpc = async () => ({ data: null, error: { message: "rpc not available (fixture)", code: "PGRST202" } })
  Z.mem = m; Z.acm = []; Z.rcm = []; Z.exec = []; Z.model = 0; Z.dispatch = 0; Z.compliance = 0
  return m as MemClient
}

// ── the C2 fixture: three revisions of one design and this tab's unsaved edit (no wall clock; layer ids are plain names) ───────
type Doc = any
const text = (id: string, name: string, words: string, y: number) => ({ id, kind: "text", name, x: 40, y, w: 400, h: 40, text: words, fontSize: 18, color: "ink" })
const shape = (id: string, name: string, fill: string, y: number) => ({ id, kind: "shape", name, shape: "rect", x: 40, y, w: 120, h: 60, fill })
function docOf(schema: string, layers: unknown[]): Doc {
  return { schema, artifactType: "flyer", size: "letter", title: "Open house flyer", pages: [{ id: "p1", name: "Front", background: "paper", layers }], bindings: { listingId: null }, template: null }
}

async function main() {
  console.log(`\nwave159-zrc-guard — round Z review repairs C2 · C4 · C7 · C8 (the design studio), C3 (the decision card), C6 (coaching) — modules from ${AT_BASE ? ROOT : "this tree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  Z.React = React; G.React = React
  const h = React.createElement
  const D = await load("lib/design-studio/design-document.ts")
  const ED = await load(EDITOR)
  const seam = ED?.designStudioEditorProofSeam ?? null
  check("the design document and the editor load (the editor's one server-action import is an inert stub)", !D.__err && !ED.__err && typeof D.mergeDesignDocuments === "function", { D: D.__err, ED: ED.__err })

  // ═══ C2 — the merge base after a second refusal ═════════════════════════════════════════════════════════════════════════
  section("C2 · a second refused merge keeps the common ancestor as its base, so the next merge keeps both editors' changes")
  const SCHEMA = String(D.DESIGN_SCHEMA ?? "design_document/v1")
  const B = docOf(SCHEMA, [text("A", "Alpha", "Open house Saturday", 40), shape("Bx", "Badge", "brand:primary", 120)])
  const M = docOf(SCHEMA, [text("A", "Alpha", "Open house Saturday and Sunday", 40), shape("Bx", "Badge", "brand:primary", 120), text("mineNew", "Price line", "Offered at a fair price", 260)])
  const T1 = docOf(SCHEMA, [text("A", "Alpha", "Open house Saturday", 40), shape("Bx", "Badge", "brand:accent", 120), text("theirsNew1", "Agent line", "Call Fixture Agent", 320)])
  const T2 = docOf(SCHEMA, [text("A", "Alpha", "Open house Saturday", 40), shape("Bx", "Badge", "brand:accent", 180), text("theirsNew1", "Agent line", "Call Fixture Agent", 320), text("theirsNew2", "Hours line", "Noon to three", 380)])
  /** All six edits: this tab's two (A's words, the price line) and the other tab's four (Bx's colour, its first-round line, Bx's
   *  move and its second-round line). */
  const keepsAll = (d: Doc) => {
    const L = new Map<string, any>((d?.pages?.[0]?.layers ?? []).map((l: any) => [l.id, l]))
    const got = { mineText: L.get("A")?.text === "Open house Saturday and Sunday", mineNew: L.has("mineNew"), theirsColour: L.get("Bx")?.fill === "brand:accent", theirsNew1: L.has("theirsNew1"), theirsMove: L.get("Bx")?.y === 180, theirsNew2: L.has("theirsNew2") }
    return { ok: Object.values(got).every(Boolean), got }
  }
  const cur = (rev: number, doc: Doc) => ({ revision: rev, doc, savedAt: null, savedByYou: false })
  // positive control: the base the OLD code put back after a refusal (base: theirs.doc — the previous "theirs", T1) really drops
  // the other tab's first-round work in this fixture, silently (no conflict is raised for it)
  const wrong = D.mergeDesignDocuments(T1, M, T2, () => "theirs")
  const wk = keepsAll(wrong.doc)
  check("C2 POSITIVE CONTROL · the fixture exhibits the defect: merging over the PREVIOUS theirs (the old refusal's base) drops Bx's new colour and the other tab's first-round line, with no conflict raised",
    !wk.got.theirsColour && !wk.got.theirsNew1 && wrong.conflicts.length === 0, { got: wk.got, conflicts: wrong.conflicts.length })
  const right = D.mergeDesignDocuments(B, M, T2, () => "theirs")
  check("C2 POSITIVE · merging over the true common ancestor keeps all six edits cleanly (the rule the repair must reach)", keepsAll(right.doc).ok && right.conflicts.length === 0, keepsAll(right.doc).got)
  if (!seam?.conflictAfterRefusal || !seam?.mergeForConflict) {
    check("C2 NEGATIVE · DRIVEN — conflict (base B, theirs r2) → a second refusal (theirs r3) → the editor's own merge keeps BOTH editors' changes", false, absent("designStudioEditorProofSeam.conflictAfterRefusal / mergeForConflict"))
  } else {
    const c0 = { current: cur(2, T1), base: B, startedFrom: 1, choices: {}, message: "This design changed elsewhere." }
    const first = seam.mergeForConflict(c0, M)
    const c1 = seam.conflictAfterRefusal(c0, cur(3, T2), "This design changed elsewhere (now revision 3).")
    const second = seam.mergeForConflict(c1, M)
    const k = keepsAll(second?.doc)
    check("C2 NEGATIVE · DRIVEN — conflict (base = revision 1, theirs = revision 2) → the merge save is refused by revision 3 → the editor's conflictAfterRefusal keeps base and startedFrom, moves only theirs, and its mergeForConflict keeps all six edits with no conflict",
      c1.base === B && c1.startedFrom === 1 && c1.current?.revision === 3 && !!first && k.ok && second?.conflicts.length === 0 && second?.choseMine === 0, { base: c1.base === B ? "ancestor" : "moved", startedFrom: c1.startedFrom, got: k.got, conflicts: second?.conflicts?.length })
  }
  {
    const ed = calls(EDITOR)
    const rc = ed.slice(ed.indexOf("const resolveConflict"), ed.indexOf("const resolveConflict") + 3200)
    const bad = (src: string) => /setConflict\(\{[^}]*base:\s*theirs\.doc/.test(src.replace(/\s+/g, " "))
    check("C2 NEGATIVE · wiring (stripped source) — resolveConflict's refusal branch hands the new save to conflictAfterRefusal and nothing sets base to the previous theirs (positive control: the old line is caught)",
      rc.length > 400 && /r\.conflict && r\.current\) \{ setConflict\(conflictAfterRefusal\(c, r\.current, r\.error\)\)/.test(rc.replace(/\s+/g, " ")) && !bad(ed) &&
        bad("if (r.conflict && r.current) { setConflict({ ...c, current: r.current, base: theirs.doc, startedFrom: theirs.revision, message: r.error }); return }"), { len: rc.length, bad: bad(ed) })
  }

  // ═══ C4 — a restore conflict is not a merge ═════════════════════════════════════════════════════════════════════════════
  section("C4 · a restore that meets a newer save offers 'Load latest, then restore' — never the merge buttons")
  if (!seam?.restoreConflict || !seam?.conflictChoices || !seam?.CHOICE_LABEL) {
    check("C4 POSITIVE · an ordinary save conflict still offers Reload theirs / Keep mine / Merge and save", false, absent("designStudioEditorProofSeam.conflictChoices"))
    check("C4 NEGATIVE · DRIVEN — a restore conflict offers only 'Load the latest save' and 'Load latest, then restore'", false, absent("designStudioEditorProofSeam.restoreConflict"))
  } else {
    const labels = (c: any) => seam.conflictChoices(c).map((k: string) => seam.CHOICE_LABEL[k])
    const save = { current: cur(5, T2), base: B, startedFrom: 4, choices: {}, message: "" }
    // PIN MOVED (wave 159 round QZ, lane WD): the button WORDS changed ("theirs / mine" → "other tab’s / this tab’s"); the rule is the
    // three choices and their order, each with a button word of its own kind
    check("C4 POSITIVE · an ordinary save conflict still offers reload / keep / merge (merge last, the primary)",
      JSON.stringify(seam.conflictChoices(save)) === JSON.stringify(["reload", "keep_mine", "merge"]) && /^Reload /.test(labels(save)[0]) && /^Keep /.test(labels(save)[1]) && labels(save)[2] === "Merge and save", labels(save))
    const rs = seam.restoreConflict(3, "Spring launch", 4, cur(5, T2), "This design changed elsewhere (now revision 5, you started from 4). Nothing was restored — look at the latest first.")
    const L = labels(rs)
    check("C4 NEGATIVE · DRIVEN — the editor's restoreConflict carries the version (3, “Spring launch”) and no merge base, and its choices are exactly 'Load the latest save' then 'Load latest, then restore' — no Keep mine, no Merge and save",
      rs.restore?.n === 3 && rs.restore?.name === "Spring launch" && rs.base === null && rs.startedFrom === 4 && JSON.stringify(L) === JSON.stringify(["Load the latest save", "Load latest, then restore"]) && !L.some((x: string) => /merge|keep mine/i.test(x)), { restore: rs.restore, base: rs.base, L })
  }
  {
    const ed = code(EDITOR)
    const dr = ed.slice(ed.indexOf("const doRestore"), ed.indexOf("const doApproval"))
    const rc = ed.slice(ed.indexOf("const resolveConflict"), ed.indexOf("const resolveConflict") + 1200)
    const oldRestore = (src: string) => /if \(r\.conflict\) \{[^}]*setConflict\(\{ current: r\.current \?\? null, base: baseDocRef\.current/.test(src.replace(/\s+/g, " "))
    const ok = dr.length > 200 && /setConflict\(restoreConflict\(n,/.test(dr) && !oldRestore(dr) &&
      /if \(c\.restore\) \{[\s\S]{0,400}await openDesign\(opened\.id\)[\s\S]{0,200}mode === "latest_then_restore"\) \{ await doRestore\(n\)/.test(rc) &&
      /conflictChoices\(conflict\)\.map\(/.test(ed) && !/resolveConflict\("merge"\)|resolveConflict\("keep_mine"\)/.test(ed)
    check("C4 NEGATIVE · wiring (stripped source) — doRestore's conflict branch builds restoreConflict (not a merge state), 'Load latest, then restore' reloads and then runs the SAME restore, and the dialog's buttons come only from conflictChoices (positive control: the old restore branch is caught)",
      ok && oldRestore("if (r.conflict) { conflictRef.current = true; setConflict({ current: r.current ?? null, base: baseDocRef.current, startedFrom: before, choices: {}, message: r.error }); setSaveState(\"conflict\"); return }"), { dr: dr.length, rc: rc.length })
  }

  // ═══ C7 — the platform token, compiled ══════════════════════════════════════════════════════════════════════════════════
  section("C7 · the caret and the slider compile to the platform champagne token (Tailwind 4 over app/globals.css), never a hex")
  {
    const req = createRequire(join(process.cwd(), "package.json"))
    const tw = req("tailwindcss"), { Scanner } = req("@tailwindcss/oxide")
    const NM = join(process.cwd(), "node_modules")
    const css = raw("app/globals.css")
    const compiler = async () => tw.compile(css, {
      base: join(ROOT, "app"),
      loadStylesheet: async (sid: string, base: string) => {
        const file = sid === "tailwindcss" ? join(NM, "tailwindcss/index.css") : sid === "tw-animate-css" ? join(NM, "tw-animate-css/dist/tw-animate.css") : resolve(base, sid)
        return { path: file, base: dirname(file), content: readFileSync(file, "utf8") }
      },
      loadModule: async () => { throw new Error("no plugin module in this fixture") },
    })
    const props = (out: string) => [...out.matchAll(/(caret-color|accent-color):\s*([^;]+);/g)].map((m) => `${m[1]}: ${m[2].trim()}`)
    const hexProps = (out: string) => props(out).filter((p) => /#[0-9a-f]{3,8}\b/i.test(p))
    const cands: string[] = new Scanner({}).getCandidatesWithPositions({ content: raw(EDITOR), extension: "tsx" }).map((c: any) => String(c.candidate))
    const built = (await compiler()).build([...new Set(cands)])
    const P = [...new Set(props(built))]
    const specimen = (await compiler()).build(["[caret-color:#C7A66B]", "accent-[#C7A66B]"])
    check("C7 POSITIVE CONTROL · the hex finder sees the old arbitrary values when compiled (a specimen of the two classes the review named)", hexProps(specimen).length === 2, props(specimen))
    check("C7 POSITIVE · the editor's compiled caret-color and accent-color are BOTH var(--vip-champagne) — the token app/globals.css defines (#c7a66b), so a theme change reaches them",
      P.includes("caret-color: var(--vip-champagne)") && P.includes("accent-color: var(--vip-champagne)") && /--vip-champagne:\s*#c7a66b/i.test(css), P)
    check("C7 NEGATIVE · no caret-color / accent-color the editor compiles is a hex, and no class names one (the scanner's candidates, then the compiler's output)",
      hexProps(built).length === 0 && !cands.some((c) => /^(?:\[caret-color:|accent-\[)#/i.test(c)) && cands.length > 300, { hex: hexProps(built), cands: cands.filter((c) => /C7A66B/i.test(c)) })
    if (seam?.Slider) {
      const html = renderToStaticMarkup(h(seam.Slider, { label: "Opacity", value: 80, min: 5, max: 100, step: 1, unit: "%", onChange: () => {} }))
      check("C7 POSITIVE · the Slider the editor renders carries accent-vip-champagne on its range input", /<input type="range"[^>]*class="[^"]*\baccent-vip-champagne\b/.test(html) && !/accent-\[#/i.test(html), html.slice(0, 300))
    } else check("C7 POSITIVE · the Slider the editor renders carries accent-vip-champagne on its range input", false, absent("designStudioEditorProofSeam.Slider"))
  }

  // ═══ C8 — one tab stop per radio group; the arrows move and choose ═══════════════════════════════════════════════════════
  section("C8 · the editor's radio groups: one tab stop, arrow keys that move and choose, and no nudge of the selected layer")
  if (!seam?.Seg || !seam?.Swatches || !seam?.radioKeyDown) {
    check("C8 POSITIVE · Seg renders as a radio group with ONE tab stop on the checked option", false, absent("designStudioEditorProofSeam.Seg"))
    check("C8 NEGATIVE · DRIVEN — the arrow keys move AND choose (wrapping), and the key never reaches the canvas's nudge", false, absent("designStudioEditorProofSeam.radioKeyDown"))
  } else {
    const stops = (html: string) => [...html.matchAll(/<(?:button|span)\b[^>]*role="radio"[^>]*>/g)].map((m) => ({ checked: /aria-checked="true"/.test(m[0]), tab: (m[0].match(/tabindex="(-?\d+)"/) ?? [])[1] ?? null }))
    const seg = stops(renderToStaticMarkup(h(seam.Seg, { label: "Text alignment", value: "center", options: [["left", "Left"], ["center", "Centre"], ["right", "Right"]], onChange: () => {} })))
    const segNone = stops(renderToStaticMarkup(h(seam.Seg, { label: "Keep", value: "neither", options: [["mine", "Yours"], ["theirs", "Theirs"]], onChange: () => {} })))
    const brand = { primary: "#0b3d5c", secondary: "#c2a060", accent: "#2f8f83", logoUrl: null, name: "Fixture Realty" }
    const swCustom = stops(renderToStaticMarkup(h(seam.Swatches, { label: "Fill", value: "#123456", brand, allowNone: true, onChange: () => {} })))
    const swNone = stops(renderToStaticMarkup(h(seam.Swatches, { label: "Outline", value: null, brand, allowNone: true, onChange: () => {} })))
    const one = (xs: Array<{ checked: boolean; tab: string | null }>, at: number) => xs.filter((x) => x.tab === "0").length === 1 && xs[at]?.tab === "0" && xs.every((x, i) => i === at || x.tab === "-1")
    check("C8 POSITIVE · Seg, rendered: exactly one tab stop (the checked option, tabindex 0), every other option tabindex -1; with nothing checked the FIRST option is the stop",
      seg.length === 3 && one(seg, 1) && seg[1].checked && segNone.length === 2 && one(segNone, 0), { seg, segNone })
    check("C8 POSITIVE · Swatches, rendered: one tab stop — the custom colour in use when one is, else the checked token or None (9 radios with None and a custom colour)",
      swCustom.length === 9 && one(swCustom, 8) && swNone.length === 8 && one(swNone, 0), { swCustom: swCustom.map((x) => x.tab).join(","), swNone: swNone.map((x) => x.tab).join(",") })
    const fire = (key: string, i: number, n: number) => {
      const focused: number[] = [], chosen: number[] = []
      let prevented = false, stopped = false
      const radios = Array.from({ length: n }, (_, k) => ({ focus: () => focused.push(k) }))
      const e = { key, preventDefault: () => { prevented = true }, stopPropagation: () => { stopped = true }, currentTarget: { closest: (sel: string) => (sel === '[role="radiogroup"]' ? { querySelectorAll: () => radios } : null) } }
      const handled = seam.radioKeyDown(e, i, n, (j: number) => chosen.push(j))
      return { handled, prevented, stopped, chosen: chosen[0] ?? null, focused: focused[0] ?? null }
    }
    const right = fire("ArrowRight", 2, 3), left = fire("ArrowLeft", 0, 3), down = fire("ArrowDown", 0, 3), up = fire("ArrowUp", 1, 3), home = fire("Home", 2, 3), end = fire("End", 0, 3), other = fire("a", 1, 3)
    check("C8 NEGATIVE · DRIVEN — radioKeyDown: Right/Down move to and CHOOSE the next option and Left/Up the previous, wrapping at both ends, Home/End jump; each is preventDefault + stopPropagation (so the canvas's arrow-nudge never fires) and focus follows; any other key is left alone",
      right.chosen === 0 && right.focused === 0 && left.chosen === 2 && down.chosen === 1 && up.chosen === 0 && home.chosen === 0 && end.chosen === 2 &&
        [right, left, down, up, home, end].every((x) => x.handled && x.prevented && x.stopped) && !other.handled && !other.stopped && other.chosen === null,
      { right, left, down, up, home, end, other })
  }
  {
    const ed = code(EDITOR)
    const radios = (src: string) => [...src.matchAll(/<(?:button|span)\b[^>]*?role="radio"[^>]*>/g)].map((m) => m[0])
    const unroved = (src: string) => radios(src).filter((t) => !/tabIndex=\{rovingStop\(/.test(t) || !/onKeyDown=\{/.test(t))
    const all = radios(ed)
    check(`C8 NEGATIVE · wiring (stripped source) — every one of the editor's ${all.length} role="radio" controls (Seg, the swatches with None and the custom colour, the blend modes, the icons) is roved (tabIndex={rovingStop(…)}) and keyed (onKeyDown) (positive control: a bare radio button is caught)`,
      all.length >= 6 && unroved(ed).length === 0 && unroved(`<button key={v} type="button" role="radio" aria-checked={on} onClick={() => f(v)}>`).length === 1, { radios: all.length, unroved: unroved(ed).map((t) => t.slice(0, 90)) })
  }

  // ═══ C3 — the decision card words the door's answer by its status ═══════════════════════════════════════════════════════
  section("C3 · the decision card: refused vs failed vs did-not-go-ahead, with the reason from where each path puts it")
  const CC = await load(CC_CLIENT)
  const DOORM = await load(DOOR)
  const outcomeOf = typeof CC?.decisionOutcomeOf === "function" ? CC.decisionOutcomeOf : null
  check("the decision card's client module and the door load", !CC.__err && !DOORM.__err && typeof DOORM.approveAgentAction === "function", { CC: CC.__err, DOOR: DOORM.__err })
  const GENERIC = "The decision was not recorded. Nothing was sent; try again."
  /** The card BEFORE the repair (command-center-client.tsx run(), at base): ok → the verdict, else res.error ?? the generic line. */
  const oldCard = (kind: "approve" | "reject", res: any) => (res?.ok ? (kind === "reject" ? "Rejected" : "Approved") : (res?.error ?? GENERIC))
  const asOwner = async (f: () => Promise<any>) => { Z.seat = U_OWNA; return quiet(f) }
  // the four answers, from the REAL door
  fresh(); Z.acmAnswer = { status: "failed", result: { error: "Could not claim the message for sending: connection reset" } }
  const failedSend = await asOwner(() => DOORM.approveAgentAction({ queue: "client_message", actionId: M_A1 }))
  const failedSends = Z.acm.length
  fresh(); Z.execAnswer = { status: "skipped", result: { reason: "row not in proposed/approved state" } }
  const skipped = await asOwner(() => DOORM.approveAgentAction({ queue: "marketing", actionId: MK_OPEN }))
  const skippedRuns = Z.exec.length
  fresh()
  const stale = await asOwner(() => DOORM.approveAgentAction({ queue: "marketing", actionId: MK_DONE }))
  fresh()
  const cross = await asOwner(() => DOORM.approveAgentAction({ queue: "client_message", actionId: M_B1 }))
  const crossSends = Z.acm.length
  fresh(); Z.acmAnswer = { status: "sent", result: {} }
  const sent = await asOwner(() => DOORM.approveAgentAction({ queue: "client_message", actionId: M_A1, editedBody: "Edited by the owner." }))
  fresh()
  const rejected = await asOwner(() => DOORM.rejectAgentAction({ queue: "marketing", actionId: MK_OPEN }))
  const answers = { failedSend: failedSend.r ?? failedSend.threw, skipped: skipped.r ?? skipped.threw, stale: stale.r ?? stale.threw, cross: cross.r ?? cross.threw, sent: sent.r ?? sent.threw, rejected: rejected.r ?? rejected.threw }
  const fs = failedSend.r as any, sk = skipped.r as any, st = stale.r as any, cr = cross.r as any, se = sent.r as any, rj = rejected.r as any
  check("C3 POSITIVE · the door's answers, DRIVEN: a failed send is {ok:false, status:'failed'} with its reason in result.error (no error field); an executor's skip is {ok:true, status:'skipped'} with result.reason; a stale and a cross-tenant item are refused with an error and no status; no model, no provider",
    fs?.ok === false && fs?.status === "failed" && fs?.error === undefined && /connection reset/.test(fs?.result?.error ?? "") && failedSends === 1 &&
      sk?.ok === true && sk?.status === "skipped" && skippedRuns === 1 && st?.ok === false && st?.error === "Action already approved" && st?.status === undefined &&
      cr?.ok === false && /not in your brokerage/.test(cr?.error ?? "") && crossSends === 0 && se?.ok === true && rj?.ok === true && rj?.status === "skipped" && Z.model === 0 && Z.dispatch === 0, answers)
  check("C3 POSITIVE CONTROL · the OLD card logic on these exact answers shows both defects: the failed send reads as the generic line (its reason lost) and the skipped approval reads as \"Approved\"",
    oldCard("approve", fs) === GENERIC && oldCard("approve", sk) === "Approved", { failed: oldCard("approve", fs), skipped: oldCard("approve", sk) })
  if (!outcomeOf) {
    check("C3 NEGATIVE · DRIVEN — decisionOutcomeOf words each door answer by its status and never as the generic failure or as success", false, absent("command-center-client.tsx decisionOutcomeOf"))
  } else {
    const o = { failed: outcomeOf("approve", fs, false), skipped: outcomeOf("approve", sk, false), stale: outcomeOf("approve", st, false), cross: outcomeOf("approve", cr, false), sent: outcomeOf("approve", se, true), rejected: outcomeOf("reject", rj, false) }
    const msg = (x: any) => String(x?.message ?? x?.note ?? "")
    check("C3 NEGATIVE · DRIVEN — decisionOutcomeOf: the failed send is FAILED with its own reason; the skipped approval is 'Approved — did not go ahead' (held, with why) — never \"Approved\"; the stale and cross-tenant items are REFUSED in plain words; none is the generic line",
      o.failed.kind === "failed" && /did not finish, so nothing went out\. Could not claim the message for sending: connection reset\./.test(msg(o.failed)) &&
        o.skipped.kind === "done" && o.skipped.verdict === "held" && /Someone already decided this item/.test(msg(o.skipped)) &&
        o.stale.kind === "refused" && /^Refused — nothing was approved or sent\. Someone already decided this item/.test(msg(o.stale)) &&
        o.cross.kind === "refused" && /^Refused — nothing was approved or sent\. This message is not in your brokerage\./.test(msg(o.cross)) &&
        [o.failed, o.skipped, o.stale, o.cross].every((x) => msg(x) !== GENERIC && !/^Approved\b/.test(msg(x))), o)
    check("C3 POSITIVE · the successes stay successes: an edited send is 'edited', and a scoped REJECT (the door answers status 'skipped' — the row's rejected state) is 'rejected', not 'did not go ahead'",
      o.sent.kind === "done" && o.sent.verdict === "edited" && o.rejected.kind === "done" && o.rejected.verdict === "rejected", { sent: o.sent, rejected: o.rejected })
    // the other paths' answer SHAPES (read from the door's source): a held-send refusal carries a sentence in error; a content
    // refusal carries a raw token; an executor reason can be snake_case or name a tenant mismatch
    const shapes = [
      outcomeOf("approve", { ok: false, status: "sent", error: "This held message was already closed — it was not sent." }, false),
      outcomeOf("reject", { ok: false, status: "rejected", error: "not found" }, false),
      outcomeOf("approve", { ok: true, status: "skipped", result: { reason: "composition_inactive" } }, false),
      outcomeOf("approve", { ok: false, status: "failed", result: { error: `render ${id("f", 9)} failed: provider_timeout` } }, false),
      outcomeOf("approve", { ok: true, status: "skipped", result: { reason: "video project not found or tenant mismatch" } }, false),
    ]
    const texts = shapes.map(msg)
    check("C3 NEGATIVE · no door reason reaches the card raw: snake_case and ids become plain words, raw tokens become sentences, and a reason that is already a sentence passes through (positive control: the leak finder sees both in a specimen)",
      texts.every(leakFree) && /already closed — it was not sent\./.test(texts[0]) && /^Refused — the item was not rejected and is still waiting\. This item is no longer in your queue\./.test(texts[1]) &&
        texts[2] === "Composition inactive." && /an item failed: provider timeout\./.test(texts[3]) && /not in your brokerage/.test(texts[4]) && !leakFree(`render ${id("f", 9)} failed: provider_timeout`), texts)
  }
  {
    const cc = code(CC_CLIENT)
    const runBody = cc.slice(cc.indexOf("function run(kind"), cc.indexOf("function run(kind") + 900)
    check("C3 NEGATIVE · wiring (stripped source) — the card's run() turns the door's answer into words ONLY through decisionOutcomeOf (no res.error ?? generic line remains), and a held outcome resolves with its note (positive control: the old line is caught)",
      runBody.length > 200 && /const out = decisionOutcomeOf\(kind, res, edited\)/.test(runBody) && /onResolved\(action, out\.verdict, out\.note\)/.test(runBody) && /setError\(out\.message\)/.test(runBody) &&
        !/setError\(res\.error \?\?/.test(cc) && /setError\(res\.error \?\?/.test(`else setError(res.error ?? "${GENERIC}")`) && /role="alert"/.test(cc), runBody.slice(0, 400))
  }

  // ═══ C6 — the coaching page counts the buyers it could not read ═════════════════════════════════════════════════════════
  section("C6 · the coaching page says how many buyers could not be read — a number only — and never claims an empty pipeline")
  const PAGE = await load(COACH_PAGE)
  const Page = typeof PAGE?.default === "function" ? PAGE.default : null
  check("the coaching page loads (its coaching door, its context and the coaching loop's reads are page-scoped fixtures)", !!Page && !PAGE.__err, PAGE.__err)
  if (Page) {
    const coaching = { coaching_headline: "Book the second tour", suggested_talking_points: ["Ask what changed since the first tour."], common_objections: [], next_action_prompt: "Offer two times.", success_signals: [], risk_signals: [] }
    const run = async (refusedNames: string[], o: { refuse?: Record<string, string>; buyers?: typeof BUYERS } = {}) => {
      fresh({ buyers: o.buyers ?? BUYERS, refuse: o.refuse }); Z.seat = U_AGA1; Z.ctx = { agentId: AGA1, brokerageId: BA }
      const byId = new Map(BUYERS.map((b) => [b.id, b]))
      Z.buyer = (i: any) => (refusedNames.includes(byId.get(i?.contactId)?.first ?? "") ? { success: false, error: "Not authorized for this contact" } : { success: true, coaching })
      const x = await quiet(async () => Page())
      if (!x.r) return { ok: false as const, threw: x.threw, props: null as any, html: "", text: "", notice: "", buyers: "" }
      const kids = React.Children.toArray((x.r as any)?.props?.children)
      const client = kids.find((k: any) => k?.props && "buyerCoaching" in k.props) as any
      const html = (await quiet(async () => renderToStaticMarkup(x.r as any))).r ?? ""
      const t = visibleText(html)
      // the notice is its own status line: read it alone, so a name elsewhere on the page cannot be mistaken for one inside it
      const notice = [...html.matchAll(/<p role="status"[^>]*>([\s\S]*?)<\/p>/g)].map((m) => visibleText(m[1]).trim()).find((x) => /could not be read/.test(x)) ?? ""
      // the buyer tab's own panel (Radix renders the active panel's content; the mentor-share panel lower down lists the agent's own
      // contacts by name on purpose, so the cards are judged inside the buyer panel only)
      const at = html.search(/<div[^>]*role="tabpanel"[^>]*id="[^"]*-content-buyers"/)
      const panel = at < 0 ? "" : html.slice(at, (() => { const j = html.indexOf('role="tabpanel"', html.indexOf(">", at)); return j < 0 ? undefined : j })())
      return { ok: true as const, threw: null, props: client?.props ?? null, html, text: t, notice, buyers: visibleText(panel) }
    }
    const allRead = await run([])
    check("C6 POSITIVE CONTROL · with every card read, nothing is counted and no notice shows; all four buyers' cards render (the fixture reaches the page's buyer tab)",
      allRead.ok && (allRead.props?.buyerCoachingUnread ?? 0) === 0 && !/could not be read/.test(allRead.text) && ["Ann Archer", "Bob Baker", "Cal Carter", "Dee Dawson"].every((n) => allRead.buyers.includes(n)), { threw: allRead.threw, unread: allRead.props?.buyerCoachingUnread, names: ["Ann", "Bob", "Cal", "Dee"].filter((n) => allRead.buyers.includes(n)) })
    const empty = await run([], { buyers: [] })
    check("C6 POSITIVE · a truly empty pipeline still says 'No active buyers in pipeline' (the honest empty state is kept)", empty.ok && /No active buyers in pipeline/.test(empty.text) && !/could not be read/.test(empty.text), { threw: empty.threw })
    const two = await run(["Bob", "Dee"])
    const noticeLeak = (n: string) => /Ann|Bob|Cal|Dee|Archer|Baker|Carter|Dawson/.test(n) || new RegExp(UUID_RE.source, "i").test(n) || /\b[a-z]+(?:_[a-z]+)+\b/.test(n)
    check("C6 NEGATIVE · DRIVEN — two of four cards refused by the coaching door: the page COUNTS them (buyerCoachingUnread = 2) and the tab says \"2 buyers could not be read just now\" — no name, no id, no key — while the two it could read still render",
      two.ok && two.props?.buyerCoachingUnread === 2 && /^\s*2 buyers could not be read just now — their coaching cards are not shown\.$/.test(two.notice) && !noticeLeak(two.notice) &&
        two.buyers.includes("Ann Archer") && two.buyers.includes("Cal Carter") && !two.buyers.includes("Bob Baker") && !two.buyers.includes("Dee Dawson") && noticeLeak(`Bob Baker could not be read (${BUYERS[1].id})`),
      { threw: two.threw, unread: two.props?.buyerCoachingUnread, notice: two.notice, leak: noticeLeak(two.notice), buyers: two.buyers.slice(0, 300) })
    const allRefused = await run(["Ann", "Bob", "Cal", "Dee"])
    const one = await run(["Cal"])
    const listRefused = await run([], { refuse: { contacts: "permission denied for table contacts" } })
    check("C6 NEGATIVE · DRIVEN — every card refused: the tab says \"4 buyers could not be read\" and NOT \"No active buyers in pipeline\" (buyers exist); one refused reads in the singular; a refused buyer LIST says so instead of an empty pipeline",
      allRefused.ok && allRefused.props?.buyerCoachingUnread === 4 && /4 buyers could not be read just now/.test(allRefused.notice) && !/No active buyers in pipeline/.test(allRefused.text) &&
        one.ok && /^\s*1 buyer could not be read just now — their coaching card is not shown\.$/.test(one.notice) &&
        listRefused.ok && listRefused.props?.buyerListUnread === true && /Your buyers could not be read just now/.test(listRefused.text) && !/No active buyers in pipeline/.test(listRefused.text),
      { all: { unread: allRefused.props?.buyerCoachingUnread, notice: allRefused.notice, liesEmpty: /No active buyers in pipeline/.test(allRefused.text) }, one: one.notice, list: { flag: listRefused.props?.buyerListUnread, says: /Your buyers could not be read/.test(listRefused.text), liesEmpty: /No active buyers in pipeline/.test(listRefused.text) } })
  } else {
    check("C6 POSITIVE · a truly empty pipeline still says 'No active buyers in pipeline'", false, absent("the coaching page"))
    check("C6 NEGATIVE · DRIVEN — refused buyer cards are counted and said, never an empty pipeline", false, absent("the coaching page"))
  }

  // ═══ C9 — coaching with no AI provider (lane SC1) ════════════════════════════════════════════════════════════════════════
  section("C9 · coaching with NO AI provider: no model call and no throw — a static or stale playbook, one AI-off line, and a failing seller card is counted, never the page")
  const SELLER = await load("lib/seller-coaching/coaching-generator.ts")
  const BUYER = await load("lib/intelligence/coaching-engine.ts")
  const enginesLoaded = typeof SELLER?.getSellerCoaching === "function" && typeof BUYER?.getBuyerCoaching === "function"
  check("C9 the REAL seller and buyer coaching engines load (their model is the counted seam, their database the in-memory one)", enginesLoaded, { seller: SELLER?.__err, buyer: BUYER?.__err })
  if (enginesLoaded) {
    const OLD = "2000-01-01T00:00:00.000Z" // past any 7-day freshness window
    const drive = async (f: () => Promise<any>, seed: Record<string, Row[]>, key: boolean) => {
      fresh(); for (const [t, rows] of Object.entries(seed)) (Z.mem as MemClient).tables[t] = rows.map((r) => ({ ...r }))
      if (key) process.env.AI_GATEWAY_API_KEY = "fixture-not-a-key"; else delete process.env.AI_GATEWAY_API_KEY
      try { const x = await quiet(f); return { r: x.r as any, threw: x.threw, model: Z.model as number } } finally { delete process.env.AI_GATEWAY_API_KEY }
    }
    const staleSeller: Row = { id: id("7", 1), listing_stage: "pre_listing", persona: null, brokerage_id: BA, coaching_headline: "Alder seller playbook", suggested_talking_points: ["Price to the last three solds."], avoid_pitfalls: [], seller_needs_now: "A pricing plan.", ai_generated: true, updated_at: OLD }
    const staleBuyer: Row = { id: id("7", 2), buyer_stage: "touring", persona: null, brokerage_id: BA, is_active: true, coaching_headline: "Alder buyer playbook", suggested_talking_points: ["Ask what changed since the last tour."], ai_generated: true, updated_at: OLD }
    const sMiss = await drive(() => SELLER.getSellerCoaching("pre_listing", null, BA), { seller_stage_coaching: [] }, false)
    const bMiss = await drive(() => BUYER.getBuyerCoaching("touring", null, BA), { buyer_stage_coaching: [] }, false)
    check("C9 NEGATIVE · DRIVEN — no provider and no cached playbook: both engines answer the STATIC playbook (ai_generated false), make NO model call and do not throw",
      !sMiss.threw && sMiss.model === 0 && sMiss.r?.ai_generated === false && typeof sMiss.r?.coaching_headline === "string" && !bMiss.threw && bMiss.model === 0 && bMiss.r?.ai_generated === false && typeof bMiss.r?.coaching_headline === "string",
      { seller: { threw: sMiss.threw, model: sMiss.model, ai: sMiss.r?.ai_generated }, buyer: { threw: bMiss.threw, model: bMiss.model, ai: bMiss.r?.ai_generated } })
    const sStale = await drive(() => SELLER.getSellerCoaching("pre_listing", null, BA), { seller_stage_coaching: [staleSeller] }, false)
    const bStale = await drive(() => BUYER.getBuyerCoaching("touring", null, BA), { buyer_stage_coaching: [staleBuyer] }, false)
    check("C9 NEGATIVE · DRIVEN — no provider and a STALE cached playbook: the brokerage's own row is served as it stands, with NO model call and no throw",
      !sStale.threw && sStale.model === 0 && sStale.r?.coaching_headline === "Alder seller playbook" && !bStale.threw && bStale.model === 0 && bStale.r?.coaching_headline === "Alder buyer playbook",
      { seller: { threw: sStale.threw, model: sStale.model, headline: sStale.r?.coaching_headline }, buyer: { threw: bStale.threw, model: bStale.model, headline: bStale.r?.coaching_headline } })
    const sKey = await drive(() => SELLER.getSellerCoaching("pre_listing", null, BA), { seller_stage_coaching: [] }, true)
    const bKey = await drive(() => BUYER.getBuyerCoaching("touring", null, BA), { buyer_stage_coaching: [] }, true)
    const sKeyStale = await drive(() => SELLER.getSellerCoaching("pre_listing", null, BA), { seller_stage_coaching: [staleSeller] }, true)
    check("C9 POSITIVE CONTROL · with a provider configured the SAME misses and the same stale row DO reach the model seam in both engines — the counter sees a model call, so the zeros above are real",
      sKey.model >= 1 && bKey.model >= 1 && sKeyStale.model >= 1, { seller: sKey.model, buyer: bKey.model, sellerStale: sKeyStale.model, threw: [sKey.threw, bKey.threw, sKeyStale.threw] })
    if (Page) {
      const LISTING: Row = { id: id("5", 1), brokerage_id: BA, agent_id: AGA1, status: "active", address: "12 Harbor Lane", lifecycle_stage: "pre_listing", seller_contact_id: null, created_at: T0, updated_at: T0 }
      const pageRun = async (seller: (...a: unknown[]) => unknown) => {
        fresh({ buyers: [] }); Z.seat = U_AGA1; Z.ctx = { agentId: AGA1, brokerageId: BA }
        const t = (Z.mem as MemClient).tables; t.listings = [{ ...LISTING }]; t.seller_stage_coaching = []
        let calls = 0
        const before = Z.seller
        Z.seller = (...a: unknown[]) => { calls++; return seller(...a) }
        delete process.env.AI_GATEWAY_API_KEY
        try {
          const x = await quiet(async () => Page())
          const kids = x.r ? React.Children.toArray((x.r as any)?.props?.children) : []
          const client = kids.find((k: any) => k?.props && "sellerCoaching" in k.props) as any
          return { threw: x.threw, props: client?.props ?? null, calls, model: Z.model as number }
        } finally { Z.seller = before }
      }
      const real = await pageRun((...a: unknown[]) => SELLER.getSellerCoaching(...a))
      check("C9 NEGATIVE · DRIVEN — the PAGE with the REAL seller engine and no provider renders (no error screen): the listing's card is the static playbook, nothing is counted unread, no model call, and the page carries its one AI-off line (an agent is pointed at their broker, no support link)",
        real.threw === null && real.calls === 1 && real.props?.sellerCoaching?.length === 1 && real.props.sellerCoaching[0]?.coaching?.ai_generated === false && real.props.sellerCoachingUnread === 0 && real.model === 0 &&
          typeof real.props.aiOff?.line === "string" && real.props.aiOff.line.trim().length > 0 && real.props.aiOff.supportHref === null,
        { threw: real.threw, calls: real.calls, cards: real.props?.sellerCoaching?.length, unread: real.props?.sellerCoachingUnread, model: real.model, aiOff: real.props?.aiOff })
      const thrower = () => { throw new Error("AI_GATEWAY_API_KEY is not configured") }
      const failing = await pageRun(thrower)
      const direct = await quiet(async () => thrower())
      check("C9 NEGATIVE · DRIVEN — a seller playbook that THROWS (the capture's \"AI_GATEWAY_API_KEY is not configured\") is left off and COUNTED; the page still renders (POSITIVE CONTROL: the fixture really throws, and the page called it)",
        failing.threw === null && failing.calls === 1 && failing.props?.sellerCoachingUnread === 1 && failing.props?.sellerCoaching?.length === 0 && /AI_GATEWAY_API_KEY is not configured/.test(direct.threw ?? ""),
        { threw: failing.threw, calls: failing.calls, unread: failing.props?.sellerCoachingUnread, cards: failing.props?.sellerCoaching?.length, direct: direct.threw })
    } else check("C9 NEGATIVE · the coaching page renders with no provider", false, absent("the coaching page"))
  }

  section("BLIND SPOTS (see the header): the conflict dialog is not rendered here (headless screenshots look at it); C3's social / content / held-send paths are judged on their answer shapes; C7 judges utilities, not inline styles; C6 and C9 run no client effects (the coaching client's own fetches are not driven)")
  console.log(`\n${passed} passed, ${failed} failed${fails.length ? `\n  failed: ${fails.join(" | ")}` : ""}`)
  console.log(failed === 0 ? "WAVE159_ZRC_PASS" : "WAVE159_ZRC_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("WAVE159_ZRC_FAIL"); process.exit(1) })
