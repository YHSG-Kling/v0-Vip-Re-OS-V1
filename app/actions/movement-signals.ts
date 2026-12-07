"use server"

// app/actions/movement-signals.ts — THE LEAD DESK'S MOVEMENT-SIGNAL DOOR (wave 147, lane 147Z — closes lane 147I's U1 for
// movement_signals + movement_source_polls and lane 147B's "Still open" 4: "an agent / broker marking a movement record
// false_positive or declined needs a UI or action").
//
// Every export is a public HTTP endpoint (CLAUDE.md §4): the tenant comes from the SESSION, the seat must be on the ONE lead-desk
// roster (lib/intent/movement-signals.ts MOVEMENT_RAW_SIGNAL_VIEWERS = lib/auth/lead-visibility.ts LEAD_DESK_USER_TYPES — m892's
// RLS mirrors it), and only THEN does the service client read. A person may close a record only as `false_positive` or
// `declined` — the automatic outcomes (listed / purchased / moved / opted_out / no_change) stay the reconciler's, from what
// actually happened. The write is lib/intent/movement-signals.ts recordMovementOutcome: ledgered once per record
// (intent.movement_signal.outcome), tenant-pinned, an UPDATE that matched nothing counted as a refusal.
//
// WAVE 151 (lane 151E — convergence rows 28 / 29): "THE PERSON TOLD US A DATE". A lead-desk seat records a date (a lease end, a
// planned list date, a closing, a relocation start) or a timeline bucket the person themselves stated, WITH the verbatim words that
// carried it. It is VERIFIED INTENT evidence: ONE C9 record (fp_inbound_stated, reported by self, the quote on the reference, m970
// known_deadline_* / stated_timeline) on the SAME contact through lib/intent/movement-signals.ts reassessExistingContact — the
// movement manager re-decides, the forecaster places the window on the stated date (stated dates beat inferred ranges), and the
// arbiter reassesses need and timing. Never a new Lead, never a provider call. This page is NOT on app/crm/page.tsx's module graph.

import { revalidatePath } from "next/cache"

const PERSON_OUTCOMES = ["false_positive", "declined"] as const
type PersonOutcome = (typeof PERSON_OUTCOMES)[number]

const UUID = /^[0-9a-f-]{36}$/i
/** How far ahead a stated date may lie before it is a plan the desk should re-ask about (a sanity bound, not a window). */
const STATED_DATE_MAX_DAYS_AHEAD = 730

async function leadDeskSeat(): Promise<{ ok: true; brokerageId: string; userId: string; role: string } | { ok: false; error: string }> {
  const { getAgentContext } = await import("@/lib/identity/get-agent-context")
  const ctx = await getAgentContext()
  if (!ctx.brokerageId || !ctx.userId) return { ok: false, error: "Not authenticated" }
  const { MOVEMENT_RAW_SIGNAL_VIEWERS } = await import("@/lib/intent/movement-signals")
  // Fail closed: an unresolved role is the empty string, which the roster refuses.
  if (!MOVEMENT_RAW_SIGNAL_VIEWERS.has(String(ctx.role ?? ""))) return { ok: false, error: "Movement signals are a lead-desk view (broker, admin, team lead or ISA seats)." }
  return { ok: true, brokerageId: ctx.brokerageId, userId: ctx.userId, role: String(ctx.role) }
}

/**
 * WHOSE MOVEMENT RECORDS (wave 159, lane 159A4 — CLAUDE.md §4 "Teams see only their own board"). The lead-desk roster admits a
 * team lead, and the doors below then served — and let them close or re-date — every contact's and lead's life-event signals in
 * the tenant, team B's included. The ONE lead reach rule (lib/auth/lead-visibility.ts resolveLeadVisibility) now scopes them: a
 * brokerage-scope seat keeps the whole tenant; a team scope sees a record only when its contact or lead is worked by an agent of a
 * team they lead (the same roster the team lead's contact scope uses) — the unassigned pool, raw leads, properties and
 * territories stay the brokerage's. `null` = the reach could not be resolved: the caller refuses (fail closed).
 */
