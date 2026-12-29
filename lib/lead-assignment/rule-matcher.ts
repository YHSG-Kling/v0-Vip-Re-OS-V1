// lib/lead-assignment/rule-matcher.ts
//
// PURE assignment-rule matcher — the single source of truth for "which rule fires
// for this lead". Extracted from assignment-engine.ts so that:
//   • the engine (Engine 2, post-qualification) evaluates with it,
//   • the Assignment Rules settings UI can run a client-side ROUTING PREVIEW
//     (broker types a sample lead, sees exactly which rule wins — no DB writes),
//   • the simulator regression-tests the precedence semantics.
//
// Canonical precedence (resolveAgentForContact / Engine 2):
//   1. owner hint (agent-tagged form/ad)  2. solo-agent brokerage shortcut
//   3. assignment_rules in priority order 4. load-balance fallback
// This module owns step 3's matching + agent-pick semantics only.

import { isLeadRejected, LEAD_REJECTED_REFUSAL } from "@/app/types/lead-management"
import type { LeadLifecycleState } from "@/lib/lead-pipeline/lead-lifecycle"
import { optOutListStops } from "@/lib/kernel/compliance/outbound-predicates"

/**
 * The methods a broker can choose from. All five are admitted by
 * assignment_rules.rule_type; 'manual' was admitted and offered by no picker.
 *
 * Until now only 'round_robin' changed anything — every other value fell through
 * to `pool[0]`, so a broker who chose "Load Balance" or "Specialization" sent
 * every matching lead to the first agent in the list, forever. Worse, a
 * capacity-aware load balancer already existed (selectAgentByCapacity, used by
 * the fallback path and the Capacity Guardian) and the rule type of the same
 * name never called it. pickAgentForRule below makes each choice mean what it
 * says.
 */
export type RuleType = 'round_robin' | 'load_balance' | 'geo_based' | 'specialization' | 'manual'

export const RULE_TYPES: readonly RuleType[] = [
  'round_robin', 'load_balance', 'geo_based', 'specialization', 'manual',
] as const

export const RULE_TYPE_LABELS: Record<RuleType, string> = {
  round_robin: 'Round Robin',
  load_balance: 'Load Balance',
  geo_based: 'Geographic',
  specialization: 'Expertise',
  manual: 'Manual (hold for a person)',
}

export const RULE_TYPE_HELP: Record<RuleType, string> = {
  round_robin: 'Rotates evenly through the pool, in order, one lead each.',
  load_balance: 'Goes to whoever has the most headroom under their capacity ceiling.',
  geo_based: 'Prefers an agent who works that ZIP; falls back to the lightest load.',
  specialization: 'Prefers an agent whose stated expertise matches the lead; falls back to the lightest load.',
  manual: 'Assigns nobody. The lead waits for a person to route it by hand.',
}

export function isRuleType(v: string | null | undefined): v is RuleType {
  return !!v && (RULE_TYPES as readonly string[]).includes(v)
}

// ─── THE ASSIGNMENT GATE ─────────────────────────────────────────────────────
//
// OWNER RULING: "The only way to assign a lead to an agent is if the lead has
// been qualified OR positive intent."
//
// It was an AND in both places that enforce it — `autoAssignLead`
// (lib/lead-assignment/tier-routing.ts) for every AUTOMATIC path and
// `manualAssignLead` (app/actions/lead-assignment/assign-lead.ts) for the admin's
// hand-placement — and the two carried SEPARATE copies of the same expression, so
// they could drift. The gate now lives here, PURE, and both call it. (A third,
// simulator-only copy still exists at lib/ai-isa/qualification-core.ts:116
// `engine2GatePasses`; it has no production caller and now contradicts the
// ruling — see the lane report.)
//
// ── WHICH lifecycle_state VALUES ARE "POSITIVE INTENT", AND WHY ──────────────
//
// leads_lifecycle_state_check admits EXACTLY eight values (read live):
//   appointment · assigned · consented · isa_qualifying · long_term_nurture ·
//   raw · representation · unconsented
//
// A state counts as positive intent when the ROW ITSELF records that the person
// said yes — not that the OS hoped they would:
//
//   consented       ✓ THE positive-intent state. lib/kernel/lead-acquisition-handlers.ts
//                     handleConsentReceived is its only writer, and its only callers
//                     are positive-reply paths (accept-handoff.ts:70 on a positive ISA
//                     conversation, the qualification evaluator on readiness). The
//                     person replied yes.
//   appointment     ✓ They booked a meeting. Strictly downstream of consented and a
//                     stronger signal than the consent that preceded it.
//   representation  ✓ They signed. The strongest signal the schema can carry.
//   assigned        ✓ Downstream of consented as well; kept so a lead whose agent_id
//                     was cleared (agent offboarded, mis-assignment undone) can be
//                     re-placed without being re-qualified. Both callers already
//                     refuse a lead that still HAS an agent_id, so this can never
//                     become a second assignment.
//
//   raw             ✗ The pipeline birth state. Nothing has been said at all.
//   unconsented     ✗ The row explicitly records the ABSENCE of consent.
//   isa_qualifying  ✗ The ISA is still ASKING. The attempt is not the answer — this
//                     is precisely the state that must not reach an agent.
//   long_term_nurture ✗ The ISA wound them down after silence. The opposite of positive.

/** leads.lifecycle_state values that record a POSITIVE signal FROM the person.
 *  `satisfies` ties this subset to the canonical LeadLifecycleState roster
 *  (lib/lead-pipeline/lead-lifecycle.ts) so a renamed state cannot silently sever the
 *  assignment gate from the vocabulary it filters. */
export const POSITIVE_INTENT_LIFECYCLE_STATES = [
  'consented',
  'appointment',
  'representation',
  'assigned',
] as const satisfies readonly LeadLifecycleState[]

