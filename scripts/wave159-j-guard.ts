#!/usr/bin/env tsx
/**
 * scripts/wave159-j-guard.ts — WAVE 159 · LANE 159J: the OS domain graph, the owner-ruling matrix, per-manager execution
 * coverage, and the DRIVEN negative controls of gate G159-20 / owner canary 60.
 *
 * DRIVES THE REAL CODE over the in-memory PostgREST (scripts/in-memory-supabase.ts), loaded from W159J_ROOT (default: this tree),
 * so the same file run against the pre-fix tree shows which controls were red there:
 *   NC1  crash mid-send → provider reconciliation, never a blind retry (a timeout settles `unknown` and is never re-run; an
 *        accepted probe reconciles with no second call; an email no provider can prove is an exception, not a re-send;
 *        POSITIVE CONTROL: a send the provider proves it never accepted is re-sent ONCE on the same key).
 *  NC2  the 2.5 s fast path cannot later double-send (the late answer to an answered person is stale; the fast path's send and
 *        the late path's send share one ledger key, so the late one replays; the budget is 2 500 ms).
 *  NC3  an ownership transfer or a deactivated seat invalidates a STALE persisted send (held send released later; crash
 *        intent re-dispatched by the recovery net) — nothing is sent, the hold is CLOSED superseded / the intent CANCELLED in
 *        words; an unreadable seat read fails closed; POSITIVE CONTROL: a sender who still stands is released / re-sent once.
 *        (The approver's own revocation: approve + release run in ONE call after a fresh requireApprover — source-checked.)
 *  NC4  a pending obligation does not disappear because the late model returned no action (a FAILED fallback + no usable late
 *        option re-arbitrates; POSITIVE CONTROL: a fallback that went + no option stays stale_refused).
 *  NC5  a replay or race across two workers cannot duplicate an outbound call, an order or a payment (concurrent claims on one
 *        key run the executor once — COMMUNICATION and FINANCIAL; two concurrent recovery passes re-send once).
 *  C60  owner canary 60 — every COMPLETED action this guard produced carries owner, arbiter, sink, readback, retry and audit.
 * And reads (comment-stripped, CLAUDE.md §2) the registry and the two documents this lane writes:
 *   OC-12 — tours / route optimization and the tour recap / buyer-search story belong to shopping_agent (with a specimen);
 *   the 13 tenant managers (recruiting_manager included) and platform_sentinel kept out of MANAGERS;
 *   docs/architecture/WAVE159-OS-DOMAIN-GRAPH.md — the chain in order, ONE valid manager per action, every cited symbol real;
 *   per-manager coverage — each exemplar is that manager's domain and loop-complete (Next ✓ Recovery ✓) in the generated census;
 *   docs/operations/WAVE159-OWNER-RULING-MATRIX.md — OC-1..OC-31 once each, every cited symbol real, every test key registered,
 *   the evidence vocabulary only, and a row with no source never reads PASS.
 *
 * Stubbed with registerHooks (never a product edit): server-only, next/cache, next/headers, lib/supabase/service + server (the
 * in-memory client). Providers are SIMULATED and COUNTED (a fake Twilio log, `fetch` refused); no model, no network, no live DB.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-j-guard.ts
 * Red at base:  W159J_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-j-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159J_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) && !statSync(p).isDirectory() ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__J = { svc: () => { throw new Error("no world bound") } }
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__J.svc() }",
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__J.svc() }; export async function createServerClient(){ return globalThis.__J.svc() }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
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
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    const path = String(r.url ?? "").split("?")[0]
    const rep = Object.keys(REPLACE).find((k) => path === realUrl(k))
    if (rep) return { url: dataUrl(REPLACE[rep]), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => {
  try { return await import(pathToFileURL(join(ROOT, p)).href) }
  catch (e) { const err = String((e as Error)?.message ?? e).slice(0, 400); check(`module loads: ${p}`, false, err); return {} }
}
// Type-level only: a callback that returns `any` (a dynamically imported module) inferred T as unknown through `() => Promise<T>`.
const quiet = async <T,>(fn: () => Promise<T> | T): Promise<Awaited<T>> => { const o = { e: console.error, w: console.warn, l: console.log, i: console.info }; console.error = console.warn = console.log = console.info = () => {}; try { return await fn() } finally { console.error = o.e; console.warn = o.w; console.log = o.l; console.info = o.i } }
const tick = () => new Promise((r) => setTimeout(r, 15))

// ── fixed ids ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const B1 = id("1", 1), B2 = id("1", 2)
const U_AG1 = id("a", 1), U_AG2 = id("a", 2), U_APP = id("a", 3)
const AG1 = id("c", 1), AG2 = id("c", 2)
const C1 = id("e", 1)
const MIN = 60_000
const PHONE = "+15555550159"

async function main() {
  const D = await load("lib/providers/dispatch.ts")
  const L = await load("lib/kernel/action-ledger.ts")
  const RL = await load("lib/outcomes/reconciliation-ledger.ts")
  const ARB = await load("lib/ai-isa/followup-arbiter.ts")
  const REG = await load("lib/kernel/manager-registry.ts")
  const MANAGER_KEYS = new Set(Object.keys(REG.MANAGERS ?? {}))

  // ── the in-memory world (the over-touch cap counts with `{ count, head }`, which the plain client lacks) ──────────────────
  const agentsSeed = (o: { ag1Active?: boolean } = {}): Row[] => [
    { id: AG1, user_id: U_AG1, brokerage_id: B1, is_active: o.ag1Active ?? true, first_name: "Avery" },
    { id: AG2, user_id: U_AG2, brokerage_id: B1, is_active: true, first_name: "Blake" },
  ]
  const contactSeed = (owner: string = AG1): Row[] => [{ id: C1, brokerage_id: B1, first_name: "Riley", phone: PHONE, email: "riley@example.test", tcpa_consent: true, dnc_status: false, state: "FL", agent_id: owner }]
  const world = (seed: Record<string, Row[]>, refuseTable?: string): MemClient => {
    const w = memSupabase({ agent_action_ledger: [], outcome_reconciliations: [], messages: [], self_heal_events: [], email_suppressions: [], deconflict_suppression_log: [], isa_outreach_log: [], ...seed },
      { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
    const refusal = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
    const chain: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? (res: (v: unknown) => unknown) => res(refusal) : k === "maybeSingle" || k === "single" ? async () => refusal : () => chain), apply: () => chain })
    const proxy = new Proxy(w as any, { get(t, p) {
      if (p !== "from") return t[p]
      return (table: string) => {
        if (refuseTable && table === refuseTable) return chain
        const b = t.from(table); let cnt: { head: boolean } | null = null
        const sel = b.select; b.select = (c?: string, o?: { count?: string; head?: boolean }) => { if (o?.count) cnt = { head: !!o.head }; return sel.call(b, c) }
        const then = b.then; b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => then.call(b, (r: { data: unknown; error: unknown }) => res(cnt ? { ...r, count: Array.isArray(r.data) ? r.data.length : 0, data: cnt.head ? null : r.data } : r), rej)
        return b
      }
    } })
    G.__J.svc = () => proxy
    return proxy as MemClient
  }
  const ledgerRows = (w: MemClient) => ((w as any).tables.agent_action_ledger ?? []) as Row[]
  const gov = (r: Row | undefined) => (r?.detail?.governance ?? {}) as Row
  const completed: Array<{ label: string; w: MemClient; row: Row }> = []

  // SIMULATED providers: fetch is refused (no network) and every attempt is counted; a fake Twilio message log for recovery.
  const prevFetch = G.fetch
  let fetches = 0
  G.fetch = async () => { fetches++; throw new Error("no network in wave159-j (SIMULATED provider)") }
  const twilio = {
    log: [] as Array<{ sid: string; to: string; body: string; date_created: string }>, calls: 0,
    send(to: string, body: string) { this.calls++; const sid = `SM${randomUUID().replace(/-/g, "").slice(0, 32)}`; this.log.push({ sid, to, body, date_created: new Date().toUTCString() }); return sid },
    list(to: string) { return { ok: true, status: 200, data: { messages: this.log.filter((m) => m.to === to).slice().reverse() }, error: null } },
    reset() { this.log = []; this.calls = 0 },
  }
  let sendgridCalls = 0
  const hooks = { settle: (r: Row) => L.settleDispatchResult(r, 0.0079), replay: L.replayDispatchResult }
  const ACTION: Record<string, string> = { sms: "comms.sms.send", email: "comms.email.send" }
  const ctxFor = (kind: "sms" | "email", p: Row) => D.intentLedgerContext(ACTION[kind], kind, p, p.to, kind, kind === "sms" ? { to: p.to, message: p.message } : { to: p.to, subject: p.subject, html: p.html })
  const providerCall = (kind: "sms" | "email", p: Row) => kind === "sms" ? { success: true, providerKey: "twilio", messageId: twilio.send(p.to, p.message) } : (sendgridCalls++, { success: true, providerKey: "sendgrid", messageId: `sg-${randomUUID().slice(0, 8)}` })
  const send = (w: MemClient, kind: "sms" | "email", p: Row) => { const ctx = ctxFor(kind, p); return L.withActionLedger(ctx, async () => providerCall(kind, p), hooks, { client: w }) }
  const defaults = (w: MemClient) => { for (const r of ledgerRows(w)) { if (!r.updated_at) r.updated_at = r.created_at; if (r.attempts == null) r.attempts = 1 } }
  const sendAndDie = async (w: MemClient, kind: "sms" | "email", p: Row, providerFirst: boolean) => {
    const ctx = ctxFor(kind, p)
    void L.withActionLedger(ctx, async () => { if (providerFirst) providerCall(kind, p); return new Promise<never>(() => {}) }, hooks, { client: w })
    await tick(); defaults(w)
    return ctx
  }
  let redispatches = 0
  const recoverDeps = (w: MemClient, now: Date, extra: Row = {}) => ({
    now,
    probe: async (row: Row) => {
      const replay = row.detail?.send_intent?.replay
      if (row.channel === "sms") return { capKey: "twilio_sms", probe: RL.twilioListVerdict(twilio.list(replay.params.to), row.created_at, replay.params.message) }
      return { capKey: "sendgrid_email", probe: { kind: "indeterminate", why: "no provider status query proves an email was or was not accepted" } }
    },
    redispatch: async (replay: Row, key: string) => { redispatches++; return send(w, replay.kind, { ...replay.params, ledger: { ...replay.ledger, idempotencyKey: key } }) },
    escalate: async () => {},
    ...extra,
  })
  const recover = (w: MemClient, now: Date, extra: Row = {}) => RL.recoverOutcomeUnknownSends(B1, w, recoverDeps(w, now, extra))
  const later = (ms: number) => new Date(Date.now() + ms)
  const smsParams = (over: Row = {}): Row => ({ brokerageId: B1, systemSource: "ai_isa", contactId: C1, to: PHONE, message: `Riley — the Saturday showing moved to 1pm (${randomUUID().slice(0, 6)})`, ...over })
  const emailParams = (over: Row = {}): Row => ({ brokerageId: B1, systemSource: "ai_isa", contactId: C1, to: "riley@example.test", subject: "Your Saturday showings", html: "<p>Two homes on Saturday.</p>", ...over })

  // ══ NC1 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("NC1 · crash mid-send → provider reconciliation, never a blind retry")
  {
    const w = world({ contacts: contactSeed(), agents: agentsSeed() })
    let runs = 0
    const ctx = ctxFor("sms", smsParams({ ledger: { idempotencyKey: `w159j-timeout-${randomUUID()}` } }))
    await quiet(() => L.withActionLedger(ctx, async () => { runs++; throw new Error("ETIMEDOUT connecting to the provider") }, hooks, { client: w }).catch(() => null))
    const row = ledgerRows(w).find((r) => r.idempotency_key === ctx.idempotencyKey)
    check("NC1 · a provider TIMEOUT settles the claim `unknown` (never failed, never delivered)", row?.status === "unknown", row?.status)
    const again = await quiet(() => L.withActionLedger(ctx, async () => { runs++; return { success: true, providerKey: "twilio", messageId: "SMx" } }, hooks, { client: w }))
    check("NC1 · a caller retry of the SAME intent does not run the provider again (replay of an unknown outcome)", runs === 1 && (again as Row)?.success === false && D.isOutcomePendingRecovery(again), JSON.stringify(again))

    twilio.reset(); redispatches = 0
    const w2 = world({ contacts: contactSeed(), agents: agentsSeed() })
    const p = smsParams()
    await sendAndDie(w2, "sms", p, true)
    const r = await quiet(() => recover(w2, later(20 * MIN)))
    check("NC1 · ACCEPTED before the DB write: the recovery net finds the provider's own record → reconciled, 0 re-dispatch, ONE delivery", r.reconciled === 1 && r.retried === 0 && redispatches === 0 && twilio.calls === 1, JSON.stringify(r))
    const rec = ledgerRows(w2)[0]
    if (rec?.status === "executed") completed.push({ label: "NC1 reconciled send", w: w2, row: rec })

    redispatches = 0; sendgridCalls = 0
    const w3 = world({ contacts: contactSeed(), agents: agentsSeed() })
    await sendAndDie(w3, "email", emailParams(), false)
    const r3 = await quiet(() => recover(w3, later(20 * MIN)))
    check("NC1 · an email no provider query can settle → a visible EXCEPTION, never a blind re-send (0 re-dispatch, 0 provider calls)", r3.exceptions === 1 && r3.retried === 0 && redispatches === 0 && sendgridCalls === 0, JSON.stringify(r3))

    twilio.reset(); redispatches = 0
    const w4 = world({ contacts: contactSeed(), agents: agentsSeed() })
    const p4 = smsParams()
    await sendAndDie(w4, "sms", p4, false)
    const r4 = await quiet(() => recover(w4, later(20 * MIN)))
    check("NC1 POSITIVE CONTROL · the provider PROVES it never accepted → re-sent ONCE on the same key (the net is not inert)", r4.promoted === 1 && r4.retried === 1 && redispatches === 1 && twilio.calls === 1 && ledgerRows(w4).length === 1, JSON.stringify(r4))
    const r4b = await quiet(() => recover(w4, later(60 * MIN)))
    check("NC1 · a later pass sends nothing more", r4b.retried === 0 && twilio.calls === 1)
    if (ledgerRows(w4)[0]?.status === "executed") completed.push({ label: "NC1 recovered send", w: w4, row: ledgerRows(w4)[0] })
  }

  // ══ NC2 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("NC2 · the 2.5 s fast path cannot later double-send")
  {
    check("NC2 · the interactive budget is 2 500 ms (ARBITER_LATENCY_BUDGET_MS.interactive)", ARB.ARBITER_LATENCY_BUDGET_MS?.interactive === 2500, ARB.ARBITER_LATENCY_BUDGET_MS)
    const decidedAt = new Date(Date.now() - 5 * MIN).toISOString()
    const own = { humanOwnedUntil: null, humanEngagedAt: null, lastOutboundAt: null, lastInboundAt: null }
    const v = ARB.lateResultDisposition?.({ decidedAt, fallbackAnswered: true, fallbackOptionId: "reply_now", lateOptionId: "reply_now", ownership: own, now: new Date() })
    check("NC2 · the fast path ANSWERED them → the late model's answer is stale_answered (never executed)", v?.disposition === "stale_answered", v)
    const v2 = ARB.lateResultDisposition?.({ decidedAt, fallbackAnswered: false, fallbackOptionId: "reply_now", lateOptionId: "book_showing", ownership: { ...own, lastOutboundAt: new Date().toISOString() }, now: new Date() })
    check("NC2 · a newer outbound after the decision also makes the late answer stale (read from the thread, not the flag)", v2?.disposition === "stale_answered", v2)
    const v3 = ARB.lateResultDisposition?.({ decidedAt, fallbackAnswered: false, fallbackOptionId: "reply_now", lateOptionId: "book_showing", ownership: own, now: new Date() })
    check("NC2 POSITIVE CONTROL · unanswered + a different late judgment → re_arbitrate (the rule is not stuck on stale)", v3?.disposition === "re_arbitrate", v3)
    twilio.reset()
    const w = world({ contacts: contactSeed(), agents: agentsSeed() })
    const cycle = `inbound:${randomUUID()}`
    const fast = await send(w, "sms", smsParams({ ledger: { cycle } }))
    const late = await send(w, "sms", smsParams({ ledger: { cycle }, message: "a different late wording" }))
    check("NC2 · the fast path's send and a late send for the SAME inbound share one ledger key: ONE provider call, the late one replays", (fast as Row).success === true && twilio.calls === 1 && ledgerRows(w).filter((r) => r.action === "comms.sms.send").length === 1 && (late as Row).messageId === (fast as Row).messageId, JSON.stringify({ fast, late, calls: twilio.calls }))
    const other = await send(w, "sms", smsParams({ ledger: { cycle: `inbound:${randomUUID()}` } }))
    check("NC2 POSITIVE CONTROL · a NEW inbound (its own cycle) is answered (the key does not swallow every send)", (other as Row).success === true && twilio.calls === 2)
    const exec = ledgerRows(w).find((r) => r.status === "executed")
    if (exec) completed.push({ label: "NC2 fast-path send", w, row: exec })
  }

  // ══ NC3 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("NC3 · an ownership transfer or a deactivated seat invalidates a stale persisted send")
  {
    // The rule is driven through its one exported door, replaySenderStanding, over a two-table fake (agents by user_id, contacts by id).
    const st = D.replaySenderStanding
    check("NC3 · the rule exists (lib/providers/dispatch.ts replaySenderStanding)", typeof st === "function")
    if (typeof st === "function") {
      const fake = (agents: Record<string, { id: string; is_active: boolean } | null>, contacts: Record<string, { id: string; agent_id: string | null } | null>) => ({
        from: (t: string) => {
          const f: Record<string, unknown> = {}
          const q: any = { select: () => q, eq: (c: string, val: unknown) => { f[c] = val; return q }, maybeSingle: async () => {
            if (t === "agents") return { data: agents[String(f.user_id)] ?? null, error: null }
            if (t === "contacts") return { data: contacts[String(f.id)] ?? null, error: null }
            return { data: null, error: null }
          } }
          return q
        },
      })
      const live = { id: AG1, is_active: true }
      const ask = async (svc: unknown, a: Record<string, unknown>) => (await st(svc, { brokerageId: B1, sendAsUserId: null, lineUserId: null, subjectType: null, subjectId: null, ...a })).stale
      check("NC3 · the sender's seat is gone → stale", !!(await ask(fake({}, {}), { sendAsUserId: U_AG1 })))
      check("NC3 · the sender was deactivated → stale", !!(await ask(fake({ [U_AG1]: { id: AG1, is_active: false } }, {}), { sendAsUserId: U_AG1 })))
      check("NC3 · the contact moved to another agent → stale", /transferred/.test((await ask(fake({ [U_AG1]: live }, { [C1]: { id: C1, agent_id: AG2 } }), { sendAsUserId: U_AG1, subjectType: "contact", subjectId: C1 })) ?? ""))
      check("NC3 · the contact left the tenant → stale", !!(await ask(fake({}, {}), { subjectType: "contact", subjectId: C1 })))
      check("NC3 · an SMS line whose seat was deactivated → stale", !!(await ask(fake({ [U_AG1]: { id: AG1, is_active: false } }, {}), { lineUserId: U_AG1 })))
      check("NC3 POSITIVE CONTROL · the sender still stands and still owns the contact → not stale", (await ask(fake({ [U_AG1]: live }, { [C1]: { id: C1, agent_id: AG1 } }), { sendAsUserId: U_AG1, subjectType: "contact", subjectId: C1 })) === null)
      check("NC3 POSITIVE CONTROL · a brokerage-voice send (no sender) to a contact still here → not stale", (await ask(fake({}, { [C1]: { id: C1, agent_id: AG2 } }), { subjectType: "contact", subjectId: C1 })) === null)
    }
    // The approver's own role is re-checked on every release: one door, approve + release after a fresh requireApprover.
    // The exported action that reaches heldSendDecision("approve") asks requireApprover first (a FRESH seat read per click), and
    // heldSendDecision approves and releases in ONE ledgered call — no persisted approval waits for a later, unchecked release.
    const approverFirst = (src: string) => {
      const call = src.indexOf(`heldSendDecision("approve"`)
      if (call < 0) return { ok: false, why: "no approve call" }
      const head = src.lastIndexOf("export async function", call)
      const gate = src.indexOf("requireApprover(", head)
      const body = src.slice(src.indexOf("async function heldSendDecision"))
      const end = body.indexOf("\nasync function ") > 0 ? body.indexOf("\nasync function ") : body.length
      const fnb = body.slice(0, end)
      const [r, a, l] = [fnb.indexOf("heldSendReach("), fnb.indexOf("approveHeldSend("), fnb.indexOf("releaseApprovedSend(")]
      return { ok: head >= 0 && gate > head && gate < call && r > 0 && a > r && l > a, why: { head, gate, call, r, a, l } }
    }
    const door = approverFirst(code("app/actions/command-center.ts"))
    check("NC3 · role revocation of the APPROVER: the action re-reads the approver's seat (requireApprover) before the one call that approves → releases", door.ok, door.why)
    const spec = `export async function approveAction(){ const x = heldSendDecision("approve"); await requireApprover() }\nasync function heldSendDecision(){ heldSendReach(); approveHeldSend(); releaseApprovedSend() }`
    check("NC3 POSITIVE CONTROL · the order finder catches a door that reads the approver AFTER approving", !approverFirst(spec).ok)

    // ── the held send, released after the sender stopped standing ──
    const heldWorld = (o: { ag1Active?: boolean; owner?: string; refuse?: string } = {}) => world({
      contacts: contactSeed(o.owner ?? AG1), agents: agentsSeed({ ag1Active: o.ag1Active }),
      messages: [{ id: "m-1", brokerage_id: B1, contact_id: C1, direction: "inbound", created_at: new Date(Date.now() - 60_000).toISOString() }],
      users: [{ id: U_APP, brokerage_id: B1, user_type: "broker" }],
    }, o.refuse)
    const hold = async (w: MemClient, kind: "sms" | "email", extra: Row) => {
      const origin = { trustClass: "inbound_message", cycle: `w159j-proposal-${randomUUID().slice(0, 8)}` }
      const fn = kind === "sms" ? D.dispatchSms : D.dispatchEmail
      const p = kind === "sms" ? { brokerageId: B1, to: PHONE, message: "Here is the address for Saturday.", contactId: C1, systemSource: "ai_isa", origin, ...extra }
        : { brokerageId: B1, to: "riley@example.test", subject: "Saturday", html: "<p>Here is the address for Saturday.</p>", contactId: C1, systemSource: "ai_isa", channelPurpose: "transactional", origin, ...extra }
      await quiet(() => fn(p))
      return ledgerRows(w).filter((r) => r.action === "comms.decision.wait").at(-1)
    }
    const sends = (w: MemClient, kind: "sms" | "email") => ledgerRows(w).filter((r) => r.action === `comms.${kind}.send`).length
    const closedAs = (w: MemClient, holdId: string) => ledgerRows(w).find((r) => r.action === "comms.decision.do_nothing" && r.detail?.declines === holdId)?.detail?.decline_reason ?? null

    {
      const w = heldWorld()
      const h = await hold(w, "sms", { userId: U_AG1 })
      check("NC3 · fixture: an inbound-originated text is HELD with its envelope (one hold row, no send)", !!h?.detail?.held_send && sends(w, "sms") === 0, h?.action)
      const ap = await D.approveHeldSend(w, { brokerageId: B1, holdId: h?.id, approverUserId: U_APP, authority: "broker reviewed the held text" })
      ;((w as any).tables.agents as Row[]).find((a) => a.id === AG1)!.is_active = false
      const f0 = fetches
      const rel = await quiet(() => D.releaseApprovedSend(w, { brokerageId: B1, approvalId: (ap as Row).approvalId })) as Row
      check("NC3 · the agent whose line the text was written for was DEACTIVATED after approval → NOTHING sent (0 send rows, 0 provider attempts)", sends(w, "sms") === 0 && fetches === f0, JSON.stringify({ pk: rel?.providerKey, sends: sends(w, "sms") }))
      check("NC3 · …and the hold is CLOSED superseded with the reason in plain words (it leaves the approval queue)", rel?.providerKey === "stale_sender_gate" && closedAs(w, h?.id) === "superseded" && /deactivated/.test(rel?.error ?? ""), JSON.stringify(rel))
    }
    {
      const w = heldWorld()
      const h = await hold(w, "email", { sendAsAgentUserId: U_AG1 })
      check("NC3 · fixture: an inbound-originated 1:1 email from the agent's own mailbox is HELD with its envelope", !!h?.detail?.held_send?.params?.sendAsAgentUserId, h?.detail?.held_send ? "held" : "no hold")
      const ap = await D.approveHeldSend(w, { brokerageId: B1, holdId: h?.id, approverUserId: U_APP, authority: "broker reviewed the held email" })
      ;((w as any).tables.contacts as Row[])[0].agent_id = AG2
      const rel = await quiet(() => D.releaseApprovedSend(w, { brokerageId: B1, approvalId: (ap as Row).approvalId })) as Row
      check("NC3 · the Contact was TRANSFERRED to another agent after approval → nothing sent from the old agent's mailbox, hold closed superseded", sends(w, "email") === 0 && rel?.providerKey === "stale_sender_gate" && closedAs(w, h?.id) === "superseded" && /transferred/.test(rel?.error ?? ""), JSON.stringify({ rel, sends: sends(w, "email") }))
      const again = await quiet(() => D.releaseApprovedSend(w, { brokerageId: B1, approvalId: (ap as Row).approvalId })) as Row
      check("NC3 · releasing the same approval again still sends nothing", sends(w, "email") === 0 && again?.success === false)
    }
    {
      const w = heldWorld({ refuse: "agents" })
      const h = await hold(w, "sms", { userId: U_AG1 })
      const ap = await D.approveHeldSend(w, { brokerageId: B1, holdId: h?.id, approverUserId: U_APP, authority: "broker" })
      const rel = await quiet(() => D.releaseApprovedSend(w, { brokerageId: B1, approvalId: (ap as Row).approvalId })) as Row
      check("NC3 · FAIL CLOSED · the seat read is refused → not released, said so (approval_gate, 'fail closed'), nothing sent", sends(w, "sms") === 0 && rel?.providerKey === "approval_gate" && /fail closed/.test(rel?.error ?? ""), JSON.stringify(rel))
    }
    {
      const w = heldWorld()
      const h = await hold(w, "sms", { userId: U_AG1 })
      const ap = await D.approveHeldSend(w, { brokerageId: B1, holdId: h?.id, approverUserId: U_APP, authority: "broker reviewed the held text" })
      const rel = await quiet(() => D.releaseApprovedSend(w, { brokerageId: B1, approvalId: (ap as Row).approvalId })) as Row
      check("NC3 POSITIVE CONTROL · the sender still stands and still owns the Contact → the release goes on to the dispatcher ONCE (one send row)", sends(w, "sms") === 1 && rel?.providerKey !== "stale_sender_gate" && closedAs(w, h?.id) === null, JSON.stringify({ rel, sends: sends(w, "sms") }))
      const sendRow = ledgerRows(w).find((r) => r.action === "comms.sms.send")
      // The simulated network refuses the provider, so this send SETTLES not-executed: it is no "completed" action for canary 60.
      check("NC3 · the released send's own row is settled (never left proposed) and carries the approval's decision trail", !!sendRow && sendRow.status !== "proposed" && !!gov(sendRow).decision, sendRow?.status)
    }

    // ── the crash-mid-send intent, re-dispatched by the recovery net after the sender stopped standing ──
    {
      twilio.reset(); redispatches = 0
      const w = world({ contacts: contactSeed(), agents: agentsSeed() })
      await sendAndDie(w, "sms", smsParams({ userId: U_AG1 }), false)
      ;((w as any).tables.agents as Row[]).find((a) => a.id === AG1)!.is_active = false
      const r = await quiet(() => recover(w, later(20 * MIN)))
      const row = ledgerRows(w)[0]
      check("NC3 · RECOVERY · the line's agent was deactivated before the re-send → CANCELLED in words, 0 re-dispatch, 0 provider calls", r.cancelled === 1 && redispatches === 0 && twilio.calls === 0 && row?.outcome === "recovery_cancelled" && /deactivated/.test(row?.error ?? ""), JSON.stringify({ r, outcome: row?.outcome, error: row?.error }))
    }
    {
      redispatches = 0; sendgridCalls = 0
      const w = world({ contacts: contactSeed(), agents: agentsSeed() })
      await sendAndDie(w, "email", emailParams({ sendAsAgentUserId: U_AG1 }), false)
      ;((w as any).tables.contacts as Row[])[0].agent_id = AG2
      const r = await quiet(() => recover(w, later(20 * MIN)))
      const row = ledgerRows(w)[0]
      check("NC3 · RECOVERY · the Contact was transferred → the old agent's mailbox send is CANCELLED (not left as an exception a person might re-send)", r.cancelled === 1 && r.exceptions === 0 && redispatches === 0 && /transferred/.test(row?.error ?? ""), JSON.stringify({ r, error: row?.error }))
    }
    {
      twilio.reset(); redispatches = 0
      const w = world({ contacts: contactSeed(), agents: agentsSeed() }, "agents")
      await sendAndDie(w, "sms", smsParams({ userId: U_AG1 }), false)
      const r = await quiet(() => recover(w, later(20 * MIN)))
      check("NC3 · RECOVERY FAIL CLOSED · the seat read is refused → backoff, 0 re-dispatch", r.deferred === 1 && r.retried === 0 && redispatches === 0 && twilio.calls === 0, JSON.stringify(r))
    }
    {
      twilio.reset(); redispatches = 0
      const w = world({ contacts: contactSeed(), agents: agentsSeed() })
      await sendAndDie(w, "sms", smsParams({ userId: U_AG1 }), false)
      const r = await quiet(() => recover(w, later(20 * MIN)))
      check("NC3 POSITIVE CONTROL · RECOVERY · the line's agent still stands → re-sent ONCE", r.retried === 1 && redispatches === 1 && twilio.calls === 1, JSON.stringify(r))
    }
  }

  // ══ NC4 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("NC4 · a pending obligation does not disappear because the model returned no action")
  {
    const decidedAt = new Date(Date.now() - 5 * MIN).toISOString()
    const own = { humanOwnedUntil: null, humanEngagedAt: null, lastOutboundAt: null, lastInboundAt: null }
    const v = ARB.lateResultDisposition?.({ decidedAt, fallbackAnswered: false, fallbackDispatchFailed: true, fallbackOptionId: "reply_now", lateOptionId: null, ownership: own, now: new Date() })
    check("NC4 · the fallback's send FAILED and the late model offered no usable action → re_arbitrate (the obligation stands)", v?.disposition === "re_arbitrate", v)
    const v2 = ARB.lateResultDisposition?.({ decidedAt, fallbackAnswered: false, fallbackDispatchFailed: false, fallbackOptionId: "reply_now", lateOptionId: null, ownership: own, now: new Date() })
    check("NC4 POSITIVE CONTROL · the fallback's send WENT and the late model offered nothing usable → stale_refused (nothing owed)", v2?.disposition === "stale_refused", v2)
    const v3 = ARB.lateResultDisposition?.({ decidedAt, fallbackAnswered: false, fallbackDispatchFailed: true, fallbackOptionId: "reply_now", lateOptionId: null, ownership: { ...own, lastInboundAt: new Date().toISOString() }, now: new Date() })
    check("NC4 · they wrote again since → the NEWER message gets its own evaluation (stale_newer_inbound), not a second redrive", v3?.disposition === "stale_newer_inbound", v3)
    check("NC4 · every disposition is in the one vocabulary the metrics reader counts", [v, v2, v3].every((x) => (ARB.LATE_RESULT_DISPOSITIONS ?? []).includes(x?.disposition)))
    const resp = code("lib/communications/inbound-responder.ts")
    check("NC4 · the inbound responder routes re_arbitrate to a fresh evaluation and passes fallbackDispatchFailed into the rule", /fallbackDispatchFailed/.test(resp) && /re_arbitrate/.test(resp) && /lateResultDisposition\(/.test(resp))
  }

  // ══ NC5 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("NC5 · a replay or race across two workers cannot duplicate an outbound call, an order or a payment")
  {
    const w = world({ contacts: contactSeed(), agents: agentsSeed() })
    const race = async (action: string, riskClass: string) => {
      let runs = 0
      const ctx = { brokerageId: B1, action, actor: { type: "system", managerKey: riskClass === "FINANCIAL" ? "finance_manager" : "ai_isa" }, subject: { type: "contact", id: C1 }, idempotencyKey: `w159j-race-${action}-${randomUUID()}`, riskClass, channel: riskClass === "FINANCIAL" ? "stripe" : "voice", systemSource: "wave159-j" }
      const run = async () => { runs++; await tick(); return { success: true, providerKey: "simulated", messageId: `ref-${runs}` } }
      const out = await quiet(() => Promise.all([L.withActionLedger(ctx, run, hooks, { client: w }), L.withActionLedger(ctx, run, hooks, { client: w })]))
      return { runs, out, rows: ledgerRows(w).filter((r) => r.idempotency_key === ctx.idempotencyKey) }
    }
    const call = await race("voice.call.place", "COMMUNICATION")
    check("NC5 · two workers place the SAME outbound call at once → the provider runs ONCE, one ledger row", call.runs === 1 && call.rows.length === 1, JSON.stringify({ runs: call.runs, rows: call.rows.length }))
    const order = await race("vendor.order.place", "FINANCIAL")
    check("NC5 · two workers place the SAME order at once → ONCE", order.runs === 1 && order.rows.length === 1, JSON.stringify({ runs: order.runs }))
    const pay = await race("billing.payment.charge", "FINANCIAL")
    check("NC5 · two workers charge the SAME payment at once → ONCE; the other is told it is in flight / replayed (never a second charge)", pay.runs === 1 && pay.rows.length === 1 && pay.out.filter((o: Row) => o?.success === true).length >= 1, JSON.stringify({ runs: pay.runs, out: pay.out }))
    if (pay.rows[0]?.status === "executed") completed.push({ label: "NC5 payment (FINANCIAL)", w, row: pay.rows[0] })
    let distinct = 0
    await Promise.all([1, 2].map((n) => L.withActionLedger({ brokerageId: B1, action: "billing.payment.charge", actor: { type: "system", managerKey: "finance_manager" }, subject: { type: "contact", id: C1 }, idempotencyKey: `w159j-distinct-${n}-${randomUUID()}`, riskClass: "FINANCIAL" }, async () => { distinct++; return { success: true, providerKey: "simulated" } }, hooks, { client: w })))
    check("NC5 POSITIVE CONTROL · two DIFFERENT payments both run (the key does not swallow distinct work)", distinct === 2)

    twilio.reset(); redispatches = 0
    const w2 = world({ contacts: contactSeed(), agents: agentsSeed() })
    await sendAndDie(w2, "sms", smsParams(), false)
    const now = later(20 * MIN)
    const [a, b] = await quiet(() => Promise.all([recover(w2, now), recover(w2, now)]))
    check("NC5 · two recovery workers on ONE dead send at once → ONE re-send (the lease decides), one row", twilio.calls === 1 && ledgerRows(w2).length === 1 && (a.retried + b.retried) === 1, JSON.stringify({ a, b, calls: twilio.calls }))
  }

  // ══ C60 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C60 · owner canary 60 — every completed action has owner, arbiter, sink, readback, retry and audit")
  {
    check("C60 · the guard produced completed actions to judge (a canary over nothing proves nothing)", completed.length >= 4, completed.map((c) => c.label))
    for (const c of completed) {
      const r = c.row
      const g = gov(r)
      const owner = (r.actor_manager_key && MANAGER_KEYS.has(r.actor_manager_key)) ? r.actor_manager_key : (r.system_source && MANAGER_KEYS.has(r.system_source)) ? r.system_source : null
      const chain = L.assembleCausalChain([], ledgerRows(c.w))
      const link = chain.find((x: Row) => x.name === r.action && x.status === r.status)
      const audit = !!r.brokerage_id && !!r.created_at && !!r.actor_type && !!r.reason_code
      check(`C60 · ${c.label}: owner (${owner ?? "none"}) · arbiter (${g.decision ?? "—"}) · sink (${g.plane ?? "—"}) · readback (causal chain) · retry (key) · audit`,
        !!owner && !!g.decision && !!g.plane && !!link && !!r.idempotency_key && audit,
        { owner, decision: g.decision, plane: g.plane, link: !!link, key: !!r.idempotency_key, audit, status: r.status })
    }
    const bare = { brokerage_id: B1, action: "comms.sms.send", status: "executed", created_at: new Date().toISOString(), actor_type: "system", reason_code: "X", detail: {} }
    check("C60 POSITIVE CONTROL · a completed row with no governance and no key fails the canary's test", !(gov(bare).decision && (bare as Row).idempotency_key))
  }
  G.fetch = prevFetch

  // ══ OC-12 + the registry ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("OC-12 · tours / route optimization and their client stories belong to shopping_agent; the manager roster")
  {
    const reg = code("lib/kernel/manager-registry.ts")
    check("OC-12 · TABLE_MANAGER: tours, tour_stops and showing_routes are shopping_agent", REG.TABLE_MANAGER?.tours === "shopping_agent" && REG.TABLE_MANAGER?.tour_stops === "shopping_agent" && REG.TABLE_MANAGER?.showing_routes === "shopping_agent", { tours: REG.TABLE_MANAGER?.tours, stops: REG.TABLE_MANAGER?.tour_stops, routes: REG.TABLE_MANAGER?.showing_routes })
    check("OC-12 · CRON_MANAGER: /api/cron/tour-optimizer is shopping_agent", REG.CRON_MANAGER?.["/api/cron/tour-optimizer"] === "shopping_agent")
    const storiesCode = code("lib/kernel/client-story-drafts.ts")
    const kindOf = (src: string, entity: string) => { const i = src.indexOf(`entityType: "${entity}"`); if (i < 0) return null; const m = /agentKind:\s*"([a-z_]+)"/.exec(src.slice(Math.max(0, i - 400), i)); return m?.[1] ?? null }
    check("OC-12 · the TOUR RECAP proposal (entityType tour) is attributed to shopping_agent, not the Deal Coordinator", kindOf(storiesCode, "tour") === "shopping_agent", kindOf(storiesCode, "tour"))
    const bs = storiesCode.slice(storiesCode.indexOf("function runBuyerSearchStories"))
    check("OC-12 · the weekly BUYER-SEARCH story is attributed to shopping_agent", kindOf(bs, "contact") === "shopping_agent", kindOf(bs, "contact"))
    check("OC-12 POSITIVE CONTROL · the finder reads a deal_coordinator attribution in a specimen", kindOf(`proposeClientMessage({ brokerageId, agentKind: "deal_coordinator", entityType: "tour" })`, "tour") === "deal_coordinator")
    check("OC-12 · the post-contract weekly deal note stays deal_coordinator (it starts after a contract — unchanged)", kindOf(storiesCode, "transaction") === "deal_coordinator", kindOf(storiesCode, "transaction"))
    const expected = ["deal_coordinator", "cron_manager", "shopping_agent", "listing_concierge", "sphere_of_influence", "campaign_orchestrator", "asset_manager", "ads_manager", "ai_isa", "data_steward", "recruiting_manager", "compliance_officer", "finance_manager"]
    check("ROSTER · MANAGERS holds exactly the 13 tenant managers (recruiting_manager included)", MANAGER_KEYS.size === 13 && expected.every((k) => MANAGER_KEYS.has(k)), [...MANAGER_KEYS])
    check("ROSTER · platform_sentinel is a PLATFORM manager, never a tenant manager", !MANAGER_KEYS.has("platform_sentinel") && !!REG.PLATFORM_MANAGERS?.platform_sentinel)
    check("ROSTER · the registry source declares MANAGERS and PLATFORM_MANAGERS (stripped source)", /export const MANAGERS\b/.test(reg) && /export const PLATFORM_MANAGERS\b/.test(reg))
  }

  // ══ the documents ════════════════════════════════════════════════════════════════════════════════════════════════════════
  const pkg = (() => { try { return JSON.parse(raw("package.json")).scripts ?? {} } catch { return {} } })() as Record<string, string>
  const declares = (file: string, sym: string) => {
    const src = blankStrings(code(file))
    return new RegExp(`(?:function\\*?|const|let|var|class|interface|type|enum)\\s+${sym.replace(/[$]/g, "\\$")}\\b`).test(src) || new RegExp(`^\\s*(?:export\\s+)?(?:async\\s+)?${sym}\\s*\\(`, "m").test(src)
  }
  const symbolRefs = (cell: string) => [...cell.matchAll(/`((?:lib|app|scripts)\/[^`:\s]+\.tsx?):([A-Za-z_$][\w$]*)`/g)].map((m) => ({ file: m[1], sym: m[2] }))
  const tableRows = (doc: string, firstCell: RegExp) => doc.split("\n").filter((l) => l.startsWith("|")).map((l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim())).filter((c) => firstCell.test(c[0] ?? ""))
  check("DOC POSITIVE CONTROL · the symbol finder reads a real declaration and refuses an invented one", declares("lib/providers/dispatch.ts", "releaseApprovedSend") && !declares("lib/providers/dispatch.ts", "releaseApprovedSendTwice"))

  section("G159-20 · docs/architecture/WAVE159-OS-DOMAIN-GRAPH.md — the chain, one accountable manager per action")
  {
    const doc = raw("docs/architecture/WAVE159-OS-DOMAIN-GRAPH.md")
    check("GRAPH · the document exists", doc.length > 0)
    const STAGES = ["platform", "subscription", "tenant", "office/team/seat", "RawData/Lead", "Contact", "marketing", "buyer/seller", "contract", "closing", "lifetime", "support"]
    const rows = tableRows(doc, /^\d+(\.\d+)?$/)
    const stageOf = (r: string[]) => (r[1] ?? "").replace(/\*/g, "").trim()
    const seen = rows.map(stageOf)
    const firstIdx = STAGES.map((s) => seen.indexOf(s))
    check("GRAPH · every stage of the chain has at least one action row", firstIdx.every((i) => i >= 0), STAGES.filter((_, i) => firstIdx[i] < 0))
    check("GRAPH · the stages appear in the chain's order (platform → … → support)", firstIdx.every((v, i) => i === 0 || v > firstIdx[i - 1]), firstIdx)
    check("GRAPH · no row names a stage outside the chain", seen.every((s) => STAGES.includes(s)), seen.filter((s) => !STAGES.includes(s)))
    const badMgr = rows.filter((r) => { const m = (r[3] ?? "").replace(/`/g, "").trim(); return !(MANAGER_KEYS.has(m) || m === "platform_sentinel") })
    check("GRAPH · every action names exactly ONE accountable manager that the registry holds", rows.length >= STAGES.length && badMgr.length === 0, badMgr.map((r) => `${r[0]} ${r[3]}`))
    const cols = ["#", "Stage", "Action", "Accountable manager", "Policy / arbiter", "Tools", "Writer", "Reader", "Trigger", "Idempotency key", "Receipt", "Bounded recovery"]
    check("GRAPH · every action row fills all twelve columns (no blank cell)", rows.every((r) => r.length >= cols.length && r.slice(0, cols.length).every((c) => c.length > 0)), rows.filter((r) => r.length < cols.length || r.some((c) => !c)).map((r) => r[0]))
    const refs = rows.flatMap((r) => symbolRefs(r.join(" | ")))
    const missing = refs.filter((x) => !declares(x.file, x.sym))
    check(`GRAPH · every cited \`file:symbol\` is declared in that file (${refs.length} cited)`, refs.length >= 24 && missing.length === 0, missing)
  }

  section("Per-manager execution coverage — every manager owns real triggered work (13 tenant managers + platform_sentinel)")
  {
    const doc = raw("docs/architecture/WAVE159-OS-DOMAIN-GRAPH.md")
    const census = raw("docs/architecture/MANAGER-DOMAIN-LOOP-CENSUS.md")
    const censusRow = (domain: string) => { const l = census.split("\n").find((x) => x.startsWith(`| \`${domain}\` |`)); return l ? l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()) : null }
    const rows = tableRows(doc, /^`?[a-z_]+`?$/).filter((r) => MANAGER_KEYS.has(r[0].replace(/`/g, "")) || r[0].replace(/`/g, "") === "platform_sentinel")
    const covered = new Set(rows.map((r) => r[0].replace(/`/g, "")))
    check("COVERAGE · one row per tenant manager and one for platform_sentinel", [...MANAGER_KEYS].every((k) => covered.has(k)) && covered.has("platform_sentinel"), [...MANAGER_KEYS].filter((k) => !covered.has(k)))
    for (const r of rows) {
      const m = r[0].replace(/`/g, "")
      const domain = (r[1] ?? "").replace(/`/g, "").trim()
      const status = r[r.length - 1] ?? ""
      if (m === "platform_sentinel") {
        check("COVERAGE · platform_sentinel: its trigger is a registered cron and its accountable owner is the platform manager", !!REG.CRON_MANAGER?.["/api/cron/platform-sentinel"] && existsSync(join(ROOT, "app/api/cron/platform-sentinel/route.ts")) && /platform_sentinel_actions/.test(code("app/api/cron/platform-sentinel/route.ts")))
        continue
      }
      const md = REG.MAINTENANCE_DOMAINS?.[domain]
      const cr = censusRow(domain)
      const full = !!cr && cr[1] === "loop-complete" && cr[7] === "✓" && cr[8] === "✓"
      const outcome = !!cr && cr[9] === "✓"
      check(`COVERAGE · ${m}: exemplar \`${domain}\` is its domain and loop-complete with a next step and a recovery (census)`, md?.manager === m && full, { manager: md?.manager, census: cr?.slice(0, 10) })
      check(`COVERAGE · ${m}: the status reads PASS only when the census measures an outcome receipt, else PARTIAL`, outcome ? /PASS/.test(status) : /PARTIAL/.test(status), { outcome, status })
    }
  }

  section("Owner-ruling matrix — docs/operations/WAVE159-OWNER-RULING-MATRIX.md")
  {
    const doc = raw("docs/operations/WAVE159-OWNER-RULING-MATRIX.md")
    check("MATRIX · the document exists", doc.length > 0)
    const rows = tableRows(doc, /^OC-\d+$/)
    const nums = rows.map((r) => Number(r[0].slice(3)))
    check("MATRIX · OC-1 … OC-31, each exactly once, in order", nums.length === 31 && nums.every((n, i) => n === i + 1), nums)
    const VOCAB = ["PASS—CODE", "PASS—RENDERED", "PASS—LIVE READ", "PASS—LIVE E2E", "PASS—PROVIDER", "OWNER-HELD", "PARTIAL", "NOT RUN", "NOT PROVEN", "FAIL"]
    const ev = (r: string[]) => r[r.length - 1] ?? ""
    const badEv = rows.filter((r) => !VOCAB.some((v) => ev(r).startsWith(v)))
    check("MATRIX · every evidence cell starts with the vocabulary (PASS—CODE / … / FAIL)", badEv.length === 0, badEv.map((r) => `${r[0]}: ${ev(r).slice(0, 40)}`))
    check("MATRIX POSITIVE CONTROL · the vocabulary check refuses 'implemented'", !VOCAB.some((v) => "implemented".startsWith(v)))
    const noSource = rows.filter((r) => /SOURCE NOT FOUND/.test(r[2] ?? ""))
    check("MATRIX · a row whose source was not found never reads PASS (NOT PROVEN / OWNER-HELD / PARTIAL only)", noSource.every((r) => /^(NOT PROVEN|OWNER-HELD|PARTIAL|NOT RUN)/.test(ev(r))), noSource.map((r) => `${r[0]}: ${ev(r)}`))
    const refs = rows.flatMap((r) => symbolRefs(r[2] ?? ""))
    const missing = refs.filter((x) => !declares(x.file, x.sym))
    check(`MATRIX · every canonical \`file:symbol\` is declared in that file (${refs.length} cited)`, refs.length >= 31 && missing.length === 0, missing)
    const keys = rows.flatMap((r) => [...`${r[11] ?? ""} ${r[12] ?? ""}`.matchAll(/`(test:[a-z0-9:-]+)`/g)].map((m) => m[1]))
    const unregistered = keys.filter((k) => !pkg[k] && k !== "test:wave159-j")
    check(`MATRIX · every positive / negative test key is a registered package script (${keys.length} cited)`, keys.length >= 20 && unregistered.length === 0, [...new Set(unregistered)])
    const badMgr = rows.filter((r) => { const m = (r[3] ?? "").replace(/`/g, "").split(/[ ,(]/)[0]; return !(MANAGER_KEYS.has(m) || m === "platform_sentinel") })
    check("MATRIX · every row names one accountable manager the registry holds", badMgr.length === 0, badMgr.map((r) => `${r[0]} ${r[3]}`))
    const pass = rows.filter((r) => /^PASS/.test(ev(r)))
    check("MATRIX · a PASS row cites at least one test key (a PASS from a report alone is refused)", pass.every((r) => /`test:/.test(`${r[11]} ${r[12]}`)), pass.filter((r) => !/`test:/.test(`${r[11]} ${r[12]}`)).map((r) => r[0]))
  }

  console.log(`\n BLIND SPOTS: SIMULATED — the in-memory PostgREST models tables, filters, unique keys and refusals, not RLS, triggers or a real
  network race (the races interleave at await points, where the unique key and the lease's compare-and-set decide). Providers are
  simulated and counted (fetch refused; a fake Twilio log); the held-send POSITIVE control proves the release reaches the dispatcher's
  claim and settle, not a delivered text. The email recovery probe is the real 'indeterminate' answer. The approver's revocation is
  source-checked (one door, requireApprover first), not driven through a session. The census lens (MANAGER-DOMAIN-LOOP-CENSUS) is a
  generated, token-based reading; several exemplar triggers it names are a lens over-match and are said so in the domain graph.
  ROOT=${ROOT}${AT_BASE ? " (BASE TREE)" : ""}`)
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) console.log(` failed: ${fails.join(" | ")}`)
  console.log(failed === 0 ? "WAVE159_J_PASS" : "WAVE159_J_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_J_FAIL"); process.exit(1) })
