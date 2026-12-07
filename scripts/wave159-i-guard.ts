#!/usr/bin/env tsx
/**
 * scripts/wave159-i-guard.ts — WAVE 159, lane 159I: a recruit becomes an agent, never a consumer Contact; the platform's own B2B
 * marketing loop is ACTIVE as a permissioned workflow with every real send HELD until it is ready; tenant marketing stays isolated.
 *
 * Drives the REAL entrypoints on scripts/in-memory-supabase.ts:
 *   lib/contact-pipeline/contact-capture.ts captureContact · app/actions/marketing-studio.ts createCampaign · lib/kernel/marketing.ts
 *   createMarketingCampaign · app/api/recruiting/provision-agent POST · lib/recruiting/stale-recruit-reaper.ts eraseExpiredRecruits ·
 *   lib/providers/dispatch.ts dispatchPlatformEmail + smsChannelPurpose · lib/platform/prospect-followup.ts runProspectFollowupSweep ·
 *   lib/platform/platform-marketing-loop.ts (readiness, footer, opt-out, ownership, the live loop) · app/api/unsubscribe POST.
 * Seams (registerHooks, never a patched product file): the service / cookie client → the in-memory world; the raw provider sender
 * (lib/providers/messaging) → a counter; the seat gate and the one provisioner → counters; getAgentContext → counted, no session;
 * server-only / next/cache / next/headers; fetch throws (no network, no provider, no model). The provider seam a platform send
 * rides (deps.send) is a counter. SECRETS_ENCRYPTION_KEY is a TEST key set in this process only (the signed-link seam).
 *
 * Acceptance (DIRECTIVE.md:258): T57 recruit becomes agent, not consumer Contact; T58 active platform content campaign under
 * platform scope; T59 tenant marketing isolation — each POSITIVE and NEGATIVE; extra cases: campaign_purpose, ownership.
 * RED AT BASE: W159I_ROOT=<base tree>. Never writes inside the repo. Ends `N passed, M failed`, WAVE159_I_PASS / _FAIL, BLIND SPOTS.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159I_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── the seams ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
process.env.SECRETS_ENCRYPTION_KEY = "159i159i159i159i159i159i159i159i159i159i159i159i159i159i159i159i" // a TEST key, this process only
delete process.env.SECRETS_ENCRYPTION_KEY_PREVIOUS
process.env.NEXT_PUBLIC_APP_URL = "https://growth.example.test"
for (const k of ["SENDGRID_API_KEY", "SENDGRID_FROM_EMAIL", "VERCEL_ENV", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k]
const G = globalThis as any
G.__I = { mem: null as MemClient | null, rawSent: [] as Row[], ip: "10.159.9.1", agentCtxAsked: 0, seat: [] as Row[], invite: [] as Row[], user: null as string | null }
G.fetch = async () => { throw new Error("no network in the 159I guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes — fatal to nothing */ })

const id = () => randomUUID()
const B = id(), B_OTHER = id(), U_BROKER = id(), U_NEW = id(), AG_NEW = id()
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const OVERRIDE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__I.mem }",
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__I.mem }; export async function createServerClient(){ return globalThis.__I.mem }",
  "lib/providers/messaging/index.ts": "export async function sendEmail(p){ globalThis.__I.rawSent.push(p); return { success: true, provider: 'sendgrid', providerMessageId: 'raw-' + globalThis.__I.rawSent.length } }; export async function sendSMS(p){ globalThis.__I.rawSent.push(p); return { success: false, error: 'no sms in the 159I guard' } }",
  "lib/identity/get-agent-context.ts": "export async function getAgentContext(){ globalThis.__I.agentCtxAsked++; throw new Error('no session in the 159I guard') }",
  "lib/kernel/seat-usage.ts": "export async function seatGate(_s, brokerageId, role){ globalThis.__I.seat.push({ brokerageId, role }); return { allowed: true, reason: 'within_limit', decision: null, message: null, seatCount: 1, tier: 'brokerage' } }",
  "lib/kernel/users.ts": `export async function inviteTenantMember(p){ globalThis.__I.invite.push(p); return { success: true, userId: ${JSON.stringify(U_NEW)}, agentId: ${JSON.stringify(AG_NEW)} } }`,
  "lib/kernel/notification-engine.ts": "export async function processKernelEvent(){ return { success: true } }",
  "lib/kernel/manager-signals.ts": "export async function publishManagerSignal(){ return { success: true } }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map([['x-forwarded-for', globalThis.__I.ip]]) }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    if (ov) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { const f = join(ROOT, p); if (!existsSync(f)) return {}; try { return await import(pathToFileURL(f).href) } catch (e) { console.log(`  · could not load ${p}: ${(e as Error).message.slice(0, 200)}`); return {} } }
