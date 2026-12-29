"use server"

// app/actions/brokerage-transfer.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE DOORS OF THE TRANSFER RAIL (wave 141, lane 141A). Every export is a public
// HTTP endpoint (CLAUDE.md §4): the tenant comes from the SESSION on every call,
// no brokerage id is accepted from the body, and every refusal is a readable
// message. The rail itself is lib/kernel/brokerage-transfer.ts; this file only
// gates and delegates.
//
//   · the ADOPTING side (Settings → Users, the "Adopt an independent agent or
//     team" card): a tenant admin of the session brokerage files a request by
//     the agent's ACCOUNT EMAIL (never a brokerage name), lists its requests,
//     cancels one before it migrates, or retries a stalled migration.
//   · the ADOPTED side (Settings → General, the "Brokerage affiliation" card):
//     the independent workspace's owner sees the request addressed to them and
//     consents (with a statement recorded as evidence) or declines. Consent runs
//     the migration immediately in the same call.
//
// Gates: requireCaller (session → users row → tenant) + resolveTenantAdmin
// (user_type OR a tenant role grant — the full predicate, never a retyped role
// list) for the adopting side; requireTenantAdminOrSoloOwner for the adopted
// side (a solo owner's seat may carry user_type 'agent' — tier parity).
// Platform staff never bypass these (no superadmin fallback): staff act as the
// tenant through the god console's act-as seam like any other tenant surface.

import { createServiceClient } from "@/lib/supabase/service"
import { requireCaller, requireTenantAdminOrSoloOwner } from "@/lib/auth/require-caller"
import { resolveTenantAdmin } from "@/lib/auth/resolve-user-role"
import {
  requestBrokerageTransfer, recordBrokerageTransferConsent, cancelBrokerageTransferRequest,
  runBrokerageTransferMigration, listBrokerageTransferRequests, transferStepsPending,
  TRANSFER_TARGET_ROLES,
  openDealMobilityCase, attestDealMobility, recordDealMobilityClientAuthorization, listDealMobilityCases, reevaluateDealMobilityCase,
  listDealMobilityChoices, type DealMobilityChoice,
  type TransferRequestRow, type TransferTargetRole, type TransferStep, type DealMobilityCaseRow, type DealMobilityResult,
} from "@/lib/kernel/brokerage-transfer"

export interface TransferRequestView {
  id: string
  status: TransferRequestRow["status"]
  targetRole: TransferTargetRole
  reason: string | null
  sourceBrokerageId: string
  targetBrokerageId: string
  sourceName: string | null
  targetName: string | null
  subjectEmail: string | null
  createdAt: string
  effectiveAt: string | null
  completedAt: string | null
  consentAt: string | null
  pendingSteps: TransferStep[]
  lastError: string | null
  billingPending: boolean
  ready: boolean | null
  counts: Record<string, number>
}

async function viewOf(svc: any, rows: TransferRequestRow[]): Promise<TransferRequestView[]> {
  const ids = Array.from(new Set(rows.flatMap((r) => [r.source_brokerage_id, r.target_brokerage_id])))
  const userIds = Array.from(new Set(rows.map((r) => r.subject_user_id)))
  const names = new Map<string, string | null>()
  const emails = new Map<string, string | null>()
  if (ids.length) {
    const { data } = await svc.from("brokerages").select("id, name").in("id", ids)
    for (const b of (data ?? []) as Array<{ id: string; name: string | null }>) names.set(b.id, b.name)
  }
  if (userIds.length) {
    const { data } = await svc.from("users").select("id, email").in("id", userIds)
    for (const u of (data ?? []) as Array<{ id: string; email: string | null }>) emails.set(u.id, u.email)
  }
  return rows.map((r) => ({
    id: r.id, status: r.status, targetRole: r.target_role, reason: r.reason,
    sourceBrokerageId: r.source_brokerage_id, targetBrokerageId: r.target_brokerage_id,
    sourceName: names.get(r.source_brokerage_id) ?? null, targetName: names.get(r.target_brokerage_id) ?? null,
    subjectEmail: emails.get(r.subject_user_id) ?? null,
    createdAt: r.created_at, effectiveAt: r.effective_at, completedAt: r.completed_at,
    consentAt: r.consent?.decision === "consent" ? r.consent.at : null,
    pendingSteps: r.status === "migrating" || r.status === "consented" ? transferStepsPending(r.migration) : [],
    lastError: r.migration?.last_error ?? null,
    billingPending: r.billing_handoff ? !r.billing_handoff.ok : false,
    ready: r.readiness?.ready ?? null,
    counts: r.migration?.counts ?? {},
  }))
}

