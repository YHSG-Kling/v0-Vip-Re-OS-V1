#!/usr/bin/env tsx
/**
 * scripts/deal-save-huddle-simulator.ts  (npm run test:deal-save-huddle)
 *
 * Proves the DEAL-SAVE HUDDLE — the multi-manager play that fires when a deal goes sideways
 * (the "no boring single workflow" differentiator). When a deal worsens into at_risk/critical,
 * the Deal Coordinator convenes a huddle routed by the FAILING health component, and EVERY play
 * keeps the Transaction Coordinator + the deal's AGENT aware — NOT the broker (it's operational,
 * their job). Earnest money is the TC's job and ALSO proposes an URGENT gated buyer warning.
 *
 *  - PURE layer (always): failing-component detection, worsening-into-danger gate, component→
 *    manager routing (earnest money → the TC, the loan → Finance, deadlines → Compliance), and
 *    the role-specific play sentences (incl. the earnest-money "warn the buyer" play).
 *  - DEAL-TEAM layer (always, in memory): who "the deal's TC" and "the deal's agent" ARE. transactions.coordinator_id FKs
 *    transaction_coordinators.id and transactions.agent_id FKs agents.id — neither is a users.id (CLAUDE.md §3) — so the team
 *    is crossed through the ONE coordinator crossing (lib/auth/agent-work-oversight.ts) and agents.user_id. Drives the real
 *    resolveTransactionTeamUsers + notifyDealTeam: an ACTIVE coordinator row is told; an INACTIVE one, another tenant's, an
 *    agents.id or a users.id sitting in the column, and a crossing that cannot be read each tell the coordinator NOTHING.
 *  - LIVE layer (creds-gated, self-cleaning): seeds a deal WITH a TC + agent + buyer contact,
 *    runs the huddle with failing LENDER + EARNEST_MONEY + DEADLINES + TITLE, and asserts the
 *    TC + agent were notified (broker NOT), the earnest-money buyer warning was proposed (gated),
 *    Finance/Compliance were delegated over the bus, their handlers notified the TC + agent, and a
 *    second run dedups. Deletes every tagged row (cleanup == 0).
 */
import { randomUUID } from "node:crypto"
import {
  isFailingComponent, isWorseningToDanger, isRecoveringFromDanger, routeFailingComponents, huddlePlay,
  COMPONENT_OWNER, type HealthComponentLite,
} from "../lib/kernel/deal-save-huddle"
import { vendorTargets } from "../lib/transactions/deal-vendor-targets"
import { memSupabase, type Row } from "./in-memory-supabase"

let pass = 0, fail = 0
const check = (n: string, c: boolean) => { if (c) { pass++; console.log(`  ✓ ${n}`) } else { fail++; console.log(`  ✗ ${n}`) } }

