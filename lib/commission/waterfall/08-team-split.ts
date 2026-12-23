import { createServiceClient } from '@/lib/supabase/service'
import { centsToDollars } from '../utils'
import type { WaterfallContext, DistributionRecord, CompanyObligationRecord } from '../types'
import {
  resolveTeamLeadOverride,
  pickTeamTerms,
  type AgentNegotiatedTermRow,
  applyTeamCap,
  interpretTeamCapLedgerRead,
  TeamCapLedgerUnreadable,
  type TeamLeadAgreement,
  type TeamCapLedger,
  type TeamCapLedgerRead,
  type TeamCapStatus,
} from '../team-lead-split'
import { loadTeamTermsAsOf, memberInEffectOn } from '../agreement-terms'

/**
 * Read the team's cap ledger row for THIS agent — the row whose anniversary
 * window contains today, the same way 07-apply-cap.ts finds the agent's.
 *
 * FAIL CLOSED. supabase-js RESOLVES a failed query rather than rejecting, so an
 * unchecked read hands back `data: null` and an untouched `error`. Treating that
 * null as "no cap configured" would SILENTLY UNCAP THE TEAM — the exact failure
 * mode this whole change exists to remove. The whole { data, error } result is
 * therefore handed to interpretTeamCapLedgerRead, which is the pure, proven
 * decision: a non-null error becomes a THROW, never a null ledger. This function
 * keeps ONLY the query, so the decision has no database in front of it.
 *
 * `.maybeSingle()` is safe here in a way it is NOT for agent_cap_tracking: it
 * throws if the filter matches two rows, and agent_cap_tracking has no unique
 * constraint protecting its (agent, window) — a real fragility in 07-apply-cap.ts.
 * team_cap_tracking_agent_window_key (m461) makes one row per
 * (team_id, agent_id, anniversary_start) impossible to violate, so the single-row
 * assumption here is enforced by the database rather than assumed by the code.
 */
async function readTeamCapLedger(
  supabase: ReturnType<typeof createServiceClient>,
  teamId: string,
  context: WaterfallContext,
): Promise<TeamCapLedger | null> {
  // WAVE 144 (lane 144D, owner ruling 9): the window is the one containing the DEAL's date (stage 01's agreement as-of),
  // not today — a deal closed in last cycle and calculated after the team's anniversary belongs to last cycle.
  const today = context.agreement?.asOf ?? new Date().toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('team_cap_tracking')
    // Explicit columns — never select("*"): a column that vanishes should break
    // loudly here, not read back as a $0 cap.
    .select('id, cap_amount, cap_paid_to_date')
    .eq('team_id', teamId)
    .eq('agent_id', context.agentId)
    .eq('brokerage_id', context.brokerageId)
    .lte('anniversary_start', today)
    .gte('anniversary_end', today)
    .maybeSingle()

  // The ENTIRE result goes to the pure decision — error included. Nothing here
  // may reduce a failed read to a null ledger. (A no-row result comes back null
  // ⇒ uncapped, the same known gap as 07-apply-cap.ts: a cap configured on
  // `teams` with no ledger row is not enforced until the ledger is seeded.)
  return interpretTeamCapLedgerRead({ data, error } as TeamCapLedgerRead, {
    teamId,
    agentId: context.agentId,
  })
}