/** The adopting side's gate: session tenant + tenant admin (user_type or grant). */
async function requireAdoptingAdmin(): Promise<{ ok: true; userId: string; brokerageId: string; userType: string | null; svc: any } | { ok: false; error: string }> {
  const caller = await requireCaller()
  if (!caller.ok) return { ok: false, error: caller.error }
  const admin = await resolveTenantAdmin(caller.supabase, caller.userId, { user_type: caller.userType, brokerage_id: caller.brokerageId })
  if (!admin.ok) return { ok: false, error: `Could not resolve your permissions: ${admin.error}` }
  if (!admin.isTenantAdmin) return { ok: false, error: "Only a brokerage admin can adopt a workspace." }
  return { ok: true, userId: caller.userId, brokerageId: caller.brokerageId, userType: (caller.userType as string | null) ?? null, svc: createServiceClient() }
}

// ── Adopting side ─────────────────────────────────────────────────────────────

/** The one answer to every refusal about WHO the email belongs to (wave 159, 159A4) — never which of them it was. */
const ADOPTION_SUBJECT_REFUSAL =
  "We could not send an adoption request to that email. Adoption works only for the owner of an independent solo or team workspace on this platform, with no other request open — ask the agent for the email they sign in with."

export interface AdoptionPanel {
  canManage: boolean
  planTier: string | null
  roles: readonly TransferTargetRole[]
  requests: TransferRequestView[]
}

export async function getBrokerageAdoptionPanelAction(): Promise<{ ok: true; panel: AdoptionPanel } | { ok: false; error: string }> {
  const gate = await requireAdoptingAdmin()
  if (!gate.ok) return gate
  const { data: tenant, error: tErr } = await gate.svc.from("brokerages").select("plan_tier").eq("id", gate.brokerageId).maybeSingle()
  if (tErr) return { ok: false, error: `Could not read your plan: ${tErr.message}` }
  const list = await listBrokerageTransferRequests(gate.svc, { brokerageId: gate.brokerageId, side: "target" })
  if (!list.ok) return { ok: false, error: `Could not list adoption requests: ${list.error}` }
  const planTier = (tenant as { plan_tier?: string | null } | null)?.plan_tier ?? null
  return { ok: true, panel: { canManage: planTier !== "solo_agent", planTier, roles: TRANSFER_TARGET_ROLES, requests: await viewOf(gate.svc, list.requests) } }
}

export async function requestBrokerageAdoptionAction(input: { subjectEmail: string; targetRole: TransferTargetRole; reason?: string | null; targetLocationId?: string | null; targetTeamId?: string | null }): Promise<{ ok: true; request: TransferRequestView } | { ok: false; error: string }> {
  const gate = await requireAdoptingAdmin()
  if (!gate.ok) return gate
  // PLACEMENT REACH (wave 159, lane 159A4, §7.2). The roster gate let ANY roster seat — a team lead, an office broker of one
  // office — file an adoption whose seats land in ANY office or team of the tenant (or unplaced, tenant-wide). The seat that
  // files must be one that may write (the compliance reviewer may not), and a seat narrower than the tenant must place the
  // adopted seats in an office or team it oversees (lib/auth/agent-work-oversight.ts, the one list scope). The kernel still
  // proves the office / team belongs to the SESSION tenant. Asked before any account lookup.
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(gate.svc, { userId: gate.userId, brokerageId: gate.brokerageId, userType: gate.userType })
  if (!listed.ok) return { ok: false, error: listed.error }
  if (!listed.scope.canWrite) return { ok: false, error: "Your seat can review adoption requests but not file one." }
  const placeLoc = input?.targetLocationId ? String(input.targetLocationId) : null
  const placeTeam = input?.targetTeamId ? String(input.targetTeamId) : null
  if (listed.scope.kind !== "tenant") {
    if (!placeLoc && !placeTeam) return { ok: false, error: "Choose one of your offices or teams for the adopted agent — only the tenant owner can adopt without a placement." }
    let teamOffice: string | null = null
    if (placeTeam) {
      const { data: tm, error: tmErr } = await gate.svc.from("teams").select("id, location_id").eq("id", placeTeam).eq("brokerage_id", gate.brokerageId).maybeSingle()
      if (tmErr) return { ok: false, error: "That team could not be read — nothing was requested." }
      if (!tm) return { ok: false, error: "That team is not one of your workspace's teams." }
      teamOffice = (tm as { location_id: string | null }).location_id ?? null
      if (!agentWorkInListScope(listed.scope, { teamId: placeTeam, locationId: teamOffice })) return { ok: false, error: "That team is outside the teams and offices you manage." }
    }
    if (placeLoc && !agentWorkInListScope(listed.scope, { locationId: placeLoc })) return { ok: false, error: "That office is outside the offices you manage." }
  }
  // wave 150 (lane 150Z, C34): the optional office / team is verified inside the SESSION tenant by the kernel before filing.
  const r = await requestBrokerageTransfer(gate.svc, { targetBrokerageId: gate.brokerageId, initiatedByUserId: gate.userId, subjectEmail: input?.subjectEmail ?? "", targetRole: input?.targetRole, reason: input?.reason ?? null, targetLocationId: placeLoc, targetTeamId: placeTeam })
  // ACCOUNT ENUMERATION (wave 159, 159A4, §7.2): the kernel's refusals about the SUBJECT ("no account with that email",
  // "that account is platform staff", "belongs to a brokerage tenant", "not the owner", "open request with another
  // brokerage") told any roster seat whether an email is a platform account and what it is. The door answers every
  // subject-side refusal with ONE sentence; the kernel's precise reason stays in the server log for staff.
  if (!r.ok) {
    if (r.subjectSide) {
      console.info("[brokerage-transfer] adoption refused on the subject side:", r.error)
      return { ok: false, error: ADOPTION_SUBJECT_REFUSAL }
    }
    return { ok: false, error: r.error }
  }
  return { ok: true, request: (await viewOf(gate.svc, [r.request]))[0] }
}