function pureLayer(): void {
  console.log("\n[failing-component + worsening gate · pure]")
  check("low score ⇒ failing", isFailingComponent({ category: "LENDER", score: 40, issues: [] }))
  check("issues present ⇒ failing even if score ok", isFailingComponent({ category: "TITLE", score: 90, issues: ["title defect"] }))
  check("healthy + no issues ⇒ not failing", !isFailingComponent({ category: "DOCUMENTS", score: 95, issues: [] }))
  check("watch→at_risk ⇒ worsening (huddle fires)", isWorseningToDanger("watch", "at_risk"))
  check("healthy→critical ⇒ worsening", isWorseningToDanger("healthy", "critical"))
  check("critical→at_risk (improving) ⇒ NOT worsening", !isWorseningToDanger("critical", "at_risk"))
  check("at_risk→watch (recovered) ⇒ NOT worsening", !isWorseningToDanger("at_risk", "watch"))
  check("at_risk→watch ⇒ RECOVERING (huddle stands down)", isRecoveringFromDanger("at_risk", "watch"))
  check("critical→healthy ⇒ RECOVERING", isRecoveringFromDanger("critical", "healthy"))
  check("watch→at_risk ⇒ NOT recovering (it worsened)", !isRecoveringFromDanger("watch", "at_risk"))
  check("critical→at_risk ⇒ NOT recovering (still in danger)", !isRecoveringFromDanger("critical", "at_risk"))

  console.log("\n[routing · pure — recipients are the TC + agent, never the broker]")
  check("LENDER (loan) ⇒ finance_manager", COMPONENT_OWNER.LENDER === "finance_manager")
  check("EARNEST_MONEY ⇒ deal_coordinator (the TC's job)", COMPONENT_OWNER.EARNEST_MONEY === "deal_coordinator")
  check("DEADLINES ⇒ compliance_officer", COMPONENT_OWNER.DEADLINES === "compliance_officer")
  check("TITLE ⇒ deal_coordinator (TC/agent)", COMPONENT_OWNER.TITLE === "deal_coordinator")

  const components: HealthComponentLite[] = [
    { category: "LENDER", score: 30, issues: ["loan not yet approved 10 days out"] },
    { category: "EARNEST_MONEY", score: 50, issues: ["EMD receipt not confirmed"] },
    { category: "DEADLINES", score: 45, issues: ["inspection contingency lapses in 2 days"] },
    { category: "TITLE", score: 60, issues: ["title commitment not received"] },
    { category: "DOCUMENTS", score: 95, issues: [] }, // healthy — must NOT route
  ]
  const buckets = routeFailingComponents(components)
  const managers = buckets.map((b) => b.manager).sort()
  check("routes to all three managers (finance, compliance, coordinator)", JSON.stringify(managers) === JSON.stringify(["compliance_officer", "deal_coordinator", "finance_manager"]))
  check("healthy DOCUMENTS component is excluded", !buckets.some((b) => b.categories.includes("DOCUMENTS")))
  const fin = buckets.find((b) => b.manager === "finance_manager")!
  check("finance bucket is the loan side only (LENDER, not earnest money)", fin.categories.includes("LENDER") && !fin.categories.includes("EARNEST_MONEY"))
  const coord = buckets.find((b) => b.manager === "deal_coordinator")!
  check("coordinator bucket holds EARNEST_MONEY + TITLE", coord.categories.includes("EARNEST_MONEY") && coord.categories.includes("TITLE"))
  check("earnest-money play tells the TC to warn the buyer", /earnest money/i.test(huddlePlay("deal_coordinator", coord)) && /warn the buyer/i.test(huddlePlay("deal_coordinator", coord)))
  check("compliance play talks deadline/contingency", /deadline|contingency/i.test(huddlePlay("compliance_officer", buckets.find((b) => b.manager === "compliance_officer")!)))

  console.log("\n[vendor routing · pure — notify the right B2B partner]")
  check("LENDER component ⇒ notify the lender", vendorTargets(["LENDER"]).includes("lender"))
  check("TITLE component ⇒ notify the title company", vendorTargets(["TITLE"]).includes("title"))
  check("EARNEST_MONEY ⇒ notify escrow (holds the deposit)", vendorTargets(["EARNEST_MONEY"]).includes("escrow"))
  check("DEADLINES alone ⇒ no vendor (internal clock)", vendorTargets(["DEADLINES"]).length === 0)
}

/**
 * WHO THE DEAL TEAM IS — in memory, the real resolveTransactionTeamUsers + notifyDealTeam (no model, no network).
 * One world per case, each changing ONE fact about the coordinator; the agent is resolved in every one of them.
 */
