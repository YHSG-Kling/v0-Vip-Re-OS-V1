#!/usr/bin/env tsx
/**
 * scripts/wave159-tw-guard.ts (npm run test:wave159-tw) — WAVE 159 · ROUND QZ · LANE TW (Telephone: managed accounts plus
 * agent / team / brokerage bring-your-own Twilio through Twilio Connect).
 *
 * Owner, Dec 22 (final): agents and teams MAY connect their own Twilio accounts, through Twilio's official Connect path; managed
 * is the default; never borrow another tenant's (or seat's) credentials or number; an area code does not establish location;
 * no text before the business-texting registration is approved; reconcile an uncertain purchase or send before retrying.
 *
 * WHAT IT PROVES — the EVAL-SPEC-RIT TR-* cases, by DRIVING the product's own modules (never a copy). Each case has a POSITIVE
 * (the allowed thing happens) and a NEGATIVE (the forbidden thing does not, and nothing was stored / sent / bought).
 *   TR-S3  the Connect Authorize step: forged, tampered, expired, other-purpose, other-session, other-tenant, no-nonce and
 *          wrong-nonce states are refused and store NOTHING; declined and not-set-up store nothing; the real route redirects
 *          without the AccountSid, deletes the single-use nonce, and a replay of the same URL stores nothing more.
 *   OWNER  who may connect for whom: the seat itself (agent), the team's lead (team), a brokerage admin on Multi-Location
 *          (brokerage); a suspended seat, an impersonated session, another team's lead and another tenant are refused.
 *   TR-01  an agent with a connected account sends on THAT AccountSid (platform token), from its own verified number; a
 *          teammate without one rides the brokerage's managed account from the right brokerage line.
 *   TR-S1  agent A's request never resolves agent B's AccountSid or line, another team's line, or another tenant's anything
 *          (POSITIVE CONTROL: the old `list.find(own) ?? list.find(!agent) ?? list[0]` rule DID hand out another team's line).
 *   TR-S2  no text before approval: pending / registered / rejected → held (status said), approved → sent; the real SMS
 *          resolver throws rather than falling to the platform's env number; calls are unaffected.
 *   TR-P1  the Deauthorize callback: a body naming a different AccountSid than the signed one → 403, nothing revoked; a wrong
 *          token, another Connect App, Connect unconfigured → 403; the correctly signed POST (and GET) revokes.
 *   TR-02  a revoked account is never sent on again: the agent falls to the brokerage's managed line only while the brokerage
 *          has an account; with none, it is refused — never the revoked AccountSid.
 *   TR-S4  a purchase whose answer was lost is reconciled BEFORE any retry: held → adopted (bought once), not held → recorded
 *          not bought, unknowable → refused and the next attempt reconciles first (purchase called once in total); a definite
 *          4xx is not "reconciled" (CONTROL: the lookup is not asked).
 *   TR-B1 / TR-B2  quiet hours: a (512) number with a VERIFIED Florida address is judged on Florida time; with no verified
 *          location the window must hold in every plausible zone (conservative) and no state is claimed.
 *   TR-L1  status surfaces carry the last four only: no full AccountSid, no token, no nonce in any output, redirect or log.
 *   TR-X1  a send retried after an outage asks the SAME account the send used (the recovery probe's resolver), so a message
 *          that did go out is found and not sent twice.
 *
 * EVIDENCE TIER: fixture, every case. Twilio's legacy TEST credentials simulate only POST IncomingPhoneNumbers, POST Messages,
 * POST Calls and Lookup ("Requests to any other resource with test credentials return a 403" — twilio.com/docs/iam/test-
 * credentials), so Connect authorization, the Deauthorize callback, GET IncomingPhoneNumbers (the reconcile lookup) and the
 * Usa2p campaign read have NO official sandbox; and a test-credential purchase "doesn't update the state of your account", so
 * even the purchase POST could not show a duplicate. No live Twilio call is made: the Twilio adapter, the connector gateway and
 * globalThis.fetch are stubbed and counted (0 network calls asserted).
 *
 * Run:        NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-tw-guard.ts
 * Last lines: N passed, M failed · WAVE159_TW_PASS | WAVE159_TW_FAIL · EVIDENCE · BLIND SPOTS
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments AND string contents blanked — for scans that look for code tokens only (CLAUDE.md §2). */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── SECRETS (fixture values only — never real) and THE NETWORK (stubbed, counted, refused) ────────────────────────────────
const CN = "CN" + "c".repeat(32)
const PLATFORM_TOKEN = "platform-token-FIXTURE-0123456789"
const SUB_TOKEN = "sub-token-FIXTURE-b1-0123456789"
process.env.SECRETS_ENCRYPTION_KEY = "ab".repeat(32)
delete process.env.SECRETS_ENCRYPTION_KEY_PREVIOUS
process.env.TWILIO_AUTH_TOKEN = PLATFORM_TOKEN
delete process.env.TWILIO_ACCOUNT_SID
delete process.env.TWILIO_PHONE_NUMBER
process.env.TWILIO_CONNECT_APP_SID = CN
process.env.NEXT_PUBLIC_APP_URL = "https://os.example.test"

const G = globalThis as any
G.__TW = { mem: null as MemClient | null, session: null as any, acting: null as any, jar: new Map<string, string>(), fetches: 0, gateway: 0, oauthCodePath: 0, twilioCalls: [] as Array<{ name: string; args: any[] }>, twilio: {} as Record<string, (...a: any[]) => any> }
G.fetch = async (url: unknown) => { G.__TW.fetches++; throw new Error(`network is stubbed in wave159-tw-guard (${String(url).slice(0, 60)})`) }
const S = "globalThis.__TW"

// Every console line is captured too (TR-L1: no secret in logs) and still printed.
const logged: string[] = []
for (const k of ["log", "warn", "error", "info"] as const) {
  const orig = console[k].bind(console)
  ;(console as any)[k] = (...a: unknown[]) => { logged.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")); orig(...a) }
}

// ── seams ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function exportedNames(file: string): string[] {
  const src = stripComments(raw(file))
  const out = new Set<string>()
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let)\s+([A-Za-z_$][\w$]*)/gm)) out.add(m[1])
  return [...out]
}
const TWILIO_STUB = exportedNames("lib/providers/twilio/client.ts").map((n) =>
  `export const ${n} = async (...a) => { ${S}.twilioCalls.push({ name: ${JSON.stringify(n)}, args: a }); const h = ${S}.twilio[${JSON.stringify(n)}]; return h ? h(...a) : { ok: false, status: 400, data: null, error: "SIMULATED: ${n} not scripted" } }`).join("\n")
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": `export async function headers(){ return new Map() }; export async function cookies(){ const j = ${S}.jar; return { get(n){ return j.has(n) ? { name: n, value: j.get(n) } : undefined }, getAll(){ return [...j].map(([name, value]) => ({ name, value })) }, set(n, v){ j.set(n, typeof v === "object" ? v.value : v) }, delete(n){ j.delete(typeof n === "object" ? n.name : n) } } }`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/identity": `export async function getAgentContext(){ return ${S}.session ?? { isAuthenticated: false, userId: null, brokerageId: null, userType: null, isImpersonating: false } }`,
  "@/lib/platform/acting-context": `export async function resolveActingContext(){ return ${S}.acting ?? { ok: false, error: "Unauthorized" } }; export const resolveWriteContext = resolveActingContext`,
  "@/lib/providers/twilio/client": TWILIO_STUB,
  "@/lib/agentic-os/connector-gateway": `export async function callConnector(){ ${S}.gateway++; return { ok: false, status: null, data: null, error: "SIMULATED: no connector call is made by this guard" } }`,
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_svc, q){ return await q }",
  "@/lib/voice/inbound-number-binding": `export async function bindNumberToTwilioLane(){ return { ok: true } }; export function composeBusinessHoursRule(){ return "" }`,
  "@/lib/kernel/immediate-operations": `export * from ${JSON.stringify(realUrl("lib/kernel/immediate-operations.ts"))}; export async function reportOperationOutcome(){ return { ok: true } }`,
  "@/lib/billing/phone-plan-resolve": `export const TELEPHONE_NUMBER_PURCHASE_ACTION = "telephony.number.purchase"; export async function evaluateTenantNumberProvisioning(){ return { allowed: true, billing: "included", monthlyOverageCents: 0 } }; export async function readTelephoneSpend(){ return { ok: true, verdict: { allowed: true, paid: false, capRequired: false, perNumberCents: null } } }`,
  "@/lib/voice/a2p-registration": `export * from ${JSON.stringify(realUrl("lib/voice/a2p-registration.ts"))}; export async function kickCarrierRegistration(){ return { statusLine: "fixture: registration not filed by this guard" } }`,
}
const REEXPORTS = new Set(["@/lib/voice/a2p-registration", "@/lib/kernel/immediate-operations"])
/** The integrations OAuth door hosts the Authorize URL ahead of its code-exchange path. ITS OWN imports for that path are stubbed
 *  here and nowhere else (scoped to that parent file), so no module this proof drives changes; the Supabase server client throws
 *  if the code path is ever reached — the Twilio Connect slot must answer before it. */
const OAUTH_DOOR = "app/api/integrations/oauth/[provider]/route.ts"
const OAUTH_DOOR_STUBS: Record<string, string> = {
  "@/lib/supabase/server": `export async function createClient(){ ${S}.oauthCodePath++; throw new Error("SIMULATED: the OAuth code path was reached") }`,
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/kernel/events": "export const KernelEvent = {}",
  "@/lib/onboarding/integration-tester": "export const PROVIDER_METADATA = {}",
  "@/lib/connections/field-spec": "export function connectionScopeForUserType(){ return null }",
}
const fromOauthDoor = (parentURL: unknown) => { try { return decodeURIComponent(new URL(String(parentURL)).pathname).endsWith(OAUTH_DOOR) } catch { return false } }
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
    // An override that re-exports the REAL module (export * from its file URL) imports that file directly; a data: parent
    // asking for the same specifier is let through so the real module, not the override, answers it.
    if (OAUTH_DOOR_STUBS[spec] !== undefined && fromOauthDoor(ctx?.parentURL)) return { url: dataUrl(OAUTH_DOOR_STUBS[spec]), shortCircuit: true }
    if (BY_SPEC[spec] !== undefined && !(REEXPORTS.has(spec) && String(ctx?.parentURL ?? "").startsWith("data:"))) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    return next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 400) } } }
