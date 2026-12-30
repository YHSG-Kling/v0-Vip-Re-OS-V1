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
 *   TR-C   (lane TR, PR #52 review) a brokerage connected through Twilio Connect sends on THAT account from the number chosen
 *          on it — for itself and its delegated members — never a managed tenant line on the connected credentials; not shared →
 *          members refused; no number / no platform token → refused; its texts wait on ITS account's registration; managed-only
 *          and typed-token tenants unchanged; every sender × state is checked by a mix finder (POSITIVE CONTROL: it flags a mix).
 *   TR-R   (lane TR, PR #52 review) a connection's registration is the campaign of the Messaging Service that HOLDS its chosen
 *          number (approved elsewhere ≠ approved); no number or a number on no service → pending with the reason; a failed read
 *          (any list, any page, a next page off messaging.twilio.com) leaves it as it was.
 *   TR-D   (lane TR) a CALL takes its account and number from the same sender decision as a text (resolveTelephoneSender,
 *          dial: true), driven through the real dialers: a Connect brokerage dials from its own number on its own account and its
 *          webhooks find it; not shared / no number / no token / no account / no line → refused, nothing dialed; the gate stack
 *          still runs first; managed-only and typed-token calls unchanged; a seat's own account is never dialed on; a mix finder
 *          over every state × door × caller (POSITIVE CONTROL: it flags the old pairing).
 *   TR-E   (lane TR) a TENANT's text refuses by name (TenantSmsSenderRefused) instead of leaving from the platform's env number:
 *          no line, a member of a brokerage that does not share its Connect account, a seat with no brokerage, a platform-owned
 *          row; the platform's own sends (no tenant named; systemSource platform_prospect_signup_link) keep the env number; a
 *          sweep of every state × tenant sender (POSITIVE CONTROL: the finder flags an env resolution).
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
import { stripComments, blankStrings, blankComments } from "./strip-comments"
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
G.__TW = { gateCalls: [] as any[], gateRefusal: null as any, mem: null as MemClient | null, session: null as any, acting: null as any, jar: new Map<string, string>(), fetches: 0, gateway: 0, oauthCodePath: 0, texts: [] as Array<{ to: string; from: string; sid: string }>, twilioCalls: [] as Array<{ name: string; args: any[] }>, twilio: {} as Record<string, (...a: any[]) => any> }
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
  "@/lib/platform/acting-context": `export async function resolveActingContext(){ return ${S}.acting ?? { ok: false, error: "Unauthorized" } }; export const resolveWriteContext = resolveActingContext; export function decideClaimedTenant(){ return { ok: false, error: "not used by this proof" } }`,
  "@/lib/providers/twilio/client": TWILIO_STUB,
  "@/lib/agentic-os/connector-gateway": `export async function callConnector(){ ${S}.gateway++; return { ok: false, status: null, data: null, error: "SIMULATED: no connector call is made by this guard" } }`,
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_svc, q){ return await q }",
  "@/lib/voice/inbound-number-binding": `export async function bindNumberToTwilioLane(){ return { ok: true } }; export function composeBusinessHoursRule(){ return "" }`,
  "@/lib/kernel/immediate-operations": `export * from ${JSON.stringify(realUrl("lib/kernel/immediate-operations.ts"))}; export async function reportOperationOutcome(){ return { ok: true } }`,
  "@/lib/billing/phone-plan-resolve": `export const TELEPHONE_NUMBER_PURCHASE_ACTION = "telephony.number.purchase"; export async function evaluateTenantNumberProvisioning(){ return { allowed: true, billing: "included", monthlyOverageCents: 0 } }; export async function readTelephoneSpend(){ return { ok: true, verdict: { allowed: true, paid: false, capRequired: false, perNumberCents: null } } }`,
  // Lane TR: the call gate stack (consent, quiet hours, suppression, autonomy, budget — lib/voice/outbound-call-gates.ts, lane AU's)
  // is a COUNTED seam here: it answers "pass" unless a case sets a refusal, so the dial proofs reach the sender decision. Its own
  // rules are its own proofs; this one proves the dialers ask it BEFORE any account or line is read (TR-D2).
  "@/lib/voice/outbound-call-gates": `export * from ${JSON.stringify(realUrl("lib/voice/outbound-call-gates.ts"))}; export async function runOutboundCallGates(i){ ${S}.gateCalls.push(i); return ${S}.gateRefusal ?? null }`,
  "@/lib/voice/a2p-registration": `export * from ${JSON.stringify(realUrl("lib/voice/a2p-registration.ts"))}; export async function kickCarrierRegistration(){ return { statusLine: "fixture: registration not filed by this guard" } }`,
}
const REEXPORTS = new Set(["@/lib/voice/a2p-registration", "@/lib/kernel/immediate-operations", "@/lib/voice/outbound-call-gates"])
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
/** Lane TR2: dispatchSms is DRIVEN to the carrier adapter. Its consumer-protection gates have their own proofs, so — for its
 *  imports only (and sendSMS's) — they answer "pass", and the adapter records which account and number the text left from. */