export type PositiveIntentLifecycleState = (typeof POSITIVE_INTENT_LIFECYCLE_STATES)[number]

/** PURE — does this lifecycle_state record positive intent from the lead?
 *  NOT exported: `evaluateAssignmentEligibility` below is the ONE door, so no
 *  caller can gate on half the rule. Takes the untyped DB string BY DESIGN
 *  (it IS the boundary narrower) and names what it narrows to. */
function leadHasPositiveIntent(lifecycleState: string | null | undefined): lifecycleState is PositiveIntentLifecycleState {
  return !!lifecycleState &&
    (POSITIVE_INTENT_LIFECYCLE_STATES as readonly string[]).includes(lifecycleState)
}

export interface AssignmentEligibility {
  /** May this lead be handed to an agent at all? */
  ok: boolean
  /** WHICH arm of the OR opened the gate — null when it stayed shut. */
  via: 'qualified' | 'positive_intent' | null
  /** WHICH positive-intent state opened the gate when via='positive_intent' — the typed fact,
   *  not just its interpolation into `reason` (2026-08-31: the derived type finally sits on
   *  the enforcer's own result instead of existing beside it unused). Null otherwise. */
  positiveState: PositiveIntentLifecycleState | null
  /** Why, in words a surface can show the admin verbatim. */
  reason: string
}

/**
 * PURE — THE assignment gate. Qualified OR positive intent, never AND.
 *
 * `lead_stage === 'qualified'` is the ISA's verdict; `lifecycle_state` in
 * POSITIVE_INTENT_LIFECYCLE_STATES is the person's own. Either one alone is
 * enough: a lead the ISA qualified without a lifecycle stamp is assignable, and
 * so is a lead who replied "yes" before the ISA ever finished its script.
 *
 * NOTE the value that is deliberately NOT here: 'qualified' is NOT a legal
 * lifecycle_state (the CHECK does not admit it), so a gate that tested
 * lifecycle_state === 'qualified' could never fire. Only lead_stage carries it.
 */
export function evaluateAssignmentEligibility(
  leadStage: string | null | undefined,
  lifecycleState: string | null | undefined,
  /** leads.status — a REJECTED lead is closed and refused whatever its stage says (wave 159 QZ pass 11, lane YK). */
  status?: string | null,
): AssignmentEligibility {
  if (isLeadRejected(status)) return { ok: false, via: null, positiveState: null, reason: LEAD_REJECTED_REFUSAL }
  const qualified = leadStage === 'qualified'
  const positive = leadHasPositiveIntent(lifecycleState)

  if (qualified) {
    return {
      ok: true,
      via: 'qualified',
      positiveState: positive ? lifecycleState : null,
      reason: `lead_stage='qualified' — the AI ISA qualified this lead`,
    }
  }
  if (positive) {
    return {
      ok: true,
      via: 'positive_intent',
      positiveState: lifecycleState,
      reason: `lifecycle_state='${lifecycleState}' — the lead gave a positive signal`,
    }
  }
  return {
    ok: false,
    via: null,
    positiveState: null,
    reason:
      "Assignment requires lead_stage='qualified' OR a positive-intent lifecycle_state " +
      `(${POSITIVE_INTENT_LIFECYCLE_STATES.join('|')}). ` +
      `Got lead_stage='${leadStage ?? 'null'}', lifecycle_state='${lifecycleState ?? 'null'}'.`,
  }
}

/** The opt-out columns a lead carries (leads.*, written by lib/lead-intent/lead-opt-out.ts applyLeadOptOut). */
export interface LeadOptOutFacts {
  dnc_status?: boolean | null
  reengagement_status?: string | null
  opt_out_channels?: string[] | null
  email_opt_out?: boolean | null
  sms_opt_out?: boolean | null
  phone_opt_out?: boolean | null
}
/** The columns autoAssignLead selects to read LeadOptOutFacts. */
export const LEAD_OPT_OUT_COLUMNS = "dnc_status, reengagement_status, opt_out_channels, email_opt_out, sms_opt_out, phone_opt_out"

/**
 * PURE — THE OPT-OUT GATE ON ASSIGNMENT (wave 159, round Z, lane ZL; Z11 "opt-out: no outreach assignment"). Assignment hands
 * the person to an agent whose job is to reach out (it converts the lead into that agent's Contact and starts their clock), so
 * a person who said STOP to everything is never assigned for outreach: the lead stays with the brokerage. Returns the reason in
 * words, or null when the person can still be reached on some channel.
 *
 * What counts as stopping everything is what applyLeadOptOut writes for channel 'all' (dnc_status, reengagement_status
 * 'opted_out'), or every reachable channel (email, text and telephone) refused one by one. A single-channel stop is NOT this
 * gate — the per-channel suppression (lib/lead-pipeline/lead-lifecycle.ts isLeadSuppressed, and every send's own consent gate)
 * still guards each channel after assignment. An inbound reply that reopens consent (reopenLeadOnInboundConsent) clears these
 * flags, and the gate opens with them.
 */
export function assignmentOptOut(lead: LeadOptOutFacts): string | null {
  if (lead.dnc_status === true) return "the person asked not to be contacted at all"
  if (lead.reengagement_status === "opted_out") return "the person opted out of all outreach"
  // THE ONE opt_out_channels vocabulary (outbound-predicates.ts optOutListStops; wave 159 Dec 23, lane ID): `all` and the legacy
  // spellings are read there, never re-listed here.
  const email = lead.email_opt_out === true || optOutListStops(lead.opt_out_channels, "email")
  const sms = lead.sms_opt_out === true || optOutListStops(lead.opt_out_channels, "sms")
  const phone = lead.phone_opt_out === true || optOutListStops(lead.opt_out_channels, "phone")
  if (email && sms && phone) return "the person opted out of email, text and telephone"
  return null
}

