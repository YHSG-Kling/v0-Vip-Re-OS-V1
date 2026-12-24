#!/usr/bin/env tsx
/**
 * scripts/wave158-l-guard.ts — wave 158, lane 158L. ONE MANAGER PER ACTION, LOOP DISCIPLINE THROUGH THE EXISTING ARBITER,
 * EVIDENCE-BACKED GAMIFICATION, AND THE ADVERSARIAL DOORS.
 *
 *   §T52  every Wave 158 action resolves to exactly ONE registered manager (lib/kernel/manager-registry.ts MAINTENANCE_DOMAINS),
 *         its code literal stands in comment-stripped source, a code-stamped owner agrees with the registry, and
 *         `recruiting_manager` and `sphere_of_influence` are both present and distinct. Positive controls: a planted unowned
 *         action, a planted second manager, a planted non-registry key and a comment-only literal are each CAUGHT.
 *   §T53  gamification: an award needs evidence in THIS tenant (a showing row the acting agent owns), is paid once, a non-won
 *         referral earns nothing, every write lands on a recruiting_manager table (or shared infrastructure), and every point
 *         reason has a census row — a reason with no path carries an owner decision or says it is retired.
 *   §T54  loop discipline through the EXISTING arbiter (lib/kernel/action-ledger.ts + lib/kernel/os-health.ts):
 *           - the same key failing unchanged stops at the cap and the row says `loop_stopped`; a changed input runs;
 *           - the OS health supervisor (cron_manager) hands a stopped loop to a person ONCE and does not re-fire;
 *           - budget exhausted: runPaidEgress refuses before the provider is reached;
 *           - stale evidence: an expired / superseded carried decision never executes;
 *           - recipient opt-out: writeOptOut ends the active enrollment (the loop) and leaves the agent a notice;
 *           - a true no-action terminal decision is recorded as such, once.
 *   §ADV  concurrent twins act once; crash mid-send is `unknown` and never re-sent; cross-tenant reads / writes / decisions
 *         are refused; an unapproved expenditure never reaches the provider; zero network egress.
 *
 * Every rule DRIVES the real product module from ROOT on the in-memory client (scripts/in-memory-supabase.ts). No live
 * database, no provider, no network (globalThis.fetch is a counted refusal). Nothing is written inside the repo tree.
 *
 * RED AT BASE: W158L_ROOT=<base tree>. The ledger had no loop cap and os-health had no `ledger_loop_stops` detector there.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"
import { readdirSync } from "node:fs"

const ROOT = process.env.W158L_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 300)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string): string => stripComments(raw(f))

// ── seams (installed BEFORE any product module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__C = { mem: null as MemClient | null, fetches: 0 }
G.fetch = async () => { G.__C.fetches++; throw new Error("network is a counted refusal in this proof") }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__C.mem }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__C.mem }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return {}; return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async <T>(fn: () => Promise<T>): Promise<T> => {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
async function drive<T>(fn: () => Promise<T> | T): Promise<{ r: T | undefined; threw: string | null }> {
  try { return { r: await quiet(async () => fn()), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}

// ── fixture world (deterministic ids; dates derived from one fixed instant, never the wall clock) ────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000158`
const B1 = u("b", 1), B2 = u("b", 2)
const C1 = u("c", 1), C2 = u("c", 2)
const A1 = u("a", 1), A2 = u("a", 2)
const S1 = u("d", 1), S2 = u("d", 2)
const R1 = u("e", 1)
const NOW = new Date(Date.UTC(2026, 11, 3, 15, 0, 0))
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000).toISOString()

/** The in-memory client plus the two PostgREST verbs it does not model. `.like` = `.ilike` (the same pattern match on the
 *  lower-case fixture subjects); `.or` is a PASSTHROUGH and is used only where the tables it filters are empty (the badge
 *  catalog) — a published blind spot, never a filter this proof relies on. */