const SEND_PATH_STUBS: Array<[string, string, string]> = [
  ["lib/providers/dispatch.ts", "@/lib/kernel/communication-compliance", "export async function evaluateOutboundCompliance(){ return { allowed: true } }"],
  ["lib/providers/dispatch.ts", "@/lib/kernel/compliance/check-suppression", "export async function checkSuppression(){ return { suppressed: false } }"],
  ["lib/providers/dispatch.ts", "@/lib/kernel/deconflict", "export async function evaluateDeconflict(){ return { allow: true, allowed: true, decision: 'allow' } }"],
  ["lib/providers/dispatch.ts", "@/lib/providers/content-safety", "export async function contentSafetyBackstop(){ return { blocked: false } }"],
  ["lib/providers/dispatch.ts", "@/lib/kernel/providers", "export async function resolveProvider(){ return { providerKey: 'twilio' } }"],
  ["lib/providers/dispatch.ts", "@/lib/vendor-governance/usage-logger", "export async function logVendorUsage(){}"],
  ["lib/providers/dispatch.ts", "@/lib/billing/billing-access", "export async function mayUseAndAfford(){ return { allowed: true, ok: true, reason: 'fixture' } }; export const BILLING_NOTICE_SOURCES = new Set()"],
  ["lib/providers/messaging/index.ts", "@/lib/communication/tcpa-gate", "export async function enforceTCPACompliance(){ return { allowed: true } }"],
  ["lib/providers/messaging/index.ts", "./sms-adapters", `export const SMS_ADAPTERS = { twilio: async (m, c) => { ${S}.texts.push({ to: m.to, from: c.fromNumber, sid: c.apiKey }); return { success: true, messageId: "SM" + ${S}.texts.length, status: "queued", provider: "twilio" } } }`],
]
// TR2b: the two real doors — their session client is the fixture with a signed-in user; suppression answers "pass".
for (const file of ["app/actions/communications.ts", "lib/auth/require-caller.ts", "lib/communications/send-invitation.ts"]) SEND_PATH_STUBS.push([file, "@/lib/supabase/server", `export async function createClient(){ return ${S}.mem }`])
SEND_PATH_STUBS.push(["app/actions/communications.ts", "@/lib/kernel/compliance/check-suppression", "export async function checkSuppression(){ return { suppressed: false } }"])
SEND_PATH_STUBS.push(["app/actions/communications.ts", "@/services/supabaseService", "export const supabaseService = {}"])
const sendPathStub = (spec: string, parentURL: unknown): string | null => {
  let parent = ""; try { parent = decodeURIComponent(new URL(String(parentURL)).pathname) } catch { return null }
  return SEND_PATH_STUBS.find(([file, s]) => s === spec && parent.endsWith(file))?.[2] ?? null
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
    const sendStub = sendPathStub(spec, ctx?.parentURL)
    if (sendStub) return { url: dataUrl(sendStub), shortCircuit: true }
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
/** Lane TR: the account the BROKERAGE connected through Twilio Connect, and the number it chose on that account. */
const AC_BRK = "AC" + "7".repeat(32)
const NUM = { A_OWN_CONN: "+15125550101", A_LINE: "+13055550111", MAIN: "+13055550100", T1: "+13055550121", T2: "+13055550122", B2_MAIN: "+14155550100", BRK_CONN: "+13055550190" }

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
  if (over.a2p !== null) creds.push({ id: "pc-a2p-b1", brokerage_id: B1, platform: "twilio_a2p", is_active: true, config: over.a2p ?? { campaign_sid: "QE" + "0".repeat(32), campaign_status: "VERIFIED", attached_number_sids: ["PN-n-a", "PN-n-t2", "PN-n-t1", "PN-n-main"] } })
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
    // FIXTURE MOVED (wave 160 F6): a local line is "approved" only once its Twilio record is in the campaign's sender pool.
    tenant_phone_numbers: [
      { id: "n-a", twilio_number_sid: "PN-n-a", brokerage_id: B1, phone_number: NUM.A_LINE, phone_digits: NUM.A_LINE.slice(1), agent_user_id: U.A, scope_type: "agent", team_id: null, location_id: null, is_active: true },
      { id: "n-t2", twilio_number_sid: "PN-n-t2", brokerage_id: B1, phone_number: NUM.T2, phone_digits: NUM.T2.slice(1), agent_user_id: null, scope_type: "team", team_id: TEAM2, location_id: null, is_active: true },
      { id: "n-t1", twilio_number_sid: "PN-n-t1", brokerage_id: B1, phone_number: NUM.T1, phone_digits: NUM.T1.slice(1), agent_user_id: null, scope_type: "team", team_id: TEAM1, location_id: null, is_active: true },
      { id: "n-main", twilio_number_sid: "PN-n-main", brokerage_id: B1, phone_number: NUM.MAIN, phone_digits: NUM.MAIN.slice(1), agent_user_id: null, scope_type: "brokerage", team_id: null, location_id: null, is_active: true },
      { id: "n-b2", twilio_number_sid: "PN-n-b2", brokerage_id: B2, phone_number: NUM.B2_MAIN, phone_digits: NUM.B2_MAIN.slice(1), agent_user_id: null, scope_type: "brokerage", team_id: null, location_id: null, is_active: true },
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
  const OUT = await load("lib/voice/twilio-outbound.ts")
  for (const [n, m] of Object.entries({ TT, GATE, CC, TV, NP, VA, SMS, AUTH, DEAUTH, RL, OUT })) if ((m as any).__err) console.log(`  · ${n} did not load: ${(m as any).__err}`)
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
      // Pin moved (wave 159 round QZ, lane SD): the second half asked the end-user not-set-up message to interpolate this constant —
      // the setup text the owner ruled off the screen (TR-S3 NEGATIVE below). The rule is the same: ONE constant names the door,
      // and the code that hands out the Connect state uses it (the nonce cookie is scoped to that path), comments blanked.
      TT.TWILIO_CONNECT_AUTHORIZE_PATH === `/api/integrations/oauth/${TT.TWILIO_CONNECT_PROVIDER}` && /path: TWILIO_CONNECT_AUTHORIZE_PATH\b/.test(blankComments(raw("app/actions/voice-tenancy.ts"))), TT.TWILIO_CONNECT_AUTHORIZE_PATH)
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
    // Pin updated (wave 159 round QZ, lane SD — owner ruling: the screen speaks to the person who can act and never prints env-var
    // names, routes or setup text to an end user): the same rule — plain, names who acts (the platform) and what works meanwhile
    // (the platform-managed number) — with the developer details now asserted ABSENT. They live in lib/voice/twilio-tenancy.ts.
    check("TR-S3 NEGATIVE with no Connect App configured the start says so PLAINLY and who acts (the platform) and what works meanwhile — no URL, no success, and no env-var name, route or 'isn't available' on screen",
      // PIN MOVED (wave 159 round QZ, lane WE): "what works meanwhile" is the brokerage's own numbers — "the platform-managed
      // number" claimed a number the brokerage may not have. Same rule: plain, who acts, what works meanwhile.
      noApp?.ok === false && noApp?.notSetUp === true && /platform still has to finish connecting Twilio/.test(noApp.error) && /\bcalls and texts\b[^.]*\bbrokerage's own numbers\b/.test(noApp.error)
        && !/TWILIO_[A-Z_]+|\/api\/|isn't available|not available/.test(noApp.error), noApp)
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
  // FIXTURE MOVED (wave 160 lane LV-COMMS): choosing a number now points its texts at the inbound route, and texts wait for one
  // delivered reply. The simulated carrier answers the binding and the reply is recorded; the sender rules judged are unchanged.
  const inboundDeps = { appUrl: "https://app.example.test", binder: async () => ({ ok: true, error: null }) }
  const connectA = async (mem: MemClient, registration: string) => {
    await connectVia(mem, ACTOR.A, { type: "agent", id: U.A }, AC_A)
    const reader = { findNumber: async (creds: any, e164: string) => ({ ok: true, status: 200, data: creds.accountSid === AC_A && e164 === NUM.A_OWN_CONN ? { sid: "PN" + "a".repeat(32) } : null, error: null }) }
    const chosen = await TC.chooseConnectionNumber(mem, { brokerageId: B1, owner: { type: "agent", id: U.A }, e164: NUM.A_OWN_CONN }, { reader, platformToken: PLATFORM_TOKEN, ...inboundDeps })
    const row = byoRows(mem).find((r) => r.owner_id === U.A)
    if (row) row.config = { ...row.config, registration: { status: registration, checked_at: null } }
    if (row && chosen?.ok) await TC.markConnectionInboundProven(mem, { connectionId: row.id, brokerageId: B1, toNumber: NUM.A_OWN_CONN })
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
    // FIXTURE MOVED (wave 160 lane LV-COMMS): texts wait for one delivered reply — recorded here as the number's proof.
    trow.config = { ...trow.config, from_number: "+13055550177", registration: { status: "approved" }, inbound_route: { proven_number: "+13055550177" } }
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
    // The rule is module-private (lane TR2); it is driven through the one sender decision that applies it.
    const pickedR = await TT.resolveTelephoneSender(mem, { brokerageId: B1, sender: { kind: "agent", userId: U.C }, purpose: "voice" })
    const picked = { phone_number: pickedR?.fromNumber }
    check("TR-S1 NEGATIVE the ONE rule never gives C another agent's line or another team's line — C gets the brokerage main line", picked?.phone_number === NUM.MAIN, picked)
    const noMain = seed(); noMain.tables.tenant_phone_numbers = noMain.tables.tenant_phone_numbers.filter((n) => n.phone_number !== NUM.MAIN)
    const onlyOthers = await TT.resolveTelephoneSender(noMain, { brokerageId: B1, sender: { kind: "agent", userId: U.C }, purpose: "voice" })
    check("TR-S1 NEGATIVE with no main line, C gets NOTHING (never list[0]) — the resolver then says no_number", onlyOthers?.ok === false && onlyOthers.reason === "no_number", onlyOthers)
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
    // PIN MOVED (lane TR, Dec 23): only the campaign of the Messaging Service that HOLDS the connection's number counts, so this
    // simulated account now lists A's number on its one service (GET /v1/Services/{sid}/PhoneNumbers). The old shape — the
    // number on no service — is kept below (TR-R4 REGRESSION CONTROL) and must now read 'pending', never the service's word.
    const calls: string[] = []
    const transport = (camp: string | null, failAt: string | null = null) => async (req: any) => {
      calls.push(req.path)
      if (failAt && req.path.includes(failAt)) return { ok: false, status: 503, data: null, error: "SIMULATED outage" }
      if (req.path.startsWith("/v1/Services?")) return { ok: true, status: 200, data: { services: [{ sid: "MG" + "0".repeat(32) }] }, error: null }
      if (req.path.endsWith("/PhoneNumbers")) return { ok: true, status: 200, data: { phone_numbers: [{ sid: "PN" + "a".repeat(32), phone_number: NUM.A_OWN_CONN }], meta: { next_page_url: null } }, error: null }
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

  // ═══ TR-C · LANE TR (PR #52 review, Dec 23) · A BROKERAGE CONNECTED THROUGH TWILIO CONNECT ════════════════════════════
  // The brokerage rung used to pick a TENANT line (bought in the managed subaccount) and send it with the brokerage account's
  // credentials — which, for a Connect brokerage, are the CONNECTED AccountSid with the platform token. Twilio refuses a From
  // that is not in the account, and the number the brokerage chose on its own account was never used. Every case below is
  // driven through resolveTelephoneSender (and the real SMS resolver) on the in-memory database.
  const BRK = { type: "brokerage", id: B1 }
  const BRK_PN = "PN" + "7".repeat(32)
  const brkReader = { findNumber: async (creds: any, e164: string) => ({ ok: true, status: 200, data: creds.accountSid === AC_BRK && e164 === NUM.BRK_CONN ? { sid: BRK_PN } : null, error: null }) }
  /** The brokerage admin connects the brokerage's own account; optionally chooses its number (verified IN that account). */
  const connectBrokerage = async (mem: MemClient, opts: { chooseNumber?: boolean; registration?: string; delegate?: boolean } = {}) => {
    const connected = await connectVia(mem, ACTOR.ADMIN, BRK, AC_BRK)
    const chosen = opts.chooseNumber === false ? null : await TC.chooseConnectionNumber(mem, { brokerageId: B1, owner: BRK, e164: NUM.BRK_CONN }, { reader: brkReader, platformToken: PLATFORM_TOKEN, ...inboundDeps })
    const row = byoRows(mem).find((r) => r.owner_type === "brokerage" && r.owner_id === B1)
    if (row && chosen?.ok) await TC.markConnectionInboundProven(mem, { connectionId: row.id, brokerageId: B1, toNumber: NUM.BRK_CONN })
    const proven = byoRows(mem).find((r) => r.id === row?.id)
    if (row && proven) row.config = proven.config
    if (row) row.config = { ...row.config, registration: { status: opts.registration ?? "approved", checked_at: null }, ...(opts.delegate === false ? { delegate_to_members: false } : {}) }
    return { connected, chosen, row }
  }
  const MANAGED_LINES = [NUM.A_LINE, NUM.MAIN, NUM.T1, NUM.T2]
  /** THE MIX FINDER: an account's credentials paired with a number that is not on that account. A connected (Connect) account is
   *  paired ONLY with the number chosen on it; a managed line ONLY with the managed (or typed) account that holds it. */
  const mixOf = (r: any): string | null => {
    if (!r?.ok) return null
    const sid = r.creds?.accountSid, from = r.fromNumber
    if (sid === AC_BRK && from !== NUM.BRK_CONN) return `connected brokerage account ${String(sid).slice(-4)} with ${from}`
    if (from === NUM.BRK_CONN && sid !== AC_BRK) return `the connected brokerage number with account ${String(sid).slice(-4)}`
    if (MANAGED_LINES.includes(from) && r.creds?.method === "connect") return `a managed line ${from} with Connect credentials`
    return null
  }
  const SENDERS: Array<[string, any]> = [["brokerage", { kind: "brokerage" }], ["agent A", { kind: "agent", userId: U.A }], ["agent B", { kind: "agent", userId: U.B }], ["agent C", { kind: "agent", userId: U.C }], ["team One", { kind: "team", teamId: TEAM1 }], ["team Two", { kind: "team", teamId: TEAM2 }]]

  section("TR-C (lane TR) · a brokerage connected through Twilio Connect sends on ITS account from the number chosen ON it — never a managed line")
  {
    const mem = seed(); G.__TW.mem = mem
    const { connected, chosen, row } = await connectBrokerage(mem)
    check("TR-C SETUP the brokerage admin connects the brokerage's own account (Connect) and chooses a number verified to be IN it",
      connected?.outcome === "connected" && chosen?.ok === true && row?.account_id === AC_BRK && row?.config?.from_number === NUM.BRK_CONN && row?.config?.from_number_sid === BRK_PN, { connected, chosen })
    const b = await TT.resolveTelephoneSender(mem, { brokerageId: B1, sender: { kind: "brokerage" }, purpose: "voice" })
    check("TR-C1 POSITIVE (RED AT BASE) the brokerage → brokerage_connection: the CONNECTED AccountSid with the platform token, from the number chosen ON that account, payer the connected account — not a tenant line from the managed subaccount",
      b?.ok === true && b.rung === "brokerage_connection" && b.creds.accountSid === AC_BRK && b.creds.authToken === PLATFORM_TOKEN && b.creds.method === "connect"
        && b.fromNumber === NUM.BRK_CONN && b.account.payer === "connected_account" && b.account.owner?.type === "brokerage" && b.connectionId === row?.id, b)
    const members: Record<string, any> = {}
    for (const [label, who] of [["A", U.A], ["B", U.B], ["C", U.C]] as const) members[label] = await TT.resolveTelephoneSender(mem, { brokerageId: B1, sender: { kind: "agent", userId: who }, purpose: "voice" })
    check("TR-C1 POSITIVE (RED AT BASE) delegated members — A (its own managed line), B (team One's line), C (neither) — send on the brokerage's connected account from ITS chosen number; none of the managed lines rides those credentials",
      Object.values(members).every((m: any) => m?.ok === true && m.rung === "brokerage_connection" && m.creds.accountSid === AC_BRK && m.fromNumber === NUM.BRK_CONN && !MANAGED_LINES.includes(m.fromNumber)),
      Object.fromEntries(Object.entries(members).map(([k, m]: [string, any]) => [k, m?.ok ? { rung: m.rung, sid4: String(m.creds?.accountSid).slice(-4), from: m.fromNumber } : m])))
    G.__TW.mem = mem
    const sms = await settle(() => SMS.resolveSMSProviderForActor({ brokerageId: B1 }))
    check("TR-C1 POSITIVE (the real SMS resolver, RED AT BASE) the brokerage's text goes from its chosen number on its connected account (approved there) — not a managed line, not the env fallback",
      (sms.value as any)?.credentials?.apiKey === AC_BRK && (sms.value as any)?.credentials?.fromNumber === NUM.BRK_CONN && (sms.value as any)?.isEnvFallback === false,
      { from: (sms.value as any)?.credentials?.fromNumber, sid4: String((sms.value as any)?.credentials?.apiKey ?? "").slice(-4), threw: sms.threw })

    // The governing registration is the CONNECTED account's — the tenant lines' VERIFIED 10DLC campaign (twilio_a2p) does not
    // clear a number on another account.
    const memP = seed(); G.__TW.mem = memP
    await connectBrokerage(memP, { registration: "pending" })
    const held = await TT.resolveTelephoneSender(memP, { brokerageId: B1, sender: { kind: "brokerage" }, purpose: "sms" })
    const heldVoice = await TT.resolveTelephoneSender(memP, { brokerageId: B1, sender: { kind: "brokerage" }, purpose: "voice" })
    check("TR-C2 NEGATIVE (RED AT BASE) the connected number texts only on ITS account's registration: pending on the connection while the tenant lines' campaign is VERIFIED → held (not_registered, pending); calls still resolve on the connected account",
      held?.ok === false && held.reason === "not_registered" && held.registration === "pending" && heldVoice?.ok === true && heldVoice.creds.accountSid === AC_BRK && heldVoice.fromNumber === NUM.BRK_CONN, { held, heldVoice: heldVoice?.ok })

    // Every refusal stays: not shared with members, no number chosen, no platform token, inactive seat.
    const memOff = seed(); G.__TW.mem = memOff
    await connectBrokerage(memOff, { delegate: false })
    const cOff = await TT.resolveTelephoneSender(memOff, { brokerageId: B1, sender: { kind: "agent", userId: U.C }, purpose: "voice" })
    const aOff = await TT.resolveTelephoneSender(memOff, { brokerageId: B1, sender: { kind: "agent", userId: U.A }, purpose: "voice" })
    const bOff = await TT.resolveTelephoneSender(memOff, { brokerageId: B1, sender: { kind: "brokerage" }, purpose: "voice" })
    check("TR-C3 NEGATIVE the brokerage does not share its account: members C and A are REFUSED (no_account, 'not shared') — no managed line on any account; the brokerage itself still sends on its own",
      cOff?.ok === false && cOff.reason === "no_account" && /not shared/.test(cOff.message) && aOff?.ok === false && aOff.reason === "no_account" && bOff?.ok === true && bOff.creds.accountSid === AC_BRK && bOff.fromNumber === NUM.BRK_CONN, { cOff, aOff, bOff: bOff?.ok })
    const memN = seed(); G.__TW.mem = memN
    await connectBrokerage(memN, { chooseNumber: false })
    const nB = await TT.resolveTelephoneSender(memN, { brokerageId: B1, sender: { kind: "brokerage" }, purpose: "voice" })
    const nC = await TT.resolveTelephoneSender(memN, { brokerageId: B1, sender: { kind: "agent", userId: U.C }, purpose: "voice" })
    check("TR-C3 NEGATIVE (RED AT BASE) no number chosen on the connected account → REFUSED (connection_needs_number) for the brokerage and its members — never a managed line on the connected credentials",
      nB?.ok === false && nB.reason === "connection_needs_number" && nC?.ok === false && nC.reason === "connection_needs_number", { nB, nC })
    G.__TW.mem = mem
    delete process.env.TWILIO_AUTH_TOKEN
    const noTok = await TT.resolveTelephoneSender(mem, { brokerageId: B1, sender: { kind: "brokerage" }, purpose: "voice" })
    const noTokC = await TT.resolveTelephoneSender(mem, { brokerageId: B1, sender: { kind: "agent", userId: U.C }, purpose: "voice" })
    process.env.TWILIO_AUTH_TOKEN = PLATFORM_TOKEN
    check("TR-C3 NEGATIVE no platform token on hand → REFUSED for the brokerage and its members — never quietly moved onto the managed subaccount or a managed line",
      noTok?.ok === false && noTokC?.ok === false && ![AC_SUB1, ...MANAGED_LINES].some((s) => JSON.stringify([noTok, noTokC]).includes(s)), { noTok, noTokC })
    const susp = await TT.resolveTelephoneSender(mem, { brokerageId: B1, sender: { kind: "agent", userId: U.SUSP }, purpose: "voice" })
    check("TR-C3 NEGATIVE a SUSPENDED seat on a Connect brokerage gets nothing (seat_inactive)", susp?.ok === false && susp.reason === "seat_inactive", susp)

    // A managed-only tenant, and a brokerage that TYPED its own token, are unchanged.
    const memM = seed(); G.__TW.mem = memM
    const managed: Record<string, any> = {}
    for (const [label, who] of SENDERS) managed[label] = await TT.resolveTelephoneSender(memM, { brokerageId: B1, sender: who, purpose: "sms" })
    check("TR-C4 POSITIVE a MANAGED-only tenant is unchanged: brokerage → MAIN, A → A's line, B → team One's, C → MAIN, team One → its line, team Two → its line — all on the managed subaccount, registration from its campaign",
      managed["brokerage"]?.ok && managed["brokerage"].rung === "brokerage_account" && managed["brokerage"].fromNumber === NUM.MAIN && managed["agent A"]?.fromNumber === NUM.A_LINE && managed["agent B"]?.fromNumber === NUM.T1
        && managed["agent C"]?.fromNumber === NUM.MAIN && managed["team One"]?.fromNumber === NUM.T1 && managed["team Two"]?.fromNumber === NUM.T2
        && Object.values(managed).every((m: any) => m?.ok === true && m.creds.accountSid === AC_SUB1 && m.account.payer === "platform_managed" && m.registration === "approved"),
      Object.fromEntries(Object.entries(managed).map(([k, m]: [string, any]) => [k, m?.ok ? { rung: m.rung, from: m.fromNumber } : m])))
    const memTyped = seed(); G.__TW.mem = memTyped
    memTyped.tables.platform_credentials.push({ id: "pc-byo-typed-tr", brokerage_id: B1, platform: "twilio_byo", account_id: AC_T, access_token: "typed-token-FIXTURE-0123456789", owner_type: "brokerage", owner_id: B1, is_active: true, config: { method: "token" } })
    const typed = await TT.resolveTelephoneSender(memTyped, { brokerageId: B1, sender: { kind: "brokerage" }, purpose: "sms" })
    check("TR-C4 POSITIVE a brokerage that TYPED its own token is unchanged: its typed account and token, the brokerage MAIN line it holds, registration from the brokerage's campaign",
      typed?.ok === true && typed.rung === "brokerage_connection" && typed.creds.accountSid === AC_T && typed.creds.method === "token" && typed.fromNumber === NUM.MAIN && typed.registration === "approved", typed)

    // MIXING IS IMPOSSIBLE: every sender × every state, each answer checked by the mix finder.
    const states: Array<[string, () => Promise<MemClient>]> = [
      ["managed only", async () => seed()],
      ["Connect brokerage, number chosen", async () => { const m = seed(); G.__TW.mem = m; await connectBrokerage(m); return m }],
      ["Connect brokerage, not shared", async () => { const m = seed(); G.__TW.mem = m; await connectBrokerage(m, { delegate: false }); return m }],
      ["Connect brokerage, no number", async () => { const m = seed(); G.__TW.mem = m; await connectBrokerage(m, { chooseNumber: false }); return m }],
      ["Connect brokerage revoked", async () => { const m = seed(); G.__TW.mem = m; await connectBrokerage(m); await TC.revokeTelephoneConnection(m, { accountSid: AC_BRK, brokerageId: B1 }); return m }],
      ["Connect brokerage + agent A's own Connect", async () => { const m = seed(); G.__TW.mem = m; await connectBrokerage(m); await connectA(m, "approved"); return m }],
    ]
    const mixes: string[] = []
    let judged = 0, resolved = 0
    for (const [state, make] of states) {
      const m = await make(); G.__TW.mem = m
      for (const [label, who] of SENDERS) {
        for (const purpose of ["voice", "sms"] as const) {
          const r = await TT.resolveTelephoneSender(m, { brokerageId: B1, sender: who, purpose })
          judged++; if (r?.ok) resolved++
          const mix = mixOf(r)
          if (mix) mixes.push(`${state} · ${label} · ${purpose}: ${mix}`)
        }
      }
    }
    check(`TR-C5 NEGATIVE (RED AT BASE) MIXING IS IMPOSSIBLE: ${judged} answers (${states.length} states × ${SENDERS.length} senders × voice/sms, ${resolved} resolved) — no account's credentials ever carry a number held by another account`,
      mixes.length === 0 && judged === states.length * SENDERS.length * 2 && resolved > 0, mixes.slice(0, 6))
    check("TR-C5 POSITIVE CONTROL the mix finder sees a mix: the connected AccountSid with A's managed line, and the connected number on the managed subaccount, are both flagged — a clean pairing is not",
      !!mixOf({ ok: true, creds: { accountSid: AC_BRK, method: "connect" }, fromNumber: NUM.A_LINE }) && !!mixOf({ ok: true, creds: { accountSid: AC_SUB1 }, fromNumber: NUM.BRK_CONN })
        && !!mixOf({ ok: true, creds: { accountSid: AC_T, method: "connect" }, fromNumber: NUM.MAIN }) && mixOf({ ok: true, creds: { accountSid: AC_BRK, method: "connect" }, fromNumber: NUM.BRK_CONN }) === null
        && mixOf({ ok: true, creds: { accountSid: AC_SUB1, method: undefined }, fromNumber: NUM.MAIN }) === null)
  }

  // ═══ TR-R · LANE TR (PR #52 review, Dec 23) · THE REGISTRATION IS THE CAMPAIGN OF THE SERVICE HOLDING THE NUMBER ═════════
  section("TR-R (lane TR) · a connection's registration is the campaign on the Messaging Service that HOLDS its chosen number — never another service's")
  {
    const MG_A = "MG" + "a".repeat(32), MG_B = "MG" + "b".repeat(32)
    const A_PN = "PN" + "a".repeat(32)
    type Sim = { services: string[]; numbersOn: Record<string, Array<{ sid?: string | null; phone_number?: string | null }>>; campaigns: Record<string, string[]>; failAt?: string; page2?: { service: string; host?: string } }
    const simCalls: string[] = []
    /** A simulated connected account (docs-shaped answers: services[], phone_numbers[] {sid, phone_number}, compliance[]). */
    const sim = (s: Sim) => async (req: any) => {
      simCalls.push(req.path)
      if (s.failAt && req.path.includes(s.failAt)) return { ok: false, status: 503, data: null, error: "SIMULATED outage" }
      if (req.path.startsWith("/v1/Services?")) return { ok: true, status: 200, data: { services: s.services.map((sid) => ({ sid })), meta: { next_page_url: null } }, error: null }
      const m = /^\/v1\/Services\/([^/]+)\/PhoneNumbers(\?.*)?$/.exec(req.path)
      if (m) {
        const list = s.numbersOn[m[1]] ?? []
        if (s.page2?.service === m[1] && !m[2]) return { ok: true, status: 200, data: { phone_numbers: [], meta: { next_page_url: `${s.page2.host ?? "https://messaging.twilio.com"}/v1/Services/${m[1]}/PhoneNumbers?PageSize=50&Page=1&PageToken=PT1` } }, error: null }
        return { ok: true, status: 200, data: { phone_numbers: list, meta: { next_page_url: null } }, error: null }
      }
      const c = /^\/v1\/Services\/([^/]+)\/Compliance\/Usa2p$/.exec(req.path)
      if (c) return { ok: true, status: 200, data: { compliance: (s.campaigns[c[1]] ?? []).map((campaign_status) => ({ campaign_status })) }, error: null }
      return { ok: false, status: 404, data: null, error: `SIMULATED: unscripted ${req.path}` }
    }
    const ownerA = { type: "agent", id: U.A }
    const statusOf = (m: MemClient) => byoRows(m).find((r) => r.owner_id === U.A)?.config?.registration
    const syncWith = (m: MemClient, s: Sim) => TC.syncConnectionRegistration(m, { brokerageId: B1, owner: ownerA }, { transport: sim(s), platformToken: PLATFORM_TOKEN })
    const onA = { sid: A_PN, phone_number: NUM.A_OWN_CONN }

    const m1 = seed(); G.__TW.mem = m1
    await connectA(m1, "pending")
    const r1 = await syncWith(m1, { services: [MG_A, MG_B], numbersOn: { [MG_A]: [{ sid: "PN" + "9".repeat(32), phone_number: "+13055550999" }], [MG_B]: [onA] }, campaigns: { [MG_A]: ["VERIFIED"], [MG_B]: ["IN_PROGRESS"] } })
    check("TR-R1 NEGATIVE (RED AT BASE) an APPROVED campaign on service A while the number sits on service B (campaign IN_PROGRESS) → registered, NOT approved — and recorded so",
      r1?.ok === true && r1.registration === "registered" && r1.reason === "campaign_status" && statusOf(m1)?.status === "registered", { r1, rec: statusOf(m1) })
    const held = await TT.resolveTelephoneSender(m1, { brokerageId: B1, sender: { kind: "agent", userId: U.A }, purpose: "sms" })
    check("TR-R1 NEGATIVE (RED AT BASE) …so agent A's text stays HELD (not_registered, registered)", held?.ok === false && held.reason === "not_registered" && held.registration === "registered", held)
    const r1b = await syncWith(m1, { services: [MG_A, MG_B], numbersOn: { [MG_A]: [], [MG_B]: [onA] }, campaigns: { [MG_A]: ["VERIFIED"] } })
    check("TR-R1 NEGATIVE (RED AT BASE) approved on A, the number on B which has NO campaign → pending (no_campaign_on_number_service)",
      r1b?.ok === true && r1b.registration === "pending" && r1b.reason === "no_campaign_on_number_service" && statusOf(m1)?.reason === "no_campaign_on_number_service", r1b)
    const r1c = await syncWith(m1, { services: [MG_A, MG_B], numbersOn: { [MG_A]: [], [MG_B]: [] }, campaigns: { [MG_A]: ["VERIFIED"], [MG_B]: ["VERIFIED"] } })
    check("TR-R1 NEGATIVE (RED AT BASE) the number on NO Messaging Service while every service's campaign is VERIFIED → pending, reason recorded (number_on_no_messaging_service)",
      r1c?.ok === true && r1c.registration === "pending" && r1c.reason === "number_on_no_messaging_service" && statusOf(m1)?.status === "pending" && statusOf(m1)?.reason === "number_on_no_messaging_service", r1c)

    const r2 = await syncWith(m1, { services: [MG_A, MG_B], numbersOn: { [MG_A]: [onA], [MG_B]: [] }, campaigns: { [MG_A]: ["VERIFIED"], [MG_B]: ["FAILED"] } })
    const sent = await TT.resolveTelephoneSender(m1, { brokerageId: B1, sender: { kind: "agent", userId: U.A }, purpose: "sms" })
    check("TR-R2 POSITIVE the number on the APPROVED service A (B's campaign FAILED) → approved (campaign_status), and agent A's text resolves",
      r2?.ok === true && r2.registration === "approved" && r2.reason === "campaign_status" && sent?.ok === true && sent.fromNumber === NUM.A_OWN_CONN, { r2, sent: sent?.ok })
    const r2s = await syncWith(m1, { services: [MG_B, MG_A], numbersOn: { [MG_A]: [{ sid: A_PN, phone_number: null }], [MG_B]: [] }, campaigns: { [MG_A]: ["VERIFIED"], [MG_B]: ["FAILED"] } })
    check("TR-R2 POSITIVE the number is recognised on its service by the PN SID verified when it was chosen, too", r2s?.ok === true && r2s.registration === "approved", r2s)
    const r2p = await syncWith(m1, { services: [MG_A], numbersOn: { [MG_A]: [onA] }, campaigns: { [MG_A]: ["VERIFIED"] }, page2: { service: MG_A } })
    check("TR-R2 POSITIVE the service's number list is followed past its first page (meta.next_page_url on messaging.twilio.com)", r2p?.ok === true && r2p.registration === "approved", r2p)

    const m3 = seed(); G.__TW.mem = m3
    await connectVia(m3, ACTOR.A, ownerA, AC_A)
    const rowN = byoRows(m3).find((r) => r.owner_id === U.A)!
    rowN.config = { ...rowN.config, registration: { status: "approved", checked_at: null } }
    simCalls.length = 0
    const r3 = await syncWith(m3, { services: [MG_A], numbersOn: { [MG_A]: [onA] }, campaigns: { [MG_A]: ["VERIFIED"] } })
    check("TR-R3 NEGATIVE (RED AT BASE) NO number chosen → pending (no_sending_number), recorded — a stale 'approved' does not survive, and no campaign of the account is consulted (Twilio not asked)",
      r3?.ok === true && r3.registration === "pending" && r3.reason === "no_sending_number" && statusOf(m3)?.status === "pending" && statusOf(m3)?.reason === "no_sending_number" && simCalls.length === 0, { r3, calls: simCalls.length })

    const m4 = seed(); G.__TW.mem = m4
    await connectA(m4, "pending")
    const ok4 = await syncWith(m4, { services: [MG_A], numbersOn: { [MG_A]: [onA] }, campaigns: { [MG_A]: ["VERIFIED"] } })
    const failures: Record<string, any> = {}
    const failCases: Array<[string, Sim]> = [
      ["the services list", { services: [MG_A], numbersOn: { [MG_A]: [] }, campaigns: { [MG_A]: ["FAILED"] }, failAt: "/v1/Services?" }],
      ["the service's number list", { services: [MG_A], numbersOn: { [MG_A]: [] }, campaigns: { [MG_A]: ["FAILED"] }, failAt: "/PhoneNumbers" }],
      ["the campaign list", { services: [MG_A], numbersOn: { [MG_A]: [onA] }, campaigns: { [MG_A]: ["FAILED"] }, failAt: "/Compliance/" }],
      ["a next page on another host", { services: [MG_A], numbersOn: { [MG_A]: [] }, campaigns: { [MG_A]: ["FAILED"] }, page2: { service: MG_A, host: "https://attacker.example" } }],
    ]
    for (const [label, s] of failCases) {
      const r = await syncWith(m4, s)
      failures[label] = { ok: r?.ok, status: statusOf(m4)?.status }
    }
    check("TR-R4 NEGATIVE a read that fails — the services list, the service's number list, the campaign list, or a next page off messaging.twilio.com — leaves the status AS IT WAS (approved stays approved; never downgraded, never guessed)",
      ok4?.ok === true && ok4.registration === "approved" && Object.values(failures).every((f: any) => f.ok === false && f.status === "approved"), failures)
    // REGRESSION CONTROL for the moved TR-S2 pin: the account shape TR-S2 used before (one service, its campaign, the number on
    // NO service) — which the old rule called approved — now reads pending.
    const r4old = await syncWith(m4, { services: ["MG" + "0".repeat(32)], numbersOn: {}, campaigns: { ["MG" + "0".repeat(32)]: ["VERIFIED"] } })
    check("TR-R4 REGRESSION CONTROL the old TR-S2 account (a VERIFIED campaign, the number on no service) — approved under the old rule — is now pending (number_on_no_messaging_service)",
      r4old?.ok === true && r4old.registration === "pending" && r4old.reason === "number_on_no_messaging_service", r4old)
  }

  // ═══ TR-D · LANE TR (Dec 23) · A CALL TAKES ITS ACCOUNT AND NUMBER FROM THE SAME SENDER DECISION AS A TEXT ══════════════
  // The two dialers (lib/voice/twilio-outbound.ts placeOutboundAiCall and placeWhisperBridgeCall) read the line (pickTelephoneLine on
  // the tenant lines) and the account (resolveTenantTwilioCreds) APART — so a brokerage connected through Twilio Connect dialed a
  // managed line on the connected account's credentials. Driven here through the REAL dialers: the Twilio adapter is the counted
  // stub (placeCall records the account and the From it was handed), the gate stack the counted seam above.
  section("TR-D (lane TR) · a call takes its account AND its number from the same sender decision a text uses — never mixed")
  {
    const CALLEE = "+13055550999"
    const C_TR = "c0000000-0000-4000-8000-0000000000c1"
    const dialsOf = () => (G.__TW.twilioCalls as Array<{ name: string; args: any[] }>).filter((c) => c.name === "placeCall")
    const resetDials = () => { G.__TW.twilioCalls = []; G.__TW.twilio = { placeCall: async () => ({ ok: true, status: 201, data: { sid: "CA" + "e".repeat(32) }, error: null }) }; G.__TW.gateCalls = []; G.__TW.gateRefusal = null }
    /** One AI dial through the real chokepoint; what reached Twilio (account, From) and what was written. */
    const aiDial = async (mem: MemClient, agentUserId: string | null) => {
      G.__TW.mem = mem; resetDials()
      const r = await settle(() => OUT.placeOutboundAiCall(mem, { toNumber: CALLEE, contactId: null, brokerageId: B1, agentUserId, initiatedBy: U.ADMIN, objective: "fixture: lane TR call", transactional: true }))
      const d = dialsOf()
      return { r: r.value as any, threw: r.threw, dials: d.length, creds: d[0]?.args?.[0], from: d[0]?.args?.[1]?.from ?? null, gate: G.__TW.gateCalls.length,
        row: (mem.tables.voice_calls ?? []).find((v) => v.vendor_call_id === "CA" + "e".repeat(32)) ?? null }
    }
    /** The agent's own whisper bridge (the session seat's), through the real door's chokepoint; the verified line is the proof's seam. */
    const bridge = async (mem: MemClient) => {
      G.__TW.mem = mem; resetDials()
      if (!(mem.tables.contacts ?? []).some((c) => c.id === C_TR)) (mem.tables.contacts ??= []).push({ id: C_TR, contact_id: "cc000000-0000-4000-8000-0000000000c1", brokerage_id: B1, agent_id: AGENT.A, first_name: "Pat", last_name: "Buyer", phone: CALLEE, deleted_at: null })
      const r = await settle(() => OUT.placeWhisperBridgeCall(mem, { viewer: { userId: U.A, brokerageId: B1, userType: "agent", agentId: AGENT.A }, targetId: C_TR, context: "fixture: lane TR bridge" },
        { verifiedAgentLine: async () => ({ ok: true, number: "+13055550888" }) }))
      const d = dialsOf()
      return { r: r.value as any, threw: r.threw, dials: d.length, creds: d[0]?.args?.[0], from: d[0]?.args?.[1]?.from ?? null, gate: G.__TW.gateCalls.length }
    }
    const pair = (x: any) => x?.dials ? { ok: true, creds: x.creds, fromNumber: x.from } : null
    const view = (x: any) => x?.dials ? { sid4: String(x.creds?.accountSid ?? "").slice(-4), from: x.from } : { refused: x?.r?.error ?? x?.threw, blockReason: x?.r?.blockReason }

    // 1. A Connect brokerage dials from ITS number, with ITS credentials — for itself and its delegated members, on both doors.
    const mem = seed(); await connectBrokerage(mem)
    const own = await aiDial(mem, null)
    check("TR-D1 POSITIVE (RED AT BASE) the AI dial of a brokerage connected through Twilio Connect → placed on the CONNECTED account (its AccountSid, the platform token) from the number chosen ON it; the call row and the result name that number",
      own.dials === 1 && own.creds?.accountSid === AC_BRK && own.creds?.authToken === PLATFORM_TOKEN && own.from === NUM.BRK_CONN && own.r?.ok === true && own.r.fromNumber === NUM.BRK_CONN && own.row?.phone_from === NUM.BRK_CONN,
      { own: view(own), row: own.row?.phone_from, threw: own.threw })
    const members: Record<string, any> = {}
    for (const [label, who] of [["A", U.A], ["B", U.B], ["C", U.C]] as const) members[label] = await aiDial(mem, who)
    check("TR-D1 POSITIVE (RED AT BASE) AI dials naming members A (its own managed line), B (team One's) and C → the connected account from ITS number — no managed line rides those credentials",
      Object.values(members).every((m: any) => m.dials === 1 && m.creds?.accountSid === AC_BRK && m.from === NUM.BRK_CONN), Object.fromEntries(Object.entries(members).map(([k, m]) => [k, view(m)])))
    const br = await bridge(mem)
    check("TR-D1 POSITIVE (RED AT BASE) agent A's whisper bridge on the Connect brokerage → the agent leg on the connected account from ITS number",
      br.dials === 1 && br.creds?.accountSid === AC_BRK && br.from === NUM.BRK_CONN && br.r?.ok === true, { br: view(br), threw: br.threw })
    const ctx = await settle(() => TV.resolveInboundContext(mem, NUM.BRK_CONN))
    check("TR-D1 POSITIVE (RED AT BASE) that leg's answer / status webhooks find the tenant by that number (resolveInboundContext → this brokerage, checked with the connected account's token) — the call is not dialed and then hung up",
      (ctx.value as any)?.brokerageId === B1 && (ctx.value as any)?.authToken === PLATFORM_TOKEN && (ctx.value as any)?.agentUserId === null, { brokerage: (ctx.value as any)?.brokerageId ?? null, threw: ctx.threw })

    // 2. Every refusal stays — and the gate stack still runs FIRST.
    const memOff = seed(); await connectBrokerage(memOff, { delegate: false })
    const offA = await aiDial(memOff, U.A), offBr = await bridge(memOff), offOwn = await aiDial(memOff, null)
    check("TR-D2 NEGATIVE the brokerage does not share its account → a member's AI dial and a member's bridge are REFUSED ('not shared'), nothing dialed; the brokerage's own AI dial still goes on its account",
      offA.dials === 0 && /not shared/.test(String(offA.r?.error)) && offBr.dials === 0 && offBr.r?.ok === false && /not shared/.test(String(offBr.r?.error)) && offOwn.dials === 1 && offOwn.creds?.accountSid === AC_BRK && offOwn.from === NUM.BRK_CONN,
      { offA: view(offA), offBr: view(offBr), offOwn: view(offOwn) })
    const memNoNum = seed(); await connectBrokerage(memNoNum, { chooseNumber: false })
    const nn = await aiDial(memNoNum, null), nnBr = await bridge(memNoNum)
    check("TR-D2 NEGATIVE (RED AT BASE) no number chosen on the connected account → REFUSED on both doors, nothing dialed — never a managed line on the connected credentials",
      nn.dials === 0 && nn.r?.ok === false && /no sending number/.test(String(nn.r?.error)) && nnBr.dials === 0 && nnBr.r?.ok === false, { nn: view(nn), nnBr: view(nnBr) })
    G.__TW.mem = mem
    delete process.env.TWILIO_AUTH_TOKEN
    const noTok = await aiDial(mem, null)
    process.env.TWILIO_AUTH_TOKEN = PLATFORM_TOKEN
    check("TR-D2 NEGATIVE no platform token on hand → REFUSED, nothing dialed — never moved onto the managed subaccount", noTok.dials === 0 && noTok.r?.ok === false, view(noTok))
    const memNone = seed({ subaccount: false })
    const none = await aiDial(memNone, U.A)
    const memNoLines = seed(); memNoLines.tables.tenant_phone_numbers = memNoLines.tables.tenant_phone_numbers.filter((n) => n.brokerage_id !== B1)
    const noLines = await aiDial(memNoLines, U.A)
    const noLinesBr = await bridge(memNoLines)
    const memRefused = memSupabase({ ...Object.fromEntries(Object.entries(seed().tables).map(([k, v]) => [k, v])) }, { uuidIds: true, stampCreatedAt: true, refuse: { platform_credentials: "permission denied for table platform_credentials" } })
    const refusedBr = await bridge(memRefused)
    check("TR-D2 NEGATIVE (unchanged) a managed tenant with no account, with no line, or whose account cannot be read → refused in words, nothing dialed — the bridge says no_tenant_number / tenant_telephony_unconfigured as before",
      none.dials === 0 && none.r?.ok === false && noLines.dials === 0 && noLines.r?.ok === false && noLinesBr.dials === 0 && noLinesBr.r?.blockReason === "no_tenant_number" && refusedBr.dials === 0 && refusedBr.r?.blockReason === "tenant_telephony_unconfigured",
      { none: view(none), noLines: view(noLines), noLinesBr: view(noLinesBr), refusedBr: view(refusedBr) })
    G.__TW.mem = mem; resetDials()
    G.__TW.gateRefusal = { ok: false, error: "SIMULATED gate: no written consent", blocked: true, blockReason: "no_consent" }
    const gated: { value?: any; threw?: string } = await settle(() => OUT.placeOutboundAiCall(mem, { toNumber: CALLEE, contactId: null, brokerageId: B1, agentUserId: null, initiatedBy: U.ADMIN, objective: "fixture: gated" }))
    const gatedCount = dialsOf().length, gatedAsked = G.__TW.gateCalls.length
    G.__TW.gateRefusal = null
    const outSrc = tokens("lib/voice/twilio-outbound.ts")
    const aiBody = outSrc.slice(outSrc.indexOf("async function placeOutboundAiCallUnledgered("), outSrc.indexOf("export interface WhisperBridgeViewer"))
    const brBody = outSrc.slice(outSrc.indexOf("export async function placeWhisperBridgeCall("), outSrc.indexOf("export async function endOutboundAiCall("))
    const gateFirst = (body: string) => { const g = body.lastIndexOf("runOutboundCallGates("), d = body.indexOf("resolveTelephoneSender("); return g > -1 && d > g && body.indexOf("placeCall(") > d }
    check("TR-D2 CONTROL the call gate stack (consent, quiet hours, suppression, the AI ISA autonomy gate — lib/voice/outbound-call-gates.ts) still runs FIRST: its refusal is returned as it was, nothing dialed; in both dialers it precedes the sender decision, which precedes placeCall (comment-stripped source)",
      gated.value?.ok === false && gated.value?.blockReason === "no_consent" && gatedCount === 0 && gatedAsked === 1 && gateFirst(aiBody) && gateFirst(brBody), { gated: gated.value, gatedCount, gatedAsked, ai: gateFirst(aiBody), br: gateFirst(brBody) })
    check("TR-D2 POSITIVE both dialers take the account and the number from the ONE decision (resolveTelephoneSender, dial: true) — neither reads the tenant lines or the account apart any more (comment-stripped source)",
      [aiBody, brBody].every((b) => /resolveTelephoneSender\(svc,\s*\{[\s\S]{0,260}dial:\s*true/.test(b) && !/pickTelephoneLine\(|resolveTenantTwilioCreds\(|from\("tenant_phone_numbers"\)/.test(b)))

    // 3. A managed-only tenant's calls are unchanged — and an agent's own connected account is still never dialed on.
    const memM = seed()
    const m: Record<string, any> = { A: await aiDial(memM, U.A), B: await aiDial(memM, U.B), C: await aiDial(memM, U.C), none: await aiDial(memM, null), bridgeA: await bridge(memM) }
    const want: Record<string, string> = { A: NUM.A_LINE, B: NUM.MAIN, C: NUM.MAIN, none: NUM.MAIN, bridgeA: NUM.A_LINE }
    check("TR-D3 POSITIVE a MANAGED-only tenant's calls are unchanged: A → A's own line, B (team One) → the MAIN line (a call never took a team line), C → MAIN, no agent → MAIN, A's bridge → A's line — all on the managed subaccount with its token",
      Object.entries(want).every(([k, n]) => m[k].dials === 1 && m[k].from === n && m[k].creds?.accountSid === AC_SUB1 && m[k].creds?.authToken === SUB_TOKEN), Object.fromEntries(Object.entries(m).map(([k, x]) => [k, view(x)])))
    const memAc = seed(); await connectA(memAc, "approved")
    const acA = await aiDial(memAc, U.A), acBr = await bridge(memAc)
    check("TR-D3 POSITIVE (unchanged) agent A has its OWN connected account: A's calls still go on the brokerage's managed account from A's managed line — a call is never placed on a seat's own account (its webhooks could not be matched)",
      acA.dials === 1 && acA.creds?.accountSid === AC_SUB1 && acA.from === NUM.A_LINE && acBr.dials === 1 && acBr.creds?.accountSid === AC_SUB1 && acBr.from === NUM.A_LINE, { acA: view(acA), acBr: view(acBr) })
    const memTyped = seed()
    memTyped.tables.platform_credentials.push({ id: "pc-byo-typed-trd", brokerage_id: B1, platform: "twilio_byo", account_id: AC_T, access_token: "typed-token-FIXTURE-0123456789", owner_type: "brokerage", owner_id: B1, is_active: true, config: { method: "token" } })
    const typed = await aiDial(memTyped, U.A)
    check("TR-D3 POSITIVE (unchanged) a brokerage that TYPED its own token calls on that account with that token, from A's line it holds", typed.dials === 1 && typed.creds?.accountSid === AC_T && typed.creds?.authToken === "typed-token-FIXTURE-0123456789" && typed.from === NUM.A_LINE, view(typed))

    // 4. MIXING IS IMPOSSIBLE ON CALLS: every state × every door × every caller.
    const callStates: Array<[string, () => Promise<MemClient>]> = [
      ["managed only", async () => seed()],
      ["Connect brokerage, number chosen", async () => { const x = seed(); G.__TW.mem = x; await connectBrokerage(x); return x }],
      ["Connect brokerage, not shared", async () => { const x = seed(); G.__TW.mem = x; await connectBrokerage(x, { delegate: false }); return x }],
      ["Connect brokerage, no number", async () => { const x = seed(); G.__TW.mem = x; await connectBrokerage(x, { chooseNumber: false }); return x }],
      ["Connect brokerage revoked", async () => { const x = seed(); G.__TW.mem = x; await connectBrokerage(x); await TC.revokeTelephoneConnection(x, { accountSid: AC_BRK, brokerageId: B1 }); return x }],
      ["Connect brokerage + agent A's own Connect", async () => { const x = seed(); G.__TW.mem = x; await connectBrokerage(x); await connectA(x, "approved"); return x }],
      ["managed + agent A's own Connect", async () => { const x = seed(); G.__TW.mem = x; await connectA(x, "approved"); return x }],
    ]
    const callMixes: string[] = []
    let callsJudged = 0, callsPlaced = 0
    for (const [state, make] of callStates) {
      const x = await make()
      const answers: Array<[string, any]> = [["AI dial · no agent", await aiDial(x, null)], ["AI dial · A", await aiDial(x, U.A)], ["AI dial · B", await aiDial(x, U.B)], ["AI dial · C", await aiDial(x, U.C)], ["bridge · A", await bridge(x)]]
      for (const [label, a] of answers) {
        callsJudged++; if (a.dials) callsPlaced++
        const mix = mixOf(pair(a)) ?? ((a.creds?.accountSid === AC_A || a.from === NUM.A_OWN_CONN) ? "a call on agent A's own connected account" : null) ?? (a.dials > 1 ? "more than one leg" : null)
        if (mix) callMixes.push(`${state} · ${label}: ${mix}`)
      }
    }
    check(`TR-D4 NEGATIVE (RED AT BASE) MIXING IS IMPOSSIBLE ON CALLS: ${callsJudged} dials (${callStates.length} states × 2 doors / 5 callers, ${callsPlaced} placed) — no account ever dialed with a number it does not hold, and no call on a seat's own account`,
      callMixes.length === 0 && callsJudged === callStates.length * 5 && callsPlaced > 0, callMixes.slice(0, 6))
    check("TR-D4 POSITIVE CONTROL the call mix finder flags what the old dialer handed Twilio (the connected AccountSid with the managed MAIN line, a call on A's own account) and passes a clean pairing",
      !!mixOf(pair({ dials: 1, creds: { accountSid: AC_BRK, method: "connect" }, from: NUM.MAIN })) && !!mixOf(pair({ dials: 1, creds: { accountSid: AC_SUB1 }, from: NUM.BRK_CONN }))
        && mixOf(pair({ dials: 1, creds: { accountSid: AC_BRK, method: "connect" }, from: NUM.BRK_CONN })) === null && mixOf(pair({ dials: 1, creds: { accountSid: AC_SUB1, method: undefined }, from: NUM.A_LINE })) === null)

    // 5. The webhook side: only the brokerage's own ACTIVE Connect number is found off the tenant lines.
    const memW = seed(); await connectBrokerage(memW); await connectA(memW, "approved")
    const agentNum = await settle(() => TV.resolveInboundContext(memW, NUM.A_OWN_CONN))
    await TC.revokeTelephoneConnection(memW, { accountSid: AC_BRK, brokerageId: B1 })
    const revokedNum = await settle(() => TV.resolveInboundContext(memW, NUM.BRK_CONN))
    const memLine = seed(); const main = memLine.tables.tenant_phone_numbers.find((n) => n.id === "n-main")!
    const line = await settle(() => TV.resolveInboundContext(memLine, NUM.MAIN))
    check("TR-D5 NEGATIVE an agent's own connected number, and a REVOKED brokerage connection's number, are not found (no tenant, nothing answered); CONTROL a tenant line still resolves by tenant_phone_numbers, on the managed account's token (unchanged)",
      agentNum.value === null && !agentNum.threw && revokedNum.value === null && !revokedNum.threw && (line.value as any)?.brokerageId === B1 && (line.value as any)?.authToken === SUB_TOKEN,
      { agentNum: agentNum.value ?? agentNum.threw, revokedNum: revokedNum.value ?? revokedNum.threw, line: (line.value as any)?.brokerageId ?? line.threw })
  }

  // ═══ TR-E · LANE TR (Dec 23) · A TENANT'S TEXT NEVER FALLS TO THE PLATFORM'S NUMBER ════════════════════════════════════
  // lib/providers/messaging/resolve-sms-provider.ts: when the tenant sender decision said "no line" or "no account" (which is
  // also what a member of a brokerage that turned delegation OFF on its own Connect account gets), the resolver fell through to
  // the PLATFORM's env number (TWILIO_PHONE_NUMBER) with no registration check — the tenant's text left on another account's
  // number and registration (directive §2). Driven through the REAL resolver (its cascade, the sender decision, the env tier).
  section("TR-E (lane TR) · a tenant's text refuses by name instead of leaving from the platform's env number; the platform's own sends keep it")
  {
    const ENV_SID = "AC" + "e".repeat(32), ENV_NUM = "+15005550006"
    const PLATFORM_ROW_SID = "AC" + "f".repeat(32), PLATFORM_ROW_NUM = "+15005550007"
    const setEnv = () => { process.env.TWILIO_ACCOUNT_SID = ENV_SID; process.env.TWILIO_PHONE_NUMBER = ENV_NUM; process.env.TWILIO_AUTH_TOKEN = PLATFORM_TOKEN }
    const clearEnv = () => { delete process.env.TWILIO_ACCOUNT_SID; delete process.env.TWILIO_PHONE_NUMBER }
    /** One resolution; a refusal keeps its NAME and its reason. */
    const attempt = async (mem: MemClient, ctx: Record<string, unknown>): Promise<{ value?: any; threw?: string; name?: string | null; reason?: string | null }> => {
      G.__TW.mem = mem
      try { return { value: await SMS.resolveSMSProviderForActor(ctx) } } catch (e: any) { return { threw: String(e?.message ?? e), name: e?.name ?? null, reason: e?.reason ?? null } }
    }
    /** THE PLATFORM-NUMBER FINDER: a resolution that hands a text the platform's env account / number, or a platform-owned row. */
    const platformUsed = (x: any): boolean => !!x?.value && (x.value.isEnvFallback === true || x.value.resolvedScope === "env" || x.value.credentials?.fromNumber === ENV_NUM
      || x.value.credentials?.apiKey === ENV_SID || x.value.credentials?.fromNumber === PLATFORM_ROW_NUM || x.value.credentials?.apiKey === PLATFORM_ROW_SID)
    const view = (x: any) => x?.value ? { from: x.value.credentials?.fromNumber, sid4: String(x.value.credentials?.apiKey ?? "").slice(-4), env: x.value.isEnvFallback, scope: x.value.resolvedScope } : { refused: x?.threw?.slice(0, 120), name: x?.name, reason: x?.reason }
    const noLine = (m: MemClient) => { m.tables.tenant_phone_numbers = m.tables.tenant_phone_numbers.filter((n) => n.brokerage_id !== B1); return m }
    const withPlatformRow = (m: MemClient) => {
      m.tables.platform_credentials.push({ id: "pc-platform-twilio-tre", platform: "twilio", owner_type: "platform", owner_id: "platform", brokerage_id: null, api_key: PLATFORM_ROW_SID, access_token: null, refresh_token: null,
        account_id: PLATFORM_ROW_SID, config: { from_number: PLATFORM_ROW_NUM, auth_token: "platform-row-token-FIXTURE" }, is_active: true, last_tested_at: null })
      return m
    }
    const refusedByName = (x: any, reason: string) => !x?.value && x?.name === "TenantSmsSenderRefused" && x?.reason === reason && /never leaves from the platform's number/.test(String(x?.threw))
    setEnv()

    // 1. A tenant with no line.
    const memNoLine = noLine(seed())
    const nlA = await attempt(memNoLine, { brokerageId: B1, userId: U.A }), nlB = await attempt(memNoLine, { brokerageId: B1 }), nlT = await attempt(memNoLine, { brokerageId: B1, teamId: TEAM1 })
    check("TR-E1 NEGATIVE (RED AT BASE) a tenant with NO line, the platform's env number set → its texts (an agent's, the team's, the brokerage's own) are REFUSED by name (TenantSmsSenderRefused / no_number) — never sent from the platform's number",
      refusedByName(nlA, "no_number") && refusedByName(nlB, "no_number") && refusedByName(nlT, "no_number") && /no Telephone line/.test(String(nlA.threw)), { nlA: view(nlA), nlB: view(nlB), nlT: view(nlT) })
    const seatOnly = await attempt(seed(), { userId: U.A })
    check("TR-E1 NEGATIVE (RED AT BASE) a text that names a seat but no brokerage is the tenant's too → refused by name (no_tenant), never the platform's number", refusedByName(seatOnly, "no_tenant"), view(seatOnly))

    // 2. A brokerage that turned delegation OFF on its own Connect account.
    const memOff = seed(); G.__TW.mem = memOff; await connectBrokerage(memOff, { delegate: false })
    const offA = await attempt(memOff, { brokerageId: B1, userId: U.A }), offC = await attempt(memOff, { brokerageId: B1, userId: U.C }), offOwn = await attempt(memOff, { brokerageId: B1 })
    check("TR-E2 NEGATIVE (RED AT BASE) a brokerage that turned delegation OFF on its own Connect account → its members' texts (A, C) are REFUSED by name (no_account, 'not shared') — never sent from the platform's number",
      refusedByName(offA, "no_account") && refusedByName(offC, "no_account") && /not shared/.test(String(offA.threw)), { offA: view(offA), offC: view(offC) })
    check("TR-E2 POSITIVE (unchanged) the same brokerage's OWN text still leaves from the number chosen on its connected account, on that account",
      offOwn.value?.credentials?.fromNumber === NUM.BRK_CONN && offOwn.value?.credentials?.apiKey === AC_BRK && offOwn.value?.isEnvFallback === false, view(offOwn))

    // 3. The platform's own sends keep the env number.
    const memP = seed()
    const pNone = await attempt(memP, {})
    const pSrc = await attempt(memP, { brokerageId: B1, systemSource: "platform_prospect_signup_link" })
    check("TR-E3 POSITIVE (RED AT BASE for the listed source, which took the named brokerage's line) a PLATFORM send keeps the platform's env number: one that names no tenant, and the platform's prospect signup link (lib/platform/prospect-agent-tools.ts send_signup_link, systemSource platform_prospect_signup_link)",
      pNone.value?.isEnvFallback === true && pNone.value?.credentials?.fromNumber === ENV_NUM && pSrc.value?.isEnvFallback === true && pSrc.value?.credentials?.fromNumber === ENV_NUM && pSrc.value?.resolvedScope === "env",
      { pNone: view(pNone), pSrc: view(pSrc) })
    const pLook = await attempt(memNoLine, { brokerageId: B1, systemSource: "platform_prospect_signup_link_v2" }), pIsa = await attempt(memNoLine, { brokerageId: B1, systemSource: "ai_isa" })
    check("TR-E3 NEGATIVE (RED AT BASE) a source NOT on the closed platform list (a look-alike, an AI ISA text) is the tenant's → refused by name, never the platform's number",
      refusedByName(pLook, "no_number") && refusedByName(pIsa, "no_number"), { pLook: view(pLook), pIsa: view(pIsa) })
    clearEnv()
    const pUnset = await attempt(memP, { brokerageId: B1, systemSource: "platform_prospect_signup_link" })
    setEnv()
    check("TR-E3 NEGATIVE (RED AT BASE) with the platform's number unset, a platform send is refused ('No SMS provider is configured') — it never borrows the named brokerage's line",
      !pUnset.value && /No SMS provider is configured/.test(String(pUnset.threw)), view(pUnset))

    // 4. A platform-owned connection is never handed to a tenant's text.
    const memPR = withPlatformRow(noLine(seed()))
    const prT = await attempt(memPR, { brokerageId: B1, userId: U.A }), prP = await attempt(memPR, {})
    check("TR-E4 NEGATIVE (RED AT BASE) a PLATFORM-owned Twilio connection (owner_type platform) is never handed to a tenant's text → refused by name; CONTROL the platform's own send still finds it",
      refusedByName(prT, "no_number") && prP.value?.credentials?.fromNumber === PLATFORM_ROW_NUM && prP.value?.credentials?.apiKey === PLATFORM_ROW_SID, { prT: view(prT), prP: view(prP) })

    // 5. The sweep: every state × every tenant sender — no tenant text on the platform's number.
    const smsStates: Array<[string, () => Promise<MemClient>]> = [
      ["managed, lines", async () => seed()],
      ["managed, no line", async () => noLine(seed())],
      ["Connect, shared", async () => { const m = seed(); G.__TW.mem = m; await connectBrokerage(m); return m }],
      ["Connect, not shared", async () => { const m = seed(); G.__TW.mem = m; await connectBrokerage(m, { delegate: false }); return m }],
      ["Connect, no number", async () => { const m = seed(); G.__TW.mem = m; await connectBrokerage(m, { chooseNumber: false }); return m }],
      ["Connect, registration pending", async () => { const m = seed(); G.__TW.mem = m; await connectBrokerage(m, { registration: "pending" }); return m }],
      ["platform-owned row, no line", async () => withPlatformRow(noLine(seed()))],
      ["platform-owned row, lines", async () => withPlatformRow(seed())],
    ]
    const smsSenders: Array<[string, Record<string, unknown>]> = [["brokerage", { brokerageId: B1 }], ["A", { brokerageId: B1, userId: U.A }], ["B", { brokerageId: B1, userId: U.B }], ["C", { brokerageId: B1, userId: U.C }], ["team One", { brokerageId: B1, teamId: TEAM1 }], ["A, no brokerage", { userId: U.A }]]
    const leaks: string[] = []
    let judged = 0, refusedN = 0
    for (const [state, make] of smsStates) {
      const m = await make()
      for (const [label, ctx] of smsSenders) {
        const x = await attempt(m, ctx); judged++
        if (!x.value) refusedN++
        if (platformUsed(x)) leaks.push(`${state} · ${label}: ${JSON.stringify(view(x))}`)
      }
    }
    check(`TR-E5 NEGATIVE (RED AT BASE) NO TENANT TEXT ON THE PLATFORM'S NUMBER: ${judged} resolutions (${smsStates.length} states × ${smsSenders.length} tenant senders, ${refusedN} refused) — none got the env account / number or a platform-owned row`,
      leaks.length === 0 && judged === smsStates.length * smsSenders.length && refusedN > 0 && refusedN < judged, leaks.slice(0, 6))
    check("TR-E5 POSITIVE CONTROL the platform-number finder flags an env resolution and a platform-owned row, and passes a tenant line",
      platformUsed({ value: { isEnvFallback: true, resolvedScope: "env", credentials: { apiKey: ENV_SID, fromNumber: ENV_NUM } } }) && platformUsed({ value: { isEnvFallback: false, resolvedScope: "brokerage", credentials: { apiKey: PLATFORM_ROW_SID, fromNumber: PLATFORM_ROW_NUM } } })
        && !platformUsed({ value: { isEnvFallback: false, resolvedScope: "platform_managed", credentials: { apiKey: AC_SUB1, fromNumber: NUM.MAIN } } }))
    const sendPath = tokens("lib/providers/messaging/index.ts"), dispatchPath = tokens("lib/providers/dispatch.ts")
    check("TR-E5 POSITIVE (RED AT BASE) the source rides the send path: sendSMS hands its systemSource to the resolver, and dispatchSms hands its own to sendSMS (comment-stripped source)",
      /resolveSMSProviderForActor\(\{[\s\S]{0,260}systemSource:\s*params\.systemSource/.test(sendPath) && /messagingSendSMS\(\{[\s\S]{0,600}systemSource:\s*params\.systemSource/.test(dispatchPath))
    clearEnv()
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
    // FIXTURE MOVED (wave 160 LP1): the county picks a Florida zone, so these carry an Eastern ZIP (no ZIP = both zones).
    const movedEarly = CC.checkQuietHours("+15125550199", atEight, { verifiedState: "FL", verifiedZip: "33101" })
    const areaOnlyEarly = CC.checkQuietHours("+15125550199", atEight)
    check("TR-B1 NEGATIVE (the moved person) at 08:30 New York / 07:30 Chicago the Florida resident IS reachable — the Texas area code would have said no; the same number with no verified address is held",
      movedEarly?.allowed === true && areaOnlyEarly?.allowed === false, { movedEarly, areaOnlyEarly })
    const same = CC.checkQuietHours("+13055550123", atEight, { verifiedState: "FL", verifiedZip: "33101" })
    check("TR-B1 POSITIVE (the same-area case) a (305) number with a verified Florida address → Florida time, allowed at 08:30", same?.allowed === true && same.recipientState === "FL", same)
    const lateFl = CC.checkQuietHours("+15125550199", late, { verifiedState: "FL" })
    const lateTx = CC.checkQuietHours("+15125550199", late, { verifiedState: "TX" })
    // RULE MOVED BY THE OWNER (wave 160 LP1, OI-W160-11, the Florida row in the law-rule registry, Fla. Stat. § 501.616(6): calls end at 8pm).
    check("TR-B1 NEGATIVE at 20:30 New York a verified Florida resident is closed (8pm state row) and a verified TEXAS resident is open (19:30) — at 21:05 New York only the Texan is", lateFl?.allowed === false && lateTx?.allowed === true
      && CC.checkQuietHours("+15125550199", new Date("2026-01-16T00:30:00.000Z"), { verifiedState: "FL" })?.allowed === true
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

  // ═══ TR2 · LANE TR2 · WHOSE LINE A DISPATCHED TEXT LEAVES FROM ════════════════════════════════════════════════════
  section("TR2 · dispatchSms passes the seat the text is attributed to: the agent's own line, else the brokerage's — never another agent's")
  {
    const D = await load("lib/providers/dispatch.ts")
    check("dispatchSms loads", typeof D.dispatchSms === "function", D.__err)
    const CT = { A: "c1000000-0000-4000-8000-00000000000a", C: "c1000000-0000-4000-8000-00000000000c", B: "c1000000-0000-4000-8000-00000000000b", none: "c1000000-0000-4000-8000-000000000000", foreign: "c1000000-0000-4000-8000-0000000000ff" }
    const world = async () => {
      const m = seed(); G.__TW.mem = m; await connectA(m, "approved")
      m.tables.contacts = [
        { id: CT.A, brokerage_id: B1, agent_id: AGENT.A }, { id: CT.B, brokerage_id: B1, agent_id: AGENT.B }, { id: CT.C, brokerage_id: B1, agent_id: AGENT.C },
        { id: CT.none, brokerage_id: B1, agent_id: null }, { id: CT.foreign, brokerage_id: B2, agent_id: AGENT.A },
      ]
      return m
    }
    const text = async (m: MemClient, p: Record<string, unknown>) => {
      G.__TW.mem = m; G.__TW.texts = []
      const r: any = (await settle(() => D.dispatchSms({ brokerageId: B1, to: "+13055559999", message: "Your showing is confirmed.", transactional: true, channelPurpose: "transactional", systemSource: "inbox_reply", ...p })))
      return { r: r.value, threw: r.threw, sent: G.__TW.texts as Array<{ from: string; sid: string }> }
    }
    const from = (x: any) => x.sent[0]?.from ?? null
    const m = await world()
    const a = await text(m, { contactId: CT.A })
    check("TR2 POSITIVE (RED AT BASE) an unattended text to agent A's contact leaves from A's OWN connected number, on A's account",
      a.r?.success === true && from(a) === NUM.A_OWN_CONN && a.sent[0]?.sid === AC_A, { r: a.r, sent: a.sent, threw: a.threw })
    const aId = await text(m, { contactId: CT.C, agentId: AGENT.A }), aSelf = await text(m, { contactId: CT.C, userId: U.A })
    check("TR2 POSITIVE (RED AT BASE) the seat the caller names wins: agentId (agents.id → users.id) and the person pressing send (userId) both text from A's own number",
      from(aId) === NUM.A_OWN_CONN && from(aSelf) === NUM.A_OWN_CONN, { aId: aId.sent, aSelf: aSelf.sent })
    const c = await text(m, { contactId: CT.C }), b = await text(m, { contactId: CT.B })
    check("TR2 POSITIVE (CONTROL, the fallback the decision names) an agent with no connection and no line texts from the BROKERAGE main line; one whose team has a line texts from it",
      from(c) === NUM.MAIN && from(b) === NUM.T1 && c.sent[0]?.sid === AC_SUB1, { c: c.sent, b: b.sent })
    const bOnA = await text(m, { contactId: CT.A, userId: U.B, agentId: AGENT.A }), none = await text(m, { contactId: CT.none }), foreign = await text(m, { contactId: CT.foreign }), foreignAgent = await text(seed(), { agentId: "99999999-0000-4000-8000-000000000000" })
    check("TR2 NEGATIVE another agent's line is never used: B sending on A's contact texts from B's side (team line); a contact with no agent, another tenant's contact row and an unknown agent id take the brokerage main line — none from A's numbers",
      from(bOnA) === NUM.T1 && from(none) === NUM.MAIN && from(foreign) === NUM.MAIN && from(foreignAgent) === NUM.MAIN
        && ![c, b, bOnA, none, foreign].some((x) => [NUM.A_OWN_CONN, NUM.A_LINE].includes(from(x)) || x.sent[0]?.sid === AC_A), { bOnA: bOnA.sent, none: none.sent, foreign: foreign.sent })
    const blind = await world()
    const realFrom = blind.from.bind(blind)
    ;(blind as any).from = (t: string) => t === "agents" ? { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: "permission denied (fixture)" } }) }) }) }) } : realFrom(t)
    const refusedRead = await text(blind, { contactId: CT.A })
    check("TR2 NEGATIVE (fail closed) the owning agent cannot be READ → nothing is sent, never quietly moved to the brokerage line",
      refusedRead.r?.success === false && refusedRead.sent.length === 0 && /could not be read/.test(String(refusedRead.r?.error)), { r: refusedRead.r, sent: refusedRead.sent })
  }

  section("TR2 · readiness for a brokerage connected through Twilio Connect with NO tenant line")
  {
    const IR = await load("lib/voice/isa-readiness.ts")
    const sessionFor = (m: MemClient, uid: string | null) => ({ from: (t: string) => m.from(t), auth: { getUser: async () => ({ data: { user: uid ? { id: uid } : null } }) } })
    const noLines = async (opts: { connect?: boolean; chooseNumber?: boolean } = {}) => {
      const m = seed(); G.__TW.mem = m
      if (opts.connect !== false) await connectBrokerage(m, { chooseNumber: opts.chooseNumber })
      m.tables.tenant_phone_numbers = m.tables.tenant_phone_numbers.filter((n) => n.brokerage_id !== B1)
      return m
    }
    const ask = async (m: MemClient, uid: string | null) => { G.__TW.mem = m; return IR.resolveIsaCallingReadiness(sessionFor(m, uid), B1) }
    const ready = await ask(await noLines(), U.ADMIN)
    check("TR2 POSITIVE (RED AT BASE) a Connect brokerage with a chosen number and no tenant line is READY — the banner reads the sender decision, not the line table",
      ready?.canPlaceAiCalls === true && ready?.blocker === null, ready)
    const unnumbered = await ask(await noLines({ chooseNumber: false }), U.ADMIN), none = await ask(await noLines({ connect: false }), U.ADMIN)
    check("TR2 NEGATIVE a Connect account with no number chosen, and a brokerage with neither a line nor a connection, both read 'no number'",
      unnumbered?.blocker === "no_number" && none?.blocker === "no_number", { unnumbered: unnumbered?.blocker, none: none?.blocker })
    const outsider = await ask(await noLines(), U.X), anon = await ask(await noLines(), null)
    check("TR2 NEGATIVE a caller outside this tenant (or signed out) gets no answer about its connection — 'no number', nothing read further", outsider?.blocker === "no_number" && anon?.blocker === "no_number", { outsider: outsider?.blocker, anon: anon?.blocker })
  }

  section("TR2 · the clash check reads the stored spelling; the tenant-less text wrapper is gone")
  {
    const m = seed()
    const ten = await m.from("tenant_phone_numbers").select("id").eq("phone_digits", NUM.MAIN.slice(-10)), eleven = await m.from("tenant_phone_numbers").select("id").eq("phone_digits", NUM.MAIN.slice(1))
    check("TR2 POSITIVE CONTROL the stored spelling is eleven digits (number-provisioning normalizePhoneE164): ten digits matches nothing, eleven finds the line (TR-01's clash case is RED AT BASE)",
      (ten.data ?? []).length === 0 && (eleven.data ?? []).length === 1, { ten: ten.data, eleven: eleven.data })
    const tenantless = (s: string) => /\bproviderSendSMS\b|\bsendSMS\s+as\b|\bsendAnniversaryMessage\b/.test(s)
    check("TR2 NEGATIVE (RED AT BASE) lib/services sends no text at all (its wrapper passed no tenant) and no longer exports sendAnniversaryMessage",
      !tenantless(tokens("lib/services/communication.service.tsx")) && !tenantless(tokens("lib/services/index.ts")))
    check("TR2 POSITIVE CONTROL the finder sees the old wrapper's import", tenantless("import { sendSMS as providerSendSMS } from 'x'"))
  }

  // ═══ TR2b · THE DOORS A PERSON PRESSES, AND A REFUSED AUTOMATIC TEXT ═════════════════════════════════════════════
  section("TR2b · a human-pressed door sends from the PRESSER's line (driven through the real door), an automated one from the contact's agent")
  {
    const CT = "c2000000-0000-4000-8000-00000000000a", EV = "e2000000-0000-4000-8000-00000000000e", PRESET = "a2000000-0000-4000-8000-00000000000a"
    const world = async () => {
      const m = seed(); G.__TW.mem = m; await connectA(m, "approved")
      // The session client is the same memory with a signed-in user.
      ;(m as any).auth = { getUser: async () => ({ data: { user: G.__TW.uid ? { id: G.__TW.uid } : null }, error: null }) }
      m.tables.contacts = [{ id: CT, brokerage_id: B1, agent_id: AGENT.A, first_name: "Pat", last_name: "Doe", phone: "+13055559999", email: null }]
      m.tables.open_house_events = [{ id: EV, brokerage_id: B1, title: "Sunday", event_date: "2027-01-10", listings: { address: "1 Main St" } }]
      m.tables.sms_presets = [{ id: PRESET, brokerage_id: B1, name: "p", body: "Hi {{first_name}}", is_active: true }]
      m.tables.activities = []
      return m
    }
    const drive = async (uid: string | null, f: () => Promise<any>) => {
      const m = await world(); G.__TW.uid = uid; G.__TW.texts = []
      const r: any = await settle(f)
      G.__TW.uid = null
      return { r: r.value, threw: r.threw, m, from: (G.__TW.texts as Array<{ from: string }>)[0]?.from ?? null }
    }
    const COMMS = await load("app/actions/communications.ts")
    if (COMMS.__err) console.log(`  · communications did not load: ${COMMS.__err}`)
    const press = (uid: string) => drive(uid, () => COMMS.sendSMS({ contactId: CT, message: "See you Sunday." }))
    const broker = await press(U.ADMIN), own = await press(U.A)
    check("TR2b NEGATIVE (RED before the fix) the CRM send button: a broker texting agent A's contact sends from the BROKERAGE line, never A's own number",
      broker.r?.success === true && broker.from === NUM.MAIN, { r: broker.r, from: broker.from, threw: broker.threw })
    check("TR2b POSITIVE CONTROL the CRM send button: agent A pressing send texts from A's own number", own.from === NUM.A_OWN_CONN, { r: own.r, from: own.from, threw: own.threw })
    const staff = await drive(U.X, async () => (await load("lib/providers/dispatch.ts")).dispatchSms({ brokerageId: B1, userId: U.X, contactId: CT, to: "+13055559999", message: "Hello.", transactional: true, channelPurpose: "transactional", systemSource: "inbox_reply" }))
    check("TR2b NEGATIVE a presser with no seat in this tenant (platform staff) is not refused and borrows no one's line: the brokerage line", staff.r?.success === true && staff.from === NUM.MAIN, { r: staff.r, from: staff.from })
    const INV = await load("lib/communications/send-invitation.ts")
    const fb = await drive(U.ADMIN, () => INV.sendFeedbackRequest({ contactId: CT, eventId: EV, feedbackUrl: "https://os.example.test/f" }))
    check("TR2b NEGATIVE (RED before the fix) the open-house feedback button: a broker pressing it sends from the brokerage line, not the contact's agent's",
      fb.from === NUM.MAIN, { r: fb.r, from: fb.from, threw: fb.threw })
    const PS = await load("lib/sms/orchestrate-sms-preset-send.ts")
    const preset = (extra: Record<string, unknown>) => drive(null, () => PS.orchestrateSmsPresetSend({ brokerageId: B1, presetId: PRESET, contactId: CT, toPhone: "+13055559999", recipientFirstName: "Pat", agentUserId: U.ADMIN, ...extra }))
    const clicked = await preset({ pressedByUserId: U.ADMIN }), followOn = await preset({})
    check("TR2b NEGATIVE (RED before the fix) a campaign item sent on the CLICK leaves from the presser's side (brokerage line)", clicked.from === NUM.MAIN, { r: clicked.r, from: clicked.from, threw: clicked.threw })
    check("TR2b POSITIVE CONTROL an automated follow-on (no presser) keeps the contact's agent as the sender", followOn.from === NUM.A_OWN_CONN, { r: followOn.r, from: followOn.from })
    for (const [f, rx] of [
      ["lib/direct-mail/orchestrate-bundle-send.ts", /pressedByUserId: args\.userId/],
      ["lib/communications/send-invitation.ts", /userId: \(await supabase\.auth\.getUser\(\)\)[^\n]*\n\s*agentId: contact\.agent_id \?\? undefined,\n\s*to: contact\.phone,\n\s*message:\n/],
      // The seat is read in advanceCreditFlow and handed to the helper that sends (integrator, 2026-12-23: the old pin matched a bare
      // `userId: seat.userId` inside the helper, where no `seat` is in scope — tsc refused it; the pin now asks for the hand-off itself).
      ["app/actions/credit-copilot.ts", /triggerCreditFlowActions\(accountId, toStage, currentAccount, seat\.userId\)[\s\S]*async function triggerCreditFlowActions\([^)]*pressedByUserId: string\)[\s\S]*userId: pressedByUserId,[\s\S]*userId: pressedByUserId,/],
      ["app/actions/ai-communication-hub.ts", /userId:\s+auth\.userId,[^\n]*\n\s*agentId:\s+callerAgentId,\n\s*to:\s+contact\.phone/],
      ["app/actions/lifetime-customer-touchpoints.ts", /userId: pressedByUserId,/],
      ["lib/application/listing-lifecycle.ts", /dispatchSms\(\{ brokerageId, userId: \(await supabase\.auth\.getUser\(\)\)/],
    ] as Array<[string, RegExp]>) check(`TR2b SOURCE · ${f} hands the presser's seat to the send`, rx.test(stripComments(raw(f))))

    section("TR2b · an automatic text refused for want of a line reaches a person")
    const notices = (m: MemClient) => (m.tables.notifications ?? []).filter((x) => x.type === "sms_sender_refused")
    const shut = async () => {
      const m = seed(); G.__TW.mem = m; await connectBrokerage(m, {})
      for (const c of byoRows(m)) c.config = { ...(c.config as Row), delegate_to_members: false }
      m.tables.contacts = [{ id: CT, brokerage_id: B1, agent_id: AGENT.C }]; m.tables.notifications = []
      return m
    }
    const D = await load("lib/providers/dispatch.ts")
    const send = async (m: MemClient, p: Record<string, unknown>) => { G.__TW.mem = m; G.__TW.texts = []; const r: any = await settle(() => D.dispatchSms({ brokerageId: B1, contactId: CT, to: "+13055559999", message: "Reminder.", transactional: true, channelPurpose: "transactional", systemSource: "showing_reminder_transactional", ...p })); return { r: r.value, threw: r.threw, sent: G.__TW.texts.length } }
    const m = await shut()
    const auto = await send(m, {}); await send(m, {})
    check("TR2b NEGATIVE (RED before the fix) the refused automatic text sends nothing and tells the brokerage admin AND the contact's agent, once each",
      auto.r?.success === false && auto.sent === 0 && notices(m).length === 2 && notices(m).some((x) => x.user_id === U.ADMIN) && notices(m).some((x) => x.user_id === U.C), { r: auto.r, notices: notices(m).map((x) => x.user_id), threw: auto.threw })
    const m2 = await shut(); const pressed = await send(m2, { userId: U.C })
    check("TR2b POSITIVE CONTROL a person who pressed send reads the refusal on screen — no notice", pressed.r?.success === false && /not shared/.test(String(pressed.r?.error)) && notices(m2).length === 0, { r: pressed.r, n: notices(m2).length })

    section("TR2c · a tenant-wide refusal cause is ONE notice for the brokerage, not one per contact")
    const many = await shut()
    const cts = [1, 2, 3, 4].map((i) => `c2000000-0000-4000-8000-00000000001${i}`)
    many.tables.contacts = cts.map((cid) => ({ id: cid, brokerage_id: B1, agent_id: AGENT.C }))
    let refused = 0
    for (const cid of cts) refused += (await send(many, { contactId: cid })).r?.success === false ? 1 : 0
    check("TR2c NEGATIVE (RED AT BASE) four contacts refused for the same unshared account write ONE notice to the admin (and one to the first contact's agent), not four",
      refused === 4 && notices(many).filter((x) => x.user_id === U.ADMIN).length === 1 && notices(many).length === 2 && notices(many).some((x) => x.user_id === U.ADMIN && x.entity_id === B1) && notices(many).some((x) => x.user_id === U.C && x.entity_id === AGENT.C), { refused, notices: notices(many).map((x) => [x.user_id, x.entity_id, x.title]) })
    for (const n of many.tables.notifications) n.is_read = true
    await send(many, { contactId: cts[0] })
    check("TR2c POSITIVE CONTROL once the notice is read, the next refusal is said again", notices(many).filter((x) => x.user_id === U.ADMIN && x.is_read === false).length === 1, { n: notices(many).length })

    section("TR3 · an unread admin copy never silences another affected agent's own notice")
    const two = await shut()
    two.tables.contacts = [{ id: cts[0], brokerage_id: B1, agent_id: AGENT.C }, { id: cts[1], brokerage_id: B1, agent_id: AGENT.A }, { id: cts[2], brokerage_id: B1, agent_id: AGENT.A }]
    for (const cid of cts.slice(0, 3)) await send(two, { contactId: cid })
    const by = (u: string) => notices(two).filter((x) => x.user_id === u).length
    check("TR3 NEGATIVE (RED AT BASE) the second agent hears about their own contact's text while the admin copy is unread", by(U.A) === 1, { notices: notices(two).map((x) => [x.user_id, x.entity_id]) })
    check("TR3 POSITIVE one admin copy and one notice per affected agent, not one per contact", by(U.ADMIN) === 1 && by(U.C) === 1 && notices(two).length === 3, { notices: notices(two).map((x) => x.user_id) })
    for (const n of two.tables.notifications) if (n.user_id === U.A) n.is_read = true
    await send(two, { contactId: cts[1] })
    check("TR3 POSITIVE CONTROL an agent who read theirs is told again; the admin with an unread copy is not", by(U.A) === 2 && by(U.ADMIN) === 1, { a: by(U.A), admin: by(U.ADMIN) })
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