export interface MatchableRule {
  id: string
  name?: string
  rule_type: RuleType | string
  conditions: Record<string, unknown> | null
  agent_ids: string[] | null
  /** Team-scoped rule (team tier / multi-location office). When set and agent_ids is
   *  empty, the rule routes within the team's members; when a contact carries a team
   *  hint, rules for OTHER teams never fire. */
  team_id?: string | null
  priority: number
  is_active: boolean
  times_triggered: number | null
}

export interface LeadRoutingHints {
  lead_score?: number | null
  property_zip_code?: string | null
  source?: string | null
  urgency_level?: string | null
  motivation_type?: string | null
  persona?: string | null
  /** WAVE 159 (round Z, lane ZL) — THE CLIENT'S OWN NEEDS, read by the them-first scorer (rankAgentsForClient) and
   *  by nothing that excludes anybody. `preferred_language` is the language the CLIENT STATED (contacts.preferred_language,
   *  m620) — never inferred from a name or a place. `timeline` is the stored bucket vocabulary (timelineBucket). */
  preferred_language?: string | null
  timeline?: string | null
  contact_type?: string | null
  property_type?: string | null
}

/** All-conditions-must-match evaluation (identical semantics to Engine 2). */
export function evaluateRuleConditions(
  hints: LeadRoutingHints,
  conditions: Record<string, unknown>,
): boolean {
  for (const [key, value] of Object.entries(conditions)) {
    switch (key) {
      case 'min_score':
        if ((hints.lead_score ?? 0) < (value as number)) return false
        break
      case 'max_score':
        if ((hints.lead_score ?? 0) > (value as number)) return false
        break
      case 'zip_codes': {
        const zips = value as string[]
        if (!hints.property_zip_code || !zips.includes(hints.property_zip_code)) return false
        break
      }
      case 'sources': {
        const sources = value as string[]
        if (!hints.source || !sources.includes(hints.source)) return false
        break
      }
      case 'urgency_levels': {
        const levels = value as string[]
        if (!hints.urgency_level || !levels.includes(hints.urgency_level)) return false
        break
      }
      case 'motivation_types': {
        const motivations = value as string[]
        if (!hints.motivation_type || !motivations.includes(hints.motivation_type)) return false
        break
      }
      case 'contact_personas': {
        const personas = value as string[]
        if (!hints.persona || !personas.includes(hints.persona)) return false
        break
      }
      default:
        break
    }
  }
  return true
}

/** Round-robin pick — times_triggered indexes the rotation deterministically. */
export function pickRoundRobinAgent(agentIds: string[], timesTriggered: number): string {
  return agentIds[timesTriggered % agentIds.length]
}

/** What an agent brings to a rule that routes on more than rotation. */
export interface AgentProfileForRouting {
  /** agents.specializations — free-text tags the agent set on their profile. */
  specializations?: string[] | null
  /** agents.location_id — the office/branch they work out of. */
  locationId?: string | null
  /** ZIPs this agent farms, when the brokerage tracks them. */
  zipCodes?: string[] | null
  /** agents.languages — the languages the agent set on their profile (app/actions/user-profile.ts). Wave 159 ZL: read by
   *  the them-first scorer so a client who STATED a language is matched to an agent who speaks it. */
  languages?: string[] | null
}

/**
 * The OUTCOME of applying a rule's method to its pool.
 *
 * 'capacity' is not a cop-out: the load metric lives in the database (working
 * load against the tier ceiling, shared with the Capacity Guardian), so the pure
 * layer narrows the candidates and the async caller picks among them with
 * selectAgentByCapacity. That keeps this module pure — the settings page runs it
 * client-side for the routing preview — without the pure layer having to invent
 * a second, divergent load metric, which is exactly the drift a previous
 * burn-down removed.
 */
export type RuleAgentPick =
  | { kind: 'agent'; agentId: string; method: string }
  | { kind: 'capacity'; candidates: string[]; method: string }
  | { kind: 'manual'; method: 'manual' }

/** The agents columns the expertise + geographic methods read. */
export const ROUTING_PROFILE_COLUMNS = "id, specializations, location_id, languages"

/**
 * Build the profile map from rows already selected with ROUTING_PROFILE_COLUMNS.
 * Kept pure and separate from the query so both engines and the settings preview
 * shape the data identically.
 */
export function toRoutingProfiles(
  rows: Array<{ id: string; specializations?: string[] | null; location_id?: string | null; zip_codes?: string[] | null; languages?: string[] | null }>,
): Record<string, AgentProfileForRouting> {
  const out: Record<string, AgentProfileForRouting> = {}
  for (const r of rows) {
    out[r.id] = {
      specializations: r.specializations ?? null,
      locationId: r.location_id ?? null,
      zipCodes: r.zip_codes ?? null,
      languages: Array.isArray(r.languages) ? r.languages : null,
    }
  }
  return out
}

/** PURE — normalise a tag for comparison ("First-Time Buyers" ≈ "first_time_buyers"). */
function tag(s: string): string {
  return s.toLowerCase().trim().replace(/[\s-]+/g, '_')
}

/**
 * PURE — apply a rule's METHOD to its pool.
 *
 * Every branch that is not round-robin used to be `pool[0]`. Each now means what
 * its label says, and each narrows honestly: an expertise or geographic rule
 * that matches nobody falls back to the whole pool by capacity rather than
 * stranding the lead — a rule matching zero specialists should still route.
 */
