#!/usr/bin/env tsx
/**
 * scripts/wave159-zra-guard.ts — WAVE 159 · ROUND Z · REVIEW REPAIRS · LANE ZRA.
 *
 *   A1  the buyer portal's recommended homes carry public listing facts only — never the seller's figures, notes or contact.
 *   A3  a paid rent lookup is made once per area, contact and day: a second view of the list asks the provider NOTHING.
 *   C1  the agent's private meeting deck (net sheet + value range) is never planned, granted, linked or opened outside the seats.
 *   C1b the studio's Create makes the copy chosen — the private meeting copy (the default) or the seller copy, which prints none
 *       of the seller's figures (a slide that writes one is left out) and is not printed at all when it cannot be screened.
 *   A5  the channel planner plans only for a contact the person reaches, and a private file only for the contact it is addressed to.
 *   A4  an on-camera release is withdrawn only by whoever reaches its video (or, for one that names no video, its recorder or a
 *       brokerage-wide admin).
 *   B5  a release covers only the video and the person it was signed for.
 *       P2-3 (round QZ, lane SQ-R2) and its review C-1: only when it is PINNED to that video — a release tied to no video covers
 *       nothing, attached or not, whoever recorded it (the subject list and ai_video_projects.agent_id are both session-writable);
 *       a hold never reads another agent's release back. With a POSITIVE CONTROL: a temporary copy of the reader whose pin test
 *       lets a release pinned to no video through must accept the forged release and the lost-pin release.
 *   B2  m1470's referential actions run: erasing a referenced contact / video / user, or a tenant, is not aborted by the finality
 *       trigger. (The review's rollback-order sub-claim is NOT REAL — PostgreSQL skips a DROP TRIGGER IF EXISTS on a missing
 *       table with a NOTICE — and is kept as a CONTROL that holds on both trees.)
 *   A6  a read that could not be made holds ONE live turn silently and leaves the session open; a real withdrawal still ends it.
 *
 * DRIVES THE REAL doors over scripts/in-memory-supabase.ts, loaded from W159ZRA_ROOT (default: this tree):
 *   · app/actions/ai-client-portal.ts getRecommendedProperties (the contact gate and the real action ledger run);
 *   · lib/documents/artifact-producer.ts artifactChannelVariantsFor + listArtifacts, app/actions/artifact-pdf-actions.ts
 *     getArtifactChannelVariantsAction (the studio's door), lib/storage/signed-doc-url.ts openDocumentReference +
 *     grantDoorLinksInText;
 *   · app/dashboard/marketing/video-staging/actions.ts withdrawOnCameraReleaseAction (the real ledger);
 *   · lib/video/video-staging.ts verifyOnCameraReleases + attachOnCameraReleaseToVideo, lib/video/video-render-hold.ts
 *     evaluateVideoRenderHold;
 *   · POST /api/did/custom-llm and POST /api/live-agent/simli-turn (relayed in-process to the same brain);
 *   · m1470 ITSELF, applied to a THROWAWAY local Postgres cluster created in os.tmpdir() and deleted afterwards (never the live
 *     database, never a network socket — a unix socket in the temporary directory only).
 * SIMULATED AND COUNTED: the rental-listing provider, the model, Simli speech. No live database, no provider, nothing sent.
 * Stubs are module seams (registerHooks) — no product file is edited. Nothing is written inside the repo tree.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zra-guard.ts
 * Red at base:  W159ZRA_ROOT=<unfixed tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zra-guard.ts
 * Postgres:     the newest /usr/lib/postgresql/<n>/bin, or W159ZRA_PG_BIN. Absent → the B2 driven checks FAIL (fail closed).
 */
import { registerHooks, createRequire } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync, mkdtempSync, rmSync, chownSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { spawnSync } from "node:child_process"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"
import { stripSqlCommentsDeep, sqlSegments, dollarBody } from "./strip-sql-comments"
import { bodyClaimsApplied, schemaCaches, stagedCacheProblems, stagedState, twoStateControl } from "./packet-register"

const ROOT = process.env.W159ZRA_ROOT ? resolve(process.env.W159ZRA_ROOT) : process.cwd()
const ROOT_URL = pathToFileURL(ROOT.endsWith("/") ? ROOT : `${ROOT}/`).href
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 110)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const src = (f: string): string => { const p = join(ROOT, f); return existsSync(p) && !statSync(p).isDirectory() ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__ZRA = {
  mem: null as MemClient | null, seat: null as string | null, ctx: null as any, wc: undefined as any, scope: null as any,
  rentals: {} as Record<string, number[]>, rentEligibility: null as Row | null, rentCalls: [] as Row[],
  model: 0, net: [] as string[], relay: 0, simliSpeech: 0, foreign: new Set<string>(),
}
const S = "globalThis.__ZRA"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
/** Whole-module replacements (the database clients and the side channels the brain reaches). */
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/server.ts": `export async function createClient(){ const s = ${S}.mem; return new Proxy(s, { get(t, p) { if (p === 'auth') return { getUser: async () => ({ data: { user: ${S}.seat ? { id: ${S}.seat } : null }, error: null }) }; return t[p] } }) }; export { createClient as createServerClient }`,
  "lib/errors/collect-error.ts": "export async function collectError(){ return null }; export function collectErrorSync(){ return null }",
  "lib/vendor-governance/usage-logger.ts": "export async function logVendorUsage(){ return { ok: true } }",
  "lib/notifications/platform-staff.ts": "export async function notifyPlatformStaff(){ return { ok: true } }",
}
/** The real module, with the named exports replaced (export * keeps every other export real). */
const OVERRIDE: Record<string, string> = {
  // The rental-listing PROVIDER edge of the one rent reader (lib/property/rent-estimate.ts) — counted, fed by fixture rents.
  "lib/property/rentcast.ts": `export async function searchRentcastRentalListings(p){ const z = ${S}; const f = (p && p.filters) || {}; z.rentCalls.push({ zip: f.zipCode ?? null, beds: f.bedroomsMin ?? null, brokerageId: p && p.brokerageId || null, contactId: p && p.contactId || null }); const rents = z.rentals[String(f.zipCode) + '|' + String(f.bedroomsMin)] || []; return { success: true, listings: rents.map((r, i) => ({ externalId: 'comp-' + i, address: i + ' Comp Street', city: null, state: null, zip: null, price: r, bedrooms: f.bedroomsMin ?? null, bathrooms: null, squareFeet: null, yearBuilt: null, propertyType: null, daysOnMarket: null, status: 'Active', photoUrl: null, mlsNumber: null, mlsName: null, source: 'rentcast' })) } }`,
  "lib/property/rentcast-eligibility.ts": `import * as __RE from ${JSON.stringify(realUrl("lib/property/rentcast-eligibility.ts"))}; export async function resolveRentcastEligibility(a){ const f = ${S}.rentEligibility; return f ? f : __RE.resolveRentcastEligibility(a) }`,
  // The SESSION seams: who is signed in (getAgentContext / getStaffAgentContext / resolveWriteContext) — the fixture's seat.
  "lib/auth/require-caller.ts": `export async function getStaffAgentContext(){ return ${S}.ctx }`,
  // One signed-in seat, whichever reader asks: with no ctx named, the write context's seat (an approve door also asks
  // getAgentContext whether the seat is a machine — lib/kernel/approval-authority.ts machineDeciderRefusalForSession, lane MN2).
  "lib/identity/get-agent-context.ts": `export async function getAgentContext(){ const w = ${S}.wc; return ${S}.ctx ?? (w && w.ok ? { isAuthenticated: true, userId: w.userId, brokerageId: w.brokerageId, userType: w.userType, agentId: w.agentId ?? null } : { isAuthenticated: false }) }`,
  "lib/platform/acting-context.ts": `export async function resolveWriteContext(){ return ${S}.wc ?? { ok: false, error: 'Unauthorized' } }`,
  // The ONE list scope: real, unless a fixture names the seat's scope (a leader's reach is a roster fact this proof does not seed).
  "lib/auth/agent-work-oversight.ts": `import * as __AW from ${JSON.stringify(realUrl("lib/auth/agent-work-oversight.ts"))}; export async function resolveAgentWorkListScope(...a){ const f = ${S}.scope; return f ? { ok: true, scope: f } : __AW.resolveAgentWorkListScope(...a) }`,
  // The live brain's model and context loaders (as scripts/wave159-zb-guard.ts seams them).
  "lib/ai/models.ts": `export function selectModelForTask(){ return { model: 'fixture-model' } }
    export async function streamTextRouted(){ ${S}.model++; return { textStream: (async function*(){ yield 'SIMULATED reply' })() } }
    export async function generateTextRouted(){ ${S}.model++; return { text: '{}' } }`,
  "lib/ai-isa/brand-voice-prompt.ts": "export async function loadBrandVoicePrompt(){ return { systemBlock: '' } }",
  "lib/ai-isa/brand-playbook-context.ts": "export async function loadBrandPlaybookContext(){ return null }",
  "lib/kernel/conversation-memory.ts": "export async function loadContactMemoryForPrompt(){ return null }",
  "lib/ai-isa/batchdata-isa-tools.ts": "export async function batchDataIsaTools(){ return {} }",
  "lib/external/rentcast-ai-tools.ts": "export async function rentCastMcpTools(){ return {} }",
  "lib/ai-isa/customer-context-tools.ts": "export async function buildCustomerFreeTools(){ return {} }",
  "lib/managers/autonomy-gate.ts": "export async function resolveAgentAuthorityLevel(){ return 'L1' }",
  "lib/billing/billing-access.ts": "export async function mayUseAndAfford(){ return { allowed: true } }",
  "lib/kernel/immediate-operations.ts": "export async function reportOperationOutcome(){ return { ok: true } }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
}
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? (aliased.endsWith(".tsx") ? next(pathToFileURL(aliased).href, ctx) : { url: pathToFileURL(aliased).href, shortCircuit: true }) : next(spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    // The tree under test must be the tree that LOADS (counted, and judged by the last check).
    if (path.startsWith("file:") && !path.includes("/node_modules/") && /\/(app|lib|components|hooks)\//.test(path) && !path.startsWith(ROOT_URL)) G.__ZRA.foreign.add(path)
    const rep = Object.keys(REPLACE).find((k) => path === realUrl(k))
    if (rep) return { url: dataUrl(REPLACE[rep]), shortCircuit: true }
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    if (ov) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
    return r
  },
})
const APP_URL = "https://app.example.test"
let LLM_POST: ((r: any) => Promise<Response>) | null = null
G.fetch = async (url: string, init?: any) => {
  const u = String(url)
  // The Simli relay calls the ONE brain over HTTP; here it reaches the same exported handler in-process.
  if (u === `${APP_URL}/api/did/custom-llm` && LLM_POST) { G.__ZRA.relay++; return LLM_POST(new Request(u, init) as any) }
  if (/simli/i.test(u)) { G.__ZRA.simliSpeech++; throw new Error("SIMULATED: Simli is never called by this guard") }
  G.__ZRA.net.push(u.slice(0, 80))
  throw new Error(`SIMULATED: no network in the ZRA guard (${u})`)
}
for (const k of Object.keys(process.env)) if (/API_KEY|_TOKEN|_SECRET|SUPABASE|TWILIO|SENDGRID|RESEND|STRIPE/.test(k)) delete process.env[k]
process.env.NEXT_PUBLIC_APP_URL = APP_URL
process.env.DID_CUSTOM_LLM_KEY = "SIMULATED-custom-llm-key"
process.env.AI_GATEWAY_API_KEY = "SIMULATED-gateway-key"
process.env.ELEVENLABS_API_KEY = "SIMULATED-elevenlabs-key"
// A TEST-ONLY sealing key for the document share grants, in this process only — a fixture value, not a secret.
process.env.SECRETS_ENCRYPTION_KEY = "wave159-zra-guard-test-key-not-a-secret-0123456789"
process.on("unhandledRejection", () => { /* fire-and-forget echoes; fatal to nothing */ })

