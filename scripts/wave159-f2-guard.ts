#!/usr/bin/env tsx
/**
 * scripts/wave159-f2-guard.ts — WAVE 159 · LANE 159F2: a listing, its offers, its showings, a buyer's agreement and a connected
 * calendar are worked only inside the ONE reach rule, and the compliance officer's tenant-wide basis is split into REVIEW and DEAL.
 *
 *   R2A-05  app/actions/seller-listing/execution-engine.ts authorizeListingAction — 19 doors stopped at the tenant.
 *   R2E-05  lib/application/listing-lifecycle.ts — the stage gate asked WHICH seat, never WHOSE listing; the stage UPDATE ran last
 *           and uncounted. lib/kernel/lifecycle.ts transitionLifecycle — its state UPDATE was unpinned and uncounted.
 *   R2A-06  lib/auth/agent-work-oversight.ts — `act: "review" | "deal"`; under "deal" the compliance basis refuses.
 *   R2A-07  app/actions/buyer-broker-agreements.ts — the BUYER is judged (own client of the agreement's agent; a lead refused), and
 *           the e-signature send is claimed on the action ledger.
 *   R2E-11  lib/kernel/calendar-sync.ts — a connected calendar is synced by its owner only; its logs are seen inside the reach.
 *   R2E-15/16 app/actions/seller-showings.ts — the listing's showings are its agent's work (readers "review", writers "deal").
 *   R2E-12  app/actions/ai-showing-management.ts updateTour — no mass assignment; the reach over the tour's agent; pinned, counted.
 *
 * DRIVES THE REAL MODULES over the in-memory database (scripts/in-memory-supabase.ts), loaded from W159F2_ROOT (default: this
 * tree) so the same file run against the pre-lane tree shows which cases were red there. The world: 2 tenants × 2 offices × 2
 * teams (the 159A1 world, money removed); seats owner (a recorded tenant leadership grant), office-1 broker, office-2 broker admin,
 * two team leads, two agents, compliance officer, vendor, contact — and the other tenant's owner. Every negative has a positive
 * control beside it. No clock assertion, no random id in an assertion, no sleep.
 *
 * Stubbed (counted, never a product edit): server-only; lib/supabase/service and lib/supabase/server (the in-memory client + the
 * session user); lib/identity/get-agent-context (the session's seat); lib/kernel/emit and lib/kernel/notification-engine (no
 * fan-out); lib/teams/team-scope; next/cache; the presell chain (lib/workflow-orchestrator/chains/listing-appt-prep — counted);
 * the two calendar adapters (counted upsertEvent); the ShowingTime connector gateway, the e-sign resolver, the model router, the
 * mail dispatcher, Stripe and the offer-lost signal (each counted, none reached on a refusal). fetch throws. SIMULATED: no live
 * database, no row security, no CHECK; the fake projects no embed, so `listings!inner(brokerage_id)` is answered from a seeded
 * `__listings` field (the harness rewrites the select to an alias), and the buyer's-agreement send positive stops at "no email"
 * (the buyer embed is not projected — no provider is reached either way).
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-f2-guard.ts
 * Red at base:  W159F2_ROOT=<pre-lane tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-f2-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT: string = process.env.W159F2_ROOT || process.cwd()
const AT_BASE: boolean = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 70)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string): void => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const quiet = async <T,>(f: () => Promise<T>): Promise<any> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { success: false, ok: false, __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__F2 = { mem: null as MemClient | null, user: null as Row | null, session: null as Row | null, fetches: 0, providers: 0, presell: 0, apptPrep: 0, adapter: 0, connector: 0, zeroUpdate: null as string | null }
/** The in-memory client, plus two harness answers: (1) `listings!inner(brokerage_id)` read as the alias `listings:__listings`
 *  (the fake projects no embed — the rows carry `__listings`); (2) with G.__F2.zeroUpdate = table, an UPDATE of that table matches
 *  NO row and resolves with no error — exactly what a row-security refusal or a concurrent move looks like (CLAUDE.md §3).
 * @proofSeam */