export function pickAgentForRule(
  rule: MatchableRule,
  pool: string[],
  hints: LeadRoutingHints,
  profiles?: Record<string, AgentProfileForRouting>,
): RuleAgentPick {
  return pickByMethod(rule.rule_type, pool, hints, profiles, rule.times_triggered ?? 0)
}

/**
 * PURE — apply a METHOD to a pool. Shared by the per-rule path and the
 * brokerage-wide DEFAULT (brokerages.default_assignment_method, m305), so the
 * method a broker picks in Settings behaves identically to the same method
 * chosen on a rule. Two implementations of "what round robin means" is exactly
 * the drift this consolidation exists to prevent.
 */
export function pickByMethod(
  type: string,
  pool: string[],
  hints: LeadRoutingHints,
  profiles?: Record<string, AgentProfileForRouting>,
  rotation = 0,
): RuleAgentPick {
  if (pool.length === 0) return { kind: 'capacity', candidates: [], method: type }

  if (type === 'manual') {
    // A deliberate hold. The lead is left unassigned for a human to route —
    // which is why it must never fall through to a pick.
    return { kind: 'manual', method: 'manual' }
  }

  if (type === 'round_robin') {
    return { kind: 'agent', agentId: pickRoundRobinAgent(pool, rotation), method: 'round_robin' }
  }

  if (type === 'specialization') {
    const wanted = [hints.motivation_type, hints.persona, hints.source]
      .filter((v): v is string => !!v)
      .map(tag)
    const specialists = wanted.length
      ? pool.filter((id) => {
          const spec = (profiles?.[id]?.specializations ?? []).map(tag)
          return spec.some((s) => wanted.includes(s))
        })
      : []
    return specialists.length
      ? { kind: 'capacity', candidates: specialists, method: 'specialization' }
      : { kind: 'capacity', candidates: pool, method: 'specialization_no_match' }
  }

  if (type === 'geo_based') {
    const zip = hints.property_zip_code
    const local = zip
      ? pool.filter((id) => (profiles?.[id]?.zipCodes ?? []).includes(zip))
      : []
    return local.length
      ? { kind: 'capacity', candidates: local, method: 'geo_based' }
      : { kind: 'capacity', candidates: pool, method: 'geo_based_no_match' }
  }

  // load_balance — and any value a future migration adds before this module
  // learns about it. Capacity over the whole pool is the safe, honest default.
  return { kind: 'capacity', candidates: pool, method: 'load_balance' }
}

// ═════════════════════════════════════════════════════════════════════════════
// THE THEM-FIRST SCORER (wave 159, round Z, lane ZL — Z10/Z11 "contacts are assigned to ACTIVE agents per Users Settings").
// Before this, every capacity pick was "the least-loaded agent with headroom": the AGENT's convenience was the whole
// decision and nothing the CLIENT needed was read. This ranks a candidate pool by the client first — the language the
// client stated, their ZIP, what they are (buyer / seller / investor …) and their property, their timeline bucket — and only
// then by working load, then by the pool's own order (deterministic: the same pool and facts give the same pick).
//
// WHAT IT NEVER READS: persona, motivation, or any trait of the person beyond the four needs above. Language is matched
// ONLY when the client stated it, and it can only RAISE an agent's fit — it never removes anybody from the pool, so no client
// is routed away or stranded on it. Every point an agent earns is a sentence in `reasons`, and the pick carries one
// `explanation` a person can read in the assignment ledger (routing_reason).
// ═════════════════════════════════════════════════════════════════════════════

/** The timeline buckets (CLAUDE.md §5: buckets, never 30/60/90). */
export type TimelineBucket = "now" | "1-3" | "3-6" | "6-12" | "12+" | "researching"
const TIMELINE_WORDS: Record<TimelineBucket, string> = {
  now: "right away", "1-3": "in 1–3 months", "3-6": "in 3–6 months", "6-12": "in 6–12 months", "12+": "in a year or more", researching: "just researching",
}
/** PURE — the stored timeline vocabulary (immediate · 1-3_months · 3-6_months · 6-12_months · 12+_months · researching) as a bucket. */
export function timelineBucket(raw: string | null | undefined): TimelineBucket | null {
  const t = String(raw ?? "").trim().toLowerCase()
  if (!t) return null
  if (t === "immediate" || t === "now" || t === "asap") return "now"
  if (t.startsWith("1-3") || t.startsWith("1_3")) return "1-3"
  if (t.startsWith("3-6") || t.startsWith("3_6")) return "3-6"
  if (t.startsWith("6-12") || t.startsWith("6_12")) return "6-12"
  if (t.startsWith("12+") || t.startsWith("12_plus") || t.startsWith("12plus")) return "12+"
  if (t === "researching" || t === "just_looking") return "researching"
  return null
}

/** What the scorer knows about one candidate's room: the kernel capacity band (lib/kernel/capacity-guardian.ts). */
export interface ClientFitCandidate {
  agentId: string
  load: number
  /** available · busy · at_capacity · over (CapacityBand). */
  band?: string | null
}
export interface ClientFitRanking { agentId: string; fit: number; load: number; hasRoom: boolean; reasons: string[] }

const LANGUAGE_ALIASES: Record<string, string> = { en: "english", es: "spanish", fr: "french", pt: "portuguese", zh: "chinese", vi: "vietnamese", ko: "korean", tl: "tagalog", ru: "russian", ar: "arabic", de: "german", it: "italian", ht: "haitian_creole", hi: "hindi", ja: "japanese", pl: "polish" }
function langTag(s: string): string { const t = tag(s); return LANGUAGE_ALIASES[t] ?? t }
function words(s: string): string { return s.replace(/_/g, " ") }
/** Specialty tags that serve a client of this kind (contacts.contact_type / leads.lead_type), matched on the stem. */
function specialtyServes(spec: string, need: string): boolean {
  const a = spec.replace(/s$/, ""), b = need.replace(/s$/, "")
  return a === b || a.includes(b) || b.includes(a)
}

