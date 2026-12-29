// lib/commission/payout-topology.ts — WHO ACTUALLY SENDS THE COMMISSION MONEY (wave 157, lane 157F; owner ruling D15, 2026-11-30).
//
// Owner, verbatim: "add setting if the brokerage pays the team and agents or brokerage pays the individual agents and teams and the
// team pays their agents." Ratified D15: the brokerage's configuration selects the payee topology its EXECUTED agreements support;
// direct payment is the default where a team's authority to act as intermediary is missing; never a false "final payee paid".
//
// THIS MODULE IS PURE (no I/O, no clock). It does NOT compute a commission. The one calculator is lib/commission/engine.ts and its
// waterfall; its persisted output (commission_distributions, written by waterfall/11-validate-persist.ts) is the INPUT here. What
// this module derives from that output is the SETTLEMENT-RESPONSIBILITY GRAPH:
//
//   obligations  one per payable waterfall line — payee + amount. IDENTICAL under both topologies (the amounts are the
//                waterfall's, summed with their m690 corrections; nothing is re-priced).
//   edges        payer → payee payments that discharge those obligations. ONLY these differ between topologies:
//                  direct        brokerage → team (the team's own share) · brokerage → each agent
//                  via team      brokerage → team (the team's share + its team-paid members' shares) · team → each team-paid member
//   retained     the brokerage's own lines (company dollar, agent fees, royalty) — owed TO the brokerage, never paid out.
//
// The rules a payment is admitted under (admitSettlementPayment) are here too, so the I/O writer (lib/commission/settlement-ledger.ts)
// and the proof (scripts/wave157-f-guard.ts) judge the same function:
//   · a team cannot distribute money it never received (team → member is bounded by brokerage → team net received);
//   · the brokerage cannot record a payment a TEAM makes, and cannot pay a team-paid agent directly (no such edge exists);
//   · an agent is NOT paid because the team received its share — the member's line is paid only by its own team → member leg;
//   · no payment above what is still owed on its line (no double credit); a reversal restores exactly what it reverses;
//   · the platform made no transfer — 'provider_transfer' is refused here (attested EXTERNAL payments only).

export type Ymd = string

// ── The setting (brokerage_settings.settings[COMMISSION_PAYMENT_TOPOLOGY_SETTINGS_KEY]) ──────────────────────────────────────────

export const COMMISSION_PAYMENT_TOPOLOGY_SETTINGS_KEY = "commission_payment_topology"

export const COMMISSION_PAYMENT_TOPOLOGIES = [
  "brokerage_direct_to_team_and_agents",
  "brokerage_to_team__team_to_member_agents",
] as const
export type CommissionPaymentTopology = (typeof COMMISSION_PAYMENT_TOPOLOGIES)[number]

/** D15: direct payment is the default — every tenant that never chose, and every team without intermediary authority. */
export const DEFAULT_COMMISSION_PAYMENT_TOPOLOGY: CommissionPaymentTopology = "brokerage_direct_to_team_and_agents"

/**
 * Plain language — the screen never shows the enum. WHO pays is the tenant's own payer, in the ONE presenter's words
 * (lib/errors tenantPayerWords: "your brokerage" / "your team" / "your account"), never a hard-coded "the brokerage pays"
 * (owner, 2026-11-11: a tenant that is not a brokerage never reads that it is). The caller resolves the payer from the session's
 * tenant (resolveTenantPayer) and passes its words; pure, so the action and the proof judge the same sentence.
 */
export function commissionPaymentTopologyLabel(topology: CommissionPaymentTopology, words: Pick<import("@/lib/errors").TenantPayerWords, "payer">): string {
  const who = words.payer ? `${words.payer.charAt(0).toUpperCase()}${words.payer.slice(1)}` : "Your account"
  return topology === "brokerage_to_team__team_to_member_agents"
    ? `${who} pays each team its share plus its agents' shares, and the team pays its own agents`
    : `${who} pays each team its share and pays every agent directly`
}

/** The actor-neutral labels (the presenter's unknown-tier payer, "your account") — for a reader that has no tenant payer in hand. */
export const COMMISSION_PAYMENT_TOPOLOGY_LABEL: Record<CommissionPaymentTopology, string> = {
  brokerage_direct_to_team_and_agents: commissionPaymentTopologyLabel("brokerage_direct_to_team_and_agents", { payer: "your account" }),
  brokerage_to_team__team_to_member_agents: commissionPaymentTopologyLabel("brokerage_to_team__team_to_member_agents", { payer: "your account" }),
}

export function isCommissionPaymentTopology(v: unknown): v is CommissionPaymentTopology {
  return typeof v === "string" && (COMMISSION_PAYMENT_TOPOLOGIES as readonly string[]).includes(v)
}

/** The tenant default is a dated schedule: a change applies to deals whose agreement date is on/after its effective date. */
export interface TopologyScheduleEntry {
  topology: CommissionPaymentTopology
  effective_from: Ymd
  set_by?: string | null
  reason?: string | null
}

