#!/usr/bin/env tsx
/**
 * scripts/wave159-zrb-guard.ts — test:wave159-zrb · WAVE 159 · ROUND Z · REVIEW REPAIRS · LANE ZRB.
 *
 * WHAT IT PROVES, through the REAL product code (never a copy of it), one POSITIVE and one NEGATIVE per finding:
 *   A2  SEND NOW on another agent's edition (app/actions/ai-newsletter.ts sendNewsletter, decided by
 *       lib/kernel/newsletter/assemble.ts decideNewsletterSendNow over lib/auth/agent-work-oversight.ts assertOverseesAgentWork):
 *       every seat of a ONE-office brokerage is driven — the edition's own agent and the owner-of-record seats (broker owner,
 *       broker, broker admin, admin) send AS the agent; a team lead only for an agent on a team they lead; the compliance
 *       officer never sends; another agent never sends; a team lead never sends the owner's brokerage edition.
 *   C5  a provenance hold at send-now answers `held: true` and its reason (and `held: false` when the hold did not land).
 *   B3  the scheduled sender (GET app/api/cron/publish-newsletters): a REFUSED subscriber read after the claim releases the claim
 *       (back to 'scheduled', reason written, one error counted, nobody mailed); a successful zero read is still sent_empty.
 *   A7  a team lead who leads no team keeps their OWN contacts (getContacts and assertCanActOnContact), nobody else's.
 *   A8  the roster reads are paged to the end (lib/kernel/resolve-user-team.ts readRosterPages): under a 500-row server cap the
 *       led team's agent past row 500 stays in the lead's reach, and a team list cut short no longer collapses a lead of SOME
 *       teams into tenant-wide reach; a read past the ceiling refuses rather than return part of a roster.
 *   A9  the whisper stamp (lib/voice/whisper-bridge-status.ts stampWhisperAgentHeard) reads its rows back: zero rows is not "written".
 *   B1  one reading per ad campaign — its newest (lib/video/format-learning.ts loadVideoAdOutcomes): ten daily rolling snapshots
 *       of 300 impressions no longer score as 3,000 and no longer clear MIN_VIDEO_AD_IMPRESSIONS.
 *   B4  each ratio over its own denominator (scoreVideoAdOutcomes): a mixed-NULL cell's hook rate is not diluted; a zero
 *       denominator is not_measured.
 *   B6  the lead lane of the one inbox (lib/kernel/communications.ts loadUniversalInbox): a refused lead history read is SAID
 *       (leadLaneBlocked); an unanswered lead text is unread, an answered one read.
 *   COACH (also-verify a) a refused course-completion read never enrols and is said on the moment (lib/kernel/agent-coaching.ts).
 *   INSIGHT (also-verify b) the investment snapshot measures against the investor's STATED target cap rate
 *       (lib/portal/persona-config.ts getInvestorCriteria) — never an assumed 5% / `|| 6`.
 *   DOCS (also-verify c) the activation checklist no longer says the sender literals ship.
 *
 * DRIVEN over the in-memory database (scripts/in-memory-supabase.ts). Seams installed before any product module loads (keyed by
 * the RESOLVED file): server-only, next/headers, next/cache, next/navigation; lib/supabase/{service,server} (the in-memory client,
 * with a per-query refusal rule and an optional server row cap); the session (require-caller, auth.getUser); the dispatcher
 * (captured, never sent); the brand / tenant compliance gates, the de-conflict gate, the kernel bus, the feature gates; the model
 * and the rent provider (fixtures). SIMULATED: no live database, no row security, no provider, no model. Relative dates from NOW
 * only. Nothing is written inside the repository.
 *
 * Red at base:  W159ZRB_ROOT=<pre-repair tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zrb-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zrb-guard.ts
 * Labels:       "<ID> NEGATIVE" must be red at base; "<ID> POSITIVE" and "<ID> CONTROL" may hold at base too.
 * Last lines:   N passed, M failed · WAVE159_ZRB_PASS | WAVE159_ZRB_FAIL · BLIND SPOTS
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159ZRB_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 100)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** Code tokens are judged on comment-stripped source with string literals blanked (a tombstone or a specimen is not code). */
const codeOnly = (f: string) => blankStrings(stripComments(raw(f)))

// ── env (fixture values; no secret leaves the process) ─────────────────────────────────────────────────────────────────
const ORIGIN = "https://app.example.test"
process.env.NEXT_PUBLIC_APP_URL = ORIGIN
process.env.NEWSLETTER_FROM_DOMAIN = "mail.example.test"
for (const k of Object.keys(process.env)) if (/API_KEY|_TOKEN|_SECRET|SUPABASE/.test(k)) delete process.env[k]
// A coaching moment's state is sealed under a subkey of this key (lib/kernel/agent-coaching.ts sealMoment); a fixture value.
process.env.SECRETS_ENCRYPTION_KEY = "zrb-guard-fixture-key-not-a-secret-0123456789abcdef"

// ── seams ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
type Rule = (table: string, method: string, args: unknown[], write: boolean) => boolean
const G = globalThis as any
G.__ZRB = { mem: null as MemClient | null, seat: null as string | null, session: null as any, sent: [] as any[], compliance: [] as any[], model: 0, net: 0, refuse: null as Rule | null, cap: 0, rent: 0, showingCalls: [] as any[] }
const Z = G.__ZRB
;(globalThis as any).fetch = async () => { Z.net++; throw new Error("network disabled in the ZRB proof") }
const REFUSAL = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
/** The in-memory client does not resolve PostgREST embeds: the fixtures SEED each embedded object on its row and the select's
 *  `alias:table(cols)` is read as the bare key, so the module reads exactly the nested object a real embed would return. */
const rewriteEmbeds = (c: string): string => {
  let s = c, prev = ""
  while (s !== prev) { prev = s; s = s.replace(/(?:(\w+):)?(\w+)(?:!\w+)?\([^()]*\)/g, (_x: string, a: string | undefined, tbl: string) => a ?? tbl) }
  return s
}
/** The client every product module receives: the in-memory database, the signed-in seat (auth.getUser), a per-query REFUSAL
 *  rule (a resolved 42501, exactly as supabase-js resolves one), and an optional server ROW CAP on reads (PostgREST max-rows). */
