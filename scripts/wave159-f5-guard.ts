#!/usr/bin/env tsx
/**
 * scripts/wave159-f5-guard.ts — WAVE 159 · LANE 159F5: marketing, reputation, video, sourcing, ads and lead magnets. Every door
 * this lane changed is DRIVEN here over the in-memory database (scripts/in-memory-supabase.ts), loaded from W159F5_ROOT (default:
 * this tree), so the SAME file run against the pre-wave tree shows each negative case ADMITTED there (the driven negative control).
 *
 * The world: 2 tenants × 2 offices × 2 teams (the 159A3 world, trimmed to what these doors read). Every negative sits beside a
 * positive control; every unauthorized case COUNTS the calls that matter (writes, the model, the mailer, the scraper, the
 * reviewer queue) and shows they never happened. No clock, no random id: every id is fixed.
 *
 * Stubbed (counted, never a product edit — the seams are STUBS / AUTO_STUBS below): server-only; next/cache; next/headers;
 * @supabase/supabase-js + lib/supabase/service + lib/supabase/server (the in-memory client; the "session" is G.__F5.as); the
 * model, the mailer, the scraper, the budget gate, the ledger (it RUNS the step it wraps) and the reviewer queue.
 * SIMULATED: no live database, no row security, no CHECK or FK, no network, no provider.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-f5-guard.ts
 * Red at base:  W159F5_ROOT=<pre-wave tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-f5-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT: string = process.env.W159F5_ROOT || process.cwd()
const AT_BASE: boolean = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
/** Case ids whose NEGATIVE half was ADMITTED (the defect reproduced) — the base run prints these as its negative control. */
const admitted: string[] = []
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
/** A NEGATIVE case: `refusedOk` must hold on this tree; when it does not, the case id is recorded as ADMITTED. */
function negative(caseId: string, name: string, refusedOk: boolean, detail?: unknown): void {
  if (!refusedOk) admitted.push(caseId)
  check(`${caseId} NEGATIVE: ${name}`, refusedOk, detail)
}
const section = (s: string): void => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** Stripped source (CLAUDE.md §2: a tombstone is not a call site) with string literals blanked. */
const code = (f: string): string => blankStrings(stripComments(raw(f)))
/** Stripped source with string literals KEPT — for checks that read a literal's presence. */
const codeKeepStrings = (f: string): string => stripComments(raw(f))

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
type Hit = { mod: string; fn: string; args: unknown[] }
const G = globalThis as any
G.__F5 = { mem: null as MemClient | null, as: null as string | null, hits: [] as Hit[], ret: {} as Record<string, unknown> }
G.__F5.db = (): MemClient => G.__F5.mem as MemClient
/** A counted call into a stubbed module; the return is G.__F5.ret["mod#fn"] (a function of the args) or undefined. */
G.__F5.hit = (mod: string, fn: string, args: unknown[]): unknown => {
  G.__F5.hits.push({ mod, fn, args })
  const r = G.__F5.ret[`${mod}#${fn}`] ?? G.__F5.ret[`*#${fn}`]
  return typeof r === "function" ? r(...args) : r
}
const hitList = (fn: string, mod?: string): Hit[] => (G.__F5.hits as Hit[]).filter((h) => h.fn === fn && (!mod || h.mod === mod))
const hits = (fn: string, mod?: string): number => hitList(fn, mod).length
const S = "globalThis.__F5"
const WITH_AUTH = `function withAuth(){ const db = ${S}.db(); return new Proxy(db, { get: (t, k) => k === "auth" ? { getUser: async () => ({ data: { user: ${S}.as ? { id: ${S}.as, email: null, user_metadata: {}, app_metadata: {} } : null }, error: null }), getSession: async () => ({ data: { session: null }, error: null }) } : t[k] }) }`
const realUrl = (rel: string): string => pathToFileURL(join(ROOT, rel)).href
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export const unstable_cache = (fn) => fn",
  "next/headers": "export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){}, delete(){}, toString(){ return '' } } } export async function headers(){ return new Map([['host','app.example.test'],['x-forwarded-proto','https']]) }",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db() }`,
  "@/lib/supabase/server": `${WITH_AUTH} export async function createClient(){ return withAuth() } export { createClient as createServerClient }`,
  "@supabase/supabase-js": `${WITH_AUTH} export function createClient(){ return withAuth() }`,
}
/**
 * The reviewer queue and the brief / post checks are counted; everything else in lib/video/script-compliance.ts (the pure
 * fair-housing finder among it) is the REAL module, re-exported.
 * @proofSeam the escalation writes a review row through its own client; the guard proves the CALL, not that row.
 */
function scriptComplianceStub(): string {
  const real = realUrl("lib/video/script-compliance.ts")
  return [
    `export * from ${JSON.stringify(real)}`,
    `export const escalateScriptToHumanReview = (...a) => ${S}.hit("@/lib/video/script-compliance", "escalateScriptToHumanReview", a)`,
    `export const precheckBriefForFairHousing = async (...a) => { ${S}.hit("@/lib/video/script-compliance", "precheckBriefForFairHousing", a); return { blocked: false } }`,
    `export const postcheckScript = async (...a) => { ${S}.hit("@/lib/video/script-compliance", "postcheckScript", a); return [] }`,
    `export const buildComplianceSystemBlocks = async () => []`,
  ].join("\n")
}
/** AUTO_STUBS — modules replaced by a COUNTING stand-in whose export list is read from the real file (so every importer links). */
const AUTO_STUBS: string[] = [
  "@/lib/providers/dispatch", "@/lib/kernel/action-ledger", "@/lib/billing/billing-access", "@/lib/external/apify-client",
  "@/lib/ai/generate", "@/lib/ai", "@/lib/ai/models", "@/lib/kernel/reputation", "@/lib/kernel/compliance/check-suppression",
  "@/lib/marketing/email-campaign-sender", "@/lib/kernel/lead-magnets", "@/lib/vendor-governance/budget-gate",
  "@/app/actions/ai-content-generation",
]
function exportNames(file: string): string[] {
  const src = stripComments(readFileSync(file, "utf8"))
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1])
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of m[1].split(",")) { const n = part.trim().split(/\s+as\s+/).pop()?.trim(); if (n && !/^type\s/.test(part.trim())) names.add(n) }
  return [...names]
}
const dataUrl = (c: string): string => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const autoCache: Record<string, string> = {}
function autoStub(spec: string): string | null {
  if (autoCache[spec]) return autoCache[spec]
  const real = aliasPath(spec.slice(2))
  if (!real) return null
  const lines = exportNames(real).map((n) => `export const ${n} = (...a) => ${S}.hit(${JSON.stringify(spec)}, ${JSON.stringify(n)}, a)`)
  autoCache[spec] = lines.join("\n") + "\nexport default {}"
  return autoCache[spec]
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    if (spec === "@/lib/video/script-compliance") return { url: dataUrl(scriptComplianceStub()), shortCircuit: true }
    if (AUTO_STUBS.includes(spec)) { const c = autoStub(spec); if (c !== null) return { url: dataUrl(c), shortCircuit: true } }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    if (a) return { url: pathToFileURL(a).href, shortCircuit: true }
    try { return next(spec, ctx) } catch (e) {
      // A pre-wave snapshot carries no node_modules: a bare package resolves from THIS tree's (same lockfile, never a product file).
      if (!AT_BASE || /^[./]|^node:|^data:|^file:/.test(spec)) throw e
      return next(spec, { ...ctx, parentURL: pathToFileURL(join(process.cwd(), "package.json")).href })
    }
  },
})
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.stack ?? e).slice(0, 900) } } }
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}

// ── the world: 2 tenants × 2 offices × 2 teams (fixed uuid-shaped ids) ───────────────────────────────────────────────────────
const id = (p: string, n: number): string => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3), LB2 = id("2", 4)
const TA1 = id("3", 1), TA2 = id("3", 2), TB1 = id("3", 3), TB2 = id("3", 4)
const U = {
  OWNA: id("a", 1), BRKA1: id("a", 3), BRKA2: id("a", 4), LEADA1: id("a", 5), LEADA2: id("a", 6),
  AGA1: id("a", 7), AGA2: id("a", 8), AGA3: id("a", 9), COA: id("a", 10),
  OWNB: id("b", 1), BRKB1: id("b", 2), LEADB1: id("b", 3), AGB1: id("b", 4),
}
const AG = { LA1: id("c", 1), LA2: id("c", 2), A1: id("c", 3), A2: id("c", 4), A3: id("c", 5), BRKA1: id("c", 6), B1: id("c", 7), LB1: id("c", 8) }
const C = { A1: id("e", 1), A2: id("e", 2), A3: id("e", 3), B1: id("e", 4) }
const EC = { A2: id("6", 1), A2_APPROVED: id("6", 2), A2_SENDING: id("6", 3) }
const VS = { BY_BRKA1_FOR_A1: id("7", 1), BY_A1: id("7", 2) }
const LM = { A1: id("8", 1), A2: id("8", 2) }
const CONV = { A1: id("9", 1) }
const STORAGE = "https://proj-fixture.supabase.co"
const APP = "https://app.example.test"
const FAIR_HOUSING_SPECIMEN = "This home is perfect for Christian families only. No children allowed — adults only, please."

function world(): MemClient {
  const usr = (uid: string, b: string, t: string, location_id: string | null = null, team_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id, first_name: t, last_name: "Seat", email: `${t}@example.test` })
  const ag = (aid: string, uid: string, b: string, team_id: string | null, location_id: string | null): Row => ({ id: aid, user_id: uid, brokerage_id: b, team_id, location_id, is_active: true })
  const contact = (cid: string, b: string, agent_id: string | null, last: string, team_id: string | null, location_id: string | null): Row =>
    ({ id: cid, contact_id: cid, brokerage_id: b, agent_id, team_id, location_id, first_name: "Pat", last_name: last, email: `${last.toLowerCase()}@example.test`, phone: null, contact_type: "buyer", status: "active", dnc_status: false, tcpa_consent: true, updated_at: "2026-12-01T00:00:00.000Z" })
  const campaign = (cid: string, status: string, approval_status: string): Row =>
    ({ id: cid, brokerage_id: BA, agent_id: AG.A2, created_by: U.AGA2, status, approval_status, campaign_name: "Team two", subject_line: "Hi", content: "<p>Hi</p>", updated_at: "2026-12-01T00:00:00.000Z" })
  return memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location", name: "Alpha Realty", website: null }, { id: BB, plan_tier: "multi_location", name: "Beta Homes", website: null }],
    locations: [
      { id: LA1, brokerage_id: BA, status: "active", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, status: "active", managing_broker_user_id: null },
      { id: LB1, brokerage_id: BB, status: "active", managing_broker_user_id: null }, { id: LB2, brokerage_id: BB, status: "active", managing_broker_user_id: null },
    ],
    teams: [
      { id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: U.LEADA1, deleted_at: null }, { id: TA2, brokerage_id: BA, location_id: LA2, team_lead_id: U.LEADA2, deleted_at: null },
      { id: TB1, brokerage_id: BB, location_id: LB1, team_lead_id: U.LEADB1, deleted_at: null }, { id: TB2, brokerage_id: BB, location_id: LB2, team_lead_id: null, deleted_at: null },
    ],
    users: [
      usr(U.OWNA, BA, "broker_owner"), usr(U.BRKA1, BA, "broker", LA1), usr(U.BRKA2, BA, "broker_admin", LA2),
      usr(U.LEADA1, BA, "team_lead"), usr(U.LEADA2, BA, "team_lead"), usr(U.AGA1, BA, "agent", LA1, TA1), usr(U.AGA2, BA, "agent", LA2, TA2),
      usr(U.AGA3, BA, "agent", LA1), usr(U.COA, BA, "compliance_officer"),
      usr(U.OWNB, BB, "broker_owner"), usr(U.BRKB1, BB, "broker", LB1), usr(U.LEADB1, BB, "team_lead"), usr(U.AGB1, BB, "agent", LB1, TB1),
    ],
    organization_members: [
      { id: id("d", 1), brokerage_id: BA, user_id: U.OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("d", 2), brokerage_id: BB, user_id: U.OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [
      ag(AG.LA1, U.LEADA1, BA, TA1, LA1), ag(AG.LA2, U.LEADA2, BA, TA2, LA2), ag(AG.A1, U.AGA1, BA, TA1, LA1), ag(AG.A2, U.AGA2, BA, TA2, LA2),
      ag(AG.A3, U.AGA3, BA, null, LA1), ag(AG.BRKA1, U.BRKA1, BA, null, LA1), ag(AG.B1, U.AGB1, BB, TB1, LB1), ag(AG.LB1, U.LEADB1, BB, TB1, LB1),
    ],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], agent_action_ledger: [],
    contacts: [
      contact(C.A1, BA, AG.A1, "Garcia", TA1, LA1), contact(C.A2, BA, AG.A2, "Nguyen", TA2, LA2),
      contact(C.A3, BA, AG.A3, "Okafor", null, LA1), contact(C.B1, BB, AG.B1, "Beta", TB1, LB1),
    ],
    thank_you_notes: [], thank_you_note_templates: [], email_queue: [], review_requests: [],
    email_campaigns: [campaign(EC.A2, "draft", "pending"), campaign(EC.A2_APPROVED, "draft", "approved"), campaign(EC.A2_SENDING, "sending", "approved")],
    video_scripts_library: [
      { id: VS.BY_BRKA1_FOR_A1, brokerage_id: BA, agent_id: AG.A1, created_by: U.BRKA1, approval_status: "pending_review", script_text: "Hello" },
      { id: VS.BY_A1, brokerage_id: BA, agent_id: AG.A1, created_by: U.AGA1, approval_status: "pending_review", script_text: "Hello" },
    ],
    lead_capture_forms: [
      { id: LM.A1, brokerage_id: BA, agent_id: AG.A1, name: "Team one guide", slug: "team-one-guide", redirect_url: null, settings: {}, is_active: false },
      { id: LM.A2, brokerage_id: BA, agent_id: AG.A2, name: "Team two guide", slug: "team-two-guide", redirect_url: null, settings: {}, is_active: false },
    ],
    tenant_custom_domains: [{ id: id("f", 1), brokerage_id: BA, domain: "alpha-realty.example", status: "active" }],
    brokerage_brand_settings: [],
    conversations: [{ id: CONV.A1, brokerage_id: BA, contact_id: C.A1, agent_id: AG.A1, message_count: 0 }],
    messages: [], message_provider_logs: [], content_topic_sources: [], video_assets: [],
  }, { uuidIds: true })
}
/** The counted seams' default answers: the ledger RUNS the step it wraps; billing admits; the mailer and the reviewer queue
 *  succeed; the scraper returns nothing — so a POSITIVE case shows the door reaching them and a NEGATIVE case shows it never did. */
const DEFAULT_RET: Record<string, unknown> = {
  "@/lib/kernel/action-ledger#withActionLedger": (_c: unknown, run: () => unknown) => run(),
  "@/lib/kernel/action-ledger#ledgerSessionAction": (_c: unknown, run: () => unknown) => run(),
  "@/lib/kernel/action-ledger#withSessionReceipt": (...a: unknown[]) => (a.find((x) => typeof x === "function") as () => unknown)(),
  "@/lib/billing/billing-access#mayUseFeature": async () => ({ allowed: true }),
  "@/lib/providers/dispatch#dispatchEmail": async () => ({ success: true, providerKey: "sendgrid", messageId: "m-fixture" }),
  "@/lib/providers/dispatch#dispatchSms": async () => ({ success: true, providerKey: "twilio", messageId: "s-fixture" }),
  "@/lib/kernel/compliance/check-suppression#checkSuppression": async () => ({ suppressed: false }),
  "@/lib/kernel/reputation#createReviewRequest": async () => ({ success: true, requestId: "rr-fixture" }),
  "@/lib/video/script-compliance#escalateScriptToHumanReview": async () => ({ ok: true, reviewId: "review-fixture" }),
  "@/lib/ai/models#generateAIResponse": async () => ({ text: FAIR_HOUSING_SPECIMEN }),
  "@/lib/ai/generate#bookedGenerateObject": () => async (...a: unknown[]) => G.__F5.hit("model", "generateObject", a) ?? { object: { segments: [] } },
  "@/lib/external/apify-client#scrapeRedditPosts": async () => ({ posts: [], cost: 0.5 }),
  "@/lib/vendor-governance/budget-gate#checkVendorBudget": async () => ({ allowed: true, degraded: false }),
  "@/lib/kernel/lead-magnets#generateQRCode": async () => ({ success: true, qrCodeId: "qr-fixture", slug: "qr1", targetUrl: "x", scanUrl: "y", qrImageUrl: "z" }),
}
const reset = (): void => { G.__F5.mem = world(); G.__F5.hits = []; G.__F5.ret = { ...DEFAULT_RET }; G.__F5.as = null }
const T = (t: string): Row[] => ((G.__F5.mem as MemClient).tables[t] ?? [])
const writes = (t: string, op?: string): number => (G.__F5.mem as MemClient).writes.filter((w) => w.table === t && (!op || w.op === op) && w.matched > 0).length
const allWrites = (): number => (G.__F5.mem as MemClient).writes.filter((w) => w.matched > 0).length
const as = (uid: string | null): void => { G.__F5.as = uid }
const errText = (r: any): string => String(r?.error ?? r?.__threw ?? "")
process.env.NEXT_PUBLIC_SUPABASE_URL = STORAGE
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-fixture"
process.env.NEXT_PUBLIC_APP_URL = APP

// ═══ §REP — R2D-04 / R2D-P2k: a note and a review request go only to a Contact in reach, at the address on its record ═══════
async function sectionReputation(): Promise<void> {
  section("§REP · app/actions/reputation-kernel.ts — notes and review requests (DRIVEN, SIMULATED)")
  const mod = await load("app/actions/reputation-kernel.ts")
  if (mod.__err) { check("REP-0 module loads", false, mod.__err); return }
  const note = (contactId: string, extra: Record<string, unknown> = {}) => quiet(() => mod.sendThankYouNoteAction({ contactId, contactName: "Pat", noteText: "Thank you <3", channel: "email", ...extra }))

  reset(); as(U.AGA1)
  let r: any = await note(C.A1, { contactEmail: "someone-else@attacker.test" })
  const mail = hitList("dispatchEmail")
  check("REP-1 POSITIVE: agent A1's note to their own client is dispatched once", r?.success === true && mail.length === 1, { r, mail: mail.length })
  negative("REP-1", "the caller-typed address is IGNORED — the mailer is handed the address ON the Contact's record, nothing is queued to the typed one",
    mail.length === 1 && (mail[0].args[0] as any)?.to === "garcia@example.test" && !T("email_queue").some((q) => JSON.stringify(q).includes("attacker.test")),
    { to: (mail[0]?.args[0] as any)?.to ?? null, queued: T("email_queue").length })

  reset(); as(U.AGA1)
  r = await note(C.A2, { contactEmail: "nguyen@example.test" })
  negative("REP-2", "agent A1 → agent A2's client (same tenant, another team) is refused: no note row, no mailer, no queue",
    r?.success !== true && writes("thank_you_notes") === 0 && hits("dispatchEmail") === 0 && T("email_queue").length === 0, { r, notes: writes("thank_you_notes"), mail: hits("dispatchEmail") })
  check("REP-2 refusal is in plain words", /Nothing was sent|could not be found/i.test(errText(r)), errText(r))

  reset(); as(U.AGB1)
  r = await note(C.A1, { contactEmail: "garcia@example.test" })
  negative("REP-3", "tenant B's agent → a tenant A client is refused: no note row, no mailer", r?.success !== true && writes("thank_you_notes") === 0 && hits("dispatchEmail") === 0, { r })

  reset(); as(U.LEADA1)
  r = await note(C.A1, { contactEmail: "garcia@example.test" })
  check("REP-4 POSITIVE: team lead A1 (has an agents row) sends to a client on the team they lead", r?.success === true && hits("dispatchEmail") === 1, r)
  reset(); as(U.LEADA1)
  r = await note(C.A2, { contactEmail: "nguyen@example.test" })
  negative("REP-4", "team lead A1 → a team A2 client is refused, mailer untouched", r?.success !== true && hits("dispatchEmail") === 0 && writes("thank_you_notes") === 0, r)

  reset(); as(U.AGA1)
  r = await quiet(() => mod.createReviewRequestAction({ contactId: C.A1, contactName: "Pat", channel: "email" }))
  check("REP-5 POSITIVE: agent A1 files a review request on their own client (the kernel is reached once)", hits("createReviewRequest") === 1, { r, n: hits("createReviewRequest") })
  reset(); as(U.AGA1)
  r = await quiet(() => mod.createReviewRequestAction({ contactId: C.A2, contactName: "Nguyen", channel: "email" }))
  negative("REP-5", "agent A1 → a review request on agent A2's client is refused before the kernel", r?.success === false && hits("createReviewRequest") === 0, { r, n: hits("createReviewRequest") })
}

// ═══ §CMP — R2D-02 / R2D-P2b: schedule, delete, approval reset, the recorded approver ═══════════════════════════════════════
async function sectionCampaigns(): Promise<void> {
  section("§CMP · app/actions/email-campaigns.ts + lib/marketing/email-campaign-sender.ts (DRIVEN, SIMULATED)")
  const mod = await load("app/actions/email-campaigns.ts")
  if (mod.__err) { check("CMP-0 module loads", false, mod.__err); return }
  const camp = (cid: string): Row | undefined => T("email_campaigns").find((c) => c.id === cid)

  reset(); as(U.AGA2)
  let r: any = await quiet(() => mod.deleteEmailCampaign(EC.A2))
  check("CMP-1 POSITIVE: agent A2 deletes their own draft (exactly one row)", r?.success === true && !camp(EC.A2), r)
  reset(); as(U.AGA1)
  r = await quiet(() => mod.deleteEmailCampaign(EC.A2))
  negative("CMP-1", "agent A1 deleting agent A2's campaign is refused and the row stays", r?.success !== true && !!camp(EC.A2) && writes("email_campaigns", "delete") === 0, r)
  reset(); as(U.COA)
  r = await quiet(() => mod.deleteEmailCampaign(EC.A2))
  negative("CMP-1c", "the compliance officer deleting a campaign is refused and the row stays", r?.success !== true && !!camp(EC.A2), r)
  reset(); as(U.AGA2)
  r = await quiet(() => mod.deleteEmailCampaign(EC.A2_SENDING))
  negative("CMP-1s", "a campaign that is SENDING cannot be deleted under the sender", r?.success !== true && !!camp(EC.A2_SENDING), r)

  const when = "2999-01-01T09:00:00.000Z"
  reset(); as(U.AGA2)
  r = await quiet(() => mod.scheduleEmailCampaign(EC.A2, undefined, when))
  check("CMP-2 POSITIVE: agent A2 schedules their own campaign", r?.success === true && camp(EC.A2)?.status === "scheduled", { r, status: camp(EC.A2)?.status })
  reset(); as(U.AGA1)
  r = await quiet(() => mod.scheduleEmailCampaign(EC.A2, undefined, when))
  negative("CMP-2", "agent A1 scheduling agent A2's campaign is refused, nothing updated", r?.success !== true && camp(EC.A2)?.status === "draft" && writes("email_campaigns", "update") === 0, r)
  reset(); as(U.COA)
  r = await quiet(() => mod.scheduleEmailCampaign(EC.A2, undefined, when))
  negative("CMP-2c", "the compliance officer scheduling a campaign is refused in words, nothing updated", r?.success !== true && camp(EC.A2)?.status === "draft" && /compliance officer/i.test(errText(r)), r)
  reset(); as(U.LEADA1)
  r = await quiet(() => mod.scheduleEmailCampaign(EC.A2, undefined, when))
  negative("CMP-2t", "team lead A1 scheduling a team A2 campaign is refused", r?.success !== true && camp(EC.A2)?.status === "draft", r)

  reset(); as(U.AGA2)
  r = await quiet(() => mod.updateEmailCampaign(EC.A2_APPROVED, "", { subjectLine: "Changed after approval" }))
  check("CMP-3 POSITIVE: agent A2 edits the copy of their approved campaign (the edit is saved)", r?.success === true && camp(EC.A2_APPROVED)?.subject_line === "Changed after approval", r)
  negative("CMP-3", "an edit AFTER approval resets approval to pending — changed words are not approved words", camp(EC.A2_APPROVED)?.approval_status === "pending", { approval: camp(EC.A2_APPROVED)?.approval_status })
  reset(); as(U.AGA2)
  r = await quiet(() => mod.updateEmailCampaign(EC.A2, "", { campaignName: "Renamed" }))
  check("CMP-3 POSITIVE CONTROL: an edit of a campaign that was NOT approved leaves its status alone", camp(EC.A2)?.approval_status === "pending" && r?.approvalReset !== true, r)

  // The recorded approver — never created_by.
  const sender = await load("lib/marketing/email-campaign-sender.ts")
  const resolve = sender.__err ? null : sender.resolveCampaignApprover
  reset()
  T("agent_action_ledger").push(
    { id: id("f", 10), brokerage_id: BA, subject_id: EC.A2_APPROVED, action: "email.campaign.update", status: "executed", actor_user_id: U.BRKA2, detail: { approval_decision: "approved" }, created_at: "2026-12-02T10:00:00.000Z" },
    { id: id("f", 11), brokerage_id: BA, subject_id: EC.A2_APPROVED, action: "email.campaign.schedule", status: "executed", actor_user_id: U.AGA2, detail: {}, created_at: "2026-12-03T10:00:00.000Z" },
  )
  const approver = typeof resolve === "function" ? await quiet(() => resolve(G.__F5.db(), { id: EC.A2_APPROVED, brokerage_id: BA, approval_status: "approved" }, U.COA)) : null
  negative("CMP-4", "the sender records WHO APPROVED (the ledger's approval decision — broker admin A2), never the campaign's author", approver === U.BRKA2 && approver !== U.AGA2, { approver, loaded: typeof resolve })
  const fallback = typeof resolve === "function" ? await quiet(() => resolve(G.__F5.db(), { id: EC.A2, brokerage_id: BA, approval_status: "pending" }, U.COA)) : null
  check("CMP-4 POSITIVE CONTROL: with no recorded approval the person who SENT it is recorded", fallback === U.COA, fallback)
}

// ═══ §VID — R2D-05 / R2D-P2g: the hard fair-housing flag reaches a human; author ≠ approver ═════════════════════════════════
async function sectionVideo(): Promise<void> {
  section("§VID · app/actions/video-generation.ts (DRIVEN, SIMULATED — model and reviewer queue counted)")
  const sc = await load("lib/video/script-compliance.ts")
  const flags: string[] = typeof sc.detectFairHousingRedFlags === "function" ? sc.detectFairHousingRedFlags(FAIR_HOUSING_SPECIMEN, "buyer") : []
  check("VID-0 POSITIVE CONTROL: the specimen script IS a hard fair-housing flag to the one finder", flags.length > 0, flags)
  const mod = await load("app/actions/video-generation.ts")
  if (mod.__err) { check("VID-0 module loads", false, mod.__err); return }

  reset(); as(U.AGA1)
  let r: any = await quiet(() => mod.generateVideoScript({ purpose: "just_listed", persona: "first_time_buyer", tone: "warm", length: "30s" }))
  check("VID-1 POSITIVE: the model was reached once for the script", hits("generateAIResponse") === 1, { r, model: hits("generateAIResponse") })
  negative("VID-1", "a HARD fair-housing flag is escalated to a human reviewer and the script comes back HELD, the hold first on screen",
    hits("escalateScriptToHumanReview") === 1 && r?.complianceHold === true && /Compliance HOLD/.test(String(r?.complianceWarnings?.[0] ?? "")),
    { escalated: hits("escalateScriptToHumanReview"), hold: r?.complianceHold, first: r?.complianceWarnings?.[0] })
  reset(); as(U.AGA1)
  G.__F5.ret["@/lib/ai/models#generateAIResponse"] = async () => ({ text: "Welcome to this bright three-bedroom home with a renovated kitchen and a large yard." })
  r = await quiet(() => mod.generateVideoScript({ purpose: "just_listed", persona: "first_time_buyer", tone: "warm", length: "30s" }))
  check("VID-1 POSITIVE CONTROL: a clean script is NOT escalated and not held", hits("escalateScriptToHumanReview") === 0 && r?.success === true && r?.complianceHold !== true, r)

  const approve = (scriptId: string) => quiet(() => mod.updateScriptApprovalStatus(scriptId, "", "approved"))
  reset(); as(U.OWNA)
  r = await approve(VS.BY_BRKA1_FOR_A1)
  check("VID-2 POSITIVE: the owner approves a script the office-1 broker wrote", !r?.__threw && T("video_scripts_library").find((s) => s.id === VS.BY_BRKA1_FOR_A1)?.approval_status === "approved", r)
  reset(); as(U.BRKA1)
  r = await approve(VS.BY_BRKA1_FOR_A1)
  negative("VID-2", "the office-1 broker approving the script THEY wrote is refused — the author is never the approver", !!r?.__threw && T("video_scripts_library").find((s) => s.id === VS.BY_BRKA1_FOR_A1)?.approval_status === "pending_review", r)
  reset(); as(U.BRKA1)
  r = await approve(VS.BY_A1)
  check("VID-2 POSITIVE CONTROL: the office-1 broker approves a script agent A1 wrote (an office-1 agent)", !r?.__threw && T("video_scripts_library").find((s) => s.id === VS.BY_A1)?.approval_status === "approved", r)
}

// ═══ §RED — R2D-03: Reddit through the one source-rights gate, minors dropped, a spend ceiling, the text fenced ═══════════════
async function sectionReddit(): Promise<void> {
  section("§RED · lib/lead-pipeline/social-sourcer.ts + app/actions/scrape-social-media.ts + the cron (DRIVEN + stripped text)")
  const mod = await load("lib/lead-pipeline/social-sourcer.ts")
  if (mod.__err) { check("RED-0 module loads", false, mod.__err); return }
  const market = { city: "Pensacola", state: "FL" }
  const auth = {
    id: "auth-reddit-1", sourceKey: "reddit_intent", scope: "https://www.reddit.com/r/pensacola", basis: "platform_terms", reference: "fixture terms review",
    visibility: "public_logged_out", visibilityCheckedAt: "2026-12-01T00:00:00.000Z", audienceLabel: "Pensacola", recordedBy: { userId: U.OWNA, seat: "broker_owner", via: "session" },
    recordedAt: "2026-12-01T00:00:00.000Z", revokedAt: null,
  }
  reset()
  let r: any = await quiet(() => mod.sourceReddit(["pensacola"], ["buy"], market))
  negative("RED-1", "no recorded authorization → the scraper is NEVER called and the refusal is named", hits("scrapeRedditPosts") === 0 && r?.called === false && (r?.refused ?? []).length === 1, { called: hits("scrapeRedditPosts"), r })

  reset()
  G.__F5.ret["@/lib/external/apify-client#scrapeRedditPosts"] = async () => ({ cost: 0.5, posts: [
    { id: "p1", subreddit: "pensacola", author: "adult_mover", url: "https://www.reddit.com/r/pensacola/p1", title: "Looking to buy a house", selftext: "We are moving to Pensacola next spring and I'm looking to buy a 3 bedroom house. Any agent recommendations?" },
    { id: "p2", subreddit: "pensacola", author: "teen_poster", url: "https://www.reddit.com/r/pensacola/p2", title: "My parents want to buy", selftext: "I'm 15 and we are looking to buy a house in Pensacola, I need my own room." },
    { id: "p3", subreddit: "pensacola", author: "market_watcher", url: "https://www.reddit.com/r/pensacola/p3", title: "Prices", selftext: "Home prices in Pensacola keep rising this year." },
  ] })
  // RE-POINTED (wave 159 round Y, lane Y10 — owner ruling DG-06, which SUPERSEDES the "keep Reddit for … users" ruling this section
  // was written under): (1) a tenant's authorization is reached only INSIDE the platform's co-signed Reddit agreement, so the
  // positive now carries one (lib/content-intel/reddit-scraper.ts RedditPlatformLicense, handed in pre-read as `redditPlatform`);
  // (2) no Reddit handle is kept at all, so a kept or dropped post is identified by its post id (sourceRecordId), and the check
  // that the minor is "named nowhere" is now that NO record carries ANY author. Nothing is weaker: each claim is the same or stricter.
  const platformLicense = {
    licenseId: "lic-reddit-f5", agreement: { kind: "commercial_data_agreement", reference: "F5-FIXTURE-0001", counterparty: "Fixture counterparty", signedOn: "2026-11-01T00:00:00.000Z" },
    endpoints: ["subreddit_post_search"], purposes: ["lead_signal"], subreddits: ["pensacola"], rateLimitPerMinute: 10, retentionDays: 30, deletionPropagationHours: 24,
    aiUse: "model_input", effectiveAt: "2026-11-01T00:00:00.000Z", expiresAt: null,
    recordedBy: { userId: "staff-licensing", email: null, role: "providers" }, recordedAt: "2026-11-01T00:00:00.000Z",
    cosignedBy: { userId: "staff-oversight", email: null, role: "sentinel" }, cosignedAt: "2026-11-02T00:00:00.000Z", revokedAt: null, revokedBy: null, revokeReason: null,
  }
  r = await quiet(() => mod.sourceReddit(["pensacola", "tampa"], ["buy"], market, { authorizations: [auth], now: new Date("2026-12-02T00:00:00.000Z"), redditPlatform: { licenses: [platformLicense], readError: null } }))
  const call = hitList("scrapeRedditPosts")[0]?.args[0] as any
  check("RED-2 POSITIVE: an authorized subreddit reaches the scraper once — ONLY the authorized one", hits("scrapeRedditPosts") === 1 && JSON.stringify(call?.subreddits) === JSON.stringify(["pensacola"]), call)
  const postIds = (r?.records ?? []).map((x: any) => x.sourceRecordId)
  const anyAuthor = (r?.records ?? []).some((x: any) => x.username != null || /teen_poster|adult_mover|market_watcher/.test(JSON.stringify(x)))
  negative("RED-2", "an author who says they are under 18 is DROPPED and named nowhere (no record carries any author at all)", !postIds.includes("reddit-p2") && !anyAuthor && (r?.minorsDropped ?? 0) >= 1, { postIds, anyAuthor, minors: r?.minorsDropped })
  check("RED-2 POSITIVE CONTROL: the adult first-person housing need is kept, stamped with its authorization", postIds.includes("reddit-p1") && (r?.records ?? []).every((x: any) => x.rawPayload?.source_authorization_id === "auth-reddit-1"), { postIds })
  check("RED-2 the unauthorized subreddit is refused by name", (r?.refused ?? []).some((x: any) => /tampa/i.test(String(x.subreddit))), r?.refused)

  // The manual door's spend ceiling and fence, read from STRIPPED source (a tombstone is not a call site).
  const door = code("app/actions/scrape-social-media.ts")
  const redditBlock = (src: string): string => { const i = src.search(/gateSubreddits\s*\(/); return i < 0 ? "" : src.slice(i, i + 4000) }
  const budgetBeforeScrape = (blk: string): boolean => { const b = blk.search(/checkVendorBudget\s*\(/), s = blk.search(/sourceReddit\s*\(/); return b >= 0 && s > b }
  check("RED-3 POSITIVE CONTROL: the ordering finder recognises a budget check before the scrape, and rejects the reverse", budgetBeforeScrape("gateSubreddits( checkVendorBudget( x ) sourceReddit( y )") && !budgetBeforeScrape("gateSubreddits( sourceReddit( y ) checkVendorBudget( x )"))
  negative("RED-3", "the manual Reddit door gates the subreddits, then checks the spend ceiling, THEN scrapes", budgetBeforeScrape(redditBlock(door)), redditBlock(door).slice(0, 200))
  const fenced = (src: string): boolean => /fenceUntrustedSource\s*\(/.test(src) && /analyzeLead\s*\(/.test(src)
  check("RED-4 POSITIVE CONTROL: the fence finder sees a fence call in a specimen and not in a bare one", fenced("fenceUntrustedSource(t, 4000); analyzeLead(x)") && !fenced("analyzeLead(x)"))
  negative("RED-4", "a Reddit post's own words reach the model only inside the untrusted-source fence", fenced(redditBlock(door)))
  const cron = code("app/api/cron/lead-scraping/route.ts")
  negative("RED-5", "the cron's Reddit legs carry the recorded authorizations and the run estimate against the territory budget",
    /REDDIT_RUN_ESTIMATE_USD/.test(cron) && /sourceReddit\s*\([^)]*authorizations/.test(cron.replace(/\s+/g, " ")), null)
}

// ═══ §ADS — R2D-06: housing ads take no ZIP, age or gender — one rule, three callers ═════════════════════════════════════════
async function sectionHousingAds(): Promise<void> {
  section("§ADS · lib/ads/connectors/ad-payload.ts + lib/ads/ctv-campaign.ts (DRIVEN)")
  const payload = await load("lib/ads/connectors/ad-payload.ts")
  if (payload.__err) { check("ADS-0 module loads", false, payload.__err); return }
  const rule = payload.housingTargetingViolations
  negative("ADS-1", "ONE housing rule exists and refuses a ZIP on connected TV", typeof rule === "function" && rule("ctv", { zips: ["32501"] }).length > 0, typeof rule)
  check("ADS-1 POSITIVE CONTROL: a city-only CTV target passes the rule", typeof rule === "function" && rule("ctv", { zips: [] }).length === 0)
  const ad = (platform: string, targeting: Record<string, unknown>) => payload.validateAdReadiness({
    platform, objective: "traffic", campaignName: "Open house", dailyBudgetUsd: 20, pageId: "p", leadFormId: null,
    creative: { headline: "Open house Sunday", primaryText: "Tour this home", description: "Tour", linkUrl: "https://alpha-realty.example/oh", callToAction: "LEARN_MORE", imageUrl: "https://alpha-realty.example/i.jpg" },
    targeting: { locations: [{ city: "Pensacola", radiusMiles: 15 }], ...targeting }, specialAdCategory: "HOUSING",
  })
  const google = ad("google", { ageMin: 25, ageMax: 40 })
  negative("ADS-2", "a Google housing ad narrowed by AGE is a violation", (google?.violations ?? []).length > 0, google)
  const googleZip = ad("google", { locations: [{ zip: "32501" }] })
  negative("ADS-3", "a Google housing ad targeted by ZIP is a violation", (googleZip?.violations ?? []).length > 0, googleZip)
  const meta = ad("facebook", { genders: ["female"] })
  check("ADS-4 (Meta, already enforced): a gender-narrowed Meta housing ad is a violation", (meta?.violations ?? []).length > 0, meta)
  const clean = ad("google", {})
  check("ADS-4 POSITIVE CONTROL: an untargeted-by-class Google housing ad carries no housing violation", !(clean?.violations ?? []).some((v: string) => /housing/i.test(v)), clean)

  const ctv = await load("lib/ads/ctv-campaign.ts")
  if (ctv.__err) { check("ADS-5 module loads", false, ctv.__err); return }
  reset()
  const r: any = await quiet(() => ctv.stageCtvCampaign({ brokerageId: BA, agentUserId: U.AGA1, listingId: null, videoProjectId: id("f", 20), dailyBudgetCents: 2000, targeting: { zips: ["32501", "32502"] }, client: G.__F5.db() }))
  negative("ADS-5", "staging a CTV spot targeted by ZIP is refused in words before ANY read or write", r?.success === false && /zip/i.test(errText(r)) && allWrites() === 0, { r, writes: allWrites() })

  // ADS-6 — the R2D-06 RESIDUAL (wave 159 integrator): a spot staged BEFORE 159F5 kept its `zips`, and lib/providers/vibe.ts sends
  // them as zip_codes. ensureCtvBroadcastReady — the gate every TV launch door runs before any provider is asked — now refuses it.
  reset()
  const LEG = id("f", 21), LEG_CITY = id("f", 22)
  const tbl = (G.__F5.mem as MemClient).tables
  tbl.ad_campaigns = tbl.ad_campaigns ?? []
  T("ad_campaigns").push({ id: LEG, brokerage_id: BA, platform: "vibe_ctv", status: "draft", targeting_config: { zips: ["32501"], dmas: [], cities: [], video_project_id: id("f", 20) } })
  T("ad_campaigns").push({ id: LEG_CITY, brokerage_id: BA, platform: "vibe_ctv", status: "draft", targeting_config: { zips: [], dmas: [], cities: ["Pensacola"], video_project_id: id("f", 20) } })
  const legacy: any = await quiet(() => ctv.ensureCtvBroadcastReady({ campaignId: LEG, brokerageId: BA, client: G.__F5.db() }))
  negative("ADS-6", "a LEGACY CTV draft still carrying ZIPs is refused at the broadcast gate every TV launch door runs — before its video is read or any provider is asked, 0 writes",
    legacy?.ok === false && /zip/i.test(String(legacy?.reason ?? "")) && allWrites() === 0, { legacy, writes: allWrites() })
  const cityOnly: any = await quiet(() => ctv.ensureCtvBroadcastReady({ campaignId: LEG_CITY, brokerageId: BA, client: G.__F5.db() }))
  check("ADS-6 POSITIVE CONTROL: the same draft targeted by CITY passes the housing rule and reaches the next gate (its video) — so only the ZIP refused the legacy row",
    cityOnly?.ok === false && /video/i.test(String(cityOnly?.reason ?? "")) && !/zip/i.test(String(cityOnly?.reason ?? "")), cityOnly)
}

// ═══ §LM — R2D-07: lead magnets — work reach, and redirect / QR targets on this site or the tenant's verified domain ══════════
async function sectionMagnets(): Promise<void> {
  section("§LM · app/actions/lead-magnets-actions.ts (DRIVEN, SIMULATED)")
  const mod = await load("app/actions/lead-magnets-actions.ts")
  if (mod.__err) { check("LM-0 module loads", false, mod.__err); return }
  const form = (fid: string): Row | undefined => T("lead_capture_forms").find((f) => f.id === fid)

  reset(); as(U.AGA1)
  let r: any = await quiet(() => mod.updateMagnetSettingsAction(LM.A1, { name: "Renamed guide" }))
  check("LM-1 POSITIVE: agent A1 renames their own magnet", r?.success === true && form(LM.A1)?.name === "Renamed guide", r)
  reset(); as(U.AGA1)
  r = await quiet(() => mod.updateMagnetSettingsAction(LM.A2, { name: "Hijacked" }))
  negative("LM-1", "agent A1 changing agent A2's magnet is refused, the row untouched", r?.success !== true && form(LM.A2)?.name === "Team two guide", r)
  reset(); as(U.COA)
  r = await quiet(() => mod.updateMagnetSettingsAction(LM.A1, { name: "By compliance" }))
  negative("LM-1c", "the compliance officer changing a magnet is refused (review is read-only)", r?.success !== true && form(LM.A1)?.name === "Team one guide", r)

  reset(); as(U.AGA1)
  r = await quiet(() => mod.updateMagnetSettingsAction(LM.A1, { redirectUrl: "https://phish.example/login" }))
  negative("LM-2", "a redirect to an outside site is refused in words, nothing saved", r?.success !== true && form(LM.A1)?.redirect_url == null && writes("lead_capture_forms", "update") === 0, { r, redirect: form(LM.A1)?.redirect_url })
  reset(); as(U.AGA1)
  r = await quiet(() => mod.updateMagnetSettingsAction(LM.A1, { redirectUrl: "https://alpha-realty.example/thanks" }))
  check("LM-2 POSITIVE: a redirect to the tenant's verified domain is saved", r?.success === true && String(form(LM.A1)?.redirect_url ?? "").startsWith("https://alpha-realty.example/"), { r, redirect: form(LM.A1)?.redirect_url })

  reset(); as(U.AGA1)
  r = await quiet(() => mod.generateQRCodeAction({ magnetId: LM.A1, url: "https://phish.example/" }))
  negative("LM-3", "a QR code pointing at an outside site is refused before the minter", r?.success !== true && hits("generateQRCode") === 0, { r, minted: hits("generateQRCode") })
  reset(); as(U.AGA1)
  r = await quiet(() => mod.generateQRCodeAction({ magnetId: LM.A2, url: `${APP}/lm/team-two-guide` }))
  negative("LM-4", "agent A1 minting a QR code on agent A2's magnet is refused before the minter", r?.success !== true && hits("generateQRCode") === 0, { r, minted: hits("generateQRCode") })
  reset(); as(U.AGA1)
  r = await quiet(() => mod.generateQRCodeAction({ magnetId: LM.A1, url: `${APP}/lm/team-one-guide` }))
  check("LM-4 POSITIVE: agent A1 mints a QR code on their own magnet to its own page", r?.success === true && hits("generateQRCode") === 1, { r, minted: hits("generateQRCode") })
}

// ═══ §P2 — the P2s fixed in this lane ═══════════════════════════════════════════════════════════════════════════════════════
async function sectionP2(): Promise<void> {
  section("§P2 · communications From, inbox status, sphere spend, feed SSRF, stock-clip URL (DRIVEN, SIMULATED)")
  // P2a — the caller's From never reaches the mailer.
  const comms = await load("app/actions/communications.ts")
  if (comms.__err) check("P2A-0 module loads", false, comms.__err)
  else {
    reset(); as(U.AGA1)
    const r: any = await quiet(() => comms.sendEmail({ contactId: C.A1, subject: "Hi", html: "<p>Hi</p>", from: "ceo@bank.example" }))
    const m = hitList("dispatchEmail")[0]?.args[0] as any
    check("P2A POSITIVE: the email is dispatched once", hits("dispatchEmail") === 1, r)
    negative("P2A", "the caller-supplied From is ignored — the dispatcher resolves the tenant's verified sender", !!m && !m.from, { from: m?.from })
  }

  // P2d — a messages row says 'sent' only once the provider said so.
  const hub = await load("app/actions/ai-communication-hub.ts")
  if (hub.__err) check("P2D-0 module loads", false, hub.__err)
  else {
    reset(); as(U.AGA1)
    G.__F5.ret["@/lib/providers/dispatch#dispatchEmail"] = async () => ({ success: false, providerKey: "sendgrid", error: "provider refused (fixture)" })
    let r: any = await quiet(() => hub.sendMessage({ conversationId: CONV.A1, contactId: C.A1, channel: "email", body: "Hello", subject: "Hi" }))
    const row = T("messages")[0]
    negative("P2D", "a dispatch the provider REFUSED leaves the row 'failed' and the caller is told — never 'sent'", row?.status === "failed" && r?.success === false, { status: row?.status, r })
    reset(); as(U.AGA1)
    r = await quiet(() => hub.sendMessage({ conversationId: CONV.A1, contactId: C.A1, channel: "email", body: "Hello", subject: "Hi" }))
    check("P2D POSITIVE: a dispatch the provider accepted settles the row 'sent'", T("messages")[0]?.status === "sent" && r?.success === true && hits("dispatchEmail") === 1, { status: T("messages")[0]?.status, r })
  }

  // P2c — the sphere's model spend is gated on the session's reach over the agent.
  const sphere = await load("app/actions/ai-sphere-management.ts")
  if (sphere.__err) check("P2C-0 module loads", false, sphere.__err)
  else {
    reset(); as(U.AGA1)
    // m1361 (wave 159, lane CT): a sphere contact is stored as the live CHECK now allows — type NULL plus the 'sphere' TAG.
    T("contacts").push({ id: id("e", 9), contact_id: id("e", 9), brokerage_id: BA, agent_id: AG.A2, contact_type: null, tags: ["sphere"], first_name: "Sam", last_name: "Sphere", updated_at: "2026-12-01T00:00:00.000Z" })
    let r: any = await quiet(() => sphere.aiSegmentSphere({ agentId: AG.A2 }))
    negative("P2C", "agent A1 spending model calls on agent A2's sphere is refused before the model", r?.success === false && hits("generateObject", "model") === 0, { r, model: hits("generateObject", "model") })
    reset(); as(U.AGA1)
    T("contacts").push({ id: id("e", 9), contact_id: id("e", 9), brokerage_id: BA, agent_id: AG.A1, contact_type: null, tags: ["sphere"], first_name: "Sam", last_name: "Sphere", updated_at: "2026-12-01T00:00:00.000Z" })
    r = await quiet(() => sphere.aiSegmentSphere({ agentId: AG.A1 }))
    check("P2C POSITIVE: agent A1 segments their own sphere (the model is reached once)", hits("generateObject", "model") === 1, { r, model: hits("generateObject", "model") })
  }

  // P2e — a feed URL naming an internal address is refused at the door.
  const src = await load("app/actions/content-intel/sources.ts")
  if (src.__err) check("P2E-0 module loads", false, src.__err)
  else {
    reset(); as(U.OWNA)
    let r: any = await quiet(() => src.createContentSource({ type: "rss", label: "Metadata", config: { feed_url: "http://169.254.169.254/latest/meta-data/" } }))
    negative("P2E", "an RSS feed at the cloud metadata address is refused in words, nothing stored", r?.ok === false && writes("content_topic_sources", "insert") === 0, { r })
    reset(); as(U.OWNA)
    r = await quiet(() => src.createContentSource({ type: "rss", label: "Loopback", config: { feed_url: "http://localhost:5432/feed" } }))
    negative("P2E-l", "an RSS feed on this machine (localhost) is refused, nothing stored", r?.ok === false && writes("content_topic_sources", "insert") === 0, { r })
    reset(); as(U.OWNA)
    r = await quiet(() => src.createContentSource({ type: "rss", label: "Local news", config: { feed_url: "https://news.example.com/feed.xml" } }))
    check("P2E POSITIVE: a public feed is stored", r?.ok === true && writes("content_topic_sources", "insert") === 1, r)
  }

  // P2f — a stock clip must be one the picker uploaded to this project's storage.
  const clip = await load("app/actions/stock-video-upload.ts")
  if (clip.__err) check("P2F-0 module loads", false, clip.__err)
  else {
    reset(); as(U.AGA1)
    let r: any = await quiet(() => clip.uploadStockClip({ fileUrl: "https://tracker.example/pixel.mp4", title: "B-roll", category: "b_roll", scope: "agent" }))
    negative("P2F", "a clip at an outside address is refused, nothing stored", r?.success === false && writes("video_assets", "insert") === 0, r)
    reset(); as(U.AGA1)
    r = await quiet(() => clip.uploadStockClip({ fileUrl: `${STORAGE}/storage/v1/object/public/listing-media/stock-clips/agent/1-broll.mp4`, title: "B-roll", category: "b_roll", scope: "agent" }))
    check("P2F POSITIVE: a clip the picker uploaded to this project's storage is stored", r?.success === true && writes("video_assets", "insert") === 1, r)
  }
}

async function main(): Promise<void> {
  console.log(`wave159-f5 guard — ROOT=${ROOT}${AT_BASE ? " (BASE RUN)" : ""}`)
  await sectionReputation()
  await sectionCampaigns()
  await sectionVideo()
  await sectionReddit()
  await sectionHousingAds()
  await sectionMagnets()
  await sectionP2()

  console.log("\n" + "─".repeat(78))
  if (AT_BASE) console.log(`NEGATIVE CONTROL (base): ${admitted.length} negative case(s) ADMITTED at base — ${admitted.join(", ") || "none"}`)
  else console.log(`negative cases admitted on this tree: ${admitted.length ? admitted.join(", ") : "none"}`)
  if (fails.length) { console.log("FAILURES:"); for (const f of fails) console.log(`  - ${f}`) }
  console.log("BLIND SPOTS:")
  for (const b of BLIND_SPOTS) console.log(`  · ${b}`)
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_F5_PASS" : "WAVE159_F5_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
const BLIND_SPOTS: string[] = [
  "SIMULATED: the in-memory database has no row security, CHECK, FK or trigger; product modules ran against it through the client seams.",
  "Counted seams, not exercised: the model, the mailer/SMS dispatcher, the scraper, the budget gate, the ledger (it RUNS the step), the reviewer queue (escalateScriptToHumanReview's own review-row write is not driven), the QR minter and the review-request kernel.",
  "Text-checked, not driven: the manual Reddit door's spend ceiling and fence, and the cron's Reddit legs (both read stripped source, each with a positive control).",
  "Not driven: generateVideoFromScript's hold passthrough, the CTV-for-video city-only staging, the SMS / card note branches, the other lead-magnet doors sharing magnetWriteReach (publish, book advance/revise, KDP build/approve).",
  "Not fixed here (see the ledger): document-access-audit's cross-tenant unresolved count (CROSS-LANE 159A2 — no tenant column on document_audit_trail), audience-sync's legacy tcpa_consent basis (CROSS-LANE 159E1), the email_campaigns RLS half (OWNER-HELD, 159B2).",
]
main()