/** A structured per-team override (mixed arrangements). `team_paid_agent_ids` null = every member of the team is team-paid. */
export interface TeamTopologyOverride {
  team_id: string
  topology: CommissionPaymentTopology
  team_paid_agent_ids: string[] | null
  effective_from: Ymd
  /** The executed team agreement this arrangement rests on (contract_signatures.id) — evidence, never a substitute for it. */
  agreement_signature_id: string | null
  set_by?: string | null
}

/** Tax / 1099 responsibility — RECORDED by the brokerage per team, effective-dated; never inferred from who pays (item 4). */
export const TAX_RESPONSIBILITY_VALUES = ["brokerage", "team", "not_recorded"] as const
export type TaxResponsibility = (typeof TAX_RESPONSIBILITY_VALUES)[number]
export const TAX_RESPONSIBILITY_LABEL: Record<TaxResponsibility, string> = {
  brokerage: "The brokerage's record: the brokerage issues the 1099",
  team: "The brokerage's record: the team issues the 1099",
  not_recorded: "Not recorded",
}
/** Said beside every tax record: it is the brokerage's own record, not a tax conclusion. */
export const TAX_RESPONSIBILITY_NOTICE = "This is the brokerage's own record of who issues the 1099 — not tax advice. Confirm with your accountant."
export interface TaxResponsibilityEntry { team_id: string; value: TaxResponsibility; effective_from: Ymd; set_by?: string | null }

export interface CommissionPaymentTopologySetting {
  schedule: TopologyScheduleEntry[]
  team_overrides: TeamTopologyOverride[]
  tax_responsibility: TaxResponsibilityEntry[]
}

const YMD = /^\d{4}-\d{2}-\d{2}$/
const UUIDISH = /^[0-9a-f-]{8,}$/i

/** PURE — read the stored JSON tolerantly. A malformed entry is DROPPED and said, never guessed into a route. */
export function parseTopologySetting(raw: unknown): { setting: CommissionPaymentTopologySetting; findings: string[] } {
  const findings: string[] = []
  const setting: CommissionPaymentTopologySetting = { schedule: [], team_overrides: [], tax_responsibility: [] }
  if (raw == null) return { setting, findings }
  if (typeof raw !== "object" || Array.isArray(raw)) return { setting, findings: ["the payment-topology setting is not an object — ignored (direct payment applies)"] }
  const r = raw as Record<string, unknown>
  for (const e of Array.isArray(r.schedule) ? r.schedule : []) {
    const x = (e ?? {}) as Record<string, unknown>
    if (!isCommissionPaymentTopology(x.topology) || typeof x.effective_from !== "string" || !YMD.test(x.effective_from)) {
      findings.push("a tenant payment-topology entry is malformed — ignored")
      continue
    }
    setting.schedule.push({ topology: x.topology, effective_from: x.effective_from, set_by: (x.set_by as string) ?? null, reason: (x.reason as string) ?? null })
  }
  for (const e of Array.isArray(r.team_overrides) ? r.team_overrides : []) {
    const x = (e ?? {}) as Record<string, unknown>
    const ids = x.team_paid_agent_ids
    const idsOk = ids === null || ids === undefined || (Array.isArray(ids) && ids.every((i) => typeof i === "string" && UUIDISH.test(i)))
    if (typeof x.team_id !== "string" || !UUIDISH.test(x.team_id) || !isCommissionPaymentTopology(x.topology) || typeof x.effective_from !== "string" || !YMD.test(x.effective_from) || !idsOk) {
      findings.push("a team payment-topology override is malformed — ignored")
      continue
    }
    setting.team_overrides.push({
      team_id: x.team_id,
      topology: x.topology,
      team_paid_agent_ids: Array.isArray(ids) ? (ids as string[]) : null,
      effective_from: x.effective_from,
      agreement_signature_id: typeof x.agreement_signature_id === "string" ? x.agreement_signature_id : null,
      set_by: (x.set_by as string) ?? null,
    })
  }
  for (const e of Array.isArray(r.tax_responsibility) ? r.tax_responsibility : []) {
    const x = (e ?? {}) as Record<string, unknown>
    if (typeof x.team_id !== "string" || !UUIDISH.test(x.team_id) || !(TAX_RESPONSIBILITY_VALUES as readonly unknown[]).includes(x.value) || typeof x.effective_from !== "string" || !YMD.test(x.effective_from)) {
      findings.push("a team tax-responsibility record is malformed — ignored (reads as not recorded)")
      continue
    }
    setting.tax_responsibility.push({ team_id: x.team_id, value: x.value as TaxResponsibility, effective_from: x.effective_from, set_by: (x.set_by as string) ?? null })
  }
  return { setting, findings }
}

/** PURE — the tax / 1099 record in force for a team on a deal's date. Not on a team, or nothing recorded → 'not_recorded'. Never
 *  derived from the payment route. */
export function taxResponsibilityFor(setting: CommissionPaymentTopologySetting, teamId: string | null, asOf: Ymd): TaxResponsibility {
  if (!teamId) return "not_recorded"
  return inForce(setting.tax_responsibility.filter((t) => t.team_id === teamId), asOf)?.value ?? "not_recorded"
}

