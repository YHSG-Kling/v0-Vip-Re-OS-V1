// lib/kernel/second-opinion-runner.ts
//
// Live side of CROSS-MANAGER SECOND OPINION — for a strategic play, ask the complementary manager
// to weigh in via the inter-manager bus. Idempotent per (contact, play). Never throws. The consulted
// manager's response comes back as its own signal (handled by its inbox), so the huddle is visible
// on the coordination feed.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { getConsultTrackRecord, describeTrackRecord } from "./consensus-memory-runner"
import type { ManagerKey } from "./manager-registry"

// TOMBSTONE: lib/kernel/second-opinion.ts merged here (its one importer); this file is the survivor.
// lib/kernel/second-opinion.ts
//
// CROSS-MANAGER SECOND OPINION (pure) — the dissent/coordination rails already let managers talk;
// this turns them into genuinely BETTER decisions. Before a high-stakes, strategic play, the owning
// manager asks a SECOND manager — the one with the complementary view — to weigh in, exactly like a
// human team huddles before a tough call. A re-list pitch or a price-drop nudge should get the
// Shopping Agent's read on live BUYER demand; an offer move should get the Deal Coordinator's eye.
// Routine touches skip it (no committee for a check-in email). Pure (no I/O), unit-tested directly.

// play type → the manager whose complementary view sharpens the call. Only STRATEGIC plays are
// listed; anything not here is routine and needs no second opinion.
const CONSULT_FOR_PLAY: Record<string, ManagerKey> = {
  relist_recovery:        "shopping_agent",   // does live buyer demand support re-listing at this price?
  price_drop:             "shopping_agent",   // will a cut actually move buyers, or just leave money on the table?
  listing_launch:         "shopping_agent",   // pre-launch read on buyer appetite
  offer_strategy:         "deal_coordinator", // does this offer move hold up through the deal mechanics?
  offer_rejection_recovery:"deal_coordinator",
  sphere_referral_ask:    "sphere_of_influence", // is the relationship warm enough to ask?
  commission_video:       "asset_manager",    // is the brand asset the right one for this moment?
}

interface SecondOpinion {
  needed: boolean
  consult: ManagerKey | null
  reason: string
}

/** Decide whether a play warrants a second manager's read, and who. Pure. */
export function secondOpinionFor(playType: string | null | undefined): SecondOpinion {
  const consult = CONSULT_FOR_PLAY[(playType ?? "").trim()]
  if (!consult) return { needed: false, consult: null, reason: "routine play — no second opinion needed" }
  return { needed: true, consult, reason: `${playType} is strategic — get ${consult}'s complementary read before acting` }
}

/** The full set of plays that trigger a huddle.
 *  @proofSeam runtime asks per play through secondOpinionFor; the enumeration exists so scripts/second-opinion-simulator.ts can sweep every strategic play and prove each names a real, complementary manager. */
export const SECOND_OPINION_PLAYS = Object.keys(CONSULT_FOR_PLAY)


type Svc = ReturnType<typeof createServiceClient>

export async function requestSecondOpinion(
  input: { brokerageId: string; fromManager: string; playType: string; contactId?: string | null; entityType?: string; entityId?: string | null; context?: string },
  client?: Svc,
): Promise<{ requested: boolean; consult: string | null }> {
  const svc = client ?? createServiceClient()
  const verdict = secondOpinionFor(input.playType)
  if (!verdict.needed || !verdict.consult) return { requested: false, consult: null }

  // Idempotent: don't re-ask the same manager about the same contact+play recently.
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString()
  if (input.contactId) {
    const { data: prior } = await svc
      .from("manager_signals")
      .select("id")
      .eq("brokerage_id", input.brokerageId)
      .eq("signal_type", "second_opinion_requested")
      .eq("to_manager", verdict.consult)
      .eq("contact_id", input.contactId)
      .gte("created_at", since)
      .ilike("message", `%${input.playType}%`)
      .limit(1)
      .maybeSingle()
    if (prior) return { requested: false, consult: verdict.consult }
  }

  // Consensus memory — read the consulted manager's accumulated track record on this play so the
  // huddle conveys whose read has earned trust (and at what weight). Best-effort; never blocks.
  let trackNote = ""
  let track: Awaited<ReturnType<typeof getConsultTrackRecord>> | null = null
  try {
    track = await getConsultTrackRecord(svc, input.brokerageId, { consult: verdict.consult, playType: input.playType })
    trackNote = ` (${describeTrackRecord(track)})`
  } catch { /* no history yet — proceed unweighted */ }

  try {
    const { publishManagerSignal } = await import("./manager-signals")
    const r = await publishManagerSignal({
      brokerageId: input.brokerageId,
      fromManager: input.fromManager as any,
      toManager: verdict.consult as any,
      signalType: "second_opinion_requested",
      message: `Before the ${input.playType} play: ${verdict.reason}.${trackNote}${input.context ? ` Context: ${input.context}` : ""}`,
      entityType: input.entityType ?? (input.contactId ? "contact" : "brokerage"),
      entityId: input.entityId ?? input.contactId ?? input.brokerageId,
      contactId: input.contactId ?? null,
      payload: {
        playType: input.playType,
        requestedBy: input.fromManager,
        trackRecord: track ? { calls: track.calls, accuracy: track.accuracy, confidence: track.confidence, weight: track.weight } : null,
      },
    }, svc)
    return { requested: !!(r as any).ok, consult: verdict.consult }
  } catch {
    return { requested: false, consult: verdict.consult }
  }
}
