"use server"

import { headers } from "next/headers"
import { createServiceClient } from "@/lib/supabase/service"
import { requirePlatformCapability } from "@/lib/auth/platform-guard"
import { revalidatePath } from "next/cache"
// Wave 159 resume (159H, G159-16): the owner-capped field pilot's run door — the module is already on this page's graph.
import { FIELD_PILOT_DESIGN, authorizeFieldPilot, runFieldPilotCalls, type FieldPilotCall, type FieldPilotRunResult } from "@/lib/providers/provider-pilot"

/**
 * Platform-staff actions for the AI connector-healing proposals queue.
 *
 * Authorization: the `providers` platform capability, which is the SAME authority the
 * queue's own page (`/dashboard/superadmin/connector-healing`) requires to render.
 *
 * PRIVILEGE GAP FIXED (medium). This file previously gated on
 * `user_type === "superadmin" || isPlatformStaff(platform_role)`, and
 * `PLATFORM_STAFF_ROLES` is `["superadmin","admin","marketing","support"]` — but the
 * capability matrix in `lib/platform/platform-staff-roster.ts` grants `providers` only to
 * `superadmin` and `admin`. So a **marketing or support** platform employee was redirected
 * away from the page by `requirePlatformCapability("providers")` and could then call these
 * `"use server"` exports directly to read the queue (vendor doc URLs, raw failure samples,
 * proposal payloads) and to approve or reject proposals. The page gate and the endpoint gate
 * are now the same gate, and the per-role capability OVERRIDES a superadmin may have set are
 * honoured here too — `isPlatformStaff` never consulted them.
 *
 * Writes go through the service client (RLS bypass) — RLS on connector_healing_proposals is
 * intentionally restrictive (no anon SELECT) since these rows can leak vendor doc URLs and
 * internal failure details.
 */

async function assertProvidersCapability(
  opts: { requireWrite?: boolean } = {},
): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const gate = await requirePlatformCapability("providers", opts)
  if (!gate.ok || !gate.userId) return { ok: false, error: gate.error ?? "Forbidden" }
  return { ok: true, userId: gate.userId }
}

// Central-ledger audit — approve/reject previously stamped only the proposal row
// (applied_by/applied_at), leaving the platform-action ledger blind to healing
// verdicts. Same conventions as the other superadmin actions: non-fatal.
// Wave 159 resume (159H): `targetType` names what the row is about (default: a healing proposal; the field pilot passes its own),
// and a refused insert is READ and logged (CLAUDE.md §3 — supabase-js resolves refusals). `target_id` is a uuid column (live read
// 2026-12-07), so a target with no uuid passes null and names itself in `details`.
async function audit(actorUserId: string, action: string, proposalId: string | null, details: Record<string, unknown>, targetType = "connector_healing_proposal"): Promise<void> {
  try {
    const svc = createServiceClient()
    const hdrs = await headers()
    const { data: actor } = await svc.from("users").select("email").eq("id", actorUserId).maybeSingle()
    const { error } = await svc.from("superadmin_audit_log").insert({
      actor_user_id: actorUserId,
      actor_email: (actor as any)?.email ?? null,
      action,
      target_type: targetType,
      target_id: proposalId,
      details,
      ip_address: hdrs.get("x-forwarded-for") ?? hdrs.get("x-real-ip"),
      user_agent: hdrs.get("user-agent"),
    })
    if (error) console.error("[connector-healing audit] write refused:", error.message)
  } catch (err) {
    console.error("[connector-healing audit] write failed:", err)
  }
}

export async function listPendingProposalsAction(): Promise<{
  success: boolean
  proposals?: Array<Record<string, unknown>>
  error?: string
}> {
  const gate = await assertProvidersCapability()
  if (!gate.ok) return { success: false, error: gate.error }
  const svc = createServiceClient()
  const { data, error } = await svc
    .from("connector_healing_proposals")
    .select("id, connector, detected_at, failure_signature, failure_sample, proposal_kind, proposal_summary, proposal_payload, docs_evidence, confidence, status, notes")
    .eq("status", "pending")
    .order("detected_at", { ascending: false })
    .limit(200)
  if (error) return { success: false, error: error.message }
  return { success: true, proposals: data ?? [] }
}