/** PURE — the latest entry in force on `asOf` (effective_from ≤ asOf). Ties: the later-listed entry wins (appended last). */
function inForce<T extends { effective_from: Ymd }>(entries: readonly T[], asOf: Ymd): T | null {
  let pick: T | null = null
  for (const e of entries) if (e.effective_from <= asOf && (!pick || e.effective_from >= pick.effective_from)) pick = e
  return pick
}

// ── The route one payee's commission travels ────────────────────────────────────────────────────────────────────────────

export type RouteSource = "not_on_a_team" | "executed_agreement" | "team_override" | "tenant_setting" | "platform_default" | "frozen_at_first_payment"

export interface RouteDecision {
  route: "direct" | "via_team"
  /** The team the money would travel through (null when not on a team). */
  teamId: string | null
  source: RouteSource
  findings: string[]
}

/** The producing agent's executed team agreement IN FORCE on the deal's date (contract_signatures 'team_agreement', fully signed). */
export interface ExecutedTeamAgreement {
  id: string
  /** What the executed agreement itself says about who pays this agent, when it says so (field_values.commission_paid_by). */
  commissionPaidBy: "team" | "brokerage" | null
}

/** PURE — read `commission_paid_by` off an executed agreement's field values. Anything else = the agreement is silent. */
export function commissionPaidByFromFieldValues(fieldValues: unknown): "team" | "brokerage" | null {
  if (!fieldValues || typeof fieldValues !== "object") return null
  const v = String((fieldValues as Record<string, unknown>).commission_paid_by ?? "").trim().toLowerCase()
  return v === "team" ? "team" : v === "brokerage" ? "brokerage" : null
}

/**
 * PURE — which route a member agent's commission travels on a deal judged on `asOf`.
 *   1. not on a team → direct.
 *   2. an EXECUTED team agreement that states who pays → that, whatever the setting says (executed agreements override settings).
 *   3. the team's override in force on the deal's date (mixed: only the named agents are team-paid) → else the tenant schedule in
 *      force on the deal's date → else the platform default (direct).
 *   4. a team route with NO executed team agreement in force → direct (D15: the team's authority to act as intermediary is missing).
 */
export function resolvePayeeRoute(input: {
  setting: CommissionPaymentTopologySetting
  asOf: Ymd
  teamId: string | null
  agentId: string
  executedTeamAgreement: ExecutedTeamAgreement | null
}): RouteDecision {
  const { setting, asOf, teamId, agentId, executedTeamAgreement } = input
  if (!teamId) return { route: "direct", teamId: null, source: "not_on_a_team", findings: [] }
  const said = executedTeamAgreement?.commissionPaidBy ?? null
  if (said === "brokerage") return { route: "direct", teamId, source: "executed_agreement", findings: [`the executed team agreement (${executedTeamAgreement!.id}) says this agent is paid directly, not through the team`] }
  if (said === "team") return { route: "via_team", teamId, source: "executed_agreement", findings: [`the executed team agreement (${executedTeamAgreement!.id}) says the team pays this agent`] }

  let wanted: CommissionPaymentTopology = DEFAULT_COMMISSION_PAYMENT_TOPOLOGY
  let source: RouteSource = "platform_default"
  const findings: string[] = []
  const override = inForce(setting.team_overrides.filter((o) => o.team_id === teamId), asOf)
  if (override) {
    source = "team_override"
    wanted = override.topology
    if (wanted === "brokerage_to_team__team_to_member_agents" && override.team_paid_agent_ids && !override.team_paid_agent_ids.includes(agentId)) {
      return { route: "direct", teamId, source, findings: ["the team's arrangement names other agents as team-paid — this agent is paid directly, not through the team"] }
    }
    if (override.agreement_signature_id && executedTeamAgreement && override.agreement_signature_id !== executedTeamAgreement.id) {
      findings.push(`the team's arrangement cites agreement ${override.agreement_signature_id}, but the executed agreement in force on ${asOf} is ${executedTeamAgreement.id}`)
    }
  } else {
    const entry = inForce(setting.schedule, asOf)
    if (entry) { wanted = entry.topology; source = "tenant_setting" }
  }
  if (executedTeamAgreement && !said && wanted === "brokerage_to_team__team_to_member_agents") {
    findings.push("the signed team agreement does not record who pays (no commission_paid_by field) — this arrangement comes from the brokerage's setting")
  }
  if (wanted === "brokerage_direct_to_team_and_agents") return { route: "direct", teamId, source, findings }
  if (!executedTeamAgreement) {
    return {
      route: "direct", teamId, source, findings: [...findings,
        `no executed team agreement is in force on ${asOf} giving the team authority to receive and pay this agent's commission — the agent is paid directly, not through the team (D15)`],
    }
  }
  return { route: "via_team", teamId, source, findings }
}