/**
 * PURE — rank `candidates` for THIS client. Tiers: an agent with room (band available/busy, or no band read) comes before an
 * agent without; inside a tier, client fit (points below), then lower working load, then the pool's own order.
 *   +3  speaks the language the client stated
 *   +2  works the client's ZIP (an active farm territory)
 *   +2  specializes in what the client is (buyer / seller / investor …) or in their property type (one award)
 *   +1  the client's timeline is right away / 1–3 months and the agent is fully available (not merely busy)
 * Nobody is excluded here — an unreadable candidate is the caller's to drop before ranking (fail closed upstream).
 */
export type ClientNeeds = Pick<LeadRoutingHints, "property_zip_code" | "preferred_language" | "contact_type" | "property_type" | "timeline">
/** PURE — the client needs the them-first pick reads, from the routing hints (nothing else about the person). */
export function clientNeedsOf(h: LeadRoutingHints): ClientNeeds {
  return {
    property_zip_code: h.property_zip_code ?? null,
    preferred_language: h.preferred_language ?? null,
    contact_type: h.contact_type ?? null,
    property_type: h.property_type ?? null,
    timeline: h.timeline ?? null,
  }
}

/** PURE — did the client state ANY need the them-first pick reads? (No → the pick is the plain least-loaded answer, and no
 *  routing profile needs to be read for it.) */
export function hasStatedNeeds(needs: ClientNeeds): boolean {
  return Object.values(needs).some((v) => v != null && v !== "")
}

export function rankAgentsForClient(
  needs: ClientNeeds,
  candidates: ClientFitCandidate[],
  profiles?: Record<string, AgentProfileForRouting>,
): { ranked: ClientFitRanking[]; explanation: string } {
  const lang = needs.preferred_language ? langTag(needs.preferred_language) : null
  const zip = territoryZip(needs.property_zip_code)
  const kind = needs.contact_type ? tag(needs.contact_type) : null
  const ptype = needs.property_type ? tag(needs.property_type) : null
  const bucket = timelineBucket(needs.timeline)
  const urgent = bucket === "now" || bucket === "1-3"
  const roomOf = (band: string | null | undefined) => band == null || band === "available" || band === "busy"

  const scored = candidates.map((c, i) => {
    const p = profiles?.[c.agentId]
    const reasons: string[] = []
    let fit = 0
    if (lang && (p?.languages ?? []).some((l) => langTag(l) === lang)) { fit += 3; reasons.push(`speaks ${words(lang)}, the language the client asked for`) }
    if (zip && (p?.zipCodes ?? []).map((z) => territoryZip(z)).includes(zip)) { fit += 2; reasons.push(`works ZIP ${zip}`) }
    const specs = (p?.specializations ?? []).map(tag)
    const kindHit = kind ? specs.find((s) => specialtyServes(s, kind)) : undefined
    const typeHit = !kindHit && ptype ? specs.find((s) => specialtyServes(s, ptype)) : undefined
    if (kindHit) { fit += 2; reasons.push(`specializes in ${words(kindHit)}`) }
    else if (typeHit) { fit += 2; reasons.push(`specializes in ${words(typeHit)} properties`) }
    const hasRoom = roomOf(c.band)
    if (urgent && c.band === "available") { fit += 1; reasons.push(`has room to start ${TIMELINE_WORDS[bucket!]}`) }
    if (!hasRoom) reasons.push("is at capacity")
    return { agentId: c.agentId, fit, load: c.load, hasRoom, reasons, i }
  })
  const anyRoom = scored.some((s) => s.hasRoom)
  scored.sort((a, b) =>
    (anyRoom ? Number(b.hasRoom) - Number(a.hasRoom) : 0) || b.fit - a.fit || a.load - b.load || a.i - b.i)
  const ranked = scored.map(({ i: _i, ...r }) => r)
  const asked = [
    lang ? `language ${words(lang)}` : null, zip ? `ZIP ${zip}` : null, kind ? words(kind) : null,
    ptype ? `${words(ptype)} property` : null, bucket ? `timeline ${TIMELINE_WORDS[bucket]}` : null,
  ].filter(Boolean)
  const top = ranked[0]
  const explanation = !top
    ? "no candidate to rank"
    : `client first — ${asked.length ? `the client's needs (${asked.join(", ")})` : "the client stated no language, ZIP, kind or timeline"}; ` +
      `picked the agent who ${top.reasons.length ? top.reasons.join(" and ") : "had the most room"}` +
      `${ranked.length > 1 ? ` (fit ${top.fit}, working load ${top.load}; ${ranked.length - 1} other candidate${ranked.length > 2 ? "s" : ""} ranked by fit, then load, then pool order)` : ""}` +
      `${anyRoom ? "" : "; every candidate is at capacity, so nobody is stranded and the best fit takes it"}`
  return { ranked, explanation }
}

/**
 * The agents a matched rule may assign to: its explicit agent_ids, else (for a
 * team-scoped rule) the team's members. A team rule with neither is unroutable.
 */
export function effectiveAgentPool(
  rule: MatchableRule,
  teamMembers?: Record<string, string[]>,
): string[] {
  if (rule.agent_ids?.length) return rule.agent_ids
  if (rule.team_id && teamMembers?.[rule.team_id]?.length) return teamMembers[rule.team_id]
  return []
}

/**
 * Team-scope gate: a team-scoped rule fires only when the contact has no team
 * affinity (conditions carry the office's territory, e.g. ZIP farm) or the
 * affinity matches. A contact captured by one office's form never routes into
 * another office's team rule even if conditions overlap.
 */