async function movementReach(svc: unknown, seat: { userId: string; brokerageId: string; role: string }): Promise<{ all: true } | { all: false; agentIds: Set<string> } | null> {
  const { resolveLeadVisibility } = await import("@/lib/auth/lead-visibility")
  const lv = await resolveLeadVisibility(svc as never, { userId: seat.userId, userType: seat.role, brokerageId: seat.brokerageId })
  if (!lv.allowed) return null
  if (lv.scope.kind !== "team") return { all: true }
  return { all: false, agentIds: new Set(lv.scope.agentIds) }
}
/** The working agent of each contact / lead id, tenant-pinned (errors read: an unreadable owner is out of reach). */
async function movementOwners(svc: any, brokerageId: string, ids: string[]): Promise<Map<string, string | null> | null> {
  const owners = new Map<string, string | null>()
  const clean = [...new Set(ids.filter((i) => UUID.test(i)))]
  if (clean.length === 0) return owners
  const [c, l] = await Promise.all([
    svc.from("contacts").select("id, agent_id").eq("brokerage_id", brokerageId).in("id", clean),
    svc.from("leads").select("id, agent_id").eq("brokerage_id", brokerageId).in("id", clean),
  ])
  if (c.error || l.error) return null
  for (const r of [...(c.data ?? []), ...(l.data ?? [])] as Array<{ id: string; agent_id: string | null }>) owners.set(r.id, r.agent_id ?? null)
  return owners
}

/** This tenant's movement records (newest first) and the published freshness of each no-push source. */
export async function listMovementSignalsAction(opts: { openOnly?: boolean } = {}) {
  try {
    const seat = await leadDeskSeat()
    if (!seat.ok) return { success: false as const, error: seat.error }
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    const { listMovementRecordsForLeadDesk, movementSourceFreshness } = await import("@/lib/intent/movement-signals")
    // C19 (wave 148, lane 148F — owner ruling 6): the market registry's dataset verifications (platform-wide public-data facts, no
    // tenant rows) — which datasets may lend a signal above `unknown` today, and why the others may not.
    const { listMarketDatasetVerifications, VERIFICATION_TTL_DAYS, DEFAULT_MAX_LAG_DAYS } = await import("@/lib/intent/dataset-verification")
    const [recs, fresh, datasets] = await Promise.all([
      listMovementRecordsForLeadDesk(svc as never, { brokerageId: seat.brokerageId, openOnly: opts.openOnly === true, limit: 100 }),
      movementSourceFreshness(svc as never, seat.brokerageId),
      listMarketDatasetVerifications(svc as never),
    ])
    if (recs.error) return { success: false as const, error: recs.error }
    // Reach (wave 159, lane 159A4): a team scope keeps only its own team's records.
    const reach = await movementReach(svc, seat)
    if (!reach) return { success: false as const, error: "Your lead-desk reach could not be confirmed — movement signals are held until it can." }
    if (!reach.all) {
      const owners = await movementOwners(svc, seat.brokerageId, recs.records.map((r) => r.subject.id ?? "").filter(Boolean))
      if (!owners) return { success: false as const, error: "The records' contacts could not be read — movement signals are held until they can." }
      recs.records = recs.records.filter((r) => { const a = r.subject.id ? owners.get(r.subject.id) : null; return !!a && reach.agentIds.has(a) })
    }
    const verifications = datasets.verifications.map((v) => ({ datasetKey: v.datasetKey, label: v.label, kind: v.kind, markets: v.geography.markets, status: v.status, confidence: v.confidence, lastVerifiedAt: v.lastVerifiedAt, lastDataAt: v.freshness.lastDataAt, licence: v.licence?.class ?? "unknown", reasons: v.reasons.slice(0, 3), ingested: v.ingested }))
    // The rule the statuses are judged by, said on the screen (never a number the page restates on its own).
    const verificationPolicy = { ttlDays: VERIFICATION_TTL_DAYS, defaultMaxLagDays: DEFAULT_MAX_LAG_DAYS }
    // 151E: what re-opens a decision for an EXISTING contact (the documented doors) and the dates a person may record.
    const { EXISTING_CONTACT_CHANGE_DOORS } = await import("@/lib/intent/movement-signals")
    const { KNOWN_DEADLINE_KINDS } = await import("@/lib/intent/moving-moments")
    const changeDoors = Object.entries(EXISTING_CONTACT_CHANGE_DOORS).map(([kind, d]) => ({ kind, sourceKey: d.sourceKey, what: d.what }))
    // 158B follow-up: the community sources that need a recorded authorization, and their state (PENDING OWNER until one is on file).
    const { loadSourceAuthorizations, sourceAuthorizationStates } = await import("@/lib/intent/movement-signals")
    const rights = await loadSourceAuthorizations(svc as never, seat.brokerageId)
    const sourceRights = sourceAuthorizationStates(rights.authorizations, new Date())
    return { success: true as const, records: recs.records, sources: fresh.sources, freshnessNote: fresh.error, verifications, verificationNote: datasets.error, verificationPolicy, changeDoors, deadlineKinds: [...KNOWN_DEADLINE_KINDS], sourceRights, sourceRightsNote: rights.error }
  } catch (err) {
    return { success: false as const, error: err instanceof Error ? err.message : "Failed to load movement signals" }
  }
}