// ── The graph ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** One persisted waterfall line (commission_distributions), money in CENTS. */
export interface WaterfallLine {
  id: string
  distribution_type: string
  agent_id: string | null
  team_id: string | null
  referral_partner_id?: string | null
  amountCents: number
  status: string | null
  entry_type?: string | null
  adjusts_distribution_id?: string | null
  paid_at?: string | null
  /** m1120: 'team_share' | 'member_split' on a 'team_member' line (null = written before m1120). */
  team_line_role?: string | null
}

export type PartyType = "brokerage" | "team" | "agent" | "referral_partner" | "settlement_agent"
export interface Party { type: PartyType; id: string | null; kind?: string | null }

export interface Obligation {
  key: string
  /** The original entry and its live corrections — the rows a completed payment posts. */
  distributionId: string
  entryIds: string[]
  distributionType: string
  payee: Party
  amountCents: number
  /** Route the money travels (direct for referral / residual / a team's own share). */
  route: "direct" | "via_team"
  routeTeamId: string | null
  routeSource: RouteSource
  /** A residual awaiting the Finance Manager's review is owed but not yet payable (the existing review step). */
  held: boolean
  /** The waterfall line already reads 'paid' — every live entry of it posted (original + its corrections). */
  postedPaid: boolean
  /** The team whose tax / 1099 record applies (the routing team, the payee team, or the payee agent's team). */
  taxTeamId: string | null
}

export type Leg = "settlement_to_brokerage" | "brokerage_to_payee" | "brokerage_to_team" | "team_to_member"

export interface SettlementEdge {
  key: string
  leg: Leg
  payer: Party
  payee: Party
  amountCents: number
  /** The obligations this payment discharges (brokerage → team carries its routed members' obligations onward). */
  obligationKeys: string[]
  teamId: string | null
}

export interface SettlementGraph {
  transactionId: string
  obligations: Obligation[]
  edges: SettlementEdge[]
  retained: Array<{ distributionId: string; distributionType: string; amountCents: number }>
  /** obligation key → "direct" | "via_team:<teamId>" — frozen on the first payment row so a later setting change cannot re-route. */
  routing: Record<string, string>
  findings: string[]
}

const RETAINED_TYPES = new Set(["brokerage", "fee", "royalty"])
const LIVE = (l: WaterfallLine) => (l.status ?? "").toLowerCase() !== "voided"

/** PURE — fold m690 corrections onto their original entry; voided rows drop out. Amounts are summed, never re-priced. */
function foldWaterfallLines(lines: readonly WaterfallLine[]): Array<WaterfallLine & { entryIds: string[]; allPaid: boolean }> {
  const originals = lines.filter((l) => LIVE(l) && (l.entry_type ?? "entry") === "entry")
  const isPaid = (l: WaterfallLine) => (l.status ?? "").toLowerCase() === "paid"
  const byId = new Map(originals.map((l): [string, WaterfallLine & { entryIds: string[]; allPaid: boolean }] => [l.id, { ...l, entryIds: [l.id], allPaid: isPaid(l) }]))
  for (const c of lines) {
    if (!LIVE(c) || (c.entry_type ?? "entry") === "entry" || !c.adjusts_distribution_id) continue
    const o = byId.get(c.adjusts_distribution_id)
    if (!o) continue
    o.amountCents += c.amountCents
    o.entryIds.push(c.id)
    // A returned payment re-opens the line with an OPEN correction row (lib/kernel/financial.ts correctCommissionDistribution,
    // returnedPayment): the line reads paid again only once that row is posted.
    if (!isPaid(c)) o.allPaid = false
  }
  return [...byId.values()]
}

/**
 * PURE — the settlement-responsibility graph of ONE closing.
 *   lines           the transaction's persisted waterfall lines (the calculator's output, not re-computed)
 *   closingAgentId  transactions.agent_id / agent_commissions.agent_id — whose 'agent' line it is
 *   agentTeam       agents.id → the team an 'agent' line routes through: the DEAL'S TEAM OF RECORD (settlement-ledger.ts
 *                   loadSettlementGraph, through agreement-terms.ts resolveTeamOfRecord); agents.team_id only for a deal with no record
 *   teamLeadAgent   teams.id → the lead's agents.id: a 'team_member' line paid to the lead IS the team's own share
 *   routeFor        the decision per (agent, team) — resolvePayeeRoute, or the routing frozen at the first payment
 */
