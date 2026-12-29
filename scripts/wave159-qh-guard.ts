#!/usr/bin/env tsx
/**
 * scripts/wave159-qh-guard.ts — WAVE 159 · ROUND QZ · LANE QH (npm run test:wave159-qh).
 *
 *   QZ17  the reaper net covers EVERY manager with a dedicated reaper (the round named four "missing" — all four already had one;
 *         the three that had none — shopping_agent, listing_concierge, ai_isa — gain theirs), a reaper that THROWS is a receipt and
 *         an open Exception Center item closed by its next clean run (the FAILED CRON fault), every diagnose-only self-heal domain
 *         carries its RECORDED reason, and POST /api/errors/collect's session path has its in-tree caller (the client error
 *         boundaries). The directive's fault list is mapped, class by class, onto the survivors that recover it.
 *   RA13  a reaction that DIED mid-run (claimed, never settled) is not left "proposed": past the lease it is promoted failed /
 *         died_mid_run by a counted compare-and-set, re-driven on the NEXT tick through the ledger's own re-claim, bounded by the
 *         loop cap; a duplicate delivery that meets the live claim is logged "skipped", never "success"; send recovery leaves
 *         reaction receipts to the reaction replay (one owner per receipt).
 *
 * DRIVES THE REAL exported doors over scripts/in-memory-supabase.ts, loaded from W159QH_ROOT (default: this tree), so the same
 * file run against the unfixed tree shows which cases were admitted there:
 *   · lib/orchestrator/internal.ts orchestrateEvent (first, duplicate and died-mid-run deliveries) over the REAL action ledger;
 *   · lib/kernel/kernel-reaction-replay.ts replayFailedOrchestratorReactions / replayFailedKernelReactions (the health-lane sweep);
 *   · lib/outcomes/reconciliation-ledger.ts recoverOutcomeUnknownSends (step 1, the dead send claim);
 *   · lib/intelligence/reaper-net.ts runReaperNet (with one FAULT-INJECTED probe entry) and reaperCoverage, read back through
 *     lib/kernel/exception-center.ts composeExceptionCenter (the Exception Center's own fold);
 *   · lib/lead-assignment/unassigned-escalation.ts reapOwnerlessQualifiedLeads / escalateUnassignedQualifiedLead;
 *   · lib/kernel/self-healing.ts troubleshootIncident / runDeclaredPlaybook;
 *   · lib/errors/error-classifier.ts reportBoundaryError → POST app/api/errors/collect/route.ts (in-process).
 * SIMULATED AND COUNTED: every reaction body (journey stage), the kernel processor, the provider probe / relevance / re-send of
 * send recovery, the org-recipient resolver, platform-staff notifications, the error writer (collectError), the session. No live
 * database, no provider call, no message sent, no money moved.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qh-guard.ts
 * Red at base:  W159QH_ROOT=<unfixed tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qh-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, relative } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankComments } from "./strip-comments"

const ROOT = process.env.W159QH_ROOT || process.cwd()
/** The guard's OWN output — bound once, so a product run silenced by quiet() that never settles (a simulated death) cannot mute it. */
const OUT = console.log.bind(console)
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; OUT(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 100)); OUT(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => OUT(`\n═══ ${s} ═══`)
const src = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__QH = {
  mem: null as MemClient | null, user: null as Row | null, react: {} as Record<string, number>, mode: {} as Record<string, string>,
  fail: {} as Record<string, boolean>, staff: 0, collected: [] as Row[],
}
const S = "globalThis.__QH"
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/server.ts": `export async function createClient(){ const s = ${S}.mem; return new Proxy(s, { get(t, p) { if (p === 'auth') return { getUser: async () => ({ data: { user: ${S}.user }, error: null }) }; return t[p] } }) }; export { createClient as createServerClient }`,
  "lib/errors/collect-error.ts": `export async function collectError(p){ ${S}.collected.push(p); return 'err-qh-' + ${S}.collected.length }; export function collectErrorSync(){ return null }`,
  "lib/vendor-governance/usage-logger.ts": "export async function logVendorUsage(){ return { ok: true } }",
}
// A reaction stub: counted; "hang" never settles (the process died between its claim and its settle), "throw" fails mid-reaction.
const reaction = (name: string) => `export async function ${name}(){ ${S}.react['${name}'] = (${S}.react['${name}'] ?? 0) + 1
  const m = ${S}.mode['${name}']; if (m === 'hang') return new Promise(() => {}); if (m === 'throw') throw new Error('SIMULATED mid-reaction failure'); return { success: true } }`
