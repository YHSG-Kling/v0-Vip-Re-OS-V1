#!/usr/bin/env tsx
/**
 * scripts/wave159-y7b-guard.ts — wave 159, round Y, lane Y7B. SSO DOMAIN PROOF BY DNS TXT, AND LEGACY SSO QUARANTINE.
 *
 *   G159-N17  An SSO identity domain routes a sign-in only once ITS tenant has proven, by a per-tenant one-time TXT record read
 *             from the domain's AUTHORITATIVE name servers, that it controls that exact name (owner ruling Q3, addendum DG-03).
 *             Exact FQDN, punycode; no public suffix, no homograph; a proven parent approves named subdomains only; one tenant
 *             per identity domain; the issuer and the audience pinned at registration are checked at the callback; the proof is
 *             re-checked, expires, lapses on a change of control, refuses aliases. The platform hosts no tenant domain. The
 *             resolver sends no query to, and follows no alias into, an address off the public Internet (private, loopback,
 *             link-local, CGNAT, cloud metadata, unique-local, IPv4-mapped): it refuses, fail closed, in plain words.
 *   G159-N19 (SSO half)  A legacy SSO connection that was never proven stops working (fail closed) WITHOUT being deleted: it is
 *             quarantined, a status check never re-activates it, and the broker re-proves it from the same card (DG-05, Q5).
 *
 * Every proof goes through the real product door: app/actions/tenant-sso.ts (the settings card's actions, and the login page's
 * public probe) and app/auth/callback/route.ts GET (where every SAML sign-in lands). The database is scripts/in-memory-supabase.ts;
 * the identity backend's admin API is a COUNTED fetch stub; DNS is a COUNTED stub of node:dns/promises installed before any product
 * module loads — NO REAL DNS QUERY AND NO NETWORK REQUEST IS MADE (fetch throws for every other URL). The clock is a fixture clock
 * (Date.now is replaced): no calendar date is judged against the real clock.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-y7b-guard.ts
 * Red at base:  W159Y7B_ROOT=<unfixed tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-y7b-guard.ts
 * Last lines:   `N passed, M failed`, then WAVE159_Y7B_PASS or WAVE159_Y7B_FAIL, then BLIND SPOTS.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { createHash } from "node:crypto"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"
import { pendingUsesIn, bodyClaimsApplied, schemaCaches, stagedCacheProblems, stagedState, twoStateControl } from "./packet-register"

const ROOT = process.env.W159Y7B_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const read = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** Comment- and string-blanked source (CLAUDE.md §2: a tombstone or a specimen is not a call site). */
const code = (f: string): string => blankStrings(stripComments(read(f)))

// ── the fixture clock ──────────────────────────────────────────────────────────────────────────────────────────────────────
let CLOCK = Date.parse("2030-01-15T12:00:00.000Z")
Date.now = () => CLOCK
const advance = (ms: number) => { CLOCK += ms }
const SEC = 1000, HOUR = 3600 * SEC, DAY = 24 * HOUR

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
const W = G.__Y7B = {
  mem: null as MemClient | null,
  seat: null as Row | null,
  authUsers: {} as Record<string, Row>,
  callbackUser: null as string | null,
  signOuts: [] as unknown[],
  invites: [] as Row[],
  /** DNS world: zone → NS hosts; NS host → IP; record name → TXT values; name → CNAME target. */
  zones: {} as Record<string, string[]>,
  hosts: {} as Record<string, string>,
  /** NS host → IPv6 address (answered by resolve6 when resolve4 has nothing). */
  hosts6: {} as Record<string, string>,
  txt: {} as Record<string, string[]>,
  cname: {} as Record<string, string>,
  dnsDown: false,
  dnsLog: [] as Array<{ op: string; name?: string; servers?: string[] | null }>,
  realDnsAttempts: [] as string[],
  /** Every module that asked the loader for a DNS module in this process (its parent URL). */
  dnsImporters: [] as string[],
}
const S = "globalThis.__Y7B"
// The fake resolver answers TXT and CNAME ONLY when asked of a server that is authoritative for the name's zone: a cached or
// recursive answer is impossible here, so a proof that passes went to the authoritative servers.
const DNS_STUB = `
  const W = ${S}
  const err = (code) => Object.assign(new Error('SIMULATED dns ' + code), { code })
  const zoneOf = (name) => { const l = name.split('.'); for (let i = 0; i < l.length - 1; i++) { const z = l.slice(i).join('.'); if (W.zones[z]) return z } return null }
  export class Resolver {
    constructor() { this.servers = null; W.dnsLog.push({ op: 'new' }) }
    setServers(s) { this.servers = [...s]; W.dnsLog.push({ op: 'setServers', servers: [...s] }) }
    async resolveNs(name) { W.dnsLog.push({ op: 'resolveNs', name }); if (W.dnsDown) throw err('ETIMEOUT'); if (W.zones[name]) return [...W.zones[name]]; throw err(zoneOf(name) ? 'ENODATA' : 'ENOTFOUND') }
    async resolve4(host) { W.dnsLog.push({ op: 'resolve4', name: host }); if (W.hosts[host]) return [W.hosts[host]]; throw err('ENOTFOUND') }
    async resolve6(host) { W.dnsLog.push({ op: 'resolve6', name: host }); if (W.hosts6[host]) return [W.hosts6[host]]; throw err('ENODATA') }
    authoritative(name) { const z = zoneOf(name); return !!z && !!this.servers && this.servers.some((ip) => (W.zones[z] || []).some((h) => W.hosts[h] === ip || W.hosts6[h] === ip)) }
    async resolveTxt(name) { W.dnsLog.push({ op: 'resolveTxt', name, servers: this.servers }); if (!this.authoritative(name)) throw err('EREFUSED'); if (W.txt[name]) return W.txt[name].map((v) => [v]); throw err('ENODATA') }
    async resolveCname(name) { W.dnsLog.push({ op: 'resolveCname', name, servers: this.servers }); if (!this.authoritative(name)) throw err('EREFUSED'); if (W.cname[name]) return [W.cname[name]]; throw err('ENODATA') }
  }
  const refuse = (op) => async (n) => { W.realDnsAttempts.push(op + ' ' + n); throw err('EREFUSED') }
  export const lookup = refuse('lookup'), resolve = refuse('resolve'), resolve4 = refuse('resolve4'), resolve6 = refuse('resolve6'),
    resolveTxt = refuse('resolveTxt'), resolveNs = refuse('resolveNs'), resolveCname = refuse('resolveCname'), resolveMx = refuse('resolveMx'),
    reverse = refuse('reverse'), resolveAny = refuse('resolveAny'), resolveSrv = refuse('resolveSrv')
  export function setServers() {}
  export function getServers() { return [] }
  export default { Resolver, lookup, resolve, resolve4, resolve6, resolveTxt, resolveNs, resolveCname, resolveMx, reverse, resolveAny, resolveSrv, setServers, getServers }
`
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/server.ts": `export async function createClient(){ return { auth: { signOut: async (o) => { ${S}.signOuts.push(o ?? null); return { error: null } }, getUser: async () => ({ data: { user: null }, error: null }) }, from: (t) => ${S}.mem.from(t) } }; export { createClient as createServerClient }`,
  "app/actions/auth.ts": `export async function handleAuthCallback(code){ const id = ${S}.callbackUser; return id ? { success: true, userId: id, user: { id, email: (${S}.authUsers[id] || {}).email ?? null } } : { success: false, error: { code: 'auth_callback_failed', message: 'x' } } }`,
  "lib/onboarding/state-machine.ts": `export async function acceptUserInvitationOnFirstLogin(a){ ${S}.invites.push(a); return { accepted: true, error: null } }`,
}
const OVERRIDE: Record<string, string> = {
  "lib/platform/acting-context.ts": `export async function resolveWriteContextForTenant(){ const w = ${S}.seat; return w ? { ok: true, impersonatorUserId: null, ...w } : { ok: false } }
    export async function resolveActingContext(){ const w = ${S}.seat; return w ? { ok: true, isImpersonating: false, impersonatorUserId: null, readOnly: false, ...w } : { ok: false } }`,
  "lib/auth/agent-work-oversight.ts": `export async function resolveAgentWorkListScope(_s, c){ return c.userType === 'broker_owner' ? { ok: true, scope: { kind: 'tenant', canWrite: true, brokerageId: c.brokerageId } } : { ok: true, scope: { kind: 'none', canWrite: false, brokerageId: c.brokerageId } } }`,
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "node:dns/promises": DNS_STUB,
  "dns/promises": DNS_STUB,
  // The callback-style module too (lib/external/email-verifier.ts imports `promises` from it): whatever a loaded module imports,
  // it reaches the counted stub, never a real resolver.
  "node:dns": `${DNS_STUB.replace(/export default \{/, "const __all = {")}; export const promises = __all; export default { ...__all, promises: __all }`,
  "dns": `${DNS_STUB.replace(/export default \{/, "const __all = {")}; export const promises = __all; export default { ...__all, promises: __all }`,
}
const DNS_SPECS = new Set(["node:dns/promises", "dns/promises", "node:dns", "dns"])
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (DNS_SPECS.has(spec)) W.dnsImporters.push(String(ctx?.parentURL ?? ""))
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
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

