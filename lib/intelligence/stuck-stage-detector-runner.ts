// lib/intelligence/stuck-stage-detector-runner.ts
//
// Live side of the STUCK-STAGE DETECTOR — for a contact, work out how long they've sat in their
// current lifecycle stage (from the latest lifecycle_events transition, falling back to the contact's
// updated_at), whether anyone's already working it (a future next_followup_at = being worked), and
// run the pure detector. If they're stuck with nothing in motion, surface it to the manager who owns
// that stage on the bus. Idempotent per (contact, stage). Best-effort; never throws.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { getPredictorTuning } from "./predictor-learning-runner"
import { shouldFireWithTuning } from "./predictor-learning"

// TOMBSTONE: lib/intelligence/stuck-stage-detector.ts merged here (its one importer); this file is the survivor.
// lib/intelligence/stuck-stage-detector.ts
//
// STUCK-STAGE DETECTOR (pure) — the journey-conformance monitor catches ILLEGAL transitions; this
// catches the quieter failure: a contact sitting in a perfectly legal stage TOO LONG with nobody
// acting. A buyer "financially verified" for 60 days who never toured, a seller "listing prep" for
// three weeks that never went live — these stall silently. This reads how long they've been in the
// stage vs the stage's expected dwell ceiling and whether anyone's already working it, and routes the
// nudge to the manager who owns that stage. Pure (no I/O), unit-tested directly.

type StuckSeverity = "none" | "watch" | "overdue"
type StageOwner = "ai_isa" | "shopping_agent" | "listing_concierge" | "deal_coordinator"

interface StuckStageInput {
  /** the canonical lifecycle stage the contact is in. */
  stage: string
  daysInStage: number
  /** the stage's expected dwell ceiling (days); the runner supplies it from the lifecycle map. */
  expectedMaxDays: number
  /** is someone already working this contact (a pending task / open action / scheduled touch)? */
  hasOpenAction: boolean
}

interface StuckStageResult {
  stuck: boolean
  severity: StuckSeverity
  /** daysInStage / expectedMaxDays. */
  ratio: number
  reason: string
}

/** Expected dwell ceilings (days) for the canonical journey stages. Conservative defaults. */
export const STAGE_DWELL_CEILINGS: Record<string, number> = {
  // lead / qualification (AI ISA)
  new: 7, lead: 7, contacted: 10, qualifying: 14, nurturing: 30,
  // buyer (Shopping Agent)
  buyer_active: 21, touring: 21, financially_verified: 30, offer_stage: 14,
  // seller (Listing Concierge)
  listing_prep: 14, pre_listing: 14, listing_appointment: 10, coming_soon: 14,
  // deal (Deal Coordinator)
  under_contract: 45, closing: 21,
}

const STAGE_OWNER_PATTERNS: Array<{ owner: StageOwner; re: RegExp }> = [
  { owner: "deal_coordinator",  re: /under.?contract|closing|escrow|pending/i },
  { owner: "listing_concierge", re: /listing|seller|pre.?list|coming_soon|appointment/i },
  { owner: "shopping_agent",    re: /buyer|tour|financ|offer|shop/i },
  { owner: "ai_isa",            re: /lead|new|contact|qualif|nurtur/i },
]

/** Which manager owns this stage (the nudge target). Pure. */
export function ownerForStage(stage: string): StageOwner {
  for (const { owner, re } of STAGE_OWNER_PATTERNS) if (re.test(stage ?? "")) return owner
  return "ai_isa" // default: the qualifier picks it up
}

/** Expected dwell ceiling for a stage (falls back to a conservative default). Pure. */
export function expectedDwellForStage(stage: string): number {
  const key = (stage ?? "").toLowerCase()
  return STAGE_DWELL_CEILINGS[key] ?? 30
}

/**
 * Detect whether a contact is stuck in its current stage. A contact already being worked
 * (hasOpenAction) is never "stuck" — someone's on it. Otherwise, past the ceiling is overdue; in the
 * warning band is watch. Pure.
 */