// ══ THE DEAL'S TEAM OF RECORD (wave 159 Dec 23, lane MN — QZ12 / QZ36, a wrong-payout risk) ═══════════════════════════════════
//
// WAS: the team step read `agents.team_id` at CALCULATION time. A deal closed while the agent was on Team A and recalculated
// after they moved to Team B paid Team B — the team the agent was not on for that deal — and took Team A's share away.
// Lane QM2 already made the commission record carry its team (commission_splits.metadata.team_id, stamped by
// lib/kernel/financial.ts createCommissionRecord through the ONE precedence rule) and the team P&L credit it there
// (lib/finance/team-pl-writer.ts). The waterfall now reads the deal's team the same way, from the records the deal has:
//   1. the commission record's stamp (QM2)                                  — 'commission_record'
//   2. the agent's DATED roster row in force on the deal's date             — 'membership_on_deal_date'
//      (team_members.effective_from / effective_to: a move ENDS the old row, lib/kernel/tenant-creation.ts moveSeatToTeam)
//   3. the deal's FIRST recorded calculation (commission_calculations.engine_inputs.team_of_record, which stage 11 now writes;
//      an older row's team_agreement.teamId)                               — 'first_calculation' (an explicit null = no team)
//   4. only for a deal with NO record: the agent's team today (agents.team_id), SAID in the finding — 'current_team'.
// A HOLD, never a guess: a refused read of any record, two records naming different teams (the stamp and the dated roster, or
// two stamps, or two dated rows on one day), or a recorded team that is no longer in this brokerage refuses a FINAL by name
// (the waterfall's hold pattern — stage 03b) and a preview pays no team and says why.
// Undated roster rows speak only of NOW (is_active), so they are not a record of the deal; on a deal whose team is RECORDED a
// member split is paid only from that team's rows.

type TeamOfRecordSource = NonNullable<WaterfallContext['teamOfRecord']>['source']
interface TeamOfRecordResolution {
  teamId: string | null; source: TeamOfRecordSource; findings: string[]; hold: string | null
  /** true when a RECORD (or the current team's own dates) decided the team: member splits are then paid only from that team's rows. */
  restrictMembers: boolean
}

const YMD_PREFIX = /^\d{4}-\d{2}-\d{2}/
const isDatedMembership = (m: { effective_from?: unknown; effective_to?: unknown }) =>
  (typeof m.effective_from === 'string' && YMD_PREFIX.test(m.effective_from)) || (typeof m.effective_to === 'string' && YMD_PREFIX.test(m.effective_to))
const distinctIds = (xs: Array<unknown>): string[] => Array.from(new Set(xs.filter((x): x is string => typeof x === 'string' && x.length > 0)))