// ── the identity backend's admin API (Supabase Auth Admin SSO), COUNTED ─────────────────────────────────────────────────────
const DB = "https://db.example.test", APP = "https://app.example.test"
const SP_ENTITY = `${DB}/auth/v1/sso/saml/metadata`
const META1 = "https://idp.harbor.example/saml/metadata", ENTITY1 = "https://idp.harbor.example/entity"
const META2 = "https://idp.bayview.example/saml/metadata", ENTITY2 = "https://idp.bayview.example/entity"
const META4 = "https://idp.legacy.example/saml/metadata", ENTITY4 = "https://idp.legacy.example/entity"
const META5 = "https://idp.lagoon.example/saml/metadata"
const META6 = "https://idp.reef.example/saml/metadata", ENTITY6 = "https://idp.reef.example/entity"
const IDP_ENTITY: Record<string, string> = { [META1]: ENTITY1, [META2]: ENTITY2, [META4]: ENTITY4, [META5]: "https://idp.lagoon.example/entity", [META6]: ENTITY6 }
const providers = new Map<string, Row>()
let provSeq = 0
const admin: Array<{ method: string; id: string | null; body: any }> = []
const netRefused: string[] = []
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
G.fetch = async (url: string, init?: any) => {
  const u = String(url)
  const m = /^https:\/\/db\.example\.test\/auth\/v1\/admin\/sso\/providers(?:\/([^/?]+))?$/.exec(u)
  if (!m) { netRefused.push(u); throw new Error(`SIMULATED: no network in the Y7B guard (${u})`) }
  const method = String(init?.method ?? "GET"), id = m[1] ? decodeURIComponent(m[1]) : null
  const body = init?.body ? JSON.parse(String(init.body)) : null
  admin.push({ method, id, body })
  if (method === "POST") {
    const pid = `prov-${++provSeq}`
    providers.set(pid, { id: pid, saml: { entity_id: IDP_ENTITY[body.metadata_url] ?? null, metadata_url: body.metadata_url }, domains: body.domains })
    return json(201, providers.get(pid))
  }
  if (!id || !providers.has(id)) return json(404, { msg: "SSO provider not found" })
  if (method === "GET") return json(200, providers.get(id))
  if (method === "PUT") { providers.get(id)!.domains = body.domains; return json(200, providers.get(id)) }
  if (method === "DELETE") { providers.delete(id); return json(200, {}) }
  return json(405, {})
}
const posts = () => admin.filter((a) => a.method === "POST")
const deletes = (id?: string) => admin.filter((a) => a.method === "DELETE" && (!id || a.id === id))
const puts = () => admin.filter((a) => a.method === "PUT")
process.env.NEXT_PUBLIC_SUPABASE_URL = DB
process.env.SUPABASE_SERVICE_ROLE_KEY = "SIMULATED-service-key"
process.env.NEXT_PUBLIC_APP_URL = APP
process.on("unhandledRejection", () => { /* fire-and-forget echoes; fatal to nothing */ })

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  (load ${p} failed: ${(e as Error).message.slice(0, 240)})`); return {} } }
const quiet = async <T,>(fn: () => Promise<T> | T): Promise<Awaited<T> | undefined> => {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } catch (err) { return { threw: (err as Error)?.message ?? String(err) } as any } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
const sha = (t: string) => createHash("sha256").update(t).digest("hex")

// ── the world ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const T1 = "11111111-0000-4000-8000-0000000000a1", T2 = "11111111-0000-4000-8000-0000000000a2", T3 = "11111111-0000-4000-8000-0000000000a3"
const T4 = "11111111-0000-4000-8000-0000000000a4", TD = "11111111-0000-4000-8000-0000000000d1", T5 = "11111111-0000-4000-8000-0000000000a5"
const T6 = "11111111-0000-4000-8000-0000000000a6", U6 = "aaaaaaaa-0000-4000-8000-0000000000a6"
const U1 = "aaaaaaaa-0000-4000-8000-0000000000a1", U2 = "aaaaaaaa-0000-4000-8000-0000000000a2", U4 = "aaaaaaaa-0000-4000-8000-0000000000a4"
const UD = "aaaaaaaa-0000-4000-8000-0000000000d1", UA = "aaaaaaaa-0000-4000-8000-0000000000b1", U5 = "aaaaaaaa-0000-4000-8000-0000000000a5"
const owner = (userId: string, brokerageId: string): Row => ({ userId, actorUserId: userId, agentId: null, brokerageId, userType: "broker_owner" })
const agentSeat = (userId: string, brokerageId: string): Row => ({ userId, actorUserId: userId, agentId: "cccccccc-0000-4000-8000-000000000001", brokerageId, userType: "agent" })
const brokerages = (): Row[] => [
  { id: T1, plan_tier: "brokerage", is_demo: false }, { id: T2, plan_tier: "brokerage", is_demo: false }, { id: T3, plan_tier: "brokerage", is_demo: false },
  { id: T4, plan_tier: "brokerage", is_demo: false }, { id: T5, plan_tier: "brokerage", is_demo: false }, { id: TD, plan_tier: "brokerage", is_demo: true },
  { id: T6, plan_tier: "brokerage", is_demo: false },
]
function world(conns: Row[] = [], missingProof = false): MemClient {
  const db = memSupabase({ brokerages: brokerages(), tenant_sso_connections: conns, audit_log: [], users: [], agent_onboarding: [] },
    { uuidIds: true, stampCreatedAt: true, ...(missingProof ? { missingColumns: { tenant_sso_connections: ["domain_proof"] } } : {}) })
  ;(db as any).auth = { admin: { getUserById: async (id: string) => (W.authUsers[id] ? { data: { user: W.authUsers[id] }, error: null } : { data: { user: null }, error: { message: "User not found" } }) } }
  return db
}
const conns = (): Row[] => (W.mem!.tables.tenant_sso_connections ?? []) as Row[]
const connOf = (b: string): Row | undefined => conns().find((r) => r.brokerage_id === b)
const audits = (action: string) => ((W.mem!.tables.audit_log ?? []) as Row[]).filter((a) => a.action === action)
function dnsZone(zone: string, ns: Array<[string, string]>) { W.zones[zone] = ns.map(([h]) => h); for (const [h, ip] of ns) W.hosts[h] = ip }
const publish = (name: string, value: string) => { W.txt[name] = [...(W.txt[name] ?? []).filter((v) => v !== value), value] }
const dnsQueries = () => W.dnsLog.filter((d) => d.op !== "new" && d.op !== "setServers").length
const ssoUser = (id: string, email: string, providerId: string, iss: string | null): Row => {
  W.authUsers[id] = { id, email, is_sso_user: true, app_metadata: { provider: `sso:${providerId}` },
    identities: [{ provider: `sso:${providerId}`, identity_data: { ...(iss ? { iss } : {}), email } }] }
  return W.authUsers[id]
}
async function callback(userId: string, nextParam?: string): Promise<{ location: string; status: number; cookieCleared: boolean }> {
  const { NextRequest } = await import("next/server")
  W.callbackUser = userId
  const url = `${APP}/auth/callback?code=fixture-code${nextParam !== undefined ? `&next=${encodeURIComponent(nextParam)}` : ""}`
  const req = new NextRequest(url, { headers: { cookie: "sb-fixture-auth-token=fixture-session" } })
  const route = await load("app/auth/callback/route.ts")
  const res = await quiet(() => route.GET(req)) as any
  const location = String(res?.headers?.get?.("location") ?? res?.threw ?? "")
  const cleared = !!res?.cookies?.get?.("sb-fixture-auth-token") && res.cookies.get("sb-fixture-auth-token").value === ""
  return { location, status: Number(res?.status ?? 0), cookieCleared: cleared }
}
const pathOf = (loc: string) => { try { const u = new URL(loc); return `${u.origin === APP ? "" : u.origin}${u.pathname}${u.search}` } catch { return loc } }

async function main() {
  console.log(`wave159-y7b-guard — root ${ROOT}`)
  const sso = await load("app/actions/tenant-sso.ts")
  const lib = await load("lib/platform/tenant-sso.ts")
  const has = (m: any, ...names: string[]) => names.every((n) => typeof m?.[n] === "function")

  // ════ HARNESS ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("HARNESS — the doors load, no real DNS and no network are reachable from this process")
  check("[load] app/actions/tenant-sso.ts exports the card's doors and the login probe (configure, verify, status, approve, revoke, disable, panel, probe)",
    has(sso, "configureSsoAction", "verifySsoDomainAction", "checkSsoStatusAction", "approveSsoSubdomainAction", "revokeSsoSubdomainAction", "disableSsoAction", "getSsoPanel", "checkSsoDomainAction"))
  check("[load] lib/platform/tenant-sso.ts exports the proof's one reader, one writer, the check, the admission and the production resolver",
    has(lib, "readSsoConnections", "writeSsoDomainProof", "runSsoDomainCheck", "admitSsoSession", "validateSsoEmailDomain") && typeof lib?.productionSsoDnsResolver?.lookupChallenge === "function")
  {
    const dnsMod: any = await import("node:dns/promises")
    const r = new dnsMod.Resolver()
    let threw = ""
    try { await r.resolveTxt("_probe.example.test") } catch (e) { threw = String((e as any)?.code ?? "") }
    check("HARNESS POSITIVE CONTROL: node:dns/promises in this process IS the counted stub (a query is logged and answered EREFUSED, nothing leaves the box)",
      threw === "EREFUSED" && W.dnsLog.some((d) => d.op === "resolveTxt" && d.name === "_probe.example.test"), { threw })
    W.dnsLog.length = 0
    let netThrew = false
    try { await fetch("https://dns.google/resolve?name=example.test") } catch { netThrew = true }
    check("HARNESS POSITIVE CONTROL: any URL other than the simulated identity backend throws (no network)", netThrew && netRefused.length === 1)
    netRefused.length = 0
  }

  // ════ Y7B-P1 / Y7B-P2 — BEFORE THE PACKET (m1404 not applied: the proof column is absent) ═════════════════════════════
  section("BEFORE m1404 — the proof column is absent: every door refuses in words, nothing routes, nothing is written or deleted")
  {
    W.mem = world([{ id: "c-legacy-0", brokerage_id: T4, email_domain: "legacy.example", provider_type: "saml", supabase_sso_provider_id: "legacy-prov-0",
      metadata_url: META4, status: "active", error_detail: null, created_by: U4, created_at: "2029-06-01T00:00:00.000Z", updated_at: "2029-06-01T00:00:00.000Z", activated_at: "2029-06-01T00:00:00.000Z" }], true)
    providers.set("legacy-prov-0", { id: "legacy-prov-0", saml: { entity_id: ENTITY4, metadata_url: META4 }, domains: ["legacy.example"] })
    const r1 = has(lib, "readSsoConnections") ? await quiet(() => lib.readSsoConnections(W.mem, { brokerageId: T4 })) as any : null
    check("Y7B-P1 readSsoConnections relays the absent domain_proof column — it re-reads without it, says proofAvailable false, and never returns a proof",
      r1?.ok === true && r1.proofAvailable === false && r1.rows?.length === 1 && r1.rows[0].proof === null, r1)
    const before = JSON.stringify(conns())
    const w1 = has(lib, "writeSsoDomainProof") ? await quiet(() => lib.writeSsoDomainProof(W.mem, { connectionId: "c-legacy-0", brokerageId: T4, proof: { v: 1, primary: null, subdomains: [], quarantine: null, checks: [] }, nowMs: CLOCK })) as any : null
    check("Y7B-P2 writeSsoDomainProof relays the absent domain_proof column — absent, in the plain sentence, and the row is unchanged",
      w1?.ok === false && w1.absent === true && w1.error === lib.SSO_PROOF_UNAVAILABLE && JSON.stringify(conns()) === before, w1)
    W.seat = owner(U4, T4)
    const cfg = await quiet(() => sso.configureSsoAction?.("legacy.example", META4)) as any
    check("N19 NEGATIVE (pre-packet) configure refuses with the plain sentence and saves nothing; the legacy row is neither changed nor deleted",
      cfg?.ok === false && cfg.error === lib.SSO_PROOF_UNAVAILABLE && JSON.stringify(conns()) === before && posts().length === 0, cfg)
    const probe = await quiet(() => sso.checkSsoDomainAction?.("pat@legacy.example")) as any
    check("N19 NEGATIVE (pre-packet) the login page offers no SSO for a legacy ACTIVE connection (fail closed)", probe?.ssoAvailable === false, probe)
    ssoUser("u-legacy-0", "pat@legacy.example", "legacy-prov-0", ENTITY4)
    W.invites.length = 0; W.signOuts.length = 0
    const cb = await callback("u-legacy-0")
    check("N19 NEGATIVE (pre-packet) a sign-in through the legacy provider is REFUSED at the callback, its session ended, and the invitation hook never runs",
      pathOf(cb.location) === "/login?sso=refused" && W.signOuts.length === 1 && W.invites.length === 0 && cb.cookieCleared, { cb, signOuts: W.signOuts.length, invites: W.invites.length })
    check("N19 the legacy row still exists, still holds its provider, and its provider was not removed (quarantine is not deletion)",
      conns().length === 1 && connOf(T4)?.supabase_sso_provider_id === "legacy-prov-0" && deletes().length === 0 && providers.has("legacy-prov-0"))
    const panel = await quiet(() => sso.getSsoPanel?.()) as any
    check("N19 the settings card says why in words (proof unavailable) instead of showing the connection as working",
      panel?.ok === true && panel.panel?.proofAvailable === false && panel.panel?.proofUnavailableNote === lib.SSO_PROOF_UNAVAILABLE && panel.panel?.connection?.phase === "unavailable", panel?.panel ?? panel)
  }

  // ════ G159-N17 — DNS TXT PROOF ═══════════════════════════════════════════════════════════════════════════════════════════
  section("G159-N17 — a domain routes sign-ins only once its tenant proves it by a TXT record on its authoritative name servers")
  W.mem = world()
  providers.clear(); admin.length = 0; W.dnsLog.length = 0
  dnsZone("harbor.example", [["ns1.harbor-dns.example", "45.79.10.53"], ["ns2.harbor-dns.example", "45.79.10.54"]])
  dnsZone("bayview.example", [["ns1.bayview-dns.example", "45.79.11.53"]])
  W.seat = owner(U1, T1)
  const c1 = await quiet(() => sso.configureSsoAction?.("Harbor.Example.", META1)) as any
  const rec1 = c1?.connection?.challenge
  check("N17 configure saves the exact FQDN (lowercase, no trailing dot) and issues a TXT challenge under the reserved label on THAT name — no DNS query, nothing registered",
    c1?.ok === true && c1.connection?.emailDomain === "harbor.example" && rec1?.recordName === "_vipagents-sso.harbor.example" &&
      /^vipagents-sso-verification=[A-Za-z0-9_-]{43}$/.test(rec1?.recordValue ?? "") && dnsQueries() === 0 && posts().length === 0 && c1.connection?.phase === "proof_needed", c1)
  const exp = Date.parse(rec1?.expiresAt ?? "")
  check("N17 the challenge has an expiry (7 days from issue, on the fixture clock)", exp - CLOCK === 7 * DAY, { expiresAt: rec1?.expiresAt })
  const probe0 = await quiet(() => sso.checkSsoDomainAction?.("ana@harbor.example")) as any
  check("N17 NEGATIVE an unproven domain is not offered at login", probe0?.ssoAvailable === false)
  const v0 = await quiet(() => sso.verifySsoDomainAction?.()) as any
  const ev0 = (connOf(T1)?.domain_proof?.checks ?? []).slice(-1)[0]
  check("N17 NEGATIVE Verify before the record is published: not proven, nothing registered, and the check is stored as evidence (record, zone, authoritative servers, outcome)",
    v0?.ok === true && v0.connection?.domainProven === false && connOf(T1)?.status === "pending" && posts().length === 0 &&
      ev0?.outcome === "not_found" && ev0?.record_name === "_vipagents-sso.harbor.example" && ev0?.zone === "harbor.example" &&
      JSON.stringify(ev0?.authoritative_ns) === JSON.stringify(["ns1.harbor-dns.example", "ns2.harbor-dns.example"]) && ev0?.matched === false, { v0: v0?.connection, ev0 })
  check("N17 the check was asked of the zone's AUTHORITATIVE server by address (setServers to its IP), never of a recursive cache",
    W.dnsLog.some((d) => d.op === "setServers" && JSON.stringify(d.servers) === JSON.stringify(["45.79.10.53"])) &&
      W.dnsLog.filter((d) => d.op === "resolveTxt").every((d) => JSON.stringify(d.servers) === JSON.stringify(["45.79.10.53"])), W.dnsLog)
  const q0 = dnsQueries()
  const vCool = await quiet(() => sso.verifySsoDomainAction?.()) as any
  check("N17 NEGATIVE a second Verify inside the cooldown asks DNS nothing (rate limit) and says so in words",
    vCool?.ok === true && dnsQueries() === q0 && /moment ago/.test(vCool?.message ?? ""), vCool?.message)
  advance(20 * SEC)
  publish("_vipagents-sso.harbor.example", rec1?.recordValue ?? "missing")
  const v1 = await quiet(() => sso.verifySsoDomainAction?.()) as any
  const row1 = connOf(T1)
  const pin1 = row1?.domain_proof?.primary?.registered
  check("N17 POSITIVE the published record proves the domain: active, ONE registration with the backend for exactly [harbor.example]",
    v1?.ok === true && v1.connection?.phase === "connected" && v1.connection?.domainProven === true && row1?.status === "active" &&
      posts().length === 1 && JSON.stringify(posts()[0].body?.domains) === JSON.stringify(["harbor.example"]) && row1?.supabase_sso_provider_id === "prov-1", { v1: v1?.connection, posts: posts().length })
  check("N17 the IdP issuer and this deployment's audience are pinned at registration (from the backend's parsed metadata)",
    pin1?.provider_id === "prov-1" && pin1?.idp_entity_id === ENTITY1 && pin1?.sp_entity_id === SP_ENTITY, pin1)
  const ev1 = (row1?.domain_proof?.checks ?? []).slice(-1)[0]
  check("N17 the evidence of the proving check is stored: matched, served by the authoritative server, the token's hash (not the token)",
    ev1?.outcome === "verified" && ev1?.matched === true && ev1?.served_by === "ns1.harbor-dns.example" && ev1?.token_sha256 === sha(row1?.domain_proof?.primary?.token ?? "") && !JSON.stringify(ev1).includes(row1?.domain_proof?.primary?.token ?? "@@"), ev1)
  check("N17 a domain-checked audit row records the outcome and the authoritative servers", audits("sso_domain_checked").some((a) => a.after?.outcome === "verified" && Array.isArray(a.after?.authoritative_ns)))
  const probe1 = await quiet(() => sso.checkSsoDomainAction?.("ana@harbor.example")) as any
  const probe1b = await quiet(() => sso.checkSsoDomainAction?.("Ana@HARBOR.example.")) as any
  check("N17 POSITIVE the login page now offers SSO for the proven domain (exact FQDN after normalization)", probe1?.ssoAvailable === true && probe1b?.ssoAvailable === true, { probe1, probe1b })
  ssoUser(UA, "ana@harbor.example", "prov-1", ENTITY1)
  W.invites.length = 0; W.signOuts.length = 0
  const cbA = await callback(UA)
  check("N17 POSITIVE the callback ADMITS ana@harbor.example through prov-1 (issuer and audience match): the invitation hook runs, no sign-out",
    pathOf(cbA.location) === "/dashboard" && W.invites.length === 1 && W.signOuts.length === 0, { cbA, invites: W.invites.length, signOuts: W.signOuts.length })

  // Subdomains: a proven parent approves named subdomains only.
  const apOk = await quiet(() => sso.approveSsoSubdomainAction?.("East.Harbor.Example")) as any
  check("N17 POSITIVE a proven parent approves east.harbor.example by name: the provider's routed list becomes exactly [harbor.example, east.harbor.example]",
    apOk?.ok === true && apOk.connection?.subdomains?.some((s: Row) => s.domain === "east.harbor.example" && s.approved) &&
      JSON.stringify(puts().slice(-1)[0]?.body?.domains) === JSON.stringify(["harbor.example", "east.harbor.example"]), { apOk: apOk?.connection?.subdomains, put: puts().slice(-1)[0] })
  ssoUser("u-east", "bo@east.harbor.example", "prov-1", ENTITY1)
  W.invites.length = 0
  const cbEast = await callback("u-east")
  const probeEast = await quiet(() => sso.checkSsoDomainAction?.("bo@east.harbor.example")) as any
  check("N17 POSITIVE the approved subdomain signs in (probe true, callback admits)", probeEast?.ssoAvailable === true && pathOf(cbEast.location) === "/dashboard" && W.invites.length === 1, { probeEast, cbEast })
  for (const bad of ["evilharbor.example", "harbor.example.evil.test", "west.bayview.example", "harbor.example"]) {
    const r = await quiet(() => sso.approveSsoSubdomainAction?.(bad)) as any
    check(`N17 NEGATIVE approving ${bad} is refused (not a strict subdomain of the proven parent)`, r?.ok === false, r)
  }
  ssoUser("u-west", "cy@west.harbor.example", "prov-1", ENTITY1)
  W.invites.length = 0; W.signOuts.length = 0
  const probeWest = await quiet(() => sso.checkSsoDomainAction?.("cy@west.harbor.example")) as any
  const cbWest = await callback("u-west")
  check("N17 NEGATIVE a sibling subdomain nobody approved is not offered at login", probeWest?.ssoAvailable === false, probeWest)
  check("N17 NEGATIVE the callback REFUSES cy@west.harbor.example even through the proven provider: every session of that identity ended, invitation hook never runs, refusal audited",
    pathOf(cbWest.location) === "/login?sso=refused" && W.signOuts.length === 1 && (W.signOuts[0] as any)?.scope === "global" && W.invites.length === 0 && audits("sso_sign_in_refused").length >= 1 && cbWest.cookieCleared,
    { cbWest, signOuts: W.signOuts.length, invites: W.invites.length })
  const probeSuffix = await quiet(() => sso.checkSsoDomainAction?.("eve@evilharbor.example")) as any
  check("N17 NEGATIVE a name that merely ENDS with the proven domain's text is not it (no suffix matching)", probeSuffix?.ssoAvailable === false)

  // Issuer, audience, and another tenant's IdP.
  ssoUser("u-badiss", "ana@harbor.example", "prov-1", "https://evil-idp.example/entity")
  W.invites.length = 0
  const cbIss = await callback("u-badiss")
  check("N17 NEGATIVE an assertion whose issuer is not the pinned IdP entity is refused", pathOf(cbIss.location) === "/login?sso=refused" && W.invites.length === 0, cbIss)
  ssoUser("u-noiss", "ana@harbor.example", "prov-1", null)
  const cbNoIss = await callback("u-noiss")
  check("N17 NEGATIVE an SSO identity that carries no issuer at all is refused (fail closed)", pathOf(cbNoIss.location) === "/login?sso=refused", cbNoIss)
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://another-project.example.test"
  W.invites.length = 0
  const cbAud = await callback(UA)
  process.env.NEXT_PUBLIC_SUPABASE_URL = DB
  check("N17 NEGATIVE the audience pinned at registration must be THIS deployment's SP entity: on another project's audience the same sign-in is refused",
    pathOf(cbAud.location) === "/login?sso=refused" && W.invites.length === 0, cbAud)
  W.seat = owner(U2, T2)
  const t2held = await quiet(() => sso.configureSsoAction?.("east.harbor.example", META2)) as any
  const t2held2 = await quiet(() => sso.configureSsoAction?.("harbor.example", META2)) as any
  check("N17 NEGATIVE one tenant per identity domain: another workspace cannot claim T1's proven domain or the subdomain T1 approved",
    t2held?.ok === false && /another workspace/.test(t2held?.error ?? "") && t2held2?.ok === false && !connOf(T2), { t2held, t2held2 })
  const c2 = await quiet(() => sso.configureSsoAction?.("bayview.example", META2)) as any
  advance(20 * SEC)
  publish("_vipagents-sso.bayview.example", c2?.connection?.challenge?.recordValue ?? "missing")
  const v2 = await quiet(() => sso.verifySsoDomainAction?.()) as any
  ssoUser("u-cross", "ana@harbor.example", connOf(T2)?.supabase_sso_provider_id ?? "prov-2", ENTITY2)
  W.invites.length = 0
  const cbCross = await callback("u-cross")
  check("N17 NEGATIVE T2's own proven IdP asserting a T1 address (ana@harbor.example) is refused — the e-mail domain is not T2's",
    v2?.connection?.phase === "connected" && pathOf(cbCross.location) === "/login?sso=refused" && W.invites.length === 0, { t2: v2?.connection?.phase, cbCross })

  // Normalization: public suffixes, homographs, invisible characters (with a positive control).
  const val = (d: string) => (has(lib, "validateSsoEmailDomain") ? lib.validateSsoEmailDomain(d) : { ok: true })
  for (const ps of ["co.uk", "github.io", "com", "fl.us", "myshopify.com"]) {
    const r = await quiet(() => sso.configureSsoAction?.(ps, META2)) as any
    check(`N17 NEGATIVE the public suffix "${ps}" is refused as an identity domain (configure door)`, r?.ok === false && !conns().some((c) => c.email_domain === ps), r)
  }
  for (const [label, d] of [["Cyrillic а inside a Latin name", "hаrbor.example"], ["the same homograph in punycode", "xn--hrbor-4ve.example"],
    ["a whole-script Cyrillic look-alike", "ѕсоре.example"], ["an invisible zero-width space", "harbor​.example"]] as const) {
    const r = val(d) as any
    check(`N17 NEGATIVE ${label} is refused (${JSON.stringify(d)})`, r?.ok === false, r)
  }
  const munich = val("München.example") as any
  check("N17 POSITIVE CONTROL an honest internationalized name is accepted and normalized to its exact punycode FQDN", munich?.ok === true && munich.domain === "xn--mnchen-3ya.example", munich)
  const coUkOwn = val("harbor.co.uk") as any
  check("N17 POSITIVE CONTROL a registrable name under a public suffix is accepted (harbor.co.uk)", coUkOwn?.ok === true && coUkOwn.domain === "harbor.co.uk", coUkOwn)

  // Expired challenge; CNAME; copied value; demo; forged proof; agent seat; resolver injection.
  W.seat = owner(U5, T5)
  dnsZone("lagoon.example", [["ns1.lagoon-dns.example", "45.79.12.53"]])
  const c5 = await quiet(() => sso.configureSsoAction?.("lagoon.example", META5)) as any
  const oldValue = c5?.connection?.challenge?.recordValue ?? "missing"
  advance(8 * DAY)
  publish("_vipagents-sso.lagoon.example", oldValue)
  const qExp = dnsQueries()
  const v5 = await quiet(() => sso.verifySsoDomainAction?.()) as any
  check("N17 NEGATIVE an EXPIRED challenge is refused even though its record is published: a new value is issued, nothing registered, DNS not asked",
    v5?.ok === true && v5.connection?.domainProven === false && v5.connection?.challenge?.recordValue !== oldValue && dnsQueries() === qExp &&
      connOf(T5)?.status === "pending" && (connOf(T5)?.domain_proof?.checks ?? []).slice(-1)[0]?.outcome === "expired", v5?.connection)
  const newValue = v5?.connection?.challenge?.recordValue ?? "missing"
  delete W.txt["_vipagents-sso.lagoon.example"]
  W.cname["_vipagents-sso.lagoon.example"] = "proofs.someone-else.net" // a PUBLIC alias target: refused as an alias, not as an address
  advance(20 * SEC)
  const v5c = await quiet(() => sso.verifySsoDomainAction?.()) as any
  check("N17 NEGATIVE a challenge name that is an ALIAS (CNAME) into someone else's zone is refused", v5c?.connection?.domainProven === false && (connOf(T5)?.domain_proof?.checks ?? []).slice(-1)[0]?.outcome === "cname_refused", v5c?.connection)
  delete W.cname["_vipagents-sso.lagoon.example"]
  W.seat = owner(U2, T2)
  const c5b = await quiet(() => sso.verifySsoDomainAction?.()) as any
  void c5b
  W.seat = owner(U1, T1)
  const tokT1 = connOf(T1)?.domain_proof?.primary?.token
  W.seat = owner(U5, T5)
  publish("_vipagents-sso.lagoon.example", `vipagents-sso-verification=${tokT1}`)
  advance(20 * SEC)
  const v5copy = await quiet(() => sso.verifySsoDomainAction?.()) as any
  check("N17 NEGATIVE another tenant's value copied onto this name proves nothing (the value is per tenant and per challenge)", v5copy?.connection?.domainProven === false && posts().length === 2, { v: v5copy?.connection?.domainProven, posts: posts().length })
  publish("_vipagents-sso.lagoon.example", newValue)
  advance(20 * SEC)
  const v5ok = await quiet(() => sso.verifySsoDomainAction?.()) as any
  check("N17 POSITIVE CONTROL the same tenant's CURRENT value then proves it (so the refusals above were the rule, not a broken resolver)", v5ok?.connection?.phase === "connected", v5ok?.connection)
  W.seat = owner(UD, TD)
  const demo = await quiet(() => sso.configureSsoAction?.("demo-brokerage.example", META1)) as any
  check("N17 NEGATIVE a demo workspace never gets live SSO (refused in words, nothing saved)", demo?.ok === false && !connOf(TD), demo)
  W.seat = agentSeat(UA, T1)
  const qAgent = dnsQueries()
  const agentTry = await quiet(() => sso.verifySsoDomainAction?.()) as any
  check("N17 NEGATIVE an agent seat cannot run a domain check (refused before any DNS query)", agentTry?.ok === false && dnsQueries() === qAgent, agentTry)
  // Forged proof: a row whose document says verified, with no matching evidence.
  W.mem!.tables.tenant_sso_connections.push({ id: "c-forged", brokerage_id: T3, email_domain: "forged.example", provider_type: "saml", supabase_sso_provider_id: "prov-forged",
    metadata_url: META2, status: "active", error_detail: null, created_by: null, created_at: "2029-01-01T00:00:00.000Z", updated_at: "2029-01-01T00:00:00.000Z", activated_at: "2029-01-01T00:00:00.000Z",
    domain_proof: { v: 1, primary: { fqdn: "forged.example", token: "t", issued_at: new Date(CLOCK).toISOString(), expires_at: new Date(CLOCK + DAY).toISOString(), status: "verified",
      verified_at: new Date(CLOCK).toISOString(), last_checked_at: new Date(CLOCK).toISOString(), last_verified_at: new Date(CLOCK).toISOString(), authoritative_ns: ["ns1.forged.example"],
      registered: { provider_id: "prov-forged", idp_entity_id: ENTITY2, sp_entity_id: SP_ENTITY, at: new Date(CLOCK).toISOString() } }, subdomains: [], quarantine: null, checks: [] } })
  ssoUser("u-forged", "fo@forged.example", "prov-forged", ENTITY2)
  const pForged = await quiet(() => sso.checkSsoDomainAction?.("fo@forged.example")) as any
  const cbForged = await callback("u-forged")
  check("N17 NEGATIVE a document that merely SAYS verified (no stored check matching its token) proves nothing: not offered, refused at the callback",
    pForged?.ssoAvailable === false && pathOf(cbForged.location) === "/login?sso=refused", { pForged, cbForged })

  // The resolver: the production one is the only one the doors reach.
  W.seat = owner(U1, T1)
  let fakeCalls = 0
  const fake = { lookupChallenge: async () => { fakeCalls++; return { ok: true, recordName: "x", zone: "x", authoritativeNs: ["x"], servedBy: "x", txt: [], cname: null, hostCname: null } } }
  advance(20 * SEC)
  const qInj = dnsQueries()
  await quiet(() => (sso.verifySsoDomainAction as any)?.(fake))
  check("N17 RESOLVER a resolver passed by a caller is IGNORED by the door (0 calls) — the check went through the production resolver to the stubbed DNS",
    has(sso, "verifySsoDomainAction") && fakeCalls === 0 && dnsQueries() > qInj, { fakeCalls, queries: dnsQueries() - qInj })
  {
    const seamProof = { v: 1, primary: { fqdn: "seam.example", token: "tok", issued_at: new Date(CLOCK).toISOString(), expires_at: new Date(CLOCK + DAY).toISOString(), status: "pending",
      verified_at: null, last_checked_at: null, last_verified_at: null, authoritative_ns: [], registered: null }, subdomains: [], quarantine: null, checks: [] }
    const qSeam = dnsQueries()
    const injected = { lookupChallenge: async (f: string) => ({ ok: true, recordName: `_vipagents-sso.${f}`, zone: f, authoritativeNs: ["ns.seam.example"], servedBy: "ns.seam.example", txt: ["vipagents-sso-verification=tok"], cname: null, hostCname: null }) }
    const r = has(lib, "runSsoDomainCheck") ? await lib.runSsoDomainCheck(seamProof, injected, CLOCK) : null
    check("N17 RESOLVER the seam takes an injected resolver (an in-memory one proves 'seam.example' here) and the stubbed DNS saw nothing",
      r?.outcome === "verified" && r?.proof?.primary?.status === "verified" && dnsQueries() === qSeam, r?.outcome)
  }
  {
    const route = code("app/auth/callback/route.ts"), act = code("app/actions/tenant-sso.ts")
    const admitCalls = [...route.matchAll(/admitSsoSession\(([^)]*)\)/g)].map((m) => m[1])
    const checkCalls = [...act.matchAll(/runSsoDomainCheck\(([^)]*)\)/g)].map((m) => m[1])
    check("N17 RESOLVER (source, comments and strings blanked) every admission in the route and every check in the actions passes productionSsoDnsResolver",
      admitCalls.length >= 1 && checkCalls.length >= 1 && [...admitCalls, ...checkCalls].every((a) => /\bproductionSsoDnsResolver\b/.test(a)), { admitCalls, checkCalls })
    // The static import closure of the three doors (static, re-export and dynamic imports, `@/` and relative), and which modules in
    // it import a DNS module. Reachable is what this walk can see from the doors, not what happens to load in this process.
    const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g
    const DNS_RE = /^(?:node:)?dns(?:\/promises)?$/
    const fileOf = (spec: string, fromRel: string): string | null => {
      const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? join(fromRel, "..", spec) : null
      if (base === null) return null
      const p = aliasPath(base)
      return p ? p.slice(ROOT.length + 1) : null
    }
    const closureOf = (entries: string[]) => {
      const closure = new Set<string>(), dnsIn: string[] = []
      const queue = entries.filter((f) => existsSync(join(ROOT, f)))
      while (queue.length) {
        const f = queue.shift()!
        if (closure.has(f)) continue
        closure.add(f)
        for (const m of stripComments(read(f)).matchAll(IMPORT_RE)) {
          if (DNS_RE.test(m[1])) { if (!dnsIn.includes(f)) dnsIn.push(f); continue }
          const t = fileOf(m[1], f)
          if (t && /\.(ts|tsx|js|mjs)$/.test(t) && !closure.has(t)) queue.push(t)
        }
      }
      return { closure, dnsIn }
    }
    const doors = closureOf(["app/auth/callback/route.ts", "app/actions/tenant-sso.ts", "app/login/page.tsx"])
    const own = closureOf(["lib/platform/tenant-sso.ts"])
    check(`N17 RESOLVER the production resolver's own module pulls in no other DNS user: in lib/platform/tenant-sso.ts's import closure (${own.closure.size} modules) the only DNS importer is itself`,
      own.closure.size >= 1 && JSON.stringify(own.dnsIn) === JSON.stringify(["lib/platform/tenant-sso.ts"]), own.dnsIn)
    const seam = [...doors.closure].filter((f) => /\blookupChallenge\b/.test(code(f)))
    const callers = [...doors.closure].filter((f) => /\b(?:admitSsoSession|runSsoDomainCheck)\s*\(/.test(code(f))).sort()
    check(`N17 RESOLVER in the doors' static import closure (${doors.closure.size} modules) the resolver seam (lookupChallenge) is defined ONLY in lib/platform/tenant-sso.ts, and only the route, the actions and that module call the admission or the check`,
      doors.closure.size > 3 && JSON.stringify(seam) === JSON.stringify(["lib/platform/tenant-sso.ts"]) &&
        JSON.stringify(callers) === JSON.stringify(["app/actions/tenant-sso.ts", "app/auth/callback/route.ts", "lib/platform/tenant-sso.ts"]), { seam, callers })
    console.log(`    (information: other DNS importers in the doors' closure, none of which implements the SSO seam: ${doors.dnsIn.filter((f) => f !== "lib/platform/tenant-sso.ts").join(", ") || "none"})`)
    const specimen = stripComments(`// import { promises } from "node:dns"\nimport { promises as dns } from "node:dns"\nconst r = await import("dns/promises")`)
    const seen = [...specimen.matchAll(IMPORT_RE)].map((m) => m[1]).filter((s) => DNS_RE.test(s))
    check("N17 RESOLVER POSITIVE CONTROL the closure walk sees a static and a dynamic DNS import and ignores a commented one", seen.length === 2, seen)
    const rootHref = pathToFileURL(ROOT).href + "/"
    const loaded = [...new Set(W.dnsImporters.filter((u) => u.startsWith(rootHref)).map((u) => u.slice(rootHref.length)).filter((f) => /^(?:app|lib)\//.test(f)))]
    check("N17 RESOLVER at run time, the only product module that asked the loader for DNS while every door above ran is lib/platform/tenant-sso.ts",
      loaded.length === 1 && loaded[0] === "lib/platform/tenant-sso.ts", loaded)
  }

  // Freshness at the callback: a change of control lapses the proof, detaches the provider, refuses.
  advance(25 * HOUR)
  W.zones["harbor.example"] = ["ns1.new-owner-dns.example"]
  W.hosts["ns1.new-owner-dns.example"] = "45.79.19.99"
  const delBefore = deletes().length
  W.invites.length = 0; W.signOuts.length = 0
  const cbNs = await callback(UA)
  const rowNs = connOf(T1)
  check("N17 NEGATIVE after the recheck window the callback re-checks DNS: the zone's name servers changed (change of control) → refused, provider DETACHED, row pending, value ROTATED",
    pathOf(cbNs.location) === "/login?sso=refused" && W.invites.length === 0 && deletes().length === delBefore + 1 && rowNs?.status === "pending" && !rowNs?.supabase_sso_provider_id &&
      rowNs?.domain_proof?.primary?.token !== tokT1 && (rowNs?.domain_proof?.checks ?? []).slice(-1)[0]?.outcome === "ns_changed", { cbNs, row: { status: rowNs?.status, provider: rowNs?.supabase_sso_provider_id } })
  check("N17 the recheck at the callback went through the production resolver to the NEW authoritative server",
    W.dnsLog.some((d) => d.op === "setServers" && JSON.stringify(d.servers) === JSON.stringify(["45.79.19.99"])))
  const pNs = await quiet(() => sso.checkSsoDomainAction?.("ana@harbor.example")) as any
  check("N17 NEGATIVE after the lapse the login page no longer offers SSO for the domain", pNs?.ssoAvailable === false, pNs)
  // A transient DNS failure inside the proof's max age does not lock a proven tenant out (and is recorded).
  advance(25 * HOUR)
  W.dnsDown = true
  ssoUser("u-bay", "dee@bayview.example", connOf(T2)?.supabase_sso_provider_id ?? "prov-2", ENTITY2)
  W.invites.length = 0
  const cbDown = await callback("u-bay")
  W.dnsDown = false
  check("N17 POSITIVE CONTROL a DNS outage at the recheck, within the proof's 7-day age, still admits the proven tenant and records lookup_failed",
    pathOf(cbDown.location) === "/dashboard" && (connOf(T2)?.domain_proof?.checks ?? []).slice(-1)[0]?.outcome === "lookup_failed", { cbDown })
  W.authUsers["u-magic"] = { id: "u-magic", email: "mo@harbor.example", app_metadata: { provider: "email" }, identities: [{ provider: "email", identity_data: { email: "mo@harbor.example" } }] }
  W.invites.length = 0; W.signOuts.length = 0
  const cbMagic = await callback("u-magic")
  check("N17 POSITIVE CONTROL a magic-link sign-in on the same domain is untouched by the admission (no SSO identity): admitted, invitation hook runs",
    pathOf(cbMagic.location) === "/dashboard" && W.invites.length === 1 && W.signOuts.length === 0, cbMagic)
  W.callbackUser = "u-ghost"
  W.invites.length = 0; W.signOuts.length = 0
  const cbGhost = await callback("u-ghost")
  check("N17 NEGATIVE fail closed: when the signed-in identity cannot be read, THIS session is ended (only this one: nothing is known against the others) and nothing trusts its e-mail",
    pathOf(cbGhost.location) === "/login?message=error" && W.signOuts.length === 1 && (W.signOuts[0] as any)?.scope === "local" && W.invites.length === 0, { cbGhost, signOuts: W.signOuts })
  for (const [nx, want] of [["//evil.example/x", "/dashboard"], ["/\\evil.example", "/dashboard"], ["/dashboard/onboarding", "/dashboard/onboarding"]] as const) {
    const r = await callback("u-magic", nx)
    check(`ROUTE the callback's next=${JSON.stringify(nx)} lands on ${want} on this origin (no open redirect)`, pathOf(r.location) === want, r.location)
  }

  // ════ G159-N17 — NO QUESTION TO AN ADDRESS OFF THE PUBLIC INTERNET ══════════════════════════════════════════════════════
  section("G159-N17 — the resolver never sends a query to, or follows an alias into, an address that is not on the public Internet")
  {
    // The one public-address test, pure (no DNS here: these are literals).
    const net = await load("lib/net/public-address.ts")
    const hasNet = typeof net?.isPublicIpAddress === "function" && typeof net?.isPublicHostName === "function" && typeof net?.isIpv4MappedIpv6 === "function"
    const pub = (ip: string) => (hasNet ? net.isPublicIpAddress(ip) === true : true)
    const INWARD: Array<[string, string]> = [
      ["RFC 1918 10/8", "10.0.0.53"], ["RFC 1918 172.16/12", "172.16.0.1"], ["RFC 1918 192.168/16", "192.168.1.1"], ["loopback", "127.0.0.1"],
      ["unspecified", "0.0.0.0"], ["link-local", "169.254.10.10"], ["cloud metadata", "169.254.169.254"], ["CGNAT", "100.64.0.1"],
      ["IPv6 loopback", "::1"], ["IPv6 unspecified", "::"], ["IPv6 link-local", "fe80::1"], ["IPv6 unique-local", "fc00::1"],
      ["EC2 IPv6 metadata", "fd00:ec2::254"], ["IPv4-mapped loopback", "::ffff:127.0.0.1"], ["IPv4-mapped metadata, hex spelling", "::ffff:a9fe:a9fe"],
      ["IPv4-mapped private, long spelling", "0:0:0:0:0:ffff:0a00:0001"], ["NAT64 of loopback", "64:ff9b::7f00:1"], ["6to4 of a private address", "2002:a00:1::1"],
      ["a name, not an address", "ns1.reef-dns.example"],
    ]
    const wrongly = INWARD.filter(([, ip]) => pub(ip))
    check(`N17 NEGATIVE lib/net/public-address.ts isPublicIpAddress refuses every inward class (${INWARD.length}: private, loopback, link-local, cloud metadata, CGNAT, unique-local, IPv4-mapped in every spelling, NAT64, 6to4)`,
      hasNet && wrongly.length === 0, wrongly)
    const PUBLIC = ["45.79.10.53", "8.8.8.8", "2606:4700:4700::1111", "2001:4860:4860::8888"]
    check("N17 POSITIVE CONTROL the same test accepts public IPv4 and IPv6 addresses", hasNet && PUBLIC.every(pub), PUBLIC.filter((ip) => !pub(ip)))
    check("N17 isIpv4MappedIpv6 names the disguise in every spelling (and nothing else), so the resolver can refuse a mapped AAAA answer even of a public IPv4",
      hasNet && ["::ffff:8.8.8.8", "::ffff:0808:0808", "0:0:0:0:0:ffff:808:808"].every((ip) => net.isIpv4MappedIpv6(ip) === true) &&
        ["8.8.8.8", "2606:4700:4700::1111", "::1", "64:ff9b::808:808"].every((ip) => net.isIpv4MappedIpv6(ip) === false))
    check("N17 isPublicHostName refuses an internal name or a non-public literal as an alias target, and accepts a public one",
      hasNet && ["metadata.google.internal", "localhost", "printer.corp", "10.0.0.5", "fd00:ec2::254", "[::1]"].every((h) => net.isPublicHostName(h) === false) &&
        ["proofs.someone-else.net", "8.8.8.8"].every((h) => net.isPublicHostName(h) === true))
    const leaf = stripComments(read("lib/net/public-address.ts"))
    const leafImports = [...leaf.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g)].map((m) => m[1])
    check("N17 the public-address module is a dependency-free leaf (its only import is node:net)", !!leaf && JSON.stringify(leafImports) === JSON.stringify(["node:net"]), leafImports)
    const cap = stripComments(read("lib/assets/screenshot-capture.ts"))
    check("N17 screenshot-capture imports the moved test and re-exports isPublicIpAddress (its callers are unchanged) and no longer defines its own",
      /import\s*\{[^}]*\bisPublicIpAddress\b[^}]*\}\s*from\s*["']@\/lib\/net\/public-address["']/.test(cap) && /export\s*\{\s*isPublicIpAddress\s*\}/.test(cap) &&
        !/function\s+isPublicIpAddress\b/.test(cap) && !/NON_PUBLIC_NAME_SUFFIXES\s*=/.test(cap))

    // Through the door: the settings card's Verify, the production resolver, the counted DNS stub.
    W.seat = owner(U6, T6)
    const NS = "ns1.reef-dns.example", NS2 = "ns2.reef-dns.example", PUB4 = "45.79.14.53", PUB6 = "2606:4700:4700::1111"
    const nsWorld = (entries: Array<[string, string | null, string | null]>) => {
      W.zones["reef.example"] = entries.map(([h]) => h)
      for (const [h, v4, v6] of entries) { if (v4) W.hosts[h] = v4; else delete W.hosts[h]; if (v6) W.hosts6[h] = v6; else delete W.hosts6[h] }
    }
    nsWorld([[NS, PUB4, null]])
    const c6 = await quiet(() => sso.configureSsoAction?.("reef.example", META6)) as any
    publish("_vipagents-sso.reef.example", c6?.connection?.challenge?.recordValue ?? "missing")
    const lastCheck = () => (connOf(T6)?.domain_proof?.checks ?? []).slice(-1)[0]
    const CASES: Array<[string, Array<[string, string | null, string | null]>, string]> = [
      ["a private name-server address (A 10.0.0.53)", [[NS, "10.0.0.53", null]], "10.0.0.53"],
      ["the cloud metadata address (A 169.254.169.254)", [[NS, "169.254.169.254", null]], "169.254.169.254"],
      ["a CGNAT address (A 100.64.0.53)", [[NS, "100.64.0.53", null]], "100.64.0.53"],
      ["a loopback address (A 127.0.0.1)", [[NS, "127.0.0.1", null]], "127.0.0.1"],
      ["the EC2 IPv6 metadata address (AAAA fd00:ec2::254)", [[NS, null, "fd00:ec2::254"]], "fd00:ec2::254"],
      ["a unique-local IPv6 address (AAAA fc00::53)", [[NS, null, "fc00::53"]], "fc00::53"],
      ["a link-local IPv6 address (AAAA fe80::53)", [[NS, null, "fe80::53"]], "fe80::53"],
      ["an IPv4-mapped loopback (AAAA ::ffff:127.0.0.1)", [[NS, null, "::ffff:127.0.0.1"]], "::ffff:127.0.0.1"],
      ["an IPv4-mapped PUBLIC address (AAAA ::ffff:45.79.14.53 — the disguise itself is refused)", [[NS, null, "::ffff:45.79.14.53"]], "::ffff:45.79.14.53"],
      ["one public and one private name server (the public sibling is not asked either)", [[NS, PUB4, null], [NS2, null, "fd00:ec2::254"]], "fd00:ec2::254"],
    ]
    for (const [label, entries, bad] of CASES) {
      nsWorld(entries)
      advance(20 * SEC)
      const from = W.dnsLog.length, postsBefore = posts().length
      const v = await quiet(() => sso.verifySsoDomainAction?.()) as any
      const slice = W.dnsLog.slice(from)
      const asked = slice.filter((d) => d.op === "setServers" || d.op === "resolveTxt" || d.op === "resolveCname")
      const ev = lastCheck()
      check(`N17 NEGATIVE ${label}: refused (fail closed) in plain words, nothing proven or registered, and NO query was sent to any of the zone's name servers`,
        v?.ok === true && v.connection?.domainProven === false && connOf(T6)?.status === "pending" && posts().length === postsBefore &&
          ev?.outcome === "address_refused" && String(ev?.error ?? "").includes(bad) && /not on the public Internet/.test(v?.message ?? "") &&
          /not on the public Internet/.test(connOf(T6)?.error_detail ?? "") && asked.length === 0 &&
          slice.some((d) => (d.op === "resolve4" || d.op === "resolve6") && d.name === NS),
        { outcome: ev?.outcome, error: ev?.error, message: v?.message, asked })
    }
    nsWorld([[NS, PUB4, null]])
    for (const [label, name, target] of [
      ["the challenge name is an alias of a cloud-internal name", "_vipagents-sso.reef.example", "metadata.google.internal"],
      ["the domain itself is an alias of an internal host", "reef.example", "localhost"],
      ["the challenge name is an alias whose target is a private address", "_vipagents-sso.reef.example", "10.0.0.5"],
    ] as const) {
      W.cname[name] = target
      advance(20 * SEC)
      const from = W.dnsLog.length
      const v = await quiet(() => sso.verifySsoDomainAction?.()) as any
      delete W.cname[name]
      const slice = W.dnsLog.slice(from)
      const ev = lastCheck()
      check(`N17 NEGATIVE ${label} (${target}): refused as off the public Internet, the alias is NOT followed (no query names it), nothing proven`,
        v?.connection?.domainProven === false && ev?.outcome === "address_refused" && String(ev?.error ?? "").includes(target) &&
          !slice.some((d) => d.name === target) && !slice.some((d) => d.op === "resolveTxt"), { outcome: ev?.outcome, error: ev?.error })
    }
    advance(20 * SEC)
    const postsOk = posts().length
    const vOk = await quiet(() => sso.verifySsoDomainAction?.()) as any
    check(`N17 POSITIVE CONTROL the same zone on a PUBLIC name-server address proves the domain (so the refusals above were the address rule, not a broken resolver): asked of ${PUB4}, connected, one registration`,
      vOk?.connection?.phase === "connected" && lastCheck()?.outcome === "verified" && posts().length === postsOk + 1 &&
        W.dnsLog.some((d) => d.op === "setServers" && JSON.stringify(d.servers) === JSON.stringify([PUB4])), { phase: vOk?.connection?.phase, outcome: lastCheck()?.outcome })
    nsWorld([[NS, null, PUB6]])
    advance(20 * SEC)
    const vOk6 = await quiet(() => sso.verifySsoDomainAction?.()) as any
    check(`N17 POSITIVE CONTROL a PUBLIC IPv6-only name server (AAAA ${PUB6}) is asked, and the proof holds`,
      vOk6?.connection?.phase === "connected" && lastCheck()?.outcome === "verified" && W.dnsLog.some((d) => d.op === "setServers" && JSON.stringify(d.servers) === JSON.stringify([PUB6])),
      { phase: vOk6?.connection?.phase, outcome: lastCheck()?.outcome })
    ssoUser("u-reef", "rae@reef.example", connOf(T6)?.supabase_sso_provider_id ?? "prov-none", ENTITY6)
    W.invites.length = 0; W.signOuts.length = 0
    const cbReef = await callback("u-reef")
    advance(25 * HOUR)
    nsWorld([[NS, "169.254.169.254", null]])
    const delBefore6 = deletes().length, fromCb = W.dnsLog.length
    W.invites.length = 0; W.signOuts.length = 0
    const cbMeta = await callback("u-reef")
    const r6 = connOf(T6)
    check("N17 NEGATIVE at the callback's re-check (inside the proof's 7-day age, where an outage would still admit), a name server now at the metadata address is refused AT ONCE: sign-in refused, provider DETACHED, row pending, nothing sent there",
      pathOf(cbReef.location) === "/dashboard" && pathOf(cbMeta.location) === "/login?sso=refused" && W.invites.length === 0 && deletes().length === delBefore6 + 1 &&
        r6?.status === "pending" && !r6?.supabase_sso_provider_id && lastCheck()?.outcome === "address_refused" &&
        !W.dnsLog.slice(fromCb).some((d) => d.op === "setServers" || d.op === "resolveTxt" || d.op === "resolveCname"),
      { cbReef: cbReef.location, cbMeta: cbMeta.location, status: r6?.status, outcome: lastCheck()?.outcome })
  }

  // ════ G159-N19 — LEGACY QUARANTINE ═══════════════════════════════════════════════════════════════════════════════════════
  section("G159-N19 (SSO) — a legacy connection never proven stops working without being deleted, and is re-proven from the card")
  dnsZone("legacy.example", [["ns1.legacy-dns.example", "45.79.13.80"]])
  providers.set("legacy-prov", { id: "legacy-prov", saml: { entity_id: ENTITY4, metadata_url: META4 }, domains: ["legacy.example"] })
  W.mem!.tables.tenant_sso_connections.push({ id: "c-legacy", brokerage_id: T4, email_domain: "legacy.example", provider_type: "saml", supabase_sso_provider_id: "legacy-prov",
    metadata_url: META4, status: "active", error_detail: null, created_by: U4, created_at: "2029-06-01T00:00:00.000Z", updated_at: "2029-06-01T00:00:00.000Z", activated_at: "2029-06-01T00:00:00.000Z", domain_proof: null })
  const nConns = conns().length
  W.seat = owner(U4, T4)
  const lp = await quiet(() => sso.getSsoPanel?.()) as any
  check("N19 the card shows the legacy ACTIVE row as quarantined (paused for re-proof), not as connected",
    lp?.panel?.connection?.phase === "quarantined" && lp.panel.connection.quarantined === true && lp.panel.connection.domainProven === false, lp?.panel?.connection)
  const lProbe = await quiet(() => sso.checkSsoDomainAction?.("pat@legacy.example")) as any
  ssoUser("u-legacy", "pat@legacy.example", "legacy-prov", ENTITY4)
  W.invites.length = 0; W.signOuts.length = 0
  const lcb = await callback("u-legacy")
  check("N19 NEGATIVE the legacy connection stops working: not offered at login, and its sign-in is refused at the callback (session ended, invitation hook not run)",
    lProbe?.ssoAvailable === false && pathOf(lcb.location) === "/login?sso=refused" && W.signOuts.length === 1 && W.invites.length === 0, { lProbe, lcb })
  const legacyBefore = JSON.stringify(W.mem!.tables.tenant_sso_connections.find((r: Row) => r.id === "c-legacy"))
  const lApprove = await quiet(() => sso.approveSsoSubdomainAction?.("east.legacy.example")) as any
  const lRevoke = await quiet(() => sso.revokeSsoSubdomainAction?.("east.legacy.example")) as any
  check("N19 NEGATIVE a legacy row (no proof at all) cannot approve or revoke a subdomain — refused in words, not a crash, row unchanged",
    lApprove?.ok === false && typeof lApprove.error === "string" && !lApprove.threw && lRevoke?.ok === false && typeof lRevoke.error === "string" && !lRevoke.threw &&
      JSON.stringify(W.mem!.tables.tenant_sso_connections.find((r: Row) => r.id === "c-legacy")) === legacyBefore, { lApprove, lRevoke })
  const postsBefore = posts().length
  const ls = await quiet(() => sso.checkSsoStatusAction?.()) as any
  const lrow = W.mem!.tables.tenant_sso_connections.find((r: Row) => r.id === "c-legacy")
  check("N19 NEGATIVE Check status NEVER re-activates a legacy row (the provider still answers, yet the row is not active, nothing is registered)",
    ls?.ok === true && lrow?.status !== "active" && ls.connection?.phase === "quarantined" && posts().length === postsBefore, { phase: ls?.connection?.phase, status: lrow?.status })
  check("N19 the quarantine is RECORDED, not a deletion: the row and its provider are kept, the legacy state is saved, a fresh challenge is issued, an audit row says so",
    conns().length === nConns && lrow?.supabase_sso_provider_id === "legacy-prov" && providers.has("legacy-prov") && deletes("legacy-prov").length === 0 &&
      lrow?.domain_proof?.quarantine?.reason === "legacy_unproven" && lrow?.domain_proof?.quarantine?.legacy?.status === "active" &&
      lrow?.domain_proof?.quarantine?.legacy?.provider_id === "legacy-prov" && ls.connection?.challenge?.recordName === "_vipagents-sso.legacy.example" &&
      audits("sso_connection_quarantined").length === 1, { quarantine: lrow?.domain_proof?.quarantine })
  check("N19 the card tells the broker how to re-prove it, in words (publish the TXT record, press Verify)", /Publish the TXT record shown and press Verify/.test(lrow?.error_detail ?? ""), lrow?.error_detail)
  advance(20 * SEC)
  const lv0 = await quiet(() => sso.verifySsoDomainAction?.()) as any
  check("N19 NEGATIVE Verify without the record leaves it quarantined", lv0?.connection?.phase === "quarantined" && W.mem!.tables.tenant_sso_connections.find((r: Row) => r.id === "c-legacy")?.status !== "active", lv0?.connection?.phase)
  publish("_vipagents-sso.legacy.example", ls?.connection?.challenge?.recordValue ?? "missing")
  advance(20 * SEC)
  const putsBefore = puts().length
  const lv1 = await quiet(() => sso.verifySsoDomainAction?.()) as any
  const lrow1 = W.mem!.tables.tenant_sso_connections.find((r: Row) => r.id === "c-legacy")
  check("N19 POSITIVE re-proof: the published record re-activates it, ADOPTING its own provider (no new registration, routed list set to the proven domain), issuer and audience pinned",
    lv1?.connection?.phase === "connected" && lrow1?.status === "active" && lrow1?.supabase_sso_provider_id === "legacy-prov" && posts().length === postsBefore &&
      puts().length === putsBefore + 1 && JSON.stringify(puts().slice(-1)[0]?.body?.domains) === JSON.stringify(["legacy.example"]) &&
      lrow1?.domain_proof?.primary?.registered?.idp_entity_id === ENTITY4, { phase: lv1?.connection?.phase, status: lrow1?.status })
  check("N19 the quarantine record is released, not erased (history kept)", !!lrow1?.domain_proof?.quarantine?.released_at && lrow1?.domain_proof?.quarantine?.legacy?.provider_id === "legacy-prov")
  W.invites.length = 0; W.signOuts.length = 0
  const lcb2 = await callback("u-legacy")
  check("N19 POSITIVE the same user now signs in through the adopted provider (identity kept)", pathOf(lcb2.location) === "/dashboard" && W.invites.length === 1 && W.signOuts.length === 0, lcb2)

  // ════ PACKETS AND THE REGISTER ═══════════════════════════════════════════════════════════════════════════════════════════
  section("PACKETS — m1404 and m1405 are owner packets, judged by STATE (NOT APPLIED, or the owner's stamp once applied); the proof column is read and written by exactly two exported functions")
  const migs = existsSync(join(ROOT, "supabase/migrations")) ? readdirSync(join(ROOT, "supabase/migrations")) : []
  const p1404 = migs.find((f) => /^m1404-.*\.sql$/.test(f)), p1405 = migs.find((f) => /^m1405-.*\.sql$/.test(f))
  const s1404 = p1404 ? read(`supabase/migrations/${p1404}`) : "", s1405 = p1405 ? read(`supabase/migrations/${p1405}`) : ""
  // By STATE, never pinned to the NOT APPLIED header (that pin goes red when the integrator stamps the packet — CLAUDE.md §2).
  const CACHES = schemaCaches(ROOT)
  const st1404 = stagedCacheProblems(s1404, CACHES), st1405 = stagedCacheProblems(s1405, CACHES)
  check(`m1404 and m1405 exist, their first lines are admitted (m1404 ${st1404.state ?? "neither"}, m1405 ${st1405.state ?? "neither"}: the NOT APPLIED header or the owner's stamp, packet-register stagedState) and line 2 names round Y, lane Y7B`,
    !!p1404 && !!p1405 && stagedState(s1404) !== null && stagedState(s1405) !== null && /lane Y7B/.test(s1404.split("\n")[1] ?? "") && /lane Y7B/.test(s1405.split("\n")[1] ?? ""), { p1404, p1405 })
  const exec = (s: string) => s.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n")
  check("m1404 adds tenant_sso_connections.domain_proof, makes the domain unique among PROVEN domains only, and refuses browser writes",
    /ALTER\s+TABLE\s+public\.tenant_sso_connections\s+ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+domain_proof\s+jsonb/i.test(exec(s1404)) &&
      /CREATE\s+UNIQUE\s+INDEX[\s\S]{0,200}WHERE\s+\(\(domain_proof\s*->\s*'primary'\)\s*->>\s*'status'\)\s*=\s*'verified'/i.test(exec(s1404)) &&
      /current_user\s+IN\s+\('anon',\s*'authenticated'\)/i.test(exec(s1404)))
  check("m1405 quarantines WITHOUT deleting a connection (no DELETE of tenant_sso_connections; the provider id is kept) and carries BEFORE, AFTER (positive and negative) and ROLLBACK",
    !!s1405 && !/DELETE\s+FROM\s+(?:public\.)?tenant_sso_connections/i.test(exec(s1405)) && !/supabase_sso_provider_id\s*=/i.test(exec(s1405).replace(/WHERE[\s\S]*$/m, "")) &&
      /BEFORE readback/.test(s1405) && /POSITIVE/.test(s1405) && /NEGATIVE/.test(s1405) && /ROLLBACK/.test(s1405) && /'legacy_unproven'/.test(exec(s1405)))
  check("POSITIVE CONTROL the no-delete rule catches a specimen that deletes a connection", /DELETE\s+FROM\s+(?:public\.)?tenant_sso_connections/i.test("DELETE FROM public.tenant_sso_connections WHERE status = 'active';"))
  check("no line but the first claims either packet ran (only the owner's stamp, on line 1, may)", !!s1404 && !!s1405 && !bodyClaimsApplied(s1404).length && !bodyClaimsApplied(s1405).length)
  check(`m1404 by state — UNAPPLIED: domain_proof is in no cache (Y7B-P1 / Y7B-P2 above prove the reader and writer relay its absence) · STAMPED: it is in the regenerated scripts/schema-snapshot.ts (and m1405, which creates nothing a cache records, is admitted)`,
    st1404.state !== null && st1404.cacheable === 1 && st1404.problems.length === 0 && st1405.state !== null && st1405.problems.length === 0, { m1404: st1404, m1405: st1405 })
  const stateJudge = (c: string, k: typeof CACHES) => [...stagedCacheProblems(c, k).problems, ...bodyClaimsApplied(c)]
  const c1404 = twoStateControl(s1404, CACHES, stateJudge), c1405 = twoStateControl(s1405, CACHES, stateJudge)
  check("POSITIVE CONTROL (both states) the rule admits m1404 and m1405 headed NOT APPLIED before the apply and stamped after the regeneration, refuses m1404 against the crossed caches, and refuses every near-miss head",
    c1404.length === 0 && c1405.length === 0, [...c1404, ...c1405])
  check("POSITIVE CONTROL a body line claiming APPLIED LIVE is caught even under the stamp", bodyClaimsApplied(`-- OWNER APPROVED AND APPLIED 2026-12-15 via x\n-- APPLIED LIVE 2026-12-15`).length === 1)
  const COL = [{ table: "tenant_sso_connections", column: "domain_proof" }]
  const created = new Map([["tenant_sso_connections.domain_proof", p1404 ?? "m1404"]])
  const libUses = pendingUsesIn("lib/platform/tenant-sso.ts", read("lib/platform/tenant-sso.ts"), COL, new Set(), created).uses
  const keys = [...new Set(libUses.map((u) => `${u.fn}·${u.access}·${u.exported}`))].sort()
  check("REGISTER the proof column is used in exactly two places: readSsoConnections (read) and writeSsoDomainProof (write), both exported",
    JSON.stringify(keys) === JSON.stringify(["readSsoConnections·read·true", "writeSsoDomainProof·write·true"]), keys)
  const doorUses = ["app/actions/tenant-sso.ts", "app/auth/callback/route.ts", "app/settings/users/sso-connection-card.tsx", "app/login/page.tsx"]
    .flatMap((f) => pendingUsesIn(f, read(f), COL, new Set(), created).uses)
  check("REGISTER no door names the column directly (they go through the reader and the writer)", doorUses.length === 0, doorUses)
  const spec = pendingUsesIn("lib/spec.ts", `async function sneak(svc: any) { await svc.from("tenant_sso_connections").update({ domain_proof: {} }).eq("id", "x") }`, COL, new Set(), created).uses
  check("REGISTER POSITIVE CONTROL the finder sees a direct, unexported write of the column", spec.length === 1 && spec[0].access === "write" && spec[0].exported === false, spec)
  const doc = read("docs/operations/WAVE159-OWNER-SQL-PACKETS.md")
  // The two register rows exist only while m1404 is unapplied: packet-register rule 4 refuses a row under a stamped packet, and rule 2
  // calls it stale once the column is cached. So the rows are present UNAPPLIED and gone STAMPED — the rule, never the waypoint.
  const rowP1 = doc.includes("Y7B-P1 readSsoConnections relays the absent domain_proof column"), rowP2 = doc.includes("Y7B-P2 writeSsoDomainProof relays the absent domain_proof column")
  check(`REGISTER the packets document has both sections; m1404 ${st1404.state ?? "neither"} — UNAPPLIED: the two register rows sit under it · STAMPED: neither row remains`,
    !!p1404 && !!p1405 && doc.includes(`supabase/migrations/${p1404}`) && doc.includes(`supabase/migrations/${p1405}`) &&
      (st1404.state === "unapplied" ? rowP1 && rowP2 : st1404.state === "stamped" && !rowP1 && !rowP2), { state: st1404.state, rowP1, rowP2 })

  W.seat = null
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_Y7B_PASS" : "WAVE159_Y7B_FAIL")
  if (failed) console.log(`  failed: ${fails.join(" | ")}`)
  console.log(`  DNS: ${W.dnsLog.length} calls to the counted stub; ${W.realDnsAttempts.length} attempts at the module-level (non-Resolver) functions; network refused: ${netRefused.length}`)
  console.log(`BLIND SPOTS:
  - The identity backend is simulated. That Supabase returns saml.entity_id on create/read, and that a SAML identity's identity_data.iss is the IdP
    entity ID, is read from the GoTrue source as remembered, not from a live project (no live call was allowed). If either is absent live, the code
    refuses (fail closed): a registration with no entity ID is not activated, and an identity with no issuer is refused.
  - DNS is simulated by a stub of node:dns/promises; the production resolver's behaviour on the real Internet (zone-cut walk, NS address lookup,
    direct authoritative queries, egress from the hosting platform on port 53) is not exercised. A deployment whose egress blocks UDP/TCP 53 reads as
    lookup_failed: nothing is proven, nothing already proven is lost before its 7-day age.
  - "The production resolver is the only one reachable" is proven for the SSO seam: its own module imports no other DNS user, the seam
    (lookupChallenge) is defined nowhere else in the doors' import closure, and the doors pass productionSsoDnsResolver. Three OTHER modules in
    that closure use DNS for unrelated jobs (an e-mail MX check, two outbound-address SSRF checks); they are listed above, not judged.
  - The address rule judges the AUTHORITATIVE servers the zone names (every A/AAAA answer for them, before any question) and every alias
    target. The platform's own recursive resolver, used only to FIND those servers (NS and A/AAAA lookups), is not judged: it is the
    deployment's configured resolver, often a private address by design, and it is never chosen by a tenant.
  - The import closure is a text walk of static, re-export and dynamic imports with literal specifiers; an import whose specifier is computed
    at run time is invisible to it (the run-time loader record covers what actually loaded here).
  - The public-suffix list is a curated subset (the full PSL is not a product dependency); the TXT proof is the boundary that holds regardless.
  - The homograph rule covers Latin look-alikes in Cyrillic, Greek, IPA, Armenian and Cherokee; other scripts are accepted as themselves.
  - A session admitted before the quarantine keeps refreshing until it ends: the callback is not on the refresh path. m1405 Part B ends those
    sessions; the code does not.
  - No periodic re-check runs: a proof is re-checked at sign-in (after 24 hours), at Verify and Check status, and on a change of IdP.
  - Federation (one identity domain shared by two workspaces by policy) is not built: no policy exists, so none is honoured (owner-held).
  - The in-memory database does not run m1404's triggers or partial index; their AFTER readback is the owner's.`)
}

main().catch((e) => { console.log(`\nGUARD CRASHED: ${(e as Error)?.stack ?? e}`); console.log(`${passed} passed, ${failed + 1} failed`); console.log("WAVE159_Y7B_FAIL"); process.exitCode = 1 })
  .then(() => { if (failed) process.exitCode = 1 })