export function teamScopeAllows(rule: MatchableRule, teamHint?: string | null): boolean {
  if (!rule.team_id) return true
  if (!teamHint) return true
  return rule.team_id === teamHint
}

export interface RoutingPreviewResult {
  /** The rule that wins (highest priority, all conditions matched), or null. */
  rule: MatchableRule | null
  /** The agents.id the rule would pick, or null when the pick needs the database
   *  (capacity) or the rule deliberately assigns nobody (manual). */
  agentId: string | null
  /** 'rule' when a rule matched, 'load_balance' when routing falls through. */
  method: 'rule' | 'load_balance'
  /** How the winning rule decides — 'round_robin', 'specialization',
   *  'geo_based_no_match', 'manual' … so the preview can say so out loud. */
  strategy?: string
  /** Set when the final pick is made in the database by capacity. The preview
   *  shows the shortlist rather than pretending to name a winner it cannot know. */
  candidates?: string[]
}

/**
 * THE STEPS OF THE PRECEDENCE CHAIN THAT ARE IN FORCE for a brokerage (wave 159 round QZ, lane FQ5 — the review: the empty
 * state said "every qualified contact follows steps 1, 2, 4 and 5" while step 2 was labelled "not a solo plan — skipped" on the
 * same screen). Derived, never written by hand: 1 (capture owner) always; 2 (solo shortcut) only on a solo plan, where it
 * bypasses everything after it; 3 (rules) only when an active rule exists; 4 (team fallback) and 5 (default method) otherwise.
 * PURE.
 */
export function routingStepsInForce(x: { soloPlan: boolean; activeRuleCount: number }): number[] {
  if (x.soloPlan) return [1, 2]
  return x.activeRuleCount > 0 ? [1, 3, 4, 5] : [1, 4, 5]
}

/** PURE — "step 1", "steps 1 and 2", "steps 1, 4 and 5". */
export function stepListWords(steps: readonly number[]): string {
  if (steps.length === 0) return "no step"
  if (steps.length === 1) return `step ${steps[0]}`
  return `steps ${steps.slice(0, -1).join(", ")} and ${steps[steps.length - 1]}`
}

/**
 * Dry-run step 3 of the precedence chain: evaluate active rules in priority order
 * against a sample lead. Pure — safe to run client-side in the settings UI.
 * Team-scoped rules sort ABOVE brokerage-wide rules of equal priority (the
 * canonical precedence: agent -> team -> brokerage -> platform).
 */
export function previewRuleRouting(
  rules: MatchableRule[],
  hints: LeadRoutingHints,
  opts?: {
    /** teams.id -> member agents.id, for team-scoped rules without explicit agent_ids. */
    teamMembers?: Record<string, string[]>
    /** The contact's team affinity (capture owner's team / team-tagged form). */
    teamHint?: string | null
    /** agents.id -> specializations / location / ZIP farm, for the expertise and
     *  geographic methods. Without it those two narrow to nobody and fall back
     *  to the whole pool, which the preview reports as *_no_match. */
    profiles?: Record<string, AgentProfileForRouting>
  },
): RoutingPreviewResult {
  const ordered = [...rules]
    .filter((r) => r.is_active && effectiveAgentPool(r, opts?.teamMembers).length > 0)
    .sort((a, b) =>
      b.priority - a.priority !== 0
        ? b.priority - a.priority
        : Number(!!b.team_id) - Number(!!a.team_id),
    )

  for (const rule of ordered) {
    if (!teamScopeAllows(rule, opts?.teamHint)) continue
    if (!evaluateRuleConditions(hints, rule.conditions ?? {})) continue
    const pool = effectiveAgentPool(rule, opts?.teamMembers)
    const pick = pickAgentForRule(rule, pool, hints, opts?.profiles)
    if (pick.kind === 'agent') {
      return { rule, agentId: pick.agentId, method: 'rule', strategy: pick.method }
    }
    if (pick.kind === 'manual') {
      // Honest: this rule matches and deliberately assigns nobody.
      return { rule, agentId: null, method: 'rule', strategy: 'manual' }
    }
    // The winner is decided in the database by working load. Naming pool[0] here
    // would be a guess the engine does not make.
    return { rule, agentId: null, method: 'rule', strategy: pick.method, candidates: pick.candidates }
  }
  return { rule: null, agentId: null, method: 'load_balance' }
}

// ─── TERRITORY ROUTING (wave 159 round Y, lane Y5, gate G159-N11; manager: data_steward) ─────────────────────────────────────
//
// OWNER (addendum 2026-12-09 §2C): "explicit many-to-many agent territory (tenant, office, team?, agent user id, ZIP/approved
// geography, eligibility, start/end, capacity, priority, fallback) … routing: tenant → office/location + contract/source →
// explicit assignment → territory + capacity → deterministic arbiter → accountable manager, with reason, receipt, escalation.
// ZIP is a territory aid, never a proxy for a protected trait."
//
// THE ORPHAN THIS BUILDS THE READER FOR (CLAUDE.md §1, rule 2). Settings → Territories (app/actions/settings/territories.ts)
// writes AGENT-grain claims to subscriber_service_areas (agent_user_id set — the many-to-many: an agent holds many ZIPs, a ZIP
// many agents; unique per tenant × agent × ZIP, m462) and NOTHING routed on them: the platform rotation reads only the
// brokerage grain (feedsPlatformRotation) and the geo_based method reads farm_territories. An agent may file an agent-grain
// claim on their own, so a claim routes NOTHING until a brokerage admin approves it and sets its terms — the claim row is the
// GEOGRAPHY, the terms are the POLICY: brokerage_settings.settings.territory_routing, a registered, VERSIONED tenant policy key
// (lib/kernel/tenant-policy.ts), keyed by the claim's id. No column, no migration, no second territory table.
//
// THE DECIDER is pure and reads ids, dates and counts only — no name, contact detail, language, photo or any trait of the lead
// or the agent reaches it, so the same ZIP and the same terms always give the same agent, whoever the lead is. The ZIP picks a
// claim; nothing else about the lead is consulted. When it cannot pick it FALLS THROUGH (to the assignment rules, then the
// default method, then the accountable person) and says why — it never guesses:
//   no usable ZIP · no claim on the ZIP · no claim approved · no approved claim in its dates · the claimant (and the fallback)
//   outside the claim's office · two approved claims of equal priority naming different agents (an OVERLAP: an admin decides
//   which comes first — the router never picks between them) · nobody available (inactive, outside the routing pool, or at the
//   claim's lead limit, with no available fallback).