/** A lead-desk person closes ONE record: it was wrong (`false_positive`) or the person declined help (`declined`). */
export async function markMovementSignalOutcomeAction(signalId: string, outcome: string, note?: string) {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(String(signalId ?? ""))) return { success: false as const, error: "Invalid movement record id" }
    if (!(PERSON_OUTCOMES as readonly string[]).includes(outcome)) return { success: false as const, error: `A person may record only ${PERSON_OUTCOMES.join(" or ")}` }
    const seat = await leadDeskSeat()
    if (!seat.ok) return { success: false as const, error: seat.error }
    // WAVE 158 (158B): an override names its REASON and tunes the SOURCE's quality score only (movementSourceWeights reads the
    // record's outcome per source_key) — never a person profile. The reason rule is the lib's (sourceQualityOverrideProblem).
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { recordMovementOutcome, sourceQualityOverrideProblem, sourceQualityOverrideEvidence } = await import("@/lib/intent/movement-signals")
    const problem = sourceQualityOverrideProblem(note)
    if (problem) return { success: false as const, error: problem }
    // Reach before the write (wave 159, lane 159A4): a team scope closes only its own team's records.
    const svcR = createServiceClient()
    const reach = await movementReach(svcR, seat)
    if (!reach) return { success: false as const, error: "Your lead-desk reach could not be confirmed — nothing was recorded." }
    if (!reach.all) {
      const { data: rec, error: recErr } = await svcR.from("movement_signals").select("contact_id, lead_id").eq("id", signalId).eq("brokerage_id", seat.brokerageId).maybeSingle()
      if (recErr) return { success: false as const, error: "That movement record could not be read — nothing was recorded." }
      const subjectId = (rec as { contact_id?: string | null; lead_id?: string | null } | null)?.contact_id ?? (rec as { lead_id?: string | null } | null)?.lead_id ?? null
      const owners = subjectId ? await movementOwners(svcR, seat.brokerageId, [subjectId]) : new Map<string, string | null>()
      if (!owners) return { success: false as const, error: "That record's contact could not be read — nothing was recorded." }
      const a = subjectId ? owners.get(subjectId) : null
      if (!rec || !a || !reach.agentIds.has(a)) return { success: false as const, error: "That movement record belongs to another team's contact." }
    }
    const r = await recordMovementOutcome(svcR as never, {
      brokerageId: seat.brokerageId, signalId, outcome: outcome as PersonOutcome,
      evidence: sourceQualityOverrideEvidence({ reason: String(note ?? ""), seat: seat.role }),
      actor: { type: "user", userId: seat.userId },
    })
    if (r.status !== "recorded") return { success: false as const, error: r.reason }
    revalidatePath("/dashboard/intelligence/movement-signals")
    return { success: true as const, outcome }
  } catch (err) {
    return { success: false as const, error: err instanceof Error ? err.message : "Failed to record the outcome" }
  }
}