export async function cancelBrokerageAdoptionAction(input: { requestId: string; reason?: string | null }): Promise<{ ok: boolean; error?: string }> {
  const gate = await requireAdoptingAdmin()
  if (!gate.ok) return gate
  return cancelBrokerageTransferRequest(gate.svc, { requestId: String(input?.requestId ?? ""), actor: { userId: gate.userId, brokerageId: gate.brokerageId, kind: "target_admin" }, reason: input?.reason ?? null })
}

/** Retry a stalled migration (consented / migrating) — resumes only the steps that did not finish. */
export async function retryBrokerageAdoptionAction(input: { requestId: string }): Promise<{ ok: boolean; error?: string; completed?: boolean; stalledAt?: TransferStep | null }> {
  const gate = await requireAdoptingAdmin()
  if (!gate.ok) return gate
  const r = await runBrokerageTransferMigration(gate.svc, { requestId: String(input?.requestId ?? ""), actor: { userId: gate.userId, brokerageId: gate.brokerageId, kind: "target_admin" } })
  return r.ok ? { ok: true, completed: true } : { ok: false, error: r.error, completed: false, stalledAt: r.stalledAt }
}

// ── Adopted side ──────────────────────────────────────────────────────────────

export async function listIncomingTransferRequestsAction(): Promise<{ ok: true; requests: TransferRequestView[] } | { ok: false; error: string }> {
  const owner = await requireTenantAdminOrSoloOwner()
  if (!owner.ok) return owner
  const svc = createServiceClient()
  const list = await listBrokerageTransferRequests(svc, { brokerageId: owner.brokerageId, side: "source" })
  if (!list.ok) return { ok: false, error: `Could not list requests: ${list.error}` }
  return { ok: true, requests: await viewOf(svc, list.requests) }
}

export async function respondToBrokerageTransferAction(input: { requestId: string; decision: "consent" | "decline"; statement: string }): Promise<{ ok: boolean; error?: string; status?: TransferRequestRow["status"]; completed?: boolean; stalledAt?: TransferStep | null; migrationError?: string }> {
  const owner = await requireTenantAdminOrSoloOwner()
  if (!owner.ok) return owner
  if (input?.decision !== "consent" && input?.decision !== "decline") return { ok: false, error: "Answer with consent or decline." }
  const svc = createServiceClient()
  const r = await recordBrokerageTransferConsent(svc, {
    requestId: String(input.requestId ?? ""), decision: input.decision, statement: String(input.statement ?? ""), channel: "settings_ui",
    actor: { userId: owner.userId, brokerageId: owner.brokerageId, kind: "subject" },
  })
  if (!r.ok) return { ok: false, error: r.error }
  const m = r.migration
  return { ok: true, status: r.request.status, completed: m?.ok === true, stalledAt: m && !m.ok ? m.stalledAt : null, migrationError: m && !m.ok ? m.error : undefined }
}