Z.base = () => {
  const m: any = Z.mem
  m.auth = { getUser: async () => ({ data: { user: Z.seat ? { id: Z.seat, email: `${String(Z.seat).slice(0, 8)}@example.test`, user_metadata: {}, app_metadata: {} } : null }, error: Z.seat ? null : { message: "no session" } }) }
  if (typeof m.rpc !== "function") m.rpc = async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modelled (refused, not faked)`, code: "42883" } })
  return new Proxy(m, {
    get(t: any, k: string | symbol, r: any) {
      if (k !== "from") return Reflect.get(t, k, r)
      return (table: string) => {
        const b: any = t.from(table)
        let refused = false, write = false
        const p: any = new Proxy(b, {
          get(bt: any, bk: string | symbol) {
            if (bk === "then") {
              if (refused) return (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(REFUSAL).then(res, rej)
              const cap = Number(Z.cap) || 0
              if (cap > 0 && !write) return (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => bt.then((v: any) => (v && Array.isArray(v.data) && v.data.length > cap ? { ...v, data: v.data.slice(0, cap) } : v)).then(res, rej)
              return bt.then.bind(bt)
            }
            if (bk === "maybeSingle" || bk === "single") return refused ? async () => REFUSAL : bt[bk].bind(bt)
            const v = bt[bk]
            if (typeof v !== "function") return v
            return (...args: unknown[]) => {
              if (bk === "insert" || bk === "update" || bk === "upsert" || bk === "delete") write = true
              const a = bk === "select" && typeof args[0] === "string" ? [rewriteEmbeds(args[0] as string), ...args.slice(1)] : args
              const rule = Z.refuse as Rule | null
              if (rule && rule(table, String(bk), a, write)) refused = true
              const out = v.apply(bt, a)
              return out === bt ? p : out
            }
          },
        })
        return p
      }
    },
  }) as MemClient
}
const S = "globalThis.__ZRB"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
/** Each stub re-exports the REAL module and overrides only the names below (a local export wins over `export *`). */
const BY_URL: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.base() }`,
  "lib/supabase/server.ts": `export async function createClient(){ return ${S}.base() }; export async function createServerClient(){ return ${S}.base() }`,
  "lib/providers/dispatch.ts": `const ok = (a) => { ${S}.sent.push(a); return { success: true, messageId: "m-" + ${S}.sent.length } }; export async function dispatchEmail(a){ return ok(a) }; export async function dispatchPlatformEmail(a){ return ok(a) }; export async function dispatchSms(a){ return ok(a) }; export async function dispatchDirectMail(a){ return ok(a) }; export async function dispatchVideo(a){ return ok(a) }`,
  "lib/kernel/deconflict.ts": "export async function evaluateBroadcastDeconflict(){ return { allowed: true } }",
  "lib/kernel/tenant-config-reads.ts": `export async function evaluateTenantOutbound(p){ ${S}.compliance.push(p); return { allowed: true, violations: [] } }; export async function applyTenantBrandVoice(a){ return { content: a.content } }`,
  "lib/kernel/notification-engine.ts": "export async function processKernelEvent(){ return {} }",
  "lib/kernel/composition-gate.ts": "export async function checkAssetReadiness(){ return { kind: 'not_staged', reason: 'fixture' } }",
  "lib/kernel/write-sentinel.ts": "export async function sentinelWrite(_svc, p){ return await p }",
  "lib/cron-auth.ts": "export function verifyCronAuth(){ return null }",
  "lib/notifications/buyer-preferences.ts": "export function resolveBuyerNotificationPreferences(){ return {} }; export function buyerWantsNotification(){ return true }",
  "lib/marketing/engagement-rollup.ts": "export async function rollupNewsletterCampaignRates(){ return { refusals: [] } }",
  "lib/kernel/manager-signals.ts": "export async function publishManagerSignal(){ return {} }",
  "lib/kernel/emit.ts": "export async function emitKernelEvent(){ return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }",
  "lib/kernel/0.1-feature-access.ts": "export async function canAccessFeature(){ return { allowed: true } }; export async function incrementFeatureUsage(){ return { success: true } }",
  "lib/billing/billing-access.ts": "export async function mayUseFeature(){ return { allowed: true } }",
  "lib/ai/generate.ts": `export async function generateObject(){ ${S}.model++; throw new Error("model disabled in the ZRB proof") }; export async function generateAIJSON(){ ${S}.model++; return { data: null } }; export async function generateAIText(){ ${S}.model++; return { text: "" } }`,
  "lib/ai/gateway-chat.ts": `export async function gatewayChatJSON(){ ${S}.model++; throw new Error("model disabled in the ZRB proof") }`,
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${S}.model++; throw new Error("model disabled") }; export async function generateObjectRouted(){ ${S}.model++; throw new Error("model disabled") }`,
  "lib/auth/require-caller.ts": `export async function getStaffAgentContext(){ return ${S}.session ?? { userId: "", agentId: null, brokerageId: null, teamId: null, userType: "", role: "", isAuthenticated: false } }`,
  "lib/kernel/brand-compliance.ts": "export async function checkBrandCompliance(){ return { passed: true, violations: [] } }",
  "lib/identity/ensure-agent-context.ts": "export async function ensureAgentContextInPlace(){}",
  // The rent provider: a fixed provider-sourced median (a fixture), so the cap-rate arithmetic under test is deterministic.
  "lib/property/rent-estimate.ts": "export async function estimateMonthlyRentFromComps(){ globalThis.__ZRB.rent++; return { kind: 'provider_sourced_rent_comps', provider: 'rentcast', label: 'Median asking rent (fixture)', available: true, monthlyRent: 2000, rangeLow: 1800, rangeHigh: 2200, sampleSize: 5, comps: [], unavailableNote: null, unavailableReason: null, eligibilityReason: null } }",
}
// The canonical showing door the smart-insights wrapper forwards to: counted, never run (it is not this lane's door).
BY_URL["app/actions/showings.ts"] = `export async function requestShowing(d){ ${S}.showingCalls.push(d); return { success: true, data: { id: "showing-request-fixture" } } }`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/navigation": "export function useRouter(){ return {} }; export function usePathname(){ return '' }; export function useSearchParams(){ return new URLSearchParams() }; export function useParams(){ return {} }; export function redirect(u){ throw new Error('redirect ' + u) }; export function notFound(){ throw new Error('not found') }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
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
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    return { url: dataUrl(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`), shortCircuit: true }
  },
})
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { const err = String((e as Error)?.message ?? e).slice(0, 400); console.log(`  (could not load ${p}: ${err})`); return { __err: err } } }
const fn = (m: any, n: string): ((...a: any[]) => Promise<any>) | null => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
async function quiet<R>(f: () => Promise<R>): Promise<{ r: R | undefined; threw: string | null }> {
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return { r: await f(), threw: null } } catch (x) { return { r: undefined, threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}
/** Make `db` the database every seam answers from, with this refusal rule and row cap, and return the client a module gets. */
function use(db: MemClient, o: { seat?: string | null; refuse?: Rule | null; cap?: number } = {}): MemClient {
  Z.mem = db; Z.seat = o.seat ?? null; Z.refuse = o.refuse ?? null; Z.cap = o.cap ?? 0; Z.sent = []; Z.compliance = []
  return Z.base() as MemClient
}
/** Plain words a person reads: no snake_case key, no uuid. */
const ENGLISH = (s: string) => s.length > 0 && !/\b[a-z]+_[a-z_]+\b/.test(s) && !/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/.test(s)

// ── ids and clock (fixed, uuid-shaped; every date relative to NOW) ───────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const NOW = new Date()
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
const HOUR = 3_600_000, DAY = 86_400_000
const BA = id("1", 1)
const LA1 = id("2", 1)
const T1 = id("3", 1), T2 = id("3", 2)
const U = { own: id("a", 1), brk: id("a", 2), badm: id("a", 3), adm: id("a", 4), tl1: id("a", 5), tl2: id("a", 6), co: id("a", 7), ag1: id("a", 8), ag2: id("a", 9), tl3: id("a", 10) }
const AG1 = id("c", 1), AG2 = id("c", 2), AG_TL3 = id("c", 3)
const C1 = id("e", 1), C2 = id("e", 2), C3 = id("e", 3), C_TL3 = id("e", 4)
const LST_SOLD = id("d", 1)

/** THE ONE-OFFICE BROKERAGE: one active office, two teams (T1 led by tl1 holds agent 1; T2 led by tl2 holds agent 2), a team lead
 *  (tl3) who leads no team but has an agents row of their own, every tenant-admin seat, and a stored plan tier that is not a team
 *  tier (no tenant principal). resolveRecordGateScope answers tenant-wide for EVERY seat here — the A2 root cause. */
function oneOffice(): MemClient {
  const usr = (uid: string, t: string, team: string | null = null, loc: string | null = null, first = "Fixture"): Row =>
    ({ id: uid, brokerage_id: BA, user_type: t, platform_role: null, location_id: loc, team_id: team, team_role: null, first_name: first, last_name: "Seat", email: `${uid.slice(0, 4)}.${t}@example.test` })
  const ag = (aid: string, uid: string, team: string | null, first: string): Row =>
    ({ id: aid, user_id: uid, brokerage_id: BA, team_id: team, location_id: LA1, is_active: true, public_slug: first.toLowerCase(), phone_office: "239-555-0142", phone_mobile: null, photo_url: null, license_number: "SL3300001", license_state: "FL", users: { first_name: first, last_name: "Agent", location_id: LA1 } })
  const contact = (cid: string, agentId: string | null, email: string, team: string | null = null): Row =>
    ({ id: cid, contact_id: cid.replace(/^e/, "f"), brokerage_id: BA, agent_id: agentId, team_id: team, location_id: LA1, contact_persona: "first_time", city: "Naples", state: "FL", zip_code: "34102", email, first_name: "Reader", last_name: cid.slice(-2), status: "active", email_opt_out: false, sms_opt_out: false, deleted_at: null, last_contacted_at: null, created_at: ago(30 * DAY) })
  const contacts = [contact(C1, AG1, "reader1@example.test"), contact(C2, AG1, "reader2@example.test"), contact(C3, AG2, "reader3@example.test"), contact(C_TL3, AG_TL3, "own.tl3@example.test")]
  const sub = (n: number, agentId: string, c: Row): Row => ({ id: id("9", n), brokerage_id: BA, agent_id: agentId, contact_id: c.id, email: c.email, first_name: c.first_name, last_name: c.last_name, status: "subscribed",
    contact: { id: c.id, email: c.email, first_name: c.first_name, last_name: c.last_name, contact_persona: c.contact_persona, city: c.city, state: c.state, zip_code: c.zip_code } })
  return memSupabase({
    brokerages: [{ id: BA, name: "Cedar Realty", dba: null, address: "410 Harbor Street", address_line2: null, city: "Naples", state: "FL", zip: "34102", phone: "239-555-0100", primary_color: "#1f4e5f", logo_url: null, website: null, license_number: "BK3000001", license_state: "FL", plan_tier: "brokerage", billing_metadata: null }],
    locations: [{ id: LA1, brokerage_id: BA, status: "active", managing_broker_user_id: U.brk, name: "Harbor", dba: null, legal_name: null, license_number: null, license_state: null, brand_overrides: null }],
    teams: [
      { id: T1, brokerage_id: BA, location_id: LA1, name: "Team One", team_lead_id: U.tl1, deleted_at: null, created_at: ago(400 * DAY) },
      { id: T2, brokerage_id: BA, location_id: LA1, name: "Team Two", team_lead_id: U.tl2, deleted_at: null, created_at: ago(300 * DAY) },
    ],
    users: [
      usr(U.own, "broker_owner", null, null, "Elena"), usr(U.brk, "broker", null, LA1, "Owen"), usr(U.badm, "broker_admin", null, null, "Bea"), usr(U.adm, "admin", null, null, "Ada"),
      usr(U.tl1, "team_lead", T1, LA1, "Tara"), usr(U.tl2, "team_lead", T2, LA1, "Theo"), usr(U.co, "compliance_officer", null, null, "Cora"),
      usr(U.ag1, "agent", T1, LA1, "Maya"), usr(U.ag2, "agent", T2, LA1, "Dan"), usr(U.tl3, "team_lead", null, LA1, "Tomas"),
    ],
    agents: [ag(AG1, U.ag1, T1, "Maya"), ag(AG2, U.ag2, T2, "Dan"), ag(AG_TL3, U.tl3, null, "Tomas")],
    team_members: [], organization_members: [], user_role_assignments: [], role_assignments: [], impersonation_sessions: [],
    contacts,
    newsletter_subscribers: [sub(1, AG1, contacts[0]), sub(2, AG1, contacts[1]), sub(3, AG2, contacts[2])],
    listings: [{ id: LST_SOLD, brokerage_id: BA, agent_id: AG1, address: "18 Bayview Court", city: "Naples", state: "FL", list_price: 725000, status: "sold", deleted_at: null, updated_at: ago(DAY) }],
    newsletter_campaigns: [], newsletter_sections: [], newsletter_sends: [], newsletter_scheduled_sends: [], newsletter_seo_scores: [], asset_persona_renders: [],
    qr_codes: [], qr_scan_events: [], agent_action_ledger: [], lifecycle_events: [], marketing_asset_qr_links: [], marketing_campaigns: [], tenant_custom_domains: [],
    global_settings: [], brokerage_brand_settings: [], brand_voice_profile: [], activities: [], notifications: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]], qr_codes: [["slug"]] } }) as MemClient
}
function campaign(db: MemClient, over: Record<string, unknown> = {}): string {
  const cid = id("7", db.tables.newsletter_campaigns.length + 1)
  db.tables.newsletter_campaigns.push({ id: cid, brokerage_id: BA, agent_id: AG1, created_by: U.ag1, campaign_name: "Spring in Naples", subject_line: "Spring in Naples",
    content: "<p>A short note on what buyers asked about this month, and how to reach me.</p>", status: "draft", approval_status: "approved", is_ai_generated: false,
    send_date: null, marketing_campaign_id: null, defer_reason: null, created_at: ago(2 * DAY), ...over })
  return cid
}
const seatOf: Record<string, { userId: string; agentId: string | null; userType: string }> = {
  "the edition's own agent": { userId: U.ag1, agentId: AG1, userType: "agent" },
  "the broker owner": { userId: U.own, agentId: null, userType: "broker_owner" },
  "the office broker": { userId: U.brk, agentId: null, userType: "broker" },
  "the broker admin": { userId: U.badm, agentId: null, userType: "broker_admin" },
  "the admin": { userId: U.adm, agentId: null, userType: "admin" },
  "the lead of the agent's team": { userId: U.tl1, agentId: null, userType: "team_lead" },
  "the lead of ANOTHER team": { userId: U.tl2, agentId: null, userType: "team_lead" },
  "the compliance officer": { userId: U.co, agentId: null, userType: "compliance_officer" },
  "another agent": { userId: U.ag2, agentId: AG2, userType: "agent" },
}
const session = (s: { userId: string; agentId: string | null; userType: string }) => ({ userId: s.userId, agentId: s.agentId, brokerageId: BA, teamId: null, userType: s.userType, role: s.userType, isAuthenticated: true })