/**
 * Recent FINALIZED proposals — the history strip beside the pending queue.
 *
 * MERGED from the page's inline duplicate (`/dashboard/superadmin/connector-healing`),
 * which is now wired to this action. Two behaviours came from there and were missing here:
 *  - `.neq("status", "pending")` — without it this returned the pending rows a second time,
 *    so "recent history" duplicated the actionable queue rendered right above it.
 *  - the page's default page size of 25.
 * `failure_signature` is kept from this side (the page's version dropped it, and it is what
 * tells an operator whether two proposals are the same underlying breakage).
 */
export async function listRecentProposalsAction(limit = 25): Promise<{
  success: boolean
  proposals?: Array<Record<string, unknown>>
  error?: string
}> {
  const gate = await assertProvidersCapability()
  if (!gate.ok) return { success: false, error: gate.error }
  const svc = createServiceClient()
  const { data, error } = await svc
    .from("connector_healing_proposals")
    .select("id, connector, detected_at, failure_signature, proposal_kind, proposal_summary, confidence, status, applied_at, applied_by")
    .neq("status", "pending")
    .order("detected_at", { ascending: false })
    .limit(Math.max(1, Math.min(500, limit)))
  if (error) return { success: false, error: error.message }
  return { success: true, proposals: data ?? [] }
}