export function detectStuckStage(input: StuckStageInput): StuckStageResult {
  const max = input.expectedMaxDays > 0 ? input.expectedMaxDays : 30
  const ratio = input.daysInStage / max

  if (input.hasOpenAction) {
    return { stuck: false, severity: "none", ratio, reason: "already being worked — an action is open" }
  }
  if (ratio >= 1.5) {
    return { stuck: true, severity: "overdue", ratio, reason: `${input.daysInStage}d in "${input.stage}" — well past the ~${max}d the stage should take, with nothing in motion` }
  }
  if (ratio >= 1.0) {
    return { stuck: true, severity: "watch", ratio, reason: `${input.daysInStage}d in "${input.stage}" — at the ~${max}d ceiling with no action open` }
  }
  return { stuck: false, severity: "none", ratio, reason: "within the expected window" }
}


type Svc = ReturnType<typeof createServiceClient>
const DAY = 86_400_000

export interface StuckStageArgs { brokerageId: string; contactId: string; now?: string }

export async function detectAndPublishStuckStage(args: StuckStageArgs, client?: Svc): Promise<{ published: boolean; stuck: boolean; stage: string | null; severity: string }> {
  const svc = client ?? createServiceClient()
  const nowMs = new Date(args.now ?? new Date().toISOString()).getTime()

  const { data: contact } = await svc.from("contacts")
    .select("lifecycle_state, nurture_status, next_followup_at, updated_at").eq("id", args.contactId).maybeSingle()
  if (!contact) return { published: false, stuck: false, stage: null, severity: "none" }
  const stage = ((contact as any).lifecycle_state ?? (contact as any).nurture_status ?? "").toString()
  if (!stage) return { published: false, stuck: false, stage: null, severity: "none" }

  // When did they enter this stage? The latest lifecycle_events transition, else the contact's updated_at.
  let stageEntryMs = new Date((contact as any).updated_at ?? new Date(nowMs).toISOString()).getTime()
  const { data: ev } = await svc.from("lifecycle_events")
    .select("created_at").eq("entity_type", "contact").eq("entity_id", args.contactId)
    .order("created_at", { ascending: false }).limit(1).maybeSingle()
  if ((ev as any)?.created_at) { const t = new Date((ev as any).created_at).getTime(); if (Number.isFinite(t)) stageEntryMs = t }
  const daysInStage = Math.max(0, Math.floor((nowMs - stageEntryMs) / DAY))

  // Already being worked? A future-dated next_followup_at means someone's on it.
  const followAt = (contact as any).next_followup_at
  const hasOpenAction = !!followAt && new Date(followAt).getTime() > nowMs

  const result = detectStuckStage({ stage, daysInStage, expectedMaxDays: expectedDwellForStage(stage), hasOpenAction })
  if (!result.stuck) return { published: false, stuck: false, stage, severity: result.severity }

  // SELF-IMPROVING — consult the brokerage's stuck-stage track record; if its nudges have been
  // missing, only surface the strongest (overdue) cases. Honest on thin data.
  const tuning = await getPredictorTuning(svc, args.brokerageId, "stuck_stage").catch(() => null)
  if (tuning && !shouldFireWithTuning(result.severity, tuning)) {
    return { published: false, stuck: true, stage, severity: result.severity }
  }

  const owner = ownerForStage(stage)

  // Idempotent — one stall surface per (contact, stage) within the window.
  const since = new Date(nowMs - 14 * DAY).toISOString()
  const { data: prior } = await svc.from("manager_signals")
    .select("id").eq("brokerage_id", args.brokerageId).eq("signal_type", "stage_stalled")
    .eq("contact_id", args.contactId).gte("created_at", since).ilike("message", `%${stage}%`).limit(1).maybeSingle()
  if (prior) return { published: false, stuck: true, stage, severity: result.severity }

  try {
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    const r = await publishManagerSignal({
      brokerageId: args.brokerageId, fromManager: "data_steward", toManager: owner as any,
      signalType: "stage_stalled",
      message: `Stuck in "${stage}" (${result.severity}): ${result.reason}.`,
      entityType: "contact", entityId: args.contactId, contactId: args.contactId,
      payload: { stage, daysInStage, severity: result.severity, owner },
    }, svc)
    return { published: !!(r as any).ok, stuck: true, stage, severity: result.severity }
  } catch {
    return { published: false, stuck: true, stage, severity: result.severity }
  }
}