G.__F2.db = (): any => {
  const m = G.__F2.mem as MemClient
  const wrap = (tb: string, b: any): any => new Proxy(b, {
    get: (t: any, k: string | symbol) => {
      if (k === "select") return (c?: string) => t.select(typeof c === "string" ? c.replace(/listings!inner\(brokerage_id\)/g, "listings:__listings") : c)
      if (k === "update" && G.__F2.zeroUpdate === tb) return (p: Row) => t.update(p).eq("id", "__no_such_row__")
      const v = t[k]
      return typeof v === "function" ? v.bind(t) : v
    },
  })
  // (3) with G.__F2.refuseTable = table, every access to it resolves with a 42501 refusal (supabase-js resolves, never throws).
  const refusal = (): any => {
    const res = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
    const chain: any = new Proxy(function () {}, { get: (_t: any, k: string | symbol) => (k === "then" ? (ok: (v: unknown) => unknown) => ok(res) : k === "maybeSingle" || k === "single" ? async () => res : () => chain), apply: () => chain })
    return chain
  }
  return new Proxy(m as any, { get: (t: any, k: string | symbol) => (k === "from" ? (tb: string) => (tb === G.__F2.refuseTable ? refusal() : wrap(tb, t.from(tb))) : t[k]) })
}
const S = "globalThis.__F2"
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db() }`,
  "@/lib/supabase/server": `export async function createClient(){ const s = ${S}.db(); return new Proxy(s, { get(t, p) { if (p === 'auth') return { getUser: async () => ({ data: { user: ${S}.user }, error: null }) }; return t[p] } }) }; export { createClient as createServerClient }`,
  "@/lib/identity/get-agent-context": `export async function getAgentContext(){ const s = ${S}.session; if (!s) throw new Error('no session'); return { ...s } }; export async function requireSessionAgentId(){ const s = ${S}.session; return s && s.agentId ? { ok: true, agentId: s.agentId, brokerageId: s.brokerageId, userId: ${S}.user?.id } : { ok: false, error: 'no agent' } }`,
  "@/lib/kernel/emit": "export function isKernelEventValue(){ return true }; export async function emitKernelEvent(){ return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }; export function asWriteResult(){ return { data: null, error: null } }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/teams/team-scope": `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
  "@/lib/workflow-orchestrator/chains/listing-appt-prep": `export async function handleListingWithdrawnForPresell(){ ${S}.presell++; return { ok: true, withdrawn: 0 } }; export async function fireListingAppointmentSetForBooking(){ ${S}.apptPrep++; return { ok: true } }`,
  "@/lib/providers/calendar/google-calendar-sync-adapter": `export const googleCalendarSyncAdapter = { name: 'google', async upsertEvent(){ ${S}.adapter++; return { externalId: 'g-ext-1' } }, async deleteEvent(){ ${S}.adapter++ }, async listEvents(){ ${S}.adapter++; return [] } }`,
  "@/lib/providers/calendar/outlook-calendar-sync-adapter": `export const outlookCalendarSyncAdapter = { name: 'outlook', async upsertEvent(){ ${S}.adapter++; return { externalId: 'o-ext-1' } }, async deleteEvent(){ ${S}.adapter++ }, async listEvents(){ ${S}.adapter++; return [] } }`,
  "@/lib/agentic-os/connector-gateway": `export async function callConnector(){ ${S}.connector++; return { ok: false, error: 'connector seam' } }`,
  "@/lib/integrations/resolve-esign-provider": `export async function resolveESignProviderForActor(){ ${S}.providers++; throw new Error('e-sign seam') }`,
  "@/lib/ai/models": `const no = async () => { ${S}.providers++; throw new Error('model seam') }; export const generateTextRouted = no; export const generateObjectRouted = no; export const streamTextRouted = no; export const generateAIResponse = no; export const generateSimpleText = no; export const generatePublicContent = no; export const generateOutboundMessage = no; export const AI_TASK_ROUTING = {}; export function selectModelForTask(){ return 'seam-model' }; export function modelIdentityFor(){ return { provider: 'seam', model: 'seam-model' } }; export class AIFairUseError extends Error {}`,
  "@/lib/providers/dispatch": `export const dispatchEmail = async () => { ${S}.providers++; return { success: false, error: 'mail seam' } }; export const dispatchSms = dispatchEmail`,
  "@/lib/stripe": `export const stripe = new Proxy({}, { get() { ${S}.providers++; throw new Error('stripe is a seam in the 159F2 guard') } })`,
  "@/app/actions/lead-signal-ingest": "export async function ingestOfferLostSignalAction(){ return { ok: true } }",
}
for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "STRIPE_SECRET_KEY", "RESEND_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) delete process.env[k]
G.fetch = async () => { G.__F2.fetches++; throw new Error("no network in the 159F2 guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes in the doors; fatal to nothing */ })
const dataUrl = (code: string): string => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  const bases: string[] = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    if (a && a.endsWith(".tsx")) return next(pathToFileURL(a).href, ctx)
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String(e) } } }

// ── the world: 2 tenants × 2 offices × 2 teams (fixed uuid-shaped ids) ──────────────────────────────────────────────────────
const id = (p: string, n: number): string => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3), LB2 = id("2", 4)
const TA1 = id("3", 1), TA2 = id("3", 2), TB1 = id("3", 3)
const U_OWNA = id("a", 1), U_BRKA1 = id("a", 3), U_BRKA2 = id("a", 4), U_LEADA1 = id("a", 5), U_LEADA2 = id("a", 6)
const U_AGA1 = id("a", 7), U_AGA2 = id("a", 8), U_COA = id("a", 10), U_VENA = id("a", 13), U_CONA = id("a", 14)
const U_OWNB = id("b", 1), U_AGB1 = id("b", 4)
const AGA_L1 = id("c", 1), AGA_L2 = id("c", 2), AGA1 = id("c", 3), AGA2 = id("c", 4), AGA_BRK1 = id("c", 6), AGB1 = id("c", 7)
const L1 = id("d", 1), L2 = id("d", 2), LB = id("d", 7)
const O1 = id("e", 1), C1 = id("f", 1), C2 = id("f", 2), C3 = id("f", 3)
const K1 = id("f", 11), K3 = id("f", 13)
const ACC1 = id("4", 1), EV1 = id("4", 2), EV2 = id("4", 3)
const SR1 = id("6", 1), FB1 = id("6", 2), TR1 = id("7", 1)

function world(): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, email: `${uid.slice(0, 4)}@example.test`, deleted_at: null })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const listing = (lid: string, b: string, agent_id: string): Row => ({ id: lid, brokerage_id: b, agent_id, lifecycle_stage: "MLS_ACTIVE", status: "active", stage_entered_at: "2026-03-01T00:00:00.000Z", address: "1 Harbor Way" })
  return memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location" }, { id: BB, plan_tier: "multi_location" }],
    locations: [
      { id: LA1, brokerage_id: BA, name: "Harbor Office", status: "active", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, name: "Summit Office", status: "active", managing_broker_user_id: null },
      { id: LB1, brokerage_id: BB, name: "Bayview Office", status: "active", managing_broker_user_id: null }, { id: LB2, brokerage_id: BB, name: "Ridge Office", status: "active", managing_broker_user_id: null },
    ],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U_LEADA1, deleted_at: null }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U_LEADA2, deleted_at: null },
      { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: null, deleted_at: null },
    ],
    users: [
      usr(U_OWNA, BA, "broker_owner"), usr(U_BRKA1, BA, "broker", LA1), usr(U_BRKA2, BA, "broker_admin", LA2), usr(U_LEADA1, BA, "team_lead"), usr(U_LEADA2, BA, "team_lead"),
      usr(U_AGA1, BA, "agent", LA1, TA1), usr(U_AGA2, BA, "agent", LA2, TA2), usr(U_COA, BA, "compliance_officer"), usr(U_VENA, BA, "vendor"), usr(U_CONA, BA, "contact"),
      usr(U_OWNB, BB, "broker_owner"), usr(U_AGB1, BB, "agent", LB1, TB1),
    ],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [ag(AGA_L1, U_LEADA1, BA, TA1, LA1), ag(AGA_L2, U_LEADA2, BA, TA2, LA2), ag(AGA1, U_AGA1, BA, TA1, LA1), ag(AGA2, U_AGA2, BA, TA2, LA2), ag(AGA_BRK1, U_BRKA1, BA, null, LA1), ag(AGB1, U_AGB1, BB, TB1, LB1)],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [],
    listings: [listing(L1, BA, AGA1), listing(L2, BA, AGA2), listing(LB, BB, AGB1)],
    lifecycle_events: [], listing_stage_history: [], agent_action_ledger: [], activities: [],
  }, { uuidIds: true })
}
const fresh = (): MemClient => { G.__F2.zeroUpdate = null; G.__F2.refuseTable = null; G.__F2.mem = world(); return G.__F2.mem as MemClient }
fresh()
const T = (t: string): Row[] => ((G.__F2.mem as MemClient).tables[t] ?? []) as Row[]
const seed = (table: string, rows: Row[]): void => { const t = (G.__F2.mem as MemClient).tables; (t[table] ??= []).push(...rows.map((r) => ({ ...r }))) }
const mark = (): number => (G.__F2.mem as MemClient).writes.length
/** Row-changing writes to `table` since `from` (an action-ledger evidence row is not counted unless asked for). */
const touched = (from: number, table: string): number => (G.__F2.mem as MemClient).writes.slice(from).filter((w) => w.table === table && w.matched > 0).length
const stageOf = (lid: string): unknown => T("listings").find((r) => r.id === lid)?.lifecycle_stage