/** The registered tenant policy key (lib/kernel/tenant-policy.ts TENANT_POLICY_SETTINGS_KEYS). */
export const TERRITORY_ROUTING_POLICY_KEY = "territory_routing"

/** The lead lifecycle states that count against a territory's lead limit: work the agent holds and has not yet turned into a
 *  representation (scripts/check-vocabularies.ts leads.lifecycle_state). */
export const TERRITORY_OPEN_LEAD_STATES = ["assigned", "appointment"] as const

/** One approved claim's terms. Dates are inclusive YYYY-MM-DD; priority 1 is tried first. */
export interface TerritoryRoutingTerms {
  /** The admin's approval: false (or no terms at all) routes nothing. */
  eligible: boolean
  /** locations.id the claim serves; the claimant (and the fallback) must work out of it. null: a tenant with no offices. */
  officeId: string | null
  startsOn: string | null
  endsOn: string | null
  /** The most open leads the claimant may hold before this claim stops taking new ones (null: no limit). */
  leadCapacity: number | null
  priority: number
  /** users.id of the agent who takes the ZIP when the claimant cannot. */
  fallbackAgentUserId: string | null
}

const T_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isCalendarDay(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
    && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
}

/** PURE — one claim's terms, validated. Refuses (never repairs): half-read terms must not route a lead. */
export function parseTerritoryRoutingTerms(raw: unknown): { ok: true; terms: TerritoryRoutingTerms } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "The routing terms are not filled in." }
  const r = raw as Record<string, unknown>
  if (typeof r.eligible !== "boolean") return { ok: false, error: "Say whether this territory receives leads." }
  const officeId = typeof r.officeId === "string" && r.officeId.trim() ? r.officeId.trim() : null
  if (officeId && !T_UUID.test(officeId)) return { ok: false, error: "Choose one of your offices." }
  const startsOn = r.startsOn === null || r.startsOn === undefined || r.startsOn === "" ? null : r.startsOn
  const endsOn = r.endsOn === null || r.endsOn === undefined || r.endsOn === "" ? null : r.endsOn
  if (startsOn !== null && !isCalendarDay(startsOn)) return { ok: false, error: "The start date must be a real date." }
  if (endsOn !== null && !isCalendarDay(endsOn)) return { ok: false, error: "The end date must be a real date." }
  if (startsOn && endsOn && (startsOn as string) > (endsOn as string)) return { ok: false, error: "The territory ends before it starts." }
  const cap = r.leadCapacity === null || r.leadCapacity === undefined || r.leadCapacity === "" ? null : Number(r.leadCapacity)
  if (cap !== null && (!Number.isInteger(cap) || cap < 1 || cap > 10000)) return { ok: false, error: "The lead limit must be a whole number from 1 to 10,000, or blank for no limit." }
  const priority = r.priority === null || r.priority === undefined || r.priority === "" ? 1 : Number(r.priority)
  if (!Number.isInteger(priority) || priority < 1 || priority > 100) return { ok: false, error: "The priority must be a whole number from 1 (first) to 100." }
  const fb = typeof r.fallbackAgentUserId === "string" && r.fallbackAgentUserId.trim() ? r.fallbackAgentUserId.trim() : null
  if (fb && !T_UUID.test(fb)) return { ok: false, error: "The fallback agent is not one of your agents." }
  return { ok: true, terms: { eligible: r.eligible, officeId, startsOn: startsOn as string | null, endsOn: endsOn as string | null, leadCapacity: cap, priority, fallbackAgentUserId: fb } }
}

/** PURE — the stored policy: `{ claims: { [subscriber_service_areas.id]: terms } }`. Terms that do not parse route nothing. */
export function parseTerritoryRoutingPolicy(raw: unknown): { claims: Record<string, TerritoryRoutingTerms>; invalid: string[] } {
  const claims: Record<string, TerritoryRoutingTerms> = {}
  const invalid: string[] = []
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>).claims : null
  if (src && typeof src === "object" && !Array.isArray(src)) {
    for (const [claimId, value] of Object.entries(src as Record<string, unknown>)) {
      const p = T_UUID.test(claimId) ? parseTerritoryRoutingTerms(value) : null
      if (p?.ok) claims[claimId] = p.terms
      else invalid.push(claimId)
    }
  }
  return { claims, invalid }
}

/** A person as the decider sees them: ids and counts only. */
export interface TerritoryPersonFacts {
  /** agents.id (null: no agents row — cannot take a lead). */
  agentId: string | null
  active: boolean
  /** The office they work out of (lib/kernel/resolve-user-office.ts pickUserOffice). */
  officeId: string | null
  /** Inside the routing pool (a team-tier tenant: on the team's board; otherwise any active agent of the tenant). */
  inPool: boolean
  /** Open leads they hold (TERRITORY_OPEN_LEAD_STATES); null = not read, which fails a limit CLOSED. */
  openLeads: number | null
}
export interface TerritoryClaimFacts {
  claimId: string
  /** null: nobody approved this claim for routing. */
  terms: TerritoryRoutingTerms | null
  claimant: TerritoryPersonFacts
  fallback: TerritoryPersonFacts | null
}
export type TerritoryFallThrough = "no_zip" | "no_territory" | "not_approved" | "out_of_dates" | "wrong_office" | "overlap" | "nobody_available"
export type TerritoryDecision =
  | { kind: "assign"; agentId: string; via: "claimant" | "fallback"; claimId: string; priority: number; reason: string }
  | { kind: "fall_through"; why: TerritoryFallThrough; reason: string; tiedAgentIds?: string[] }

