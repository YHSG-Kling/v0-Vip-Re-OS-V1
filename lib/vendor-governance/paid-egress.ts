// lib/vendor-governance/paid-egress.ts — THE PAID EGRESS DOOR (wave 156, lane 156S).
//
// A module of its own ON PURPOSE: lib/vendor-governance/budget-gate.ts is on the proxy's read path (the paywall), and this
// composition reaches the action ledger — an edge the proxy compile must never carry (scripts/proxy-graph-budget-guard.ts).
// budget-gate.ts keeps exactly what it imported before; this file imports the budget, the ledger and the meter.

import "server-only"
import { checkVendorBudget, type VendorBudgetResult } from "./budget-gate"
//
// Every paid render / video / voice / image call used to assemble the same three steps by hand — and each door kept a
// different subset of them. lib/did/index.ts generateVideo and lib/voice/elevenlabs-tts.ts synthesizeSpeech checked this
// budget and metered the spend, but ONLY when the caller passed a tenant (a tenant-less call was neither gated nor booked),
// with no idempotency key on the booking and no action receipt; lib/ai/image-generation.ts generateImage booked the spend but
// never asked the budget at all. This is the ONE composition of the existing survivors — no new ledger, no new budget:
//
//   1. THE BUDGET, BEFORE THE CALL — checkVendorBudget above (the brokerage's plan-tier ceiling, `addCost` = this call's
//      estimate). Over budget → the provider is NEVER reached, and the refusal is a receipt, not a silence.
//   2. THE RECEIPT — lib/kernel/action-ledger.ts withActionLedger: tenant, action, subject, actor, idempotency key; settled
//      `executed` (with the provider, its job id and the cost), `failed` (cost 0), or `skipped` (budget_refused, cost 0).
//      A retry under the same key REPLAYS the receipt and never calls the provider a second time.
//   3. THE SPEND, ONLY ON SUCCESS — meterVendorSpend (vendor_usage_tracking, the ledger THIS budget sums), once, under the
//      same idempotency key. A failed call books nothing. A door whose spend lives on another ledger (an image model books
//      ai_tool_usage through lib/ai/cost-tracking.ts) passes `book: "caller"` and keeps booking there itself.
//
// NO TENANT = PLATFORM SPEND. A call with no brokerage cannot be measured against a tenant ceiling and cannot carry a tenant
// receipt (agent_action_ledger.brokerage_id); it is booked `platformPaid` (m750) instead of vanishing from the ledger.
// The budget's own fail-open contract (above) is unchanged: an unreadable ledger lets the call through, `degraded` set.
//
// ── WAVE 159 (round QZ, lane QD — EV-SPEND-01 / EV-SPEND-02): THE ATOMIC RESERVATION (`reserve: true`) ─────────────────────
// A paid DATA purchase reserves before it calls and releases on refusal, on the receipt it already writes — no new table, no
// second ledger. Inside the ledger run (the claim is already on file, status `proposed`, carrying detail.reserved_usd):
//   1. read every OTHER reserving claim of this tenant still in flight (proposed, active in the last
//      PAID_RESERVATION_POLICY.staleClaimMinutes) plus every caller-booked success settled in the last callerBookGraceMinutes (its
//      spend may not be on vendor_usage_tracking yet) — the HELD amount;
//   2. read the spend FAIL CLOSED (checkVendorBudget failClosed: no approved cap → no paid call; unreadable → refuse);
//   3. refuse when spent + held + this estimate exceeds the cap. A refusal settles the claim `skipped` — that IS the release.
// Why it is atomic without a lock: every reserving door INSERTS its claim before it READS the others, so of two concurrent doors
// at least one sees the other's claim (whichever reads second) — two can never both pass when only one fits. Both may refuse
// when only one fits (the conservative side); the next run passes. A claim that cannot be read refuses (fail closed).

export interface PaidEgressDoor {
  /** The VERIFIED tenant (session / the row being worked). null = platform-paid spend (no ceiling, no tenant receipt). */
  brokerageId: string | null
  /** vendor_usage_tracking.vendor_name — the ONE spelling the meter already uses for this vendor. */
  vendor: string
  usageType: string
  /** agent_action_ledger.action — `domain.entity.action`. */
  action: string
  /** USD this call is expected to cost — the budget pre-flight's `addCost` and the booking when `judge` names no price. */
  estimatedCostUsd: number
  units?: number
  subject?: { type: string; id?: string | null; ref?: string | null }
  actor?: { type: "user" | "agent" | "manager" | "system"; userId?: string | null; agentId?: string | null; managerKey?: string | null }
  /** ONE charge per key: a retry under it replays the receipt and never reaches the provider. */
  idempotencyKey?: string | null
  reasonCode?: string | null
  systemSource?: string
  /** "vendor" (default): book on vendor_usage_tracking on success. "caller": the door books on its own ledger. */
  book?: "vendor" | "caller"
  /** The call is billed but no price is known here (a plan-included clone, a per-minute session opened): a success books
   *  its units with price_state 'unknown' at $0 (meterVendorSpend's contract) — never a guessed price, never nothing. */
  priceUnknown?: boolean
  /** The verdict of a checkVendorBudget the door ALREADY asked for this call (its own inline gate, pinned by its own guard) —
   *  used instead of asking the same ledger twice. Never a fabricated verdict: pass the real result or omit it. */
  preflight?: VendorBudgetResult
  /**
   * Wave 159 (lane QD): RESERVE before the call (see the header) — the claim carries the estimate, the budget is read FAIL CLOSED
   * with every other in-flight reservation of the tenant held against it, and a refusal releases it. Supersedes `preflight`.
   */
  reserve?: boolean
  metadata?: Record<string, unknown>
}