async function main() {
  console.log(`\nwave159-zrb-guard — round Z review repairs, lane ZRB (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const SEND = await load("app/actions/ai-newsletter.ts")
  const CRON = await load("app/api/cron/publish-newsletters/route.ts")
  const ASM = await load("lib/kernel/newsletter/assemble.ts")
  const sendNow = fn(SEND, "sendNewsletter"), GET = fn(CRON, "GET"), decide = fn(ASM, "decideNewsletterSendNow")
  const drive = async (db: MemClient, nid: string, who: { userId: string; agentId: string | null; userType: string }, refuse: Rule | null = null) => {
    use(db, { refuse }); Z.session = session(who)
    const r = sendNow ? await quiet(() => sendNow({ newsletterId: nid })) : { r: undefined, threw: absent("sendNewsletter") }
    Z.refuse = null
    return { r: (r.r ?? {}) as any, threw: r.threw, sent: [...Z.sent] as any[], camp: db.tables.newsletter_campaigns.find((x: Row) => x.id === nid) }
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A2 · SEND NOW on another agent's edition — every seat of a one-office brokerage, through sendNewsletter")
  {
    const expectSend = new Set(["the edition's own agent", "the broker owner", "the office broker", "the broker admin", "the admin", "the lead of the agent's team"])
    for (const [label, who] of Object.entries(seatOf)) {
      const db = oneOffice()
      const nid = campaign(db)
      const d = await drive(db, nid, who)
      const to = d.sent.map((m) => m.to).sort().join(",")
      if (expectSend.has(label)) {
        check(`A2 POSITIVE — ${label} sends agent 1's edition now: agent 1's two readers, signed AS agent 1 (never the sender's own list or signature)`,
          d.r.success === true && to === "reader1@example.test,reader2@example.test" && d.sent.every((m) => m.userId === U.ag1), { r: d.r, threw: d.threw, to, as: d.sent.map((m) => m.userId).slice(0, 1) })
      } else if (label === "the compliance officer") {
        check("A2 NEGATIVE — the compliance officer may NOT send an agent's edition now (they approve in the recorded queue); refused in plain words, 0 mailed",
          d.r.success === false && d.sent.length === 0 && /compliance officer approves a newsletter in the approval queue/.test(String(d.r.error ?? "")) && ENGLISH(String(d.r.error ?? "")), { r: d.r, sent: to })
      } else if (label === "the lead of ANOTHER team") {
        check("A2 NEGATIVE — the lead of ANOTHER team may NOT send agent 1's edition (a one-office tenant no longer reads as tenant-wide for a team lead); refused in words, 0 mailed",
          d.r.success === false && d.sent.length === 0 && /A team lead can send the issues of agents on a team they lead/.test(String(d.r.error ?? "")), { r: d.r, sent: to })
      } else {
        check(`A2 CONTROL — ${label} may not send agent 1's edition (refused, 0 mailed)`, d.r.success === false && d.sent.length === 0, { r: d.r, sent: to })
      }
    }
    // The owner's BROKERAGE edition (no agents row): an owner-of-record seat may send it, a team lead may not.
    {
      const db = oneOffice()
      const nid = campaign(db, { agent_id: null, created_by: U.own })
      const byBroker = await drive(db, nid, seatOf["the office broker"])
      check("A2 POSITIVE — the office broker sends the OWNER's brokerage edition: every reader once, signed as the owner's seat",
        byBroker.r.success === true && byBroker.sent.map((m) => m.to).sort().join(",") === "reader1@example.test,reader2@example.test,reader3@example.test" && byBroker.sent.every((m) => m.userId === U.own), { r: byBroker.r, to: byBroker.sent.map((m) => m.to) })
      const db2 = oneOffice()
      const nid2 = campaign(db2, { agent_id: null, created_by: U.own })
      const byLead = await drive(db2, nid2, seatOf["the lead of the agent's team"])
      check("A2 NEGATIVE — a team lead may NOT send the owner's brokerage edition (it reached every tenant reader at base), 0 mailed",
        byLead.r.success === false && byLead.sent.length === 0, { r: byLead.r, sent: byLead.sent.map((m) => m.to) })
      const db3 = oneOffice()
      const nid3 = campaign(db3, { agent_id: null, created_by: U.co })
      const ownCo = await drive(db3, nid3, seatOf["the compliance officer"])
      check("A2 NEGATIVE — the compliance officer's OWN brokerage edition is not sent from this door either: HELD with the reason in words, 0 mailed",
        ownCo.r.success === false && ownCo.sent.length === 0 && ownCo.r.held === true && ownCo.r.reason === "brokerage_edition:compliance_creator_unowned" && /written from a compliance account/.test(String(ownCo.r.error ?? "")), { r: ownCo.r, sent: ownCo.sent.length })
    }
    // A reach that cannot be READ refuses (fail closed) and says so.
    {
      const db = oneOffice()
      const nid = campaign(db)
      const blind = await drive(db, nid, seatOf["the lead of the agent's team"], (t, m) => t === "teams" && m === "select")
      check("A2 NEGATIVE — a team lead whose team cannot be READ is refused (fail closed) with the reason in words, 0 mailed",
        blind.r.success === false && blind.sent.length === 0 && /could not be confirmed/.test(String(blind.r.error ?? "")), { r: blind.r, sent: blind.sent.length })
    }
    // The pure decision, on the reach shapes the oversight rule answers.
    if (decide) {
      const AUD = { ok: true, edition: "agent", agentId: AG1, agentLocationId: LA1, agentTeamId: T1, actorUserId: U.ag1, actorRole: "agent" }
      const d = (reach: unknown, s: Record<string, unknown> = {}): any => decide({ session: { userId: U.brk, agentId: null, reach, ...s }, audience: AUD, review: null, held: [] })
      const ok = d({ ok: true }), co = d({ ok: true, complianceReview: true }), no = d({ ok: false }), blindR = d({ ok: false, unreadable: true }), unasked = d(null)
      check("A2 POSITIVE — PURE: a reach the oversight rule granted sends AS the edition's agent", ok?.send === true && ok.actorUserId === U.ag1, ok)
      check("A2 NEGATIVE — PURE: a compliance REVIEW reach, a refused reach, an unreadable reach and an un-asked reach all refuse, each in its own words",
        co?.send === false && co.reason === "send_now:compliance_approves" && no?.send === false && no.reason === "send_now:not_your_edition" && blindR?.send === false && blindR.reason === "send_now:reach_unreadable" && unasked?.send === false && [co, no, blindR].every((x: any) => ENGLISH(String(x?.words ?? "").replace(/^Not sent\. /, ""))), { co, no, blindR, unasked })
    } else check("A2 POSITIVE — PURE decision loads", false, absent("decideNewsletterSendNow"))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C5 · a provenance HOLD at send-now says it held, and why")
  {
    const issue = JSON.stringify([{ section_type: "property_highlight", type: "active_listing", title: "18 Bayview Court", content: "<p>Listed at $725,000.</p>", target_personas: [], provenance: [{ kind: "listing", listingId: LST_SOLD }] }])
    const db = oneOffice()
    const nid = campaign(db, { content: issue })
    const d = await drive(db, nid, seatOf["the edition's own agent"])
    check("C5 NEGATIVE — a sold listing in the issue HOLDS it and the answer says so: held: true and the reason (provenance_invalid:listing_sold:…)",
      d.r.success === false && d.r.held === true && /^provenance_invalid:listing_sold:/.test(String(d.r.reason ?? "")), d.r)
    check("C5 POSITIVE — …the hold is recorded (deferred, back to review, the same reason) and nobody is mailed",
      d.camp?.status === "deferred" && d.camp.approval_status === "pending_review" && /^provenance_invalid:listing_sold:/.test(String(d.camp.defer_reason ?? "")) && d.sent.length === 0, { status: d.camp?.status, approval: d.camp?.approval_status, reason: d.camp?.defer_reason, sent: d.sent.length })
    const db2 = oneOffice()
    const nid2 = campaign(db2, { content: issue })
    const unrec = await drive(db2, nid2, seatOf["the edition's own agent"], (t, m) => t === "newsletter_campaigns" && m === "update")
    check("C5 NEGATIVE — when the hold could NOT be recorded the answer says held: false (never claims a hold that did not land), still with the reason",
      unrec.r.success === false && unrec.r.held === false && /^provenance_invalid:/.test(String(unrec.r.reason ?? "")) && unrec.sent.length === 0, unrec.r)
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B3 · the scheduled sender: an unreadable audience after the claim releases the claim; a real zero is sent_empty")
  {
    const runCron = async (db: MemClient, refuse: Rule | null) => {
      use(db, { refuse })
      const out = GET ? await quiet(async () => (await GET(new Request(`${ORIGIN}/api/cron/publish-newsletters`) as never)).json()) : { r: undefined, threw: absent("publish-newsletters GET") }
      Z.refuse = null
      return { body: out.r as any, threw: out.threw, sent: [...Z.sent] }
    }
    const due = { status: "scheduled", approval_status: "approved", send_date: ago(DAY) }
    const db = oneOffice()
    const nid = campaign(db, due)
    const refused = await runCron(db, (t) => t === "newsletter_subscribers")
    const c = db.tables.newsletter_campaigns.find((x: Row) => x.id === nid)
    const res = (refused.body?.results ?? []).find((x: any) => x.campaign_id === nid)
    check("B3 NEGATIVE — a REFUSED subscriber read after the claim releases it: back to 'scheduled' with the reason written, one error counted, nobody mailed (it was stamped SENT to nobody)",
      c?.status === "scheduled" && /^subscribers_unreadable:/.test(String(c?.defer_reason ?? "")) && res?.outcome === "held_unread_audience" && res?.errors === 1 && res?.sent === 0 && refused.sent.length === 0,
      { status: c?.status, reason: c?.defer_reason, result: res, threw: refused.threw })
    const db2 = oneOffice()
    const nid2 = campaign(db2, due)
    const stuck = await runCron(db2, (t, m, a) => (t === "newsletter_subscribers") || (t === "newsletter_campaigns" && m === "update" && (a[0] as Row | undefined)?.status === "scheduled"))
    const c2 = db2.tables.newsletter_campaigns.find((x: Row) => x.id === nid2)
    const res2 = (stuck.body?.results ?? []).find((x: any) => x.campaign_id === nid2)
    check("B3 NEGATIVE — when the release itself is refused the run SAYS the issue is left in 'sending' for a person (error counted, never 'sent')",
      c2?.status === "sending" && res2?.errors === 1 && /needs a person/.test(String(res2?.reason ?? "")) && stuck.sent.length === 0, { status: c2?.status, result: res2 })
    const db3 = oneOffice()
    db3.tables.newsletter_subscribers = db3.tables.newsletter_subscribers.filter((s: Row) => s.agent_id !== AG1)
    const nid3 = campaign(db3, due)
    const empty = await runCron(db3, null)
    const c3 = db3.tables.newsletter_campaigns.find((x: Row) => x.id === nid3)
    const res3 = (empty.body?.results ?? []).find((x: any) => x.campaign_id === nid3)
    check("B3 POSITIVE — a SUCCESSFUL read that finds no reader is still sent_empty (status 'sent', no error) — the release is only for a read that failed",
      c3?.status === "sent" && res3?.outcome === "sent_empty" && res3?.errors === 0, { status: c3?.status, result: res3, threw: empty.threw })
    const db4 = oneOffice()
    const nid4 = campaign(db4, due)
    const okRun = await runCron(db4, null)
    const c4 = db4.tables.newsletter_campaigns.find((x: Row) => x.id === nid4)
    check("B3 CONTROL — the same issue with a readable list mails agent 1's two readers and is marked sent",
      c4?.status === "sent" && okRun.sent.map((m: any) => m.to).sort().join(",") === "reader1@example.test,reader2@example.test", { status: c4?.status, reason: c4?.defer_reason, to: okRun.sent.map((m: any) => m.to) })
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A7 · a team lead who leads no team keeps their OWN contacts (list and gate), nobody else's")
  {
    const CT = await load("app/actions/contacts.ts")
    const CA = await load("lib/auth/contact-access.ts")
    const list = fn(CT, "getContacts"), gate = fn(CA, "assertCanActOnContact")
    const ids = (r: any) => ((r?.contacts ?? []) as Row[]).map((c) => c.id).sort()
    use(oneOffice(), { seat: U.tl3 })
    const mine = list ? (await quiet(() => list({}))).r : null
    check("A7 NEGATIVE — getContacts for a team lead between teams lists their OWN contact (it listed nothing — an impossible filter)", JSON.stringify(ids(mine)) === JSON.stringify([C_TL3]), { got: ids(mine), r: mine?.error })
    use(oneOffice(), { seat: U.tl3 })
    const own = gate ? (await quiet(() => gate(C_TL3, { intent: "read" }))).r as any : null
    check("A7 NEGATIVE — the contact gate admits that team lead to their OWN contact (it refused it)", own?.ok === true, own)
    use(oneOffice(), { seat: U.tl3 })
    const other = gate ? (await quiet(() => gate(C1, { intent: "read" }))).r as any : null
    check("A7 CONTROL — …and still refuses another agent's contact (own work only, never the tenant)", other?.ok === false, other)
    use(oneOffice(), { seat: U.tl1 })
    const led = list ? (await quiet(() => list({}))).r : null
    check("A7 POSITIVE — the lead of team one lists team one's contacts only (agent 1's two), not team two's and not the other lead's own", JSON.stringify(ids(led)) === JSON.stringify([C1, C2].sort()), { got: ids(led), r: led?.error })
    const LV = await load("lib/auth/lead-visibility.ts")
    const orFilter = fn(LV, "teamContactOrFilter") as unknown as ((s: unknown) => string | null) | null
    const inScope = fn(LV, "teamContactInScope") as unknown as ((s: unknown, r: unknown) => boolean) | null
    if (orFilter && inScope) {
      const empty = { kind: "none", brokerageId: BA, ownAgentIds: [] as string[] }
      check("A7 CONTROL — a team-less slice (no own agents rows) still admits nothing: an impossible filter, never 'no filter'", /^id\.eq\./.test(String(orFilter(empty))) && inScope(empty, { agentId: AG1, teamId: T1 }) === false && inScope({ kind: "none", brokerageId: BA }, { agentId: AG1 }) === false)
    } else check("A7 CONTROL — the scope helpers load", false, absent("teamContactOrFilter / teamContactInScope"))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A8 · the roster reads are paged to the end — a 500-row server cap no longer truncates reach")
  {
    const LV = await load("lib/auth/lead-visibility.ts")
    const RT = await load("lib/kernel/resolve-user-team.ts")
    const contactScope = fn(LV, "resolveTeamLeadContactScope"), leadVis = fn(LV, "resolveLeadVisibility"), pages = fn(RT, "readRosterPages")
    const CAP = 500
    // 600 agents: 599 on no team, and the one agent on team one LAST (its id sorts last and it was inserted last).
    const AG_LATE = id("f", 999), U_LATE = id("b", 999), C_LATE = id("e", 999)
    const bigRoster = (): MemClient => {
      const db = oneOffice()
      for (let n = 1; n <= 599; n++) db.tables.agents.push({ id: id("5", n), user_id: id("4", n), brokerage_id: BA, team_id: null, location_id: LA1, is_active: true })
      db.tables.agents.push({ id: AG_LATE, user_id: U_LATE, brokerage_id: BA, team_id: T1, location_id: LA1, is_active: true })
      db.tables.contacts.push({ id: C_LATE, contact_id: id("f", 998), brokerage_id: BA, agent_id: AG_LATE, team_id: null, location_id: LA1, first_name: "Late", last_name: "Roster", email: "late@example.test", deleted_at: null, last_contacted_at: null, created_at: ago(DAY) })
      return db
    }
    const capped = use(bigRoster(), { cap: CAP })
    const sc = contactScope ? (await quiet(() => contactScope(capped, { userId: U.tl1, brokerageId: BA }))).r as any : null
    check("A8 NEGATIVE — under a 500-row server cap, the led team's agent at row 600 is in the team lead's scope (it was cut off with the page)",
      sc?.ok === true && sc.scope?.kind === "team" && (sc.scope.agentIds ?? []).includes(AG_LATE), sc?.ok ? { kind: sc.scope?.kind, agents: sc.scope?.agentIds?.length, hasLate: (sc.scope?.agentIds ?? []).includes(AG_LATE) } : sc)
    const CT = await load("app/actions/contacts.ts")
    const list = fn(CT, "getContacts")
    use(bigRoster(), { seat: U.tl1, cap: CAP })
    const lr = list ? (await quiet(() => list({}))).r as any : null
    check("A8 NEGATIVE — …so that agent's contact is in the team lead's contact list, read through getContacts under the same cap", ((lr?.contacts ?? []) as Row[]).some((c) => c.id === C_LATE), { n: (lr?.contacts ?? []).length, err: lr?.error })
    const uncapped = use(bigRoster())
    const sc0 = contactScope ? (await quiet(() => contactScope(uncapped, { userId: U.tl1, brokerageId: BA }))).r as any : null
    check("A8 CONTROL — with no cap the same roster puts that agent in scope (the cap, not the roster, was the difference)", sc0?.ok === true && (sc0.scope?.agentIds ?? []).includes(AG_LATE))
    // The collapse: a lead of 500 of 501 teams, the 501st past the cap.
    const manyTeams = (): MemClient => {
      const db = oneOffice()
      db.tables.teams = []
      for (let n = 1; n <= 500; n++) db.tables.teams.push({ id: id("6", n), brokerage_id: BA, location_id: LA1, name: `Team ${n}`, team_lead_id: U.tl1, deleted_at: null, created_at: ago((600 - n) * DAY) })
      db.tables.teams.push({ id: id("f", 501), brokerage_id: BA, location_id: LA1, name: "The other team", team_lead_id: U.tl2, deleted_at: null, created_at: ago(10 * DAY) })
      return db
    }
    const mt = use(manyTeams(), { cap: CAP })
    const vis = leadVis ? (await quiet(() => leadVis(mt, { userId: U.tl1, userType: "team_lead", brokerageId: BA, platformRole: null }))).r as any : null
    check("A8 NEGATIVE — a lead of 500 of 501 teams is NOT collapsed to tenant-wide reach when the team list is cut at 500 (the collapse rule saw only their own teams)",
      vis?.allowed === true && vis.scope?.kind === "team", vis ? { allowed: vis.allowed, kind: vis.scope?.kind, teams: vis.scope?.teamIds?.length, reason: vis.reason } : null)
    const mt0 = use(manyTeams())
    const vis0 = leadVis ? (await quiet(() => leadVis(mt0, { userId: U.tl1, userType: "team_lead", brokerageId: BA, platformRole: null }))).r as any : null
    check("A8 CONTROL — with no cap the same lead is team-scoped (500 teams), never tenant-wide", vis0?.allowed === true && vis0.scope?.kind === "team" && (vis0.scope?.teamIds ?? []).length === 500)
    if (pages) {
      const endless = await pages(async (from: number, to: number) => ({ data: Array.from({ length: to - from + 1 }, (_x, i) => ({ id: `r${from + i}` })), error: null }))
      check("A8 POSITIVE — a roster read still going past the ceiling REFUSES in words rather than return part of a roster", endless?.ok === false && /refused rather than read in part/.test(String(endless.error ?? "")), endless?.ok === false ? endless : { ok: endless?.ok, rows: endless?.rows?.length })
      let calls = 0
      const midRefusal = await pages(async (from: number, to: number) => (++calls === 2 ? { data: null, error: { message: "permission denied (fixture)" } } : { data: Array.from({ length: to - from + 1 }, (_x, i) => ({ id: `r${from + i}` })), error: null }))
      check("A8 POSITIVE — a page refused part-way refuses the WHOLE read (fail closed), never the pages before it", midRefusal?.ok === false && /permission denied/.test(String(midRefusal.error ?? "")), midRefusal)
      const two = await pages(async (from: number, to: number) => ({ data: Array.from({ length: Math.max(0, Math.min(to, 700 - 1) - from + 1) }, (_x, i) => ({ id: `r${from + i}` })), error: null }))
      check("A8 POSITIVE — a 700-row table is read whole across two pages and ends on the short page", two?.ok === true && two.rows.length === 700)
    } else check("A8 POSITIVE — the paged roster reader exists", false, absent("readRosterPages"))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A9 · the whisper stamp reads its rows back: zero rows is not 'written'")
  {
    const WB = await load("lib/voice/whisper-bridge-status.ts")
    const stamp = fn(WB, "stampWhisperAgentHeard")
    const VC = id("8", 1)
    const voiceDb = (withLog: boolean) => memSupabase({ voice_calls: [{ id: VC, brokerage_id: BA, vendor_call_id: "CA-fixture-1" }], call_whisper_logs: withLog ? [{ id: id("8", 2), voice_call_id: VC, whisper_text: "Buyer lead, asked about a tour", agent_heard: null, delivered_at: ago(60_000) }] : [] }, { uuidIds: true }) as MemClient
    const params = { callSid: "CA-fixture-1", brokerageId: BA, callStatus: "completed", callDuration: "14" }
    use(voiceDb(false))
    const miss = stamp ? (await quiet(() => stamp(params))).r as any : null
    check("A9 NEGATIVE — a status callback whose call has NO whisper row answers ok: false, written: false, with the reason (it answered written: true)", miss?.ok === false && miss.written === false && /nothing was written/.test(String(miss.error ?? "")), miss)
    const db = voiceDb(true); use(db)
    const hit = stamp ? (await quiet(() => stamp(params))).r as any : null
    check("A9 POSITIVE — with the whisper row present the stamp lands (ok, written) and the row says the agent heard it", hit?.ok === true && hit.written === true && db.tables.call_whisper_logs[0]?.agent_heard === true, { hit, row: db.tables.call_whisper_logs[0] })
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B1 / B4 · video-ad learning: one reading per campaign (its newest); each ratio over its own denominator")
  {
    const FL = await load("lib/video/format-learning.ts")
    const loadOut = fn(FL, "loadVideoAdOutcomes"), score = fn(FL, "scoreVideoAdOutcomes") as unknown as ((rows: any[]) => any[]) | null
    const MIN = Number(FL?.MIN_VIDEO_AD_IMPRESSIONS ?? 1000)
    const CAMP = id("9", 101), CAMP2 = id("9", 102), MA = id("9", 201), MA2 = id("9", 202)
    const adDb = (perf: Row[], campaigns: Array<[string, string, string]> = [[CAMP, MA, "market_update"]]) => memSupabase({
      ad_creative_variations: campaigns.map(([c, m], i) => ({ id: id("9", 300 + i), brokerage_id: BA, ad_campaign_id: c, source_marketing_asset_id: m, approval_status: "approved" })),
      marketing_assets: campaigns.map(([, m, f]) => ({ id: m, brokerage_id: BA, metadata: { video_ad: { format: f, hook_angle: "value", hook: "What a home here sold for last month" } } })),
      ad_performance: perf,
    }, { uuidIds: true }) as MemClient
    // Ten daily rolling snapshots of ONE campaign, written out of order; the newest (today) reads 320 impressions.
    const snap = (c: string, daysAgo: number, impressions: number): Row => ({ id: `${c.slice(0, 8)}-${daysAgo}`, brokerage_id: BA, ad_campaign_id: c, captured_at: ago(daysAgo * DAY), impressions, clicks: 6, spend: 12, leads: 0, video_plays_3s: 90, video_thruplays: 30, link_clicks: 5 })
    const tenSnaps = [3, 7, 0, 9, 1, 5, 2, 8, 4, 6].map((d) => snap(CAMP, d, d === 0 ? 320 : 300))
    const out = loadOut ? (await quiet(() => loadOut(use(adDb(tenSnaps)), BA))).r as any : null
    const sc = score && out?.ok ? score(out.rows) : []
    check("B1 NEGATIVE — ten daily snapshots of one campaign are ONE reading, its newest (320 impressions — never 10 × 300 summed)", out?.ok === true && out.rows.length === 1 && out.rows[0]?.impressions === 320, out ? { ok: out.ok, rows: out.rows?.length, impressions: (out.rows ?? []).map((r: any) => r.impressions).slice(0, 3), err: out.error } : null)
    check(`B1 NEGATIVE — …so the cell scores 320 impressions and does NOT clear MIN_VIDEO_AD_IMPRESSIONS (${MIN}) — summed it read as 3,000+ and 'sampled'`, sc.length === 1 && sc[0].impressions === 320 && sc[0].sampled === false, sc.map((s: any) => ({ impressions: s.impressions, sampled: s.sampled })))
    const two = [snap(CAMP, 1, 900), snap(CAMP, 0, 1400), snap(CAMP2, 2, 50), snap(CAMP2, 0, 80)]
    const out2 = loadOut ? (await quiet(() => loadOut(use(adDb(two, [[CAMP, MA, "market_update"], [CAMP2, MA2, "just_sold"]])), BA))).r as any : null
    const s2 = score && out2?.ok ? score(out2.rows) : []
    const cell = (f: string) => s2.find((s: any) => s.format === f)
    check("B1 POSITIVE — two campaigns each keep their own newest reading (1,400 → sampled; 80 → not)", cell("market_update")?.impressions === 1400 && cell("market_update")?.sampled === true && cell("just_sold")?.impressions === 80 && cell("just_sold")?.sampled === false, s2.map((s: any) => ({ f: s.format, i: s.impressions, sampled: s.sampled })))
    // The read ceiling: campaign 2's newest reading is older than 10,001 readings of campaign 1 — said, not guessed.
    const flood: Row[] = []
    for (let n = 0; n < 10_001; n++) flood.push({ id: `flood-${n}`, brokerage_id: BA, ad_campaign_id: CAMP, captured_at: ago(n * 60_000), impressions: 2000, clicks: 20, spend: 5, leads: 0, video_plays_3s: 400, video_thruplays: 100, link_clicks: 10 })
    flood.push(snap(CAMP2, 30, 5000))
    const out3 = loadOut ? (await quiet(() => loadOut(use(adDb(flood, [[CAMP, MA, "market_update"], [CAMP2, MA2, "just_sold"]])), BA))).r as any : null
    check("B1 POSITIVE — a campaign whose newest reading is past the read ceiling is SAID in the notes and not scored from an older one",
      out3?.ok === true && out3.rows.length === 1 && (out3.notes ?? []).some((n: string) => /newest reading was not reached within 10,000 readings/.test(n)), out3 ? { rows: out3.rows?.length, notes: out3.notes } : null)

    if (score) {
      const base = { format: "market_update", hookAngle: "value", clicks: 30, spend: 20, leads: 0 }
      const mixed = score([{ ...base, impressions: 1000, plays3s: 300, thruplays: 100, linkClicks: 20 }, { ...base, impressions: 1000, plays3s: null, thruplays: null, linkClicks: null }])[0]
      check("B4 NEGATIVE — mixed NULL: the hook rate is plays over the impressions of the rows that REPORTED plays (300 / 1,000 = 0.30, not diluted to 0.15)", mixed?.hookRate?.basis === "measured" && Math.abs(Number(mixed.hookRate.value) - 0.3) < 1e-9, mixed?.hookRate)
      check("B4 NEGATIVE — …and the measured link CTR is over the impressions of the rows that reported link clicks (20 / 1,000 = 0.02, not 0.01)", mixed?.linkCtr?.basis === "measured" && Math.abs(Number(mixed.linkCtr.value) - 0.02) < 1e-9, mixed?.linkCtr)
      const holdMix = score([{ ...base, impressions: 1000, plays3s: 300, thruplays: 150, linkClicks: 10 }, { ...base, impressions: 1000, plays3s: 300, thruplays: null, linkClicks: 10 }])[0]
      check("B4 POSITIVE — the hold rate is thruplays over the plays of the rows that reported BOTH (150 / 300 = 0.50)", holdMix?.holdRate?.basis === "measured" && Math.abs(Number(holdMix.holdRate.value) - 0.5) < 1e-9, holdMix?.holdRate)
      const zero = score([{ ...base, clicks: 0, impressions: 0, plays3s: 0, thruplays: 0, linkClicks: 0 }])[0]
      check("B4 NEGATIVE — a metric whose denominator is 0 is not_measured (never 'measured' with no value)", zero?.hookRate?.basis === "not_measured" && zero.hookRate.value === null && zero?.linkCtr?.basis === "not_measured" && zero?.holdRate?.basis === "not_measured", { hook: zero?.hookRate, link: zero?.linkCtr, hold: zero?.holdRate })
      const none = score([{ ...base, impressions: 1000, plays3s: null, thruplays: null, linkClicks: null }])[0]
      check("B4 CONTROL — a cell no row measured stays not_measured for hook and hold, and link CTR falls back to all clicks, labelled inferred", none?.hookRate?.basis === "not_measured" && none?.holdRate?.basis === "not_measured" && none?.linkCtr?.basis === "inferred" && Math.abs(Number(none.linkCtr.value) - 0.03) < 1e-9, none)
    } else check("B4 — scoreVideoAdOutcomes loads", false, absent("scoreVideoAdOutcomes"))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B6 · the inbox's lead lane: a refused history is SAID; an unanswered lead text is unread, an answered one read")
  {
    const CM = await load("lib/kernel/communications.ts")
    const inbox = fn(CM, "loadUniversalInbox")
    const L1 = id("6", 901), L2 = id("6", 902)
    const leadDb = () => memSupabase({
      users: [{ id: U.own, brokerage_id: BA, user_type: "broker_owner", platform_role: null }],
      user_role_assignments: [], agents: [], teams: [], team_members: [],
      leads: [
        { id: L1, brokerage_id: BA, contact_id: null, first_name: "Riley", last_name: "Answered", lifecycle_state: "engaged", lead_stage: "qualified", agent_id: null, email: "riley@example.test" },
        { id: L2, brokerage_id: BA, contact_id: null, first_name: "Sam", last_name: "Waiting", lifecycle_state: "engaged", lead_stage: "qualified", agent_id: null, email: "sam@example.test" },
      ],
      isa_outreach_log: [{ id: id("6", 911), brokerage_id: BA, lead_id: L1, channel: "sms", subject: null, body_snippet: "Happy to set up a tour this week.", status: "sent", created_at: ago(1 * HOUR) }],
      lead_conversation_history: [
        { id: id("6", 921), brokerage_id: BA, lead_id: L1, channel: "sms", direction: "inbound", message_content: "Is the house on Elm still available?", occurred_at: ago(2 * HOUR), created_at: ago(2 * HOUR) },
        { id: id("6", 922), brokerage_id: BA, lead_id: L2, channel: "sms", direction: "inbound", message_content: "Can someone call me about selling?", occurred_at: ago(30 * 60_000), created_at: ago(30 * 60_000) },
      ],
      ai_isa_activities: [], voice_calls: [], manager_completions: [], contacts: [], messages: [], email_messages: [], communication_events: [],
    }, { uuidIds: true }) as MemClient
    const actorContext = { userId: U.own, role: "broker", brokerageId: BA }
    const run = async (refuse: Rule | null) => { const client = use(leadDb(), { refuse }); const r = inbox ? (await quiet(() => inbox({ actorContext, party: "lead" }, { client }))).r as any : null; Z.refuse = null; return r }
    const ok = await run(null)
    const msgs = (ok?.data?.messages ?? []) as Row[]
    const threads = (ok?.data?.threads ?? []) as Row[]
    const waiting = msgs.find((m) => m.id === id("6", 922)), answered = msgs.find((m) => m.id === id("6", 921))
    check("B6 NEGATIVE — a lead's UNANSWERED text is unread, and its thread counts it (every lead reply was stamped read)", waiting?.read === false && threads.find((t) => t.lead_id === L2)?.unread_count === 1, { waiting: waiting?.read, thread: threads.find((t) => t.lead_id === L2), err: ok?.error })
    check("B6 POSITIVE — a lead's text ANSWERED by a later outbound to that lead is read, and the thread shows nothing unread", answered?.read === true && threads.find((t) => t.lead_id === L1)?.unread_count === 0, { answered: answered?.read, thread: threads.find((t) => t.lead_id === L1) })
    check("B6 CONTROL — with every read answered, the lead lane reports nothing blocked", ok?.success === true && !ok.data?.leadLaneBlocked, ok?.data?.leadLaneBlocked ?? ok?.error)
    const blind = await run((t) => t === "lead_conversation_history")
    check("B6 NEGATIVE — a REFUSED lead history read is SAID (leadLaneBlocked names what could not be read), never a thread shown as complete", /own texts, emails and calls could not be read/.test(String(blind?.data?.leadLaneBlocked ?? "")), blind?.data?.leadLaneBlocked ?? blind?.error)
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("COACH (also-verify a) · a refused course-completion read never enrols, and is said on the moment")
  {
    const AC = await load("lib/kernel/agent-coaching.ts")
    const route = fn(AC, "routeTeachableMoment"), feedback = fn(AC, "recordMomentFeedback")
    const B = id("1", 5), UA = id("a", 50), AGA = id("c", 50), COURSE = id("d", 50)
    const QUIZ = [{ q: "What do you do first when a client raises a concern?", choices: ["Argue", "Ask what is behind it", "Hang up"], correct_idx: 1, explainer: "Questions first." }]
    const coachDb = () => memSupabase({
      brokerages: [{ id: B, name: "Coach Realty", plan_tier: "brokerage" }],
      users: [{ id: UA, brokerage_id: B, user_type: "agent", platform_role: null, team_id: null, location_id: null, first_name: "Ann", last_name: "Fixture", email: "ann@example.test" }],
      agents: [{ id: AGA, user_id: UA, brokerage_id: B, team_id: null, location_id: null, is_active: true, first_name: "Ann", last_name: "Fixture" }],
      teams: [], locations: [], team_members: [], agent_mentor_relationships: [], template_marketplace: [],
      learning_modules: [{ id: COURSE, brokerage_id: B, team_id: null, title: "Answering a price objection", summary: "How to keep a price conversation open.", body: "# Opening\n\n## Ask before you tell\nAsk first.", status: "published", gap_tags: ["moment:pricing_objection"], stage_tags: [], audience_roles: ["agent"], quiz_questions: QUIZ, authored_by: null, required: false, display_priority: 5, view_count: 0 }],
      learning_assignments: [], learning_module_channel_publications: [], knowledge_articles: [], tasks: [], agent_action_ledger: [], notifications: [],
    }, { uuidIds: true, stampCreatedAt: true }) as MemClient
    const db = coachDb()
    const svc = use(db)
    const routed = route ? (await quiet(() => route(svc, { brokerageId: B, agentUserId: UA, kind: "pricing_objection", now: NOW }))).r as any : null
    const momentId = String((db.tables.tasks as Row[]).find((t) => t.source !== "coaching_mentor_checkin")?.id ?? "")
    check("COACH CONTROL — the moment is routed with the course as its help (the fixture under the proofs below)", routed?.ok === true && routed.plan?.course?.moduleId === COURSE && !!momentId, routed)
    const blindSelect: Rule = (t, m, _a, write) => t === "learning_assignments" && m === "select" && !write
    const viewed = feedback ? (await quiet(() => feedback(use(db, { refuse: blindSelect }), { brokerageId: B, userId: UA, momentId, event: "viewed", now: NOW }))).r as any : null
    check("COACH NEGATIVE — a moment shown while the course-completion read is refused SAYS it could not check enrolment (it read as 'not enrolled')", viewed?.ok === true && (viewed.plan?.evidence ?? []).some((e: string) => /could not be checked just now/.test(e)), viewed?.plan?.evidence ?? viewed)
    const accepted = feedback ? (await quiet(() => feedback(use(db, { refuse: blindSelect }), { brokerageId: B, userId: UA, momentId, event: "accepted", now: NOW }))).r as any : null
    const enrolments = (db.tables.learning_assignments as Row[]).length
    check("COACH NEGATIVE — accepting while that read is refused does NOT enrol (no assignment written) and says why in words (it enrolled blind)", accepted?.ok === false && enrolments === 0 && /could not be checked, so you were not enrolled/.test(String(accepted.error ?? "")), { accepted, enrolments })
    const again = feedback ? (await quiet(() => feedback(use(db), { brokerageId: B, userId: UA, momentId, event: "accepted", now: NOW }))).r as any : null
    check("COACH POSITIVE — the claim was put back: the same accept with a readable table enrols the agent once", again?.ok === true && (db.tables.learning_assignments as Row[]).filter((a) => a.module_id === COURSE && a.agent_user_id === UA).length === 1, { again: again?.ok ?? again, rows: (db.tables.learning_assignments as Row[]).length })
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  const modelBeforeInsight = Z.model
  section("INSIGHT (also-verify b) · the investment snapshot measures against the investor's STATED target, never an assumed one")
  {
    const SI = await load("app/actions/smart-insights.ts")
    const gen = fn(SI, "generateSmartInsights")
    const CI = id("e", 50)
    // Driven as the contact themselves (the gate's self branch: contacts.contact_user_id) — the door is gated since the ZRB follow-up.
    const U_SELF = id("b", 50)
    const insightDb = (metadata: Row) => memSupabase({ contacts: [{ id: CI, contact_id: id("f", 50), brokerage_id: BA, contact_user_id: U_SELF, email: "investor@example.test", metadata }],
      users: [{ id: U_SELF, brokerage_id: BA, user_type: "contact", platform_role: null }], portal_contact_invites: [], contact_property_insights: [], agent_action_ledger: [] }, { uuidIds: true }) as MemClient
    const prop = { address: "22 Gulf Way", city: "Naples", state: "FL", zip: "34102", price: 300000, sqft: 1500, bedrooms: 3, bathrooms: 2, property_type: "Single Family" }
    const run = async (metadata: Row, refuse: Rule | null = null) => { use(insightDb(metadata), { refuse, seat: U_SELF }); const r = gen ? (await quiet(() => gen(`prop-${Math.random().toString(36).slice(2, 8)}`, prop, CI))).r as any : null; Z.refuse = null; return r?.investment_insights ?? r }
    // Rent $2,000/mo (fixture provider) on $300,000 at the 45% standing expense ratio → a 4.40% cap rate.
    const stated = await run({ target_cap_rate: 4 })
    check("INSIGHT NEGATIVE — an investor who STATED a 4% target is told this 4.40% cap rate meets it, and the note names the target (it was judged against an assumed 5%)",
      stated?.returns?.capRate === 4.4 && stated.meetsGoals === true && /stated target cap rate of 4%/.test(String(stated.goalsNote ?? "")), stated ? { cap: stated.returns?.capRate, meets: stated.meetsGoals, note: stated.goalsNote } : null)
    const unstated = await run({})
    check("INSIGHT NEGATIVE — with NO stated target the verdict is not given (null) and the note ASKS the investor for one (it said 'does not meet' an assumed bar)",
      unstated?.meetsGoals === null && /No target cap rate is stated yet/.test(String(unstated?.goalsNote ?? "")) && /What cap rate does a deal need to clear for you\?/.test(String(unstated?.goalsNote ?? "")), unstated ? { meets: unstated.meetsGoals, note: unstated.goalsNote } : null)
    const blind = await run({ target_cap_rate: 4 }, (t, m, a) => t === "contacts" && m === "select" && String(a[0] ?? "").includes("metadata"))
    check("INSIGHT POSITIVE — an unreadable contact states nothing: no verdict, and the note says the criteria could not be read", blind?.meetsGoals === null && /could not be read just now/.test(String(blind?.goalsNote ?? "")), blind ? { meets: blind.meetsGoals, note: blind.goalsNote } : null)
    const src = codeOnly("app/actions/smart-insights.ts")
    const ASSUMED = /targetCapRate\s*\|\|\s*\d|investmentGoals/
    check("INSIGHT NEGATIVE — STRUCTURAL: the second investor-goal store and its `|| 6` are gone from the code (comment-stripped)", !!src && !ASSUMED.test(src))
    check("INSIGHT CONTROL — that finder still recognises the retired shape in a specimen", ASSUMED.test("cashOnCash >= (goals?.targetCapRate || 6)") && ASSUMED.test("preferences?.investmentGoals") && !ASSUMED.test("goals.targetCapRate != null"))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("DOCS (also-verify c) · the activation checklist no longer says the sender literals ship")
  {
    const checklist = raw("docs/operations/ACTIVATION-CHECKLIST.md")
    const sixOne = /### 1\.6 Sender identity[\s\S]*?(?=\n### )/.exec(checklist)?.[0] ?? ""
    const STALE = /ship with literal fallbacks/
    check("DOCS NEGATIVE — §1.6 no longer tells the owner the sender variables 'ship with literal fallbacks' (wave 153 removed them)", !!sixOne && !STALE.test(sixOne), sixOne.slice(0, 300))
    check("DOCS CONTROL — that finder still recognises the retired sentence", STALE.test("Two of them ship with literal fallbacks (`noreply@vipre.io`, `platform.com`) that are not yours to send from."))
    const LITERAL = /\?\?\s*["'`]noreply@vipre\.io|\|\|\s*["'`]noreply@vipre\.io|\?\?\s*["'`]platform\.com|\|\|\s*["'`]platform\.com/
    const senders = ["lib/email/orchestrate-email-preset-send.ts", "app/actions/ai-newsletter.ts", "app/api/cron/publish-newsletters/route.ts"].map((f) => [f, stripComments(raw(f))] as const)
    check("DOCS POSITIVE — what the sentence now says is true of the code it cites: no `?? / ||` literal sender fallback in the three senders (comment-stripped)", senders.every(([, s]) => !!s && !LITERAL.test(s)), senders.filter(([, s]) => LITERAL.test(s)).map(([f]) => f))
    check("DOCS CONTROL — that fallback finder still recognises the retired code shape", LITERAL.test('const from = process.env.OUTBOUND_EMAIL_FROM || "noreply@vipre.io"') && LITERAL.test('const d = process.env.NEWSLETTER_FROM_DOMAIN ?? "platform.com"'))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("AUD (follow-up 1) · a brokerage edition reaches by its creator's tier — through send-now AND the scheduled sender")
  {
    const due = { status: "scheduled", approval_status: "approved", send_date: ago(DAY) }
    const brk = (db: MemClient, creator: string, over: Record<string, unknown> = {}) => campaign(db, { agent_id: null, created_by: creator, ...over })
    const cron = async (db: MemClient) => {
      use(db)
      const out = GET ? await quiet(async () => (await GET(new Request(`${ORIGIN}/api/cron/publish-newsletters`) as never)).json()) : { r: undefined, threw: absent("publish-newsletters GET") }
      return { body: out.r as any, threw: out.threw, sent: [...Z.sent] as any[] }
    }
    const to = (sent: any[]) => sent.map((m) => m.to).sort().join(",")
    const rowOf = (db: MemClient, nid: string) => db.tables.newsletter_campaigns.find((x: Row) => x.id === nid)
    const T1_READERS = "reader1@example.test,reader2@example.test", ALL = "reader1@example.test,reader2@example.test,reader3@example.test"
    {
      const db = oneOffice(); const nid = brk(db, U.tl1)
      const d = await drive(db, nid, seatOf["the lead of the agent's team"])
      check("AUD NEGATIVE — SEND NOW: a team lead's own brokerage edition reaches only the teams they lead (team one's two readers, never team two's), signed as the lead — it reached the whole one-office tenant",
        d.r.success === true && to(d.sent) === T1_READERS && d.sent.every((m) => m.userId === U.tl1), { r: d.r, to: to(d.sent) })
    }
    {
      const db = oneOffice(); const nid = brk(db, U.tl1, due)
      const c = await cron(db); const row = rowOf(db, nid)
      check("AUD NEGATIVE — SCHEDULED SENDER: the same edition, due, mails team one's two readers only, signed as the lead, and is marked sent",
        row?.status === "sent" && to(c.sent) === T1_READERS && c.sent.every((m) => m.userId === U.tl1), { status: row?.status, reason: row?.defer_reason, to: to(c.sent), threw: c.threw })
    }
    {
      const db = oneOffice(); const nid = brk(db, U.tl3, due)
      const c = await cron(db); const row = rowOf(db, nid)
      check("AUD NEGATIVE — SCHEDULED SENDER: a team lead who leads no team has no audience: HELD (deferred, the reason written), 0 mailed — it mailed the whole tenant",
        row?.status === "deferred" && row?.defer_reason === "brokerage_edition:team_lead_leads_no_team" && c.sent.length === 0, { status: row?.status, reason: row?.defer_reason, to: to(c.sent) })
      const db2 = oneOffice(); const nid2 = brk(db2, U.tl3)
      const d = await drive(db2, nid2, { userId: U.tl3, agentId: AG_TL3, userType: "team_lead" })
      check("AUD NEGATIVE — SEND NOW: that lead pressing send on their own edition is refused in words (no team, no audience), 0 mailed",
        d.r.success === false && d.sent.length === 0 && /does not lead a team right now/.test(String(d.r.error ?? "")) && ENGLISH(String(d.r.error ?? "").replace(/^Not sent\. /, "")), { r: d.r, to: to(d.sent) })
    }
    {
      const db = oneOffice(); const nid = brk(db, U.co, due)
      const c = await cron(db); const row = rowOf(db, nid)
      check("AUD NEGATIVE — SCHEDULED SENDER: a brokerage edition the compliance officer created is never mailed on its schedule: HELD (deferred, reason brokerage_edition:compliance_creator_unowned), 0 mailed — it mailed the whole tenant",
        row?.status === "deferred" && row?.defer_reason === "brokerage_edition:compliance_creator_unowned" && c.sent.length === 0, { status: row?.status, reason: row?.defer_reason, to: to(c.sent) })
      const again = await cron(db)
      check("AUD CONTROL — …and a later scheduled run leaves it held (never dropped, never mailed)", rowOf(db, nid)?.status === "deferred" && again.sent.length === 0, { status: rowOf(db, nid)?.status, to: to(again.sent) })
    }
    {
      const db = oneOffice(); const nid = brk(db, U.co)
      const d = await drive(db, nid, seatOf["the broker owner"])
      check("AUD NEGATIVE — SEND NOW: not even the broker owner sends a compliance-created brokerage edition: HELD (held: true, deferred, back to review, the reason) and said in words, 0 mailed",
        d.r.success === false && d.r.held === true && d.r.reason === "brokerage_edition:compliance_creator_unowned" && d.camp?.status === "deferred" && d.camp?.approval_status === "pending_review" && d.sent.length === 0 && /written from a compliance account/.test(String(d.r.error ?? "")),
        { r: d.r, status: d.camp?.status, approval: d.camp?.approval_status, to: to(d.sent) })
    }
    {
      const db = oneOffice(); const nid = brk(db, U.brk, due)
      const c = await cron(db); const row = rowOf(db, nid)
      check("AUD POSITIVE — SCHEDULED SENDER: an owner-of-record seat's edition keeps its record scope (one office: the tenant) — every reader once, signed as the broker",
        row?.status === "sent" && to(c.sent) === ALL && c.sent.every((m) => m.userId === U.brk), { status: row?.status, reason: row?.defer_reason, to: to(c.sent) })
    }
    {
      // Two active offices: agent 2, team two and their contact move to the second office; the office broker manages the first.
      const db = oneOffice()
      const LA2 = id("2", 2)
      db.tables.locations.push({ id: LA2, brokerage_id: BA, status: "active", managing_broker_user_id: null, name: "Bayfront", dba: null, legal_name: null, license_number: null, license_state: null, brand_overrides: null })
      for (const t of db.tables.teams as Row[]) if (t.id === T2) t.location_id = LA2
      for (const a of db.tables.agents as Row[]) if (a.id === AG2) { a.location_id = LA2; a.users = { ...(a.users ?? {}), location_id: LA2 } }
      for (const u of db.tables.users as Row[]) if (u.id === U.ag2 || u.id === U.tl2) u.location_id = LA2
      for (const c of db.tables.contacts as Row[]) if (c.id === C3) c.location_id = LA2
      const nid = brk(db, U.brk, due)
      const c = await cron(db); const row = rowOf(db, nid)
      check("AUD POSITIVE — SCHEDULED SENDER: with two offices the office broker's edition keeps its OFFICE scope — the first office's two readers, not the second office's",
        row?.status === "sent" && to(c.sent) === T1_READERS, { status: row?.status, reason: row?.defer_reason, to: to(c.sent), threw: c.threw })
    }
    const narrow = fn(ASM, "narrowToEditionScope")
    if (narrow) {
      const subs = [{ email: "a@example.test", agent_id: AG1 }, { email: "b@example.test", agent_id: AG2 }, { email: "c@example.test", agent_id: null }]
      const none = await narrow(use(oneOffice()), BA, subs, { kind: "led_teams", locationIds: [], teamIds: [], basis: [], agentIds: [] })
      const one = await narrow(use(oneOffice()), BA, subs, { kind: "led_teams", locationIds: [], teamIds: [T1], basis: [], agentIds: [AG1] })
      check("AUD CONTROL — a led-teams scope keeps exactly the roster's agents' readers; an empty roster keeps nobody (never 'no filter')",
        none?.ok === true && none.subs.length === 0 && one?.ok === true && one.subs.map((x: any) => x.email).join() === "a@example.test", { none, one })
      // Review of 8b4d9ab7: an agent moved through Admin → Office Locations has a new users.location_id while the agents row still
      // names the old office. The office is the ONE rule's (pickUserOffice: the person's office first). Agent 1 has no office pin
      // of their own here, so they still count by the agents row (the fallback, inside the first check).
      const LA_NEW = id("2", 3)
      const movedDb = () => {
        const db = oneOffice()
        db.tables.locations.push({ id: LA_NEW, brokerage_id: BA, status: "active", managing_broker_user_id: null, name: "Bayfront", dba: "Bayfront Realty", legal_name: null, license_number: null, license_state: null, brand_overrides: null })
        for (const u of db.tables.users as Row[]) { if (u.id === U.ag2) u.location_id = LA_NEW; if (u.id === U.ag1) u.location_id = null }
        for (const a of db.tables.agents as Row[]) if (a.id === AG2) a.users = { ...(a.users ?? {}), location_id: LA_NEW }
        return db
      }
      const offices = (ids: string[]) => ({ kind: "offices", locationIds: ids, teamIds: [], basis: [] })
      const emails = (r: any) => (r?.ok ? r.subs.map((x: any) => x.email).join() : `refused:${r?.reason}`)
      const stale = await narrow(use(movedDb()), BA, subs, offices([LA1]))
      const fresh = await narrow(use(movedDb()), BA, subs, offices([LA_NEW]))
      check("AUD NEGATIVE — OFFICE LOCATIONS: the old office's edition no longer reaches an agent moved to a new office (users.location_id; the agents row still names the old one), and an agent with no office pin still counts by the agents row — it mailed the moved agent's readers",
        emails(stale) === "a@example.test", { stale: emails(stale) })
      check("AUD POSITIVE — OFFICE LOCATIONS: the new office's edition reaches the moved agent's readers — it reached nobody",
        emails(fresh) === "b@example.test", { fresh: emails(fresh) })
      const refusedPins = await narrow(use(movedDb(), { refuse: (t, m) => t === "users" && m === "select" }), BA, subs, offices([LA1]))
      Z.refuse = null
      check("AUD NEGATIVE — an unreadable office pin FAILS CLOSED: the office edition is refused with its reason, never narrowed by the agents row alone",
        refusedPins?.ok === false && /agent_offices_unreadable/.test(String(refusedPins?.reason)), { refusedPins })
      const frameFor = fn(ASM, "resolveNewsletterSendFrame")
      if (frameFor) {
        const fr = (await quiet(() => frameFor(use(movedDb()), { brokerage_id: BA, agent_id: AG2, created_by: U.ag2 }))).r as any
        check("AUD NEGATIVE — OFFICE LOCATIONS: the moved agent's own issue is framed in the NEW office's brand — it pinned the agents row's old office",
          fr?.ok === true && fr.frame?.officeName === "Bayfront Realty", { ok: fr?.ok, officeName: fr?.frame?.officeName, reason: fr?.reason })
      } else check("AUD CONTROL — resolveNewsletterSendFrame loads", false, absent("resolveNewsletterSendFrame"))
    } else check("AUD CONTROL — narrowToEditionScope loads", false, absent("narrowToEditionScope"))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("IDOR (follow-up 2) · app/actions/smart-insights.ts — every contact-taking door asks the contact gate first")
  {
    const SI = await load("app/actions/smart-insights.ts")
    const CX = id("e", 70), U_BUYER = id("b", 70), U_TC = id("a", 70), SH = id("8", 70), SP = id("8", 71), PROP = "prop-zrb-idor"
    const world = (): MemClient => {
      const db = oneOffice()
      db.tables.users.push({ id: U_BUYER, brokerage_id: BA, user_type: "contact", platform_role: null, location_id: null, team_id: null, team_role: null, first_name: "Bea", last_name: "Buyer", email: "bea.buyer@example.test" })
      db.tables.users.push({ id: U_TC, brokerage_id: BA, user_type: "tc", platform_role: null, location_id: LA1, team_id: null, team_role: null, first_name: "Toni", last_name: "Coordinator", email: "toni.tc@example.test" })
      db.tables.contacts.push({ id: CX, contact_id: id("f", 70), brokerage_id: BA, agent_id: AG1, team_id: T1, location_id: LA1, contact_user_id: U_BUYER, tc_user_id: null, email: "bea.buyer@example.test", first_name: "Bea", last_name: "Buyer", status: "active", deleted_at: null, created_at: ago(30 * DAY),
        metadata: { target_cap_rate: 4, commute_destinations: [{ name: "Office", address: "1 Main Street, Naples, FL", type: "work" }] } })
      db.tables.showings = [{ id: SH, contact_id: CX, brokerage_id: BA, agent_id: AG1, listing_id: null, status: "scheduled", rating: null, feedback: null, buyer_interest_level: null }]
      db.tables.showing_requests = [{ id: id("8", 72), contact_id: CX, brokerage_id: BA, status: "pending", created_at: ago(DAY) }]
      db.tables.saved_properties = [{ id: SP, contact_id: CX, brokerage_id: BA }]
      db.tables.contact_property_insights = [{ id: id("8", 73), property_id: "prop-cached", contact_id: CX, brokerage_id: BA, match_score: 81, expires_at: new Date(NOW.getTime() + 3 * DAY).toISOString() }]
      db.tables.portal_contact_invites = []
      return db
    }
    const prop = { address: "22 Gulf Way", city: "Naples", state: "FL", zip: "34102", price: 300000, sqft: 1500, bedrooms: 3, bathrooms: 2, property_type: "Single Family" }
    const as = async (seat: string, f: () => Promise<unknown>, db: MemClient = world(), refuse: Rule | null = null) => {
      use(db, { seat, refuse }); Z.showingCalls = []
      const rent0 = Z.rent, model0 = Z.model
      const out = await quiet(f)
      Z.refuse = null
      return { r: out.r as any, threw: out.threw, db, rent: Z.rent - rent0, model: Z.model - model0, showing: Z.showingCalls.length }
    }
    const meta = (db: MemClient) => ((db.tables.contacts as Row[]).find((c) => c.id === CX)?.metadata ?? {}) as Row
    const insightRows = (db: MemClient) => (db.tables.contact_property_insights as Row[]).filter((r) => r.property_id === PROP)
    const gen = fn(SI, "generateSmartInsights"), getI = fn(SI, "getSmartInsights"), getC = fn(SI, "getCommuteDestinations"), saveC = fn(SI, "saveCommuteDestination"),
      remC = fn(SI, "removeCommuteDestination"), getS = fn(SI, "getShowingRequests"), fb = fn(SI, "updateShowingFeedback"), isSaved = fn(SI, "isPropertySaved"), reqS = fn(SI, "requestShowing")
    if (gen && getI && getC && saveC && remC && getS && fb && isSaved && reqS) {
      for (const [label, seat] of [["another agent of the same brokerage", U.ag2], ["an unassigned transaction coordinator (row security admits every tenant contact to this seat today)", U_TC]] as const) {
        const o = await as(seat, () => gen(PROP, prop, CX))
        check(`IDOR NEGATIVE — generateSmartInsights for a contact the caller may not act on (${label}) is refused before anything runs: no insight, no paid rent lookup, no model call, no row written`,
          o.r == null && o.rent === 0 && o.model === 0 && insightRows(o.db).length === 0, { r: o.r ? "returned insights" : o.r, rent: o.rent, model: o.model, rows: insightRows(o.db).length, threw: o.threw })
      }
      const self = await as(U_BUYER, () => gen(PROP, prop, CX))
      check("IDOR POSITIVE — the contact themselves generates their insights: one row, stamped with their brokerage, one rent lookup",
        !!self.r && insightRows(self.db).length === 1 && insightRows(self.db)[0].brokerage_id === BA && self.rent === 1, { r: !!self.r, rows: insightRows(self.db), rent: self.rent, threw: self.threw })
      const agent = await as(U.ag1, () => gen(PROP, prop, CX))
      check("IDOR POSITIVE — the contact's own agent generates them too (staff reach over this contact)", !!agent.r && insightRows(agent.db).length === 1, { rows: insightRows(agent.db).length, threw: agent.threw })

      const rOther = await as(U.ag2, () => getI("prop-cached", CX)), rSelf = await as(U_BUYER, () => getI("prop-cached", CX))
      check("IDOR NEGATIVE — getSmartInsights: another agent reads nothing of this contact's cached insights", rOther.r == null, rOther.r)
      check("IDOR POSITIVE — …the contact reads their own", rSelf.r?.match_score === 81, rSelf.r)
      const cOther = await as(U.ag2, () => getC(CX)), cSelf = await as(U_BUYER, () => getC(CX))
      check("IDOR NEGATIVE — getCommuteDestinations: another agent reads none of this contact's saved places", Array.isArray(cOther.r) && cOther.r.length === 0, cOther.r)
      check("IDOR POSITIVE — …the contact reads their one saved place", Array.isArray(cSelf.r) && cSelf.r.length === 1, cSelf.r)

      const dest = { name: "Gym", address: "9 Palm Avenue, Naples, FL", type: "other" }
      const sOther = await as(U.ag2, () => saveC(CX, dest))
      check("IDOR NEGATIVE — saveCommuteDestination: another agent cannot write this contact's preferences (refused in words, nothing written)",
        sOther.r?.success === false && ENGLISH(String(sOther.r?.error ?? "")) && (meta(sOther.db).commute_destinations ?? []).length === 1, { r: sOther.r, places: meta(sOther.db).commute_destinations })
      const sSelf = await as(U_BUYER, () => saveC(CX, dest))
      check("IDOR POSITIVE — the contact saves a place: two places, and the investor's stated target is kept", sSelf.r?.success === true && (meta(sSelf.db).commute_destinations ?? []).length === 2 && meta(sSelf.db).target_cap_rate === 4, { r: sSelf.r, meta: meta(sSelf.db) })
      const sBlind = await as(U_BUYER, () => saveC(CX, dest), world(), (t, m, a) => t === "contacts" && m === "select" && String(a[0] ?? "").includes("metadata"))
      check("IDOR NEGATIVE — a save whose preferences read is REFUSED writes nothing (it wrote the place over an unread object, erasing the stated target)",
        sBlind.r?.success === false && meta(sBlind.db).target_cap_rate === 4 && (meta(sBlind.db).commute_destinations ?? []).length === 1, { r: sBlind.r, meta: meta(sBlind.db) })
      const rmOther = await as(U.ag2, () => remC(CX, "Office"))
      check("IDOR NEGATIVE — removeCommuteDestination: another agent cannot remove this contact's place", rmOther.r?.success === false && (meta(rmOther.db).commute_destinations ?? []).length === 1, { r: rmOther.r, places: meta(rmOther.db).commute_destinations })

      const shOther = await as(U.ag2, () => getS(CX)), shSelf = await as(U_BUYER, () => getS(CX))
      check("IDOR NEGATIVE — getShowingRequests: another agent reads none of this contact's showing requests", Array.isArray(shOther.r) && shOther.r.length === 0, shOther.r)
      check("IDOR POSITIVE — …the contact reads their one request", Array.isArray(shSelf.r) && shSelf.r.length === 1, shSelf.r)
      const fOther = await as(U.ag2, () => fb(SH, 2, "Not for us", "not_interested"))
      const shRow = (db: MemClient) => (db.tables.showings as Row[]).find((x) => x.id === SH)
      check("IDOR NEGATIVE — updateShowingFeedback: another agent cannot write feedback on this contact's showing (refused, the showing untouched)", !!fOther.r?.error && shRow(fOther.db)?.rating == null && shRow(fOther.db)?.status === "scheduled", { r: fOther.r, row: shRow(fOther.db) })
      const fSelf = await as(U_BUYER, () => fb(SH, 5, "Loved the light", "very_interested"))
      check("IDOR POSITIVE — the contact records their feedback: rated 5, completed", fSelf.r?.success === true && shRow(fSelf.db)?.rating === 5 && shRow(fSelf.db)?.status === "completed", { r: fSelf.r, row: shRow(fSelf.db) })
      const pOther = await as(U.ag2, () => isSaved(CX, SP)), pSelf = await as(U_BUYER, () => isSaved(CX, SP))
      check("IDOR NEGATIVE — isPropertySaved: another agent learns nothing of this contact's saved homes", pOther.r === false, pOther.r)
      check("IDOR POSITIVE — …the contact sees their saved home", pSelf.r === true, pSelf.r)
      const qOther = await as(U.ag2, () => reqS(CX, "prop-x", "22 Gulf Way", { city: "Naples", state: "FL" }, [{ date: "2027-01-10", time: "10:00" }]))
      check("IDOR NEGATIVE — requestShowing: the wrapper refuses another agent BEFORE forwarding (the canonical showing door is never reached)", !!qOther.r?.error && qOther.showing === 0, { r: qOther.r, reached: qOther.showing })
      const qSelf = await as(U_BUYER, () => reqS(CX, "prop-x", "22 Gulf Way", { city: "Naples", state: "FL" }, [{ date: "2027-01-10", time: "10:00" }]))
      check("IDOR POSITIVE — …the contact's request is forwarded once", qSelf.showing === 1 && !qSelf.r?.error, { r: qSelf.r, reached: qSelf.showing })
    } else check("IDOR — the smart-insights doors load", false, absent("app/actions/smart-insights.ts exports"))

    // STRUCTURAL (supplement): every export of the file asks a gate, or forwards to a door that does (named).
    const exportsWithoutGate = (src: string): string[] => {
      const out: string[] = []
      const re = /export\s+async\s+function\s+(\w+)\s*\(/g
      const starts: Array<{ name: string; at: number }> = []
      for (let m = re.exec(src); m; m = re.exec(src)) starts.push({ name: m[1], at: m.index })
      starts.forEach((st, i) => {
        const body = src.slice(st.at, i + 1 < starts.length ? starts[i + 1].at : src.length)
        const forwardsToGatedDoor = st.name === "saveProperty" && /import\(\s*"\.\/idx-search"\s*\)/.test(body)
        if (!/\b(contactGate|receiptGate|requireContactAccess)\s*\(/.test(body) && !forwardsToGatedDoor) out.push(st.name)
      })
      return out
    }
    const siSrc = stripComments(raw("app/actions/smart-insights.ts"))
    const ungated = exportsWithoutGate(siSrc)
    check("IDOR NEGATIVE — STRUCTURAL: every export of smart-insights asks the contact gate (saveProperty forwards to idx-search's gated door) — comment-stripped", !!siSrc && ungated.length === 0, ungated)
    check("IDOR CONTROL — that finder still flags an export with no gate in a specimen",
      exportsWithoutGate('export async function leaky(contactId: string) { const s = await createClient(); return s.from("contacts").select("*") }\nexport async function fine(contactId: string) { const a = await contactGate(contactId, "read") }').join() === "leaky")
  }

  section("STUBS AND SIDE EFFECTS")
  check("CONTROL — no network call by any door, and no model call by any door before the investment snapshot (whose school and neighbourhood notes ask the model; that seam is disabled and throws, so the cap-rate verdict above is pure arithmetic)",
    Z.net === 0 && modelBeforeInsight === 0, { net: Z.net, modelBeforeInsight, modelInInsight: Z.model - modelBeforeInsight })

  if (failed > 0) { console.log(`\nFAILED`); for (const f of fails) console.log(`  ✗ ${f}`) }
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_ZRB_PASS" : "WAVE159_ZRB_FAIL")
  console.log("BLIND SPOTS")
  for (const b of [
    "Evidence class SIMULATED: an in-memory database with the live column names; no live row was read or written, no SQL applied, no row security ran.",
    "The session is a seam (require-caller getStaffAgentContext and auth.getUser), not a cookie; the send-now door is judged on what it does with the seat it is handed.",
    "A2: the one-office world is the case the review named (resolveRecordGateScope is tenant-wide there for every seat); the multi-office cases are test:wave159-zn's. The scheduled sender's brokerage-edition reach is judged in AUD.",
    "A8: the server row cap is modelled at 500 (PostgREST's default is 1000); readRosterPages pages at 500, so a project whose max-rows is set BELOW 500 would end every roster read after its first page (published beside the helper). resolveTenantPrincipalTeamLead's own teams read is unpaged and not changed (a cap cannot make 1,001 teams look like exactly one).",
    "B1: 'newest' is the newest captured_at in ad_performance; ten thousand readings is the read ceiling, past it a campaign is said and not scored.",
    "B6: an answer the lane did not read (the voice-only view reads no outbound messages) leaves a reply unread — the safe side; a lead call-in keeps its own stamp.",
    "COACH: the moment is driven through recordMomentFeedback (viewed / accepted); settleMomentProgress's refused-read branch is read from the module, not driven.",
    "INSIGHT: the rent provider is a fixture ($2,000/mo median); the school / neighbourhood model calls are disabled and their insights fall back as they would on an outage.",
    "AUD: a team lead who is the tenant's team-tier principal (the resolver's 'brokerage' answer) keeps tenant scope — that tenant IS their one team; that branch is read from the module, not driven. There is no take-ownership step for a compliance-written edition (none exists to drive): it stays held until a broker or the owner creates it from their own account.",
    "IDOR: the contact gate's reach rule itself (assertCanActOnContact) is the survivor's and is driven here only through four seats (the contact, the owning agent, another agent, an unassigned coordinator); contact_property_insights' live row security is unresolved (no policy file in the repo, the database not read). The canonical showings door (app/actions/showings.ts requestShowing) is reached through the wrapper only; its own contact reach is not judged here.",
    "DOCS: ENVIRONMENT-INVENTORY.md's GENERATED rows for OUTBOUND_EMAIL_FROM / NEWSLETTER_FROM_DOMAIN still carry the old wording; their source is scripts/operations-docs-data.ts (owner/integrator regeneration), not judged here.",
  ]) console.log(`  · ${b}`)
  if (failed > 0) process.exit(1)
}

main().catch((e) => { console.log(`\nguard crashed: ${(e as Error)?.stack ?? e}`); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_ZRB_FAIL"); process.exit(1) })