type Ctx = { userId: string; agentId: string | null; brokerageId: string; userType: string }
const OWN: Ctx = { userId: U_OWNA, agentId: null, brokerageId: BA, userType: "broker_owner" }
const BRK1: Ctx = { userId: U_BRKA1, agentId: AGA_BRK1, brokerageId: BA, userType: "broker" }
const BRK2: Ctx = { userId: U_BRKA2, agentId: null, brokerageId: BA, userType: "broker_admin" }
const LEAD1: Ctx = { userId: U_LEADA1, agentId: AGA_L1, brokerageId: BA, userType: "team_lead" }
const AG1: Ctx = { userId: U_AGA1, agentId: AGA1, brokerageId: BA, userType: "agent" }
const AG2: Ctx = { userId: U_AGA2, agentId: AGA2, brokerageId: BA, userType: "agent" }
const CO: Ctx = { userId: U_COA, agentId: null, brokerageId: BA, userType: "compliance_officer" }
const VEN: Ctx = { userId: U_VENA, agentId: null, brokerageId: BA, userType: "vendor" }
const CON: Ctx = { userId: U_CONA, agentId: null, brokerageId: BA, userType: "contact" }
const OWNB: Ctx = { userId: U_OWNB, agentId: null, brokerageId: BB, userType: "broker_owner" }
const seat = (ctx: Ctx): void => {
  G.__F2.user = { id: ctx.userId }
  G.__F2.session = { isAuthenticated: true, userId: ctx.userId, agentId: ctx.agentId, teamId: null, brokerageId: ctx.brokerageId, userType: ctx.userType, role: ctx.userType, isImpersonating: false }
}
const asSeat = <R,>(ctx: Ctx, f: () => Promise<R>): Promise<any> => { seat(ctx); return quiet(f) }

/** The ONE rule's refusal words (any seat class), and the compliance DEAL refusal. */
const REACH_WORDS = /office outside your assignment|another team|Only the (listing|tour|calendar)[^.]*'s agent or a brokerage admin|not in your brokerage|not assigned to you|does not act on it as a party/
const CO_DEAL = /does not act on it as a party/
const refused = (r: any): boolean => !!r && (r.ok === false || r.success === false || !!r.__threw)
const refusedAs = (r: any, re: RegExp): boolean => refused(r) && re.test(String(r.error ?? r.__threw ?? ""))
/** Passed the reach: a result that is not a reach refusal (a later refusal of the same door may follow). */
const gatePassed = (r: any): boolean => !!r && !(refused(r) && REACH_WORDS.test(String(r.error ?? r.__threw ?? "")))