const REAL = { warn: console.warn, error: console.error, log: console.log }
const quiet = async <T>(fn: () => Promise<T>): Promise<T> => {
  if (process.env.W159I_DEBUG) return fn()
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = REAL.warn; console.error = REAL.error; console.log = REAL.log }
}
async function drive<T>(fn: () => Promise<T>): Promise<{ r: T | undefined; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
let ipN = 1
const nextIp = () => { G.__I.ip = `10.159.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}` }
const rows = (m: MemClient, t: string) => (m.tables[t] ?? []) as Row[]
/** Plain English: no snake_case key and no UUID reaches a person. */
const CODE_TOKEN = /\b[a-z]+_[a-z0-9_]+\b|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/
const TENANT_TABLES = /^(contacts|leads|agents|users|brokerages|brokerage_settings|transactions|listings|offers|conversations|marketing_campaigns|contact_suppression_list|agent_action_ledger|contact_\w+|lead_\w+)$/

// A fixed clock for every eligibility fixture (never the real clock).
const NOW = new Date("2026-12-04T12:00:00.000Z")
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
const H = 3_600_000, D = 24 * H
const POSTAL = "100 Main Street, Suite 5, Austin, TX 78701"
const ACTIVE_OPT_IN = { marketing_consent: { given: true, key: "platform_marketing_email_opt_in", version: "v1", activation_state: "active", channels: ["email"] } }

async function main() {
  console.log(`  root: ${ROOT}`)
  const POLICY = await load("lib/recruiting/stale-recruit-policy.ts")
  const REAPER = await load("lib/recruiting/stale-recruit-reaper.ts")
  const CAPTURE = await load("lib/contact-pipeline/contact-capture.ts")
  const STUDIO = await load("app/actions/marketing-studio.ts")
  const KMKT = await load("lib/kernel/marketing.ts")
  const PROVISION = await load("app/api/recruiting/provision-agent/route.ts")
  const LOOP = await load("lib/platform/platform-marketing-loop.ts")
  const DISP = await load("lib/providers/dispatch.ts")
  const FOLLOW = await load("lib/platform/prospect-followup.ts")
  const UNSUB = await load("app/api/unsubscribe/route.ts")
  const LINK = await load("lib/kernel/compliance/unsubscribe-link.ts")
  const PROV = await load("lib/platform/platform-providers.ts")
  const CC = await load("lib/kernel/compliance/consent-component.ts")
  const { NextRequest } = await import("next/server")
  const PLATFORM_SCOPE_ID: string = PROV.PLATFORM_SCOPE_ID ?? "00000000-0000-0000-0000-000000000000"

  // ═══ T57 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("T57 — a recruit becomes an agent, never a consumer Contact")
  {
    const J = POLICY.RECRUIT_JOURNEY as Array<{ label: string; next: string }> | undefined
    const step = POLICY.recruitJourneyStep
    check("T57 POSITIVE the journey reads prospect → applicant → screened candidate → approved → agent seat, in plain English",
      !!J && J.length === 6 && typeof step === "function"
      && step({ status: "prospect" })?.label === "Recruit prospect" && step({ status: "contacted" })?.label === "Applicant"
      && step({ status: "interviewing" })?.label === "Screened candidate" && step({ status: "joined", provisioned: false })?.step === 5
      && step({ status: "joined", provisioned: true })?.label === "Agent seat created" && step({ status: "declined" }) === null
      && J.every((s) => !CODE_TOKEN.test(`${s.label} ${s.next}`)), J)

    // the ONE contact writer refuses a recruiting door — driven; nothing written
    const mem = memSupabase({ contacts: [], leads: [], agents: [], users: [] }, { uuidIds: true }); G.__I.mem = mem
    const fx = { notify: async () => {}, welcome: async () => {}, portalInvite: async () => {}, welcomeVideo: async () => {}, enrich: async () => {} }
    const cap = (p: Row) => drive(() => CAPTURE.captureContact({ brokerageId: B, first_name: "Rae", ...p }, { client: mem, effects: fx }))
    const w0 = mem.writes.length
    const rPage = await cap({ source: "recruiting_page" })
    const rType = await cap({ source: "web_form", contact_type: "agent" })
    check("T57 NEGATIVE (red at base) captureContact refuses a recruiting source and an agent-typed person, in plain English, before any write",
      /Contact capture refused: A person being recruited is never added to the customer contact list/.test(rPage.threw ?? "") && /Contact capture refused/.test(rType.threw ?? "")
      && mem.writes.length === w0 && rows(mem, "contacts").length === 0, { rPage: rPage.threw, rType: rType.threw, writes: mem.writes.length - w0 })
    const ctl = await cap({ source: "web_form" })
    check("…POSITIVE CONTROL the same door with a customer source passes the recruit refusal and reaches its next gate (viability)",
      /Contact capture refused/.test(ctl.threw ?? "") === false && /viability failed/.test(ctl.threw ?? ""), ctl.threw)

    // the word "recruit" never makes a customer campaign — both creators, driven
    G.__I.agentCtxAsked = 0
    const sRec = await drive(() => STUDIO.createCampaign({ campaignName: "Join us", campaignType: "recruitment" }))
    const askedAfterRec = G.__I.agentCtxAsked
    const sCtl = await drive(() => STUDIO.createCampaign({ campaignName: "Spring listing", campaignType: "listing" }))
    check("T57 NEGATIVE (red at base) Marketing Studio refuses a recruitment campaign before it asks for a session",
      (sRec.r as Row)?.success === false && /Recruiting is not a customer marketing campaign/.test(String((sRec.r as Row)?.error)) && askedAfterRec === 0, { sRec, askedAfterRec })
    check("…POSITIVE CONTROL a listing campaign passes that check and reaches the session (asked once)", G.__I.agentCtxAsked === 1, { asked: G.__I.agentCtxAsked, sCtl: sCtl.threw ?? sCtl.r })
    const km = memSupabase({ marketing_campaigns: [] }, { uuidIds: true }); G.__I.mem = km
    const ctx = { userId: U_BROKER, brokerageId: B }
    const kRec = await drive(() => KMKT.createMarketingCampaign({ ctx, campaignName: "Recruit agents", campaignType: "recruitment" }))
    const kWrites = km.writes.filter((w) => w.table === "marketing_campaigns").length
    await drive(() => KMKT.createMarketingCampaign({ ctx, campaignName: "Open house push", campaignType: "listing" }))
    check("T57 NEGATIVE (red at base) the kernel campaign creator refuses recruitment and writes nothing",
      (kRec.r as Row)?.success === false && /Recruiting is not a customer marketing campaign/.test(String((kRec.r as Row)?.error)) && kWrites === 0, { kRec, kWrites })
    check("…POSITIVE CONTROL a listing campaign reaches the insert", km.writes.filter((w) => w.table === "marketing_campaigns").length === 1)
    const adOs = code("app/dashboard/marketing/studio/components/ad-os/ad-os-actions.ts")
    const refuseAt = adOs.indexOf("recruitCampaignRefusal(params.campaignType)")
    const tenantAt = adOs.lastIndexOf("requireCallerTenant(", refuseAt), gateAt = adOs.indexOf("runComplianceGate(", refuseAt)
    check("T57 NEGATIVE (red at base) the Ad OS campaign door refuses recruitment after the session tenant and before the compliance gate spends anything (stripped source)",
      refuseAt > 0 && tenantAt > 0 && tenantAt < refuseAt && gateAt > refuseAt && gateAt - refuseAt < 1200, { tenantAt, refuseAt, gateAt })
    const uiRecruit = ["app/dashboard/marketing/studio/components/ad-os/campaign-launcher-panel.tsx", "app/dashboard/marketing/studio/marketing-studio-client.tsx"]
      .filter((f) => /["']recruitment["']/.test(code(f)))
    check(`T57 NEGATIVE (red at base) no campaign picker offers "Recruitment" — ${uiRecruit.length} found`, uiRecruit.length === 0, uiRecruit)
    check("…POSITIVE CONTROL the picker finder sees the option in a specimen", /["']recruitment["']/.test(`{ value: "recruitment", label: "Recruitment" }`))

    // the seat: a License check before the seat gate — the real route, driven
    const R_NOLIC = id(), R_LIC = id()
    const pw = memSupabase({
      users: [{ id: U_BROKER, user_type: "broker", brokerage_id: B, platform_role: null, email: "broker@harbor.test", status: "active" }],
      recruits: [
        { id: R_NOLIC, brokerage_id: B, first_name: "No", last_name: "License", email: "nolicense@x.test", status: "joined", provisioned: false, license_state: null, recruiter_agent_id: null },
        { id: R_LIC, brokerage_id: B, first_name: "Has", last_name: "License", email: "haslicense@x.test", status: "joined", provisioned: false, license_state: "tx", recruiter_agent_id: null },
      ],
      agents: [{ id: AG_NEW, user_id: U_NEW, brokerage_id: B, license_state: null }],
      tenant_transition_log: [], notifications: [], agent_relationships: [], relationship_edges: [], brokerage_settings: [],
    }, { uuidIds: true, stampCreatedAt: true });
    (pw as any).auth = { getUser: async () => ({ data: { user: { id: U_BROKER, email: "broker@harbor.test" } }, error: null }) }
    G.__I.mem = pw
    const provision = (recruitId: string) => drive(async () => {
      const res = await PROVISION.POST(new Request("https://app.example.test/api/recruiting/provision-agent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ recruitId }) }))
      return { status: res.status, body: await res.json().catch(() => null) as Row | null }
    })
    G.__I.seat = []; G.__I.invite = []
    const noLic = await provision(R_NOLIC)
    check("T57 NEGATIVE (red at base) a Joined recruit with no License state on file gets no seat: 422 in plain English, no seat gate, no provisioner",
      (noLic.r as Row)?.status === 422 && /real estate License/.test(String((noLic.r as Row)?.body?.error)) && G.__I.seat.length === 0 && G.__I.invite.length === 0, { noLic, seat: G.__I.seat.length, invite: G.__I.invite.length })
    const lic = await provision(R_LIC)
    check("T57 POSITIVE a Joined recruit with a License state reaches the seat gate and the one provisioner once, as an AGENT, and the checked state (TX) is stamped on the agents row",
      G.__I.seat.length === 1 && G.__I.invite.length === 1 && G.__I.invite[0].userType === "agent" && rows(pw, "agents").find((a) => a.id === AG_NEW)?.license_state === "TX",
      { lic: lic.r ?? lic.threw, seat: G.__I.seat.length, invite: G.__I.invite.length, agent: rows(pw, "agents")[0] })
    const sr = POLICY.recruitSeatReadiness
    check("T57 the seat rule refuses a non-joined, an already-seated, an address-less or a bad-License recruit, and admits a joined one (pure)",
      typeof sr === "function" && !sr({ status: "offer_extended", email: "a@x.test", licenseState: "TX" }).ready && !sr({ status: "joined", provisioned: true, email: "a@x.test", licenseState: "TX" }).ready
      && !sr({ status: "joined", email: "", licenseState: "TX" }).ready && !sr({ status: "joined", email: "a@x.test", licenseState: "Texas" }).ready
      && sr({ status: "joined", email: "a@x.test", licenseState: " fl " }).licenseState === "FL")

    // retention: held with no period, erased in place with one — counted, never a joined person, never another tenant
    const old = ago(400 * D), recent = ago(10 * D)
    const RX = { old: id(), recent: id(), joined: id(), prov: id(), other: id() }
    const person = (rid: string, b: string, status: string, extra: Row = {}) => ({ id: rid, brokerage_id: b, status, provisioned: false, first_name: "Pat", last_name: "Prospect", email: `${rid.slice(0, 6)}@x.test`, phone: "+15125550100", notes: "met at a class", current_brokerage: "Other Realty", license_state: "TX", last_contact_date: old, updated_at: old, ...extra })
    const rw = (settings: Row | null) => {
      const m = memSupabase({
        brokerage_settings: settings ? [{ brokerage_id: B, settings }] : [],
        recruits: [person(RX.old, B, "contacted"), person(RX.recent, B, "prospect", { last_contact_date: recent, updated_at: recent }), person(RX.joined, B, "joined"), person(RX.prov, B, "declined", { provisioned: true }), person(RX.other, B_OTHER, "contacted")],
        raw_recruit_prospects: [{ id: id(), brokerage_id: B, recruit_id: RX.old, raw_data: { name: "Pat" } }, { id: id(), brokerage_id: B, recruit_id: RX.joined, raw_data: {} }],
        business_card_scans: [{ id: id(), brokerage_id: B, recruit_id: RX.old, extracted_data: { name: "Pat Prospect", email: "p@x.test" }, subject_notes: "met at a class" }],
      }, { uuidIds: true }); G.__I.mem = m; return m
    }
    const erase = REAPER.eraseExpiredRecruits
    const heldW = rw(null)
    const held = typeof erase === "function" ? await quiet(() => erase(B, heldW, { now: NOW })) : null
    check("T57 RETENTION HELD (absent at base) with no period set, nothing is erased and the job says it is held",
      held?.state === "held_no_period" && held?.erased === 0 && heldW.writes.length === 0, held)
    const ranW = rw({ recruit_retention_months: 12 })
    const ran = typeof erase === "function" ? await quiet(() => erase(B, ranW, { now: NOW })) : null
    const R = (rid: string) => rows(ranW, "recruits").find((r) => r.id === rid) ?? {}
    check("T57 RETENTION POSITIVE (absent at base) with a 12-month period, the stale applicant's personal details are erased in place, its scraped source rows deleted and its card text cleared — counted",
      ran?.state === "ran" && ran?.erased === 1 && R(RX.old).first_name === null && R(RX.old).email === null && R(RX.old).phone === null && R(RX.old).notes === null
      && !rows(ranW, "raw_recruit_prospects").some((r) => r.recruit_id === RX.old) && JSON.stringify(rows(ranW, "business_card_scans")[0]?.extracted_data) === "{}", { ran, old: R(RX.old) })
    check("T57 RETENTION NEGATIVE a recent applicant, a joined person, a seated person and another tenant's recruit are untouched",
      R(RX.recent).first_name === "Pat" && R(RX.joined).first_name === "Pat" && R(RX.prov).first_name === "Pat" && R(RX.other).first_name === "Pat"
      && rows(ranW, "raw_recruit_prospects").some((r) => r.recruit_id === RX.joined))
    check("T57 RETENTION rides the Recruiting Manager's existing reaper call (no new cron): reapStaleRecruits runs the erase and reports it as reaped",
      /result\.retention = await eraseExpiredRecruits\(brokerageId, svc/.test(code("lib/recruiting/stale-recruit-reaper.ts")) && /reapStaleRecruits\(b, svc\)/.test(code("lib/intelligence/reaper-net.ts")))

    // the recruiting privacy link points at the recruiting notice
    const href = CC.RECRUITING_PRIVACY_NOTICE_HREF
    const rc = code("app/recruiting/[brokerageSlug]/recruiting-client.tsx")
    const page = code("app/privacy/request/page.tsx")
    check("T57 NOTICE (red at base) the recruiting page links the RECRUITING notice — the consent box and the footer — and the notice page has its own anchor beside the consumer one",
      href === "/privacy/request?notice=recruiting#recruiting-notice" && /noticeHref=\{RECRUITING_PRIVACY_NOTICE_HREF\}/.test(rc) && /href=\{RECRUITING_PRIVACY_NOTICE_HREF\}/.test(rc)
      && /noticeHref\?: string/.test(code("app/components/forms/ConsentBoxes.tsx")) && (page.match(/id="recruiting-notice"/g) ?? []).length === 1 && (page.match(/id="notice"/g) ?? []).length === 1, href)
  }

  // ═══ T58 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("T58 — the platform's own marketing loop is ACTIVE under platform scope, every real send HELD until ready")
  const readyFacts = { optInWording: "active", privacyNotice: "active", postalAddress: POSTAL, senderKeyConfigured: true, senderAddressUsable: true, appUrl: "https://growth.example.test", vercelEnv: "production", unsubscribeSignable: true }
  const READY = typeof LOOP.platformReadinessFrom === "function" ? LOOP.platformReadinessFrom(readyFacts) : null
  const HELD = typeof LOOP.platformReadinessFrom === "function" ? LOOP.platformReadinessFrom({ ...readyFacts, postalAddress: null }) : null
  {
    const each = (["opt_in_wording", "privacy_notice", "postal_address", "sender", "deployment", "unsubscribe"] as const)
    const breaks: Record<string, Row> = { opt_in_wording: { optInWording: "held" }, privacy_notice: { privacyNotice: "pending" }, postal_address: { postalAddress: null }, sender: { senderKeyConfigured: false }, deployment: { appUrl: "http://localhost:3000" }, unsubscribe: { unsubscribeSignable: false } }
    const oneMissing = typeof LOOP.platformReadinessFrom === "function" ? each.map((k) => { const v = LOOP.platformReadinessFrom({ ...readyFacts, ...breaks[k] }); return !v.ready && v.checks.filter((c: Row) => !c.ok).map((c: Row) => c.key).join() === k }) : []
    check("T58 READINESS POSITIVE (absent at base) with opt-in wording, notice, postal address, sender, deployment and signing key all ready, sends may go",
      READY?.ready === true && READY.checks.length === 6 && READY.summary === "Ready to send.")
    check("T58 READINESS NEGATIVE each single missing item holds every send and is named", oneMissing.length === 6 && oneMissing.every(Boolean), oneMissing)
    check("T58 READINESS NEGATIVE a preview deployment is not the production site", typeof LOOP.platformReadinessFrom === "function" && !LOOP.platformReadinessFrom({ ...readyFacts, vercelEnv: "preview" }).ready)
    const today = memSupabase({ platform_contract_templates: [], platform_settings: [{ id: id(), product_brand: { name: "VIP Agents" } }] }, { uuidIds: true }); G.__I.mem = today
    const live = typeof LOOP.resolvePlatformSendReadiness === "function" ? await quiet(() => LOOP.resolvePlatformSendReadiness(today, { env: {} })) : null
    check("T58 TODAY the live checklist HOLDS: the opt-in wording awaits approval, no approved notice is live, no postal address, no sender — said in English",
      live?.ready === false && ["opt_in_wording", "privacy_notice", "postal_address", "sender"].every((k) => live.checks.find((c: Row) => c.key === k)?.ok === false)
      && /^Real sends are held until: /.test(live.summary) && !CODE_TOKEN.test(`${live.summary} ${live.checks.map((c: Row) => `${c.label} ${c.detail}`).join(" ")}`), live)
  }

  // the sweep, end to end, HELD (the live readiness — no sender configured)
  const prospectsWorld = () => {
    const P = { NEW: id(), SCRAPE: id(), OUT: id(), SUPP: id(), QUIET: id(), QUIET_OPT: id(), REPLIED: id() }
    const pr = (pid: string, status: string, email: string, extra: Row = {}) => ({ id: pid, name: `Pat ${email.split("@")[0]}`, email, company: "Harbor Realty", role_interest: "broker_owner", source: "website", status, created_at: ago(2 * H), last_followup_at: null, followup_count: 0, details: {}, ...extra })
    const m = memSupabase({
      platform_settings: [{ id: id(), product_brand: { name: "VIP Agents", postalAddress: POSTAL } }],
      platform_prospects: [
        pr(P.NEW, "new", "new@biz.test"),
        pr(P.SCRAPE, "new", "scraped@biz.test", { source: "recruit_scrape_unclaimed_territory" }),
        pr(P.OUT, "new", "left@biz.test", { details: { marketing_opt_out: { at: ago(D), source: "email_footer", scope: "platform_marketing" } } }),
        pr(P.SUPP, "new", "blocked@biz.test"),
        pr(P.QUIET, "contacted", "quiet@biz.test", { followup_count: 1, last_followup_at: ago(4 * D), created_at: ago(5 * D) }),
        pr(P.QUIET_OPT, "contacted", "optin@biz.test", { followup_count: 1, last_followup_at: ago(4 * D), created_at: ago(5 * D), details: ACTIVE_OPT_IN }),
        pr(P.REPLIED, "new", "wrote@biz.test", { details: { last_inbound_at: ago(H) } }),
      ],
      platform_suppression_list: [{ id: id(), email: "blocked@biz.test", phone_digits: null }],
      superadmin_audit_log: [], platform_reception_calls: [], platform_contract_templates: [], notifications: [],
      contacts: [{ id: id(), contact_id: id(), brokerage_id: B, email: "left@biz.test", first_name: "Pat" }], contact_suppression_list: [],
    }, { uuidIds: true, stampCreatedAt: true })
    G.__I.mem = m
    return { m, P }
  }
  const arbiterCalls: Row[] = []
  const arbitrate = async (a: Row) => { arbiterCalls.push(a); const replied = !!a.facts?.repliedSinceLastTouch; return { action: replied ? "notify_staff" : "send_now", decision: null, skippedReason: replied ? "they wrote back" : null } }
  const staffBells: Row[] = []
  const notifyStaff = async (n: Row) => { staffBells.push(n); return 1 }
  const providerCalls: Row[] = []
  const send = async (p: Row) => { providerCalls.push(p); return { success: true, provider: "sendgrid", providerMessageId: `pm-${providerCalls.length}` } }
  {
    const { m, P } = prospectsWorld()
    arbiterCalls.length = 0; staffBells.length = 0; providerCalls.length = 0; G.__I.rawSent = []
    const sweep = await drive(() => FOLLOW.runProspectFollowupSweep(m, { arbitrate, notifyStaff, send, now: NOW }))
    const s = (sweep.r ?? {}) as Row
    const row = (pid: string) => rows(m, "platform_prospects").find((r) => r.id === pid) ?? {}
    const heldRows = rows(m, "superadmin_audit_log").filter((r) => r.action === "platform_marketing.sends_held")
    check("T58 NEGATIVE (red at base) while sending is not ready the sweep sends NOTHING — no provider call, no raw sender, no model call — and stamps nothing",
      !sweep.threw && providerCalls.length === 0 && G.__I.rawSent.length === 0 && arbiterCalls.length === 0 && s.introsSent === 0 && s.nudgesSent === 0
      && row(P.NEW).status === "new" && row(P.NEW).followup_count === 0 && row(P.QUIET_OPT).followup_count === 1, { s, threw: sweep.threw, provider: providerCalls.length, raw: G.__I.rawSent.length, arbiter: arbiterCalls.length })
    check("T58 POSITIVE …the loop is still ACTIVE: the two eligible touches are counted as held, ONE row says what is missing in English, and a prospect who wrote back is handed to platform staff",
      s.heldUntilReady === 2 && heldRows.length === 1 && heldRows[0].details?.held === 2 && (heldRows[0].details?.missing ?? []).some((x: Row) => x.key === "sender")
      && /^Real sends are held until: /.test(String(heldRows[0].details?.summary)) && s.staffHandoffs === 1 && staffBells.length === 1 && !!row(P.REPLIED).details?.human_handoff, { s, heldRows })
    check("T58 the platform's own lists hold before anything else: the suppressed address, the unsubscribed person, the scraped prospect (did not ask) and the nudge with no opt-in are skipped",
      s.suppressedSkipped === 1 && s.optedOutSkipped === 1 && s.awaitingOptIn === 2, s)
    const view = typeof LOOP.loadPlatformMarketingLoop === "function" ? await quiet(() => LOOP.loadPlatformMarketingLoop(m, new Date())) : null
    const shown = view ? [...view.stages.flatMap((x: Row) => [x.label, x.detail, x.owner]), view.readiness.summary, ...view.readiness.checks.flatMap((c: Row) => [c.label, c.detail]), ...view.campaigns.flatMap((c: Row) => [c.name, c.stage, c.owner ?? "", c.problem ?? ""])].join(" | ") : ""
    check("T58 POSITIVE (absent at base) the growth board's loop shows plan → asset → review → send / publish → receipt → lead intake → sales follow-up, each with an owner, the hold, and this week's held run",
      !!view && view.stages.map((x: Row) => x.key).join() === "plan,asset,review,publish,receipt,intake,followup" && view.stages.every((x: Row) => String(x.owner).length > 3)
      && view.readiness.ready === false && view.heldSendsThisWeek === 1 && view.campaigns.every((c: Row) => c.ok), view ? { stages: view.stages.map((x: Row) => `${x.key}:${x.count}:${x.owner}`), held: view.heldSendsThisWeek } : null)
    check("T58 PLAIN ENGLISH everything the loop card shows carries no code key and no id", !!view && !CODE_TOKEN.test(shown), shown.match(CODE_TOKEN)?.[0])
    check("…POSITIVE CONTROL the code-token finder sees a key and an id in specimens", CODE_TOKEN.test("held: platform_send_held") && CODE_TOKEN.test(`id ${id()}`) && !CODE_TOKEN.test("Real sends are held until: the platform sending address and email key."))
    const gp = code("app/dashboard/superadmin/growth/page.tsx")
    check("T58 the growth board renders the loop card, read with the service client only AFTER the platform marketing gate",
      /<PlatformMarketingLoopCard loop=\{loop\} \/>/.test(gp) && gp.indexOf('platformStaffCan(role, "marketing")') > 0 && gp.indexOf("readPlatformLoop(),") > gp.indexOf('platformStaffCan(role, "marketing")') && /loadPlatformMarketingLoop\(createServiceClient\(\)\)/.test(gp))
  }

  // the sweep, end to end, READY — every touch through the one dispatcher's platform scope
  {
    const { m, P } = prospectsWorld()
    arbiterCalls.length = 0; staffBells.length = 0; providerCalls.length = 0; G.__I.rawSent = []
    const sweep = await drive(() => FOLLOW.runProspectFollowupSweep(m, { arbitrate, notifyStaff, send, readiness: READY, now: NOW }))
    const s = (sweep.r ?? {}) as Row
    const row = (pid: string) => rows(m, "platform_prospects").find((r) => r.id === pid) ?? {}
    const intro = providerCalls.find((c) => c.to === "new@biz.test"), nudge = providerCalls.find((c) => c.to === "optin@biz.test")
    const linkOf = (c: Row | undefined) => { const mt = /\/api\/unsubscribe\?s=([^&>]+)&channel=email>/.exec(String(c?.headers?.["List-Unsubscribe"] ?? "")); return mt && typeof LINK.verifyUnsubscribeLink === "function" ? LINK.verifyUnsubscribeLink(decodeURIComponent(mt[1])) : null }
    check("T58 POSITIVE (absent at base) once ready, the intro and the one nudge go out through the platform scope of the one dispatcher — the person who asked and the person who opted in — and are stamped",
      !sweep.threw && s.introsSent === 1 && s.nudgesSent === 1 && providerCalls.length === 2 && G.__I.rawSent.length === 0 && row(P.NEW).status === "contacted" && row(P.NEW).followup_count === 1 && row(P.QUIET_OPT).followup_count === 2,
      { s, threw: sweep.threw, to: providerCalls.map((c) => c.to), raw: G.__I.rawSent.length })
    check("T58 FOOTER every platform email carries the company's name and postal address, a no-login unsubscribe link and RFC 8058 one-click — signed for the PLATFORM scope and this prospect",
      [intro, nudge].every((c) => !!c && String(c.html).includes(POSTAL) && /Unsubscribe from VIP Agents marketing email/.test(String(c.html)) && c.headers?.["List-Unsubscribe-Post"] === "List-Unsubscribe=One-Click")
      && linkOf(intro)?.kind === "p" && linkOf(intro)?.brokerageId === PLATFORM_SCOPE_ID && linkOf(intro)?.id === P.NEW, { intro: intro?.headers, claim: linkOf(intro) })
    check("T58 an intro to a person with no recorded opt-in is labelled Advertisement; the nudge to a person who opted in on approved wording is not",
      /Advertisement/.test(String(intro?.html)) && !/Advertisement/.test(String(nudge?.html)))
    check("T58 the scraped prospect (found, never asked) gets no automated email even when ready; the prospect who wrote back goes to a person, not the model's send",
      !providerCalls.some((c) => c.to === "scraped@biz.test" || c.to === "wrote@biz.test") && s.staffHandoffs === 1 && arbiterCalls.length === 3, { arbiter: arbiterCalls.length, s })
    const receipts = rows(m, "superadmin_audit_log").filter((r) => r.action === "platform_marketing.email_sent")
    check("T58 RECEIPT each accepted send leaves evidence on the platform's own door: the provider message id, the kind and the platform cost estimate",
      receipts.length === 2 && receipts.every((r) => /^pm-\d$/.test(String(r.details?.provider_message_id)) && typeof r.details?.estimated_cost_usd === "number" && ["prospect_intro", "prospect_nudge"].includes(r.details?.kind)), receipts.map((r) => r.details))
    const failing = prospectsWorld()
    const failSend = async () => ({ success: false, error: "provider down" })
    const fs = await drive(() => FOLLOW.runProspectFollowupSweep(failing.m, { arbitrate, notifyStaff, send: failSend, readiness: READY, now: NOW }))
    check("T58 HONESTY a failed send changes nothing (still new, retried next run — never a fake contacted stamp)",
      (fs.r as Row)?.sendFailures === 2 && rows(failing.m, "platform_prospects").find((r) => r.id === failing.P.NEW)?.status === "new", fs.r ?? fs.threw)
    const pf = code("lib/platform/prospect-followup.ts")
    check("T58 NEGATIVE (red at base) the follow-up ladder no longer touches the raw provider sender (stripped source)", !/@\/lib\/providers\/messaging/.test(pf) && !/\bsendEmail\b/.test(pf) && /dispatchPlatformEmail\(/.test(pf))
    check("…POSITIVE CONTROL the raw-sender finder sees the shape it was written for", /@\/lib\/providers\/messaging/.test(`const { sendEmail } = await import("@/lib/providers/messaging")`))
    check("T58 the egress allowlist no longer lists the ladder (the reviewed surface only shrinks)", !/"lib\/platform\/prospect-followup\.ts":/.test(code("scripts/egress-send-guard-simulator.ts")))
  }

  // the dispatcher's platform scope, gate by gate
  {
    const dw = (brand: Row = { name: "VIP Agents", postalAddress: POSTAL }) => {
      const P1 = id()
      const m = memSupabase({
        platform_settings: [{ id: id(), product_brand: brand }],
        platform_prospects: [{ id: P1, email: "pat@biz.test", source: "website", status: "new", details: {} }],
        platform_suppression_list: [], superadmin_audit_log: [],
      }, { uuidIds: true, stampCreatedAt: true })
      G.__I.mem = m
      const seen = new Set<string>()
      return { m, P1, seen, client: { from: (t: string) => { seen.add(t); return m.from(t) } } }
    }
    const dpe = DISP.dispatchPlatformEmail
    const go = async (w: ReturnType<typeof dw>, p: Row, readiness: unknown = READY) => {
      providerCalls.length = 0
      return typeof dpe === "function" ? quiet(() => dpe({ to: "pat@biz.test", subject: "About the platform", text: "Hello Pat,\n\nHere is what we do.", kind: "prospect_intro", prospectId: w.P1, systemSource: "guard_159i", ...p }, { client: w.client, send, readiness })) : { success: false, error: "dispatchPlatformEmail is absent" }
    }
    const w1 = dw()
    const held = await go(w1, {}, HELD) as Row
    check("T58 NEGATIVE (absent at base) the dispatcher HOLDS a platform send when readiness is not met: no provider call, said in English",
      held.success === false && held.held === true && /^Held, not sent: Real sends are held until: company postal address/.test(String(held.error)) && providerCalls.length === 0, held)
    const ok = await go(w1, {}) as Row
    check("T58 POSITIVE …and sends it once ready (one provider call, the receipt recorded)", ok.success === true && providerCalls.length === 1 && rows(w1.m, "superadmin_audit_log").some((r) => r.action === "platform_marketing.email_sent"), ok)
    const w2 = dw({ name: "VIP Agents" })
    const noPostal = await go(w2, {}) as Row
    check("T58 FOOTER NEGATIVE a footer with no postal address is refused even when the checklist was passed in as ready", noPostal.success === false && noPostal.providerKey === "marketing_footer_gate" && providerCalls.length === 0, noPostal)
    const wrongKind = await go(w1, { kind: "tenant_newsletter" }) as Row
    const wrongTo = await go(w1, { to: "someone-else@biz.test" }) as Row
    const unsafe = await go(w1, { text: "Try it risk-free today." }) as Row
    check("T58 NEGATIVE an unregistered kind, an address that is not the prospect's, and risky wording are each refused before the provider",
      wrongKind.providerKey === "platform_send_kind" && wrongTo.providerKey === "platform_recipient" && unsafe.providerKey === "content_safety_gate" && providerCalls.length === 0, { wrongKind, wrongTo, unsafe })
    const w3 = dw(); rows(w3.m, "platform_suppression_list").push({ id: id(), email: "pat@biz.test", phone_digits: null })
    const supp = await go(w3, {}) as Row
    check("T58 NEGATIVE the platform suppression list stops it", supp.providerKey === "platform_suppression_gate" && providerCalls.length === 0, supp)

    // ═══ T59 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
    section("T59 — tenant marketing isolation: the platform's keys, billing, list and opt-out stay the platform's")
    const w4 = dw()
    const sent = await go(w4, {}) as Row
    const wire = providerCalls[0] ?? {}
    check("T59 POSITIVE (absent at base) a platform send passes NO tenant id to the provider (the platform's own env sender) and reads only platform tables",
      sent.success === true && !("brokerageId" in wire) && [...w4.seen].every((t) => !TENANT_TABLES.test(t)) && w4.seen.has("platform_prospects") && w4.seen.has("platform_suppression_list"), { keys: Object.keys(wire), read: [...w4.seen] })
    check("…POSITIVE CONTROL the tenant-table finder sees a tenant table and passes a platform one", TENANT_TABLES.test("contacts") && TENANT_TABLES.test("contact_suppression_list") && !TENANT_TABLES.test("platform_prospects"))
    const loopTables = [...code("lib/platform/platform-marketing-loop.ts").matchAll(/\.from\(\s*["']([a-z_]+)["']\s*\)/g)].map((x) => x[1])
    check(`T59 the loop module reads and writes no tenant table — ${[...new Set(loopTables)].join(", ") || "none"}`, loopTables.length > 0 && loopTables.every((t) => !TENANT_TABLES.test(t)), loopTables)

    // the platform opt-out: its own row only
    const { m, P } = prospectsWorld()
    const before = { platformList: rows(m, "platform_suppression_list").length, tenantList: rows(m, "contact_suppression_list").length }
    const w0 = m.writes.length
    const out = typeof LOOP.recordPlatformMarketingOptOut === "function" ? await quiet(() => LOOP.recordPlatformMarketingOptOut(m, P.NEW, { oneClick: true, now: NOW })) : null
    const touched = [...new Set(m.writes.slice(w0).map((w) => w.table))].sort()
    check("T59 NEGATIVE (absent at base) the platform opt-out writes only the platform's own prospect row and its evidence — never the cross-tenant list, never a tenant's list",
      (out as Row)?.ok === true && touched.join() === "platform_prospects,superadmin_audit_log" && rows(m, "platform_suppression_list").length === before.platformList && rows(m, "contact_suppression_list").length === before.tenantList
      && rows(m, "platform_prospects").find((r) => r.id === P.NEW)?.details?.marketing_opt_out?.scope === "platform_marketing", { out, touched })
    // the route: a verified kind-p link from the email; a kind-p claim naming a tenant is forged
    const post = (signed: string) => { nextIp(); return new NextRequest(`https://growth.example.test/api/unsubscribe?s=${encodeURIComponent(signed)}&channel=email`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ "List-Unsubscribe": "One-Click" }).toString() }) }
    const call = async (signed: string) => { const res = await quiet(() => UNSUB.POST(post(signed))) as Response; return { status: res.status, body: await res.json().catch(() => null) } }
    const sign = (b: string, pid: string) => typeof LINK.signUnsubscribeLink === "function" ? LINK.signUnsubscribeLink({ brokerageId: b, kind: "p", id: pid }) : ""
    const rw = prospectsWorld()
    const okRoute = await call(sign(PLATFORM_SCOPE_ID, rw.P.QUIET))
    check("T59 POSITIVE (red at base) the one-click unsubscribe in a platform email works with no login and records the platform opt-out on that prospect",
      okRoute.status === 200 && !!rows(rw.m, "platform_prospects").find((r) => r.id === rw.P.QUIET)?.details?.marketing_opt_out?.at, okRoute)
    const wr = rw.m.writes.length
    const forged = await call(sign(B, rw.P.NEW))
    const garbage = await call("not-a-link.at-all")
    check("T59 NEGATIVE a kind-p link signed for a TENANT is refused exactly like a broken link, and writes nothing",
      forged.status === garbage.status && JSON.stringify(forged.body) === JSON.stringify(garbage.body) && rw.m.writes.length === wr && !rows(rw.m, "platform_prospects").find((r) => r.id === rw.P.NEW)?.details?.marketing_opt_out, { forged, garbage })
    const afterOut = await quiet(() => typeof dpe === "function" ? dpe({ to: "quiet@biz.test", subject: "x", text: "y", kind: "prospect_intro", prospectId: rw.P.QUIET, systemSource: "guard_159i" }, { client: rw.m, send, readiness: READY }) : { success: false }) as Row
    check("T59 the opt-out binds: the next platform email to that person is refused", afterOut.success === false && afterOut.providerKey === "platform_marketing_opt_out", afterOut)
  }

  // ═══ CAMPAIGN PURPOSE ════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("CAMPAIGN PURPOSE — lifetime touches, review requests and property alerts meet the real consent gate; transactional stays apart")
  {
    const scp = DISP.smsChannelPurpose
    check("PURPOSE NEGATIVE (red at base) a thank-you note (system source thank_you_note) that states 'conversation' is still judged as a CAMPAIGN text (lifetime touch)",
      typeof scp === "function" && scp({ channelPurpose: "conversation", systemSource: "thank_you_note" }) === "campaign" && scp({ channelPurpose: "update", campaignPurpose: "review_request" }) === "campaign", typeof scp === "function" ? scp({ channelPurpose: "conversation", systemSource: "thank_you_note" }) : null)
    check("PURPOSE POSITIVE an untyped send keeps its stated purpose; an unstated one is a campaign (157R.1 holds)",
      typeof scp === "function" && scp({ channelPurpose: "conversation", systemSource: "inbox_reply" }) === "conversation" && scp({ systemSource: "inbox_reply" }) === "campaign" && scp({ channelPurpose: "update" }) === "update" && scp({ channelPurpose: "transactional", systemSource: "showing_reminder" }) === "transactional")
    const sms = code("lib/providers/dispatch.ts")
    check("PURPOSE the SMS consent-purpose gate asks smsChannelPurpose(params), and asks the rule's consent purpose for a typed campaign",
      /smsChannelPurpose\(params\) === "campaign"/.test(sms) && /CAMPAIGN_PURPOSE_RULES\[purposeRule\]\.consentPurpose/.test(sms))
    const SENDERS: Array<[string, string]> = [["app/actions/reputation-kernel.ts", "lifetime_touchpoint"], ["app/actions/instant-property-alerts.ts", "property_alert"]]
    const stating = SENDERS.filter(([f, p]) => new RegExp(`campaignPurpose:\\s*"${p}"`).test(code(f)))
    const labelled = SENDERS.flatMap(([f]) => raw(f).split("\n").filter((l) => /channelPurpose:/.test(l) && /PENDING COUNSEL/.test(l)).map(() => f))
    check(`PURPOSE NEGATIVE (red at base) the thank-you text and the first-look text STATE their campaign purpose — ${stating.length}/2 — and carry no "(PENDING COUNSEL)" label — ${labelled.length} found`, stating.length === 2 && labelled.length === 0, { stating, labelled })
    check("…POSITIVE CONTROL the label finder still sees the label on a send this lane did not own (AI ISA outreach)",
      raw("app/actions/ai-isa/engage-contact.ts").split("\n").some((l) => /channelPurpose:/.test(l) && /PENDING COUNSEL/.test(l)))
    check("PURPOSE the platform's own send is commercial and separate from tenant transactional mail: every platform kind is commercial, and a transactional kind does not exist on the platform scope",
      !!LOOP.PLATFORM_SEND_KIND_RULES && Object.values(LOOP.PLATFORM_SEND_KIND_RULES as Record<string, Row>).every((r) => r.commercial === true) && typeof LOOP.isPlatformSendKind === "function" && !LOOP.isPlatformSendKind("transactional"))
  }

  // ═══ OWNERSHIP ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("OWNERSHIP — every active platform campaign has one owner and one next trigger; an orphan is visible")
  {
    const own = LOOP.platformCampaignOwnership
    const live = typeof own === "function" ? own(NOW) as Row[] : []
    check("OWNERSHIP POSITIVE (absent at base) the follow-up emails (Data Steward, next 15:00 UTC today) and the weekly content (Campaign Orchestrator, next Monday 13:00 UTC) each have one owner and one next run",
      live.length === 2 && live.every((c) => c.ok && !!c.owner && !!c.nextTriggerAt)
      && live.find((c) => c.key === "prospect_followup")?.nextTriggerAt === "2026-12-04T15:00:00.000Z" && live.find((c) => c.key === "weekly_product_content")?.nextTriggerAt === "2026-12-07T13:00:00.000Z"
      && live.find((c) => c.key === "prospect_followup")?.owner === "Data Steward", live)
    const camp = [{ key: "k", name: "A campaign", cronPath: "/api/cron/x", stage: "Plan" }]
    const reg = (entries: Row[]) => typeof own === "function" ? own(NOW, entries, { "/api/cron/x": "data_steward" }, camp)[0] : null
    const unowned = typeof own === "function" ? own(NOW, [{ path: "/api/cron/x", schedule: "0 9 * * *" }], {}, camp)[0] : null
    check("OWNERSHIP NEGATIVE an unscheduled, a twice-scheduled, an unowned and a never-due campaign are each reported in plain English, never silently OK",
      reg([])?.problem === "Its schedule is not registered, so it never runs." && reg([{ path: "/api/cron/x", schedule: "0 9 * * *" }, { path: "/api/cron/x", schedule: "0 10 * * *" }])?.problem === "It is scheduled more than once."
      && unowned?.problem === "No manager owns it." && reg([{ path: "/api/cron/x", schedule: "0 0 31 2 *" }])?.problem === "Its schedule never comes due." && reg([{ path: "/api/cron/x", schedule: "0 9 * * *" }])?.ok === true,
      { none: reg([]), unowned })
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_I_PASS" : "WAVE159_I_FAIL")
  if (failed) console.log(`  failing: ${fails.join(" | ").slice(0, 1500)}`)
  console.log(`BLIND SPOTS:
  · The live database is not touched: tables, CHECKs and RLS are the in-memory fake's. marketing_campaigns.campaign_type's live CHECK
    (ad, direct_mail, listing_bundle, newsletter, omni, podcast, seo, social, video) also refuses listing / brand / event / seasonal —
    the kernel insert this guard counts would be refused live (pre-existing; reported cross-lane).
  · The Ad OS door's refusal is checked by its position in stripped source, not driven (it needs a session).
  · The provisioning route is driven up to the stamp on the agents row; what follows (relationship edges, signals, the transition row)
    is wave156-k-guard's to drive.
  · Retention erases text on recruits / business_card_scans and deletes raw_recruit_prospects; a scanned card IMAGE (raw_image_url and
    its storage object) is not removed. No brokerage can set the period from the product yet (the recruiting ROI actions file is held).
  · The readiness checklist trusts the activation states the two legal reads return; an approval recorded in the database is not forged
    here. The growth card is checked by source, not rendered.
  · Tenant campaign ownership is the existing stuck-campaign reaper's (campaign_orchestrator); this guard covers the platform campaigns.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_I_FAIL"); process.exit(1) })