export function buildSettlementGraph(input: {
  transactionId: string
  lines: readonly WaterfallLine[]
  agentTeam: Readonly<Record<string, string | null>>
  teamLeadAgent: Readonly<Record<string, string | null>>
  routeFor: (agentId: string, teamId: string | null) => RouteDecision
  /** obligation key → route recorded on the FIRST payment row: once money moved, a later setting change cannot re-route it. */
  frozenRouting?: Readonly<Record<string, string>> | null
  settlementAgent?: { kind: string | null } | null
}): SettlementGraph {
  const findings: string[] = []
  const obligations: Obligation[] = []
  const retained: SettlementGraph["retained"] = []
  const routing: Record<string, string> = {}
  let grossCents = 0

  for (const l of foldWaterfallLines(input.lines)) {
    grossCents += l.amountCents
    if (RETAINED_TYPES.has(l.distribution_type)) { retained.push({ distributionId: l.id, distributionType: l.distribution_type, amountCents: l.amountCents }); continue }
    if (l.amountCents === 0) continue
    const key = `dist:${l.id}`
    const posted = l.allPaid
    const held = l.distribution_type === "residual" && (l.status ?? "").toLowerCase() === "pending" && !l.paid_at
    let payee: Party
    let route: RouteDecision = { route: "direct", teamId: null, source: "not_on_a_team", findings: [] }
    // THE TEAM'S SHARE vs A MEMBER'S OWN SPLIT (item 3): the calculator says which (m1120 team_line_role). Only a row written before
    // m1120 falls back to "paid to the team's lead ⇒ the team's share" — and says so, because a lead who also sells is ambiguous.
    const role = l.distribution_type === "team_member" ? (l.team_line_role ?? null) : null
    const legacyTeamShare = role === null && l.distribution_type === "team_member" && !!l.team_id && !!l.agent_id && input.teamLeadAgent[l.team_id] === l.agent_id
    if (legacyTeamShare) findings.push(`waterfall line ${l.id} predates the team-share label (m1120): read as the team's share because it is paid to the team's lead — recalculate to label it`)
    if (l.distribution_type === "team_member" && l.team_id && (role === "team_share" || legacyTeamShare)) {
      // The team-lead override is the TEAM's share (option (a): "the brokerage pays team(s) and agent(s)").
      payee = { type: "team", id: l.team_id }
    } else if (l.distribution_type === "referral") {
      payee = l.referral_partner_id ? { type: "referral_partner", id: l.referral_partner_id } : { type: "agent", id: l.agent_id }
    } else if (l.distribution_type === "residual") {
      payee = { type: "agent", id: l.agent_id }
    } else if (l.agent_id) {
      payee = { type: "agent", id: l.agent_id }
      const team = l.distribution_type === "team_member" ? l.team_id : (input.agentTeam[l.agent_id] ?? null)
      const frozen = input.frozenRouting?.[key]
      route = frozen
        ? (frozen.startsWith("via_team:")
          ? { route: "via_team", teamId: frozen.slice("via_team:".length), source: "frozen_at_first_payment", findings: [] }
          : { route: "direct", teamId: team, source: "frozen_at_first_payment", findings: [] })
        : input.routeFor(l.agent_id, team)
      for (const f of route.findings) if (!findings.includes(f)) findings.push(f)
    } else {
      findings.push(`waterfall line ${l.id} (${l.distribution_type}) names no payee — owed, but nobody can be paid it until the line is corrected`)
      continue
    }
    routing[key] = route.route === "via_team" ? `via_team:${route.teamId}` : "direct"
    obligations.push({
      key, distributionId: l.id, entryIds: l.entryIds, distributionType: l.distribution_type, payee, amountCents: l.amountCents,
      route: route.route, routeTeamId: route.route === "via_team" ? route.teamId : null, routeSource: route.source, held, postedPaid: posted,
      taxTeamId: payee.type === "team" ? payee.id
        : (l.distribution_type === "agent" || l.distribution_type === "team_member") ? (route.teamId ?? (l.agent_id ? input.agentTeam[l.agent_id] ?? null : null))
        : null,
    })
  }

  const edges = new Map<string, SettlementEdge>()
  const add = (e: Omit<SettlementEdge, "amountCents" | "obligationKeys">, o: Obligation) => {
    const cur: SettlementEdge = edges.get(e.key) ?? { ...e, amountCents: 0, obligationKeys: [] }
    cur.amountCents += o.amountCents
    cur.obligationKeys.push(o.key)
    edges.set(e.key, cur)
  }
  const BROKERAGE: Party = { type: "brokerage", id: null }
  for (const o of obligations) {
    if (o.payee.type === "team") {
      add({ key: `b>team:${o.payee.id}`, leg: "brokerage_to_team", payer: BROKERAGE, payee: o.payee, teamId: o.payee.id }, o)
    } else if (o.route === "via_team" && o.routeTeamId) {
      const team: Party = { type: "team", id: o.routeTeamId }
      add({ key: `b>team:${o.routeTeamId}`, leg: "brokerage_to_team", payer: BROKERAGE, payee: team, teamId: o.routeTeamId }, o)
      add({ key: `team:${o.routeTeamId}>${o.payee.type}:${o.payee.id}`, leg: "team_to_member", payer: team, payee: o.payee, teamId: o.routeTeamId }, o)
    } else {
      add({ key: `b>${o.payee.type}:${o.payee.id}`, leg: "brokerage_to_payee", payer: BROKERAGE, payee: o.payee, teamId: null }, o)
    }
  }
  const out = [...edges.values()]
  if (input.settlementAgent?.kind) {
    // The money's source: the title company / escrow / CLOSING ATTORNEY settles the gross to the brokerage (display only — the
    // deposit itself is recorded by lib/commission/reconcile-tracking.ts recordCommissionDepositReceived).
    out.unshift({ key: "settlement>b", leg: "settlement_to_brokerage", payer: { type: "settlement_agent", id: null, kind: input.settlementAgent.kind }, payee: BROKERAGE, amountCents: grossCents, obligationKeys: [], teamId: null })
  }
  return { transactionId: input.transactionId, obligations, edges: out, retained, routing, findings }
}

