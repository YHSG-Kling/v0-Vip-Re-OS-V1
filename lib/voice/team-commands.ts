// lib/voice/team-commands.ts
//
// SHARED TEAM-COMMAND DISPATCHER — the one place the AI-team coordination commands are mapped to
// their kernel backends, so BOTH voice front-ends call the SAME logic instead of drifting:
//   • the ElevenLabs Conv AI spoken admin  (app/api/agent-assistant/tool-call/route.ts)
//   • the internal voice-command route      (app/api/internal/voice-command/route.ts)
//
// These commands let an agent talk to the whole AI team — "Hey team, what do you know about the
// Hendersons?" / "anything happening near 44 Birch?" / "what should I do today?". Each one fans the
// question across the manager bench (AI ISA, Shopping Agent, Deal Coordinator, Asset Manager, Ads
// Manager, …) and returns ONE manager-attributed spoken answer. Read-only — no compliance gates
// beyond authority; the registry (lib/voice/tool-registry.ts) marks them gates:[].

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import {
  matchManagerInText, composeManagerStatus, composeTeamStatus, skillNameFromSpeech, assistantSkillRefusal, assistantRequestingManager,
  assistantReachMatrix, reachGaps,
} from "@/lib/voice-admin/assistant-reach"
import { MANAGERS, type ManagerKey } from "@/lib/kernel/manager-registry"
import { voiceToolOwnerForCall } from "@/lib/voice/tool-registry"

type Svc = ReturnType<typeof createServiceClient>

export interface TeamCommandCtx {
  brokerageId: string
  agentUserId: string
  firstName?: string | null
}

export interface TeamCommandResult {
  ok: boolean
  /** The single spoken answer the voice admin reads back. */
  spoken: string
  data?: Record<string, unknown>
  /** WAVE 155 (lane 155R7): the manager accountable for THIS call — lib/voice/tool-registry.ts voiceToolOwnerForCall over
   *  the fact the case resolved (the skill's manager_owner, the mission's owner_manager), or the command's fixed owner.
   *  null = no single manager acts (a bench read). Rides the per-call audit row (agent_assistant_tool_calls.tool_output). */
  ownerManager?: ManagerKey | null
}

// Command-name catalog + isTeamCommand live in a PURE module so client/test code can import them
// without this server-only file; re-exported here so existing importers of team-commands keep working.
export {
  TEAM_QUERY_COMMANDS, TEAM_ACTION_COMMANDS, BUYER_COMMANDS, BROKER_COMMANDS, TEAM_COMMANDS, isTeamCommand,
} from "./team-command-names"

/** Speak a price the way a person would say it ("$1.2 million" / "$450 thousand"). */
function formatSpokenPrice(price: number | null | undefined): string {
  if (!price) return "an unlisted price"
  if (price >= 1_000_000) return `$${(price / 1_000_000).toFixed(1)} million`
  return `$${Math.round(price / 1000)} thousand`
}

/** Resolve a contactId from a structured contact_id param, else from a spoken person name via the
 *  team-query resolver (so both front-ends work — ElevenLabs passes ids, the spoken route passes names).
 *
 *  WAVE 159 (lane 159A0b, §7.1 item 12 — lib/voice/team-commands.ts:57-59). An explicit `contact_id` was returned as given:
 *  no tenant predicate, no read — so an id from another tenant (an ElevenLabs tool call passes ids) reached voiceFollowUp /
 *  voiceStartMarketing / the buyer search, which read the contact by id alone. Now EVERY resolved id — explicit or found by
 *  name — is read inside the session tenant and judged by the ONE reach rule over its agent for the speaking seat
 *  (lib/kernel/voice-delegation.ts contactForSpeaker → lib/auth/agent-work-oversight.ts assertOverseesAgentWork), before any
 *  backend runs. A refused read refuses.
 *
 *  WAVE 159 (lane 159A0b — tool-call rows voice_followup :733 / start_marketing :734, handed over by 159A3). The NAME path
 *  matched across the whole tenant (runTeamQuery) and then read the matched person's whole dossier — saved homes, deals,
 *  messages, the running summary — before the reach check above refused a colleague's client; and a name a colleague's
 *  client shared could shadow the speaker's own. Now the name is matched ONLY among the contacts the speaker reaches
 *  (speakerReach → findContactByName), with no dossier read at all; contactForSpeaker still judges the id it yields. */
async function resolveContactId(params: Record<string, unknown>, ctx: TeamCommandCtx, svc: Svc): Promise<{ contactId: string | null; spoken?: string }> {
  const explicit = params.contact_id ? String(params.contact_id) : null
  let contactId: string | null = explicit
  if (!contactId) {
    const personQuery = String(params.person_query ?? params.query ?? "").trim()
    if (!personQuery) return { contactId: null, spoken: "Who is that for? Give me the name and I'll take it from there." }
    const { speakerReach } = await import("@/lib/kernel/voice-delegation")
    const reach = await speakerReach(svc, { brokerageId: ctx.brokerageId, agentUserId: ctx.agentUserId })
    if (!reach.ok) return { contactId: null, spoken: reach.spoken }
    const { findContactByName } = await import("@/lib/kernel/team-query")
    const found = await findContactByName(svc, ctx.brokerageId, personQuery, (c) => reach.mayTalkAbout(c))
    if (!found || !found.ok) return { contactId: null, spoken: "I couldn't search your contacts just now — try again in a moment." }
    if (!found.contact) return { contactId: null, spoken: `None of the contacts you work with matches "${personQuery}" — give me their full name.` }
    contactId = String(found.contact.id)
  }
  const { contactForSpeaker } = await import("@/lib/kernel/voice-delegation")
  const got = await contactForSpeaker(svc, { brokerageId: ctx.brokerageId, agentUserId: ctx.agentUserId, contactId }, "id")
  return got.ok ? { contactId } : { contactId: null, spoken: got.spoken }
}