/** PURE — the five-digit ZIP of a ZIP or ZIP+4, else null. */
export function territoryZip(zip: string | null | undefined): string | null {
  const m = String(zip ?? "").trim().match(/^(\d{5})(?:-\d{4})?$/)
  return m ? m[1] : null
}

type PersonVerdict = "ok" | "no_agent" | "inactive" | "wrong_office" | "outside_pool" | "at_limit"
function personVerdict(p: TerritoryPersonFacts | null, terms: TerritoryRoutingTerms): PersonVerdict {
  if (!p || !p.agentId) return "no_agent"
  if (!p.active) return "inactive"
  if (terms.officeId !== null && p.officeId !== terms.officeId) return "wrong_office"
  if (!p.inPool) return "outside_pool"
  if (terms.leadCapacity !== null && (p.openLeads === null || p.openLeads >= terms.leadCapacity)) return "at_limit"
  return "ok"
}
const PERSON_WORDS: Record<Exclude<PersonVerdict, "ok">, string> = {
  no_agent: "has no active agent seat",
  inactive: "is inactive",
  wrong_office: "works out of a different office than the territory serves",
  outside_pool: "is outside the routing pool",
  at_limit: "is at the territory's lead limit",
}

/**
 * PURE — which agent a ZIP's approved territory sends a lead to, on `onDate` (YYYY-MM-DD). Deterministic: claims are ordered by
 * priority then claim id; equal-priority claims naming different agents are an overlap and fall through, never a pick.
 */
export function decideTerritoryAssignment(input: { zip: string | null | undefined; onDate: string; claims: TerritoryClaimFacts[] }): TerritoryDecision {
  const zip = territoryZip(input.zip)
  const fall = (why: TerritoryFallThrough, reason: string): Extract<TerritoryDecision, { kind: "fall_through" }> => ({ kind: "fall_through", why, reason: `territory: ${reason}` })
  if (!zip) return fall("no_zip", "the lead has no five-digit ZIP, so no territory applies")
  if (input.claims.length === 0) return fall("no_territory", `no agent's territory covers ZIP ${zip}`)
  const approved = input.claims.filter((c) => c.terms?.eligible === true)
  if (approved.length === 0) return fall("not_approved", `ZIP ${zip} is claimed, but no claim on it is approved to receive leads`)
  const inDates = approved.filter((c) => (!c.terms!.startsOn || c.terms!.startsOn <= input.onDate) && (!c.terms!.endsOn || input.onDate <= c.terms!.endsOn))
  if (inDates.length === 0) return fall("out_of_dates", `ZIP ${zip}'s approved territory is not in effect on ${input.onDate}`)

  const ordered = [...inDates].sort((a, b) => a.terms!.priority - b.terms!.priority || a.claimId.localeCompare(b.claimId))
  const routable: Array<{ claim: TerritoryClaimFacts; agentId: string; via: "claimant" | "fallback"; note: string }> = []
  const misses: string[] = []
  let wrongOfficeOnly = true
  for (const c of ordered) {
    const terms = c.terms!
    const own = personVerdict(c.claimant, terms)
    if (own === "ok") { routable.push({ claim: c, agentId: c.claimant.agentId!, via: "claimant", note: "" }); continue }
    const fb = c.fallback ? personVerdict(c.fallback, terms) : null
    if (fb === "ok") { routable.push({ claim: c, agentId: c.fallback!.agentId!, via: "fallback", note: `the territory's agent ${PERSON_WORDS[own]}` }); continue }
    if (own !== "wrong_office" || (fb !== null && fb !== "wrong_office")) wrongOfficeOnly = false
    misses.push(`the priority ${terms.priority} territory's agent ${PERSON_WORDS[own]}${fb ? ` and its fallback agent ${PERSON_WORDS[fb as Exclude<PersonVerdict, "ok">]}` : " and it names no fallback agent"}`)
  }
  if (routable.length === 0) {
    return fall(wrongOfficeOnly ? "wrong_office" : "nobody_available", `ZIP ${zip}: ${misses.join("; ")}`)
  }
  const top = routable[0].claim.terms!.priority
  const tied = routable.filter((r) => r.claim.terms!.priority === top)
  if (new Set(tied.map((r) => r.agentId)).size > 1) {
    // Wave 159 ZL (Z11 territory collision): the tied agents ride along, in claim order (priority, then claim id — deterministic),
    // so the caller can break the tie with the tenant's own default method; this decider still picks nobody.
    const tiedAgentIds = [...new Set(tied.map((r) => r.agentId))]
    return { ...fall("overlap", `ZIP ${zip} has ${tied.length} approved territories at priority ${top} naming different agents — an admin must set which comes first, so none was picked`), tiedAgentIds }
  }
  const win = tied[0]
  const reason = win.via === "claimant"
    ? `territory: ZIP ${zip} is in this agent's approved territory (priority ${top})`
    : `territory: ZIP ${zip} — ${win.note}, so the territory's fallback agent takes it (priority ${top})`
  return { kind: "assign", agentId: win.agentId, via: win.via, claimId: win.claim.claimId, priority: top, reason }
}