async function main(): Promise<void> {
  console.log(`\nwave159-f2-guard — listings, offers, showings, buyer's agreements and calendars held to the one reach rule (modules from ${AT_BASE ? ROOT : "this tree"})`)
  check("POSITIVE CONTROL — the reach-refusal finder recognises the rule's office, team, seat and compliance-deal words and passes a non-reach refusal",
    refusedAs({ ok: false, error: "This listing belongs to an office outside your assignment." }, REACH_WORDS) && refusedAs({ success: false, error: "A compliance officer reviews this listing and corrects its compliance record, but does not act on it as a party" }, CO_DEAL)
      && !gatePassed({ success: false, error: "This listing belongs to an agent on another team." }) && gatePassed({ success: false, error: "Buyer contact has no email" }) && gatePassed({ success: true }))

  // ═══ §1 — THE PRIMITIVE: one rule, a read half and a deal half (R2A-06) ═══════════════════════════════════════════════════
  section("§1 · F01–F03 — assertOverseesAgentWork / assertWorksAgentRecord: act \"deal\" refuses the compliance basis and nothing else")
  {
    const W = await load("lib/auth/agent-work-oversight.ts")
    check("the reach rule loads", !W.__err, W.__err)
    fresh()
    const svc = G.__F2.db()
    const as = (c: Ctx) => ({ userId: c.userId, brokerageId: c.brokerageId, userType: c.userType })
    const coReview = await quiet(() => W.assertOverseesAgentWork(svc, as(CO), { agentId: AGA1 }, "listing"))
    const coDeal = await quiet(() => W.assertOverseesAgentWork(svc, as(CO), { agentId: AGA1 }, "listing", { act: "deal" }))
    const coRecDeal = await quiet(() => W.assertWorksAgentRecord(svc, as(CO), { kind: "listing", id: L1, agentId: AGA1 }, "listing", { act: "deal" }))
    check("F01 NEGATIVE (the finding; RED AT BASE) — the compliance officer is REFUSED a deal act over an agent's listing, in words naming who acts (complianceReview flagged), through both the rule and the record rule",
      refusedAs(coDeal, CO_DEAL) && coDeal?.complianceReview === true && refusedAs(coRecDeal, CO_DEAL), { coDeal, coRecDeal })
    check("F01 POSITIVE — …and keeps tenant-wide REVIEW (the default act, every existing caller unchanged)", coReview?.ok === true, coReview)
    const d = async (c: Ctx, agentId: string) => quiet(() => W.assertOverseesAgentWork(svc, as(c), { agentId }, "listing", { act: "deal" }))
    const r = { own: await d(AG1, AGA1), brk1: await d(BRK1, AGA1), lead1: await d(LEAD1, AGA1), owner: await d(OWN, AGA2), brk1o2: await d(BRK1, AGA2), ag2: await d(AG2, AGA1), lead1o2: await d(LEAD1, AGA2) }
    check("F02 POSITIVE — under act \"deal\" every other seat is judged exactly as under review: own work, the office-1 broker over office 1, team 1's lead over their agent, the owner over office 2",
      r.own?.ok === true && r.brk1?.ok === true && r.lead1?.ok === true && r.owner?.ok === true, r)
    check("F02 NEGATIVE — …and the office-1 broker over office 2, a colleague agent, team 1's lead over team 2 are refused in the rule's words",
      refusedAs(r.brk1o2, /office outside your assignment/) && refusedAs(r.ag2, REACH_WORDS) && refusedAs(r.lead1o2, /another team/), r)
    const blind = await quiet(async () => { G.__F2.mem.tables.agents = null; return W.assertOverseesAgentWork(svc, as(CO), { agentId: AGA1 }, "listing", { act: "deal" }) })
    fresh()
    check("F03 NEGATIVE (fail closed) — when the agents roster cannot be read, the deal act refuses (never admits)", refused(blind), blind)
  }

  // ═══ §2 — R2A-05: the execution engine's 19 tenant-only doors ═════════════════════════════════════════════════════════════
  section("§2 · F04–F06 — cancelListing (one of the 19 doors behind authorizeListingAction): only inside the listing's reach, as a deal act")
  {
    const E = await load("app/actions/seller-listing/execution-engine.ts")
    check("the execution engine loads", !E.__err, E.__err)
    const outs: Record<string, any> = {}
    let writes = 0, moved = false
    for (const [label, c] of [["colleague agent", AG2], ["office-2 broker admin", BRK2], ["compliance officer", CO], ["vendor", VEN], ["contact", CON]] as Array<[string, Ctx]>) {
      fresh(); const m = mark()
      outs[label] = await asSeat(c, () => E.cancelListing({ listingId: L1, reason: "seller withdrew" }))
      writes += touched(m, "listings") + touched(m, "lifecycle_events") + touched(m, "activities")
      if (stageOf(L1) !== "MLS_ACTIVE") moved = true
    }
    check("F04 NEGATIVE (the finding; RED AT BASE) — a colleague agent, the office-2 broker admin, the compliance officer, a vendor and a contact seat cancelling agent 1's office-1 listing: each refused in the rule's words, ZERO listing / lifecycle / activity writes, the stage unmoved",
      Object.values(outs).every((o) => refusedAs(o, REACH_WORDS)) && writes === 0 && !moved, { outs, writes })
    fresh()
    const xb = await asSeat(OWNB, () => E.cancelListing({ listingId: L1, reason: "x" }))
    check("F04 CONTROL — tenant B's owner naming tenant A's listing is refused at the tenant check", refused(xb) && stageOf(L1) === "MLS_ACTIVE", xb)
    const pos: Record<string, any> = {}
    let allMoved = true, events = 0
    for (const [label, c] of [["agent 1 (own)", AG1], ["office-1 broker", BRK1], ["team-1 lead", LEAD1], ["owner", OWN]] as Array<[string, Ctx]>) {
      fresh()
      pos[label] = await asSeat(c, () => E.cancelListing({ listingId: L1, reason: "seller withdrew" }))
      if (stageOf(L1) !== "LISTING_CANCELLED") allMoved = false
      events += T("lifecycle_events").filter((e) => e.entity_id === L1).length
    }
    check("F05 POSITIVE — agent 1, the office-1 broker, team 1's lead and the owner each cancel it: success, the stage is LISTING_CANCELLED, one lifecycle event each",
      Object.values(pos).every((o) => o?.success === true) && allMoved && events === 4, { pos, events })
    const src = stripComments(raw("app/actions/seller-listing/execution-engine.ts"))
    const gateCalls = (src.match(/authorizeListingAction\(supabase, listingId(, \{ complianceMarketingApproval: true \})?\)/g) ?? []).length
    const routed = (src.match(/authorizeListingAction\(supabase, listingId, \{ complianceMarketingApproval: true \}\)/g) ?? []).length
    check("F06 (stripped source; POSITIVE CONTROL: F04/F05 drive one) — every door asks the one gate; exactly the two marketing approvals (approveMedia, approveOpenHouseMarketing) route the compliance officer to the recorded compliance write, and the gate asks the record rule with act \"deal\"",
      gateCalls >= 23 && routed === 2 && /assertWorksAgentRecord\([^;]*"listing", \{ act: "deal" \}\)/.test(src), { gateCalls, routed })
  }

  section("§2 · F07 — transitionLifecycle: the state UPDATE pinned to the tenant and COUNTED; zero rows writes no event")
  {
    const LC = await load("lib/kernel/lifecycle.ts")
    check("the lifecycle kernel loads", !LC.__err, LC.__err)
    fresh(); const m = mark()
    const params = (entityId: string) => ({ entityType: "listing_stage_machine", entityId, fromState: "MLS_ACTIVE", toState: "LISTING_CANCELLED", eventType: "listing_cancelled", actorUserId: U_AGA1, brokerageId: BA, metadata: {} })
    const foreign = await quiet(() => LC.transitionLifecycle(params(LB), G.__F2.db()))
    check("F07 NEGATIVE (the finding; RED AT BASE) — a transition naming another tenant's listing under tenant A's brokerage: ok:false in words, tenant B's row UNMOVED, no lifecycle event written",
      foreign?.ok === false && /not changed/.test(String(foreign.error)) && stageOf(LB) === "MLS_ACTIVE" && touched(m, "lifecycle_events") === 0 && touched(m, "listings") === 0, { foreign, stageB: stageOf(LB) })
    fresh(); G.__F2.zeroUpdate = "listings"; const m2 = mark()
    const gone = await quiet(() => LC.transitionLifecycle(params(L1), G.__F2.db()))
    G.__F2.zeroUpdate = null
    check("F07 NEGATIVE (RED AT BASE) — an UPDATE that matches nothing (row security refused, or the row is gone) is a refusal, never success with an event",
      gone?.ok === false && touched(m2, "lifecycle_events") === 0, gone)
    fresh(); const m3 = mark()
    const okR = await quiet(() => LC.transitionLifecycle(params(L1), G.__F2.db()))
    check("F07 POSITIVE — the same transition on tenant A's own listing: ok, the stage moved, one event",
      okR?.ok === true && stageOf(L1) === "LISTING_CANCELLED" && touched(m3, "lifecycle_events") === 1, okR)
  }

  // ═══ §3 — R2E-05: the stage door ════════════════════════════════════════════════════════════════════════════════════════════
  section("§3 · F08–F10 — advanceListingStage: WHOSE listing, before any write; the stage write first, a counted compare-and-set")
  {
    const LL = await load("app/actions/listing-lifecycle.ts")
    check("the listing-lifecycle doors load", !LL.__err, LL.__err)
    fresh(); let m = mark(); const p0 = G.__F2.presell
    const a2 = await asSeat(AG2, () => LL.advanceListingStage(L1, "LISTING_CANCELLED", AGA2))
    const hist2 = touched(m, "listing_stage_history"), pre2 = G.__F2.presell - p0
    fresh(); m = mark()
    const p0b = G.__F2.presell
    const b2 = await asSeat(BRK1, () => LL.advanceListingStage(L2, "LISTING_CANCELLED", AGA2))
    const histB = touched(m, "listing_stage_history")
    check("F08 NEGATIVE (the finding; RED AT BASE) — agent 2 cancelling agent 1's listing, and the office-1 broker cancelling office 2's, through the stage door: refused in the rule's words, NO stage history row, the seller's presell NOT withdrawn, the stage unmoved",
      refusedAs(a2, REACH_WORDS) && refusedAs(b2, REACH_WORDS) && hist2 === 0 && histB === 0 && pre2 === 0 && G.__F2.presell === p0b && stageOf(L1) === "MLS_ACTIVE" && stageOf(L2) === "MLS_ACTIVE", { a2, b2, hist2, histB, pre2 })
    fresh(); m = mark(); const p1 = G.__F2.presell
    const a1 = await asSeat(AG1, () => LL.advanceListingStage(L1, "LISTING_CANCELLED", AGA1))
    check("F09 POSITIVE — agent 1 cancels their own: success, the stage moved, one history row, the presell withdrawn once",
      a1?.success === true && stageOf(L1) === "LISTING_CANCELLED" && touched(m, "listing_stage_history") >= 1 && G.__F2.presell - p1 === 1, { a1, hist: touched(m, "listing_stage_history"), presell: G.__F2.presell - p1 })
    fresh(); G.__F2.zeroUpdate = "listings"; m = mark(); const p2 = G.__F2.presell
    const cas = await asSeat(AG1, () => LL.advanceListingStage(L1, "LISTING_CANCELLED", AGA1))
    G.__F2.zeroUpdate = null
    check("F10 NEGATIVE (RED AT BASE) — when the stage UPDATE matches no row (moved by someone else, or refused): refused in words, NO history row written, the presell NOT withdrawn",
      refusedAs(cas, /did not change/) && touched(m, "listing_stage_history") === 0 && G.__F2.presell === p2, { cas, hist: touched(m, "listing_stage_history"), presell: G.__F2.presell - p2 })
  }

  // ═══ §4 — R2A-06 at the offer desk ═════════════════════════════════════════════════════════════════════════════════════════
  section("§4 · F11–F12 — accept, counter and reject an offer are deal acts: the compliance officer reviews, never acts")
  {
    const SO = await load("app/actions/seller-offers.ts")
    check("the seller-offer doors load", !SO.__err, SO.__err)
    const offers = (): void => seed("offers", [{ id: O1, brokerage_id: BA, listing_id: L1, agent_id: AGA1, contact_id: C1, status: "submitted", offer_price: 500000, offer_number: 1, current_round: 1 }])
    fresh(); offers(); const m = mark()
    const acc = await asSeat(CO, () => SO.acceptOffer({ offerId: O1, listingId: L1 }))
    const ctr = await asSeat(CO, () => SO.sendCounterOffer({ parentOfferId: O1, listingId: L1, counterPrice: 510000, responseDeadline: "2026-04-01T00:00:00.000Z" }))
    const rej = await asSeat(CO, () => SO.rejectOffer({ offerId: O1, listingId: L1, reason: "low" }))
    check("F11 NEGATIVE (the finding; RED AT BASE) — the compliance officer accepting, countering and rejecting agent 1's offer: each refused in words naming who acts, ZERO offer / transaction writes, the offer still submitted",
      refusedAs(acc, CO_DEAL) && refusedAs(ctr, CO_DEAL) && refusedAs(rej, CO_DEAL) && touched(m, "offers") === 0 && touched(m, "transactions") === 0 && T("offers")[0]?.status === "submitted", { acc, ctr, rej })
    fresh(); offers()
    const read = await asSeat(CO, () => SO.getOffersForListing(L1))
    const rj1 = await asSeat(AG1, () => SO.rejectOffer({ offerId: O1, listingId: L1, reason: "low" }))
    const rjB = await asSeat(BRK1, () => SO.rejectOffer({ offerId: O1, listingId: L1, reason: "low" }))
    check("F11 POSITIVE — the compliance officer still READS the offers (review); agent 1 and the office-1 broker pass the reach to reject",
      read?.success === true && (read.offers ?? []).length === 1 && gatePassed(rj1) && gatePassed(rjB), { read: read?.success, rj1, rjB })
    const amend = stripComments(raw("app/actions/seller-listing/listing-agreement-amendment.ts"))
    const callers: Array<[string, string]> = [
      ["app/actions/seller-listing/listing-agreement-amendment.ts", amend],
      ["app/actions/buyer-offer/outside-offer-loop.ts", stripComments(raw("app/actions/buyer-offer/outside-offer-loop.ts"))],
      // submit-to-compliance: converted 2026-12-16 on owner ruling OI-F2-3 (RESOLVED 2026-12-11 — sending to compliance is the
      // agent's act and the deal's overseers'; the compliance officer reviews). test:wave158-a §J drives the officer refused and the
      // destination's agent sending after the officer's review.
      ["app/actions/buyer-offer/submit-to-compliance.ts", stripComments(raw("app/actions/buyer-offer/submit-to-compliance.ts"))],
      ["app/actions/buyer-offer/record-contract-addendum.ts", stripComments(raw("app/actions/buyer-offer/record-contract-addendum.ts"))],
      ["app/actions/listing-lifecycle.ts", stripComments(raw("app/actions/listing-lifecycle.ts"))],
      ["app/actions/ai-showing-management.ts", stripComments(raw("app/actions/ai-showing-management.ts"))],
      ["app/api/agent-assistant/tool-call/route.ts", stripComments(raw("app/api/agent-assistant/tool-call/route.ts"))],
    ]
    const DEAL_CALL = /assert(OverseesAgentWork|WorksAgentRecord)\([^;]*\{ act: "deal" \},?\s*\)/
    const control = DEAL_CALL.test(`assertOverseesAgentWork(svc, v, { agentId: a }, "listing", { act: "deal" })`) && !DEAL_CALL.test(`assertOverseesAgentWork(svc, v, { agentId: a }, "listing")`) && !DEAL_CALL.test(stripComments(`// assertOverseesAgentWork(svc, v, o, "x", { act: "deal" })\nconst x = 1`))
    const missing = callers.filter(([, s]) => !DEAL_CALL.test(s)).map(([f]) => f)
    check("F12 (stripped source, with a POSITIVE CONTROL that a comment never counts) — the converted deal callers each pass act \"deal\": the listing-agreement amendment, the outside-offer loop, the no-deal addendum branch, the review request / portal visibility, the tour edit, the assistant's NAR-form staging gate",
      control && missing.length === 0, { control, missing })
  }

  // ═══ §5 — R2A-07: the buyer an agreement represents ═══════════════════════════════════════════════════════════════════════
  section("§5 · F13–F15 — a buyer's agreement: drafted and sent only for the agreement agent's own client; the send is ledgered")
  {
    const BBA = await load("app/actions/buyer-broker-agreements.ts")
    check("the buyer's agreement doors load", !BBA.__err, BBA.__err)
    const rows = (): void => {
      seed("contacts", [
        { id: C1, contact_id: id("f", 21), brokerage_id: BA, agent_id: AGA1, team_id: TA1, location_id: LA1, first_name: "Avery", email: "avery@example.test" },
        { id: C2, contact_id: id("f", 22), brokerage_id: BA, agent_id: AGA2, team_id: TA2, location_id: LA2, first_name: "Blake", email: "blake@example.test" },
        { id: C3, contact_id: id("f", 23), brokerage_id: BA, agent_id: null, team_id: null, location_id: null, first_name: "Casey", email: "casey@example.test" },
      ])
      const k = (kid: string, agent: string, buyer: string): Row => ({ id: kid, brokerage_id: BA, agent_id: agent, buyer_contact_id: buyer, status: "draft", agreement_type: "exclusive", commission_percentage: 2.5, commission_flat_amount: null, commission_payer: "seller", created_at: "2026-03-01T00:00:00.000Z" })
      seed("buyer_broker_agreements", [k(K1, AGA1, C1), k(K3, AGA1, C2)])
    }
    const draft = (buyer: string) => ({ buyerContactId: buyer, agreementType: "exclusive", commissionPercentage: 2.5, commissionPayer: "seller" })
    const BUYER_WORDS = /another agent's client|can't prepare a representation agreement|brokerage lead with no agent/
    fresh(); rows(); let m = mark(); const p0 = G.__F2.providers
    const other = await asSeat(AG1, () => BBA.createBBADraftAction(draft(C2)))
    const lead = await asSeat(AG1, () => BBA.createBBADraftAction(draft(C3)))
    check("F13 NEGATIVE (the finding; RED AT BASE) — agent 1 drafting a representation agreement (their commission) on agent 2's client and on a brokerage lead with no agent: both refused in words, ZERO agreement rows written",
      refusedAs(other, BUYER_WORDS) && refusedAs(lead, BUYER_WORDS) && touched(m, "buyer_broker_agreements") === 0, { other, lead })
    m = mark()
    const send = await asSeat(AG1, () => BBA.dispatchBBAToSigningProviderAction(K3))
    check("F14 NEGATIVE (RED AT BASE) — agent 1 SENDING for e-signature a draft in their own name whose buyer is agent 2's client: refused in the buyer words before any provider, the draft still a draft, no ledger claim",
      refusedAs(send, BUYER_WORDS) && G.__F2.providers === p0 && T("buyer_broker_agreements").find((r) => r.id === K3)?.status === "draft" && touched(m, "agent_action_ledger") === 0, send)
    fresh(); rows()
    const own = await asSeat(AG1, () => BBA.createBBADraftAction(draft(C1)))
    const ownSend = await asSeat(AG1, () => BBA.dispatchBBAToSigningProviderAction(K1))
    check("F15 POSITIVE — agent 1 drafts for their own client (a row carrying agent 1) and passes the buyer reach to send their own (the fixture's buyer carries no embedded e-mail, so the door stops there — SIMULATED, no provider reached)",
      own?.ok === true && T("buyer_broker_agreements").some((r) => r.id === own.agreementId && r.agent_id === AGA1) && refused(ownSend) && !BUYER_WORDS.test(String(ownSend?.error)) && G.__F2.providers === p0, { own, ownSend })
    const src = stripComments(raw("app/actions/buyer-broker-agreements.ts"))
    check("F15 (stripped source) — the e-signature send runs inside one action-ledger claim (LEGAL, idempotent on the agreement)",
      /withActionLedger<[^>]+>\(/.test(src) && /idempotencyKey: `buyer_agreement_dispatch:\$\{agreementId\}`/.test(src) && /riskClass: "LEGAL"/.test(src))
  }

  // ═══ §6 — R2E-11: a connected calendar is its owner's ═════════════════════════════════════════════════════════════════════
  section("§6 · F16–F18 — calendar sync: push and pull by the account's owner only; its logs inside the reach")
  {
    const CS = await load("lib/kernel/calendar-sync.ts")
    check("the calendar sync kernel loads", !CS.__err, CS.__err)
    const rows = (): void => {
      seed("calendar_provider_accounts", [{ id: ACC1, brokerage_id: BA, user_id: U_AGA1, provider_type: "google_calendar", is_active: true, sync_direction: "bidirectional", last_sync_at: null }])
      const ev = (eid: string, owner: string): Row => ({ id: eid, brokerage_id: BA, agent_user_id: owner, event_type: "showing", title: "Showing", location: null, start_at: "2026-04-01T15:00:00.000Z", end_at: "2026-04-01T16:00:00.000Z", timezone_name: "America/Chicago", metadata: null })
      seed("calendar_events", [ev(EV1, U_AGA1), ev(EV2, U_AGA2)])
      seed("calendar_sync_logs", [{ id: id("4", 9), brokerage_id: BA, provider_account_id: ACC1, direction: "push", status: "success", started_at: "2026-03-01T00:00:00.000Z" }])
    }
    fresh(); rows(); let m = mark(); const a0 = G.__F2.adapter
    const bPush = await quiet(() => CS.pushCalendarEventToProvider({ userId: U_BRKA1, calendarEventId: EV1, providerAccountId: ACC1 }))
    const lPull = await quiet(() => CS.pullCalendarEventsFromProvider({ userId: U_LEADA1, providerAccountId: ACC1 }))
    const oPush = await quiet(() => CS.pushCalendarEventToProvider({ userId: U_OWNA, calendarEventId: EV1, providerAccountId: ACC1 }))
    check("F16 NEGATIVE (the finding; RED AT BASE) — the office-1 broker and the owner pushing onto agent 1's connected Google calendar, and team 1's lead pulling from it: each refused in words, the provider adapter NEVER called, no mapping, no sync log, no account stamp",
      refusedAs(bPush, /only the person who connected this calendar/) && refusedAs(lPull, /only the person who connected/) && refusedAs(oPush, /only the person who connected/)
        && G.__F2.adapter === a0 && touched(m, "calendar_sync_mappings") === 0 && touched(m, "calendar_sync_logs") === 0 && touched(m, "calendar_provider_accounts") === 0, { bPush, lPull, oPush, adapter: G.__F2.adapter - a0 })
    m = mark()
    const colleague = await quiet(() => CS.pushCalendarEventToProvider({ userId: U_AGA1, calendarEventId: EV2, providerAccountId: ACC1 }))
    check("F17 NEGATIVE (RED AT BASE) — agent 1 copying agent 2's appointment onto their own calendar: refused, the adapter never called, no mapping",
      refused(colleague) && G.__F2.adapter === a0 && touched(m, "calendar_sync_mappings") === 0, colleague)
    const v2 = await quiet(() => CS.listSyncLogs({ userId: U_BRKA2, providerAccountId: ACC1 }))
    const v1 = await quiet(() => CS.listSyncLogs({ userId: U_BRKA1, providerAccountId: ACC1 }))
    check("F18 NEGATIVE (RED AT BASE) / POSITIVE — the office-2 broker admin is refused agent 1's sync logs; the office-1 broker sees them (view, no provider call)",
      refusedAs(v2, /office outside your assignment/) && !refused(v1) && JSON.stringify(v1 ?? null).includes(ACC1), { v2, v1 })
    fresh(); rows(); m = mark(); const a1 = G.__F2.adapter
    const own = await quiet(() => CS.pushCalendarEventToProvider({ userId: U_AGA1, calendarEventId: EV1, providerAccountId: ACC1 }))
    const ownPull = await quiet(() => CS.pullCalendarEventsFromProvider({ userId: U_AGA1, providerAccountId: ACC1 }))
    check("F16 POSITIVE — agent 1 pushes their own appointment (the adapter called once, one mapping row) and pulls (a sync log row)",
      !refused(own) && !refused(ownPull) && G.__F2.adapter - a1 === 1 && T("calendar_sync_mappings").length === 1 && touched(m, "calendar_sync_logs") === 2, { own, ownPull, adapter: G.__F2.adapter - a1 })
  }

  // ═══ §7 — R2E-15/16: the listing's showings ════════════════════════════════════════════════════════════════════════════════
  section("§7 · F19–F21 — showings: read inside the listing's reach (review), worked inside it (deal)")
  {
    const SS = await load("app/actions/seller-showings.ts")
    check("the seller-showing doors load", !SS.__err, SS.__err)
    const rows = (): void => {
      seed("showing_requests", [{ id: SR1, brokerage_id: BA, listing_id: L1, status: "pending", requested_date: "2026-04-02", buyer_agent_name: "Dana Buyer", buyer_agent_email: "dana@example.test", buyer_agent_phone: "5555550101", __listings: { brokerage_id: BA } }])
      seed("showing_feedback", [{ id: FB1, brokerage_id: BA, listing_id: L1, interest_level: "high", price_opinion: "fair", created_at: "2026-03-05T00:00:00.000Z" }])
    }
    fresh(); rows()
    const rv = await asSeat(VEN, () => SS.getShowingRequests(L1))
    const rc = await asSeat(CON, () => SS.getShowingRequests(L1))
    const fv = await asSeat(VEN, () => SS.getShowingFeedbackCards(L1))
    check("F19 NEGATIVE (the finding; RED AT BASE) — a vendor and a contact seat of the tenant reading the listing's showing requests (the buyer agent's name, e-mail, phone): refused, nothing returned; the vendor's feedback cards empty",
      refused(rv) && (rv.requests ?? []).length === 0 && refused(rc) && (rc.requests ?? []).length === 0 && !JSON.stringify(rv).includes("dana@") && Array.isArray(fv) && fv.length === 0, { rv, rc, fv })
    const r1 = await asSeat(AG1, () => SS.getShowingRequests(L1)), rCo = await asSeat(CO, () => SS.getShowingRequests(L1)), rB = await asSeat(BRK1, () => SS.getShowingRequests(L1))
    check("F19 POSITIVE — agent 1, the compliance officer (review) and the office-1 broker read the request",
      [r1, rCo, rB].every((r) => r?.success === true && (r.requests ?? []).some((x: Row) => x.id === SR1)), { r1, rCo, rB })
    let m = mark(); const c0 = G.__F2.connector
    const d2 = await asSeat(AG2, () => SS.denyShowingRequest({ requestId: SR1, listingId: L1, reason: "no" }))
    const dCo = await asSeat(CO, () => SS.denyShowingRequest({ requestId: SR1, listingId: L1, reason: "no" }))
    const sB2 = await asSeat(BRK2, () => SS.suggestAlternativeTime({ requestId: SR1, listingId: L1, alternativeDate: "2026-04-03", alternativeTime: "10:00" }))
    check("F20 NEGATIVE (RED AT BASE) — agent 2 and the compliance officer denying, and the office-2 broker admin re-timing, agent 1's showing request: refused in the rule's words, the request still pending, ZERO request writes, no connector reached",
      refusedAs(d2, REACH_WORDS) && refusedAs(dCo, CO_DEAL) && refusedAs(sB2, REACH_WORDS) && touched(m, "showing_requests") === 0 && T("showing_requests")[0]?.status === "pending" && G.__F2.connector === c0, { d2, dCo, sB2 })
    m = mark()
    const d1 = await asSeat(AG1, () => SS.denyShowingRequest({ requestId: SR1, listingId: L1, reason: "no" }))
    check("F21 POSITIVE — agent 1 denies their own listing's request: success, the request denied (counted)",
      d1?.success === true && T("showing_requests")[0]?.status === "denied" && touched(m, "showing_requests") === 1, d1)
  }

  // ═══ §8 — R2E-12: the tour edit ═════════════════════════════════════════════════════════════════════════════════════════════
  section("§8 · F22–F23 — updateTour: no mass assignment, inside the reach over the tour's agent, pinned and counted")
  {
    const AS = await load("app/actions/ai-showing-management.ts")
    check("the showing-management doors load", !AS.__err, AS.__err)
    const tour = (): void => seed("tours", [{ id: TR1, brokerage_id: BA, agent_id: AGA1, status: "scheduled", notes: null }])
    fresh(); tour(); const m = mark()
    const t2 = await asSeat(AG2, () => AS.updateTour(TR1, { status: "cancelled" }))
    const tMass = await asSeat(AG1, () => AS.updateTour(TR1, { agent_id: AGA2, brokerage_id: BB }))
    const tour1 = T("tours").find((r) => r.id === TR1)
    check("F22 NEGATIVE (the finding; RED AT BASE) — agent 2 cancelling agent 1's tour, and agent 1 re-assigning their tour's agent and brokerage by the update body: both refused in words, the tour unchanged, ZERO tour writes",
      refused(t2) && refused(tMass) && touched(m, "tours") === 0 && tour1?.status === "scheduled" && tour1?.agent_id === AGA1 && tour1?.brokerage_id === BA, { t2, tMass, tour1 })
    fresh(); tour(); const m1 = mark()
    const t1 = await asSeat(AG1, () => AS.updateTour(TR1, { status: "completed", notes: "went well" }))
    check("F23 POSITIVE — agent 1 completes their own tour (status and notes written, one counted write)",
      t1?.success === true && T("tours").find((r) => r.id === TR1)?.status === "completed" && touched(m1, "tours") === 1, t1)
  }

  // ═══ §9 — a REFUSED compliance correction whose audit row the ledger also refuses (coordinator item 2, wave 159) ════════════
  section("§9 · F24–F25 — withComplianceWrite: a refused correction with a refused audit row returns the same refusal, logs the loss ONCE, writes nothing")
  {
    const W = await load("lib/auth/agent-work-oversight.ts")
    check("the oversight module loads", !W.__err, W.__err)
    const req = { act: "correct_contact_record", target: { kind: "contact", contactId: "c0000000-0000-4000-8000-0000000000f9" }, record: { table: "contacts", id: "c0000000-0000-4000-8000-0000000000f9" }, expectedVersion: "1", currentVersion: "1", reason: "", fields: ["email"] }
    const viewer = { userId: U_COA, brokerageId: BA, userType: "compliance_officer" }
    /** Runs `f` with console.error / warn / log captured; returns the result and the "[compliance-write]" lines.
     * @proofSeam */
    const captured = async (f: () => Promise<unknown>): Promise<{ r: any; lost: string[] }> => {
      const e = console.error, w = console.warn, l = console.log
      const lines: string[] = []
      console.error = (...a: unknown[]): void => { lines.push(a.map(String).join(" ")) }; console.warn = () => {}; console.log = () => {}
      try { return { r: await f(), lost: lines.filter((s) => s.includes("[compliance-write]")) } } catch (x) { return { r: { __threw: String((x as Error)?.message ?? x) }, lost: lines.filter((s) => s.includes("[compliance-write]")) } } finally { console.error = e; console.warn = w; console.log = l }
    }
    fresh(); G.__F2.refuseTable = "agent_action_ledger"; const m = mark()
    let runs = 0
    const a = await captured(() => W.withComplianceWrite(G.__F2.db(), viewer, req, async () => { runs++; return { rows: 1, result: null } }))
    const rowsWritten = (G.__F2.mem as MemClient).writes.slice(m).filter((w) => w.matched > 0).length
    check("F24 NEGATIVE (coordinator item 2; the loss was SILENT before) — a compliance correction with no reason, the action ledger refusing its audit row: the SAME refusal (reason_missing) is returned, the audit row's loss is logged exactly ONCE, the door's write never runs, ZERO rows written",
      a.r?.ok === false && a.r?.code === "reason_missing" && a.lost.length === 1 && runs === 0 && rowsWritten === 0, { r: a.r, lost: a.lost, runs, rowsWritten })
    fresh(); const m1 = mark(); runs = 0
    const b = await captured(() => W.withComplianceWrite(G.__F2.db(), viewer, req, async () => { runs++; return { rows: 1, result: null } }))
    const audit = (G.__F2.mem as MemClient).writes.slice(m1).filter((w) => w.table === "agent_action_ledger" && w.op === "insert").length
    check("F25 POSITIVE (control) — the same refused correction with the ledger readable: the same refusal, ONE audit row written, NO loss logged, the door's write never runs",
      b.r?.ok === false && b.r?.code === "reason_missing" && audit === 1 && b.lost.length === 0 && runs === 0, { r: b.r, lost: b.lost, audit, runs })
  }

  console.log(`\nBLIND SPOTS: SIMULATED — no live database, no row security, no CHECK, no live readback. The fake projects no embed: the showing
  request's listings!inner(brokerage_id) is answered from a seeded field by an alias rewrite, and the buyer's-agreement send positive
  stops at "no email" (no provider is reached either way). F06 / F12 / F15's source checks read STRIPPED source with a positive
  control; the drive covers cancelListing (one of the 19+ doors behind the one gate), not each of them. markAgreementSigned's
  stage-warning arm, sendReviewRequest, setMilestonePortalVisibility, the showing approve / ShowingTime confirm / reschedule /
  decline / mark-completed doors and the listing-agreement amendment are judged by the same gate or by source here, not driven one
  by one. The import budget is measured by test:proxy-graph-budget, not here.`)
  console.log(`\nwave159-f2-guard: ${failed ? "FAILED" : "ALL PASSED"} — ${passed} passed, ${failed} failed${failed ? ` (${fails.join(" | ")})` : ""}`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