// ── Departing agent: open-deal mobility, deal by deal (wave 158, lane 158A) ───
// The doors of lib/kernel/brokerage-transfer.ts §6. The actor is the SESSION seat and its SESSION tenant (never a body value);
// who may act on which side (the departing agent, an office-scoped supervising broker of either brokerage) is decided in the
// kernel by the one office scope. A model's output never reaches these doors as an attestation: `origin` is not accepted here.

type MobilityView = { ok: true; caseId: string; status: DealMobilityCaseRow["status"]; decision: DealMobilityCaseRow["decision"]; reasons: string[]; targetTransactionId: string | null } | { ok: false; error: string }
const mobilityView = (r: DealMobilityResult): MobilityView => r.ok
  ? { ok: true, caseId: r.case.id, status: r.case.status, decision: r.decision.decision, reasons: r.decision.reasons, targetTransactionId: r.case.target_transaction_id }
  : { ok: false, error: r.error }

export async function openDealMobilityCaseAction(input: { transactionId: string; /** where the agent is GOING (verified active in the kernel) — never the acting tenant, which is the session's */ destinationBrokerageId: string; subjectUserId?: string | null }): Promise<MobilityView> {
  const caller = await requireCaller()
  if (!caller.ok) return { ok: false, error: caller.error }
  return mobilityView(await openDealMobilityCase(createServiceClient(), { actor: { userId: caller.userId, brokerageId: caller.brokerageId }, transactionId: String(input?.transactionId ?? ""), targetBrokerageId: String(input?.destinationBrokerageId ?? ""), subjectUserId: input?.subjectUserId ?? null }))
}

export async function attestDealMobilityAction(input: { caseId: string; contractPermitsTransfer: "yes" | "no" | "unknown"; supervisionReleased?: boolean; obligationsAcknowledged?: boolean; statement: string }): Promise<MobilityView> {
  const caller = await requireCaller()
  if (!caller.ok) return { ok: false, error: caller.error }
  return mobilityView(await attestDealMobility(createServiceClient(), { actor: { userId: caller.userId, brokerageId: caller.brokerageId }, caseId: String(input?.caseId ?? ""), contractPermitsTransfer: input?.contractPermitsTransfer, supervisionReleased: input?.supervisionReleased === true, obligationsAcknowledged: input?.obligationsAcknowledged === true, statement: String(input?.statement ?? "") }))
}

export async function recordDealMobilityClientAuthorizationAction(input: { caseId: string; evidenceRef: string }): Promise<MobilityView> {
  const caller = await requireCaller()
  if (!caller.ok) return { ok: false, error: caller.error }
  return mobilityView(await recordDealMobilityClientAuthorization(createServiceClient(), { actor: { userId: caller.userId, brokerageId: caller.brokerageId }, caseId: String(input?.caseId ?? ""), evidenceRef: String(input?.evidenceRef ?? "") }))
}

/** The retry door: a party to the case asks for it to be decided again (e.g. once the destination's compliance review passed on the
 *  carried contract). The deal moves only if the destination's creation gate allows it; otherwise its reasons come back. */
export async function reevaluateDealMobilityCaseAction(input: { caseId: string }): Promise<MobilityView> {
  const caller = await requireCaller()
  if (!caller.ok) return { ok: false, error: caller.error }
  return mobilityView(await reevaluateDealMobilityCase(createServiceClient(), { actor: { userId: caller.userId, brokerageId: caller.brokerageId }, caseId: String(input?.caseId ?? "") }))
}

