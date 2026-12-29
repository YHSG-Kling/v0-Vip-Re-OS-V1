#!/usr/bin/env tsx
/**
 * scripts/wave159-yra-guard.ts — WAVE 159 · ROUND Y REVIEW · LANE RA (identity / tenancy). One behavioral proof per finding:
 *   A4  embed-domain verification document written compare-and-set (a revoke is never lost to a concurrent write)
 *   A5  the single-use embed ticket is CLAIMED before any paid mint (N parallel POSTs, one ticket -> ONE mint)
 *   A7  an unproved / removed foreign row no longer squats a host; a proof of control takes it, tenant-pinned and counted
 *   A8  the legal-acceptance seat read fails closed
 *   A9  the public SSO domain probe is rate limited per caller
 *   A3  SSO admission is judged at the request boundary (proxy.ts), not only at /auth/callback
 *
 * Drives the REAL modules over scripts/in-memory-supabase.ts, loaded from W159YRA_ROOT (default: this tree). SIMULATED and COUNTED: D-ID
 * (agent + client key; the mint counter), Simli, the usage cap and media meter, node:dns (a TXT table), global fetch, the session client.
 * No live database, no provider call, no network.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-yra-guard.ts
 * Red at base:  the fixed product files stashed (git stash push -- <files>), this guard kept.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { createHash } from "node:crypto"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159YRA_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 80)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const src = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__YRA = {
  mem: null as MemClient | null, user: null as Row | null, seat: null as Row | null, headers: {} as Record<string, string>,
  did: 0, mints: 0, didFail: false, refuseUsers: false, ssrUser: null as any, signedOut: 0, simli: 0, cap: 0, media: 0, model: 0, prompts: [] as string[], carrier: 0, routing: 0, bind: 0,
  creds: {} as Record<string, Row>, accounts: {} as Record<string, Record<string, string>>,
  txt: {} as Record<string, string[][]>, txtAsked: [] as string[], files: {} as Record<string, { status: number; body?: string }>, fetched: [] as Array<{ url: string; redirect: unknown }>,
}
const S = "globalThis.__YRA"
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/server.ts": `export async function createClient(){ const s = ${S}.mem; return new Proxy(s, { get(t, p) { if (p === 'auth') return { getUser: async () => ({ data: { user: ${S}.user }, error: null }) }; if (p === 'from') return (table) => { if (table === 'users' && ${S}.refuseUsers) { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: null, error: { code: '42501', message: 'SIMULATED refusal' } }) }; return q } return t.from(table) }; return t[p] } }) }; export { createClient as createServerClient }`,
  "lib/did/agents.ts": `export async function ensureDIDAgent(){ ${S}.did++; ${S}.mints++; await new Promise((r) => setTimeout(r, 15)); if (${S}.didFail) return { ok: false, error: 'SIMULATED provider refusal' }; return { ok: true, didAgentId: 'did-agent-SIMULATED', presenterType: 'expressive' } }; export async function issueClientKey(){ ${S}.did++; return { ok: true, clientKey: 'client-key-SIMULATED' } }`,
  "lib/usage/check-cap.ts": `export async function checkUsageCap(){ ${S}.cap++; return { allowed: true } }`,
  "lib/usage/log-media-usage.ts": `export async function logMediaUsage(){ ${S}.media++; return { ok: true } }`,
  "lib/live-agent/face-render.ts": `export async function resolveFaceRenderProvider(){ return ['did','simli'] }; export const simliFaceRenderAdapter = {}; export async function openSimliFailover(){ ${S}.simli++; return { ok: false, reason: 'not_in_provider_order', error: 'SIMULATED' } }`,
  "lib/errors/collect-error.ts": "export async function collectError(){ return null }; export function collectErrorSync(){ return null }",
  "lib/vendor-governance/usage-logger.ts": "export async function logVendorUsage(){ return { ok: true } }",
}
const OVERRIDE: Record<string, string> = {
  "lib/ai/models.ts": `export function selectModelForTask(){ return { model: 'fixture-model' } }
    export async function streamTextRouted(o){ ${S}.model++; ${S}.prompts.push(JSON.stringify({ system: o?.system ?? null, messages: o?.messages ?? null })); return { textStream: (async function*(){ yield 'SIMULATED reply' })() } }`,
  "lib/ai-isa/brand-voice-prompt.ts": "export async function loadBrandVoicePrompt(){ return { systemBlock: '' } }",
  "lib/ai-isa/brand-playbook-context.ts": "export async function loadBrandPlaybookContext(){ return null }",
  "lib/kernel/conversation-memory.ts": "export async function loadContactMemoryForPrompt(){ return null }",
  "lib/ai-isa/batchdata-isa-tools.ts": "export async function batchDataIsaTools(){ return {} }",
  "lib/external/rentcast-ai-tools.ts": "export async function rentCastMcpTools(){ return {} }",
  "lib/ai-isa/customer-context-tools.ts": "export async function buildCustomerFreeTools(){ return {} }",
  "lib/managers/autonomy-gate.ts": "export async function resolveAgentAuthorityLevel(){ return 'L1' }",
  "lib/platform/acting-context.ts": `export async function resolveWriteContextForTenant(){ const w = ${S}.seat; return w ? { ok: true, impersonatorUserId: null, ...w } : { ok: false } }
    export async function resolveActingContext(){ const w = ${S}.seat; return w ? { ok: true, isImpersonating: false, impersonatorUserId: null, readOnly: false, ...w } : { ok: false } }`,
  "lib/billing/billing-access.ts": "export async function mayUseAndAfford(){ return { allowed: true } }; export function isPaywalledPath(){ return false }; export async function resolveRequestAccess(){ return { allowed: true, reason: 'ok', redirectTo: null } }",
  "lib/kernel/action-ledger.ts": "export async function withActionLedger(_c, run){ return run() }; export async function ledgerSessionAction(_c, run){ return run() }",
  "lib/kernel/write-sentinel.ts": "export async function sentinelWrite(_s, q){ return await q }",
  "lib/kernel/immediate-operations.ts": "export async function reportOperationOutcome(){ return { ok: true } }",
  "lib/auth/agent-work-oversight.ts": `export async function resolveAgentWorkListScope(_s, c){ return { ok: true, scope: { kind: 'tenant', canWrite: c.userType !== 'compliance_officer', brokerageId: c.brokerageId } } }
    export function agentWorkInListScope(scope, row){ return scope.kind === 'tenant' && (!row.brokerageId || row.brokerageId === scope.brokerageId) }`,
  "lib/voice/twilio-tenancy.ts": `export async function resolveTenantTwilioCreds(_s, b){ return ${S}.creds[b] ?? null }; export async function ensureTenantSubaccount(){ return null }`,
  "lib/providers/twilio/client.ts": `export async function findIncomingPhoneNumber(creds, e164){ ${S}.carrier++; const acct = ${S}.accounts[creds?.account] ?? {}; return { ok: true, data: acct[e164] ? { sid: acct[e164] } : null } }`,
  "lib/voice/inbound-number-binding.ts": `export async function bindNumberToTwilioLane(){ ${S}.bind++; return { ok: true } }`,
  "lib/voice/a2p-registration.ts": "export async function kickCarrierRegistration(){ return { statusLine: 'SIMULATED' } }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "@supabase/ssr": `export function createServerClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.ssrUser }, error: ${S}.ssrUser ? null : { message: 'no session' } }), signOut: async () => { ${S}.signedOut++; return { error: null } } } } }`,
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": `export async function headers(){ return new Map(Object.entries(${S}.headers ?? {})) }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }`,
  // NO DNS QUERY LEAVES THIS PROCESS: every lookup answers from the TXT table (and records the exact name asked).
  "node:dns": `const nf = () => { const e = new Error('SIMULATED no record'); e.code = 'ENOTFOUND'; return e }
    export const promises = {
      resolveTxt: async (h) => { ${S}.txtAsked.push(h); const v = ${S}.txt[h]; if (!v) throw nf(); return v },
      resolve4: async () => { throw nf() }, resolveCname: async () => { throw nf() },
      // The pinned public-network fetch's own lookup: never answered here, so a default well-known check can never connect.
      lookup: async () => { throw nf() },
    }
    export default { promises }`,
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec === "dns") return { url: dataUrl(BY_SPEC["node:dns"]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const rep = Object.keys(REPLACE).find((k) => path === realUrl(k))
    if (rep) return { url: dataUrl(REPLACE[rep]), shortCircuit: true }
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    if (ov) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
    return r
  },
})
const APP_URL = "https://app.example.test"
G.fetch = async (url: string, init?: any) => {
  const u = String(url)
  G.__YRA.fetched.push({ url: u, redirect: init?.redirect })
  if (u.includes("api.vercel.com")) { G.__YRA.routing++; throw new Error("SIMULATED: the routing provider is never called by an embed-only website") }
  const f = G.__YRA.files[u]
  if (f) return new Response(f.body ?? "", { status: f.status, headers: f.status >= 300 && f.status < 400 ? { location: "https://elsewhere.example/x" } : { "content-type": "text/plain" } })
  throw new Error(`SIMULATED: no network in the Y7A guard (${u})`)
}
process.env.NEXT_PUBLIC_APP_URL = APP_URL
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "SIMULATED-anon"
process.env.DID_CUSTOM_LLM_KEY = "SIMULATED-custom-llm-key"
process.env.AI_GATEWAY_API_KEY = "SIMULATED-gateway-key"
process.env.SECRETS_ENCRYPTION_KEY = "SIMULATED-guard-signing-passphrase"
delete process.env.SECRETS_ENCRYPTION_KEY_PREVIOUS
for (const k of ["VERCEL_TOKEN", "VERCEL_PROJECT_ID", "VERCEL_TEAM_ID", "ELEVENLABS_API_KEY", "SIMLI_API_KEY", "DID_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "RESEND_API_KEY"]) delete process.env[k]
process.on("unhandledRejection", () => { /* fire-and-forget echoes; fatal to nothing */ })

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  (load ${p} failed: ${(e as Error).message.slice(0, 200)})`); return {} } }
let quietDepth = 0
const savedConsole = { warn: console.warn, error: console.error, log: console.log, info: console.info }
const quiet = async <T,>(fn: () => Promise<T> | T): Promise<Awaited<T>> => {
  // Re-entrant: concurrent callers (the parallel-POST proofs) must not capture an already-muted console as "the original".
  if (quietDepth++ === 0) { console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {} }
  try { return await fn() } finally {
    if (--quietDepth === 0) { console.warn = savedConsole.warn; console.error = savedConsole.error; console.log = savedConsole.log; console.info = savedConsole.info }
  }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; body: any; threw: string | null }> {
  try { const r = await quiet(fn); const body = r && typeof r.json === "function" ? await r.clone().json().catch(() => null) : null; return { r, body, threw: null } }
  catch (e) { return { r: undefined, body: null, threw: (e as Error)?.message ?? String(e) } }
}
let ipSeq = 0
const freshIp = () => `203.0.113.${(++ipSeq % 250) + 1}`
const post = (url: string, body: unknown, headers: Record<string, string | null> = {}) => {
  const h: Record<string, string> = { "content-type": "application/json", "x-forwarded-for": freshIp(), origin: APP_URL, host: "app.example.test" }
  for (const [k, v] of Object.entries(headers)) { if (v === null) delete h[k]; else h[k] = v }
  return new Request(url, { method: "POST", headers: h, body: JSON.stringify(body) }) as any
}

// ── the world ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
const T1 = "11111111-0000-4000-8000-0000000000a1", T2 = "11111111-0000-4000-8000-0000000000a2"
const U_ADMIN = "aaaaaaaa-0000-4000-8000-0000000000a1", U_ADMIN2 = "aaaaaaaa-0000-4000-8000-0000000000a2"
const AGENT = "cccccccc-0000-4000-8000-0000000000a1", AGENT_USER = "aaaaaaaa-0000-4000-8000-0000000000b1"
const AGENT_B = "cccccccc-0000-4000-8000-0000000000a2", AGENT_B_USER = "aaaaaaaa-0000-4000-8000-0000000000b2"
const TEAM = "eeeeeeee-0000-4000-8000-0000000000a1"
const TWIN = "dddddddd-0000-4000-8000-0000000000a1", TWIN_B = "dddddddd-0000-4000-8000-0000000000a2"
const HOST_A = "www.agent-a.example", SITE_A = `https://${HOST_A}`, APEX_A = "https://agent-a.example", LEGACY = "https://legacy.example"
const RUN = Date.now()
const at = (days: number) => new Date(RUN + days * 86_400_000).toISOString()
const provedOwnership = (o: Row = {}): Row => ({
  method: "dns_txt", token: "T".repeat(32), issued_at: at(-2), challenge_expires_at: at(5), state: "proved", proved_at: at(-1),
  proved_by_user_id: U_ADMIN, evidence: { method: "dns_txt", observed_sha256: "a".repeat(64), checked_at: at(-1) }, lapses_at: at(60),
  revoked_at: null, revoked_by_user_id: null, ...o,
})
const grant = (id: string, kind: "agent" | "team", who: string, scopes: string[], o: Row = {}): Row => ({
  id, grantee_kind: kind, grantee_id: who, scopes, granted_by_user_id: U_ADMIN, granted_at: at(-1), expires_at: at(30), revoked_at: null, revoked_by_user_id: null, ...o,
})
// THE FACE'S GRANT (PR #52 review, 2026-12-12): the website door asks the twin's face as well as its voice (DG-02, lib/did/
// speech-route.ts resolveLikenessOwnership), so each stock-voiced twin's owner has granted their face on the sites this world
// serves it on — the face-only row the one writer stores (lib/did/voice-consent.ts). The refusal cases are test:wave159-y7a's.
const FACE_GRANT_V = /version: "(twin-grant-[^"]+)"/.exec(stripComments(src("lib/did/contract.ts")))?.[1] ?? "twin-grant-absent-at-this-root"
const faceGrant = (o: { id: string; tenant: string; agent: string; user: string; face: string; domains: string[] }): Row => ({
  id: o.id, brokerage_id: o.tenant, agent_id: o.agent, elevenlabs_voice_id: null, consent_version: "voice-consent-face-only",
  wording_status: "pending_owner_counsel_approval", consented_by_user_id: o.user, consented_at: new Date(Date.now() - 86_400_000).toISOString(),
  source: "confirmation", revoked_at: null, revoked_by_user_id: null, voice_owner_user_id: o.user, allowed_uses: ["live_avatar_agent"], expires_at: null,
  twin_grant: { grantVersion: FACE_GRANT_V, channels: ["website_embed", "in_app", "client_portal"], domains: o.domains, recipientClasses: ["public"], scriptClasses: ["model_generated"],
    identity: { method: "authenticated_session", userId: o.user }, recordingMethod: "grantor_in_app_click", recordedByUserId: o.user,
    device: { ip: "203.0.113.9", userAgent: "SIMULATED-UA/1.0 (wave159-yra guard)", noticeVersion: FACE_GRANT_V }, evidenceNote: null },
  evidence_sha256: "f".repeat(64), likeness_ids: [o.face],
})
function world(opts: { tenant?: Row; ownership?: Row | null; grants?: Row[]; extraDomains?: Row[]; extra?: Record<string, Row[]> } = {}): MemClient {
  const widget = (id: string, pub: string, b: string, agent: string | null, team: string | null, twin: string, allowed: string[]): Row =>
    ({ id, public_id: pub, label: `Embed ${id}`, brokerage_id: b, agent_id: agent, team_id: team, default_twin_id: twin, allowed_domains: allowed, is_active: true, created_at: at(-10) })
  const twin = (id: string, agent: string, b: string): Row =>
    ({ id, agent_id: agent, brokerage_id: b, did_avatar_id: `presenter-${id}`, voice_id: "21m00Tcm4TlvDq8ikWAM" /* a STOCK voice: this world proves the website door, not a clone's consent (that is test:wave159-f4 §P0-a2) */, personality: null, status: "ready", approval_status: "approved", label: "Agent", greeting: null, is_default: true })
  const ownership = opts.ownership === undefined ? provedOwnership() : opts.ownership
  return memSupabase({
    brokerages: [
      { id: T1, slug: "harbor", name: "Harbor Homes", status: "active", deleted_at: null, is_active: true, is_demo: false, plan_tier: "brokerage", ...(opts.tenant ?? {}) },
      { id: T2, slug: "bayview", name: "Bayview Realty", status: "active", deleted_at: null, is_active: true, is_demo: false, plan_tier: "brokerage" },
    ],
    users: [
      { id: U_ADMIN, brokerage_id: T1, user_type: "broker_owner", first_name: "Ada", last_name: "Admin" },
      { id: U_ADMIN2, brokerage_id: T2, user_type: "broker_owner", first_name: "Ben", last_name: "Other" },
      { id: AGENT_USER, brokerage_id: T1, user_type: "agent", first_name: "Alex", last_name: "Agent" },
      { id: AGENT_B_USER, brokerage_id: T2, user_type: "agent", first_name: "Bo", last_name: "Agent" },
    ],
    agents: [{ id: AGENT, user_id: AGENT_USER, brokerage_id: T1, is_active: true, voice_id: null }, { id: AGENT_B, user_id: AGENT_B_USER, brokerage_id: T2, is_active: true, voice_id: null }],
    teams: [{ id: TEAM, brokerage_id: T1, name: "North Team", deleted_at: null }],
    embed_widgets: [
      widget("w-agent", "pub-agent", T1, AGENT, null, TWIN, [SITE_A]), widget("w-brk", "pub-brk", T1, null, null, TWIN, [SITE_A]),
      widget("w-team", "pub-team", T1, null, TEAM, TWIN, [SITE_A]), widget("w-apex", "pub-apex", T1, AGENT, null, TWIN, [APEX_A]),
      widget("w-legacy", "pub-legacy", T1, AGENT, null, TWIN, [LEGACY]), widget("w-none", "pub-none", T1, AGENT, null, TWIN, []),
      widget("w-t2", "pub-t2", T2, AGENT_B, null, TWIN_B, [SITE_A]),
    ],
    agent_avatar_assets: [twin(TWIN, AGENT, T1), twin(TWIN_B, AGENT_B, T2)],
    // OWNER RULING 28 (2026-12-23, "Require consent for both"): no face animates unless its owner's on-camera consent is on record
    // and live. Both twins' faces were minted under their owners' consent (app/api/did/create-avatar asks it), so the world records it.
    agent_did_consents: [AGENT, AGENT_B].map((a, i) => ({ id: `dc-yra-${i}`, agent_id: a, did_consent_id: "SIMULATED", consent_text: "SIMULATED", status: "verified", verified_at: "2026-05-01T00:00:00.000Z", language: "en", source_url: null, revoked_at: null })),
    tenant_custom_domains: [
      ...(ownership ? [{ id: "dom-a", brokerage_id: T1, domain: HOST_A, status: "pending_dns", created_at: at(-3), added_by: U_ADMIN, last_checked_at: null, verified_at: null, error_detail: null,
        verification: { site_routing: false, challenges: [], ownership, grants: opts.grants ?? [grant("g-agent", "agent", AGENT, ["website", "voice"]), grant("g-team", "team", TEAM, ["voice"])] } }] : []),
      ...(opts.extraDomains ?? []),
    ],
    embed_sessions: [], live_agent_sessions: [], audit_log: [], tenant_phone_numbers: [], phone_number_events: [],
    agent_voice_consents: [
      faceGrant({ id: "fg-a", tenant: T1, agent: AGENT, user: AGENT_USER, face: `presenter-${TWIN}`, domains: [HOST_A, new URL(APEX_A).hostname, new URL(LEGACY).hostname, new URL(APP_URL).hostname, HOST_S] }),
      faceGrant({ id: "fg-b", tenant: T2, agent: AGENT_B, user: AGENT_B_USER, face: `presenter-${TWIN_B}`, domains: [HOST_A, HOST_S] }),
    ],
    ...(opts.extra ?? {}),
  }, { uuidIds: true, stampCreatedAt: true })
}
const reset = (m: MemClient) => { Object.assign(G.__YRA, { mem: m, did: 0, mints: 0, didFail: false, refuseUsers: false, signedOut: 0, simli: 0, cap: 0, media: 0, model: 0, prompts: [], carrier: 0, routing: 0, bind: 0, txtAsked: [], fetched: [] }) }

