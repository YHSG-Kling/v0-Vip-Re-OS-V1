#!/usr/bin/env tsx
/**
 * scripts/wave159-qc2-guard.ts — WAVE 159 · ROUND QZ · LANE QC2: WEBSITE AND TELEPHONE (Settings → Website and telephone,
 * app/settings/phone/page.tsx). Gate QZ08: "Tenant / agent / team / office website and telephone provisioning and
 * status / ownership, domain proof and no unintended spend." Owner, verbatim: "an area for their website that gets created when
 * they purchase the subscription and numbers. their users (agents or team leads) get websites and number options and each
 * branch location too."
 *
 * DRIVES THE REAL PRODUCT DOORS over the in-memory database (scripts/in-memory-supabase.ts), loaded from W159QC2_ROOT (default:
 * this tree), so the same file run against the pre-round tree shows which cases were red there:
 *   §1 provisioning — lib/kernel/tenant-creation.ts createTenantCore: the presence plan recorded at subscription (website live,
 *      main number PENDING with its owner and spend, office / team lines), nothing bought, no provider called.
 *   §2 the board — app/actions/settings/public-site-links.ts getWebsiteTelephoneBoardAction: every owner (brokerage, office, team,
 *      agent) with its website, number and domain, state, next step, step owner by NAME; reach by the viewer's hierarchy.
 *   §3 no unintended spend — app/actions/phone-provisioning.ts setTelephoneSpendCapAction / getPhoneAllowanceStatusAction /
 *      purchaseBrokerageNumberAction over lib/voice/number-provisioning.ts provisionNumber and a COUNTED Twilio seam.
 *   §4 owner packet m1495 (office numbers) — the board, the request and the purchase door on today's schema and on the post-packet
 *      schema (the register rows in docs/operations/WAVE159-OWNER-SQL-PACKETS.md name these assertion ids).
 *   §5 requests and websites — requestPresenceNumberAction / createPresenceWebsiteAction.
 *   §6 domain proof — app/actions/custom-domains.ts requestPresenceDomainAction / checkPresenceDomainProofAction over a stubbed
 *      node:dns (the real lib/platform/custom-domains.ts proveDomainOwnership runs; only the resolver's answer is the fixture's).
 *   §7 wiring (source rules on stripped source, each with a positive control).
 * Dates come from the run (no calendar fixture judged against the clock); ids are fixed and uuid-shaped. Nothing is written inside
 * the repository (W159QC2_DUMP, when set, must point outside it — the renderer reads the board views from there).
 */
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { randomUUID } from "node:crypto"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159QC2_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const stripped = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? stripComments(readFileSync(p, "utf8")) : "" }
const code = (f: string): string => blankStrings(stripped(f))

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__QC2 = {
  db: null as MemClient | null, user: null as { id: string; email: string | null } | null, fetches: 0,
  twilio: { calls: [] as string[], purchases: [] as string[] },
  /** The DNS answer for a TXT lookup (the fixture's resolver; the real proof code reads it). */
  dns: async (_host: string): Promise<string[][]> => { const e: any = new Error("queryTxt ENOTFOUND"); e.code = "ENOTFOUND"; throw e },
  dnsAsked: [] as string[],
}
G.__QC2.twilioCall = async (name: string, args: unknown[]) => {
  G.__QC2.twilio.calls.push(name)
  if (name === "purchaseIncomingPhoneNumber") {
    G.__QC2.twilio.purchases.push(String(args[1]))
    return { ok: true, status: 201, data: { sid: `PN${String(G.__QC2.twilio.purchases.length).padStart(32, "0")}` }, error: null }
  }
  if (name === "searchAvailableLocalNumbers" || name === "searchAvailableTollFreeNumbers") return { ok: true, status: 200, data: [], error: null }
  return { ok: false, status: 503, data: null, error: "SIMULATED provider seam — no Twilio call is made by this guard" }
}
const S = "globalThis.__QC2"
const exportedFunctions = (rel: string): string[] => {
  const p = join(ROOT, rel)
  const src = existsSync(p) ? stripComments(readFileSync(p, "utf8")) : ""
  return [...new Set([...src.matchAll(/^export\s+(?:async\s+)?function\s+(\w+)/gm)].map((m) => m[1]))]
}
// THE COUNTED TWILIO SEAM: every function the real adapter exports, each one counted; only a purchase "succeeds".
const TWILIO_STUB = exportedFunctions("lib/providers/twilio/client.ts").map((n) => `export const ${n} = async (...a) => ${S}.twilioCall(${JSON.stringify(n)}, a)`).join("\n")
const TENANCY_OVERRIDES: Record<string, string> = {
  resolveTenantTwilioCreds: `async () => ({ accountSid: "AC_SIMULATED", authToken: "SIMULATED", tier: "subaccount" })`,
  ensureTenantSubaccount: `async () => ({ ok: false, notConfigured: true, error: "SIMULATED: no master credentials" })`,
  rollupVoiceUsage: `() => ({ minutes: 0, calls: 0 })`,
}
const TENANCY_STUB = exportedFunctions("lib/voice/twilio-tenancy.ts").map((n) => `export const ${n} = ${TENANCY_OVERRIDES[n] ?? "async () => null"}`).join("\n")
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/navigation": "export function redirect(u){ throw new Error('NEXT_REDIRECT ' + u) }; export function notFound(){ throw new Error('NEXT_NOT_FOUND') }; export function useRouter(){ return { refresh(){}, push(){}, replace(){} } }; export function usePathname(){ return '/' }; export function useSearchParams(){ return new URLSearchParams() }",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db }; export { createClient as createServerClient }`,
  "@/lib/providers/twilio/client": TWILIO_STUB,
  "@/lib/voice/twilio-tenancy": TENANCY_STUB,
}
// node:dns is replaced ONLY for the proof module (its default TXT resolver); every other importer gets the real one.
const DNS_STUB = `export const promises = { resolveTxt: async (h) => { ${S}.dnsAsked.push(h); return ${S}.dns(h) }, lookup: async () => { throw Object.assign(new Error("SIMULATED: no lookup"), { code: "ENOTFOUND" }) } }; export default { promises }`
for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "RESEND_API_KEY", "STRIPE_SECRET_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "VERCEL_API_TOKEN", "VERCEL_TOKEN"]) delete process.env[k]
G.fetch = async () => { G.__QC2.fetches++; throw new Error("no network in the QC2 guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes in the doors; fatal to nothing */ })
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    if (spec === "node:dns" && /[\\/]lib[\\/]platform[\\/]custom-domains\.ts$/.test(String(ctx?.parentURL ?? ""))) return { url: dataUrl(DNS_STUB), shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    if (a && a.endsWith(".tsx")) return next(pathToFileURL(a).href, ctx)
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} ABSENT AT BASE` }; try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String(e) } } }
const quiet = async (f: () => Promise<any>): Promise<any> => {
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}
const fn = (mod: any, name: string): ((...a: any[]) => Promise<any>) | null => (mod && typeof mod[name] === "function" ? mod[name] : null)
const absent = (what: string) => ({ __absent: `${what} ABSENT AT BASE` })

/** The fake speaks no `count: "exact", head: true`; this answers it from the rows it returns (the two phone counts read it). */
function withCounts(m: MemClient): MemClient {
  const orig = (m as any).from.bind(m)
  ;(m as any).from = (table: string) => {
    const b = orig(table)
    let want = false, head = false
    const sel = b.select
    b.select = (c?: string, o?: { count?: string; head?: boolean }) => { if (o?.count) { want = true; head = !!o.head } sel(c); return b }
    const th = b.then
    b.then = (res: (v: any) => unknown, rej?: (e: unknown) => unknown) => th((r: any) => res(want && !r.error ? { ...r, count: (r.data ?? []).length, data: head ? null : r.data } : r), rej)
    return b
  }
  return m
}

// ── the world: tenant A (Harbor Realty — brokerage plan, TWO offices, two teams) and tenant B (Ridge Homes) ─────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const L1 = id("2", 1), L2 = id("2", 2), LX = id("2", 3)
const T1 = id("3", 1), T2 = id("3", 2), TX = id("3", 3)
const U_OWN = id("4", 1), U_HEAD = id("4", 2), U_LEAD = id("4", 3), U_AG1 = id("4", 4), U_AG2 = id("4", 5), U_VEND = id("4", 6), U_CO = id("4", 7)
const U_X = id("4", 20), U_XAG = id("4", 21)
const A1 = id("5", 1), A2 = id("5", 2), A3 = id("5", 3), AX = id("5", 4)
const N1 = id("6", 1), NX = id("6", 2)
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

type WorldOpts = { packetApplied?: boolean; included?: number; capCents?: number | null; officeNumber?: boolean }
function world(o: WorldOpts = {}): MemClient {
  const u = (uid: string, b: string, t: string, first: string, last: string, extra: Row = {}) => ({ id: uid, brokerage_id: b, user_type: t, first_name: first, last_name: last, email: `${first.toLowerCase()}@${b === BA ? "harbor" : "ridge"}.test`, status: "active", deleted_at: null, platform_role: null, location_id: null, team_id: null, ...extra })
  const meta = (owner: string, cap: number | null | undefined) => ({ provisioning: { owner_user_id: owner }, ...(cap === null || cap === undefined ? {} : { telephone_spend_cap_cents: cap }) })
  const m = memSupabase({
    brokerages: [
      { id: BA, name: "Harbor Realty", slug: "harbor-realty", status: "active", plan_tier: "brokerage", billing_metadata: meta(U_OWN, o.capCents) },
      { id: BB, name: "Ridge Homes", slug: "ridge-homes", status: "active", plan_tier: "brokerage", billing_metadata: meta(U_X, 5_000) },
    ],
    subscription_tiers: [{ id: id("7", 1), tier_name: "brokerage", is_active: true, features: { limits: { included_phone_numbers: o.included ?? 1, overage_number_cents: 300, max_phone_numbers: 10 } } }],
    locations: [
      { id: L1, brokerage_id: BA, name: "Harbor Office", office_code: "HQ", status: "active", managing_broker_user_id: U_HEAD },
      { id: L2, brokerage_id: BA, name: "Bayside Office", office_code: "BAY", status: "active", managing_broker_user_id: null },
      { id: LX, brokerage_id: BB, name: "Ridge Office", office_code: "RDG", status: "active", managing_broker_user_id: null },
    ],
    teams: [
      { id: T1, brokerage_id: BA, name: "Harbor Team", location_id: L1, team_lead_id: U_LEAD, public_slug: null, deleted_at: null },
      { id: T2, brokerage_id: BA, name: "Bayside Team", location_id: L2, team_lead_id: null, public_slug: "bayside-team", deleted_at: null },
      { id: TX, brokerage_id: BB, name: "Ridge Team", location_id: LX, team_lead_id: null, public_slug: null, deleted_at: null },
    ],
    users: [
      u(U_OWN, BA, "broker_owner", "Olivia", "Owner", { location_id: L1 }),
      u(U_HEAD, BA, "broker", "Hank", "Head", { location_id: L1 }),
      u(U_LEAD, BA, "team_lead", "Lena", "Lead", { team_id: T1 }),
      u(U_AG1, BA, "agent", "Ann", "Agent", { team_id: T1, location_id: L1 }),
      u(U_AG2, BA, "agent", "Ben", "Seller", { location_id: L2 }),
      u(U_VEND, BA, "vendor", "Vera", "Vendor"),
      u(U_CO, BA, "compliance_officer", "Cora", "Compliance"),
      u(U_X, BB, "broker_owner", "Xena", "Ridge", { location_id: LX }),
      u(U_XAG, BB, "agent", "Xavi", "Ridge", { location_id: LX }),
    ],
    agents: [
      { id: A1, user_id: U_AG1, brokerage_id: BA, is_active: true, team_id: T1, location_id: L1, public_slug: null },
      { id: A2, user_id: U_AG2, brokerage_id: BA, is_active: true, team_id: null, location_id: L2, public_slug: "ben-seller" },
      { id: A3, user_id: U_LEAD, brokerage_id: BA, is_active: true, team_id: T1, location_id: null, public_slug: null },
      { id: AX, user_id: U_XAG, brokerage_id: BB, is_active: true, team_id: null, location_id: LX, public_slug: null },
    ],
    tenant_phone_numbers: [
      { id: N1, brokerage_id: BA, scope_type: "brokerage", agent_user_id: null, team_id: null, phone_number: "+15125550100", phone_digits: "+15125550100", number_source: "byoc_twilio", is_active: true, twilio_number_sid: "PN_FIXTURE_HARBOR" },
      { id: NX, brokerage_id: BB, scope_type: "brokerage", agent_user_id: null, team_id: null, phone_number: "+17375550100", phone_digits: "+17375550100", number_source: "byoc_twilio", is_active: true, twilio_number_sid: "PN_FIXTURE_RIDGE" },
      ...(o.officeNumber ? [{ id: id("6", 3), brokerage_id: BA, scope_type: "brokerage", location_id: L2, agent_user_id: null, team_id: null, phone_number: "+15125550177", phone_digits: "+15125550177", number_source: "byoc_twilio", is_active: true, twilio_number_sid: "PN_FIXTURE_BAY" }] : []),
    ],
    tenant_custom_domains: [{ id: id("8", 1), brokerage_id: BA, domain: "homes.harborrealty.com", status: "active", verification: { site_routing: true }, error_detail: null }],
    brokerage_settings: [], organization_members: [], user_role_assignments: [],
    agent_action_ledger: [], audit_log: [], phone_number_events: [], superadmin_audit_log: [], lifecycle_events: [], manager_signals: [], platform_incidents: [],
  }, { stampCreatedAt: true, uuidIds: true, unique: { agent_action_ledger: [["idempotency_key"]] }, missingColumns: o.packetApplied ? {} : { tenant_phone_numbers: ["location_id"] } })
  ;(m as any).auth = {
    admin: {},
    getUser: async () => (G.__QC2.user ? { data: { user: { ...G.__QC2.user, user_metadata: {}, app_metadata: {} } }, error: null } : { data: { user: null }, error: { message: "no session" } }),
  }
  ;(m as any).rpc = async (f: string) => ({ data: null, error: { message: `rpc ${f} is not modelled (refused, not faked)`, code: "42883" } })
  return withCounts(m)
}
const T = (t: string): Row[] => (G.__QC2.db as MemClient).tables[t] ?? []
const as = (uid: string | null) => { const u = uid ? T("users").find((r) => r.id === uid) : null; G.__QC2.user = uid ? { id: uid, email: (u?.email as string) ?? null } : null }
const fresh = (o: WorldOpts = {}) => { G.__QC2.db = world(o); G.__QC2.twilio = { calls: [], purchases: [] }; G.__QC2.dnsAsked = []; as(null) }
const mark = () => ((G.__QC2.db as MemClient).writes ?? []).length
const writesTo = (table: string, since: number) => ((G.__QC2.db as MemClient).writes ?? []).slice(since).filter((w: any) => w.table === table)
const requests = (b = BA): Row[] => ((T("brokerage_settings").find((r) => r.brokerage_id === b)?.settings as Row | undefined)?.presence_requests as Row[] | undefined) ?? []
const ledger = (action: string) => T("agent_action_ledger").filter((r) => r.action === action)
const line = (view: any, owner: string, ownerId: string, channel: string) => (view?.board?.lines ?? []).find((l: any) => l.owner === owner && l.ownerId === ownerId && l.channel === channel)
const owners = (view: any, owner: string) => [...new Set((view?.board?.lines ?? []).filter((l: any) => l.owner === owner).map((l: any) => l.ownerId))]
/** Every string the board PRINTS (never the keys, ids or request ids it carries for the buttons). */
const printed = (view: any): string[] => {
  const b = view?.board
  if (!b) return []
  const out: string[] = [b.brokerageName, b.reach, b.telephone?.summary]
  for (const l of b.lines ?? []) out.push(l.ownerName, l.address ?? "", l.status, l.nextStep ?? "", l.stepOwner ?? "", l.spend)
  if (view.texting) out.push(view.texting.label, view.texting.reason, ...(view.texting.needs ?? []), view.texting.stepOwner ?? "")
  return out.filter((s) => typeof s === "string")
}
const SNAKE_RE = /\b[a-z]+_[a-z]+(?:_[a-z]+)*\b/

async function main() {
  console.log(`wave159-qc2-guard — root ${ROOT}`)
  const TC = await load("lib/kernel/tenant-creation.ts")
  const PSL = await load("app/actions/settings/public-site-links.ts")
  const PP = await load("app/actions/phone-provisioning.ts")
  const CD = await load("app/actions/custom-domains.ts")
  const PPR = await load("lib/billing/phone-plan-resolve.ts")
  const boardFn = fn(PSL, "getWebsiteTelephoneBoardAction")
  const createSite = fn(PSL, "createPresenceWebsiteAction")
  const requestNumber = fn(PSL, "requestPresenceNumberAction")
  const setCap = fn(PP, "setTelephoneSpendCapAction")
  const allowance = fn(PP, "getPhoneAllowanceStatusAction")
  const purchase = fn(PP, "purchaseBrokerageNumberAction")
  const requestDomain = fn(CD, "requestPresenceDomainAction")
  const checkDomain = fn(CD, "checkPresenceDomainProofAction")
  const board = async (uid: string | null) => { as(uid); return boardFn ? await quiet(() => boardFn()) : absent("getWebsiteTelephoneBoardAction") }

  // ════ §1 PROVISIONING — the plan is recorded at subscription; nothing is bought ══════════════════════════════════════════
  section("§1 QZ08 provisioning — createTenantCore records the website, numbers and domains plan (PENDING, owned, priced); nothing bought")
  {
    const TIERS = ["solo_agent", "team", "brokerage", "multi_location"]
    // ONE subscription through the real door (createTenantCore) — run twice: as is, and with a table the plan reads refused.
    const subscribe = async (missingTables: string[]) => {
      const base: any = memSupabase({
        subscription_tiers: TIERS.map((t) => ({ id: randomUUID(), tier_name: t, is_active: true, max_agents: null, monthly_price_cents: 0, annual_price_cents: 0, setup_fee_cents: 0, display_name: t, features: { limits: { included_phone_numbers: 2 } } })),
        platform_config_snapshots: TIERS.map((t) => ({ id: randomUUID(), name: `${t} funnel`, created_at: new Date().toISOString(), payload: { recommendedTier: t, global: { app_name: "VIP" }, brand: { tagline: `${t} tagline` }, site: { about_text: "about" }, features: [] } })),
        learning_modules: [], brokerages: [], users: [], subscriptions: [], global_settings: [], brokerage_brand_settings: [], brand_voice_profile: [],
        feature_access_overrides: [], platform_prospects: [], ai_identity_profiles: [], agents: [], learning_assignments: [], user_invitations: [], teams: [],
        user_role_assignments: [], agent_onboarding: [], agent_commission_profiles: [], superadmin_audit_log: [], brokerage_settings: [],
        lifecycle_events: [], manager_signals: [], notifications: [], agent_action_ledger: [], organization_members: [], locations: [],
        tenant_phone_numbers: [], tenant_custom_domains: [],
      }, { uuidIds: true, stampCreatedAt: true, missingColumns: { tenant_phone_numbers: ["location_id"] }, missingTables })
      base.rpc = async () => ({ data: null, error: null })
      const orig = base.from.bind(base)
      base.from = (table: string) => {
        const q: any = orig(table)
        if (table === "manager_signals") { const ins = q.insert.bind(q); q.insert = (p: any) => ins(Array.isArray(p) ? p.map((r: any) => ({ status: "open", ...r })) : { status: "open", ...p }) }
        return q
      }
      const svc = withCounts(base as MemClient)
      G.__QC2.db = svc; G.__QC2.twilio = { calls: [], purchases: [] }
      const fetches0 = G.__QC2.fetches
      const deps = {
        provisionOwner: async (p: any) => { const uid = randomUUID(); svc.tables.users.push({ id: uid, email: p.email, first_name: p.firstName, last_name: p.lastName, user_type: p.tier === "solo_agent" || p.tier === "team" ? "agent" : "broker_owner", brokerage_id: p.brokerageId, status: "active" }); return { success: true, userId: uid, agentId: null, teamId: null, inviteSent: true } },
        isaActor: async () => ({}), starterAssistant: async () => ({}), curriculum: async () => ({ authored: 0, topics: 0 }),
        accountRepair: async () => ({ success: true, repaired: [] }),
        readiness: async () => ({ ready: true, blockers: [], checkedAt: new Date().toISOString() }),
        checkout: async () => ({ ok: true, url: "https://checkout.example.test/s/1", setupFeeCents: 0, setupFeeWaived: false }),
        structure: { invite: async (a: any) => { const uid = randomUUID(); svc.tables.users.push({ id: uid, email: a.email, first_name: a.firstName, last_name: a.lastName, user_type: a.userType, brokerage_id: a.brokerageId, team_id: a.teamId, location_id: null, status: "active" }); return { success: true, userId: uid } } },
      } as any
      const made: any = typeof TC.createTenantCore === "function"
        ? await quiet(() => TC.createTenantCore(svc as never, {
          brokerageName: "Coastal Realty", adminEmail: "owner@coastal.test", adminFirstName: "Cora", adminLastName: "Lee", tier: "multi_location", signupSource: "self_serve",
          billing: { mode: "paid", billingCycle: "monthly" }, callerUserId: null,
          structure: {
            offices: [
              { officeCode: "dt", name: "Coastal Downtown", legalName: "Coastal Realty Downtown LLC", licenseNumber: "CQ9001", licenseState: "FL", city: "Pensacola", state: "FL", teams: [{ name: "Harbor Team" }] },
              { officeCode: "bch", name: "Coastal Beaches", legalName: "Coastal Realty Beaches LLC", licenseNumber: "CQ9002", licenseState: "FL", city: "Navarre", state: "FL" },
            ],
            members: [{ email: "head.dt@coastal.test", firstName: "Dee", lastName: "Hart", userType: "broker", officeCode: "dt", officeLeadership: true }],
          },
        }, deps))
        : { __err: TC.__err }
      return { made, svc, fetches0 }
    }
    const { made, svc, fetches0 } = await subscribe([])
    const brk = svc.tables.brokerages?.find((b) => b.id === made?.brokerageId)
    const plan = (brk?.billing_metadata as any)?.provisioning?.presence
    const lines: any[] = plan?.lines ?? []
    const offices = (svc.tables.locations ?? []).filter((l) => l.brokerage_id === made?.brokerageId)
    const tenantPhone = lines.find((l) => l.owner === "tenant" && l.channel === "telephone")
    check("QZ08 POSITIVE (RED AT BASE) — subscribing records the presence plan on the tenant's provisioning record: the website LIVE at its /site address, the main number PENDING with its step owner named (the owner, never an id), the plan's included numbers and its (absent) cap",
      made?.ok === true && !!plan && plan.version === 1 && plan.state === "pending" && plan.website?.state === "live" && plan.website?.path === `/site/${brk?.slug}`
        && tenantPhone?.state === "pending" && /Cora Lee \(brokerage owner\)/.test(String(tenantPhone?.step_owner ?? "")) && !UUID_RE.test(String(tenantPhone?.step_owner ?? ""))
        && plan.spend?.included_numbers === 2 && plan.spend?.telephone_cap_cents === null && plan.spend?.overage_number_cents === null,
      made?.__err ?? made?.__threw ?? { ok: made?.ok, error: made?.error, plan })
    check("QZ08 POSITIVE (RED AT BASE) — each branch office is on the plan: its website at the office page and its telephone line ON HOLD in words until owner packet m1495 is applied (never pending, never bought)",
      offices.length === 2 && offices.every((o) => lines.some((l) => l.owner === "location" && l.owner_id === o.id && l.channel === "website" && l.state === "live")
        && lines.some((l) => l.owner === "location" && l.owner_id === o.id && l.channel === "telephone" && l.state === "held")),
      { offices: offices.length, lines: lines.filter((l) => l.owner === "location").map((l) => `${l.channel}:${l.state}`) })
    check("QZ08 NEGATIVE (RED AT BASE) — provisioning BUYS NOTHING and calls no provider: the record says purchases 0 and provider calls 0, and it is true (0 Twilio calls, 0 numbers saved, 0 domains written, 0 network fetches)",
      plan?.purchases === 0 && plan?.provider_calls === 0 && G.__QC2.twilio.calls.length === 0 && (svc.tables.tenant_phone_numbers ?? []).length === 0 && (svc.tables.tenant_custom_domains ?? []).length === 0 && G.__QC2.fetches === fetches0,
      { purchases: plan?.purchases, twilio: G.__QC2.twilio.calls, numbers: (svc.tables.tenant_phone_numbers ?? []).length, fetches: G.__QC2.fetches - fetches0 })
    // A refused read is RECORDED (state unknown) and named — never a silent "done" — and never fails the tenant. Driven through
    // the same door, with the plan's domain read refused (the presence plan reads tenant_custom_domains; nothing else does).
    const r2 = await subscribe(["tenant_custom_domains"])
    const brk2 = r2.svc.tables.brokerages?.find((b) => b.id === r2.made?.brokerageId)
    const plan2 = (brk2?.billing_metadata as any)?.provisioning?.presence
    check("QZ08 NEGATIVE (RED AT BASE) — when the plan cannot be read the subscription still succeeds and the record says UNKNOWN with the reason and 'presence_plan' named as skipped — never live, never silently done, nothing bought",
      r2.made?.ok === true && plan2?.state === "unknown" && plan2?.website?.state === "pending" && /could not be read/.test(String(plan2?.error ?? ""))
        && Array.isArray(r2.made?.extrasSkipped) && r2.made.extrasSkipped.includes("presence_plan") && plan2?.purchases === 0 && G.__QC2.twilio.calls.length === 0,
      r2.made?.__err ?? r2.made?.__threw ?? { ok: r2.made?.ok, skipped: r2.made?.extrasSkipped, plan: plan2 })
  }

  // ════ §2 THE BOARD — ownership, step owners by name, reach by hierarchy ════════════════════════════════════════════════
  section("§2 QZ08 the board — every owner's website, number and domain, step owners named, narrowed to the viewer's reach")
  fresh()
  const vOwn = await board(U_OWN)
  const ownLines: any[] = vOwn?.board?.lines ?? []
  check("QZ08 POSITIVE (RED AT BASE) — the owner sees the brokerage, BOTH offices, BOTH teams and every agent, each with a Website, Telephone and Domain line",
    vOwn?.ok === true && owners(vOwn, "tenant").length === 1 && owners(vOwn, "location").length === 2 && owners(vOwn, "team").length === 2 && owners(vOwn, "agent").length === 3
      && ["website", "telephone", "domain"].every((c) => ownLines.filter((l) => l.channel === c).length >= 8),
    vOwn?.__absent ?? vOwn?.error ?? vOwn?.__threw ?? ownLines.map((l) => `${l.owner}/${l.channel}/${l.state}`))
  check("QZ08 POSITIVE — states come from live rows: the brokerage site LIVE at /site/harbor-realty, its main number LIVE as (512) 555-0100, its connected domain LIVE; the office page is /site/harbor-realty?office=HQ; a team without an address is Not set up with \"Create the team website\" for its lead",
    line(vOwn, "tenant", BA, "website")?.state === "live" && line(vOwn, "tenant", BA, "website")?.address === "/site/harbor-realty"
      && line(vOwn, "tenant", BA, "telephone")?.state === "live" && line(vOwn, "tenant", BA, "telephone")?.address === "(512) 555-0100"
      && line(vOwn, "tenant", BA, "domain")?.state === "live" && line(vOwn, "tenant", BA, "domain")?.address === "homes.harborrealty.com"
      && line(vOwn, "location", L1, "website")?.address === "/site/harbor-realty?office=HQ"
      && line(vOwn, "team", T1, "website")?.state === "not_set_up" && /Lena Lead \(team lead\)/.test(line(vOwn, "team", T1, "website")?.stepOwner ?? "")
      && line(vOwn, "team", T2, "website")?.state === "live" && line(vOwn, "team", T2, "website")?.address === "/team/bayside-team",
    ownLines.filter((l) => l.owner !== "agent").map((l) => `${l.owner}/${l.channel}:${l.state}:${l.address}`))
  const allPrinted = printed(vOwn)
  check("QZ08 POSITIVE — every step owner is a role with the person's name when one is on record, and no printed word is an id, a key or a snake_case state (0 uuids, 0 snake_case across every printed field)",
    allPrinted.length > 20 && !allPrinted.some((s) => UUID_RE.test(s)) && !allPrinted.some((s) => SNAKE_RE.test(s))
      && line(vOwn, "location", L1, "domain")?.stepOwner === "Hank Head (office manager)" && line(vOwn, "location", L2, "domain")?.stepOwner === "You; no office manager assigned"
      // PIN MOVED (wave 159 round QZ, lane VB): the owner is the brokerage's finance seat, so an agent's NUMBER is now theirs to
      // buy ("Olivia Owner (brokerage owner) or an admin" — the board's word for the finance seat) and no longer a request whose
      // step belongs to the office manager or team lead. The same rule — a step owner is the role with the person's name, and a
      // vacant role names the owner on record — is held on the agents' DOMAIN lines, whose step still belongs to those roles.
      // PIN MOVED (wave 159 round QZ, lane WL): the same rule; the viewer here IS the owner (by user id), so the owner's name
      // reads "You" — in the office, vacant-role and finance-seat spellings below.
      && line(vOwn, "agent", A2, "domain")?.stepOwner === "You; no office manager assigned" && line(vOwn, "agent", A1, "domain")?.stepOwner === "Lena Lead (team lead)"
      && line(vOwn, "agent", A2, "telephone")?.stepOwner === "You or an admin",
    { uuid: allPrinted.filter((s) => UUID_RE.test(s)), snake: allPrinted.filter((s) => SNAKE_RE.test(s)), steps: ownLines.filter((l) => l.channel !== "website").map((l) => `${l.ownerName}/${l.channel}: ${l.stepOwner}`) })
  check("QZ08 wiring POSITIVE CONTROL — the id and snake_case finders catch the specimens they were written for and pass plain words",
    UUID_RE.test(`Owner ${U_OWN}`) && SNAKE_RE.test("state: not_set_up") && !UUID_RE.test("(512) 555-0100") && !SNAKE_RE.test("Not set up — Lena Lead (team lead)"))
  check("QZ08 POSITIVE — the owner (the brokerage's finance seat) may set the monthly telephone spending cap; the plan sentence says the cap is absent and a paid number is refused",
    vOwn?.board?.canSetCap === true && /No monthly telephone spending cap is set, so a paid number is refused/.test(vOwn?.board?.telephone?.summary ?? "") && /\$3\.00 a month/.test(vOwn?.board?.telephone?.summary ?? ""),
    vOwn?.board?.telephone)
  check("QZ08 POSITIVE — business texting registration (A2P 10DLC) is READ, never advanced, and shown in words (or the refusal is said — never \"ready\" by default)",
    vOwn?.ok === true && ((!!vOwn.texting && typeof vOwn.texting.label === "string" && vOwn.texting.label.length > 0) || (typeof vOwn.textingError === "string" && /not shown as ready/.test(vOwn.textingError))) && G.__QC2.twilio.calls.length === 0,
    { texting: vOwn?.texting, textingError: vOwn?.textingError, twilio: G.__QC2.twilio.calls })
  const vHead = await board(U_HEAD)
  // PIN MOVED (wave 159 round QZ, lane VB): Hank Head is a broker — the brokerage's finance seat, which the purchase door admits —
  // so his team's number is his to BUY, never to ask for. With no monthly cap on record a paid number is refused, so the step he
  // reads is the cap first, and he may set it. The reach half of the rule is unchanged.
  check("QZ08 POSITIVE (RED AT BASE) — the Harbor Office's manager sees HIS office, its team and their agents — not the Bayside Office, its team or its agent — and, being the finance seat, is told to buy their numbers (the cap first while none is set), never to ask",
    vHead?.ok === true && owners(vHead, "location").join() === L1 && owners(vHead, "team").join() === T1 && owners(vHead, "agent").sort().join() === [A1, A3].sort().join()
      && !(line(vHead, "team", T1, "telephone")?.actions ?? []).includes("request_number") && line(vHead, "team", T1, "telephone")?.nextStep === "Set a monthly telephone spending cap under Numbers and spending, then add a number." && vHead.board.canSetCap === true
      && (line(vHead, "agent", A1, "website")?.actions ?? []).includes("create_website"),
    vHead?.error ?? { offices: owners(vHead, "location"), teams: owners(vHead, "team"), agents: owners(vHead, "agent") })
  const vLead = await board(U_LEAD)
  check("QZ08 POSITIVE — the team lead sees their team and its agents (no office), may create the team's website and ask for its number",
    vLead?.ok === true && owners(vLead, "location").length === 0 && owners(vLead, "team").join() === T1 && owners(vLead, "agent").sort().join() === [A1, A3].sort().join()
      && (line(vLead, "team", T1, "website")?.actions ?? []).includes("create_website") && (line(vLead, "team", T1, "telephone")?.actions ?? []).includes("request_number") && vLead.board.canSetCap === false,
    vLead?.error ?? { teams: owners(vLead, "team"), agents: owners(vLead, "agent") })
  const vAg = await board(U_AG1)
  check("QZ08 POSITIVE — an agent sees the brokerage's lines and THEIR OWN — may ask for their own number and add their own domain; their website is created by the people who run their team (named), and they cannot set the cap",
    vAg?.ok === true && owners(vAg, "agent").join() === A1 && owners(vAg, "team").length === 0 && owners(vAg, "location").length === 0
      && (line(vAg, "agent", A1, "telephone")?.actions ?? []).includes("request_number") && (line(vAg, "agent", A1, "domain")?.actions ?? []).includes("request_domain")
      && (line(vAg, "agent", A1, "website")?.actions ?? []).length === 0 && /Lena Lead \(team lead\)/.test(line(vAg, "agent", A1, "website")?.stepOwner ?? "") && vAg.board.canSetCap === false,
    vAg?.error ?? (vAg?.board?.lines ?? []).filter((l: any) => l.owner === "agent").map((l: any) => `${l.channel}:${l.actions}:${l.stepOwner}`))
  const vVend = await board(U_VEND)
  const vNone = await board(null)
  const vX = await board(U_X)
  check("QZ08 NEGATIVE (RED AT BASE) — a vendor seat and a missing session are refused in words; another tenant's owner sees only their own brokerage (no Harbor line, no Harbor name)",
    vVend?.ok === false && /agents and staff/.test(vVend?.error ?? "") && vNone?.ok === false && vX?.ok === true && (vX.board.lines ?? []).every((l: any) => l.ownerId !== BA && l.ownerId !== L1 && l.ownerId !== T1 && l.ownerId !== A1) && !printed(vX).some((s) => /Harbor/.test(s)),
    { vend: vVend?.error ?? vVend?.__absent, none: vNone?.error, x: (vX?.board?.lines ?? []).map((l: any) => l.ownerName) })
  // A website whose address was never minted is PENDING with its owner named — never live — and the office pages wait on it.
  fresh()
  for (const b of T("brokerages")) if (b.id === BA) b.slug = null
  const vNoSite = await board(U_OWN)
  const noSite = line(vNoSite, "tenant", BA, "website")
  check("QZ08 NEGATIVE (RED AT BASE) — a brokerage website that was never minted reads PENDING with Platform support named, never live; its office pages read pending too, waiting on it",
    vNoSite?.ok === true && noSite?.state === "pending" && noSite?.address === null && noSite?.stepOwner === "Platform support"
      && line(vNoSite, "location", L1, "website")?.state === "pending" && /Waits on the brokerage website/.test(line(vNoSite, "location", L1, "website")?.status ?? ""),
    vNoSite?.error ?? { tenant: noSite, office: line(vNoSite, "location", L1, "website") })

  // ════ §3 NO UNINTENDED SPEND — a paid number needs a recorded cap it fits ════════════════════════════════════════════════
  section("§3 QZ08 no unintended spend — a paid number is bought only under a recorded monthly telephone spending cap it fits")
  fresh() // 1 number active, 1 included, $3.00 a month beyond, NO cap
  as(U_OWN)
  let m0 = mark()
  const card0 = allowance ? await quiet(() => allowance()) : absent("getPhoneAllowanceStatusAction")
  check("QZ08 NEGATIVE (RED AT BASE) — the Add-a-Number card says BEFORE the buy that the next number is paid and needs a monthly spending cap (cannot add; the reason names the finance admin)",
    card0?.success === true && card0.status?.canAddNumber === false && card0.status?.spendCapRequired === true && /monthly telephone spending cap/.test(card0.status?.capReason ?? ""),
    card0?.status ?? card0)
  const buy0 = purchase ? await quiet(() => purchase({ phoneNumber: "+15125550111", teamId: T1 })) : absent("purchaseBrokerageNumberAction")
  check("QZ08 NEGATIVE (RED AT BASE) — a PAID activation with NO cap is REFUSED before the provider: 0 Twilio purchases, 0 numbers saved, the refusal says nothing was bought and who sets the cap",
    buy0?.success === false && buy0.spendCapRequired === true && /nothing was bought/.test(buy0.error ?? "") && G.__QC2.twilio.purchases.length === 0 && writesTo("tenant_phone_numbers", m0).length === 0,
    { buy0, purchases: G.__QC2.twilio.purchases })
  as(U_AG1)
  const agCap = setCap ? await quiet(() => setCap(10_000)) : absent("setTelephoneSpendCapAction")
  as(U_LEAD)
  const leadCap = setCap ? await quiet(() => setCap(10_000)) : absent("setTelephoneSpendCapAction")
  check("QZ08 NEGATIVE — an agent and a team lead cannot set the brokerage's telephone spending cap (nothing written)",
    agCap?.ok === false && leadCap?.ok === false && writesTo("brokerages", m0).length === 0, { agCap, leadCap })
  as(U_OWN)
  const bad = setCap ? await quiet(() => setCap(-5)) : absent("setTelephoneSpendCapAction")
  const low = setCap ? await quiet(() => setCap(200)) : absent("setTelephoneSpendCapAction")
  m0 = mark()
  const buy1 = purchase ? await quiet(() => purchase({ phoneNumber: "+15125550111", teamId: T1 })) : absent("purchaseBrokerageNumberAction")
  check("QZ08 NEGATIVE (RED AT BASE) — a cap the paid numbers would exceed ($3.00 against a $2.00 cap) refuses the purchase before the provider; a negative cap is refused in words",
    bad?.ok === false && low?.ok === true && buy1?.success === false && /over your \$2\.00 monthly telephone spending cap/.test(buy1.error ?? "") && G.__QC2.twilio.purchases.length === 0 && writesTo("tenant_phone_numbers", m0).length === 0,
    { bad, low, buy1 })
  const ok10 = setCap ? await quiet(() => setCap(1_000)) : absent("setTelephoneSpendCapAction")
  // Under a cap the number fits, so the spend rule is not what refuses: the owner rule is.
  const two = purchase ? await quiet(() => purchase({ phoneNumber: "+15125550111", teamId: T1, agentId: A1 })) : absent("purchaseBrokerageNumberAction")
  const foreign = purchase ? await quiet(() => purchase({ phoneNumber: "+15125550111", teamId: TX })) : absent("purchaseBrokerageNumberAction")
  check("QZ08 NEGATIVE (RED AT BASE) — a number names ONE owner, of THIS brokerage: two owners at once, or another tenant's team, are refused before anything is bought",
    two?.success === false && /one owner/.test(two.error ?? "") && foreign?.success === false && /not part of your brokerage/.test(foreign.error ?? "") && G.__QC2.twilio.purchases.length === 0 && writesTo("tenant_phone_numbers", m0).length === 0,
    { two, foreign })
  m0 = mark()
  const buy2 = purchase ? await quiet(() => purchase({ phoneNumber: "+15125550111", teamId: T1 })) : absent("purchaseBrokerageNumberAction")
  const saved = T("tenant_phone_numbers").filter((r) => r.phone_number === "+15125550111")
  const capLedger = ledger("telephone.spend_cap.set")
  check("QZ08 POSITIVE (RED AT BASE) — inside a recorded $10.00 cap the team's number is bought ONCE: billed as overage $3.00 a month, saved under the TEAM (scope team, team id), the cap change evidenced (who, from, to)",
    ok10?.ok === true && buy2?.success === true && buy2.billing === "overage" && buy2.monthlyOverageCents === 300 && G.__QC2.twilio.purchases.length === 1
      && saved.length === 1 && saved[0].scope_type === "team" && saved[0].team_id === T1 && saved[0].brokerage_id === BA
      && capLedger.length === 2 && capLedger.every((r) => r.status === "executed" && r.actor_user_id === U_OWN && r.risk_class === "FINANCIAL") && (capLedger[1]?.detail as any)?.from_cents === 200 && (capLedger[1]?.detail as any)?.to_cents === 1_000,
    { buy2, purchases: G.__QC2.twilio.purchases, saved, capLedger: capLedger.map((r) => `${r.status}:${JSON.stringify(r.detail)}`) })
  const vAfter = await board(U_OWN)
  check("QZ08 POSITIVE — the board reads the purchase back: the team's Telephone line is LIVE with its number; the summary counts 2 of 1 included and the $10.00 cap",
    line(vAfter, "team", T1, "telephone")?.state === "live" && line(vAfter, "team", T1, "telephone")?.address === "(512) 555-0111" && /2 of 1 included/.test(vAfter?.board?.telephone?.summary ?? "") && /\$10\.00 a month/.test(vAfter?.board?.telephone?.summary ?? ""),
    { line: line(vAfter, "team", T1, "telephone"), summary: vAfter?.board?.telephone?.summary })
  fresh({ included: 5 })
  as(U_OWN)
  const inc = purchase ? await quiet(() => purchase({ phoneNumber: "+15125550122" })) : absent("purchaseBrokerageNumberAction")
  check("QZ08 POSITIVE — a number INSIDE the plan's bundle needs no cap (it costs nothing extra): bought once, billed included",
    inc?.success === true && inc.billing === "included" && G.__QC2.twilio.purchases.length === 1, inc)
  const judge = fn(PPR, "judgeTelephoneSpend") as any
  const j = judge ? [judge({ activeNumbers: 0, includedNumbers: 1, overageNumberCents: null, capCents: null }), judge({ activeNumbers: 1, includedNumbers: 1, overageNumberCents: null, capCents: 10_000 }), judge({ activeNumbers: 3, includedNumbers: 1, overageNumberCents: 300, capCents: 900 }), judge({ activeNumbers: 3, includedNumbers: 1, overageNumberCents: 300, capCents: 899 })] : []
  check("QZ08 POSITIVE CONTROL — the spend rule itself (judgeTelephoneSpend): inside the bundle allowed with no cap; beyond it with no price refused; 3 paid × $3.00 fits $9.00 exactly and is refused at $8.99",
    j.length === 4 && j[0].allowed && !j[0].paid && !j[1].allowed && j[1].paid && j[2].allowed && j[2].projectedMonthlyCents === 900 && !j[3].allowed && !j[3].capRequired, j.length ? j : absent("judgeTelephoneSpend"))

  // ════ §4 OWNER PACKET m1495 — an office's number waits on the packet, visibly ════════════════════════════════════════════
  section("§4 QZ08 owner packet m1495 — office numbers are HELD in words on today's schema, and work once it is applied")
  fresh({ capCents: 10_000 }) // today's live schema: tenant_phone_numbers has no location_id
  const vHeld = await board(U_OWN)
  check("QZ08 PACKET-ONLY READ (m1495 NOT applied) — the read is refused 42703 and re-read without the column: every number still shows, and EACH office's Telephone line is ON HOLD naming owner packet m1495 (never pending, never live)",
    vHeld?.ok === true && vHeld.board.telephone.officeNumbers === "held" && line(vHeld, "tenant", BA, "telephone")?.state === "live"
      && [L1, L2].every((o) => line(vHeld, "location", o, "telephone")?.state === "held" && /owner packet m1495 is not applied/.test(line(vHeld, "location", o, "telephone")?.status ?? "") && (line(vHeld, "location", o, "telephone")?.actions ?? []).length === 0),
    vHeld?.error ?? [L1, L2].map((o) => line(vHeld, "location", o, "telephone")))
  as(U_OWN)
  m0 = mark()
  const offBuy = purchase ? await quiet(() => purchase({ phoneNumber: "+15125550133", locationId: L1 })) : absent("purchaseBrokerageNumberAction")
  check("QZ08 PACKET-ONLY PROBE (m1495 NOT applied) — an office purchase is refused BEFORE the provider: \"not switched on yet (owner packet m1495 is not applied) — nothing was bought\", packetPending m1495, 0 Twilio purchases, 0 rows written",
    offBuy?.success === false && /owner packet m1495 is not applied\) — nothing was bought/.test(offBuy.error ?? "") && offBuy.packetPending === "m1495" && G.__QC2.twilio.purchases.length === 0 && writesTo("tenant_phone_numbers", m0).length === 0,
    { offBuy, purchases: G.__QC2.twilio.purchases })
  const offReq = requestNumber ? await quiet(() => requestNumber({ owner: "location", ownerId: L1, areaCode: "512" })) : absent("requestPresenceNumberAction")
  const heldReq = requests().find((r) => r.owner === "location" && r.owner_id === L1)
  check("QZ08 NEGATIVE (RED AT BASE) — an office's number REQUEST is recorded HELD with the m1495 sentence (not pending), evidenced, and nothing is bought",
    offReq?.ok === true && heldReq?.state === "held" && /m1495/.test(String(heldReq?.hold_reason ?? "")) && ledger("presence.telephone.request").some((r) => r.status === "executed") && G.__QC2.twilio.purchases.length === 0,
    { offReq, heldReq })
  fresh({ capCents: 10_000, packetApplied: true, officeNumber: true }) // the post-packet schema; Bayside already has its office number
  as(U_OWN)
  m0 = mark()
  const offBuy2 = purchase ? await quiet(() => purchase({ phoneNumber: "+15125550133", locationId: L1 })) : absent("purchaseBrokerageNumberAction")
  const offRow = T("tenant_phone_numbers").find((r) => r.phone_number === "+15125550133")
  const vOn = await board(U_OWN)
  check("QZ08 PACKET-ONLY WRITE (m1495 NOT applied) — the office insert is reached only after the probe: on today's schema 0 writes (above); on the post-packet schema the same door buys ONCE and saves a BROKERAGE line naming the OFFICE (scope_type unchanged, its location id), read back LIVE on that office's line and NOT as the brokerage's main number",
    offBuy2?.success === true && G.__QC2.twilio.purchases.length === 1 && writesTo("tenant_phone_numbers", m0).filter((w: any) => w.op === "insert").length === 1
      && offRow?.scope_type === "brokerage" && offRow?.location_id === L1 && vOn?.board?.telephone?.officeNumbers === "switched_on"
      && line(vOn, "location", L1, "telephone")?.state === "live" && line(vOn, "location", L1, "telephone")?.address === "(512) 555-0133" && line(vOn, "location", L2, "telephone")?.address === "(512) 555-0177"
      && line(vOn, "tenant", BA, "telephone")?.address === "(512) 555-0100",
    { offBuy2, offRow, l1: line(vOn, "location", L1, "telephone"), l2: line(vOn, "location", L2, "telephone"), main: line(vOn, "tenant", BA, "telephone")?.address })
  as(U_OWN)
  const offAgent = purchase ? await quiet(() => purchase({ phoneNumber: "+15125550144", locationId: L1, agentId: A1 })) : absent("purchaseBrokerageNumberAction")
  const offForeign = purchase ? await quiet(() => purchase({ phoneNumber: "+15125550144", locationId: LX })) : absent("purchaseBrokerageNumberAction")
  check("QZ08 NEGATIVE (RED AT BASE) — on the post-packet schema an office number is still ONE owner of THIS brokerage: an office and an agent at once, or another tenant's office, are refused before anything is bought",
    offAgent?.success === false && /one owner/.test(offAgent.error ?? "") && offForeign?.success === false && /office is not part of your brokerage/.test(offForeign.error ?? "") && G.__QC2.twilio.purchases.length === 1,
    { offAgent, offForeign, purchases: G.__QC2.twilio.purchases })

  // ════ §5 REQUESTS AND WEBSITES ═══════════════════════════════════════════════════════════════════════════════════════════
  section("§5 QZ08 number requests are RECORDED pending (never bought); team and agent websites are created by the people who run them")
  fresh()
  as(U_LEAD)
  m0 = mark()
  const tReq = requestNumber ? await quiet(() => requestNumber({ owner: "team", ownerId: T1, areaCode: "512" })) : absent("requestPresenceNumberAction")
  const tRow = requests().find((r) => r.owner === "team" && r.owner_id === T1)
  const vReq = await board(U_OWN)
  // PIN MOVED (wave 159 round QZ, lane WL): the owner reading their own board is "You or an admin".
  check("QZ08 POSITIVE (RED AT BASE) — the team lead asks for the team's number: RECORDED pending (area code 512, billing paid — the plan's included number is in use), evidenced, 0 purchases; the owner's board shows it Pending with the next step on Telephone settings and who does it",
    tReq?.ok === true && tRow?.state === "pending" && tRow?.area_code === "512" && tRow?.billing === "paid" && tRow?.requested_by_user_id === U_LEAD && G.__QC2.twilio.calls.length === 0
      && ledger("presence.telephone.request").filter((r) => r.status === "executed" && r.actor_user_id === U_LEAD).length === 1
      && line(vReq, "team", T1, "telephone")?.state === "pending" && line(vReq, "team", T1, "telephone")?.nextHref === "/dashboard/admin/phone-settings" && /^You or an admin$/.test(line(vReq, "team", T1, "telephone")?.stepOwner ?? ""),
    { tReq, tRow, line: line(vReq, "team", T1, "telephone") })
  as(U_LEAD)
  const dup = requestNumber ? await quiet(() => requestNumber({ owner: "team", ownerId: T1 })) : absent("requestPresenceNumberAction")
  const badArea = requestNumber ? await quiet(() => requestNumber({ owner: "agent", ownerId: A1, areaCode: "012" })) : absent("requestPresenceNumberAction")
  const tenantReq = requestNumber ? await quiet(() => requestNumber({ owner: "tenant", ownerId: BA })) : absent("requestPresenceNumberAction")
  as(U_AG1)
  const otherAgent = requestNumber ? await quiet(() => requestNumber({ owner: "agent", ownerId: A2 })) : absent("requestPresenceNumberAction")
  const ownAgent = requestNumber ? await quiet(() => requestNumber({ owner: "agent", ownerId: A1 })) : absent("requestPresenceNumberAction")
  as(U_XAG)
  const crossTenant = requestNumber ? await quiet(() => requestNumber({ owner: "team", ownerId: T1 })) : absent("requestPresenceNumberAction")
  check("QZ08 NEGATIVE (RED AT BASE) — refused in words: a second request for the same team, an area code that is not one, the brokerage's main number (picked on Telephone settings), another agent's number, and a request from another tenant",
    dup?.ok === false && /already requested/.test(dup.error ?? "") && badArea?.ok === false && /area code/.test(badArea.error ?? "") && tenantReq?.ok === false && /Telephone settings/.test(tenantReq.error ?? "")
      && otherAgent?.ok === false && crossTenant?.ok === false && /not part of your brokerage/.test(crossTenant.error ?? "")
      && requests().filter((r) => r.channel === "telephone").length === 2 && requests(BB).length === 0,
    { dup, badArea, tenantReq, otherAgent, crossTenant, n: requests().length })
  check("QZ08 POSITIVE — an agent asks for their OWN number: recorded pending for that agent, nothing bought",
    ownAgent?.ok === true && requests().some((r) => r.owner === "agent" && r.owner_id === A1 && r.state === "pending" && r.requested_by_user_id === U_AG1) && G.__QC2.twilio.calls.length === 0, ownAgent)
  as(U_AG1)
  m0 = mark()
  const selfSite = createSite ? await quiet(() => createSite({ owner: "agent", ownerId: A1 })) : absent("createPresenceWebsiteAction")
  as(U_HEAD)
  const farSite = createSite ? await quiet(() => createSite({ owner: "team", ownerId: T2 })) : absent("createPresenceWebsiteAction")
  check("QZ08 NEGATIVE (RED AT BASE) — an agent cannot mint their own public address (agents.public_slug is privileged, m1374) and an office manager cannot create a website for another office's team — nothing written",
    selfSite?.ok === false && farSite?.ok === false && writesTo("agents", m0).length === 0 && writesTo("teams", m0).length === 0, { selfSite, farSite })
  as(U_LEAD)
  const teamSite = createSite ? await quiet(() => createSite({ owner: "team", ownerId: T1 })) : absent("createPresenceWebsiteAction")
  const again = createSite ? await quiet(() => createSite({ owner: "team", ownerId: T1 })) : absent("createPresenceWebsiteAction")
  const slugT1 = T("teams").find((t) => t.id === T1)?.public_slug
  as(U_HEAD)
  const agentSite = createSite ? await quiet(() => createSite({ owner: "agent", ownerId: A1 })) : absent("createPresenceWebsiteAction")
  const slugA1 = T("agents").find((a) => a.id === A1)?.public_slug
  const vSites = await board(U_OWN)
  check("QZ08 POSITIVE (RED AT BASE) — the team lead creates the team's website (one address, /team/<slug>), the office manager creates his agent's (/p/<slug>); each write counted once, evidenced, read back LIVE; a second create is refused (an address is never replaced)",
    teamSite?.ok === true && typeof slugT1 === "string" && teamSite.path === `/team/${slugT1}` && /^harbor-team/.test(slugT1) && again?.ok === false && /already has a website/.test(again.error ?? "")
      && agentSite?.ok === true && typeof slugA1 === "string" && agentSite.path === `/p/${slugA1}` && /^ann-agent/.test(slugA1)
      && ledger("presence.website.create").filter((r) => r.status === "executed").length === 2
      && line(vSites, "team", T1, "website")?.state === "live" && line(vSites, "agent", A1, "website")?.state === "live",
    { teamSite, again, agentSite, slugT1, slugA1 })

  // ════ §6 DOMAIN PROOF — a recorded DNS check by a person; never assumed ══════════════════════════════════════════════════
  section("§6 QZ08 custom-domain proof — a TXT record a person checks; pending until found; a proved one is held (no DNS change, no provider)")
  fresh()
  as(U_LEAD)
  m0 = mark()
  const dReq = requestDomain ? await quiet(() => requestDomain({ owner: "team", ownerId: T1, domain: "https://HarborTeam.example.com/" })) : absent("requestPresenceDomainAction")
  const dRow = requests().find((r) => r.channel === "domain" && r.owner_id === T1)
  check("QZ08 POSITIVE (RED AT BASE) — the team lead adds harborteam.example.com: RECORDED pending with its exact TXT record (_embed-verification.harborteam.example.com = embed-verification=<code>), evidenced with dns_changed false; no domain row is connected, no provider called",
    dReq?.ok === true && dReq.proof?.state === "pending" && dReq.proof?.domain === "harborteam.example.com" && dReq.proof?.recordName === "_embed-verification.harborteam.example.com" && /^embed-verification=[A-Za-z0-9_-]{24,}$/.test(dReq.proof?.recordValue ?? "")
      && dRow?.state === "pending" && dRow?.proof_record?.name === dReq.proof?.recordName && (ledger("presence.domain.request")[0]?.detail as any)?.dns_changed === false
      && writesTo("tenant_custom_domains", m0).length === 0 && G.__QC2.twilio.calls.length === 0,
    { dReq, dRow })
  const value = String(dReq?.proof?.recordValue ?? "")
  const reqId = String(dRow?.id ?? "")
  m0 = mark()
  G.__QC2.dns = async () => { const e: any = new Error("queryTxt ENOTFOUND"); e.code = "ENOTFOUND"; throw e }
  const c1 = checkDomain ? await quiet(() => checkDomain(reqId)) : absent("checkPresenceDomainProofAction")
  G.__QC2.dns = async () => [["embed-verification=someone-elses-code-0000000000"]]
  const c2 = checkDomain ? await quiet(() => checkDomain(reqId)) : absent("checkPresenceDomainProofAction")
  G.__QC2.dns = async () => { const e: any = new Error("queryTxt ESERVFAIL"); e.code = "ESERVFAIL"; throw e }
  const c3 = checkDomain ? await quiet(() => checkDomain(reqId)) : absent("checkPresenceDomainProofAction")
  check("QZ08 NEGATIVE (RED AT BASE) — ownership is NEVER assumed: no record yet, a record with another code, and a DNS server that cannot answer each leave it PENDING with the reason, and write nothing",
    c1?.ok === true && c1.proof?.state === "pending" && /No TXT record is visible yet/.test(c1.proof?.message ?? "") && c2?.ok === true && c2.proof?.state === "pending" && /does not carry this website's code/.test(c2.proof?.message ?? "")
      && c3?.ok === true && c3.proof?.state === "pending" && /could not be read/.test(c3.proof?.message ?? "") && writesTo("brokerage_settings", m0).length === 0
      && G.__QC2.dnsAsked.length === 3 && G.__QC2.dnsAsked.every((h: string) => h === "_embed-verification.harborteam.example.com"),
    { c1, c2, c3, asked: G.__QC2.dnsAsked })
  as(U_AG2)
  const stranger = checkDomain ? await quiet(() => checkDomain(reqId)) : absent("checkPresenceDomainProofAction")
  const tenantDomain = requestDomain ? await quiet(() => requestDomain({ owner: "tenant", ownerId: BA, domain: "harbor.example.com" })) : absent("requestPresenceDomainAction")
  check("QZ08 NEGATIVE — an agent outside that team cannot check its domain, and the brokerage's own domain is not taken through this door (it is connected under Custom domain)",
    stranger?.ok === false && tenantDomain?.ok === false && /Custom domain/.test(tenantDomain.error ?? ""), { stranger, tenantDomain })
  as(U_LEAD)
  G.__QC2.dns = async () => [["v=spf1 -all"], [value.slice(0, 20), value.slice(20)]]
  const fetches1 = G.__QC2.fetches
  m0 = mark()
  const c4 = checkDomain ? await quiet(() => checkDomain(reqId)) : absent("checkPresenceDomainProofAction")
  const proved = requests().find((r) => r.id === reqId)
  const vDom = await board(U_OWN)
  check("QZ08 POSITIVE (RED AT BASE) — the matching TXT record (split in chunks, beside another record) PROVES it: settled with the person who checked, sealed evidence and a lapse date, evidenced on the ledger; still no domain row and no network fetch",
    c4?.ok === true && c4.proof?.state === "verified" && proved?.state === "verified" && (proved?.proof as any)?.state === "proved" && (proved?.proof as any)?.proved_by_user_id === U_LEAD
      && /^[0-9a-f]{64}$/.test(String((proved?.proof as any)?.evidence?.observed_sha256 ?? "")) && ledger("presence.domain.prove").filter((r) => r.status === "executed" && r.actor_user_id === U_LEAD).length === 1
      && writesTo("tenant_custom_domains", m0).length === 0 && G.__QC2.fetches === fetches1,
    { c4, proved })
  check("QZ08 POSITIVE — the board says so honestly: the team's Domain line is On hold (\"Ownership proved\" + only the brokerage's own domain is routed today) — never \"Live\" for a domain nothing serves",
    line(vDom, "team", T1, "domain")?.state === "held" && /Ownership proved/.test(line(vDom, "team", T1, "domain")?.status ?? "") && /only the brokerage's own domain is routed today/.test(line(vDom, "team", T1, "domain")?.status ?? ""),
    line(vDom, "team", T1, "domain"))

  // ════ §7 WIRING ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§7 wiring — the area is Settings → Website and telephone, linked from the Business administration hub; words only")
  const sidebar = stripped("app/components/settings/SettingsSidebar.tsx"), hub = stripped("app/settings/users/users-management-client.tsx"), page = code("app/settings/phone/page.tsx")
  check("QZ08 wiring — the settings rail names the area (\"Website and telephone\" → /settings/phone) and the Business administration hub links it", /label:\s*'Website and telephone',\s*href:\s*'\/settings\/phone'/.test(sidebar) && /\["\/settings\/phone",\s*"Website and telephone"/.test(hub))
  check("QZ08 wiring — /settings/phone renders the board from its door above the personal phone connection (no new route)",
    /<WebsiteTelephoneBoard\b/.test(page) && /getWebsiteTelephoneBoardAction\(\)/.test(page) && page.indexOf("<WebsiteTelephoneBoard") < page.indexOf("<PhoneConnectForm") && existsSync(join(ROOT, "app/settings/phone/page.tsx")))
  const UI = ["app/settings/phone/page.tsx", "app/components/settings/YourWebsiteCard.tsx", "app/components/settings/SettingsSidebar.tsx", "app/settings/users/users-management-client.tsx"]
  const TELEPHONY = /\btelephony\b/i
  const uiHits = UI.filter((f) => TELEPHONY.test(stripped(f)))
  check("QZ08 wiring — the screens say \"telephone\", never \"telephony\" (0 of 4 files)", uiHits.length === 0, uiHits)
  check("QZ08 wiring POSITIVE CONTROL — the word finder catches \"Telephony\" and passes \"telephone\"", TELEPHONY.test("Phone / Telephony") && !TELEPHONY.test("Website and telephone"))
  const card = stripped("app/components/settings/YourWebsiteCard.tsx")
  // A TEXT render only: `={l.state}` (a prop) and `${l.owner}` (a key or template) are not printed to a person.
  const RAW_ID = /(?<![=$])\{\s*(?:l|line|d|o|r)\.(?:ownerId|requestId|key|addedBy|owner|state|channel)\s*\}/g
  check("QZ08 wiring — the board prints no id, key or state name (0 `{l.ownerId}` / `{d.addedBy}` / `{l.state}` text renders; the domain row names its adder)", (card.match(RAW_ID) ?? []).length === 0 && /addedByName/.test(card), card.match(RAW_ID))
  check("QZ08 wiring POSITIVE CONTROL — the raw-id finder catches the text renders it was written for and passes props, keys and the label form",
    ("<td>{d.addedBy}</td><span>{l.state}</span>".match(RAW_ID) ?? []).length === 2 && ("<li key={l.key}><StateChip state={l.state} />{CHANNEL_LABEL[l.channel]}{`${l.owner}:${l.ownerId}`}</li>".match(RAW_ID) ?? []).length === 0)
  const prov = stripped("lib/voice/number-provisioning.ts")
  const iSpend = prov.indexOf("readTelephoneSpend("), iProbe = prov.indexOf(".select(\"location_id\")"), iBuy = prov.indexOf("purchaseIncomingPhoneNumber(creds")
  check("QZ08 wiring — in the ONE purchase core the spend check and the m1495 probe both run before the provider purchase (source order supplements §3/§4)", iSpend > 0 && iProbe > 0 && iBuy > iSpend && iBuy > iProbe, { iSpend, iProbe, iBuy })
  const site = code("app/site/[slug]/page.tsx")
  check("QZ08 wiring — the office page is the same storefront narrowed to that office's agents, and an unknown or inactive office code is a 404 (never the whole brokerage under an office's name)",
    /\.eq\("office_code",\s*officeCode\)/.test(stripped("app/site/[slug]/page.tsx")) && /\.eq\("location_id",\s*office\.id\)/.test(stripped("app/site/[slug]/page.tsx")) && /officeMissing/.test(site) && /notFound\(\)/.test(site))
  check("QZ08 — 0 network fetches across the whole run (every provider is a counted seam)", G.__QC2.fetches === 0, { fetches: G.__QC2.fetches })

  // ── the render dump (outside the repository) ─────────────────────────────────────────────────────────────────────────
  const dump = process.env.W159QC2_DUMP
  if (dump && boardFn) {
    const out = resolve(dump)
    if (out.startsWith(resolve(process.cwd()) + "/") || out.startsWith(resolve(ROOT) + "/")) console.log(`  (W159QC2_DUMP ${out} is inside the repository — not written)`)
    else {
      fresh({ capCents: 2_500 })
      as(U_LEAD); await quiet(() => requestNumber!({ owner: "team", ownerId: T1, areaCode: "512" })); await quiet(() => requestDomain!({ owner: "team", ownerId: T1, domain: "harborteam.example.com" }))
      as(U_OWN); await quiet(() => requestNumber!({ owner: "location", ownerId: L1 })); await quiet(() => createSite!({ owner: "agent", ownerId: A3 }))
      as(U_AG2); const d = await quiet(() => requestDomain!({ owner: "agent", ownerId: A2, domain: "benseller.example.com" }))
      G.__QC2.dns = async () => [[String(d?.proof?.recordValue ?? "")]]
      await quiet(() => checkDomain!(String(requests().find((r) => r.owner_id === A2)?.id ?? "")))
      const views = { owner: await board(U_OWN), officeHead: await board(U_HEAD), teamLead: await board(U_LEAD), agent: await board(U_AG1) }
      writeFileSync(out, JSON.stringify(views, null, 2))
      console.log(`  (board views written to ${out})`)
    }
  }

  // ── the report ────────────────────────────────────────────────────────────────────────────────────────────────────────
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_QC2_PASS" : "WAVE159_QC2_FAIL")
  if (failed) console.log("FAILED:\n  - " + fails.join("\n  - "))
  console.log(`
BLIND SPOTS
  · SIMULATED database (scripts/in-memory-supabase.ts): no row security, CHECK, FK or trigger — the m1495 CHECK (only a brokerage
    line names an office) and its FK are the packet's own AFTER readback, not exercised here; the absent column is modelled (42703).
    The fake has no \`count: "exact"\`; this guard answers it from the rows the same query returns (withCounts).
  · TWILIO is a counted seam generated from the adapter's own exports: a purchase "succeeds" with a fixture sid and nothing else does
    (webhook binding and carrier registration after a purchase are refused by the seam and are best-effort in the door). No real
    number, price or carrier answer is exercised; Twilio's own billing is not the cap — the cap is ours, enforced before the call.
  · DNS is a stubbed node:dns for lib/platform/custom-domains.ts only; the proof code, the record name and the code match are real.
    No real resolver, propagation delay or DNSSEC is exercised. A PROVED office / team / agent domain is held: the website router
    serves brokerage domains only — routing it is not built here.
  · BYO / port-in numbers (attachOwnedNumber, number-port-in) can also become active numbers beyond the bundle and are NOT cap-gated;
    the staff console (provisionNumberForTenant) buys with enforceTenantAllowance off. Both are CROSS-LANE notes, not proved here.
  · An act-as (impersonation) session reaches the board only as the effective user's own seat; the staff identity is refused (fail closed).
  · The office storefront (/site/<slug>?office=<code>) is checked by source and by the renders, not served here.
  · The business-texting card is read with probeOnly (nothing advanced); per-number registration detail is not shown.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_QC2_FAIL`); process.exit(1) })