export async function listDealMobilityCasesAction(): Promise<{ ok: true; cases: Array<{ id: string; status: string; decision: string; side: "former" | "new"; sourceTransactionId: string | null; targetTransactionId: string | null; reasons: string[] }> } | { ok: false; error: string }> {
  const caller = await requireCaller()
  if (!caller.ok) return { ok: false, error: caller.error }
  // WHO MAY READ THE LIST (wave 158, lane 158K — the UI card made this door reachable): the departing agent reads THEIR
  // OWN cases; a tenant admin (user_type or grant — resolveTenantAdmin) reads the tenant's. Any other seat of the tenant
  // (another agent, a TC) reads none — before this, every signed-in seat was handed every case and its reasons. Acting on
  // a case stays decided per case, by office scope, inside the kernel doors. A refused permission read refuses (fail closed).
  const admin = await resolveTenantAdmin(caller.supabase, caller.userId, { user_type: caller.userType, brokerage_id: caller.brokerageId })
  if (!admin.ok) return { ok: false, error: `Could not resolve your permissions, so no cases are shown: ${admin.error}` }
  const r = await listDealMobilityCases(createServiceClient(), { brokerageId: caller.brokerageId })
  if (!r.ok) return { ok: false, error: `Could not list the cases: ${r.error}` }
  let readable = admin.isTenantAdmin ? r.cases : r.cases.filter((c) => c.subject_user_id === caller.userId)
  // WAVE 159 (lane A2): a roster seat is not tenant-wide reach. A seat on the tenant roster reads the cases of the agents inside
  // its oversight — the ONE list scope (lib/auth/agent-work-oversight.ts: the owner and the compliance officer the tenant, a
  // broker the offices they oversee, a team lead their teams) over the case's subject agent (a users.id) — plus its own.
  // Fail closed: a scope that cannot be read shows nothing. (An admin by GRANT on a non-roster seat keeps the tenant view; see
  // the lane report's blind spots.)
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  if (admin.isTenantAdmin && TENANT_ADMIN_USER_TYPES.has(String(caller.userType ?? "").toLowerCase())) {
    const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
    const listScope = await resolveAgentWorkListScope(createServiceClient(), { userId: caller.userId, brokerageId: caller.brokerageId, userType: caller.userType })
    if (!listScope.ok) return { ok: false, error: listScope.error }
    readable = readable.filter((c) => c.subject_user_id === caller.userId || (!!c.subject_user_id && agentWorkInListScope(listScope.scope, { userId: c.subject_user_id })))
  }
  // Each side reads its OWN half: the former brokerage its deal id, the new brokerage its new case id.
  return { ok: true, cases: readable.map((c) => { const side = c.source_brokerage_id === caller.brokerageId ? "former" as const : "new" as const; return { id: c.id, status: c.status, decision: c.decision, side, sourceTransactionId: side === "former" ? c.source_transaction_id : null, targetTransactionId: side === "new" ? c.target_transaction_id : null, reasons: c.reasons ?? [] } }) }
}

// A LOCAL `export type { X }` of an imported binding is NOT erased by Next's server-action compiler: it lists X as an action
// export, the page's action manifest then imports a value that does not exist, and /settings/users failed to compile (dev log
// "Export DealMobilityChoice doesn't exist in target module", pass-6 capture). The `from` form below is erased. Rule and check:
// scripts/use-server-export-guard.ts (check 1b).
export type { DealMobilityChoice } from "@/lib/kernel/brokerage-transfer"

/** WHAT A CASE CAN BE OPENED ON (wave 159 round QZ, lane TD): the departing agents with open deals, each deal by address and client,
 *  and the brokerages that invited each agent — the pickers that replaced the card's typed "Deal ID" and "new brokerage's account
 *  ID". Who reads which agents is the list door's own rule (listDealMobilityCasesAction above): a tenant admin the agents inside
 *  their oversight (the ONE list scope, lib/auth/agent-work-oversight.ts), any other seat only their own deals. The tenant is the
 *  SESSION's; nothing comes from the body. Fail closed: a permission or scope that cannot be read offers nothing. */
export async function listDealMobilityChoicesAction(): Promise<{ ok: true; choices: DealMobilityChoice[] } | { ok: false; error: string }> {
  const caller = await requireCaller()
  if (!caller.ok) return { ok: false, error: caller.error }
  const admin = await resolveTenantAdmin(caller.supabase, caller.userId, { user_type: caller.userType, brokerage_id: caller.brokerageId })
  if (!admin.ok) return { ok: false, error: `Could not resolve your permissions, so no deals are offered: ${admin.error}` }
  const r = await listDealMobilityChoices(createServiceClient(), { brokerageId: caller.brokerageId })
  if (!r.ok) return r
  let choices = admin.isTenantAdmin ? r.choices : r.choices.filter((c) => c.userId === caller.userId)
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  if (admin.isTenantAdmin && TENANT_ADMIN_USER_TYPES.has(String(caller.userType ?? "").toLowerCase())) {
    const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
    const listScope = await resolveAgentWorkListScope(createServiceClient(), { userId: caller.userId, brokerageId: caller.brokerageId, userType: caller.userType })
    if (!listScope.ok) return { ok: false, error: listScope.error }
    choices = choices.filter((c) => c.userId === caller.userId || agentWorkInListScope(listScope.scope, { userId: c.userId }))
  }
  return { ok: true, choices }
}