/**
 * WAVE 151 (151E, rows 28 / 29): a lead-desk seat records a DATE the person told us — with their words. The date must be a real day
 * that has not passed (a passed date is a note, never a deadline) inside a sanity bound; the quote is required (a stated date is
 * evidence only with its source). Tenant from the SESSION; the contact is pinned to it at the record and at the decision.
 */
export async function recordStatedDateAction(input: { contactId: string; kind: string; date: string; quote: string; side?: "buyer" | "seller" | null }) {
  try {
    if (!UUID.test(String(input?.contactId ?? ""))) return { success: false as const, error: "Invalid contact id" }
    const { KNOWN_DEADLINE_KINDS } = await import("@/lib/intent/moving-moments")
    if (!(KNOWN_DEADLINE_KINDS as readonly string[]).includes(String(input.kind))) return { success: false as const, error: `The kind of date must be one of ${KNOWN_DEADLINE_KINDS.join(", ")}` }
    const quote = String(input.quote ?? "").trim()
    if (quote.length < 5) return { success: false as const, error: "Write down the words the person used — a date without its source is not evidence." }
    const at = Date.parse(String(input.date ?? ""))
    const now = Date.now()
    if (!Number.isFinite(at)) return { success: false as const, error: "That is not a date we can read." }
    if (at < now - 86_400_000) return { success: false as const, error: "That date has already passed — record it as a note, not as a deadline." }
    if (at > now + STATED_DATE_MAX_DAYS_AHEAD * 86_400_000) return { success: false as const, error: "That date is more than two years out — confirm it with the person before recording it as a deadline." }
    const seat = await leadDeskSeat()
    if (!seat.ok) return { success: false as const, error: seat.error }
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { reassessExistingContact } = await import("@/lib/intent/movement-signals")
    const nowIso = new Date(now).toISOString()
    // Reach before the reassessment (wave 159, lane 159A4): a team scope records dates only on its own team's contacts.
    const svcR = createServiceClient()
    const reach = await movementReach(svcR, seat)
    if (!reach) return { success: false as const, error: "Your lead-desk reach could not be confirmed — nothing was recorded." }
    if (!reach.all) {
      const owners = await movementOwners(svcR, seat.brokerageId, [input.contactId])
      if (!owners) return { success: false as const, error: "That contact could not be read — nothing was recorded." }
      const a = owners.get(input.contactId)
      if (!a || !reach.agentIds.has(a)) return { success: false as const, error: "That contact belongs to another team." }
    }
    const r = await reassessExistingContact(svcR as never, {
      brokerageId: seat.brokerageId, contactId: input.contactId, capturedBy: "staff",
      change: { kind: "stated_date", deadline: { kind: input.kind as never, at: new Date(at).toISOString() }, quote, referenceId: `lead_desk:${seat.userId}:${nowIso}`, at: nowIso, side: input.side ?? undefined },
    })
    if (r.status === "refused") return { success: false as const, error: r.reason }
    revalidatePath("/dashboard/intelligence/movement-signals")
    return { success: true as const, status: r.status, window: r.evaluation?.status === "decided" ? (r.evaluation.decision?.action ?? null) : null, reason: r.reason }
  } catch (err) {
    return { success: false as const, error: err instanceof Error ? err.message : "Failed to record the date" }
  }
}