async function resolveTeamOfRecord(
  supabase: ReturnType<typeof createServiceClient>,
  context: WaterfallContext,
  memberRows: Array<Record<string, any>>,
  asOf: string,
): Promise<TeamOfRecordResolution> {
  const findings: string[] = []
  const hold = (why: string): TeamOfRecordResolution => ({ teamId: null, source: 'none', findings: [...findings, why], hold: why, restrictMembers: true })
  const pinned = (table: string, cols: string) => supabase.from(table).select(cols)
    .eq('brokerage_id', context.brokerageId).eq('transaction_id', context.transactionId).eq('agent_id', context.agentId)

  // 1. The commission record's stamp. Read with its error: a refused read is "unknown", never "no team".
  const { data: splitRows, error: splitErr } = await pinned('commission_splits', 'metadata')
  if (splitErr) return hold(`the deal's commission record (commission_splits) could not be read, so its team of record is unknown: ${splitErr.message}`)
  const stamped = distinctIds(((splitRows ?? []) as Array<{ metadata?: { team_id?: unknown } | null }>).map((r) => r?.metadata?.team_id))
  if (stamped.length > 1) return hold(`the deal's commission records name ${stamped.length} different teams (${stamped.join(', ')}) — a person decides which team this deal belongs to`)

  // 2. The agent's dated roster in force on the deal's date (the rows applyTeamSplit already read, tenant-pinned).
  const dated = distinctIds(memberRows.filter((m) => isDatedMembership(m) && memberInEffectOn(m, asOf)).map((m) => m.team_id))
  if (dated.length > 1) return hold(`the agent's dated team memberships put them on ${dated.length} teams on ${asOf} (${dated.join(', ')}) — a person decides which team this deal belongs to`)
  if (stamped[0] && dated[0] && stamped[0] !== dated[0]) {
    return hold(`the deal's commission record names team ${stamped[0]} but the agent's membership on ${asOf} names team ${dated[0]} — correct the membership dates or the record, then recalculate`)
  }

  // 3. The deal's FIRST recorded calculation (earliest first): its team_of_record, else (a row written before it) team_agreement.
  const { data: calcRows, error: calcErr } = await pinned('commission_calculations', 'engine_inputs, calculated_at')
    .order('calculated_at', { ascending: true }).limit(50)
  if (calcErr) return hold(`the deal's earlier calculations (commission_calculations) could not be read, so its team of record is unknown: ${calcErr.message}`)
  let firstCalc: { teamId: string | null } | null = null
  for (const r of (calcRows ?? []) as Array<{ engine_inputs?: Record<string, any> | null }>) {
    const ei = r?.engine_inputs ?? null
    const tor = ei?.team_of_record
    if (tor && typeof tor === 'object' && 'team_id' in tor) { firstCalc = { teamId: typeof tor.team_id === 'string' && tor.team_id ? tor.team_id : null }; break }
    const legacy = ei?.team_agreement?.teamId
    if (typeof legacy === 'string' && legacy) { firstCalc = { teamId: legacy }; break }
  }

  // The agent's team TODAY — the fallback for a deal with no record, and otherwise only the finding that names a move.
  const { data: agentRow, error: agentErr } = await supabase.from('agents').select('team_id')
    .eq('id', context.agentId).eq('brokerage_id', context.brokerageId).maybeSingle()
  const current: string | null | undefined = agentErr ? undefined : (((agentRow as { team_id?: string | null } | null)?.team_id) ?? null)

  let teamId: string | null
  let source: TeamOfRecordSource
  if (stamped[0]) { teamId = stamped[0]; source = 'commission_record' }
  else if (dated[0]) { teamId = dated[0]; source = 'membership_on_deal_date' }
  else if (firstCalc) { teamId = firstCalc.teamId; source = 'first_calculation' }
  else {
    if (current === undefined) return hold(`the deal has no team of record and the agent's current team could not be read (${agentErr?.message ?? 'refused'}) — nothing is paid to a team on a guess`)
    // The current team's OWN dated rows can say the agent was not on it on the deal's date (they joined after, or left before):
    // then the deal has no team — the current team is never paid for a deal from outside the agent's period on it.
    const currentRows = memberRows.filter((m) => current && m.team_id === current)
    if (current && currentRows.some(isDatedMembership) && !currentRows.some((m) => isDatedMembership(m) && memberInEffectOn(m, asOf))) {
      findings.push(`the agent's current team ${current} has membership dates that do not include ${asOf} — the agent was not on it for this deal, so no team is paid`)
      return { teamId: null, source: 'none', findings, hold: null, restrictMembers: true }
    }
    findings.push(current
      ? `no team of record on this deal (no commission record stamp, no dated membership on ${asOf}, no earlier calculation) — the agent's current team ${current} (agents.team_id) was used`
      : `no team of record on this deal and the agent is on no team now — no team is paid`)
    // No record: the roster reads exactly as before (member splits by their own rows) — only the lead's team is the fallback.
    return { teamId: current, source: current ? 'current_team' : 'none', findings, hold: null, restrictMembers: false }
  }
  const named = (t: string | null) => (t ? `team ${t}` : 'no team')
  if (firstCalc && source !== 'first_calculation' && firstCalc.teamId !== teamId) {
    findings.push(`an earlier calculation of this deal priced it with ${named(firstCalc.teamId)}; this one follows the deal's ${source === 'commission_record' ? 'commission record' : `membership on ${asOf}`} (${named(teamId)})`)
  }
  if (current !== undefined && current !== teamId) findings.push(`the agent is now on ${named(current)}; this deal pays its team of record (${named(teamId)}, from the ${source.replace(/_/g, ' ')})`)
  if (teamId) {
    // A recorded team must still be a team of THIS brokerage — a team that cannot be read is a hold, never "no team".
    const { data: teamRow, error: teamErr } = await supabase.from('teams').select('id, deleted_at').eq('id', teamId).eq('brokerage_id', context.brokerageId).maybeSingle()
    if (teamErr) return hold(`the deal's team of record ${teamId} could not be read: ${teamErr.message}`)
    if (!teamRow || (teamRow as { deleted_at?: string | null }).deleted_at) {
      return hold(`the deal's team of record ${teamId} is not a team of this brokerage any more — a person decides who is paid the team's share`)
    }
  }
  return { teamId, source, findings, hold: null, restrictMembers: true }
}