/** @proofSeam wired internally by lib/commission/settlement-ledger.ts loadSettlementGraph (a non-conserving graph is a finding there); exported for scripts/wave157-f-guard.ts to drive the positive control. */
/** PURE — the conservation identity: every obligation is discharged exactly once by its FINAL leg, and every brokerage → team edge
 *  carries exactly the obligations routed through (or owed to) that team. Returns the violations (empty = conserved). */
export function graphConservationViolations(g: SettlementGraph): string[] {
  const v: string[] = []
  const byKey = new Map(g.obligations.map((o): [string, Obligation] => [o.key, o]))
  const finalLegs = new Map<string, number>()
  for (const e of g.edges) {
    if (e.leg === "settlement_to_brokerage") continue
    const sum = e.obligationKeys.reduce((s, k) => s + (byKey.get(k)?.amountCents ?? 0), 0)
    if (sum !== e.amountCents) v.push(`edge ${e.key} carries ${e.amountCents}¢ but its obligations sum to ${sum}¢`)
    for (const k of e.obligationKeys) {
      const o = byKey.get(k)!
      const isFinal = e.leg === "team_to_member" || e.leg === "brokerage_to_payee" || (e.leg === "brokerage_to_team" && o.payee.type === "team")
      if (isFinal) finalLegs.set(k, (finalLegs.get(k) ?? 0) + 1)
    }
  }
  for (const o of g.obligations) if ((finalLegs.get(o.key) ?? 0) !== 1) v.push(`obligation ${o.key} is discharged by ${finalLegs.get(o.key) ?? 0} final legs (must be exactly 1)`)
  return v
}

// ── Payments against the graph ──────────────────────────────────────────────────────────────────────────────────────────

export const SETTLEMENT_PAYMENT_METHODS = ["ach", "check", "payroll", "wire", "other"] as const
type SettlementPaymentMethod = (typeof SETTLEMENT_PAYMENT_METHODS)[number]

export interface SettlementPaymentRow {
  id: string
  edge_key: string
  amount_cents: number
  entry_type: "payment" | "reversal"
  reverses_payment_id?: string | null
  reference?: string | null
  routing?: Record<string, string> | null
  recorded_at?: string | null
}

export type EdgeStatus = "unpaid" | "partially_paid" | "paid"
export type ObligationStatus = "held_for_review" | "unpaid" | "partially_paid" | "with_team_agent_unpaid" | "paid"

export interface EdgeState extends SettlementEdge {
  paidCents: number
  outstandingCents: number
  /** The part of this line that is a RESIDUAL still awaiting the finance review: owed, but not yet payable. A payee's own split and
   *  their residual on the same deal share ONE payment line, so a line can be partly held. */
  heldCents: number
  /** What may be recorded as paid NOW: what is outstanding minus what is held (never below zero). */
  payableCents: number
  status: EdgeStatus
}
export interface ObligationState extends Obligation { paidCents: number; status: ObligationStatus; payer: Party }

/** PURE — net cents recorded on each edge (payments minus reversals). */
function netPaidByEdge(payments: readonly SettlementPaymentRow[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const p of payments) m.set(p.edge_key, (m.get(p.edge_key) ?? 0) + Number(p.amount_cents))
  return m
}

/**
 * PURE — fold the recorded payments onto the graph. An obligation is PAID only when its FINAL leg is paid in full: for a team-paid
 * member that is the team → member leg — the brokerage paying the team leaves the member "with team, agent unpaid". A line already
 * posted 'paid' by the existing payout record (no settlement payment anywhere on it, direct route) reads paid as before.
 */
