// lib/intelligence/open-house-lead-routing-runner.ts
//
// Live side of OPEN-HOUSE LEAD ROUTING — after an open house wraps and attendees are scored, hand the
// hot, unrepresented buyer leads from the Listing Concierge's event to the AI ISA over the bus, so
// they enter the buyer pipeline instead of dying as a dashboard count. One handoff signal per event
// (carrying the hot leads). Idempotent per event. Best-effort; never throws.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"

// TOMBSTONE: lib/intelligence/open-house-lead-routing.ts merged here (its one importer); this file is the survivor.
// lib/intelligence/open-house-lead-routing.ts
//
// OPEN-HOUSE LEAD ROUTING (pure) — the cross-manager bridge from a SELLER event to the BUYER
// pipeline. An open house is the Listing Concierge's; the hot buyers who walk through it are the
// Shopping Agent / AI ISA's. Today those attendees get scored and bucketed into a COUNT and then
// vanish. This selects the hot buyer leads worth handing to the AI ISA to qualify — so a great
// Saturday open house turns into Monday's worked buyer pipeline, instead of a number on a dashboard.
// Pure (no I/O), unit-tested directly; the runner publishes the handoff over the bus.

interface OpenHouseAttendeeLite {
  id: string
  /** the precomputed attendee lead score (open_house_attendees.ai_lead_score). */
  ai_lead_score?: number | null
  interest_level?: string | null
  name?: string | null
  email?: string | null
  phone?: string | null
  /** linked CRM contact, when the attendee is already in the system. */
  contact_id?: string | null
  /** has their own agent already? (don't poach represented buyers). */
  has_agent?: boolean | null
}

interface OpenHouseHandoff {
  attendeeId: string
  score: number
  reason: string
  contactId: string | null
  name: string | null
}

// Hot interest across BOTH vocabularies in use: the temperature scale ("hot") and the engagement
// scale ("very_interested" / "ready_to_offer"). A ready-to-offer buyer with a LOW AI score is
// exactly the open-house lead we must not drop — interest overrides score.
const HOT_INTEREST = new Set(["hot", "very_interested", "ready_to_offer"])
const DEFAULT_MIN_SCORE = 70

/**
 * Select the hot, UNREPRESENTED open-house attendees worth handing to the AI ISA. Pure.
 * Hot = score ≥ minScore OR a hot interest level. Represented buyers (has_agent) are excluded —
 * we don't hand the ISA someone who already has an agent.
 */
export function selectOpenHouseHandoffs(
  attendees: OpenHouseAttendeeLite[],
  opts: { minScore?: number } = {},
): OpenHouseHandoff[] {
  const minScore = opts.minScore ?? DEFAULT_MIN_SCORE
  const out: OpenHouseHandoff[] = []
  for (const a of attendees ?? []) {
    if (a.has_agent) continue // represented — not ours to pursue
    const score = a.ai_lead_score ?? 0
    const hotInterest = HOT_INTEREST.has((a.interest_level ?? "").toLowerCase())
    if (score < minScore && !hotInterest) continue
    const reason = hotInterest
      ? `hot interest at the open house (${a.interest_level})`
      : `high attendee lead score (${score})`
    out.push({ attendeeId: a.id, score, reason, contactId: a.contact_id ?? null, name: a.name ?? null })
  }
  // Strongest first.
  return out.sort((x, y) => y.score - x.score)
}


type Svc = ReturnType<typeof createServiceClient>

export interface HandoffOpenHouseArgs {
  brokerageId: string
  eventId: string
  listingId?: string | null
  propertyAddress?: string | null
  attendees: OpenHouseAttendeeLite[]
  minScore?: number
}

export async function handoffOpenHouseLeads(args: HandoffOpenHouseArgs, client?: Svc): Promise<{ handed: number }> {
  const svc = client ?? createServiceClient()
  const hot = selectOpenHouseHandoffs(args.attendees, { minScore: args.minScore })
  if (hot.length === 0) return { handed: 0 }

  // Idempotent — one handoff per event.
  const { data: prior } = await svc.from("manager_signals")
    .select("id").eq("brokerage_id", args.brokerageId)
    .eq("signal_type", "open_house_lead_handoff").eq("entity_id", args.eventId).limit(1).maybeSingle()
  if (prior) return { handed: 0 }

  try {
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    const names = hot.slice(0, 5).map((h) => h.name ?? "a buyer").join(", ")
    const r = await publishManagerSignal({
      brokerageId: args.brokerageId, fromManager: "listing_concierge", toManager: "ai_isa",
      signalType: "open_house_lead_handoff",
      message: `${hot.length} hot buyer${hot.length === 1 ? "" : "s"} from the open house at ${args.propertyAddress ?? "a listing"} — qualify and work them: ${names}.`,
      entityType: "open_house", entityId: args.eventId,
      payload: {
        listingId: args.listingId ?? null,
        leads: hot.map((h) => ({ attendeeId: h.attendeeId, contactId: h.contactId, name: h.name, score: h.score, reason: h.reason })),
      },
    }, svc)
    return { handed: (r as any).ok ? hot.length : 0 }
  } catch {
    return { handed: 0 }
  }
}