/**
 * Resolve the closing agent's team-lead override agreement (owner rule: a team
 * lead's commission agreement applies to the team's agents). Returns null when the
 * agent has no team, no effective agreement, no positive split, or the lead cannot
 * be resolved to an AGENTS id — in every such case the override is inert.
 *
 * ID-SPACE: transactions.agent_id (context.agentId) is an agents.id; the team is the
 * DEAL'S TEAM OF RECORD (resolveTeamOfRecord above — wave 159 Dec 23, lane MN; it used to be
 * agents.team_id read at calculation time) → teams.id; teams.team_lead_id is a USERS id, so it is resolved to the lead's
 * agents.id (agents.user_id → agents.id) so the pure math + the distribution FK
 * (commission_distributions.agent_id → agents.id) stay in one id-space.
 */
async function resolveTeamLeadAgreement(
  supabase: ReturnType<typeof createServiceClient>,
  context: WaterfallContext,
  teamId: string | null,
): Promise<TeamLeadAgreement | null> {
  // Every read below destructures AND checks `error`: supabase-js resolves a
  // failed query, so an unchecked read makes a refusal look like "this agent has
  // no team". A throw here is caught by the caller's best-effort catch and
  // reported — the override is simply not applied, which never charges the agent
  // for a cut we could not prove was owed. (The TEAM itself is no longer read here: an unresolvable team of record holds the
  // calculation before this runs — resolveTeamOfRecord.)
  if (!teamId) return null

  const { data: team, error: teamError } = await supabase
    .from('teams')
    // cap_amount (m461) is the team's UNCAPPED/CAPPED switch — see the capAmount
    // note on TeamLeadAgreement.
    .select('id, team_lead_id, team_split_type, team_split_percent, team_split_value, terms_effective_date, cap_amount')
    .eq('id', teamId)
    .eq('brokerage_id', context.brokerageId)
    .maybeSingle()
  if (teamError) throw new Error(`[team-split] teams lookup failed: ${teamError.message}`)
  if (!team || !(team as any).team_lead_id) return null

  // WAVE 143 (lane 143C) — THE TEAM'S TERMS FOR THE DEAL'S PERIOD. This used to judge `terms_effective_date`
  // against the wall clock and price the CURRENT teams row: a team that changed its split mid-year re-priced
  // every deal still to be calculated. The versions the teams trigger writes (team_commission_profiles, m812)
  // are judged on the transaction's date (stage 01's agreement.asOf); the live row is the fallback while the
  // history is unavailable. null = no terms in force that day — the override is inert, exactly as before.
  const asOfDate = context.agreement?.asOf ?? new Date().toISOString().slice(0, 10)
  const teamTerms = await loadTeamTermsAsOf(supabase, {
    brokerageId: context.brokerageId,
    teamId,
    agentId: context.agentId,
    asOf: asOfDate,
    liveTeam: team as any,
  })
  if (!teamTerms) return null

  // teams.team_lead_id is a USERS id → resolve to the lead's AGENTS id (same
  // brokerage). If the lead is not an agent, there is no distributable target → inert.
  const { data: leadAgent, error: leadAgentError } = await supabase
    .from('agents')
    .select('id')
    .eq('user_id', (team as any).team_lead_id)
    .eq('brokerage_id', context.brokerageId)
    .maybeSingle()
  if (leadAgentError) throw new Error(`[team-split] team-lead agents lookup failed: ${leadAgentError.message}`)
  const leadAgentId = (leadAgent as any)?.id as string | null
  if (!leadAgentId) return null

  const teamSplitType = teamTerms.splitType
  const teamSplitValue = teamTerms.splitValue

  // ── THE AGENT'S OWN NEGOTIATED TERM OUTRANKS THE TEAM DEFAULT ─────────────
  //
  // OWNER RULING: "all commission agreements can be negotiated per agent before
  // signing." `agent_commission_profiles.team_override_percent` is where that
  // negotiated term lives — and until now NOTHING read it. A broker could agree
  // 15% with an agent whose team charges 25%, store it, show it back, and the
  // engine would still take 25% off every cheque.
  //
  // Tenant-scoped: an agent id from another brokerage resolves to no rows rather
  // than to somebody else's terms. `error` is checked because supabase-js
  // RESOLVES a failed query — an unchecked refusal here would silently fall back
  // to the team default and quietly charge the agent the rate they negotiated
  // away from.
  //
  // WAVE 143: the negotiated term is the one in force on the DEAL'S date — stage 01's resolved agreement
  // (agent_commission_profile_versions, else the live agent_commission_profiles row). A context built without
  // stage 01 (a hand-made test context) keeps the original live read.
  let negotiatedRows: AgentNegotiatedTermRow[]
  if (context.agreement) {
    const t = context.agreement.terms
    negotiatedRows = t
      ? [{ team_override_percent: t.team_override_percent ?? null, is_active: t.is_active !== false, effective_date: null }]
      : []
  } else {
    const { data: negotiated, error: negotiatedError } = await supabase
      .from('agent_commission_profiles')
      .select('team_override_percent, is_active, effective_date')
      .eq('agent_id', context.agentId)
      .eq('brokerage_id', context.brokerageId)
    if (negotiatedError) {
      throw new Error(`[team-split] agent_commission_profiles lookup failed: ${negotiatedError.message}`)
    }
    negotiatedRows = (negotiated ?? []) as unknown as AgentNegotiatedTermRow[]
  }

  const terms = pickTeamTerms({
    profiles: negotiatedRows,
    teamSplitType,
    teamSplitValue,
    today: asOfDate,
  })

  const capAmount = teamTerms.capAmount

  return {
    teamId: (team as any).id,
    teamLeadId: leadAgentId,
    splitType: terms.splitType,
    splitValue: terms.splitValue,
    capAmount,
    source: terms.source,
    evidence: {
      teamId: (team as any).id as string,
      source: teamTerms.source,
      effectiveFrom: teamTerms.effectiveFrom,
      asOf: asOfDate,
      signedAgreement: teamTerms.signedAgreement ?? null,
    },
  }
}

