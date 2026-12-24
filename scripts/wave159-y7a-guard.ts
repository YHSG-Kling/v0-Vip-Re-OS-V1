#!/usr/bin/env tsx
/**
 * scripts/wave159-y7a-guard.ts — WAVE 159 · ROUND Y · LANE Y7A: websites a tenant runs elsewhere, the live widget on them, and the
 * numbers and domains a tenant grants to its agents and teams (gates G159-N16, G159-N19 embed half, G159-N26).
 *
 * DRIVES THE REAL exported doors over scripts/in-memory-supabase.ts, loaded from W159Y7A_ROOT (default: this tree), so the same
 * file run against the unfixed tree shows which cases were admitted there:
 *   · POST /api/embed/session (app/api/embed/session/route.ts) with tickets sealed by the real signer;
 *   · POST /api/did/custom-llm (the live brain) — what the model was SHOWN is recorded by a counted model stub;
 *   · the tenant actions in app/actions/custom-domains.ts (verify a website, check it, grant it, revoke) and
 *     app/actions/isa-phone-numbers.ts createIsaPhoneNumber;
 *   · the pure proof in lib/platform/custom-domains.ts through its resolver / fetch seams.
 * SIMULATED AND COUNTED: D-ID (agent + client key), the Simli fail-over, the usage cap and media meter, the model, the carrier's
 * number lookup (a per-tenant account map), the webhook binding, the carrier registration kickoff, `node:dns` (a TXT table — no
 * DNS query leaves this process) and global fetch (a file table for the well-known proof; anything else throws, and a call to the
 * routing provider is counted). No live database, no provider call, no message sent.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-y7a-guard.ts
 * Red at base:  W159Y7A_ROOT=<unfixed tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-y7a-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"
import { mentionsFigure, figureFinderControl } from "./figure-absence"

const ROOT = process.env.W159Y7A_ROOT || process.cwd()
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
G.__Y7A = {
  mem: null as MemClient | null, user: null as Row | null, seat: null as Row | null, headers: {} as Record<string, string>,
  did: 0, simli: 0, cap: 0, media: 0, model: 0, prompts: [] as string[], carrier: 0, routing: 0, bind: 0,
  creds: {} as Record<string, Row>, accounts: {} as Record<string, Record<string, string>>,
  txt: {} as Record<string, string[][]>, txtAsked: [] as string[], files: {} as Record<string, { status: number; body?: string }>, fetched: [] as Array<{ url: string; redirect: unknown }>,
}
const S = "globalThis.__Y7A"
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/server.ts": `export async function createClient(){ const s = ${S}.mem; return new Proxy(s, { get(t, p) { if (p === 'auth') return { getUser: async () => ({ data: { user: ${S}.user }, error: null }) }; return t[p] } }) }; export { createClient as createServerClient }`,
  "lib/did/agents.ts": `export async function ensureDIDAgent(){ ${S}.did++; return { ok: true, didAgentId: 'did-agent-SIMULATED', presenterType: 'expressive' } }; export async function issueClientKey(){ ${S}.did++; return { ok: true, clientKey: 'client-key-SIMULATED' } }`,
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
  "lib/billing/billing-access.ts": "export async function mayUseAndAfford(){ return { allowed: true } }",
  "lib/kernel/action-ledger.ts": "export async function withActionLedger(_c, run){ return run() }; export async function ledgerSessionAction(_c, run){ return run() }",
  "lib/kernel/write-sentinel.ts": "export async function sentinelWrite(_s, q){ return await q }",
  "lib/kernel/immediate-operations.ts": "export async function reportOperationOutcome(){ return { ok: true } }",
  "lib/auth/agent-work-oversight.ts": `export async function resolveAgentWorkListScope(_s, c){ if (${S}.scope) return { ok: true, scope: ${S}.scope }; return { ok: true, scope: { kind: 'tenant', canWrite: c.userType !== 'compliance_officer', brokerageId: c.brokerageId } } }
    export function agentWorkInListScope(scope, row){ if (scope.kind === 'team') return row.brokerageId === scope.brokerageId && !!row.teamId && scope.teamIds.includes(row.teamId); return scope.kind === 'tenant' && (!row.brokerageId || row.brokerageId === scope.brokerageId) }`,
  "lib/voice/twilio-tenancy.ts": `export async function resolveTenantTwilioCreds(_s, b){ return ${S}.creds[b] ?? null }; export async function ensureTenantSubaccount(){ return null }`,
  "lib/providers/twilio/client.ts": `export async function findIncomingPhoneNumber(creds, e164){ ${S}.carrier++; const acct = ${S}.accounts[creds?.account] ?? {}; return { ok: true, data: acct[e164] ? { sid: acct[e164] } : null } }`,
  "lib/voice/inbound-number-binding.ts": `export async function bindNumberToTwilioLane(){ ${S}.bind++; return { ok: true } }`,
  "lib/voice/a2p-registration.ts": "export async function kickCarrierRegistration(){ return { statusLine: 'SIMULATED' } }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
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
  G.__Y7A.fetched.push({ url: u, redirect: init?.redirect })
  if (u.includes("api.vercel.com")) { G.__Y7A.routing++; throw new Error("SIMULATED: the routing provider is never called by an embed-only website") }
  const f = G.__Y7A.files[u]
  if (f) return new Response(f.body ?? "", { status: f.status, headers: f.status >= 300 && f.status < 400 ? { location: "https://elsewhere.example/x" } : { "content-type": "text/plain" } })
  throw new Error(`SIMULATED: no network in the Y7A guard (${u})`)
}
process.env.NEXT_PUBLIC_APP_URL = APP_URL
process.env.DID_CUSTOM_LLM_KEY = "SIMULATED-custom-llm-key"
process.env.AI_GATEWAY_API_KEY = "SIMULATED-gateway-key"
process.env.SECRETS_ENCRYPTION_KEY = "SIMULATED-guard-signing-passphrase"
delete process.env.SECRETS_ENCRYPTION_KEY_PREVIOUS
for (const k of ["VERCEL_TOKEN", "VERCEL_PROJECT_ID", "VERCEL_TEAM_ID", "ELEVENLABS_API_KEY", "SIMLI_API_KEY", "DID_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "RESEND_API_KEY"]) delete process.env[k]
process.on("unhandledRejection", () => { /* fire-and-forget echoes; fatal to nothing */ })

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  (load ${p} failed: ${(e as Error).message.slice(0, 200)})`); return {} } }
const quiet = async <T,>(fn: () => Promise<T> | T): Promise<Awaited<T>> => {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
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
// THE FACE'S GRANT (PR #52 review, 2026-12-12). The website door now asks the twin's FACE as well as its voice: a stock voice
// needs no clone consent, but the face is a person's likeness on a public website, and DG-02 shows it only under its owner's
// live grant naming that site (lib/did/speech-route.ts resolveLikenessOwnership). This is the face-only row the one writer
// stores (lib/did/voice-consent.ts — no voice, the face in likeness_ids, the owner's own in-app grant).
const FACE_GRANT_V = /version: "(twin-grant-[^"]+)"/.exec(stripComments(src("lib/did/contract.ts")))?.[1] ?? "twin-grant-absent-at-this-root"
const FACE_CHANNELS = ["in_app", "client_portal", "email", "text_message", "phone_inbound", "phone_outbound", "website_embed", "social_post", "print_qr_page"]
const faceGrant = (o: { id: string; tenant: string; agent: string; user: string; face: string; domains: string[]; revokedAt?: string | null }): Row => ({
  id: o.id, brokerage_id: o.tenant, agent_id: o.agent, elevenlabs_voice_id: null, consent_version: "voice-consent-face-only",
  wording_status: "pending_owner_counsel_approval", consented_by_user_id: o.user, consented_at: new Date(Date.now() - 86_400_000).toISOString(),
  source: "confirmation", revoked_at: o.revokedAt ?? null, revoked_by_user_id: o.revokedAt ? o.user : null, voice_owner_user_id: o.user,
  allowed_uses: ["live_avatar_agent"], expires_at: null,
  twin_grant: { grantVersion: FACE_GRANT_V, channels: FACE_CHANNELS, domains: o.domains, recipientClasses: ["public"], scriptClasses: ["model_generated"],
    identity: { method: "authenticated_session", userId: o.user }, recordingMethod: "grantor_in_app_click", recordedByUserId: o.user,
    device: { ip: "203.0.113.9", userAgent: "SIMULATED-UA/1.0 (wave159-y7a guard)", noticeVersion: FACE_GRANT_V }, evidenceNote: null },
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
    agent_did_consents: [AGENT, AGENT_B].map((a, i) => ({ id: `dc-y7a-${i}`, agent_id: a, did_consent_id: "SIMULATED", consent_text: "SIMULATED", status: "verified", verified_at: "2026-05-01T00:00:00.000Z", language: "en", source_url: null, revoked_at: null })),
    tenant_custom_domains: [
      ...(ownership ? [{ id: "dom-a", brokerage_id: T1, domain: HOST_A, status: "pending_dns", created_at: at(-3), added_by: U_ADMIN, last_checked_at: null, verified_at: null, error_detail: null,
        verification: { site_routing: false, challenges: [], ownership, grants: opts.grants ?? [grant("g-agent", "agent", AGENT, ["website", "voice"]), grant("g-team", "team", TEAM, ["voice"])] } }] : []),
      ...(opts.extraDomains ?? []),
    ],
    embed_sessions: [], live_agent_sessions: [], audit_log: [], tenant_phone_numbers: [], phone_number_events: [],
    // Each twin's owner granted its face on the websites this world serves it on (the tenant's sites and its platform-host site).
    agent_voice_consents: [
      faceGrant({ id: "fg-a", tenant: T1, agent: AGENT, user: AGENT_USER, face: `presenter-${TWIN}`, domains: [HOST_A, new URL(APEX_A).hostname, new URL(LEGACY).hostname, new URL(APP_URL).hostname] }),
      faceGrant({ id: "fg-b", tenant: T2, agent: AGENT_B, user: AGENT_B_USER, face: `presenter-${TWIN_B}`, domains: [HOST_A] }),
    ],
    ...(opts.extra ?? {}),
  }, { uuidIds: true, stampCreatedAt: true })
}
const reset = (m: MemClient) => { Object.assign(G.__Y7A, { mem: m, did: 0, simli: 0, cap: 0, media: 0, model: 0, prompts: [], carrier: 0, routing: 0, bind: 0, txtAsked: [], fetched: [] }) }

async function main() {
  const wt = await load("lib/widget/resolve-widget-tenant.ts")
  const cd = await load("lib/platform/custom-domains.ts")
  const route = await load("app/api/embed/session/route.ts")
  const POST = route.POST as ((r: any) => Promise<Response>) | undefined
  const hdr = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null })
  /** The page's own judgment (embedParentFromHeaders on the iframe navigation) sealed by the real signer. */
  const ticket = (publicId: string, brokerageId: string, referer: string, o: { ttl?: number } = {}): string | null => {
    if (typeof wt.signEmbedOriginTicket !== "function") return null
    const parent = wt.embedParentFromHeaders(hdr({ referer, host: "app.example.test" }))
    return wt.signEmbedOriginTicket({ publicId, brokerageId, parentOrigin: parent.parentOrigin, ownSite: parent.ownSite, expiresAtMs: RUN + (o.ttl ?? 10 * 60_000) })
  }
  const URL_S = `${APP_URL}/api/embed/session`
  const mint = (publicId: string, t: string | null, headers: Record<string, string | null> = {}) =>
    drive(() => POST!(post(URL_S, { publicId, visitorId: `v-${Math.random().toString(36).slice(2)}`, originTicket: t }, headers)))
  check("[load] the embed session route exports POST and the ticket signer loads", typeof POST === "function" && typeof wt.signEmbedOriginTicket === "function")

  // ════ N16 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("G159-N16 — a website the tenant runs elsewhere gets the live agent only when proved, granted, and called by our own frame")
  if (POST) {
    reset(world())
    const p1 = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/listings/1`))
    const row1 = (G.__Y7A.mem.tables.embed_sessions ?? [])[0]
    check("N16 POSITIVE an agent's embed on a website the tenant PROVED (DNS TXT) and GRANTED to that agent for live voice mints a live session",
      p1.r?.status === 200 && G.__Y7A.did === 2 && typeof p1.body?.clientKey === "string", { status: p1.r?.status, body: p1.body, did: G.__Y7A.did, threw: p1.threw })
    check("N16 POSITIVE the session row records the judged origin, the spent ticket id and the proof that admitted it",
      row1?.origin === SITE_A && typeof row1?.metadata?.ticket_jti === "string" && String(row1?.metadata?.origin_proof ?? "").includes(HOST_A), row1)
    // R28 REGRESSION CONTROL: the same proved, granted embed with the twin owner's on-camera consent NOT on record is refused before
    // any paid call (owner ruling 28 — the pre-gate avatar exception no longer animates a face).
    reset(world({ extra: { agent_did_consents: [] } }))
    const p1r = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/listings/1`))
    check("R28 REGRESSION CONTROL the same embed with no on-camera consent on record is refused (409), naming the next step, ZERO D-ID calls",
      p1r.r?.status === 409 && G.__Y7A.did === 0 && /no on-camera consent on record/.test(String(p1r.body?.error)), { status: p1r.r?.status, body: p1r.body, did: G.__Y7A.did })

    reset(world())
    const p1b = await mint("pub-brk", ticket("pub-brk", T1, `${SITE_A}/`))
    check("N16 POSITIVE a brokerage-wide embed on the tenant's proved website needs no grant (tenant configuration)", p1b.r?.status === 200 && G.__Y7A.did === 2, { status: p1b.r?.status, body: p1b.body })
    reset(world())
    const p1c = await mint("pub-team", ticket("pub-team", T1, `${SITE_A}/`))
    check("N16 POSITIVE a team's embed runs live where the website is granted to that team", p1c.r?.status === 200 && G.__Y7A.did === 2, { status: p1c.r?.status, body: p1c.body })
    reset(world())
    const own = await mint("pub-none", ticket("pub-none", T1, `${APP_URL}/site/harbor`))
    check("N16 POSITIVE the sandbox / the tenant's own site on a platform host runs live without a domain proof", own.r?.status === 200 && G.__Y7A.did === 2, { status: own.r?.status, body: own.body })

    // THE FACE (PR #52 review, 2026-12-12): the twin above speaks in a STOCK voice, so no clone consent is asked — its face is.
    const faceWorld = (rows: Row[]) => world({ extra: { agent_voice_consents: rows } })
    reset(faceWorld([faceGrant({ id: "fg-a", tenant: T1, agent: AGENT, user: AGENT_USER, face: `presenter-${TWIN}`, domains: [HOST_A], revokedAt: at(-0.05) })]))
    const fw = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/listings/1`))
    check("N16 NEGATIVE (RED AT BASE) a STOCK-voiced twin whose owner WITHDREW the grant for their face does not go live on the website: 409 likeness_not_allowed, zero D-ID calls, no session row",
      fw.r?.status === 409 && fw.body?.code === "likeness_not_allowed" && G.__Y7A.did === 0 && (G.__Y7A.mem.tables.embed_sessions ?? []).length === 0 && typeof fw.body?.fallback === "object",
      { status: fw.r?.status, body: fw.body, did: G.__Y7A.did })
    reset(faceWorld([]))
    const fn = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/listings/1`))
    check("N16 NEGATIVE (RED AT BASE) a STOCK-voiced twin whose face has NO grant naming the website does not go live there (DG-02): 409 likeness_not_allowed, zero D-ID calls",
      fn.r?.status === 409 && fn.body?.code === "likeness_not_allowed" && G.__Y7A.did === 0, { status: fn.r?.status, body: fn.body, did: G.__Y7A.did })
    reset(faceWorld([faceGrant({ id: "fg-a", tenant: T1, agent: AGENT, user: AGENT_USER, face: `presenter-${TWIN}`, domains: ["another-site.example"] })]))
    const fo = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/listings/1`))
    check("N16 NEGATIVE (RED AT BASE) a face grant naming ANOTHER website does not reach this one: 409 likeness_not_allowed, zero D-ID calls (POSITIVE CONTROL: the first N16 POSITIVE above is the same twin with a live grant naming this site)",
      fo.r?.status === 409 && fo.body?.code === "likeness_not_allowed" && G.__Y7A.did === 0, { status: fo.r?.status, body: fo.body, did: G.__Y7A.did })

    reset(world())
    const n1 = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/`), { origin: null })
    check("N16 NEGATIVE a POST with NO Origin header (a script, not our frame) is refused before any paid call, even with a valid ticket",
      n1.r?.status === 403 && G.__Y7A.did === 0 && !n1.body?.clientKey, { status: n1.r?.status, did: G.__Y7A.did })
    reset(world())
    const n1b = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/`), { origin: "https://evil.example" })
    check("N16 NEGATIVE (supplementary, also refused at base) a POST whose Origin is someone else's page is refused",n1b.r?.status === 403 && G.__Y7A.did === 0, { status: n1b.r?.status })

    reset(world())
    const once = ticket("pub-agent", T1, `${SITE_A}/`)
    const first = await mint("pub-agent", once)
    const replay = await mint("pub-agent", once)
    check("N16 NEGATIVE the same embed credential replayed mints nothing the second time (single use)",
      first.r?.status === 200 && replay.r?.status === 403 && G.__Y7A.did === 2 && (G.__Y7A.mem.tables.embed_sessions ?? []).length === 1, { first: first.r?.status, replay: replay.r?.status, body: replay.body, did: G.__Y7A.did })

    reset(world())
    const wrongTenant = await mint("pub-agent", ticket("pub-agent", T2, `${SITE_A}/`))
    check("N16 NEGATIVE a credential sealed for another tenant does not open this tenant's widget", wrongTenant.r?.status === 403 && G.__Y7A.did === 0, { status: wrongTenant.r?.status, body: wrongTenant.body })

    reset(world({ ownership: provedOwnership({ state: "pending", proved_at: null, proved_by_user_id: null, evidence: null, lapses_at: null }) }))
    const unverified = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/`))
    check("N16 NEGATIVE an UNVERIFIED website on the allowlist gets no live session (text fallback handed back)",
      unverified.r?.status === 403 && G.__Y7A.did === 0 && unverified.body?.fallback?.brokerageSlug === "harbor", { status: unverified.r?.status, body: unverified.body })

    reset(world({ ownership: provedOwnership({ lapses_at: at(-1) }) }))
    const lapsed = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/`))
    check("N16 NEGATIVE a proof past its lapse date (a domain can change hands) fails closed", lapsed.r?.status === 403 && G.__Y7A.did === 0, { status: lapsed.r?.status })

    reset(world({ grants: [grant("g-old", "agent", AGENT, ["website", "voice"], { expires_at: at(-1) })] }))
    const stale = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/`))
    check("N16 NEGATIVE a STALE grant (expired) does not run the agent's live voice", stale.r?.status === 403 && G.__Y7A.did === 0, { status: stale.r?.status, body: stale.body })
    reset(world({ grants: [grant("g-web", "agent", AGENT, ["website"])] }))
    const noVoice = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/`))
    check("N16 NEGATIVE a grant without the live-voice scope does not run the live agent", noVoice.r?.status === 403 && G.__Y7A.did === 0, { status: noVoice.r?.status })

    reset(world())
    const apex = await mint("pub-apex", ticket("pub-apex", T1, `${APEX_A}/`))
    check("N16 NEGATIVE exact host only: proof of www.agent-a.example does not cover agent-a.example (no parent / suffix match)", apex.r?.status === 403 && G.__Y7A.did === 0, { status: apex.r?.status })

    reset(world())
    const none = await mint("pub-none", ticket("pub-none", T1, `${SITE_A}/`))
    check("N16 NEGATIVE (supplementary, also refused at base) a widget with NO allowlist runs no live session on a third-party page", none.r?.status === 403 && G.__Y7A.did === 0, { status: none.r?.status })
  }

  // The proof itself, through its seams.
  if (typeof cd.proveDomainOwnership === "function") {
    const pending = (method: string) => ({ ...provedOwnership({ method, state: "pending", proved_at: null, proved_by_user_id: null, evidence: null, lapses_at: null }) })
    const expected = `embed-verification=${"T".repeat(32)}`
    const asked: string[] = []
    const resolver = (table: Record<string, string[][]>) => ({ resolveTxt: async (h: string) => { asked.push(h); const v = table[h]; if (!v) { const e: any = new Error("none"); e.code = "ENOTFOUND"; throw e } return v } })
    const ok = await cd.proveDomainOwnership(HOST_A, pending("dns_txt"), { resolver: resolver({ [`_embed-verification.${HOST_A}`]: [[expected.slice(0, 20), expected.slice(20)]] }) })
    check("N16 POSITIVE the TXT record on the exact host (chunked as DNS returns it) proves the website, with a sha-256 of the evidence",
      ok.proved === true && /^[0-9a-f]{64}$/.test(ok.evidence?.observed_sha256 ?? ""), ok)
    asked.length = 0
    const parent = await cd.proveDomainOwnership(HOST_A, pending("dns_txt"), { resolver: resolver({ "_embed-verification.agent-a.example": [[expected]] }) })
    check("N16 NEGATIVE (spoofed DNS) a record on the PARENT name proves nothing, and only the exact name was asked",
      parent.proved === false && asked.length === 1 && asked[0] === `_embed-verification.${HOST_A}`, { parent, asked })
    const wrong = await cd.proveDomainOwnership(HOST_A, pending("dns_txt"), { resolver: resolver({ [`_embed-verification.${HOST_A}`]: [["embed-verification=someone-elses-code-0000000000"]] }) })
    check("N16 NEGATIVE a TXT record carrying another code proves nothing", wrong.proved === false && wrong.checked === true, wrong)
    const broken = await cd.proveDomainOwnership(HOST_A, pending("dns_txt"), { resolver: { resolveTxt: async () => { const e: any = new Error("x"); e.code = "ESERVFAIL"; throw e } } })
    check("N16 NEGATIVE a resolver that cannot answer is not a proof (checked:false, fail closed)", broken.proved === false && broken.checked === false, broken)
    const calls: Array<Row> = []
    const fileOk = await cd.proveDomainOwnership(HOST_A, pending("well_known"), { fetcher: async (u: string, i: any) => { calls.push({ u, redirect: i?.redirect }); return new Response(`${expected}\n`, { status: 200 }) } })
    check("N16 POSITIVE the well-known file on the exact host over HTTPS proves it (asked with redirects refused)",
      fileOk.proved === true && calls[0]?.u === `https://${HOST_A}/.well-known/embed-verification.txt` && calls[0]?.redirect === "manual", { fileOk, calls })
    const redirected = await cd.proveDomainOwnership(HOST_A, pending("well_known"), { fetcher: async () => new Response("", { status: 301, headers: { location: "https://attacker.example/x" } }) })
    check("N16 NEGATIVE a well-known file that REDIRECTS (someone else answering for the host) proves nothing", redirected.proved === false, redirected)
    // The DEFAULT well-known fetch (no `fetcher` injected) is the platform's pinned public-network fetch: the tenant-typed host is
    // resolved once, every answer must be public, and the connection goes to that pinned address. Only its DNS answers and its
    // connection are simulated here (no network). The host has a public suffix on purpose: the URL rule refuses `.example` before
    // any lookup, and the negative below must be refused by the ADDRESS check, not by the name.
    const PIN_HOST = "www.agent-a-fixture.com"
    const conns: Array<Row> = []
    const transport = async (q: Row) => { conns.push({ host: q.url.hostname, address: q.address, path: q.url.pathname }); return { status: 200, headers: {}, body: Buffer.from(`${expected}\n`) } }
    const pinnedOk = await cd.proveDomainOwnership(PIN_HOST, pending("well_known"), { lookupHost: async () => ["93.184.216.34"], transport })
    check("N16 POSITIVE the default well-known check goes through the pinned public-network fetch (the connection is made to the address checked)",
      pinnedOk.proved === true && conns.length === 1 && conns[0].address === "93.184.216.34" && conns[0].host === PIN_HOST, { pinnedOk, conns })
    conns.length = 0
    const inward = await cd.proveDomainOwnership(PIN_HOST, pending("well_known"), { lookupHost: async () => ["169.254.169.254"], transport })
    const mixed = await cd.proveDomainOwnership(PIN_HOST, pending("well_known"), { lookupHost: async () => ["93.184.216.34", "10.0.0.7"], transport })
    check("N16 NEGATIVE (SSRF) a typed website whose name resolves to a private or metadata address is never fetched (checked:false, no connection)",
      inward.proved === false && inward.checked === false && mixed.proved === false && conns.length === 0, { inward, mixed, conns })
  } else check("N16 the ownership proof exists (lib/platform/custom-domains.ts proveDomainOwnership)", false, "absent")

  const validate = cd.validateCustomDomain as ((d: string, r?: string[]) => { ok: boolean }) | undefined
  if (validate) {
    check("N16 POSITIVE control: an ordinary website address passes validation", validate(HOST_A).ok === true)
    const refused = ["github.io", "co.uk", "xn--pple-43d.com", "xn--80ak6aa92e.com", "xn--pypal-4ve.com"].filter((d) => validate(d).ok === false)
    check("N16 NEGATIVE a public suffix (github.io, co.uk) and look-alike spellings (Cyrillic 'а' in 'apple', an all-Cyrillic 'аррӏе', 'pаypal') are refused",
      refused.length === 5, { refused })
  }
  if (typeof cd.embedOriginHost === "function") {
    check("N16 exact host: a look-alike suffix host is a DIFFERENT host, http and ports are never admitted",
      cd.embedOriginHost(`${SITE_A}.evil.test`) !== HOST_A && cd.embedOriginHost(`http://${HOST_A}`) === null && cd.embedOriginHost(`${SITE_A}:8443`) === null && cd.embedOriginHost(`${SITE_A}/x`) === HOST_A)
  }

  // A FORGED PUBLIC KEY CANNOT READ CLIENT DATA: the live brain, fed an embed session whose capture linked a REAL client.
  const llm = await load("app/api/did/custom-llm/route.ts")
  const LLM = llm.POST as ((r: any) => Promise<Response>) | undefined
  if (LLM) {
    const C = "f0000000-0000-4000-8000-0000000000a1", E = "e0000000-0000-4000-8000-0000000000a1"
    const brain = (portal: boolean) => world({ extra: {
      contacts: [{ id: C, contact_id: C, brokerage_id: T1, agent_id: AGENT, first_name: "Victoria", last_name: "Client" }],
      transactions: [{ id: "tx-1", contact_id: C, brokerage_id: T1, status: "active", stage: "under_contract", deal_type: "buy", close_date: at(40).slice(0, 10), property_address: "9 Secret Lane" }],
      // Wave 159 round Z (lane ZB, Z16): the brain re-asks the twin's FACE grant every turn for the site the session was minted for,
      // so the session row carries what the embed door records (verified origin + twin); the world's own face grant (fg-a) names it.
      embed_sessions: [{ id: E, brokerage_id: T1, embed_widget_id: "w-agent", contact_id: C, origin: SITE_A, metadata: { origin_proof: `verified:${HOST_A}`, twin_id: TWIN } }],
      live_agent_sessions: portal ? [{ id: "live-portal", brokerage_id: T1, contact_id: C, surface: "portal", provider: "did", status: "active", last_seen_at: new Date().toISOString(), metadata: {} }] : [],
      vendor_usage_tracking: [], ai_identity_profiles: [], ai_isa_settings: [], agent_action_ledger: [],
      // The twin speaks in D-ID's own catalogue voice here (no clone, so the consent gate is not what is being judged).
      agent_avatar_assets: [{ id: TWIN, agent_id: AGENT, brokerage_id: T1, did_avatar_id: `presenter-${TWIN}`, voice_id: null, personality: null, status: "ready", approval_status: "approved", label: "Agent", greeting: null, is_default: true }],
    } })
    const turn = (content: string) => new Request(`${APP_URL}/api/did/custom-llm`, { method: "POST", headers: { "content-type": "application/json", authorization: `Basic ${Buffer.from("d-id:SIMULATED-custom-llm-key").toString("base64")}` }, body: JSON.stringify({ model: "x", messages: [{ role: "user", content }] }) }) as any
    const drain = async (res: any) => { if (res instanceof Response && res.body && res.status === 200) await res.clone().text().catch(() => ""); return res }
    const sawAny = (...needles: string[]) => G.__Y7A.prompts.some((p: string) => needles.some((n) => mentionsFigure(p, n)))
    reset(brain(true))
    const pos = await drive(async () => drain(await LLM(turn(`[[CTX:contactId=${C}]] when do we close?`))))
    check("N16 POSITIVE control: the AUTHENTICATED portal door (its server-minted live session) does show the client their own deal — the finder sees it",
      pos.r?.status === 200 && G.__Y7A.model === 1 && sawAny("9 Secret Lane") && figureFinderControl(), { status: pos.r?.status, body: pos.body, model: G.__Y7A.model, threw: pos.threw })
    reset(brain(false))
    const leak = await drive(async () => drain(await LLM(turn(`[[CTX:embedSessionId=${E}]] what is my closing date and address?`))))
    check("N16 NEGATIVE a PUBLIC embed session whose capture linked a real client (a visitor typed their email) answers as anonymous: the client's name, deal and address never reach the model",
      leak.r?.status === 200 && G.__Y7A.model === 1 && !sawAny("9 Secret Lane", "Victoria"), { status: leak.r?.status, body: leak.body, model: G.__Y7A.model, threw: leak.threw })
  } else check("[load] the custom-llm route exports POST", false)

  // ════ DG-02 on the website door — THE TWIN'S OWN GRANT (wave 159 round Y: the gap lane Y8 reported) ═══════════════════════
  // The portal door asked decideLiveAgentSpeech before it minted; this door did not, so a person's cloned voice and face went
  // live on a public website with no consent, on a site their grant never named, or after they withdrew it — the per-turn
  // check in /api/did/custom-llm then refused to SPEAK, after the paid session existed. Now the door asks first. The consent
  // row is the shape the one writer stores (lib/did/voice-consent.ts; the same rows test:wave159-y8 proves the gate on).
  if (POST) {
    section("G159-N16b DG-02 /api/embed/session — a cloned twin goes live on a website only under its owner's live grant naming that site")
    const contractSrc = stripComments(src("lib/did/contract.ts"))
    const WORDING_V = /version: "(voice-consent-[^"]+)"/.exec(contractSrc)?.[1] ?? "voice-consent-unregistered-at-this-root"
    const PVC_V = /product: "pvc", version: "([^"]+)"/.exec(contractSrc)?.[1] ?? "unregistered-at-this-root"
    const GRANT_V = /version: "(twin-grant-[^"]+)"/.exec(contractSrc)?.[1] ?? "twin-grant-absent-at-this-root"
    const CLONE = "clone-agent-a-y7a"
    const USES = ["video_narration", "presentation_clips", "marketing_reels", "standalone_tts", "ai_isa_phone", "live_avatar_agent"]
    const CHANNELS = ["in_app", "client_portal", "email", "text_message", "phone_inbound", "phone_outbound", "website_embed", "social_post", "print_qr_page"]
    const grantTerms = (domains: string[]): Row => ({
      grantVersion: GRANT_V, channels: CHANNELS, domains, recipientClasses: ["public"], scriptClasses: ["model_generated"],
      identity: { method: "authenticated_session", userId: AGENT_USER }, recordingMethod: "grantor_in_app_click", recordedByUserId: AGENT_USER,
      device: { ip: "203.0.113.9", userAgent: "SIMULATED-UA/1.0 (wave159-y7a guard)", noticeVersion: GRANT_V }, evidenceNote: null,
    })
    const consentRow = (o: { terms: Row | null; revokedAt?: string | null }): Row => ({
      id: "vc-y7a-agent-a", brokerage_id: T1, agent_id: AGENT, elevenlabs_voice_id: CLONE, consent_version: WORDING_V,
      wording_status: "pending_owner_counsel_approval", consented_by_user_id: AGENT_USER, consented_at: new Date(RUN - 86_400_000).toISOString(),
      source: "confirmation", revoked_at: o.revokedAt ?? null, revoked_by_user_id: o.revokedAt ? AGENT_USER : null,
      voice_owner_user_id: AGENT_USER, allowed_uses: USES, expires_at: null, provider: "elevenlabs", provider_product: "pvc",
      challenge_kind: "provider_generated_challenge", challenge_version: PVC_V, provider_verification_status: "verified",
      provider_verified_voice_id: CLONE, clone_account: "voice_owner_own_account",
      provider_response: { simulated: "SIMULATED provider verification stub — no provider was called" },
      twin_grant: o.terms, evidence_sha256: o.terms ? "0".repeat(64) : null, likeness_ids: [`presenter-${TWIN}`],
    })
    const cloneWorld = (consents: Row[]): MemClient => world({ extra: {
      agents: [{ id: AGENT, user_id: AGENT_USER, brokerage_id: T1, is_active: true, voice_id: null, prospect_voice_id: null }, { id: AGENT_B, user_id: AGENT_B_USER, brokerage_id: T2, is_active: true, voice_id: null, prospect_voice_id: null }],
      agent_voice_profiles: [{ id: "vp-y7a-a", agent_id: AGENT, brokerage_id: T1, elevenlabs_voice_id: CLONE, training_status: "ready", is_default: true }],
      agent_avatar_assets: [
        { id: TWIN, agent_id: AGENT, brokerage_id: T1, did_avatar_id: `presenter-${TWIN}`, voice_id: CLONE, personality: null, status: "ready", approval_status: "approved", label: "Agent", greeting: null, is_default: true },
        { id: TWIN_B, agent_id: AGENT_B, brokerage_id: T2, did_avatar_id: `presenter-${TWIN_B}`, voice_id: "21m00Tcm4TlvDq8ikWAM", personality: null, status: "ready", approval_status: "approved", label: "Agent", greeting: null, is_default: true },
      ],
      agent_voice_consents: consents, ai_identity_profiles: [], ai_isa_settings: [],
    } })
    const hostA = HOST_A
    const savedEl = process.env.ELEVENLABS_API_KEY
    process.env.ELEVENLABS_API_KEY = "SIMULATED-not-a-key" // a clone speaks through the platform key; the D-ID door is a counted stub
    const liveOnSiteA = async (consents: Row[], visitor: string) => {
      reset(cloneWorld(consents))
      const r = await drive(() => POST!(post(URL_S, { publicId: "pub-agent", visitorId: visitor, originTicket: ticket("pub-agent", T1, `${SITE_A}/listings/12`) })))
      return { ...r, did: G.__Y7A.did, simli: G.__Y7A.simli, sessions: (G.__Y7A.mem.tables.embed_sessions ?? []).length }
    }
    const refusedBeforePaid = (x: any, code: string) => x.r?.status === 409 && x.body?.code === code && x.did === 0 && x.simli === 0 && x.sessions === 0
      && x.body?.fallback?.brokerageSlug === "harbor" && typeof x.body?.error === "string" && !/_|[0-9a-f]{8}-/.test(x.body.error)
    const g1 = await liveOnSiteA([], "v-g1")
    check("G1 NEGATIVE a cloned twin with NO consent on record does not go live on a website: 409 voice_consent_missing, zero D-ID/Simli calls, the ticket not spent, the text chat handed back",
      refusedBeforePaid(g1, "voice_consent_missing"), { status: g1.r?.status, body: g1.body, did: g1.did, sessions: g1.sessions })
    const g2 = await liveOnSiteA([consentRow({ terms: grantTerms(["another-site.example"]) })], "v-g2")
    check("G2 NEGATIVE a live consent whose grant names ANOTHER website does not reach this one: 409 twin_grant_not_covering, zero paid calls",
      refusedBeforePaid(g2, "twin_grant_not_covering") && g2.body.error.includes(hostA.replace(/^www\./, "")) /* the sentence names the site as a grant names it */, { status: g2.r?.status, body: g2.body, did: g2.did })
    const g3 = await liveOnSiteA([consentRow({ terms: grantTerms([hostA]), revokedAt: new Date(RUN - 3_600_000).toISOString() })], "v-g3")
    check("G3 NEGATIVE a grant the owner WITHDREW stops the twin on the very site it named: 409 voice_consent_revoked, zero paid calls",
      refusedBeforePaid(g3, "voice_consent_revoked"), { status: g3.r?.status, body: g3.body, did: g3.did })
    const g4 = await liveOnSiteA([consentRow({ terms: null })], "v-g4")
    check("G4 NEGATIVE a consent recorded before website grants existed never reaches a named website: 409 twin_grant_missing, zero paid calls",
      refusedBeforePaid(g4, "twin_grant_missing"), { status: g4.r?.status, body: g4.body, did: g4.did })
    const g5 = await liveOnSiteA([consentRow({ terms: grantTerms([hostA]) })], "v-g5")
    check("G5 POSITIVE the owner's live grant naming this website lets the twin go live there: 200, one D-ID agent and one session key (2 calls), one session row",
      g5.r?.status === 200 && g5.did === 2 && g5.sessions === 1 && typeof g5.body?.clientKey === "string", { status: g5.r?.status, body: g5.body, did: g5.did, sessions: g5.sessions })
    if (savedEl === undefined) delete process.env.ELEVENLABS_API_KEY; else process.env.ELEVENLABS_API_KEY = savedEl
  }
  {
    // ORDER (stripped source): the twin's grant is asked before the ticket is claimed, and both before the paid D-ID calls.
    // Comments stripped (a tombstone or this note is not a call site); string literals kept — the table name is one.
    const order = (src: string) => {
      const at = (re: RegExp) => { const m = re.exec(src); return m ? m.index : -1 }
      const ask = at(/decideLiveAgentSpeech\(/), claim = at(/\.from\(\s*"embed_sessions"\s*\)\s*\.insert\(/), paid = at(/(?:ensureDIDAgent|issueClientKey)\(/)
      return { ask, claim, paid, ok: ask > 0 && claim > ask && paid > ask && /channel:\s*"website_embed"/.test(src) }
    }
    const o6 = order(stripComments(src("app/api/embed/session/route.ts")))
    check("G6 the door asks decideLiveAgentSpeech (channel website_embed, the website named) before it claims the ticket and before any paid call (stripped source)", o6.ok, o6)
    check("G6 [control] a door that mints first and asks after is recognised (this check can fail)",
      !order(`await ensureDIDAgent(a); await supabase.from("embed_sessions").insert({}); await decideLiveAgentSpeech(s, { context: { channel: "website_embed" } })`).ok)
  }

  // ════ N19 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("G159-N19 (embed half) — legacy embed websites inventoried, held to text chat, live again only after a NEW proof")
  const acts = await load("app/actions/custom-domains.ts")
  if (POST) {
    reset(world())
    const before = await mint("pub-legacy", ticket("pub-legacy", T1, `${LEGACY}/`))
    check("N19 NEGATIVE a LEGACY website typed into an embed before proof existed gets no live session (quarantined; the text chat handle is returned)",
      before.r?.status === 403 && G.__Y7A.did === 0 && before.body?.fallback?.brokerageSlug === "harbor", { status: before.r?.status, body: before.body })

    reset(world({ tenant: { is_demo: true } }))
    const demo = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/`))
    reset(world({ tenant: { is_demo: true } }))
    const demoOwn = await mint("pub-agent", ticket("pub-agent", T1, `${APP_URL}/site/harbor`))
    check("N19 NEGATIVE a DEMO workspace never runs the live voice on a website outside the platform, even with a proof on file",
      demo.r?.status === 403 && demoOwn.r?.status === 200, { demo: demo.r?.status, body: demo.body, demoOwn: demoOwn.r?.status })

    reset(world({ ownership: { method: "dns_txt", token: "T".repeat(32), state: "proved", issued_at: at(-2), challenge_expires_at: at(5), lapses_at: at(60) } }))
    const seeded = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/`))
    check("N19 NEGATIVE a row that merely SAYS 'proved' (no person who ran the check, no evidence — a seed, a demo or a hand edit) grants nothing",
      seeded.r?.status === 403 && G.__Y7A.did === 0, { status: seeded.r?.status })

    reset(world())
    const copied = await mint("pub-t2", ticket("pub-t2", T2, `${SITE_A}/`))
    check("N19 NEGATIVE a COPIED hostname: another tenant listing a website THIS tenant proved gets no live voice from that proof",
      copied.r?.status === 403 && G.__Y7A.did === 0, { status: copied.r?.status })
  }
  if (typeof acts.getEmbedDomainsPanel === "function" && POST) {
    const m = world(); reset(m); G.__Y7A.seat = { userId: U_ADMIN, userType: "broker_owner", brokerageId: T1 }
    const panel = await quiet(() => acts.getEmbedDomainsPanel())
    const inv = (panel?.panel?.inventory ?? []) as Row[]
    const legacyItem = inv.find((i) => i.address === LEGACY), liveItem = inv.find((i) => i.widgetId === "w-agent")
    // The count is DERIVED from the fixture (every address typed into one of THIS tenant's embeds), never pinned.
    const typedHere = (m.tables.embed_widgets ?? []).filter((w: Row) => w.brokerage_id === T1).reduce((n: number, w: Row) => n + (w.allowed_domains ?? []).length, 0)
    check("N19 POSITIVE the legacy inventory lists every website typed into an embed, each with what it may do today (legacy → quarantined, proved+granted → live)",
      typedHere > 0 && legacyItem?.status === "quarantined" && liveItem?.status === "live" && inv.length === typedHere
        && !inv.some((i) => i.widgetId === "w-t2") && !/[a-z]+_[a-z]+/.test(String(legacyItem?.statusLabel)),
      { typedHere, count: inv.length, statuses: inv.map((i) => `${i.widgetId}:${i.status}`) })
    // Proved through the action by the DNS record (the TXT table). The file method's network leg is the pinned public-network
    // fetch, driven at the function level above with simulated DNS answers and connection; through the action it never connects.
    const start = await quiet(() => acts.startEmbedDomainVerificationAction(`${LEGACY}/`, "dns_txt"))
    const rec = start?.domain?.instructions as Row | undefined
    if (rec?.recordName) G.__Y7A.txt[rec.recordName] = [[String(rec.recordValue ?? "")]]
    const chk = await quiet(() => acts.checkEmbedDomainOwnershipAction(start?.domain?.id))
    const gr = await quiet(() => acts.grantEmbedDomainAction({ domainId: start?.domain?.id, granteeKind: "agent", granteeId: AGENT, scopes: ["website", "voice"] }))
    const after = await mint("pub-legacy", ticket("pub-legacy", T1, `${LEGACY}/`))
    const proofRow = (m.tables.tenant_custom_domains ?? []).find((r: Row) => r.domain === "legacy.example")
    check("N19 POSITIVE the same legacy website, after a NEW proof (DNS record) by a named person and a voice grant, runs live again",
      start?.ok === true && rec?.recordName === "_embed-verification.legacy.example" && chk?.verified === true && gr?.ok === true && after.r?.status === 200
        && proofRow?.verification?.ownership?.proved_by_user_id === U_ADMIN && proofRow?.verification?.site_routing === false,
      { start: start?.ok ?? start, rec, chk: chk?.verified ?? chk, gr: gr?.ok ?? gr, after: after.r?.status, body: after.body })
    check("N19 history kept: the proof and the grant are written with an audit line each, and nothing on the embed was deleted",
      (m.tables.audit_log ?? []).some((a: Row) => a.action === "embed_domain_verified") && (m.tables.audit_log ?? []).some((a: Row) => a.action === "embed_domain_granted")
        && (m.tables.embed_widgets ?? []).find((w: Row) => w.id === "w-legacy")?.allowed_domains?.[0] === LEGACY)
    check("N19 the platform hosts nothing: proving a website never called the routing provider, and the website is not on the storefront panel",
      G.__Y7A.routing === 0 && !((await quiet(() => acts.getCustomDomainsPanel()))?.panel?.domains ?? []).some((d: Row) => d.domain === "legacy.example"), { routing: G.__Y7A.routing })
    G.__Y7A.seat = null
  } else check("N19 the verified-website actions exist (getEmbedDomainsPanel, startEmbedDomainVerificationAction, checkEmbedDomainOwnershipAction)", false, "absent")

  // ════ N26 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("G159-N26 — numbers and domains granted to agents and teams only under proved control")
  const isa = await load("app/actions/isa-phone-numbers.ts")
  if (typeof isa.createIsaPhoneNumber === "function") {
    const SID_A = "PN" + "a".repeat(32), SID_B = "PN" + "b".repeat(32)
    const phones = (rows: Row[] = []) => { const m = world({ extra: { tenant_phone_numbers: rows } }); reset(m)
      G.__Y7A.user = { id: U_ADMIN }; G.__Y7A.creds = { [T1]: { account: "acct-a" }, [T2]: { account: "acct-b" } }
      G.__Y7A.accounts = { "acct-a": { "+15125550101": SID_A }, "acct-b": { "+15125550202": SID_B } }; return m }
    let m = phones()
    const okTeam = await quiet(() => isa.createIsaPhoneNumber({ scopeType: "team", teamId: TEAM, phoneNumber: "(512) 555-0101", numberSource: "byoc_twilio", department: "sales" }))
    const row = (m.tables.tenant_phone_numbers ?? [])[0]
    check("N26 POSITIVE a number in the tenant's OWN carrier account is registered to a team, with the carrier's SID (not a typed one)",
      okTeam?.success === true && row?.team_id === TEAM && row?.scope_type === "team" && row?.twilio_number_sid === SID_A && row?.phone_digits === "15125550101" && G.__Y7A.carrier === 1, { okTeam, row, carrier: G.__Y7A.carrier })
    m = phones()
    const hijack = await quiet(() => isa.createIsaPhoneNumber({ scopeType: "brokerage", phoneNumber: "+1 512 555 0202", numberSource: "byoc_twilio", twilioNumberSid: SID_B }))
    check("N26 NEGATIVE (cross-tenant number hijack) another tenant's number — not active here yet, but held in THEIR account — is refused, nothing registered",
      hijack?.success === false && (m.tables.tenant_phone_numbers ?? []).length === 0, { hijack, rows: (m.tables.tenant_phone_numbers ?? []).length })
    m = phones()
    const port = await quiet(() => isa.createIsaPhoneNumber({ scopeType: "brokerage", phoneNumber: "+1 512 555 0303", numberSource: "ported" }))
    check("N26 NEGATIVE (stale porting) a 'ported' number that never landed in the tenant's account is refused", port?.success === false && (m.tables.tenant_phone_numbers ?? []).length === 0, { port })
    m = phones()
    const mismatch = await quiet(() => isa.createIsaPhoneNumber({ scopeType: "brokerage", phoneNumber: "(512) 555-0101", numberSource: "byoc_twilio", twilioNumberSid: SID_B }))
    check("N26 NEGATIVE a typed SID that is not the carrier's SID for that number is refused", mismatch?.success === false && (m.tables.tenant_phone_numbers ?? []).length === 0, { mismatch })
    m = phones([{ id: "tpn-b", brokerage_id: T2, phone_number: "+15125550101", phone_digits: "15125550101", is_active: true, scope_type: "brokerage" }])
    const active = await quiet(() => isa.createIsaPhoneNumber({ scopeType: "brokerage", phoneNumber: "(512) 555-0101", numberSource: "byoc_twilio" }))
    check("N26 NEGATIVE (supplementary, refused at base too) a number active in another workspace is refused (one active row per number)",
      active?.success === false && (m.tables.tenant_phone_numbers ?? []).length === 1, { active })
    // Wave 159 round Y review (A1): the scope check judges the line AS IT WILL BE WRITTEN. A team-reach seat (the scope a team
    // lead resolves to) sending scopeType "brokerage" plus its own teamId used to pass the check as a team line and be written
    // as a brokerage-wide line (team_id null).
    m = phones(); G.__Y7A.scope = { kind: "team", canWrite: true, brokerageId: T1, teamIds: [TEAM] }
    const escalate = await quiet(() => isa.createIsaPhoneNumber({ scopeType: "brokerage", teamId: TEAM, phoneNumber: "(512) 555-0101", numberSource: "byoc_twilio" }))
    check("N26/A1 NEGATIVE (scope escalation) a team-reach seat asking for a BROKERAGE line while also naming its own team is refused — nothing written tenant-wide",
      escalate?.success === false && (m.tables.tenant_phone_numbers ?? []).length === 0, { escalate, rows: m.tables.tenant_phone_numbers })
    m = phones(); G.__Y7A.scope = { kind: "team", canWrite: true, brokerageId: T1, teamIds: [TEAM] }
    const teamOk = await quiet(() => isa.createIsaPhoneNumber({ scopeType: "team", teamId: TEAM, phoneNumber: "(512) 555-0101", numberSource: "byoc_twilio" }))
    const teamRow = (m.tables.tenant_phone_numbers ?? [])[0]
    check("N26/A1 POSITIVE the same team-reach seat registers a line for ITS team, written as a team line",
      teamOk?.success === true && teamRow?.team_id === TEAM && teamRow?.scope_type === "team", { teamOk, teamRow })
    m = phones(); G.__Y7A.scope = null
    const noTeam = await quiet(() => isa.createIsaPhoneNumber({ scopeType: "team", phoneNumber: "(512) 555-0101", numberSource: "byoc_twilio" }))
    check("N26/A1 NEGATIVE a team line with no team named is refused (no scope without its owner)", noTeam?.success === false && (m.tables.tenant_phone_numbers ?? []).length === 0, { noTeam })
    // Wave 159 round Y review (A2): ownership is proved only in the tenant's OWN account. The master fallback finds every number
    // the platform holds, so a lookup there proves nothing about this tenant.
    m = phones(); G.__Y7A.creds = { [T1]: { account: "acct-a", tier: "master" } }
    const viaMaster = await quiet(() => isa.createIsaPhoneNumber({ scopeType: "brokerage", phoneNumber: "(512) 555-0101", numberSource: "byoc_twilio" }))
    check("N26/A2 NEGATIVE a number found only through the PLATFORM master account is refused — never looked up there, nothing registered",
      viaMaster?.success === false && G.__Y7A.carrier === 0 && (m.tables.tenant_phone_numbers ?? []).length === 0, { viaMaster, carrier: G.__Y7A.carrier })
    m = phones(); G.__Y7A.creds = { [T1]: { account: "acct-a", tier: "subaccount" } }
    const viaSub = await quiet(() => isa.createIsaPhoneNumber({ scopeType: "brokerage", phoneNumber: "(512) 555-0101", numberSource: "byoc_twilio" }))
    check("N26/A2 POSITIVE the same number in the tenant's own SUBACCOUNT is registered", viaSub?.success === true && (m.tables.tenant_phone_numbers ?? []).length === 1 && G.__Y7A.carrier === 1, { viaSub })
    G.__Y7A.user = null; G.__Y7A.scope = null
  } else check("[load] createIsaPhoneNumber", false)

  if (typeof acts.grantEmbedDomainAction === "function" && POST) {
    const m = world(); reset(m); G.__Y7A.seat = { userId: U_ADMIN, userType: "broker_owner", brokerageId: T1 }
    const toTeam = await quiet(() => acts.grantEmbedDomainAction({ domainId: "dom-a", granteeKind: "team", granteeId: TEAM, scopes: ["website", "voice", "callback"], days: 90 }))
    check("N26 POSITIVE a tenant admin grants its proved website to a team with named uses (an expiring, attributed grant)",
      toTeam?.ok === true && (m.tables.tenant_custom_domains[0]?.verification?.grants ?? []).some((g: Row) => g.grantee_id === TEAM && g.scopes.includes("callback") && g.granted_by_user_id === U_ADMIN && g.expires_at),
      toTeam)
    const foreign = await quiet(() => acts.grantEmbedDomainAction({ domainId: "dom-a", granteeKind: "agent", granteeId: AGENT_B, scopes: ["voice"] }))
    check("N26 NEGATIVE a grant to ANOTHER tenant's agent is refused", foreign?.ok === false, foreign)
    const rev = await quiet(() => acts.revokeEmbedDomainGrantAction("dom-a", "g-agent"))
    const afterRevoke = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/`))
    check("N26 NEGATIVE a REVOKED grant blocks the agent's live voice at once (and the revocation is kept, stamped, not deleted)",
      rev?.ok === true && afterRevoke.r?.status === 403 && (m.tables.tenant_custom_domains[0]?.verification?.grants ?? []).some((g: Row) => g.id === "g-agent" && g.revoked_by_user_id === U_ADMIN),
      { rev: rev?.ok ?? rev, status: afterRevoke.r?.status })
    G.__Y7A.seat = { userId: U_ADMIN2, userType: "broker_owner", brokerageId: T2 }
    const claimOther = await quiet(() => acts.startEmbedDomainVerificationAction(HOST_A, "dns_txt"))
    const crossGrant = await quiet(() => acts.grantEmbedDomainAction({ domainId: "dom-a", granteeKind: "agent", granteeId: AGENT_B, scopes: ["voice"] }))
    check("N26 NEGATIVE another tenant can neither re-claim a website this tenant holds nor grant it (the row is found under the SESSION tenant only)",
      claimOther?.ok === false && crossGrant?.ok === false, { claimOther, crossGrant })
    const m2 = world({ ownership: provedOwnership({ state: "pending", proved_at: null, proved_by_user_id: null, evidence: null, lapses_at: null }) }); reset(m2)
    G.__Y7A.seat = { userId: U_ADMIN, userType: "broker_owner", brokerageId: T1 }
    const unproved = await quiet(() => acts.grantEmbedDomainAction({ domainId: "dom-a", granteeKind: "agent", granteeId: AGENT, scopes: ["voice"] }))
    check("N26 NEGATIVE a website that is not proved cannot be granted to anyone", unproved?.ok === false, unproved)
    // DNS TXT through the action: the stubbed resolver answers only the exact name; a spoof on the parent proves nothing.
    const m3 = world({ ownership: null }); reset(m3)
    const st = await quiet(() => acts.startEmbedDomainVerificationAction(HOST_A, "dns_txt"))
    G.__Y7A.txt = { "_embed-verification.agent-a.example": [[String(st?.domain?.instructions?.recordValue ?? "")]] }
    const spoof = await quiet(() => acts.checkEmbedDomainOwnershipAction(st?.domain?.id))
    G.__Y7A.txt = { [`_embed-verification.${HOST_A}`]: [[String(st?.domain?.instructions?.recordValue ?? "")]] }
    const real = await quiet(() => acts.checkEmbedDomainOwnershipAction(st?.domain?.id))
    check("N26 NEGATIVE (spoofed DNS) a record placed on the parent name does not verify the website; the same record on the exact name does",
      st?.ok === true && spoof?.ok === true && spoof?.verified === false && real?.verified === true && !G.__Y7A.txtAsked.includes("_embed-verification.agent-a.example"),
      { st: st?.ok ?? st, spoof: spoof?.verified ?? spoof, real: real?.verified ?? real, asked: G.__Y7A.txtAsked })
    const routingCheck = await quiet(() => acts.checkCustomDomainStatusAction((m3.tables.tenant_custom_domains ?? [])[0]?.id))
    check("N26 the platform hosts no DNS for a widget website: it never reaches routing ('active') and the storefront check refuses it",
      routingCheck?.ok === false && (m3.tables.tenant_custom_domains ?? [])[0]?.status !== "active" && G.__Y7A.routing === 0, routingCheck)
    G.__Y7A.seat = null
  } else check("N26 the domain grant actions exist (grantEmbedDomainAction, revokeEmbedDomainGrantAction)", false, "absent")

  if (POST) {
    reset(world({ tenant: { status: "cancelled" } }))
    const exited = await mint("pub-agent", ticket("pub-agent", T1, `${SITE_A}/`))
    check("N26 NEGATIVE nothing dangles on tenant exit: a cancelled tenant's widget mints no live session and hands back no fallback",
      exited.r?.status === 403 && G.__Y7A.did === 0 && !exited.body?.fallback, { status: exited.r?.status, body: exited.body })
  }

  // ── supplementary source reads (comment-stripped; never the only evidence for a gate) ────────────────────────────────────
  section("supplementary — the iframe page seals the tenant and is rate-limited; the brain never loads an embed visitor's contact")
  const page = stripComments(src("app/embed/[publicId]/page.tsx"))
  const pageRule = (s: string) => /signEmbedOriginTicket\(\{[^}]*brokerageId:\s*widget\.brokerage_id/.test(s) && /checkPublicRateLimit\(/.test(s)
  check("S1 the iframe page seals the widget's tenant into the credential and rate-limits minting", pageRule(page))
  check("S1 [control] a page that seals no tenant is recognised (this check can fail)", !pageRule(`signEmbedOriginTicket({ publicId, parentOrigin })`))
  const brainSrc = blankStrings(stripComments(src("app/api/did/custom-llm/route.ts")))
  const loadsEmbedContact = (s: string) => /resolvedContactId\s*=\s*resolvedContactId\s*\?\?\s*embedCtx\.contactId/.test(s)
  check("S2 the brain no longer adopts the embed session's captured contact as the conversation's contact", brainSrc.length > 0 && !loadsEmbedContact(brainSrc))
  check("S2 [control] the pre-wave shape is recognised (this check can fail)", loadsEmbedContact("resolvedContactId = resolvedContactId ?? embedCtx.contactId"))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_Y7A_PASS" : `WAVE159_Y7A_FAIL (${fails.join(" | ")})`)
  console.log(`BLIND SPOTS:
  · A non-browser caller can forge Referer and Origin; it still needs a ticket from a page load (rate-limited per address), a
    proved and granted website, and gets ONE session per ticket. The race between the replay read and the insert is closed only
    by the m1402 unique index (owner packet, not applied).
  · Public suffixes are a curated list (lib/platform/custom-domains.ts PUBLIC_SUFFIX_HOSTS), not the full Public Suffix List;
    homograph refusal covers mixed alphabets and the curated Cyrillic/Greek/Armenian/Cherokee look-alike set only.
  · The iframe page (a server component with a D-ID client child) is judged by comment-stripped source (S1), not driven.
  · Per-widget CSP frame-ancestors is not set by these files (proxy.ts / next.config.ts are not this lane's) — the Referer gate
    on the iframe page and the session route are what refuse a foreign frame. Written as CROSS-LANE in the report.
  · Carrier control is the carrier account lookup (simulated here); an authenticated inbound-call challenge is not built.`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.log(`\n0 passed, 1 failed\nWAVE159_Y7A_FAIL (threw: ${(e as Error)?.stack ?? e})`); process.exit(1) })