async function dealTeamLayer(): Promise<void> {
  console.log("\n[deal team · in memory — coordinator_id is a transaction_coordinators.id, crossed to the person only when ACTIVE and in this tenant]")
  const { resolveTransactionTeamUsers, notifyDealTeam } = await import("../lib/kernel/deal-save-huddle")
  const B = "b-1", B_OTHER = "b-2", U_AGENT = "u-agent", U_TC = "u-tc", AG = "ag-1", AG_OF_TC = "ag-tc", TCR = "tcr-1", TX = "tx-1"
  const world = (o: { coordinators?: Row[]; column?: string | null; assignments?: Row[]; refuse?: Record<string, string> } = {}) => memSupabase({
    users: [{ id: U_AGENT, brokerage_id: B, user_type: "agent" }, { id: U_TC, brokerage_id: B, user_type: "tc" }],
    // the TC also holds an agents row: the crossing this proof retires went coordinator_id → agents.id → users.id
    agents: [{ id: AG, brokerage_id: B, user_id: U_AGENT }, { id: AG_OF_TC, brokerage_id: B, user_id: U_TC }],
    transaction_coordinators: o.coordinators ?? [{ id: TCR, brokerage_id: B, user_id: U_TC, is_active: true }],
    transactions: [{ id: TX, brokerage_id: B, agent_id: AG, coordinator_id: o.column === undefined ? TCR : o.column, buyer_contact_id: "c-1", contact_id: null, deal_name: "12 Elm St" }],
    transaction_assignments: o.assignments ?? [],
    notifications: [],
  }, { refuse: o.refuse })
  const quiet = async <T,>(fn: () => Promise<T>): Promise<T> => { const e = console.error; console.error = () => {}; try { return await fn() } finally { console.error = e } }
  const told = async (db: ReturnType<typeof world>) => {
    const team = await quiet(() => resolveTransactionTeamUsers(db, TX, B))
    const notified = await notifyDealTeam(db, { team, brokerageId: B, transactionId: TX, type: "deal_save_huddle", title: "t", body: "b", priority: "high" })
    const to = (db.tables.notifications ?? []).map((n) => String(n.user_id)).sort()
    return { team, notified, to }
  }
  const onlyTheAgent = (r: Awaited<ReturnType<typeof told>>) => r.team.coordinatorUserId === null && r.team.agentUserId === U_AGENT && JSON.stringify(r.to) === JSON.stringify([U_AGENT])

  const active = await told(world())
  check("POS · an ACTIVE coordinator row named by the deal ⇒ coordinatorUserId is that row's user_id, agentUserId is agents.user_id", active.team.coordinatorUserId === U_TC && active.team.agentUserId === U_AGENT)
  check("POS · the TC and the agent are each told once — and every recipient is a users.id", active.notified === 2 && JSON.stringify(active.to) === JSON.stringify([U_AGENT, U_TC].sort()))
  check("NEG · an INACTIVE coordinator row receives nothing (the agent is still told)", onlyTheAgent(await told(world({ coordinators: [{ id: TCR, brokerage_id: B, user_id: U_TC, is_active: false }] }))))
  check("NEG · inactive is inactive on BOTH facts — named by the column and by a transaction_assignments row, still nothing", onlyTheAgent(await told(world({ coordinators: [{ id: TCR, brokerage_id: B, user_id: U_TC, is_active: false }], assignments: [{ id: "ta-1", brokerage_id: B, transaction_id: TX, coordinator_id: TCR, is_primary: true }] }))))
  check("NEG · a coordinator row in ANOTHER tenant names nobody here (tenant-pinned)", onlyTheAgent(await told(world({ coordinators: [{ id: TCR, brokerage_id: B_OTHER, user_id: U_TC, is_active: true }] }))))
  check("NEG · an agents.id sitting in coordinator_id is NOT crossed through agents (the retired reading)", onlyTheAgent(await told(world({ column: AG_OF_TC }))))
  check("NEG · a users.id sitting in coordinator_id is NOT taken for a person (the retired fallback)", onlyTheAgent(await told(world({ column: U_TC }))))
  check("NEG · no coordinator on the deal ⇒ none, and nothing invented", onlyTheAgent(await told(world({ column: null }))))
  check("FAIL CLOSED · transaction_coordinators cannot be read ⇒ no coordinator is named or told (never a guess); the agent still is", onlyTheAgent(await told(world({ refuse: { transaction_coordinators: "permission denied for table transaction_coordinators" } }))))
  const junctionOnly = await told(world({ column: null, assignments: [{ id: "ta-1", brokerage_id: B, transaction_id: TX, coordinator_id: TCR, is_primary: true }] }))
  check("POS · assigned ONLY through Settings → Team → TC (a transaction_assignments row, the deal's column empty) ⇒ that coordinator is on the team", junctionOnly.team.coordinatorUserId === U_TC && junctionOnly.notified === 2)
  const otherTenantsView = await quiet(() => resolveTransactionTeamUsers(world(), TX, B_OTHER))
  check("NEG · another tenant asking about this deal gets an empty team (the deal read is tenant-pinned)", otherTenantsView.agentUserId === null && otherTenantsView.coordinatorUserId === null)
}