const settle = async <T,>(f: () => Promise<T>): Promise<{ value?: T; threw?: string }> => { try { return { value: await f() } } catch (e) { return { threw: String((e as Error)?.message ?? e).slice(0, 400) } } }

// ── THE FIXTURE ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const B1 = "b1000000-0000-4000-8000-000000000001", B2 = "b2000000-0000-4000-8000-000000000002"
const U = { A: "ua000000-0000-4000-8000-00000000000a", B: "ub000000-0000-4000-8000-00000000000b", C: "uc000000-0000-4000-8000-00000000000c", LEAD: "ul000000-0000-4000-8000-0000000000l1", LEAD2: "ul200000-0000-4000-8000-0000000000l2", ADMIN: "ud000000-0000-4000-8000-0000000000ad", SUSP: "us000000-0000-4000-8000-0000000000s1", X: "ux000000-0000-4000-8000-0000000000x1", ISA: "ui000000-0000-4000-8000-0000000000i1", CO: "uo000000-0000-4000-8000-0000000000c1" }
const AGENT = { A: "aa000000-0000-4000-8000-00000000000a", B: "ab000000-0000-4000-8000-00000000000b", C: "ac000000-0000-4000-8000-00000000000c" }
const TEAM1 = "t1000000-0000-4000-8000-000000000001", TEAM2 = "t2000000-0000-4000-8000-000000000002"
const AC_A = "AC" + "a".repeat(32), AC_B = "AC" + "b".repeat(32), AC_T = "AC" + "d".repeat(32), AC_SUB1 = "AC" + "1".repeat(32), AC_SUB2 = "AC" + "2".repeat(32)
const NUM = { A_OWN_CONN: "+15125550101", A_LINE: "+13055550111", MAIN: "+13055550100", T1: "+13055550121", T2: "+13055550122", B2_MAIN: "+14155550100" }

function seed(over: { plan?: string; a2p?: Row | null; subaccount?: boolean } = {}): MemClient {
  const users = [
    { id: U.A, brokerage_id: B1, user_type: "agent", status: "active", deleted_at: null, location_id: null },
    { id: U.B, brokerage_id: B1, user_type: "agent", status: "active", deleted_at: null, location_id: null },
    { id: U.C, brokerage_id: B1, user_type: "agent", status: "active", deleted_at: null, location_id: null },
    { id: U.LEAD, brokerage_id: B1, user_type: "team_lead", status: "active", deleted_at: null, location_id: null },
    { id: U.LEAD2, brokerage_id: B1, user_type: "team_lead", status: "active", deleted_at: null, location_id: null },
    { id: U.ADMIN, brokerage_id: B1, user_type: "broker_owner", status: "active", deleted_at: null, location_id: null },
    { id: U.SUSP, brokerage_id: B1, user_type: "agent", status: "suspended", deleted_at: null, location_id: null },
    { id: U.X, brokerage_id: B2, user_type: "agent", status: "active", deleted_at: null, location_id: null },
    { id: U.ISA, brokerage_id: B1, user_type: "isa", status: "active", deleted_at: null, location_id: null },
    { id: U.CO, brokerage_id: B1, user_type: "compliance_officer", status: "active", deleted_at: null, location_id: null },
  ]
  const creds: Row[] = []
  if (over.subaccount !== false) creds.push({ id: "pc-sub-b1", brokerage_id: B1, platform: "twilio_subaccount", account_id: AC_SUB1, access_token: SUB_TOKEN, owner_type: "brokerage", owner_id: B1, is_active: true, config: {} })
  creds.push({ id: "pc-sub-b2", brokerage_id: B2, platform: "twilio_subaccount", account_id: AC_SUB2, access_token: "sub-token-FIXTURE-b2", owner_type: "brokerage", owner_id: B2, is_active: true, config: {} })
  if (over.a2p !== null) creds.push({ id: "pc-a2p-b1", brokerage_id: B1, platform: "twilio_a2p", is_active: true, config: over.a2p ?? { campaign_sid: "QE" + "0".repeat(32), campaign_status: "VERIFIED" } })
  return memSupabase({
    brokerages: [{ id: B1, name: "Alpha Realty", plan_tier: over.plan ?? "multi_location", state: "FL" }, { id: B2, name: "Other Realty", plan_tier: "multi_location", state: "CA" }],
    users,
    agents: [
      { id: AGENT.A, user_id: U.A, brokerage_id: B1 }, { id: AGENT.B, user_id: U.B, brokerage_id: B1 }, { id: AGENT.C, user_id: U.C, brokerage_id: B1 },
    ],
    teams: [{ id: TEAM1, brokerage_id: B1, team_lead_id: U.LEAD, name: "One" }, { id: TEAM2, brokerage_id: B1, team_lead_id: U.LEAD2, name: "Two" }],
    team_members: [{ id: "tm-b", agent_id: AGENT.B, team_id: TEAM1, brokerage_id: B1, is_active: true }],
    platform_credentials: creds,
    // ORDER MATTERS for the TR-S1 control: A's own line first, then another team's line, then the main line.
    tenant_phone_numbers: [
      { id: "n-a", brokerage_id: B1, phone_number: NUM.A_LINE, phone_digits: NUM.A_LINE.slice(-10), agent_user_id: U.A, scope_type: "agent", team_id: null, location_id: null, is_active: true },
      { id: "n-t2", brokerage_id: B1, phone_number: NUM.T2, phone_digits: NUM.T2.slice(-10), agent_user_id: null, scope_type: "team", team_id: TEAM2, location_id: null, is_active: true },
      { id: "n-t1", brokerage_id: B1, phone_number: NUM.T1, phone_digits: NUM.T1.slice(-10), agent_user_id: null, scope_type: "team", team_id: TEAM1, location_id: null, is_active: true },
      { id: "n-main", brokerage_id: B1, phone_number: NUM.MAIN, phone_digits: NUM.MAIN.slice(-10), agent_user_id: null, scope_type: "brokerage", team_id: null, location_id: null, is_active: true },
      { id: "n-b2", brokerage_id: B2, phone_number: NUM.B2_MAIN, phone_digits: NUM.B2_MAIN.slice(-10), agent_user_id: null, scope_type: "brokerage", team_id: null, location_id: null, is_active: true },
    ],
    phone_number_events: [], agent_action_ledger: [],
  }, { uuidIds: true, stampCreatedAt: true })
}
const byoRows = (mem: MemClient) => (mem.tables.platform_credentials ?? []).filter((r) => r.platform === "twilio_byo")
const sessionOf = (userId: string, brokerageId: string, userType: string, extra: Row = {}) => ({ isAuthenticated: true, userId, brokerageId, userType, isImpersonating: false, ...extra })

