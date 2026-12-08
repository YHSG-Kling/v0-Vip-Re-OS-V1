/**
 * POST /api/agent-assistant/tool-call
 *
 * Webhook endpoint that ElevenLabs Conv AI calls when the assistant invokes
 * a tool. Each tool maps to a kernel-OS-validated CRM operation.
 *
 * Auth: ElevenLabs sends `x-elevenlabs-tool-secret` header (configured per
 *   tool when we provision the agent in lib/elevenlabs/conv-ai.ts).
 *   We validate it against AGENT_ASSISTANT_TOOL_SECRET on our side. Constant-
 *   time compare to avoid timing leaks.
 *
 * Attribution: ElevenLabs forwards the conversation_id with every call. We
 *   look it up against agent_assistant_sessions to find the user, brokerage,
 *   and agent — EXACTLY ONE open row bound to that id, or the call is refused.
 *   The id is bound by the session's own signed-in owner (PATCH
 *   /api/agent-assistant/session, called from the overlay's onConnect); this
 *   route never guesses an owner (wave 159, lane 159A3).
 *
 * Audit: every call (success or failure) is logged to
 *   agent_assistant_tool_calls so brokers can audit "what did the AI do?".
 *   Since wave 152 (lane 152I) that includes every REFUSAL (a `deny` decision with
 *   its stage) and every row carries `tool_output.governance` — the decision
 *   (allow / deny / rewrite / hold), the typed instruction, and the hold it
 *   created or released (see "THE ARBITER AT THE TOOL BOUNDARY" below).
 *
 * Tools (v1):
 *   - lookup_contact(query)
 *   - get_today_schedule()
 *   - get_contact_details(contact_id)
 *   - log_activity(contact_id, activity_type, notes)
 *   - create_task(title, due_date?, contact_id?)
 *   - send_portal_message(contact_id, body) — kernel-validated
 */

import "server-only"
import { type NextRequest, NextResponse } from "next/server"
import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { createServiceClient } from "@/lib/supabase/service"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { isPlatformStaffIdentity } from "@/lib/auth/resolve-user-role"
import { CONTACT_STATUSES, canonicalContactStatus } from "@/lib/contact-promotion/qualification"
import type { ComplianceGate } from "@/lib/voice/tool-registry"
import type { AgentWorkListScope } from "@/lib/auth/agent-work-oversight"
import type { DealDecisionConfirmation, DealDecisionHoldSubject } from "@/lib/voice/deal-decision"
import { storedImpact } from "@/lib/finance/commission-leak-policy"
import { projectionBasisFromDiagnostics, projectionNoteFromDiagnostics } from "@/lib/lifetime-customer-npv/current"

export const runtime = "nodejs"

interface ToolCallBody {
  conversation_id?: string
  tool_name?: string
  parameters?: Record<string, unknown>
  // ElevenLabs sometimes wraps the tool name in different fields depending
  // on the exact tool config — accept variants.
  tool?: string
  args?: Record<string, unknown>
}

// TOMBSTONE (wave 159, lane 159A3): SESSION_ATTRIBUTION_WINDOW_MS bounded the age of the recency fallback removed below.
// SURVIVOR: the bound conversation id (app/api/agent-assistant/session/route.ts PATCH, `conversationId`).

type SessionRow = {
  id: string
  brokerage_id: string
  agent_id: string | null
  user_id: string
  conversation_id: string | null
  tool_call_count: number | null
}

export async function POST(request: NextRequest) {
  const start = Date.now()

  // ── Auth ───────────────────────────────────────────────────────────────
  const expected = process.env.AGENT_ASSISTANT_TOOL_SECRET ?? ""
  const provided = request.headers.get("x-elevenlabs-tool-secret") ?? ""
  if (!expected || !secretMatches(expected, provided)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  // ── Parse body ─────────────────────────────────────────────────────────
  const body = (await request.json().catch(() => null)) as ToolCallBody | null
  if (!body) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 })
  }
  const toolName = body.tool_name ?? body.tool
  const params = body.parameters ?? body.args ?? {}
  const conversationId = body.conversation_id ?? null

  if (!toolName) {
    return NextResponse.json({ error: "tool_name required" }, { status: 400 })
  }

  const supabase = createServiceClient()

  // ── Resolve session ────────────────────────────────────────────────────
  // WAVE 159 (lane 159A3, audit §7.1 item 12 — the possibly cross-tenant by-id read). Attribution is EXACTLY ONE open
  // agent_assistant_sessions row whose conversation_id is the one this call carries. The id was bound to the row by the
  // row's own signed-in owner (app/api/agent-assistant/session/route.ts PATCH, from the overlay's onConnect), so the user,
  // the tenant and the agent below all come from that owner's authenticated session — never from this webhook's body.
  // FAIL CLOSED: a refused read, no row, two rows (a conversation id is never shared — two holders is ambiguity, not a
  // choice), or an ended row is a refusal.
  // TOMBSTONE (wave 159, lane 159A3): a miss here used to fall back to "the most recent unattributed open session" — a
  // read with NO tenant and NO user predicate, `.is("conversation_id", null).is("ended_at", null).gte("started_at", <15
  // minutes ago>).order("started_at").limit(1)` — and STAMPED the caller's conversation id onto whatever it found. Two
  // people opening the assistant inside the window raced: the first tool call of brokerage B's conversation could take
  // brokerage A's session, and every later call then ran as A's user, on A's tenant, against whatever contact the model
  // named (a follow-up proposed and sent under the wrong identity). SURVIVOR: the authenticated bind —
  // app/api/agent-assistant/session/route.ts PATCH `{ sessionId, conversationId }`, called from
  // app/components/features/agent-assistant/voice-assistant-overlay.tsx onConnect. A call that arrives before the bind
  // lands is refused with "re-open the assistant", never attributed by guess.
  if (!conversationId || typeof conversationId !== "string") {
    return jsonToolError("Session not found — try ending and re-opening the assistant.")
  }
  const { data: sessionRows, error: sessionErr } = await supabase
    .from("agent_assistant_sessions")
    .select("id, brokerage_id, agent_id, user_id, conversation_id, tool_call_count, ended_at")
    .eq("conversation_id", conversationId)
    .limit(2)
  if (sessionErr) {
    return jsonToolError("I couldn't read your assistant session, so I won't act — try again in a moment.")
  }
  const sessionCandidates = (sessionRows ?? []) as Array<SessionRow & { ended_at: string | null }>
  if (sessionCandidates.length !== 1 || sessionCandidates[0].ended_at || !sessionCandidates[0].brokerage_id || !sessionCandidates[0].user_id) {
    return jsonToolError("Session not found — try ending and re-opening the assistant.")
  }
  const bound = sessionCandidates[0]
  const session: SessionRow = {
    id: bound.id, brokerage_id: bound.brokerage_id, agent_id: bound.agent_id ?? null, user_id: bound.user_id,
    conversation_id: bound.conversation_id, tool_call_count: bound.tool_call_count ?? 0,
  }

  // ── GATE FIRST (CLAUDE.md §4) — registry → authority → declared gates → dispatch ──
  // VOICE ACCESS POLICY (owner): expanding the voice SURFACE to more staff
  // roles never widens per-intent permissions — every tool call is checked
  // against the canonical tool-registry authority for the session user's
  // role (agent sessions pass exactly as before; an expanded TC/compliance
  // session only gets the intents its role gates already permit).
  //
  // Three fail-open shapes this block used to carry, each closed here:
  //   1. `if (voiceTools[toolName])` — a tool ABSENT from the registry skipped
  //      the role gate entirely and went straight to runTool. run_team_command
  //      (the bridge to every team command) was exactly that. An unregistered
  //      name is now REFUSED before dispatch; the registry is the door.
  //   2. `?? "agent"` — a missing or refused `users` read defaulted the caller
  //      to agent. A role that cannot be read is a role that cannot be gated:
  //      refuse, and say why.
  //   3. The registry DECLARES each tool's gates (`gates: [...]`) and nothing
  //      read them — four handlers re-implemented entity_owner by hand and the
  //      rest trusted their backend. The IDENTITY gates (entity_owner,
  //      assigned_party) are resolvable from session + params before the tool
  //      runs, so they are resolved here, first. The CONTENT gates
  //      (evaluate_outbound, tcpa_outbound, dnc_check, active_bba, ai_fair_use)
  //      and service_role need the message/artifact the tool builds, so they
  //      stay with the backends — named in `deferredToHandler`, never assumed.
  // WAVE 152 (lane 152I — the owner's arbiter model: intercept → typed instruction → allow / deny / rewrite / hold → execute only
  // what is approved → audit every decision). This block IS the intercept; `instruction` is the typed instruction with its security
  // metadata (the registry row + the owning manager); every refusal below is now AUDITED as a `deny` decision (before wave 152 each
  // refusal returned before the audit insert, so a denied call left no record), and the spoken-confirm hold is PERSISTED and checked
  // here, at the boundary, instead of trusting the model's own `confirm: true` (governSpokenConfirm below).
  let instruction: ToolInstruction = { tool: toolName, registered: false }
  let dispatchParams: Record<string, unknown> = params
  let governance: ToolGovernance = { decision: "allow", stage: "dispatch" }
  /** Set ONLY from a deal-decision hold the boundary released (governSpokenConfirm) — never from a model parameter. */
  let dealRelease: DealDecisionConfirmation | null = null
  {
    const { getVoiceTool, gatesFor, authorityAllows, VOICE_TOOL_MANAGER, isDealDecisionTool } = await import("@/lib/voice/tool-registry")
    const tool = getVoiceTool(toolName)
    if (!tool) {
      return denyToolCall(supabase, session, toolName, params, instruction, start, "registry",
        `"${toolName.replace(/_/g, " ")}" isn't a registered voice tool, so I can't run it.`)
    }
    // WAVE 159 (159A3, R-11): the registry's DEAL-DECISION group (an accept / counter / reject / withdraw of a purchase offer)
    // joins the spoken-confirm hold — read from the row per call (isDealDecisionTool), never a restated list of names.
    const dealDecision = isDealDecisionTool(toolName)
    instruction = {
      tool: toolName, registered: true, category: tool.category, authority: tool.authority, gates: tool.gates,
      is_outbound: tool.is_outbound, is_telco_initiating: tool.is_telco_initiating, is_nar_regulated: tool.is_nar_regulated,
      manager: (VOICE_TOOL_MANAGER as Readonly<Record<string, string>>)[toolName] ?? null,
      held_for_spoken_confirm: HELD_FOR_SPOKEN_CONFIRM.has(toolName) || dealDecision,
      ...(dealDecision ? { deal_decision: true } : {}),
    }
    const { data: sessionUser, error: sessionUserErr } = await supabase
      .from("users").select("user_type, platform_role, brokerage_id").eq("id", session.user_id).maybeSingle()
    const sessionUserRow = sessionUser as { user_type?: string | null; platform_role?: string | null; brokerage_id?: string | null } | null
    const sessionUserType = sessionUserRow?.user_type ?? null
    if (sessionUserErr || !sessionUserType) {
      return denyToolCall(supabase, session, toolName, params, instruction, start, "role_unreadable",
        "I couldn't verify your role for that action — try re-opening the assistant.")
    }
    // WAVE 159 (lane 159A3): the speaker must STILL sit in the session's tenant. A session opened before a seat moved to
    // another brokerage must not keep acting on the old one (an impersonation grant opens the session AS the account, whose
    // users row is in the tenant; platform staff are read from platform_role, never user_type — CLAUDE.md §4).
    if (sessionUserRow?.brokerage_id !== session.brokerage_id && !isPlatformStaffIdentity(sessionUserType, sessionUserRow?.platform_role ?? null)) {
      return denyToolCall(supabase, session, toolName, params, instruction, start, "role_unreadable",
        "Your account is no longer in the brokerage this assistant session was opened for — close it and open a new one.")
    }
    if (!authorityAllows(toolName, sessionUserType)) {
      return denyToolCall(supabase, session, toolName, params, instruction, start, "authority",
        `That action isn't available for your role — ${toolName.replace(/_/g, " ")} requires a different permission level.`)
    }
    const preflight = await preflightDeclaredGates(gatesFor(toolName), params, session, supabase)
    if (!preflight.ok) return denyToolCall(supabase, session, toolName, params, instruction, start, "declared_gate", preflight.error)
    // WAVE 159 (lane 159A3): SUBJECT REACH — the tenant pin above says the row is in the brokerage; this says the SPEAKER may
    // work it. Every record id the model named is resolved to its owning agent and asked of the one reach rule
    // (lib/auth/agent-work-oversight.ts assertOverseesAgentWork) BEFORE anything is read for the model, held, or written.
    // A vendor tool is judged by its own assigned_party gate above (a vendor has no agent's reach to ask for).
    if (tool.authority !== "vendor") {
      const reach = await preflightSubjectReach(params, session, sessionUserType, supabase, toolName)
      if (!reach.ok) return denyToolCall(supabase, session, toolName, params, instruction, start, "subject_reach", reach.error)
    }
    const held = await governSpokenConfirm(supabase, session, toolName, params, new Date(start), { dealDecision })
    if (held.decision === "deny") return denyToolCall(supabase, session, toolName, params, instruction, start, "hold", held.reason)
    dispatchParams = held.params
    governance = held.governance
    dealRelease = held.release ?? null
  }

  // ── Dispatch ───────────────────────────────────────────────────────────
  let result: any
  let success = true
  let errorMessage: string | null = null
  try {
    if (governance.released_hold) {
      // LAW 5: the FINANCIAL state change a released hold authorizes is claimed → run → settled on agent_action_ledger, keyed by
      // the hold — a racing or replayed confirm of the same read-back can never execute twice (the claim replays instead).
      const { ledgerToolCall, governanceRecord } = await import("@/lib/kernel/action-ledger")
      const contactRef = String(params.contact_id ?? params.buyer_id ?? "").trim()
      // WAVE 159 (159A3, R-11): a released DEAL-DECISION hold is ledgered against the OFFER it read back, as the speaker's act —
      // who, which session, the read-back text and the confirmation; what runs is the decision RECORD, never the transition.
      const offerRef = dealRelease ? { type: "offer", id: dealRelease.offerId } : null
      // WAVE 155 (155B3, directive §B3 / D 152): the boundary's own facts — the tool call is the MODEL's proposal (TOOL_INPUT_TRUST
      // tool_name), and what clears it at this FINANCIAL sink is the speaker's confirm of the hold THIS session persisted (the
      // authorized human, by the existing authority: the registry role gate + the compare-and-set release). ledgerToolCall's sink rule
      // reads only these — never a parameter the model sent.
      const subjectDep = offerRef ? { ...offerRef, version: null } : contactRef ? { type: "contact", id: contactRef, version: null } : { type: "agent_assistant_session", id: session.id, version: null }
      const sinkFacts = {
        trustClass: TOOL_INPUT_TRUST.tool_name, approvalBasis: "human_approval",
        dependencies: [subjectDep, { type: "agent_assistant_tool_calls", id: String(governance.released_hold), version: "hold_released" }],
        verification: { kind: "authorized_human" as const, userId: String(session.user_id ?? ""), authority: `spoken_confirm_hold:${governance.released_hold}` },
      }
      // WAVE 153 (153H, directive H3): the released change carries the decision contract on its ledger row — the boundary's
      // `allow` (read as ALLOW), who approved (the speaker who confirmed the persisted read-back), the hold it released, the
      // instruction's manager as the candidate, and the authority / identity gates it passed as policy constraints.
      const decision = governanceRecord({
        trustClass: sinkFacts.trustClass, approvalBasis: sinkFacts.approvalBasis, dependencies: sinkFacts.dependencies, verification: sinkFacts.verification,
        plane: "tool_boundary", verdict: "allow", scope: { brokerageId: session.brokerage_id, userId: session.user_id }, actor: { type: "user", id: session.user_id },
        entity: offerRef ? { ...offerRef, version: null } : contactRef ? { type: "contact", id: contactRef, version: null } : { type: "agent_assistant_session", id: session.id, version: null },
        objective: `spoken ${toolName.replace(/_/g, " ")}`, candidates: [String(instruction.manager ?? "")],
        policyConstraints: [`authority: ${String(instruction.authority ?? "")}`, "declared identity gates passed", "persisted read-back hold released once (compare-and-set)"],
        rationale: "the speaker confirmed exactly the read-back this session persisted, inside the hold window", evidenceRefs: [`agent_assistant_tool_calls:${governance.released_hold}`],
        approver: { required: true, userIds: [String(session.user_id ?? "")], expiresAt: null },
      })
      result = await ledgerToolCall({
        brokerageId: session.brokerage_id,
        action: `ai.tool.${toolName}`,
        channel: "ai_tool",
        actor: { type: "user", userId: session.user_id, agentId: session.agent_id },
        subject: offerRef ?? (contactRef ? { type: "contact", id: contactRef } : { type: "agent_assistant_session", id: session.id }),
        riskClass: "FINANCIAL",
        systemSource: "voice_assistant",
        cycle: `voice_hold:${governance.released_hold}`,
        reasonDetail: dealRelease
          ? "the speaker confirmed a deal-decision read-back held at the tool boundary — the decision is recorded; the offer is unchanged until a person clicks"
          : "spoken confirm of a read-back held at the tool boundary",
        detail: {
          tool: toolName, hold_id: governance.released_hold, session_id: session.id, governance: decision,
          ...(dealRelease ? { deal_decision: {
            offer_id: dealRelease.offerId, terms: dealRelease.terms, readback: dealRelease.readback,
            confirmation: { hold_id: dealRelease.holdId, session_id: dealRelease.sessionId, confirmed_by_user_id: session.user_id, confirmed_at: dealRelease.confirmedAt },
            decided_by: { type: "user", user_id: session.user_id }, outcome: "decision_recorded_awaiting_human_click",
          } } : {}),
        },
        trustClass: sinkFacts.trustClass, approvalBasis: sinkFacts.approvalBasis, dependencies: sinkFacts.dependencies,
        sink: { verification: sinkFacts.verification, modelClaims: params },
      }, () => runTool(toolName, dispatchParams, session, supabase, { dealDecisionRelease: dealRelease }), { client: supabase })
    } else {
      result = await runTool(toolName, dispatchParams, session, supabase)
    }
  } catch (e: any) {
    success = false
    errorMessage = e?.message ?? "Tool failed"
    result = { error: errorMessage }
  }
  // A tool that answered "say confirm first" PERSISTS its hold on this call's audit row: the digest of exactly what was read back
  // and when it expires. Only a later confirm that matches this digest, inside the window, on this session, releases it — once.
  if (HELD_FOR_SPOKEN_CONFIRM.has(toolName) && result && typeof result === "object" && result.needs_confirmation === true) {
    governance = {
      decision: "hold", stage: "hold",
      reason: governance.decision === "rewrite" ? governance.reason : "a state change waits for the speaker's own spoken confirm",
      hold: { digest: spokenConfirmDigest(params), expires_at: new Date(start + SPOKEN_CONFIRM_HOLD_TTL_MS).toISOString() },
    }
  }
  // WAVE 159 (159A3, R-11): a DEAL-DECISION read-back persists a hold bound to the exact offer and terms the handler RESOLVED
  // (not to the model's words), to this session (the row's session_id) and this seat (user_id), for DEAL_DECISION_HOLD_TTL_MS.
  // The model gets a one-time token in its result; the audit row keeps only the token's hash, so the token is never readable
  // back out of the table. Only that token releases this hold (governSpokenConfirm).
  let modelResult = result
  if (instruction.deal_decision && result && typeof result === "object" && result.needs_confirmation === true && result.hold_subject) {
    const subject = result.hold_subject as DealDecisionHoldSubject
    const token = randomBytes(12).toString("hex")
    governance = {
      decision: "hold", stage: "hold",
      reason: "a deal decision waits for the speaker's own confirm of exactly this read-back",
      hold: {
        digest: createHash("sha256").update(JSON.stringify([toolName, subject.offerId, subject.terms])).digest("hex").slice(0, 32),
        expires_at: new Date(start + DEAL_DECISION_HOLD_TTL_MS).toISOString(),
        token_hash: createHash("sha256").update(token).digest("hex"), user_id: session.user_id,
        offer_id: subject.offerId, terms: subject.terms, readback: subject.readback,
      },
    }
    modelResult = { ...result, confirm_token: token, confirm_with: { tool: toolName, confirm_token: token, offer_id: subject.offerId } }
  }

  // WAVE 155 (155R7 request 1, applied by 155S1): a tool decided PER CALL (lib/voice/tool-registry.ts VOICE_TOOL_PER_CALL_OWNER)
  // returns the manager resolved for THIS call as `ownerManager`; it rides the audit row's instruction — never overriding a
  // fixed VOICE_TOOL_MANAGER row.
  if (!instruction.manager && result && typeof result === "object" && typeof (result as { ownerManager?: unknown }).ownerManager === "string") instruction = { ...instruction, manager: (result as { ownerManager: string }).ownerManager }
  const latencyMs = Date.now() - start

  // ── Audit log + counter ────────────────────────────────────────────────
  // Both are audit/counter writes that must not fail the tool response — declared
  // allowed-to-fail and ledgered, instead of dropped (the result was discarded).
  await Promise.all([
    sentinelWrite(supabase, supabase.from("agent_assistant_tool_calls").insert({
      // Tenant comes from the agent_assistant_sessions row this call hangs off
      // (session.brokerage_id) — NOT from caller context: this webhook is
      // authenticated by a shared ElevenLabs secret, so there is no session
      // cookie or JWT and no ambient tenant to read. Unstamped, the audit row
      // would be readable AND writable by every brokerage, because the table's
      // policy is `brokerage_id IS NULL OR brokerage_id = current_user_brokerage_id()`.
      brokerage_id: session.brokerage_id,
      session_id: session.id,
      tool_name: toolName,
      tool_input: auditedInput(params),
      // The decision and the typed instruction ride the audit row (wave 152, 152I) — replayable: what was asked, what the gate
      // decided, which hold it created or released, what ran.
      // WAVE 153 (153O, typed instruction + taint): the PROPOSED instruction (what the model asked) beside the APPROVED one (what the
      // gates let run) and the trust class of every input — the readback that was missing from the decision contract.
      tool_output: { ...(result && typeof result === "object" ? result : { value: result }), governance: { ...governance, instruction }, instruction_trust: { proposed: { tool: toolName, parameter_keys: Object.keys(params).slice(0, 40) }, approved: { tool: toolName, decision: governance.decision, parameter_keys: Object.keys(dispatchParams).slice(0, 40) }, inputs_trust: TOOL_INPUT_TRUST } },
      success,
      error_message: errorMessage,
      latency_ms: latencyMs,
      ts: new Date(start).toISOString(),
    }), { table: "agent_assistant_tool_calls", flow: "assistant_tool_call_audit", brokerageId: session.brokerage_id, reason: "audit row of a tool call already executed and returned" }),
    sentinelWrite(supabase, supabase
      .from("agent_assistant_sessions")
      .update({ tool_call_count: (session.tool_call_count ?? 0) + 1 })
      .eq("id", session.id), { table: "agent_assistant_sessions", flow: "assistant_tool_call_counter", brokerageId: session.brokerage_id, reason: "usage counter" }),
  ])

  // ElevenLabs accepts string or object as the tool response; we return the
  // tool's structured result so the LLM can quote details verbatim.
  return NextResponse.json({ result: modelResult })
}