/** Wave 138E: the tenant-admin gate for the brokerage-wide team commands — the ONE roster (resolveTenantAdmin:
 *  user_type OR a grant pinned to THIS session's tenant). null = admitted; otherwise the spoken refusal. A role
 *  that cannot be read REFUSES (fail closed — "nobody checked" never renders as "checked and fine").
 *
 *  WAVE 159 (lane 159A0b — candidate row tenantAdminRefusal :70 / manager_status). The roster admitted a TEAM LEAD and an
 *  office-scoped broker to the WHOLE brokerage's AI board: "what is the ISA working on?" read every open delegation and every
 *  manager's activity of the tenant (pendingDelegationsFor / loadManagerActivity take only the brokerage — the board carries
 *  no team or office tag to filter by). The board is tenant-wide, so a seat admitted by its user_type must now hold
 *  TENANT-WIDE reach under the ONE list rule (lib/auth/agent-work-oversight.ts resolveAgentWorkListScope, Q33: the tenant
 *  owner, a broker of a tenant with fewer than two offices, a team lead whose team IS the tenant, the compliance officer read
 *  only). `mode: "commit"` (an objective, a skill request — each commits the brokerage) also needs a seat that may WRITE, so
 *  the compliance officer reads the board and commits nothing. The users read is pinned to the session tenant. A seat
 *  admitted by a tenant GRANT (resolveTenantAdmin via "grant") keeps the grant's admission (blind spot: a granted lead is not
 *  told from a granted owner here).
 *
 *  WAVE 159 RESUME (owner ruling OC-8, 2026-12-07): the READ board (manager_status) no longer comes through here. It is open to
 *  every voice seat and cut to the seat's reach (boardSubjectJudge below). This gate now serves only the two commands that
 *  COMMIT the brokerage, broker_objective and run_skill, which stay with the tenant-wide writer. */