// ── the review lane's own world ─────────────────────────────────────────────────────────────────────────────────────────────
const T3 = "11111111-0000-4000-8000-0000000000a3"
const HOST_S = "www.shared-site.example", SITE_S = `https://${HOST_S}`
const SSO_BASE = "https://proj-ra.supabase.example"
const SP_ENTITY = `${SSO_BASE}/auth/v1/sso/saml/metadata`
const IDP_ENTITY = "https://idp.harbor-ra.example/entity"
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex")
const seatOf = (userId: string, brokerageId: string) => ({ userId, userType: "broker_owner", brokerageId })
const embedRows = (m: MemClient) => (m.tables.embed_sessions ?? []) as Row[]
const domainRow = (m: MemClient, host: string) => (m.tables.tenant_custom_domains ?? []).find((r: Row) => r.domain === host) as Row | undefined
const heldRow = (brokerage: string, host: string, verification: Row, o: Row = {}): Row =>
  ({ id: `dom-${host}`, brokerage_id: brokerage, domain: host, status: "pending_dns", created_at: at(-3), added_by: U_ADMIN2, last_checked_at: null, verified_at: null, error_detail: null, verification, ...o })

async function main() {
  const cdActs = await load("app/actions/custom-domains.ts")
  const route = await load("app/api/embed/session/route.ts")
  const wt = await load("lib/widget/resolve-widget-tenant.ts")
  const tosActs = await load("app/actions/public/tos-acceptance.ts")
  const ssoActs = await load("app/actions/tenant-sso.ts")
  const ssoLib = await load("lib/platform/tenant-sso.ts")
  const claimLib = await load("lib/platform/custom-domains.ts") // the claim helpers live in the one domain registry (merged from embed-domain-claim.ts)
  const POST = route.POST as ((r: any) => Promise<Response>) | undefined
  const hdr = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null })
  const ticket = (publicId: string, brokerageId: string, referer: string): string | null => {
    if (typeof wt.signEmbedOriginTicket !== "function") return null
    const parent = wt.embedParentFromHeaders(hdr({ referer, host: "app.example.test" }))
    return wt.signEmbedOriginTicket({ publicId, brokerageId, parentOrigin: parent.parentOrigin, ownSite: parent.ownSite, expiresAtMs: RUN + 10 * 60_000 })
  }
  const URL_S = `${APP_URL}/api/embed/session`
  const mint = (publicId: string, t: string | null, headers: Record<string, string | null> = {}) =>
    drive(() => POST!(post(URL_S, { publicId, visitorId: `v-${Math.random().toString(36).slice(2)}`, originTicket: t }, headers)))
  check("[load] the action modules, the embed route, the claim module and the SSO library load",
    typeof POST === "function" && typeof cdActs.grantEmbedDomainAction === "function" && typeof tosActs.acceptCurrentTosAsCurrentUserAction === "function"
      && typeof ssoActs.checkSsoDomainAction === "function" && typeof ssoLib.admitSsoSession === "function" && typeof claimLib.mintEmbedDomainClaim === "function")

  // ════ A4 — the embed-domain verification document is written compare-and-set ═══════════════════════════════════════════
  section("A4 — a revoke is never lost to a concurrent write on the same website row")
  {
    const m = world(); reset(m); G.__YRA.seat = seatOf(U_ADMIN, T1)
    const results = await Promise.all([
      quiet(() => cdActs.revokeEmbedDomainGrantAction("dom-a", "g-agent")),
      quiet(() => cdActs.grantEmbedDomainAction({ domainId: "dom-a", granteeKind: "agent", granteeId: AGENT, scopes: ["website"] })),
    ]) as any[]
    const refused = results.filter((r) => r?.ok === false)
    const grants = (domainRow(m, HOST_A)?.verification?.grants ?? []) as Row[]
    const revokeOk = results[0]?.ok === true, grantOk = results[1]?.ok === true
    const gAgent = grants.find((g) => g.id === "g-agent")
    check("A4 NEGATIVE two concurrent writers on one row: exactly one is refused as 'changed since you opened it', and nothing is silently lost",
      refused.length === 1 && /changed since you opened it/.test(String(refused[0]?.error))
        && (revokeOk ? !!gAgent?.revoked_at : true) && (grantOk ? grants.length === 3 : grants.length === 2) && domainRow(m, HOST_A)?.verification?.rev === 1,
      { results: results.map((r) => r?.ok ?? r?.error), grants: grants.length, rev: domainRow(m, HOST_A)?.verification?.rev })
    check("A4 NEGATIVE the revoke is never the update that is lost: if the revoke was accepted, the grant it raced is not live as the old state",
      !revokeOk || !!gAgent?.revoked_at, { gAgent })
    // The refused writer retries on a fresh read and succeeds (the honest 'try again' works).
    const loser = revokeOk ? "grant" : "revoke"
    const retry = loser === "revoke"
      ? await quiet(() => cdActs.revokeEmbedDomainGrantAction("dom-a", "g-agent"))
      : await quiet(() => cdActs.grantEmbedDomainAction({ domainId: "dom-a", granteeKind: "agent", granteeId: AGENT, scopes: ["website"] }))
    check("A4 POSITIVE the writer that was refused succeeds on a retry, and the version moves on", retry?.ok === true && domainRow(m, HOST_A)?.verification?.rev === 2, { retry: retry?.ok ?? retry, rev: domainRow(m, HOST_A)?.verification?.rev })
    const m2 = world(); reset(m2); G.__YRA.seat = seatOf(U_ADMIN, T1)
    const g1 = await quiet(() => cdActs.grantEmbedDomainAction({ domainId: "dom-a", granteeKind: "team", granteeId: TEAM, scopes: ["voice"] }))
    const r1 = await quiet(() => cdActs.revokeEmbedDomainGrantAction("dom-a", "g-team"))
    check("A4 POSITIVE sequential writes (grant, then revoke) both succeed and each bumps the version", g1?.ok === true && r1?.ok === true && domainRow(m2, HOST_A)?.verification?.rev === 2)
    // Legacy rows (no rev) are written once and gain one.
    check("A4 the source names the compare-and-set path `verification->>rev` in code (not only in a comment)", /"verification->>rev"/.test(stripComments(src("app/actions/custom-domains.ts"))))
    const writerBody = (t: string) => { const i = t.indexOf("async function writeEmbedDomainRow"); return i < 0 ? "" : t.slice(i, i + 1400) }
    const casInWriter = (t: string) => /onVerificationRev\(/.test(writerBody(t))
    check("A4 [control] a writer with no compare-and-set is recognised (this check can fail)",
      casInWriter(stripComments(src("app/actions/custom-domains.ts"))) && !casInWriter(`async function writeEmbedDomainRow(svc){ const { data } = await svc.from("tenant_custom_domains").update(patch).eq("id", id).select("x") }`))
    G.__YRA.seat = null
  }

  // ════ A5 — the single-use ticket is CLAIMED before any paid call ═══════════════════════════════════════════════════════
  section("A5 — N parallel POSTs with one ticket mint ONE paid session")
  {
    const tk = () => ticket("pub-agent", T1, `${SITE_S.replace(HOST_S, HOST_A)}/`)
    for (const [label, opts] of [["no database index (m1402 not applied)", {}], ["with the m1402 unique index applied", { unique: { embed_sessions: [["embed_widget_id", "metadata->>ticket_jti"]] } }]] as const) {
      const base = world()
      const m = memSupabase(Object.fromEntries(Object.entries(base.tables).map(([k, v]) => [k, v as Row[]])), { uuidIds: true, stampCreatedAt: true, ...(opts as object) })
      reset(m)
      const once = tk()
      const rs = await Promise.all(Array.from({ length: 5 }, () => mint("pub-agent", once)))
      const ok = rs.filter((r) => r.r?.status === 200), refused = rs.filter((r) => r.r?.status === 403)
      const rows = embedRows(m).filter((r) => r.metadata?.ticket_jti)
      check(`A5 NEGATIVE (${label}) five parallel POSTs with ONE ticket mint exactly one paid agent (mint calls = 1)`, G.__YRA.mints === 1 && ok.length === 1, { mints: G.__YRA.mints, statuses: rs.map((r) => r.r?.status) })
      check(`A5 NEGATIVE (${label}) the other four are refused as 'ticket_used' with no paid call, and one session row carries the ticket`,
        refused.length === 4 && refused.every((r) => r.body?.code === "ticket_used") && rows.length === 1 && G.__YRA.did === 2, { refused: refused.length, rows: rows.length, did: G.__YRA.did })
      check(`A5 POSITIVE (${label}) the winner is bound to its provider session and returns it`,
        ok[0]?.body?.sessionId === rows[0]?.id && rows[0]?.did_session_ref === "did-agent-SIMULATED" && rows[0]?.metadata?.mint === "minted", { body: ok[0]?.body, row: rows[0] })
    }
    // R28 REGRESSION CONTROL: with the twin owner's on-camera consent NOT on record no POST mints — refused before the claim's paid
    // call (owner ruling 28: the pre-gate avatar exception no longer animates a face).
    {
      const m = world({ extra: { agent_did_consents: [] } }); reset(m)
      const r = await mint("pub-agent", tk())
      check("R28 REGRESSION CONTROL with no on-camera consent on record the embed is refused (409), naming the next step, with ZERO mints and ZERO D-ID calls",
        r.r?.status === 409 && G.__YRA.mints === 0 && G.__YRA.did === 0 && /no on-camera consent on record/.test(String(r.body?.error)), { status: r.r?.status, body: r.body, mints: G.__YRA.mints })
    }
    // A failed mint after the claim: the ticket STAYS spent, the row is closed and says so; a fresh ticket still works.
    {
      const m = world(); reset(m); G.__YRA.didFail = true
      const t1 = tk()
      const failed = await mint("pub-agent", t1)
      G.__YRA.didFail = false
      const again = await mint("pub-agent", t1)
      const row = embedRows(m).find((r) => r.metadata?.ticket_jti)
      check("A5 NEGATIVE a mint that fails after the claim leaves the ticket spent: the same ticket is refused and nothing more is minted",
        failed.r?.status === 502 && again.r?.status === 403 && again.body?.code === "ticket_used" && G.__YRA.mints === 1, { failed: failed.r?.status, again: again.r?.status, mints: G.__YRA.mints })
      check("A5 the failed mint is recorded honestly: row closed (ended_at), mint 'failed', no provider session", !!row?.ended_at && row?.metadata?.mint === "failed" && !row?.did_session_ref, row)
      const fresh = await mint("pub-agent", tk())
      check("A5 POSITIVE a fresh ticket mints normally after a failed one", fresh.r?.status === 200 && G.__YRA.mints === 2, { status: fresh.r?.status, mints: G.__YRA.mints })
    }
    // A refusal BEFORE any paid call does not spend the ticket.
    {
      const m = world(); reset(m)
      const twinRow = (m.tables.agent_avatar_assets ?? []).find((r: Row) => r.id === TWIN) as Row
      twinRow.status = "processing"
      const t1 = tk()
      const early = await mint("pub-agent", t1)
      twinRow.status = "ready"
      const retry = await mint("pub-agent", t1)
      check("A5 POSITIVE a refusal before any paid call (twin still preparing) spends nothing: no row, no mint, and the same ticket works once the twin is ready",
        early.r?.status === 409 && embedRows(m).length === 1 && retry.r?.status === 200 && G.__YRA.mints === 1, { early: early.r?.status, retry: retry.r?.status, rows: embedRows(m).length, mints: G.__YRA.mints })
    }
    // Source order: the claim insert precedes the first paid call (stripped source; control proves the detector).
    const routeSrc = blankStrings(stripComments(src("app/api/embed/session/route.ts")))
    const claimBeforePaid = (t: string) => { const ins = t.indexOf(".insert("), paid = t.indexOf("ensureDIDAgent({"); return ins >= 0 && paid >= 0 && ins < paid }
    check("A5 the source claims the ticket (the embed_sessions insert) before ensureDIDAgent is called, and treats 23505 as 'already used'", claimBeforePaid(routeSrc) && /23505/.test(stripComments(src("app/api/embed/session/route.ts"))))
    check("A5 [control] an insert placed after the paid call is recognised as late (this check can fail)",
      claimBeforePaid(`await x.from("").insert({}); await ensureDIDAgent({ a: 1 })`) && !claimBeforePaid(`await ensureDIDAgent({ a: 1 }); await x.from("").insert({})`))
  }

  // ════ A7 — an unproved or removed foreign row no longer squats a host ══════════════════════════════════════════════════
  section("A7 — only a PROVED, live, non-removed row of another workspace blocks; a proof of control takes the rest")
  {
    const pendingV = (o: Row = {}): Row => ({ site_routing: false, challenges: [], grants: [], ownership: { ...provedOwnership({ state: "pending", proved_at: null, proved_by_user_id: null, evidence: null, lapses_at: null }), ...o }, ...({} as Row) })
    const pendingOwn = pendingV().ownership as Row
    const world7 = (held: Row | null) => { const m = world({ extraDomains: held ? [held] : [] }); reset(m); G.__YRA.seat = seatOf(U_ADMIN2, T2); return m }
    const T2ADMIN = U_ADMIN2

    // (a) unproved embed-only foreign row: claimable, nothing written until proof.
    let m = world7(heldRow(T1, HOST_S, pendingV()))
    const before = JSON.stringify(domainRow(m, HOST_S))
    const st = await quiet(() => cdActs.startEmbedDomainVerificationAction(HOST_S, "dns_txt"))
    check("A7 POSITIVE a workspace may start proving a host that another workspace's UNPROVED embed row holds (a code is issued)",
      st?.ok === true && String(st?.domain?.id).startsWith("claim.") && st?.domain?.instructions?.kind === "dns_txt", st)
    check("A7 NEGATIVE nothing is written at start: the holder's row is byte-identical, and no row exists for the claimant",
      JSON.stringify(domainRow(m, HOST_S)) === before && (m.tables.tenant_custom_domains ?? []).every((r: Row) => r.brokerage_id !== T2) && (m.tables.audit_log ?? []).length === 0)
    check("A7 NEGATIVE the answer never names or identifies the holder", !JSON.stringify(st).includes(T1) && !JSON.stringify(st).includes(`dom-${HOST_S}`))
    const noProof = await quiet(() => cdActs.checkEmbedDomainOwnershipAction(st?.domain?.id))
    check("A7 NEGATIVE a check with no record published proves nothing and takes nothing", noProof?.ok === true && noProof?.verified === false && domainRow(m, HOST_S)?.brokerage_id === T1)
    const rec = st?.domain?.instructions as Row
    if (rec?.recordName) G.__YRA.txt[rec.recordName] = [[String(rec.recordValue)]]
    const proved = await quiet(() => cdActs.checkEmbedDomainOwnershipAction(st?.domain?.id))
    const taken = domainRow(m, HOST_S)
    check("A7 POSITIVE on a successful proof the row is taken over: it now belongs to the claimant, proved by a named person, with a fresh grant list",
      proved?.ok === true && proved?.verified === true && taken?.brokerage_id === T2 && taken?.verification?.ownership?.state === "proved"
        && taken?.verification?.ownership?.proved_by_user_id === T2ADMIN && Array.isArray(taken?.verification?.grants) && taken.verification.grants.length === 0 && taken?.verification?.site_routing === false, { proved: proved?.ok, taken })
    check("A7 the takeover is evidenced for staff (audit names the previous workspace) yet the claimant's answers never do",
      (m.tables.audit_log ?? []).some((a: Row) => a.action === "embed_domain_verified" && JSON.stringify(a).includes(T1)) && !JSON.stringify([st, noProof, proved]).includes(T1))
    G.__YRA.txt = {}

    // (b) a proved, live foreign row blocks.
    m = world7(heldRow(T1, HOST_S, { site_routing: false, challenges: [], grants: [], ownership: provedOwnership() }))
    const live = await quiet(() => cdActs.startEmbedDomainVerificationAction(HOST_S, "dns_txt"))
    check("A7 NEGATIVE a host another workspace has PROVED (live, not removed) is still refused as taken", live?.ok === false && /already connected to another workspace/.test(String(live?.error)), live)
    // (c) a storefront row (routing) blocks even without an embed proof.
    m = world7(heldRow(T1, HOST_S, { challenges: [], connect_requested_at: at(-2) }, { status: "active" }))
    const store = await quiet(() => cdActs.startEmbedDomainVerificationAction(HOST_S, "dns_txt"))
    check("A7 NEGATIVE a storefront domain another workspace has connected is never claimable through an embed proof", store?.ok === false && /already connected to another workspace/.test(String(store?.error)), store)
    // (d) a removed foreign row is claimable.
    m = world7(heldRow(T1, HOST_S, pendingV(), { status: "removed" }))
    const rem = await quiet(() => cdActs.startEmbedDomainVerificationAction(HOST_S, "dns_txt"))
    check("A7 POSITIVE a host whose only row is another workspace's REMOVED row is claimable", rem?.ok === true && String(rem?.domain?.id).startsWith("claim."), rem)
    // (e) the holder proves between start and check: the takeover is refused.
    m = world7(heldRow(T1, HOST_S, pendingV()))
    const st2 = await quiet(() => cdActs.startEmbedDomainVerificationAction(HOST_S, "dns_txt"))
    const rec2 = st2?.domain?.instructions as Row
    if (rec2?.recordName) G.__YRA.txt[rec2.recordName] = [[String(rec2.recordValue)]]
    domainRow(m, HOST_S)!.verification = { site_routing: false, challenges: [], grants: [], ownership: provedOwnership() }
    const late = await quiet(() => cdActs.checkEmbedDomainOwnershipAction(st2?.domain?.id))
    check("A7 NEGATIVE a holder that proved the host after the claim started keeps it: the takeover is refused and the row is unchanged",
      late?.ok === false && /already connected to another workspace/.test(String(late?.error)) && domainRow(m, HOST_S)?.brokerage_id === T1, late)
    G.__YRA.txt = {}
    // (f) forged and cross-tenant handles.
    m = world7(heldRow(T1, HOST_S, pendingV()))
    const st3 = await quiet(() => cdActs.startEmbedDomainVerificationAction(HOST_S, "dns_txt"))
    G.__YRA.seat = seatOf(U_ADMIN, T1)
    const crossTenant = await quiet(() => cdActs.checkEmbedDomainOwnershipAction(st3?.domain?.id))
    G.__YRA.seat = seatOf(U_ADMIN2, T2)
    const tampered = await quiet(() => cdActs.checkEmbedDomainOwnershipAction(String(st3?.domain?.id).replace(/.$/, (c: string) => (c === "A" ? "B" : "A"))))
    check("A7 NEGATIVE a claim handle is bound to the workspace that started it, and a tampered handle proves nothing",
      crossTenant?.ok === false && tampered?.ok === false && domainRow(m, HOST_S)?.brokerage_id === T1, { crossTenant, tampered })
    check("A7 [control] the claim reader accepts its own handle for its own workspace and refuses it for another (this check can fail)",
      !!claimLib.readEmbedDomainClaim?.(st3?.domain?.id, T2, new Date()) && !claimLib.readEmbedDomainClaim?.(st3?.domain?.id, T1, new Date()))
    G.__YRA.seat = null
  }

  // ════ A8 — the legal-acceptance seat read fails closed ══════════════════════════════════════════════════════════════════
  section("A8 — a refused seat read refuses the acceptance; a null tenant only when the read succeeded")
  {
    const U_T = "aaaaaaaa-0000-4000-8000-0000000000c1", U_S = "aaaaaaaa-0000-4000-8000-0000000000c2"
    const mk = () => { const m = memSupabase({ users: [{ id: U_T, email: "t@harbor.example", brokerage_id: T1, user_type: "agent" }, { id: U_S, email: "s@vip.example", brokerage_id: null, user_type: "support" }], platform_tos_acceptances: [], superadmin_audit_log: [], audit_log: [], brokerages: [] }, { uuidIds: true }); reset(m); return m }
    const REFUSAL = /could not be read just now/
    let m = mk(); G.__YRA.user = { id: U_T, email: "t@harbor.example" }; G.__YRA.refuseUsers = true
    const refused = await quiet(() => tosActs.acceptCurrentTosAsCurrentUserAction())
    check("A8 NEGATIVE a refused seat read refuses the acceptance (fail closed) and writes no legal evidence",
      refused?.ok === false && REFUSAL.test(String(refused?.error)) && (m.tables.platform_tos_acceptances ?? []).length === 0, refused)
    G.__YRA.refuseUsers = false
    m = mk(); G.__YRA.user = { id: "aaaaaaaa-0000-4000-8000-0000000000ff", email: "ghost@x.example" }
    const ghost = await quiet(() => tosActs.acceptCurrentTosAsCurrentUserAction())
    check("A8 NEGATIVE a session user with no seat row at all is refused, not treated as 'no tenant'", ghost?.ok === false && REFUSAL.test(String(ghost?.error)), ghost)
    m = mk(); G.__YRA.user = { id: U_S, email: "s@vip.example" }
    const staff = await quiet(() => tosActs.acceptCurrentTosAsCurrentUserAction())
    check("A8 POSITIVE platform staff (the read succeeded, brokerage_id null) are NOT stopped by the seat gate", !REFUSAL.test(String(staff?.error ?? "")), staff)
    m = mk(); G.__YRA.user = { id: U_T, email: "t@harbor.example" }
    const tenant = await quiet(() => tosActs.acceptCurrentTosAsCurrentUserAction())
    check("A8 POSITIVE a tenant user whose seat reads is NOT stopped by the seat gate", !REFUSAL.test(String(tenant?.error ?? "")), tenant)
    const tosCode = blankStrings(stripComments(src("app/actions/public/tos-acceptance.ts")))
    const dropsError = (t: string) => /const\s*\{\s*data:\s*tosUser\s*\}\s*=/.test(t)
    check("A8 the source reads the seat error", !dropsError(tosCode) && /tosUserErr/.test(tosCode))
    check("A8 [control] a read that drops its error is recognised (this check can fail)", dropsError(`const { data: tosUser } = await supabase.from("users").select("x")`))
    G.__YRA.user = null
  }

  // ════ A9 — the public SSO probe is rate limited ═════════════════════════════════════════════════════════════════════════
  section("A9 — checkSsoDomainAction is bounded per caller")
  {
    const m = world(); reset(m)
    G.__YRA.headers = { "x-forwarded-for": "198.51.100.10" }
    const answers: any[] = []
    for (let i = 0; i < 25; i++) answers.push(await quiet(() => ssoActs.checkSsoDomainAction(`a${i}@unknown-${i}.example`)))
    const first = answers.slice(0, 20), rest = answers.slice(20)
    check("A9 POSITIVE the first 20 probes in a window are answered (a quiet 'no' for a domain with no SSO), not throttled", first.every((a) => a?.ssoAvailable === false && !a?.throttled), first.filter((a) => a?.throttled).length)
    check("A9 NEGATIVE past the cap the caller is throttled (no answer is computed) — the enumeration loop stops", rest.every((a) => a?.ssoAvailable === false && a?.throttled === true), rest)
    G.__YRA.headers = { "x-forwarded-for": "198.51.100.11" }
    const other = await quiet(() => ssoActs.checkSsoDomainAction("x@unknown.example"))
    check("A9 POSITIVE a different caller is not affected by the first caller's bucket", other?.ssoAvailable === false && !other?.throttled, other)
    const ssoSrc = blankStrings(stripComments(src("app/actions/tenant-sso.ts")))
    const limited = (t: string) => { const i = t.indexOf("export async function checkSsoDomainAction"); return i >= 0 && /checkPublicRateLimit/.test(t.slice(i, i + 900)) }
    check("A9 the source applies the public-door limiter inside checkSsoDomainAction", limited(ssoSrc))
    check("A9 [control] an unthrottled probe is recognised (this check can fail)", !limited(`export async function checkSsoDomainAction(email){ return { ssoAvailable: await ssoLoginAvailable() } }`))
    G.__YRA.headers = {}
  }

  // ════ A3 — SSO admission at the request boundary ════════════════════════════════════════════════════════════════════════
  section("A3 — an SSO session is judged on every protected request, not only at /auth/callback")
  {
    process.env.NEXT_PUBLIC_SUPABASE_URL = SSO_BASE
    const NOW = RUN
    const proofDoc = (fqdn: string, provider: string, idp: string, lastVerifiedMs: number): Row => ({
      v: 1, subdomains: [], quarantine: null,
      primary: { fqdn, token: "tok-ra-0001", issued_at: new Date(NOW - 86_400_000).toISOString(), expires_at: new Date(NOW + 86_400_000).toISOString(), status: "verified",
        verified_at: new Date(lastVerifiedMs).toISOString(), last_checked_at: new Date(lastVerifiedMs).toISOString(), last_verified_at: new Date(lastVerifiedMs).toISOString(),
        authoritative_ns: ["ns1.harbor-ra.example"], registered: { provider_id: provider, idp_entity_id: idp, sp_entity_id: SP_ENTITY, at: new Date(lastVerifiedMs).toISOString() } },
      checks: [{ at: new Date(lastVerifiedMs).toISOString(), outcome: "verified", matched: true, fqdn, token_sha256: sha("tok-ra-0001") }],
    })
    const conn = (id: string, brokerage: string, domain: string, provider: string, proof: Row | null, status = "active"): Row =>
      ({ id, brokerage_id: brokerage, email_domain: domain, provider_type: "saml", supabase_sso_provider_id: provider, metadata_url: "https://idp.example/meta", status, error_detail: null,
        created_by: null, created_at: at(-9), updated_at: at(-1), activated_at: at(-9), domain_proof: proof })
    const m = memSupabase({
      brokerages: [{ id: T1, is_demo: false }],
      tenant_sso_connections: [
        conn("c-ok", T1, "harbor-ra.example", "prov-ok", proofDoc("harbor-ra.example", "prov-ok", IDP_ENTITY, NOW - 3_600_000)),
        conn("c-legacy", T1, "legacy-ra.example", "prov-legacy", null),
      ],
    }, { uuidIds: true })
    const ssoUser = (email: string, provider: string, issuer: string) => ({ id: "u-" + provider, email, app_metadata: { provider: `sso:${provider}` }, identities: [{ provider: `sso:${provider}`, identity_data: { iss: issuer, email } }] })
    const admit = async (user: any, resolver: any = null) => { try { return await quiet(() => ssoLib.admitSsoSession(m, user, resolver, NOW)) } catch (e) { return { sso: true, admitted: false, reason: "threw" } } }
    const admit2 = async (db: any, user: any) => { try { return await quiet(() => ssoLib.admitSsoSession(db, user, null, NOW)) } catch { return { sso: true, admitted: false, reason: "threw" } } }
    const ok = await admit(ssoUser("a@harbor-ra.example", "prov-ok", IDP_ENTITY))
    check("A3 POSITIVE a proven, pinned, active SSO identity is admitted by the request-boundary rule (no DNS resolver needed)", ok?.sso === true && ok?.admitted === true, ok)
    const legacy = await admit(ssoUser("a@legacy-ra.example", "prov-legacy", IDP_ENTITY))
    check("A3 NEGATIVE a session from a LEGACY unproven provider (still registered) is refused by the same rule", legacy?.admitted === false, legacy)
    const unknown = await admit(ssoUser("a@harbor-ra.example", "prov-removed-from-table", IDP_ENTITY))
    check("A3 NEGATIVE a session from a provider no connection owns is refused", unknown?.admitted === false, unknown)
    const wrongDomain = await admit(ssoUser("a@other.example", "prov-ok", IDP_ENTITY))
    check("A3 NEGATIVE an IdP asserting an e-mail outside the proven domain is refused", wrongDomain?.admitted === false, wrongDomain)
    const wrongIssuer = await admit(ssoUser("a@harbor-ra.example", "prov-ok", "https://evil.example/idp"))
    check("A3 NEGATIVE a different issuer than the one pinned is refused", wrongIssuer?.admitted === false, wrongIssuer)
    const stale = memSupabase({ brokerages: [{ id: T1, is_demo: false }], tenant_sso_connections: [conn("c-old", T1, "harbor-ra.example", "prov-ok", proofDoc("harbor-ra.example", "prov-ok", IDP_ENTITY, NOW - 3 * 86_400_000))] }, { uuidIds: true })
    const staleNoDns = await admit2(stale, ssoUser("a@harbor-ra.example", "prov-ok", IDP_ENTITY))
    check("A3 the no-resolver rule judges a stale-but-valid proof as stored and asks no DNS (the callback's resolver path is unchanged: its tests are wave159-y7b)", staleNoDns?.admitted === true, staleNoDns)
    check("A3 a non-SSO identity passes straight through", (await admit({ id: "u-pw", email: "p@x.example", app_metadata: { provider: "email" }, identities: [{ provider: "email" }] }))?.sso === false)

    // The proxy: source order (stripped) plus a driven run through the real proxy.ts.
    const proxySrc = blankStrings(stripComments(src("proxy.ts")))
    const gated = (t: string) => { const g = t.indexOf("auth.getUser()"), s = t.indexOf("ssoIdentityOf(user)"), p = t.indexOf("isPaywalledPath(pathname)"); return g >= 0 && s > g && p > s && /admitSsoSession\(/.test(t) && /signOut\(/.test(t) }
    check("A3 proxy.ts asks the SSO rule for every SSO identity after getUser() and before the request proceeds", gated(proxySrc))
    check("A3 [control] a proxy with no SSO gate is recognised (this check can fail)", !gated(`const { data: { user } } = await supabase.auth.getUser()\nif (isPaywalledPath(pathname)) {}`))
    const proxy = (await load("proxy.ts")).default as ((r: any) => Promise<Response>) | undefined
    if (typeof proxy === "function") {
      const { NextRequest } = await import("next/server")
      const drivenWith = async (user: any) => {
        reset(m); G.__YRA.ssrUser = user; G.__YRA.signedOut = 0
        const req = new NextRequest(`${APP_URL}/dashboard`, { headers: { host: "app.example.test", cookie: "sb-x-auth-token=abc" } })
        const res = await quiet(() => proxy(req as any)) as Response
        return { status: res?.status, location: res?.headers?.get("location") ?? "", signedOut: G.__YRA.signedOut }
      }
      const good = await drivenWith(ssoUser("a@harbor-ra.example", "prov-ok", IDP_ENTITY))
      const bad = await drivenWith(ssoUser("a@legacy-ra.example", "prov-legacy", IDP_ENTITY))
      const pw = await drivenWith({ id: "u-pw", email: "p@x.example", app_metadata: { provider: "email" }, identities: [{ provider: "email" }] })
      check("A3 POSITIVE through the real proxy: an admitted SSO identity and a password user both reach the dashboard", good.status === 200 && good.signedOut === 0 && pw.status === 200, { good, pw })
      check("A3 NEGATIVE through the real proxy: a legacy-provider SSO session never reaches the dashboard — signed out globally and sent to /login?sso=refused",
        bad.status >= 300 && bad.status < 400 && bad.location.includes("/login?sso=refused") && bad.signedOut === 1, bad)
    } else check("A3 the proxy loads under the guard's seams", false, "proxy.ts did not load")
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? `WAVE159_YRA_PASS ${passed}/0` : `WAVE159_YRA_FAIL (${fails.join(" | ")})`)
  console.log(`BLIND SPOTS:
  · A5: the in-code claim verifies after the insert (earliest row for the ticket wins, ties to the smaller id). Without the m1402 unique index
    two requests whose inserts commit in an order their reads disagree on could both mint; the index (owner packet, not applied) closes that fully.
  · A4: the rev guards writers that carry it (the embed actions and the two storefront writers); a writer elsewhere that rewrites verification
    without it is not detected. Rows without a rev start at none and gain one on the first write.
  · A7: a pending claim is a derived code, not a row — it is not listed after a page reload (start again). A lapsed (not revoked) proof of the holder is
    treated as not live, so a workspace that proves control of the host can take it.
  · A3: the proxy gates protected PAGES (classifyProxyPath). A session cookie sent straight to an /api route that does its own getUser() is not judged
    by it. Removing the legacy providers in the Supabase dashboard is the owner action that makes the gate moot.`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.log(`\n0 passed, 1 failed\nWAVE159_YRA_FAIL (threw: ${(e as Error)?.stack ?? e})`); process.exit(1) })