function world(seed: Record<string, Row[]>): MemClient {
  const mem = memSupabase({ agent_action_ledger: [], self_heal_events: [], notifications: [], ...seed },
    { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  const orig = (mem as any).from.bind(mem)
  ;(mem as any).from = (t: string) => {
    const b: any = orig(t)
    if (!b.like) b.like = (c: string, v: string) => b.ilike(c, v)
    if (!b.or) b.or = () => b
    // agent_action_ledger.attempts is NOT NULL DEFAULT 1 on the live table — modelled exactly as scripts/action-ledger-guard.ts does.
    if (t === "agent_action_ledger") { const ins = b.insert.bind(b); b.insert = (p: any, o?: any) => ins(Array.isArray(p) ? p.map((r) => ({ attempts: 1, ...r })) : { attempts: 1, ...p }, o) }
    return b
  }
  ;(mem as any).rpc = async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modelled (refused, not faked)`, code: "42883" } })
  G.__C.mem = mem
  return mem
}
const T = (mem: MemClient, t: string) => (mem.tables[t] ?? []) as Row[]

async function main() {
  const registry = await load("lib/kernel/manager-registry.ts")
  const ledger = await load("lib/kernel/action-ledger.ts")
  const osHealth = await load("lib/kernel/os-health.ts")
  const selfHealing = await load("lib/kernel/self-healing.ts")
  const egress = await load("lib/vendor-governance/paid-egress.ts")
  const optOut = await load("lib/ai-isa/opt-out-writer.ts")
  const awards = await load("lib/gamification/lifecycle-awards.ts")
  const points = await load("lib/gamification/award-points.ts")
  const census = await load("lib/gamification/award-census.ts")
  const events = await load("lib/kernel/events.ts")
  const MANAGERS: Record<string, { label: string; domain: string }> = registry.MANAGERS ?? {}
  const DOMAINS: Record<string, { manager: string; coOwners?: string[] }> = registry.MAINTENANCE_DOMAINS ?? {}
  const TABLE_MANAGER: Record<string, string> = registry.TABLE_MANAGER ?? {}

  // ═══ §T52 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("T52 — every Wave 158 action has ONE manager")
  const EXPECTED = ["deal_coordinator", "cron_manager", "shopping_agent", "listing_concierge", "sphere_of_influence", "campaign_orchestrator",
    "asset_manager", "ads_manager", "ai_isa", "data_steward", "recruiting_manager", "compliance_officer", "finance_manager"]
  const keys = Object.keys(MANAGERS)
  check("T52 POSITIVE the registry holds exactly the 13 registered manager keys (none invented, none renamed)",
    keys.length === EXPECTED.length && EXPECTED.every((k) => keys.includes(k)), { keys })
  const rec = MANAGERS.recruiting_manager, sph = MANAGERS.sphere_of_influence
  check("T52 POSITIVE recruiting_manager and sphere_of_influence are both present", !!rec && !!sph)
  check("T52 POSITIVE recruiting_manager and sphere_of_influence are distinct (label and domain differ)",
    !!rec && !!sph && rec.label !== sph.label && rec.domain !== sph.domain, { rec, sph })
  check("T52 NEGATIVE no other manager carries a recruiting label (recruiting is not folded or duplicated)",
    keys.filter((k) => /recruit/i.test(MANAGERS[k].label)).join() === "recruiting_manager", keys.filter((k) => /recruit/i.test(MANAGERS[k].label)))

  /** The action-to-manager table — from the lanes' MANAGER MAPs, each row verified against the registry AND the code. */
  type ActionRow = { action: string; kind: string; file: string; token: string; domain: string; manager: string; stamp?: { file: string; token: string } }
  const TABLE: ActionRow[] = [
    { action: "deal.mobility.open", kind: "ledger action (158A)", file: "lib/kernel/brokerage-transfer.ts", token: '"deal.mobility.open"', domain: "departing_agent_deal_mobility", manager: "deal_coordinator", stamp: { file: "lib/kernel/brokerage-transfer.ts", token: 'action_owner: "deal_coordinator"' } },
    { action: "deal.mobility.execute", kind: "ledger action (158A)", file: "lib/kernel/brokerage-transfer.ts", token: '"deal.mobility.execute"', domain: "departing_agent_deal_mobility", manager: "deal_coordinator", stamp: { file: "lib/kernel/brokerage-transfer.ts", token: 'action_owner: "deal_coordinator"' } },
    { action: "notification deal_mobility", kind: "notification (158A)", file: "lib/kernel/brokerage-transfer.ts", token: '"deal_mobility"', domain: "departing_agent_deal_mobility", manager: "deal_coordinator" },
    { action: "notification deal_mobility_reconcile", kind: "notification (158A)", file: "lib/kernel/brokerage-transfer.ts", token: '"deal_mobility_reconcile"', domain: "departing_agent_deal_mobility", manager: "deal_coordinator" },
    { action: "enrichment.versium.mortgage_facts", kind: "paid egress (158C)", file: "lib/ai-isa/property-lookup-rail.ts", token: '"enrichment.versium.mortgage_facts"', domain: "provider_field_arbiter", manager: "data_steward" },
    { action: "enrichment.batchdata.property_lien_status", kind: "paid egress (158C)", file: "lib/ai-isa/property-lookup-rail.ts", token: '"enrichment.batchdata.property_lien_status"', domain: "provider_field_arbiter", manager: "data_steward" },
    { action: "intent.movement_signal.withdraw", kind: "ledger action (158B)", file: "lib/intent/movement-signals.ts", token: '"intent.movement_signal.withdraw"', domain: "evidence_signal_scope", manager: "data_steward" },
    { action: "listing.seller_intake.edit", kind: "ledger action (158E)", file: "app/actions/listing-appointment-copilot.ts", token: '"listing.seller_intake.edit"', domain: "seller_intake_and_presell_chapters", manager: "listing_concierge" },
    { action: "task voice_revocation", kind: "task source (158G)", file: "lib/did/voice-consent.ts", token: '"voice_revocation"', domain: "cloned_voice_consent", manager: "compliance_officer" },
    { action: "provider.<operationClass>.call (governProviderToolCall)", kind: "governed provider tool call (158D)", file: "lib/ai-isa/property-lookup-rail.ts", token: "provider.${op.operationClass}.call", domain: "provider_connection_hub", manager: "data_steward" },
    { action: "release certification (CODE GREEN row read)", kind: "release rule (158N)", file: "scripts/release-rules.ts", token: "CODE_GREEN_EXEMPT", domain: "release_certification_reads_the_newest_owner_sheet", manager: "compliance_officer" },
    { action: "notification sponsor_conversion_seat_reconcile", kind: "notification", file: "lib/kernel/sponsor-conversion.ts", token: '"sponsor_conversion_seat_reconcile"', domain: "sponsor_cancel_self_pay_conversion", manager: "finance_manager" },
  ]
  /** The resolver: an action is ORPHANED when its domain row is missing or names no registered manager, and CONFLICTED when
   *  two rows (or a row and its code stamp) name different managers. The same function judges the planted controls. */
  function resolve(rows: ActionRow[], domains: typeof DOMAINS, codeOf: (f: string) => string) {
    const orphans: string[] = [], conflicts: string[] = [], absent: string[] = []
    const owner = new Map<string, string>()
    for (const r of rows) {
      const d = domains[r.domain]
      if (!d || !(d.manager in MANAGERS) || !(r.manager in MANAGERS)) { orphans.push(r.action); continue }
      if (d.manager !== r.manager) conflicts.push(`${r.action}: map says ${r.manager}, registry says ${d.manager}`)
      const prev = owner.get(r.action)
      if (prev && prev !== d.manager) conflicts.push(`${r.action}: ${prev} and ${d.manager}`)
      owner.set(r.action, d.manager)
      if (!codeOf(r.file).includes(r.token)) absent.push(`${r.action} (${r.file})`)
      if (r.stamp && !codeOf(r.stamp.file).includes(r.stamp.token)) conflicts.push(`${r.action}: code stamp ${r.stamp.token} not found`)
      for (const co of d.coOwners ?? []) if (!(co in MANAGERS) || co === d.manager) orphans.push(`${r.action} co-owner ${co}`)
    }
    return { orphans, conflicts, absent, owner }
  }
  const real = resolve(TABLE, DOMAINS, code)
  check(`T52 NEGATIVE zero orphaned Wave 158 actions (${TABLE.length} rows)`, real.orphans.length === 0, real.orphans)
  check("T52 NEGATIVE zero duplicate or disagreeing managers", real.conflicts.length === 0, real.conflicts)
  check("T52 POSITIVE every action literal stands in comment-stripped product code", real.absent.length === 0, real.absent)
  console.log("    ACTION → MANAGER")
  for (const r of TABLE) console.log(`      ${r.action.padEnd(52)} ${r.domain.padEnd(38)} ${real.owner.get(r.action) ?? "—"}`)
  // positive controls: the resolver must catch each planted defect
  const plantOrphan = resolve([{ ...TABLE[0], action: "planted.unowned.action", domain: "no_such_domain_158l" }], DOMAINS, code)
  check("T52 POSITIVE CONTROL a planted unowned action is caught as an orphan", plantOrphan.orphans.includes("planted.unowned.action"), plantOrphan)
  const plantDup = resolve([TABLE[0], { ...TABLE[0], domain: "provider_field_arbiter", manager: "data_steward" }], DOMAINS, code)
  check("T52 POSITIVE CONTROL a planted second manager for one action is caught", plantDup.conflicts.length > 0, plantDup.conflicts)
  const plantKey = resolve([TABLE[0]], { ...DOMAINS, departing_agent_deal_mobility: { manager: "recruiting_agent" } }, code)
  check("T52 POSITIVE CONTROL a non-registry manager key ('recruiting_agent') is caught", plantKey.orphans.length > 0, plantKey)
  const commentOnly = stripComments(`// emits "deal.mobility.open"\n/* "deal.mobility.open" */\nexport const x = 1\n`)
  check("T52 POSITIVE CONTROL a literal that appears only in a comment is not counted as code", !commentOnly.includes('"deal.mobility.open"'))
  // Not yet governed (158D's open gap, integrator note 2026-12-03): listed, not asserted — a follow-up to 158D owns it.
  console.log("    NOT YET GOVERNED: lib/ai-isa/batchdata-isa-tools.ts persona DNC / skip-trace tools — LLM-reachable without PROVIDER_OPERATIONS or governProviderToolCall (route: 158D follow-up; manager once governed: provider_connection_hub → data_steward)")

  // No AI surface mints its own provider authority: rentCastMcpTools / batchDataMcpTools take an optional SECOND argument (`proof`,
  // a guard seam that can supply registry rows and activations). No product file under app/ or lib/ may pass it.
  const SEAMED = ["rentCastMcpTools", "batchDataMcpTools"]
  /** Top-level argument count of every call to a seamed function in comment- and string-blanked source. */
  function seamCalls(src: string): Array<{ fn: string; args: number; line: number }> {
    const s = blankStrings(stripComments(src)), out: Array<{ fn: string; args: number; line: number }> = []
    const re = new RegExp(`\\b(${SEAMED.join("|")})\\s*\\(`, "g")
    for (let m: RegExpExecArray | null; (m = re.exec(s));) {
      if (/function\s+$/.test(s.slice(Math.max(0, m.index - 12), m.index))) continue
      let depth = 0, args = 0, seen = false
      for (let i = m.index + m[0].length - 1; i < s.length; i++) {
        const c = s[i]
        if ("([{".includes(c)) { depth++; if (depth > 1) seen = true; continue }
        if (")]}".includes(c)) { depth--; if (depth === 0) break; continue }
        if (depth === 1 && c === ",") { args++; seen = false; continue }
        if (depth === 1 && !/\s/.test(c)) seen = true
      }
      out.push({ fn: m[1], args: args + (seen ? 1 : 0), line: s.slice(0, m.index).split("\n").length })
    }
    return out
  }
  const walk = (dir: string, acc: string[] = []): string[] => {
    const abs = join(ROOT, dir); if (!existsSync(abs)) return acc
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`
      if (e.isDirectory()) { if (e.name !== "node_modules" && !e.name.startsWith(".")) walk(rel, acc) }
      else if (/\.(ts|tsx)$/.test(e.name)) acc.push(rel)
    }
    return acc
  }
  const seamFiles = [...walk("app"), ...walk("lib")].filter((f) => SEAMED.some((fn) => raw(f).includes(fn)))
  const allCalls = seamFiles.flatMap((f) => seamCalls(raw(f)).map((c) => ({ ...c, file: f })))
  const twoArg = allCalls.filter((c) => c.args > 1)
  check(`T52 NEGATIVE no product file passes the proof seam to rentCastMcpTools / batchDataMcpTools (${allCalls.length} calls in ${seamFiles.length} files)`, allCalls.length > 0 && twoArg.length === 0, twoArg)
  const planted = seamCalls("const t = await rentCastMcpTools({ brokerageId, userId }, { rows: [], activations: [] })\nconst u = await batchDataMcpTools({ a: f(1, 2), b: [3, 4] })\n// rentCastMcpTools(ctx, proof)\n")
  check("T52 POSITIVE CONTROL a planted two-argument call is caught; nested commas and a commented call are not counted", planted.length === 2 && planted[0].args === 2 && planted[1].args === 1, planted)

  // owed TABLE_MANAGER rows — integrator-owned; when they land they must agree with the domain's manager
  for (const [t, m] of [["deal_mobility_cases", "deal_coordinator"], ["seller_intakes", "listing_concierge"]] as const) {
    if (TABLE_MANAGER[t] === undefined) console.log(`    OWED (integrator): TABLE_MANAGER.${t} → ${m}`)
    check(`T52 POSITIVE TABLE_MANAGER.${t}, when registered, names ${m}`, TABLE_MANAGER[t] === undefined || TABLE_MANAGER[t] === m, TABLE_MANAGER[t])
  }
  check("T52 POSITIVE agent_action_ledger is stewarded by compliance_officer (the loop-stop escalation owner)", TABLE_MANAGER.agent_action_ledger === "compliance_officer", TABLE_MANAGER.agent_action_ledger)

  // ═══ §T53 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("T53 — gamification: evidence-backed, the right owner, nothing silently retired")
  const GAMI_TABLES = ["agent_badges", "agent_points_log", "gamification_badges", "leaderboard_rankings"]
  check("T53 POSITIVE every gamification table is stewarded by recruiting_manager", GAMI_TABLES.every((t) => TABLE_MANAGER[t] === "recruiting_manager"), GAMI_TABLES.map((t) => TABLE_MANAGER[t]))
  check("T53 POSITIVE the award trigger domain lifecycle_gamification is owned by recruiting_manager", DOMAINS.lifecycle_gamification?.manager === "recruiting_manager", DOMAINS.lifecycle_gamification)
  const CENSUS: Array<{ reason: string; path: string; trigger: string; ownerDecision?: string }> = census.AWARD_CENSUS ?? []
  const POINT_REASONS = Object.keys(points.POINT_VALUES ?? {})
  const silentlyRetired = (rows: typeof CENSUS) => rows.filter((r) => r.path === "none" && !r.ownerDecision && !/retir/i.test(r.trigger)).map((r) => r.reason)
  const uncensused = (reasons: string[], rows: typeof CENSUS) => reasons.filter((r) => !rows.some((c) => c.reason === r))
  check(`T53 NEGATIVE every point reason has a census row (${POINT_REASONS.length} reasons)`, POINT_REASONS.length > 0 && uncensused(POINT_REASONS, CENSUS).length === 0, uncensused(POINT_REASONS, CENSUS))
  check("T53 NEGATIVE no reason without a path is silently retired (owner decision or RETIRED named)", CENSUS.length > 0 && silentlyRetired(CENSUS).length === 0, silentlyRetired(CENSUS))
  check("T53 POSITIVE CONTROL a planted path-less reason with no decision is caught", silentlyRetired([{ reason: "PLANTED", path: "none", trigger: "x" }]).join() === "PLANTED")
  check("T53 POSITIVE CONTROL a planted uncensused reason is caught", uncensused(["PLANTED_REASON"], CENSUS).join() === "PLANTED_REASON")

  {
    const mem = world({
      agents: [{ id: A1, brokerage_id: B1, user_id: u("f", 1), gamification_points: 0 }, { id: A2, brokerage_id: B2, user_id: u("f", 2), gamification_points: 0 }],
      showings: [{ id: S1, brokerage_id: B1, agent_id: A1, status: "completed" }, { id: S2, brokerage_id: B2, agent_id: A2, status: "completed" }],
      referrals: [{ id: R1, brokerage_id: B1, agent_id: A1, status: "pending", transaction_id: null, referred_contact_id: C1 }],
      transactions: [], gamification_badges: [], agent_badges: [], agent_points_log: [],
    })
    // award_agent_points_once (m968): once per (agent, reason, reference), atomically — modelled on the same table rows.
    ;(mem as any).rpc = async (fn: string, a: Record<string, any>) => {
      if (fn !== "award_agent_points_once") return { data: null, error: { message: `rpc ${fn} is not modelled`, code: "42883" } }
      const prior = T(mem, "agent_points_log").find((r) => r.agent_id === a.p_agent_id && r.reason === a.p_reason && r.reference_id === a.p_reference_id)
      if (prior) return { data: { already_awarded: true }, error: null }
      const ag = T(mem, "agents").find((r) => r.id === a.p_agent_id)
      if (!ag) return { data: null, error: { message: "agent not found", code: "P0002" } }
      const { data: log } = await mem.from("agent_points_log").insert({ agent_id: ag.id, brokerage_id: ag.brokerage_id, points: a.p_points, reason: a.p_reason, reference_type: a.p_reference_type, reference_id: a.p_reference_id }).select("id").single()
      await mem.from("agents").update({ gamification_points: Number(ag.gamification_points ?? 0) + a.p_points }).eq("id", ag.id)
      return { data: { brokerage_id: ag.brokerage_id, points_added: a.p_points, new_total: Number(ag.gamification_points ?? 0), log_id: (log as any)?.id }, error: null }
    }
    const award = awards.awardLifecycleMilestones
    const KE = events.KernelEvent ?? {}
    if (typeof award !== "function") check("T53 lifecycle award module loads", false, "absent")
    else {
      const writesBefore = mem.writes.length
      const pos = await drive(() => award(mem, { event: KE.SHOWING_COMPLETED, brokerageId: B1, entityType: "showing", entityId: S1, metadata: {} }, NOW))
      check("T53 POSITIVE a completed showing in this tenant earns its points once", (pos.r as any)?.awarded?.length === 1 && T(mem, "agent_points_log").length === 1, pos)
      const again = await drive(() => award(mem, { event: KE.SHOWING_COMPLETED, brokerageId: B1, entityType: "showing", entityId: S1, metadata: {} }, NOW))
      check("T53 NEGATIVE a replayed showing event pays nothing more", (again.r as any)?.awarded?.length === 0 && T(mem, "agent_points_log").length === 1, again)
      const cross = await drive(() => award(mem, { event: KE.SHOWING_COMPLETED, brokerageId: B1, entityType: "showing", entityId: S2, metadata: {} }, NOW))
      check("T53 NEGATIVE another tenant's showing earns nothing here (the tenant-scoped evidence read finds no agent)", (cross.r as any)?.awarded?.length === 0 && T(mem, "agent_points_log").length === 1, cross)
      const ref = await drive(() => award(mem, { event: KE.REFERRAL_CONVERTED, brokerageId: B1, entityType: "referral", entityId: R1, metadata: {} }, NOW))
      check("T53 NEGATIVE a referral that is not won and not closed earns nothing", (ref.r as any)?.awarded?.length === 0 && ((ref.r as any)?.refused ?? []).some((s: string) => /REFERRAL_CONVERTED/.test(s)), ref)
      const SHARED = new Set(["agent_action_ledger", "notifications", "lifecycle_events", "kernel_events", "self_heal_events"])
      const crossWrites = (ws: Array<{ table: string }>) => ws.filter((w) => !SHARED.has(w.table) && TABLE_MANAGER[w.table] !== "recruiting_manager" && w.table !== "agents").map((w) => w.table)
      const ws = mem.writes.slice(writesBefore)
      check(`T53 NEGATIVE every award write lands on a recruiting_manager table or shared infrastructure (${ws.length} writes; agents.gamification_points via the m968 function)`, ws.length > 0 && crossWrites(ws).length === 0, crossWrites(ws))
      check("T53 POSITIVE CONTROL a planted award write to another manager's table is caught", crossWrites([{ table: "transactions" }]).join() === "transactions")
    }
  }

  // ═══ §T54 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("T54 — loop discipline through the existing arbiter")
  const withLedger = ledger.withActionLedger
  const ctxFor = (over: Record<string, unknown> = {}) => ({
    brokerageId: B1, action: "crm.followup.send", actor: { type: "manager", managerKey: "campaign_orchestrator" },
    subject: { type: "contact", id: C1 }, cycle: "2026-12-03", ...over,
  })
  const settleOk = () => ({ status: "executed", outcome: "sent" })
  let stoppedRow: Row | null = null
  if (typeof withLedger !== "function") check("T54 the action ledger loads", false, "absent")
  else {
    const mem = world({})
    let runs = 0
    const results: any[] = []
    for (let i = 0; i < 4; i++) {
      results.push(await drive(() => withLedger(ctxFor(), async () => { runs++; throw new Error("provider rejected the request (HTTP 500)") },
        { settle: settleOk, replay: (c: any) => ({ replayed: c }) }, { client: mem, now: NOW })))
    }
    const row = T(mem, "agent_action_ledger").find((r) => r.action === "crm.followup.send")
    check("T54 POSITIVE the same failure is tried up to the cap (3 runs) — a transient failure still gets its retries", runs === 3, { runs })
    const last = results[3]?.r?.replayed
    check("T54 NEGATIVE the fourth identical attempt is refused: the loop stops (`loop_stopped`)", runs === 3 && last?.kind === "refused" && /loop_stopped/.test(last?.error ?? ""), results[3])
    check("T54 POSITIVE the stopped row says so (status failed, outcome loop_stopped) for the supervisor to read", row?.status === "failed" && row?.outcome === (ledger.LEDGER_LOOP_STOPPED ?? "loop_stopped"), row && { status: row.status, outcome: row.outcome, attempts: row.attempts })
    let changed = 0
    await drive(() => withLedger(ctxFor({ cycle: "2026-12-04" }), async () => { changed++; return { ok: true } }, { settle: settleOk, replay: (c: any) => c }, { client: mem, now: NOW }))
    check("T54 POSITIVE CONTROL a changed input (a new cycle) is a new key and runs", changed === 1)
    stoppedRow = row ?? null
  }

  // The supervisor (cron_manager) hands the stopped loop to a person — once — and never sees another tenant's row.
  if (typeof osHealth.runOsHealthSupervisor !== "function" || !stoppedRow) check("T54 the OS health supervisor loads and a stopped row exists", false, { supervisor: typeof osHealth.runOsHealthSupervisor, stoppedRow: !!stoppedRow })
  else {
    check("T54 POSITIVE `ledger_loop_stops` is a registered health detector", (osHealth.HEALTH_DETECTORS ?? []).includes("ledger_loop_stops"))
    check("T54 POSITIVE the loop-stop incident owner is the ledger's steward (compliance_officer)", selfHealing.DETECTOR_OWNER?.ledger_loop_stops?.manager === "compliance_officer", selfHealing.DETECTOR_OWNER?.ledger_loop_stops)
    const mine = { ...stoppedRow, id: u("9", 1), brokerage_id: B1, updated_at: minutes(-60) }
    const theirs = { ...stoppedRow, id: u("9", 2), idempotency_key: "other-tenant-key", brokerage_id: B2, updated_at: minutes(-60) }
    const notStopped = { ...stoppedRow, id: u("9", 3), idempotency_key: "threw-key", outcome: "threw", attempts: 1, updated_at: minutes(-60) }
    const mem = world({ agent_action_ledger: [mine, theirs, notStopped], organization_members: [], users: [] })
    let notified = 0
    const deps = { now: NOW, detectors: ["ledger_loop_stops"], executorDeps: { notifyHuman: async () => { notified++ }, emit: async () => ({ error: null }), troubleshoot: false } }
    const first = await drive(() => osHealth.runOsHealthSupervisor(B1, mem, deps))
    const rep: any = first.r
    const subjects = (rep?.outcomes ?? []).map((o: any) => o.incident?.subjectId)
    check("T54 POSITIVE the supervisor raises one incident for the stopped loop and escalates it to a person", rep?.incidents === 1 && rep?.escalated === 1 && notified === 1 && rep?.outcomes?.[0]?.incident?.detector === "ledger_loop_stops" && (rep?.unreadable ?? []).length === 0, { incidents: rep?.incidents, escalated: rep?.escalated, notified, threw: first.threw, unreadable: rep?.unreadable })
    check("T54 NEGATIVE a failed-but-not-stopped row is not escalated, and another tenant's stopped loop is never seen", subjects.length === 1 && subjects[0] === mine.id, subjects)
    const second = await drive(() => osHealth.runOsHealthSupervisor(B1, mem, deps))
    const rep2: any = second.r
    check("T54 NEGATIVE the open escalation is not re-fired on the next tick", rep2?.escalated === 0 && notified === 1 && (rep2?.outcomes ?? []).some((o: any) => o.skipped === "already_escalated"), { escalated: rep2?.escalated, notified, outcomes: (rep2?.outcomes ?? []).map((o: any) => o.skipped) })
  }

  // Budget exhausted → the paid door refuses before the provider.
  if (typeof egress.runPaidEgress !== "function") check("T54 the paid egress door loads", false, "absent")
  else {
    const mem = world({
      brokerages: [{ id: B1, plan_tier: "starter" }, { id: B2, plan_tier: "starter" }],
      vendor_usage_tracking: [{ id: u("7", 1), brokerage_id: B1, vendor_name: "versium", total_cost: 1_000_000, request_metadata: {}, created_at: new Date().toISOString() }],
    })
    let calls = 0
    const door = (b: string) => ({ brokerageId: b, vendor: "versium", usageType: "mortgage_facts", action: "enrichment.versium.mortgage_facts", estimatedCostUsd: 0.05, subject: { type: "property", ref: "12 Harbor Way" }, actor: { type: "manager" as const, managerKey: "data_steward" }, idempotencyKey: `w158l-${b}`, systemSource: "property_enrichment" })
    const over = await drive(() => egress.runPaidEgress(door(B1), async () => { calls++; return { ok: true } }, () => ({ ok: true })))
    check("T54 NEGATIVE an exhausted budget refuses the spend and the provider is never reached (unapproved expenditure)", (over.r as any)?.ran === false && (over.r as any)?.reason === "budget_refused" && calls === 0, { r: over.r, calls, threw: over.threw })
    const under = await drive(() => egress.runPaidEgress(door(B2), async () => { calls++; return { ok: true } }, () => ({ ok: true })))
    check("T54 POSITIVE CONTROL a tenant within budget reaches the (stubbed) provider once", (under.r as any)?.ran === true && calls === 1, { r: under.r, calls, threw: under.threw })
  }

  // Recipient opt-out → the loop (the active enrollment) ends and the agent is told.
  if (typeof optOut.writeOptOut !== "function") check("T54 the opt-out writer loads", false, "absent")
  else {
    const mem = world({
      contacts: [{ id: C1, brokerage_id: B1, email: "pat@example.test", phone: "+15555550101", agent_id: A1 }, { id: C2, brokerage_id: B2, email: "lee@example.test", phone: "+15555550102", agent_id: A2 }],
      sequence_enrollments: [{ id: u("6", 1), contact_id: C1, brokerage_id: B1, status: "active" }, { id: u("6", 2), contact_id: C2, brokerage_id: B2, status: "active" }],
      contact_suppression_list: [], compliance_events: [], activities: [],
    })
    const emit = async () => ({ error: null })
    const ok = await drive(() => optOut.writeOptOut(mem, B1, { entityType: "contact", entityId: C1, channel: "all", source: "sms_reply", rawMessage: "STOP all" }, { emit }))
    const enr = T(mem, "sequence_enrollments")
    check("T54 POSITIVE a recipient's opt-out ends their active enrollment (the loop stops)", enr.find((e) => e.contact_id === C1)?.status === "unsubscribed", { r: ok.r, threw: ok.threw, enr })
    check("T54 POSITIVE the opt-out leaves the agent a notice (activities) and an audit row (compliance_events)", T(mem, "activities").some((a) => a.contact_id === C1) && T(mem, "compliance_events").length >= 1, { activities: T(mem, "activities").length, audits: T(mem, "compliance_events").length })
    const cross = await drive(() => optOut.writeOptOut(mem, B1, { entityType: "contact", entityId: C2, channel: "all", source: "sms_reply", rawMessage: "STOP all" }, { emit }))
    check("T54 NEGATIVE an opt-out written for another tenant's contact is refused and their enrollment is untouched (cross-tenant write)", enr.find((e) => e.contact_id === C2)?.status === "active" && (cross.r as any)?.success !== true, { r: cross.r, threw: cross.threw })
  }

  // Stale evidence: an expired or superseded carried decision never executes; a fresh one does.
  if (typeof withLedger === "function") {
    const mem = world({})
    const dec = (over: Record<string, unknown>) => ({ id: u("5", 1), brokerageId: B1, decider: "ai_isa", expiresAt: minutes(60), dependencies: [{ type: "document", id: "doc-1", version: 1 }], ...over })
    const attempt = async (sinkDecision: Record<string, unknown>, deps: unknown, cycle: string) => {
      let ran = 0
      const out = await drive(() => withLedger(ctxFor({ cycle, sink: { decision: sinkDecision }, dependencies: deps }), async () => { ran++; return { ok: true } }, { settle: settleOk, replay: (c: any) => c }, { client: mem, now: NOW }))
      return { ran, out: out.r as any, threw: out.threw }
    }
    const stale = await attempt(dec({ expiresAt: minutes(-5) }), [{ type: "document", id: "doc-1", version: 1 }], "d-stale")
    check("T54 NEGATIVE a stale late AI result (decision expired) never executes", stale.ran === 0 && /expired/.test(stale.out?.error ?? ""), stale)
    const superseded = await attempt(dec({}), [{ type: "document", id: "doc-1", version: 2 }], "d-rev")
    check("T54 NEGATIVE a changed document revision supersedes the decision — nothing executes", superseded.ran === 0 && /version|supersed/.test(superseded.out?.error ?? ""), superseded)
    const otherTenant = await attempt(dec({ brokerageId: B2 }), [{ type: "document", id: "doc-1", version: 1 }], "d-xt")
    check("T54 NEGATIVE a decision made for another tenant never authorizes an action here (cross-tenant)", otherTenant.ran === 0 && /another tenant/.test(otherTenant.out?.error ?? ""), otherTenant)
    const fresh = await attempt(dec({}), [{ type: "document", id: "doc-1", version: 1 }], "d-fresh")
    check("T54 POSITIVE CONTROL a fresh decision on unchanged facts executes once", fresh.ran === 1, fresh)
  }

  // A true no-action terminal decision is recorded as such — once.
  if (typeof ledger.recordNonAction !== "function") check("T54 recordNonAction loads", false, "absent")
  else {
    const mem = world({})
    const base = { brokerageId: B1, actor: { type: "manager", managerKey: "sphere_of_influence" }, subject: { type: "contact", id: C1 }, cycle: "2026-12-03", decision: "do_nothing", domain: "sphere" }
    const a = await drive(() => ledger.recordNonAction(base, { client: mem }))
    const b = await drive(() => ledger.recordNonAction(base, { client: mem }))
    const rows = T(mem, "agent_action_ledger").filter((r) => r.action === "sphere.decision.do_nothing")
    check("T54 POSITIVE a no-action terminal decision is recorded as a decision row (status skipped)", (a.r as any)?.recorded === true && rows.length === 1 && rows[0].status === "skipped", { a: a.r, rows })
    check("T54 NEGATIVE recording the same decision twice adds no second row", rows.length === 1, { b: b.r, rows: rows.length })
  }

  // ═══ §ADV ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("ADV — adversarial doors")
  if (typeof withLedger === "function") {
    const mem = world({})
    let ran = 0
    const slow = async () => { ran++; await new Promise((r) => setTimeout(r, 5)); return { ok: true } }
    const twins = await quiet(() => Promise.all([0, 1].map(() => withLedger(ctxFor({ cycle: "twins" }), slow, { settle: settleOk, replay: (c: any) => ({ replayed: c }) }, { client: mem, now: NOW }))))
    check("ADV NEGATIVE concurrent twins on one key act exactly once", ran === 1 && T(mem, "agent_action_ledger").filter((r) => r.cycle === "twins" || String(r.idempotency_key ?? "").includes("twins")).length <= 1, { ran, twins })
    check("ADV POSITIVE the losing twin is told the action is in flight / already done (not silently dropped)", twins.some((t: any) => ["in_flight", "replay"].includes(t?.replayed?.kind)), twins)
    let sent = 0
    const crash = await drive(() => withLedger(ctxFor({ cycle: "crash" }), async () => { sent++; throw new Error("The operation was aborted due to timeout") }, { settle: settleOk, replay: (c: any) => c }, { client: mem, now: NOW }))
    const crashRow = T(mem, "agent_action_ledger").find((r) => String(r.idempotency_key ?? "").includes("crash"))
    check("ADV POSITIVE a crash mid-send is recorded `unknown` (provider_timeout), not failed", crashRow?.status === "unknown" && !!crash.threw, crashRow && { status: crashRow.status, outcome: crashRow.outcome })
    const resend = await drive(() => withLedger(ctxFor({ cycle: "crash" }), async () => { sent++; return { ok: true } }, { settle: settleOk, replay: (c: any) => c }, { client: mem, now: NOW }))
    check("ADV NEGATIVE an `outcome_unknown` send is never re-sent automatically", sent === 1 && (resend.r as any)?.kind === "unknown", { sent, r: resend.r })
    let bounced = 0
    for (let i = 0; i < 2; i++) await drive(() => withLedger(ctxFor({ cycle: "bounce" }), async () => { bounced++; return { success: false } }, { settle: () => ({ status: "failed", outcome: "bounced", error: "550 mailbox unavailable" }), replay: (c: any) => c }, { client: mem, now: NOW }))
    check("ADV POSITIVE a bounced provider is re-tried under the same key (attempts counted), within the loop cap", bounced === 2 && (T(mem, "agent_action_ledger").find((r) => String(r.idempotency_key ?? "").includes("bounce"))?.attempts ?? 0) === 2, { bounced })
  }
  check("ADV NEGATIVE zero network egress across every drive (fetch is a counted refusal)", G.__C.fetches === 0, { fetches: G.__C.fetches })
  check("ADV POSITIVE CONTROL the egress counter counts", await (async () => { const before = G.__C.fetches; try { await G.fetch("https://example.test") } catch { /* refused */ } const ok = G.__C.fetches === before + 1; G.__C.fetches = before; return ok })())

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE158_L_PASS" : "WAVE158_L_FAIL")
  if (fails.length) for (const f of fails) console.log(`  FAILED: ${f}`)
  console.log(`BLIND SPOTS:
  - The in-memory client has no .or / .like: .like is modelled as .ilike, .or is a passthrough used only on the empty badge
    catalog. A PostgREST filter difference there is not proven here.
  - award_agent_points_once is modelled (once per agent+reason+reference); the real m968 function's locking is proven by
    scripts/gamification-guard.ts, not here.
  - The loop-stop escalation is read over a 7-day window: a stop older than that ages out of the supervisor's view and its
    escalation may auto-close as "condition cleared" while the key stays refused. The refusal itself never expires.
  - The budget refusal reads spend since the start of the CURRENT month (wall clock in budget-gate.ts), so the over-budget
    fixture row is stamped at run time — the only run-time timestamp in this proof.
  - SHOWING_COMPLETED trusts the emitter's metadata.agent_id without re-reading the showing (lifecycle-awards.ts
    resolveMilestoneAgents step 1). Both emitters (app/actions/showings.ts, app/actions/seller-showings.ts) are server code that
    take it from the row they just updated in the session's tenant, so no caller can choose it — but the award does not
    re-prove the showing itself. Observation routed to recruiting_manager, not changed here.
  - The Wave 158 action table is the set visible in the wave diff (1e1aa1c7..b05ec1aef); an action created without a literal
    name (a computed action string) is not seen.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE158_L_FAIL"); process.exit(1) })