async function tenantAdminRefusal(ctx: TeamCommandCtx, svc: Svc, what: string, mode: "read" | "commit" = "read"): Promise<string | null> {
  const { data: me, error } = await svc.from("users").select("user_type").eq("id", ctx.agentUserId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (error || !me) return `I couldn't verify your role, so I won't open ${what} — try again in a moment.`
  const userType = (me as { user_type?: string | null }).user_type ?? null
  const { resolveTenantAdmin } = await import("@/lib/auth/resolve-user-role")
  const r = await resolveTenantAdmin(svc, ctx.agentUserId, { user_type: userType, brokerage_id: ctx.brokerageId })
  if (!r.ok) return `I couldn't verify your role, so I won't open ${what} — try again in a moment.`
  if (!r.isTenantAdmin) return `${what.charAt(0).toUpperCase()}${what.slice(1)} is for the brokerage's admins — ask your broker.`
  if (r.via !== "user_type") return null
  const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const ls = await resolveAgentWorkListScope(svc as never, { userId: ctx.agentUserId, brokerageId: ctx.brokerageId, userType })
  if (!ls.ok) return `I couldn't confirm what your seat oversees, so I won't open ${what} — try again in a moment.`
  if (ls.scope.kind !== "tenant") return `${what.charAt(0).toUpperCase()}${what.slice(1)} covers every office and team of the brokerage, so it's for the tenant owner — your oversight covers your own teams or offices.`
  if (mode === "commit" && !ls.scope.canWrite) return `You can read the team's board, but ${what} commits the brokerage — ask the tenant owner.`
  return null
}

/**
 * WAVE 159 (lane 159A0b — tool-call rows kernel_proposals :736 / kernel_resolve :737, handed over by 159A3). The document
 * kernel's open proposals were listed for the WHOLE tenant to any speaker — every deal's address, its deadlines, its stage
 * moves — and "approve number two" resolved whichever deal that rank landed on. The click path (app/actions/
 * document-kernel-review.ts, lane A2) already asks the deal desk; the spoken twin now asks the same rule: a proposal about a
 * deal is listed only when the deal's agent is in the speaker's list scope (OC-5, wave 159 resume: a coordinator or human ISA
 * only a deal assigned to them), a proposal that names no deal only to a tenant-wide seat. ONE list for both commands, so a
 * spoken rank means the same proposal in each. Up to 50 are read and filtered, then the first five spoken. Fail closed.
 */
async function proposalsForSpeaker(ctx: TeamCommandCtx, svc: Svc): Promise<
  | { ok: true; proposals: Array<import("@/lib/documents/kernel-review-core").KernelProposal>; userType: string | null; canWrite: boolean }
  | { ok: false; spoken: string }
> {
  const { speakerReach } = await import("@/lib/kernel/voice-delegation")
  const reach = await speakerReach(svc, ctx)
  if (!reach.ok) return { ok: false, spoken: reach.spoken }
  const { listOpenKernelProposals } = await import("@/lib/documents/kernel-review-core")
  const all = await listOpenKernelProposals(svc, ctx.brokerageId, 50)
  const scope = reach.scope
  if (scope.kind === "tenant") return { ok: true, proposals: all.slice(0, 5), userType: reach.userType, canWrite: scope.canWrite }
  const dealOf = (p: { payload: Record<string, unknown> }) => (p.payload?.transaction_id ? String(p.payload.transaction_id) : null)
  const dealIds = [...new Set(all.map(dealOf).filter((d): d is string => !!d))]
  const agentOfDeal = new Map<string, string | null>()
  if (dealIds.length > 0) {
    const { data: deals, error } = await svc.from("transactions").select("id, agent_id").eq("brokerage_id", ctx.brokerageId).in("id", dealIds)
    if (error) return { ok: false, spoken: "I couldn't read the deals behind those proposals, so I won't list them — try again in a moment." }
    for (const d of (deals ?? []) as Array<{ id: string; agent_id: string | null }>) agentOfDeal.set(d.id, d.agent_id ?? null)
  }
  const { agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  // WAVE 159 RESUME (owner ruling OC-5 — REVERSES this lane's earlier "a coordinator works every deal of the tenant"): a
  // coordinator / human ISA (scope kind "assigned") hears a proposal only about a deal ASSIGNED to them (judged by the deal's
  // id — resolveAssignedWork, lane 159A0) or their own work; never the tenant's other deals.
  const mine = all.filter((p) => {
    const deal = dealOf(p)
    if (!deal || !agentOfDeal.has(deal)) return false
    if (scope.kind === "assigned" && agentWorkInListScope(scope, { brokerageId: ctx.brokerageId, record: { kind: "deal", id: deal } })) return true
    const agentId = agentOfDeal.get(deal) ?? null
    return !!agentId && agentWorkInListScope(scope, { brokerageId: ctx.brokerageId, agentId })
  })
  return { ok: true, proposals: mine.slice(0, 5), userType: reach.userType, canWrite: scope.canWrite }
}

/**
 * WAVE 159 (lane 159A0b — owner ruling OC-8, 2026-12-07, ADDENDUM §E: "Voice manager board: available to brokerage owners,
 * applicable office brokers, team leads, authorized staff and any role permitted to use voice features within their scope").
 * This REVERSES the lane's earlier safe default, under which a seat without tenant-wide reach lost the board
 * (tenantAdminRefusal). Now every voice seat gets the board, cut to its reach by the ONE list rule
 * (speakerReach → resolveAgentWorkListScope):
 *   · tenant-wide reach (the owner, a broker of a one-office tenant, the compliance officer's read) → the whole board, as before;
 *   · an office broker → the items about their office's people and records; a team lead → their team's; an agent → their own;
 *   · an item is judged by the subject it names (a delegation's subject; an activity row's contact / listing / deal / lead /
 *     agent). A contact, listing or deal is judged by its agent (agentWorkInListScope); an agentless contact goes to the lead
 *     desk, as contactForSpeaker judges one. A lead is judged by the lead rule (resolveLeadVisibility → leadRowInScope), and an
 *     agent by itself;
 *   · an item that names no subject (a campaign action, a reaper sweep, a tenant objective) is brokerage-wide, so only
 *     tenant-wide readers see it, and an id that is not this tenant's row is never admitted.
 * Every read is pinned to the session tenant, and a refused read refuses the board (fail closed). It only reads: nothing here
 * touches a voice clone, its consent, a recording or spend.
 */
type BoardSubject = { type: "contact" | "listing" | "transaction" | "lead" | "agent"; id: string }
async function boardSubjectJudge(
  ctx: TeamCommandCtx,
  svc: Svc,
  reach: { userType: string | null; scope: import("@/lib/auth/agent-work-oversight").AgentWorkListScope; mayTalkAbout: (c: { agent_id: string | null; id?: string | null }) => boolean },
  subjects: Array<{ type: string; id: string } | null | undefined>,
): Promise<{ ok: true; admits: (s: { type: string; id: string } | null | undefined) => boolean } | { ok: false; spoken: string }> {
  const refusal = { ok: false as const, spoken: "I couldn't confirm whose work those items are, so I won't read you the board — try again in a moment." }
  const idsOf = (type: BoardSubject["type"]) => [...new Set(subjects.filter((s): s is BoardSubject => !!s && s.type === type && !!s.id).map((s) => s.id))]
  const agentOf = new Map<string, string | null>()
  for (const [type, table] of [["contact", "contacts"], ["listing", "listings"], ["transaction", "transactions"]] as const) {
    const want = idsOf(type)
    if (want.length === 0) continue
    const { data, error } = await svc.from(table).select("id, agent_id").eq("brokerage_id", ctx.brokerageId).in("id", want)
    if (error) return refusal
    for (const r of (data ?? []) as Array<{ id: string; agent_id: string | null }>) agentOf.set(`${type}:${r.id}`, r.agent_id ?? null)
  }
  const leadsInReach = new Set<string>()
  const leadIds = idsOf("lead")
  if (leadIds.length > 0) {
    const { resolveLeadVisibility, leadRowInScope } = await import("@/lib/auth/lead-visibility")
    const lv = await resolveLeadVisibility(svc as never, { userId: ctx.agentUserId, userType: reach.userType, platformRole: null, brokerageId: ctx.brokerageId })
    if (!lv.allowed && lv.status === "unresolved") return refusal
    if (lv.allowed) {
      const { data, error } = await svc.from("leads").select("id, brokerage_id, agent_id").eq("brokerage_id", ctx.brokerageId).in("id", leadIds)
      if (error) return refusal
      for (const l of (data ?? []) as Array<{ id: string; brokerage_id: string | null; agent_id: string | null }>) if (leadRowInScope(lv.scope, l)) leadsInReach.add(l.id)
    }
  }
  const { agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const agentInReach = (agentId: string | null) => !!agentId && agentWorkInListScope(reach.scope, { brokerageId: ctx.brokerageId, agentId })
  // OC-5 (wave 159 resume): a coordinator / human ISA (scope kind "assigned") also hears an item about a listing or deal
  // ASSIGNED to them, judged by the record's id; a contact the same way through mayTalkAbout (which takes the contact's id).
  const assignedRecord = (kind: "listing" | "deal", id: string) =>
    reach.scope.kind === "assigned" && agentWorkInListScope(reach.scope, { brokerageId: ctx.brokerageId, record: { kind, id } })
  return {
    ok: true,
    admits: (s) => {
      if (!s || !s.id) return false
      if (s.type === "lead") return leadsInReach.has(s.id)
      // An agents.id: in the speaker's roster of THIS tenant (scope.agentIds holds only this tenant's agents) and in reach.
      if (s.type === "agent") return reach.scope.agentIds.includes(s.id) && agentInReach(s.id)
      if (s.type !== "contact" && s.type !== "listing" && s.type !== "transaction") return false
      const key = `${s.type}:${s.id}`
      if (!agentOf.has(key)) return false
      const agentId = agentOf.get(key) ?? null
      if (s.type === "contact") return reach.mayTalkAbout({ agent_id: agentId, id: s.id })
      return assignedRecord(s.type === "transaction" ? "deal" : "listing", s.id) || agentInReach(agentId)
    },
  }
}

/**
 * Route a team-coordination command to its kernel backend. Read-only commands compose a spoken
 * answer; ACTING commands delegate to backends that enforce their own compliance gate (the
 * proposal→approval gate re-checks consent — nothing here sends autonomously). Throws on an
 * unknown name (callers gate on isTeamCommand).
 *
 * CUSTOM-TEAMMATE ATTRIBUTION: when the command lands squarely in one manager's domain
 * (TEAM_COMMAND_MANAGER) and the tenant has chartered an ACTIVE custom teammate on that
 * manager (tenant_ai_teammates), the answer comes back in the teammate's name — the tenant
 * hears "Maya, your Luxury Listings Concierge, on it", not a generic bench. Attribution is
 * presentation only: routing, gates, and backends are untouched, and it degrades to the
 * plain answer on any lookup failure.
 */
export async function dispatchTeamCommand(
  name: string,
  params: Record<string, unknown>,
  ctx: TeamCommandCtx,
  client?: Svc,
): Promise<TeamCommandResult> {
  const svc = client ?? createServiceClient()
  const routed = await routeTeamCommand(name, params, ctx, svc)
  const { TEAM_COMMAND_MANAGER, formatTeammateAttribution } = await import("@/lib/kernel/ai-teammates")
  // WAVE 155 (lane 155R7): ONE owner per call — the command's fixed owner, else the registry's per-call resolver over the
  // fact the case resolved (a value outside MANAGERS fails closed to null). Refusals carry it too: who would have acted.
  const result: TeamCommandResult = { ...routed, ownerManager: TEAM_COMMAND_MANAGER[name] ?? voiceToolOwnerForCall(name, { manager: routed.ownerManager ?? null }, MANAGERS) }
  if (!result.ok) return result

  const managerKey = TEAM_COMMAND_MANAGER[name]
  if (!managerKey) return result
  try {
    const { data: tm } = await svc
      .from("tenant_ai_teammates")
      .select("id, name, role_title, base_manager_key")
      .eq("brokerage_id", ctx.brokerageId)
      .eq("status", "active")
      .eq("base_manager_key", managerKey)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle()
    if (!tm) return result
    return {
      ...result,
      spoken: formatTeammateAttribution({ name: (tm as any).name, roleTitle: (tm as any).role_title }, result.spoken),
      data: {
        ...(result.data ?? {}),
        teammate: { id: (tm as any).id, name: (tm as any).name, roleTitle: (tm as any).role_title, baseManagerKey: (tm as any).base_manager_key },
      },
    }
  } catch {
    return result // attribution is additive — never breaks the answer
  }
}

async function routeTeamCommand(
  name: string,
  params: Record<string, unknown>,
  ctx: TeamCommandCtx,
  svc: Svc,
): Promise<TeamCommandResult> {
  switch (name) {
    case "team_query": {
      // WAVE 159 (lane 159A0b — tool-call row team_query :729, handed over by 159A3). "What do you know about the Hendersons?"
      // answered the whole dossier for ANY contact of the tenant whose name matched — a colleague's client, another office's —
      // to any seat. Now the name is matched only among the contacts the speaker reaches (speakerReach, the ONE list rule), and
      // the talent-pipeline line is spoken only to a tenant-wide seat. A refused read refuses.
      const { speakerReach } = await import("@/lib/kernel/voice-delegation")
      const reach = await speakerReach(svc, ctx)
      if (!reach.ok) return { ok: false, spoken: reach.spoken }
      const { runTeamQuery } = await import("@/lib/kernel/team-query")
      const r = await runTeamQuery(ctx.brokerageId, String(params.person_query ?? params.query ?? ""), { admit: (c) => reach.mayTalkAbout(c), recruits: reach.scope.kind === "tenant" }, svc)
      return { ok: true, spoken: r.spoken, data: { contactId: r.contactId, contactName: r.contactName, contributions: r.contributions } }
    }
    case "area_query": {
      // WAVE 159 (lane 159A0b — tool-call row area_query :730): FALSE POSITIVE, kept as is. Every read is pinned to the session
      // tenant (lib/kernel/area-query.ts :64/:70/:94) and the answer is three COUNTS — the brokerage's own advertised listings in a
      // city, their reels, its live ad campaigns there — what any agent quotes a seller (the module's purpose). No person, deal,
      // amount, id or record leaves it; the address only resolves a city name.
      const { runAreaQuery } = await import("@/lib/kernel/area-query")
      const r = await runAreaQuery(ctx.brokerageId, String(params.area_query ?? params.query ?? ""), svc)
      return { ok: true, spoken: r.spoken, data: { area: r.area, contributions: r.contributions } }
    }
    case "morning_standup": {
      const { runMorningStandup } = await import("@/lib/kernel/morning-standup")
      const r = await runMorningStandup(ctx.brokerageId, ctx.agentUserId, { firstName: ctx.firstName ?? null }, svc)
      return { ok: true, spoken: r.spoken, data: { items: r.items } }
    }
    case "quarterly_review": {
      // THE QBR SPOKEN TWIN — the same loader the Command Center card uses
      // (keep-one), principal-gated exactly like the dashboard action.
      // user_type, never legacy users.role — PRINCIPAL_ROLES is user_type vocabulary.
      const { data: me } = await svc.from("users").select("user_type").eq("id", ctx.agentUserId).maybeSingle()
      const { isTenancyPrincipal } = await import("@/lib/kernel/tenancy-principal")
      const principal = await isTenancyPrincipal(svc, {
        userId: ctx.agentUserId, brokerageId: ctx.brokerageId, role: String((me as any)?.user_type ?? ""),
      })
      if (!principal) {
        return { ok: false, spoken: "The quarterly review is for the account principal — ask your broker or team lead to pull it up." }
      }
      const { loadQuarterlyReview } = await import("@/lib/intelligence/quarterly-review-loader")
      const { review, pulse } = await loadQuarterlyReview(svc, ctx.brokerageId)
      const spoken = [
        `${review.headline}.`,
        review.outcomes[0] ?? null,
        review.trust[0] ?? null,
        review.gaps[0] ? `One thing sitting unused: ${review.gaps[0]}` : null,
        review.nextMoves[0] ? `Next move: ${review.nextMoves[0]}` : null,
        pulse[0] ? `And ${pulse[0].name} could use a hand — ${pulse[0].reasons[0]}.` : null,
      ].filter(Boolean).join(" ")
      return { ok: true, spoken, data: { review, pulse } }
    }
    case "ask_guidance": {
      // "Hey team, how do I set up my voice twin?" — the on-demand educator:
      // answered NOW from the published curriculum (grounded, never invented
      // steps), and the question feeds the gap miner so a missing lesson gets
      // authored — someone is always there helping, and the library learns.
      const question = String(params.question ?? params.query ?? "").trim()
      if (question.length < 5) return { ok: false, spoken: "What would you like a hand with? Ask me how anything here works." }
      const { answerAgentQuestion } = await import("@/lib/education/agent-guide")
      const r = await answerAgentQuestion(svc, { brokerageId: ctx.brokerageId, userId: ctx.agentUserId, question })
      return {
        ok: true,
        spoken: r.spoken,
        data: { matches: r.matches.map((m) => ({ moduleId: m.moduleId, title: m.title, href: `/academy/module/${m.moduleId}` })), gapLogged: r.gapLogged },
      }
    }

    // ── Acting verbs — the team DOES what you say (each backend enforces its own gate) ──
    case "standup_action": {
      // "Knock out number two" — re-derive the stand-up live and act on item N through its rail
      // (approval → the gate as the agent; reengage → follow-up; fire → never auto-resolved).
      const ordinal = Number(params.ordinal ?? 0)
      if (!ordinal) return { ok: false, spoken: "Which one — number one, two, or three? Say the rank and I'll knock it out." }
      const { runStandupAction } = await import("@/lib/kernel/standup-action")
      const r = await runStandupAction({ brokerageId: ctx.brokerageId, agentUserId: ctx.agentUserId, ordinal, firstName: ctx.firstName ?? null }, svc)
      return { ok: r.ok, spoken: r.spoken, data: { ordinal, actedKind: r.actedKind ?? null, entityId: r.entityId ?? null }, ownerManager: r.manager ?? null }
    }
    case "voice_followup": {
      // "Send the Hendersons a follow-up" — propose→approve AS the agent through the SAME gate
      // (consent re-checked). Nothing sends until approved; dictation is carried verbatim.
      const resolved = await resolveContactId(params, ctx, svc)
      if (!resolved.contactId) return { ok: false, spoken: resolved.spoken ?? "Who is that for?" }
      const dictation = params.dictation ? String(params.dictation) : null
      const { voiceFollowUp } = await import("@/lib/kernel/voice-delegation")
      const r = await voiceFollowUp({ brokerageId: ctx.brokerageId, agentUserId: ctx.agentUserId, contactId: resolved.contactId, dictation }, svc)
      return { ok: r.ok, spoken: r.spoken, data: { contactId: resolved.contactId, messageId: r.messageId ?? null } }
    }
    case "start_marketing": {
      // "Start marketing for them" — enroll in the best active sequence; each step clears its gate.
      const resolved = await resolveContactId(params, ctx, svc)
      if (!resolved.contactId) return { ok: false, spoken: resolved.spoken ?? "Who is that for?" }
      const { voiceStartMarketing } = await import("@/lib/kernel/voice-delegation")
      const r = await voiceStartMarketing({ brokerageId: ctx.brokerageId, agentUserId: ctx.agentUserId, contactId: resolved.contactId }, svc)
      return { ok: r.ok, spoken: r.spoken, data: { contactId: resolved.contactId, enrollmentId: r.enrollmentId ?? null } }
    }
    case "cut_promo": {
      // "Cut a promo reel for 44 Birch" — manual trigger on the canonical Remotion + D-ID rail
      // (Fair Housing pre-flight, cooldown debounce, social drafts still human-approved).
      const addressQuery = String(params.address_query ?? params.query ?? "").trim()
      if (!addressQuery) return { ok: false, spoken: "Which listing? Give me the street number and name and I'll cut the reel." }
      const { voiceCutPromo } = await import("@/lib/kernel/voice-delegation")
      const r = await voiceCutPromo({ brokerageId: ctx.brokerageId, agentUserId: ctx.agentUserId, addressQuery }, svc)
      return { ok: r.ok, spoken: r.spoken, data: { addressQuery } }
    }

    case "kernel_proposals": {
      // "Hey team, any proposals waiting on me?" — the document kernel's open
      // amber proposals, numbered so the agent can resolve by rank.
      // WAVE 159 (lane 159A0b): only the proposals on deals the speaker works (proposalsForSpeaker).
      const listed = await proposalsForSpeaker(ctx, svc)
      if (!listed.ok) return { ok: false, spoken: listed.spoken }
      const proposals = listed.proposals
      if (proposals.length === 0) {
        return { ok: true, spoken: "Nothing's waiting on you — the deal files are clean.", data: { count: 0 } }
      }
      const lines = proposals.map((p, i) => {
        const where = p.address ? ` on ${p.address}` : ""
        if (p.signalType === "deadline_conflict_finding") {
          const t = String(p.payload.deadline_type ?? "deadline").replace(/_/g, " ")
          return p.payload.current_date
            ? `Number ${i + 1}: the paperwork${where} says the ${t} is ${p.payload.proposed_date}, but ${p.payload.current_date} is tracked.`
            : `Number ${i + 1}: the paperwork${where} supports a ${t} of ${p.payload.proposed_date} — say approve to track it.`
        }
        if (p.signalType === "stage_advance_candidate") {
          return `Number ${i + 1}: the deal${where} looks ready to move to ${String(p.payload.to_stage ?? "").replace(/_/g, " ")}.`
        }
        return `Number ${i + 1}: an earned-autonomy grant on ${String(p.payload.deadline_type ?? "a deadline").replace(/_/g, " ")} dates — that one's for the broker on the dashboard.`
      })
      return {
        ok: true,
        spoken: `${proposals.length} ${proposals.length === 1 ? "proposal is" : "proposals are"} waiting. ${lines.join(" ")} Say "approve number one" or "decline number two".`,
        data: { count: proposals.length, proposals: proposals.map((p) => ({ signalId: p.signalId, type: p.signalType })) },
      }
    }
    case "kernel_resolve": {
      // "Approve number two" — re-list LIVE (never a stale rank) and resolve
      // through the SAME cores the feed buttons use. Ratchet grants refuse by
      // voice — standing autonomy is broker policy, decided on the dashboard.
      const ordinal = Number(params.ordinal ?? 0)
      const decision = String(params.decision ?? "").toLowerCase()
      if (!ordinal || (decision !== "approve" && decision !== "decline")) {
        return { ok: false, spoken: "Which one, and which way? Say something like: approve number one." }
      }
      // WAVE 159 (lane 159A0b): the rank is read from the SAME speaker-scoped list kernel_proposals spoke, and the deal desk
      // (lib/transactions/role-guard.ts decideDealDesk — the rule the click path asks) decides the target's deal BEFORE any core
      // writes. A seat that may not write (the compliance officer's tenant-wide read) resolves nothing.
      const listed = await proposalsForSpeaker(ctx, svc)
      if (!listed.ok) return { ok: false, spoken: listed.spoken }
      if (!listed.canWrite) return { ok: false, spoken: "You can hear what's waiting, but deciding a proposal is for the deal's team or its broker — not a review seat." }
      const proposals = listed.proposals
      const target = proposals[ordinal - 1]
      if (!target) return { ok: false, spoken: proposals.length === 0 ? "Nothing's waiting on you right now." : `There ${proposals.length === 1 ? "is only one proposal" : `are only ${proposals.length}`} open — say the rank again.` }
      const targetDeal = target.payload?.transaction_id ? String(target.payload.transaction_id) : null
      if (targetDeal) {
        const { decideDealDesk } = await import("@/lib/transactions/role-guard")
        const desk = await decideDealDesk({ userId: ctx.agentUserId, role: String(listed.userType ?? ""), brokerageId: ctx.brokerageId, transactionId: targetDeal })
        if (!desk.allowed) return { ok: false, spoken: "That deal isn't on your desk, so I won't decide it — ask the deal's agent or their broker." }
      }
      const { resolveDeadlineConflictCore, approveStageAdvanceCore, dismissStageCandidateCore } = await import("@/lib/documents/kernel-review-core")
      const actor = { userId: ctx.agentUserId, brokerageId: ctx.brokerageId }
      if (target.signalType === "deadline_conflict_finding") {
        const r = await resolveDeadlineConflictCore(svc, actor, { signalId: target.signalId, adopt: decision === "approve" })
        return { ok: r.ok, spoken: r.ok ? `Done. ${r.message}` : r.error ?? "That one wouldn't resolve.", data: { signalId: target.signalId } }
      }
      if (target.signalType === "stage_advance_candidate") {
        const r = decision === "approve"
          ? await approveStageAdvanceCore(svc, actor, { signalId: target.signalId })
          : await dismissStageCandidateCore(svc, actor, { signalId: target.signalId })
        const blocked = !r.ok && "blockers" in r && Array.isArray((r as any).blockers) && (r as any).blockers.length > 0
        return {
          ok: r.ok,
          spoken: r.ok ? `Done. ${r.message}` : blocked ? `The engine blocked it: ${(r as any).blockers.join("; ")}. It stays open until that's fixed.` : (r.error ?? "That one wouldn't resolve."),
          data: { signalId: target.signalId },
        }
      }
      return { ok: false, spoken: "That one's an earned-autonomy grant — the broker decides those on the Command Center, not by voice." }
    }

    case "accept_offer": {
      // "Accept the Hendersons' offer" / "accept the offer on 44 Birch" — the spoken deal decision.
      // WAVE 159 (159A3, R-11): this lane (the text command bar and the assistant's free-text run_team_command) only READS
      // BACK the exact offer — it holds no spoken confirmation, so it never records and never changes the offer. The decision
      // is recorded only through the tool boundary's hold (app/api/agent-assistant/tool-call/route.ts governSpokenConfirm), and
      // the acceptance itself stays the compliance-bridge Accept click (lib/voice/deal-decision.ts header).
      const { voiceAcceptOffer } = await import("@/lib/voice/deal-decision")
      const r = await voiceAcceptOffer({
        brokerageId: ctx.brokerageId,
        actorUserId: ctx.agentUserId,
        offerId: params.offer_id ? String(params.offer_id) : null,
        query: String(params.query ?? params.person_query ?? params.address_query ?? "").trim() || null,
      }, svc)
      return { ok: r.ok, spoken: r.spoken, data: r.data }
    }

    // ── The rest of the deal-decision family — read-back only on this lane, exactly like accept above (wave 159 R-11);
    //    the recorded decision comes only through the tool boundary's hold, the transition only from its human click. ──
    case "reject_offer": {
      const { voiceRejectOffer } = await import("@/lib/voice/deal-decision")
      const r = await voiceRejectOffer({
        brokerageId: ctx.brokerageId,
        actorUserId: ctx.agentUserId,
        offerId: params.offer_id ? String(params.offer_id) : null,
        query: String(params.query ?? params.person_query ?? params.address_query ?? "").trim() || null,
        reason: params.reason ? String(params.reason) : null,
      }, svc)
      return { ok: r.ok, spoken: r.spoken, data: r.data }
    }
    case "counter_offer": {
      const { voiceCounterOffer } = await import("@/lib/voice/deal-decision")
      const { parseSpokenPrice } = await import("@/lib/voice/spoken-values")
      const counterPrice = params.counter_price != null
        ? parseSpokenPrice(params.counter_price as string | number)
        : params.price != null ? parseSpokenPrice(params.price as string | number) : null
      const r = await voiceCounterOffer({
        brokerageId: ctx.brokerageId,
        actorUserId: ctx.agentUserId,
        offerId: params.offer_id ? String(params.offer_id) : null,
        query: String(params.query ?? params.person_query ?? params.address_query ?? "").trim() || null,
        counterPrice,
        notes: params.notes ? String(params.notes) : null,
      }, svc)
      return { ok: r.ok, spoken: r.spoken, data: r.data }
    }
    case "withdraw_offer": {
      const { voiceWithdrawOffer } = await import("@/lib/voice/deal-decision")
      const r = await voiceWithdrawOffer({
        brokerageId: ctx.brokerageId,
        actorUserId: ctx.agentUserId,
        offerId: params.offer_id ? String(params.offer_id) : null,
        query: String(params.query ?? params.person_query ?? params.address_query ?? "").trim() || null,
        reason: params.reason ? String(params.reason) : null,
      }, svc)
      return { ok: r.ok, spoken: r.spoken, data: r.data }
    }

    case "stage_showing": {
      // "Schedule a showing for Maria at 44 Birch on Saturday at 2" — the canonical
      // BBA-gated requestShowing via its sessionless-caller overload; ownership +
      // tenant checks in the backend, the NAR BBA gate inside the action, fails closed.
      const { voiceRequestShowing } = await import("@/lib/voice/showing-request")
      const r = await voiceRequestShowing({
        brokerageId: ctx.brokerageId,
        actorUserId: ctx.agentUserId,
        contactId: params.contact_id ? String(params.contact_id) : null,
        personQuery: String(params.person_query ?? params.query ?? "").trim() || null,
        propertyAddress: String(params.address_query ?? params.property_address ?? "").trim() || null,
        listingId: params.listing_id ? String(params.listing_id) : null,
        dateText: params.date_text ? String(params.date_text) : params.date ? String(params.date) : null,
        timeText: params.time_text ? String(params.time_text) : params.time ? String(params.time) : null,
        notes: params.notes ? String(params.notes) : null,
      }, svc)
      return { ok: r.ok, spoken: r.spoken, data: r.data }
    }

    // ── Round 36 broker lane (corrected round 37) — principal/manager-gated
    //    backends; each re-checks its role guard server-side AND the canonical
    //    function re-runs its own gate. ──
    case "convert_lead": {
      // LEADS POLICY (round 33 + 37): brokerage principals + platform only —
      // never agent-speakable. NOT a raw→lead door (raw records move only via
      // the automatic pipeline): this converts an already-QUALIFIED lead to a
      // contact through Engine 2, whose gate refuses unqualified leads.
      const { voiceConvertLead } = await import("@/lib/voice/broker-commands")
      const r = await voiceConvertLead({
        brokerageId: ctx.brokerageId,
        actorUserId: ctx.agentUserId,
        leadId: params.lead_id ? String(params.lead_id) : null,
        nameQuery: String(params.name_query ?? params.person_query ?? params.query ?? "").trim() || null,
      }, svc)
      return { ok: r.ok, spoken: r.spoken, data: r.data }
    }
    case "reassign_contact": {
      const { voiceReassignContact } = await import("@/lib/voice/broker-commands")
      const r = await voiceReassignContact({
        brokerageId: ctx.brokerageId,
        actorUserId: ctx.agentUserId,
        contactId: params.contact_id ? String(params.contact_id) : null,
        personQuery: String(params.person_query ?? params.query ?? "").trim() || null,
        toAgentId: params.to_agent_id ? String(params.to_agent_id) : null,
        toAgentQuery: String(params.to_agent_query ?? params.to_agent ?? "").trim() || null,
      }, svc)
      return { ok: r.ok, spoken: r.spoken, data: r.data }
    }
    case "broadcast_announcement": {
      // IN-APP ONLY by construction — the canonical action writes notifications rows
      // (channel "in_app") and never touches email/SMS; no egress from this lane.
      const { voiceBroadcastAnnouncement } = await import("@/lib/voice/broker-commands")
      const r = await voiceBroadcastAnnouncement({
        brokerageId: ctx.brokerageId,
        actorUserId: ctx.agentUserId,
        message: String(params.message ?? params.body ?? "").trim() || null,
        subject: params.subject ? String(params.subject) : null,
        priority: params.priority === "high" || params.priority === "low" ? params.priority : null,
      }, svc)
      return { ok: r.ok, spoken: r.spoken, data: r.data }
    }

    case "find_properties": {
      // "Find the Hendersons a 3-bed under 500k in Austin" — resolve the buyer, run the natural-language
      // match (our inventory + RentCast/IDX, Fair-Housing-sanitized in the explanation layer), read back
      // the top matches. Read-only — no outbound, no listing data persisted for external results.
      const resolved = await resolveContactId(params, ctx, svc)
      if (!resolved.contactId) return { ok: false, spoken: resolved.spoken ?? "Who's the search for? Give me the buyer's name." }
      const query = String(params.query ?? params.search ?? params.criteria ?? params.naturalLanguageQuery ?? "").trim()
      if (query.length < 5) return { ok: false, spoken: "What are they looking for? Tell me beds, baths, price range, and the area." }
      const { searchPropertiesCore } = await import("@/lib/buyer-search/search-engine")
      const r: any = await searchPropertiesCore({ contactId: resolved.contactId, brokerageId: ctx.brokerageId, naturalLanguageQuery: query, options: { limit: 5, logSignals: true } })
      if (!r.success) return { ok: false, spoken: "I couldn't run that search — try rephrasing the criteria." }
      const results: any[] = r.results ?? []
      if (results.length === 0) return { ok: true, spoken: "Nothing matches those criteria in our inventory or the market right now. Want to widen the search?", data: { count: 0 } }
      const top = results[0]
      const spoken = `I found ${results.length} ${results.length === 1 ? "match" : "matches"}. The top one is a ${top.bedrooms}-bed, ${top.bathrooms}-bath in ${top.city} at ${formatSpokenPrice(top.price)}.${top.headline ? ` ${top.headline}` : ""} Want the rest?`
      return { ok: true, spoken, data: { count: results.length, contactId: resolved.contactId, top: { listing_id: top.listing_id ?? null, city: top.city, price: top.price, source: top.source ?? "platform" } } }
    }

    // ── Wave 138E — THE WHOLE TEAM, 24/7 (lib/voice-admin/assistant-reach.ts). broker_objective and run_skill commit the
    //    BROKERAGE, so each re-checks the tenant-admin roster here (the run_team_command bridge reaches these without the
    //    registry's own authority row) and fails closed when the role cannot be read. manager_status is a READ, cut to the
    //    speaker's reach since wave 159 (OC-8), and fails closed the same way when the reach cannot be read. ──
    case "manager_status": {
      // WAVE 159 (lane 159A0b — owner ruling OC-8): open to every voice seat, CUT to the speaker's reach (boardSubjectJudge).
      // This lane's earlier default (tenantAdminRefusal — a seat without tenant-wide reach lost the board) is REVERSED.
      const { speakerReach } = await import("@/lib/kernel/voice-delegation")
      const reach = await speakerReach(svc, ctx)
      if (!reach.ok) return { ok: false, spoken: reach.spoken }
      if (reach.scope.kind === "none") return { ok: false, spoken: "The team's board shows the managers' work on the people and deals you oversee, and your seat oversees none — so there's nothing I can read you." }
      const manager = params.manager ? matchManagerInText(String(params.manager)) : null
      if (params.manager && !manager) return { ok: false, spoken: `I don't have a manager called "${String(params.manager)}". Try the ISA, the listing concierge, the ads manager, finance or compliance.` }
      const wholeTenant = reach.scope.kind === "tenant"
      const { pendingDelegationsFor, delegationSubjectOf } = await import("@/lib/kernel/manager-delegation")
      const refused: string[] = []
      // A scoped reader's items are a slice of the tenant's, so it reads a wider window before cutting it to their reach.
      const pend = await pendingDelegationsFor(ctx.brokerageId, { assignedManager: manager, limit: wholeTenant ? 50 : 200 }, svc)
      if (pend.readRefused) refused.push(`open delegations: ${pend.readRefused}`)
      let pending = pend.pending, attention = pend.attention
      const { loadManagerActivity } = await import("@/lib/kernel/manager-activity")
      let activity = manager
        ? (await loadManagerActivity(ctx.brokerageId, 60, svc, (source, message) => refused.push(`${source}: ${message}`))).filter((a) => a.managerKey === manager)
        : []
      if (!wholeTenant) {
        const judge = await boardSubjectJudge(ctx, svc, reach, [...pending.map((d) => delegationSubjectOf(d.input_entities as Record<string, unknown> | null)), ...activity.map((a) => a.subject)])
        if (!judge.ok) return { ok: false, spoken: judge.spoken }
        const mine = (d: { input_entities: unknown }) => judge.admits(delegationSubjectOf(d.input_entities as Record<string, unknown> | null))
        pending = pending.filter(mine)
        attention = attention.filter(mine)
        activity = activity.filter((a) => judge.admits(a.subject))
      }
      const scopeData = { scope: reach.scope.kind }
      if (!manager) {
        // The whole bench answers with its DOORS too: per manager, what the asker may speak / ask / request, and
        // any manager the assistant cannot command (with its named reason) — the reach matrix, live on the surface.
        const matrix = assistantReachMatrix()
        const doors = matrix.map((r) => ({ manager: r.manager, speak: r.speak.length, tools: r.tools.length, skills: r.skills.length, exempt: r.exempt }))
        return { ok: true, spoken: composeTeamStatus(pending, refused), data: { ...scopeData, open: pending.length, attention: attention.length, refused, doors, gaps: reachGaps(matrix) } }
      }
      return {
        ok: true,
        spoken: composeManagerStatus(manager, pending, activity, refused),
        data: { ...scopeData, manager, open: pending.length, attention: attention.length, recent: activity.slice(0, 5), refused },
      }
    }
    case "broker_objective": {
      // The SAME kernel path as the Missions card (app/actions/missions.ts submitBrokerObjectiveAction): an
      // objective commits the brokerage, so the admin roster only; nothing runs until a human approves.
      const refusedRole = await tenantAdminRefusal(ctx, svc, "a brokerage objective", "commit")
      if (refusedRole) return { ok: false, spoken: refusedRole }
      const text = String(params.text ?? params.objective ?? "").trim()
      if (text.length < 8) return { ok: false, spoken: "What's the objective? For example: grow listings 10% in one of your territories under a monthly cap." }
      const { submitBrokerObjective } = await import("@/lib/kernel/broker-objectives")
      const r = await submitBrokerObjective({ brokerageId: ctx.brokerageId, text, actorUserId: ctx.agentUserId }, svc)
      if (!r.ok) return { ok: false, spoken: r.examples?.length ? `${r.reason} Try: ${r.examples.slice(0, 2).join(" · ")}` : r.reason }
      const o = r.outcome
      const spoken = o.kind === "investigation"
        ? `${o.report.headline}${o.report.causes[0] ? ` Top cause: ${o.report.causes[0].label}.` : ""}`
        : o.kind === "directive"
          ? (o.proposal.projection ? "I drafted a proposal — it waits for your approval on the Missions card." : `No proposal fits: ${o.proposal.reason}`)
          : `I split it into ${o.children.length} proposed child mission${o.children.length === 1 ? "" : "s"} across the managers — approve them on the Missions card.${o.refused.length ? ` ${o.refused.length} part(s) were refused.` : ""}`
      return { ok: true, spoken, data: { kind: o.kind, missionId: o.mission.id }, ownerManager: o.mission.owner_manager }
    }
    case "run_skill": {
      // REQUEST a skill through the ONE run path (runSkill — entitlement, metering, the owner's authority rung,
      // withActionLedger, a delegation per capability a human accepts). Tenant admin, like runSkillForTenant.
      const refusedRole = await tenantAdminRefusal(ctx, svc, "a skill request", "commit")
      if (refusedRole) return { ok: false, spoken: refusedRole }
      const skill = skillNameFromSpeech(String(params.skill ?? params.name ?? ""))
      if (!skill) return { ok: false, spoken: "Which skill? Say \"run skill\" and its name." }
      const { resolveRunnableSkill, runSkill } = await import("@/lib/kernel/skill-marketplace")
      const resolved = await resolveRunnableSkill(ctx.brokerageId, skill, svc)
      if (!resolved.ok) return { ok: false, spoken: `I can't run ${skill.replace(/_/g, " ")} here (${resolved.reason.replace(/_/g, " ")}).` }
      const voiceRefusal = assistantSkillRefusal(resolved.declaration)
      if (voiceRefusal) return { ok: false, spoken: `I won't request ${skill.replace(/_/g, " ")} by voice: ${voiceRefusal}.` }
      const inputs = params.inputs && typeof params.inputs === "object" && !Array.isArray(params.inputs) ? params.inputs as Record<string, unknown> : {}
      const objective = String(params.objective ?? "").trim() || `requested through the assistant: ${skill.replace(/_/g, " ")}`
      const r = await runSkill({ brokerageId: ctx.brokerageId, skill, requestingManager: assistantRequestingManager(resolved.declaration.manager_owner), inputs, objective }, svc)
      if (!r.ok) {
        return { ok: false, spoken: r.reason === "inputs_invalid" ? `That skill needs more: ${(r.errors ?? []).slice(0, 3).join("; ")}.` : `The request was refused: ${r.reason.replace(/_/g, " ")}.`, data: { reason: r.reason, errors: r.errors ?? [] }, ownerManager: resolved.declaration.manager_owner }
      }
      return { ok: true, spoken: `Asked ${resolved.declaration.manager_owner.replace(/_/g, " ")} to run ${skill.replace(/_/g, " ")} — ${r.delegationIds.length} request${r.delegationIds.length === 1 ? "" : "s"} wait for acceptance on the Missions card.`, data: { skill: r.skill, delegationIds: r.delegationIds, costUsd: r.costUsd }, ownerManager: resolved.declaration.manager_owner }
    }

    default:
      throw new Error(`Unknown team command: ${name}`)
  }
}