/**
 * STEP 8: Team Split
 * If agent belongs to team, split commission among team members
 * Team members can be paid from agent's portion or brokerage's portion.
 * ALSO applies the team-LEAD override (owner rule): a team lead's agreement takes
 * its cut of a team agent's net, sourced from the agent, paid to the lead.
 */
export async function applyTeamSplit(
  context: WaterfallContext,
  mode: 'preview' | 'final' = 'final',
): Promise<WaterfallContext> {
  const supabase = createServiceClient()

  // Query team members for this agent. WAVE 143 (lane 143C): a dated membership is judged on the DEAL'S period
  // (team_members.effective_from/effective_to), not on today's is_active flag — a member who has since left still
  // shares the deal they were on, and one who has not started yet does not. Undated rows keep the is_active reading.
  const { data: memberRows, error } = await supabase
    .from('team_members')
    .select('*')
    .eq('agent_id', context.agentId)
    .eq('brokerage_id', context.brokerageId)

  if (error) {
    throw new Error(`[team-split] Failed to fetch team members: ${error.message}`)
  }
  const memberAsOf = context.agreement?.asOf ?? new Date().toISOString().slice(0, 10)

  // THE DEAL'S TEAM OF RECORD (wave 159 Dec 23, lane MN — QZ12). Resolved BEFORE anything is paid, and OUTSIDE the override's
  // best-effort catch below: a hold must reach the engine, never be swallowed into "the agent keeps their full net".
  const ofRecord = await resolveTeamOfRecord(supabase, context, (memberRows ?? []) as Array<Record<string, any>>, memberAsOf)
  for (const f of ofRecord.findings) console.warn(`[team-split] ${context.transactionId}: ${f}`)
  if (ofRecord.hold) {
    if (mode === 'final') throw new Error(`[commission-engine:team-of-record] ${ofRecord.hold}`)
    // A PREVIEW pays no team and says why — the agent's net is shown untouched, never a guessed team's cut.
    return {
      ...context,
      agentFinalNetCents: context.agentNetCents,
      companyObligations: [...(context.companyObligations ?? [])],
      teamDistributions: [],
      teamCapStatus: 'n/a',
      teamAmountTowardsCap: 0,
      teamCapTeamId: null,
      teamOfRecord: { teamId: null, source: 'none', findings: ofRecord.findings },
    }
  }
  const teamMembers = (memberRows ?? []).filter((m: any) => {
    if (!memberInEffectOn(m, memberAsOf)) return false
    // On a deal whose team is RECORDED, a member split is paid only from THAT team's rows — never another team's.
    if (ofRecord.restrictMembers && m.team_id !== ofRecord.teamId) {
      ofRecord.findings.push(`a member split on team ${m.team_id ?? '(none)'} was not paid: this deal belongs to ${ofRecord.teamId ? `team ${ofRecord.teamId}` : 'no team'}`)
      return false
    }
    return true
  })

  const teamDistributions: DistributionRecord[] = []
  const companyObligations: CompanyObligationRecord[] = [...(context.companyObligations ?? [])]
  let totalTeamDeductionCents = 0

  // ══ BROKERAGE-FUNDED MEMBERS CONSERVE, THE SAME WAY THE REVENUE SHARE DOES ══
  //
  // WAS: a source_of_funds='brokerage' row pushed a distribution "tracked … but
  // not deducted" — deducted from NOTHING. Step 11 sums every distribution plus
  // both finals against the adjusted gross with 1-cent tolerance, so any deal
  // with a brokerage-funded member failed the ENTIRE commission calculation,
  // pre-cap and post-cap alike. This was the last surviving sibling of the m575
  // revenue-share defect, and it closes under the same owner rulings: money the
  // BROKERAGE pays comes out of the deal's company dollar, and when the deal
  // cannot fund it (post-cap that dollar is $0 — the cap ends the brokerage
  // TAKING from the agent, never the brokerage PAYING its own people) the share
  // goes WHOLE to company books (m577), never silently dropped and never an
  // in-deal identity violation. (Semantics (a) of the queued ruling, chosen by
  // direct precedent from the 2026-08-28 cap ruling + the 9283ed1e/m577 rail;
  // (b) — always-company-books — remains one owner word away.)
  //
  // Order-dependence is real and deliberate: members draw the company dollar
  // down in roster order, exactly as the revenue share draws what remains after
  // this step. A share the remaining dollar cannot cover in FULL routes whole to
  // company books (no cent-splitting one person's payment across two ledgers —
  // the m577 design).
  // Defensive: a caller that never ran step 07 (tests, partial pipelines) has
  // no brokerageFinalCents — treat as $0 company dollar, which routes any
  // brokerage-funded member to company books rather than NaN-ing the math.
  let remainingBrokerageDollarCents = Number(context.brokerageFinalCents) || 0

  for (const member of teamMembers ?? []) {
    // Calculate member's share
    const memberCents = Math.round(context.agentNetCents * (member.split_percent / 100))
    if (memberCents <= 0) continue

    if (member.source_of_funds === 'agent') {
      totalTeamDeductionCents += memberCents
    } else if (member.source_of_funds === 'brokerage') {
      if (remainingBrokerageDollarCents >= memberCents) {
        remainingBrokerageDollarCents -= memberCents
      } else {
        companyObligations.push({
          obligation_type: 'team_member',
          agent_id: member.agent_id,
          calculation_type: 'percent',
          calculation_value: member.split_percent,
          calculated_amount: memberCents / 100,
          reason: 'post_cap_company_books',
          notes: `Team ${member.role} split — brokerage-funded, deal company dollar could not fund it (cap_status=${context.capStatus})`,
        })
        // NOT a distribution: company-books money is outside the deal's
        // gross == distributed + finals identity by design (m577).
        continue
      }
    }

    teamDistributions.push({
      distribution_type: 'team_member',
      agent_id: member.agent_id,
      team_id: member.team_id,
      calculation_type: 'percent',
      calculation_value: member.split_percent,
      calculated_amount: memberCents / 100, // convert to dollars
      source_of_funds: member.source_of_funds,
      notes: `Team ${member.role} split`,
      // WAVE 157 (lane 157F): a member's OWN split — paid to that agent personally, never the team's share.
      team_line_role: 'member_split',
    })
  }

  // TEAM-LEAD OVERRIDE (owner rule): if the closing agent belongs to a team, the
  // team lead's agreement takes its cut of the agent's net, sourced from the agent,
  // paid to the lead. Best-effort: an agreement-resolution failure must never break
  // the whole commission calc — the agent simply keeps their full net (no override,
  // never a wrong charge). Inert when the agent has no team / no effective agreement.
  //
  // ══ ORDERING: WHAT THE TEAM'S CUT IS A PERCENTAGE OF ══════════════════════
  //
  // Stage 07 (brokerage cap) runs BEFORE this stage, and that is load-bearing.
  // Stage 07 does not just clamp the brokerage; when the brokerage has capped it
  // moves the brokerage's forgone share ACROSS to the agent:
  //
  //     agentNetCents = agentPortionCents + agentBonusCents
  //                                         └─ the brokerage's forgone share
  //
  // So by the time we get here, a CAPPED agent's `agentNetCents` is INFLATED by
  // the brokerage's forgone share, and a percentage cut of it is arithmetically
  // LARGER than the same percentage before the agent capped. Unbounded, that
  // means crossing the brokerage cap makes an agent pay their team MORE — the
  // cap-crush windfall partly siphoned away, the opposite of what a cap is for.
  //
  // TWO THINGS COULD BE DONE ABOUT THAT, AND THEY ARE NOT THE SAME QUESTION:
  //
  //  (a) change the BASE — take the lead's percentage of the pre-cap
  //      agentPortionCents instead of the post-cap agentNetCents; or
  //  (b) bound the TOTAL — cap what the team may collect across the year.
  //
  // BOTH ARE NOW RULED, and the ruling is (b) plus a per-agent escape hatch:
  //
  //   OWNER: "the decision about team percentage rebasing should be per deal net
  //           but all commission agreements can be negotiated per agent before
  //           signing."
  //
  // So (a) is DECLINED, deliberately and permanently: the base is THE PER-DEAL
  // NET — `agentNetCents` less member deductions, exactly what it has always
  // been. The lead's percentage is taken of what the agent actually nets on THIS
  // deal, whatever produced that number. It is NOT re-based onto the pre-cap
  // `agentPortionCents`.
  //
  // DO NOT "FIX" THIS LATER. A future reader will notice that a brokerage-capped
  // agent pays a percentage of an inflated base and will be tempted to re-base
  // it. That is the ruled-against option. Re-basing would silently rewrite every
  // signed team agreement in the system, and the ruling's second half is what
  // makes that unnecessary: an agent who does not want to pay a percentage of the
  // post-cap base NEGOTIATES THEIR OWN TERM before signing, and
  // `agent_commission_profiles.team_override_percent` is where that term lives —
  // now read by resolveTeamLeadAgreement above, and outranking the team default.
  // The answer to "this percentage is wrong for me" is a negotiated percentage,
  // not a silent change to what everyone else's percentage means.
  //
  // What the team cap adds on top: the team's annual take is bounded, so a capped
  // agent reaches the team ceiling SOONER and then pays the team nothing for the
  // rest of the year. Within a year, before that ceiling, a brokerage-capped
  // agent does pay a percentage of the larger base — and per the ruling, that is
  // correct behaviour, not a defect.
  //
  // scripts/team-cap-simulator.ts locks the base, so a re-base cannot land
  // silently: it would turn that assertion red and force this comment to be read.
  let leadDeductionCents = 0
  let teamCapStatus: TeamCapStatus = 'n/a'
  let teamAmountTowardsCap = 0
  let teamCapTeamId: string | null = null
  let teamAgreementEvidence: WaterfallContext['teamAgreement'] = context.teamAgreement
  try {
    const agreement = await resolveTeamLeadAgreement(supabase, context, ofRecord.teamId)
    // Net available to the lead's cut is what remains after member deductions.
    const netForLead = context.agentNetCents - totalTeamDeductionCents
    const { leadCents, distribution } = resolveTeamLeadOverride(netForLead, context.agentId, agreement)
    if (distribution && agreement) {
      teamCapTeamId = agreement.teamId
      if (agreement.evidence) teamAgreementEvidence = agreement.evidence

      // THE TEAM CAP (m461). teams.cap_amount NULL ⇒ uncapped, which is what
      // every team was before m461 — short-circuit without touching the ledger.
      // Otherwise the ledger row whose anniversary window contains today decides,
      // exactly as 07-apply-cap.ts does for the brokerage.
      const ledger: TeamCapLedger | null =
        agreement.capAmount === null || agreement.capAmount === undefined
          ? null
          : await readTeamCapLedger(supabase, agreement.teamId, context)

      const capped = applyTeamCap(leadCents, ledger)
      teamCapStatus = capped.capStatus
      teamAmountTowardsCap = capped.amountTowardsCapCents

      // capped.agentKeepsCents is not added back explicitly: the agent's final
      // net below is `agentNetCents − deductions`, so deducting only what the
      // team actually collects IS handing the remainder to the agent. Cents are
      // conserved either way, which is what stage 11's validation checks.
      if (capped.teamCents > 0) {
        leadDeductionCents = capped.teamCents
        teamDistributions.push({
          ...distribution,
          // WAVE 157 (lane 157F): the TEAM's share (the lead's override) — paid to the team, not the lead's personal payout.
          team_line_role: 'team_share',
          calculated_amount: centsToDollars(capped.teamCents),
          cap_applied: capped.capApplied,
          cap_status: capped.capStatus,
          notes: capped.capStatus === 'hit_cap'
            ? 'Team lead override split (team cap reached on this deal)'
            : distribution.notes,
        })
      }
      // capped.teamCents === 0 ⇒ post_cap: the team is done collecting for this
      // anniversary year. NO distribution row is written at all — a $0 payable is
      // noise on a CDA, and teamCapStatus carries the explanation instead.
    }
  } catch (err) {
    if (err instanceof TeamCapLedgerUnreadable) {
      // FAIL CLOSED. An unreadable ledger is NOT an uncapped team. We cannot
      // prove the team is still owed anything, so it collects nothing on this
      // deal and the status says exactly that — rather than charging the agent a
      // cut against a ceiling we could not check.
      leadDeductionCents = 0
      teamCapStatus = 'unavailable'
      teamAmountTowardsCap = 0
      console.error('[team-split] team cap ledger unreadable — failing CLOSED, team collects $0 on this deal:', err)
    } else {
      console.error('[team-split] team-lead override skipped (non-fatal):', err)
    }
  }

  // Calculate agent's final amount after member deductions + the team-lead override.
  const agentFinalCents = context.agentNetCents - totalTeamDeductionCents - leadDeductionCents

  // Safety check: prevent negative balance from bad configuration.
  if (agentFinalCents < 0) {
    throw new Error(
      `[team-split] Team split deductions exceed available commission. ` +
      `Agent ${context.agentId} would have negative balance. ` +
      `Available: ${context.agentNetCents / 100}, Deductions: ${(totalTeamDeductionCents + leadDeductionCents) / 100}`
    )
  }

  return {
    ...context,
    agentFinalNetCents: agentFinalCents,
    // The company dollar AFTER brokerage-funded member draws — step 09's
    // revenue share reads this, so the two brokerage-funded rails share one
    // remaining balance instead of both spending the same dollar.
    brokerageFinalCents: remainingBrokerageDollarCents,
    companyObligations,
    teamDistributions,
    // Carried to stage 11, which writes the counter back to team_cap_tracking,
    // and out to the caller so a CDA / P&L can explain the team's number.
    teamCapStatus,
    teamAmountTowardsCap,
    teamCapTeamId,
    teamAgreement: teamAgreementEvidence,
    teamOfRecord: { teamId: ofRecord.teamId, source: ofRecord.source, findings: ofRecord.findings },
  }
}