const REAL_CONSOLE = { warn: console.warn, error: console.error, log: console.log, info: console.info }
const quiet = async <T,>(fn: () => Promise<T> | T): Promise<Awaited<T>> => {
  if (process.env.W159ZRA_DEBUG) return await fn()
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { Object.assign(console, REAL_CONSOLE) }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; body: any; threw: string | null }> {
  try { const r = await quiet(fn); const body = r && typeof r.json === "function" ? await r.clone().json().catch(() => null) : null; return { r, body, threw: null } }
  catch (e) { return { r: undefined, body: null, threw: String((e as Error)?.message ?? e).slice(0, 300) } }
}
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} does not exist in ${ROOT}` }; try { return await quiet(() => import(pathToFileURL(join(ROOT, p)).href)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, k: string): ((...a: any[]) => Promise<any>) => (typeof m?.[k] === "function" ? m[k] : async () => { throw new Error(`${k} does not exist at this tree`) })

/** The ledger's table as the live one behaves: idempotency_key UNIQUE, attempts NOT NULL DEFAULT 1. */
function withLedgerShape(mem: MemClient): MemClient {
  const orig = (mem as any).from.bind(mem)
  ;(mem as any).from = (t: string) => {
    const b: any = orig(t)
    if (t === "agent_action_ledger" && typeof b?.insert === "function") { const ins = b.insert.bind(b); b.insert = (p: any, o?: any) => ins(Array.isArray(p) ? p.map((r) => ({ attempts: 1, ...r })) : { attempts: 1, ...p }, o) }
    return b
  }
  return mem
}
const mkMem = (seed: Record<string, Row[]>, opts: Record<string, unknown> = {}) =>
  withLedgerShape(memSupabase({ agent_action_ledger: [], ...seed }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] }, ...opts }))
const rows = (t: string): Row[] => ((G.__ZRA.mem as MemClient)?.tables?.[t] ?? []) as Row[]

// ── people and records (every id fixed, hex only; every name is fake) ───────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-0000015920aa`
const B1 = id("b", 1), B2 = id("b", 2)
const UA = id("a", 1), UB = id("a", 2), UADM = id("a", 3), UC = id("a", 4), ULEAD = id("a", 5)
const AGA = id("e", 1), AGB = id("e", 2)
const ENUM_OR_UUID = /\b[a-z]+_[a-z_]+\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// A1 + A3 — the buyer portal's recommended homes
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const CI = id("c", 1)
const PRIVATE: Row = {
  seller_walkaway_price: 412345, commission_rate: 2.75, marketing_budget: 4321, seller_contact_id: id("c", 90),
  appointment_notes: "PRIVATE-NOTE the seller will take less", showing_instructions: "PRIVATE-LOCKBOX code 4321", metadata: { private_figure: "PRIVATE-META" },
}
const PRIVATE_KEYS = Object.keys(PRIVATE)
const PRIVATE_VALUES = ["412345", "PRIVATE-NOTE", "PRIVATE-LOCKBOX", "PRIVATE-META", id("c", 90)]
const listing = (n: number, price: number, beds: number, golive: string): Row => ({
  id: id("9", n), brokerage_id: B1, status: "active", address: `${n} Fixture Way`, city: "Fixture Bay", state: "FL", zip: "32583",
  property_type: "Single Family", list_price: price, sqft: 1800, hoa_dues: 0, year_built: 1990, bedrooms: beds, bathrooms: 2,
  primary_photo_url: `https://example.test/photos/${n}.jpg`, go_live_date: golive, last_price_change_at: null,
  created_at: `2026-11-${String(10 + n).padStart(2, "0")}T00:00:00.000Z`, ...PRIVATE,
})
const portalWorld = (opts: Record<string, unknown> = {}) => mkMem({
  brokerages: [{ id: B1, name: "Fixture Realty" }],
  users: [{ id: UC, brokerage_id: B1, user_type: "contact" }, { id: UA, brokerage_id: B1, user_type: "agent" }],
  agents: [{ id: AGA, user_id: UA, brokerage_id: B1, is_active: true }],
  contacts: [{ id: CI, contact_id: id("c", 11), brokerage_id: B1, agent_id: AGA, contact_user_id: UC, first_name: "Ivy", contact_persona: "investor", budget_min: null, budget_max: null, metadata: { investment_strategy: "Buy and Hold", target_cap_rate: 4.8, portfolio_size: 1 } }],
  // Bedrooms 3, 3, 2, 4, 5 → four comparable-rental groups for five homes (one more than the per-view lookup limit).
  listings: [listing(1, 300000, 3, "2026-10-03"), listing(2, 280000, 3, "2026-11-12"), listing(3, 350000, 2, "2026-11-22"), listing(4, 450000, 4, "2026-11-27"), listing(5, 260000, 5, "2026-11-05")],
  property_preferences: [],
}, opts)
const RENTS = { "32583|3": [2000, 2100, 2200], "32583|2": [1900, 2000], "32583|4": [3000], "32583|5": [3100, 3300, 3500] }