// ── WAVE 158 (158B follow-up): THE SOURCE-AUTHORIZATION DOORS ───────────────────────────────────────────────────────────────────
// Only a person recording from their own SESSION: the tenant roster (resolveTenantAdmin — lib/auth/resolve-user-role.ts) or
// platform staff (users.platform_role, lib/platform/platform-staff-roster.ts). Never an AI, a cron, a manager or an agent seat. A
// read-only impersonation records nothing; a full impersonation is attributed to the REAL staff actor behind it.

async function sourceRightsActor(): Promise<{ ok: true; brokerageId: string; actor: { kind: "session_user"; userId: string; seat: string; tenantAdmin: boolean; platformStaff: boolean } } | { ok: false; error: string }> {
  const { getAgentContext } = await import("@/lib/identity/get-agent-context")
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId || !ctx.userId) return { ok: false, error: "Not authenticated" }
  if (ctx.isImpersonating && ctx.impersonationMode !== "full") return { ok: false, error: "A read-only impersonation records nothing." }
  const realUserId = ctx.isImpersonating ? (ctx.impersonatorUserId ?? null) : ctx.userId
  if (!realUserId) return { ok: false, error: "The acting person could not be resolved — nothing recorded (fail closed)." }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { isPlatformStaffRole } = await import("@/lib/platform/platform-staff-roster")
  const { data: me, error } = await createServiceClient().from("users").select("platform_role").eq("id", realUserId).maybeSingle()
  if (error) return { ok: false, error: `Your seat could not be read (${error.message}) — nothing recorded.` }
  const platformStaff = isPlatformStaffRole((me as { platform_role?: string | null } | null)?.platform_role ?? null)
  let tenantAdmin = false
  if (!ctx.isImpersonating) {
    const { createClient } = await import("@/lib/supabase/server")
    const { resolveTenantAdmin } = await import("@/lib/auth/resolve-user-role")
    const r = await resolveTenantAdmin(await createClient(), ctx.userId, { user_type: ctx.userType, brokerage_id: ctx.brokerageId })
    tenantAdmin = r.ok && r.isTenantAdmin
  }
  if (!tenantAdmin && !platformStaff) return { ok: false, error: "Source authorizations are recorded by the brokerage's admins or platform staff." }
  return { ok: true, brokerageId: ctx.brokerageId, actor: { kind: "session_user", userId: realUserId, seat: platformStaff ? "platform_staff" : String(ctx.userType), tenantAdmin, platformStaff } }
}

/** The tenant-admin desk that records and withdraws these (app/dashboard/settings/integrations/lead-sources). */
const SOURCE_RIGHTS_DESK_PATH = "/dashboard/settings/integrations/lead-sources"

/**
 * SECOND FOLLOW-UP — the desk's READ: this tenant's source authorizations (live and withdrawn, with who recorded / withdrew them,
 * when, and on what basis), each gated source's state, and what the form may offer — only the sources the registry allows to be
 * authorized and only a PUBLIC (logged-out) visibility. Same gates as the writes: the lead-desk seat, then the tenant roster or
 * platform staff, from the session. A refused settings read is said, never shown as "nothing recorded".
 */