export function foldSettlementState(g: SettlementGraph, payments: readonly SettlementPaymentRow[]): { edges: EdgeState[]; obligations: ObligationState[] } {
  const net = netPaidByEdge(payments)
  const byObligation = new Map<string, SettlementEdge[]>()
  for (const e of g.edges) for (const k of e.obligationKeys) byObligation.set(k, [...(byObligation.get(k) ?? []), e])
  const legacyPaid = new Set(
    g.obligations.filter((o) => o.postedPaid && o.route === "direct" && (byObligation.get(o.key) ?? []).every((e) => !net.has(e.key))).map((o) => o.key),
  )
  const edges: EdgeState[] = g.edges.map((e): EdgeState => {
    if (e.leg === "settlement_to_brokerage") return { ...e, paidCents: 0, outstandingCents: e.amountCents, heldCents: 0, payableCents: 0, status: "unpaid" as EdgeStatus }
    const legacy = e.obligationKeys.filter((k) => legacyPaid.has(k)).reduce((s, k) => s + (g.obligations.find((o) => o.key === k)?.amountCents ?? 0), 0)
    const paid = Math.min(e.amountCents, (net.get(e.key) ?? 0) + legacy)
    const outstanding = e.amountCents - paid
    // What this line carries that is HELD (a residual awaiting the finance review) is owed but not payable — whether the line carries
    // only that residual or also something payable (the same payee's own split on the same deal lands on the same line).
    const held = e.obligationKeys.reduce((s, k) => { const o = g.obligations.find((x) => x.key === k); return s + (o?.held ? Math.max(0, o.amountCents) : 0) }, 0)
    return { ...e, paidCents: paid, outstandingCents: outstanding, heldCents: held, payableCents: Math.max(0, outstanding - held), status: outstanding <= 0 ? "paid" : paid > 0 ? "partially_paid" : "unpaid" }
  })
  const edgeState = new Map(edges.map((e): [string, EdgeState] => [e.key, e]))
  const obligations: ObligationState[] = g.obligations.map((o): ObligationState => {
    const legs = (byObligation.get(o.key) ?? []).map((e) => edgeState.get(e.key)!)
    const final = legs.find((e) => e.leg !== "brokerage_to_team" || o.payee.type === "team") ?? legs[0]
    const toTeam = legs.find((e) => e.leg === "brokerage_to_team" && o.payee.type !== "team")
    // A line's recorded money discharges what is PAYABLE on it first: a held residual takes none of it until its review releases it
    // (admitSettlementPayment refuses to record it). So a payee's own split reads paid when ITS money is paid — never "partially
    // paid" until a residual that happens to share the line is reviewed — and the held residual reads nothing paid.
    const payablePool = final ? final.amountCents - final.heldCents : 0
    const pool = o.held ? (final?.heldCents ?? 0) : payablePool
    const paidIntoPool = !final ? 0 : o.held ? Math.max(0, final.paidCents - payablePool) : Math.min(final.paidCents, payablePool)
    const settled = !!final && (final.status === "paid" || (!o.held && pool > 0 && paidIntoPool >= pool))
    const finalShare = pool <= 0 ? 0 : Math.round((paidIntoPool * o.amountCents) / pool)
    const paidCents = settled ? o.amountCents : Math.min(o.amountCents, finalShare)
    let status: ObligationStatus
    if (o.held) status = "held_for_review"
    else if (settled) status = "paid"
    else if (toTeam && toTeam.status === "paid") status = "with_team_agent_unpaid"
    else status = paidCents > 0 ? "partially_paid" : "unpaid"
    return { ...o, paidCents, status, payer: final?.payer ?? { type: "brokerage", id: null } }
  })
  return { edges, obligations }
}

export interface SettlementActor {
  /** A brokerage finance admin (lib/auth/resolve-user-role.ts isBrokerageFinanceAdmin — the m472 roster), resolved from the session. */
  financeAdmin: boolean
  /** teams.id the session user LEADS (the teams.team_lead_id fact, never a user_type). */
  ledTeamIds: readonly string[]
}

/**
 * PURE — may this actor record an attested payment of `amountCents` on `edgeKey`? Refusals are by name, in words a person can act on.
 */