const OVERRIDE: Record<string, string> = {
  "lib/ai/models.ts": "export function selectModelForTask(){ return { model: 'fixture-model' } }",
  "lib/managers/autonomy-gate.ts": "export async function resolveAgentAuthorityLevel(){ return 'L1' }",
  "lib/billing/billing-access.ts": "export async function mayUseAndAfford(){ return { allowed: true } }",
  "lib/kernel/immediate-operations.ts": "export async function reportOperationOutcome(){ return { ok: true } }",
  "lib/portal/journey-event-handlers.ts": `${reaction("reactToJourneyStageCompleted")}; ${reaction("reactToJourneyAllTasksDone")}`,
  "lib/video/video-event-reactions.ts": reaction("reactToVideoScriptApproved"),
  "lib/notifications/platform-staff.ts": `export async function notifyPlatformStaff(){ ${S}.staff++; return 1 }`,
  "lib/kernel/org-recipients.ts": `export async function resolveOrgRecipients(){ return ['${"aaaaaaaa-0000-4000-8000-0000000000c9"}'] }; export async function orgRecipientRecordForEntity(){ return null }`,
  "lib/identity/get-agent-context.ts": `export async function getAgentContext(){ const u = ${S}.user; return u ? { isAuthenticated: true, userId: u.id, brokerageId: u.brokerage_id ?? null, agentId: u.agent_id ?? null } : { isAuthenticated: false, brokerageId: null, agentId: null } }`,
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const rep = Object.keys(REPLACE).find((k) => path === realUrl(k))
    if (rep) return { url: dataUrl(REPLACE[rep]), shortCircuit: true }
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    if (ov) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
    return r
  },
})
const realFetch = G.fetch
G.fetch = async (url: string) => { throw new Error(`SIMULATED: no network in the QH guard (${String(url)})`) }
for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "RESEND_API_KEY", "STRIPE_SECRET_KEY", "INTERNAL_API_SECRET"]) delete process.env[k]
process.on("unhandledRejection", () => { /* abandoned (hung) runs — fatal to nothing */ })
void realFetch

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { OUT(`  (load ${p} failed: ${(e as Error).message.slice(0, 200)})`); return {} } }
const quiet = async <T,>(fn: () => Promise<T> | T): Promise<Awaited<T>> => {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
/** Wait (bounded) for a state the in-process world reaches asynchronously — never a wall-clock judgment. */
async function until(pred: () => boolean, tries = 400): Promise<boolean> {
  for (let k = 0; k < tries; k++) { if (pred()) return true; await new Promise((r) => setTimeout(r, 5)) }
  return pred()
}

/** The ledger's table as the live one behaves: idempotency_key UNIQUE, attempts NOT NULL DEFAULT 1; plus FAULT INJECTION by table. */
function withLedgerShape(mem: MemClient): MemClient {
  const orig = (mem as any).from.bind(mem)
  ;(mem as any).from = (t: string) => {
    if (G.__QH.fail?.[t]) {
      // every access of this table is refused the way PostgREST refuses (a resolved error, never a throw)
      const refused: any = new Proxy(() => {}, { get: (_x, p) => p === "then" ? (res: any) => res({ data: null, error: { message: `SIMULATED refusal on ${t}`, code: "57014" } }) : () => refused })
      return refused
    }
    const b: any = orig(t)
    if (t === "agent_action_ledger") { const ins = b.insert.bind(b); b.insert = (p: any, o?: any) => ins(Array.isArray(p) ? p.map((r) => ({ attempts: 1, ...r })) : { attempts: 1, ...p }, o) }
    return b
  }
  return mem
}
const mkMem = (seed: Record<string, Row[]>) =>
  withLedgerShape(memSupabase({ agent_action_ledger: [], self_heal_events: [], reaper_runs: [], notifications: [], event_processing_log: [], ...seed },
    { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }))

// ── fixtures (all times relative to this run — no calendar date is judged against the clock) ───────────────────────────────
const T1 = "11111111-0000-4000-8000-0000000000c1", T2 = "11111111-0000-4000-8000-0000000000c2"
const AGENT = "cccccccc-0000-4000-8000-0000000000c1", AGENT_USER = "aaaaaaaa-0000-4000-8000-0000000000c1"
const BROKER_USER = "aaaaaaaa-0000-4000-8000-0000000000c9"
const C = "f0000000-0000-4000-8000-0000000000c1"
const RUN = Date.now()
const at = (minutes: number) => new Date(RUN + minutes * 60_000).toISOString()
const NOW = new Date(RUN)
const NEXT_TICK = new Date(RUN + 20 * 60_000)
const STAGE = "journey.stage_completed", STAGE_FN = "reactToJourneyStageCompleted"
const life = (id: string, type: string, tenant = T1): Row => ({ id, brokerage_id: tenant, event_type: type, entity_type: "contact", entity_id: C, metadata: { contactId: C }, actor_user_id: null, source: "system", created_at: at(-40) })
const ev = (id: string, type: string, tenant = T1): Row => ({ id, brokerage_id: tenant, event_type: type, payload: { contactId: C }, source: "system", created_at: at(-40) })
const lid = (n: number) => `00000000-0000-4000-8000-0000000${String(n).padStart(5, "0")}`
const rec = (m: MemClient, id: string) => m.tables.agent_action_ledger.find((r) => r.idempotency_key === `orchestrator_reaction:${id}`)
/** A claim the reacting process left behind when it died: `proposed`, never settled. */
const deadClaim = (o: { id: string; tenant?: string; action: string; key: string; minutesOld: number; risk?: string | null; subjectType?: string; subjectId?: string; detail?: Row }): Row => ({
  id: o.id, brokerage_id: o.tenant ?? T1, action: o.action, idempotency_key: o.key, status: "proposed", attempts: 1, outcome: null, error: null,
  risk_class: o.risk ?? null, subject_type: o.subjectType ?? "lifecycle_event", subject_id: o.subjectId ?? null, detail: o.detail ?? {},
  created_at: at(-o.minutesOld - 1), updated_at: at(-o.minutesOld), settled_at: null,
})

async function main() {
  OUT(`WAVE 159 · QZ · LANE QH — tree: ${ROOT}`)
  const orch = await load("lib/orchestrator/internal.ts")
  const replay = await load("lib/kernel/kernel-reaction-replay.ts")
  const ledger = await load("lib/kernel/action-ledger.ts")
  const rl = await load("lib/outcomes/reconciliation-ledger.ts")
  const net = await load("lib/intelligence/reaper-net.ts")
  const ec = await load("lib/kernel/exception-center.ts")
  const ue = await load("lib/lead-assignment/unassigned-escalation.ts")
  const sh = await load("lib/kernel/self-healing.ts")
  const cls = await load("lib/errors/error-classifier.ts")
  const route = await load("app/api/errors/collect/route.ts")
  const CAP = Number(ledger.LEDGER_FAILURE_LOOP_CAP ?? 3)
  const LOOP_STOPPED = String(ledger.LEDGER_LOOP_STOPPED ?? "loop_stopped")
  const sweepO = (m: MemClient, now: Date, tenant = T1) => typeof replay.replayFailedOrchestratorReactions === "function" ? replay.replayFailedOrchestratorReactions(tenant, m, { now }) : Promise.resolve(null)
  const kernelEnvelope = (lc: string) => ({ event: "contact_created", lifecycle_event_id: lc, replay_envelope: { contactId: C } })

  // ════ RA13 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("RA13 — a reaction that DIED mid-run is not left 'proposed'")
  if (typeof orch.orchestrateEvent !== "function") check("[load] lib/orchestrator/internal.ts exports orchestrateEvent", false)
  else {
    // (a) the reacting process dies between its claim and its settle; the SAME event is delivered again while the claim is live.
    {
      const id = lid(1)
      const m = mkMem({ lifecycle_events: [life(id, STAGE)], events: [] })
      Object.assign(G.__QH, { mem: m, react: {}, mode: { [STAGE_FN]: "hang" } })
      void quiet(() => orch.orchestrateEvent(ev(id, STAGE))) // never settles — the function was killed
      const claimed = await until(() => rec(m, id)?.status === "proposed")
      await quiet(() => orch.orchestrateEvent(ev(id, STAGE)))  // the duplicate delivery meets the live claim
      const log = m.tables.event_processing_log.filter((r) => r.handler === `registry:${STAGE}`)
      check("RA13 NEGATIVE (RED AT BASE) a DUPLICATE delivery that meets the live claim did NOT react, and is logged 'skipped' — never 'success' (the reaction ran once, its receipt is still the first claim)",
        claimed && (G.__QH.react[STAGE_FN] ?? 0) === 1 && log.length === 1 && log[0].status === "skipped" && rec(m, id)?.attempts === 1,
        { claimed, react: G.__QH.react[STAGE_FN], log: log.map((r) => [r.status, r.error_message]), rec: rec(m, id) })
    }
    // (b) past the lease the dead claim is promoted; the NEXT tick re-drives it through the ledger's own re-claim.
    {
      const id = lid(2)
      const m = mkMem({ lifecycle_events: [life(id, STAGE)], events: [] })
      Object.assign(G.__QH, { mem: m, react: {}, mode: { [STAGE_FN]: "hang" } })
      void quiet(() => orch.orchestrateEvent(ev(id, STAGE)))
      await until(() => rec(m, id)?.status === "proposed")
      if (rec(m, id)) { rec(m, id)!.updated_at = at(-30); rec(m, id)!.created_at = at(-31) }
      const s1 = await quiet(() => sweepO(m, NOW))
      check("RA13 NEGATIVE (RED AT BASE) a claim that outlived the lease is NOT left 'proposed' (shown in flight forever): the sweep promotes it failed / died_mid_run, stamped, and says so (promoted 1) — not re-driven in the same tick",
        rec(m, id)?.status === "failed" && rec(m, id)?.outcome === "died_mid_run" && typeof rec(m, id)?.error === "string" && !!rec(m, id)?.settled_at && s1?.promoted === 1 && (G.__QH.react[STAGE_FN] ?? 0) === 1,
        { s1, rec: rec(m, id), react: G.__QH.react[STAGE_FN] })
      G.__QH.mode = {}
      const s2 = await quiet(() => sweepO(m, NEXT_TICK))
      check("RA13 POSITIVE the NEXT tick re-drives it ONCE with its original event through the ledger's re-claim: reacted again, receipt executed (attempts 2), healed in self_heal_events",
        !!s2 && s2.reaped === 1 && (G.__QH.react[STAGE_FN] ?? 0) === 2 && rec(m, id)?.status === "executed" && rec(m, id)?.attempts === 2
          && m.tables.self_heal_events.some((h) => h.action === "replay_orchestrator_reaction" && h.outcome === "healed"),
        { s2, react: G.__QH.react[STAGE_FN], rec: rec(m, id) })
      const s3 = await quiet(() => sweepO(m, new Date(RUN + 60 * 60_000)))
      check("RA13 POSITIVE a later tick finds nothing to do: the executed receipt is never re-driven (reacted twice in total, no third run)",
        !!s3 && s3.reaped === 0 && (s3.promoted ?? 0) === 0 && (G.__QH.react[STAGE_FN] ?? 0) === 2, { s3, react: G.__QH.react[STAGE_FN] })
    }
    // (c) the lease is honored both ways, and the tenant boundary holds.
    {
      const young = deadClaim({ id: "a1000000-0000-4000-8000-000000000001", action: "orchestrator.reaction.journey__stage_completed", key: "orchestrator_reaction:young", minutesOld: 5 })
      const old = deadClaim({ id: "a1000000-0000-4000-8000-000000000002", action: "orchestrator.reaction.journey__stage_completed", key: "orchestrator_reaction:old", minutesOld: 30 })
      const foreign = deadClaim({ id: "a1000000-0000-4000-8000-000000000003", tenant: T2, action: "orchestrator.reaction.journey__stage_completed", key: "orchestrator_reaction:foreign", minutesOld: 30 })
      const m = mkMem({ agent_action_ledger: [young, old, foreign] })
      const s = await quiet(() => sweepO(m, NOW))
      const row = (x: Row) => m.tables.agent_action_ledger.find((r) => r.id === x.id)
      check("RA13 NEGATIVE (RED AT BASE) the lease is honored both ways and the tenant boundary holds: a 5-minute-old claim (a run that may still settle) is untouched, the 30-minute-old one beside it is promoted, another tenant's dead claim is not this tenant's sweep's",
        row(young)?.status === "proposed" && row(old)?.status === "failed" && row(old)?.outcome === "died_mid_run" && row(foreign)?.status === "proposed" && s?.promoted === 1,
        { s, young: row(young)?.status, old: [row(old)?.status, row(old)?.outcome], foreign: row(foreign)?.status })
    }
    // (d) the compare-and-set: a settle that lands between the sweep's read and its write wins.
    {
      const r1 = deadClaim({ id: "a2000000-0000-4000-8000-000000000001", action: "orchestrator.reaction.journey__stage_completed", key: "orchestrator_reaction:race", minutesOld: 40 })
      const r2 = deadClaim({ id: "a2000000-0000-4000-8000-000000000002", action: "orchestrator.reaction.journey__stage_completed", key: "orchestrator_reaction:dead", minutesOld: 30 })
      const m = mkMem({ agent_action_ledger: [r1, r2] })
      let raced = false
      const orig = (m as any).from.bind(m)
      ;(m as any).from = (t: string) => {
        const b: any = orig(t)
        if (t !== "agent_action_ledger") return b
        const up = b.update.bind(b)
        b.update = (patch: Row) => {
          if (!raced && patch?.outcome === "died_mid_run") {
            // FAULT INJECTION: the original run's settle lands first (oldest claim is promoted first, ascending updated_at)
            raced = true
            const live = m.tables.agent_action_ledger.find((r) => r.id === r1.id)!
            Object.assign(live, { status: "executed", outcome: "reaction_completed", updated_at: new Date(RUN + 1).toISOString(), settled_at: new Date(RUN + 1).toISOString() })
          }
          return up(patch)
        }
        return b
      }
      const s = await quiet(() => sweepO(m, NOW))
      const row = (x: Row) => m.tables.agent_action_ledger.find((r) => r.id === x.id)
      check("RA13 NEGATIVE (RED AT BASE) a settle that lands between the sweep's read and its write WINS: the settled receipt stays executed (never overwritten failed), and only the truly dead claim beside it is promoted (counted 1)",
        raced && row(r1)?.status === "executed" && row(r1)?.outcome === "reaction_completed" && row(r2)?.status === "failed" && row(r2)?.outcome === "died_mid_run" && s?.promoted === 1,
        { raced, s, r1: [row(r1)?.status, row(r1)?.outcome], r2: [row(r2)?.status, row(r2)?.outcome] })
    }
    // (e) a reaction that dies on EVERY run is bounded by the ledger's loop cap and handed to a person.
    {
      const id = lid(3)
      const m = mkMem({ lifecycle_events: [life(id, STAGE)], events: [] })
      Object.assign(G.__QH, { mem: m, react: {}, mode: { [STAGE_FN]: "hang" } })
      void quiet(() => orch.orchestrateEvent(ev(id, STAGE)))
      await until(() => rec(m, id)?.status === "proposed")
      for (let k = 0; k < CAP + 2; k++) {
        const r = rec(m, id)
        if (!r || r.outcome === LOOP_STOPPED || r.status !== "proposed") break
        r.updated_at = at(-30)
        await quiet(() => sweepO(m, NOW))                      // promote the dead claim
        if (rec(m, id)?.status !== "failed") break
        rec(m, id)!.updated_at = at(-20)
        const before = Number(rec(m, id)!.attempts ?? 1)
        void quiet(() => sweepO(m, NOW))                       // the next tick re-drives it … and that run dies too
        await until(() => (rec(m, id)?.status === "proposed" && Number(rec(m, id)?.attempts) > before) || rec(m, id)?.outcome === LOOP_STOPPED)
      }
      await until(() => m.tables.self_heal_events.some((h) => h.action === "replay_orchestrator_reaction" && h.outcome === "escalated"))
      check(`RA13 NEGATIVE (RED AT BASE) a reaction that dies on EVERY run is bounded: promoted and re-driven until the ledger's loop cap — it runs at most ${CAP} times — then the receipt is ${LOOP_STOPPED} and the sweep hands it to a person (self_heal_events escalated)`,
        (G.__QH.react[STAGE_FN] ?? 0) === CAP && rec(m, id)?.outcome === LOOP_STOPPED && m.tables.self_heal_events.some((h) => h.action === "replay_orchestrator_reaction" && h.outcome === "escalated"),
        { runs: G.__QH.react[STAGE_FN], rec: rec(m, id), heals: m.tables.self_heal_events.map((h) => h.outcome) })
      G.__QH.mode = {}
    }
  }
  // (f) the KERNEL bus's receipts (kernel.reaction.*, risk COMMUNICATION) — the same promotion, and send recovery leaves them alone.
  {
    const LC = "e0000000-0000-4000-8000-0000000000c1"
    const kernelRow = deadClaim({ id: "a3000000-0000-4000-8000-000000000001", action: "kernel.reaction.contact_created", key: "kernel-reaction-qh-1", minutesOld: 30, risk: "COMMUNICATION", subjectType: "contact", subjectId: C, detail: kernelEnvelope(LC) })
    const sendRow = deadClaim({ id: "a3000000-0000-4000-8000-000000000002", action: "comms.sms.send", key: "comms-sms-qh-1", minutesOld: 30, risk: "COMMUNICATION", subjectType: "contact", subjectId: C, detail: {} })
    const m = mkMem({ agent_action_ledger: [kernelRow, sendRow], lifecycle_events: [{ id: LC, brokerage_id: T1, entity_type: "contact", entity_id: C, metadata: {}, created_at: at(-31) }], outcome_reconciliations: [] })
    G.__QH.mem = m
    const counted = { probe: 0, redispatch: 0, escalate: 0 }
    const res = typeof rl.recoverOutcomeUnknownSends === "function" ? await quiet(() => rl.recoverOutcomeUnknownSends(T1, m, {
      now: NOW,
      probe: async () => { counted.probe++; return { capKey: "sms", probe: { kind: "unavailable", why: "SIMULATED" } } },
      relevance: async () => ({ cancel: null, unreadable: null }),
      redispatch: async () => { counted.redispatch++; return { success: false, providerKey: "SIMULATED" } },
      escalate: async () => { counted.escalate++ },
    })) : null
    const row = (x: Row) => m.tables.agent_action_ledger.find((r) => r.id === x.id)
    check("RA13 NEGATIVE (RED AT BASE) send recovery does NOT take a kernel reaction's dead claim (it carries no send intent — it could only park it as an 'outcome unknown' exception): it stays the reaction replay's, while a real send's dead claim beside it is still promoted to unknown (one owner per receipt)",
      !!res && res.promoted === 1 && row(kernelRow)?.status === "proposed" && row(sendRow)?.status !== "proposed" && counted.redispatch === 0,
      { res: res && { promoted: res.promoted, errors: res.errors }, kernel: row(kernelRow)?.status, send: row(sendRow)?.status, counted })
    const handed: Row[] = []
    const k1 = typeof replay.replayFailedKernelReactions === "function" ? await quiet(() => replay.replayFailedKernelReactions(T1, m, { now: NOW, process: async (p: Row) => { handed.push(p) } })) : null
    const k2 = typeof replay.replayFailedKernelReactions === "function" ? await quiet(() => replay.replayFailedKernelReactions(T1, m, { now: NEXT_TICK, process: async (p: Row) => { handed.push(p) } })) : null
    check("RA13 POSITIVE the kernel reaction's dead claim is promoted failed / died_mid_run by the kernel sweep, and the NEXT tick hands it to the processor once with its ORIGINAL cycle and routing (lifecycle event, contact)",
      k1?.promoted === 1 && row(kernelRow)?.outcome === "died_mid_run" && handed.length === 1 && handed[0].lifecycleEventId === LC && handed[0].contactId === C && handed[0].event === "contact_created",
      { k1: k1 && { promoted: k1.promoted, scanned: k1.scanned }, k2: k2 && { scanned: k2.scanned, skipped: k2.skipped }, handed, row: row(kernelRow) })
  }
  // (g) the lease is longer than any function this app may run.
  {
    const rr = stripComments(src("lib/kernel/kernel-reaction-replay.ts"))
    const lease = Number(/const\s+REACTION_CLAIM_LEASE_MINUTES\s*=\s*(\d+)/.exec(rr)?.[1] ?? NaN)
    const maxDurFinder = (code: string) => [...code.matchAll(/export\s+const\s+maxDuration\s*=\s*(\d+)/g)].map((x) => Number(x[1]))
    const routeFiles = walk(["app"], /\/route\.tsx?$/)
    const durations = routeFiles.flatMap((f) => maxDurFinder(stripComments(readFileSync(f, "utf8"))))
    let vercel: number[] = []
    try { vercel = Object.values((JSON.parse(src("vercel.json") || "{}").functions ?? {}) as Record<string, Row>).map((f) => Number(f?.maxDuration)).filter(Number.isFinite) } catch { vercel = [] }
    const maxSec = Math.max(0, ...durations, ...vercel)
    check(`RA13 POSITIVE the claim lease (${lease} min) is longer than the longest function this app may run (${maxSec} s across ${durations.length} route maxDuration exports + ${vercel.length} vercel.json functions) — a claim past it has no live run left to settle it`,
      Number.isFinite(lease) && durations.length > 0 && lease * 60 > maxSec, { lease, maxSec })
    check("RA13 POSITIVE CONTROL the maxDuration finder reads a code declaration and not a commented one",
      maxDurFinder(stripComments("// export const maxDuration = 9000\nexport const maxDuration = 42")).join() === "42")
  }

  // ════ QZ17 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("QZ17 — the reaper net covers every manager; a failing reaper is seen; diagnose-only domains say why; /api/errors/collect has its caller")
  // (a) coverage
  if (typeof net.reaperCoverage === "function" && Array.isArray(net.REAPER_NET)) {
    const cov = net.reaperCoverage()
    check(`QZ17 POSITIVE every one of the ${cov.totalManagers} managers has a DEDICATED reaper in the net (${cov.coveredManagers.length}/${cov.totalManagers}; predictor-only: ${cov.predictorBackedManagers.join(", ") || "none"}), and the manager roster is still 13 keys`,
      cov.totalManagers === 13 && cov.coveredManagers.length === 13 && cov.predictorBackedManagers.length === 0 && cov.uncoveredManagers.length === 0, cov.predictorBackedManagers)
    const named = ["ads_manager", "data_steward", "recruiting_manager", "compliance_officer"]
    check("QZ17 CONTROL the four managers the round's inventory named as missing each already hold a dedicated entry (a discrepancy in the inventory, recorded — not a gap)",
      named.every((k) => net.REAPER_NET.some((e: Row) => e.manager === k)), named.filter((k) => !net.REAPER_NET.some((e: Row) => e.manager === k)))
    const want: Array<[string, string]> = [["cancelled_tour_unfollowed", "shopping_agent"], ["live_listing_no_mls_number", "listing_concierge"], ["qualified_lead_ownerless", "ai_isa"]]
    const route = stripComments(src("app/api/cron/proactive-intelligence/route.ts"))
    const handWired = (code: string) => /\brunShowingCancellationFollowups\s*\(|\brunMlsNumberReminders\s*\(/.test(code)
    check("QZ17 POSITIVE the three predictor-only managers gain their reaper on the proactive lane (canceled tour → shopping_agent, live listing with no MLS number → listing_concierge, ownerless qualified lead → ai_isa), and the proactive cron no longer hand-wires the two plays the net now runs (one path, with the net's receipt and failure handling)",
      want.every(([d, mgr]) => net.REAPER_NET.some((e: Row) => e.domain === d && e.manager === mgr && e.lane === "proactive")) && !handWired(route) && /\brunReaperNet\s*\(/.test(route),
      { entries: want.map(([d]) => net.REAPER_NET.find((e: Row) => e.domain === d)?.manager ?? null), handWired: handWired(route) })
    check("QZ17 POSITIVE CONTROL the hand-wiring finder sees a live call and not a tombstone naming it",
      handWired(stripComments("await runMlsNumberReminders(b, svc)")) && !handWired(stripComments("// TOMBSTONE: runMlsNumberReminders(b, svc) moved to the net")))
  } else check("[load] lib/intelligence/reaper-net.ts exports REAPER_NET and reaperCoverage", false)

  // (b) the FAILED CRON fault — a reaper that throws — and the AI ISA's reaper, both through runReaperNet itself.
  if (typeof net.runReaperNet === "function" && Array.isArray(net.REAPER_NET)) {
    const L1 = "b0000000-0000-4000-8000-0000000000c1", L2 = "b0000000-0000-4000-8000-0000000000c2", L3 = "b0000000-0000-4000-8000-0000000000c3", L4 = "b0000000-0000-4000-8000-0000000000c4"
    const qual = (lead: string, hoursAgo: number): Row => ({ id: `q-${lead}`, brokerage_id: T1, lead_id: lead, qualification_result: "qualified", qualification_score: 82, qualified_at: new Date(RUN - hoursAgo * 3_600_000).toISOString(), assigned_at: null })
    const m = mkMem({
      ai_isa_qualifications: [qual(L1, 3), qual(L2, 3), qual(L3, 3), qual(L4, 0.2)],
      leads: [
        { id: L1, brokerage_id: T1, agent_id: null, converted_at: null, is_active: true },   // ownerless — the stuck one
        { id: L2, brokerage_id: T1, agent_id: AGENT, converted_at: null, is_active: true },  // owned since
        { id: L3, brokerage_id: T1, agent_id: null, converted_at: at(-60), is_active: true }, // converted since
        { id: L4, brokerage_id: T1, agent_id: null, converted_at: null, is_active: true },   // inside the event-time grace
      ],
    })
    G.__QH.mem = m
    G.__QH.probeThrows = true
    const probe = { domain: "qh_fault_probe", manager: "cron_manager", lane: "proactive", protects: "a fault-injection probe (wave 159 QH guard)",
      run: async () => { if (G.__QH.probeThrows) throw new Error("SIMULATED reaper fault — the sweep threw mid-run"); return { scanned: 1, escalated: 0, reaped: 0 } } }
    const saved = [...net.REAPER_NET]
    const ownerless = saved.find((e: Row) => e.domain === "qualified_lead_ownerless")
    net.REAPER_NET.length = 0
    net.REAPER_NET.push(probe, ...(ownerless ? [ownerless] : []))
    const center = () => typeof ec.composeExceptionCenter === "function"
      ? ec.composeExceptionCenter(m.tables.self_heal_events.map((r) => ({ id: r.id, subject: r.subject, action: r.action, outcome: r.outcome, detail: r.detail, createdAt: r.created_at }))).open
      : []
    try {
      const r1 = await quiet(() => net.runReaperNet(T1, m, { lane: "proactive" }))
      const err1 = m.tables.reaper_runs.filter((r) => r.domain === "qh_fault_probe")
      const open1 = center().filter((o: Row) => o.subject === "reaper:qh_fault_probe")
      check("QZ17 NEGATIVE (RED AT BASE) a reaper that THROWS is not a lost console line: a reaper_runs receipt says why (reaper_error: …) AND the Exception Center shows one open item naming the sweep and what it protects",
        err1.length === 1 && String(err1[0].detail ?? "").startsWith("reaper_error: SIMULATED") && open1.length === 1 && /fault-injection probe/.test(open1[0].reason) && open1[0].flow === "reaper_run_failed",
        { runs: err1.map((r) => r.detail), open: open1, results: r1?.results?.map((x: Row) => [x.domain, x.detail]) })
      const notes1 = m.tables.notifications.filter((n) => n.type === "qualified_lead_unassigned")
      const ownRun1 = m.tables.reaper_runs.find((r) => r.domain === "qualified_lead_ownerless")
      check("QZ17 POSITIVE the AI ISA's reaper (through the net) re-raises the ownerless qualified lead to the brokerage's broker — once — and RE-READS the rest first: the lead owned since, the one converted since and the one still inside the event-time grace hear nothing",
        notes1.length === 1 && notes1[0].entity_id === L1 && notes1[0].user_id === BROKER_USER && ownRun1?.escalated === 1 && ownRun1?.scanned === 1,
        { notes: notes1.map((n) => [n.entity_id, n.user_id]), run: ownRun1 })
      await quiet(() => net.runReaperNet(T1, m, { lane: "proactive" }))
      const open2 = m.tables.self_heal_events.filter((r) => r.subject === "reaper:qh_fault_probe" && r.outcome === "escalated")
      const notes2 = m.tables.notifications.filter((n) => n.type === "qualified_lead_unassigned")
      check("QZ17 NEGATIVE (RED AT BASE) the same tick repeated: a reaper still failing adds its receipt but opens NO second item, and the same lead is NOT re-notified the same day (the escalation's own once-a-day dedup bounds the reaper)",
        m.tables.reaper_runs.filter((r) => r.domain === "qh_fault_probe").length === 2 && open2.length === 1 && notes2.length === 1 && !!ownerless,
        { runs: m.tables.reaper_runs.filter((r) => r.domain === "qh_fault_probe").length, opened: open2.length, notes: notes2.length })
      G.__QH.probeThrows = false
      await quiet(() => net.runReaperNet(T1, m, { lane: "proactive" }))
      const closed = m.tables.self_heal_events.filter((r) => r.subject === "reaper:qh_fault_probe" && r.outcome === "resolved")
      check("QZ17 POSITIVE the sweep's next CLEAN run closes the item (an appended 'resolved' row — append-only), so the Exception Center no longer shows it open",
        closed.length === 1 && center().filter((o: Row) => o.subject === "reaper:qh_fault_probe").length === 0, { closed: closed.length, open: center() })
      // a refused read is a failure, never "nothing ownerless"
      G.__QH.fail = { ai_isa_qualifications: true }
      await quiet(() => net.runReaperNet(T1, m, { lane: "proactive" }))
      G.__QH.fail = {}
      const refusedRun = m.tables.reaper_runs.filter((r) => r.domain === "qualified_lead_ownerless").pop()
      check("QZ17 NEGATIVE (RED AT BASE) a REFUSED qualification read is not 'nothing ownerless': the AI ISA's reaper throws, the net records reaper_error and opens the item for it",
        String(refusedRun?.detail ?? "").startsWith("reaper_error: qualified leads could not be read") && m.tables.self_heal_events.some((r) => r.subject === "reaper:qualified_lead_ownerless" && r.outcome === "escalated"),
        refusedRun)
    } finally {
      net.REAPER_NET.length = 0
      net.REAPER_NET.push(...saved)
      G.__QH.fail = {}
    }
  } else check("[load] lib/intelligence/reaper-net.ts exports runReaperNet", false)
  // the escalation's own dedup read, refused: nobody is re-notified blind
  if (typeof ue.escalateUnassignedQualifiedLead === "function") {
    const m = mkMem({})
    G.__QH.mem = m
    G.__QH.staff = 0
    G.__QH.fail = { notifications: true }
    const r = await quiet(() => ue.escalateUnassignedQualifiedLead(m, { leadId: "b0000000-0000-4000-8000-0000000000d1", brokerageId: T1, nowMs: RUN }))
    G.__QH.fail = {}
    check("QZ17 NEGATIVE (RED AT BASE) a REFUSED once-a-day dedup read is not 'no alert today': nobody is notified blind — not the broker, not platform staff",
      r?.escalated === false && G.__QH.staff === 0 && /dedup read refused/.test(String(r?.reason ?? "")), { r, staff: G.__QH.staff })
  } else check("[load] lib/lead-assignment/unassigned-escalation.ts exports escalateUnassignedQualifiedLead", false)

  // (c) diagnose-only domains carry their recorded reason
  if (sh.DOMAIN_PLAYBOOKS && sh.SELF_HEAL_PLAYBOOKS && sh.DETECTOR_DOMAIN && typeof sh.troubleshootIncident === "function") {
    const derived = Object.entries(sh.DOMAIN_PLAYBOOKS as Record<string, string[]>).filter(([, ks]) => ks.every((k) => !sh.SELF_HEAL_PLAYBOOKS[k].acts)).map(([d]) => d).sort()
    const reasonKeys = (code: string): string[] => {
      const block = /const\s+DIAGNOSE_ONLY_REASONS\b[^=]*=\s*\{([\s\S]*?)\n\}/.exec(code)?.[1] ?? ""
      return [...block.matchAll(/^\s*([a-z_]+)\s*:\s*["'`]/gm)].map((x) => x[1]).sort()
    }
    const keys = reasonKeys(stripComments(src("lib/kernel/self-healing.ts")))
    check(`QZ17 POSITIVE every diagnose-only domain (derived from the playbook library: ${derived.join(", ")}) has a RECORDED reason, and no reason is stale (written for a domain that acts) — ${keys.length} reasons`,
      derived.length > 0 && keys.join() === derived.join(), { derived, keys })
    check("QZ17 POSITIVE CONTROL the reason parser reads a code block (not a commented key) and the comparison flags a missing domain",
      reasonKeys(stripComments("const DIAGNOSE_ONLY_REASONS: X = {\n  portal: \"a\",\n  // direct_mail: \"b\",\n  transactions: \"c\",\n}")).join() === "portal,transactions"
        && ["portal", "transactions"].join() !== ["direct_mail", "portal", "transactions"].join())
    const UNREADABLE = { diagnosisCapUsd: 0, providerResearchCapUsd: 0, lawRuleResearchCapUsd: 0, lawRuleResearchMaxCalls: 0, maxAttemptsPerDay: 0, allowedRemediationClasses: [], autoFixMinConfidence: 1, readable: false, source: { tenant: "unreadable", ceiling: "unreadable" }, clamped: [], ignored: [], note: "SIMULATED unreadable policy" }
    const OPEN = { diagnosisCapUsd: 0.05, providerResearchCapUsd: 0.06, lawRuleResearchCapUsd: 0.1, lawRuleResearchMaxCalls: 6, maxAttemptsPerDay: 2, allowedRemediationClasses: null, autoFixMinConfidence: 0.5, readable: true, source: { tenant: "default", ceiling: "default" }, clamped: [], ignored: [], note: null }
    const inc = (detector: string, n: number): Row => ({ detector, class: "data_conflict", brokerageId: T1, subjectKey: `qh:${detector}:${n}`, subjectId: null, subjectType: "os_health_subject", summary: `${detector} — 3 items need attention`, idempotent: false, evidence: { count: 3 } })
    const deps = (policy: Row) => ({ policy, emit: async () => ({ error: null }), notify: async () => {}, propose: async () => ({ id: null, error: "SIMULATED" }) })
    const tails: Record<string, string> = {}
    for (const d of derived) {
      const detector = Object.keys(sh.DETECTOR_DOMAIN).find((k) => sh.DETECTOR_DOMAIN[k] === d)
      if (!detector) { tails[d] = "(no detector maps to it)"; continue }
      const m = mkMem({})
      G.__QH.mem = m
      const t = await quiet(() => sh.troubleshootIncident(m, inc(detector, 1), { playbookAttempts24h: 0, cycle: "qh1", attempt: 1 }, deps(UNREADABLE)))
      const reason = String(t?.reason ?? "")
      tails[d] = reason.includes("diagnose-only domain: ") ? reason.slice(reason.indexOf("diagnose-only domain: ") + 22) : ""
    }
    const distinct = new Set(Object.values(tails).filter((x) => x.length >= 60))
    check(`QZ17 NEGATIVE (RED AT BASE) no diagnose-only escalation is left reason-less: driven through troubleshootIncident for each of the ${derived.length} domains, every escalation carries its domain's recorded reason (a distinct one each)`,
      derived.length > 0 && distinct.size === derived.length, Object.fromEntries(Object.entries(tails).map(([k, v]) => [k, v.slice(0, 60)])))
    {
      const m = mkMem({})
      G.__QH.mem = m
      const t = await quiet(() => sh.troubleshootIncident(m, inc("failed_webhooks", 2), { playbookAttempts24h: 0, cycle: "qh2", attempt: 1 }, deps(UNREADABLE)))
      check("QZ17 CONTROL an ACTING domain's escalation (webhooks) carries no diagnose-only reason — the reason rides only the domains that never act",
        t?.kind === "escalate" && !String(t?.reason ?? "").includes("diagnose-only domain"), t?.reason)
    }
    {
      const m = mkMem({})
      G.__QH.mem = m
      const t = typeof sh.runDeclaredPlaybook === "function" ? await quiet(() => sh.runDeclaredPlaybook(m, inc("direct_mail_returns", 3), { playbook: "read_only_diagnosis" }, { playbookAttempts24h: 0, cycle: "qh3", attempt: 1 }, deps(OPEN))) : null
      const row = m.tables.self_heal_events.find((r) => r.action === "os_health_playbook:read_only_diagnosis")
      const open = typeof ec.composeExceptionCenter === "function" ? ec.composeExceptionCenter(m.tables.self_heal_events.map((r) => ({ id: r.id, subject: r.subject, action: r.action, outcome: r.outcome, detail: r.detail, createdAt: r.created_at }))).open : []
      check("QZ17 POSITIVE a hand-off run in a diagnose-only domain (direct mail, read-only diagnosis) lands its Exception Center row WITH the recorded reason, and the center shows that reason to the person — not 'the OS declined' with no why",
        t?.kind === "playbook" && row?.outcome === "escalated" && /^diagnose-only domain: .{60,}/.test(String(row?.detail?.reason ?? "")) && open.length === 1 && open[0].reason === row?.detail?.reason,
        { kind: t?.kind, reason: row?.detail?.reason, open: open.map((o: Row) => o.reason) })
    }
  } else check("[load] lib/kernel/self-healing.ts exports DOMAIN_PLAYBOOKS, SELF_HEAL_PLAYBOOKS, DETECTOR_DOMAIN and troubleshootIncident", false)

  // (d) POST /api/errors/collect — the session path's in-tree caller
  {
    const boundaries = ["app/error.tsx", "app/global-error.tsx", "app/dashboard/error.tsx", "app/dashboard/agent/error.tsx", "app/settings/error.tsx", "app/crm/contacts/[contactId]/error.tsx"]
    const calls = (code: string) => /\breportBoundaryError\s*\(/.test(code)
    const wired = boundaries.filter((f) => calls(stripComments(src(f))))
    const literalCallers = walk(["app", "lib", "components", "hooks"]).filter((f) => !f.includes("app/api/errors/collect/"))
      .filter((f) => /["'`]\/api\/errors\/collect["'`]/.test(blankComments(readFileSync(f, "utf8"), { jsx: f.endsWith(".tsx") })))
    check(`QZ17 POSITIVE /api/errors/collect has an in-tree caller (${literalCallers.map((f) => relative(ROOT, f)).join(", ") || "none"}) and every client error boundary reaches it (${wired.length}/${boundaries.length})`,
      literalCallers.length >= 1 && wired.length === boundaries.length, { missing: boundaries.filter((f) => !wired.includes(f)) })
    check("QZ17 POSITIVE CONTROL the boundary finder sees a call and not a comment naming it",
      calls(stripComments("useEffect(() => { reportBoundaryError(\"root\", error) }, [error])")) && !calls(stripComments("// reportBoundaryError(\"root\", error)")))
    const seen: Array<{ url: string; init: Row }> = []
    const fire = (boundary: string, err: unknown): boolean => {
      if (typeof cls.reportBoundaryError !== "function") return false
      const prevWin = G.window, prevFetch = G.fetch
      G.window = { location: { pathname: "/dashboard/agent" } }
      G.fetch = (url: string, init: Row) => { seen.push({ url: String(url), init }); return Promise.resolve(new Response("{}", { status: 200 })) }
      try { return cls.reportBoundaryError(boundary, err) } finally { G.window = prevWin; G.fetch = prevFetch; if (prevWin === undefined) delete G.window }
    }
    const boom = new Error("SIMULATED client render failure in a widget")
    const sent = fire("agent_dashboard", boom)
    const again = fire("agent_dashboard", boom)
    const serverSide = fire("agent_dashboard", Object.assign(new Error("server render failed"), { digest: "123456789" }))
    const body = seen[0] ? JSON.parse(String(seen[0].init.body)) : null
    check("QZ17 NEGATIVE (RED AT BASE) the boundary reports a CLIENT-only error ONCE (a re-render of the same error is not a second report) and never one that carries a digest (the server already filed that one, instrumentation.ts onRequestError); the report names NO tenant",
      sent === true && again === false && serverSide === false && seen.length === 1 && seen[0].url === "/api/errors/collect" && seen[0].init.method === "POST"
        && body?.workflowName === "client_error_boundary:agent_dashboard" && !("brokerageId" in (body ?? {})) && !("agentId" in (body ?? {})),
      { sent, again, serverSide, seen: seen.map((s) => s.url), body })
    if (typeof route.POST === "function" && seen[0]) {
      const m = mkMem({})
      G.__QH.mem = m
      G.__QH.collected = []
      G.__QH.user = { id: AGENT_USER, brokerage_id: T1, agent_id: AGENT }
      const res = await quiet(() => route.POST(new Request(`https://app.example.test${seen[0].url}`, seen[0].init as RequestInit) as any))
      const filed = G.__QH.collected[0]
      check("QZ17 POSITIVE the report the boundary sent, driven through POST /api/errors/collect under the signed-in seat, is filed under the SESSION's tenant and agent (200)",
        res?.status === 200 && G.__QH.collected.length === 1 && filed?.brokerageId === T1 && filed?.agentId === AGENT && filed?.workflowName === "client_error_boundary:agent_dashboard",
        { status: res?.status, filed })
      const forged = { ...(body ?? {}), brokerageId: T2 }
      const res2 = await quiet(() => route.POST(new Request("https://app.example.test/api/errors/collect", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(forged) }) as any))
      G.__QH.user = null
      const res3 = await quiet(() => route.POST(new Request(`https://app.example.test${seen[0].url}`, seen[0].init as RequestInit) as any))
      check("QZ17 CONTROL the same door refuses a body naming ANOTHER tenant (403) and a signed-out visitor (401) — nothing more is filed",
        res2?.status === 403 && res3?.status === 401 && G.__QH.collected.length === 1, { forged: res2?.status, anonymous: res3?.status, filed: G.__QH.collected.length })
    } else check("QZ17 POSITIVE the boundary's report reaches POST /api/errors/collect", false, { route: typeof route.POST, sent: seen.length })
  }

  // (e) the directive's fault list → the survivors that recover each class
  {
    type Fault = { fault: string; cls: string; survivors: Array<[string, RegExp]>; guards: string[]; evidence: string }
    const FAULTS: Fault[] = [
      { fault: "failed cron", cls: "a scheduled sweep throws mid-run", survivors: [["lib/intelligence/reaper-net.ts", /async function recordReaperFailure\(/], ["lib/kernel/os-health.ts", /stalled_completions|crons/]], guards: ["test:wave159-qh", "test:reaper-net", "test:os-health"], evidence: "DRIVEN HERE (runReaperNet + fault probe)" },
      { fault: "orphaned receipts", cls: "a claim with no settle (process died) / a send with no answer", survivors: [["lib/kernel/kernel-reaction-replay.ts", /async function promoteDiedReactionClaims\(/], ["lib/outcomes/reconciliation-ledger.ts", /export async function recoverOutcomeUnknownSends\(/]], guards: ["test:wave159-qh", "test:send-recovery", "test:kernel-reaction-replay"], evidence: "DRIVEN HERE (reactions) + test:send-recovery (sends)" },
      { fault: "stale grants", cls: "an authority that outlived its window", survivors: [["lib/platform/impersonation.ts", /export function isSessionActive\(/], ["lib/did/speech-route.ts", /export async function checkTwinGrant\(/]], guards: ["test:impersonation", "test:wave159-zb"], evidence: "PROVEN ELSEWHERE" },
      { fault: "lost webhook", cls: "an inbound write refused, parked, replayed / an outbound delivery dead", survivors: [["lib/kernel/ingress-reconciliation.ts", /export async function runIngressReconciliation\(/], ["lib/platform/tenant-webhooks.ts", /export async function drainTenantWebhookDeliveries\(/]], guards: ["test:wave159-zb", "test:healing-policy"], evidence: "PROVEN ELSEWHERE" },
      { fault: "partial writes", cls: "half a cross-surface flow landed", survivors: [["lib/kernel/self-heal-ledger.ts", /export const FLOW_CONTRACTS\b/], ["lib/kernel/flow-integrity.ts", /classifyFlowRemediation/]], guards: ["test:doc-kernel"], evidence: "PROVEN ELSEWHERE" },
      { fault: "stuck video", cls: "a render that stalls or fails", survivors: [["lib/intelligence/reaper-net.ts", /domain:\s*"stale_video_workflows"/], ["lib/kernel/self-healing.ts", /re_render:/]], guards: ["test:reaper-net", "test:self-healing"], evidence: "PROVEN ELSEWHERE" },
      { fault: "finance reconciliation", cls: "the books disagree (diagnose-only: Finance acts)", survivors: [["lib/kernel/self-healing.ts", /DIAGNOSE_ONLY_REASONS[\s\S]*accounting_sync:/], ["lib/kernel/os-health.ts", /FINANCIAL_WRITER_HALTS_POLICY_KEY/]], guards: ["test:wave159-qh", "test:os-health", "test:settlement-reconciliation"], evidence: "DRIVEN HERE (reason) + test:os-health (halt)" },
      { fault: "duplicate provider outcomes", cls: "the same outcome delivered twice", survivors: [["lib/kernel/action-ledger.ts", /async function rereadWinner\(/], ["lib/outcomes/reconciliation-ledger.ts", /export async function settleUnknownActions\(/]], guards: ["test:send-recovery", "test:wave159-zb", "test:outcome-reconciliation"], evidence: "PROVEN ELSEWHERE" },
      { fault: "invalid membership", cls: "a seat whose domain records are incomplete or crossed", survivors: [["lib/kernel/users.ts", /export async function repairIncompleteAccountSetup\(/]], guards: ["test:tenant-readiness", "test:seat-user-convergence", "test:team-membership"], evidence: "PROVEN ELSEWHERE" },
      { fault: "failed website provision", cls: "a tenant baseline default never landed", survivors: [["lib/kernel/tenant-operating-baseline.ts", /export async function initializeTenantOperatingBaseline\(/]], guards: ["test:tenant-readiness"], evidence: "PROVEN ELSEWHERE" },
      { fault: "billing", cls: "billing drift / a payment event that could not be recorded (never re-charged)", survivors: [["lib/kernel/self-healing.ts", /billing_drift:\s*"accounting_sync"/], ["lib/kernel/self-heal-ledger.ts", /stripe_vendor_event_orphan:/]], guards: ["test:wave159-qh", "test:wave159-zb", "test:os-health"], evidence: "DRIVEN HERE (reason) + test:wave159-zb (vendor events)" },
      { fault: "newsletter", cls: "a send pass interrupted (per-recipient already-sent check + the send ledger's intent key)", survivors: [["app/api/cron/publish-newsletters/route.ts", /\.from\("newsletter_sends"\)/], ["lib/providers/dispatch.ts", /function ledgerContextFor\(/]], guards: ["test:wave159-zn", "test:content-distribution"], evidence: "PROVEN ELSEWHERE (see BLIND SPOTS)" },
    ]
    const DIRECTIVE = ["failed cron", "orphaned receipts", "stale grants", "lost webhook", "partial writes", "stuck video", "finance reconciliation", "duplicate provider outcomes", "invalid membership", "failed website provision", "billing", "newsletter"]
    const scripts = (() => { try { return JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")).scripts ?? {} } catch { return {} } })() as Record<string, string>
    const broken: string[] = []
    for (const f of FAULTS) {
      for (const [file, needle] of f.survivors) if (!needle.test(stripComments(src(file)))) broken.push(`${f.fault}: ${file} ${needle}`)
      for (const g of f.guards) if (!scripts[g]) broken.push(`${f.fault}: no package.json script ${g}`)
    }
    for (const f of FAULTS) OUT(`  · ${f.fault.padEnd(28)} ${f.cls} → ${f.survivors.map(([p]) => p).join(" + ")} · ${f.evidence} · ${f.guards.join(", ")}`)
    check(`QZ17 POSITIVE the directive's fault list maps COMPLETELY onto recovering survivors (${FAULTS.length}/${DIRECTIVE.length} classes, each survivor present in code and each proof a registered script)`,
      DIRECTIVE.every((d) => FAULTS.some((f) => f.fault === d)) && FAULTS.length === DIRECTIVE.length && broken.length === 0, broken)
    check("QZ17 POSITIVE CONTROL the survivor finder reads code and not a tombstone naming it",
      /async function recordReaperFailure\(/.test(stripComments("async function recordReaperFailure(a) {}")) && !/async function recordReaperFailure\(/.test(stripComments("// async function recordReaperFailure(a) {}")))
  }

  OUT(`\n${passed} passed, ${failed} failed`)
  OUT(failed === 0 ? "WAVE159_QH_PASS" : "WAVE159_QH_FAIL")
  if (fails.length) OUT(`FAILURES:\n${fails.map((f) => `  - ${f}`).join("\n")}`)
  OUT(`BLIND SPOTS:
  · RA13 a death is simulated as a reaction that never settles (its promise never resolves) and an abandoned sweep; a run that is
    still ALIVE past the 15-minute lease (a function with no time limit) would race the re-drive — no route here exceeds 600 s.
  · RA13 the kernel re-drive is handed to a COUNTED processor (processKernelEvent itself is proven by test:kernel-reaction-replay);
    the orchestrator re-drive runs the real dispatch and ledger with a counted reaction body.
  · RA13 a dead claim older than the 48-hour lookback is promoted (shown failed, never "in flight") but not re-driven — it is left
    to a person (os-health ledger_loop_stops / event_backlog), as the sweeps already did for failed receipts.
  · QZ17 the failed-cron proof injects ONE probe entry into the real runner; the two plays moved onto the net
    (cancelled_tour_unfollowed, live_listing_no_mls_number) are driven by their own guards (test:mls-number-reminder and the
    showing-cancellation follow-up proof), not re-driven here.
  · QZ17 the AI ISA reaper re-reads leads.agent_id / converted_at / is_active only; a lead handed to the ISA's own owner field
    (leads.ai_isa_owner / assigned_owner) without an agent is still treated as ownerless.
  · QZ17 the boundary reporter is driven in-process with a stubbed window and fetch; a browser that blocks keepalive requests,
    or a signed-out page, files nothing (the door answers 401 and the reporter swallows it).
  · QZ17 the newsletter row is mapped, not driven: app/api/cron/publish-newsletters/route.ts's already-sent pre-check reads
    { data } only and falls through on a refusal; the send ledger's intent key is the backstop (routed to its owner, report).
  · the fault map proves each survivor EXISTS in code and each named proof is a registered script — it does not re-run them.`)
}

function walk(dirs: string[], re: RegExp = /\.(ts|tsx)$/): string[] {
  const out: string[] = []
  const go = (d: string) => {
    let names: string[] = []
    try { names = readdirSync(d) } catch { return }
    for (const n of names) {
      if (n === "node_modules" || n.startsWith(".")) continue
      const p = join(d, n)
      let st
      try { st = statSync(p) } catch { continue }
      if (st.isDirectory()) go(p)
      else if (re.test(p)) out.push(p)
    }
  }
  for (const d of dirs) go(join(ROOT, d))
  return out
}

main().then(() => process.exit(failed === 0 ? 0 : 1)).catch((e) => { OUT(String((e as Error)?.stack ?? e).slice(0, 1500)); OUT(`\n${passed} passed, ${failed + 1} failed`); OUT("WAVE159_QH_FAIL"); process.exit(1) })