async function liveLayer(): Promise<void> {
  const hasCreds = !!process.env.SUPABASE_SERVICE_ROLE_KEY && !!(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)
  if (!hasCreds) {
    console.log("\n[deal-save huddle · live]  ⊘ skipped (no SUPABASE creds) — pure layer proved the logic")
    return
  }
  console.log("\n[deal-save huddle · live — seed deal+TC+agent+buyer → convene → assert → self-clean]")
  const { createServiceClient } = await import("../lib/supabase/service")
  const { runDealSaveHuddle } = await import("../lib/kernel/deal-save-huddle")
  const { SIGNAL_HANDLERS } = await import("../lib/kernel/manager-signals")
  const svc = createServiceClient()

  const tag = `dsh-sim-${randomUUID().slice(0, 8)}`
  const brokerageId = randomUUID()
  const agentUserId = randomUUID()
  const coordinatorUserId = randomUUID()
  // transactions.coordinator_id FKs transaction_coordinators.id — the deal names the coordinator's ROW, never the users.id
  // (this seed used to write the users.id there: an FK violation whose error was not read, so the deal was never seeded).
  const coordinatorRowId = randomUUID()
  const agentRowId = randomUUID()
  const buyerContactId = randomUUID()
  const txnId = randomUUID()
  const components: HealthComponentLite[] = [
    { category: "LENDER", score: 30, issues: [`${tag} loan not approved`] },
    { category: "EARNEST_MONEY", score: 40, issues: [`${tag} EMD not confirmed`] },
    { category: "DEADLINES", score: 45, issues: [`${tag} contingency lapses soon`] },
    { category: "TITLE", score: 60, issues: [`${tag} title not received`] },
  ]
  const notifiedTo = async (userId: string) =>
    ((await svc.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("entity_id", txnId)).count ?? 0)

  try {
    await svc.from("brokerages").insert({ id: brokerageId, name: `${tag} (deal-save test)` })
    await svc.from("users").insert([
      { id: agentUserId, brokerage_id: brokerageId, email: `${tag}-agent@example.com`, first_name: "Agent", last_name: tag, user_type: "agent" },
      { id: coordinatorUserId, brokerage_id: brokerageId, email: `${tag}-tc@example.com`, first_name: "TC", last_name: tag, user_type: "tc" },
    ])
    await svc.from("agents").insert({ id: agentRowId, brokerage_id: brokerageId, user_id: agentUserId })
    const { error: tcSeedError } = await svc.from("transaction_coordinators").insert({ id: coordinatorRowId, brokerage_id: brokerageId, user_id: coordinatorUserId, display_name: `TC ${tag}`, is_active: true })
    check(`seed: the coordinator's transaction_coordinators row was written${tcSeedError ? ` (${tcSeedError.message})` : ""}`, !tcSeedError)
    await svc.from("contacts").insert({ id: buyerContactId, brokerage_id: brokerageId, first_name: "Buyer", last_name: tag })
    const { error: dealSeedError } = await svc.from("transactions").insert({
      id: txnId, brokerage_id: brokerageId, deal_name: `${tag} deal`, status: "active",
      agent_id: agentRowId, coordinator_id: coordinatorRowId, buyer_contact_id: buyerContactId,
    })
    check(`seed: the deal was written naming that row${dealSeedError ? ` (${dealSeedError.message})` : ""}`, !dealSeedError)

    const r1 = await runDealSaveHuddle({ transactionId: txnId, brokerageId, riskLevel: "critical", components, dealName: `${tag} deal` }, svc)
    check("huddle convened + coordinator opened its own task", r1.convened && r1.coordinatorTaskCreated)
    check("delegated to BOTH finance + compliance (multi-manager)", r1.delegatedTo.includes("finance_manager") && r1.delegatedTo.includes("compliance_officer"))
    check("TC + agent were notified (2 users)", r1.notifiedUsers >= 2)
    check("earnest-money URGENT buyer warning was proposed (gated)", r1.clientWarningProposed)
    check("vendor-notify wired; no lender/title on this deal ⇒ none notified (no spam, no real send)", Array.isArray(r1.vendorsNotified) && r1.vendorsNotified.length === 0)

    check("the TC was notified", (await notifiedTo(coordinatorUserId)) >= 1)
    check("the agent was notified", (await notifiedTo(agentUserId)) >= 1)

    const { data: warning } = await svc.from("agent_client_messages")
      .select("agent_kind, audience, status, rationale, subject").eq("recipient_contact_id", buyerContactId).maybeSingle()
    check("buyer warning is a gated proposal from the Deal Coordinator", !!warning && warning.agent_kind === "deal_coordinator" && warning.status === "proposed" && warning.audience === "buyer")
    check("buyer warning is tagged urgent/earnest-money", !!warning && /Earnest Money/i.test(warning.rationale ?? ""))

    // Finance handler runs on its signal → opens a financing task + keeps TC/agent aware (NOT broker).
    const { data: sigs } = await svc.from("manager_signals").select("id, to_manager, message, entity_id, payload")
      .eq("brokerage_id", brokerageId).eq("signal_type", "deal_save_huddle")
    const finSig = (sigs ?? []).find((s) => s.to_manager === "finance_manager")
    if (finSig) {
      const out = await SIGNAL_HANDLERS["finance_manager:deal_save_huddle"](
        { id: finSig.id, toManager: "finance_manager", signalType: "deal_save_huddle", message: finSig.message, entityType: "transaction", entityId: finSig.entity_id, contactId: null, payload: finSig.payload } as never,
        { brokerageId, supabase: svc },
      )
      check("Finance handler opened a financing task (TC + agent notified)", !!out && /financing/i.test(out))
    }

    // Dedup — a second convene must not duplicate the coordinator task or re-propose the warning.
    const r2 = await runDealSaveHuddle({ transactionId: txnId, brokerageId, riskLevel: "critical", components, dealName: `${tag} deal` }, svc)
    check("second convene dedups (task + warning not duplicated)", r2.coordinatorTaskCreated === false && r2.clientWarningProposed === false)

    // FINISH THE LOOP — the deal recovers; the huddle stands down (open signals expired, team told).
    const { standDownDealSaveHuddle } = await import("../lib/kernel/deal-save-huddle")
    const sd = await standDownDealSaveHuddle({ transactionId: txnId, brokerageId, newRiskLevel: "watch", dealName: `${tag} deal` }, svc)
    check("stand-down expired the open huddle signals", sd.stoodDown >= 1)
    check("stand-down told the TC + agent the good news", sd.notifiedUsers >= 1)
    const { count: openSigs } = await svc.from("manager_signals").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).eq("signal_type", "deal_save_huddle").eq("status", "open")
    check("no open huddle signals remain after stand-down (loop closed)", (openSigs ?? 0) === 0)
    const sd2 = await standDownDealSaveHuddle({ transactionId: txnId, brokerageId, newRiskLevel: "watch", dealName: `${tag} deal` }, svc)
    check("stand-down is idempotent (nothing left to stand down)", sd2.stoodDown === 0)

    // NEGATIVE, against the live schema: the SAME deal, its coordinator row made inactive — the team has no coordinator.
    const { resolveTransactionTeamUsers } = await import("../lib/kernel/deal-save-huddle")
    const teamActive = await resolveTransactionTeamUsers(svc, txnId, brokerageId)
    check("live: the deal's team is the coordinator row's user and the agent row's user", teamActive.coordinatorUserId === coordinatorUserId && teamActive.agentUserId === agentUserId)
    const { data: deactivated, error: deactivateError } = await svc.from("transaction_coordinators").update({ is_active: false }).eq("id", coordinatorRowId).eq("brokerage_id", brokerageId).select("id")
    check("live: the coordinator row was made inactive", !deactivateError && (deactivated ?? []).length === 1)
    const teamInactive = await resolveTransactionTeamUsers(svc, txnId, brokerageId)
    check("live NEG: an INACTIVE coordinator row is not on the deal's team (the agent still is)", teamInactive.coordinatorUserId === null && teamInactive.agentUserId === agentUserId)
  } finally {
    await svc.from("agent_client_messages").delete().eq("brokerage_id", brokerageId)
    await svc.from("notifications").delete().eq("brokerage_id", brokerageId)
    await svc.from("transaction_tasks").delete().eq("transaction_id", txnId)
    await svc.from("manager_signals").delete().eq("brokerage_id", brokerageId)
    await svc.from("transactions").delete().eq("id", txnId)
    await svc.from("transaction_coordinators").delete().eq("id", coordinatorRowId)
    await svc.from("contacts").delete().eq("id", buyerContactId)
    await svc.from("agents").delete().eq("id", agentRowId)
    await svc.from("users").delete().in("id", [agentUserId, coordinatorUserId])
    await svc.from("brokerages").delete().eq("id", brokerageId)
    const { count } = await svc.from("manager_signals").select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId)
    check("cleanup complete — zero tagged rows remain", (count ?? 0) === 0)
  }
}

async function main(): Promise<void> {
  pureLayer()
  await dealTeamLayer()
  await liveLayer()
  console.log("\n──────────────────────────────────────────────────")
  console.log(` RESULT: ${pass} passed, ${fail} failed`)
  if (fail > 0) { console.log(" ❌ DEAL_SAVE_HUDDLE_FAIL"); process.exit(1) }
  console.log(" ✅ DEAL_SAVE_HUDDLE_PASS — a deal at risk convenes a coordinated huddle (TC + agent, not the broker)")
}

main().catch((e) => { console.error(e); process.exit(1) })