async function portal() {
  section("A1 + A3 — the buyer portal's recommended homes: public facts only, one paid rent lookup per area per day")
  const ACP = await load("app/actions/ai-client-portal.ts")
  check("[load] app/actions/ai-client-portal.ts loads", !ACP.__err, ACP.__err)
  const recommend = fn(ACP, "getRecommendedProperties")
  const open = (opts: Record<string, unknown> = {}) => {
    G.__ZRA.mem = portalWorld(opts); G.__ZRA.seat = UC
    G.__ZRA.rentEligibility = { eligible: true, reason: "eligible" }; G.__ZRA.rentals = { ...RENTS }; G.__ZRA.rentCalls = []
  }
  open()
  const v1 = await drive(() => recommend({ contactId: CI, limit: 5 }))
  const calls1 = G.__ZRA.rentCalls.length
  const receipts1 = rows("agent_action_ledger").filter((r) => r.action === "portal.investor_cap_rate.source").map((r) => ({ ...r }))
  const v2 = await drive(() => recommend({ contactId: CI, limit: 5 }))
  const calls2 = G.__ZRA.rentCalls.length - calls1
  const props1: any[] = v1.r?.properties ?? [], props2: any[] = v2.r?.properties ?? []
  const listingsSeeded = rows("listings")

  // ── A1 ──
  check("A1 POSITIVE the contact's own recommendations come back with the public facts the card shows (address, price, beds, baths, size, photo, time on market, why it was picked)",
    v1.r?.success === true && props1.length === 5 && props1.every((p) => typeof p.id === "string" && typeof p.address === "string" && typeof p.list_price === "number" && typeof p.bedrooms === "number" && typeof p.bathrooms === "number" && typeof p.sqft === "number" && typeof p.primary_image_url === "string" && typeof p.days_on_market === "number" && "match_reason" in p && "cap_rate" in p),
    { success: v1.r?.success, n: props1.length, keys: props1[0] && Object.keys(props1[0]), threw: v1.threw })
  check("A1 positive control: the listings the door read DO carry the seller's walk-away price, the commission, the marketing budget, the seller's contact, the appointment notes, the showing instructions and private metadata (so an absence below is the door's doing)",
    listingsSeeded.length === 5 && listingsSeeded.every((l) => PRIVATE_KEYS.every((k) => l[k] !== undefined && l[k] !== null)))
  const leaked = props1.flatMap((p) => PRIVATE_KEYS.filter((k) => k in p).map((k) => `${p.id}:${k}`))
  const payload = JSON.stringify(v1.r ?? {})
  check("A1 NEGATIVE no returned home carries a private column, and none of their VALUES reaches the payload a contact's browser receives",
    v1.r?.success === true && props1.length > 0 && leaked.length === 0 && PRIVATE_VALUES.every((x) => !payload.includes(x)),
    { leaked: leaked.slice(0, 8), values: PRIVATE_VALUES.filter((x) => payload.includes(x)) })

  // ── A3 ──
  const sourced = props1.filter((p) => p.cap_rate?.status === "sourced")
  check("A3 POSITIVE the first view asks the provider once per comparable-rental group, at most 3 (four groups for five homes → 3 lookups; the fourth home is HELD and says why), and shows a sourced cap rate",
    calls1 === 3 && sourced.length > 0 && props1.some((p) => p.cap_rate?.status === "held" && /At most 3 rent lookups/.test(p.cap_rate?.reason ?? "")),
    { calls1, caps: props1.map((p) => p.cap_rate?.status) })
  check("A3 POSITIVE each paid lookup left its own receipt, keyed on the tenant, the contact and the day, carrying the figure it bought (never a comparable row)",
    receipts1.length === calls1 && receipts1.every((r) => r.status === "executed" && r.brokerage_id === B1 && typeof r.idempotency_key === "string" && r.idempotency_key.includes(CI) && r.idempotency_key.includes(B1) && /\d{4}-\d{2}-\d{2}/.test(r.idempotency_key) && typeof r.detail?.rent_figure?.available === "boolean" && !("comps" in (r.detail?.rent_figure ?? {}))) && new Set(receipts1.map((r) => r.idempotency_key)).size === receipts1.length,
    receipts1.map((r) => ({ status: r.status, key: r.idempotency_key, fig: r.detail?.rent_figure })))
  const sameCaps = props2.length === props1.length && props2.every((p) => { const q = props1.find((x) => x.id === p.id); return !!q && JSON.stringify(q.cap_rate) === JSON.stringify(p.cap_rate) })
  check("A3 NEGATIVE a second view the same day asks the provider NOTHING (two views → at most 3 paid lookups in all) and shows the same cap rates, read back from today's receipts",
    v2.r?.success === true && calls2 === 0 && calls1 + calls2 <= 3 && sameCaps,
    { calls1, calls2, sameCaps, caps2: props2.map((p) => p.cap_rate?.status) })
  open({ refuse: { agent_action_ledger: "SIMULATED: permission denied" } })
  const v3 = await drive(() => recommend({ contactId: CI, limit: 5 }))
  const props3: any[] = v3.r?.properties ?? []
  check("A3 NEGATIVE when today's receipts cannot be read, NO paid lookup is made (a paid request is never repeated on an unread record): every cap rate is held and says so",
    G.__ZRA.rentCalls.length === 0 && props3.length === 5 && props3.every((p) => p.cap_rate?.status === "held") && props3.some((p) => /could not be read/.test(p.cap_rate?.reason ?? "")),
    { calls: G.__ZRA.rentCalls.length, caps: props3.map((p) => [p.cap_rate?.status, String(p.cap_rate?.reason ?? "").slice(0, 60)]), threw: v3.threw })
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// C1 + A5 — the agent's private meeting deck, and the channel planner's recipient reach
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const ORIGIN = APP_URL
const NOW = new Date("2026-12-10T15:00:00.000Z")
const PRES = id("d", 1)
const DOC_MEET = id("9", 101), DOC_SELL = id("9", 102), DOC_LEGACY = id("9", 103), DOC_EDU = id("9", 104)
const CS = id("c", 21), CS2 = id("c", 22), CO = id("c", 23)
const SHA = "b".repeat(64)

async function artifacts() {
  section("C1 — the agent's private meeting deck is never planned, granted, linked or opened outside the seats")
  const ap = await load("lib/documents/artifact-producer.ts")
  const sdu = await load("lib/storage/signed-doc-url.ts")
  const sc = await load("lib/security/secret-crypto.ts")
  const acts = await load("app/actions/artifact-pdf-actions.ts")
  check("[load] the artifact producer, the document door, the sealer and the studio door load", !ap.__err && !sdu.__err && !sc.__err && !acts.__err, [ap.__err, sdu.__err, sc.__err, acts.__err].filter(Boolean))
  if (ap.__err || sdu.__err || sc.__err) return
  let seals = 0
  const realSealer = { seal: sc.encryptSecret, open: sc.decryptSecret, isSealed: sc.isEncrypted }
  const counting = { seal: (p: string) => { seals++; return sc.encryptSecret(p) }, open: sc.decryptSecret, isSealed: sc.isEncrypted }
  const refOf = (name: string) => sdu.toDocumentRef("generated-documents", `${B1}/decks/${name}.pdf`)
  const deck = (name: string, o: { audience?: string; source?: Row; privacy?: string } = {}): Row => ({
    kind: "presentation_deck", title: "Your listing presentation", producer: "artifact_pdf", producer_version: "1", version: 1,
    source: o.source ?? { table: "listing_presentations", id: PRES }, sha256: SHA, page_count: 12, byte_size: 200_000,
    page_size: { name: "Letter", width: 612, height: 792 }, fonts_embedded: true, print_ready: true, privacy_class: o.privacy ?? "private_client",
    purpose: "listing_presentation", audience: "seller", principal_user_id: UA, prepared_by: UA, prepared_at: "2026-12-05T12:00:00.000Z",
    storage: { bucket: "generated-documents", path: `${B1}/decks/${name}.pdf`, ref: refOf(name) }, rights: { sources: [], images: [], refused: [] },
    verification: { ok: true, page_count: 12, sha256: SHA, byte_size: 200_000, at: "2026-12-05T12:00:00.000Z", problems: [] },
    approval: { by: UA, at: "2026-12-06T12:00:00.000Z", sha256: SHA, version: 1, basis: "principal" }, deliveries: [],
    qr: { qr_code_id: "q1", slug: "abc", scan_url: `${ORIGIN}/q/abc`, target_url: `${ORIGIN}/p/abc` }, toc: [], superseded_by: null, delegation: null,
    detail: { ...(o.audience ? { deck_audience: o.audience } : {}), presentation_id: PRES, thumbnail_ref: sdu.toDocumentRef("generated-documents", `${B1}/decks/${name}-p1.png`) },
  })
  const docRow = (docId: string, rec: Row, contactId: string = CS): Row => ({ id: docId, brokerage_id: B1, contact_id: contactId, agent_id: AGA, document_type: "presentation_deck", blob_url: rec.storage.ref, metadata: { artifact: rec }, created_at: "2026-12-06T12:00:00.000Z" })
  const RECS: Record<string, Row> = {
    [DOC_MEET]: deck("meeting-copy", { audience: "agent_meeting" }),
    [DOC_SELL]: deck("seller-copy", { audience: "seller_distribution", source: { table: "listing_presentations", id: `${PRES}--seller_distribution` } }),
    [DOC_LEGACY]: deck("before-audiences"),
    [DOC_EDU]: deck("buyer-education", { source: { table: "educational_deck", id: id("d", 2) } }),
  }
  const contact = (cid: string, agentId: string, first: string): Row => ({ id: cid, contact_id: cid, brokerage_id: B1, agent_id: agentId, first_name: first, mailing_address: "88 Pelican Point", mailing_city: "Navarre", mailing_state: "FL", mailing_zip: "32566", email_opt_out: false, sms_opt_out: false, direct_mail_opt_out: false })
  const consentRow = (cid: string, n: number): Row => ({ id: id("3", n), brokerage_id: B1, contact_id: cid, consented: true, channels: ["email", "sms"], purposes: ["requested_information"], consent_type: "email", created_at: "2026-11-20T12:00:00.000Z" })
  const deckWorld = () => mkMem({
    generated_documents: Object.entries(RECS).map(([docId, rec]) => docRow(docId, rec)),
    contacts: [contact(CS, AGA, "Morgan"), contact(CS2, AGA, "Riley"), contact(CO, AGB, "Quinn")],
    brokerages: [{ id: B1, name: "Harbor & Pine Realty", license_number: "BK3012345", license_state: "FL", address: "100 Gulf Breeze Pkwy", city: "Navarre", state: "FL", zip: "32566" }],
    users: [{ id: UA, brokerage_id: B1, user_type: "agent", location_id: null, status: "active", deleted_at: null }, { id: UB, brokerage_id: B1, user_type: "agent", location_id: null, status: "active", deleted_at: null }],
    agents: [{ id: AGA, user_id: UA, brokerage_id: B1, team_id: null, is_active: true }, { id: AGB, user_id: UB, brokerage_id: B1, team_id: null, is_active: true }],
    contact_consent_events: [consentRow(CS, 1), consentRow(CS2, 2), consentRow(CO, 3)],
  })
  const plan = async (docId: string, contactId: string) => { G.__ZRA.mem = deckWorld(); seals = 0; const d = await drive(() => ap.artifactChannelVariantsFor(G.__ZRA.mem, { brokerageId: B1, documentId: docId, contactId, origin: ORIGIN, sealer: counting, now: NOW })); return { r: d.r, seals, threw: d.threw } }
  const by = (r: any, ch: string) => (r?.ok ? r.variants : []).find((v: any) => v.channel === ch)
  const grantOf = (u: string | null) => { try { const g = new URL(String(u)).searchParams.get("g"); const o = g ? sc.decryptSecret(g) : null; return o ? JSON.parse(o) : null } catch { return null } }

  const meet = await plan(DOC_MEET, CS)
  const allRefusedPrivate = (r: any) => r?.ok === true && r.variants.length === 4 && r.variants.every((v: any) => v.send === false && v.link === null && v.thumbnail === null && /private meeting copy/.test(v.refused ?? "") && /net sheet/.test(v.refused ?? "") && /shareable copy/.test(v.refused ?? ""))
  check("C1 NEGATIVE the APPROVED agent_meeting deck, addressed to the seller: every channel (email, text, portal, mail) is refused with why — the private meeting copy carries the net sheet and the value range; send the shareable copy (round QZ: one name for the sendable copy, lane FL moved the pin, same assertion) — and NO share grant is minted",
    allRefusedPrivate(meet.r) && meet.seals === 0, { variants: meet.r?.ok ? meet.r.variants.map((v: any) => [v.channel, v.send, String(v.refused ?? "").slice(0, 70)]) : meet.r, seals: meet.seals, threw: meet.threw })
  const sell = await plan(DOC_SELL, CS)
  check("C1 POSITIVE the approved seller_distribution copy of the same presentation still plans: email, text and portal go with a door link minted for the seller (grants were sealed), mail prints",
    sell.r?.ok === true && ["email", "sms", "portal", "direct_mail"].every((ch) => by(sell.r, ch)?.send === true) && sell.seals > 0 && grantOf(by(sell.r, "email")?.link)?.c === CS && grantOf(by(sell.r, "email")?.link)?.i === DOC_SELL,
    { variants: sell.r?.ok ? sell.r.variants.map((v: any) => [v.channel, v.send, v.refused]) : sell.r, seals: sell.seals })
  const legacy = await plan(DOC_LEGACY, CS)
  check("C1 NEGATIVE a listing deck from before decks were produced per audience (no deck_audience — it was the full deck with the figures) is treated as the meeting copy: every channel refused, nothing minted (fail closed)",
    allRefusedPrivate(legacy.r) && legacy.seals === 0, legacy.r?.ok ? legacy.r.variants.map((v: any) => [v.channel, v.send]) : legacy.r)
  const edu = await plan(DOC_EDU, CS)
  check("C1 POSITIVE CONTROL the rule is narrow: an educational deck (no deck_audience, not a listing presentation) still plans its channels",
    edu.r?.ok === true && by(edu.r, "email")?.send === true && edu.seals > 0, edu.r?.ok ? edu.r.variants.map((v: any) => [v.channel, v.send, v.refused]) : edu.r)

  // THE DOCUMENT DOOR — a grant minted for the meeting deck (e.g. by an earlier send) no longer opens it; the seller copy's does.
  let signs = 0
  const doorDeps = () => ({
    actor: async () => ({ ok: false as const, reason: "unauthenticated" as const }), db: G.__ZRA.mem, rules: {} as any, sealer: realSealer, now: () => NOW,
    sign: async (_b: string, p: string, ttl: number) => { signs++; return { ok: true, url: `https://storage.example.test/${p}?sig=simulated`, ttlSeconds: ttl } },
  })
  const openWithGrant = async (docId: string) => {
    G.__ZRA.mem = deckWorld(); signs = 0
    const ref = RECS[docId].storage.ref
    const g = sdu.mintDocumentShareGrant(realSealer, { ref, purpose: "client_presentation", brokerageId: B1, rowId: docId, contactId: CS, now: NOW })
    const d = g.ok ? await drive(() => sdu.openDocumentReference(doorDeps() as any, ref, g.grant)) : { r: { mint: g }, threw: null }
    return { r: d.r, signs, threw: d.threw }
  }
  const oMeet = await openWithGrant(DOC_MEET), oSell = await openWithGrant(DOC_SELL)
  check("C1 NEGATIVE the document door refuses a share grant that names the meeting deck: the same 404 as an unknown file, and nothing is signed",
    oMeet.r?.status === 404 && oMeet.signs === 0, { status: oMeet.r?.status, signs: oMeet.signs, threw: oMeet.threw })
  check("C1 POSITIVE the same door opens the seller copy's grant for the seller (302 to a short-lived signed link)",
    oSell.r?.status === 302 && oSell.signs === 1 && oSell.r?.opened?.contactId === CS, { status: oSell.r?.status, signs: oSell.signs })
  const linkText = async (docId: string) => {
    G.__ZRA.mem = deckWorld(); seals = 0
    const body = `Here is the deck: ${sdu.documentOpenUrl(RECS[docId].storage.ref, ORIGIN)}`
    const d = await drive(() => sdu.grantDoorLinksInText(G.__ZRA.mem, body, { brokerageId: B1, recipientContactId: CS, sealer: counting, origin: ORIGIN, now: NOW }))
    return { r: d.r, seals }
  }
  const tMeet = await linkText(DOC_MEET), tSell = await linkText(DOC_SELL)
  check("C1 NEGATIVE an outgoing message that links the meeting deck gets NO share grant (the plain sign-in door link stays, which an outsider cannot open)",
    tMeet.r?.ok === true && tMeet.r.granted === 0 && tMeet.seals === 0 && !/[?&]g=/.test(tMeet.r.text ?? ""), tMeet.r)
  check("C1 POSITIVE the same message linking the seller copy is granted to the seller (one grant)", tSell.r?.ok === true && tSell.r.granted === 1 && /[?&]g=/.test(tSell.r.text ?? ""), tSell.r)

  // THE STUDIO — the shelf knows which file is the private copy, and the studio door refuses it end to end.
  G.__ZRA.mem = deckWorld()
  const listed = await drive(() => ap.listArtifacts(G.__ZRA.mem, { brokerageId: B1, agentId: AGA, seeAll: true, userId: UA }))
  const flag = (docId: string) => (listed.r?.ok ? listed.r.items : []).find((i: any) => i.documentId === docId)?.privateMeetingCopy
  check("C1 POSITIVE the studio's shelf marks the meeting deck and the pre-audience deck as the private meeting copy, and the seller copy and the educational deck as not",
    listed.r?.ok === true && flag(DOC_MEET) === true && flag(DOC_LEGACY) === true && flag(DOC_SELL) === false && flag(DOC_EDU) === false,
    listed.r?.ok ? listed.r.items.map((i: any) => [i.documentId.slice(0, 9), i.privateMeetingCopy]) : listed)
  const door = async (wc: unknown, body: unknown) => { G.__ZRA.mem = deckWorld(); G.__ZRA.wc = wc; try { return await drive(() => fn(acts, "getArtifactChannelVariantsAction")(body)) } finally { G.__ZRA.wc = undefined } }
  const seatA = { ok: true, userId: UA, brokerageId: B1, userType: "agent", agentId: AGA }
  const dMeet = await door(seatA, { documentId: DOC_MEET, contactId: CS })
  check("C1 NEGATIVE through the studio's door (the session's agent, their own seller): the meeting deck comes back with every channel refused and no link",
    dMeet.r?.success === true && dMeet.r.variants.length === 4 && dMeet.r.variants.every((v: any) => v.send === false && v.link === null && /private meeting copy/.test(v.refused ?? "")),
    dMeet.r?.success ? dMeet.r.variants.map((v: any) => [v.channel, v.send]) : dMeet.r ?? dMeet.threw)
  // Supplement (comment-stripped JSX): the control that opens the variants is not offered for the private copy.
  const studio = blankStrings(stripComments(src("app/dashboard/marketing/studio/components/artifact-pdf-studio.tsx"), { jsx: true }), { jsx: true })
  const studioRaw = stripComments(src("app/dashboard/marketing/studio/components/artifact-pdf-studio.tsx"), { jsx: true })
  const goesOutAt = studioRaw.indexOf("How it goes out")
  // The condition that renders the control: from the `{(` that opens the conditional render to the `<button` it renders.
  const buttonAt = goesOutAt >= 0 ? studio.lastIndexOf("<button", goesOutAt) : -1
  const guardLine = buttonAt >= 0 ? studio.slice(Math.max(0, studio.lastIndexOf("{(", buttonAt)), buttonAt) : ""
  check("C1 POSITIVE (supplement) the studio offers no \"How it goes out\" control on the private copy (the condition reads privateMeetingCopy) and says why in words",
    // round QZ (lane FD): the sendable copy is named "the shareable copy" across the studio (one name per thing) — same assertion
    goesOutAt > 0 && /!\s*a\.privateMeetingCopy/.test(guardLine) && /never sent/.test(studioRaw) && /Send the shareable copy instead/.test(studioRaw), guardLine.slice(-200))

  section("A5 — the channel planner plans only for a contact the person reaches, and a private file only for its own contact")
  const dOwn = await door(seatA, { documentId: DOC_SELL, contactId: CS })
  check("A5 POSITIVE the agent's own contact, the file addressed to them: all four variants of the approved bytes, links minted for that contact",
    dOwn.r?.success === true && dOwn.r.variants.length === 4 && dOwn.r.variants.every((v: any) => v.send === true) && grantOf(dOwn.r.variants.find((v: any) => v.channel === "email")?.link ?? null)?.c === CS,
    dOwn.r?.success ? dOwn.r.variants.map((v: any) => [v.channel, v.refused]) : dOwn.r ?? dOwn.threw)
  const dOther = await door(seatA, { documentId: DOC_SELL, contactId: CO })
  const otherText = JSON.stringify(dOther.r ?? {})
  check("A5 NEGATIVE another agent's contact (same workspace) → refused before anything about them is read: no variant, no link, not even their first name",
    dOther.r?.success === false && /can't reach that contact/.test(dOther.r.error ?? "") && !("variants" in (dOther.r ?? {})) && !otherText.includes("Quinn") && !/[?&]g=/.test(otherText),
    dOther.r ?? dOther.threw)
  const dOwn2 = await door(seatA, { documentId: DOC_SELL, contactId: CS2 })
  const own2Text = JSON.stringify(dOwn2.r ?? {})
  check("A5 NEGATIVE the agent's OTHER contact, a private file addressed to someone else → EVERY channel (email and text too, not only the portal) is refused: addressed to another contact, no link, no name read",
    dOwn2.r?.success === true && dOwn2.r.variants.length === 4 && dOwn2.r.variants.every((v: any) => v.send === false && v.link === null && /addressed to another contact/.test(v.refused ?? "")) && !own2Text.includes("Riley") && !/[?&]g=/.test(own2Text),
    dOwn2.r?.success ? dOwn2.r.variants.map((v: any) => [v.channel, v.send, String(v.refused ?? "").slice(0, 60)]) : dOwn2.r ?? dOwn2.threw)
  check("A5 · no refusal a person reads names a code or a record id", [dOther.r?.error ?? "", ...(dOwn2.r?.variants ?? []).map((v: any) => v.refused ?? "")].every((t: string) => !ENUM_OR_UUID.test(t)), [dOther.r?.error, dOwn2.r?.variants?.[0]?.refused])
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// C1b — the studio's Create makes the copy the person chose: the private meeting copy, or the seller copy (none of the figures)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const PRES_B = id("d", 3)
// The presentation's figures (what the seller copy must never print) and a stored plan whose words WRITE one of them.
const NET_B = [
  { pricePoint: "conservative", listPrice: 397900, estimatedCommission: 23874, estimatedClosingCosts: 5585, estimatedSellerProceeds: 368441, breakdown: {} },
  { pricePoint: "target", listPrice: 432500, estimatedCommission: 25950, estimatedClosingCosts: 5828, estimatedSellerProceeds: 400722, breakdown: {} },
  { pricePoint: "aspirational", listPrice: 467100, estimatedCommission: 28026, estimatedClosingCosts: 6070, estimatedSellerProceeds: 433004, breakdown: {} },
]
const FIGURES_B = [410000, 432500, 455000, ...NET_B.flatMap((r) => [r.listPrice, r.estimatedCommission, r.estimatedClosingCosts, r.estimatedSellerProceeds])]
const PLAN_B = { comingSoonStrategy: "Launch as Coming Soon at $432,500 for a week while photos are finished.", photographyPlan: "Professional photography and a floor plan.", openHousePlan: "First open house the weekend after going active.", digitalChannels: ["MLS", "Brokerage website"], printChannels: ["Feature sheets"], mlsHighlights: ["Updated kitchen", "Fenced yard"], predictedDom: null, recommendedTier: "essential" }
const SLIDES_B = [
  { title: "12 Oak Street, Pace, FL", layout: "title", content: { description: "A three-bedroom home on a quiet street, with an updated kitchen.", propertyFacts: { beds: 3, baths: 2, sqft: 1840, yearBuilt: 1998 } } },
  { title: "Pricing Your Home", layout: "title", content: { propertyAddress: "12 Oak Street, Pace, FL", subtitle: "Strategy + Marketing + Net to You" } },
  { title: "Estimated Value Range", layout: "value-range", content: { low: 410000, mid: 432500, high: 455000, narrative: "Recent nearby sales support a range centred on the target." } },
  { title: "Net to You at 3 Price Points", layout: "net-sheet", content: { rows: NET_B } },
  { title: "Marketing Plan", layout: "marketing", content: PLAN_B },
  { title: "Required Forms", layout: "next-steps", content: { forms: ["Listing agreement", "Seller's disclosure"], state: "FL", note: "These are the documents we'll execute together to launch your listing." } },
  { title: "Timeline", layout: "timeline", content: { steps: [{ day: "Today", label: "Listing agreement signed" }, { day: "Day 1-3", label: "Photography + final prep" }, { day: "Day 8", label: "MLS active" }] } },
]
const req = createRequire(join(process.cwd(), "package.json"))
/** The proof's own PDF reader — it READS the stored bytes (pdf.js through pdf-parse, as scripts/wave157-d-guard.ts reads them). */
async function pdfText(bytes: Uint8Array): Promise<string> {
  const pdfParse = req("pdf-parse/lib/pdf-parse.js")
  const pages: string[] = []
  await quiet(() => pdfParse({ data: new Uint8Array(bytes) } as never, {
    pagerender: async (pd: any) => { const tc = await pd.getTextContent({ normalizeWhitespace: true, disableCombineTextItems: false }); const t = tc.items.map((it: any) => it.str).join(" ").replace(/\s+/g, " "); pages.push(t); return t },
  }))
  return pages.join("\n")
}
/** The seller's figures a text writes, as a person reads them ("432,500" — with or without the dollar sign). */
const figuresIn = (t: string): number[] => FIGURES_B.filter((v) => t.includes(v.toLocaleString("en-US")))
/** A refused read, chainable as PostgREST's builder is (`.eq().maybeSingle()` → `{ data: null, error }`). */
const refusedChain = (message: string): any => { const res = { data: null, error: { message, code: "42501" } }; const p: any = new Proxy({}, { get: (_t, k) => (k === "then" ? (ok: any, ko: any) => Promise.resolve(res).then(ok, ko) : () => p) }); return p }

async function sellerCopy() {
  section("C1b — the studio's Create makes the copy chosen: the private meeting copy, or the seller copy with none of the seller's figures")
  const acts = await load("app/actions/artifact-pdf-actions.ts")
  check("[load] the studio door loads", !acts.__err, acts.__err)
  if (acts.__err) return
  const uploads: Array<{ bucket: string; path: string; bytes: Uint8Array }> = []
  const world = (o: { refuseFigureRead?: boolean } = {}): MemClient => {
    uploads.length = 0
    const m = mkMem({
      brokerages: [{ id: B1, name: "Harbor & Pine Realty", license_number: "BK3012345", license_state: "FL", address: "100 Gulf Breeze Pkwy", city: "Navarre", state: "FL", zip: "32566", is_demo: false }],
      users: [{ id: UA, brokerage_id: B1, user_type: "agent", first_name: "Dana", last_name: "Reyes", email: "dana@harbor.test", location_id: null, status: "active", deleted_at: null }],
      agents: [{ id: AGA, user_id: UA, brokerage_id: B1, team_id: null, is_active: true }],
      contacts: [{ id: CS, contact_id: CS, brokerage_id: B1, agent_id: AGA, first_name: "Morgan", last_name: "Seller", mailing_address: "88 Pelican Point", mailing_city: "Navarre", mailing_state: "FL", mailing_zip: "32566", email_opt_out: false, sms_opt_out: false, direct_mail_opt_out: false }],
      contact_consent_events: [{ id: id("3", 9), brokerage_id: B1, contact_id: CS, consented: true, channels: ["email", "sms"], purposes: ["requested_information"], consent_type: "email", created_at: "2026-11-20T12:00:00.000Z" }],
      listing_presentations: [{ id: PRES_B, brokerage_id: B1, agent_user_id: UA, contact_id: CS, appointment_id: null, appointment_at: "2026-11-14T16:00:00.000Z", property_address: "12 Oak Street, Pace, FL", state: "FL", cma_low_value: 410000, cma_mid_value: 432500, cma_high_value: 455000, cma_confidence: 0.82, cma_narrative: "x", net_sheet: NET_B, marketing_plan: PLAN_B, slide_deck: SLIDES_B, built_at: "2026-11-12T15:00:00.000Z", created_at: "2026-11-12T15:00:00.000Z", status: "ready" }],
      generated_documents: [], qr_codes: [],
    })
    const from0 = (m as any).from.bind(m)
    ;(m as any).from = (t: string) => {
      const b: any = from0(t)
      if (!b.like) b.like = (c: string, p: string) => b.ilike(c, p)
      // The seller-figure screen's read (the figure columns WITHOUT the deck) is refused; the producer's own read of the deck is not.
      if (o.refuseFigureRead && t === "listing_presentations") { const sel = b.select.bind(b); b.select = (cols?: string, ...rest: any[]) => (/cma_mid_value/.test(String(cols)) && !/slide_deck/.test(String(cols)) ? refusedChain("SIMULATED: permission denied for the seller's figures") : sel(cols, ...rest)) }
      return b
    }
    ;(m as any).storage = { from: (bucket: string) => ({
      upload: async (path: string, bytes: Uint8Array) => { uploads.push({ bucket, path, bytes: new Uint8Array(bytes) }); return { data: { path }, error: null } },
      remove: async (paths: string[]) => { for (const p of paths) { const i = uploads.findIndex((x) => x.bucket === bucket && x.path === p); if (i >= 0) uploads.splice(i, 1) } return { data: [], error: null } },
      getPublicUrl: (p: string) => ({ data: { publicUrl: `https://public.example.test/${bucket}/${p}` } }),
      createSignedUrl: async (p: string) => ({ data: { signedUrl: `https://signed.example.test/${bucket}/${p}?t=1` }, error: null }),
    }) }
    return m
  }
  const seatA = { ok: true, userId: UA, brokerageId: B1, userType: "agent", agentId: AGA }
  const as = async (f: () => Promise<any>) => { G.__ZRA.wc = seatA; try { return await drive(f) } finally { G.__ZRA.wc = undefined } }
  const decks = () => rows("generated_documents").filter((r) => r.document_type === "presentation_deck")
  const recOf = (r: Row | undefined) => (r?.metadata?.artifact ?? null) as Row | null
  const textOf = async (r: Row | undefined) => { const ref = /^docref:\/\/([^/]+)\/(.+)$/.exec(String(recOf(r)?.storage?.ref ?? r?.blob_url ?? "")); const up = ref ? uploads.find((x) => x.bucket === ref[1] && x.path === ref[2]) : null; return up ? await pdfText(up.bytes) : "" }
  const make = (body: Record<string, unknown>) => as(() => fn(acts, "createListingPresentationPdfAction")({ presentationId: PRES_B, pageSize: "slide_16x9", ...body }))

  // ── THE SELLER COPY ──
  G.__ZRA.mem = world()
  const sell = await make({ audience: "seller_distribution" })
  const sellRow = decks().find((r) => r.id === sell.r?.documentId)
  const sellRec = recOf(sellRow)
  const sellText = await textOf(sellRow)
  const sellSections = JSON.stringify(sellRec?.detail?.sections ?? [])
  const approvedSell = sellRec ? await as(() => fn(acts, "approveArtifactAction")({ documentId: sellRow!.id, sha256: sellRec.sha256 })) : { r: null }
  const planSell = sellRec ? await as(() => fn(acts, "getArtifactChannelVariantsAction")({ documentId: sellRow!.id, contactId: CS })) : { r: null }
  const sellVariants: any[] = planSell.r?.success ? planSell.r.variants : []
  check("C1b POSITIVE the studio's Create, asked for the seller copy, makes it through the ONE producer (its own version line, deck_audience seller_distribution, no value range on the record); approved, it plans email, text, portal and mail for the seller",
    sell.r?.success === true && sellRec?.detail?.deck_audience === "seller_distribution" && String(sellRec?.source?.id ?? "").endsWith("--seller_distribution") && sellRec?.detail?.cma == null
      && approvedSell.r?.success === true && sellVariants.length === 4 && ["email", "sms", "portal", "direct_mail"].every((ch) => sellVariants.find((v) => v.channel === ch)?.send === true),
    { made: sell.r ?? sell.threw, audience: sellRec?.detail?.deck_audience, approved: approvedSell.r, variants: sellVariants.map((v) => [v.channel, v.send, String(v.refused ?? "").slice(0, 60)]) })
  check("C1b POSITIVE the seller copy's TEXT (read from the stored PDF), its chapters' narration and every channel's words hold no net-sheet or value-range figure — and it still prints the full deck (the price explained, the net sheet explained)",
    sellText.length > 200 && figuresIn(sellText).length === 0 && figuresIn(sellSections).length === 0 && sellVariants.every((v) => figuresIn(String(v.text ?? "")).length === 0)
      && /comparative market analysis/.test(sellText) && /estimates what you keep/.test(sellText),
    { inText: figuresIn(sellText), inSections: figuresIn(sellSections), chars: sellText.length, explained: [/comparative market analysis/.test(sellText), /estimates what you keep/.test(sellText)] })

  // ── THE MEETING COPY ── (the same door; the default when no copy is named, as it always was)
  G.__ZRA.mem = world()
  const meet = await make({ audience: "agent_meeting" })
  const meetRow = decks().find((r) => r.id === meet.r?.documentId)
  const meetRec = recOf(meetRow)
  const meetText = await textOf(meetRow)
  check("C1b positive control: the meeting copy made by the same door DOES print the seller's figures (so the reader above can see one), and on the presentation's own line",
    meet.r?.success === true && meetRec?.detail?.deck_audience === "agent_meeting" && figuresIn(meetText).includes(432500) && figuresIn(meetText).includes(400722),
    { made: meet.r ?? meet.threw, figures: figuresIn(meetText) })
  const approvedMeet = meetRec ? await as(() => fn(acts, "approveArtifactAction")({ documentId: meetRow!.id, sha256: meetRec.sha256 })) : { r: null }
  const planMeet = meetRec ? await as(() => fn(acts, "getArtifactChannelVariantsAction")({ documentId: meetRow!.id, contactId: CS })) : { r: null, body: null, threw: null }
  const meetVariants: any[] = planMeet.r?.success ? planMeet.r.variants : []
  check("C1b NEGATIVE the meeting copy the studio makes, even APPROVED, is still refused on every channel (email, text, portal, mail) with why, and no link is minted",
    approvedMeet.r?.success === true && meetVariants.length === 4 && meetVariants.every((v) => v.send === false && v.link === null && /private meeting copy/.test(v.refused ?? "")),
    { approved: approvedMeet.r, variants: planMeet.r?.success ? meetVariants.map((v) => [v.channel, v.send]) : planMeet.r ?? planMeet.threw })
  G.__ZRA.mem = world()
  const dflt = await make({})
  const dfltRec = recOf(decks().find((r) => r.id === dflt.r?.documentId))
  check("C1b POSITIVE when no copy is named the door makes the meeting copy — what Create has always made (the private copy is the safe default: it can never be sent)",
    dflt.r?.success === true && dfltRec?.detail?.deck_audience === "agent_meeting", { made: dflt.r ?? dflt.threw, audience: dfltRec?.detail?.deck_audience })
  G.__ZRA.mem = world()
  const odd = await make({ audience: "everyone" })
  check("C1b NEGATIVE a copy the door does not know is refused in words — never silently made as either copy (nothing produced)",
    odd.r?.success === false && /Choose which copy/.test(odd.r.error ?? "") && decks().length === 0 && uploads.length === 0, { made: odd.r ?? odd.threw, decks: decks().length })

  // ── A SLIDE THAT WRITES A FIGURE, and A SCREEN THAT CANNOT RUN ──
  const refused: string[] = sellRec?.rights?.refused ?? []
  check("C1b NEGATIVE a stored slide whose words write the seller's figure (the plan: \"Coming Soon at $432,500\") never prints it in the seller copy: that slide is LEFT OUT, the agent is told which slide and which figure in words (never the figure), and the meeting copy still prints it",
    sell.r?.success === true && !/Coming Soon at/.test(sellText) && /Coming Soon at/.test(meetText) && refused.some((x) => /marketing-plan slide/.test(x) && /value estimate|list price/.test(x) && /leaves it out/.test(x)) && refused.every((x) => figuresIn(x).length === 0),
    { refused, sellerHasLine: /Coming Soon at/.test(sellText) })
  G.__ZRA.mem = world({ refuseFigureRead: true })
  const blind = await make({ audience: "seller_distribution" })
  check("C1b NEGATIVE a seller copy whose figure screen CANNOT RUN (the read of the seller's figures is refused) is refused in words and never produced: no file, no stored bytes, no version",
    blind.r?.success === false && /not printed/.test(blind.r.error ?? "") && /screened/.test(blind.r.error ?? "") && decks().length === 0 && uploads.length === 0,
    { made: blind.r ?? blind.threw, decks: decks().length, uploads: uploads.length })
  check("C1b · no refusal or left-out note a person reads names a code, a record id or a figure",
    [odd.r?.error ?? "", blind.r?.error ?? "", ...refused].every((t) => !ENUM_OR_UUID.test(t) && figuresIn(t).length === 0), [odd.r?.error, blind.r?.error, refused[0]])

  // ── REORDER keeps the copy ──
  G.__ZRA.mem = world()
  const sell2 = await make({ audience: "seller_distribution" })
  const firstRow = decks().find((r) => r.id === sell2.r?.documentId)
  const order = recOf(firstRow)?.detail?.slide_order as number[] | undefined
  const re = order?.length ? await as(() => fn(acts, "restructureArtifactAction")({ documentId: firstRow!.id, order: [...order.slice(0, -2), order[order.length - 1], order[order.length - 2]] })) : { r: null, threw: "no slide order" }
  const reRow = decks().find((r) => r.id === re.r?.documentId)
  const reText = await textOf(reRow)
  check("C1b POSITIVE reordering the seller copy on the shelf makes a NEW seller copy (same line, deck_audience seller_distribution, screened again) — never the meeting copy with the figures",
    re.r?.success === true && !!reRow && reRow.id !== firstRow?.id && recOf(reRow)?.detail?.deck_audience === "seller_distribution" && recOf(reRow)?.source?.id === recOf(firstRow)?.source?.id && reText.length > 200 && figuresIn(reText).length === 0,
    { re: re.r ?? re.threw, audience: recOf(reRow)?.detail?.deck_audience, figures: figuresIn(reText) })

  // Supplement (comment-stripped JSX): the studio asks which copy, in words, and passes the choice to the door.
  const studioRaw = stripComments(src("app/dashboard/marketing/studio/components/artifact-pdf-studio.tsx"), { jsx: true })
  // round QZ (lane FD): the two copies were renamed in plain words (reviewer B: "Seller copy … None of the seller's figures" read as
  // a contradiction) — the same assertion on the new labels
  check("C1b POSITIVE (supplement) the studio's Create asks which copy — \"Meeting copy — private, includes the net sheet and value range\" or \"Shareable copy — no net sheet or value range\" — and hands the choice to the door",
    studioRaw.includes("Meeting copy — private, includes the net sheet and value range") && studioRaw.includes("Shareable copy — no net sheet or value range") && /createListingPresentationPdfAction\(\{[^}]*audience:\s*deckAudience/.test(studioRaw),
    (studioRaw.match(/createListingPresentationPdfAction\([^)]*\)/) ?? [""])[0].slice(0, 200))
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// A4 + B5 — on-camera releases: who may withdraw one, and which video and person one covers
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const VA = id("f", 1), VX = id("f", 2), VY = id("f", 3)
const R_PIN = id("5", 1), R_FREE = id("5", 2), R_VX = id("5", 3), R_CA = id("5", 4), R_NONE = id("5", 5), R_VY = id("5", 9)
const CA = id("c", 31), CB = id("c", 32)

async function releases() {
  section("A4 — an on-camera release is withdrawn only by whoever reaches it")
  const vs = await load("lib/video/video-staging.ts")
  const hold = await load("lib/video/video-render-hold.ts")
  const acts = await load("app/dashboard/marketing/video-staging/actions.ts")
  check("[load] the release survivor, the render door and the staging doors load", !vs.__err && !hold.__err && !acts.__err, [vs.__err, hold.__err, acts.__err].filter(Boolean))
  const VERSION = typeof vs.ON_CAMERA_RELEASE_TEXT_VERSION === "string" ? vs.ON_CAMERA_RELEASE_TEXT_VERSION : "2026-12-v1"
  // A recorded release carries the SHA-256 of the exact words signed, and verifyOnCameraReleases reads it (wave 159 round QZ,
  // integration) — so the fixture carries the real fingerprint of the text in force, never a placeholder.
  const TEXT_SHA = (await import("node:crypto")).createHash("sha256").update(String(vs.ON_CAMERA_RELEASE_TEXT ?? "")).digest("hex")
  const rel = (rid: string, o: Row = {}): Row => ({
    id: rid, brokerage_id: B1, video_project_id: null, subject_name: "Sample Client", subject_contact_id: null, is_minor: false, guardian_name: null,
    guardian_signed_name: null, signed_name: "Sample Client", signature_method: "typed_name", release_text_version: VERSION, release_text_sha256: TEXT_SHA,
    uses_organic: true, uses_paid: true, signed_at: "2026-12-01T00:00:00.000Z", recorded_by: UA, revoked_at: null, revoked_by: null, revoked_reason: null, ...o,
  })
  const videoWorld = () => mkMem({
    brokerages: [{ id: B1, name: "Fixture Realty" }],
    users: [{ id: UA, brokerage_id: B1, user_type: "agent" }, { id: UB, brokerage_id: B1, user_type: "agent" }, { id: UADM, brokerage_id: B1, user_type: "broker" }, { id: ULEAD, brokerage_id: B1, user_type: "team_lead" }],
    agents: [{ id: AGA, user_id: UA, brokerage_id: B1, is_active: true }, { id: AGB, user_id: UB, brokerage_id: B1, is_active: true }],
    ai_video_projects: [{ id: VA, brokerage_id: B1, agent_id: AGA, video_type: "testimonial", video_metadata: {} }],
    on_camera_releases: [rel(R_PIN, { video_project_id: VA }), rel(R_FREE)],
  })
  const seat = (userId: string, agentId: string | null, role: string) => ({ userId, agentId, brokerageId: B1, teamId: null, userType: role, role, isAuthenticated: true, isImpersonating: false })
  const scopeOf = (kind: string, agentIds: string[] = []) => ({ brokerageId: B1, kind, canWrite: true, locationIds: [], teamIds: [], agentIds, userIds: [], agentLocations: {} })
  const withdraw = async (who: any, releaseId: string, scope: any = null) => {
    G.__ZRA.mem = videoWorld(); G.__ZRA.ctx = who; G.__ZRA.scope = scope
    try {
      const d = await drive(() => fn(acts, "withdrawOnCameraReleaseAction")(releaseId, "asked to come down"))
      const row = rows("on_camera_releases").find((r) => r.id === releaseId)
      const receipt = rows("agent_action_ledger").some((r) => r.action === "marketing.on_camera_release.withdraw")
      return { r: d.r, threw: d.threw, revoked: !!row?.revoked_at, revokedBy: row?.revoked_by ?? null, receipt }
    } finally { G.__ZRA.ctx = null; G.__ZRA.scope = null }
  }
  const nPinB = await withdraw(seat(UB, AGB, "agent"), R_PIN)
  check("A4 NEGATIVE another agent in the same brokerage cannot withdraw a release signed for a video that is not theirs: refused in words, the release stands, no withdrawal receipt",
    nPinB.r?.success === false && /Only the agent who made this video, or a leader who oversees them/.test(nPinB.r.error ?? "") && !nPinB.revoked && !nPinB.receipt, nPinB)
  const nFreeB = await withdraw(seat(UB, AGB, "agent"), R_FREE)
  check("A4 NEGATIVE a release that names no video: another agent (not its recorder) cannot withdraw it",
    nFreeB.r?.success === false && /only the person who recorded it or a brokerage-wide admin/.test(nFreeB.r.error ?? "") && !nFreeB.revoked && !nFreeB.receipt, nFreeB)
  const nFreeLead = await withdraw(seat(ULEAD, null, "team_lead"), R_FREE, scopeOf("teams", [AGA]))
  check("A4 NEGATIVE a leader whose reach is narrower than the whole brokerage cannot withdraw a release that names no video (it is tied to no work they oversee)",
    nFreeLead.r?.success === false && !nFreeLead.revoked && !nFreeLead.receipt, nFreeLead)
  const nPinLead = await withdraw(seat(ULEAD, null, "team_lead"), R_PIN, scopeOf("teams", [AGB]))
  check("A4 NEGATIVE a leader who does not oversee the video's agent cannot withdraw its release",
    nPinLead.r?.success === false && /outside the teams or offices you oversee/.test(nPinLead.r.error ?? "") && !nPinLead.revoked, nPinLead)
  const pPinA = await withdraw(seat(UA, AGA, "agent"), R_PIN)
  check("A4 POSITIVE the video's own agent withdraws its release: one stamp naming who withdrew it, and one receipt",
    pPinA.r?.success === true && pPinA.revoked && pPinA.revokedBy === UA && pPinA.receipt, pPinA)
  const pPinLead = await withdraw(seat(ULEAD, null, "team_lead"), R_PIN, scopeOf("teams", [AGA]))
  check("A4 POSITIVE a leader who oversees the video's agent (write reach) withdraws its release", pPinLead.r?.success === true && pPinLead.revoked && pPinLead.revokedBy === ULEAD, pPinLead)
  const pFreeA = await withdraw(seat(UA, AGA, "agent"), R_FREE)
  check("A4 POSITIVE a release that names no video: the person who recorded it withdraws it", pFreeA.r?.success === true && pFreeA.revoked && pFreeA.revokedBy === UA, pFreeA)
  const pFreeAdm = await withdraw(seat(UADM, null, "broker"), R_FREE, scopeOf("tenant"))
  check("A4 POSITIVE a release that names no video: a brokerage-wide admin with write reach withdraws it", pFreeAdm.r?.success === true && pFreeAdm.revoked && pFreeAdm.revokedBy === UADM, pFreeAdm)
  const nCross = await withdraw({ ...seat(UB, AGB, "agent"), brokerageId: B2 }, R_PIN)
  check("A4 CONTROL a seat in another brokerage finds no such release (tenant from the session; held at base too)", nCross.r?.success === false && !nCross.revoked, nCross)
  // The ownership read is a NEW use of the packet-only table (m1470, written, not applied): on today's live schema it must
  // refuse in words that name the packet, and the withdraw door must withdraw nothing. Registered in
  // docs/operations/WAVE159-OWNER-SQL-PACKETS.md, Packet — m1470, "Code waiting on this packet".
  if (typeof vs.readOnCameraReleaseOwnership === "function") {
    const memOff = mkMem({ brokerages: [{ id: B1, name: "Fixture Realty" }] }, { missingTables: ["on_camera_releases"] })
    let off: any, offThrew = false
    try { off = await vs.readOnCameraReleaseOwnership(memOff, { brokerageId: B1, releaseId: R_PIN }) } catch (e) { offThrew = true; off = String(e) }
    const memOn = videoWorld()
    const on: any = await vs.readOnCameraReleaseOwnership(memOn, { brokerageId: B1, releaseId: R_PIN }).catch((e: unknown) => String(e))
    check("A4 PACKET-ONLY READ (m1470 NOT applied) — on today's live schema (no on_camera_releases) the ownership read refuses in words that name owner packet m1470, never throws, and names no video or recorder",
      !offThrew && off?.ok === false && /m1470/.test(String(off?.error ?? "")) && !("videoProjectId" in (off ?? {})), off)
    check("A4 PACKET-ONLY READ POSITIVE CONTROL — on the post-packet schema the same read names the video the release was signed for and who recorded it",
      on?.ok === true && on.videoProjectId === VA && on.recordedBy === UA, on)
  } else {
    check("A4 PACKET-ONLY READ (m1470 NOT applied) — readOnCameraReleaseOwnership exists (absent at base: the withdraw door read no ownership)", false, "absent")
  }

  section("B5 — a release covers only the video and the person it was signed for")
  const subjectsVY = [{ release_id: R_VX, name: "Sample Client", contact_id: CA, attached_by: UA }]
  const relWorld = () => mkMem({
    brokerages: [{ id: B1, name: "Fixture Realty" }],
    users: [{ id: UA, brokerage_id: B1, user_type: "agent" }], agents: [{ id: AGA, user_id: UA, brokerage_id: B1, is_active: true }],
    ai_video_projects: [
      { id: VX, brokerage_id: B1, agent_id: AGA, video_type: "testimonial", video_metadata: { on_camera_subjects: [{ release_id: R_VX, name: "Sample Client", contact_id: CA, attached_by: UA }] } },
      { id: VY, brokerage_id: B1, agent_id: AGA, video_type: "testimonial", video_metadata: { on_camera_subjects: subjectsVY, brand: "kept" } },
    ],
    // Round QZ (lane SQ-R2, review C-1): a release covers only the video it is pinned to, so the person-pinned release (R_CA) and
    // the contact-less one (R_VY) are recorded FOR video Y; R_NONE is a release whose video is gone (pinned to none).
    on_camera_releases: [rel(R_VX, { video_project_id: VX, subject_contact_id: CA }), rel(R_CA, { video_project_id: VY, subject_contact_id: CA }), rel(R_VY, { video_project_id: VY }), rel(R_NONE)],
  })
  const verify = async (subjects: any[], videoId: string | null, use = "paid") => { G.__ZRA.mem = relWorld(); return (await drive(() => fn(vs, "verifyOnCameraReleases")(G.__ZRA.mem, { brokerageId: B1, subjects, use, videoId }))).r }
  const sub = (releaseId: string, o: Row = {}) => ({ releaseId, name: "Sample Client", ...o })
  const wrongVideo = await verify([sub(R_VX, { contactId: CA, attachedBy: UA })], VY)
  check("B5 NEGATIVE a release signed for video X does not cover video Y (refused, naming why)", wrongVideo?.ok === false && /signed for a different video/.test((wrongVideo.reasons ?? []).join(" ")), wrongVideo)
  const wrongPerson = await verify([sub(R_CA, { contactId: CB, attachedBy: UA })], VY)
  check("B5 NEGATIVE a release signed by contact A does not cover the person this video names (contact B)", wrongPerson?.ok === false && /different person/.test((wrongPerson.reasons ?? []).join(" ")), wrongPerson)
  const wrongName = await verify([{ releaseId: R_VY, name: "Someone Else", attachedBy: UA }], VY)
  check("B5 NEGATIVE a release signed in another person's name does not cover the person on camera", wrongName?.ok === false && /signed by someone else/.test((wrongName.reasons ?? []).join(" ")), wrongName)
  const unattached = await verify([sub(R_NONE)], VY)
  const attachedNone = await verify([sub(R_NONE, { attachedBy: UA })], VY)
  check("B5 NEGATIVE (round QZ, SQ-R2 review C-1) a release tied to no video covers nothing — whether or not anyone attached it to this video (round Z let an attached one count)",
    unattached?.ok === false && attachedNone?.ok === false && [unattached, attachedNone].every((x) => /tied to no video/.test((x?.reasons ?? []).join(" "))), { unattached, attachedNone })
  const rightVideo = await verify([sub(R_VX, { contactId: CA })], VX)
  const rightPerson = await verify([sub(R_CA, { contactId: CA })], VY)
  const pinnedNoContact = await verify([sub(R_VY, { attachedBy: UA })], VY)
  check("B5 POSITIVE the release signed for this video, the release this person signed for this video, and a release signed for this video that names no contact each verify for paid use",
    rightVideo?.ok === true && rightPerson?.ok === true && pinnedNoContact?.ok === true, { rightVideo, rightPerson, pinnedNoContact })
  // THE RENDER DOOR — every render path passes through it.
  const runHold = async (projectId: string) => { G.__ZRA.mem = relWorld(); return (await drive(() => fn(hold, "evaluateVideoRenderHold")({ supabase: G.__ZRA.mem, actor: { userId: UA, brokerageId: B1 }, script: "In their own words, three weeks after closing.", projectId, fileEscalation: false, catalogue: { state: "loaded", rows: [] } }))).r }
  const onCam = (d: any) => (d?.reasons ?? []).filter((r: string) => /on-camera release/.test(r)).join(" ")
  const hY = await runHold(VY), hX = await runHold(VX)
  check("B5 NEGATIVE the render door HOLDS video Y, whose subject list names the release signed for video X", hY?.hold === true && /different video/.test(onCam(hY)), hY?.reasons)
  check("B5 POSITIVE the render door raises no on-camera hold on video X, the video that release was signed for", !!hX && onCam(hX) === "", hX?.reasons)
  const attach = async (releaseId: string, attachedByUserId: string | null) => {
    G.__ZRA.mem = relWorld()
    const before = JSON.stringify(rows("ai_video_projects").find((r) => r.id === VY)?.video_metadata)
    const r = (await drive(() => fn(vs, "attachOnCameraReleaseToVideo")(G.__ZRA.mem, { brokerageId: B1, videoId: VY, releaseId, attachedByUserId }))).r
    const after = rows("ai_video_projects").find((x) => x.id === VY)?.video_metadata
    return { r, unchanged: before === JSON.stringify(after), after }
  }
  const aPinned = await attach(R_VX, UA)
  check("B5 NEGATIVE naming video X's release on video Y is refused, and video Y is untouched", aPinned.r?.ok === false && /different video/.test(aPinned.r.error ?? "") && aPinned.unchanged, aPinned.r)
  const aUnpinned = await attach(R_NONE, UA)
  check("B5 NEGATIVE (round QZ, SQ-R2 review C-1) naming a release tied to no video on video Y is refused in the check's own words, and video Y is untouched",
    aUnpinned.r?.ok === false && /tied to no video/.test(aUnpinned.r.error ?? "") && aUnpinned.unchanged, aUnpinned.r)
  const aNobody = await attach(R_VY, null)
  check("B5 NEGATIVE an attach that does not say who made it is refused, and the video is untouched", aNobody.r?.ok === false && aNobody.unchanged, aNobody.r)
  const aOk = await attach(R_VY, UA)
  const added = (aOk.after?.on_camera_subjects ?? []).find((s: any) => s.release_id === R_VY)
  check("B5 POSITIVE naming video Y's own release on it records WHO attached it beside the release, keeping the rest of the video's metadata",
    aOk.r?.ok === true && added?.attached_by === UA && aOk.after?.brand === "kept", { r: aOk.r, added })

  // ── P2-3 (wave 159 round QZ, lane SQ-R2 — the SQ-RS independent review). The subject list the reader judges is SESSION-writable
  // (ai_video_projects.video_metadata, under the tenant's update policy), and with it `attached_by` and `contact_id`. So a release
  // counts only when it is THIS video's — and a hold never reads another agent's release back (its signer's name, why it was
  // withdrawn). P2-3 first let a release pinned to none count when the video's own agent had RECORDED it; the SQ-R2 review (C-1)
  // showed that rests on ai_video_projects.agent_id, which the same session can rewrite, and that a release keeps no pin once its
  // video is deleted. Now ONLY the release's own server-written pin counts: pinned to this video, or it covers nothing.
  section("B5 / P2-3 — a release named on a video counts only when it is pinned to that video, and a hold reads no one else's release back")
  const R_FOREIGN = id("5", 6), R_FOREIGN_REV = id("5", 7), R_ELSEWHERE = id("5", 8), R_LOST = id("5", 10)
  const VF = id("f", 4), VB = id("f", 5), VR = id("f", 6)
  const FOREIGN_NAME = "Quentin Foreignsigner", FOREIGN_WHY = "moved away, private family reason ZR-41", ELSEWHERE_NAME = "Wilma Elsewhere"
  const p23World = (opts: Record<string, unknown> = {}) => mkMem({
    brokerages: [{ id: B1, name: "Fixture Realty" }],
    users: [{ id: UA, brokerage_id: B1, user_type: "agent" }, { id: UB, brokerage_id: B1, user_type: "agent" }],
    agents: [{ id: AGA, user_id: UA, brokerage_id: B1, is_active: true }, { id: AGB, user_id: UB, brokerage_id: B1, is_active: true }],
    ai_video_projects: [
      { id: VX, brokerage_id: B1, agent_id: AGA, video_type: "testimonial", video_metadata: {} },
      { id: VY, brokerage_id: B1, agent_id: AGA, video_type: "testimonial", video_metadata: {} },
      // the session wrote this list: agent B's release, with attached_by forged to this video's own agent
      { id: VF, brokerage_id: B1, agent_id: AGA, video_type: "testimonial", video_metadata: { on_camera_subjects: [{ release_id: R_FOREIGN, name: FOREIGN_NAME, attached_by: UA }] } },
      { id: VB, brokerage_id: B1, agent_id: AGB, video_type: "testimonial", video_metadata: {} },
      // agent A's session REWROTE this video's agent_id to agent B (the tenant's update policy lets it), then named B's release
      { id: VR, brokerage_id: B1, agent_id: AGB, video_type: "testimonial", video_metadata: { on_camera_subjects: [{ release_id: R_FOREIGN, name: null, attached_by: UB }] } },
    ],
    on_camera_releases: [
      rel(R_NONE),
      rel(R_VY, { video_project_id: VY }),
      // recorded by agent A for a video that was later DELETED — ON DELETE SET NULL took its pin
      rel(R_LOST, { video_project_id: null, recorded_by: UA }),
      rel(R_FOREIGN, { recorded_by: UB, subject_name: FOREIGN_NAME, signed_name: FOREIGN_NAME }),
      rel(R_FOREIGN_REV, { recorded_by: UB, subject_name: FOREIGN_NAME, signed_name: FOREIGN_NAME, revoked_at: "2026-12-02T00:00:00.000Z", revoked_by: UB, revoked_reason: FOREIGN_WHY }),
      rel(R_ELSEWHERE, { video_project_id: VX, subject_name: ELSEWHERE_NAME, signed_name: ELSEWHERE_NAME }),
    ],
  }, opts)
  const verifyIn = async (mod: any, subjects: any[], videoId: string | null, opts: Record<string, unknown> = {}) => { G.__ZRA.mem = p23World(opts); return (await drive(() => fn(mod, "verifyOnCameraReleases")(G.__ZRA.mem, { brokerageId: B1, subjects, use: "paid", videoId }))).r }
  const said = (v: any): string => (v?.reasons ?? []).join(" ")
  const forged = [{ releaseId: R_FOREIGN, name: null, attachedBy: UA }]
  const vForeign = await verifyIn(vs, forged, VY)
  check("P2-3 NEGATIVE agent B's release (pinned to no video), named on agent A's video with attached_by forged to agent A, covers nothing — refused, and the reason names no one from that release",
    vForeign?.ok === false && /tied to no video/.test(said(vForeign)) && !said(vForeign).includes(FOREIGN_NAME), vForeign)
  const vForeignRev = await verifyIn(vs, [{ releaseId: R_FOREIGN_REV, name: null, attachedBy: UA }], VY)
  check("P2-3 NEGATIVE a hold never reads another agent's WITHDRAWN release back — neither the signer's name nor why it was withdrawn",
    vForeignRev?.ok === false && !said(vForeignRev).includes(FOREIGN_NAME) && !said(vForeignRev).includes(FOREIGN_WHY) && !/withdrawn/.test(said(vForeignRev)), vForeignRev)
  const vElsewhere = await verifyIn(vs, [{ releaseId: R_ELSEWHERE, name: null }], VY)
  check("P2-3 NEGATIVE a release pinned to another video is refused before any of its fields is read back (no signer name in the reason)",
    vElsewhere?.ok === false && /different video/.test(said(vElsewhere)) && !said(vElsewhere).includes(ELSEWHERE_NAME), vElsewhere)
  const vOtherAgentsVideo = await verifyIn(vs, [{ releaseId: R_NONE, name: "Sample Client", attachedBy: UB }], VB)
  check("P2-3 NEGATIVE agent A's release tied to no video does not cover agent B's video, whoever attached it",
    vOtherAgentsVideo?.ok === false && /tied to no video/.test(said(vOtherAgentsVideo)), vOtherAgentsVideo)
  const vNoVideo = await verifyIn(vs, [{ releaseId: R_VY, name: "Sample Client", attachedBy: UA }], null)
  check("P2-3 NEGATIVE a check that names no video is held — even for a release pinned to a real video (fail closed)", vNoVideo?.ok === false && /no video is named/.test(said(vNoVideo)), vNoVideo)
  // C-1 (the SQ-R2 review) — the two ways P2-3's "recorded by the video's own agent" let a release pinned to no video count.
  // Each was ACCEPTED by the P2-3 reader (red at base) and is refused now.
  const vLost = await verifyIn(vs, [{ releaseId: R_LOST, name: "Sample Client", attachedBy: UA }], VY)
  check("C-1 NEGATIVE the PIN LOST THROUGH DELETION: agent A's release for a video that was deleted does not cover agent A's other video, though agent A recorded it and attached it",
    vLost?.ok === false && /tied to no video/.test(said(vLost)), vLost)
  const vRewritten = await verifyIn(vs, [{ releaseId: R_FOREIGN, name: null, attachedBy: UB }], VR)
  check("C-1 NEGATIVE the SESSION-REWRITTEN agent_id: a video whose agent_id the session rewrote to agent B does not borrow agent B's release, and the reason names no one from it",
    vRewritten?.ok === false && /tied to no video/.test(said(vRewritten)) && !said(vRewritten).includes(FOREIGN_NAME), vRewritten)
  const vPinned = await verifyIn(vs, [{ releaseId: R_VY, name: "Sample Client", attachedBy: UA }], VY)
  check("C-1 POSITIVE the release recorded FOR this video still verifies for paid use", vPinned?.ok === true && vPinned?.state === "verified", vPinned)
  const noAgentsPinned = await verifyIn(vs, [{ releaseId: R_VY, name: "Sample Client" }], VY, { missingTables: ["agents"] })
  const noAgentsLost = await verifyIn(vs, [{ releaseId: R_LOST, name: "Sample Client", attachedBy: UA }], VY, { missingTables: ["agents"] })
  check("C-1 POSITIVE coverage rests on the release's own pin, never on who the video's agent is: with the agents table unreadable, the pinned release still verifies and the lost one is still refused",
    noAgentsPinned?.ok === true && noAgentsLost?.ok === false && /tied to no video/.test(said(noAgentsLost)), { noAgentsPinned, noAgentsLost })
  G.__ZRA.mem = p23World()
  const hF = (await drive(() => fn(hold, "evaluateVideoRenderHold")({ supabase: G.__ZRA.mem, actor: { userId: UA, brokerageId: B1 }, script: "In their own words, three weeks after closing.", projectId: VF, fileEscalation: false, catalogue: { state: "loaded", rows: [] } }))).r
  check("P2-3 NEGATIVE the render door HOLDS a video whose session-written subject list names another agent's release", hF?.hold === true && /tied to no video/.test(onCam(hF)), hF?.reasons)
  G.__ZRA.mem = p23World()
  const hR = (await drive(() => fn(hold, "evaluateVideoRenderHold")({ supabase: G.__ZRA.mem, actor: { userId: UA, brokerageId: B1 }, script: "In their own words, three weeks after closing.", projectId: VR, fileEscalation: false, catalogue: { state: "loaded", rows: [] } }))).r
  check("C-1 NEGATIVE the render door HOLDS the video whose agent_id the session rewrote to borrow another agent's release", hR?.hold === true && /tied to no video/.test(onCam(hR)), hR?.reasons)
  // POSITIVE CONTROL — the negatives above must be able to SEE a reader that accepts a release pinned to no video. A copy of the
  // real reader, written to a temporary directory OUTSIDE the repo (removed afterwards), with ONE marked line mutated (the pin
  // test relaxed to "pinned elsewhere" only — the round-Z / P2-3 shape), must ACCEPT the forged release the real reader refuses.
  // A marker that is not exactly once fails the control.
  {
    const MARK = "if (!r.video_project_id || r.video_project_id !== videoId) {"
    const real = src("lib/video/video-staging.ts")
    const marks = real.split(MARK).length - 1
    let mutated: any = "not run", mutatedLost: any = "not run", cleaned = false
    if (marks === 1) {
      const dir = mkdtempSync(join(tmpdir(), "zra-p23-"))
      try {
        const body = real.replace(MARK, "if (r.video_project_id && r.video_project_id !== videoId) {")
          .replace(/from\s+"\.\/([\w-]+)"/g, (_m, f: string) => `from ${JSON.stringify(realUrl(`lib/video/${f}.ts`))}`)
          .replace(/import\(\s*"\.\/([\w-]+)"\s*\)/g, (_m, f: string) => `import(${JSON.stringify(realUrl(`lib/video/${f}.ts`))})`)
        const file = join(dir, "staging-reader-mutated.ts")
        writeFileSync(file, body)
        const mod: any = await quiet(() => import(pathToFileURL(file).href)).catch((e: unknown) => ({ __err: String((e as Error)?.message ?? e).slice(0, 300) }))
        mutated = mod.__err ? { loadError: mod.__err } : await verifyIn(mod, forged, VY)
        mutatedLost = mod.__err ? { loadError: mod.__err } : await verifyIn(mod, [{ releaseId: R_LOST, name: "Sample Client", attachedBy: UA }], VY)
      } finally { rmSync(dir, { recursive: true, force: true }); cleaned = !existsSync(dir) }
    }
    check("P2-3 / C-1 POSITIVE CONTROL — a copy of the reader whose pin test lets a release pinned to no video through (one marked line) ACCEPTS the forged foreign release and the lost-pin release the real reader refuses: the negatives above can see the defect they guard (temporary copy removed)",
      marks === 1 && mutated?.ok === true && mutatedLost?.ok === true && vForeign?.ok === false && vLost?.ok === false && cleaned, { marks, mutated, mutatedLost, cleaned })
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// A6 — a transient read error holds one live turn and leaves the session open
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const TWIN = id("d", 11), C_P = id("c", 41), E = id("e", 41)
const LS_PORTAL = id("a", 41), LS_EMBED = id("a", 42), LS_SIMLI = id("a", 43)
const FACE = `presenter-${TWIN}`
const STOCK = "21m00Tcm4TlvDq8ikWAM" // a catalogue voice: no clone consent in play
const HOST = "www.agent-zra.example"
// The live brain reads the real clock (a portal session is honoured only while fresh), so the session times are RELATIVE to
// now, as scripts/wave159-zb-guard.ts writes them — never a calendar date that goes stale.
const RUN = Date.now()
const at = (minutes: number) => new Date(RUN + minutes * 60_000).toISOString()

async function liveSessions() {
  section("A6 — a read that could not be made holds ONE live turn silently and leaves the session open; a real withdrawal ends it")
  const contractSrc = stripComments(src("lib/did/contract.ts"))
  const GRANT_V = /version: "(twin-grant-[^"]+)"/.exec(contractSrc)?.[1] ?? "twin-grant-absent-at-this-root"
  const CHANNELS = ["in_app", "client_portal", "email", "text_message", "phone_inbound", "phone_outbound", "website_embed", "social_post", "print_qr_page"]
  const faceGrant = (revokedAt: string | null = null): Row => ({
    id: id("4", 1), brokerage_id: B1, agent_id: AGA, elevenlabs_voice_id: null, consent_version: "voice-consent-face-only", wording_status: "pending_owner_counsel_approval",
    consented_by_user_id: UA, consented_at: at(-24 * 60), source: "confirmation", revoked_at: revokedAt, revoked_by_user_id: revokedAt ? UA : null, voice_owner_user_id: UA,
    allowed_uses: ["live_avatar_agent"], expires_at: null,
    twin_grant: { grantVersion: GRANT_V, channels: CHANNELS, domains: [HOST], recipientClasses: ["public", "client", "lead"], scriptClasses: ["model_generated"],
      identity: { method: "authenticated_session", userId: UA }, recordingMethod: "grantor_in_app_click", recordedByUserId: UA,
      device: { ip: "203.0.113.9", userAgent: "SIMULATED-UA/1.0 (wave159-zra guard)", noticeVersion: GRANT_V }, evidenceNote: null },
    evidence_sha256: "f".repeat(64), likeness_ids: [FACE],
  })
  const brainWorld = (o: { consents?: Row[]; refuse?: Record<string, string>; embedMeta?: Row; noOnCamera?: boolean } = {}): MemClient => mkMem({
    brokerages: [{ id: B1, plan_tier: "brokerage", name: "Harbor Homes" }],
    users: [{ id: UA, brokerage_id: B1, user_type: "agent" }],
    agents: [{ id: AGA, user_id: UA, brokerage_id: B1, voice_id: null, is_active: true }],
    contacts: [{ id: C_P, contact_id: C_P, brokerage_id: B1, agent_id: AGA, first_name: "Pat", last_name: "Harbor" }],
    agent_avatar_assets: [{ id: TWIN, agent_id: AGA, brokerage_id: B1, did_avatar_id: FACE, voice_id: STOCK, status: "ready", approval_status: "approved", is_default: true, label: "Agent", personality: null, greeting: null }],
    agent_voice_profiles: [],
    embed_widgets: [{ id: "w-1", public_id: "pub-1", brokerage_id: B1, agent_id: AGA, team_id: null, default_twin_id: TWIN, allowed_domains: [`https://${HOST}`], is_active: true }],
    embed_sessions: [{ id: E, brokerage_id: B1, embed_widget_id: "w-1", contact_id: null, ended_at: null, origin: `https://${HOST}`, metadata: { origin_proof: `verified:${HOST}`, twin_id: TWIN, live_session_id: LS_EMBED, ...(o.embedMeta ?? {}) } }],
    live_agent_sessions: [
      { id: LS_PORTAL, brokerage_id: B1, agent_id: AGA, contact_id: C_P, surface: "portal", provider: "did", status: "active", started_at: at(-3), last_seen_at: at(0), metadata: {} },
      { id: LS_EMBED, brokerage_id: B1, agent_id: AGA, contact_id: null, surface: "embed", provider: "did", status: "active", started_at: at(-3), last_seen_at: at(0), metadata: {} },
      { id: LS_SIMLI, brokerage_id: B1, agent_id: AGA, contact_id: null, surface: "embed", provider: "simli", status: "active", started_at: at(-3), last_seen_at: at(0), metadata: {} },
    ],
    agent_voice_consents: o.consents ?? [faceGrant()],
    // OWNER RULING 28 (2026-12-23, "Require consent for both"): no face animates unless its owner's on-camera consent is on record
    // and live. The agent's D-ID face was minted under it (app/api/did/create-avatar asks it), so the world records it.
    agent_did_consents: o.noOnCamera ? [] : [{ id: "dc-zra", agent_id: AGA, did_consent_id: "SIMULATED", consent_text: "SIMULATED", status: "verified", verified_at: at(-30), language: "en", source_url: null, revoked_at: null }],
    vendor_usage_tracking: [], ai_identity_profiles: [], ai_isa_settings: [], usage_logs: [], self_heal_events: [], ingress_dead_letters: [],
  }, o.refuse ? { refuse: o.refuse } : {})
  const llm = await load("app/api/did/custom-llm/route.ts")
  LLM_POST = typeof llm.POST === "function" ? llm.POST : null
  check("[load] the custom-llm brain exports POST", !!LLM_POST, llm.__err)
  if (!LLM_POST) return
  const LLM = LLM_POST
  const turn = (content: string) => new Request(`${APP_URL}/api/did/custom-llm`, { method: "POST", headers: { "content-type": "application/json", authorization: `Basic ${Buffer.from("d-id:SIMULATED-custom-llm-key").toString("base64")}` }, body: JSON.stringify({ model: "x", messages: [{ role: "user", content }] }) }) as any
  const PORTAL = `[[CTX:contactId=${C_P}]] when is my next showing?`
  const EMBED = `[[CTX:embedSessionId=${E}]] is the Elm house still available?`
  const drain = async (res: any) => { if (res instanceof Response && res.body && res.status === 200) await res.clone().text().catch(() => ""); return res }
  const say = async (m: MemClient, content: string) => { Object.assign(G.__ZRA, { mem: m, model: 0, relay: 0, simliSpeech: 0 }); return drive(async () => drain(await LLM(turn(content)))) }
  const row = (t: string, rid: string) => rows(t).find((r) => r.id === rid)
  const stillOpen = (rid: string) => { const r = row("live_agent_sessions", rid); return r?.status === "active" && !r?.ended_at && !r?.metadata?.terminated_reason }

  const ok = await say(brainWorld(), PORTAL)
  check("A6 POSITIVE CONTROL an intact face grant — the portal turn proceeds: 200, the model is reached once", ok.r?.status === 200 && G.__ZRA.model === 1, { status: ok.r?.status, body: ok.body, threw: ok.threw })
  const r28 = await say(brainWorld({ noOnCamera: true }), PORTAL)
  check("R28 REGRESSION CONTROL the same intact face grant with its owner's on-camera consent NOT on record — nothing is spoken (403, model 0): a grant alone no longer animates a face",
    r28.r?.status === 403 && G.__ZRA.model === 0 && r28.body?.refused === "likeness_not_allowed", { status: r28.r?.status, body: r28.body, threw: r28.threw })
  const hp = await say(brainWorld({ refuse: { agent_voice_consents: "SIMULATED: canceling statement due to statement timeout" } }), PORTAL)
  check("A6 NEGATIVE the grant ledger could not be READ on a portal turn: nothing is spoken (403, model 0), the turn is NOT terminal, and the session row stays open (not ended, no reason stamped)",
    hp.r?.status === 403 && G.__ZRA.model === 0 && hp.body?.terminated === false && stillOpen(LS_PORTAL), { status: hp.r?.status, body: hp.body, row: row("live_agent_sessions", LS_PORTAL) })
  check("A6 · the held turn tells the visitor in words, with no code or id", typeof hp.body?.error === "string" && !ENUM_OR_UUID.test(hp.body.error), hp.body?.error)
  const he = await say(brainWorld({ refuse: { agent_avatar_assets: "SIMULATED: canceling statement due to statement timeout" } }), EMBED)
  check("A6 NEGATIVE the website session's twin could not be READ: nothing is spoken (403, model 0), not terminal, and neither the website session nor its metering row is ended",
    he.r?.status === 403 && G.__ZRA.model === 0 && he.body?.terminated === false && !row("embed_sessions", E)?.ended_at && stillOpen(LS_EMBED),
    { status: he.r?.status, body: he.body, embed: row("embed_sessions", E)?.ended_at ?? null, ls: row("live_agent_sessions", LS_EMBED)?.status })
  const wd = await say(brainWorld({ consents: [faceGrant(at(-1))] }), PORTAL)
  check("A6 POSITIVE a REAL withdrawal (the owner withdrew the face grant) still ends the session: 403 terminated, model 0, the row ended with its reason",
    wd.r?.status === 403 && wd.body?.terminated === true && G.__ZRA.model === 0 && row("live_agent_sessions", LS_PORTAL)?.status === "ended" && row("live_agent_sessions", LS_PORTAL)?.metadata?.terminated_reason === "likeness_not_allowed",
    { status: wd.r?.status, body: wd.body, row: row("live_agent_sessions", LS_PORTAL) })
  const st = await load("app/api/live-agent/simli-turn/route.ts")
  if (typeof st.POST === "function") {
    const sm = brainWorld({ refuse: { agent_voice_consents: "SIMULATED: canceling statement due to statement timeout" }, embedMeta: { live_session_id: LS_SIMLI, face_render_provider: "simli" } })
    Object.assign(G.__ZRA, { mem: sm, model: 0, relay: 0, simliSpeech: 0 })
    const s1 = await drive(() => st.POST(new Request(`${APP_URL}/api/live-agent/simli-turn`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.78" }, body: JSON.stringify({ liveSessionId: LS_SIMLI, embedSessionId: E, text: "hello?" }) }) as any))
    check("A6 NEGATIVE the SIMLI leg: a held brain turn is relayed as retryable (not a 403 terminal), nothing is spoken, and the Simli row stays open",
      G.__ZRA.relay === 1 && s1.r?.status !== 200 && s1.body?.terminated !== true && G.__ZRA.model === 0 && G.__ZRA.simliSpeech === 0 && stillOpen(LS_SIMLI),
      { status: s1.r?.status, body: s1.body, relay: G.__ZRA.relay, row: row("live_agent_sessions", LS_SIMLI) })
  } else check("[load] the simli-turn relay exports POST", false, st.__err)
  LLM_POST = null
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// B2 — m1470's referential actions, in a throwaway local Postgres
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const PACKET = "supabase/migrations/m1470-a-real-person-on-camera-is-filmed-only-with-a-recorded-release.sql"
function pgBin(): string | null {
  const has = (d: string) => ["initdb", "pg_ctl", "postgres", "psql"].every((b) => existsSync(join(d, b)))
  if (process.env.W159ZRA_PG_BIN) return has(process.env.W159ZRA_PG_BIN) ? process.env.W159ZRA_PG_BIN : null
  const base = "/usr/lib/postgresql"
  if (!existsSync(base)) return null
  const dirs = readdirSync(base).filter((v) => /^\d+$/.test(v)).sort((a, b) => Number(b) - Number(a)).map((v) => join(base, v, "bin"))
  return dirs.find(has) ?? null
}
/** A cluster that lives only in os.tmpdir(), listens only on a unix socket there, and is deleted when `body` returns. */
async function withThrowawayPostgres<T>(body: (sql: (text: string, db?: string) => { ok: boolean; out: string; err: string }) => Promise<T>): Promise<T | { unavailable: string }> {
  const bin = pgBin()
  if (!bin) return { unavailable: "no local Postgres binaries (looked in /usr/lib/postgresql/*/bin; set W159ZRA_PG_BIN)" }
  const dir = mkdtempSync(join(tmpdir(), "zra-pg-"))
  // initdb refuses to run as root: on a root shell the cluster is owned and run by the `postgres` OS account.
  let asUser: string[] = []
  if (typeof process.getuid === "function" && process.getuid() === 0) {
    const ids = spawnSync("id", ["-u", "postgres"], { encoding: "utf8" }), gid = spawnSync("id", ["-g", "postgres"], { encoding: "utf8" })
    if (ids.status !== 0) { rmSync(dir, { recursive: true, force: true }); return { unavailable: "running as root and there is no postgres OS account to own a throwaway cluster" } }
    chownSync(dir, Number(ids.stdout.trim()), Number(gid.stdout.trim()))
    asUser = ["runuser", "-u", "postgres", "--"]
  }
  const run = (cmd: string, args: string[]) => { const [c, ...rest] = [...asUser, cmd, ...args]; return spawnSync(c, rest, { encoding: "utf8" }) }
  const port = "5433"
  try {
    const init = run(join(bin, "initdb"), ["-D", join(dir, "data"), "-A", "trust", "-U", "postgres", "--no-sync"])
    if (init.status !== 0) return { unavailable: `initdb failed: ${(init.stderr || init.stdout).slice(0, 200)}` }
    const start = run(join(bin, "pg_ctl"), ["-D", join(dir, "data"), "-l", join(dir, "log"), "-w", "-o", `-c listen_addresses='' -c unix_socket_directories=${dir} -p ${port} -c fsync=off`, "start"])
    if (start.status !== 0) return { unavailable: `the throwaway cluster did not start: ${(start.stderr || start.stdout).slice(0, 200)}` }
    const sql = (text: string, db = "postgres") => {
      const r = spawnSync(join(bin, "psql"), ["-h", dir, "-p", port, "-U", "postgres", "-d", db, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"], { input: `\\set VERBOSITY verbose\n${text}\n`, encoding: "utf8" })
      return { ok: r.status === 0, out: String(r.stdout ?? "").trim(), err: String(r.stderr ?? "").trim() }
    }
    return await body(sql)
  } finally {
    run(join(bin, "pg_ctl"), ["-D", join(dir, "data"), "-m", "immediate", "stop"])
    rmSync(dir, { recursive: true, force: true })
  }
}
/** What a Supabase project already has that m1470 names: three roles, the four parent tables, the two seat functions. */
const PREREQS = `
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE TABLE public.brokerages (id uuid PRIMARY KEY);
CREATE TABLE public.users (id uuid PRIMARY KEY, brokerage_id uuid REFERENCES public.brokerages(id) ON DELETE CASCADE);
CREATE TABLE public.contacts (id uuid PRIMARY KEY, brokerage_id uuid REFERENCES public.brokerages(id) ON DELETE CASCADE);
CREATE TABLE public.ai_video_projects (id uuid PRIMARY KEY, brokerage_id uuid REFERENCES public.brokerages(id) ON DELETE CASCADE);
CREATE FUNCTION public.current_user_brokerage_id() RETURNS uuid LANGUAGE sql AS $f$ SELECT NULL::uuid $f$;
CREATE FUNCTION public.is_tenant_staff_seat() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;`
const PB = "00000000-0000-4000-8000-0000000000b1", PU = "00000000-0000-4000-8000-0000000000a1", PC = "00000000-0000-4000-8000-0000000000c1", PV = "00000000-0000-4000-8000-0000000000d1"
const SEED_ONE = `
INSERT INTO brokerages VALUES ('${PB}'); INSERT INTO users VALUES ('${PU}', '${PB}'); INSERT INTO contacts VALUES ('${PC}', '${PB}'); INSERT INTO ai_video_projects VALUES ('${PV}', '${PB}');
INSERT INTO on_camera_releases (brokerage_id, video_project_id, subject_name, subject_contact_id, signed_name, signature_method, release_text_version, release_text_sha256, uses_organic, uses_paid, signed_at, recorded_by)
VALUES ('${PB}', '${PV}', 'Readback Person', '${PC}', 'Readback Person', 'typed_name', '2026-12-v1', repeat('a', 64), true, false, now(), '${PU}');`
const sqlstate = (err: string) => /ERROR:\s+([0-9A-Z]{5}):/.exec(err)?.[1] ?? null

/** The packet's ROLLBACK block, exactly as written for the owner (comment lines after "ROLLBACK (exact"), as SQL statements. */
function rollbackOf(packet: string): string[] {
  const comments = sqlSegments(packet).filter((s) => s.kind === "comment").map((s) => s.text.replace(/^--\s?/, ""))
  const startAt = comments.findIndex((c) => /^ROLLBACK \(exact/.test(c.trim()))
  if (startAt < 0) return []
  const out: string[] = []
  for (const c of comments.slice(startAt + 1)) {
    const t = c.trim()
    if (/^(BEGIN|COMMIT|DROP|ALTER|REVOKE)\b/i.test(t)) out.push(t)
    if (/^COMMIT;/i.test(t)) break
  }
  return out
}

async function packet() {
  section("B2 — m1470's referential actions run (a throwaway local Postgres, never the live database)")
  const text = src(PACKET)
  // By STATE (scripts/packet-register.ts), never pinned to "nobody applied": the integrator's stamp would turn that pin red because
  // the work finished (CLAUDE.md §2). UNAPPLIED — on_camera_releases is in no cache, and A4's PACKET-ONLY checks prove the doors
  // refuse in words without it; STAMPED — it is in the regenerated scripts/schema-snapshot.ts AND scripts/live-tables.ts.
  const CACHES = schemaCaches(ROOT)
  const stateJudge = (c: string, k: typeof CACHES) => [...stagedCacheProblems(c, k).problems, ...bodyClaimsApplied(c)]
  const st = stagedCacheProblems(text, CACHES)
  check(`B2 POSITIVE the packet is an OWNER packet in an admitted state (${st.state ?? "neither"}) — UNAPPLIED: on_camera_releases is in no cache · STAMPED: it is in the regenerated schema snapshot and live-table list`,
    !!text && st.state !== null && st.cacheable >= 1 && stateJudge(text, CACHES).length === 0, { head: text.split("\n")[0], problems: st.problems })
  const cB2 = text ? twoStateControl(text, CACHES, stateJudge) : ["m1470 absent"]
  check("B2 POSITIVE CONTROL (both states) the rule admits m1470 headed NOT APPLIED before the apply and stamped after the regeneration, refuses either head against the crossed caches, and refuses every near-miss head", cB2.length === 0, cB2)
  // Supplement (comments stripped, dollar bodies too): every referential action the table declares is answered by the trigger —
  // the columns are DERIVED from the CREATE TABLE, never a hardcoded list.
  const code = stripSqlCommentsDeep(text)
  const table = /CREATE TABLE IF NOT EXISTS public\.on_camera_releases \(([\s\S]*?)\n\);/.exec(code)?.[1] ?? ""
  const fks = [...table.matchAll(/^\s*(\w+)\s+uuid\b[^\n]*REFERENCES public\.(\w+)\(id\) ON DELETE (SET NULL|CASCADE)/gm)].map((m) => ({ col: m[1], parent: m[2], action: m[3] }))
  const fnSeg = sqlSegments(text).find((s) => s.kind === "dollar" && /TG_OP/.test(s.text))
  const body = fnSeg ? stripSqlCommentsDeep(dollarBody(fnSeg.text)) : ""
  const setNull = fks.filter((f) => f.action === "SET NULL"), cascade = fks.filter((f) => f.action === "CASCADE")
  const answered = (f: { col: string; parent: string }) => new RegExp(`NEW\\.${f.col} IS NULL AND NOT EXISTS \\(SELECT 1 FROM public\\.${f.parent} \\w+ WHERE \\w+\\.id = OLD\\.${f.col}\\)`).test(body)
  const cascaded = (f: { col: string; parent: string }) => new RegExp(`TG_OP = 'DELETE'[\\s\\S]*NOT EXISTS \\(SELECT 1 FROM public\\.${f.parent} \\w+ WHERE \\w+\\.id = OLD\\.${f.col}\\)[\\s\\S]*RETURN OLD`).test(body)
  check("B2 positive control: the derivation finds the table's referential actions (4 ON DELETE SET NULL columns, 1 ON DELETE CASCADE) and the trigger function's body",
    setNull.length === 4 && cascade.length === 1 && body.length > 0, { fks, body: body.length })
  check("B2 POSITIVE (supplement) every ON DELETE SET NULL column is admitted only when the row it named is gone, and the brokerage's CASCADE only when the brokerage is gone",
    setNull.length > 0 && setNull.every(answered) && cascade.length > 0 && cascade.every(cascaded), { unanswered: setNull.filter((f) => !answered(f)).map((f) => f.col), cascade: cascade.filter((f) => !cascaded(f)).map((f) => f.col) })
  const mutated = body.replace(/ AND NOT EXISTS/g, " AND TRUE OR EXISTS")
  check("B2 positive control: the same reading REJECTS a trigger whose SET NULL branch does not ask that the parent is gone (so the pass above is not by accident)", !setNull.some((f) => new RegExp(`NEW\\.${f.col} IS NULL AND NOT EXISTS \\(SELECT 1 FROM public\\.${f.parent} \\w+ WHERE \\w+\\.id = OLD\\.${f.col}\\)`).test(mutated)))

  const res = await withThrowawayPostgres(async (sql) => {
    const out: Record<string, any> = {}
    // Scenario 1: erasure of each referenced parent, with the release kept.
    sql("CREATE DATABASE zra_erase"); sql("CREATE DATABASE zra_tenant"); sql("CREATE DATABASE zra_rollback")
    for (const db of ["zra_erase", "zra_tenant", "zra_rollback"]) {
      const p = sql(PREREQS, db), a = sql(text, db)
      out[`apply_${db}`] = p.ok && a.ok ? "ok" : `${p.err.slice(0, 160)} ${a.err.slice(0, 300)}`
    }
    out.seed = sql(SEED_ONE, "zra_erase").ok
    out.handUnlink = sqlstate(sql("UPDATE on_camera_releases SET subject_contact_id = NULL;", "zra_erase").err)
    out.handDelete = sqlstate(sql("DELETE FROM on_camera_releases;", "zra_erase").err)
    out.handRename = sqlstate(sql("UPDATE on_camera_releases SET subject_name = 'Someone Else';", "zra_erase").err)
    const eraseContact = sql(`DELETE FROM contacts WHERE id = '${PC}';`, "zra_erase")
    out.eraseContact = eraseContact.ok ? "ok" : sqlstate(eraseContact.err) ?? eraseContact.err.slice(0, 200)
    out.afterContact = sql("SELECT count(*) || '|' || count(subject_contact_id) || '|' || count(video_project_id) || '|' || min(subject_name) FROM on_camera_releases;", "zra_erase").out
    const eraseVideo = sql(`DELETE FROM ai_video_projects WHERE id = '${PV}';`, "zra_erase"), eraseUser = sql(`DELETE FROM users WHERE id = '${PU}';`, "zra_erase")
    out.eraseVideoUser = eraseVideo.ok && eraseUser.ok ? "ok" : `${sqlstate(eraseVideo.err) ?? ""} ${sqlstate(eraseUser.err) ?? ""}`.trim()
    out.afterAll = sql("SELECT count(*) || '|' || count(video_project_id) || '|' || count(recorded_by) || '|' || min(subject_name) || '|' || min(signed_name) FROM on_camera_releases;", "zra_erase").out
    // Scenario 2: a tenant rollback (the brokerage row deleted while everything it owns still exists).
    out.seedTenant = sql(SEED_ONE, "zra_tenant").ok
    const dropTenant = sql(`DELETE FROM brokerages WHERE id = '${PB}';`, "zra_tenant")
    out.dropTenant = dropTenant.ok ? "ok" : sqlstate(dropTenant.err) ?? dropTenant.err.slice(0, 200)
    out.afterTenant = sql("SELECT count(*) FROM on_camera_releases;", "zra_tenant").out
    // Scenario 3: the packet's own rollback, run once (table present) and again (table already gone).
    const rb = rollbackOf(text)
    out.rollbackStatements = rb
    const rb1 = sql(rb.join("\n"), "zra_rollback"), rb2 = sql(rb.join("\n"), "zra_rollback")
    out.rollback1 = rb1.ok ? "ok" : rb1.err.slice(0, 200)
    out.rollback2 = rb2.ok ? "ok" : rb2.err.slice(0, 200)
    out.rollback2Notices = (rb2.err.match(/does not exist, skipping/g) ?? []).length
    out.goneAfter = sql("SELECT coalesce(to_regclass('public.on_camera_releases')::text, 'gone') || '|' || (SELECT count(*) FROM pg_proc WHERE proname = 'on_camera_release_is_final');", "zra_rollback").out
    return out
  })
  if ("unavailable" in res) {
    check("B2 NEGATIVE erasing a contact, video or user a release names, and a tenant rollback, are not aborted by the finality trigger (driven in a throwaway Postgres)", false, `HELD — ${res.unavailable}`)
    check("B2 CONTROL the packet's rollback runs on a database where the table is already gone (driven in a throwaway Postgres)", false, `HELD — ${res.unavailable}`)
    return
  }
  const applied = ["zra_erase", "zra_tenant", "zra_rollback"].every((db) => res[`apply_${db}`] === "ok")
  check("B2 positive control: the packet applies cleanly on top of what a Supabase project already has (roles, the four parent tables, the seat functions)", applied, [res.apply_zra_erase, res.apply_zra_tenant, res.apply_zra_rollback])
  check("B2 POSITIVE a release is still evidence: unlinking the person by hand while their contact exists, deleting it, and renaming who signed are each refused (23514)",
    applied && res.seed === true && res.handUnlink === "23514" && res.handDelete === "23514" && res.handRename === "23514", { unlink: res.handUnlink, del: res.handDelete, rename: res.handRename })
  check("B2 NEGATIVE erasing the CONTACT a release names succeeds (the trigger no longer aborts ON DELETE SET NULL), and the release stays — unlinked, with its video, name and text",
    applied && res.eraseContact === "ok" && res.afterContact === "1|0|1|Readback Person", { erase: res.eraseContact, after: res.afterContact })
  check("B2 NEGATIVE erasing the VIDEO and the USER a release names succeeds too, and the release stays with the name that signed",
    applied && res.eraseVideoUser === "ok" && res.afterAll === "1|0|0|Readback Person|Readback Person", { erase: res.eraseVideoUser, after: res.afterAll })
  check("B2 NEGATIVE a tenant rollback (deleting the brokerage while its contacts, videos and users still exist) succeeds and takes its releases with it",
    applied && res.seedTenant === true && res.dropTenant === "ok" && res.afterTenant === "0", { drop: res.dropTenant, after: res.afterTenant })
  check("B2 positive control: the rollback block was read from the packet (BEGIN … COMMIT, at least two DROP statements) and its first run removes the table and the function",
    res.rollbackStatements.length >= 4 && /^BEGIN;/i.test(res.rollbackStatements[0]) && res.rollbackStatements.filter((x: string) => /^DROP/i.test(x)).length >= 2 && res.rollback1 === "ok" && res.goneAfter === "gone|0",
    { statements: res.rollbackStatements, first: res.rollback1, gone: res.goneAfter })
  // The review's rollback sub-claim ("DROP TRIGGER IF EXISTS … ON a table that is already gone errors") is NOT REAL: PostgreSQL
  // 9.4+ answers it with a NOTICE and skips. So this is a CONTROL that holds on the unfixed tree too, never a NEGATIVE.
  check("B2 CONTROL (sub-claim NOT REAL) the packet's rollback runs AGAIN on a database where the table is already gone: every DROP … IF EXISTS is skipped with a NOTICE, none aborts",
    res.rollback2 === "ok" && res.rollback2Notices >= 2, { second: res.rollback2, notices: res.rollback2Notices, statements: res.rollbackStatements })
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function main() {
  console.log(`wave159-zra guard — tree under test: ${ROOT}`)
  await portal()
  await artifacts()
  await sellerCopy()
  await releases()
  await liveSessions()
  await packet()
  section("THE PROOF ITSELF")
  check("no door attempted a network request (no rental-listing provider, no model, no Simli; the brain relay is in-process)", G.__ZRA.net.length === 0, G.__ZRA.net)
  check("every product module loaded from the tree under test (none from another checkout)", G.__ZRA.foreign.size === 0, [...G.__ZRA.foreign].slice(0, 5))

  console.log(`\n${failed === 0 ? "WAVE159_ZRA_PASS" : "WAVE159_ZRA_FAIL"}`)
  console.log(`${passed} passed, ${failed} failed`)
  if (fails.length) { console.log("FAILED:"); for (const f of fails) console.log(`  - ${f}`) }
  console.log(`\nBLIND SPOTS (published):
  · In memory, not the live database: memSupabase enforces no RLS, no CHECK and no trigger. on_camera_releases (m1470) is NOT
    APPLIED live; its trigger, CHECKs and rollback are driven here in a THROWAWAY local Postgres with stand-in parent tables
    (four id-only tables and two stub seat functions), not against the live schema. RLS is applied there but not exercised.
  · A3 reads the real wall clock for the receipt's UTC day; two views that straddle midnight UTC are two days (by design).
    The provider is a counted stub fed by fixture rents; the eligibility gate is a fixture verdict, the median and the cap-rate
    arithmetic are real. A provider failure retried on a later view is bounded by the ledger's loop cap, which this proof does
    not drive.
  · C1 drives the share-grant door path and the outgoing-text granter; the signed-in contact's portal path reads the same
    predicate (artifactReleasedToOutsiders) and is not driven here. The studio control is judged by a comment-stripped source
    reading (supplement); the shelf's flag and the studio door are driven.
  · C1b drives the studio's Create, approve, channel and reorder doors through the real producer and the real PDF renderer; the
    stored bytes are read back with pdf.js (pdf-parse). The figure screen is the product's own (screenSellerPlanPieces); this
    proof judges the printed text independently, by the figures written as a person reads them ("432,500"). A screen that
    cannot run is modelled as a refused read of the figure columns; the radio choice itself is a source reading (supplement).
  · A4's leader scopes are fixture verdicts of the ONE list scope (resolveAgentWorkListScope); the seat's own agent and the
    recorder paths use no scope seam.
  · A6 drives the D-ID custom-LLM brain (portal and website) and the Simli relay; the Simli speech API and the model are counted
    stubs. Billing to the end of a held turn is not metered here.`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.log(`\nWAVE159_ZRA_FAIL\n0 passed, 1 failed\nthe guard itself threw: ${(e as Error)?.stack ?? e}`); process.exit(1) })
