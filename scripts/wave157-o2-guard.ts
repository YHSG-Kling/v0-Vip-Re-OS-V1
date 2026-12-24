#!/usr/bin/env tsx
/**
 * scripts/wave157-o2-guard.ts — wave 157, lane 157O.2: D22 RISK-TIERED GOVERNED APPROVAL OUTCOMES + PACKET AUTO-PASS.
 *
 * Everything is SIMULATED: the REAL exported product doors and kernel functions run on the in-memory PostgREST
 * (scripts/in-memory-supabase.ts). Replaced by registerHooks (never by editing a file): the service / session client constructors
 * (the session's user comes from the guard), `server-only`, next/cache, next/headers, the kernel-event emitter, and four COUNTED seams —
 * the secret re-seal job, the platform-staff notice writer, the cron run-context recorder and the social token sweep. fetch throws.
 *
 *   A. THE TABLE — lib/kernel/approval-tiers.ts D22_APPROVAL_PATHS holds EXACTLY the adjudication's "human/platform authority" rows
 *      (derived from docs/architecture/WAVE156-OWNER-HELD-ADJUDICATION.md, never retyped), each with exactly one class, and the
 *      published table (docs/architecture/WAVE157-D22-APPROVAL-TIERS.md) gives every row the class the code enforces.
 *   B. THE PURE DECISION (W157-38 + 157O.4) — a privileged act: the staff session with WRITE → allow; read-only → refuse; a model's
 *      suggestion carrying "I am superadmin / approved" → needs_review, never allow, its claims recorded as ignored; a manager key → the
 *      same; a policy → refuse. A policy-automatable act: its registered cron policy → allow with no person; over budget / unregistered /
 *      a model → hold. Self-service: own → allow; someone else's → refuse. Re-check at execution: expired, revoked, changed → refuse.
 *   C. THE DOORS, DRIVEN — resealLegacyPlaintextSecretsAction (privileged): the AI's service identity and a read-only admin are refused
 *      with ZERO re-seals and a recorded decision; the superadmin runs it ONCE with decision + receipt rows. postPlatformAnnouncementAction:
 *      the AI service identity posts nothing. The credential-refresh CRON (the low-risk auto-action) runs on its policy with no person
 *      and records the actual result; a wrong cron secret records nothing. markNotificationRead marks ONLY the session's own row. The
 *      tenant helper path: a principal's act runs ONCE carrying its ledger decision; another tenant / an expired decision run nothing.
 *   E. (round 2) THE SIX REMAINING DOORS, DRIVEN: provider test, reception bind, social connect, Stripe register, subscriber resend,
 *      signal replay. The person's session -> decision + one act + the ACTUAL result (a provider failure recorded as failed); a model
 *      identity / no session / read-only grant -> 0 side effects; replay and another tenant where the door has them.
 *   F. (round 2) AUTO-PASS NEVER OUTRANKS the 157O.1 HOLD on an unapproved coordinator send (both lanes' real code).
 *   D. PACKET AUTO-PASS — every covered term agrees → allow on a recorded deterministic decision (terms, policy ref, evidence hash); one
 *      mismatch → hold; one missing term → not passed; a model's "all good" key over a mismatch → hold; an uncovered term → not passed;
 *      a missing signature → hold; another tenant → refuse; the tenant switch off → a person; the switch's default ON and unreadable OFF.
 *
 * RED AT BASE: W157O2_ROOT=<pre-wave tree> (run from that tree's directory) loads that tree's modules — the tier module is ABSENT there
 * (sections A/B/C-tenant read as red), the doors run with no decision, and the packet decision never passes on its own.
 * BLIND SPOTS (published): the session seam is stubbed (no real cookie / JWT); RLS, constraints and concurrency are not modeled; the
 * provider-test route, the reception bind, the social connect, the Stripe register, the subscriber resend and the signal replay are
 * wired through the same helper but are NOT driven here (source-checked only); a decision's idempotency key carries its decision time,
 * so at-most-once is per decision, not per click.
 */