// ─── Declared-gate preflight — the registry's `gates` read BEFORE dispatch ─────
//
// Resolves the gates that are a pure function of (session, params) — who the
// speaker is and whether the tenant / the vendor grant reaches the named row.
// Every read destructures `error` (§3): a refused lookup is a refusal, not an
// absent row. An ABSENT target id passes through: the handler owns the
// "Which buyer?" clarification, and there is nothing to own yet.

type GatePreflight =
  | { ok: true; deferredToHandler: ComplianceGate[] }
  | { ok: false; error: string }

async function preflightDeclaredGates(
  gates: ComplianceGate[],
  params: Record<string, unknown>,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
): Promise<GatePreflight> {
  const deferredToHandler: ComplianceGate[] = []
  for (const gate of gates) {
    switch (gate) {
      case "entity_owner": {
        // The session's brokerage must OWN the target row. Contact ids and
        // listing ids live in different tables — check whichever the params name.
        const contactId = String(params.contact_id ?? params.buyer_id ?? params.seller_contact_id ?? "").trim()
        const listingId = String(params.listing_id ?? params.listingId ?? "").trim()
        if (contactId) {
          const { data: ct, error } = await supabase.from("contacts").select("brokerage_id").eq("id", contactId).maybeSingle()
          if (error) return { ok: false, error: "I couldn't verify that contact belongs to your brokerage." }
          if (!ct || (ct as { brokerage_id?: string | null }).brokerage_id !== session.brokerage_id) {
            return { ok: false, error: "That contact isn't in your brokerage." }
          }
        }
        if (listingId) {
          const { data: lst, error } = await supabase.from("listings").select("brokerage_id").eq("id", listingId).maybeSingle()
          if (error) return { ok: false, error: "I couldn't verify that listing belongs to your brokerage." }
          if (!lst || (lst as { brokerage_id?: string | null }).brokerage_id !== session.brokerage_id) {
            return { ok: false, error: "That listing isn't in your brokerage." }
          }
        }
        break
      }
      case "assigned_party": {
        // A vendor/lender USER reaches a contact only through an ACTIVE,
        // unexpired vendor_contact_assignment (lib/vendor/assignment-access).
        // The only assigned_party tool today confirms FINANCIALS, so the
        // financial scope is required; the handler re-asserts inside the
        // library call (defence in depth, not a second vocabulary).
        const contactId = String(params.contact_id ?? params.buyer_id ?? "").trim()
        if (contactId) {
          const { assertVendorAssignedToContact } = await import("@/lib/vendor/assignment-access")
          const check = await assertVendorAssignedToContact(supabase, {
            vendorUserId: session.user_id,
            contactId,
            requiredScopes: ["financial"],
          })
          if (!check.ok) return { ok: false, error: check.error ?? "You're not assigned to that contact." }
        }
        break
      }
      default:
        deferredToHandler.push(gate)
    }
  }
  return { ok: true, deferredToHandler }
}

// ─── The deal-decision group — read back, or record a decision the boundary released (wave 159, 159A3 R-11) ──
async function runDealDecisionTool(
  toolName: string,
  params: Record<string, unknown>,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
  release: DealDecisionConfirmation | undefined,
) {
  const dd = await import("@/lib/voice/deal-decision")
  const base = {
    brokerageId: session.brokerage_id,
    actorUserId: session.user_id,
    offerId: release ? release.offerId : params.offer_id ? String(params.offer_id) : null,
    query: String(params.query ?? params.person_query ?? params.address_query ?? "").trim() || null,
  }
  let r: Awaited<ReturnType<typeof dd.voiceAcceptOffer>>
  if (toolName === "counter_offer") {
    const { parseSpokenPrice } = await import("@/lib/voice/spoken-values")
    const raw = params.counter_price ?? params.price
    r = await dd.voiceCounterOffer({ ...base, counterPrice: raw != null ? parseSpokenPrice(raw as string | number) : null, notes: params.notes ? String(params.notes) : null }, supabase, release)
  } else if (toolName === "reject_offer") {
    r = await dd.voiceRejectOffer({ ...base, reason: params.reason ? String(params.reason) : null }, supabase, release)
  } else if (toolName === "withdraw_offer") {
    r = await dd.voiceWithdrawOffer({ ...base, reason: params.reason ? String(params.reason) : null }, supabase, release)
  } else {
    r = await dd.voiceAcceptOffer(base, supabase, release)
  }
  return {
    ok: r.ok, success: r.ok, spoken: r.spoken, data: r.data ?? null,
    ...(r.needsConfirmation && r.holdSubject ? { needs_confirmation: true, hold_subject: r.holdSubject } : {}),
  }
}

// ─── run_team_command — bridge the voice overlay to the shared team-command router ──
// Gives the floating ElevenLabs voice admin the SAME team-coordination commands the text
// command bar has (stand-up, cut a promo, follow up, start marketing, find properties,
// area/team query), via the one shared parser + dispatcher. The spoken request is parsed
// deterministically; an unrecognized request falls back to the assistant chat path.
async function runTeamCommandTool(
  command: string,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  if (!command) return { error: "command required", spoken_summary: "What would you like the team to do?" }
  if (!session.brokerage_id) return { error: "no brokerage on session" }

  // C17 FIRST (wave 148, lane 148D) — the same rule as the Command Center bar (app/actions/command-center.ts
  // runTeamCommand): the ONE intent interface hears the free-text command before the team-command floor, so
  // "create an ad for my new listing" said to the spoken admin is answered with its plan (and finished on the
  // one affordance, which waits for a yes) instead of "I didn't catch a team command". Rules only, no spend.
  const { data: me, error: meErr } = await supabase.from("users").select("user_type, platform_role").eq("id", session.user_id).maybeSingle()
  if (meErr) return { error: "role unreadable", spoken_summary: "I couldn't verify your role, so I won't start anything — try again in a moment." }
  const { interpretIntent } = await import("@/lib/voice-admin/intent-interface")
  const { resolveAgentId } = await import("@/lib/kernel/agent-identity")
  const agentId = await resolveAgentId(supabase as never, session.user_id)
  // Wave 149 (149J): tenant capability GRANTS join the seat (a refused grant read leaves the seat alone — fail closed).
  const { withTenantRoleGrants } = await import("@/lib/auth/role-grants")
  const granted = await withTenantRoleGrants(supabase as never, { userId: session.user_id, userType: (me as { user_type?: string | null } | null)?.user_type ?? null, platformRole: (me as { platform_role?: string | null } | null)?.platform_role ?? null, agentId }, session.brokerage_id)
  if (granted.note) console.warn(`[agent-assistant/tool-call] ${granted.note}`)
  const interpretation = interpretIntent({
    utterance: command, modality: "voice", screen: "assistant",
    actor: granted.actor,
    tenant: { brokerageId: session.brokerage_id },
  })
  if (interpretation.family === "domain") {
    return {
      handled: interpretation.authority_check.allowed,
      intent_interface: interpretation.capability,
      spoken_summary: interpretation.authority_check.allowed
        ? `${interpretation.plan.summary} Finish it on the assistant bar — it asks for anything missing and waits for your yes.`
        : (interpretation.authority_check.reasons[0] ?? interpretation.plan.summary),
    }
  }

  // TOMBSTONE (wave 148, 148Z): this tool called `parseTeamCommandText(command)` (lib/voice/parse-team-command.ts) itself —
  // a second place that picked commands outside the one module. SURVIVOR: lib/voice-admin/intent-interface.ts interpretIntent →
  // `teamCommand` (teamCommandFloor), read here; dispatchTeamCommand below is unchanged and keeps its own gates.
  const parsed = interpretation.teamCommand
  if (!parsed) {
    return { handled: false, spoken_summary: "I didn't catch a team command in that — try \"what should I do today\", \"cut a reel for 12 Oak Street\", or \"follow up with the Hendersons\"." }
  }

  const { dispatchTeamCommand } = await import("@/lib/voice/team-commands")
  const result = await dispatchTeamCommand(
    parsed.name,
    parsed.params,
    { brokerageId: session.brokerage_id, agentUserId: session.user_id },
    supabase,
  )

  // Surface the spoken action on the manager bus, like every other voice action.
  try {
    const { surfaceVoiceActionOnBus } = await import("@/lib/voice/voice-bus")
    await surfaceVoiceActionOnBus({
      brokerageId: session.brokerage_id,
      tool: "create_task", // generic owner (deal_coordinator) for a spoken team command
      message: `Voice admin ran team command "${parsed.name}": ${result.spoken.slice(0, 80)}`,
      entityType: "voice_command", entityId: null,
      payload: { command_name: parsed.name },
    }, supabase)
  } catch { /* visibility best-effort */ }

  return { handled: true, success: result.ok, command: parsed.name, spoken_summary: result.spoken, data: result.data ?? null }
}

// ─── Tool implementations ────────────────────────────────────────────────────

async function runTool(
  toolName: string,
  params: Record<string, unknown>,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
  boundary: { dealDecisionRelease?: DealDecisionConfirmation | null } = {},
): Promise<any> {
  switch (toolName) {
    // THE DEAL-DECISION GROUP (wave 159 R-11) — lib/voice/deal-decision.ts: a read-back on the first call, a RECORDED decision
    // only with the release the boundary built from a hold it persisted (`boundary`, never a model parameter).
    case "accept_offer":
    case "reject_offer":
    case "counter_offer":
    case "withdraw_offer":
      return runDealDecisionTool(toolName, params, session, supabase, boundary.dealDecisionRelease ?? undefined)

    case "lookup_contact":
      return lookupContact(String(params.query ?? "").trim(), session, supabase)

    case "get_today_schedule":
      return getTodaySchedule(session, supabase)

    case "get_contact_details":
      return getContactDetails(String(params.contact_id ?? ""), session, supabase)

    case "log_activity":
      return logActivity(
        String(params.contact_id ?? ""),
        String(params.activity_type ?? "note"),
        String(params.notes ?? ""),
        session,
        supabase,
      )

    case "create_task":
      return createTask(
        String(params.title ?? ""),
        params.due_date ? String(params.due_date) : null,
        params.contact_id ? String(params.contact_id) : null,
        session,
        supabase,
      )

    case "send_portal_message":
      return sendPortalMessage(
        String(params.contact_id ?? ""),
        String(params.body ?? ""),
        session,
        supabase,
      )

    case "run_team_command":
      return runTeamCommandTool(String(params.command ?? "").trim(), session, supabase)

    // ── Stack A fold-in (phase 4): read-only status queries, entity_owner-gated ──
    case "query_listing_status": {
      // entity_owner gate — the session's brokerage must own the listing (Stack A's
      // validateListingAccess, ported into the canonical dispatch path). Without
      // this, getListingCurrentStage(listingId) would read ANY brokerage's listing.
      const listingId = String(params.listing_id ?? params.listingId ?? "").trim()
      if (!listingId) return { error: "Which listing? I need the listing to check its stage." }
      const { data: lst } = await supabase.from("listings").select("brokerage_id").eq("id", listingId).maybeSingle()
      if (!lst || (lst as { brokerage_id?: string }).brokerage_id !== session.brokerage_id) {
        return { error: "That listing isn't in your brokerage." }
      }
      // Read the stage through the passed-in SERVICE client (brokerage-scoped
      // manually above) — NOT the getListingCurrentStage server action, which
      // builds a cookie-based RLS client. This webhook is unauthenticated
      // (secret-header only, no Supabase user session), so an RLS client has no
      // auth.uid() and the activities SELECT returns zero rows → always null.
      const { getCurrentLifecycleStage } = await import("@/lib/listing-lifecycle/lifecycle-logger")
      const currentStage = await getCurrentLifecycleStage(supabase, listingId)
      return { success: true, currentStage }
    }

    case "query_buyer_stage": {
      // entity_owner gate — the session's brokerage must own the contact.
      const contactId = String(params.contact_id ?? params.buyer_id ?? "").trim()
      if (!contactId) return { error: "Which buyer? I need the contact to check their journey." }
      const { data: ct } = await supabase.from("contacts").select("brokerage_id").eq("id", contactId).maybeSingle()
      if (!ct || (ct as { brokerage_id?: string }).brokerage_id !== session.brokerage_id) {
        return { error: "That contact isn't in your brokerage." }
      }
      // Read the journey through the LIBRARY function, NOT the getBuyerJourney server
      // action. Wave 3 gated that action on requireContactAccess, which builds a
      // cookie-based Supabase client — and this webhook has no cookie session at all
      // (secret header + agent_assistant_sessions lookup, by design, same as
      // query_listing_status above). Calling the action would turn the voice lane away
      // with "Unauthorized" on every buyer question.
      //
      // This is NOT a hole and NOT a fake identity: the speaker is the REAL user on the
      // session row, and the tenant check the action would have done — contact's
      // brokerage vs. caller's brokerage — is the entity_owner gate performed six lines
      // above against session.brokerage_id. Same two facts, resolved the way this lane
      // can resolve them.
      const { getBuyerJourneyStatus, getBuyerFriendlyMessage } = await import("@/lib/buyer-execution/buyer-execution-engine")
      const journey = await getBuyerJourneyStatus({
        contactId,
        userId: session.user_id,
        source: "voice_assistant",
      })
      if (!journey.success || !journey.status) {
        return { error: journey.error ?? "Could not read that buyer's journey." }
      }
      return { success: true, journey: journey.status, message: getBuyerFriendlyMessage(journey.status) }
    }

    // ── Vendor/lender lane: lender confirms a buyer's financing by voice ──
    // The per-role reach is enforced above (authorityAllows('vendor')); the
    // per-CONTACT grant + financial scope is enforced INSIDE the executor
    // (assertVendorAssignedToContact). Because it flips the financing gate, the
    // dispatcher requires an explicit spoken confirm FIRST — the AI reads the
    // amount back and only re-calls with confirm:true. Nothing changes state on
    // the first utterance. (Human-in-the-loop, deliberately.)
    case "lender_confirm_financials": {
      const contactId = String(params.contact_id ?? params.buyer_id ?? "").trim()
      if (!contactId) return { error: "Which buyer? I need the contact whose financing you're confirming." }
      const rawType = String(params.verification_type ?? "preapproval").trim()
      const verificationType = (["preapproval", "proof_of_funds", "lender_intro"].includes(rawType)
        ? rawType
        : "preapproval") as "preapproval" | "proof_of_funds" | "lender_intro"
      const approvedAmount = params.approved_amount != null ? Number(params.approved_amount) : undefined

      // Human-in-the-loop: require an explicit confirm before the state change.
      const confirmRaw = String(params.confirm ?? "").toLowerCase()
      const confirmed = params.confirm === true || confirmRaw === "true" || confirmRaw === "yes"
      if (!confirmed) {
        const amt = approvedAmount != null ? `$${approvedAmount.toLocaleString()}` : "the stated amount"
        return {
          needs_confirmation: true,
          spoken_summary: `Just to confirm — mark this buyer's ${verificationType.replace(/_/g, " ")} as verified for ${amt}? Say "confirm" and I'll record it. Nothing changes until you do.`,
        }
      }

      // Library function, not the server action — the action is now gated on
      // requireContactAccess (a cookie-session client) and this webhook has no cookie
      // session. The authority that matters here is unchanged and lives INSIDE the
      // library function: it proves the actor's user_type is lender/vendor and that
      // they hold a vendor_contact_assignment for this contact with 'financial' scope
      // (assertVendorAssignedToContact). session.user_id is the real speaker from the
      // agent_assistant_sessions row, never anything the caller said.
      const { lenderConfirmFinancialVerification } = await import("@/lib/buyer-execution/multi-party-updates")
      const res = await lenderConfirmFinancialVerification({
        contactId,
        lenderId: session.user_id,          // the acting lender/vendor USER
        verificationType,
        metadata: {
          approvedAmount,
          loanType: params.loan_type ? String(params.loan_type) : undefined,
          interestRate: params.interest_rate != null ? Number(params.interest_rate) : undefined,
          lenderName: params.lender_name ? String(params.lender_name) : undefined,
          notes: params.notes ? String(params.notes) : undefined,
        },
      })
      if (!("success" in res) || !res.success) {
        return { error: (res as { error?: string }).error ?? "Could not confirm financing." }
      }
      return {
        success: true,
        spoken_summary: `Done — the buyer's ${verificationType.replace(/_/g, " ")} is recorded as verified. The agent's deal file and the financing gate are updated.`,
      }
    }

    // ── Staff financial lane: the brokerage's OWN staff read/record buyer
    //    financials for their OWN contacts. Authority 'financial_staff' is
    //    enforced above; the entity_owner gate (contact in the session's
    //    brokerage) is enforced here — the agent/TC/compliance path that does
    //    NOT require an assigned lender. ──
    case "get_buyer_financials": {
      const contactId = String(params.contact_id ?? params.buyer_id ?? "").trim()
      if (!contactId) return { error: "Which buyer? I need the contact to check their financing." }
      const { data: ct } = await supabase.from("contacts").select("brokerage_id").eq("id", contactId).maybeSingle()
      if (!ct || (ct as { brokerage_id?: string }).brokerage_id !== session.brokerage_id) {
        return { error: "That contact isn't in your brokerage." }
      }
      const { getBuyerFinancialStatus } = await import("@/app/actions/buyer-lifecycle-core")
      const status = await getBuyerFinancialStatus(contactId)
      return { success: true, financials: status }
    }

    case "confirm_buyer_financials": {
      const contactId = String(params.contact_id ?? params.buyer_id ?? "").trim()
      if (!contactId) return { error: "Which buyer? I need the contact whose financing you're recording." }
      const { data: ct } = await supabase.from("contacts").select("brokerage_id").eq("id", contactId).maybeSingle()
      if (!ct || (ct as { brokerage_id?: string }).brokerage_id !== session.brokerage_id) {
        return { error: "That contact isn't in your brokerage." }
      }
      const rawType = String(params.verification_type ?? "preapproval").trim()
      const verificationType = (["preapproval", "proof_of_funds", "lender_intro", "agent_confirmation"].includes(rawType)
        ? rawType
        : "preapproval") as "preapproval" | "proof_of_funds" | "lender_intro" | "agent_confirmation"
      const approvedAmount = params.approved_amount != null ? Number(params.approved_amount) : undefined

      // Human-in-the-loop: require an explicit confirm before the state change.
      const confirmRaw = String(params.confirm ?? "").toLowerCase()
      const confirmed = params.confirm === true || confirmRaw === "true" || confirmRaw === "yes"
      if (!confirmed) {
        const amt = approvedAmount != null ? `$${approvedAmount.toLocaleString()}` : "the stated amount"
        return {
          needs_confirmation: true,
          spoken_summary: `Just to confirm — record this buyer's ${verificationType.replace(/_/g, " ")} as verified for ${amt}? Say "confirm" and I'll log it. Nothing changes until you do.`,
        }
      }

      // WAVE 155 (lane 155S1, P0): THIS route's own door. It used to call app/actions/buyer-lifecycle-core.ts
      // recordBuyerFinancialVerification — a "use server" export, i.e. a public endpoint taking any user and contact id with
      // no session — which is now RETIRED (tombstone there). The route is sessionless (a shared ElevenLabs secret), so it
      // calls the lib writer directly, AFTER
      // its own gates above (registry authority 'financial_staff', the contact pinned to session.brokerage_id, and the
      // spoken-confirm hold), with the verified voice-session user — never a model-supplied id.
      const { emitFinancialVerificationEvent } = await import("@/lib/buyer-lifecycle/extensions/financial-verification-schema")
      const res = await emitFinancialVerificationEvent({
        contactId,
        verificationType,
        userId: session.user_id,          // the acting staff member (the voice session's verified user)
        status: "verified",
        verifiedBy: "agent",
        source: "manual",
        lenderName: params.lender_name ? String(params.lender_name) : undefined,
        preApprovalAmount: approvedAmount,
        verificationNotes: JSON.stringify({ recorded_via: "voice_assistant" }),
      })
      if (!res.success) {
        return { error: res.error ?? "Could not record financing." }
      }
      return {
        success: true,
        spoken_summary: `Done — the buyer's ${verificationType.replace(/_/g, " ")} is recorded as verified. The deal file and the financing gate are updated.`,
      }
    }

    case "get_active_listings":
      return getActiveListings(session, supabase)

    case "get_pending_offers":
      return getPendingOffers(session, supabase)

    case "get_transactions_in_progress":
      return getTransactionsInProgress(session, supabase)

    case "get_recent_messages":
      return getRecentMessages(
        params.contact_id ? String(params.contact_id) : null,
        session,
        supabase,
      )

    case "update_contact_status":
      return updateContactStatus(
        String(params.contact_id ?? ""),
        String(params.status ?? ""),
        session,
        supabase,
      )

    case "stage_listing_packet":
      return stageListingPacket(params, session)

    case "stage_offer_packet":
      return stageOfferPacket(params, session, supabase)

    case "stage_bba_packet":
      return stageBBAPacket(params, session, supabase)

    case "read_form_status":
      return readFormStatus(params, session, supabase)

    case "fill_form_field":
      return fillFormField(params, session, supabase)

    case "next_unfilled_field":
      return nextUnfilledField(params, session, supabase)

    case "get_morning_briefing":
      return getMorningBriefing(params, session, supabase)

    // ── Team coordination — shared dispatcher, same backends the internal voice route uses.
    //    Read-only bullpen + the acting verbs (each backend enforces its own proposal/FH gate).
    case "team_query":
    case "area_query":
    case "morning_standup":
    case "standup_action":
    case "voice_followup":
    case "start_marketing":
    case "cut_promo":
    case "kernel_proposals":
    case "kernel_resolve":
    case "ask_guidance":
    // TOMBSTONE (wave 159, 159A3 R-11): accept_offer / reject_offer / counter_offer / withdraw_offer rode this shared
    // dispatcher straight into their kernel transitions on one model call. SURVIVOR: the dedicated deal-decision case at the top
    // of runTool (runDealDecisionTool), behind the boundary's hold.
    // stage_showing — the canonical BBA-gated requestShowing via its
    // sessionless-caller overload (lib/voice/showing-request.ts). The NAR-2024
    // BBA gate inside the action is absolute and fails closed.
    case "stage_showing":
    // Round 36 broker lane (corrected round 37) — principal/manager-gated
    // backends (lib/voice/broker-commands.ts). convert_lead honors the round-33
    // leads policy (brokerage principals + platform only — never agent-speakable)
    // AND the round-37 rule: it converts an already-QUALIFIED lead via Engine 2
    // (unqualified refused server-side); raw→lead promotion is not speakable —
    // the automatic pipeline is the only raw→lead door.
    // broadcast_announcement is in-app only by construction.
    case "convert_lead":
    case "reassign_contact":
    case "broadcast_announcement":
    // Wave 138E — the whole team, 24/7 (lib/voice-admin/assistant-reach.ts): manager_status ("what is the
    // ads manager working on, and why"), broker_objective (the Missions card's kernel path) and run_skill
    // (runSkill — a request a human accepts). Registry authority 'admin' AND each backend re-checks it — except
    // manager_status since the wave-159 resume (owner ruling OC-8): any voice seat, cut to its reach in the backend.
    case "manager_status":
    case "broker_objective":
    case "run_skill":
    case "find_properties": {
      const { dispatchTeamCommand } = await import("@/lib/voice/team-commands")
      return dispatchTeamCommand(
        toolName,
        params,
        { brokerageId: session.brokerage_id, agentUserId: session.user_id, firstName: (session as { first_name?: string | null }).first_name ?? null },
        supabase,
      )
    }

    case "dispatch_transaction_packet":
      return dispatchTransactionPacket(params, session, supabase)

    case "stage_newsletter_draft":
      return stageNewsletterDraftVoice(params, session)

    case "stage_email_campaign":
      return stageEmailCampaignVoice(params, session)

    case "stage_open_house":
      return stageOpenHouseVoice(params, session)

    case "stage_blog_draft":
      return stageBlogDraftVoice(params, session)

    case "stage_podcast_episode":
      return stagePodcastEpisodeVoice(params, session)

    case "stage_video_project":
      return stageVideoProjectVoice(params, session)

    case "stage_direct_mail_campaign":
      return stageDirectMailCampaignVoice(params, session)

    case "stage_ad_campaign":
      return stageAdCampaignVoice(params, session)

    // ── Round 36 phantom-tool closure: the declared-but-undispatched registry
    //    rows now reach their CANONICAL homes (zero registry rows without a
    //    dispatcher — pinned by scripts/voice-command-coverage-simulator.ts). ──
    case "whos_slipping":
      return whosSlipping(session, supabase)

    case "explain_touches":
      return explainTouches(params, session, supabase)

    case "get_income_truth":
      return getIncomeTruth(session, supabase)

    case "book_studio_session":
      return bookStudioSession(params, session, supabase)

    default:
      throw new Error(`Unknown tool: ${toolName}`)
  }
}

