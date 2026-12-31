// lib/listings/mls-number-reminder.ts
// ─────────────────────────────────────────────────────────────────────────────
// MLS-NUMBER ENTRY REMINDER (Listing Concierge domain). The seller portal's marketing card only shows
// MLS / Zillow / Realtor.com as "live" once a real mls_number is on the listing (see
// marketing-channels.ts) — because the MLS is what actually syndicates to those portals. When a listing
// goes live (MLS_ACTIVE per the Lifecycle contract) but the agent hasn't entered the MLS number yet,
// this nudges them ONCE to add it (updateListing already accepts mls_number), so syndication flips
// honestly to "live" for the seller. Idempotent per listing — one nudge, never nagging. Best-effort.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"

// TOMBSTONE: lib/listings/mls-reminder-policy.ts merged here (its one importer); this file is the survivor.
// lib/listings/mls-reminder-policy.ts
// ─────────────────────────────────────────────────────────────────────────────
// PURE eligibility for the MLS-number entry reminder — split out of the server-only runner so it's
// unit-testable. A live listing (MLS_ACTIVE / active) with no MLS number and an agent to prompt is the
// only thing reminded. No I/O.

interface MlsReminderInput {
  /** lifecycle_stage = MLS_ACTIVE, or status = active — the listing should be on the MLS. */
  isLiveListing: boolean
  /** A real MLS number is already on file. */
  hasMlsNumber: boolean
  /** There's a listing agent to notify. */
  hasAgent: boolean
}

/** PURE. A live listing with no MLS number and an agent to prompt → remind to enter it. */
export function needsMlsNumberReminder(input: MlsReminderInput): boolean {
  return input.isLiveListing && !input.hasMlsNumber && input.hasAgent
}


type Svc = ReturnType<typeof createServiceClient>

export interface MlsReminderResult { scanned: number; reminded: number }

export async function runMlsNumberReminders(
  brokerageId: string, client?: Svc, opts?: { limit?: number },
): Promise<MlsReminderResult> {
  const svc = client ?? createServiceClient()
  const result: MlsReminderResult = { scanned: 0, reminded: 0 }
  if (!brokerageId) return result

  // Live listings (MLS_ACTIVE or active) — the syndication-eligible set.
  const { data: rows } = await svc.from("listings")
    .select("id, address, mls_number, status, lifecycle_stage, agent_id")
    .eq("brokerage_id", brokerageId)
    .or("lifecycle_stage.eq.MLS_ACTIVE,status.eq.active")
    .limit(opts?.limit ?? 200)

  for (const l of (rows ?? []) as Array<{ id: string; address: string | null; mls_number: string | null; status: string | null; lifecycle_stage: string | null; agent_id: string | null }>) {
    const eligible = needsMlsNumberReminder({
      isLiveListing: l.lifecycle_stage === "MLS_ACTIVE" || l.status === "active",
      hasMlsNumber: !!l.mls_number?.trim(),
      hasAgent: !!l.agent_id,
    })
    if (!eligible) continue
    result.scanned++
    try {
      // Resolve the listing agent's user id (listings.agent_id → agents.user_id).
      const { data: agent } = await svc.from("agents").select("user_id").eq("id", l.agent_id!).maybeSingle()
      const agentUserId = (agent as { user_id: string | null } | null)?.user_id ?? null
      if (!agentUserId) continue

      // Idempotent — one nudge per listing (until the number is added). Never nag.
      const { data: existing } = await svc.from("notifications").select("id")
        .eq("entity_type", "listing").eq("entity_id", l.id).eq("type", "mls_number_needed")
        .limit(1).maybeSingle()
      if (existing) continue

      // Wave 81C — THE MLS CUT RIDES THE MLS NUDGE. The admin enters the
      // listing in the MLS by hand (mls-syndication ruling); the unbranded
      // video (ai_video_projects.usage_intent='mls', lib/video/render-cut.ts)
      // is what goes in the UNBRANDED virtual-tour / media field, so the nudge
      // hands over its link when one has rendered. Read the error (§3).
      const { data: mlsCut, error: mlsCutError } = await svc.from("ai_video_projects")
        .select("video_url").eq("brokerage_id", brokerageId).eq("listing_id", l.id)
        .eq("usage_intent", "mls").not("video_url", "is", null)
        .order("created_at", { ascending: false }).limit(1).maybeSingle()
      if (mlsCutError) console.warn("[mls-number-reminder] MLS-cut lookup refused — nudging without the link:", mlsCutError.message)
      const mlsCutUrl = (mlsCut as { video_url?: string | null } | null)?.video_url ?? null
      const mlsCutLine = mlsCutUrl
        ? ` The unbranded MLS video for the MLS's unbranded virtual-tour / media field: ${mlsCutUrl} (no agent or brokerage branding, contact or QR — the branded cut stays on social).`
        : ""

      const { error } = await svc.from("notifications").insert({
        user_id: agentUserId, brokerage_id: brokerageId, type: "mls_number_needed",
        title: "Add the MLS number to confirm syndication",
        body: `${l.address ?? "Your listing"} is live but has no MLS number on file yet. Add it on the listing so the MLS — and the portals it syndicates to (Zillow, Realtor.com) — show as live in the seller's portal.${mlsCutLine}`,
        entity_type: "listing", entity_id: l.id, priority: "medium", is_read: false,
      })
      if (!error) result.reminded++
    } catch { /* best-effort per listing */ }
  }
  return result
}