/** Wave 159 (lane QD): how long an in-flight reservation holds budget, and the window a caller-booked success is still held. */
const PAID_RESERVATION_POLICY = Object.freeze({ staleClaimMinutes: 15, callerBookGraceMinutes: 5 })

/** A reserving door's verdict: the fail-closed budget plus what other in-flight purchases hold. */
type ReservedBudgetResult = VendorBudgetResult & { heldUsd: number; heldClaims: number }

/**
 * Wave 159 (lane QD): the reservation read + the fail-closed spend read, for ONE claimed purchase (`ownKey` excludes its own claim).
 * Module-private: runPaidEgress is its one caller, and the lane's proof drives it through runPaidEgress (wave 159 QZ integration —
 * un-exported so the orphan-export ratchet holds; nothing outside this file names it).
 */
async function reservePaidEgressBudget(brokerageId: string, estimatedCostUsd: number, ownKey: string | null, now: Date = new Date()): Promise<ReservedBudgetResult> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
  const refused = (refusal: string): ReservedBudgetResult => ({ allowed: false, spent: 0, budget: 0, percent: 0, softWarning: false, planTier: "unknown", degraded: true, refusal, heldUsd: 0, heldClaims: 0 })
  let held = 0, heldClaims = 0
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    // Read through the untyped door (a JSON-path filter on `detail`); the rows are narrowed below.
    const svc = createServiceClient() as unknown as { from: (table: string) => any }
    // EVERY CLAIM THAT CAN STILL HOLD BUDGET, PAGED (wave 159 round QZ, fix lane FP1 — independent review B). This read took every
    // reservation of the month in one unordered request, and PostgREST answers at most its max-rows: past 1,000 settled claims a
    // purchase in flight right now was not seen, and the cap let a second purchase through. Only a claim touched inside the
    // longest hold window can hold anything (in flight: proposed and active within staleClaimMinutes; unbooked: settled within
    // callerBookGraceMinutes), so the read asks for those — and pages to the end (readRosterPages), refusing on any refused page.
    const windowStart = new Date(now.getTime() - Math.max(PAID_RESERVATION_POLICY.staleClaimMinutes, PAID_RESERVATION_POLICY.callerBookGraceMinutes) * 60_000).toISOString()
    const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
    const claims = await readRosterPages<{ idempotency_key: string | null; status: string; detail: Record<string, unknown> | null; created_at: string | null; updated_at: string | null; settled_at: string | null }>((from, to) =>
      svc.from("agent_action_ledger")
        .select("id, idempotency_key, status, detail, created_at, updated_at, settled_at")
        .eq("brokerage_id", brokerageId)
        .in("status", ["proposed", "executed"])
        .not("detail->>reserved_usd", "is", null)
        .gte("created_at", monthStart)
        .or(`created_at.gte.${windowStart},updated_at.gte.${windowStart},settled_at.gte.${windowStart}`)
        .order("id", { ascending: true })
        .range(from, to))
    if (!claims.ok) return refused(`the purchases already in flight could not be read (${claims.error}) — no paid call is made`)
    const at = (v: unknown) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? Date.parse(v) : null)
    for (const r of claims.rows as Array<{ idempotency_key: string | null; status: string; detail: Record<string, unknown> | null; created_at: string | null; updated_at: string | null; settled_at: string | null }>) {
      if (ownKey && r.idempotency_key === ownKey) continue
      const usd = Number(r.detail?.reserved_usd)
      if (!(usd > 0)) continue
      const active = Math.max(at(r.updated_at) ?? 0, at(r.created_at) ?? 0)
      const inFlight = r.status === "proposed" && now.getTime() - active <= PAID_RESERVATION_POLICY.staleClaimMinutes * 60_000
      const settled = at(r.settled_at)
      const unbooked = r.status === "executed" && r.detail?.book === "caller" && settled !== null && now.getTime() - settled <= PAID_RESERVATION_POLICY.callerBookGraceMinutes * 60_000
      if (inFlight || unbooked) { held += usd; heldClaims++ }
    }
  } catch (e) {
    return refused(`the purchases already in flight could not be read (${e instanceof Error ? e.message : String(e)}) — no paid call is made`)
  }
  held = Math.round(held * 10_000) / 10_000
  const budget = await checkVendorBudget({ brokerageId, addCost: Math.round((estimatedCostUsd + held) * 10_000) / 10_000, failClosed: true })
  return { ...budget, heldUsd: held, heldClaims, ...(!budget.allowed && !budget.refusal && held > 0 ? { refusal: `this purchase ($${estimatedCostUsd}) and ${heldClaims} already in flight ($${held}) would pass this month's cap ($${budget.spent} spent of $${budget.budget}) — no paid call is made` } : {}) }
}