// ─── stage_* voice handlers — thin wrappers that delegate to content-staging ─

async function stageNewsletterDraftVoice(params: Record<string, unknown>, session: SessionRow) {
  const title = String(params.title ?? "").trim()
  if (!title) return { error: "title required" }
  const { stageNewsletterDraft } = await import("@/lib/wizard-staging/content-staging")
  return stageNewsletterDraft(
    { brokerageId: session.brokerage_id, userId: session.user_id },
    {
      title,
      subjectLine: params.subject_line ? String(params.subject_line) : undefined,
      topic: params.topic ? String(params.topic) : undefined,
    },
  )
}

async function stageEmailCampaignVoice(params: Record<string, unknown>, session: SessionRow) {
  const campaignName = String(params.campaign_name ?? "").trim()
  if (!campaignName) return { error: "campaign_name required" }
  const { stageEmailCampaign } = await import("@/lib/wizard-staging/content-staging")
  return stageEmailCampaign(
    { brokerageId: session.brokerage_id, userId: session.user_id },
    {
      campaignName,
      subjectLine: params.subject_line ? String(params.subject_line) : undefined,
      content: params.content ? String(params.content) : undefined,
      sendDate: params.send_date ? String(params.send_date) : undefined,
    },
  )
}

async function stageOpenHouseVoice(params: Record<string, unknown>, session: SessionRow) {
  const listingId = String(params.listing_id ?? "").trim()
  if (!listingId) return { error: "listing_id required" }
  const date = String(params.date ?? "").trim()
  const startTime = String(params.start_time ?? "").trim()
  const endTime = String(params.end_time ?? "").trim()
  if (!date || !startTime || !endTime) {
    return { error: "date + start_time + end_time required" }
  }
  const { stageOpenHouse } = await import("@/lib/wizard-staging/content-staging")
  return stageOpenHouse(
    { brokerageId: session.brokerage_id, userId: session.user_id },
    {
      listingId,
      date,
      startTime,
      endTime,
      maxAttendees: params.max_attendees != null ? Number(params.max_attendees) : undefined,
      notes: params.notes ? String(params.notes) : undefined,
      publicDescription: params.public_description ? String(params.public_description) : undefined,
    },
  )
}

async function stageBlogDraftVoice(params: Record<string, unknown>, session: SessionRow) {
  const title = String(params.title ?? "").trim()
  if (!title) return { error: "title required" }
  const { stageBlogDraft } = await import("@/lib/wizard-staging/content-staging")
  return stageBlogDraft(
    { brokerageId: session.brokerage_id, userId: session.user_id },
    {
      title,
      topic: params.topic ? String(params.topic) : undefined,
      category: params.category ? String(params.category) : undefined,
    },
  )
}

async function stagePodcastEpisodeVoice(params: Record<string, unknown>, session: SessionRow) {
  const title = String(params.title ?? "").trim()
  if (!title) return { error: "title required" }
  const { stagePodcastEpisode } = await import("@/lib/wizard-staging/content-staging")
  const rawKw = params.keywords
  const keywords = Array.isArray(rawKw)
    ? rawKw.map((k) => String(k))
    : rawKw
      ? String(rawKw).split(",").map((s) => s.trim()).filter(Boolean)
      : undefined
  return stagePodcastEpisode(
    { brokerageId: session.brokerage_id, userId: session.user_id },
    {
      title,
      description: params.description ? String(params.description) : undefined,
      script: params.script ? String(params.script) : undefined,
      category: params.category ? String(params.category) : undefined,
      keywords,
    },
  )
}

async function stageVideoProjectVoice(params: Record<string, unknown>, session: SessionRow) {
  const title = String(params.title ?? "").trim()
  if (!title) return { error: "title required" }
  const rawFormat = params.format ? String(params.format) : undefined
  const format: "vertical" | "horizontal" | "square" | undefined =
    rawFormat === "vertical" || rawFormat === "horizontal" || rawFormat === "square"
      ? rawFormat
      : undefined
  const { stageVideoProject } = await import("@/lib/wizard-staging/content-staging")
  return stageVideoProject(
    { brokerageId: session.brokerage_id, userId: session.user_id },
    {
      title,
      script: params.script ? String(params.script) : undefined,
      videoType: params.video_type ? String(params.video_type) : undefined,
      format,
      durationSeconds: params.duration_seconds != null ? Number(params.duration_seconds) : undefined,
      listingId: params.listing_id ? String(params.listing_id) : undefined,
    },
  )
}

async function stageAdCampaignVoice(params: Record<string, unknown>, session: SessionRow) {
  const campaignName = String(params.campaign_name ?? "").trim()
  if (!campaignName) return { error: "campaign_name required" }
  const platform = String(params.platform ?? "").trim() as
    | "facebook" | "instagram" | "google" | "linkedin" | "tiktok"
  const objective = String(params.objective ?? "").trim() as
    | "awareness" | "traffic" | "leads" | "conversions"
  const allowedPlatforms = new Set(["facebook", "instagram", "google", "linkedin", "tiktok"])
  const allowedObjectives = new Set(["awareness", "traffic", "leads", "conversions"])
  if (!allowedPlatforms.has(platform)) return { error: "platform must be facebook/instagram/google/linkedin/tiktok" }
  if (!allowedObjectives.has(objective)) return { error: "objective must be awareness/traffic/leads/conversions" }

  const { stageAdCampaign } = await import("@/lib/wizard-staging/content-staging")
  return stageAdCampaign(
    { brokerageId: session.brokerage_id, userId: session.user_id },
    {
      campaignName,
      platform,
      objective,
      dailyBudget: params.daily_budget != null ? Number(params.daily_budget) : undefined,
      lifetimeBudget: params.lifetime_budget != null ? Number(params.lifetime_budget) : undefined,
      startDate: params.start_date ? String(params.start_date) : undefined,
      endDate: params.end_date ? String(params.end_date) : undefined,
      city: params.city ? String(params.city) : undefined,
      state: params.state ? String(params.state) : undefined,
      ageMin: params.age_min != null ? Number(params.age_min) : undefined,
      ageMax: params.age_max != null ? Number(params.age_max) : undefined,
    },
  )
}

async function stageDirectMailCampaignVoice(params: Record<string, unknown>, session: SessionRow) {
  const campaignName = String(params.campaign_name ?? "").trim()
  const targetAudience = String(params.target_audience ?? "").trim()
  if (!campaignName) return { error: "campaign_name required" }
  if (!targetAudience) return { error: "target_audience required" }
  // The spoken piece is folded onto the column vocabulary inside the staging helper
  // (lib/direct-mail/piece-type.ts). A hand allowlist here dropped the column's own
  // spellings ("postcard", "handwritten_letter") to undefined (§6).
  const pieceType = params.piece_type ? String(params.piece_type) : undefined
  const { stageDirectMailCampaign } = await import("@/lib/wizard-staging/content-staging")
  // THE ACTOR IS THE SESSION ROW, NEVER THE BODY (wave 85D). `session` was resolved above
  // from the secret-verified request's conversation_id → agent_assistant_sessions, a row
  // written by /api/agent-assistant/session from the signed-in user's cookie session.
  // Any brokerage_id / agent_id / user_id a tool call puts in `params` is never read.
  // The one creator (lib/kernel/marketing.ts createDirectMailCampaign) crosses users →
  // agents itself, pinned to this brokerage.
  return stageDirectMailCampaign(
    { brokerageId: session.brokerage_id, userId: session.user_id },
    {
      campaignName,
      targetAudience,
      pieceType,
      budget: params.budget != null ? Number(params.budget) : undefined,
      sendDate: params.send_date ? String(params.send_date) : undefined,
      copyText: params.copy_text ? String(params.copy_text) : undefined,
    },
  )
}

// ─── stage_listing_packet (voice) ────────────────────────────────────────────
// Routes the agent's free-text input through the CANONICAL workflow:
//   extractListingIntake → fillListingPacket → documents insert
// Same chain as voiceDraftListing minus the auth-cookie createClient (we use
// the service client here because the webhook is unauthenticated by design).