export function admitSettlementPayment(input: {
  graph: SettlementGraph
  payments: readonly SettlementPaymentRow[]
  edgeKey: string
  amountCents: number
  method: string
  reference: string | null
  actor: SettlementActor
}): { ok: true; edge: EdgeState } | { ok: false; error: string } {
  const { graph, payments, edgeKey, amountCents, actor } = input
  if (input.method === "provider_transfer") {
    return { ok: false, error: "no_platform_transfer: this records a payment made OUTSIDE the platform (ACH, check, payroll, wire) — the platform did not move this money and will not record that it did" }
  }
  if (!(SETTLEMENT_PAYMENT_METHODS as readonly string[]).includes(input.method)) return { ok: false, error: "payment_method_invalid: ACH, check, payroll, wire or other" }
  if (!Number.isInteger(amountCents) || amountCents <= 0) return { ok: false, error: "amount_invalid: a payment is a positive amount in cents" }
  const state = foldSettlementState(graph, payments)
  const edge = state.edges.find((e) => e.key === edgeKey)
  if (!edge || edge.leg === "settlement_to_brokerage") {
    // The brokerage reaching straight for a team-paid agent: there is no brokerage → agent line on this deal, by design.
    const m = /^b>agent:(.+)$/.exec(edgeKey)
    const teamPaid = m ? graph.obligations.find((o) => o.payee.type === "agent" && o.payee.id === m[1] && o.route === "via_team") : null
    if (teamPaid) {
      return { ok: false, error: `team_paid_agent: this agent is paid by their team on this deal — record the brokerage's payment to the team; the agent's commission reads paid only when the team records paying them` }
    }
    return { ok: false, error: "no_such_payment_line: nobody owes this payment on this deal" }
  }
  if (edge.payer.type === "brokerage" && !actor.financeAdmin) {
    return { ok: false, error: "forbidden: only the brokerage's finance admins record what the brokerage paid" }
  }
  if (edge.payer.type === "team") {
    if (!edge.payer.id || !actor.ledTeamIds.includes(edge.payer.id)) {
      return { ok: false, error: actor.financeAdmin
        ? "team_pays_this_agent: the team pays this agent, so only the team's lead records that payment — the brokerage cannot mark a team-paid agent paid itself"
        : "forbidden: only the lead of the paying team records the team's payment to its agent" }
    }
  }
  // A RESIDUAL STILL AWAITING THE FINANCE REVIEW IS OWED BUT NOT YET PAYABLE — on a line of its own OR on a line it shares. An agent's
  // own split and their residual on the same deal are ONE payment line (brokerage → that agent). Asking "is EVERY obligation on this
  // line held?" refused the residual only when it stood alone: beside a payable split the whole line, residual included, could be
  // recorded paid before the review decided it. So the question is the AMOUNT: what is payable now is the line's outstanding minus
  // what is held (foldSettlementState payableCents).
  if (edge.heldCents > 0 && edge.payableCents <= 0) {
    return { ok: false, error: edge.heldCents >= edge.amountCents
      ? "held_for_review: this line is a residual still awaiting the finance review — it is owed but not yet payable"
      : `held_for_review: the ${edge.outstandingCents}¢ still owed on this payment line is a residual awaiting the finance review — it is owed but not yet payable` }
  }
  if (amountCents > edge.outstandingCents) {
    return { ok: false, error: `exceeds_outstanding: ${amountCents}¢ is more than the ${edge.outstandingCents}¢ still owed on this payment line — a payment is never credited twice` }
  }
  if (amountCents > edge.payableCents) {
    return { ok: false, error: `held_for_review: ${edge.heldCents}¢ of this payment line is a residual still awaiting the finance review — ${edge.payableCents}¢ is payable now; the residual is owed but not yet payable` }
  }
  const ref = (input.reference ?? "").trim()
  if (ref) {
    const dupe = payments.find((p) => p.edge_key === edgeKey && p.entry_type === "payment" && (p.reference ?? "").trim() === ref && !payments.some((r) => r.reverses_payment_id === p.id))
    if (dupe) return { ok: false, error: `duplicate_reference: payment reference "${ref}" is already recorded on this line — one external payment is recorded once` }
  }
  if (edge.leg === "team_to_member" && edge.payer.id) {
    // A team cannot distribute money it never received.
    const net = netPaidByEdge(payments)
    const received = net.get(`b>team:${edge.payer.id}`) ?? 0
    const paidOut = graph.edges.filter((e) => e.leg === "team_to_member" && e.payer.id === edge.payer.id).reduce((s, e) => s + (net.get(e.key) ?? 0), 0)
    if (paidOut + amountCents > received) {
      return { ok: false, error: `team_has_not_received: the team has received ${received}¢ from the brokerage on this deal and already paid out ${paidOut}¢ — it cannot pay ${amountCents}¢ it never received` }
    }
  }
  return { ok: true, edge }
}

/** PURE — may this payment be reversed (once), and what row restores the obligation? A reversal is a NEW row, never an edit. */
export function planSettlementReversal(input: {
  payments: readonly SettlementPaymentRow[]
  paymentId: string
  graph: SettlementGraph
  actor: SettlementActor
}): { ok: true; reversal: { edge_key: string; amount_cents: number } } | { ok: false; error: string } {
  const p = input.payments.find((x) => x.id === input.paymentId)
  if (!p || p.entry_type !== "payment") return { ok: false, error: "payment_not_found: no recorded payment by that id on this deal" }
  if (input.payments.some((x) => x.reverses_payment_id === p.id)) return { ok: false, error: "already_reversed: this payment was already reversed — a second reversal would restore the obligation twice" }
  const edge = input.graph.edges.find((e) => e.key === p.edge_key)
  const payerTeam = edge?.payer.type === "team" ? edge.payer.id : null
  const mayAct = payerTeam ? input.actor.ledTeamIds.includes(payerTeam) || input.actor.financeAdmin : input.actor.financeAdmin
  if (!mayAct) return { ok: false, error: "forbidden: the payer's finance admin or team lead reverses a payment it recorded" }
  if (edge?.leg === "brokerage_to_team" && payerTeam === null && edge.payer.type === "brokerage") {
    // Reversing what the brokerage paid a team is refused while the team has already paid that money on to its agents.
    const net = netPaidByEdge(input.payments)
    const received = (net.get(p.edge_key) ?? 0) - Number(p.amount_cents)
    const paidOut = input.graph.edges.filter((e) => e.leg === "team_to_member" && e.payer.id === edge.teamId).reduce((s, e) => s + (net.get(e.key) ?? 0), 0)
    if (paidOut > received) return { ok: false, error: "team_already_paid_out: the team has already paid this money on to its agents — reverse the team's payments first" }
  }
  return { ok: true, reversal: { edge_key: p.edge_key, amount_cents: -Number(p.amount_cents) } }
}