export interface PaidEgressJudgement {
  ok: boolean
  /** The price of THIS call when the door knows it better than the estimate (characters actually billed, …). */
  costUsd?: number
  units?: number
  providerRef?: string | null
  error?: string | null
}

export type PaidEgressResult<T> =
  | { ran: true; result: T; ok: boolean; costUsd: number; booked: boolean }
  | { ran: false; reason: "budget_refused"; detail: string; budget: VendorBudgetResult }
  | { ran: false; reason: "replay" | "in_flight" | "ledger_refused"; detail: string; providerRef: string | null }

/** Spend for a call that RAN: the door's own price when it named one, else the estimate; never for a failed call. */
export function paidEgressCost(door: Pick<PaidEgressDoor, "estimatedCostUsd">, j: PaidEgressJudgement): number {
  if (!j.ok) return 0
  const c = typeof j.costUsd === "number" && Number.isFinite(j.costUsd) ? j.costUsd : door.estimatedCostUsd
  return c > 0 ? c : 0
}

/**
 * Budget → receipt → call → spend-on-success, for ONE paid provider call. Never calls the provider over budget, never books
 * a failure, never calls twice under one idempotency key. A thrown `call` is settled `failed` (or `unknown` on a timeout) by
 * the ledger and rethrown to the door's own catch — nothing is booked.
 */
export async function runPaidEgress<T>(
  door: PaidEgressDoor,
  call: () => Promise<T>,
  judge: (result: T) => PaidEgressJudgement,
): Promise<PaidEgressResult<T>> {
  const { meterVendorSpend } = await import("./meter-vendor")
  const key = door.idempotencyKey && door.idempotencyKey.trim() ? door.idempotencyKey.trim() : null
  const book = async (j: PaidEgressJudgement, cost: number): Promise<boolean> => {
    if (!j.ok || door.book === "caller") return false
    const unknown = door.priceUnknown === true && cost <= 0
    if (cost <= 0 && !unknown) return false
    return meterVendorSpend({
      vendorName: door.vendor, usageType: door.usageType, cost: unknown ? 0 : cost, ...(unknown ? { priceState: "unknown" as const } : {}), unitCount: j.units ?? door.units ?? 1,
      brokerageId: door.brokerageId, platformPaid: !door.brokerageId, idempotencyKey: key,
      systemSource: door.systemSource ?? door.usageType,
      metadata: { ...(door.metadata ?? {}), action: door.action, ...(j.providerRef ? { provider_ref: j.providerRef } : {}) },
    })
  }

  if (!door.brokerageId) {
    const result = await call()
    const j = judge(result)
    const cost = paidEgressCost(door, j)
    return { ran: true, result, ok: j.ok, costUsd: cost, booked: await book(j, cost) }
  }
  const brokerageId = door.brokerageId

  type Ran = { kind: "refused"; budget: VendorBudgetResult } | { kind: "ran"; result: T; j: PaidEgressJudgement; cost: number; booked: boolean }
  // REFUSAL-AWARE REPLAY (round 5): ONLY a first run the ledger settled `executed` (a SUCCEEDED call) is a replay whose result
  // may be served again. A claim the ledger REFUSED, an `unknown` (a timeout — the provider may or may not have acted) or a
  // run still in flight is NOT a success: it comes back `not_replayed` with no provider reference, so no door can serve it as
  // one. (A `failed` / `skipped` first run — a provider error, a budget refusal — never reaches this hook: the ledger
  // re-claims it and the call runs again, budget first.)
  type Claimed = { kind: string; entry?: { provider_ref?: string | null } | null; error?: string }
  type Out = Ran | { kind: "replay"; claim: Claimed } | { kind: "not_replayed"; claim: Claimed }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const out = await withActionLedger<Out>(
    {
      brokerageId, action: door.action,
      actor: door.actor ?? { type: "system" },
      subject: door.subject ?? { type: door.vendor, id: null },
      idempotencyKey: key, reasonCode: door.reasonCode ?? null,
      systemSource: door.systemSource ?? door.usageType, channel: null,
      detail: { vendor: door.vendor, usage_type: door.usageType, estimated_cost_usd: door.estimatedCostUsd, ...(door.metadata ?? {}), ...(door.reserve ? { reserved_usd: door.estimatedCostUsd, book: door.book ?? "vendor" } : {}) },
    },
    async (): Promise<Out> => {
      const budget = door.reserve
        ? await reservePaidEgressBudget(brokerageId, door.estimatedCostUsd, key)
        : door.preflight ?? await checkVendorBudget({ brokerageId, addCost: door.estimatedCostUsd })
      if (!budget.allowed) return { kind: "refused", budget }
      const result = await call()
      const j = judge(result)
      const cost = paidEgressCost(door, j)
      return { kind: "ran", result, j, cost, booked: await book(j, cost) }
    },
    {
      settle: (o) => o.kind === "refused"
        ? { status: "skipped", outcome: "budget_refused", provider: door.vendor, costUsd: 0, error: o.budget.refusal ?? `over the plan-tier vendor ceiling ($${o.budget.spent} of $${o.budget.budget})` }
        : o.kind === "ran" && o.j.ok
          ? { status: "executed", outcome: "succeeded", provider: door.vendor, providerRef: o.j.providerRef ?? null, costUsd: o.cost }
          : { status: "failed", outcome: "provider_failed", provider: door.vendor, costUsd: 0, error: o.kind === "ran" ? (o.j.error ?? "provider call failed") : null },
      replay: (claim) => claim.kind === "replay" ? { kind: "replay", claim: claim as Claimed } : { kind: "not_replayed", claim: claim as Claimed },
    },
  )
  if (out.kind === "refused") {
    return { ran: false, reason: "budget_refused", detail: out.budget.refusal ? `${door.vendor} ${door.usageType} held — ${out.budget.refusal}` : `vendor budget exceeded — ${door.vendor} ${door.usageType} paused ($${out.budget.spent}/$${out.budget.budget})`, budget: out.budget }
  }
  if (out.kind === "replay") {
    return { ran: false, reason: "replay", detail: `${door.action} already succeeded under ${key}`, providerRef: out.claim.entry?.provider_ref ?? null }
  }
  if (out.kind === "not_replayed") {
    const c = out.claim
    return { ran: false, reason: c.kind === "refused" ? "ledger_refused" : "in_flight", detail: c.error ?? `${door.action} under ${key} is ${c.kind === "unknown" ? "of unknown outcome (a timeout) — not served as a success" : "still in flight"}`, providerRef: null }
  }
  return { ran: true, result: out.result, ok: out.j.ok, costUsd: out.cost, booked: out.booked }
}