async function stageListingPacket(
  params: Record<string, unknown>,
  session: SessionRow,
) {
  const voiceInput      = String(params.voice_input ?? params.address ?? "").trim()
  const sellerContactId = String(params.seller_contact_id ?? params.contact_id ?? "").trim()
  if (!voiceInput)      return { error: "voice_input required" }
  if (!sellerContactId) return { error: "seller_contact_id required — call lookup_contact for the seller first" }

  try {
    const supabase = createServiceClient()

    // Resolve seller contact + ownership check
    const { data: contact } = await supabase
      .from("contacts")
      .select("id, first_name, last_name, agent_id")
      .eq("id", sellerContactId)
      .eq("brokerage_id", session.brokerage_id)
      .maybeSingle()
    if (!contact) return { error: "Seller contact not found in your brokerage" }

    const ownership = await requireContactOwnership(contact, session, supabase)
    if ("error" in ownership) return ownership

    const { extractListingIntake } = await import("@/lib/workflow/intake/voice-to-listing")
    const { fillListingPacket }    = await import("@/lib/workflow/intake/form-fill-engine")

    const extracted = await extractListingIntake({
      text: voiceInput,
      // §4 — the ElevenLabs webhook's own session row resolves the tenant
      // (see :164); nothing here comes from the caller's payload.
      brokerageId: session.brokerage_id,
      userId: session.user_id,
    })
    const state = extracted.intake.propertyState.value

    if (!state) {
      return {
        error: "Need state for listing forms. Ask the agent which state the property is in.",
        intake_so_far: extracted.intake,
      }
    }

    const filledPacket = await fillListingPacket({
      intake: extracted.intake,
      brokerageId: session.brokerage_id,
    })

    const { data: doc, error } = await supabase
      .from("documents")
      .insert({
        brokerage_id: session.brokerage_id,
        contact_id:   sellerContactId,
        document_type: "listing_agreement",
        status: "needs_agent_input",
        state_code: state,
        metadata: {
          packet_type: "listing",
          state,
          forms_count: filledPacket.forms.length,
          brokerage_forms_count: filledPacket.brokerageForms.length,
          agent_must_complete: filledPacket.agentMustComplete,
          audit: filledPacket.audit,
          source: "voice_intake_elevenlabs",
        },
        content: JSON.stringify({ filledPacket, intake: extracted.intake }, null, 2),
      })
      .select("id")
      .maybeSingle()

    if (error || !doc) return { error: error?.message ?? "Could not create listing document" }

    // ── THE E&O AUDIT OF WHAT THE MODEL FILLED ───────────────────────────────
    //
    // The two in-app doors onto this same pipeline —
    // app/actions/voice-assistant/draft-listing-from-voice.ts:190 and
    // draft-offer-from-voice.ts:295 — both call recordAIFill after the packet is
    // assembled, and this webhook did not. Same fillListingPacket, same
    // documents row, same legal packet: the only difference was that a listing
    // agreement staged from a PHONE CALL left no record of which fields the
    // model wrote, so the FormWizard's review tab (getDocumentAudit) showed an
    // empty audit and an E&O question about it had no answer. That is not a
    // second implementation to merge — this door's auth model, its tenant
    // resolution and its post-call email hand-off are all genuinely different —
    // it is the audit half of the SAME engine that was never wired to it.
    //
    // Best-effort, exactly as on the other two lanes: a failed audit write must
    // not lose the staged packet the agent is about to be emailed. It is never
    // silent — an unwritten audit row is a fill nobody can account for.
    try {
      const { recordAIFill } = await import("@/lib/workflow/intelligence/field-audit")
      await recordAIFill(doc.id, [...filledPacket.forms, ...filledPacket.brokerageForms])
    } catch (auditErr) {
      console.error("[voice/stageListingPacket] recordAIFill failed (non-blocking):", auditErr)
    }

    // Post-call hand-off: email the agent with the review link. Same pattern
    // as stageOfferPacket — voice tells them "I've emailed you the link",
    // they open it after the call to review + dispatch for signatures.
    // Contact-scoped URL mirrors the offer flow so FormWizard mounts with the
    // seller as the contact prop and the documentId preloaded.
    const reviewUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/crm/contacts/${sellerContactId}/listings/new?documentId=${doc.id}`
    let emailedAt: string | null = null
    try {
      const { data: agentUser } = await supabase
        .from("users")
        .select("email, first_name")
        .eq("id", session.user_id)
        .maybeSingle()

      if (agentUser?.email) {
        const { sendEmail } = await import("@/lib/providers/messaging")
        const subject = `Listing agreement staged — review and send for signatures`
        const propertyLine = (extracted.intake.propertyAddress?.value as string | undefined) ?? "the new listing"
        const html = `<!DOCTYPE html><html><body style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#0f172a;max-width:640px;margin:0 auto;padding:24px;">
          <h2 style="margin:0 0 12px 0;">Listing agreement staged</h2>
          <p>Hi ${agentUser.first_name ?? "there"} — the AI captured the listing intake from your call and filled the ${state} state forms for ${propertyLine}. Here's what to do next:</p>
          <ol>
            <li>Review the filled packet for accuracy</li>
            <li>Click <strong>Send for signature</strong> to dispatch via your configured e-sign provider</li>
            <li>Seller signs through the portal; you get a webhook notification</li>
          </ol>
          <div style="margin:24px 0;">
            <a href="${reviewUrl}" style="display:inline-block;padding:12px 24px;background:#2563eb;color:#fff;border-radius:6px;text-decoration:none;font-weight:600;">Review & send for signatures →</a>
          </div>
          <p style="font-size:12px;color:#94a3b8;margin-top:32px;">
            Forms count: ${filledPacket.forms.length} · State: ${state}
            ${filledPacket.agentMustComplete?.length ? `<br/>Fields still needing your input: ${filledPacket.agentMustComplete.length}` : ""}
          </p>
        </body></html>`

        const sendResult = await sendEmail({
          to:          agentUser.email,
          subject,
          html,
          agentUserId: session.user_id,
        })
        if (sendResult.success) emailedAt = new Date().toISOString()
      }
    } catch (err: any) {
      console.error("[voice/stageListingPacket] post-stage email failed:", err?.message)
    }

    const sellerName = `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim() || "the seller"
    return {
      success: true,
      document_id: doc.id,
      seller_contact_id: sellerContactId,
      emailed_at: emailedAt,
      spoken_summary: emailedAt
        ? `Listing agreement for ${sellerName} is staged. I've emailed you the review link — verify the filled forms, then tell me to send for signature when you're ready. Nothing's been dispatched yet.`
        : `Listing agreement for ${sellerName} is staged. Email send failed — open the seller's contact record after the call to review and send for signatures.`,
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Listing staging failed" }
  }
}

// ─── stage_offer_packet (voice) ──────────────────────────────────────────────
// Same canonical chain as voiceDraftOffer:
//   extractOfferIntake → fillOfferPacket → documents insert

async function stageOfferPacket(
  params: Record<string, unknown>,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  const contactId = String(params.contact_id ?? "").trim()
  const voiceInput = String(params.voice_input ?? params.address ?? "").trim()
  if (!contactId || !voiceInput) return { error: "contact_id and voice_input required" }

  // Brokerage check + agent_id for NAR-mandated BBA gate
  const { data: contact } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, agent_id")
    .eq("id", contactId)
    .eq("brokerage_id", session.brokerage_id)
    .maybeSingle()
  if (!contact) return { error: "Contact not found in your brokerage" }

  // Ownership: only the contact's assigned agent (or broker/admin) may stage
  // NAR-regulated artifacts on their behalf.
  const ownership = await requireContactOwnership(contact, session, supabase)
  if ("error" in ownership) return ownership

  // NAR 2024 Settlement: signed BBA required before an offer can be DISPATCHED.
  // Voice-staging is "drafting" — when no active BBA exists, we still allow the
  // offer DRAFT to stage so the agent doesn't have to redo the call later.
  // BUT we mark the offer document.metadata.requires_bba_first = true, which
  // the offer review page + e-sign dispatch gate (Commit L: submit-for-signature)
  // refuses to let the offer go out for signatures until the BBA is signed.
  //
  // The AI cockpit's response logic also checks for `needs_bba_intake` in the
  // return — when true, the AI captures BBA terms in the same call and stages
  // both packets (BBA via stage_bba_packet + offer here).
  let needsBBAIntake = false
  let activeBBAId: string | null = null
  if (contact.agent_id) {
    const { requireActiveBBA } = await import("@/lib/buyer-broker/gate")
    const bba = await requireActiveBBA({
      buyerContactId: contactId,
      agentId:        contact.agent_id as string,
      brokerageId:    session.brokerage_id,
    })
    if (bba.allowed && bba.agreementId) {
      activeBBAId = bba.agreementId
    } else {
      // Check if a draft BBA already exists in this same staging session
      const { data: draftBBA } = await supabase
        .from("buyer_broker_agreements")
        .select("id")
        .eq("buyer_contact_id", contactId)
        .eq("agent_id", contact.agent_id as string)
        .in("status", ["draft", "pending_signature"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle()
      if (draftBBA?.id) {
        activeBBAId = draftBBA.id as string
      } else {
        needsBBAIntake = true
      }
    }
  }

  try {
    const { extractOfferIntake } = await import("@/lib/workflow/intake/voice-to-offer")
    const { fillOfferPacket } = await import("@/lib/workflow/intake/form-fill-engine")

    const extracted = await extractOfferIntake({
      text: voiceInput,
      // §4 — the ElevenLabs webhook's own session row resolves the tenant
      // (see :164); nothing here comes from the caller's payload.
      brokerageId: session.brokerage_id,
      userId: session.user_id,
    })
    const state = extracted.intake.propertyState.value
    if (!state) {
      return {
        error: "Need state for offer forms. Ask the agent which state the property is in.",
        intake_so_far: extracted.intake,
      }
    }

    const filledPacket = await fillOfferPacket({
      intake: extracted.intake,
      brokerageId: session.brokerage_id,
    })

    const docMetadata = {
      packet_type: "offer",
      state,
      forms_count: filledPacket.forms.length,
      brokerage_forms_count: filledPacket.brokerageForms.length,
      agent_must_complete: filledPacket.agentMustComplete,
      audit: filledPacket.audit,
      source: "voice_intake_elevenlabs",
      // BBA dependency tracking — submit-for-signature gate (Commit L)
      // refuses to dispatch when this flag is set and no active BBA exists.
      requires_bba_first:      activeBBAId === null,
      linked_bba_id:           activeBBAId,
      needs_bba_intake_first:  needsBBAIntake,
    }

    const { data: doc, error } = await supabase
      .from("documents")
      .insert({
        brokerage_id: session.brokerage_id,
        contact_id: contactId,
        document_type: "offer",
        status: "needs_agent_input",
        state_code: state,
        metadata: docMetadata,
        content: JSON.stringify({ filledPacket, intake: extracted.intake }, null, 2),
      })
      .select("id")
      .maybeSingle()
    if (error || !doc) return { error: error?.message ?? "Could not create offer document" }

    // THE E&O AUDIT — see the note on the listing branch above. Both in-app
    // doors onto this pipeline record which fields the model filled; this
    // webhook did not, so an offer staged from a phone call reached the
    // FormWizard with an empty audit trail.
    try {
      const { recordAIFill } = await import("@/lib/workflow/intelligence/field-audit")
      await recordAIFill(doc.id, [...filledPacket.forms, ...filledPacket.brokerageForms])
    } catch (auditErr) {
      console.error("[voice/stageOfferPacket] recordAIFill failed (non-blocking):", auditErr)
    }

    // Also create the canonical `offers` row so the post-signed chain
    // (compliance.passed → recordSellerResponse → convertOfferToTransaction)
    // can take over once the buyer signs. Without this row, the voice
    // cockpit dispatch would terminate at documents.status='signed' and
    // never create a transaction. The two are cross-linked:
    //   documents.metadata.linked_offer_id  ↔  offers.metadata.linked_document_id
    const intake = extracted.intake
    // The financing TERM (wave 145, lane 145Z — m871): the platform roll-up in financing_type, the brokerage's own term
    // in financing_subtype (written after the insert, through the column's one writer).
    const { resolveFinancingWrite, persistFinancingSubtype } = await import("@/lib/offers/financing-subtype")
    const financingWrite = await resolveFinancingWrite(supabase as any, session.brokerage_id, intake.financingType.value)
    // The contract subtype the intake asked in the ONE canonical list (lane 145H Outside-lane 5: the writerless
    // offers.metadata.contract_subtype read by offerChecklistDimensions / submit-to-compliance gets its writer here).
    const intakeContractSubtype = (intake.contractType?.value as string | null) ?? null
    const offerInsert: Record<string, any> = {
      brokerage_id:     session.brokerage_id,
      contact_id:       contactId,
      listing_id:       (intake.listingId.value as string | null) ?? null,
      agent_id:         (contact as any).agent_id ?? null,
      property_address: [intake.propertyAddress.value, intake.propertyCity.value, intake.propertyState.value]
                          .filter(Boolean).join(", ") || null,
      offer_price:      (intake.offerPrice.value as number | null) ?? 0,
      earnest_money:    (intake.earnestMoneyAmount.value as number | null) ?? null,
      financing_type:   financingWrite.financing_type ?? (intake.financingType.value as string | null) ?? null,
      closing_date:     (intake.closeDate.value as string | null) ?? null,
      inspection_period_days:      (intake.inspectionDays.value as number | null) ?? null,
      appraisal_contingency_days:  (intake.appraisalDays.value as number | null) ?? null,
      financing_contingency_days:  (intake.financingDays.value as number | null) ?? null,
      down_payment_percent:        (intake.downPaymentPercent.value as number | null) ?? null,
      status:           "draft",
      esign_status:     "pending",
      esign_provider:   null,
      form_source:      "in_app",
      ai_extracted_data: { intake_snapshot: intake, source: "voice_intake_elevenlabs" },
      ai_extraction_status: "completed",
      ...(intakeContractSubtype ? { metadata: { contract_subtype: intakeContractSubtype } } : {}),
    }
    // tenant anchor (scope burn-down): pin the insert to the voice session's brokerage
    const { data: offerRow, error: offerInsertErr } = await supabase
      .from("offers")
      .insert({ ...offerInsert, brokerage_id: session.brokerage_id })
      .select("id")
      .maybeSingle()
    if (offerInsertErr) {
      console.warn("[voice/stageOfferPacket] offers row insert failed (continuing):", offerInsertErr.message)
    }
    if (offerRow?.id && financingWrite.financing_subtype) {
      const sub = await persistFinancingSubtype(supabase as any, { table: "offers", id: offerRow.id, brokerageId: session.brokerage_id, subtype: financingWrite.financing_subtype })
      if (!sub.ok) console.error(`[voice/stageOfferPacket] offer ${offerRow.id}: the financing term was not recorded — ${sub.error}`)
    }

    // Cross-link both rows so the webhook can find the offer from the
    // documents row at signature time + the FormWizard can find the offer
    // from the documents row at review time.
    if (offerRow?.id) {
      // tenant anchor (scope burn-down): update pinned to the just-created doc id
      // AND the session's brokerage.
      const { error: offerLinkErr } = await supabase
        .from("documents")
        .update({ metadata: { ...docMetadata, linked_offer_id: offerRow.id } })
        .eq("id", doc.id)
        .eq("brokerage_id", session.brokerage_id)
      if (offerLinkErr) console.error(`[agent-assistant] offer created but the draft document was not linked to it: ${offerLinkErr.message}`)
    }

    const contactName = `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim()
    // Review URL lands on the contact's offer-new page with the staged
    // documentId — FormWizard preloads the filled packet from the documents
    // row, the agent reviews + adjusts in the actual forms UI, then dispatches
    // to the configured e-sign provider (resolveESignProviderForActor cascade).
    const reviewUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/crm/contacts/${contactId}/offers/new?documentId=${doc.id}`

    // Post-call hand-off: email the agent with a review link. The AI tells
    // them aloud "I've staged the offer — check your email"; the email is the
    // artifact they review after the call. They open the link, review the
    // filled forms, and dispatch through the configured e-sign provider
    // (Dotloop / DocuSign / etc. — see lib/integrations/resolve-esign-provider).
    let emailedAt: string | null = null
    try {
      const { data: agentUser } = await supabase
        .from("users")
        .select("email, first_name")
        .eq("id", session.user_id)
        .maybeSingle()

      if (agentUser?.email) {
        const { sendEmail } = await import("@/lib/providers/messaging")
        const subject = `Offer staged for ${contactName} — review and send for signatures`
        const html = `<!DOCTYPE html><html><body style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#0f172a;max-width:640px;margin:0 auto;padding:24px;">
          <h2 style="margin:0 0 12px 0;">Your offer for ${contactName} is staged</h2>
          <p>Hi ${agentUser.first_name ?? "there"} — the AI captured the offer intake from your call and filled the ${state} state forms. Here's what to do next:</p>
          <ol>
            <li>Review the filled packet for accuracy</li>
            <li>Click <strong>Send for signature</strong> to dispatch via your configured e-sign provider</li>
            <li>Buyer signs through their portal; you get a webhook notification</li>
          </ol>
          <div style="margin:24px 0;">
            <a href="${reviewUrl}" style="display:inline-block;padding:12px 24px;background:#2563eb;color:#fff;border-radius:6px;text-decoration:none;font-weight:600;">Review & send for signatures →</a>
          </div>
          <p style="font-size:12px;color:#94a3b8;margin-top:32px;">
            Forms count: ${filledPacket.forms.length} · State: ${state}
            ${filledPacket.agentMustComplete?.length ? `<br/>Fields still needing your input: ${filledPacket.agentMustComplete.length}` : ""}
          </p>
        </body></html>`

        const sendResult = await sendEmail({
          to:          agentUser.email,
          subject,
          html,
          agentUserId: session.user_id,
          contactId,
        })
        if (sendResult.success) emailedAt = new Date().toISOString()
      }
    } catch (err: any) {
      // Email failure does not undo staging — the document exists in /crm.
      console.error("[voice/stageOfferPacket] post-stage email failed:", err?.message)
    }

    return {
      success: true,
      document_id: doc.id,
      contact_name: contactName,
      emailed_at: emailedAt,
      linked_bba_id: activeBBAId,
      needs_bba_intake: needsBBAIntake,
      spoken_summary: needsBBAIntake
        ? `Offer for ${contactName} is staged. There's no Buyer Broker Agreement on file yet — let's capture those terms now. Agreement type, commission percentage or flat, and who pays. I'll stage the BBA too and email you both review links. Review them, then tell me to send for signatures when you're ready — I won't send anything until you say so.`
        : emailedAt
        ? `Offer for ${contactName} is staged. I've emailed you the review link — open it, verify the filled forms look right, then tell me to send for signature or send it yourself from the review page. Nothing's been dispatched yet.`
        : `Offer for ${contactName} is staged in the CRM. Email send failed — open the contact's record after the call to review and send for signatures.`,
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Offer staging failed" }
  }
}

// ─── stage_bba_packet (voice) ────────────────────────────────────────────────
// Companion to stage_offer_packet. When the AI determines the buyer has no
// active BBA, it captures the BBA terms in the same conversation and stages
// a draft via this tool. The agent reviews + sends for signatures first;
// once signed (status='active'), the offer document's requires_bba_first
// flag is satisfied and submit-for-signature gate (Commit L) lets the offer
// go out too.

async function stageBBAPacket(
  params: Record<string, unknown>,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  const contactId = String(params.contact_id ?? "").trim()
  const voiceInput = String(params.voice_input ?? "").trim()
  if (!contactId || !voiceInput) return { error: "contact_id and voice_input required" }

  // Resolve buyer + agent_id (agents.id — BBA FKs agents not users)
  const { data: contact } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, agent_id")
    .eq("id", contactId)
    .eq("brokerage_id", session.brokerage_id)
    .maybeSingle()
  if (!contact) return { error: "Contact not found in your brokerage" }

  // Ownership: only the contact's assigned agent (or broker/admin) may draft
  // a BBA on their behalf.
  const ownership = await requireContactOwnership(contact, session, supabase)
  if ("error" in ownership) return ownership

  try {
    const { extractBBAIntake } = await import("@/lib/workflow/intake/voice-to-bba")
    const extracted = await extractBBAIntake({
      text: voiceInput,
      // §4 — the ElevenLabs webhook's own session row resolves the tenant
      // (see :164); nothing here comes from the caller's payload.
      brokerageId: session.brokerage_id,
      userId: session.user_id,
    })

    if (!extracted.readyToDraft) {
      // AI must capture more before drafting — return the missing questions
      // so ElevenLabs Conv AI can continue the conversation.
      return {
        error: "BBA intake incomplete — need more information before drafting.",
        missing_questions: extracted.missingQuestions,
        intake_so_far: extracted.intake,
        spoken_summary: "I need a few more details on the BBA before I can draft it.",
      }
    }

    // Map IntakeField → buyer_broker_agreements column shape
    const i = extracted.intake
    const agreementType  = (i.agreementType.value ?? "exclusive") as "exclusive" | "non_exclusive" | "showing_only" | "open"
    const commissionPct  = i.commissionPercentage.value ?? null
    const commissionFlat = i.commissionFlatAmount.value ?? null
    const commissionPayer = (i.commissionPayer.value ?? "seller") as "seller" | "buyer" | "split" | "either"

    if (commissionPct === null && commissionFlat === null && agreementType !== "showing_only") {
      return {
        error: "BBA requires either a commission percentage or flat amount (showing_only is the only exception).",
        missing_questions: [{ field: "commissionPercentage", question: "What's the commission percentage or flat amount?", severity: "must_ask" }],
      }
    }

    const today = new Date().toISOString().slice(0, 10)
    const ninetyD = new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString().slice(0, 10)

    // Create the draft BBA row directly (mirrors createBBADraftAction logic
    // but uses service client because the voice tool runs without an auth
    // session user — it has session.user_id from the agent_assistant_sessions
    // row, which we use as created_by).
    const { data: bba, error: bbaErr } = await supabase
      .from("buyer_broker_agreements")
      .insert({
        brokerage_id:           session.brokerage_id,
        buyer_contact_id:       contactId,
        agent_id:               contact.agent_id,
        agreement_type:         agreementType,
        commission_percentage:  commissionPct,
        commission_flat_amount: commissionFlat,
        commission_payer:       commissionPayer,
        commission_notes:       i.commissionNotes.value ?? null,
        geographic_scope:       i.geographicScope.value ?? null,
        property_type_scope:    i.propertyTypeScope.value ?? ["residential"],
        effective_date:         i.effectiveDate.value ?? today,
        expiration_date:        i.expirationDate.value ?? ninetyD,
        status:                 "draft",
        created_by:             session.user_id,
        notes:                  i.agentNotes.value ?? null,
      })
      .select("id")
      .single()

    if (bbaErr || !bba) return { error: bbaErr?.message ?? "Could not create BBA draft" }

    const contactName = `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim()
    const reviewUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/dashboard/buyer-broker-agreements?id=${bba.id}`

    // Post-call email handoff to the agent
    let emailedAt: string | null = null
    try {
      const { data: agentUser } = await supabase
        .from("users")
        .select("email, first_name")
        .eq("id", session.user_id)
        .maybeSingle()

      if (agentUser?.email) {
        const { sendEmail } = await import("@/lib/providers/messaging")
        const commissionLine = commissionPct !== null
          ? `${commissionPct}% paid by ${commissionPayer}`
          : commissionFlat !== null
          ? `$${commissionFlat.toLocaleString()} paid by ${commissionPayer}`
          : `terms in document`
        const subject = `Buyer Broker Agreement staged for ${contactName} — review and send for signature`
        const html = `<!DOCTYPE html><html><body style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#0f172a;max-width:640px;margin:0 auto;padding:24px;">
          <h2 style="margin:0 0 12px 0;">Buyer Broker Agreement staged</h2>
          <p>Hi ${agentUser.first_name ?? "there"} — captured the BBA terms with ${contactName} from your call. Here's what to do next:</p>
          <ol>
            <li>Review the agreement type + commission terms</li>
            <li>Click <strong>Send for signature</strong> to dispatch via your configured e-sign provider</li>
            <li>Buyer signs through their portal — once signed (status=active), the linked offer can go out for signatures too</li>
          </ol>
          <div style="margin:24px 0;">
            <a href="${reviewUrl}" style="display:inline-block;padding:12px 24px;background:#2563eb;color:#fff;border-radius:6px;text-decoration:none;font-weight:600;">Review & send for signature →</a>
          </div>
          <p style="font-size:12px;color:#94a3b8;margin-top:32px;">
            Type: ${agreementType} · Commission: ${commissionLine} · Expires: ${i.expirationDate.value ?? ninetyD}
          </p>
        </body></html>`

        const sendResult = await sendEmail({
          to:          agentUser.email,
          subject,
          html,
          agentUserId: session.user_id,
          contactId,
        })
        if (sendResult.success) emailedAt = new Date().toISOString()
      }
    } catch (err: any) {
      console.error("[voice/stageBBAPacket] post-stage email failed:", err?.message)
    }

    return {
      success:       true,
      bba_id:        bba.id,
      contact_name:  contactName,
      emailed_at:    emailedAt,
      spoken_summary: emailedAt
        ? `BBA for ${contactName} is staged. I've emailed you the review link — verify the terms, then tell me to send for signature when you're ready. If there's a staged offer too, I'll bundle them into one packet. Nothing's been dispatched yet.`
        : `BBA for ${contactName} is staged in the CRM. Email send failed — open it manually to review and send for signature.`,
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : "BBA staging failed" }
  }
}

// ─── lookup_contact ───────────────────────────────────────────────────────────

async function lookupContact(
  query: string,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  if (!query || query.length < 2) return { matches: [] }

  const phoneDigits = query.replace(/\D/g, "")
  const isPhone = phoneDigits.length >= 7
  // A spoken query is filter text, never filter syntax: the PostgREST separators are dropped before interpolation.
  const term = query.replace(/[%,()*\\]/g, " ").trim()
  if (!isPhone && term.length < 2) return { matches: [] }

  // WAVE 159 (lane 159A3): the search is the speaker's REACH, not the tenant — a plain agent's "find Maria" searched every
  // contact of the brokerage (names, emails, phones of other agents' clients). SURVIVOR: the one list scope
  // (lib/auth/agent-work-oversight.ts resolveAgentWorkListScope + applyAgentWorkListScope on contacts.agent_id).
  const scoped = await speakerListScope(session, supabase)
  if (!scoped.ok) return { error: scoped.error, matches: [], spoken_summary: scoped.error }
  const { applyAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  let q = applyAgentWorkListScope(supabase
    .from("contacts")
    .select("id, first_name, last_name, email, phone, contact_type, last_contacted_at"), scoped.scope, { agent: "agent_id", record: "contact" })
    .limit(5)

  if (isPhone) {
    q = q.ilike("phone", `%${phoneDigits.slice(-7)}%`)
  } else if (term.includes("@")) {
    q = q.ilike("email", `%${term}%`)
  } else {
    // Name search across first + last
    q = q.or(`first_name.ilike.%${term}%,last_name.ilike.%${term}%`)
  }

  const { data, error } = await q
  if (error) return { error: "I couldn't search your contacts right now.", matches: [], spoken_summary: "I couldn't search your contacts right now — try again in a moment." }
  return {
    matches: (data ?? []).map((c: any) => ({
      contact_id: c.id,
      name: `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || "(no name)",
      email: c.email,
      phone: c.phone,
      type: c.contact_type,
      last_contact: c.last_contacted_at,
    })),
  }
}

// ─── get_today_schedule ───────────────────────────────────────────────────────

async function getTodaySchedule(
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  if (!session.agent_id) return { appointments: [], message: "No agent profile for this session." }

  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)
  const endOfDay = new Date(startOfDay)
  endOfDay.setHours(23, 59, 59, 999)

  // Showings + activities scheduled today
  const [showings, activities] = await Promise.all([
    supabase
      .from("showings")
      .select("id, scheduled_at, listing_id, contact_id, notes")
      .eq("agent_id", session.agent_id)
      .gte("scheduled_at", startOfDay.toISOString())
      .lt("scheduled_at", endOfDay.toISOString())
      .order("scheduled_at", { ascending: true }),
    supabase
      .from("activities")
      .select("id, scheduled_at, activity_type, title, contact_id")
      .eq("agent_id", session.agent_id)
      .eq("status", "scheduled")
      .gte("scheduled_at", startOfDay.toISOString())
      .lt("scheduled_at", endOfDay.toISOString())
      .order("scheduled_at", { ascending: true }),
  ])

  const appointments = [
    ...(showings.data ?? []).map((s: any) => ({
      time: s.scheduled_at,
      type: "showing",
      title: s.notes ?? "Showing",
      listing_id: s.listing_id,
      contact_id: s.contact_id,
    })),
    ...(activities.data ?? []).map((a: any) => ({
      time: a.scheduled_at,
      type: a.activity_type,
      title: a.title,
      contact_id: a.contact_id,
    })),
  ].sort((a, b) => (a.time < b.time ? -1 : 1))

  return { appointments, count: appointments.length }
}

// ─── get_contact_details ──────────────────────────────────────────────────────

async function getContactDetails(
  contactId: string,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  if (!contactId) return { error: "contact_id required" }

  const { data: c } = await supabase
    .from("contacts")
    .select(
      "id, first_name, last_name, email, phone, contact_type, contact_persona, last_contacted_at, engagement_score, dnc_status, notes, status",
    )
    .eq("id", contactId)
    .eq("brokerage_id", session.brokerage_id)
    .maybeSingle()

  if (!c) return { error: "Contact not found in your brokerage" }

  const { data: recentActivities } = await supabase
    .from("activities")
    .select("activity_type, title, scheduled_at, status")
    .eq("contact_id", contactId)
    .order("scheduled_at", { ascending: false })
    .limit(5)

  return {
    contact_id: c.id,
    name: `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || "(no name)",
    email: c.email,
    phone: c.phone,
    type: c.contact_type,
    persona: c.contact_persona,
    status: c.status,
    do_not_contact: !!c.dnc_status,
    engagement_score: c.engagement_score,
    last_contact: c.last_contacted_at,
    notes: c.notes,
    recent_activities: recentActivities ?? [],
  }
}

// ─── log_activity ─────────────────────────────────────────────────────────────

async function logActivity(
  contactId: string,
  activityType: string,
  notes: string,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  if (!contactId || !notes) return { error: "contact_id + notes required" }

  // Verify contact belongs to this brokerage
  const { data: contact } = await supabase
    .from("contacts")
    .select("id")
    .eq("id", contactId)
    .eq("brokerage_id", session.brokerage_id)
    .maybeSingle()
  if (!contact) return { error: "Contact not found" }

  const { data, error } = await supabase
    .from("activities")
    .insert({
      brokerage_id: session.brokerage_id,
      agent_id: session.agent_id,
      contact_id: contactId,
      activity_type: activityType,
      title: notes.slice(0, 100),
      notes,
      status: "completed",
      completed_at: new Date().toISOString(),
    })
    .select("id")
    .maybeSingle()

  if (error || !data) return { error: error?.message ?? "Failed to log activity" }

  // Bump contacts.last_contacted_at so the CRM reflects the touchpoint.
  await sentinelWrite(
    supabase,
    supabase
      .from("contacts")
      .update({ last_contacted_at: new Date().toISOString() })
      .eq("id", contactId),
    {
      table: "contacts",
      flow: "voice_admin_log_activity_recency_stamp",
      brokerageId: session.brokerage_id,
      reason:
        "recency stamp mirroring the activities row that was just inserted AND error-checked above; the activity is the record of the touchpoint, this only keeps the CRM's 'last touched' column agreeing with it",
    },
  )

  // Surface the spoken action on the manager bus → the Command Center's "managers talking".
  const { surfaceVoiceActionOnBus } = await import("@/lib/voice/voice-bus")
  await surfaceVoiceActionOnBus({
    brokerageId: session.brokerage_id,
    tool: "log_activity",
    message: `Voice admin logged a ${activityType} (${notes.slice(0, 60)})`,
    entityType: "contact", entityId: contactId, contactId,
  }, supabase)

  return { success: true, activity_id: data.id }
}

// ─── create_task ──────────────────────────────────────────────────────────────

async function createTask(
  title: string,
  dueDate: string | null,
  contactId: string | null,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  if (!title) return { error: "title required" }
  // tasks.assigned_to_agent_id / created_by_agent_id FK → agents.id (NOT users.id).
  // The session row carries the resolved agent_id; using user_id here violates the FK.
  if (!session.agent_id) return { error: "This account isn't linked to an agent profile, so I can't file a task." }

  const { data, error } = await supabase
    .from("tasks")
    .insert({
      brokerage_id: session.brokerage_id,
      assigned_to_agent_id: session.agent_id,
      created_by_agent_id: session.agent_id,
      title,
      priority: "normal",
      due_date: dueDate ?? undefined,
      contact_id: contactId ?? undefined,
      status: "pending",
    })
    .select("id, title, due_date")
    .maybeSingle()

  if (error || !data) return { error: error?.message ?? "Failed to create task" }

  const { surfaceVoiceActionOnBus } = await import("@/lib/voice/voice-bus")
  await surfaceVoiceActionOnBus({
    brokerageId: session.brokerage_id,
    tool: "create_task",
    message: `Voice admin created the task "${data.title}"${data.due_date ? ` (due ${data.due_date})` : ""}`,
    entityType: contactId ? "contact" : "task", entityId: data.id, contactId: contactId ?? null,
  }, supabase)

  return { success: true, task_id: data.id, title: data.title, due_date: data.due_date }
}

// ─── send_portal_message ──────────────────────────────────────────────────────

async function sendPortalMessage(
  contactId: string,
  bodyText: string,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  if (!contactId || !bodyText) return { error: "contact_id + body required" }

  const { data: contact } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, email, phone, agent_id, dnc_status, call_stop_flag, tcpa_consent, contact_type, status")
    .eq("id", contactId)
    .eq("brokerage_id", session.brokerage_id)
    .maybeSingle()

  if (!contact) return { error: "Contact not found" }
  // dnc_status is the canonical "do not contact" gate (TCPA-level).
  // call_stop_flag is the agent-toggled hard stop. Either blocks.
  if (contact.dnc_status === true) {
    return { error: "Contact is on the Do Not Call list — message blocked." }
  }
  if (contact.call_stop_flag === true) {
    return { error: "Contact has requested no further communication (call_stop_flag) — message blocked." }
  }

  // Kernel-level outbound compliance gate (brand voice + Them-First + fair
  // housing + content scans). Portal messages bypass TCPA (no phone/email
  // touch) but content quality + brand voice still apply.
  try {
    const { evaluateTenantOutbound: evaluateOutbound } = await import("@/lib/kernel/tenant-config-reads") // 86C: sessionless — tenant from the verified session row
    const compliance = await evaluateOutbound({
      actorContext: {
        userId:      session.user_id,
        brokerageId: session.brokerage_id,
        role:        "agent",
      },
      journeyType:  (contact.contact_type as any) === "seller" ? "seller" : "buyer",
      persona:      "other",
      messageType:  "in_app",
      content:      bodyText,
      contact: {
        id:                   contact.id,
        first_name:           contact.first_name ?? "",
        last_name:            contact.last_name ?? "",
        email:                contact.email ?? undefined,
        phone:                contact.phone ?? undefined,
        contact_type:         contact.contact_type ?? "buyer",
        tcpa_consent:         contact.tcpa_consent ?? false,
        dnc_status:           contact.dnc_status ?? false,
        isa_reengage_allowed: false,
        status:               contact.status ?? undefined,
        brokerage_id:         session.brokerage_id,
      },
    })
    if (compliance.allowed === false) {
      return {
        error: compliance.blockedReason ?? "Message blocked by compliance gate.",
        violations: compliance.violations,
        spoken_summary: "I can't send that message — it didn't pass compliance. Try again with different wording.",
      }
    }
  } catch (err: any) {
    // Compliance evaluator failure should not bypass — fail CLOSED on portal sends.
    console.error("[voice/sendPortalMessage] compliance evaluator threw:", err?.message)
    return { error: "Compliance check failed — message not sent. Try again or escalate to admin." }
  }

  const { data, error } = await supabase
    .from("client_portal_messages")
    .insert({
      contact_id: contactId,
      agent_id: contact.agent_id ?? session.agent_id,
      brokerage_id: session.brokerage_id,
      direction: "agent_to_client",
      channel: "portal",
      read: false,
      body: bodyText,
      read_at: null,
    })
    .select("id")
    .maybeSingle()

  if (error || !data) return { error: error?.message ?? "Failed to send message" }

  const { surfaceVoiceActionOnBus } = await import("@/lib/voice/voice-bus")
  await surfaceVoiceActionOnBus({
    brokerageId: session.brokerage_id,
    tool: "send_portal_message",
    message: `Voice admin sent a portal message to ${contact.first_name ?? "a client"} (${bodyText.slice(0, 50)})`,
    entityType: "contact", entityId: contactId, contactId,
  }, supabase)

  return { success: true, message_id: data.id, preview: bodyText.slice(0, 80) }
}

// ─── get_active_listings ──────────────────────────────────────────────────────

async function getActiveListings(
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  if (!session.agent_id) return { listings: [] }
  const { data } = await supabase
    .from("listings")
    .select("id, address, city, state, list_price, bedrooms, bathrooms, sqft, status, lifecycle_stage")
    .eq("agent_id", session.agent_id)
    .in("status", ["active", "coming_soon"])
    .is("deleted_at", null)
    .order("listing_date", { ascending: false })
    .limit(10)
  return { listings: data ?? [], count: data?.length ?? 0 }
}

// ─── get_pending_offers ───────────────────────────────────────────────────────

async function getPendingOffers(
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  if (!session.agent_id) return { offers: [] }
  const { data } = await supabase
    .from("offers")
    .select(
      "id, offer_number, offer_price, status, response_deadline, financing_type, contact_id, listing_id, property_address",
    )
    .eq("agent_id", session.agent_id)
    .in("status", ["pending", "countered", "submitted"])
    .order("submitted_at", { ascending: false })
    .limit(10)
  return { offers: data ?? [], count: data?.length ?? 0 }
}

// ─── get_transactions_in_progress ─────────────────────────────────────────────

async function getTransactionsInProgress(
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  if (!session.agent_id) return { transactions: [] }
  const { data } = await supabase
    .from("transactions")
    .select("id, deal_name, status, stage, property_address, close_date, contact_id, purchase_price")
    .eq("agent_id", session.agent_id)
    .in("status", ["under_contract"])
    .is("deleted_at", null)
    .order("close_date", { ascending: true })
    .limit(10)
  return { transactions: data ?? [], count: data?.length ?? 0 }
}

// ─── get_recent_messages ──────────────────────────────────────────────────────

async function getRecentMessages(
  contactId: string | null,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  // WAVE 159 (lane 159A3): a staff-lane session (no agents row) read the newest portal messages of the WHOLE tenant — an
  // office broker another office's clients, an ISA every agent's conversations. The list is now the speaker's reach
  // (resolveAgentWorkListScope on client_portal_messages.agent_id); a named contact was already proven at the boundary.
  const scoped = await speakerListScope(session, supabase)
  if (!scoped.ok) return { error: scoped.error, messages: [], spoken_summary: scoped.error }
  const { applyAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  let q = applyAgentWorkListScope(supabase
    .from("client_portal_messages")
    .select("id, contact_id, direction, body, channel, read, created_at"), scoped.scope, { agent: "agent_id", record: "contact", id: "contact_id" })
    .order("created_at", { ascending: false })
    .limit(10)
  if (contactId) q = q.eq("contact_id", contactId)
  if (session.agent_id) q = q.eq("agent_id", session.agent_id)
  const { data, error } = await q
  if (error) return { error: "I couldn't read your recent messages right now.", messages: [], spoken_summary: "I couldn't read your recent messages right now — try again in a moment." }
  return {
    messages: (data ?? []).map((m: any) => ({
      contact_id: m.contact_id,
      from: m.direction === "agent_to_client" ? "you" : "client",
      preview: (m.body as string).slice(0, 120),
      channel: m.channel,
      read: m.read,
      ts: m.created_at,
    })),
  }
}

// ─── update_contact_status ────────────────────────────────────────────────────

async function updateContactStatus(
  contactId: string,
  status: string,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  if (!contactId || !status) return { error: "contact_id + status required" }

  // VOCABULARY GATE (2026-08-31). This status arrives from a model-composed
  // tool call (the ElevenLabs tool description even suggests 'cold'/'closed'/
  // 'unsubscribed', none of which contacts.status carries). The m587 CHECK
  // refuses out-of-vocabulary writes at the database, and supabase-js RESOLVES
  // that refusal (§3) — so without this gate the voice agent would tell the
  // user "done" while nothing moved. canonicalContactStatus is the tolerant
  // reader (maps retired spellings like 'nurturing'/'hot_lead' onto their
  // survivors); an unmappable value is refused WITH the vocabulary named, so
  // the agent can re-ask instead of guessing.
  const canonicalStatus = canonicalContactStatus(status)
  if (!canonicalStatus) {
    return { error: `"${status}" is not a contact status. Valid statuses: ${CONTACT_STATUSES.join(", ")}.` }
  }

  const { data, error } = await supabase
    .from("contacts")
    .update({ status: canonicalStatus, updated_at: new Date().toISOString() })
    .eq("id", contactId)
    .eq("brokerage_id", session.brokerage_id)
    .select("id, first_name, last_name, status")
    .maybeSingle()

  if (error || !data) return { error: error?.message ?? "Update failed — contact not in your brokerage" }
  return {
    success: true,
    contact_id: data.id,
    name: `${data.first_name ?? ""} ${data.last_name ?? ""}`.trim(),
    new_status: data.status,
  }
}

// ─── read_form_status (voice) ────────────────────────────────────────────────
// The AI voice agent can OPEN any staged packet (offer / listing / BBA) and
// read the fill status field-by-field back to the agent. Used when the agent
// hasn't supplied enough info — the AI walks the unfilled fields aloud so the
// agent can answer them in real time instead of staging and reopening later.

async function readFormStatus(
  params: Record<string, unknown>,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  const documentId = String(params.document_id ?? "").trim()
  if (!documentId) return { error: "document_id required" }

  const { data: doc } = await supabase
    .from("documents")
    .select("id, document_type, status, state_code, content, metadata, brokerage_id, contact_id")
    .eq("id", documentId)
    .eq("brokerage_id", session.brokerage_id)
    .maybeSingle()
  if (!doc) return { error: "Document not found in your brokerage" }

  // Ownership: when the document is tied to a contact, only the contact's
  // assigned agent (or broker/admin) may have the AI read its content aloud.
  if (doc.contact_id) {
    const { data: docContact } = await supabase
      .from("contacts")
      .select("agent_id, first_name")
      .eq("id", doc.contact_id)
      .maybeSingle()
    if (docContact) {
      const ownership = await requireContactOwnership(docContact, session, supabase)
      if ("error" in ownership) return ownership
    }
  }

  let filledPacket: any = {}
  try {
    const parsed = JSON.parse((doc.content as string | null) ?? "{}")
    filledPacket = parsed?.filledPacket ?? {}
  } catch { /* old docs may not be JSON — fall through */ }

  // Build a flat list of (form, field, value/empty) tuples the AI can read aloud
  const forms = [...(filledPacket.forms ?? []), ...(filledPacket.brokerageForms ?? [])]
  const filledByForm: Array<{ form: string; filled_count: number; unfilled: string[] }> = []
  const allUnfilled: Array<{ form: string; field: string; reason: string }> = []
  let highConf = 0, medConf = 0, lowConf = 0

  for (const f of forms) {
    const filled = (f.filledFields ?? []) as Array<{ fieldName: string; confidence: string }>
    const unfilled = (f.unfilled ?? []) as Array<{ fieldName: string; reason: string }>
    for (const ff of filled) {
      if (ff.confidence === "high") highConf++
      else if (ff.confidence === "medium") medConf++
      else if (ff.confidence === "low") lowConf++
    }
    filledByForm.push({
      form: f.formName ?? f.formId,
      filled_count: filled.length,
      unfilled: unfilled.map(u => u.fieldName),
    })
    for (const u of unfilled) {
      allUnfilled.push({ form: f.formName ?? f.formId, field: u.fieldName, reason: u.reason })
    }
  }

  const meta = (doc.metadata as Record<string, unknown>) ?? {}
  const agentMustComplete = (meta.agent_must_complete as string[]) ?? filledPacket.agentMustComplete ?? []

  // Compose plain-English spoken summary the AI can use directly
  const docLabel =
    doc.document_type === "offer" ? "offer" :
    doc.document_type === "listing_agreement" ? "listing agreement" :
    doc.document_type
  const spoken_summary = allUnfilled.length === 0
    ? `The ${docLabel} packet is fully filled — ${highConf} high-confidence fields. Ready to send.`
    : `The ${docLabel} packet has ${highConf + medConf + lowConf} fields filled. Still need: ${allUnfilled.slice(0, 10).map(u => u.field).join(", ")}${allUnfilled.length > 10 ? `, and ${allUnfilled.length - 10} more` : ""}. Want me to walk through them?`

  return {
    success: true,
    document_id: documentId,
    document_type: doc.document_type,
    state_code: doc.state_code,
    forms: filledByForm,
    unfilled_fields: allUnfilled,
    agent_must_complete: agentMustComplete,
    confidence_breakdown: { high: highConf, medium: medConf, low: lowConf },
    spoken_summary,
  }
}

// ─── fill_form_field (voice) ─────────────────────────────────────────────────
// Single-field voice fill. The AI uses this when walking unfilled fields one
// at a time: "Next field is closing date — typical default is 45 days from
// today. Want default?" → agent says "default" → AI calls fill_form_field with
// value="default" → tool resolves the suggested_default and writes it.
//
// Storage model recap:
//   - Originals (state-form schemas + brokerage PDFs) are READ-ONLY.
//   - Each fill is a NEW row in documents — never mutates the source.
//   - This tool mutates only documents.content (the intake snapshot) on the
//     same row, which represents this fill instance — not the template.

function inferModeFromDocumentType(t: string): "offer" | "bba" | "listing" | null {
  if (t === "offer") return "offer"
  if (t === "listing_agreement") return "listing"
  // BBAs live in buyer_broker_agreements, not documents — so this tool only
  // targets offer + listing documents. BBA field walking can be added later
  // when we surface BBA drafts as document rows too.
  return null
}

async function fillFormField(
  params: Record<string, unknown>,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  const documentId = String(params.document_id ?? "").trim()
  const fieldName  = String(params.field_name ?? "").trim()
  const rawValue   = params.value
  if (!documentId || !fieldName) return { error: "document_id and field_name required" }
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === "") {
    return { error: "value required (or 'default' to apply the suggested default)" }
  }

  const { data: doc } = await supabase
    .from("documents")
    .select("id, brokerage_id, contact_id, document_type, status, content, metadata")
    .eq("id", documentId)
    .eq("brokerage_id", session.brokerage_id)
    .maybeSingle()
  if (!doc) return { error: "Document not found in your brokerage" }

  // Ownership: only the contact's assigned agent (or broker/admin) may edit fills
  if (doc.contact_id) {
    const { data: docContact } = await supabase
      .from("contacts")
      .select("agent_id, first_name")
      .eq("id", doc.contact_id)
      .maybeSingle()
    if (docContact) {
      const ownership = await requireContactOwnership(docContact, session, supabase)
      if ("error" in ownership) return ownership
    }
  }

  // Refuse once the doc is past the editable window
  if (doc.status === "pending_signature" || doc.status === "signed" || doc.status === "cancelled") {
    return {
      error: `Document is ${doc.status} — fields can no longer be edited.`,
      spoken_summary: `That packet is ${doc.status} — I can't change its fields now.`,
    }
  }

  const mode = inferModeFromDocumentType(doc.document_type as string)
  if (!mode) return { error: `fill_form_field doesn't yet support document_type=${doc.document_type}` }

  const { getFieldDef, resolveSuggestedDefault } = await import("@/lib/state-forms/field-defs")
  const def = getFieldDef(mode, fieldName)
  if (!def) return { error: `Unknown field "${fieldName}" for ${mode}` }

  // Resolve "default" sentinel
  let value: unknown = rawValue
  if (typeof rawValue === "string" && rawValue.trim().toLowerCase() === "default") {
    if (def.suggested_default === undefined || def.suggested_default === null) {
      return {
        error: `Field "${def.label}" has no safe default — agent must provide a value.`,
        spoken_summary: `${def.label} doesn't have a typical default — what value should I use?`,
      }
    }
    value = resolveSuggestedDefault(def.suggested_default)
  }

  // Type coercion + validation
  switch (def.type) {
    case "number":
    case "money":
    case "percent": {
      const n = typeof value === "number" ? value : parseFloat(String(value).replace(/[$,%]/g, "").trim())
      if (isNaN(n)) return { error: `"${value}" is not a valid number for ${def.label}` }
      value = n
      break
    }
    case "boolean": {
      const s = String(value).trim().toLowerCase()
      value = s === "true" || s === "yes" || s === "y" || s === "1" || s === "default" && def.suggested_default === true
      break
    }
    case "enum": {
      const allowed = def.enum_values ?? []
      const v = String(value).trim().toLowerCase().replace(/\s+/g, "_")
      if (!allowed.includes(v)) {
        return {
          error: `"${value}" is not a valid option for ${def.label}. Choose from: ${allowed.join(", ")}`,
          spoken_summary: `That's not a valid option for ${def.label}. Pick one of: ${allowed.join(", ")}`,
        }
      }
      value = v
      break
    }
    case "date": {
      // resolveSuggestedDefault returns ISO string for sentinels; otherwise
      // accept what the agent says. Loose validation — agent can speak natural
      // dates later if we add NL-date parsing.
      value = String(value).trim()
      break
    }
    case "list": {
      if (Array.isArray(value)) break
      // Accept comma-separated or single value
      const s = String(value).trim()
      value = s ? s.split(/\s*,\s*/) : []
      break
    }
    default: {
      // text, party, address — keep as string
      value = String(value).trim()
    }
  }

  // Load existing intake from documents.content
  let parsed: any = {}
  try { parsed = JSON.parse((doc.content as string | null) ?? "{}") } catch { /* ignore */ }
  const intake = (parsed.intake && typeof parsed.intake === "object") ? parsed.intake : {}
  const filledPacket = (parsed.filledPacket && typeof parsed.filledPacket === "object") ? parsed.filledPacket : {}

  // Update intake field with confidence=high (agent explicitly confirmed)
  intake[fieldName] = {
    value,
    confidence: "high",
    sourceSpan: null,
    note: rawValue === "default" ? `agent applied default (${String(def.suggested_default)})` : "agent confirmed via voice",
  }

  // Re-run the form-fill engine so the form fields update with the new value.
  // No-op for unsupported modes but keeps the source of truth consistent.
  if (mode === "offer") {
    try {
      const { fillOfferPacket } = await import("@/lib/workflow/intake/form-fill-engine")
      const refreshed = await fillOfferPacket({ intake, brokerageId: session.brokerage_id })
      Object.assign(filledPacket, refreshed)
    } catch (err: any) {
      console.warn("[voice/fillFormField] refill engine failed:", err?.message)
    }
  } else if (mode === "listing") {
    try {
      const { fillListingPacket } = await import("@/lib/workflow/intake/form-fill-engine")
      const refreshed = await fillListingPacket({ intake, brokerageId: session.brokerage_id })
      Object.assign(filledPacket, refreshed)
    } catch (err: any) {
      console.warn("[voice/fillFormField] refill engine failed:", err?.message)
    }
  }

  const newContent = JSON.stringify({ ...parsed, intake, filledPacket }, null, 2)
  const { error: writeErr } = await supabase
    .from("documents")
    .update({ content: newContent, updated_at: new Date().toISOString() })
    .eq("id", documentId)
  if (writeErr) return { error: `Could not save: ${writeErr.message}` }

  // Count remaining unfilled (REQUIRED-only — non-required can be skipped)
  const registry = mode === "offer"
    ? (await import("@/lib/state-forms/field-defs")).OFFER_FIELD_DEFS
    : (await import("@/lib/state-forms/field-defs")).LISTING_FIELD_DEFS
  const remainingRequired = Object.values(registry).filter(d => {
    if (!d.required) return false
    const f = intake[d.id]
    return !f || f.value === null || f.value === undefined || f.confidence === "missing" || f.confidence === "low"
  }).map(d => d.label)

  // WAVE 155 (155R7 request 1): "the form's own packet owner decides" — the document's mode → the packet tool that stages it
  // → that tool's manager, resolved for THIS call (fails closed to null on an unknown mode).
  const { voiceToolOwnerForCall } = await import("@/lib/voice/tool-registry")
  const { MANAGERS } = await import("@/lib/kernel/manager-registry")
  return {
    success: true,
    ownerManager: voiceToolOwnerForCall("fill_form_field", { formMode: mode }, MANAGERS),
    field: def.label,
    value,
    applied_default: rawValue === "default",
    remaining_required: remainingRequired.length,
    remaining_required_labels: remainingRequired.slice(0, 5),
    spoken_summary: remainingRequired.length === 0
      ? `Got it. ${def.label} is ${formatForSpeech(value, def.type)}. All required fields are filled — you can review and dispatch.`
      : `Got it. ${def.label} is ${formatForSpeech(value, def.type)}. ${remainingRequired.length} required field${remainingRequired.length === 1 ? "" : "s"} left.`,
  }
}

function formatForSpeech(v: unknown, t: "text" | "number" | "money" | "percent" | "date" | "enum" | "boolean" | "party" | "address" | "list"): string {
  if (v === null || v === undefined) return "blank"
  if (Array.isArray(v)) return v.join(", ")
  if (t === "money") return `$${Number(v).toLocaleString()}`
  if (t === "percent") return `${v}%`
  if (t === "boolean") return v ? "yes" : "no"
  return String(v)
}

// ─── next_unfilled_field (voice) ─────────────────────────────────────────────
// Returns the next required-but-unfilled field with its label, hint, and the
// suggested default if one exists. The AI reads this back to the agent and
// then calls fill_form_field with their answer (or "default").

async function nextUnfilledField(
  params: Record<string, unknown>,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  const documentId = String(params.document_id ?? "").trim()
  if (!documentId) return { error: "document_id required" }

  const { data: doc } = await supabase
    .from("documents")
    .select("id, brokerage_id, contact_id, document_type, status, content")
    .eq("id", documentId)
    .eq("brokerage_id", session.brokerage_id)
    .maybeSingle()
  if (!doc) return { error: "Document not found in your brokerage" }

  if (doc.contact_id) {
    const { data: docContact } = await supabase
      .from("contacts")
      .select("agent_id, first_name")
      .eq("id", doc.contact_id)
      .maybeSingle()
    if (docContact) {
      const ownership = await requireContactOwnership(docContact, session, supabase)
      if ("error" in ownership) return ownership
    }
  }

  const mode = inferModeFromDocumentType(doc.document_type as string)
  if (!mode) return { error: `next_unfilled_field doesn't yet support document_type=${doc.document_type}` }

  const { OFFER_FIELD_DEFS, LISTING_FIELD_DEFS, resolveSuggestedDefault } =
    await import("@/lib/state-forms/field-defs")
  const registry = mode === "offer" ? OFFER_FIELD_DEFS : LISTING_FIELD_DEFS

  let parsed: any = {}
  try { parsed = JSON.parse((doc.content as string | null) ?? "{}") } catch { /* ignore */ }
  const intake = (parsed.intake && typeof parsed.intake === "object") ? parsed.intake : {}

  // Pick the next required-and-unfilled field in declaration order
  const next = Object.values(registry).find(d => {
    if (!d.required) return false
    const f = intake[d.id]
    return !f || f.value === null || f.value === undefined || f.confidence === "missing" || f.confidence === "low"
  })

  if (!next) {
    return {
      success: true,
      done: true,
      spoken_summary: "All required fields are filled. You can review and dispatch when ready.",
    }
  }

  const resolvedDefault = next.suggested_default !== undefined && next.suggested_default !== null
    ? resolveSuggestedDefault(next.suggested_default)
    : null

  const defaultClause = resolvedDefault !== null
    ? ` — typical default is ${formatForSpeech(resolvedDefault, next.type)}, say "default" to use it`
    : ""

  return {
    success: true,
    done: false,
    field_name:        next.id,
    field_label:       next.label,
    field_type:        next.type,
    enum_values:       next.enum_values ?? null,
    suggested_default: resolvedDefault,
    hint:              next.hint,
    spoken_summary: `${next.hint}${defaultClause}`,
  }
}

// ─── get_morning_briefing (voice) ────────────────────────────────────────────
// Composes the agent's top-priority action queue into a spoken briefing the
// voice cockpit can open the session with: "Good morning — three things to
// act on today. Maria viewed 123 Main twice yesterday. Bob's BBA expires in
// four days. James's offer is at day 14 with no response. Want to start
// with Maria?" Reads from the canonical composeAgentActionQueue (6 sources).

async function getMorningBriefing(
  params: Record<string, unknown>,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  const limit = Math.max(1, Math.min(5, Number(params.limit ?? 3)))

  if (!session.agent_id) {
    return {
      success: true,
      items: [],
      spoken_summary: "I don't see an agent profile for this session, so there's no action queue to brief on. Talk to your broker about getting your agent record set up.",
    }
  }

  const { composeAgentActionQueue } = await import("@/lib/agent-action-queue/composer")
  let queue
  try {
    queue = await composeAgentActionQueue(supabase as any, {
      agentUserId: session.user_id,
      agentsId:    session.agent_id,
      brokerageId: session.brokerage_id,
      limit:       12,
    })
  } catch (err: any) {
    console.error("[voice/getMorningBriefing] queue compose failed:", err?.message)
    return {
      error: "Could not compose the action queue.",
      spoken_summary: "I couldn't pull your action queue just now — try again in a minute or check the dashboard.",
    }
  }

  const top = queue.items.slice(0, limit)
  if (top.length === 0) {
    return {
      success: true,
      items: [],
      total_impact_sum: 0,
      spoken_summary: "Your action queue is clear — no items above the priority threshold. Good time to prospect or catch up on past clients.",
    }
  }

  // Compose a natural spoken summary: "Three things today. <title 1>. <title 2>. <title 3>."
  const opener =
    top.length === 1 ? "One thing to act on right now."
    : top.length === 2 ? "Two things on the action queue."
    : `${top.length} things on the action queue, top priority first.`

  const lines = top.map((item, i) => {
    const lead = top.length > 1 ? `${i + 1}. ` : ""
    const detail = item.detail ? ` — ${item.detail}` : ""
    // The figure is spoken WITH its basis ("based on your 4 closed deals"); an item with no figure says so.
    const impact = item.impactDollars && item.impactDollars > 0
      ? ` Worth roughly $${Math.round(item.impactDollars).toLocaleString()}${item.impactNote ? `, ${item.impactNote}` : ""}.`
      : item.impactNote ? ` ${item.impactNote}.` : ""
    return `${lead}${item.title}${detail}.${impact}`
  })

  const unestimated = queue.unestimatedCount ?? 0
  const totalImpactSentence = (queue.totalImpactSum > 1000
    ? ` Total potential impact on the full queue is around $${Math.round(queue.totalImpactSum).toLocaleString()}.`
    : "") + (unestimated > 0
    ? ` ${unestimated === 1 ? "One item has" : `${unestimated} items have`} no impact estimate — no commission recorded${queue.totalImpactSum > 1000 ? ", so the total leaves them out" : ""}.`
    : "")

  const spoken_summary = `${opener} ${lines.join(" ")}${totalImpactSentence} Which one do you want to start with?`

  return {
    success: true,
    items: top.map(t => ({
      id:            t.id,
      source:        t.source,
      title:         t.title,
      detail:        t.detail,
      contact_id:    t.contactId,
      contact_name:  t.contactName,
      transaction_id: t.transactionId,
      listing_id:    t.listingId,
      impact_dollars: t.impactDollars,
      impact_note:   t.impactNote ?? null,
      priority:      t.priority,
      resolve_href:  t.resolveHref,
    })),
    total_impact_sum: queue.totalImpactSum,
    unestimated_count: queue.unestimatedCount ?? 0,
    count_by_source:  queue.countBySource,
    spoken_summary,
  }
}

// ─── dispatch_transaction_packet (voice) ─────────────────────────────────────
// Combined e-sign dispatch: when an agent has BOTH a staged BBA and a staged
// offer for the same buyer, send them in ONE e-sign envelope so the buyer
// signs both at once. Per NAR 2024, the BBA still has to be signed before
// the offer is presented to the seller — bundling them in the same packet
// to the BUYER is the correct UX (buyer signs both in sequence within the
// envelope; offer is held until BBA section is signed).

async function dispatchTransactionPacket(
  params: Record<string, unknown>,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  const contactId       = String(params.contact_id ?? "").trim()
  const offerDocumentId = params.offer_document_id ? String(params.offer_document_id) : null
  const bbaId           = params.bba_id ? String(params.bba_id) : null
  /** When true (default), the AI can be called with ONLY contact_id and we
   *  auto-resolve the most recent draftable BBA + offer for that buyer.
   *  Agent can say "send Jane's offer for signature" without quoting IDs. */
  const autoResolve     = params.auto_resolve === false ? false : true

  if (!contactId) return { error: "contact_id required" }

  // Brokerage check + resolve buyer + agent_id for e-sign provider routing
  const { data: contact } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, email, agent_id")
    .eq("id", contactId)
    .eq("brokerage_id", session.brokerage_id)
    .maybeSingle()
  if (!contact)        return { error: "Contact not found in your brokerage" }
  if (!contact.email)  return { error: "Buyer has no email — cannot dispatch for signature" }

  // Ownership: only the contact's assigned agent (or broker/admin) may send
  // NAR-regulated artifacts for them.
  const ownership = await requireContactOwnership(contact, session, supabase)
  if ("error" in ownership) return ownership

  // Verify both artifacts belong to this brokerage + buyer.
  // When the agent didn't quote IDs, auto-resolve the most recent dispatchable
  // BBA (status='draft') + offer (status='needs_agent_input' or 'draft_ready')
  // for this contact. The AI uses this when the agent says "send Jane's offer
  // for signature" — we look up Jane's staged packet from the contact record.
  let bba: any = null
  let offerDoc: any = null

  if (bbaId) {
    const { data } = await supabase
      .from("buyer_broker_agreements")
      .select("id, status, agreement_type, commission_percentage, commission_flat_amount, commission_payer")
      .eq("id", bbaId)
      .eq("brokerage_id", session.brokerage_id)
      .eq("buyer_contact_id", contactId)
      .maybeSingle()
    if (!data) return { error: "BBA not found in your brokerage" }
    if (data.status !== "draft" && data.status !== "pending_signature") {
      return { error: `BBA is already ${data.status} — cannot bundle into a new packet` }
    }
    bba = data
  } else if (autoResolve) {
    const { data } = await supabase
      .from("buyer_broker_agreements")
      .select("id, status, agreement_type, commission_percentage, commission_flat_amount, commission_payer")
      .eq("brokerage_id", session.brokerage_id)
      .eq("buyer_contact_id", contactId)
      .eq("status", "draft")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    bba = data ?? null
  }

  if (offerDocumentId) {
    const { data } = await supabase
      .from("documents")
      .select("id, status, document_type, state_code, metadata")
      .eq("id", offerDocumentId)
      .eq("brokerage_id", session.brokerage_id)
      .eq("contact_id", contactId)
      .maybeSingle()
    if (!data)                                   return { error: "Offer document not found in your brokerage" }
    if (data.document_type !== "offer")          return { error: "Document is not an offer" }
    if (data.status !== "needs_agent_input" && data.status !== "draft_ready") {
      return { error: `Offer is already ${data.status} — cannot bundle into a new packet` }
    }
    offerDoc = data
  } else if (autoResolve) {
    const { data } = await supabase
      .from("documents")
      .select("id, status, document_type, state_code, metadata")
      .eq("brokerage_id", session.brokerage_id)
      .eq("contact_id", contactId)
      .eq("document_type", "offer")
      .in("status", ["needs_agent_input", "draft_ready"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    offerDoc = data ?? null
  }

  if (!bba && !offerDoc) {
    return {
      error: "No staged BBA or offer found for this buyer.",
      spoken_summary: `${contact.first_name ?? "This buyer"} has no draft BBA or staged offer ready to send. Stage one first.`,
    }
  }

  // Resolve the agent's configured e-sign provider (user-scope > brokerage)
  let resolved: any
  try {
    const { resolveESignProviderForActor } = await import("@/lib/integrations/resolve-esign-provider")
    resolved = await resolveESignProviderForActor({
      brokerageId: session.brokerage_id,
      userId:      session.user_id,
    })
  } catch (err: any) {
    return { error: err?.message ?? "No e-sign provider configured. Add credentials in Settings → Integrations." }
  }

  // 1. Create ONE transaction in the e-sign provider
  const txReq = await resolved.provider.createTransaction({
    propertyAddress: bba && offerDoc
      ? "BBA + Offer packet"
      : bba ? "Buyer Broker Agreement" : "Offer packet",
    transactionType: "purchase",
    // The agentId this used to pass is gone from CreateTransactionRequest (m374):
    // all six providers scope the transaction by the account in their own
    // credentials, so there was never an id for this caller to supply.
    contactId,
  })
  if (!txReq.success || !txReq.externalTransactionId) {
    return { error: txReq.error ?? "Provider createTransaction failed" }
  }
  const externalTxId = txReq.externalTransactionId

  // 2. Attach both artifacts as separate forms in the same envelope
  const formsToAttach: Array<{ formName: string; formData?: Record<string, any> }> = []
  if (bba) {
    const commissionLine = bba.commission_percentage !== null
      ? `${bba.commission_percentage}% paid by ${bba.commission_payer}`
      : bba.commission_flat_amount !== null
      ? `$${bba.commission_flat_amount} paid by ${bba.commission_payer}`
      : "see document"
    formsToAttach.push({
      formName: `Buyer Broker Agreement (${bba.agreement_type})`,
      formData: { commission: commissionLine, agreement_type: bba.agreement_type, bba_id: bba.id },
    })
  }
  if (offerDoc) {
    formsToAttach.push({
      formName: `Purchase Offer (${offerDoc.state_code})`,
      formData: { offer_document_id: offerDoc.id, state: offerDoc.state_code },
    })
  }
  await resolved.provider.attachForms({
    externalTransactionId: externalTxId,
    forms: formsToAttach,
  })

  // 3. Send ONE signature request to the buyer
  const signers = [{
    email: contact.email,
    name:  [contact.first_name, contact.last_name].filter(Boolean).join(" ") || "Buyer",
    role:  "buyer",
  }]
  const send = await resolved.provider.sendForSignature({
    externalTransactionId: externalTxId,
    documentId:            offerDoc?.id ?? bba?.id ?? externalTxId,
    signers,
    message: bba && offerDoc
      ? "Please review and sign both the Buyer Broker Agreement and the Purchase Offer."
      : bba
      ? "Please review and sign your Buyer Broker Agreement."
      : "Please review and sign your purchase offer.",
  })
  if (!send.success) {
    return { error: send.error ?? "Provider sendForSignature failed" }
  }

  // 4. Update both artifact statuses
  if (bba) {
    const { error: bbaPendingErr } = await supabase
      .from("buyer_broker_agreements")
      .update({
        status:               "pending_signature",
        signed_method:        resolved.providerName === "dotloop" ? "dotloop" : "docusign",
        signature_request_id: externalTxId,
      })
      .eq("id", bba.id)
    if (bbaPendingErr) console.error(`[agent-assistant] envelope sent but the buyer-broker agreement was not marked pending_signature: ${bbaPendingErr.message}`)
  }
  if (offerDoc) {
    const { error: offerDocPendingErr } = await supabase
      .from("documents")
      .update({
        status: "pending_signature",
        metadata: {
          ...((offerDoc as any).metadata ?? {}),
          signature_request_id: externalTxId,
          dispatched_via:       resolved.providerName,
          dispatched_at:        new Date().toISOString(),
          bundled_with_bba_id:  bba?.id ?? null,
        },
      })
      .eq("id", offerDoc.id)
    if (offerDocPendingErr) console.error(`[agent-assistant] envelope sent but the offer document was not marked pending_signature: ${offerDocPendingErr.message}`)

    // Mirror the envelope id onto the linked `offers` row so the post-signed
    // chain (compliance.passed → ACCEPTED → convertOfferToTransaction) can
    // find the offer at webhook time. Without this, the voice-cockpit chain
    // dead-ended at documents.status='signed' and no transaction was created.
    const linkedOfferId = (offerDoc as any).metadata?.linked_offer_id as string | undefined
    if (linkedOfferId) {
      const { error: offerSubmittedErr } = await supabase
        .from("offers")
        .update({
          provider_envelope_id: externalTxId,
          esign_provider:       resolved.providerName,
          esign_status:         "sent",
          esign_sent_at:        new Date().toISOString(),
          form_source:          resolved.providerName,
          status:               "submitted",
        })
        .eq("id", linkedOfferId)
      if (offerSubmittedErr) console.error(`[agent-assistant] envelope sent but the offer was not marked submitted (the signed-webhook convergence will not find it): ${offerSubmittedErr.message}`)
    }
  }

  const contactName = [contact.first_name, contact.last_name].filter(Boolean).join(" ") || "Buyer"
  return {
    success: true,
    external_transaction_id: externalTxId,
    provider: resolved.providerName,
    artifacts_sent: { bba_id: bba?.id ?? null, offer_document_id: offerDoc?.id ?? null },
    spoken_summary: bba && offerDoc
      ? `Both the BBA and the offer for ${contactName} are out for signature via ${resolved.providerName}. ${contact.first_name ?? "The buyer"} will get one packet with both. Webhook updates land on the document records as they sign.`
      : bba
      ? `BBA for ${contactName} is out for signature via ${resolved.providerName}.`
      : `Offer for ${contactName} is out for signature via ${resolved.providerName}.`,
  }
}

// ─── whos_slipping (voice) — round-36 phantom closure ────────────────────────
// Canonical home: the steer-my-day digest (lib/intelligence/steer-my-day-runner
// getSteerMyDay — the SAME fused lead-warmth + lifetime-health work queue the
// dashboard reads) spoken through the existing pure formatter
// (lib/voice/voice-report-format.spokenSteerDay). Read-only, agent-scoped when
// the session has an agents profile (contacts/leads.agent_id = agents.id).

async function whosSlipping(
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  // WAVE 159 (lane 159A3): a session with no agents row (a principal on the staff lane, an ISA) got the TENANT's work-first
  // queue — every agent's slipping clients by name — and a multi-office broker every office's. The queue is now filtered by
  // the speaker's reach before a single name is resolved: contacts by the one list scope (contacts.agent_id), leads only
  // for a seat the lead desk admits (lib/auth/lead-visibility.ts — agents see contacts only, CLAUDE.md §5), and the tenant's
  // planned-send counts only for a tenant-wide seat. Every read's error is read (fail closed).
  const scoped = await speakerListScope(session, supabase)
  if (!scoped.ok) return { error: scoped.error, spoken_summary: scoped.error }
  const { getSteerMyDay } = await import("@/lib/intelligence/steer-my-day-runner")
  const wide = await getSteerMyDay(supabase, session.brokerage_id, {
    agentId: session.agent_id ?? undefined,
    topN: 50,
  })

  // Resolve display names for the work-first ids (contacts + leads) — INSIDE the speaker's reach; an id the scoped read
  // does not return is dropped from the queue, never named.
  const names: Record<string, string> = {}
  const keep = new Set<string>()
  const contactIds = wide.workFirst.filter((w) => w.kind === "contact").map((w) => w.id)
  const leadIds = wide.workFirst.filter((w) => w.kind === "lead").map((w) => w.id)
  const { applyAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  if (contactIds.length > 0) {
    const { data, error } = await applyAgentWorkListScope(supabase
      .from("contacts").select("id, first_name, last_name"), scoped.scope, { agent: "agent_id", record: "contact" })
      .in("id", contactIds)
    if (error) return { error: "I couldn't read your clients right now.", spoken_summary: "I couldn't read your clients right now — try again in a moment." }
    for (const c of (data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>) {
      keep.add(c.id)
      const n = `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim()
      if (n) names[c.id] = n
    }
  }
  if (leadIds.length > 0) {
    const { data: seat, error: seatErr } = await supabase.from("users").select("user_type, platform_role").eq("id", session.user_id).maybeSingle()
    if (seatErr) return { error: "I couldn't verify your role right now.", spoken_summary: "I couldn't verify your role right now — try again in a moment." }
    const { resolveLeadVisibility, applyLeadRowScope } = await import("@/lib/auth/lead-visibility")
    const lv = await resolveLeadVisibility(supabase as never, {
      userId: session.user_id, brokerageId: session.brokerage_id,
      userType: (seat as { user_type?: string | null } | null)?.user_type ?? null,
      platformRole: (seat as { platform_role?: string | null } | null)?.platform_role ?? null,
    })
    if (lv.allowed) {
      const { data, error } = await applyLeadRowScope(supabase
        .from("leads").select("id, first_name, last_name").eq("brokerage_id", session.brokerage_id), lv.scope)
        .in("id", leadIds)
      if (error) return { error: "I couldn't read the lead desk right now.", spoken_summary: "I couldn't read the lead desk right now — try again in a moment." }
      for (const l of (data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>) {
        keep.add(l.id)
        const n = `${l.first_name ?? ""} ${l.last_name ?? ""}`.trim()
        if (n) names[l.id] = n
      }
    } else if (lv.status === "unresolved") {
      return { error: "I couldn't verify the lead desk right now.", spoken_summary: "I couldn't verify the lead desk right now — try again in a moment." }
    }
  }
  const kept = wide.workFirst.filter((w) => keep.has(w.id))
  const { assembleSteerMyDay } = await import("@/lib/intelligence/steer-my-day")
  const steer = assembleSteerMyDay({
    healthRanked: kept.filter((w) => w.kind === "contact").map((w) => ({ contactId: w.id, score: w.score, band: w.band, priority: w.priority, drivers: w.drivers })),
    leadRanked: kept.filter((w) => w.kind === "lead").map((w) => ({ leadId: w.id, score: w.score, band: w.band, priority: w.priority, drivers: w.drivers })),
    plannedDay: scoped.scope.kind === "tenant" ? { ...wide.planned, touches: [] } as never : { total: 0, willSend: 0, blocked: 0, touches: [] } as never,
    topN: 3,
  })

  const { spokenSteerDay } = await import("@/lib/voice/voice-report-format")
  return {
    success: true,
    headline: steer.headline,
    work_first: steer.workFirst.map((w) => ({ ...w, name: names[w.id] ?? null })),
    planned: steer.planned,
    spoken_summary: spokenSteerDay(steer, names),
  }
}

// ─── explain_touches (voice) — round-36 phantom closure ──────────────────────
// Canonical home: the decision-receipts trail (lib/intelligence/
// decision-receipts-runner.getContactDecisionReceipts — every send, every
// skip/block WITH its reason, opens/replies) spoken through the existing pure
// formatter (spokenReceipts). Read-only; contact must be in the session's
// brokerage.

async function explainTouches(
  params: Record<string, unknown>,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  let contactId = String(params.contact_id ?? "").trim() || null
  let contactName: string | null = null

  if (contactId) {
    const { data: c } = await supabase
      .from("contacts").select("id, first_name, last_name")
      .eq("id", contactId).eq("brokerage_id", session.brokerage_id).maybeSingle()
    if (!c) return { error: "Contact not found in your brokerage" }
    contactName = `${(c as any).first_name ?? ""} ${(c as any).last_name ?? ""}`.trim() || null
  } else {
    const q = String(params.person_query ?? params.query ?? "").replace(/[%,()*\\]/g, " ").trim()
    if (q.length < 2) return { error: "contact_id or person_query required", spoken_summary: "Whose touches should I explain? Give me the name." }
    // WAVE 159 (lane 159A3): the name is matched inside the speaker's REACH (resolveAgentWorkListScope on contacts.agent_id),
    // not the tenant — "explain the touches on Garcia" read another agent's client's send/skip trail by name.
    const scoped = await speakerListScope(session, supabase)
    if (!scoped.ok) return { error: scoped.error, spoken_summary: scoped.error }
    const { applyAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
    const { data, error } = await applyAgentWorkListScope(supabase
      .from("contacts").select("id, first_name, last_name"), scoped.scope, { agent: "agent_id", record: "contact" })
      .or(`first_name.ilike.%${q}%,last_name.ilike.%${q}%`)
      .limit(5)
    if (error) return { error: "I couldn't search your contacts right now.", spoken_summary: "I couldn't search your contacts right now — try again in a moment." }
    const rows = (data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>
    if (rows.length === 0) return { error: `No contact matching "${q}"`, spoken_summary: `I don't see a contact matching "${q}".` }
    if (rows.length > 1) return { error: "ambiguous", spoken_summary: `There are ${rows.length} contacts matching "${q}" — give me the full name.` }
    contactId = rows[0].id
    contactName = `${rows[0].first_name ?? ""} ${rows[0].last_name ?? ""}`.trim() || null
  }

  const { getContactDecisionReceipts } = await import("@/lib/intelligence/decision-receipts-runner")
  const receipts = await getContactDecisionReceipts(supabase, contactId!, session.brokerage_id)
  const { spokenReceipts } = await import("@/lib/voice/voice-report-format")
  return {
    success: true,
    contact_id: contactId,
    receipts: receipts.slice(0, 10),
    spoken_summary: spokenReceipts(contactName, receipts),
  }
}

// ─── get_income_truth (voice) — round-36 phantom closure ─────────────────────
// Canonical home: the Income Truth engine's persisted snapshot — the SAME
// income_forecast_gap_analysis + income_gap_recommended_actions rows the
// dashboard's getLatestGapAction reads, with the SAME agent self-scope
// (agents.id from the session). Read-only.

async function getIncomeTruth(
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  if (!session.agent_id) {
    return { success: true, snapshot: null, actions: [], spoken_summary: "Income Truth is agent-scoped and this session has no agent profile — a broker can see the brokerage view on the dashboard." }
  }

  const { data: snap } = await supabase
    .from("income_forecast_gap_analysis")
    .select("*")
    .eq("agent_id", session.agent_id)
    .eq("brokerage_id", session.brokerage_id)
    .order("analysis_date", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!snap) {
    return { success: true, snapshot: null, actions: [], spoken_summary: "No income analysis has run yet — it computes nightly, or you can trigger it from the Income Truth dashboard." }
  }

  const { data: actions } = await supabase
    .from("income_gap_recommended_actions")
    .select("action_rank, action_title, action_description, estimated_gci_impact_cents, priority_score, status")
    .eq("gap_analysis_id", (snap as any).id)
    .in("status", ["open", "in_progress"])
    .order("priority_score", { ascending: false })
    .limit(5)

  const s = snap as Record<string, any>
  const dollars = (cents: number | null | undefined) =>
    cents == null ? null : Math.round(cents / 100)
  const gap = dollars(s.gap_to_goal_cents)
  const goal = dollars(s.annual_goal_cents)
  const projected = dollars(s.projected_year_end_cents) ?? 0
  const ytd = dollars(s.ytd_gci_cents) ?? 0

  const gapLine = goal == null
    ? `You're at $${ytd.toLocaleString()} GCI year-to-date, projecting $${projected.toLocaleString()} by year end — set an annual goal on the dashboard to get a gap read.`
    : gap != null && gap > 0
      ? `You're at $${ytd.toLocaleString()} GCI year-to-date, projecting $${projected.toLocaleString()} against a $${goal.toLocaleString()} goal — a $${gap.toLocaleString()} gap.`
      : `You're at $${ytd.toLocaleString()} GCI year-to-date and projecting $${projected.toLocaleString()} — on pace for your $${(goal ?? 0).toLocaleString()} goal.`
  // What the projection LEAVES OUT (sphere contacts with no referral value estimated), said with it — never an assumed
  // amount folded in silently (wave 159, lane 159C follow-up 4).
  const projectionNote = projectionNoteFromDiagnostics(s.diagnostics)
  // And what the sphere dollars it DOES count are based on ("… based on your N closed deals"), said after the left-out sentence.
  const projectionBasis = projectionBasisFromDiagnostics(s.diagnostics)

  // Every action's money through the ONE reader (lib/finance/commission-leak-policy.ts storedImpact): a figure is
  // spoken with its basis, a missing one as "Impact not estimated — no commission recorded", never as $0.
  type ActionRow = { action_rank: number | null; action_title: string | null; action_description: string | null; estimated_gci_impact_cents: number | null; priority_score: number | null; status: string | null }
  const readable = ((actions ?? []) as ActionRow[]).map((a) => {
    const impact = storedImpact(a.estimated_gci_impact_cents, a.action_description)
    return { ...a, action_description: impact.description, estimated_gci_impact_cents: impact.dollars != null ? a.estimated_gci_impact_cents : null, impact: impact.words }
  })
  const top = readable.slice(0, 3)
  const actionLine = top.length === 0
    ? " No open recommended actions this week."
    : ` This week's top ${top.length === 1 ? "action" : "actions"}: ${top.map((a, i) =>
        `${top.length > 1 ? `${i + 1}. ` : ""}${a.action_title} (${a.impact})`,
      ).join(". ")}.`

  return {
    success: true,
    snapshot: {
      analysis_date: s.analysis_date,
      ytd_gci_cents: s.ytd_gci_cents,
      annual_goal_cents: s.annual_goal_cents,
      projected_year_end_cents: s.projected_year_end_cents,
      gap_to_goal_cents: s.gap_to_goal_cents,
      gap_to_goal_pct: s.gap_to_goal_pct,
      projection_note: projectionNote,
      projection_basis_note: projectionBasis,
    },
    // Read through storedImpact: a not-estimated row carries null cents and the words, so the assistant never reads 0 as $0.
    actions: readable,
    spoken_summary: `${gapLine}${projectionNote ? ` ${projectionNote}` : ""}${projectionBasis ? ` ${projectionBasis}` : ""}${actionLine}`,
  }
}

// ─── book_studio_session (voice) — round-36 phantom closure ──────────────────
// Canonical home: lib/voice/studio-session.voiceStudioSession — the GATED
// content-calendar batch (planStudioSession → commissionStudioSession → the
// Video Director's commissionVideo per reel, each landing at pending_review;
// the Director's Fair-Housing/compliance gate runs per reel; nothing
// auto-publishes). Idempotent per session key.

async function bookStudioSession(
  params: Record<string, unknown>,
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
) {
  const transcript = String(params.transcript ?? params.command ?? params.duration ?? "a week of content").trim()
  const { voiceStudioSession } = await import("@/lib/voice/studio-session")
  const r = await voiceStudioSession({
    brokerageId: session.brokerage_id,
    agentUserId: session.user_id,
    transcript,
  }, supabase)
  return {
    success: r.ok,
    stage: r.stage,
    session_id: r.sessionId ?? null,
    commissioned: r.commissioned ?? 0,
    skipped: r.skipped ?? 0,
    spoken_summary: r.spoken,
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function jsonToolError(message: string) {
  return NextResponse.json({ result: { error: message } })
}

// ─── THE ARBITER AT THE TOOL BOUNDARY (wave 152, lane 152I) ─────────────────────
// Zero-code intrusion: the governance lives HERE, at the one door every spoken tool call passes, not inside each handler.
//   intercept      → POST above (signed webhook, session row, never a body-supplied tenant)
//   typed instruction → ToolInstruction (the registry row's category / authority / gates / outbound / telco / NAR flags + the
//                    owning manager from VOICE_TOOL_MANAGER)
//   policy decision → allow · deny (registry, role, authority, declared identity gate, unverifiable hold) · rewrite (a model-sent
//                    `confirm` with no live hold becomes a fresh read-back) · hold (a state change waits for the speaker)
//   execute        → runTool, only for allow / rewrite / a released hold
//   audit          → one agent_assistant_tool_calls row per decision, denials included, with the decision and the instruction

/** The tools whose handler reads `params.confirm` before a state change (each flips the buyer-financing gate). A model's own
 *  `confirm: true` is a probabilistic output — it is honoured only against a hold THIS session persisted for exactly these
 *  parameters (test:manager-ownership-matrix holds this set equal to the handlers that read `params.confirm`, stripped source).
 *  WAVE 159 (159A3, R-11): the hold also governs the registry's DEAL-DECISION group (isDealDecisionTool — read from the registry
 *  row per call, so it is not restated here); those handlers never read `params.confirm` — the boundary releases them only by
 *  the read-back's one-time token (governDealDecisionConfirm). */
const HELD_FOR_SPOKEN_CONFIRM: ReadonlySet<string> = new Set(["lender_confirm_financials", "confirm_buyer_financials"])

/** WAVE 153 (153O, typed instruction + taint): where each input of a tool call comes from. Only the VERIFIED classes decide tenant,
 *  role and authority; the model's tool name and parameters are DATA that the registry, the declared identity gates and the spoken
 *  confirm must admit — free text inside a parameter can never name a recipient, raise authority, pick a tool or cross a tenant. */
const TOOL_INPUT_TRUST = Object.freeze({
  tool_name: "model_output", parameters: "model_output", tenant: "verified_session_row", actor_role: "verified_users_row",
  authority: "tool_registry", recipient: "typed_parameter_behind_declared_identity_gates",
})
/** How long a read-back waits for the speaker's "confirm" before it expires and must be read back again. */
const SPOKEN_CONFIRM_HOLD_TTL_MS = 10 * 60 * 1000
/** WAVE 159 (159A3, R-11): a DEAL-DECISION read-back is confirmed in the same breath or not at all — two minutes. */
const DEAL_DECISION_HOLD_TTL_MS = 2 * 60 * 1000

/** The audit rows never keep a deal-decision confirm token in clear (wave 159 R-11) — the hold row keeps only its hash. */
function auditedInput(params: Record<string, unknown>): Record<string, unknown> {
  return params && typeof params === "object" && "confirm_token" in params ? { ...params, confirm_token: "[redacted]" } : params
}

type ToolInstruction = {
  tool: string
  registered: boolean
  category?: string
  authority?: string
  gates?: string[]
  is_outbound?: boolean
  is_telco_initiating?: boolean
  is_nar_regulated?: boolean
  manager?: string | null
  held_for_spoken_confirm?: boolean
  deal_decision?: boolean
}

type ToolGovernance = {
  decision: "allow" | "deny" | "rewrite" | "hold"
  stage: string
  reason?: string
  /** token_hash … readback: a DEAL-DECISION hold only (wave 159 R-11) — what the read-back resolved and who may confirm it. */
  hold?: { digest: string; expires_at: string; token_hash?: string; user_id?: string; offer_id?: string; terms?: DealDecisionHoldSubject["terms"]; readback?: string }
  released_hold?: string
}

/** The parameters a read-back named, minus the confirm flag itself — the speaker confirms exactly what was read back. */
function spokenConfirmDigest(params: Record<string, unknown>): string {
  const canon = Object.keys(params)
    .filter((k) => k !== "confirm" && params[k] !== undefined && params[k] !== null && String(params[k]).trim() !== "")
    .sort()
    .map((k) => [k, String(params[k]).trim().toLowerCase()])
  return createHash("sha256").update(JSON.stringify(canon)).digest("hex").slice(0, 32)
}

function confirmRequested(params: Record<string, unknown>): boolean {
  const raw = String(params.confirm ?? "").toLowerCase()
  return params.confirm === true || raw === "true" || raw === "yes"
}

/**
 * THE HOLD, PERSISTED. A confirm is honoured only when this session holds an unexpired, unreleased read-back for the same tool and
 * the same parameters; the release is a compare-and-set on that hold row (`tool_output->>hold_released_at IS NULL`, counted), so a
 * replayed or concurrent confirm cannot release it twice. No live hold → REWRITE: the confirm is dropped and the handler reads the
 * request back again (a fresh hold). An unreadable hold store → DENY (fail closed: nothing changes on an unverifiable confirm).
 */
async function governSpokenConfirm(
  supabase: ReturnType<typeof createServiceClient>,
  session: SessionRow,
  toolName: string,
  params: Record<string, unknown>,
  now: Date,
  opts: { dealDecision: boolean } = { dealDecision: false },
): Promise<{ decision: "deny"; reason: string } | { decision: "go"; params: Record<string, unknown>; governance: ToolGovernance; release?: DealDecisionConfirmation }> {
  if (opts.dealDecision) return governDealDecisionConfirm(supabase, session, toolName, params, now)
  if (!HELD_FOR_SPOKEN_CONFIRM.has(toolName) || !confirmRequested(params)) {
    return { decision: "go", params, governance: { decision: "allow", stage: "dispatch" } }
  }
  const digest = spokenConfirmDigest(params)
  const floor = new Date(now.getTime() - SPOKEN_CONFIRM_HOLD_TTL_MS).toISOString()
  const { data: rows, error } = await supabase
    .from("agent_assistant_tool_calls")
    .select("id, tool_output, ts")
    .eq("session_id", session.id)
    .eq("brokerage_id", session.brokerage_id)
    .eq("tool_name", toolName)
    .gte("ts", floor)
    .order("ts", { ascending: false })
    .limit(25)
  if (error) return { decision: "deny", reason: "I couldn't verify your earlier confirmation, so nothing was changed — ask me again and I'll read it back." }
  const live = ((rows ?? []) as Array<{ id: string; tool_output: Record<string, any> | null }>).find((r) => {
    const g = r.tool_output?.governance
    return g?.decision === "hold" && g?.hold?.digest === digest && !r.tool_output?.hold_released_at
  })
  const withoutConfirm = Object.fromEntries(Object.entries(params).filter(([k]) => k !== "confirm"))
  if (!live) {
    return { decision: "go", params: withoutConfirm, governance: { decision: "rewrite", stage: "hold", reason: "a confirm arrived with no live read-back for these details — read back again" } }
  }
  const { data: released, error: releaseErr } = await supabase
    .from("agent_assistant_tool_calls")
    .update({ tool_output: { ...(live.tool_output ?? {}), hold_released_at: now.toISOString() } })
    .eq("id", live.id)
    .eq("session_id", session.id)
    .is("tool_output->>hold_released_at", null)
    .select("id")
  if (releaseErr) return { decision: "deny", reason: "I couldn't verify your earlier confirmation, so nothing was changed — ask me again and I'll read it back." }
  if ((released ?? []).length !== 1) {
    return { decision: "go", params: withoutConfirm, governance: { decision: "rewrite", stage: "hold", reason: "that read-back was already confirmed once — read back again" } }
  }
  return { decision: "go", params, governance: { decision: "allow", stage: "hold_released", released_hold: live.id } }
}

/**
 * WAVE 159 (lane 159A3, review R-11) — THE SAME HOLD, for the registry's DEAL-DECISION group (same hold rows on
 * agent_assistant_tool_calls, same compare-and-set release, same ledgered release in POST). A model never performs a legal act on
 * its own, so a deal decision is never released by a `confirm: true` or by the model's own words: only by the ONE-TIME TOKEN the
 * read-back handed out, matched by its hash, on a hold that is
 *   · this session's (the lookup is pinned to session.id — another session's token finds nothing),
 *   · this seat's (hold.user_id === the session's user),
 *   · inside DEAL_DECISION_HOLD_TTL_MS (an expired hold is outside the lookup), and released never before (a replay refuses),
 * and whose offer and terms are the ones the model restates, if it restates any (another offer, a changed price, reason or note
 * each refuse). Every refusal here is a DENY — audited, said to the speaker, nothing runs. A call with no confirm at all goes on
 * to the handler, which only reads the offer back. On release the handler gets the hold's own offer and terms
 * (DealDecisionConfirmation), never the model's.
 */
async function governDealDecisionConfirm(
  supabase: ReturnType<typeof createServiceClient>,
  session: SessionRow,
  toolName: string,
  params: Record<string, unknown>,
  now: Date,
): Promise<{ decision: "deny"; reason: string } | { decision: "go"; params: Record<string, unknown>; governance: ToolGovernance; release?: DealDecisionConfirmation }> {
  const token = typeof params.confirm_token === "string" ? params.confirm_token.trim() : ""
  const clean = Object.fromEntries(Object.entries(params).filter(([k]) => k !== "confirm" && k !== "confirm_token"))
  if (!token && !confirmRequested(params)) {
    return { decision: "go", params: clean, governance: { decision: "allow", stage: "read_back" } }
  }
  const again = "Ask me again and I'll read the offer back."
  if (!token) return { decision: "deny", reason: `A deal decision is recorded only with the confirmation from its read-back, so nothing was recorded. ${again}` }
  const floor = new Date(now.getTime() - DEAL_DECISION_HOLD_TTL_MS).toISOString()
  const { data: rows, error } = await supabase
    .from("agent_assistant_tool_calls")
    .select("id, tool_output, ts")
    .eq("session_id", session.id)
    .eq("brokerage_id", session.brokerage_id)
    .eq("tool_name", toolName)
    .gte("ts", floor)
    .order("ts", { ascending: false })
    .limit(25)
  if (error) return { decision: "deny", reason: `I couldn't verify your confirmation, so nothing was recorded. ${again}` }
  const tokenHash = createHash("sha256").update(token).digest("hex")
  const live = ((rows ?? []) as Array<{ id: string; tool_output: Record<string, any> | null }>).find((r) => {
    const g = r.tool_output?.governance
    return g?.decision === "hold" && typeof g?.hold?.token_hash === "string" && g.hold.token_hash === tokenHash
  })
  if (!live) return { decision: "deny", reason: `That confirmation doesn't match a read-back I gave you in this conversation in the last two minutes, so nothing was recorded. ${again}` }
  if (live.tool_output?.hold_released_at) return { decision: "deny", reason: "That read-back was already confirmed once, so nothing was recorded again." }
  const hold = (live.tool_output?.governance?.hold ?? {}) as NonNullable<ToolGovernance["hold"]>
  if (!hold.offer_id || !hold.terms || !hold.readback || hold.user_id !== session.user_id || !(Date.parse(hold.expires_at) > now.getTime())) {
    return { decision: "deny", reason: `That confirmation isn't yours to give, or it has expired, so nothing was recorded. ${again}` }
  }
  const restatedOffer = String(clean.offer_id ?? "").trim()
  if (restatedOffer && restatedOffer !== hold.offer_id) {
    return { decision: "deny", reason: `That confirmation was for a different offer, so nothing was recorded. ${again}` }
  }
  const changed = await changedDealTerm(clean, hold.terms)
  if (changed) return { decision: "deny", reason: `The ${changed} you just gave isn't the one I read back, so nothing was recorded. Ask me again with the new terms and I'll read them back.` }
  const { data: released, error: releaseErr } = await supabase
    .from("agent_assistant_tool_calls")
    .update({ tool_output: { ...(live.tool_output ?? {}), hold_released_at: now.toISOString() } })
    .eq("id", live.id)
    .eq("session_id", session.id)
    .is("tool_output->>hold_released_at", null)
    .select("id")
  if (releaseErr) return { decision: "deny", reason: `I couldn't verify your confirmation, so nothing was recorded. ${again}` }
  if ((released ?? []).length !== 1) return { decision: "deny", reason: "That read-back was already confirmed once, so nothing was recorded again." }
  return {
    decision: "go",
    params: { ...clean, offer_id: hold.offer_id },
    governance: { decision: "allow", stage: "hold_released", released_hold: live.id },
    release: { holdId: live.id, sessionId: session.id, offerId: hold.offer_id, terms: hold.terms, readback: hold.readback, confirmedAt: now.toISOString() },
  }
}

/** The first term the model RESTATED differently from the read-back (price, counter price, reason, note), or null. */
async function changedDealTerm(params: Record<string, unknown>, terms: NonNullable<ToolGovernance["hold"]>["terms"]): Promise<string | null> {
  const said = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== ""
  const price = params.counter_price ?? params.price
  if (said(price)) {
    const { parseSpokenPrice } = await import("@/lib/voice/spoken-values")
    if (parseSpokenPrice(price as string | number) !== (terms?.counter_price ?? null)) return "price"
  }
  const norm = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
  if (said(params.reason) && norm(params.reason) !== norm(terms?.reason)) return "reason"
  if (said(params.notes) && norm(params.notes) !== norm(terms?.notes)) return "note"
  return null
}

/** A refusal is a DECISION: audited with its stage and the typed instruction, then said to the speaker. */
async function denyToolCall(
  supabase: ReturnType<typeof createServiceClient>,
  session: SessionRow,
  toolName: string,
  params: Record<string, unknown>,
  instruction: ToolInstruction,
  start: number,
  stage: string,
  message: string,
) {
  await sentinelWrite(supabase, supabase.from("agent_assistant_tool_calls").insert({
    brokerage_id: session.brokerage_id,
    session_id: session.id,
    tool_name: toolName,
    tool_input: auditedInput(params),
    tool_output: { governance: { decision: "deny", stage, reason: message, instruction }, instruction_trust: { proposed: { tool: toolName, parameter_keys: Object.keys(params ?? {}).slice(0, 40) }, approved: null, inputs_trust: TOOL_INPUT_TRUST } },
    success: false,
    error_message: message,
    latency_ms: Date.now() - start,
    ts: new Date(start).toISOString(),
  }), { table: "agent_assistant_tool_calls", flow: "assistant_tool_call_audit", brokerageId: session.brokerage_id, reason: "audit row of a refused tool call (the refusal itself is returned to the speaker)" })
  return jsonToolError(message)
}

function secretMatches(expected: string, provided: string): boolean {
  // Constant-time comparison to thwart timing attacks. Fall back to a length
  // mismatch rejection if buffers differ.
  const a = Buffer.from(expected)
  const b = Buffer.from(provided)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/**
 * Ownership gate for NAR-regulated artifacts.
 *
 * A buyer/seller (a CRM contact) cannot stage or send offers, BBAs, or listing
 * agreements themselves — only the agent assigned to that contact can, or a seat
 * that OVERSEES that agent's work (their team lead, their office's broker, the
 * tenant owner — never the compliance officer, who reviews these forms: lane 159F2, act "deal").
 *
 * WAVE 159 (lane 159A3): this admitted `isAdminOrBroker(user_type)` — the roster
 * as a list of seat NAMES, not a reach — so a team lead staged forms for another
 * team's buyer and an office broker for another office's seller, by contact id.
 * SURVIVOR: lib/auth/agent-work-oversight.ts assertOverseesAgentWork with the
 * contact's agents id (own work via agents.user_id; team lead → led teams; office
 * admin → their office scope; compliance → tenant), the same rule the boundary's
 * subject-reach preflight asks. A refused read refuses (fail closed).
 *
 * Returns `{ ok: true }` when the session's actor is allowed to act on this
 * contact's NAR artifacts, or a structured error suitable for returning
 * directly from the tool handler.
 */
async function requireContactOwnership(
  contact: { agent_id: string | null; first_name: string | null },
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
): Promise<{ ok: true } | { error: string; spoken_summary: string }> {
  if (!contact.agent_id) {
    return {
      error: "Contact has no assigned agent — assign one in the CRM before staging or sending forms.",
      spoken_summary: `${contact.first_name ?? "This contact"} has no assigned agent yet. Assign one in the CRM first.`,
    }
  }

  // The acting seat — read the error (§3): a seat that cannot be read cannot be gated.
  const { data: actingUser, error: actingErr } = await supabase
    .from("users")
    .select("user_type")
    .eq("id", session.user_id)
    .maybeSingle()
  if (actingErr || !actingUser?.user_type) {
    return {
      error: "Your role could not be verified, so no form was staged or sent.",
      spoken_summary: "I couldn't verify your role, so I won't stage or send that — try again in a moment.",
    }
  }
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOverseesAgentWork(
    supabase as never,
    { userId: session.user_id, brokerageId: session.brokerage_id, userType: String(actingUser.user_type) },
    { agentId: contact.agent_id },
    "contact",
    // WAVE 159 (lane 159F2 — R2A-06, owner OC-4): staging or sending an offer, a buyer's agreement or a listing agreement for
    // signature is a party act — the compliance officer reviews these forms but does not stage or send them (act "deal").
    { act: "deal" },
  )
  if (reach.ok) return { ok: true }

  return {
    error: reach.error,
    spoken_summary: `${contact.first_name ?? "This contact"} is outside the agents you work for — only their assigned agent, or someone who oversees that agent, can stage or send forms for them.`,
  }
}

// ─── Subject reach — every record id the model named, asked of the ONE reach rule ─────────────────────────────────────
// WAVE 159 (lane 159A3, audit §7.1 item 12). The declared entity_owner gate pins a named contact / listing to the session's
// TENANT; nothing asked whether the SPEAKER may work it. A plain agent's spoken "pull up the Garcias and send them the
// portal note" reached any contact of the brokerage by id (get_contact_details, log_activity, send_portal_message,
// update_contact_status, get_buyer_financials, …), and a team lead another team's. Each id below is read INSIDE the session
// tenant, resolved to its owning agent (agents.id), and judged by lib/auth/agent-work-oversight.ts assertOverseesAgentWork —
// never by user_type alone, never a second resolver. A deal-linked document is judged by the deal desk's own reach
// (lib/auth/deal-work-ownership.ts loadDealWorkAccess, read capability). FAIL CLOSED: a refused read refuses; an id that
// does not resolve in the tenant refuses. `agent_id` / `brokerage_id` / `user_id` params are NEVER subjects — the tenant
// and the speaker come from the bound session.

type ReachPreflight = { ok: true } | { ok: false; error: string }

/** WAVE 159 (lane 159A3): the session speaker's LIST scope — lib/auth/agent-work-oversight.ts resolveAgentWorkListScope, the
 *  one answer to "which agents' records may a list include" (own work, led teams, the office scope, the tenant). The seat is
 *  read fresh from users (the session row carries no role); FAIL CLOSED — a refused read is a refusal in words. */
async function speakerListScope(
  session: SessionRow,
  supabase: ReturnType<typeof createServiceClient>,
): Promise<{ ok: true; scope: AgentWorkListScope } | { ok: false; error: string }> {
  const { data, error } = await supabase.from("users").select("user_type").eq("id", session.user_id).maybeSingle()
  const userType = (data as { user_type?: string | null } | null)?.user_type ?? null
  if (error || !userType) return { ok: false, error: "I couldn't verify your role, so I won't read that list." }
  const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const res = await resolveAgentWorkListScope(supabase as never, { userId: session.user_id, brokerageId: session.brokerage_id, userType })
  // The resolver's own refusal is spoken (plain English) — e.g. a human ISA's "ISA contact assignment is not recorded yet in
  // this workspace (owner action pending)" until OWNER SQL m1350 is applied (OC-5).
  return res.ok ? res : { ok: false, error: res.error || "I couldn't confirm which records you work on, so I won't read that list." }
}

/** The param names that carry a CONTACT id (contacts.id) — the names the Conv-AI tool schemas and the handlers use. */
const REACH_CONTACT_PARAMS = ["contact_id", "buyer_id", "seller_contact_id"] as const
const REACH_LISTING_PARAMS = ["listing_id", "listingId"] as const
const REACH_DOCUMENT_PARAMS = ["document_id", "offer_document_id"] as const

async function preflightSubjectReach(
  params: Record<string, unknown>,
  session: SessionRow,
  userType: string,
  supabase: ReturnType<typeof createServiceClient>,
  toolName: string,
): Promise<ReachPreflight> {
  const idOf = (key: string): string => {
    const v = params[key]
    return typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : ""
  }
  const named = (keys: readonly string[]) => [...new Set(keys.map(idOf).filter(Boolean))]
  const contactIds = named(REACH_CONTACT_PARAMS)
  const listingIds = named(REACH_LISTING_PARAMS)
  const documentIds = named(REACH_DOCUMENT_PARAMS)
  const offerId = idOf("offer_id"), bbaId = idOf("bba_id"), toAgentId = idOf("to_agent_id")
  if (!contactIds.length && !listingIds.length && !documentIds.length && !offerId && !bbaId && !toAgentId) return { ok: true }

  const { assertOverseesAgentWork, assertWorksAgentRecord, assignedSeatOf } = await import("@/lib/auth/agent-work-oversight")
  const viewer = { userId: session.user_id, brokerageId: session.brokerage_id, userType }
  // WAVE 159 (lane 159X2, X2-12 — 159F2 OPEN 4): ONE preflight served read and write tools with ONE act, so the compliance
  // officer's tenant-wide REVIEW reach admitted them to a write tool (reassign a contact, confirm a buyer's financials) on any
  // record. The act now comes from the TOOL'S OWN risk class (lib/ai-isa/persona-tool-policy.ts riskClassForTool — unclassified
  // fails closed to IRREVERSIBLE): a READ tool asks "review"; every other class asks "deal", which the review reach refuses in words.
  const { riskClassForTool } = await import("@/lib/ai-isa/persona-tool-policy")
  const act: "review" | "deal" = riskClassForTool(toolName) === "READ" ? "review" : "deal"
  const oversees = async (agentId: string | null, what: string): Promise<ReachPreflight> => {
    const r = await assertOverseesAgentWork(supabase as never, viewer, { agentId }, what, { act })
    return r.ok ? { ok: true } : { ok: false, error: r.error }
  }
  // OC-5 (wave 159 resume): a contact or listing is ALSO worked by the coordinator / human ISA it is explicitly assigned to —
  // the record's own id judged by assertAssignedWork, never their office, team or tenant (assertWorksAgentRecord).
  const works = async (kind: "contact" | "listing", id: string, agentId: string | null): Promise<ReachPreflight> => {
    const r = await assertWorksAgentRecord(supabase as never, viewer, { kind, id, agentId }, kind, { act })
    return r.ok ? { ok: true } : { ok: false, error: r.error }
  }
  const blind = (what: string): ReachPreflight => ({ ok: false, error: `I couldn't verify you can work with that ${what}, so I won't continue.` })
  const outside = (what: string): ReachPreflight => ({ ok: false, error: `That ${what} isn't in your brokerage.` })

  const contactReach = async (contactId: string): Promise<ReachPreflight> => {
    const { data, error } = await supabase.from("contacts").select("id, agent_id").eq("id", contactId).eq("brokerage_id", session.brokerage_id).maybeSingle()
    if (error) return blind("contact")
    if (!data) return outside("contact")
    return works("contact", (data as { id: string }).id, (data as { agent_id?: string | null }).agent_id ?? null)
  }
  const listingReach = async (listingId: string): Promise<ReachPreflight> => {
    const { data, error } = await supabase.from("listings").select("id, agent_id").eq("id", listingId).eq("brokerage_id", session.brokerage_id).maybeSingle()
    if (error) return blind("listing")
    if (!data) return outside("listing")
    return works("listing", (data as { id: string }).id, (data as { agent_id?: string | null }).agent_id ?? null)
  }

  for (const id of contactIds) { const r = await contactReach(id); if (!r.ok) return r }
  for (const id of listingIds) { const r = await listingReach(id); if (!r.ok) return r }
  for (const id of documentIds) {
    const { data, error } = await supabase.from("documents").select("id, contact_id, listing_id, transaction_id").eq("id", id).eq("brokerage_id", session.brokerage_id).maybeSingle()
    if (error) return blind("document")
    if (!data) return outside("document")
    const doc = data as { contact_id?: string | null; listing_id?: string | null; transaction_id?: string | null }
    let r: ReachPreflight
    if (doc.contact_id) r = await contactReach(doc.contact_id)
    else if (doc.listing_id) r = await listingReach(doc.listing_id)
    else if (doc.transaction_id) {
      const { loadDealWorkAccess } = await import("@/lib/auth/deal-work-ownership")
      const deal = await loadDealWorkAccess(supabase as never, { userId: session.user_id, brokerageId: session.brokerage_id, userType, transactionId: doc.transaction_id })
      // WAVE 159 (integrator, closing lane 159X2's OPEN item): the deal branch asks the SAME act as every other branch. A READ tool
      // needs the deal's `read`; a WRITE tool needs `assist` (tasks, documents, follow-ups — lib/auth/deal-work-ownership.ts), so a
      // compliance officer's review reach, which reads every deal, cannot fill a deal document's field through the assistant.
      const dealCapOk = deal.ok && (act === "review" ? deal.access.capabilities.read : deal.access.capabilities.assist)
      r = dealCapOk ? { ok: true } : {
        ok: false,
        error: !deal.ok ? "I couldn't verify you work on that document's deal, so I won't continue."
          : deal.access.capabilities.read ? "You can review that document's deal, but this tool changes it — that's for the people working the deal."
          : "That document belongs to a deal you don't work on.",
      }
      // OC-5 (wave 159 resume, lane 159A3): a coordinator / human ISA works only a deal EXPLICITLY assigned to it. The deal gate
      // still lets a bare `tc` seat assist every deal of the tenant (its `assisting_tc` role — lane 159A2's gate, CROSS-LANE);
      // this door narrows on top of it with the gate's own explicit-assignment fact (`assignedTc`). An ISA has no deal assignment.
      if (r.ok && assignedSeatOf(userType) && !(deal.ok && deal.assignedTc)) r = { ok: false, error: "That document belongs to a deal that isn't assigned to you." }
    } else r = await oversees(null, "document")
    if (!r.ok) return r
  }
  if (offerId) {
    const { data, error } = await supabase.from("offers").select("id, agent_id").eq("id", offerId).eq("brokerage_id", session.brokerage_id).maybeSingle()
    if (error) return blind("offer")
    if (!data) return outside("offer")
    const r = await oversees((data as { agent_id?: string | null }).agent_id ?? null, "offer"); if (!r.ok) return r
  }
  if (bbaId) {
    const { data, error } = await supabase.from("buyer_broker_agreements").select("id, agent_id").eq("id", bbaId).eq("brokerage_id", session.brokerage_id).maybeSingle()
    if (error) return blind("buyer agreement")
    if (!data) return outside("buyer agreement")
    const r = await oversees((data as { agent_id?: string | null }).agent_id ?? null, "buyer agreement"); if (!r.ok) return r
  }
  // A reassignment's TARGET agent: the agents.id form refuses an id outside the session tenant (ownerOutsideTenant).
  if (toAgentId) { const r = await oversees(toAgentId, "agent's book"); if (!r.ok) return r }
  return { ok: true }
}