async function main() {
  console.log(`wave159-tw-guard — root ${ROOT}`)
  // ONE module holds the owner scope, the resolver and Twilio Connect (lib/voice/twilio-tenancy.ts); the seat gate is in lib/auth.
  const TT = await load("lib/voice/twilio-tenancy.ts")
  const TC = TT
  const GATE = await load("lib/auth/authorize-for-user.ts")
  const CC = await load("lib/communication/call-compliance.ts")
  const TV = await load("lib/voice/twilio-voice.ts")
  const NP = await load("lib/voice/number-provisioning.ts")
  const VA = await load("app/actions/voice-tenancy.ts")
  const SMS = await load("lib/providers/messaging/resolve-sms-provider.ts")
  const AUTH = await load(OAUTH_DOOR)
  const DEAUTH = await load("app/api/webhooks/twilio-connect-deauthorize/route.ts")
  const RL = await load("lib/outcomes/reconciliation-ledger.ts")
  for (const [n, m] of Object.entries({ TT, GATE, CC, TV, NP, VA, SMS, AUTH, DEAUTH, RL })) if ((m as any).__err) console.log(`  · ${n} did not load: ${(m as any).__err}`)
  const { NextRequest } = await import("next/server")
  /** Connect the way a person does: a state issued for this seat and owner, this browser's nonce, Twilio's AccountSid back. */
  const ACTOR: Record<string, { userId: string; brokerageId: string; userType: string }> = {
    A: { userId: U.A, brokerageId: B1, userType: "agent" }, LEAD: { userId: U.LEAD, brokerageId: B1, userType: "team_lead" }, ADMIN: { userId: U.ADMIN, brokerageId: B1, userType: "broker_owner" },
  }
  let nonceSeq = 0
  const connectVia = async (mem: MemClient, actor: { userId: string; brokerageId: string; userType: string }, owner: { type: string; id: string }, accountSid: string) => {
    const nonce = `nonce-FIXTURE-${String(++nonceSeq).padStart(20, "0")}`
    const state = TC.issueConnectState({ userId: actor.userId, brokerageId: actor.brokerageId, owner, nonce })
    return TC.completeTelephoneConnect(mem, { query: { AccountSid: accountSid, state }, session: { ...actor, isImpersonating: false }, cookieNonce: nonce }, {})
  }

  // ═══ TR-S3 · THE CONNECT STATE ═══════════════════════════════════════════════════════════════════════════════════════
  section("TR-S3 (Blocker) · a Connect callback with a forged, expired or other-session state is refused and NOTHING is stored")
  {
    const mem = seed(); G.__TW.mem = mem
    const now = Date.now()
    const NONCE = "nonce-FIXTURE-" + "q".repeat(20)
    const ownerA = { type: "agent", id: U.A }
    const state = TC.issueConnectState({ userId: U.A, brokerageId: B1, owner: ownerA, nonce: NONCE }, { now })
    const sess = { userId: U.A, brokerageId: B1, userType: "agent", isImpersonating: false }
    const run = (query: Row, session: Row = sess, cookieNonce: string | null = NONCE, at = now) =>
      TC.completeTelephoneConnect(mem, { query, session, cookieNonce }, { now: at })
    const before = byoRows(mem).length
    const [pl, sg] = String(state).split(".")
    const tampered = `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(pl, "base64url").toString()), c: { u: U.A, b: B1, ot: "agent", oi: U.B, n: JSON.parse(Buffer.from(pl, "base64url").toString()).c.n } })).toString("base64url")}.${sg}`
    const { signPurposeToken } = await import(realUrl("lib/security/secret-crypto.ts"))
    const otherPurpose = signPurposeToken("whisper-bridge:v1", { u: U.A, b: B1, ot: "agent", oi: U.A, n: "x" }, { ttlSeconds: 600, now })
    const negatives: Array<[string, Promise<any>, string]> = [
      ["no state at all", run({ AccountSid: AC_A, state: null }), "forged_or_expired"],
      ["a forged string", run({ AccountSid: AC_A, state: "eyJmb3JnZWQiOnRydWV9.AAAA" }), "forged_or_expired"],
      ["a TAMPERED state (owner rewritten to agent B, signature kept)", run({ AccountSid: AC_A, state: tampered }), "forged_or_expired"],
      ["a state signed for ANOTHER purpose", run({ AccountSid: AC_A, state: otherPurpose }), "forged_or_expired"],
      ["an EXPIRED state (11 minutes later)", run({ AccountSid: AC_A, state }, sess, NONCE, now + 11 * 60_000), "forged_or_expired"],
      ["ANOTHER SESSION (agent B signed in)", run({ AccountSid: AC_A, state }, { ...sess, userId: U.B }), "other_session"],
      ["ANOTHER TENANT (same person id, other brokerage)", run({ AccountSid: AC_A, state }, { ...sess, brokerageId: B2 }), "other_tenant"],
      ["no nonce cookie on this browser", run({ AccountSid: AC_A, state }, sess, null), "no_nonce"],
      ["the WRONG nonce cookie", run({ AccountSid: AC_A, state }, sess, "nonce-FIXTURE-" + "z".repeat(20)), "nonce_mismatch"],
    ]
    for (const [label, p, reason] of negatives) {
      const r = await p
      check(`TR-S3 NEGATIVE ${label} → refused (${reason}), nothing stored, the return path carries no AccountSid`,
        r?.outcome === "refused" && r?.reason === reason && byoRows(mem).length === before && !String(r?.path).includes(AC_A), r)
    }
    const declined = await run({ error: "unauthorized_client", state })
    check("TR-S3 NEGATIVE the person DECLINED at Twilio (error=unauthorized_client) → declined, nothing stored", declined?.outcome === "declined" && byoRows(mem).length === before, declined)
    const notSetUp = await TC.completeTelephoneConnect(mem, { query: { AccountSid: AC_A, state }, session: sess, cookieNonce: NONCE }, { now, env: {} })
    check("TR-S3 NEGATIVE Connect NOT SET UP (no TWILIO_CONNECT_APP_SID) → not_set_up, nothing stored — never a fake success", notSetUp?.outcome === "not_set_up" && byoRows(mem).length === before, notSetUp)
    const noSid = await run({ AccountSid: "not-an-account", state })
    check("TR-S3 NEGATIVE a valid state but no AccountSid from Twilio → not_saved, nothing stored", noSid?.outcome === "not_saved" && byoRows(mem).length === before, noSid)
    const ok = await run({ AccountSid: AC_A, state })
    const row = byoRows(mem).find((r) => r.owner_type === "agent" && r.owner_id === U.A)
    check("TR-S3 POSITIVE the valid state, this session, this tenant, this browser's nonce → connected: ONE row for agent A holding the AccountSid ONLY (access_token null, method connect, registration pending, no number yet)",
      ok?.outcome === "connected" && byoRows(mem).length === before + 1 && row?.account_id === AC_A && row?.access_token === null && row?.agent_user_id === U.A && row?.brokerage_id === B1
        && row?.config?.method === "connect" && row?.config?.connect_app_sid === CN && row?.config?.registration?.status === "pending" && row?.config?.from_number === null, { ok, row })
    check("TR-S3 POSITIVE the person lands on /settings/phone?telephone=connected — the URL names the outcome only, never the SID", ok?.path === "/settings/phone?telephone=connected")
    const st = JSON.parse(Buffer.from(String(state).split(".")[0], "base64url").toString())
    check("TR-S3 / TR-L1 the state that travels through Twilio carries a HASH of the nonce — never the cookie's value", !String(state).includes(NONCE) && typeof st?.c?.n === "string" && st.c.n !== NONCE, st?.c)

    // THE REAL ROUTE: cookies, session, ledger, redirect, single use.
    const mem2 = seed(); G.__TW.mem = mem2
    G.__TW.session = sessionOf(U.A, B1, "agent")
    const st2 = TC.issueConnectState({ userId: U.A, brokerageId: B1, owner: ownerA, nonce: NONCE })
    G.__TW.jar.set(TC.TWILIO_CONNECT_NONCE_COOKIE, NONCE)
    check("TR-S3 POSITIVE the Authorize URL named on the Connect App is the integrations OAuth door's twilio-connect slot (one door for every integration authorization)",
      TT.TWILIO_CONNECT_AUTHORIZE_PATH === `/api/integrations/oauth/${TT.TWILIO_CONNECT_PROVIDER}` && /\$\{TWILIO_CONNECT_AUTHORIZE_PATH\}/.test(raw("lib/voice/twilio-tenancy.ts")), TT.TWILIO_CONNECT_AUTHORIZE_PATH)
    const slot = (provider: string) => ({ params: Promise.resolve({ provider }) })
    const url = `https://os.example.test${TT.TWILIO_CONNECT_AUTHORIZE_PATH}?AccountSid=${AC_A}&state=${encodeURIComponent(st2)}`
    const res = await settle(() => AUTH.GET(new NextRequest(url), slot(TT.TWILIO_CONNECT_PROVIDER)))
    const loc = (res.value as any)?.headers?.get?.("location") ?? ""
    const ledger = (mem2.tables.agent_action_ledger ?? []).filter((r) => r.action === "platform.telephone_connection.connect")
    check("TR-S3 POSITIVE (the real Authorize door) 307 to ?telephone=connected, the AccountSid stored, the nonce cookie DELETED, and one ledger row (who connected, executed) that does not carry the SID",
      /telephone=connected/.test(loc) && !loc.includes(AC_A) && byoRows(mem2).filter((r) => r.account_id === AC_A).length === 1 && !G.__TW.jar.has(TC.TWILIO_CONNECT_NONCE_COOKIE)
        && ledger.length === 1 && ledger[0].actor_user_id === U.A && !JSON.stringify(ledger[0]).includes(AC_A) && G.__TW.oauthCodePath === 0, { loc, threw: res.threw, ledger, codePath: G.__TW.oauthCodePath })
    const replay = await settle(() => AUTH.GET(new NextRequest(url.replace(AC_A, AC_B)), slot(TT.TWILIO_CONNECT_PROVIDER)))
    const loc2 = (replay.value as any)?.headers?.get?.("location") ?? ""
    check("TR-S3 NEGATIVE (single use) the SAME state replayed — the nonce is gone — is refused and stores nothing (no second account)",
      /telephone=refused/.test(loc2) && byoRows(mem2).length === 1 && !byoRows(mem2).some((r) => r.account_id === AC_B), { loc2, threw: replay.threw })
    G.__TW.session = null
    const anon = await settle(() => AUTH.GET(new NextRequest(url), slot(TT.TWILIO_CONNECT_PROVIDER)))
    check("TR-S3 NEGATIVE no session → /login, nothing stored", /\/login/.test((anon.value as any)?.headers?.get?.("location") ?? "") && byoRows(mem2).length === 1)
    // CONTROL: the slot is the switch — the same AccountSid + state on ANY other provider never reaches the Telephone rule; it
    // falls through to the code-exchange path (whose Supabase client this proof makes throw) and stores nothing.
    G.__TW.session = sessionOf(U.A, B1, "agent"); G.__TW.jar.set(TC.TWILIO_CONNECT_NONCE_COOKIE, NONCE)
    const OTHER_SLOT = "some-other-integration"
    const other = await settle(() => AUTH.GET(new NextRequest(url.replace(TT.TWILIO_CONNECT_PROVIDER, OTHER_SLOT)), slot(OTHER_SLOT)))
    check("TR-S3 CONTROL any other slot of the door with the same AccountSid and state → the OAuth code path, not Telephone: nothing stored, the nonce cookie untouched",
      G.__TW.oauthCodePath === 1 && byoRows(mem2).length === 1 && G.__TW.jar.get(TC.TWILIO_CONNECT_NONCE_COOKIE) === NONCE && !/telephone=/.test((other.value as any)?.headers?.get?.("location") ?? ""),
      { codePath: G.__TW.oauthCodePath, loc: (other.value as any)?.headers?.get?.("location"), threw: other.threw })
    G.__TW.session = null

    // startTelephoneConnectAction — the URL, the cookie, and the plain not-set-up answer.
    G.__TW.session = sessionOf(U.A, B1, "agent"); G.__TW.jar.clear()
    const start = await VA.startTelephoneConnectAction({ scope: "agent" })
    const cookie = G.__TW.jar.get(TC.TWILIO_CONNECT_NONCE_COOKIE)
    check("TR-S3 POSITIVE starting Connect returns Twilio's authorize URL for OUR Connect App with a signed state, sets the nonce cookie, and writes nothing to the database",
      start?.ok === true && String(start.url).startsWith(`https://www.twilio.com/authorize/${CN}?state=`) && typeof cookie === "string" && cookie.length >= 16 && !String(start.url).includes(cookie) && byoRows(mem2).length === 1, { start, cookie: !!cookie })
    delete process.env.TWILIO_CONNECT_APP_SID
    const noApp = await VA.startTelephoneConnectAction({ scope: "agent" })
    check("TR-S3 NEGATIVE with no Connect App configured the start says so PLAINLY and who sets it up (the platform team, TWILIO_CONNECT_APP_SID) — no URL, no success",
      noApp?.ok === false && noApp?.notSetUp === true && /isn't set up/.test(noApp.error) && /platform team/.test(noApp.error) && /TWILIO_CONNECT_APP_SID/.test(noApp.error), noApp)
    process.env.TWILIO_CONNECT_APP_SID = CN
    G.__TW.session = null; G.__TW.jar.clear()
  }

  // ═══ OWNER SCOPE · WHO MAY CONNECT FOR WHOM ══════════════════════════════════════════════════════════════════════════
  section("OWNER SCOPE · the seat itself (agent), the team's lead (team), a Multi-Location brokerage admin (brokerage) — gated by role and ACTIVE seat")
  {
    const mem = seed(); G.__TW.mem = mem
    const az = (userId: string, b: string, t: string, owner: Row, extra: Row = {}) => GATE.authorizeTelephoneOwner(mem, { userId, brokerageId: b, userType: t, ...extra }, owner)
    const cases: Array<[string, Promise<any>, boolean]> = [
      ["POSITIVE an agent for ITSELF", az(U.A, B1, "agent", { type: "agent", id: U.A }), true],
      ["NEGATIVE an agent for ANOTHER agent", az(U.A, B1, "agent", { type: "agent", id: U.B }), false],
      ["POSITIVE the team's lead for the team (teams.team_lead_id)", az(U.LEAD, B1, "team_lead", { type: "team", id: TEAM1 }), true],
      ["NEGATIVE a team MEMBER (not its lead) for the team", az(U.B, B1, "agent", { type: "team", id: TEAM1 }), false],
      ["NEGATIVE another team's lead for this team", az(U.LEAD2, B1, "team_lead", { type: "team", id: TEAM1 }), false],
      ["POSITIVE a brokerage admin on Multi-Location for the brokerage", az(U.ADMIN, B1, "broker_owner", { type: "brokerage", id: B1 }), true],
      ["NEGATIVE an agent for the brokerage", az(U.A, B1, "agent", { type: "brokerage", id: B1 }), false],
      ["NEGATIVE a SUSPENDED seat for itself", az(U.SUSP, B1, "agent", { type: "agent", id: U.SUSP }), false],
      ["NEGATIVE an IMPERSONATED session (a support grant never exceeds the account)", az(U.A, B1, "agent", { type: "agent", id: U.A }, { isImpersonating: true }), false],
      ["NEGATIVE another tenant's agent for this tenant's team", az(U.X, B1, "agent", { type: "team", id: TEAM1 }), false],
      ["NEGATIVE a session claiming tenant B1 for a person whose row is in B2", az(U.X, B1, "agent", { type: "agent", id: U.X }), false],
      // The rosters are DERIVED (lib/auth/authorize-for-user.ts): a sending seat is the agent plus LEAD_DESK_USER_TYPES; the
      // brokerage's own account is BROKERAGE_FINANCE_ADMIN_USER_TYPES. Each derivation has a seat on both sides of it here.
      ["POSITIVE an ISA seat for ITSELF (the lead desk sends)", az(U.ISA, B1, "isa", { type: "agent", id: U.ISA }), true],
      ["NEGATIVE a compliance officer for ITSELF (held out of the lead desk — never works a phone line)", az(U.CO, B1, "compliance_officer", { type: "agent", id: U.CO }), false],
      ["NEGATIVE a compliance officer for the brokerage (reads the books, never keeps them)", az(U.CO, B1, "compliance_officer", { type: "brokerage", id: B1 }), false],
      ["NEGATIVE a team lead for the BROKERAGE (m472: not brokerage-wide money) — while it may connect its own team's", az(U.LEAD, B1, "team_lead", { type: "brokerage", id: B1 }), false],
    ]
    for (const [label, p, want] of cases) { const r = await p; check(`OWNER ${label} → ${want ? "allowed" : "refused"}`, r?.ok === want, r) }
    const memLow = seed({ plan: "team" })
    const low = await GATE.authorizeTelephoneOwner(memLow, { userId: U.ADMIN, brokerageId: B1, userType: "broker_owner" }, { type: "brokerage", id: B1 })
    const lowAgent = await GATE.authorizeTelephoneOwner(memLow, { userId: U.A, brokerageId: B1, userType: "agent" }, { type: "agent", id: U.A })
    check("OWNER NEGATIVE the brokerage's own account below Multi-Location is refused (the entitlement the typed-credential card always had) — while an agent on that plan may still connect its own",
      low?.ok === false && /Multi-Location/.test(low.error) && lowAgent?.ok === true, { low, lowAgent })
    const memRefuse = memSupabase({}, { refuse: { users: "permission denied for table users" } })
    const refused = await GATE.authorizeTelephoneOwner(memRefuse, { userId: U.A, brokerageId: B1, userType: "agent" }, { type: "agent", id: U.A })
    check("OWNER NEGATIVE (fail closed) the seat cannot be READ → refused in words, never allowed", refused?.ok === false && /could not be checked/.test(refused.error), refused)
    // A typed credential is never overwritten by Connect; another tenant's owner row is never reused.
    mem.tables.platform_credentials.push({ id: "pc-byo-typed", brokerage_id: B1, platform: "twilio_byo", account_id: AC_T, access_token: "enc:v1:typed", owner_type: "brokerage", owner_id: B1, is_active: true, config: { method: "token" } })
    const over = await connectVia(mem, ACTOR.ADMIN, { type: "brokerage", id: B1 }, AC_A)
    const typed = mem.tables.platform_credentials.find((r) => r.id === "pc-byo-typed")
    check("OWNER NEGATIVE Connect never silently replaces a brokerage credential somebody TYPED — not_saved (says so), the typed row untouched",
      over?.outcome === "not_saved" && /entered by hand/.test(String(over?.reason)) && typed?.account_id === AC_T && typed?.access_token === "enc:v1:typed", over)
    // A person who MOVED tenants: an old B2 row for the same owner id is never reused from B1.
    mem.tables.platform_credentials.push({ id: "pc-moved", brokerage_id: B2, platform: "twilio_byo", account_id: AC_B, access_token: null, owner_type: "agent", owner_id: U.A, agent_user_id: U.A, is_active: true, config: { method: "connect" } })
    const cross = await connectVia(mem, ACTOR.A, { type: "agent", id: U.A }, AC_A)
    check("OWNER NEGATIVE (the moved person) an owner row held by ANOTHER tenant is never reused — not_saved, the B2 row keeps its own account and tenant",
      cross?.outcome === "not_saved" && /another business/.test(String(cross?.reason)) && mem.tables.platform_credentials.find((r) => r.id === "pc-moved")?.account_id === AC_B
        && mem.tables.platform_credentials.find((r) => r.id === "pc-moved")?.brokerage_id === B2, cross)
  }

  // ═══ TR-01 / TR-S1 / TR-S2 · THE SENDER ══════════════════════════════════════════════════════════════════════════════
  const connectA = async (mem: MemClient, registration: string) => {
    await connectVia(mem, ACTOR.A, { type: "agent", id: U.A }, AC_A)
    const reader = { findNumber: async (creds: any, e164: string) => ({ ok: true, status: 200, data: creds.accountSid === AC_A && e164 === NUM.A_OWN_CONN ? { sid: "PN" + "a".repeat(32) } : null, error: null }) }
    const chosen = await TC.chooseConnectionNumber(mem, { brokerageId: B1, owner: { type: "agent", id: U.A }, e164: NUM.A_OWN_CONN }, { reader, platformToken: PLATFORM_TOKEN })
    const row = byoRows(mem).find((r) => r.owner_id === U.A)
    if (row) row.config = { ...row.config, registration: { status: registration, checked_at: null } }
    return chosen
  }
  section("TR-01 · an agent with a connected account sends on ITS AccountSid; a teammate without one uses the brokerage's managed path")
  {
    const mem = seed(); G.__TW.mem = mem
    const chosen = await connectA(mem, "approved")
    check("TR-01 POSITIVE (setup) the connected account is tied to ONE number verified to be IN that account", chosen?.ok === true && chosen.fromNumber === NUM.A_OWN_CONN, chosen)
    const a = await TT.resolveTelephoneSender(mem, { brokerageId: B1, sender: { kind: "agent", userId: U.A }, purpose: "sms" })
    check("TR-01 POSITIVE agent A → own_connection: A's AccountSid with the PLATFORM token (we never hold A's), from A's own number, payer = the connected account",
      a?.ok === true && a.rung === "own_connection" && a.creds.accountSid === AC_A && a.creds.authToken === PLATFORM_TOKEN && a.fromNumber === NUM.A_OWN_CONN && a.account.payer === "connected_account", a)
    const b = await TT.resolveTelephoneSender(mem, { brokerageId: B1, sender: { kind: "agent", userId: U.B }, purpose: "sms" })
    check("TR-01 POSITIVE teammate B (no connection; team One has none) → the brokerage's MANAGED subaccount, from team One's line, payer platform-managed",
      b?.ok === true && b.rung === "brokerage_account" && b.creds.accountSid === AC_SUB1 && b.fromNumber === NUM.T1 && b.account.payer === "platform_managed", b)
    const c = await TT.resolveTelephoneSender(mem, { brokerageId: B1, sender: { kind: "agent", userId: U.C }, purpose: "sms" })
    check("TR-01 POSITIVE agent C (no team, no line of its own) → the brokerage MAIN line on the managed account", c?.ok === true && c.creds.accountSid === AC_SUB1 && c.fromNumber === NUM.MAIN, c)
    const notIn = await TC.chooseConnectionNumber(mem, { brokerageId: B1, owner: { type: "agent", id: U.A }, e164: "+15125550199" }, { reader: { findNumber: async () => ({ ok: true, status: 200, data: null, error: null }) }, platformToken: PLATFORM_TOKEN })
    const clash = await TC.chooseConnectionNumber(mem, { brokerageId: B1, owner: { type: "agent", id: U.A }, e164: NUM.MAIN }, { reader: { findNumber: async () => ({ ok: true, status: 200, data: { sid: "PN" + "f".repeat(32) }, error: null }) }, platformToken: PLATFORM_TOKEN })
    check("TR-01 NEGATIVE a number NOT in the connected account, or one that is a brokerage line, is refused as the sending identity (the row keeps A's own number)",
      notIn?.ok === false && clash?.ok === false && byoRows(mem).find((r) => r.owner_id === U.A)?.config?.from_number === NUM.A_OWN_CONN, { notIn, clash })
    // A connected account with no number yet REFUSES rather than borrowing the brokerage's line.
    const memN = seed(); G.__TW.mem = memN
    await connectVia(memN, ACTOR.A, { type: "agent", id: U.A }, AC_A)
    const needs = await TT.resolveTelephoneSender(memN, { brokerageId: B1, sender: { kind: "agent", userId: U.A }, purpose: "voice" })
    check("TR-01 NEGATIVE a connected account with no sending number chosen REFUSES (connection_needs_number) — never quietly sends from a brokerage line on another account",
      needs?.ok === false && needs.reason === "connection_needs_number", needs)
    G.__TW.mem = mem
    // Team connection lends to members only while the team lets it.
    const memT = seed(); G.__TW.mem = memT
    await connectVia(memT, ACTOR.LEAD, { type: "team", id: TEAM1 }, AC_T)
    const trow = byoRows(memT).find((r) => r.owner_id === TEAM1)!
    trow.config = { ...trow.config, from_number: "+13055550177", registration: { status: "approved" } }
    const bt = await TT.resolveTelephoneSender(memT, { brokerageId: B1, sender: { kind: "agent", userId: U.B }, purpose: "sms" })
    const ct = await TT.resolveTelephoneSender(memT, { brokerageId: B1, sender: { kind: "agent", userId: U.C }, purpose: "sms" })
    trow.config = { ...trow.config, delegate_to_members: false }
    const bt2 = await TT.resolveTelephoneSender(memT, { brokerageId: B1, sender: { kind: "agent", userId: U.B }, purpose: "sms" })
    check("TR-01 POSITIVE a TEAM's connected account serves its active member B (team_connection); NEGATIVE it never serves C (not on the team), and once the team stops lending it B falls back to the managed path",
      bt?.ok === true && bt.rung === "team_connection" && bt.creds.accountSid === AC_T && ct?.ok === true && ct.creds.accountSid === AC_SUB1 && bt2?.ok === true && bt2.creds.accountSid === AC_SUB1, { bt, ct, bt2 })
  }

  section("TR-S1 (Blocker) · agent A's request can never resolve agent B's AccountSid or number — nor another team's, nor another tenant's")
  {
    const mem = seed(); G.__TW.mem = mem
    await connectA(mem, "approved")
    const lines = (mem.tables.tenant_phone_numbers ?? []).filter((n) => n.brokerage_id === B1)
    // POSITIVE CONTROL — the finder sees the defect: the OLD selection (lib/voice/twilio-outbound.ts, before this lane) on the same rows.
    const oldRule = (list: Row[], agentUserId: string | null) => list.find((n) => n.agent_user_id === agentUserId) ?? list.find((n) => !n.agent_user_id) ?? list[0]
    check("TR-S1 POSITIVE CONTROL the OLD rule (`own ?? first non-agent ?? list[0]`) handed agent C ANOTHER TEAM's line on these rows — the defect is real and visible",
      oldRule(lines, U.C)?.phone_number === NUM.T2)
    const picked = TT.pickTelephoneLine(lines, { agentUserId: U.C, teamId: null, locationId: null })
    check("TR-S1 NEGATIVE the ONE rule never gives C another agent's line or another team's line — C gets the brokerage main line", picked?.phone_number === NUM.MAIN, picked)
    const onlyOthers = TT.pickTelephoneLine(lines.filter((n) => n.phone_number !== NUM.MAIN), { agentUserId: U.C, teamId: null, locationId: null })
    check("TR-S1 NEGATIVE with no main line, C gets NOTHING (never list[0]) — the resolver then says no_number", onlyOthers === null, onlyOthers)
    for (const who of [U.B, U.C]) {
      const r = await TT.resolveTelephoneSender(mem, { brokerageId: B1, sender: { kind: "agent", userId: who }, purpose: "voice" })
      const flat = JSON.stringify(r)
      check(`TR-S1 NEGATIVE ${who === U.B ? "B" : "C"}'s request never resolves A's AccountSid, A's connected number or A's own brokerage line`,
        r?.ok === true && !flat.includes(AC_A) && !flat.includes(NUM.A_OWN_CONN) && !flat.includes(NUM.A_LINE), r)
    }
    const x = await TT.resolveTelephoneSender(mem, { brokerageId: B1, sender: { kind: "agent", userId: U.X }, purpose: "voice" })
    check("TR-S1 NEGATIVE a person of ANOTHER tenant named under B1 → seat_inactive, nothing resolved", x?.ok === false && x.reason === "seat_inactive", x)
    const x2 = await TT.resolveTelephoneSender(mem, { brokerageId: B2, sender: { kind: "agent", userId: U.X }, purpose: "voice" })
    check("TR-S1 POSITIVE (and isolation) B2's agent resolves B2's own account and line — never B1's AccountSid or number",
      x2?.ok === true && x2.creds.accountSid === AC_SUB2 && x2.fromNumber === NUM.B2_MAIN && !JSON.stringify(x2).includes(AC_A) && !JSON.stringify(x2).includes(AC_SUB1), x2)
    const susp = await TT.resolveTelephoneSender(mem, { brokerageId: B1, sender: { kind: "agent", userId: U.SUSP }, purpose: "voice" })
    check("TR-S1 NEGATIVE a SUSPENDED seat gets no line at all (seat_inactive — no fallback)", susp?.ok === false && susp.reason === "seat_inactive", susp)
    const memRefuse = memSupabase({ users: mem.tables.users, agents: mem.tables.agents, teams: mem.tables.teams, team_members: mem.tables.team_members }, { refuse: { platform_credentials: "permission denied" } })
    const rf = await TT.resolveTelephoneSender(memRefuse, { brokerageId: B1, sender: { kind: "agent", userId: U.A }, purpose: "voice" })
    check("TR-S1 NEGATIVE (fail closed) a refused credential read → read_failed, never the platform master", rf?.ok === false && rf.reason === "read_failed", rf)
    // A brokerage-wide resolve never reads an agent's connection as the brokerage's account.
    const brk = await TT.resolveTenantTwilioCreds(mem, B1)
    check("TR-S1 NEGATIVE the brokerage account (resolveTenantTwilioCreds) is NEVER agent A's connected account — the agent row is A's, not the tenant's", brk?.accountSid === AC_SUB1 && brk?.tier === "subaccount", brk)
    // The status action does not read agent A's row as the brokerage's BYO.
    G.__TW.acting = { ok: true, brokerageId: B1, userType: "broker_owner", actorUserId: U.ADMIN }
    const st = await VA.getTwilioByoStatusAction()
    check("TR-S1 NEGATIVE the brokerage BYO status never reports agent A's account as the brokerage's", st?.ok === true && st.configured === false && st.accountSidLast4 === null, st)
    G.__TW.acting = null
  }

  section("TR-S2 (Blocker) · without A2P approval there is NO text; status says pending / registered / rejected")
  {
    for (const status of ["pending", "registered", "rejected"]) {
      const mem = seed(); G.__TW.mem = mem
      await connectA(mem, status)
      const r = await TT.resolveTelephoneSender(mem, { brokerageId: B1, sender: { kind: "agent", userId: U.A }, purpose: "sms" })
      check(`TR-S2 NEGATIVE a connected account whose registration is ${status} → held (not_registered, status ${status}), no sender returned`,
        r?.ok === false && r.reason === "not_registered" && r.registration === status && !("creds" in r), r)
    }
    const mem = seed(); G.__TW.mem = mem
    await connectA(mem, "pending")
    const voice = await TT.resolveTelephoneSender(mem, { brokerageId: B1, sender: { kind: "agent", userId: U.A }, purpose: "voice" })
    check("TR-S2 POSITIVE CONTROL calls are not affected by the texting registration (voice resolves)", voice?.ok === true && voice.creds.accountSid === AC_A, voice)
    const memNo = seed({ a2p: { campaign_sid: "QE" + "1".repeat(32), campaign_status: "IN_PROGRESS" } }); G.__TW.mem = memNo
    const c = await TT.resolveTelephoneSender(memNo, { brokerageId: B1, sender: { kind: "agent", userId: U.C }, purpose: "sms" })
    check("TR-S2 NEGATIVE a brokerage line whose 10DLC campaign is filed but not approved → held as 'registered'", c?.ok === false && c.reason === "not_registered" && c.registration === "registered", c)
    const memNone = seed({ a2p: null }); G.__TW.mem = memNone
    const c0 = await TT.resolveTelephoneSender(memNone, { brokerageId: B1, sender: { kind: "agent", userId: U.C }, purpose: "sms" })
    check("TR-S2 NEGATIVE a brokerage line with no registration at all → held as 'pending'", c0?.ok === false && c0.registration === "pending", c0)
    const memOk = seed(); G.__TW.mem = memOk
    const c1 = await TT.resolveTelephoneSender(memOk, { brokerageId: B1, sender: { kind: "agent", userId: U.C }, purpose: "sms" })
    check("TR-S2 POSITIVE a VERIFIED campaign → the text resolves (approved)", c1?.ok === true && c1.registration === "approved", c1)

    // THE REAL SMS RESOLVER — the send path. The platform's env number is set and must NOT be used for a held sender.
    process.env.TWILIO_ACCOUNT_SID = "AC" + "e".repeat(32); process.env.TWILIO_PHONE_NUMBER = "+15005550006"
    G.__TW.mem = mem
    const held = await settle(() => SMS.resolveSMSProviderForActor({ brokerageId: B1, userId: U.A }))
    check("TR-S2 NEGATIVE (the real SMS resolver) a held sender THROWS 'Texting from this line is held' — it never falls to the platform's env number",
      !!held.threw && /held/.test(held.threw) && /pending/.test(held.threw) && !held.value, held)
    const row = byoRows(mem).find((r) => r.owner_id === U.A)!
    row.config = { ...row.config, registration: { status: "approved" } }
    const sent = await settle(() => SMS.resolveSMSProviderForActor({ brokerageId: B1, userId: U.A }))
    check("TR-S2 POSITIVE (the real SMS resolver) once approved, agent A's text goes from A's own number on A's account — not the env fallback",
      (sent.value as any)?.providerName === "twilio" && (sent.value as any)?.credentials?.apiKey === AC_A && (sent.value as any)?.credentials?.fromNumber === NUM.A_OWN_CONN && (sent.value as any)?.isEnvFallback === false, sent)
    delete process.env.TWILIO_ACCOUNT_SID; delete process.env.TWILIO_PHONE_NUMBER

    // The registration word comes from the carrier's own status (injected Twilio transport; Usa2p list per Messaging Service).
    const calls: string[] = []
    const transport = (camp: string | null, failAt: string | null = null) => async (req: any) => {
      calls.push(req.path)
      if (failAt && req.path.includes(failAt)) return { ok: false, status: 503, data: null, error: "SIMULATED outage" }
      if (req.path.startsWith("/v1/Services?")) return { ok: true, status: 200, data: { services: [{ sid: "MG" + "0".repeat(32) }] }, error: null }
      return { ok: true, status: 200, data: { compliance: camp ? [{ campaign_status: camp }] : [] }, error: null }
    }
    const memS = seed(); G.__TW.mem = memS
    await connectA(memS, "pending")
    const words: Record<string, string> = {}
    for (const camp of ["IN_PROGRESS", "FAILED", "VERIFIED"]) {
      const r = await TC.syncConnectionRegistration(memS, { brokerageId: B1, owner: { type: "agent", id: U.A } }, { transport: transport(camp), platformToken: PLATFORM_TOKEN })
      words[camp] = r?.ok ? r.registration : `ERR ${r?.error}`
    }
    check("TR-S2 POSITIVE the connected account's registration follows Twilio's campaign status: IN_PROGRESS → registered, FAILED → rejected, VERIFIED → approved (read with the connected AccountSid)",
      words.IN_PROGRESS === "registered" && words.FAILED === "rejected" && words.VERIFIED === "approved" && calls.some((p) => p.includes("/Compliance/Usa2p")), words)
    const before = byoRows(memS).find((r) => r.owner_id === U.A)?.config?.registration?.status
    const fail = await TC.syncConnectionRegistration(memS, { brokerageId: B1, owner: { type: "agent", id: U.A } }, { transport: transport("FAILED", "/Compliance/"), platformToken: PLATFORM_TOKEN })
    check("TR-S2 NEGATIVE a carrier read that fails leaves the registration AS IT WAS (never guessed approved, never downgraded on an outage)",
      fail?.ok === false && byoRows(memS).find((r) => r.owner_id === U.A)?.config?.registration?.status === before && before === "approved", { fail, before })
  }

  // ═══ TR-P1 / TR-02 · THE DEAUTHORIZE CALLBACK AND A REVOKED ACCOUNT ═════════════════════════════════════════════════
  section("TR-P1 · the Deauthorize callback: a body naming a different AccountSid than the signed one is rejected; only a signed callback revokes")
  const memD = seed(); G.__TW.mem = memD
  await connectA(memD, "approved")
  await connectVia(memD, ACTOR.LEAD, { type: "team", id: TEAM1 }, AC_B)
  const DURL = "https://os.example.test/api/webhooks/twilio-connect-deauthorize"
  const post = async (params: Record<string, string>, sig: string | null) => {
    const r = await settle(() => DEAUTH.POST(new NextRequest(DURL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...(sig ? { "x-twilio-signature": sig } : {}) }, body: new URLSearchParams(params).toString() })))
    const v = r.value as any
    return { status: v?.status ?? null, body: v && typeof v.text === "function" ? await v.text() : "", threw: r.threw }
  }
  const activeOf = (acct: string) => byoRows(memD).filter((r) => r.account_id === acct && r.is_active === true).length
  {
    const signedFor = { AccountSid: AC_A, ConnectAppSid: CN }
    const sig = TV.computeTwilioSignature(PLATFORM_TOKEN, DURL, signedFor)
    const swapped = await post({ AccountSid: AC_B, ConnectAppSid: CN }, sig)
    check("TR-P1 NEGATIVE the signature Twilio computed for account A, sent with a body naming account B → 403, B NOT revoked (nor A)", swapped.status === 403 && activeOf(AC_B) === 1 && activeOf(AC_A) === 1, swapped)
    const unsigned = await post(signedFor, null)
    const wrongKey = await post(signedFor, TV.computeTwilioSignature("some-other-token-0123456789", DURL, signedFor))
    const otherHost = await post(signedFor, TV.computeTwilioSignature(PLATFORM_TOKEN, "https://attacker.example/api/webhooks/twilio-connect-deauthorize", signedFor))
    check("TR-P1 NEGATIVE unsigned, signed with another token, or signed over another URL → 403, nothing revoked", [unsigned, wrongKey, otherHost].every((r) => r.status === 403) && activeOf(AC_A) === 1, { unsigned, wrongKey, otherHost })
    const foreignApp = { AccountSid: AC_A, ConnectAppSid: "CN" + "9".repeat(32) }
    const fa = await post(foreignApp, TV.computeTwilioSignature(PLATFORM_TOKEN, DURL, foreignApp))
    check("TR-P1 NEGATIVE a correctly signed callback for ANOTHER Connect App → 403, nothing revoked", fa.status === 403 && activeOf(AC_A) === 1, fa)
    delete process.env.TWILIO_CONNECT_APP_SID
    const nc = await post(signedFor, sig)
    process.env.TWILIO_CONNECT_APP_SID = CN
    check("TR-P1 NEGATIVE (fail closed) Connect not configured → 403, nothing revoked", nc.status === 403 && activeOf(AC_A) === 1, nc)
    const ok = await post(signedFor, sig)
    const rowA = byoRows(memD).find((r) => r.account_id === AC_A)
    check("TR-P1 POSITIVE the correctly signed POST revokes account A ONLY (revoked 1): the row is KEPT for history (is_active false, revoked_at), team One's account untouched",
      ok.status === 200 && /"revoked":1/.test(ok.body) && rowA?.is_active === false && typeof rowA?.config?.revoked_at === "string" && activeOf(AC_B) === 1, { ok, rowA })
    const again = await post(signedFor, sig)
    check("TR-P1 POSITIVE a repeated callback is answered 200 with revoked 0 (counted — nothing matched, nothing pretended)", again.status === 200 && /"revoked":0/.test(again.body), again)
    const q = `?AccountSid=${AC_B}&ConnectAppSid=${CN}`
    const gsig = TV.computeTwilioSignature(PLATFORM_TOKEN, DURL + q, {})
    const gbad = await settle(() => DEAUTH.GET(new NextRequest(DURL + q.replace(AC_B, AC_A), { headers: { "x-twilio-signature": gsig } })))
    const gok = await settle(() => DEAUTH.GET(new NextRequest(DURL + q, { headers: { "x-twilio-signature": gsig } })))
    check("TR-P1 NEGATIVE/POSITIVE the GET form: the query altered after signing → 403; the signed GET revokes team One's account",
      (gbad.value as any)?.status === 403 && (gok.value as any)?.status === 200 && activeOf(AC_B) === 0, { gbad: (gbad.value as any)?.status, gok: (gok.value as any)?.status })
  }

  section("TR-02 · a deauthorized connection falls back to the managed path ONLY if entitled, and never keeps sending on the revoked account")
  {
    const a = await TT.resolveTelephoneSender(memD, { brokerageId: B1, sender: { kind: "agent", userId: U.A }, purpose: "voice" })
    check("TR-02 POSITIVE after the revoke agent A falls back to the brokerage's MANAGED account and A's own brokerage line — never the revoked AccountSid",
      a?.ok === true && a.creds.accountSid === AC_SUB1 && a.fromNumber === NUM.A_LINE && !JSON.stringify(a).includes(AC_A), a)
    memD.tables.platform_credentials = memD.tables.platform_credentials.filter((r) => r.platform !== "twilio_subaccount")
    const none = await TT.resolveTelephoneSender(memD, { brokerageId: B1, sender: { kind: "agent", userId: U.A }, purpose: "voice" })
    check("TR-02 NEGATIVE with no managed account to fall back to → refused (no_account) — still never the revoked account", none?.ok === false && none.reason === "no_account" && !JSON.stringify(none).includes(AC_A), none)
    const memL = seed(); G.__TW.mem = memL
    await connectA(memL, "approved")
    const live = await TT.resolveTelephoneSender(memL, { brokerageId: B1, sender: { kind: "agent", userId: U.A }, purpose: "voice" })
    check("TR-02 POSITIVE CONTROL before any revoke the same request DID use A's account (the fallback above is the revoke's doing)", live?.ok === true && live.creds.accountSid === AC_A, live)
    G.__TW.session = sessionOf(U.A, B1, "agent")
    const dis = await VA.disconnectTelephoneAction({ scope: "agent" })
    const after = await TT.resolveTelephoneSender(memL, { brokerageId: B1, sender: { kind: "agent", userId: U.A }, purpose: "voice" })
    check("TR-02 POSITIVE the owner's own Disconnect (counted, ledgered) revokes too, and the next send is off that account",
      dis?.ok === true && after?.ok === true && after.creds.accountSid === AC_SUB1 && (memL.tables.agent_action_ledger ?? []).some((r) => r.action === "platform.telephone_connection.revoke"), { dis, after })
    G.__TW.session = sessionOf(U.B, B1, "agent")
    const disOther = await VA.disconnectTelephoneAction({ scope: "agent" })
    check("TR-02 NEGATIVE agent B's Disconnect names only B's own connection (there is none) — it cannot reach A's row", disOther?.ok === false, disOther)
    G.__TW.session = null
  }

  // ═══ TR-S4 · DUPLICATE-PURCHASE RECONCILIATION ══════════════════════════════════════════════════════════════════════
  section("TR-S4 · a purchase retried after a timeout reconciles FIRST and never double-buys")
  {
    const target = "+13055550188"
    const purchases = () => G.__TW.twilioCalls.filter((c: any) => c.name === "purchaseIncomingPhoneNumber").length
    const finds = () => G.__TW.twilioCalls.filter((c: any) => c.name === "findIncomingPhoneNumber").length
    const reset = () => { G.__TW.twilioCalls = []; G.__TW.twilio = {} }
    const buy = (mem: MemClient, extra: Row = {}) => NP.provisionNumber(mem, { brokerageId: B1, scopeType: "brokerage", phoneNumber: target, eventSource: "tenant_action", ...extra })
    const rowsFor = (mem: MemClient) => (mem.tables.tenant_phone_numbers ?? []).filter((n) => n.phone_number === target)
    const events = (mem: MemClient) => (mem.tables.phone_number_events ?? []).filter((e) => e.phone_number === target)

    // A — the answer was lost and Twilio HOLDS the number → adopted, bought once.
    let mem = seed(); G.__TW.mem = mem; reset()
    G.__TW.twilio.purchaseIncomingPhoneNumber = async () => ({ ok: false, status: null, data: null, error: "SIMULATED: socket hang up" })
    G.__TW.twilio.findIncomingPhoneNumber = async () => ({ ok: true, status: 200, data: { sid: "PN" + "1".repeat(32) }, error: null })
    const a = await buy(mem)
    check("TR-S4 POSITIVE the purchase answer is LOST (no status) and Twilio holds the number → it is adopted: one row with Twilio's SID, one 'purchased' event noting the reconcile, the purchase called ONCE",
      a?.ok === true && purchases() === 1 && finds() === 1 && rowsFor(mem).length === 1 && rowsFor(mem)[0].twilio_number_sid === "PN" + "1".repeat(32) && events(mem).some((e) => e.event_type === "purchased" && /reconciled/.test(String(e.notes))), { a, purchases: purchases(), finds: finds() })

    // B — a 5xx and Twilio does NOT hold it → recorded not bought; a later attempt may buy (once).
    mem = seed(); G.__TW.mem = mem; reset()
    G.__TW.twilio.purchaseIncomingPhoneNumber = async () => ({ ok: false, status: 503, data: null, error: "SIMULATED: Service Unavailable" })
    G.__TW.twilio.findIncomingPhoneNumber = async () => ({ ok: true, status: 200, data: null, error: null })
    const b = await buy(mem)
    check("TR-S4 NEGATIVE a 503 and Twilio holds no such number → not bought, nothing saved, the event says so", b?.ok === false && rowsFor(mem).length === 0 && events(mem).some((e) => /nothing was bought/.test(String(e.notes))) && !b.purchaseUncertain, b)
    G.__TW.twilio.purchaseIncomingPhoneNumber = async () => ({ ok: true, status: 201, data: { sid: "PN" + "2".repeat(32) }, error: null })
    const b2 = await buy(mem)
    check("TR-S4 POSITIVE the retry after a settled 'not bought' buys it — exactly two purchase attempts, ONE number", b2?.ok === true && purchases() === 2 && rowsFor(mem).length === 1, { b2, purchases: purchases() })

    // C — the answer is lost AND Twilio cannot be asked → refused; nothing bought again until it is settled.
    mem = seed(); G.__TW.mem = mem; reset()
    G.__TW.twilio.purchaseIncomingPhoneNumber = async () => ({ ok: false, status: null, data: null, error: "SIMULATED: ETIMEDOUT" })
    G.__TW.twilio.findIncomingPhoneNumber = async () => ({ ok: false, status: null, data: null, error: "SIMULATED: ETIMEDOUT" })
    const c = await buy(mem)
    check("TR-S4 NEGATIVE the answer is lost and the lookup also fails → purchaseUncertain, nothing saved, an UNCERTAIN_PURCHASE event recorded",
      c?.ok === false && c.purchaseUncertain === true && rowsFor(mem).length === 0 && events(mem).some((e) => String(e.notes).startsWith(NP.UNCERTAIN_PURCHASE)), c)
    const c2 = await buy(mem)
    check("TR-S4 NEGATIVE a retry while Twilio still cannot be asked → refused BEFORE buying (the purchase is still called only once)", c2?.ok === false && c2.purchaseUncertain === true && purchases() === 1, { c2, purchases: purchases() })
    G.__TW.twilio.findIncomingPhoneNumber = async () => ({ ok: true, status: 200, data: { sid: "PN" + "3".repeat(32) }, error: null })
    G.__TW.twilio.purchaseIncomingPhoneNumber = async () => ({ ok: true, status: 201, data: { sid: "PN" + "4".repeat(32) }, error: null })
    const c3 = await buy(mem)
    check("TR-S4 POSITIVE once Twilio answers, the retry RECONCILES FIRST: the earlier purchase went through, so the number is adopted with ITS SID — the purchase is NOT called again (1 in total)",
      c3?.ok === true && purchases() === 1 && rowsFor(mem).length === 1 && rowsFor(mem)[0].twilio_number_sid === "PN" + "3".repeat(32), { c3, purchases: purchases() })

    // D — a definite refusal is not "uncertain": no lookup.
    mem = seed(); G.__TW.mem = mem; reset()
    G.__TW.twilio.purchaseIncomingPhoneNumber = async () => ({ ok: false, status: 400, data: null, error: "SIMULATED: 21422 number unavailable" })
    const d = await buy(mem)
    check("TR-S4 CONTROL a definite 4xx is a plain failure: no reconcile lookup, not uncertain", d?.ok === false && finds() === 0 && !d.purchaseUncertain, { d, finds: finds() })
    mem = seed(); G.__TW.mem = mem; reset()
    G.__TW.twilio.purchaseIncomingPhoneNumber = async () => ({ ok: false, status: 504, data: null, error: "SIMULATED: Gateway Timeout" })
    G.__TW.twilio.findIncomingPhoneNumber = async () => ({ ok: true, status: 200, data: null, error: null })
    const d2 = await buy(mem)
    check("TR-S4 CONTROL a 504 IS uncertain (the lookup is asked before anything is concluded) — where the 400 above was not", d2?.ok === false && finds() === 1 && rowsFor(mem).length === 0, { d2, finds: finds() })

    // E — the caller's idempotency key: the same purchase pressed twice is ONE purchase (the ledger claim answers the replay).
    mem = memSupabase({ ...Object.fromEntries(Object.entries(seed().tables).map(([k, v]) => [k, v])) }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }); G.__TW.mem = mem; reset()
    G.__TW.twilio.purchaseIncomingPhoneNumber = async () => ({ ok: true, status: 201, data: { sid: "PN" + "5".repeat(32) }, error: null })
    const key = "press-FIXTURE-1"
    const e1 = await settle(() => buy(mem, { enforceTenantAllowance: true, idempotencyKey: key, actorUserId: U.ADMIN }))
    const e2 = await settle(() => buy(mem, { enforceTenantAllowance: true, idempotencyKey: key, actorUserId: U.ADMIN }))
    check("TR-S4 POSITIVE/NEGATIVE the same caller key twice → the first buys, the second is answered as a replay: ONE purchase call, ONE number",
      (e1.value as any)?.ok === true && (e2.value as any)?.ok === false && purchases() === 1 && rowsFor(mem).length === 1, { e1, e2, purchases: purchases() })
    const e3 = await settle(() => buy(mem, { enforceTenantAllowance: true, idempotencyKey: "press-FIXTURE-2", actorUserId: U.ADMIN }))
    check("TR-S4 CONTROL a DIFFERENT key is a different purchase (the replay above was the key's doing, not a blanket refusal) — it reaches the purchase step",
      purchases() === 2, { e3: (e3.value as any)?.error ?? e3.threw, purchases: purchases() })
  }

  // ═══ TR-B1 / TR-B2 · AREA CODE ≠ LOCATION ═══════════════════════════════════════════════════════════════════════════
  section("TR-B1 (Blocker) / TR-B2 · quiet hours follow a VERIFIED location, never the area code; with none, the conservative window")
  {
    // 14:30 UTC in January = 09:30 New York (open), 08:30 Chicago (open), 07:30 Denver (CLOSED), 06:30 Los Angeles (closed).
    const at = new Date("2026-01-15T14:30:00.000Z")
    const moved = CC.checkQuietHours("+15125550199", at, { verifiedState: "FL" })
    check("TR-B1 POSITIVE a (512) Texas number whose VERIFIED address is in Florida is judged on Florida time (09:30 New York → allowed, recipientState FL)",
      moved?.allowed === true && moved.recipientTimezone === "America/New_York" && moved.recipientState === "FL" && moved.basis === "verified_address", moved)
    const late = new Date("2026-01-16T01:30:00.000Z") // 20:30 ET · 19:30 CT
    const atEight = new Date("2026-01-15T13:30:00.000Z") // 08:30 ET · 07:30 CT
    const movedEarly = CC.checkQuietHours("+15125550199", atEight, { verifiedState: "FL" })
    const areaOnlyEarly = CC.checkQuietHours("+15125550199", atEight)
    check("TR-B1 NEGATIVE (the moved person) at 08:30 New York / 07:30 Chicago the Florida resident IS reachable — the Texas area code would have said no; the same number with no verified address is held",
      movedEarly?.allowed === true && areaOnlyEarly?.allowed === false, { movedEarly, areaOnlyEarly })
    const same = CC.checkQuietHours("+13055550123", atEight, { verifiedState: "FL" })
    check("TR-B1 POSITIVE (the same-area case) a (305) number with a verified Florida address → Florida time, allowed at 08:30", same?.allowed === true && same.recipientState === "FL", same)
    const lateFl = CC.checkQuietHours("+15125550199", late, { verifiedState: "FL" })
    const lateTx = CC.checkQuietHours("+15125550199", late, { verifiedState: "TX" })
    check("TR-B1 NEGATIVE at 20:30 New York a verified Florida resident is still open and a verified TEXAS resident is open too (19:30) — at 21:05 New York only the Texan is", lateFl?.allowed === true && lateTx?.allowed === true
      && CC.checkQuietHours("+15125550199", new Date("2026-01-16T02:05:00.000Z"), { verifiedState: "FL" })?.allowed === false
      && CC.checkQuietHours("+15125550199", new Date("2026-01-16T02:05:00.000Z"), { verifiedState: "TX" })?.allowed === true, { lateFl, lateTx })
    const explicit = CC.checkQuietHours("+13055550123", at, { explicitTimeZone: "America/Los_Angeles", verifiedState: "FL" })
    check("TR-B1 POSITIVE an explicit time zone on the record wins over everything (06:30 Los Angeles → held)", explicit?.allowed === false && explicit.basis === "explicit_time_zone", explicit)
    const none = CC.checkQuietHours("+13055550123", at)
    check("TR-B2 NEGATIVE no verified location → CONSERVATIVE: the window must hold in every continental zone (07:30 Denver → held), and no state is claimed",
      none?.allowed === false && none.basis === "conservative" && none.recipientState === null && none.zonesChecked.length >= 4, none)
    const noon = CC.checkQuietHours("+13055550123", new Date("2026-01-15T18:00:00.000Z"))
    check("TR-B2 POSITIVE CONTROL the conservative window is not a blanket refusal: 13:00 New York / 10:00 Los Angeles is open everywhere", noon?.allowed === true && noon.recipientState === null, noon)
    const terr = CC.checkQuietHours("+13055550123", at, { territoryStates: ["FL"] })
    check("TR-B2 POSITIVE the tenant's territory (a plausible location, never proof) narrows the conservative set to its zones plus the area code's: a Florida-only tenant at 09:30 New York → open, still no state claimed",
      terr?.allowed === true && terr.recipientState === null && terr.basis === "conservative", terr)
    const unknownAc = CC.checkQuietHours("+18005550123", at)
    check("TR-B2 NEGATIVE an area code with no mapping is NOT 'allowed because unknown' any more — judged conservatively (held at 07:30 Denver)", unknownAc?.allowed === false && unknownAc.basis === "conservative", unknownAc)
    const ev = CC.recipientLocationEvidence({ time_zone: null, mailing_state: "FL", mailing_address_verified: false })
    check("TR-B2 NEGATIVE an UNVERIFIED address proves nothing: the evidence carries no state", ev?.verifiedState === null, ev)
    // The gate reads the evidence — and never the phone alone (comment-stripped source; string contents blanked).
    const gate = tokens("lib/communication/tcpa-gate.ts")
    check("TR-B2 POSITIVE the ONE TCPA gate passes the record's evidence to the quiet-hours rule and never judges on the number alone",
      /checkQuietHours\(input\.phone,\s*new Date\(\),\s*recipientLocationEvidence\(/.test(gate) && !/checkQuietHours\(input\.phone\)/.test(gate))
    const areaUses = gate.match(/stateFromPhone\(/g) ?? []
    check("TR-B2 POSITIVE the area code's state is kept only as LABELED evidence (area_code_state) beside the decision — never as the logged recipient state",
      areaUses.length === 1 && /area_code_state:\s*stateFromPhone\(input\.phone\)/.test(gate) && /const state\s*=\s*qh\.recipientState/.test(gate) && !/const state\s*=\s*stateFromPhone/.test(gate), areaUses.length)
    check("TR-B2 POSITIVE CONTROL that finder sees a phone-only call and ignores the same text in a comment",
      /checkQuietHours\(input\.phone\)/.test(blankStrings(stripComments("const q = checkQuietHours(input.phone)"))) && !/checkQuietHours\(input\.phone\)/.test(blankStrings(stripComments("// checkQuietHours(input.phone)"))))
  }

  // ═══ TR-L1 · LAST FOUR ONLY ═════════════════════════════════════════════════════════════════════════════════════════
  section("TR-L1 (Blocker) · status returns the last four only; tokens never leave the server; no secret in logs")
  {
    const mem = seed(); G.__TW.mem = mem
    await connectA(mem, "pending")
    mem.tables.platform_credentials.push({ id: "pc-byo-brk", brokerage_id: B1, platform: "twilio_byo", account_id: AC_T, access_token: "enc:v1:brokerage-typed-token", owner_type: "brokerage", owner_id: B1, scope: "brokerage", is_active: true, config: { method: "token" } })
    G.__TW.session = sessionOf(U.ADMIN, B1, "broker_owner")
    const controls = await VA.getTelephoneControlsAction()
    G.__TW.session = sessionOf(U.A, B1, "agent")
    const mine = await VA.getTelephoneControlsAction()
    G.__TW.acting = { ok: true, brokerageId: B1, userType: "broker_owner", actorUserId: U.ADMIN }
    const status = await VA.getTwilioByoStatusAction()
    const all = JSON.stringify({ controls, mine, status })
    check("TR-L1 POSITIVE the controls show owner, payer, number assignment, access, registration and usage — and the account by its LAST FOUR",
      mine?.ok === true && mine.views[0].accountSidLast4 === AC_A.slice(-4) && mine.views[0].registration === "pending" && /Twilio/.test(mine.views[0].payer) && mine.views[0].access === "Only you" && mine.views[0].fromNumber === NUM.A_OWN_CONN && typeof mine.views[0].usage === "string",
      mine)
    check("TR-L1 POSITIVE the brokerage admin sees the brokerage view too (managed or own), last four only", controls?.ok === true && controls.views.some((v: any) => v.owner === "brokerage" && v.accountSidLast4 === AC_T.slice(-4)), controls)
    check("TR-L1 NEGATIVE no output carries a full AccountSid, the platform token, a subaccount token or a typed token",
      ![AC_A, AC_T, AC_SUB1, PLATFORM_TOKEN, SUB_TOKEN, "enc:v1:", "brokerage-typed-token"].some((s) => all.includes(s)) && status?.accountSidLast4 === AC_T.slice(-4), all.slice(0, 400))
    G.__TW.acting = null; G.__TW.session = null
    const secretsInLogs = logged.filter((l) => !/^\s*✗/.test(l)).filter((l) => [AC_A, AC_B, AC_T, AC_SUB1, PLATFORM_TOKEN, SUB_TOKEN, "nonce-FIXTURE-"].some((s) => l.includes(s)))
    check(`TR-L1 NEGATIVE nothing logged during this whole run (${logged.length} lines) carries a full AccountSid, a token or a nonce`, secretsInLogs.length === 0, secretsInLogs.slice(0, 3))
    const cardModule = tokens("app/dashboard/admin/phone-settings/twilio-byo-card.tsx")
    const cardStart = cardModule.indexOf("export function TelephoneConnectCard(")
    const cardEnd = cardModule.indexOf("export function", cardStart + 10)
    const clientSrc = cardStart < 0 ? "" : cardModule.slice(cardStart, cardEnd < 0 ? undefined : cardEnd)
    check("TR-L1 POSITIVE the Telephone card renders the account as 'ending {last four}' and never reads an account_id / token field",
      /accountSidLast4/.test(clientSrc) && !/account_id|access_token|authToken/.test(clientSrc))
  }

  // ═══ TR-X1 · OUTAGE MID-SEND ════════════════════════════════════════════════════════════════════════════════════════
  section("TR-X1 · an outage mid-send is reconciled before retry: the recovery asks the SAME account the send used, so no duplicate SMS")
  {
    const mem = seed(); G.__TW.mem = mem
    await connectA(mem, "approved")
    const atSend = await SMS.resolveSMSProviderForActor({ brokerageId: B1, userId: U.A })
    const atRecovery = await SMS.resolveSMSProviderForActor({ brokerageId: B1, userId: U.A }) // what liveRecoveryProbe asks (lib/outcomes/reconciliation-ledger.ts)
    check("TR-X1 POSITIVE the recovery's provider question resolves the SAME account and number the send used (agent A's connected account) — so a message that went out is FOUND there",
      atSend?.credentials?.apiKey === AC_A && atRecovery?.credentials?.apiKey === AC_A && atRecovery?.credentials?.fromNumber === atSend?.credentials?.fromNumber, { send: atSend?.credentials?.fromNumber, recovery: atRecovery?.credentials?.fromNumber })
    const attempted = new Date(Date.now() - 60_000).toISOString()
    const present = RL.twilioListVerdict?.({ ok: true, status: 200, data: { messages: [{ sid: "SM" + "1".repeat(32), body: "Hello from Alpha", date_created: new Date(Date.now() - 30_000).toUTCString() }] }, error: null }, attempted, "Hello from Alpha")
    const down = RL.twilioListVerdict?.({ ok: false, status: null, data: null, error: "SIMULATED outage" }, attempted, "Hello from Alpha")
    const elsewhere = RL.twilioListVerdict?.({ ok: true, status: 200, data: { messages: [] }, error: null }, attempted, "Hello from Alpha")
    check("TR-X1 POSITIVE/NEGATIVE the account's Message log decides: the message is there → accepted (not re-sent); the log cannot be read → unavailable (never 'not sent')",
      present?.kind === "accepted" && down?.kind === "unavailable", { present, down })
    check("TR-X1 CONTROL why the SAME account matters: asked of an account that did not send it (the brokerage's), the log is empty → not_accepted — the reading that would have re-sent it",
      elsewhere?.kind === "not_accepted", elsewhere)
    const reconciler = tokens("lib/outcomes/reconciliation-ledger.ts")
    check("TR-X1 POSITIVE the recovery probe asks through resolveSMSProviderForActor — the ONE resolver whose sender rule this lane extended (comment-stripped source)",
      /resolveSMSProviderForActor\(\{\s*brokerageId,\s*userId:/.test(reconciler))
  }

  // ═══ NETWORK ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("NO PROVIDER, NO NETWORK")
  check(`no fetch and no connector-gateway call was made (fetch ${G.__TW.fetches}, gateway ${G.__TW.gateway}) — every Twilio answer above was SIMULATED and counted`, G.__TW.fetches === 0 && G.__TW.gateway === 0)

  console.log(`\n ${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? " WAVE159_TW_PASS" : " WAVE159_TW_FAIL")
  console.log("\nEVIDENCE: fixture for every case (in-memory database, simulated Twilio adapter and transports, the platform's own HMAC). No official sandbox exists for Twilio Connect, the Deauthorize callback, GET IncomingPhoneNumbers or the Usa2p read: Twilio's legacy test credentials answer only POST IncomingPhoneNumbers / Messages / Calls and Lookup (others 403), and a test purchase does not change account state. No live proof was taken.")
  console.log("BLIND SPOTS: Twilio's own Connect pages (the authorize screen, the 'Charge account for usage' grant) and the exact Connect button URL are not exercised — the button target is the console's conventional /authorize/CN… form; which auth token signs a Deauthorize callback is taken from Twilio's general webhook rule (the platform's, as the app's owner) — the docs do not restate it for Connect; voice on a connected account is NOT enabled (callbacks for calls placed on a connected account would be signed by that account) — calls stay on the brokerage account; the in-memory client has no row security or CHECK, so the live owner_type CHECK (no 'office') is honoured by the code, not by this proof; an UNCERTAIN_PURCHASE event that itself fails to save leaves only the ledger reservation (purchase_uncertain) as the trace; the full crash-recovery loop for sends is proven by test:send-recovery, not re-driven here (this proof drives the resolver it asks and the verdict it reads); the platform env fallback number (TWILIO_PHONE_NUMBER) is not A2P-gated by this lane (an owner item).")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error("wave159-tw-guard crashed:", e); console.log(" WAVE159_TW_FAIL"); process.exit(1) })