// ─── THE REPLAY COPY (wave 156, lane 156S, round 4) ─────────────────────────────────────────────────────────────────────
// A replay under one key is charged once — and must return the FIRST run's result, not an empty one. A door whose result is
// bytes (synthesized speech, a transcript) keeps one private copy of what the provider returned, and its receipt's
// provider_ref names that copy; the replay serves it back. The copy lives in the PRIVATE `documents` bucket
// (lib/storage/document-buckets.ts GENERATED_DOCUMENT_BUCKET) under the tenant's own prefix, written through the ONE host
// (lib/remotion/media-host.ts hostRenderedMedia), so it is a stored reference, never a public URL.

/** Store the bytes a keyed paid call produced; returns the reference its receipt carries (provider_ref). */
export async function storeReplayCopy(a: { brokerageId: string | null; key: string; bytes: Buffer | Uint8Array; contentType: string; ext: string }): Promise<string> {
  const { createHash } = await import("node:crypto")
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { hostRenderedMedia } = await import("@/lib/remotion/media-host")
  const { GENERATED_DOCUMENT_BUCKET } = await import("@/lib/storage/document-buckets")
  const path = `paid-replay/${a.brokerageId ?? "platform"}/${createHash("sha256").update(a.key).digest("hex").slice(0, 40)}.${a.ext}`
  return hostRenderedMedia(createServiceClient(), path, Buffer.from(a.bytes), a.contentType, GENERATED_DOCUMENT_BUCKET)
}

/** Read a replay copy back. null when it is not a stored reference of THIS tenant, or the storage read is refused. */
export async function loadReplayCopy(ref: string | null | undefined, brokerageId: string | null): Promise<Buffer | null> {
  if (!ref) return null
  const { parseDocumentRef } = await import("@/lib/storage/signed-doc-url")
  const parsed = parseDocumentRef(ref)
  if (!parsed || !parsed.path.startsWith(`paid-replay/${brokerageId ?? "platform"}/`)) return null
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { data, error } = await createServiceClient().storage.from(parsed.bucket).download(parsed.path)
  if (error || !data) return null
  return Buffer.from(await (data as Blob).arrayBuffer())
}
