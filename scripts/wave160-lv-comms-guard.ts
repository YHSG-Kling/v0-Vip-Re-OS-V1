#!/usr/bin/env tsx
/**
 * scripts/wave160-lv-comms-guard.ts (npm run test:wave160-lv-comms) — WAVE 160 LANE LV-COMMS: phone, texting, social and email
 * identity at the brokerage, team and agent levels (levels review A: G3, G4, G10-G13; B: P1-1, P1-2, P1-5, P2.1, P2.5-P2.7).
 *
 * DRIVES the product's own modules over an in-memory database (scripts/in-memory-supabase.ts). Evidence: SIMULATED — no Twilio,
 * no network, no live database. Each finding has a failing case (what the base did), a positive control, adverse cases, and —
 * where one line carries the rule — a MUTATION control: the module is copied with that line disabled and the case must flip.
 */
import { registerHooks } from "node:module"
import { readFileSync, writeFileSync, unlinkSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname, basename } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.cwd()
const G = globalThis as any
G.__LV = { mem: null, session: null, ledger: [], budget: { allowed: true }, brand: null, mail: [], scope: null }
const S = "globalThis.__LV"

const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ const s = ${S}.session; return { auth: { getUser: async () => ({ data: { user: s ? { id: s.userId } : null }, error: null }) }, from: (t) => ${S}.mem.from(t) } }`,
  "@/lib/ai/models": "export async function generateTextRouted(){ throw new Error('no model in this guard') }",
  "@/lib/identity": `export async function getAgentContext(){ return ${S}.session ?? { isAuthenticated: false } }`,
  "@/lib/kernel/action-ledger": `export * from ${JSON.stringify(realUrl("lib/kernel/action-ledger.ts"))}; export async function ledgerSessionAction(spec, fn){ ${S}.ledger.push(spec); return await fn() }`,
  "@/lib/platform/acting-context": `export async function resolveActingContext(){ const s = ${S}.session; return s ? { ok: true, brokerageId: s.brokerageId, userType: s.userType, actorUserId: s.userId } : { ok: false, error: "Unauthorized" } }; export const resolveWriteContext = resolveActingContext; export function decideClaimedTenant(){ return { ok: false } }`,
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_svc, q){ return await q }; export async function recordBestEffortLoss(){}; export function asWriteResult(x){ return x }",
  "@/lib/billing/billing-access": `export async function mayUseAndAfford(){ return ${S}.budget }; export async function mayUseFeature(){ return { allowed: true } }; export const BILLING_NOTICE_SOURCES = new Set()`,
  "@/lib/branding/resolve-brand-context": `export async function resolveBrandContext(){ if (!${S}.brand) throw new Error("brand unreadable"); return ${S}.brand }`,
  "@/lib/marketing/humanize-final": `export async function resolveTenantBrandForFinal(){ return { brand: {} } }; export async function checkDistributionPublication(){ return { ok: true } }; export async function finalizeForDistribution(){ return null }; export async function stageDistributionFinal(){ return { ok: true } }; export async function readFinal(){ return null }; export async function recordDoorPublication(){ return { ok: true } }`,
  "@/lib/providers/dispatch": `export async function dispatchEmail(p){ ${S}.mail.push(p.to); return { success: true, messageId: "m" + ${S}.mail.length } }`,
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/auth/agent-work-oversight": `export async function resolveAgentWorkListScope(){ return ${S}.scope }`,
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
// The publish cron alone is driven with a recording publisher and no other cron machinery.
const CRON_SPEC: Record<string, string> = {
  "@/lib/social/publisher": `export async function publishToSocialPlatform(platform){ ${S}.posted.push(platform); return { success: true, externalPostId: "x-" + platform } }`,
  "@/app/actions/cron-kernel": "export async function createCronRunContextAction(){ return { success: true, data: { context_id: 'sim' } } } export async function recordCronStartAction(){ return { success: true } } export async function recordCronSuccessAction(){ return { success: true } } export async function recordCronFailureAction(){ return { success: true } }",
  "@/lib/cron-auth": "export const verifyCronAuth = () => null",
  "@/lib/kernel/brand-compliance": "export async function checkBrandCompliance(){ return { passed: true, violations: [] } }",
  "@/lib/video/youtube-publish": "export async function sweepYouTubeBackfill(){ return { queued: 0, tenants: 0, notes: [] } } export async function resolveYouTubePrivacy(){ return { ok: true, privacyStatus: 'private' } } export async function recordYouTubePublishOnAsset(){ return { ok: true } }",
  "@/lib/agents/asset-manager-actions": "export async function runApprovedTopicMediaJobs(){ return { commissioned: 0, alreadyStaged: 0, held: [], errors: [] } }",
}
// The render route alone is driven with a recording renderer; the slide composition alone with a recording <Img>.
const SLIDE = `${S}.slide`
const RENDER_SPEC: Record<string, string> = {
  "@/lib/cron-auth": "export const verifyCronAuth = () => null",
  "@/lib/billing/plan-tier": "export const resolvePlanTier = async () => 'brokerage'",
  "@/lib/remotion/bundle-cache": "export const getBundle = async () => 'bundle'",
  "@/lib/remotion/chromium-executable": "export const resolveChromiumExecutable = async () => undefined",
  "@/lib/remotion/registry": `export const claimQueuedRender = async () => ({ data: ${SLIDE}.row, error: null }); export const getComposition = async () => ({ is_active: true, duration_frames: 1 }); export const canAccessComposition = () => true; export const recordRenderCompleted = async (i) => { ${SLIDE}.done.push(i) }`,
  "@/lib/remotion/render-coordinator": "export const finalizeCoordinatedRender = async () => ({})",
  "@/lib/remotion/composition-cache": "export const NO_FINISH = {}",
  "@/lib/remotion/render-cache": "export const predictFinishInputs = async () => ({}); export const probeRenderCache = async () => ({ hit: null, cacheable: false }); export const serveFromCache = async () => ({ ok: false }); export const stampRenderKeys = async () => {}",
  "@/lib/remotion/content-contract": "export const missingContentProps = () => []; export const describeMissingContent = () => ''; export const contentContractError = () => ''; export const finishVoiceoverUrl = () => null",
  "@/lib/video/reel-voiceover": "export const stagedVoiceoverRefusal = async () => null; export const stagedLikenessRefusal = async () => null",
  "@/lib/storage/signed-doc-url": "export const resolveDocumentRefsInProps = async (_s, p) => ({ ok: true, props: p })",
  "@/lib/remotion/media-host": `export const RENDER_MEDIA_BUCKET = 'video-assets'; export const renderHostBucketFor = () => 'video-assets'; export const hostRenderedMedia = async (_s, p) => { ${SLIDE}.hosted.push(p); return 'https://x.test/' + p }`,
  "@/lib/marketing/capture-render-asset": "export const captureRenderAsMarketingAsset = async () => {}",
  "@remotion/renderer": `import fs from 'node:fs/promises'; export const selectComposition = async () => ({ duration_frames: 1 }); export const renderMedia = async () => ({}); export const renderStill = async (o) => { if (${SLIDE}.renderFails) throw new Error("Your logo file can't be read. Re-upload your logo so we can verify it."); ${SLIDE}.rendered++; await fs.writeFile(o.output, 'png') }`,
}
const SLIDE_SPEC: Record<string, string> = {
  remotion: `export const AbsoluteFill = ({ children }) => children; export const useVideoConfig = () => ({ width: 1080, height: 1350 }); export const Img = (p) => { ${S}.imgs.push(p); return null }; export const cancelRender = (e) => { ${S}.cancelled.push(e.message) }`,
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (RENDER_SPEC[spec] !== undefined && String(ctx?.parentURL ?? "").includes("/render-composition/")) return { url: dataUrl(RENDER_SPEC[spec]), shortCircuit: true }
    if (SLIDE_SPEC[spec] !== undefined && /remotion\/(CarouselSlide|components\/SafeImg)/.test(String(ctx?.parentURL ?? ""))) return { url: dataUrl(SLIDE_SPEC[spec]), shortCircuit: true }
    if (CRON_SPEC[spec] !== undefined && String(ctx?.parentURL ?? "").includes("/publish-social-posts/")) return { url: dataUrl(CRON_SPEC[spec]), shortCircuit: true }
    // dispatch.ts is driven for real in P2.6 (vendorBudgetPreflight) — everywhere else it is the recording stub.
    // The final-copy phase is stubbed for the campaign sender only (its own proofs hold it); every other importer gets the module.
    if (spec === "@/lib/marketing/humanize-final" && !/email-campaign-sender/.test(String(ctx?.parentURL ?? ""))) return next(realUrl("lib/marketing/humanize-final.ts"), ctx)
    // A stub that re-exports the real module (the ledger) is let through when it asks for that module itself.
    if (BY_SPEC[spec] !== undefined && !(spec === "@/lib/kernel/action-ledger" && String(ctx?.parentURL ?? "").startsWith("data:"))) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec.startsWith("@/")) { const p = aliasPath(spec.slice(2)); return next(p ? pathToFileURL(p).href : realUrl(spec.slice(2)), ctx) }
    return next(spec, ctx)
  },
})

let passed = 0, failed = 0
function check(name: string, cond: unknown, detail?: unknown) {
  if (cond) { passed++; console.log(`  ok   ${name}`) } else { failed++; console.log(`  FAIL ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n── ${s}`)
// RED PROOF (LV_AT_BASE=1, a checkout without this lane): an export the base does not have answers an empty, not-ok result instead of
// ending the run, so every case is judged. Never set for a normal run, where a missing export must still throw.
const atBase = (m: any) => process.env.LV_AT_BASE !== "1" ? m : new Proxy({ ...m }, { get: (t: any, k) => k === "then" || (k === "__err" && !(k in t)) ? undefined : k in t ? t[k] : async () => Object.assign([], { ok: false }) })
const load = async (p: string): Promise<any> => { try { return atBase(await import(realUrl(p))) } catch (e) { return atBase({ __err: String((e as Error)?.message ?? e).slice(0, 300) }) } }
const settle = async <T,>(f: () => Promise<T>): Promise<{ value?: T; threw?: string; name?: string; reason?: string }> => { try { return { value: await f() } } catch (e: any) { return { threw: String(e?.message ?? e).slice(0, 300), name: e?.name, reason: e?.reason } } }

/** MUTATION CONTROL: a copy of one module with `from` replaced — the copy sits beside the original so its imports resolve. */
let mutN = 0
async function mutated(path: string, from: string | RegExp, to: string): Promise<{ mod: any; applied: boolean }> {
  const src = readFileSync(join(ROOT, path), "utf8")
  const out = src.replace(from as any, to)
  const file = join(ROOT, dirname(path), `${basename(path, ".ts")}.__mut${++mutN}.ts`)
  writeFileSync(file, out)
  try { return { mod: await import(pathToFileURL(file).href), applied: out !== src } } finally { unlinkSync(file) }
}

const B = "b1000000-0000-4000-8000-000000000001", B2 = "b2000000-0000-4000-8000-000000000002"
const U = { agent: "u-agent", other: "u-other", lead: "u-lead", lead2: "u-lead2", broker: "u-broker", badmin: "u-badmin", co: "u-co", isa: "u-isa", ai: "u-ai", susp: "u-susp", foreign: "u-foreign" }
const TEAM = "team-1", TEAM2 = "team-2"
const AC = "AC" + "a".repeat(32)
const user = (id: string, user_type: string, extra: Row = {}): Row => ({ id, user_type, brokerage_id: B, status: "active", deleted_at: null, email: `${id}@example.test`, ...extra })
const USERS: Row[] = [user(U.agent, "agent"), user(U.other, "agent"), user(U.lead, "team_lead"), user(U.lead2, "team_lead"), user(U.broker, "broker"), user(U.badmin, "broker_admin"), user(U.co, "compliance_officer"), user(U.isa, "isa"), user(U.ai, "system"), user(U.susp, "agent", { status: "suspended" }), user(U.foreign, "broker", { brokerage_id: B2 })]
const session = (userId: string, extra: Row = {}) => { const u = USERS.find((x) => x.id === userId)!; G.__LV.session = { isAuthenticated: true, userId, brokerageId: u.brokerage_id, userType: u.user_type, isImpersonating: false, ...extra } }
const connRow = (over: Row = {}, cfg: Row = {}): Row => ({ id: "conn-a", brokerage_id: B, platform: "twilio_byo", account_id: AC, access_token: null, owner_type: "agent", owner_id: U.agent, agent_user_id: U.agent, is_active: true, config: { method: "connect", from_number: "+15125550101", registration: { status: "approved" }, ...cfg }, ...over })
const tenantSeed = (over: Record<string, Row[]> = {}): MemClient => (G.__LV.mem = memSupabase({
  users: USERS, teams: [{ id: TEAM, brokerage_id: B, team_lead_id: U.lead, name: "North Team" }, { id: TEAM2, brokerage_id: B, team_lead_id: U.lead2, name: "South Team" }],
  agents: [{ id: "ag-a", brokerage_id: B, user_id: U.agent }], team_members: [], tenant_phone_numbers: [], platform_credentials: [], brokerage_settings: [], brokerages: [{ id: B, plan_tier: "multi_location" }], provider_overrides: [], ...over,
}, { uuidIds: true }))

async function main() {
  process.env.TWILIO_AUTH_TOKEN = "platform-token-fixture"
  process.env.SECRETS_ENCRYPTION_KEY = "0".repeat(64)

  // ═══ P1-1 ═══
  section("P1-1 · a stored Telnyx / Bandwidth / legacy Twilio account does not skip the registration gate")
  const R = await load("lib/providers/messaging/resolve-sms-provider.ts")
  const telnyx = (cfg: Row = {}): Row => ({ id: "tx", brokerage_id: B, platform: "telnyx", owner_type: "agent", owner_id: U.agent, agent_user_id: U.agent, scope: "agent", api_key: "KEY", config: { auth_token: "t", from_number: "+15550002222", ...cfg }, is_active: true })
  const resolveFor = (mod: any) => settle<any>(() => mod.resolveSMSProviderForActor({ brokerageId: B, userId: U.agent }))
  tenantSeed({ platform_credentials: [telnyx()] })
  const un = await resolveFor(R)
  check("FAILING CASE an agent's unregistered Telnyx account is never the sender (refused by the tenant ladder instead)", un.value?.providerName !== "telnyx" && un.name === "TenantSmsSenderRefused", un)
  tenantSeed({ platform_credentials: [telnyx()], provider_overrides: [{ provider_type: "sms", scope_type: "user", scope_id: U.agent, enabled: true, provider_key: "telnyx" }] })
  const sel = await resolveFor(R)
  check("ADVERSE a SELECTED unregistered Telnyx account refuses by name (not_registered), never re-sent elsewhere", sel.reason === "not_registered", sel)
  // stricter assertion (round 2, review must-pass 1): a stored "approved" flag is typed text, not a carrier check — it no
  // longer sends. The control is the brokerage's own line, which still does (P2.6 below).
  tenantSeed({ platform_credentials: [telnyx({ registration: { status: "approved" } })] })
  check("ADVERSE a TYPED registration flag sends nothing on a Telnyx account", (await resolveFor(R)).value?.providerName !== "telnyx")
  tenantSeed({ platform_credentials: [telnyx({ registration: { status: "approved" } })].map((r) => ({ ...r, platform: "twilio" })) })
  const legacy = await resolveFor(R)
  check("FAILING CASE a legacy 'twilio' row carrying the flag never skips the telephone ladder", !legacy.value && legacy.name === "TenantSmsSenderRefused", legacy)
  const m1 = await mutated("lib/providers/messaging/resolve-sms-provider.ts", "if (conn && tenantScoped) {", "if (false) {")
  tenantSeed({ platform_credentials: [telnyx()] })
  check("MUTATION with the gate removed the unregistered account sends again (the case is live)", m1.applied && (await resolveFor(m1.mod)).value?.providerName === "telnyx")
  const CS = await load("lib/connections/credential-secret.ts")
  const cleaned = CS.stripCarrierVerifiedConfig({ auth_token: "t", from_number: "+1", registration: { status: "approved" }, approval: {}, inbound_route: {}, number_history: ["+1"], method: "connect" })
  check("a generic writer's config loses registration, approval, reply proof, history and method; keeps what a person types", Object.keys(cleaned).sort().join() === "auth_token,from_number", cleaned)
  check("both generic writers strip it", /stripCarrierVerifiedConfig\(params\.config\)/.test(stripComments(readFileSync(join(ROOT, "app/actions/settings/integrations.ts"), "utf8"))) && /stripCarrierVerifiedConfig\(credentials/.test(stripComments(readFileSync(join(ROOT, "app/actions/onboarding/tech-stack.ts"), "utf8"))))

  section("P1-1 / P2.5 / P2.7 · who may save a carrier account, and at which level")
  const PC = await load("app/actions/phone-connect.ts")
  const connect = (who: string, extra: Row = {}, params: Row = {}) => { tenantSeed(); session(who, extra); return settle<any>(() => PC.connectPhoneAction({ platform: "telnyx", accountSid: "KEY", authToken: "tok", fromNumber: "+15550002222", ...params })) }
  const rowOf = () => G.__LV.mem.tables.platform_credentials[0]
  const asAdmin = await connect(U.badmin)
  check("FAILING CASE broker_admin writes the BROKERAGE scope (the hand list wrote it at agent scope)", asAdmin.value?.scope === "brokerage" && rowOf()?.owner_type === "brokerage", { asAdmin, row: rowOf()?.owner_type })
  const asCo = await connect(U.co)
  check("ADVERSE the compliance officer works no phone line — refused, nothing written", asCo.value?.ok === false && !rowOf(), asCo)
  const asAi = await connect(U.ai)
  check("ADVERSE an AI seat (system) is refused, nothing written", asAi.value?.ok === false && !rowOf(), asAi)
  check("ADVERSE a suspended seat is refused", (await connect(U.susp)).value?.ok === false && !rowOf())
  check("ADVERSE an impersonated session is refused", (await connect(U.agent, { isImpersonating: true })).value?.ok === false && !rowOf())
  const asIsa = await connect(U.isa)
  check("POSITIVE CONTROL an ISA saves its OWN agent-scope account", asIsa.value?.scope === "agent" && rowOf()?.owner_id === U.isa, asIsa)
  const asLead = await connect(U.lead, {}, { teamId: TEAM })
  check("FAILING CASE (P2.7) a team lead writes TEAM scope", asLead.value?.scope === "team" && rowOf()?.owner_type === "team" && rowOf()?.owner_id === TEAM && rowOf()?.agent_user_id === null, { asLead, row: rowOf() })
  check("ADVERSE another team's lead cannot write this team", (await connect(U.lead2, {}, { teamId: TEAM })).value?.ok === false && !rowOf())
  const FS = await load("lib/connections/field-spec.ts")
  check("P2.5 field-spec: broker_admin owns at brokerage scope; compliance_officer and team_lead do not", FS.connectionScopeForUserType("broker_admin").scope === "brokerage" && FS.connectionScopeForUserType("compliance_officer").scope !== "brokerage" && FS.connectionScopeForUserType("team_lead").scope === "team")

  // ═══ P1-2 ═══
  section("P1-2 · a seat-owned number gets an inbound route, and texts wait until it is proven")
  const TT = await load("lib/voice/twilio-tenancy.ts")
  const sendFrom = (mod: any = TT) => mod.resolveTelephoneSender(G.__LV.mem, { brokerageId: B, sender: { kind: "agent", userId: U.agent }, purpose: "sms" })
  tenantSeed({ platform_credentials: [connRow()] })
  const unproven = await sendFrom()
  check("FAILING CASE an approved own account with no proven route sends no text", unproven.ok === false && unproven.reason === "inbound_not_proven", unproven)
  const m2 = await mutated("lib/voice/twilio-tenancy.ts", `if (purpose === "sms" && used?.method`, `if (false && used?.method`)
  const m2r = await sendFrom(m2.mod)
  check("MUTATION with the hold removed the unproven account texts (the case is live)", m2.applied && m2r.ok === true && m2r.rung === "own_connection", m2r)
  const wrongTenant = await TT.markConnectionInboundProven(G.__LV.mem, { connectionId: "conn-a", brokerageId: B2, toNumber: "+15125550101" })
  const wrongNumber = await TT.markConnectionInboundProven(G.__LV.mem, { connectionId: "conn-a", brokerageId: B, toNumber: "+15125559999" })
  check("ADVERSE another tenant or another number proves nothing", !wrongTenant.proven && !wrongNumber.proven && (await sendFrom()).ok === false)
  const first = await TT.markConnectionInboundProven(G.__LV.mem, { connectionId: "conn-a", brokerageId: B, toNumber: "+15125550101" })
  const writes = G.__LV.mem.writes.length
  const again = await TT.markConnectionInboundProven(G.__LV.mem, { connectionId: "conn-a", brokerageId: B, toNumber: "+15125550101" })
  check("ADVERSE a duplicate delivery writes nothing more", first.proven && again.proven && G.__LV.mem.writes.length === writes)
  const proven = await sendFrom()
  check("POSITIVE CONTROL after one verified delivery the own account texts", proven.ok === true && proven.rung === "own_connection", proven)
  tenantSeed({ platform_credentials: [connRow({ id: "conn-t", owner_type: "team", owner_id: TEAM, agent_user_id: null })] , team_members: [{ brokerage_id: B, team_id: TEAM, agent_id: "ag-a", is_active: true }] })
  const team = await sendFrom()
  check("FAILING CASE a team account's unproven number holds its members' texts too", team.ok === false && team.reason === "inbound_not_proven", team)

  const SI = await load("lib/voice/sms-inbound.ts")
  tenantSeed({ platform_credentials: [connRow()] })
  const ctx = await SI.resolveTenantByOwnNumber(G.__LV.mem, "+15125550101")
  check("FAILING CASE a STOP to the agent's own number resolves its tenant and agent (platform token)", ctx?.brokerageId === B && ctx?.agentUserId === U.agent && ctx?.connectionId === "conn-a" && ctx?.authToken === "platform-token-fixture", ctx)
  tenantSeed({ platform_credentials: [connRow(), connRow({ id: "conn-x", brokerage_id: B2, owner_id: U.foreign })] })
  check("ADVERSE two tenants claiming one number resolve to none", (await SI.resolveTenantByOwnNumber(G.__LV.mem, "+15125550101")) === null)
  tenantSeed({ platform_credentials: [connRow({}, { from_number: null })] })
  const binds: any[] = []
  const chose = await TT.chooseConnectionNumber(G.__LV.mem, { brokerageId: B, owner: { type: "agent", id: U.agent }, e164: "+15125550101" },
    { reader: { findNumber: async () => ({ ok: true, status: 200, data: { sid: "PN1" }, error: null }) }, appUrl: "https://app.example.test", binder: async (c: any, sid: string, url: string) => { binds.push({ sid, url, acct: c.accountSid }); return { ok: true, error: null } } })
  check("FAILING CASE choosing the number points its texts at our ingress, on the connected account", chose.ok && chose.inboundBound && binds[0]?.sid === "PN1" && binds[0]?.url === "https://app.example.test/api/providers/inbound" && binds[0]?.acct === AC, { chose, binds })
  const route = stripComments(readFileSync(join(ROOT, "app/api/providers/inbound/route.ts"), "utf8"))
  check("the inbound door records the proof only for a number resolved inside the signed message's tenant", /numberCtx\?\.connectionId[^\n]*inbound\.brokerageId === numberCtx\.brokerageId[\s\S]{0,200}markConnectionInboundProven/.test(route))

  // ═══ P1-5 ═══
  section("P1-5 · the brokerage sees, revokes and (when asked) approves seat-owned phone accounts")
  const VT = await load("app/actions/voice-tenancy.ts")
  const supervised = () => tenantSeed({ platform_credentials: [connRow(), connRow({ id: "conn-b2", brokerage_id: B2, owner_id: U.foreign }), connRow({ id: "brk", owner_type: "brokerage", owner_id: B, agent_user_id: null }), { ...telnyx(), id: "tx-a" }] })
  const listAs = async (who: string) => { supervised(); session(who); return VT.getSeatPhoneConnectionsAction() }
  const seenByBroker = await listAs(U.broker), seenByCo = await listAs(U.co)
  check("FAILING CASE broker and compliance officer SEE every seat-owned account of their tenant only", [seenByBroker, seenByCo].every((r: any) => r.ok && r.connections.map((c: any) => c.id).sort().join() === "conn-a,tx-a"), { seenByBroker, seenByCo })
  check("ADVERSE only the last four of an AccountSid leaves the server", !JSON.stringify(seenByBroker).includes(AC))
  for (const [label, who] of [["an agent", U.agent], ["a team lead", U.lead], ["an AI seat", U.ai]] as const) check(`ADVERSE ${label} cannot list other seats' accounts`, (await listAs(who)).ok === false)
  const revokeAs = async (who: string, id: string, extra: Row = {}) => { supervised(); session(who, extra); G.__LV.ledger = []; return VT.revokeSeatPhoneConnectionAction({ credentialId: id }) }
  const rv = await revokeAs(U.broker, "conn-a")
  const after = G.__LV.mem.tables.platform_credentials.find((r: Row) => r.id === "conn-a")
  check("FAILING CASE an admin revokes an agent's account: inactive, stamped, ledgered", rv.ok && after.is_active === false && after.config.revoked_by === U.broker && G.__LV.ledger[0]?.action === "platform.telephone_connection.supervise" && G.__LV.ledger[0]?.detail?.decision === "revoke", { rv, after, l: G.__LV.ledger })
  session(U.broker)
  check("ADVERSE a second revoke (duplicate) is refused", (await VT.revokeSeatPhoneConnectionAction({ credentialId: "conn-a" })).ok === false)
  check("POSITIVE CONTROL the compliance officer revokes too (integrator decision 2)", (await revokeAs(U.co, "tx-a")).ok === true)
  for (const [label, who, id, extra] of [["another tenant's credential", U.broker, "conn-b2", {}], ["the brokerage's own account (not seat-owned)", U.broker, "brk", {}], ["an agent", U.other, "conn-a", {}], ["an impersonated session", U.broker, "conn-a", { isImpersonating: true }]] as const) {
    const r = await revokeAs(who, id, extra)
    check(`ADVERSE revoke refused: ${label}`, r.ok === false && G.__LV.mem.tables.platform_credentials.every((x: Row) => x.is_active), r)
  }
  supervised(); session(U.broker)
  check("policy is off by default", (await TT.readSeatConnectionApprovalPolicy(G.__LV.mem, B)) === false)
  const pol = await VT.setSeatConnectionApprovalPolicyAction({ required: true })
  check("a brokerage admin turns the approval policy on", pol.ok && (await TT.readSeatConnectionApprovalPolicy(G.__LV.mem, B)) === true, pol)
  session(U.co)
  check("ADVERSE the compliance officer does not set the tenant policy", (await VT.setSeatConnectionApprovalPolicyAction({ required: false })).ok === false)

  // ═══ P2.1 ═══ (sections P2.1 to G11 were re-written after the machine change; the rest is the recovered guard)
  section("P2.1 · the copy says what the account carries")
  const intro = String(TT.phoneConnectionIntro?.({ statusOk: true, scope: "agent", connectReady: true, numbers: 1 }) ?? "")
  check("FAILING CASE a seat's own account is described as its own calls and texts, with texts waiting on registration and a reply", /only your own calls and texts/.test(intro) && /registered for business texting and a reply has reached us/.test(intro), intro)
  check("POSITIVE CONTROL with Connect not ready no connected account is promised", !/connect a Twilio account of your own/.test(String(TT.phoneConnectionIntro?.({ statusOk: true, scope: "agent", connectReady: false }))))

  // ═══ P2.6 ═══
  section("P2.6 · a text a seat's own account pays for does not spend the brokerage's vendor budget")
  const DP = await load("lib/providers/dispatch.ts")
  tenantSeed()
  G.__LV.budget = { allowed: false, reason: "vendor_budget_exhausted", budgetDegraded: false, softWarning: false, remainingBudget: 0 }
  const pre = (paidBySenderAccount: boolean) => settle<any>(() => DP.vendorBudgetPreflight({ brokerageId: B, channel: "sms", vendorKey: "twilio_sms", addCost: 0.01, paidBySenderAccount }))
  check("POSITIVE CONTROL the brokerage's own line is stopped by an exhausted budget", (await pre(false)).value?.refusal?.providerKey === "budget_gate")
  check("FAILING CASE the seat's own account still sends", (await pre(true)).value?.refusal === null)
  G.__LV.budget = { allowed: false, reason: "subscription_lapsed" }
  check("ADVERSE a lapsed subscription stops the seat's own account too", (await pre(true)).value?.refusal?.providerKey === "billing_gate")
  G.__LV.budget = { allowed: true }

  // ═══ G3 ═══
  section("G3 · each disclosure part is checked on its own")
  const AD = await load("lib/social/assemble-disclosures.ts")
  const BLOCK = "Harbor · Lic# 9001 (TX) · Equal Housing Opportunity"
  const own = AD.appendDisclosures("Just listed. Equal Housing Opportunity", BLOCK)
  check("FAILING CASE a caption that already says Equal Housing still gets the name and licence", /Harbor/.test(own) && /Lic# 9001/.test(own) && own.match(/Equal Housing/g)?.length === 1, own)
  check("POSITIVE CONTROL a caption carrying all three is left alone", AD.appendDisclosures(`Just listed. ${BLOCK}`, BLOCK) === `Just listed. ${BLOCK}`)

  // ═══ G4 ═══
  section("G4 · a post leaves only on its author's account, the brokerage channel, or an opted-in brokerage page")
  const CP = await load("lib/social/coordinated-posting.ts")
  const acct = { id: "acct-x", user_id: U.broker, platform: "facebook", account_id: "page-9", scope: "agent" }
  const may = (over: Row = {}, seed: Record<string, Row[]> = {}, posterUserId: string | null = U.agent) => { tenantSeed(seed); return CP.postingAccountVerdict(G.__LV.mem, { brokerageId: B, account: { ...acct, ...over }, posterUserId, postId: "post-1" }) }
  check("FAILING CASE another person's account carries nothing", (await may()).ok === false)
  check("POSITIVE CONTROL the author's own account", (await may({ user_id: U.agent })).ok === true)
  // FIXTURE MOVED (integrator ruling OI-W160-1, r6): the brokerage channel needs a brokerage-level approver; the control gives it one.
  tenantSeed()
  check("POSITIVE CONTROL the brokerage channel, approved by a broker", (await CP.postingAccountVerdict(G.__LV.mem, { brokerageId: B, account: { ...acct, scope: "brokerage" }, posterUserId: U.agent, approverUserId: U.broker, postId: "post-1" })).ok === true)
  const page = (authority: string) => ({ brokerage_settings: [{ brokerage_id: B, settings: { coordinated_posting: { enabled: true, destinations: { "acct-x": { account_ref: "facebook:page-9", authority, owner_user_id: U.broker, granted_by: U.broker, accept_reach: [], auto_approve: false } } } } }] })
  check("POSITIVE CONTROL a brokerage page opted in", (await may({}, page("brokerage_controlled"))).ok === true)
  check("ADVERSE a person's own opt-in to coordinated posting does not open their account to this door", (await may({}, page("owner_opt_in"))).ok === false)
  check("POSITIVE CONTROL the approved-video publish named on the video", (await may({ platform: "youtube" }, { ai_video_projects: [{ id: "v1", brokerage_id: B, video_metadata: { youtube: { queued_social_post_id: "post-1" } } }] }, null)).ok === true)
  tenantSeed()
  G.__LV.mem = memSupabase({ brokerage_settings: [] }, { refuse: { brokerage_settings: "down" } })
  const unread = await CP.postingAccountVerdict(G.__LV.mem, { brokerageId: B, account: { ...acct, user_id: U.agent }, posterUserId: U.agent })
  check("ADVERSE unreadable approvals post nothing, held rather than failed", unread.ok === false && /^Held: /.test(unread.why), unread)
  const cron = stripComments(readFileSync(join(ROOT, "app/api/cron/publish-social-posts/route.ts"), "utf8"))
  check("the publish cron asks the account verdict before it posts", /postingAccountVerdict\(supabase[\s\S]{0,300}if \(!may\.ok\) throw/.test(cron))

  // ═══ G13 ═══
  section("G13 · the social compliance check fails closed")
  const sm = stripComments(readFileSync(join(ROOT, "app/actions/social-media-automation.ts"), "utf8"))
  const failsClosed = (s: string) => /catch \(complianceError\) \{\s*console\.warn\([^\n]*\)\s*return \{ success: false/.test(s)
  check("FAILING CASE a compliance check that errored schedules nothing", failsClosed(sm))
  check("CONTROL the fail-open shape is caught", !failsClosed(`catch (complianceError) {\n console.warn("x", complianceError)\n }`))

  // ═══ G10 ═══
  section("G10 · an agent's email campaign stays within the agent's reach")
  const EC = await load("lib/marketing/email-campaign-sender.ts")
  const send = async (scope: unknown) => {
    tenantSeed({
      email_campaigns: [{ id: "ec-1", brokerage_id: B, agent_id: "ag-a", subject_line: "Hello", content: "<p>Hello</p>", status: "draft", audience_segment_id: "seg-1", created_by: U.agent, approval_status: "approved" }],
      contact_segments: [{ id: "s1", brokerage_id: B, segment_id: "seg-1", contact_id: "c-mine", removed_at: null }, { id: "s2", brokerage_id: B, segment_id: "seg-1", contact_id: "c-theirs", removed_at: null }],
      contacts: [{ id: "c-mine", brokerage_id: B, agent_id: "ag-a", email: "mine@example.test" }, { id: "c-theirs", brokerage_id: B, agent_id: "ag-b", email: "theirs@example.test" }],
    })
    G.__LV.scope = scope; G.__LV.mail = []
    const r = await settle<any>(() => EC.sendCampaignNow(G.__LV.mem, "ec-1", { sentBy: U.agent }))
    return { r, mail: [...G.__LV.mail].sort().join() }
  }
  const mineOnly = await send({ ok: true, scope: { kind: "own", agentIds: ["ag-a"] } })
  check("FAILING CASE an agent's campaign reaches only the agent's own contacts", mineOnly.mail === "mine@example.test", mineOnly)
  const wide = await send({ ok: true, scope: { kind: "tenant", agentIds: [] } })
  check("POSITIVE CONTROL a tenant-wide seat keeps the whole segment", wide.mail === "mine@example.test,theirs@example.test", wide)
  const noReach = await send({ ok: false, error: "Your seat could not be read." })
  check("ADVERSE a reach that cannot be read sends nothing", noReach.mail === "" && noReach.r.value?.ok === false, noReach)

  // ═══ G11 ═══
  section("G11 · a team name is not a brokerage name")
  const TN = await load("lib/kernel/tenant-provisioning-spec.ts")
  check("any other owner name says it is a team", TN.ownerTeamName?.("Jordan Vale") === "Jordan Vale Team")
  check("both automatic owner-team inserts use it", ["lib/kernel/tenant-creation.ts", "lib/kernel/users.ts"].every((p) => /insert\(\{[^}]*name: ownerTeamName\(/.test(stripComments(readFileSync(join(ROOT, p), "utf8")))))

  section("2b · a STOP to a number the seat no longer uses is honoured")
  tenantSeed({ platform_credentials: [connRow({}, { from_number: "+15125550999", number_history: ["+15125550101"] })] })
  const oldCtx = await SI.resolveTenantByOwnNumber(G.__LV.mem, "+15125550101")
  check("FAILING CASE an old sending number still resolves its tenant", oldCtx?.brokerageId === B, oldCtx)
  const X = "+15125550000"
  const line = (brokerage_id: string, is_active: boolean): Row => ({ brokerage_id, phone_digits: "15125550000", is_active })
  tenantSeed({ tenant_phone_numbers: [line(B, false)] })
  check("FAILING CASE a released brokerage line resolves its tenant (even with no account credentials left)", (await SI.resolveTenantByOwnNumber(G.__LV.mem, X))?.brokerageId === B)
  tenantSeed({ tenant_phone_numbers: [line(B, false), line(B2, false)] })
  check("ADVERSE a line two tenants released resolves to no single tenant, but names both", (await SI.resolveTenantByOwnNumber(G.__LV.mem, X)) === null && ((await SI.tenantsForNumber?.(G.__LV.mem, X)) ?? []).sort().join() === [B, B2].join())
  tenantSeed({ tenant_phone_numbers: [line(B, true)] })
  check("FAILING CASE an active line whose tenant has no credentials still has a known tenant", (await SI.resolveTenantByOwnNumber(G.__LV.mem, X))?.brokerageId === B)
  G.__LV.mem = memSupabase({ tenant_phone_numbers: [] }, { refuse: { tenant_phone_numbers: "down" } })
  check("ADVERSE a refused number read throws (the door answers 503, not 404)", !!(await settle(() => SI.resolveTenantByOwnNumber(G.__LV.mem, "+15125550101"))).threw)
  const { NextRequest } = await import("next/server")
  const { createHmac } = await import("node:crypto")
  const URL_ = "https://app.example.test/api/providers/inbound"
  const deliver = async (body: string, to = "+15125550000", signature?: string | null) => {
    const form: Record<string, string> = { From: "+15125558888", To: to, Body: body, MessageSid: "SM1", AccountSid: AC }
    const signed = URL_ + Object.keys(form).sort().map((k) => k + form[k]).join("")
    const sig = createHmac("sha1", "platform-token-fixture").update(signed).digest("base64")
    const RT = await load("app/api/providers/inbound/route.ts")
    if (RT.__err) throw new Error("route load: " + RT.__err)
    return RT.POST(new NextRequest(URL_, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "i-twilio-idempotency-token": "t1", ...(signature === null ? {} : { "x-twilio-signature": signature ?? sig }) }, body: new URLSearchParams(form).toString() }))
  }
  section("2c · a STOP never fans out platform-wide")
  // FIXTURE MOVED (rounds 3-4): round 2 asserted an unresolved STOP on the cross-tenant list; that is now the refused behaviour.
  // Control kept: a STOP to the platform's OWN number still lands on that list.
  const B3 = "b3000000-0000-4000-8000-000000000003"
  const stopSeed = (lines: Row[]) => tenantSeed({ tenant_phone_numbers: lines, platform_suppression_list: [], contact_suppression_list: [] })
  const rows = (t: string) => (G.__LV.mem.tables[t] ?? []) as Row[]
  stopSeed([line(B, false), line(B2, false)])
  const stopRes = await settle<any>(() => deliver("STOP"))
  const scoped = rows("contact_suppression_list")
  // Integrator ruling OI-W160-10 (owner may override): a texted STOP is texts AND calls. (This guard is new in wave 160: no shipped check moved.)
  const keyed = (list: Row[]) => list.map((r) => `${r.brokerage_id}:${r.channel}`).sort().join()
  check("FAILING CASE a STOP to a number in two tenants' history is a texts-and-calls opt-out in EACH, none platform-wide", stopRes.value?.status === 200 && keyed(scoped) === [`${B}:phone`, `${B}:sms`, `${B2}:phone`, `${B2}:sms`].join() && rows("platform_suppression_list").length === 0, { status: stopRes.value?.status, threw: stopRes.threw, scoped, platform: rows("platform_suppression_list") })
  const CSP = await load("lib/kernel/compliance/check-suppression.ts")
  const sendable = async (brokerageId: string, channel: string) => (await CSP.checkSuppression({ brokerageId, phone: "+15125558888", email: "person@example.test", channel }, { client: G.__LV.mem }))
  const [t1, t2, other] = [await sendable(B, "sms"), await sendable(B2, "sms"), await sendable(B3, "email")]
  check("FAILING CASE (reviewer) texts from B1 and B2 are refused; B3's email goes out", t1.suppressed === true && t2.suppressed === true && other.suppressed === false, { t1, t2, other })
  await deliver("STOP")
  check("FAILING CASE a duplicate STOP adds no second row", rows("contact_suppression_list").length === 4, rows("contact_suppression_list").length)
  stopSeed([line(B, true)])
  const lost = await deliver("STOP")
  check("FAILING CASE a STOP from a sender nobody can save is still recorded for the tenant it was texted to", lost.status === 200 && rows("contact_suppression_list").some((r) => r.brokerage_id === B && r.channel === "sms" && r.phone === "+15125558888"), { s: lost.status, rows: rows("contact_suppression_list") })
  stopSeed([line(B, true)])
  await deliver("stop calling me")
  check("FAILING CASE an unsaveable sender who says 'stop calling me' is recorded for calls, not texts alone", keyed(rows("contact_suppression_list")) === [`${B}:phone`, `${B}:sms`].join(), rows("contact_suppression_list"))
  stopSeed([])
  process.env.TWILIO_PHONE_NUMBER = X
  check("POSITIVE CONTROL a STOP to the PLATFORM's own number goes on the platform list", (await deliver("STOP")).status === 200 && rows("platform_suppression_list")[0]?.phone_digits === "5125558888")
  delete process.env.TWILIO_PHONE_NUMBER
  stopSeed([])
  check("ADVERSE a STOP to a number nobody holds is a 404 and suppresses nobody", (await deliver("STOP")).status === 404 && rows("platform_suppression_list").length === 0 && rows("contact_suppression_list").length === 0)

  tenantSeed({ tenant_phone_numbers: [...Array.from({ length: 600 }, (_, i) => ({ id: `n${String(i).padStart(4, "0")}`, ...line(B, false) })), { id: "z", ...line(B2, false) }] })
  check("FAILING CASE a long number history is paged, never cut off", ((await SI.tenantsForNumber?.(G.__LV.mem, X)) ?? []).sort().join() === [B, B2].join())

  section("the OLD STOP webhook reaches only the number's tenants, and only texts")
  const OLD_URL = "https://app.example.test/api/sms/inbound-optout"
  const oldStop = async (body: string) => {
    const form: Record<string, string> = { From: "+15125558888", To: X, Body: body, MessageSid: "SM9", AccountSid: AC }
    const sig = createHmac("sha1", "platform-token-fixture").update(OLD_URL + Object.keys(form).sort().map((k) => k + form[k]).join("")).digest("base64")
    const RT = await load("app/api/sms/inbound-optout/route.ts")
    return RT.POST(new NextRequest(OLD_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": sig }, body: new URLSearchParams(form).toString() }))
  }
  const C = ["c1000000-0000-4000-8000-000000000001", "c2000000-0000-4000-8000-000000000002", "c3000000-0000-4000-8000-000000000003"]
  const person = (id: string, brokerage_id: string): Row => ({ id, brokerage_id, phone: "+15125558888", phone_digits: "5125558888", email: "person@example.test" })
  const legacySeed = () => tenantSeed({ tenant_phone_numbers: [line(B, false)], contacts: [person(C[0], B), person(C[2], B3)], leads: [], contact_suppression_list: [], platform_suppression_list: [], phone_number_events: [], contact_consent_events: [] })
  const flags = (id: string) => rows("contacts").find((r) => r.id === id)!
  legacySeed()
  const old = await oldStop("STOP")
  // Integrator ruling OI-W160-10: texts AND calls. Control: email, mail and B3 untouched.
  check("FAILING CASE only the number's tenant is opted out, texts and calls (B3, email and mail untouched)", old.status === 200 && flags(C[0]).sms_opt_out === true && flags(C[0]).phone_opt_out === true && !flags(C[0]).dnc_status && !flags(C[0]).email_opt_out && !flags(C[0]).direct_mail_opt_out && !flags(C[2]).sms_opt_out && !flags(C[2]).email_opt_out && !rows("contact_suppression_list").some((r) => r.brokerage_id === B3), { s: old.status, c: rows("contacts"), l: rows("contact_suppression_list") })
  legacySeed()
  await oldStop("stop calling me")
  check("POSITIVE CONTROL asking to stop calls also stops the phone channel", flags(C[0]).phone_opt_out === true && !flags(C[0]).email_opt_out, flags(C[0]))

  section("r5 · ONE STOP RULE: texts and calls; email and mail only when named; once per message")
  const OW = await load("lib/ai-isa/opt-out-writer.ts")
  const stopBy = async (words: string, source = "inbound_sms", messageRef?: string, mod: any = OW) => {
    const d = (await load("lib/ai-isa/opt-out-utils.ts")).detectOptOutIntent(words)
    await mod.processOptOutFromVerifiedInbound({ entityType: "contact", entityId: C[0], brokerageId: B, channel: d.channel, source, rawMessage: words, messageRef }, G.__LV.mem)
  }
  const cols = () => ["sms_opt_out", "phone_opt_out", "email_opt_out", "direct_mail_opt_out", "dnc_status"].filter((k) => flags(C[0])[k] === true).map((k) => k.replace("_opt_out", "").replace("_status", "")).join()
  const after_ = async (words: string, source?: string) => { legacySeed(); await stopBy(words, source); return cols() }
  const table: Array<[string, string, string?]> = [["STOP", "sms,phone"], ["please stop calling me", "sms,phone"], ["stop texting me", "sms,phone"], ["Explicit opt-out request on a call", "sms,phone", "inbound_call"], ["stop calling and emailing me", "sms,phone,email"], ["stop calling me, email me instead", "sms,phone"], ["do not contact me", "sms,phone,email,direct_mail,dnc"], ["stop emailing me", "email"]]
  for (const [words, want, source] of table) { const got = await after_(words, source); check(`${words === "STOP" ? "FAILING CASE" : "CASE"} "${words}" (${source ?? "texted"}) blocks ${want}`, got === want, got) }
  legacySeed()
  await stopBy("STOP", "inbound_sms", "SM-dup")
  const once = [rows("contact_suppression_list").length, rows("contact_consent_events").length, rows("compliance_events").length]
  await stopBy("STOP", "inbound_sms", "SM-dup")
  const twice = [rows("contact_suppression_list").length, rows("contact_consent_events").length, rows("compliance_events").length]
  check("FAILING CASE a redelivered message id writes no second row or event", once[0] === 2 && twice.join() === once.join(), { once, twice })
  await stopBy("STOP", "inbound_sms", "SM-next")
  // stricter assertion (wave 160 integration, "LP1's files win" on the STOP writer): the person is already stopped, so a second
  // message adds NO second list row, and is still recorded as its own event.
  check("POSITIVE CONTROL a second message is recorded, with no duplicate list row", rows("contact_suppression_list").length === once[0] && rows("compliance_events").length > once[2], { list: rows("contact_suppression_list").length, events: rows("compliance_events").length, once })

  section("r5 · the old webhook: the current holder only; the platform number is recorded")
  legacySeed(); G.__LV.mem.tables.tenant_phone_numbers = [line(B, true), line(B3, false)]
  await oldStop("STOP")
  check("FAILING CASE when one tenant holds the number now, its earlier holder is not opted out", flags(C[0]).sms_opt_out === true && !flags(C[2]).sms_opt_out && !rows("contact_suppression_list").some((r) => r.brokerage_id === B3), rows("contact_suppression_list"))
  legacySeed(); G.__LV.mem.tables.tenant_phone_numbers = []
  process.env.TWILIO_PHONE_NUMBER = X
  const plat = await oldStop("STOP")
  check("FAILING CASE a STOP to the platform's own number is recorded before success is said", plat.status === 200 && /unsubscribed/i.test(await plat.text()) && rows("platform_suppression_list")[0]?.phone_digits === "5125558888", rows("platform_suppression_list"))
  delete process.env.TWILIO_PHONE_NUMBER
  legacySeed(); G.__LV.mem.tables.tenant_phone_numbers = []
  const nobody = await oldStop("STOP")
  check("ADVERSE a number nobody holds claims no success", !/unsubscribed/i.test(await nobody.text()))

  section("P2-4 / P2-5 · the signature lookup: refused registry is 503, unsigned looks up nothing, once per request")
  G.__LV.mem = memSupabase({ tenant_phone_numbers: [] }, { refuse: { tenant_phone_numbers: "down" } })
  const refusedRes = await settle<any>(() => deliver("hello", X, "AAAA"))
  check("FAILING CASE a refused registry read answers 503, never 401, for a subaccount-signed number", refusedRes.value?.status === 503, { s: refusedRes.value?.status, threw: refusedRes.threw })
  const counted = () => { let n = 0; const mem = G.__LV.mem, from = mem.from.bind(mem); mem.from = (t: string) => { if (t === "tenant_phone_numbers") n++; return from(t) }; return () => n }
  tenantSeed({ tenant_phone_numbers: [line(B, true)] })
  let n = counted(); await deliver("hello", X, null)
  check("ADVERSE an unsigned post reads no registry before it is refused", n() === 0, n())
  tenantSeed({ tenant_phone_numbers: [line(B, true)] })
  n = counted(); await deliver("hello", X)
  check("POSITIVE CONTROL a signed post looks the number up exactly once", n() === 1, n())
  tenantSeed({ platform_credentials: [connRow({ id: "old", owner_id: U.agent }, { from_number: "+15125550999", number_history: ["+15125550101"] })] })
  // WORDING MOVED (round 4): the query is still filtered by containment; it now pages over the MATCHES so none is cut off.
  check("the number history is asked by containment, not by reading every tenant", ((await SI.tenantsForNumber?.(G.__LV.mem, "+15125550101")) ?? []).join() === B && /contains\("config", \{ number_history: \[e164\] \}\)/.test(stripComments(readFileSync(join(ROOT, "lib/voice/sms-inbound.ts"), "utf8"))))

  section("2a / 3a · a brokerage Connect number waits for proof; a revoke is not undone by reconnecting")
  const brkConn = (cfg: Row = {}) => connRow({ id: "conn-brk", owner_type: "brokerage", owner_id: B, agent_user_id: null }, cfg)
  tenantSeed({ platform_credentials: [brkConn()] })
  const bk = await TT.resolveTelephoneSender(G.__LV.mem, { brokerageId: B, sender: { kind: "brokerage" }, purpose: "sms" })
  check("FAILING CASE an unproven brokerage Connect number sends no text", bk.ok === false && bk.reason === "inbound_not_proven", bk)
  for (const [label, appUrl, binder] of [["no public address", null, async () => ({ ok: true, error: null })], ["a failed bind", "https://app.example.test", async () => ({ ok: false, error: "refused" })]] as const) {
    tenantSeed({ platform_credentials: [connRow({}, { from_number: null })] })
    const r = await TT.chooseConnectionNumber(G.__LV.mem, { brokerageId: B, owner: { type: "agent", id: U.agent }, e164: "+15125550101" }, { reader: { findNumber: async () => ({ ok: true, status: 200, data: { sid: "PN1" }, error: null }) }, appUrl, binder })
    check(`FAILING CASE ${label}: the number is not saved, and the reason is said`, r.ok === false && /not saved/.test(r.error) && !G.__LV.mem.tables.platform_credentials[0].config.from_number, r)
  }
  process.env.TWILIO_CONNECT_APP_SID = "CN" + "c".repeat(32)
  const reconnect = async (accountSid: string) => {
    const nonce = "n".repeat(24)
    const state = TT.issueConnectState({ userId: U.agent, brokerageId: B, owner: { type: "agent", id: U.agent }, nonce })
    return TT.completeTelephoneConnect(G.__LV.mem, { query: { AccountSid: accountSid, state }, session: { userId: U.agent, brokerageId: B, userType: "agent", isImpersonating: false }, cookieNonce: nonce }, {})
  }
  tenantSeed({ platform_credentials: [connRow({}, { account_sid_last4: "aaaa", approval: { status: "approved" }, inbound_route: { proven_number: "+15125550101" } })] })
  session(U.broker)
  await VT.revokeSeatPhoneConnectionAction({ credentialId: "conn-a" })
  const back = await reconnect(AC)
  const cfg = G.__LV.mem.tables.platform_credentials[0].config
  check("FAILING CASE reconnecting the same account after a revoke starts unapproved, with no reply proof", back.outcome === "connected" && cfg.approval?.status === "pending" && !cfg.inbound_route && cfg.supervisor_revoked?.by === U.broker, { back, cfg })

  section("3b · supervisors see and revoke seats' social accounts; a reconnect does not undo it")
  const SP = { ...(await load("app/actions/social-publishing.ts")) }
  SP.getSeatSocialAccountsAction ??= async () => ({ ok: false }); SP.approveSeatSocialAccountAction ??= async () => ({ ok: false })
  const S1 = "51000000-0000-4000-8000-000000000001", S2 = "52000000-0000-4000-8000-000000000002", S3 = "53000000-0000-4000-8000-000000000003"
  const social = () => tenantSeed({ social_media_accounts: [{ id: S1, brokerage_id: B, user_id: U.agent, agent_id: "ag-a", platform: "facebook", account_id: "page-1", is_active: true }, { id: S2, brokerage_id: B2, user_id: U.foreign, platform: "facebook", is_active: true }, { id: S3, brokerage_id: B, user_id: U.lead, platform: "linkedin", is_active: true }] })
  const acctRow = (id: string) => G.__LV.mem.tables.social_media_accounts.find((x: Row) => x.id === id)
  social(); session(U.co)
  const seen = await SP.getSeatSocialAccountsAction()
  check("compliance sees this tenant's seat accounts only", seen.ok && seen.accounts.map((x: any) => x.accountId).sort().join() === [S1, S3].join(), seen)
  check("FAILING CASE each account names who owns it (agent / team)", seen.ok && /^Agent: /.test(seen.accounts.find((x: any) => x.accountId === S1).owner) && /^Team: North Team/.test(seen.accounts.find((x: any) => x.accountId === S3).owner), seen)
  const post = () => CP.postingAccountVerdict(G.__LV.mem, { brokerageId: B, account: acctRow(S1), posterUserId: U.agent })
  check("POSITIVE CONTROL before any revoke the owner posts", (await post()).ok === true)
  G.__LV.ledger = []
  const rvk = await settle(() => SP.disconnectSocialAccount(S1))
  check("FAILING CASE compliance revokes through the ONE disconnect door: off, recorded who/when, ledgered", !rvk.threw && acctRow(S1).is_active === false && G.__LV.mem.tables.brokerage_settings[0]?.settings?.social_supervision?.[`${U.agent}:facebook`]?.revoked_by === U.co && G.__LV.ledger[0]?.action === "social.account.disconnect", { rvk, s: G.__LV.mem.tables.brokerage_settings, l: G.__LV.ledger })
  check("ADVERSE another tenant's account is refused and left on", !!(await settle(() => SP.disconnectSocialAccount(S2))).threw && acctRow(S2).is_active === true)
  acctRow(S1).is_active = true // the OAuth callback's upsert
  const afterReconnect = await post()
  check("FAILING CASE after the reconnect the posting check refuses it", afterReconnect.ok === false && /revoked/.test(afterReconnect.why), afterReconnect)
  const m6 = await mutated("lib/social/coordinated-posting.ts", `if (isSocialHeld(held.holds[socialHoldKey(a.user_id, a.platform)])) return { ok: false, why: HELD_WHY }`, "")
  check("MUTATION without the hold test the reconnect posts again (the case is live)", m6.applied && (await m6.mod.postingAccountVerdict(G.__LV.mem, { brokerageId: B, account: acctRow(S1), posterUserId: U.agent })).ok === true)
  session(U.agent)
  check("ADVERSE the owner cannot approve their own revoked account, nor list", (await SP.approveSeatSocialAccountAction({ accountId: S1 })).ok === false && (await SP.getSeatSocialAccountsAction()).ok === false && (await post()).ok === false)
  check("ADVERSE an agent cannot revoke another seat's account", !!(await settle(() => SP.disconnectSocialAccount(S3))).threw && acctRow(S3).is_active === true)
  session(U.broker)
  const okd = await SP.approveSeatSocialAccountAction({ accountId: S1 })
  check("POSITIVE CONTROL a supervisor approves it again and it posts", okd.ok === true && (await post()).ok === true, okd)
  check("the audit names a supervisor's revoke apart from an owner's disconnect", G.__LV.ledger.some((l: any) => l.detail?.kind === "supervisor_revoke" && l.detail.by === U.co))
  const S4 = "54000000-0000-4000-8000-000000000004", S5 = "55000000-0000-4000-8000-000000000005"
  G.__LV.mem.tables.social_media_accounts.push({ id: S4, brokerage_id: B, user_id: U.co, platform: "linkedin", is_active: true }, { id: S5, brokerage_id: B, user_id: U.broker, platform: "linkedin", is_active: true })
  session(U.broker); await settle(() => SP.disconnectSocialAccount(S4))
  session(U.co)
  const self = await SP.approveSeatSocialAccountAction({ accountId: S4 })
  check("FAILING CASE a supervisor cannot approve their own revoked account", self.ok === false && /your own/.test(self.error ?? ""), self)
  session(U.co); await settle(() => SP.disconnectSocialAccount(S5))
  session(U.badmin)
  const peer = await SP.approveSeatSocialAccountAction({ accountId: S5 })
  check("ADVERSE a supervisor who does not rank above the holder cannot approve", peer.ok === false && /ranks above/.test(peer.error ?? ""), peer)
  session(U.broker)
  check("POSITIVE CONTROL a supervisor ranking above the holder approves", (await SP.approveSeatSocialAccountAction({ accountId: S4 })).ok === true)
  session(U.broker); G.__LV.ledger = []; await settle(() => SP.disconnectSocialAccount(S5))
  check("POSITIVE CONTROL the owner's own disconnect is named as such", G.__LV.ledger[0]?.detail?.kind === "owner_disconnect", G.__LV.ledger)
  tenantSeed({ brokerage_settings: [{ brokerage_id: B, settings: { social_supervision: { [`${U.agent}:facebook`]: { revoked_by: U.co, revoked_at: "2026-12-29T00:00:00Z" } } } }] })
  check("FAILING CASE a held account sends no DM; another account does", /revoked/.test((await CP.socialHoldRefusal?.(G.__LV.mem, B, { user_id: U.agent, platform: "facebook" })) ?? "") && (await CP.socialHoldRefusal?.(G.__LV.mem, B, { user_id: U.lead, platform: "facebook" })) === null)
  check("both DM reply lanes ask the hold before sending", stripComments(readFileSync(join(ROOT, "app/actions/social-dm.ts"), "utf8")).match(/socialHoldRefusal\(svc as never, brokerageId, (account|waAccount) as never\)\s*\n\s*if \(held\) return/g)?.length === 2)
  const cardSrc = readFileSync(join(ROOT, "app/dashboard/admin/phone-settings/twilio-byo-card.tsx"), "utf8")
  check("the card says a reconnect stays off until approved", cardSrc.includes("They can reconnect it; it stays off until you approve it again."))
  check("no second disconnect door in the telephone module", !/revokeSeatSocialAccountAction|social_media_accounts/.test(stripComments(readFileSync(join(ROOT, "app/actions/voice-tenancy.ts"), "utf8"))))

  section("r5 · a revoke or approval takes a seat above the holder; platform staff lift any hold")
  const STAFF = "u-staff"
  const withStaff = () => { social(); G.__LV.mem.tables.users = [...USERS, user(STAFF, "admin", { brokerage_id: null, platform_role: "superadmin" })] }
  const asStaff = () => { G.__LV.session = { isAuthenticated: true, userId: STAFF, brokerageId: null, userType: "admin", isImpersonating: false } }
  withStaff(); G.__LV.mem.tables.social_media_accounts.push({ id: S5, brokerage_id: B, user_id: U.broker, platform: "linkedin", is_active: true })
  session(U.co)
  const up = await settle(() => SP.disconnectSocialAccount(S5))
  check("FAILING CASE compliance cannot revoke the broker's account (nobody could lift it)", /ranks above|owner/.test(up.threw ?? "") && acctRow(S5).is_active === true && !G.__LV.mem.tables.brokerage_settings.length, up)
  withStaff(); session(U.co); await settle(() => SP.disconnectSocialAccount(S1)); G.__LV.ledger = []
  asStaff()
  const lifted = await SP.approveSeatSocialAccountAction({ accountId: S1 })
  check("FAILING CASE platform staff lift a hold, ledgered as platform staff", lifted.ok === true && G.__LV.ledger[0]?.detail?.platform_staff === true && !CP.isSocialHeld(G.__LV.mem.tables.brokerage_settings[0].settings.social_supervision[`${U.agent}:facebook`]), { lifted, l: G.__LV.ledger })
  const approvePhone = async (who: string, owner: string) => { tenantSeed({ platform_credentials: [connRow({ owner_id: owner, agent_user_id: owner }, { approval: { status: "pending" } })] }); session(who); return VT.approveSeatPhoneConnectionAction({ credentialId: "conn-a" }) }
  const mine = await approvePhone(U.co, U.co), above = await approvePhone(U.co, U.broker)
  check("FAILING CASE nobody approves their own phone account, or one held above them", mine.ok === false && /your own/.test(mine.error) && above.ok === false, { mine, above })
  check("POSITIVE CONTROL the broker approves an agent's phone account", (await approvePhone(U.broker, U.agent)).ok === true)
  tenantSeed({ platform_credentials: [connRow({ owner_id: U.broker, agent_user_id: U.broker }, { approval: { status: "pending" } })] }); G.__LV.mem.tables.users = [...USERS, user(STAFF, "admin", { brokerage_id: null, platform_role: "superadmin" })]; asStaff()
  check("POSITIVE CONTROL platform staff approve what nobody in the tenant can", (await VT.approveSeatPhoneConnectionAction({ credentialId: "conn-a" })).ok === true)

  section("3b · Telnyx / Bandwidth: saving again does not undo a revoke")
  tenantSeed(); session(U.agent)
  const save = () => PC.connectPhoneAction({ platform: "telnyx", accountSid: "KEY", authToken: "tok", fromNumber: "+15550002222" })
  await save()
  const credId = rowOf().id ?? (rowOf().id = "tx-r")
  session(U.broker)
  const tr = await VT.revokeSeatPhoneConnectionAction({ credentialId: credId })
  session(U.agent)
  await save()
  check("FAILING CASE the re-saved account keeps the revoke and waits for approval", tr.ok && rowOf().config.supervisor_revoked?.by === U.broker && rowOf().config.approval?.status === "pending", { tr, cfg: rowOf().config })

  section("4b · no post leaves without the brokerage's name")
  const asm = (mem: MemClient) => settle<any>(() => AD.assembleSocialDisclosures(mem, { brokerageId: B, userId: U.agent }))
  check("FAILING CASE a refused brokerage read HOLDS the post" /* WORDING MOVED: "Held: " keeps the cause in the first clause (test:error-message-honesty) */, /^Held: /.test((await asm(memSupabase({ brokerages: [], agents: [] }, { refuse: { brokerages: "down" } }))).threw ?? ""))
  check("FAILING CASE an unnamed brokerage HOLDS the post", /^Held: /.test((await asm(memSupabase({ brokerages: [{ id: B, name: " " }], agents: [] }))).threw ?? ""))
  check("POSITIVE CONTROL a named brokerage is added", /Harbor/.test((await asm(memSupabase({ brokerages: [{ id: B, name: "Harbor" }], agents: [] }))).value ?? ""))
  check("the name match is word-bounded and a bare '#' is no licence marker", AD.appendDisclosures("A compassionate sale #9001. Equal Housing", "Compass · Lic# 9001 (TX) · Equal Housing Opportunity").includes("Compass · Lic# 9001"))
  check("Florida: the firm name sits on the contact line", /555-1234 · Harbor/.test(AD.appendDisclosures("Call 512-555-1234\nJust listed", "Harbor · Lic# 1 (FL) · Equal Housing Opportunity")))
  const flPlace: { besideContact?: boolean; advisory?: string | null } = {}, txPlace: { besideContact?: boolean; advisory?: string | null } = {}
  const flBlock = (await settle<any>(() => AD.assembleSocialDisclosures(memSupabase({ brokerages: [{ id: B, name: "Harbor", state: "FL" }], agents: [] }), { brokerageId: B, userId: U.agent, placement: flPlace }))).value ?? ""
  check("FAILING CASE a Florida tenant with NO licence number still gets the firm name beside the contacts", /555-1234 · Harbor/.test(AD.appendDisclosures("Call 512-555-1234\nJust listed", flBlock, flPlace)), flBlock)
  const txBlock = (await asm(memSupabase({ brokerages: [{ id: B, name: "Bluebonnet", state: "TX" }], agents: [] }))).value ?? ""
  check("POSITIVE CONTROL a Texas tenant's contact line is left alone", !/555-1234 · /.test(AD.appendDisclosures("Call 512-555-1234\nJust listed", txBlock)), txBlock)
  const twin = (await settle<any>(() => AD.assembleSocialDisclosures(memSupabase({ brokerages: [{ id: B2, name: "Harbor", state: "TX" }], agents: [] }), { brokerageId: B2, userId: U.agent, placement: txPlace }))).value ?? ""
  check("FAILING CASE a Texas tenant with the SAME firm line as a Florida one is not placed the Florida way", twin === flBlock && !/555-1234 · /.test(AD.appendDisclosures("Call 512-555-1234\nJust listed", twin, txPlace)), { twin, flBlock })
  const pageSrc = stripComments(readFileSync(join(ROOT, "app/v/[slug]/page.tsx"), "utf8"))
  check("the reel page answers not-found (never a 500, never without disclosure) when the disclosure cannot be built", pageSrc.match(/\}\)\.catch\(\(e: unknown\)[^\n]*return null \}\)/g)?.length === 2 && pageSrc.match(/if \(disclosures === null\) return null/g)?.length === 2 && existsSync(join(ROOT, "app/v/[slug]/not-found.tsx")))
  const src = (p: string) => stripComments(readFileSync(join(ROOT, p), "utf8"))
  // WORDING MOVED (r5): the cron asks the one bounded hold (holdScheduledPost); its behaviour is driven in the r5 loop section.
  check("the cron returns a held post through the bounded hold", /startsWith\("Held: "\)[\s\S]{0,300}holdScheduledPost\(supabase, post, postError\.message, "check"\)/.test(cron))
  // FIXTURE MOVED (integrator ruling OI-W160-11, r6): the two team-name cases ran a nationwide word list; the same names are now
  // judged by the rows of the tenant's state.
  check("an automatic owner team takes no name its state's row forbids", TN.ownerTeamName("Smith Realty", ["FL"]) === "Owner Team" && TN.ownerTeamName("The Smith Group", ["TX"]) === "The Smith Group")
  const LR = await load("lib/compliance-rules/law-rule-registry.ts")
  const name = (n: string, st: string[]) => LR.checkTeamName(n, st)
  check("FAILING CASE a Florida row refuses a team name with a forbidden word, citing the rule", /61J2-10\.026/.test(name("Vale Realty Team", ["FL"]).problem ?? "") && !!name("Vale L.L.C. Team", ["Florida"]).problem)
  check("FAILING CASE a Texas row refuses a name that does not end with team or group", /535\.154/.test(name("Vale Collective", ["TX"]).problem ?? "") && !!name("Vale Company Group", ["TX"]).problem)
  check("POSITIVE CONTROL a lawful name passes both states' rows with no advisory", name("The Vale Group", ["FL", "TX"]).problem === null && name("The Vale Group", ["FL", "TX"]).advisory === null)
  const ohio = name("Vale Realty Team", ["OH"])
  check("FAILING CASE a state with no row is an advisory, never a refusal and never a silent pass", ohio.problem === null && ohio.advisory === "no state rule on file for OH" && ohio.ruleKeys.length === 0, ohio)
  check("ADVERSE no state on record says so", name("Vale Realty", []).advisory === "no state rule on file: no state is on record")
  check("each row carries a citation, an effective date and a last-verified date", LR.STATE_ADVERTISING_RULES?.length >= 3 && LR.STATE_ADVERTISING_RULES.every((r: any) => r.citations[0]?.url && r.effectiveDate && r.lastVerifiedAt))
  check("a narrow requirement row does not mark the state's advertising scope as researched", LR.detectLawRuleGaps(LR.buildLawRuleRegistry([]), ["FL"]).some((f: any) => f.kind === "missing" && f.scope === "advertising"))
  check("no single-state branch or nationwide word list is left in the code", !/florida|BROKERAGE_LIKE|isBrokerageLikeName/i.test(src("lib/social/assemble-disclosures.ts") + src("lib/kernel/tenant-provisioning-spec.ts") + src("app/actions/multi-persona.ts")) && /checkTeamName\(name/.test(src("app/actions/multi-persona.ts")))
  check("an ohio tenant's placement carries the advisory", (await (async () => { const p: { advisory?: string | null } = {}; await AD.assembleSocialDisclosures(memSupabase({ brokerages: [{ id: B, name: "Harbor", state: "OH" }], agents: [] }), { brokerageId: B, userId: U.agent, placement: p }); return p.advisory })()) === "no state rule on file for OH")

  section("r5 loop · held posts are bounded; a held account is reminded, escalated and closed; lines are surfaced")
  const Q = await load("lib/intelligence/mobile-approval-queue.ts")
  const STAFF2 = "u-staff2"
  const HELD = { revoked_by: U.broker, revoked_at: "2026-12-20T00:00:00Z" }
  const A1 = "5a000000-0000-4000-8000-000000000001"
  const at = (h: number) => ({ now: new Date(Date.parse(HELD.revoked_at) + h * 3_600_000) })
  const loopSeed = (hold: Row = HELD) => tenantSeed({ users: [...USERS, user(STAFF2, "admin", { brokerage_id: null, platform_role: "superadmin" })], brokerage_settings: [{ brokerage_id: B, settings: { social_supervision: { [`${U.agent}:facebook`]: { ...hold } } } }],
    social_media_accounts: [{ id: A1, brokerage_id: B, user_id: U.agent, platform: "facebook", is_active: true }], notifications: [], action_ledger: [], agent_action_ledger: [],
    // FIXTURE MOVED (integrator review r6 item 6): the lift below is judged at hour 120; the post now names when it was due (an hour
    // before the lift), because content due more than a day earlier returns for approval instead of the queue (r6.6).
    social_posts: [{ id: "p1", brokerage_id: B, user_id: U.agent, social_account_id: A1, status: "scheduled", scheduled_for: "2026-12-24T23:00:00Z", error_count: 0, error_message: null }] })
  const notes = (type?: string) => rows("notifications").filter((n) => !type || n.type === type)
  const post1 = () => rows("social_posts")[0]
  loopSeed()
  await CP.holdScheduledPost(G.__LV.mem, post1(), "Held: the check could not run", "check")
  check("POSITIVE CONTROL a first failed check stays scheduled, counted", post1().status === "scheduled" && post1().error_count === 1 && notes().length === 0, post1())
  const deferred = Date.parse(post1().scheduled_for) - Date.now()
  check("FAILING CASE (PUB r2) a held post leaves the head of the due queue: moved one tick later", deferred > 14 * 60_000 && deferred <= 15 * 60_000, post1().scheduled_for)
  post1().error_count = CP.HELD_POST_MAX_HOLDS - 1
  await CP.holdScheduledPost(G.__LV.mem, post1(), "Held: the check could not run", "check")
  check("FAILING CASE at the cap the post is parked with its reason and the author and supervisors are told", post1().status === "draft" && /^Held — parked \(check\)/.test(post1().error_message) && notes("social_post_held").some((n) => n.user_id === U.agent) && notes("social_post_held").length > 1, { p: post1(), n: notes().length })
  loopSeed()
  await CP.holdScheduledPost(G.__LV.mem, post1(), CP.HELD_WHY, "account")
  check("FAILING CASE a supervisor's hold parks at once", post1().status === "draft", post1())
  const s1 = await Q.enqueueHeldAccountReminders(B, G.__LV.mem, at(1))
  const first_ = notes("social_hold_reminder").map((n) => n.user_id)
  check("FAILING CASE first tick tells the holder and one seat that may lift", s1.errors?.length === 0 && first_.length === 2 && first_.includes(U.agent) && notes("social_hold_escalation").length === 0, { s1, first_ })
  const dup = await Q.enqueueHeldAccountReminders(B, G.__LV.mem, at(2))
  check("ADVERSE a second tick in the same stage sends nothing", dup.sent === 0, dup)
  await Q.enqueueHeldAccountReminders(B, G.__LV.mem, at(49))
  const up2 = notes("social_hold_escalation").map((n) => n.user_id)
  check("FAILING CASE after 48h the other seats that may lift are told, once", up2.length >= 1 && !up2.includes(U.agent) && !up2.some((id) => first_.includes(id)) && (await Q.enqueueHeldAccountReminders(B, G.__LV.mem, at(50))).sent === 0, up2)
  await Q.enqueueHeldAccountReminders(B, G.__LV.mem, at(97))
  check("FAILING CASE after 96h platform staff are told", notes("social_hold_platform").map((n) => n.user_id).join() === STAFF2, notes("social_hold_platform"))
  G.__LV.mem.tables.brokerage_settings[0].settings.social_supervision[`${U.agent}:facebook`].approved_at = "2026-12-25T00:00:00Z"
  const closed = await Q.enqueueHeldAccountReminders(B, G.__LV.mem, at(120))
  check("FAILING CASE a lift closes every reminder and re-queues the parked post once", closed.closed > 0 && closed.requeued === 1 && post1().status === "scheduled" && notes().filter((n) => /^social_hold/.test(n.type)).every((n) => n.dismissed_at), { closed, p: post1() })
  check("ADVERSE the next tick re-queues nothing", (await Q.enqueueHeldAccountReminders(B, G.__LV.mem, at(121))).requeued === 0)
  loopSeed({ ...HELD, closed_at: "2026-12-21T00:00:00Z" }); rows("social_media_accounts")[0].is_active = false
  check("POSITIVE CONTROL a holder's disconnect ends the reminders", (await Q.enqueueHeldAccountReminders(B, G.__LV.mem, at(49))).sent === 0 && notes().length === 0)
  G.__LV.mem = memSupabase({ brokerage_settings: [], notifications: [] }, { refuse: { brokerage_settings: "down" } })
  const blind = await Q.enqueueHeldAccountReminders(B, G.__LV.mem, at(1))
  check("ADVERSE unreadable holds send nothing and say so", blind.sent === 0 && blind.errors.length === 1, blind)
  tenantSeed({ notifications: [], tenant_phone_numbers: [{ id: "l1", brokerage_id: B, phone_number: "+15125550001", is_active: false }, { id: "l2", brokerage_id: B, phone_number: "+15125550002", is_active: true, agent_user_id: U.susp }, { id: "l3", brokerage_id: B, phone_number: "+15125550003", is_active: true, agent_user_id: U.agent }, { id: "l4", brokerage_id: B2, phone_number: "+15125550004", is_active: false }] })
  const before = JSON.stringify(rows("tenant_phone_numbers"))
  const ln = await Q.enqueueUnassignedLineNotices(B, G.__LV.mem)
  const told = [...new Set(notes("phone_line_unassigned").map((n) => n.entity_id))].sort().join()
  check("FAILING CASE a released line and a departed seat's line reach the admins; nothing is changed", ln.errors?.length === 0 && ln.sent > 0 && told === "l1,l2" && JSON.stringify(rows("tenant_phone_numbers")) === before && !notes().some((n) => n.user_id === U.agent), { ln, told })
  check("ADVERSE a second tick says nothing", (await Q.enqueueUnassignedLineNotices(B, G.__LV.mem)).sent === 0)
  check("approval-push runs both sweeps", (() => { const s = stripComments(readFileSync(join(ROOT, "app/api/cron/approval-push/route.ts"), "utf8")); return /enqueueHeldAccountReminders\(s\.brokerage_id/.test(s) && /enqueueUnassignedLineNotices\(brokerageId/.test(s) })())

  // ═══ G12 ═══
  section("G12 · a reel never prints a placeholder brokerage name")
  const RB = await load("lib/video/reel-brand.ts")
  const brandAs = (name: string | null) => { tenantSeed(); G.__LV.brand = name === null ? null : { brokerageName: name, visual: {} }; return settle<any>(() => RB.resolveReelBrand(G.__LV.mem, B)) }
  check("FAILING CASE an unreadable brand refuses (it printed 'Your Brokerage')", !!(await brandAs(null)).threw)
  check("ADVERSE the cascade's 'Brokerage <id>' stand-in refuses too", !!(await brandAs("Brokerage b1000000")).threw)
  check("POSITIVE CONTROL a named brokerage renders", (await brandAs("Harbor Realty")).value?.brokerageName === "Harbor Realty")

  // ═══ r6 ═══ (the independent review of the rebuild)
  section("r6.1 · the top seat's own connection never waits; policy off plus reconnect releases")
  const OWNER = "u-owner"
  const lockSeed = (policy: boolean, over: Record<string, Row[]> = {}) => tenantSeed({ users: [...USERS, user(OWNER, "broker_owner")], user_role_assignments: [], brokerage_settings: [{ brokerage_id: B, settings: { seat_phone_approval_required: policy } }], brokerages: [{ id: B, plan_tier: "multi_location", billing_metadata: { provisioning: { owner_user_id: OWNER } } }], ...over })
  const connectAs = async (userId: string, userType: string) => {
    const nonce = "n".repeat(24)
    const state = TT.issueConnectState({ userId, brokerageId: B, owner: { type: "agent", id: userId }, nonce })
    await TT.completeTelephoneConnect(G.__LV.mem, { query: { AccountSid: AC, state }, session: { userId, brokerageId: B, userType, isImpersonating: false }, cookieNonce: nonce }, {})
    return (G.__LV.mem.tables.platform_credentials.find((r: Row) => r.owner_id === userId)?.config ?? {}) as Row
  }
  lockSeed(true)
  const own1 = await connectAs(OWNER, "broker_owner")
  check("FAILING CASE with the policy on, the owner of record's own account is not left waiting", !!own1.account_sid_last4 && !own1.approval, own1)
  lockSeed(true)
  check("POSITIVE CONTROL an agent's new account waits", (await connectAs(U.agent, "agent")).approval?.status === "pending")
  G.__LV.mem.tables.brokerage_settings[0].settings.seat_phone_approval_required = false
  const released = await connectAs(U.agent, "agent")
  check("FAILING CASE turning the policy off and reconnecting clears the pending state", !!released.account_sid_last4 && !released.approval, released)
  lockSeed(false, { platform_credentials: [connRow({}, { account_sid_last4: "aaaa", supervisor_revoked: { by: U.broker, at: "x" }, approval: { status: "pending" } })] })
  check("ADVERSE a supervisor's revoke is still not undone by reconnecting with the policy off", (await connectAs(U.agent, "agent")).approval?.status === "pending")

  section("r6.2 · the surface a STOP came in on is kept (sms / whatsapp / rcs)")
  const RT6 = await load("lib/providers/inbound-router.ts")
  const normal = async (prefix: string) => {
    const form = new URLSearchParams({ From: `${prefix}+15125558888`, To: `${prefix}${X}`, Body: "hi", MessageSid: "SM1", AccountSid: AC }).toString()
    const req = new Request("https://app.example.test/api/providers/inbound?brokerage_id=" + B, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": createHmac("sha1", "platform-token-fixture").update("https://app.example.test/api/providers/inbound?brokerage_id=" + B + [...new URLSearchParams(form)].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => k + v).join("")).digest("base64") }, body: form })
    const r = await settle<any>(() => RT6.normalizeInbound(req))
    return r.value?.ok ? `${r.value.message.channel} ${r.value.message.fromPhone}` : JSON.stringify(r)
  }
  check("FAILING CASE an RCS message is rcs, not sms, with the number stripped", (await normal("rcs:")) === "rcs +15125558888", await normal("rcs:"))
  check("POSITIVE CONTROL whatsapp and sms keep their names", (await normal("whatsapp:")) === "whatsapp +15125558888" && (await normal("")) === "sms +15125558888")
  const prefixedStop = async (prefix: string) => {
    tenantSeed({ tenant_phone_numbers: [line(B, true)], platform_suppression_list: [], contact_suppression_list: [], contacts: [], leads: [], phone_number_events: [], contact_consent_events: [] })
    const form: Record<string, string> = { From: `${prefix}+15125558888`, To: `${prefix}${X}`, Body: "STOP", MessageSid: "SM-" + prefix, AccountSid: AC }
    const url = "https://app.example.test/api/providers/inbound"
    const RT = await load("app/api/providers/inbound/route.ts")
    await RT.POST(new NextRequest(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": createHmac("sha1", "platform-token-fixture").update(url + Object.keys(form).sort().map((k) => k + form[k]).join("")).digest("base64") }, body: new URLSearchParams(form).toString() }))
    return [...new Set(rows("contact_suppression_list").map((r) => `${r.source}|${r.suppression_reason}`))].join()
  }
  const wa = await prefixedStop("whatsapp:"), rcs = await prefixedStop("rcs:"), sms = await prefixedStop("")
  check("FAILING CASE a WhatsApp STOP to a number is recorded as WhatsApp", wa === "whatsapp_stop|Replied STOP (whatsapp)", wa)
  check("FAILING CASE an RCS STOP is recorded as RCS", rcs === "rcs_stop|Replied STOP (rcs)", rcs)
  check("POSITIVE CONTROL a texted STOP keeps sms_stop", sms === "sms_stop|Replied STOP", sms)
  const inRoute = stripComments(readFileSync(join(ROOT, "app/api/providers/inbound/route.ts"), "utf8"))
  check("a known contact's STOP carries the surface into the writer and the inbox record", /rawMessage: [^\n]*surface !== "sms" \? `\[\$\{surface\}\] /.test(inRoute) && /channel: surface,\s*\n\s*body: inbound\.text/.test(inRoute))

  section("r6.3 · platform staff lift from the customer's screen")
  const staffPage = stripComments(readFileSync(join(ROOT, "app/dashboard/superadmin/brokerages/[id]/page.tsx"), "utf8"))
  check("FAILING CASE the superadmin customer screen carries the lift", /<SeatAccountSupervision brokerageId=\{brokerage\.id\} \/>/.test(staffPage))
  const staffSeed = () => tenantSeed({ users: [...USERS, user("u-staff", "admin", { brokerage_id: null, platform_role: "superadmin" })], platform_credentials: [connRow({}, { approval: { status: "pending" } })], social_media_accounts: [{ id: S1, brokerage_id: B, user_id: U.agent, platform: "facebook", is_active: true }] })
  const actAsStaff = () => { G.__LV.session = { isAuthenticated: true, userId: "u-staff", brokerageId: null, userType: "admin", isImpersonating: false } }
  staffSeed(); actAsStaff()
  const [sp, ss] = [await VT.getSeatPhoneConnectionsAction({ brokerageId: B }), await SP.getSeatSocialAccountsAction({ brokerageId: B })]
  check("FAILING CASE staff read the named customer's seat accounts", sp.ok && sp.connections.map((c: any) => c.id).join() === "conn-a" && ss.ok && ss.accounts.length === 1, { sp, ss })
  G.__LV.ledger = []
  const liftPending = await VT.approveSeatPhoneConnectionAction({ credentialId: "conn-a" })
  check("FAILING CASE staff lift a pending approval, ledgered", liftPending.ok && G.__LV.mem.tables.platform_credentials[0].config.approval.status === "approved" && G.__LV.ledger[0]?.action === "platform.telephone_connection.supervise", { liftPending, l: G.__LV.ledger })
  staffSeed(); session(U.broker)
  const [np, ns] = [await VT.getSeatPhoneConnectionsAction({ brokerageId: B2 }), await SP.getSeatSocialAccountsAction({ brokerageId: B2 })]
  check("ADVERSE a tenant seat naming another business reads nothing", np.ok === false && ns.ok === false, { np, ns })

  section("r6.5 · two ticks at once tell each person once")
  const loopUnique = () => { loopSeed(); const t = G.__LV.mem.tables; G.__LV.mem = memSupabase(t, { uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] } }) }
  loopUnique()
  const both = await Promise.all([Q.enqueueHeldAccountReminders(B, G.__LV.mem, at(1)), Q.enqueueHeldAccountReminders(B, G.__LV.mem, at(1))])
  check("FAILING CASE concurrent ticks write two reminders, not four", notes("social_hold_reminder").length === 2 && both[0].sent + both[1].sent === 2, { n: notes("social_hold_reminder").length, both })
  check("POSITIVE CONTROL each of the two people is told", new Set(notes("social_hold_reminder").map((n) => n.user_id)).size === 2)

  section("r6.6 · a lifted hold never publishes stale content late")
  const parkedSeed = (scheduledFor: string) => { loopSeed(); Object.assign(post1(), { status: "draft", approval_status: "approved", scheduled_for: scheduledFor, error_message: "Held — parked (account): x" }) }
  const NOW = new Date("2026-12-22T00:00:00Z")
  const release = () => CP.requeueHeldPosts(G.__LV.mem, B, { userId: U.agent, platform: "facebook" }, { now: NOW })
  parkedSeed("2026-12-21T20:00:00Z")
  const fresh = await release()
  check("POSITIVE CONTROL a post due four hours ago goes back on its approval", fresh.requeued === 1 && post1().status === "scheduled" && post1().approval_status === "approved", { fresh, p: post1() })
  check("FAILING CASE the release is on the action ledger", rows("agent_action_ledger").some((l) => l.action === "social.post.hold_requeue"), rows("agent_action_ledger"))
  parkedSeed("2026-12-21T20:00:00Z"); post1().error_count = 96
  check("ADVERSE a post deferred all day is judged by when it was first due, not by its last deferral", (await release()).reapprove === 1 && post1().approval_status === "pending", post1())
  parkedSeed("2026-12-18T00:00:00Z")
  const stale = await release()
  check("FAILING CASE a post due four days ago returns to a draft that needs a new approval", stale.requeued === 0 && stale.reapprove === 1 && post1().status === "draft" && post1().approval_status === "pending", { stale, p: post1() })
  parkedSeed("2026-12-21T20:00:00Z")
  G.__LV.mem.tables.feature_access_overrides = [{ brokerage_id: "b6000000-0000-4000-8000-000000000006", feature_key: "autonomy", override_type: "disable" }]
  const B6 = "b6000000-0000-4000-8000-000000000006"
  for (const t of ["social_posts", "social_media_accounts"]) for (const r of rows(t)) r.brokerage_id = B6
  const halted = await CP.requeueHeldPosts(G.__LV.mem, B6, { userId: U.agent, platform: "facebook" }, { now: NOW })
  check("FAILING CASE with AI actions halted a fresh post waits for approval too", halted.requeued === 0 && halted.reapprove === 1 && post1().approval_status === "pending", { halted, p: post1() })

  section("r6.PUB · whose approval a shared account needs; no author, no post")
  const lead2page = { id: "acct-l", user_id: U.lead2, platform: "facebook", account_id: "lp", scope: "agent" }
  const brkPage = { id: "acct-b", user_id: U.broker, platform: "facebook", account_id: "bp", scope: "brokerage" }
  const ask = async (account: Row, posterUserId: string | null, approverUserId: string | null = posterUserId) => { tenantSeed(); return (await CP.postingAccountVerdict(G.__LV.mem, { brokerageId: B, account, posterUserId, approverUserId, postId: "p" })).ok }
  check("FAILING CASE (P6) an agent's self-approved post does not reach the brokerage's page", (await ask(brkPage, U.agent)) === false)
  check("POSITIVE CONTROL (P6) the same post approved by a broker admin does", (await ask(brkPage, U.agent, U.badmin)) === true)
  check("ADVERSE (P6) a team lead's approval is not brokerage-level", (await ask(brkPage, U.agent, U.lead)) === false)
  check("ADVERSE (P7) another team's page refuses a self-approval and the wrong lead's approval", (await ask(lead2page, U.agent)) === false && (await ask(lead2page, U.agent, U.lead)) === false)
  check("FAILING CASE (P7) that team's lead approving releases it", (await ask(lead2page, U.agent, U.lead2)) === true)
  check("ADVERSE a colleague's personal account is refused even when the colleague is named approver", (await ask({ ...lead2page, user_id: U.other }, U.agent, U.other)) === false)
  check("FAILING CASE (P9) a post with no author reaches no account, the brokerage's included", (await ask({ ...lead2page, user_id: U.other }, null)) === false && (await ask({ ...brkPage, user_id: null }, null)) === false)

  section("r6.8 · a solo-agent business: the one agent is the brokerage")
  const SOLO = "u-solo"
  const soloSeed = (policy = true) => tenantSeed({ users: [user(SOLO, "agent")], teams: [], user_role_assignments: [], agents: [{ id: "ag-s", brokerage_id: B, user_id: SOLO }], brokerage_settings: [{ brokerage_id: B, settings: { seat_phone_approval_required: policy } }], brokerages: [{ id: B, plan_tier: "solo_agent", billing_metadata: { provisioning: { owner_user_id: SOLO } } }] })
  soloSeed()
  check("FAILING CASE the solo agent posts to the business page on their own approval", (await CP.postingAccountVerdict(G.__LV.mem, { brokerageId: B, account: { ...brkPage, user_id: null }, posterUserId: SOLO, approverUserId: SOLO, postId: "p" })).ok === true)
  soloSeed()
  const soloConn = await connectAs(SOLO, "agent")
  check("FAILING CASE the solo agent's own phone account never waits on an approver who does not exist", !!soloConn.account_sid_last4 && !soloConn.approval, soloConn)
  soloSeed()
  check("POSITIVE CONTROL the solo agent's own social account", (await CP.postingAccountVerdict(G.__LV.mem, { brokerageId: B, account: { ...brkPage, scope: "agent", user_id: SOLO }, posterUserId: SOLO, postId: "p" })).ok === true)

  section("r6.PUB · fan-out: a held account is reported, never dropped")
  const cronRun = async (held: string[]) => {
    G.__LV.posted = []
    const acctOf = (platform: string) => ({ id: "acct-" + platform, brokerage_id: B, user_id: U.agent, platform, account_id: platform + "-page", access_token: "tok", is_active: true, scope: "agent" })
    tenantSeed({ brokerages: [{ id: B, name: "Harbor", plan_tier: "multi_location", status: "active", state: "OH" }], agents: [{ id: "ag-a", brokerage_id: B, user_id: U.agent }],
      brokerage_settings: [{ brokerage_id: B, settings: { social_supervision: Object.fromEntries(held.map((p) => [`${U.agent}:${p}`, { revoked_by: U.broker, revoked_at: "2026-01-01T00:00:00Z" }])) } }],
      social_media_accounts: [acctOf("facebook"), acctOf("twitter")], social_publish_log: [], agent_action_ledger: [], notifications: [],
      social_posts: [{ id: "p-all", brokerage_id: B, user_id: U.agent, platform: "all", content: "Just listed", media_urls: [], hashtags: [], status: "scheduled", approval_status: "approved", approved_by: U.agent, scheduled_for: "2020-01-01T00:00:00Z", error_count: 0, post_brief: null }] })
    const route = await load("app/api/cron/publish-social-posts/route.ts")
    const res = await settle<any>(async () => (await route.GET(new Request("https://app.example.test/api/cron/publish-social-posts"))).json())
    return { result: res.value?.results?.[0], post: rows("social_posts")[0], posted: [...G.__LV.posted], threw: res.threw, body: res.value }
  }
  const part = await cronRun(["facebook"])
  check("FAILING CASE the held account is in channels as not posted, held; the other posts", part.posted.join() === "twitter" && part.result?.channels?.some((c: any) => c.platform === "facebook" && c.ok === false && /^not posted, held/.test(c.error)) && /facebook/.test(part.post.error_message ?? ""), part)
  const none = await cronRun(["facebook", "twitter"])
  check("FAILING CASE every account held: the post is parked, not failed as 'no connected accounts'", none.posted.length === 0 && none.post.status === "draft" && /^Held — parked \(account\)/.test(none.post.error_message ?? "") && none.result?.channels?.length === 2, none)
  const clean = await cronRun([])
  check("POSITIVE CONTROL with no hold both post and nothing is reported held", clean.posted.sort().join() === "facebook,twitter" && clean.post.status === "published" && !clean.post.error_message, clean)

  {
  section("r7.1 · social_posts.post_brief is jsonb (m1607): each reader finds its row, and a refused read is said")
  // The column's type is what the migrations declare: text until a packet alters it. The fake refuses exactly what live does.
  const migDir = join(process.cwd(), "supabase/migrations")
  const declared: "text" | "jsonb" = readdirSync(migDir).some((f) => /ALTER COLUMN post_brief\s+TYPE jsonb/i.test(readFileSync(join(migDir, f), "utf8"))) ? "jsonb" : "text"
  check("FAILING CASE a migration makes post_brief jsonb", declared === "jsonb")
  const { memSupabase: mem7 } = await import("./in-memory-supabase")
  const typedDb = (seed: Record<string, any[]>, kind: "text" | "jsonb" = declared) => mem7(seed, { columnTypes: { social_posts: { post_brief: kind } }, uuidIds: true }) as any
  const sp = (over: Record<string, any>) => ({ id: "sp-1", brokerage_id: B, user_id: U.agent, agent_id: "ag-a", platform: "facebook", status: "scheduled", approval_status: "approved", approved_by: U.broker, approved_at: new Date().toISOString(), ai_generated: true, created_at: new Date().toISOString(), content: "Just listed on Elm", media_urls: [], hashtags: [], ...over })

  // coordinated posting: the duplicate check reads post_brief->>source
  const CP7 = await load("lib/social/coordinated-posting.ts")
  const plan = async (kind: "text" | "jsonb", media: string[], deps: any = {}, prior: any[] = [], records: Record<string, any[]> = {}) => {
    const db = typedDb({
      users: [{ id: U.agent, brokerage_id: B, first_name: "Ana", last_name: "A", status: "active", team_id: "t1", location_id: null }, { id: U.broker, brokerage_id: B, first_name: "Bo", last_name: "B", status: "active", team_id: null, location_id: null }],
      social_media_accounts: [{ id: "acct-7", brokerage_id: B, user_id: U.agent, agent_id: "ag-a", platform: "facebook", account_id: "page-7", account_name: "Ana", scope: "pages_manage_posts", is_active: true, token_expires_at: null }],
      brokerage_settings: [{ brokerage_id: B, settings: { coordinated_posting: { enabled: true, tenant_wide: true, destinations: { "acct-7": { owner_user_id: U.agent, granted_by: U.agent, account_ref: "facebook:page-7", auto_approve: true, accept_reach: ["agents", "team", "office", "tenant"], authority: "owner_opt_in" } } } } }],
      ...records,
      social_posts: [sp({ id: "src-7", user_id: U.broker, agent_id: null, status: "published", media_urls: media, post_brief: null }), ...prior],
    }, kind)
    G.__LV.mem = db; G.__LV.scope = { ok: true, scope: { kind: "tenant", canWrite: true, locationIds: [] } }
    const res = await settle<any>(() => CP7.planCoordinatedPost(db, { brokerageId: B, userId: U.broker, userType: "broker" }, { sourcePostId: "src-7", reach: { kind: "tenant" }, launch: true }, { complianceGate: async () => ({ passed: true, requiresHumanReview: false, violations: [] }), hasOwnVoice: async () => false, ...deps }))
    return { res: res.value, threw: res.threw, child: db.tables.social_posts.find((p: any) => p.id !== "src-7" && !prior.some((x) => x.id === p.id)) }
  }
  const earlier = () => sp({ id: "kid-0", social_account_id: "acct-7", post_brief: { source: "coordinated_posting", coordinated_source_post_id: "src-7" } })
  const again = await plan(declared, [], {}, [earlier()])
  check("FAILING CASE coordinated posting reads its earlier copy by post_brief->>source and does not send it twice", again.res?.ok === true && again.res.staged === 0 && again.res.destinations.some((d: any) => d.route === "duplicate"), again)
  const refusedPlan = await plan("text", [])
  check("the refusal is surfaced, never read as 'no earlier copy'", refusedPlan.res?.ok === false && /duplicates/.test(refusedPlan.res.error) && !refusedPlan.child, refusedPlan)
  const fresh = await plan(declared, [])
  check("POSITIVE CONTROL with no earlier copy it is staged", fresh.res?.staged === 1 && fresh.child?.post_brief?.source === "coordinated_posting", fresh)

  // the refurbish media rail
  const AM = await load("lib/agents/asset-manager-actions.ts")
  const mediaRun = (kind: "text" | "jsonb") => settle<any>(() => AM.runApprovedTopicMediaJobs(typedDb({ social_posts: [sp({ id: "m-1", status: "draft", post_brief: { source: "topic_refurbish", role: "master", topic_id: "tp", media_partial: ["video"] } })] }, kind), { scope: { kind: "tenant", brokerageId: B }, max: 0 }, { record: async () => ({ recorded: true }) }))
  const am = await mediaRun(declared)
  check("FAILING CASE the media rail reads the approved master (post_brief->>source, ->>role, ->media_job)", am.value?.errors?.length === 0, am)
  const amRefused = await mediaRun("text")
  check("the refusal is surfaced in errors", /text ->> unknown/.test(amRefused.value?.errors?.join(" ") ?? ""), amRefused)

  // the delegated queue: returnQueuedWork, scheduling duplicate check and receipts
  const DW = await load("lib/marketing/agent-delegated-work.ts")
  const q = (kind: "text" | "jsonb") => typedDb({ social_posts: [sp({ id: "d-1", post_brief: { source: "delegated_marketing", delegation_asset_id: "as-1", delegation_grant_id: "gr-1" } })], notifications: [] }, kind)
  for (const [kind, label] of [[declared, "FAILING CASE"], ["text", "REFUSAL"]] as const) {
    const db = q(kind)
    const byAsset = await db.from("social_posts").select("id").eq("brokerage_id", B).eq("post_brief->>delegation_asset_id", "as-1")
    check(`${label} delegated queue filter by asset (${kind})`, label === "REFUSAL" ? byAsset.error?.code === "42883" : !byAsset.error && byAsset.data.length === 1, byAsset)
  }
  const dwSrc = readFileSync(join(process.cwd(), "lib/marketing/agent-delegated-work.ts"), "utf8")
  check("POSITIVE CONTROL the three delegated readers filter on post_brief->> and read the refusal (returnQueuedWork, schedule, receipts)", !!DW && /post_brief->>delegation_grant_id/.test(dwSrc) && /if \(error\) throw new Error\(`the queued posts could not be read/.test(dwSrc) && /if \(dErr\) return \{ success: false, error: `The queue could not be read/.test(dwSrc) && /receiptsError: string \| null = posts\.error\?\.message/.test(dwSrc))

  // what the type change would have broken: LIKE / = readers
  const YT = await load("lib/video/youtube-publish.ts")
  const likeDb = typedDb({ social_posts: [sp({ post_brief: "video_project:x" })] })
  check("POSITIVE CONTROL the fake refuses ILIKE on a jsonb column as live does", declared !== "jsonb" || (await likeDb.from("social_posts").select("id").ilike("post_brief", "video%")).error?.code === "42883")
  const MS = readFileSync(join(process.cwd(), "lib/kernel/manager-signals.ts"), "utf8"), YTS = readFileSync(join(process.cwd(), "lib/video/youtube-publish.ts"), "utf8"), ES = readFileSync(join(process.cwd(), "lib/knowledge/embedding-service.ts"), "utf8")
  check("FAILING CASE no LIKE or = filter is left on post_brief", !/\.(ilike|like|eq)\("post_brief"/.test(MS + YTS) && !/textColumns: \[[^\]]*"post_brief"/.test(ES) && !!YT)
  const CC = await load("lib/kernel/campaign-center.ts")
  const tag = await settle<any>(async () => [CC.playTagOf({ source: "coordinated_posting" }), CC.playTagOf("IDLE HANDS — x")])
  check("FAILING CASE an object brief does not crash the campaign center; a string one keeps its tag", !tag.threw && tag.value?.[0] === null && tag.value?.[1] === "Idle Hands", tag)

  section("r7.2 · OI-W160-13: a coordinated picture carries the sender's team or brokerage logo")
  const PIC = ["https://cdn.example.test/slide-1.png", "https://cdn.example.test/slide-2.png"]
  const asked: any[] = [], stamped: any[] = []
  const logoDeps = (logo: any, fail = false) => ({ storedType: async () => null as string | null, resolveLogo: async (i: any) => { asked.push(i); return logo }, brandImage: async (i: any) => { stamped.push(i); return fail ? { ok: false, why: "the logo file could not be downloaded" } : { ok: true, url: i.imageUrl + "?branded=" + encodeURIComponent(i.logoUrl) } } })
  const team = await plan(declared, PIC, logoDeps({ url: "https://cdn.example.test/team-logo.png", level: "team" }))
  check("FAILING CASE a carousel copy carries the logo on every slide, resolved for the sender's team", team.child?.media_urls?.length === 2 && team.child.media_urls.every((u: string) => /branded=.*team-logo/.test(u)) && team.child.post_brief.coordinated_logo_level === "team" && asked[0]?.teamId === "t1" && asked[0]?.agentUserId === U.agent, { team, asked })
  const bare = await plan(declared, PIC, logoDeps(null))
  check("FAILING CASE with no logo on file nothing is staged and the next step is said", !bare.child && bare.res?.staged === 0 && /add your logo/i.test(bare.res.destinations[0]?.why ?? ""), bare)
  const broke = await plan(declared, PIC, logoDeps({ url: "https://cdn.example.test/l.png", level: "brokerage" }, true))
  check("FAILING CASE a logo that cannot be placed holds the piece", !broke.child && /could not be placed/.test(broke.res?.destinations?.[0]?.why ?? ""), broke)
  stamped.length = 0
  const text = await plan(declared, [], logoDeps(null))
  const video = await plan(declared, ["https://cdn.example.test/tour.mp4"], logoDeps(null))
  check("POSITIVE CONTROL a text-only post and a video are not asked for a picture logo", text.res?.staged === 1 && video.res?.staged === 1 && video.child?.media_urls?.[0]?.endsWith("tour.mp4") && stamped.length === 0, { text, video })
  const unbranded = await CP7.coordinatedEgressVerdict(typedDb({ brokerage_settings: [{ brokerage_id: B, settings: { coordinated_posting: { enabled: true, tenant_wide: true, destinations: { "acct-7": { owner_user_id: U.agent, granted_by: U.agent, account_ref: "facebook:page-7", auto_approve: true, accept_reach: ["tenant"], authority: "owner_opt_in" } } } } }], social_media_accounts: [{ id: "acct-7", brokerage_id: B, user_id: U.agent, platform: "facebook", account_id: "page-7", scope: "pages_manage_posts", is_active: true }], social_posts: [] }), sp({ social_account_id: "acct-7", media_urls: PIC, post_brief: { source: "coordinated_posting", coordinated_reach: "tenant" } }), new Date(), { seatStanding: async () => ({ ok: true, seat: { team_id: null, location_id: null } }) })
  check("FAILING CASE at send time a picture staged without a logo is not posted", unbranded.ok === false && unbranded.final === true && /without your logo/.test(unbranded.why), unbranded)

  section("r7.3 · a STOP texted to the platform's own number is sms_stop: texts blocked, email not")
  const V7 = await load("lib/voice/sms-inbound.ts")
  const CS = await load("lib/kernel/compliance/check-suppression.ts")
  const prevNum = process.env.TWILIO_PHONE_NUMBER
  process.env.TWILIO_PHONE_NUMBER = "+15550009999"
  for (const surface of ["sms", "whatsapp", "rcs"]) {
    G.__LV.mem = mem7({ platform_suppression_list: [] }, { uuidIds: true })
    const r = await settle<any>(() => V7.recordPlatformStop("+15550009999", "+15551230000", "STOP", surface)) /* FIXTURE MOVED (wave 160 integration): LP1's words argument precedes the surface */
    const list = G.__LV.mem.tables.platform_suppression_list
    check(`FAILING CASE a ${surface} STOP is recorded as sms_stop, naming the channel`, r.value?.added === true && list.length === 1 && list[0].reason === "sms_stop" && list[0].notes.startsWith(surface.toUpperCase()), { r, list })
  }
  G.__LV.mem = mem7({ platform_suppression_list: [{ id: "x", phone_digits: "5551230000", email: "p@example.test", reason: "sms_stop" }], contact_suppression_list: [] }, {})
  const ask7 = (channel: string, id: any) => settle<any>(() => CS.checkSuppression({ ...id, brokerageId: B, channel }))
  const byText = await ask7("sms", { phone: "+15551230000" }), byMail = await ask7("email", { email: "p@example.test" })
  check("FAILING CASE sms_stop blocks a text and not an email", byText.value?.suppressed === true && byMail.value?.suppressed === false, { byText, byMail })
  G.__LV.mem.tables.platform_suppression_list[0].reason = "explicit_opt_out"
  check("POSITIVE CONTROL explicit_opt_out (an email 'unsubscribe me', unchanged) still blocks email", (await ask7("email", { email: "p@example.test" })).value?.suppressed === true)
  process.env.TWILIO_PHONE_NUMBER = prevNum

  section("r7.4 · the gate is given the pictures and channel, so a visual post with no logo is held")
  const gated: any[] = []
  const logoGate = async (i: any) => { gated.push(i); const held = i.mediaUrls?.length > 0; return { passed: !held, requiresHumanReview: false, violations: held ? [{ detail: "Add your logo: this image post is held." }] : [] } }
  const heldPic = await plan(declared, PIC, { complianceGate: logoGate })
  check("FAILING CASE a coordinated picture the gate holds is not staged, and says Add your logo", !heldPic.child && /Add your logo/.test(heldPic.res?.error ?? "") && gated[0]?.mediaUrls?.length === 2 && gated[0]?.platforms?.join() === "facebook", { heldPic, gated })
  const heldText = await plan(declared, [], { complianceGate: logoGate })
  check("POSITIVE CONTROL a text-only post passes the same gate", heldText.res?.staged === 1, heldText)
  const SVC = stripComments(readFileSync(join(process.cwd(), "lib/services/social-publishing.service.ts"), "utf8"))
  check("FAILING CASE scheduling a post asks the gate with its pictures and channels before it is scheduled", /mediaUrls: row\.media_urls[^}]*platforms: params\.platforms[\s\S]*runComplianceGate\(piece\)[\s\S]*if \(!gate\.passed\) return[\s\S]*status: "scheduled"/.test(SVC))

  section("r8.1 · a STOP then 'never contact me' binds every channel; nothing narrows")
  process.env.TWILIO_PHONE_NUMBER = "+15550009999"
  const SL = await load("lib/platform/suppression-list.ts")
  const listDb = () => mem7({ platform_suppression_list: [] }, { uuidIds: true, unique: { platform_suppression_list: [["phone_digits"], ["email"]] } })
  const listed = () => G.__LV.mem.tables.platform_suppression_list as any[]
  G.__LV.mem = listDb()
  await V7.recordPlatformStop("+15550009999", "+15551230000")
  const full = await settle<any>(() => SL.addToSuppressionList({ phone: "+15551230000", email: "p@example.test", reason: "explicit_opt_out" }))
  const mailAfter = await settle<any>(() => CS.checkSuppression({ email: "p@example.test", brokerageId: B, channel: "email" }))
  check("FAILING CASE the phone row widens to explicit_opt_out, the email is listed and blocked", full.value?.added === true && listed().filter((r) => r.phone_digits).every((r) => r.reason === "explicit_opt_out") && listed().some((r) => r.email === "p@example.test") && mailAfter.value?.suppressed === true, { full, rows: listed(), mailAfter })
  const later = await settle<any>(() => V7.recordPlatformStop("+15550009999", "+15551230000"))
  check("POSITIVE CONTROL a STOP after a full opt-out leaves it explicit_opt_out", later.value?.added === true && listed().filter((r) => r.phone_digits).map((r) => r.reason).join() === "explicit_opt_out", { later, rows: listed() })
  G.__LV.mem = mem7({ platform_suppression_list: [{ id: "x", phone_digits: "5551230000", reason: "sms_stop" }] }, { uuidIds: true, unique: { platform_suppression_list: [["phone_digits"], ["email"]] } })
  const realFrom = G.__LV.mem.from.bind(G.__LV.mem)
  G.__LV.mem.from = (t: string) => { const b = realFrom(t); b.update = () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: null, error: { message: "immutable (m1347)", code: "42501" } }) }) }) }); return b }
  const stuck = await settle<any>(() => SL.addToSuppressionList({ phone: "+15551230000", email: "p@example.test", reason: "explicit_opt_out" }))
  check("ADVERSE a refused widening fails loud and the email row is still written", stuck.value?.added === false && /could not be widened/.test(stuck.value.reason) && listed().some((r) => r.email === "p@example.test"), { stuck, rows: listed() })
  const M8 = readdirSync(migDir).filter((f) => f.startsWith("m1608")).map((f) => readFileSync(join(migDir, f), "utf8")).join("")
  const map = SL.REASON_CHANNELS ?? {}
  const wider = (f: string, t: string) => map[f].every((c: string) => map[t].includes(c)) && map[t].length > map[f].length
  const fromMap = Object.keys(map).flatMap((f) => Object.keys(map).filter((t) => wider(f, t)).map((t) => `${f}>${t}`)).sort()
  const lists = /OLD\.reason IN \(([^)]*)\) AND NEW\.reason IN \(([^)]*)\)/.exec(M8)
  const names = (x: string) => x.split(",").map((v) => v.trim().replace(/'/g, ""))
  const fromSql = lists ? names(lists[1]).flatMap((f) => names(lists[2]).map((t) => `${f}>${t}`)).sort() : []
  check("FAILING CASE m1608's trigger allows exactly the strictly-wider moves of the one map", fromMap.length === 10 && fromMap.join() === fromSql.join(), { fromMap, fromSql })
  const widenFrom = async (from: string, to: string, email?: string) => {
    G.__LV.mem = mem7({ platform_suppression_list: [{ id: "x", phone_digits: "5551230000", reason: from }] }, { uuidIds: true, unique: { platform_suppression_list: [["phone_digits"], ["email"]] } })
    const r = await settle<any>(() => SL.addToSuppressionList({ phone: "+15551230000", email, reason: to }))
    return { r, reason: listed()[0].reason }
  }
  const spam = await widenFrom("sms_stop", "spam_complaint", "p@example.test")
  const spamMail = await settle<any>(() => CS.checkSuppression({ phone: "+15551230000", brokerageId: B, channel: "email" }))
  check("FAILING CASE sms_stop then a spam complaint: the phone row widens and email is blocked", spam.reason === "spam_complaint" && spamMail.value?.suppressed === true, { spam, spamMail })
  for (const from of ["sms_stop", "federal_dnc"]) {
    const got = await widenFrom(from, "litigator")
    check(`FAILING CASE ${from} widens`, got.r.value?.added === true && got.reason === "litigator", got)
  }
  for (const [held, asked] of [["sms_stop", "federal_dnc"], ["federal_dnc", "sms_stop"], ["explicit_opt_out", "litigator"], ["spam_complaint", "explicit_opt_out"], ["manual_admin", "tcpa_violation"]]) {
    const got = await widenFrom(held, asked)
    check(`POSITIVE CONTROL equal scope: ${held} then ${asked} changes nothing`, got.r.value?.added === true && got.reason === held, got)
  }
  for (const [held, asked] of [["explicit_opt_out", "sms_stop"], ["spam_complaint", "federal_dnc"]]) {
    const got = await widenFrom(held, asked)
    check(`ADVERSE narrowing is refused: ${held} stays after ${asked}`, got.reason === held, got)
  }
  process.env.TWILIO_PHONE_NUMBER = prevNum

  section("r8.2 · one logo, never two; a video is known by its record")
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://ref.supabase.example.test"
  const PU = await load("lib/storage/parse-object-url.ts")
  const BRAND = { url: "https://cdn.example.test/brand-logo.png", level: "brokerage" }
  const gen = (name: string) => `https://ref.supabase.example.test/storage/v1/object/public/agent-media/ai-images/social_post/${name}.png`
  const marked = gen(`1-a${PU.logoMarker?.(BRAND.url)}`), otherLogo = gen(`2-b${PU.logoMarker?.("https://cdn.example.test/old.png")}`), plain = gen("3-c")
  stamped.length = 0
  const two = await plan(declared, [marked, plain], logoDeps(BRAND))
  check("FAILING CASE a generated picture already carrying this logo is not stamped again", two.child?.media_urls?.[0] === marked && !stamped.some((x) => x.imageUrl === marked), { two, stamped })
  check("POSITIVE CONTROL an unmarked picture beside it is stamped", stamped.map((x) => x.imageUrl).join() === plain, stamped)
  // Integrator review (r10): another logo's marker used to be stamped over; it is now held, never a second logo.
  stamped.length = 0
  const second = await plan(declared, [otherLogo], logoDeps(BRAND))
  check("FAILING CASE a picture carrying another logo is held, nothing stamped", !second.child && stamped.length === 0 && /This image already carries another logo — choose the original photo/.test(second.res?.destinations?.[0]?.why ?? ""), second)
  const slide = (n: number) => `https://ref.supabase.example.test/storage/v1/object/public/video-assets/compositions/${B}/CarouselSlide/r${n}${PU.logoMarker?.(BRAND.url)}.png`
  const carousel = await plan(declared, [slide(1), slide(2)], logoDeps(BRAND))
  check("FAILING CASE rendered carousel slides carrying this logo go out unstamped", carousel.child?.media_urls?.join() === [slide(1), slide(2)].join() && stamped.length === 0 && carousel.child.post_brief.coordinated_logo_url === BRAND.url, { carousel, stamped })
  const teamCarousel = await plan(declared, [slide(1)], logoDeps({ url: "https://cdn.example.test/team-logo.png", level: "team" }))
  check("ADVERSE a team sender's copy of a brokerage-logo carousel is held", !teamCarousel.child && /another logo/.test(teamCarousel.res?.destinations?.[0]?.why ?? ""), teamCarousel)
  const withRecords = async (records: Record<string, any[]>, url: string, extra: any = {}) => { stamped.length = 0; const r = await plan(declared, [url], { ...logoDeps(null), ...extra }, [], records); return r }
  const overlay = await plan(declared, [PIC[0]], logoDeps(BRAND), [], { listing_media: [{ brokerage_id: B, file_url: PIC[0], media_type: "photo", has_logo_overlay: true }] })
  check("FAILING CASE a listing photo recorded with a logo overlay is left as it is", overlay.child?.media_urls?.[0] === PIC[0], overlay)
  const BARE = "https://cdn.example.test/v/9f8e7d"
  const byRecord = await withRecords({ ai_video_projects: [{ brokerage_id: B, video_url: BARE }] }, BARE)
  const byMime = await withRecords({}, BARE, { storedType: async () => "video/mp4" })
  check("FAILING CASE a video link with no extension is a video by its record or stored type", byRecord.res?.staged === 1 && byMime.res?.staged === 1, { byRecord, byMime })
  const unknown = await withRecords({}, BARE)
  const theirs = await withRecords({ ai_video_projects: [{ brokerage_id: "other", video_url: BARE }] }, BARE)
  check("POSITIVE CONTROL an unrecorded link (or another tenant's record) stays a picture and is held without a logo", unknown.res?.staged === 0 && theirs.res?.staged === 0, { unknown, theirs })
  const IG = stripComments(readFileSync(join(process.cwd(), "lib/ai/image-generation.ts"), "utf8"))
  check("the generator marks the object only when the logo actually went on", /finalImageBytes !== before\) marker = logoMarker\(logoUrl\)/.test(IG) && /\$\{randomSlug\(\)\}\$\{marker\}\.png/.test(IG))
  process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl

  section("r11 · a slide is marked only after a logo verified readable; otherwise the carousel is held")
  const prevUrl11 = process.env.NEXT_PUBLIC_SUPABASE_URL
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://ref.supabase.example.test"
  const logoFile = (n: string) => `https://ref.supabase.example.test/storage/v1/object/public/brokerage-assets/${B}/${n}.png`
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWmP0gAAAABJRU5ErkJggg==", "base64")
  // The REAL logo check runs; only the storage download underneath it is stood in for.
  const downloads: string[] = []
  const logoBucket = { from: (bucket: string) => ({ download: async (path: string) => { downloads.push(`${bucket}/${path}`); const bytes = path.includes("good") ? png : path.includes("garbled") ? Buffer.from("not an image") : null; return bytes ? { data: new Blob([bytes]), error: null } : { data: null, error: { message: "Object not found" } } } }) }
  const slideRun = async (logoUrl: string | null, renderFails = false) => {
    G.__LV.slide = { row: { id: "r-" + Math.random().toString(36).slice(2), brokerage_id: B, composition_id: "CarouselSlide", input_props: { brand: { logoUrl }, title: "t", body: "b", kicker: "k" }, entity_type: "social_carousel", entity_id: "l1" }, done: [], hosted: [], rendered: 0, renderFails }
    G.__LV.mem = mem7({}, {}); (G.__LV.mem as any).storage = logoBucket
    const route = await load("app/api/internal/remotion/render-composition/route.ts")
    const res = await settle<any>(async () => (await route.POST({ headers: new Headers(), json: async () => ({ render_id: G.__LV.slide.row.id }) } as any)).json())
    return { res: res.value, threw: res.threw, ...G.__LV.slide }
  }
  const PU11 = await load("lib/storage/parse-object-url.ts")
  const okRun = await slideRun(logoFile("good"))
  check("FAILING CASE a readable logo: rendered, and the file is marked with it", okRun.rendered === 1 && okRun.hosted.length === 1 && okRun.hosted[0].endsWith(`${PU11.logoMarker(logoFile("good"))}.png`) && okRun.done.at(-1)?.status === "succeeded", okRun)
  for (const [label, url] of [["missing from storage", logoFile("gone")], ["not an image", logoFile("garbled")], ["an outside address", "https://cdn.example.test/good.png"]] as const) {
    const held = await slideRun(url)
    check(`FAILING CASE a logo ${label}: held with the gate's message, nothing rendered or marked`, held.rendered === 0 && held.hosted.length === 0 && held.done.at(-1)?.status === "failed" && /can't be read/.test(held.done.at(-1)?.errorMessage ?? ""), held)
  }
  const none = await slideRun(null)
  check("FAILING CASE no logo on file: held with 'Add your logo'", none.rendered === 0 && none.hosted.length === 0 && /Add your logo/.test(none.done.at(-1)?.errorMessage ?? ""), none)
  const midRender = await slideRun(logoFile("good"), true)
  check("FAILING CASE the logo errors during the render: no file, no marker, held", midRender.hosted.length === 0 && midRender.done.at(-1)?.status === "failed" && /can't be read/.test(midRender.done.at(-1)?.errorMessage ?? ""), midRender)
  // The composition itself: its logo image cancels the render on error instead of degrading to a blank panel.
  G.__LV.imgs = []; G.__LV.cancelled = []
  const slideMod = await load("remotion/CarouselSlide.tsx")
  const React = (await import("react")).default
  const { renderToStaticMarkup } = await import("react-dom/server")
  const drawn = await settle<any>(async () => renderToStaticMarkup(React.createElement(slideMod.CarouselSlide, { role: "value", slideIndex: 0, slideCount: 3, kicker: "k", title: "t", body: "b", brand: { logoUrl: logoFile("good"), primaryColor: "#000", accentColor: "#fff" } })))
  const logoImg = G.__LV.imgs.find((i: any) => i.src === logoFile("good"))
  logoImg?.onError?.(new Error("load failed"))
  check("FAILING CASE the slide's logo cancels the render when it cannot load", !!logoImg && G.__LV.cancelled.length === 1 && /can't be read/.test(G.__LV.cancelled[0]), { drawn: drawn.threw, imgs: G.__LV.imgs.length, cancelled: G.__LV.cancelled })
  check("the outside address was never read; the tenant's own bucket was", downloads.length > 0 && downloads.every((d) => d.startsWith(`brokerage-assets/${B}/`)), downloads)
  process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl11

  }

  console.log(`\nwave160-lv-comms-guard: ${passed} passed, ${failed} failed · evidence SIMULATED (in-memory database, no provider)`)
  process.exit(failed ? 1 : 0)
}
void main()