export async function listSourceAuthorizationsAction() {
  try {
    const seat = await leadDeskSeat()
    if (!seat.ok) return { success: false as const, error: seat.error }
    const who = await sourceRightsActor()
    if (!who.ok) return { success: false as const, error: who.error }
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { loadSourceAuthorizations, sourceAuthorizationStates } = await import("@/lib/intent/movement-signals")
    const { authorizableSources, SOURCE_AUTHORIZATION_BASES, SOURCE_VISIBILITY_PROOF_DAYS } = await import("@/lib/intent/movement-source-registry")
    const loaded = await loadSourceAuthorizations(createServiceClient() as never, who.brokerageId)
    if (loaded.error) return { success: false as const, error: `Your source authorizations could not be read (${loaded.error}). Nothing is shown rather than an empty list.` }
    const now = new Date()
    return {
      success: true as const,
      authorizations: loaded.authorizations.map((a) => ({
        id: a.id, sourceKey: a.sourceKey, scope: a.scope, audienceLabel: a.audienceLabel ?? null, basis: a.basis, reference: a.reference,
        visibility: a.visibility, visibilityCheckedAt: a.visibilityCheckedAt, recordedBySeat: a.recordedBy?.seat ?? "unknown", recordedAt: a.recordedAt,
        revokedAt: a.revokedAt ?? null, revokedBySeat: a.revokedBy?.seat ?? null, revokeReason: a.revokeReason ?? null,
      })),
      states: sourceAuthorizationStates(loaded.authorizations, now),
      offer: { sources: authorizableSources(), bases: [...SOURCE_AUTHORIZATION_BASES], visibility: "public_logged_out" as const, proofDays: SOURCE_VISIBILITY_PROOF_DAYS },
    }
  } catch (err) {
    return { success: false as const, error: err instanceof Error ? err.message : "Failed to read the source authorizations" }
  }
}

/** A tenant admin / platform staff member records ONE source authorization (public visibility proven logged out, a basis, a reference). */
export async function recordSourceAuthorizationAction(input: { sourceKey: string; scope: string; basis: string; reference: string; visibility: string; visibilityCheckedAt: string; audienceLabel?: string | null }) {
  try {
    // The lead-desk door first (this file's ONE seat gate), then the narrower rule: the roster or platform staff, from the session.
    const seat = await leadDeskSeat()
    if (!seat.ok) return { success: false as const, error: seat.error }
    const who = await sourceRightsActor()
    if (!who.ok) return { success: false as const, error: who.error }
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { recordSourceAuthorization } = await import("@/lib/intent/movement-signals")
    const r = await recordSourceAuthorization(createServiceClient() as never, { brokerageId: who.brokerageId, actor: who.actor, input: input as never })
    if (r.status !== "recorded") return { success: false as const, error: r.reason }
    revalidatePath("/dashboard/intelligence/movement-signals")
    revalidatePath(SOURCE_RIGHTS_DESK_PATH)
    return { success: true as const, id: r.authorization.id }
  } catch (err) {
    return { success: false as const, error: err instanceof Error ? err.message : "Failed to record the authorization" }
  }
}

/** Revoke ONE authorization (with its reason) — what the source produced is withdrawn through the corrective control. */
export async function revokeSourceAuthorizationAction(authorizationId: string, reason: string) {
  try {
    if (!UUID.test(String(authorizationId ?? ""))) return { success: false as const, error: "Invalid authorization id" }
    // The lead-desk door first (this file's ONE seat gate), then the narrower rule: the roster or platform staff, from the session.
    const seat = await leadDeskSeat()
    if (!seat.ok) return { success: false as const, error: seat.error }
    const who = await sourceRightsActor()
    if (!who.ok) return { success: false as const, error: who.error }
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { revokeSourceAuthorization } = await import("@/lib/intent/movement-signals")
    const r = await revokeSourceAuthorization(createServiceClient() as never, { brokerageId: who.brokerageId, actor: who.actor, authorizationId, reason })
    if (r.status !== "revoked") return { success: false as const, error: r.reason }
    revalidatePath("/dashboard/intelligence/movement-signals")
    revalidatePath(SOURCE_RIGHTS_DESK_PATH)
    return { success: true as const, rawDataRemoved: r.withdrawal.rawDataRemoved ?? 0, promotedNotWithdrawn: r.withdrawal.promotedNotWithdrawn ?? 0, errors: r.withdrawal.errors }
  } catch (err) {
    return { success: false as const, error: err instanceof Error ? err.message : "Failed to revoke the authorization" }
  }
}
