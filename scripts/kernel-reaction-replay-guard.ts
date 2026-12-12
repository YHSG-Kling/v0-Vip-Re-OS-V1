/**
 * scripts/kernel-reaction-replay-guard.ts — THE KERNEL BUS HEALS ITSELF (wave 159, Dec 11 corrections; closes OI-Y11-2).
 *
 * Proves, in memory and over stripped source:
 *   R1 PURE  — the replay envelope keeps the routing and nothing else; a loop-stopped key never reacts; the plan refuses every
 *              mismatch (tenant, event, cycle, lifecycle row, entity) instead of repairing it.
 *   R2 SWEEP — one tenant's failed receipts inside the window are re-driven with the routing they ran with, the metadata from
 *              their lifecycle row and replaySince; another tenant's, a settling one, an old one, an executed one and a
 *              loop-stopped one are not; every outcome lands in self_heal_events; a key that stops is counted as escalated.
 *   R3 LEDGER — the REAL action ledger: a pre-claim failure is recorded under the key the claim takes (and only once), the
 *              replay re-claims it and settles it, and the fourth identical failure is refused loop_stopped — which the
 *              fan-out's rule then refuses to act on.
 *   R4 WIRING — the fan-out stores the envelope, records a pre-claim throw, never rings a bell twice on replay and never acts
 *              on a loop-stopped key; the reaper net runs the sweep on the health lane before the supervisor; the registry
 *              names cron_manager. Each finder has a positive control.
 * Red at base: lib/kernel/kernel-reaction-replay.ts does not exist there.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.cwd()
const src = (f: string) => stripComments(readFileSync(join(ROOT, f), "utf8"))
let passed = 0, failed = 0
function check(name: string, cond: boolean, detail: unknown = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`) } else { failed++; console.log(`  ✗ ${name}${detail ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`) }
}

const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002"
const NOW = new Date("2026-12-11T18:00:00Z")
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString()
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`

function world(seed: Record<string, Row[]>): MemClient {
  const mem = memSupabase({ agent_action_ledger: [], self_heal_events: [], lifecycle_events: [], notifications: [], ...seed },
    { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  const orig = (mem as any).from.bind(mem)
  ;(mem as any).from = (t: string) => {
    const b: any = orig(t)
    // agent_action_ledger.attempts is NOT NULL DEFAULT 1 on the live table — modelled as scripts/wave158-l-guard.ts does.
    if (t === "agent_action_ledger") { const ins = b.insert.bind(b); b.insert = (p: any, o?: any) => ins(Array.isArray(p) ? p.map((r) => ({ attempts: 1, ...r })) : { attempts: 1, ...p }, o) }
    return b
  }
  return mem
}

async function main() {
  const R = await import("../lib/kernel/kernel-reaction-replay")
  const ledger = await import("../lib/kernel/action-ledger")

  console.log("\n[R1 — pure]")
  const env = R.reactionEnvelope({ contactId: " c1 ", transactionId: "t1", suppressEnrollment: true, listingId: "", agentUserId: 7 as never, metadata: { x: 1 } } as never)
  check("R1 POSITIVE the envelope keeps the routing strings (trimmed) and suppressEnrollment", env.contactId === "c1" && env.transactionId === "t1" && env.suppressEnrollment === true, env)
  check("R1 NEGATIVE an empty string, a non-string id and the metadata never ride the envelope", !("listingId" in env) && !("agentUserId" in env) && !("metadata" in env), env)
  check("R1 suppressEnrollment false is not stored (absent = false)", !("suppressEnrollment" in R.reactionEnvelope({ suppressEnrollment: false })))
  check("R1 POSITIVE a refused claim the ledger could not make still reacts (a refusing ledger changes nothing)", R.reactsOnNonActingClaim({ kind: "refused", error: "Action ledger unavailable (timeout)" }))
  check("R1 NEGATIVE a LOOP-STOPPED key never reacts, nor does an executed / unknown / in-flight one",
    !R.reactsOnNonActingClaim({ kind: "refused", error: `${ledger.LEDGER_LOOP_STOPPED}: this exact action failed 3 times` })
    && !R.reactsOnNonActingClaim({ kind: "replay" }) && !R.reactsOnNonActingClaim({ kind: "unknown" }) && !R.reactsOnNonActingClaim({ kind: "in_flight" }))
  // Review 2026-12-11: on a REPLAY a refused re-claim (a ledger error, a raced key, the ledger down) must not react — no receipt
  // would count the attempt, so the reaction would re-run on every tick for the whole window and the loop cap would never engage.
  const refusedKinds = ["Re-claim refused: statement timeout", "Idempotency key raced and the winner could not be re-read: no row", "Action ledger unavailable (timeout)"]
  check("R1 NEGATIVE a REPLAY never reacts on a claim it could not make (re-claim refused, raced key, ledger down)",
    refusedKinds.every((error) => !R.reactsOnNonActingClaim({ kind: "refused", error }, { replaying: true })), refusedKinds)
  check("R1 POSITIVE CONTROL the same refusals on the ORIGINAL run still react (a refusing ledger changes nothing there)",
    refusedKinds.every((error) => R.reactsOnNonActingClaim({ kind: "refused", error }, { replaying: false }) && R.reactsOnNonActingClaim({ kind: "refused", error })))

  const LC = uuid(1), ENT = uuid(2)
  const receipt = (over: Partial<Row> = {}): Row => ({ id: uuid(100), brokerage_id: A, action: "kernel.reaction.contact_created", subject_type: "contact", subject_id: ENT, attempts: 1, outcome: "reactor_failed",
    detail: { event: "contact_created", lifecycle_event_id: LC, replay_envelope: { contactId: ENT, transactionId: "t-9", suppressEnrollment: true } }, ...over })
  const life = (over: Partial<Row> = {}): Row => ({ id: LC, brokerage_id: A, entity_type: "contact", entity_id: ENT, metadata: { source: "form" }, created_at: ago(120), ...over })
  // The plan is module-private: every case is driven THROUGH the sweep (replayFailedKernelReactions), the product entry point,
  // one failed receipt per world — what it re-drives, or the reason it skipped, or that it never read the row at all.
  const via = async (r: Row, l: Row | null, b = A) => {
    const m = world({ agent_action_ledger: [{ ...r, created_at: ago(120), updated_at: ago(60), status: "failed" }], lifecycle_events: l ? [l] : [] })
    const driven: Row[] = []
    const out = await R.replayFailedKernelReactions(b, m as never, { now: NOW, process: async (p) => { driven.push(p as Row) } })
    return { driven, out, why: driven.length ? "ok" : out.skipped[0]?.reason ?? (out.scanned === 0 ? "never_read" : "none") }
  }
  const pos = await via(receipt(), life())
  const p0 = pos.driven[0]
  check("R1 POSITIVE the sweep re-drives THE event with its cycle, routing, lifecycle metadata and replaySince",
    pos.driven.length === 1 && p0.event === "contact_created" && p0.lifecycleEventId === LC && p0.entityId === ENT && p0.transactionId === "t-9"
    && p0.suppressEnrollment === true && (p0.metadata as Row)?.source === "form" && p0.replaySince === ago(120), pos)
  const reasons = {
    wrongTenant: (await via(receipt(), life(), B)).why,
    notReaction: (await via(receipt({ action: "crm.followup.send" }), life())).why,
    untyped: (await via(receipt({ action: "kernel.reaction.made_up_event" }), life())).why,
    noCycle: (await via(receipt({ detail: { lifecycle_event_id: "not-a-uuid" } }), life())).why,
    noRow: (await via(receipt(), null)).why,
    rowForeign: (await via(receipt(), life({ brokerage_id: B }))).why,
    entityDiffers: (await via(receipt(), life({ entity_id: uuid(3) }))).why,
  }
  check("R1 NEGATIVE every mismatch is refused, never repaired — another tenant's receipt and a non-reaction are never even read; untyped event · no cycle · no row · row in another tenant · entity differs are skipped with their reason",
    reasons.wrongTenant === "never_read" && reasons.notReaction === "never_read" && reasons.untyped === "not_a_typed_kernel_event"
    && reasons.noCycle === "no_lifecycle_cycle" && reasons.noRow === "lifecycle_row_missing" && reasons.rowForeign === "lifecycle_row_missing"
    && reasons.entityDiffers === "entity_mismatch", reasons)

  console.log("\n[R2 — the sweep, one tenant, one tick]")
  const seedLedger: Row[] = [
    { ...receipt(), created_at: ago(120), updated_at: ago(60), status: "failed" },                                                  // replayed
    { ...receipt({ id: uuid(101), brokerage_id: B }), created_at: ago(120), updated_at: ago(60), status: "failed" },                  // other tenant
    { ...receipt({ id: uuid(102) }), created_at: ago(20), updated_at: ago(5), status: "failed" },                                     // still settling
    { ...receipt({ id: uuid(103) }), created_at: ago(60 * 72), updated_at: ago(60 * 71), status: "failed" },                          // older than the window
    { ...receipt({ id: uuid(104) }), created_at: ago(120), updated_at: ago(60), status: "executed", outcome: "reacted" },              // settled
    { ...receipt({ id: uuid(105), outcome: ledger.LEDGER_LOOP_STOPPED, attempts: 3 }), created_at: ago(120), updated_at: ago(60), status: "failed" }, // a person's now
    { ...receipt({ id: uuid(106), action: "kernel.reaction.made_up_event" }), created_at: ago(120), updated_at: ago(60), status: "failed" },     // untyped
  ]
  const mem = world({ agent_action_ledger: seedLedger.map((r) => ({ ...r })), lifecycle_events: [life(), life({ id: uuid(9), brokerage_id: B })] })
  const calls: Row[] = []
  const res = await R.replayFailedKernelReactions(A, mem as never, { now: NOW, process: async (p) => {
    calls.push(p as Row)
    const row = mem.tables.agent_action_ledger.find((r) => r.id === uuid(100)); if (row) { row.status = "executed"; row.outcome = "reacted" }
  } })
  check("R2 POSITIVE exactly one reaction is re-driven — this tenant's failed, settled-long-enough, in-window, typed receipt", calls.length === 1 && calls[0].lifecycleEventId === LC, calls)
  check("R2 POSITIVE it runs with the routing it ran with, the lifecycle row's metadata and replaySince",
    calls[0]?.contactId === ENT && calls[0]?.transactionId === "t-9" && calls[0]?.suppressEnrollment === true && calls[0]?.metadata?.source === "form" && calls[0]?.replaySince === ago(120), calls[0])
  check("R2 NEGATIVE another tenant's, a settling, an old, an executed and a loop-stopped receipt are not read; the untyped one is skipped with its reason",
    res.scanned === 2 && res.skipped.length === 1 && res.skipped[0].reason === "not_a_typed_kernel_event", res)
  check("R2 the receipt now reads executed → counted reaped, and the heal is in self_heal_events (data_flow · replay_kernel_reaction · healed · this tenant)",
    res.reaped === 1 && mem.tables.self_heal_events.length === 1 && mem.tables.self_heal_events[0].outcome === "healed" && mem.tables.self_heal_events[0].action === "replay_kernel_reaction"
    && mem.tables.self_heal_events[0].brokerage_id === A && mem.tables.self_heal_events[0].domain === "data_flow", { res, heal: mem.tables.self_heal_events })
  check("R2 NEGATIVE the other tenant's receipt is untouched", mem.tables.agent_action_ledger.find((r) => r.id === uuid(101))?.status === "failed")

  const mem2 = world({ agent_action_ledger: [{ ...receipt({ attempts: 3 }), created_at: ago(120), updated_at: ago(60), status: "failed" }], lifecycle_events: [life()] })
  const res2 = await R.replayFailedKernelReactions(A, mem2 as never, { now: NOW, process: async () => {
    const row = mem2.tables.agent_action_ledger[0]; row.outcome = ledger.LEDGER_LOOP_STOPPED // what the ledger stamps at the cap
  } })
  check("R2 a key the ledger stops on this replay is counted ESCALATED and recorded so (os-health ledger_loop_stops hands it to a person)",
    res2.escalated === 1 && res2.reaped === 0 && mem2.tables.self_heal_events[0]?.outcome === "escalated", { res2, heal: mem2.tables.self_heal_events })
  const mem3 = world({ agent_action_ledger: [{ ...receipt(), created_at: ago(120), updated_at: ago(60), status: "failed" }], lifecycle_events: [life()] })
  const res3 = await R.replayFailedKernelReactions(A, mem3 as never, { now: NOW, process: async () => { throw new Error("reactor import refused") } })
  check("R2 a replay that throws is said (errors) and recorded failed — never counted healed", res3.reaped === 0 && res3.errors.some((e) => /reactor import refused/.test(e)) && mem3.tables.self_heal_events[0]?.outcome === "failed", res3)
  const memR = memSupabase({ agent_action_ledger: [] }, { refuse: { agent_action_ledger: "permission denied" } })
  const resR = await R.replayFailedKernelReactions(A, memR as never, { now: NOW, process: async () => { throw new Error("must not run") } })
  check("R2 NEGATIVE a refused ledger read replays nothing and says so", resR.scanned === 0 && resR.errors.length === 1 && /permission denied/.test(resR.errors[0]), resR)

  // Review 2026-12-11 — STARVATION. One outage can leave more loop-stopped receipts than a tick reads. They stay status=failed
  // inside the window, so a filter applied AFTER the limit would fill every read with them and never reach the newer failure.
  const fresh = (n: number, createdMin: number, over: Partial<Row> = {}): Row => ({ ...receipt({ id: uuid(5000 + n), detail: { event: "contact_created", lifecycle_event_id: uuid(7000 + n), replay_envelope: { contactId: ENT } }, ...over }), created_at: ago(createdMin), updated_at: ago(60), status: "failed" })
  const stoppedFlood = Array.from({ length: R.KERNEL_REPLAY_BATCH + 10 }, (_, i) => ({ ...receipt({ id: uuid(3000 + i), outcome: ledger.LEDGER_LOOP_STOPPED, attempts: 3 }), created_at: ago(2000 - i), updated_at: ago(600), status: "failed" }))
  const memF = world({ agent_action_ledger: [...stoppedFlood, fresh(1, 300)], lifecycle_events: [life({ id: uuid(7001) })] })
  const drivenF: Row[] = []
  const resF = await R.replayFailedKernelReactions(A, memF as never, { now: NOW, process: async (p) => { drivenF.push(p as Row) } })
  check(`R2 STARVATION ${stoppedFlood.length} older loop-stopped receipts do not hide a newer failed reaction: it is re-driven, and the stopped ones are never read`,
    drivenF.length === 1 && drivenF[0].lifecycleEventId === uuid(7001) && resF.scanned === 1, { driven: drivenF.length, scanned: resF.scanned })
  // Receipts this sweep can never re-drive (their lifecycle row is gone) stay failed too: the read reaches past them.
  const deadFlood = Array.from({ length: R.KERNEL_REPLAY_BATCH + 10 }, (_, i) => fresh(100 + i, 2000 - i))
  const memD = world({ agent_action_ledger: [...deadFlood, fresh(1, 300)], lifecycle_events: [life({ id: uuid(7001) })] })
  const drivenD: Row[] = []
  const resD = await R.replayFailedKernelReactions(A, memD as never, { now: NOW, process: async (p) => { drivenD.push(p as Row) } })
  check(`R2 STARVATION ${deadFlood.length} older receipts with no lifecycle row are skipped with their reason and the newer one is still re-driven`,
    drivenD.length === 1 && drivenD[0].lifecycleEventId === uuid(7001) && resD.skipped.filter((x) => x.reason === "lifecycle_row_missing").length === deadFlood.length, { driven: drivenD.length, skipped: resD.skipped.length })
  // The per-tick work stays bounded: at most KERNEL_REPLAY_BATCH re-drives; the rest wait for the next tick, said as batch_full.
  const many = Array.from({ length: R.KERNEL_REPLAY_BATCH + 5 }, (_, i) => fresh(400 + i, 1000 - i))
  const memB = world({ agent_action_ledger: many, lifecycle_events: many.map((_, i) => life({ id: uuid(7400 + i) })) })
  const drivenB: Row[] = []
  const resB = await R.replayFailedKernelReactions(A, memB as never, { now: NOW, process: async (p) => { drivenB.push(p as Row) } })
  check(`R2 BOUND ${many.length} re-drivable receipts: exactly ${R.KERNEL_REPLAY_BATCH} are re-driven this tick (oldest first) and 5 wait, said as batch_full`,
    drivenB.length === R.KERNEL_REPLAY_BATCH && drivenB[0].lifecycleEventId === uuid(7400) && resB.skipped.filter((x) => x.reason === "batch_full").length === 5, { driven: drivenB.length, skipped: resB.skipped })

  console.log("\n[R3 — the real action ledger]")
  const ctx = { brokerageId: A, action: "kernel.reaction.contact_created", actor: { type: "manager" as const, managerKey: "data_steward" }, subject: { type: "contact", id: ENT }, cycle: LC,
    riskClass: "COMMUNICATION" as const, systemSource: "event_reactor", detail: { event: "contact_created", lifecycle_event_id: LC, replay_envelope: { contactId: ENT } } }
  const memL = world({})
  const rec = await ledger.recordFailedAction(ctx as never, "loadPlatformHalt threw", { client: memL as never })
  const row0 = memL.tables.agent_action_ledger[0]
  check("R3 POSITIVE a pre-claim failure is recorded FAILED under the key the claim takes, with its envelope", rec.recorded === true && row0?.status === "failed" && row0?.outcome === "threw_before_claim"
    && row0?.idempotency_key === [A, "contact", ENT, ctx.action, LC].join(":") && (row0?.detail as Row)?.replay_envelope?.contactId === ENT, { rec, row0 })
  const dup = await ledger.recordFailedAction(ctx as never, "again", { client: memL as never })
  check("R3 NEGATIVE a second record of the same key is a duplicate, not a second row", dup.duplicate === true && memL.tables.agent_action_ledger.length === 1, dup)
  const noCycle = await ledger.recordFailedAction({ ...ctx, cycle: null } as never, "x", { client: memL as never })
  check("R3 NEGATIVE without a cycle nothing is recorded for replay (no idempotency, no replay)", noCycle.recorded === false && memL.tables.agent_action_ledger.length === 1, noCycle)
  let ran = 0
  await ledger.withActionLedger(ctx as never, async () => { ran++ }, { settle: () => ({ status: "executed", outcome: "reacted" }), replay: () => undefined }, { client: memL as never, now: NOW })
  check("R3 POSITIVE the replay re-claims the failed key (attempts 2) and settles it executed", ran === 1 && memL.tables.agent_action_ledger[0].status === "executed" && memL.tables.agent_action_ledger[0].attempts === 2, memL.tables.agent_action_ledger[0])
  await ledger.withActionLedger(ctx as never, async () => { ran++ }, { settle: () => ({ status: "executed", outcome: "reacted" }), replay: () => undefined }, { client: memL as never, now: NOW })
  check("R3 NEGATIVE an executed key replays nothing", ran === 1)
  const memS = world({})
  let claims: any[] = []
  for (let i = 0; i < 4; i++) {
    try {
      await ledger.withActionLedger(ctx as never, async () => { throw new Error("reactor refused") }, { settle: () => ({ status: "executed", outcome: "reacted" }), replay: (c: any) => { claims.push(c); return undefined } }, { client: memS as never, now: NOW })
    } catch { /* the throw is the failure under test */ }
  }
  const stopped = claims.find((c) => c.kind === "refused")
  check("R3 the fourth identical failure is refused loop_stopped — and the fan-out's rule refuses to act on it",
    !!stopped && new RegExp(ledger.LEDGER_LOOP_STOPPED).test(stopped.error) && !R.reactsOnNonActingClaim(stopped) && memS.tables.agent_action_ledger[0]?.outcome === ledger.LEDGER_LOOP_STOPPED,
    { claims, row: memS.tables.agent_action_ledger[0] })

  console.log("\n[R4 — wiring, over stripped source]")
  const ne = src("lib/kernel/notification-engine.ts")
  const OLD_HOOK = /replay:\s*\(claim\)\s*=>\s*\(claim\.kind\s*===\s*"refused"\s*\?\s*react\(\)/
  check("R4 POSITIVE CONTROL: the old hook (a refused claim of ANY kind reacts) is recognised", OLD_HOOK.test(`replay: (claim) => (claim.kind === "refused" ? react() : undefined),`))
  // The hook may read the claim's kind before asking the rule (the census of refusal-aware hooks reads `claim.kind`); what counts
  // is that the rule decides and the old any-refusal hook is gone.
  const ASKS_RULE = /replay:\s*\(claim\)\s*=>\s*\([^\n]*\breactsOnNonActingClaim\(/
  check("R4 the fan-out's hook asks reactsOnNonActingClaim and the old hook is gone", ASKS_RULE.test(ne) && !OLD_HOOK.test(ne))
  check("R4 CONTROL: a hook that never asks the rule is not read as asking it", !ASKS_RULE.test(`replay: (claim) => (claim.kind === "refused" && claim.error !== "x" ? react() : undefined),`))
  const REPLAY_FLAG = /reactsOnNonActingClaim\([^)]*\{\s*replaying:\s*!!params\.replaySince\s*\}\s*\)/
  check("R4 the hook tells the rule whether this run is a REPLAY (replaying: !!params.replaySince)", REPLAY_FLAG.test(ne))
  check("R4 POSITIVE CONTROL: that finder does not match a hook that drops the replay flag", !REPLAY_FLAG.test(`replay: (claim) => (reactsOnNonActingClaim(claim as { kind: string; error?: string }) ? react() : undefined),`))
  check("R4 the reaction receipt carries replay_envelope (reactionEnvelope of the params)", /const detail = \{[^}]*replay_envelope:\s*reactionEnvelope\(params\)/.test(ne))
  const body = ne.slice(ne.indexOf("export async function processKernelEvent"), ne.indexOf("\nconst KERNEL_REACTION_MANAGER"))
  check("R4 a pre-claim throw is recorded (recordFailedAction with the reaction's own key) and RETHROWN", /catch\s*\(e\)[\s\S]*recordFailedAction\(\{[\s\S]*action:\s*`kernel\.reaction\.\$\{params\.event\}`[\s\S]*cycle:\s*params\.lifecycleEventId[\s\S]*throw e/.test(body), body.slice(0, 200))
  const bell = ne.slice(ne.indexOf("notified.add(recipient.user_id)"), ne.indexOf(`.from("notifications").insert(`))
  check("R4 a replay reads the person's prior bell for this event and entity BEFORE inserting, and skips on a hit or a refused read",
    /if \(params\.replaySince\)[\s\S]*\.from\("notifications"\)\.select\("id"\)[\s\S]*\.eq\("type", params\.event\)[\s\S]*\.eq\("entity_id", params\.entityId\)[\s\S]*\.gte\("created_at", params\.replaySince\)[\s\S]*if \(hadErr\)[^\n]*continue[\s\S]*had\.length > 0\) continue/.test(bell), bell.slice(0, 300))
  const net = src("lib/intelligence/reaper-net.ts")
  check("R4 the reaper net runs the sweep on the HEALTH lane under cron_manager, before os_health",
    /domain:\s*"kernel_reaction_replay",\s*manager:\s*"cron_manager",\s*lane:\s*"health"[\s\S]{0,700}replayFailedKernelReactions\(b, svc\)/.test(net) && net.indexOf('"kernel_reaction_replay"') < net.indexOf('domain: "os_health"'))
  const route = src("app/api/cron/manager-signals/route.ts")
  check("R4 the manager-signals cron runs the health lane over every tenant", /runReaperNet\(t\.id, supabase, \{ lane: "health" \}\)/.test(route) && /from\("brokerages"\)\.select\("id"\)/.test(route))
  const reg = src("lib/kernel/manager-registry.ts")
  check("R4 the registry names cron_manager for kernel_reaction_replay (data_steward co-owns the receipt)", /kernel_reaction_replay:\s*\{\s*manager:\s*"cron_manager",\s*proof:\s*"test:kernel-reaction-replay",\s*coOwners:\s*\["data_steward"\]/.test(reg))
  const mod = src("lib/kernel/kernel-reaction-replay.ts")
  check("R4 the sweep's default processor IS processKernelEvent (no second fan-out)", /import\("@\/lib\/kernel\/notification-engine"\)[\s\S]{0,80}await processKernelEvent\(p\)/.test(mod) && !/dispatchKernelEvent/.test(mod))

  console.log(`\nKERNEL_REACTION_REPLAY ${passed}/${failed}`)
  console.log(`${passed} passed, ${failed} failed`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