export async function approveProposalAction(params: {
  proposalId: string
  notes?:     string
}): Promise<{ success: boolean; error?: string }> {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const gate = await assertProvidersCapability({ requireWrite: true })
  if (!gate.ok) return { success: false, error: gate.error }
  const svc = createServiceClient()
  // CHANGE CONTROL LANDS ON THE APPROVAL RECORD (wave 146, lane 146Z on lane 146G's Outside-lane 4 — ruling 14): a
  // `change_request` is a CONSEQUENTIAL change (a production source edit the troubleshooter diagnosed), so approving it
  // needs the change's evidence in the approval notes — the versioned change (a commit SHA or a PR ref) and the tests (the
  // guard chain's GUARD_EXIT=0, CLAUDE.md §7: the only trustworthy signal). The kind is READ first; a refused read refuses.
  const { data: kindRow, error: kindErr } = await svc.from("connector_healing_proposals")
    .select("proposal_kind").eq("id", params.proposalId).maybeSingle()
  if (kindErr) return { success: false, error: `proposal read refused: ${kindErr.message}` }
  if (!kindRow) return { success: false, error: "Proposal not found" }
  if ((kindRow as { proposal_kind?: string | null }).proposal_kind === "change_request") {
    const notes = params.notes ?? ""
    const hasVersionedChange = /\b[0-9a-f]{7,40}\b/i.test(notes) || /(?:#\d+|\/pull\/\d+)/.test(notes)
    const hasGuardEvidence = /\bGUARD_EXIT\s*[=:]\s*0\b/.test(notes)
    if (!hasVersionedChange || !hasGuardEvidence) {
      return { success: false, error: `a change request is approved only with its change-control evidence in the notes: ${[!hasVersionedChange ? "the commit SHA or PR reference" : null, !hasGuardEvidence ? "the guard chain's result (GUARD_EXIT=0)" : null].filter(Boolean).join(" and ")}` }
    }
  }
  // Approval marks the proposal as 'applied' with the actor + timestamp. The actual change
  // implementation (endpoint path edit, key rotation, actor swap) is intentionally NOT in this
  // action — approving here is the human go-ahead; the change still lands via a code commit or
  // an `auto_apply` worker honoring the proposal_payload diff. This keeps blast radius bounded.
  // .select().maybeSingle() so we know whether a row actually flipped — otherwise Supabase
  // returns {error:null, data:null} on a no-op (status was already 'applied'/'rejected') and the
  // UI would mis-report success while silently discarding the new note.
  const { data, error } = await svc
    .from("connector_healing_proposals")
    .update({
      status:     "applied",
      applied_at: new Date().toISOString(),
      applied_by: gate.userId,
      notes:      params.notes ?? null,
    })
    .eq("id", params.proposalId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle()
  if (error) return { success: false, error: error.message }
  if (!data) return { success: false, error: "Proposal already finalized — refresh to see current state" }
  await audit(gate.userId, "connector_healing.approved", params.proposalId, { notes: params.notes ?? null })
  revalidatePath("/dashboard/superadmin/connector-healing")
  return { success: true }
}

export async function rejectProposalAction(params: {
  proposalId: string
  notes?:     string
}): Promise<{ success: boolean; error?: string }> {
  const gate = await assertProvidersCapability({ requireWrite: true })
  if (!gate.ok) return { success: false, error: gate.error }
  const svc = createServiceClient()
  // Same idempotency contract as approve — only the first concurrent action wins; subsequent
  // attempts must surface "Already finalized" instead of falsely reporting success.
  const { data, error } = await svc
    .from("connector_healing_proposals")
    .update({
      status:     "rejected",
      applied_at: new Date().toISOString(),
      applied_by: gate.userId,
      notes:      params.notes ?? null,
    })
    .eq("id", params.proposalId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle()
  if (error) return { success: false, error: error.message }
  if (!data) return { success: false, error: "Proposal already finalized — refresh to see current state" }
  await audit(gate.userId, "connector_healing.rejected", params.proposalId, { notes: params.notes ?? null })
  revalidatePath("/dashboard/superadmin/connector-healing")
  return { success: true }
}

/**
 * C25 (wave 148, lane 148I — owner ruling 15): platform staff APPLY a configuration alternate the connector's adapter
 * DECLARES in code (a newer API version / a declared endpoint — "a change in the connection method") through the ONE
 * governed path (lib/kernel/provider-config-healing.ts healProviderConfiguration): classified (an undeclared alternate is a
 * code change → a change request, never applied), under the platform healing ceiling, VERSIONED (the version before is
 * recorded), TESTED by the connector's own live probe — and REVERTED at once if the probe does not come back ok. Reason
 * required; the ledger's tenant anchor is the acting staff member's own brokerage (the session — never the body).
 */
export async function applyConfigAlternateAction(params: {
  connector: string
  alternateId: string
  reason: string
}): Promise<{ success: boolean; outcome?: string; error?: string }> {
  const gate = await assertProvidersCapability({ requireWrite: true })
  if (!gate.ok) return { success: false, error: gate.error }
  if ((params.reason ?? "").trim().length < 10) return { success: false, error: "Say why (at least 10 characters) — a configuration change is recorded with its reason." }
  const svc = createServiceClient()
  const { data: me, error: meErr } = await svc.from("users").select("brokerage_id").eq("id", gate.userId).maybeSingle()
  if (meErr) return { success: false, error: `your account could not be read: ${meErr.message}` }
  const anchor = (me as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  if (!anchor) return { success: false, error: "your account has no brokerage to anchor the action ledger — nothing applied (fail closed)" }
  const { healProviderConfiguration } = await import("@/lib/kernel/provider-config-healing")
  const report = await healProviderConfiguration(svc, {
    kind: "declared_config_alternate", connector: params.connector, alternateId: params.alternateId,
    summary: params.reason.trim().slice(0, 300), confidence: 1, evidence: { initiated_by: gate.userId },
  }, {
    brokerageId: anchor, cycle: `staff:${gate.userId}:${new Date().toISOString().slice(0, 16)}`,
    // The TEST: the connector's own live probe, now that the applied alternate rides egress.
    verify: async () => {
      const [{ resolveConnection }, { probeConnector }] = await Promise.all([import("@/lib/integrations/connection-manager"), import("@/lib/agentic-os/connector-probe")])
      const conn = await resolveConnection({ brokerageId: anchor, provider: params.connector } as never)
      const probe = conn ? await probeConnector(params.connector, { apiKey: (conn as any).apiKey, apiSecret: (conn as any).apiSecret, accessToken: (conn as any).accessToken, config: (conn as any).config }) : null
      return probe ? { ok: probe.status === "ok", detail: `live probe: ${probe.status}${probe.httpStatus ? ` (HTTP ${probe.httpStatus})` : ""}` } : { ok: false, detail: "no live probe / connection for this connector — an untested change is not kept" }
    },
  })
  await audit(gate.userId, "connector_healing.config_applied", report.proposalId ?? params.alternateId, { connector: params.connector, alternate: params.alternateId, outcome: report.outcome, reason: report.reason, contract: "C25" })
  revalidatePath("/dashboard/superadmin/connector-healing")
  return report.outcome === "applied_and_verified" ? { success: true, outcome: report.reason } : { success: false, outcome: report.outcome, error: report.reason }
}

/**
 * C25 (wave 148, lane 148I — owner ruling 15: a configuration self-heal is REVERSIBLE). Take back an APPLIED configuration
 * version (a declared alternate the healer applied, or one a person approved): it flips applied → reverted through the ONE
 * reversal (lib/kernel/provider-config-healing.ts revertProviderConfiguration — counted, append-only evidence), and egress
 * falls back to the version before it (connector-gateway loadAppliedAlternate reads the newest still-applied row). Reason
 * required; same `providers` write capability as approve / reject; audited.
 */
export async function revertProposalAction(params: {
  proposalId: string
  reason:     string
}): Promise<{ success: boolean; error?: string }> {
  const gate = await assertProvidersCapability({ requireWrite: true })
  if (!gate.ok) return { success: false, error: gate.error }
  const { revertProviderConfiguration } = await import("@/lib/kernel/provider-config-healing")
  const r = await revertProviderConfiguration(createServiceClient(), { proposalId: params.proposalId, actor: gate.userId, reason: params.reason })
  if (!r.ok) return { success: false, error: r.error }
  await audit(gate.userId, "connector_healing.reverted", params.proposalId, { reason: params.reason, contract: "C25" })
  revalidatePath("/dashboard/superadmin/connector-healing")
  return { success: true }
}

/** One click's subject bound — the owner's dollar cap bounds the SPEND; this bounds one click's work. */
const FIELD_PILOT_MAX_SUBJECTS_PER_RUN = 25
/** The arms with a REVIEWED pilot transport, and the paths each sends (the operation's own: GET /v1/properties + /v1/avm/value).
 *  An authorized arm with no entry here is reported, never called (Versium, BatchData and Datafiniti have no pilot transport). */
const FIELD_PILOT_TRANSPORT_PATHS: Readonly<Record<string, readonly ("/properties" | "/avm/value")[]>> = { rentcast: ["/properties", "/avm/value"] }

/**
 * Wave 159 resume (159H, gate G159-16 / acceptance 60): RUN THE OWNER-CAPPED FIELD PILOT — the surface runFieldPilotCalls was
 * written for (lib/providers/provider-pilot.ts). Order, each step failing CLOSED:
 *   1. the platform `providers` WRITE capability (the page's own gate);
 *   2. authorizeFieldPilot on the REVIEWED declarations — the owner's dollar cap and its recorded decision are blank today, so it
 *      refuses HERE, before one record is read or one call is built (audited);
 *   3. the tenant is the SESSION's (the signed-in staff member's own brokerage — never a request value, CLAUDE.md §4);
 *   4. the sample is that tenant's own leads with a full property address, deduplicated by address — the body supplies only a
 *      sample size (1–25);
 *   5. one DETERMINISTIC idempotency key per (pilot, arm, path, subject): a second click replays its receipt, never buys twice;
 *   6. every call rides runFieldPilotCalls → the ONE governed door (grant = session tenant + the operation's scopes + the cap
 *      remaining; License; per-call ceiling; untrusted output; the action ledger + vendor meter), and the RentCast transport is
 *      rentcastGovernedRead (lib/property/rentcast.ts) — that tenant's eligibility gate, THE platform key and the platform's own
 *      hard request cutoff. This action never reads a provider credential itself.
 */
export async function runFieldPilotAction(input: { sampleSize?: number } = {}): Promise<
  | { ok: true; run: FieldPilotRunResult; subjects: number; armsWithoutTransport: string[] }
  | { ok: false; error: string; reasons?: string[] }
> {
  const gate = await assertProvidersCapability({ requireWrite: true })
  if (!gate.ok) return { ok: false, error: gate.error }
  const auth = authorizeFieldPilot()
  if (!auth.authorized) {
    await audit(gate.userId, "provider_field_pilot.refused", null, { pilot: FIELD_PILOT_DESIGN.id, reasons: auth.reasons }, "provider_field_pilot")
    return { ok: false, error: "The field pilot is not authorized — nothing was read and no provider was called.", reasons: auth.reasons }
  }
  const svc = createServiceClient()
  const { data: me, error: meErr } = await svc.from("users").select("brokerage_id").eq("id", gate.userId).maybeSingle()
  if (meErr) return { ok: false, error: `Your account could not be read (${meErr.message}) — nothing was called.` }
  const brokerageId = (me as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  if (!brokerageId) return { ok: false, error: "Your account has no brokerage — the pilot samples one tenant's own records and never runs unattributed." }
  const wanted = Math.max(1, Math.min(FIELD_PILOT_MAX_SUBJECTS_PER_RUN, Math.floor(Number(input.sampleSize) || 5)))
  const { data: rows, error: rowsErr } = await svc.from("leads").select("id, address, city, state, zip_code")
    .eq("brokerage_id", brokerageId).not("address", "is", null).order("created_at", { ascending: true }).limit(wanted * 4)
  if (rowsErr) return { ok: false, error: `The sample could not be read (${rowsErr.message}) — nothing was called.` }
  const seen = new Set<string>()
  const subjects: Array<{ id: string; line: string }> = []
  for (const r of (rows ?? []) as Array<{ id: string; address: string | null; city: string | null; state: string | null; zip_code: string | null }>) {
    if (!r.address?.trim() || !r.city?.trim() || !r.state?.trim()) continue
    const line = [r.address, r.city, r.state, r.zip_code].map((x) => String(x ?? "").trim()).filter(Boolean).join(", ")
    const dedupe = line.toLowerCase().replace(/\s+/g, " ")
    if (seen.has(dedupe)) continue
    seen.add(dedupe)
    subjects.push({ id: r.id, line })
    if (subjects.length >= wanted) break
  }
  if (subjects.length === 0) return { ok: false, error: "No lead in your brokerage has a full property address — nothing was called." }
  const armsAuthorized = auth.arms.filter((x) => x.ok).map((x) => x.provider)
  const rentcast = await import("@/lib/property/rentcast")
  // An arm whose credential is absent is reported with the arms that have no transport — no call is built for it, so no ledger row.
  const rentcastKeyed = armsAuthorized.includes("rentcast") && await rentcast.isRentcastConfigured(brokerageId)
  const pathsOf = (p: string) => (p === "rentcast" && !rentcastKeyed ? [] : FIELD_PILOT_TRANSPORT_PATHS[p] ?? [])
  const armsWithoutTransport = armsAuthorized.filter((p) => pathsOf(p).length === 0)
  const calls: FieldPilotCall[] = subjects.flatMap((s) => armsAuthorized.flatMap((p) => pathsOf(p).map((tool) => ({
    provider: p, tool, args: { address: s.line }, idempotencyKey: `pilot:${FIELD_PILOT_DESIGN.id}:${p}:${tool}:${s.id}`,
  }))))
  const run = await runFieldPilotCalls({
    sessionBrokerageId: brokerageId, calls, invokedBy: "system", actorUserId: gate.userId,
    transport: async (tool, args) => (tool === "/properties" || tool === "/avm/value"
      ? rentcast.rentcastGovernedRead({ brokerageId, systemSource: "provider_field_pilot", path: tool, address: String(args.address ?? "") })
      : { ok: false, data: null, error: `no reviewed pilot transport for ${tool}` }),
  })
  await audit(gate.userId, "provider_field_pilot.run", null, {
    pilot: FIELD_PILOT_DESIGN.id, brokerage_id: brokerageId, subjects: subjects.length, calls: calls.length, reached_provider: run.reachedProvider,
    spent_usd: run.spentUsd, cap_usd: run.capUsd, stopped_because: run.stoppedBecause, arms_without_transport: armsWithoutTransport,
  }, "provider_field_pilot")
  revalidatePath("/dashboard/superadmin/connector-healing")
  return { ok: true, run, subjects: subjects.length, armsWithoutTransport }
}