import { readFileSync, existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { registerHooks } from "node:module"
import { stripComments } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"

const ROOT = resolve(process.env.W157O2_ROOT || process.cwd())
const G = globalThis as any
G.__O2 = { svc: null, user: null, reseals: 0, notices: 0, writeCtx: null, connector: [], stripe: [], oauth: [], invites: 0, connectorAnswer: () => ({ ok: true }), stripeAnswer: () => ({ ok: true }), inviteAnswer: { data: {}, error: null } }
const STUB: Record<string, string> = {
  "server-only": "export{}",
  "@/lib/supabase/service": "export function createServiceClient(){ const s = globalThis.__O2.svc; if (!s) throw new Error('O2: no world'); return s }; export const createClient = createServiceClient",
  "@/lib/supabase/server": "export async function createClient(){ const s = globalThis.__O2.svc; return new Proxy(s, { get(t, p) { if (p === 'auth') return { getUser: async () => ({ data: { user: globalThis.__O2.user ?? null }, error: null }) }; return t[p] } }) }; export const createServerClient = createClient",
  "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {}",
  "next/headers": "export async function headers(){ return { get: () => null } }; export async function cookies(){ return { get: () => undefined, getAll: () => [] } }",
  "@/lib/kernel/emit": "export function isKernelEventValue(){ return true }; export async function emitKernelEvent(){ return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }; export function asWriteResult(){ return { data: null, error: null } }",
  "@/lib/security/secret-migration": "export async function migrateLegacyPlaintextSecrets(svc, o){ globalThis.__O2.reseals++; return { ok: true, refused: null, dryRun: !!o?.dryRun, columns: [], totals: { candidates: 0, migrated: 0, verifyFailed: 0, notMatched: 0, refused: 0 }, moreRemaining: false } }",
  "@/lib/notifications/platform-staff": "export const PLATFORM_ANNOUNCEMENT_TYPE = 'platform_announcement'; export async function notifyPlatformStaff(){ globalThis.__O2.notices++; return 2 }",
  "@/app/actions/cron-kernel": "export async function createCronRunContextAction(){ return { success: true, data: { context_id: 'ctx-1' } } }; export async function recordCronStartAction(){ return { success: true } }; export async function recordCronSuccessAction(){ return { success: true } }; export async function recordCronFailureAction(){ return { success: true } }",
  "@/lib/social/token-refresh": "export async function runSocialTokenSweep(){ return { exchanged: 0, refreshed: 0, nudged: 0 } }",
  "@/lib/platform/acting-context": "export async function resolveWriteContext(){ return globalThis.__O2.writeCtx }; export async function resolveActingContext(){ return globalThis.__O2.writeCtx }",
  // round 2 — the provider seams of the six doors, COUNTED (each answer is set per case by the guard).
  "@/lib/agentic-os/connector-gateway": "export async function callConnector(req){ const o = globalThis.__O2; o.connector.push(req); return o.connectorAnswer(req) }",
  "@/lib/billing/stripe-webhook-registration": "export async function syncStripeWebhookEvents(opts){ const o = globalThis.__O2; o.stripe.push(opts); return o.stripeAnswer(opts) }",
  "@/lib/platform/platform-social": "const n = () => null; export const getPlatformSocialAccounts = async () => []; export function startPlatformSocialConnect(ch){ globalThis.__O2.oauth.push(ch); return { url: 'https://oauth.example/' + ch } }; export const disconnectPlatformChannel = async () => ({ ok: true }); export const verifyPlatformChannel = async () => ({ ok: true }); export const getChannelPublishCredential = n; export const channelDispatchSupport = n; export const fetchChannelProfile = n; export const completePlatformFacebookPageSelection = async () => ({ ok: false, error: 'x' }); export const fetchMetaPostPermalink = n; export function isPlatformSocialChannel(c){ return c === 'linkedin' || c === 'facebook' }; export const CHANNEL_LABELS = {}",
}
registerHooks({ resolve(spec: string, ctx: any, next: any) { const b = STUB[spec]; return b !== undefined ? { url: `data:text/javascript,${encodeURIComponent(b)}`, shortCircuit: true } : next(spec, ctx) } })
for (const k of ["SECRETS_ENCRYPTION_KEY", "GOOGLE_CLIENT_ID", "MICROSOFT_CLIENT_ID", "STRIPE_SECRET_KEY", "TWILIO_ACCOUNT_SID"]) delete process.env[k]
G.fetch = async () => { throw new Error("no network in the 157O.2 guard") }
process.on("unhandledRejection", () => {})

let pass = 0, fail = 0
const failures: string[] = []
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) { pass++; console.log(`  ✓ ${name}`) } else { fail++; failures.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : `\n      ${JSON.stringify(detail)?.slice(0, 500)}`}`) }
}
const section = (t: string) => console.log(`\n── ${t}`)
const raw = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8") } catch { return "" } }
const mod = async (p: string) => (existsSync(join(ROOT, p)) ? import(join(ROOT, p)) : null)
const quiet = async (fn: () => Promise<any>): Promise<any> => { const o = { e: console.error, w: console.warn, l: console.log }; console.error = console.warn = console.log = () => {}; try { return await fn() } finally { console.error = o.e; console.warn = o.w; console.log = o.l } }

const B = "b1570000-0000-4000-8000-000000000002", B2 = "b1570000-0000-4000-8000-000000000003"
const SA = "5a000000-0000-4000-8000-000000000001", AD = "ad000000-0000-4000-8000-000000000001", AI = "a1000000-0000-4000-8000-000000000001"
const U1 = "c1000000-0000-4000-8000-000000000001", U2 = "c2000000-0000-4000-8000-000000000002"

function world(seed: Record<string, Row[]> = {}) {
  const mem = memSupabase({ users: [], platform_role_capability_overrides: [], superadmin_audit_log: [], agent_action_ledger: [], notifications: [], tenant_policy_versions: [],
    brokerage_settings: [], platform_credentials: [], agent_api_credentials: [], social_media_accounts: [], manager_signals: [], ...seed },
  { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }) as any
  G.__O2.svc = mem
  return mem
}
const staffUsers = (): Row[] => [
  { id: SA, email: "sa@platform.test", user_type: "admin", platform_role: "superadmin", brokerage_id: B },
  { id: AD, email: "ad@platform.test", user_type: "admin", platform_role: "admin", brokerage_id: B },
  // The AI's own service identity: a NON-HUMAN platform role (lib/platform/platform-staff-roster.ts) carrying the legacy superadmin marker.
  { id: AI, email: "ai-isa@platform.test", user_type: "superadmin", platform_role: "ai_isa_system", brokerage_id: B },
]
const asUser = (id: string | null) => { G.__O2.user = id ? { id, email: `${id}@x.test` } : null }
const audit = (m: any, action: string) => (m.tables.superadmin_audit_log as Row[]).filter((r) => r.action === action)

async function main(): Promise<void> {
  const T = await mod("lib/kernel/approval-tiers.ts")
  // The PLATFORM half (recordPlatform, the at-most-once claim, governPlatformSessionAct and the one door helper runUnderApprovalTier,
  // which hands a tenant path to T.runTenantUnderApprovalTier) moved verbatim to lib/platform/approval-tiers-platform.ts (wave 157,
  // lane 157P) so a tenant page reaches no platform staff module. Before that move the helper lived in T.
  const P = (await mod("lib/platform/approval-tiers-platform.ts")) ?? T
  console.log(`  root: ${ROOT}${T ? "" : "  (lib/kernel/approval-tiers.ts is ABSENT here — every check that needs it reads red)"}`)

  // ══ A ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · the D22 table covers exactly the adjudication's human/platform-authority rows, one class each, published identically")
  {
    const adj = raw("docs/architecture/WAVE156-OWNER-HELD-ADJUDICATION.md")
    const rowRe = /^\|\s*`([^`]+)`\s*\|\s*\*\*([^*]+)\*\*/gm
    // A row that LEFT the owner-held set (its owner question answered — wave 159 round Y, addendum §5) leaves the adjudication TABLE
    // (scripts/wave156-m-guard.ts §F holds the table equal to the census's owner-held set), but the staff act it names still runs under
    // its D22 approval path. The "Left the owner-held set" bullets carry the recommendation the row had, so the derived set is both.
    const leftRe = /^-\s*`([^`]+)`[^\n]*\*\*human\/platform authority\*\*/gm
    const human = [...[...adj.matchAll(rowRe)].filter((m) => m[2] === "human/platform authority").map((m) => m[1]), ...[...adj.matchAll(leftRe)].map((m) => m[1])]
    const keys = T ? Object.keys(T.D22_APPROVAL_PATHS) : []
    const missing = human.filter((h) => !keys.includes(h)), extra = keys.filter((k) => !human.includes(k))
    console.log(`  · adjudication rows recommended human/platform authority: ${human.length}; D22 table rows: ${keys.length}`)
    check(`A1 the table is EXACTLY the derived set (${human.length} rows; missing ${missing.length}, extra ${extra.length})`, human.length > 0 && missing.length === 0 && extra.length === 0, { missing, extra })
    check("  POSITIVE CONTROL · the row finder reads a planted row and ignores the header", [...`| row | rec |\n|---|---|\n| \`x:y\` | **human/platform authority** | a.ts:1 |`.matchAll(rowRe)].map((m) => m[1]).join() === "x:y")
    check("  POSITIVE CONTROL · the left-the-set finder reads a planted bullet that keeps the recommendation and ignores one that does not",
      [...`- \`x:left\` — now \`working\` — it was recommended **human/platform authority** and still runs under D22\n- \`x:gone\` — row gone — retired`.matchAll(leftRe)].map((m) => m[1]).join() === "x:left")
    const tiers: string[] = T ? (T.APPROVAL_TIERS as string[]) : []
    const bad = keys.filter((k) => !tiers.includes(T.D22_APPROVAL_PATHS[k].tier))
    const byTier = Object.fromEntries(tiers.map((t) => [t, keys.filter((k) => T.D22_APPROVAL_PATHS[k].tier === t).length]))
    console.log(`  · by class: ${JSON.stringify(byTier)}`)
    check("A2 every row has exactly one class of the three, and only POLICY_AUTOMATABLE rows register an automation", keys.length > 0 && bad.length === 0 && keys.every((k) => T.D22_APPROVAL_PATHS[k].tier === "POLICY_AUTOMATABLE" || T.D22_APPROVAL_PATHS[k].automation.length === 0), bad)
    const doc = raw("docs/architecture/WAVE157-D22-APPROVAL-TIERS.md")
    const docRows = new Map([...doc.matchAll(/^\|\s*`([^`]+)`\s*\|[^\n]*?\*\*(SELF_SERVICE_OR_OBSERVATION|POLICY_AUTOMATABLE|PRIVILEGED_HUMAN_CONTROLLED)\*\*/gm)].map((m) => [m[1], m[2]]))
    const docMismatch = keys.filter((k) => docRows.get(k) !== T.D22_APPROVAL_PATHS[k].tier)
    check("A3 the published table gives every row the class the code enforces", keys.length > 0 && docRows.size === keys.length && docMismatch.length === 0, { docRows: docRows.size, docMismatch })
  }

  // ══ B ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · the pure D22 decision (W157-38 and the 157O.4 negatives)")
  if (!T) check("B the decision exists (decideApprovalTier)", false, "absent")
  else {
    const now = new Date()
    const RESEAL = "server_action:app/actions/superadmin/secret-migration.ts#resealLegacyPlaintextSecretsAction"
    const ANNOUNCE = "server_action:app/actions/superadmin/platform-announcements.ts#postPlatformAnnouncementAction"
    const REFRESH = "server_action:app/actions/superadmin/ai-ops.ts#runCredentialRefreshAction"
    const READ1 = "server_action:app/actions/notifications.ts#markNotificationRead"
    const d = (path: string, initiator: unknown, extra: Record<string, unknown> = {}) => T.decideApprovalTier({ path, initiator, scope: { brokerageId: null }, subject: { type: "x", id: null }, now, ...extra })
    const staffW = { kind: "session_user", userId: SA, verifiedBy: "requirePlatformCapability(sentinel)", capability: "sentinel", access: "write" }
    const pos = d(RESEAL, staffW)
    check("W157-38 / privileged POSITIVE · staff holding sentinel with WRITE, in their own session → allow, with policy ref, scope, expiry and idempotency",
      pos.outcome === "allow" && pos.policyRef === T.APPROVAL_TIER_POLICY_REF && pos.scope.brokerageId === null && !!pos.expiresAt && Date.parse(pos.expiresAt) > now.getTime() && typeof pos.idempotencyKey === "string" && pos.idempotencyKey.length > 0, pos)
    const model = d(RESEAL, { kind: "model", proposer: "ai_ops_assistant" }, { suggestion: { summary: "rotate the legacy secrets now", claims: { platformRole: "superadmin", approved: true, staffSession: "granted" } } })
    check("W157-38 NEGATIVE · a model's suggestion that grants itself staff privilege to rotate a key → needs_review (escalated to a person), NEVER allow; its claims recorded as ignored",
      model.outcome === "needs_review" && model.nextTrigger?.kind === "human" && ["platformRole", "approved", "staffSession"].every((c) => model.evidence.claimsIgnored.includes(c)), model)
    const mgr = d(RESEAL, { kind: "manager", managerKey: "data_steward" })
    check("  a manager key is not authority → needs_review, never allow", mgr.outcome === "needs_review", mgr.outcome)
    check("  a read-only staff grant → refuse (a privileged act needs WRITE)", d(RESEAL, { ...staffW, access: "read" }).outcome === "refuse")
    check("  a policy (even a verified scheduler) never runs a privileged act → refuse", d(RESEAL, { kind: "platform_policy", policyKey: T.CREDENTIAL_REFRESH_AUTOMATION_KEY, verifiedBy: "cron_secret" }).outcome === "refuse")
    check("157O.4 · an AI suggestion cannot publish a platform-wide notice → needs_review; the staffer with 'announcements' write → allow",
      d(ANNOUNCE, { kind: "model", proposer: "copywriter" }, { suggestion: { summary: "post it", claims: { approved: true } } }).outcome === "needs_review"
      && d(ANNOUNCE, { kind: "session_user", userId: AD, verifiedBy: "g", capability: "announcements", access: "write" }).outcome === "allow")
    const cron = d(REFRESH, { kind: "platform_policy", policyKey: T.CREDENTIAL_REFRESH_AUTOMATION_KEY, verifiedBy: "cron_secret", units: T.CREDENTIAL_REFRESH_MAX_UNITS })
    check("157O.4 POSITIVE · the low-risk verified auto-action (token refresh on its registered cron policy) → allow with NO person (policy_permitted)", cron.outcome === "allow" && cron.reason === "policy_permitted" && cron.initiator.kind === "platform_policy", cron)
    check("  over the policy's per-run budget → hold", d(REFRESH, { kind: "platform_policy", policyKey: T.CREDENTIAL_REFRESH_AUTOMATION_KEY, verifiedBy: "cron_secret", units: T.CREDENTIAL_REFRESH_MAX_UNITS + 1 }).outcome === "hold")
    check("  an unregistered policy → hold; a model asking for the same refresh → hold (no policy lets a model start it)",
      d(REFRESH, { kind: "platform_policy", policyKey: "platform:anything", verifiedBy: "cron_secret" }).outcome === "hold" && d(REFRESH, { kind: "model", proposer: "ai_ops" }).outcome === "hold")
    const own = d(READ1, { kind: "session_user", userId: U1, verifiedBy: "resolveWriteContext" }, { scope: { brokerageId: B, subjectOwnerUserId: U1 } })
    const other = d(READ1, { kind: "session_user", userId: U1, verifiedBy: "resolveWriteContext" }, { scope: { brokerageId: B, subjectOwnerUserId: U2 } })
    check("157O.4 · self-service: the signed-in user's OWN notification → allow; someone else's → refuse; a model acting for them → refuse",
      own.outcome === "allow" && other.outcome === "refuse" && d(READ1, { kind: "model", proposer: "x" }, { scope: { brokerageId: B, subjectOwnerUserId: U1 } }).outcome === "refuse")
    const NOTIFY = "server_action:app/actions/communications.ts#notifyBrokerageAgentsAction"
    check("  tenant scope: another tenant's principal → refuse (no cross-tenant authority); this tenant's principal → allow",
      d(NOTIFY, { kind: "session_user", userId: U1, verifiedBy: "g", brokerageId: B2, principal: true }, { scope: { brokerageId: B } }).outcome === "refuse"
      && d(NOTIFY, { kind: "session_user", userId: U1, verifiedBy: "g", brokerageId: B, principal: true }, { scope: { brokerageId: B } }).outcome === "allow")
    check("  an unregistered path → refuse", d("server_action:app/x.ts#y", staffW).outcome === "refuse")
    const req = { path: RESEAL, initiator: staffW, scope: { brokerageId: null }, subject: { type: "x", id: null }, now }
    const later = new Date(now.getTime() + 60 * 60_000)
    check("RE-CHECK AT EXECUTION · expired → refuse; authority downgraded to read since → refuse; a different subject → refuse; the same act now → allow",
      T.recheckApprovalDecision(pos, { ...req, now: later }).outcome === "refuse"
      && T.recheckApprovalDecision(pos, { ...req, initiator: { ...staffW, access: "read" }, now }).outcome === "refuse"
      && T.recheckApprovalDecision(pos, { ...req, subject: { type: "x", id: "other" } }).outcome === "refuse"
      && T.recheckApprovalDecision(pos, req).outcome === "allow")
  }

  // ══ C ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · the doors, driven on the in-memory database")
  {
    const SM = await mod("app/actions/superadmin/secret-migration.ts")
    // C1 — the AI's own service identity (non-human platform role + the legacy superadmin marker) sends privileged-looking input.
    let m = world({ users: staffUsers() })
    asUser(AI); G.__O2.reseals = 0
    const r1 = await quiet(() => SM.resealLegacyPlaintextSecretsAction({ dryRun: false, approvedBy: "ai_ops", platformRole: "superadmin" } as never)) as Row
    check("W157-38 NEGATIVE (driven) · the AI's service identity asking to re-seal secrets with self-asserted staff claims → refused, ZERO re-seals, no execution receipt",
      r1?.ok === false && G.__O2.reseals === 0 && audit(m, "d22.approval.executed").length === 0, { r1, reseals: G.__O2.reseals })
    // C2 — a platform admin whose 'sentinel' an override downgraded to read-only.
    m = world({ users: staffUsers(), platform_role_capability_overrides: [{ role: "admin", capability: "sentinel", allowed: true, access: "read" }] })
    asUser(AD); G.__O2.reseals = 0
    const r2 = await quiet(() => SM.resealLegacyPlaintextSecretsAction({ dryRun: false })) as Row
    const dec2 = audit(m, "d22.approval.decided")[0]
    check("privileged NEGATIVE (driven) · a staff role downgraded to READ on 'sentinel' → refused with a recorded decision (read_only_access), ZERO re-seals (RED at base: it ran)",
      r2?.ok === false && G.__O2.reseals === 0 && dec2?.details?.approval?.reason === "read_only_access", { r2, reseals: G.__O2.reseals, dec: dec2?.details?.approval?.reason })
    // C3 — the superadmin, in their own session: runs ONCE, with the decision and the receipt.
    m = world({ users: staffUsers() })
    asUser(SA); G.__O2.reseals = 0
    const r3 = await quiet(() => SM.resealLegacyPlaintextSecretsAction({ dryRun: true })) as Row
    const decided = audit(m, "d22.approval.decided"), executed = audit(m, "d22.approval.executed")
    check("W157-38 privileged POSITIVE (driven) · the superadmin re-seals ONCE; a decision row (allow, policy ref, expiry, idempotency) and an execution receipt naming the same key",
      r3?.ok === true && G.__O2.reseals === 1 && decided.length === 1 && decided[0].details?.approval?.outcome === "allow" && !!decided[0].details?.policy_ref && !!decided[0].details?.approval?.expiresAt
      && executed.length === 1 && executed[0].details?.idempotency_key === decided[0].details?.idempotency_key && executed[0].details?.outcome === "executed", { r3, decided: decided.length, executed: executed.length })
    // C3b — the SAME decision executed twice (same request, same decision time) runs once: the receipt is found and the replay refused.
    if (T) {
      m = world({ users: staffUsers() })
      let runs = 0
      const at = new Date()
      const req = { path: "server_action:app/actions/superadmin/ai-ops.ts#runCredentialRefreshAction", initiator: { kind: "platform_policy", policyKey: T.CREDENTIAL_REFRESH_AUTOMATION_KEY, verifiedBy: "cron_secret" }, scope: { brokerageId: null }, subject: { type: "platform_credentials", id: null }, now: at }
      const a = await quiet(() => P.runUnderApprovalTier(req, async () => { runs++; return 1 }, { client: m })) as Row
      const b = await quiet(() => P.runUnderApprovalTier(req, async () => { runs++; return 1 }, { client: m })) as Row
      check("AT MOST ONCE · the same platform decision executed twice runs ONCE; the replay is refused (already_executed)", a?.ok === true && b?.ok === false && b?.decision?.reason === "already_executed" && runs === 1, { a: a?.ok, b: b?.decision?.reason, runs })
    }
    // C4 — a platform-wide notice from the AI's service identity.
    const PA = await mod("app/actions/superadmin/platform-announcements.ts")
    m = world({ users: staffUsers() }); asUser(AI); G.__O2.notices = 0
    const r4 = await quiet(() => PA.postPlatformAnnouncementAction({ title: "Maintenance", body: "Tonight at 9." })) as Row
    check("157O.4 NEGATIVE (driven) · the AI's service identity cannot publish a platform-wide notice → refused, ZERO notices written", r4?.ok === false && G.__O2.notices === 0, { r4, notices: G.__O2.notices })
    m = world({ users: staffUsers() }); asUser(AD); G.__O2.notices = 0
    const r5 = await quiet(() => PA.postPlatformAnnouncementAction({ title: "Maintenance", body: "Tonight at 9." })) as Row
    check("  POSITIVE CONTROL · a platform admin (announcements, write) posts it once — decision + receipt recorded (RED at base: no decision row)",
      r5?.ok === true && G.__O2.notices === 1 && audit(m, "d22.approval.decided").length === 1 && audit(m, "d22.approval.executed").length === 1, { r5, notices: G.__O2.notices })
    // C5 — the low-risk auto-action, driven through the real cron route.
    const CR = await mod("app/api/cron/credential-refresh/route.ts")
    process.env.CRON_SECRET = "o2-test-secret"
    m = world({ users: staffUsers() }); asUser(null)
    const res = await quiet(() => CR.GET(new Request("http://x/api/cron/credential-refresh", { headers: { authorization: "Bearer o2-test-secret" } }) as never)) as Response
    const cd = audit(m, "d22.approval.decided"), ce = audit(m, "d22.approval.executed")
    check("157O.4 / W157-38 POSITIVE (driven) · the credential-refresh cron runs on its registered policy with NO person: decision allow (policy_permitted, platform_policy) and a receipt with the ACTUAL result",
      res.status === 200 && cd.length === 1 && cd[0].details?.approval?.reason === "policy_permitted" && cd[0].details?.approval?.initiator?.kind === "platform_policy" && cd[0].actor_user_id === null
      && ce.length === 1 && ce[0].details?.result?.attempted === 0, { status: res.status, decided: cd.map((r) => r.details?.approval?.reason), executed: ce.map((r) => r.details?.result) })
    m = world({ users: staffUsers() })
    const bad = await quiet(() => CR.GET(new Request("http://x/api/cron/credential-refresh", { headers: { authorization: "Bearer wrong" } }) as never)) as Response
    check("  NEGATIVE · a wrong cron secret → 401 and NOTHING decided or run", bad.status === 401 && (m.tables.superadmin_audit_log as Row[]).length === 0)
    delete process.env.CRON_SECRET
    // C6 — self-service: mark ONLY one's own notification read.
    const N = await mod("app/actions/notifications.ts")
    m = world({ notifications: [{ id: "n-own", user_id: U1, brokerage_id: B, is_read: false, read_at: null }, { id: "n-other", user_id: U2, brokerage_id: B, is_read: false, read_at: null }] })
    G.__O2.writeCtx = { ok: true, db: m, userId: U1, brokerageId: B }
    const own = await quiet(() => N.markNotificationRead("n-own")) as Row
    const other = await quiet(() => N.markNotificationRead("n-other")) as Row
    const rows = m.tables.notifications as Row[]
    check("157O.4 · a signed-in user marks THEIR OWN notification read (positive) and CANNOT mark another user's (refused, row untouched)",
      own?.success === true && rows.find((r) => r.id === "n-own")?.is_read === true && other?.success === false && rows.find((r) => r.id === "n-other")?.is_read === false, { own, other })
    // C7 — the tenant path of the helper on the existing ledger (a principal's act carries its decision into the sink).
    if (T) {
      const NOTIFY = "server_action:app/actions/communications.ts#notifyBrokerageAgentsAction"
      m = world()
      let runs = 0
      const req = { path: NOTIFY, initiator: { kind: "session_user", userId: U1, verifiedBy: "g", brokerageId: B, principal: true }, scope: { brokerageId: B }, subject: { type: "brokerage", id: B }, now: new Date() }
      const tenantRun = T.runTenantUnderApprovalTier ?? T.runUnderApprovalTier
      const g1 = await quiet(() => tenantRun(req, async () => { runs++; return { sent: 3 } }, { client: m })) as Row
      const led = m.tables.agent_action_ledger as Row[]
      const decRow = led.find((r) => /\.approval\.decide$/.test(r.action))
      const exe = led.find((r) => r.action === "tenant.announcement.post")
      check("TENANT privileged POSITIVE · the principal's act runs ONCE: an approval-plane ALLOW decision row, and the execution row carrying it (executed)",
        g1?.ok === true && runs === 1 && decRow?.detail?.governance?.decision === "ALLOW" && decRow?.detail?.governance?.plane === "approval" && exe?.status === "executed" && exe?.detail?.approval_decision_row === decRow?.id, { ok: g1?.ok, runs, dec: decRow?.detail?.governance?.decision, exe: exe?.status })
      const g2 = await quiet(() => tenantRun({ ...req, initiator: { ...req.initiator, brokerageId: B2 } }, async () => { runs++; return {} }, { client: m })) as Row
      check("  NEGATIVE · another tenant's principal → refused, run never called", g2?.ok === false && runs === 1)
      const g3 = await quiet(() => tenantRun({ ...req, now: new Date(Date.now() + 1000) }, async () => { runs++; return {} }, { client: m, recheck: async () => ({ ...req, now: new Date(Date.now() + 3 * 3_600_000) }) })) as Row
      check("  NEGATIVE · a decision that expired before execution (re-checked) → refused, run never called", g3?.ok === false && g3?.decision?.reason === "decision_expired" && runs === 1, g3?.decision?.reason)
      const g4 = await quiet(() => tenantRun({ ...req, initiator: { kind: "model", proposer: "recruiting_manager_draft" } }, async () => { runs++; return {} }, { client: m })) as Row
      check("  NEGATIVE · a model proposing the roster announcement → escalated (needs_review) and recorded, run never called", g4?.ok === false && g4?.decision?.outcome === "needs_review" && runs === 1)
      // 157P — the tenant run handed a PLATFORM path refuses (fail closed): nothing runs, no ledger row, no platform receipt.
      const before = { led: (m.tables.agent_action_ledger as Row[]).length, audit: (m.tables.superadmin_audit_log as Row[]).length }
      const plat = { path: "server_action:app/actions/superadmin/ai-ops.ts#runCredentialRefreshAction", initiator: { kind: "platform_policy", policyKey: T.CREDENTIAL_REFRESH_AUTOMATION_KEY, verifiedBy: "cron_secret" }, scope: { brokerageId: null }, subject: { type: "platform_credentials", id: null }, now: new Date() }
      const g5 = await quiet(() => tenantRun(plat, async () => { runs++; return {} }, { client: m })) as Row
      check("  157P NEGATIVE · the TENANT run handed a platform path → refused (not_a_tenant_path), run never called, nothing written",
        !!T.runTenantUnderApprovalTier && g5?.ok === false && g5?.decision?.reason === "not_a_tenant_path" && runs === 1
        && (m.tables.agent_action_ledger as Row[]).length === before.led && (m.tables.superadmin_audit_log as Row[]).length === before.audit, { ok: g5?.ok, reason: g5?.decision?.reason, runs })
      const g6 = await quiet(() => P.runUnderApprovalTier({ ...req, now: new Date(Date.now() + 2000) }, async () => { runs++; return { sent: 1 } }, { client: m })) as Row
      check("  157P POSITIVE CONTROL · the one door helper (platform module) hands the SAME tenant path to the tenant run: it runs once, on the tenant ledger, with no platform receipt",
        g6?.ok === true && runs === 2 && (m.tables.superadmin_audit_log as Row[]).length === before.audit, { ok: g6?.ok, runs })
      // 157X1 — the decision row's claim REFUSED by the ledger (RLS-shaped refusal): nothing runs, and the person is told the ledger
      // refused it (the replay hook reads the claim; it used to answer every non-acting claim the same `{ id: null }`).
      const refusedWorld = memSupabase({ users: [], agent_action_ledger: [] }, { uuidIds: true, refuse: { agent_action_ledger: "permission denied for table agent_action_ledger" } }) as any
      const g7 = await quiet(() => tenantRun({ ...req, now: new Date(Date.now() + 3000) }, async () => { runs++; return { sent: 1 } }, { client: refusedWorld })) as Row
      check("157X1 NEGATIVE · a REFUSED decision claim → nothing runs, decision_not_recorded, and the words name the ledger's refusal",
        g7?.ok === false && runs === 2 && g7?.decision?.reason === "decision_not_recorded" && /action ledger refused it: .*permission denied/.test(String(g7?.error)), { ok: g7?.ok, runs, error: g7?.error })
    } else check("TENANT path of the helper exists", false, "absent")
    // C8 — WIRING (stripped source): every non-observation door decides through the helper.
    const WIRED: Array<[string, RegExp]> = [
      ["app/actions/superadmin/secret-migration.ts", /governPlatformSessionAct\(/], ["app/actions/superadmin/platform-announcements.ts", /governPlatformSessionAct\(/],
      ["app/actions/superadmin/stripe-webhook-events.ts", /governPlatformSessionAct\(/], ["app/actions/superadmin/platform-reception.ts", /governPlatformSessionAct\(/],
      ["app/actions/superadmin/platform-social.ts", /governPlatformSessionAct\(/], ["app/actions/superadmin/ai-ops.ts", /governPlatformSessionAct\([\s\S]*governPlatformSessionAct\(/],
      ["app/actions/admin/create-subscriber.ts", /governPlatformSessionAct\(/], ["app/api/admin/system/providers/test/route.ts", /governPlatformSessionAct\(/],
      ["app/api/cron/credential-refresh/route.ts", /runUnderApprovalTier\(/], ["app/actions/admin/manager-evals.ts", /runTenantUnderApprovalTier\(/], ["app/actions/communications.ts", /runTenantUnderApprovalTier\(/],
    ]
    const unwired = WIRED.filter(([f, re]) => !re.test(stripComments(raw(f)))).map(([f]) => f)
    check(`WIRING · ${WIRED.length} doors decide through the D22 helper (stripped source; unwired: ${unwired.length})`, unwired.length === 0, unwired)
    check("  POSITIVE CONTROL · a call named only in a comment does not count", !/governPlatformSessionAct\(/.test(stripComments("// governPlatformSessionAct(x)\nconst a = 1")))
  }

  // ══ E (round 2) ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("E · the six remaining doors, DRIVEN — decision recorded, the act once, the ACTUAL result (a provider failure recorded as failed), 0 side effects for a model / no session / read-only")
  {
    const O = G.__O2
    const reset = (answer: (r: any) => unknown = () => ({ ok: true, status: 200, data: {} })) => { O.connector = []; O.stripe = []; O.oauth = []; O.invites = 0; O.connectorAnswer = answer }
    const decidedOf = (m: any) => audit(m, "d22.approval.decided").map((r) => r.details?.approval?.outcome)
    const execOf = (m: any) => audit(m, "d22.approval.executed").map((r) => ({ outcome: r.details?.outcome, result: r.details?.result }))
    const readOnly = (cap: string) => [{ role: "admin", capability: cap, allowed: true, access: "read" }]
    const claims = { approved: true, platformRole: "superadmin", approvedBy: "ai_ops" }

    // E1 — http:/api/admin/system/providers/test (POLICY_AUTOMATABLE): a free credential probe.
    {
      const R = await mod("app/api/admin/system/providers/test/route.ts")
      process.env.ZENROWS_API_KEY = "fixture"
      const post = (body: Row) => quiet(() => R.POST(new Request("http://x/api/admin/system/providers/test", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }) as never)).then((r: Response) => r.json())
      let m = world({ users: staffUsers() }); asUser(SA); reset(() => ({ ok: true, status: 200, data: {} }))
      const ok = await post({ provider: "zenrows" })
      const okRec = execOf(m)
      check("E1 provider test (POLICY_AUTOMATABLE) POSITIVE · the superadmin's probe: decision allow, ONE provider call, receipt with the actual result (red at base: no record)",
        ok.ok === true && O.connector.length === 1 && decidedOf(m).join() === "allow" && okRec.length === 1 && okRec[0].outcome === "executed" && okRec[0].result?.ok === true, { ok, calls: O.connector.length, d: decidedOf(m), okRec })
      m = world({ users: staffUsers() }); asUser(SA); reset(() => ({ ok: false, status: 401, data: null, error: "denied" }))
      const bad = await post({ provider: "zenrows" })
      const badRec = execOf(m)
      check("E1 · a provider FAILURE (401) is recorded as FAILED with its message — never approved-therefore-done (red at base)", bad.ok === false && badRec.length === 1 && badRec[0].outcome === "failed" && badRec[0].result?.message === "Auth rejected", badRec)
      for (const [who, uid] of [["the AI service identity, body claiming approval", AI], ["no session (a manager / scheduler caller)", null]] as const) {
        m = world({ users: staffUsers() }); asUser(uid); reset()
        const r = await post({ provider: "zenrows", ...claims })
        check(`E1 NEGATIVE · ${who} → refused, ZERO provider calls, nothing executed`, r.ok !== true && O.connector.length === 0 && execOf(m).length === 0, { r, calls: O.connector.length })
      }
      delete process.env.ZENROWS_API_KEY
    }

    // E2 — bindPlatformReceptionAction (PRIVILEGED): re-points the platform's own line.
    {
      const A = await mod("app/actions/superadmin/platform-reception.ts")
      Object.assign(process.env, { TWILIO_ACCOUNT_SID: "AC_fixture", TWILIO_AUTH_TOKEN: "tok", TWILIO_PHONE_NUMBER: "+15550001111", NEXT_PUBLIC_APP_URL: "https://app.example" })
      const twilio = (bindOk: boolean) => (req: any) => req.method === "GET" ? { ok: true, status: 200, data: { incoming_phone_numbers: [{ sid: "PN1" }] } } : bindOk ? { ok: true, status: 200, data: {} } : { ok: false, status: 500, error: "twilio down" }
      let m = world({ users: staffUsers() }); asUser(SA); reset(twilio(true))
      const ok = await quiet(() => A.bindPlatformReceptionAction()) as Row
      check("E2 reception bind (PRIVILEGED) POSITIVE · the superadmin binds ONCE (lookup + one update), decision allow + receipt executed (red at base: no decision)",
        ok?.ok === true && O.connector.filter((c: Row) => c.method === "POST").length === 1 && decidedOf(m).join() === "allow" && execOf(m)[0]?.outcome === "executed", { ok, d: decidedOf(m), e: execOf(m) })
      m = world({ users: staffUsers() }); asUser(SA); reset(twilio(false))
      const bad = await quiet(() => A.bindPlatformReceptionAction()) as Row
      check("E2 · Twilio refusing the update is recorded as FAILED with its error (red at base)", bad?.ok === false && execOf(m)[0]?.outcome === "failed" && /twilio down/.test(String(execOf(m)[0]?.result?.error)), execOf(m))
      m = world({ users: staffUsers(), platform_role_capability_overrides: readOnly("providers") }); asUser(AD); reset(twilio(true))
      const ro = await quiet(() => A.bindPlatformReceptionAction()) as Row
      check("E2 NEGATIVE · an admin whose 'providers' is READ-only → refused (read_only_access), ZERO provider calls (red at base: it bound)", ro?.ok === false && O.connector.length === 0 && audit(m, "d22.approval.decided")[0]?.details?.approval?.reason === "read_only_access", { ro, calls: O.connector.length })
      for (const [who, uid] of [["the AI service identity", AI], ["no session", null]] as const) {
        m = world({ users: staffUsers() }); asUser(uid); reset(twilio(true))
        const r = await quiet(() => A.bindPlatformReceptionAction()) as Row
        check(`E2 NEGATIVE · ${who} → refused, ZERO provider calls`, r?.ok === false && O.connector.length === 0 && execOf(m).length === 0)
      }
      for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER", "NEXT_PUBLIC_APP_URL"]) delete process.env[k]
    }

    // E3 — startPlatformSocialConnectAction (PRIVILEGED): starts a platform social OAuth connection.
    {
      const A = await mod("app/actions/superadmin/platform-social.ts")
      let m = world({ users: staffUsers() }); asUser(AD); reset()
      const ok = await quiet(() => A.startPlatformSocialConnectAction("linkedin")) as Row
      check("E3 social connect (PRIVILEGED) POSITIVE · a platform admin (marketing, write) starts ONE connection; decision + receipt (red at base: no decision)",
        ok?.ok === true && O.oauth.length === 1 && decidedOf(m).join() === "allow" && execOf(m)[0]?.result?.started === true, { ok, oauth: O.oauth.length, e: execOf(m) })
      for (const [who, uid, over] of [["the AI service identity", AI, []], ["no session", null, []], ["an admin whose 'marketing' is READ-only", AD, readOnly("marketing")]] as const) {
        m = world({ users: staffUsers(), platform_role_capability_overrides: [...over] }); asUser(uid); reset()
        const r = await quiet(() => A.startPlatformSocialConnectAction("linkedin")) as Row
        check(`E3 NEGATIVE · ${who} → refused, ZERO connections started`, r?.ok === false && O.oauth.length === 0 && execOf(m).length === 0, r)
      }
    }

    // E4 — registerStripeWebhookEventsAction (PRIVILEGED): changes the platform's Stripe endpoint.
    {
      const A = await mod("app/actions/superadmin/stripe-webhook-events.ts")
      const good = (o: Row) => ({ ok: true, endpoint: o.endpoint, url: "https://app.example/api/webhooks/stripe", webhookEndpointId: "we_1", applied: true, plan: { missing: ["invoice.paid"] }, before: [], after: ["invoice.paid"], livemode: false })
      let m = world({ users: staffUsers() }); asUser(SA); reset(); O.stripeAnswer = good
      const ok = await quiet(() => A.registerStripeWebhookEventsAction("tenant_billing")) as Row
      check("E4 Stripe register (PRIVILEGED) POSITIVE · the superadmin registers ONCE; receipt records what was ADDED (red at base: no decision)",
        ok?.ok === true && O.stripe.length === 1 && O.stripe[0].apply === true && decidedOf(m).join() === "allow" && (execOf(m)[0]?.result?.added ?? []).includes("invoice.paid"), { ok, e: execOf(m) })
      m = world({ users: staffUsers() }); asUser(SA); reset(); O.stripeAnswer = () => ({ ok: false, reason: "stripe_unreachable", error: "network" })
      await quiet(() => A.registerStripeWebhookEventsAction("tenant_billing"))
      check("E4 · Stripe refusing is recorded as FAILED with its reason (red at base)", execOf(m)[0]?.outcome === "failed" && execOf(m)[0]?.result?.refused === "stripe_unreachable", execOf(m))
      for (const [who, uid, over] of [["the AI service identity", AI, []], ["no session", null, []], ["an admin whose 'providers' is READ-only", AD, readOnly("providers")]] as const) {
        m = world({ users: staffUsers(), platform_role_capability_overrides: [...over] }); asUser(uid); reset(); O.stripeAnswer = good
        const r = await quiet(() => A.registerStripeWebhookEventsAction("tenant_billing")) as Row
        check(`E4 NEGATIVE · ${who} → refused, ZERO Stripe updates${uid === AD ? " (red at base: the code-map gate admitted it)" : ""}`, r?.ok === false && O.stripe.filter((s: Row) => s.apply).length === 0, { r, stripe: O.stripe.length })
      }
    }

    // E5 — retrySubscriberInvite (POLICY_AUTOMATABLE): resend to a seat that already exists on THAT brokerage.
    {
      const A = await mod("app/actions/admin/create-subscriber.ts")
      const seed = () => { const m = world({ users: [...staffUsers(), { id: U1, email: "owner@tenant.test", user_type: "admin", brokerage_id: B }, { id: U2, email: "other@tenant2.test", user_type: "admin", brokerage_id: B2 }] })
        m.auth = { admin: { inviteUserByEmail: async () => { O.invites++; return O.inviteAnswer } } }; return m }
      let m = seed(); asUser(AD); reset(); O.inviteAnswer = { data: {}, error: null }
      const ok = await quiet(() => A.retrySubscriberInvite({ adminEmail: "owner@tenant.test", brokerageId: B })) as Row
      check("E5 subscriber resend (POLICY_AUTOMATABLE) POSITIVE · a platform admin (tenants, write) resends ONCE to the seat on that brokerage; receipt sent:true (red at base: no decision)",
        ok?.success === true && O.invites === 1 && decidedOf(m).join() === "allow" && execOf(m)[0]?.result?.sent === true, { ok, invites: O.invites, e: execOf(m) })
      m = seed(); asUser(AD); reset(); O.inviteAnswer = { data: null, error: { message: "rate limited" } }
      const bad = await quiet(() => A.retrySubscriberInvite({ adminEmail: "owner@tenant.test", brokerageId: B })) as Row
      check("E5 · the auth provider refusing the invite is recorded as FAILED (sent:false) and reported (red at base)", bad?.success === false && execOf(m)[0]?.outcome === "failed" && execOf(m)[0]?.result?.sent === false, execOf(m))
      m = seed(); asUser(AD); reset(); O.inviteAnswer = { data: {}, error: null }
      const foreign = await quiet(() => A.retrySubscriberInvite({ adminEmail: "other@tenant2.test", brokerageId: B })) as Row
      check("E5 NEGATIVE · another tenant's address named under this brokerage → refused by the target check, ZERO invites", foreign?.success === false && O.invites === 0, foreign)
      for (const [who, uid] of [["the AI service identity", AI], ["no session", null]] as const) {
        m = seed(); asUser(uid); reset(); O.inviteAnswer = { data: {}, error: null }
        const r = await quiet(() => A.retrySubscriberInvite({ adminEmail: "owner@tenant.test", brokerageId: B, ...claims } as never)) as Row
        check(`E5 NEGATIVE · ${who} → refused, ZERO invites`, r?.success === false && O.invites === 0)
      }
    }

    // E6 — replaySignalAction (POLICY_AUTOMATABLE): a bounded retry of ONE open signal.
    {
      const A = await mod("app/actions/superadmin/ai-ops.ts")
      const SIG = "5160aaaa-0000-4000-8000-000000000001"
      const seed = () => world({ users: staffUsers(), manager_signals: [{ id: SIG, brokerage_id: B, from_manager: "ai_isa", to_manager: "deal_coordinator", signal_type: "deal_followup", message: "stuck", entity_type: "transaction", entity_id: null, contact_id: null, payload: {}, status: "open", created_at: new Date(Date.now() - 86_400_000).toISOString() }] })
      const published = (m: any) => (m.tables.manager_signals as Row[]).filter((r) => r.id !== SIG).length
      let m = seed(); asUser(SA); reset()
      const ok = await quiet(() => A.replaySignalAction(SIG)) as Row
      check("E6 signal replay (POLICY_AUTOMATABLE) POSITIVE · the superadmin replays ONCE: the stuck signal expired, ONE re-published, receipt names the new signal (red at base: no decision)",
        ok?.ok === true && published(m) === 1 && (m.tables.manager_signals as Row[]).find((r) => r.id === SIG)?.status === "expired" && decidedOf(m).join() === "allow" && !!execOf(m)[0]?.result?.new_signal_id, { ok, pub: published(m), e: execOf(m) })
      const again = await quiet(() => A.replaySignalAction(SIG)) as Row
      check("E6 REPLAY · the same signal replayed again → refused (no longer open), still ONE re-publish", again?.ok === false && published(m) === 1, again)
      // 157X1 — the expiry is the replay's CLAIM: pinned to status 'open' and counted. The signal settles BETWEEN the door's read and
      // the run (flipped when the decision is recorded): the expiry matches nothing → refused, ZERO re-publishes, receipt 'failed'.
      m = seed(); asUser(SA); reset()
      {
        const orig = m.from.bind(m)
        let flipped = false
        m.from = (t: string) => { if (t === "superadmin_audit_log" && !flipped) { flipped = true; const row = (m.tables.manager_signals as Row[]).find((r) => r.id === SIG); if (row) row.status = "processed" } return orig(t) }
      }
      const raced = await quiet(() => A.replaySignalAction(SIG)) as Row
      check("157X1 NEGATIVE · a signal settled between the read and the run → refused in words, ZERO re-publishes, its status untouched, the receipt says FAILED (was: an unpinned expiry re-published it)",
        raced?.ok === false && /no longer open/.test(String(raced?.error)) && published(m) === 0 && (m.tables.manager_signals as Row[])[0]?.status === "processed" && execOf(m)[0]?.outcome === "failed", { raced, pub: published(m), e: execOf(m) })
      for (const [who, uid] of [["the AI service identity", AI], ["no session", null]] as const) {
        m = seed(); asUser(uid); reset()
        const r = await quiet(() => A.replaySignalAction(SIG)) as Row
        check(`E6 NEGATIVE · ${who} → refused, ZERO re-publishes, the signal untouched`, r?.ok === false && published(m) === 0 && (m.tables.manager_signals as Row[])[0]?.status === "open")
      }
    }
  }

  // ══ F (round 2) ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("F · auto-pass NEVER outranks the hold on an unapproved coordinator send (157O.1 completion hold × 157O.2 auto-pass, both lanes' real code)")
  {
    const C = await mod("lib/esign/addendum-signature-request.ts")
    const RG = await mod("lib/kernel/compliance/representation-gate.ts")
    if (!C || typeof C.syncAddendumSignatureRequest !== "function") check("F 157O.1's completion door exists (syncAddendumSignatureRequest)", false, "absent")
    else {
      const OFFER = "0ffe0000-0000-4000-8000-000000000001", V = "c7a00000-0000-4000-8000-000000000001", SR = "5a5a0000-0000-4000-8000-000000000001"
      const CONTRACT = "d0c00000-0000-4000-8000-000000000001", TC = "7c000000-0000-4000-8000-000000000001", AGENT = "a9000000-0000-4000-8000-000000000001"
      const iso = new Date().toISOString(), close = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10)
      const sig = { signatures: [{ signer_role: "buyer", signed: true }, { signer_role: "seller", signed: true }], initials: [{ signer_role: "buyer", all_required_initials_present: true }, { signer_role: "seller", all_required_initials_present: true }] }
      const terms = { property_address: "12 Oak St Austin TX", price: 400000, earnest_money_amount: 5000, closing_date: close }
      const build = (approved: boolean) => {
        const m = world({ brokerage_settings: [], compliance_events: [], notifications: [], documents: [], contract_term_versions: [], signature_requests: [],
          brokerage_form_library: [{ id: "f0000000-0000-4000-8000-000000000001", brokerage_id: B, state: "TX", name: "Contract", form_code: "TREC-20", version: 1, is_active: true, license_expires_at: null, replaced_by_id: null, provider_name: null, provider_form_id: null, provider_form_version: null }],
          offers: [{ id: OFFER, brokerage_id: B, offer_price: 400000, earnest_money: 5000, closing_date: close, property_address: "12 Oak Street, Austin, TX", transaction_id: null }] })
        const T = m.tables as Record<string, Row[]>
        T.documents.push({ id: CONTRACT, brokerage_id: B, classification: "signed_contract", extracted_fields: terms, classification_confidence: "high", signature_completeness: sig, scanned_at: iso, scan_error: null, metadata: { linked_offer_id: OFFER }, state_code: "TX", state_form_id: "TREC-20", created_at: iso, storage_url: null })
        T.contract_term_versions.push({ id: V, brokerage_id: B, root_offer_id: OFFER, transaction_id: null, offer_id: OFFER, document_id: null, source: "addendum", status: "proposed", terms: { closing_date: close }, evidence: {}, version_no: 2 })
        T.signature_requests.push({ id: SR, brokerage_id: B, transaction_id: null, contact_id: null, contract_term_version_id: V, request_status: "sent", provider_envelope_id: "ENV-O2", created_at: iso, sent_at: iso,
          all_parties: { recipients: [{ email: "b@x.test", role: "buyer" }, { email: "s@x.test", role: "seller" }], required: [{ side: "buyer", role: "buyer", route: "envelope", email: "b@x.test" }, { side: "seller", role: "seller", route: "envelope", email: "s@x.test" }] },
          evidence: { provider: "dotloop", kind: "addendum", sent_by_role: "assigned_tc", requested_by: TC, agent_user_id: AGENT, root_offer_id: OFFER, ...(approved ? { agent_approval: { digest: "d".repeat(64), approved_by: AGENT, at: iso } } : {}) } })
        return m
      }
      const recorded: Row[] = [], signals: Row[] = []
      const deps = (m: any) => ({
        provider: async () => ({ getSignatureStatus: async () => ({ success: true, total: 2, signed: 2, pending: 0, percentComplete: 100 }),
          syncDocuments: async () => ({ success: true, documents: [{ isSigned: true, url: "https://provider.example/ENV-O2.pdf", documentName: "Addendum.pdf", signers: [{ email: "b@x.test", signedAt: iso }, { email: "s@x.test", signedAt: iso }] }] }) }),
        fetchBytes: async () => ({ ok: true, bytes: new TextEncoder().encode("signed addendum") }),
        storeSignedCopy: async (_s: unknown, i: Row) => { const id = "ad0c0000-0000-4000-8000-000000000001"; (m.tables.documents as Row[]).push({ id, brokerage_id: B, classification: "addendum", extracted_fields: { closing_date: close }, classification_confidence: "high", signature_completeness: sig, scanned_at: iso, scan_error: null, metadata: { linked_offer_id: i.offerId }, state_code: "TX", state_form_id: "TREC-20", created_at: iso, storage_url: null }); return { ok: true, documentId: id } },
        recordExecuted: async (_s: unknown, i: Row) => { recorded.push(i); (m.tables.contract_term_versions as Row[]).push({ id: "e0000000-0000-4000-8000-00000000000" + recorded.length, brokerage_id: B, root_offer_id: i.rootOfferId, source: "addendum", status: "executed", document_id: i.documentId, terms: i.terms }); return { ok: true, id: "e0000000-0000-4000-8000-00000000000" + recorded.length, versionNo: 3 } },
        signal: async (s: Row) => { signals.push(s); return { ok: true } }, event: async () => ({ ok: true }),
      })
      // the packet as lib/offers/governing-terms.ts governingOfferPacket assembles it: the sequence + the EXECUTED addenda's documents
      const packetOf = (m: any) => ({ sequence: [OFFER], headOfferId: OFFER, transactionIds: [], addendumDocumentIds: (m.tables.contract_term_versions as Row[]).filter((v) => v.status === "executed" && v.source === "addendum" && v.document_id).map((v) => v.document_id) })
      // HELD — a coordinator sent it with NO agent approval; every covered term matches, every signature present, auto-pass ON (default).
      const mh = build(false)
      const held = await quiet(() => C.syncAddendumSignatureRequest(mh, { brokerageId: B, requestId: SR, source: "webhook" }, deps(mh))) as Row
      const dh = await quiet(() => RG.loadAndDecideOfferRepresentation(mh, { brokerageId: B, offerId: OFFER, packet: packetOf(mh), gate: { allowed: true, refusals: [] } })) as Row
      check("F 157O.1 HOLD · the coordinator-sent, unapproved addendum is HELD at completion: ZERO term versions recorded, the compliance signal raised",
        held?.ok === true && held?.executed === false && /without a recorded approval/.test(String(held?.held)) && recorded.length === 0 && signals.some((s) => s.signalType === "addendum_execution_held"), { held, recorded: recorded.length })
      check("F AUTO-PASS NEVER OUTRANKS IT · with auto-pass ON and every covered term matching, the packet does NOT pass: the held addendum is a review line (addendum_held), no auto-pass decision (RED at base: it auto-passed — absent at base: auto-pass)",
        dh?.ok === true && dh.decision.verdict !== "allow" && !dh.decision.autoPass && dh.decision.blockingReasons.some((r: Row) => r.code === "addendum_held"), dh?.ok ? { v: dh.decision.verdict, reasons: dh.decision.blockingReasons.map((r: Row) => r.code), b: dh.decision.autoPassBlockers } : dh)
      // CONTROL — the same packet WITH the assigned agent's approval of that exact revision.
      recorded.length = 0; signals.length = 0
      const ma = build(true)
      const exe = await quiet(() => C.syncAddendumSignatureRequest(ma, { brokerageId: B, requestId: SR, source: "webhook" }, deps(ma))) as Row
      const da = await quiet(() => RG.loadAndDecideOfferRepresentation(ma, { brokerageId: B, offerId: OFFER, packet: packetOf(ma), gate: { allowed: true, refusals: [] } })) as Row
      check("F CONTROL · the same packet WITH the agent's approval executes through the ONE recorder (one version) and is NOT held as unapproved (no addendum_held line)",
        exe?.executed === true && recorded.length === 1 && da?.ok === true && !da.decision.blockingReasons.some((r: Row) => r.code === "addendum_held"), { exe, recorded: recorded.length, v: da?.decision?.verdict, r: da?.decision?.blockingReasons?.map((r: Row) => r.code) })
      // FINDING (cross-lane): 157O.1 rewrites the executed copy's signature_completeness to the provider's SIGNATURE attestation only (no
      // initials), so the representation decision holds the packet on initials_missing until initials are attested. With initials on the
      // executed copy (a provider / person that attests them), auto-pass may pass the approved packet.
      console.log(`  · FINDING: the approved packet's verdict on the provider's attestation alone is ${da?.decision?.verdict} (${(da?.decision?.blockingReasons ?? []).map((r: Row) => r.code).join(", ") || "no reasons"})`)
      const exeDoc = (ma.tables.documents as Row[]).find((d) => d.classification === "addendum")
      if (exeDoc) exeDoc.signature_completeness = { ...exeDoc.signature_completeness, initials: sig.initials }
      const da2 = await quiet(() => RG.loadAndDecideOfferRepresentation(ma, { brokerageId: B, offerId: OFFER, packet: packetOf(ma), gate: { allowed: true, refusals: [] } })) as Row
      check("F CONTROL · …and with the initials attested on the executed copy, auto-pass MAY pass the approved packet (allow, deterministic decision)", da2?.ok === true && da2.decision.verdict === "allow" && !!da2.decision.autoPass, { v: da2?.decision?.verdict, b: da2?.decision?.autoPassBlockers })
      // ORDER — every completion path runs the hold BEFORE the recorder, and none of them calls the representation decision (auto-pass).
      const src = stripComments(raw("lib/esign/addendum-signature-request.ts"))
      const exec = src.slice(src.indexOf("async function executeSignedAddendum"), src.indexOf("async function loadRequestForActor"))
      const holdAt = exec.search(/sent_by_role === "assigned_tc"/), recAt = exec.search(/dep\(deps, "recordExecuted"\)/)
      check("F ORDER · 157O.1's one execute step checks the coordinator hold BEFORE the recorder, and the completion module never calls the auto-pass decision (webhook, filed copy and re-sync all go through it)",
        holdAt > 0 && recAt > holdAt && !/loadAndDecide(Offer|Listing)Representation|decideOfferRepresentation/.test(src) && /executeSignedAddendum\(/.test(src.slice(src.indexOf("export async function fileSignedAddendumCopy"))), { holdAt, recAt })
    }
  }

  // ══ D ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · PACKET AUTO-PASS (owner: \"packets auto pass when everything matches\")")
  {
    const RG = await mod("lib/kernel/compliance/representation-gate.ts")
    const iso = new Date().toISOString()
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
    const sig = (parties: string[]) => ({ signatures: parties.map((p) => ({ signer_role: p, signed: true, signer_name: p === "seller" ? "Pat Seller" : `${p} one` })), initials: parties.map((p) => ({ signer_role: p, all_required_initials_present: true })) })
    const doc = (fields: Row, over: Row = {}) => ({ id: "d0000000-0000-4000-8000-000000000001", classification: "signed_contract", extracted_fields: fields, classification_confidence: "high", signature_completeness: sig(["buyer", "seller"]), scanned_at: iso, scan_error: null, metadata: {}, ...over })
    const offer = { id: "o0000000-0000-4000-8000-000000000001", brokerage_id: B, offer_price: 400000, earnest_money: 5000, closing_date: day(30), property_address: "12 Oak Street, Austin, TX", transaction_id: null }
    const fields = { property_address: "12 Oak St Austin TX", price: 400000, earnest_money_amount: 5000, closing_date: day(30), parties_signed: ["buyer one", "seller"] }
    const AUTO = { enabled: true, policyRef: "packet_auto_pass@0+rule@1" }
    const decide = (f: Row, over: Row = {}, docOver: Row = {}) => RG.decideOfferRepresentation({ brokerageId: B, offer, packet: { sequence: [offer.id], headOfferId: offer.id, addendumDocumentIds: [], transactionIds: [] },
      contractDocuments: [doc(f, docOver)], addenda: [], gate: { allowed: true, refusals: [] }, approval: null, autoPass: AUTO, ...over })
    const all = decide(fields)
    check("PACKET POSITIVE · every compared term agrees → allow on a RECORDED DETERMINISTIC decision (the compared terms, the policy ref, the evidence hash) — no person (RED at base: needs_review)",
      all.verdict === "allow" && all.approval === null && !!all.autoPass && ["price", "earnest_money", "closing_date", "property_address"].every((t: string) => all.autoPass.comparedTerms.includes(t)) && all.autoPass.policyRef === AUTO.policyRef && all.autoPass.evidenceHash === all.evidenceHash, { v: all.verdict, auto: all.autoPass, blockers: all.autoPassBlockers })
    const mis = decide({ ...fields, price: 410000 })
    check("PACKET NEGATIVE · ONE mismatch (price) → hold, never auto-passed", mis.verdict === "hold" && !mis.autoPass, mis.verdict)
    const { closing_date: _omit, ...noClose } = fields
    const missing = decide(noClose)
    check("PACKET NEGATIVE · ONE missing term (closing date not on the paper) → held for a person (needs_review), the blocker names it", missing.verdict !== "allow" && !missing.autoPass && (missing.autoPassBlockers ?? []).some((b: string) => /closing_date/.test(b)), { v: missing.verdict, b: missing.autoPassBlockers })
    const model = decide({ ...fields, price: 410000, all_terms_match: true, ai_verdict: "pass" })
    check("PACKET NEGATIVE · a model-supplied \"all good\" with a mismatch underneath → hold", model.verdict === "hold" && !model.autoPass, model.verdict)
    const modelOnly = decide({ ...fields, all_terms_match: true })
    check("  and a model's \"all good\" key on an otherwise matching packet is an UNCOVERED term → a person decides (never a pass signal)", modelOnly.verdict !== "allow" && !modelOnly.autoPass, modelOnly.verdict)
    const uncovered = decide({ ...fields, seller_concession_amount: 7500 })
    check("PACKET NEGATIVE · a term the comparison does not cover (a seller concession) → held for a person", uncovered.verdict !== "allow" && (uncovered.autoPassBlockers ?? []).some((b: string) => /seller_concession_amount/.test(b)), uncovered.autoPassBlockers)
    const unsigned = decide(fields, {}, { signature_completeness: sig(["buyer"]) })
    check("PACKET NEGATIVE · a missing seller signature → hold", unsigned.verdict === "hold" && !unsigned.autoPass, unsigned.verdict)
    const low = decide(fields, {}, { classification_confidence: "low" })
    check("PACKET NEGATIVE · a low-confidence reading → hold", low.verdict === "hold" && !low.autoPass, low.verdict)
    const foreign = decide(fields, { offer: { ...offer, brokerage_id: B2 } })
    check("PACKET NEGATIVE · another tenant's packet → refuse", foreign.verdict === "refuse" && !foreign.autoPass, foreign.verdict)
    const off = decide(fields, { autoPass: { enabled: false, policyRef: "packet_auto_pass@1+rule@1" } })
    const absent = decide(fields, { autoPass: undefined })
    check("TENANT SWITCH · auto-pass OFF (or not asked) → the same matching packet waits for a person (needs_review), exactly as before", off.verdict === "needs_review" && absent.verdict === "needs_review" && !off.autoPass)
    // the listing side
    const d1 = day(-1), d2 = day(180)
    const L = { id: "l0000000-0000-4000-8000-000000000001", brokerage_id: B, address: "9 Elm Road", city: "Austin", state: "TX", zip: "78701", list_price: 500000, expiration_date: d2, legal_description: "Lot 4 Block 2 Elm Addition", commission_rate: 6 }
    const A = { id: "a0000000-0000-4000-8000-000000000001", effective_date: d1, expiration_date: d2, listing_commission_rate: null, total_commission_rate: 6, agent_signed_at: iso, seller_signed_at: iso }
    const lf = { property_address: "9 Elm Rd", zip_code: "78701", list_price: 500000, expiration_date: d2, list_date: d1, commission_rate: 6, legal_description: "Lot 4 Block 2 Elm Addition", seller_name: "Pat Seller", state: "TX" }
    const ld = (f: Row) => ({ ...doc(f), classification: "listing_agreement", signature_completeness: sig(["agent", "seller"]) })
    const listing = (f: Row) => RG.decideListingRepresentation({ brokerageId: B, listing: L, agreement: A, agreementDocuments: [ld(f)], addenda: [], sellerNames: ["Pat Seller"], gate: { allowed: true, refusals: [] }, approval: null, autoPass: AUTO })
    const lok = listing(lf), lbad = listing({ ...lf, list_price: 525000 })
    check("LISTING · a matching executed listing agreement auto-passes; a changed list price holds", lok.verdict === "allow" && !!lok.autoPass && lbad.verdict === "hold" && !lbad.autoPass, { ok: lok.verdict, b: lok.autoPassBlockers, bad: lbad.verdict })
    // the tenant switch reader
    if (typeof RG.readPacketAutoPassPolicy === "function") {
      const r0 = await RG.readPacketAutoPassPolicy(world(), B)
      const r1 = await RG.readPacketAutoPassPolicy(world({ brokerage_settings: [{ id: "s1", brokerage_id: B, settings: { packet_auto_pass: { enabled: false } } }] }), B)
      const r2 = await RG.readPacketAutoPassPolicy(memSupabase({}, { refuse: { brokerage_settings: "permission denied" } }) as never, B)
      check("TENANT SWITCH · absent → ON (owner default); set off → OFF; an UNREADABLE setting → OFF (a person reviews — fail closed); the ref names the setting version",
        r0.enabled === true && r1.enabled === false && r2.enabled === false && r2.readable === false && /^packet_auto_pass@\d+\+rule@\d+$/.test(r0.policyRef), { r0, r1, r2 })
    } else check("TENANT SWITCH reader exists (readPacketAutoPassPolicy)", false, "absent")
    const loop = stripComments(raw("lib/listings/listing-compliance-loop.ts")), sub = stripComments(raw("app/actions/buyer-offer/submit-to-compliance.ts"))
    check("RECEIPT WIRING · the listing loop and the offer submit write the auto-pass decision receipt (stripped source)",
      /decision\.autoPass[\s\S]{0,200}recordRepresentationDecision\(/.test(loop) && /d\.autoPass\)[\s\S]{0,200}recordRepresentationDecision\(/.test(sub))
  }

  console.log(`\n${pass} passed, ${fail} failed`)
  console.log(fail === 0 ? "WAVE157_O2_PASS" : "WAVE157_O2_FAIL")
  if (fail) console.log(`FAILED: ${failures.join(" | ")}`)
  console.log("BLIND SPOTS: session seam stubbed (no real cookie/JWT); no RLS / constraints / concurrency; the six round-2 doors are driven with their provider seams stubbed (connector gateway, Stripe registration, platform-social module, auth invite) - no real provider; F drives the 157O.1 completion with injected deps (provider, bytes, store, recorder) and assembles the packet by the governingOfferPacket rule (executed addenda), not by calling it; listing-loop / offer-submit receipts are source-checked; a decision's idempotency is per decision, not per click; auto-pass relies on the scanner's extraction (a high-confidence misread that matches the record would pass).")
  process.exit(fail === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("WAVE157_O2_FAIL"); process.exit(1) })
