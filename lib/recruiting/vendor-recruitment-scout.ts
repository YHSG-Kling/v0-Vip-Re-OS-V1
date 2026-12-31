// lib/recruiting/vendor-recruitment-scout.ts
//
// VENDOR RECRUITMENT SCOUT (recruiting_manager) — the live side of the marketplace-growth play and the
// exact mirror of the switch-propensity scout. Weekly it finds the vendors the brokerage already relies
// on but that are still OFF-PLATFORM (no portal account, no pending invite), scores each by
// recruitment-propensity (reliance + quality + spend), and proposes ONE gated "invite these vendors"
// brief to the broker — so the marketplace grows toward the vendors it already depends on FIRST, and
// their bookings/payments/SLA/reviews become tracked and monetizable. Reuses the gated proposal rail
// (nothing auto-sends) and the existing inviteVendorToPlatformAction handshake. Idempotent per
// (brokerage, ISO week). Best-effort; never throws into a caller.

import { createServiceClient } from "@/lib/supabase/service"
import { isoWeekKey } from "@/lib/recruiting/switch-propensity-scout"

// TOMBSTONE: lib/recruiting/vendor-recruitment-propensity.ts merged here (its one importer); this file is the survivor.
// lib/recruiting/vendor-recruitment-propensity.ts
//
// VENDOR RECRUITMENT PROPENSITY — the marketplace-growth mirror of the agent switch-propensity scout.
// The brokerage already relies on a set of vendors (inspectors, stagers, photographers, lenders) through
// bookings and jobs, but most of them are OFF-PLATFORM — every booking, payment, SLA and review happens
// out of band. This scores each off-platform vendor on how worth-recruiting-INTO-the-marketplace they
// are, blending RELIANCE (how much the brokerage already depends on them — the strongest "they'll say
// yes, you already work together" signal), QUALITY (their rating — you only want good vendors on your
// marketplace), and SPEND (dollar reliance — the bigger the flow, the bigger the win from tracking it).
// The Recruiting Manager then points the broker at the vendors most worth inviting FIRST.
// Pure + honest: missing data lowers a factor to neutral, never fabricated into a strong score.

export interface VendorRecruitSignals {
  /** Completed/booked engagements the brokerage has already run with this vendor. */
  totalBookings: number | null
  /** Total dollars the brokerage has paid this vendor across those engagements (USD). */
  totalSpend: number | null
  /** Average rating 0..5 (agent + client), if any reviews exist. */
  avgRating: number | null
  /** Five-star engagements as a fraction 0..1 of rated bookings, if known. */
  fiveStarRatio: number | null
}

export interface VendorRecruitPropensity {
  /** 0..1 — how worth-recruiting-now this vendor is. */
  score: number
  tier: "hot" | "warm" | "cool"
  reasons: string[]
}

/** PURE: the RELIANCE sub-score (0..1) from booking volume. Saturates at ~20 engagements. */
function relianceScore(totalBookings: number | null): { v: number; reason: string | null } {
  if (totalBookings == null || !(totalBookings > 0)) return { v: 0.25, reason: null }
  const v = Math.min(1, totalBookings / 20)
  const reason = totalBookings >= 5 ? `You've already run ${totalBookings} engagements with them — a working relationship.` : null
  return { v, reason }
}

/** PURE: the QUALITY sub-score (0..1) from rating + five-star ratio. */
function qualityScore(avgRating: number | null, fiveStarRatio: number | null): { v: number; reason: string | null } {
  if (avgRating == null || !(avgRating > 0)) return { v: 0.4, reason: null }
  const base = Math.min(1, avgRating / 5)
  // A strong five-star ratio nudges a good vendor up; missing → no nudge (honest).
  const bonus = fiveStarRatio != null && fiveStarRatio > 0 ? Math.min(0.15, fiveStarRatio * 0.15) : 0
  const v = Math.min(1, base + bonus)
  const reason = avgRating >= 4.5 ? `Rated ${avgRating.toFixed(1)}/5 — a marketplace-quality vendor.` : null
  return { v, reason }
}

/** PURE: the SPEND sub-score (0..1) — dollar reliance. Saturates at ~$10k of flow. */
function spendScore(totalSpend: number | null): { v: number; reason: string | null } {
  if (totalSpend == null || !(totalSpend > 0)) return { v: 0.3, reason: null }
  const v = Math.min(1, totalSpend / 10_000)
  const reason = totalSpend >= 3_000 ? `~$${Math.round(totalSpend).toLocaleString()} already flows to them off-platform — capture it.` : null
  return { v, reason }
}

/**
 * PURE: score an off-platform vendor's recruitment-propensity (0..1) + tier + human reasons. Weighted:
 * reliance 45% (the strongest "you already work together" signal), quality 35%, spend 20% — the exact
 * mirror of the agent switch-propensity weights so the two recruiting sides read the same.
 */
export function computeVendorRecruitmentPropensity(sig: VendorRecruitSignals): VendorRecruitPropensity {
  const reliance = relianceScore(sig.totalBookings)
  const quality = qualityScore(sig.avgRating, sig.fiveStarRatio)
  const spend = spendScore(sig.totalSpend)
  const score = Math.round(Math.min(1, Math.max(0, 0.45 * reliance.v + 0.35 * quality.v + 0.20 * spend.v)) * 100) / 100
  const reasons = [reliance.reason, quality.reason, spend.reason].filter((r): r is string => !!r)
  if (reasons.length === 0) reasons.push("A vendor you use occasionally — worth having on the marketplace.")
  const tier: VendorRecruitPropensity["tier"] = score >= 0.7 ? "hot" : score >= 0.5 ? "warm" : "cool"
  return { score, tier, reasons }
}

export interface ScoredVendor extends VendorRecruitPropensity {
  vendorId: string
  name: string
  category: string | null
}

/**
 * PURE: rank off-platform vendors by recruitment-propensity, highest first (deterministic by name on
 * ties). The Recruiting Manager works the top of this list — the vendors most worth inviting first.
 */
export function rankVendorsByRecruitmentPropensity(
  vendors: Array<{ id: string; name: string | null; category: string | null } & VendorRecruitSignals>,
): ScoredVendor[] {
  return vendors
    .map((v) => ({
      vendorId: v.id,
      name: (v.name ?? "").trim() || "A vendor",
      category: v.category ?? null,
      ...computeVendorRecruitmentPropensity(v),
    }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
}


type Svc = ReturnType<typeof createServiceClient>

/** PURE: the broker brief body from the ranked vendors (top N hot/warm invite targets). */
export function buildVendorInviteBrief(ranked: ScoredVendor[], topN = 5): { subject: string; body: string } | null {
  const targets = ranked.filter((v) => v.tier !== "cool").slice(0, topN)
  if (targets.length === 0) return null
  const lines = [
    `Vendors you already rely on but who aren't on your marketplace yet — worth inviting first:`,
    ...targets.map((t, i) => `${i + 1}. ${t.name}${t.category ? ` (${t.category})` : ""} — ${Math.round(t.score * 100)}% (${t.tier}). ${t.reasons[0] ?? ""}`),
    `Inviting them onto the platform makes every booking, payment, SLA and review tracked — and opens a marketplace revenue share. I've left the outreach in your queue; approve to send.`,
  ]
  return { subject: `Top ${targets.length} vendors to recruit onto your marketplace`, body: lines.join("\n\n") }
}

export interface VendorScoutResult { scored: number; hot: number; briefProposed: boolean }

/** Aggregate the real reliance/quality/spend signals for a brokerage's vendors (best-effort). */
async function gatherVendorSignals(svc: Svc, brokerageId: string): Promise<Map<string, VendorRecruitSignals>> {
  const sig = new Map<string, VendorRecruitSignals>()
  const bump = (id: string): VendorRecruitSignals => {
    let s = sig.get(id)
    if (!s) { s = { totalBookings: null, totalSpend: null, avgRating: null, fiveStarRatio: null }; sig.set(id, s) }
    return s
  }

  // Rating aggregates (authoritative bookings count + rating live here).
  const { data: ratings } = await svc.from("vendor_ratings")
    .select("vendor_id, avg_agent_rating, avg_client_rating, review_avg, five_star_count, total_bookings")
    .eq("brokerage_id", brokerageId).limit(2000)
  for (const r of (ratings ?? []) as any[]) {
    const s = bump(r.vendor_id)
    const rs = [r.avg_agent_rating, r.avg_client_rating].filter((x) => typeof x === "number" && x > 0)
    s.avgRating = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null
    // No booking rating → the approved-review average (same rollup row). TOMBSTONE: the fallback was vendors.rating.
    if (s.avgRating == null && typeof r.review_avg === "number" && r.review_avg > 0) s.avgRating = r.review_avg
    s.totalBookings = typeof r.total_bookings === "number" ? r.total_bookings : null
    s.fiveStarRatio = r.total_bookings > 0 && typeof r.five_star_count === "number" ? r.five_star_count / r.total_bookings : null
  }

  // Booking spend (and a booking-count fallback where no rating row exists).
  const { data: bookings } = await svc.from("vendor_bookings")
    .select("vendor_id, cost").eq("brokerage_id", brokerageId).limit(5000)
  const bookCount = new Map<string, number>()
  for (const b of (bookings ?? []) as any[]) {
    const s = bump(b.vendor_id)
    if (typeof b.cost === "number" && b.cost > 0) s.totalSpend = (s.totalSpend ?? 0) + b.cost
    bookCount.set(b.vendor_id, (bookCount.get(b.vendor_id) ?? 0) + 1)
  }
  for (const [id, n] of bookCount) { const s = bump(id); if (s.totalBookings == null) s.totalBookings = n }

  return sig
}

/** Score a brokerage's OFF-PLATFORM vendors and propose one gated weekly invite brief. Best-effort. */
export async function runVendorRecruitmentScout(
  svc: Svc, params: { brokerageId: string; now?: Date },
): Promise<VendorScoutResult> {
  const out: VendorScoutResult = { scored: 0, hot: 0, briefProposed: false }
  const now = params.now ?? new Date()

  const { data: vendors } = await svc.from("vendors")
    .select("id, name, category, status")
    .eq("brokerage_id", params.brokerageId).limit(1000)
  if (!vendors || vendors.length === 0) return out

  // OFF-PLATFORM = no portal account (user_role_assignments.vendor_id) and no pending invitation.
  const [{ data: onPlatform }, { data: pending }] = await Promise.all([
    svc.from("user_role_assignments").select("vendor_id").eq("brokerage_id", params.brokerageId).not("vendor_id", "is", null).limit(5000),
    svc.from("vendor_invitations").select("vendor_id").eq("brokerage_id", params.brokerageId).eq("status", "pending").limit(5000),
  ])
  const excluded = new Set<string>()
  for (const r of (onPlatform ?? []) as any[]) if (r.vendor_id) excluded.add(r.vendor_id)
  for (const r of (pending ?? []) as any[]) if (r.vendor_id) excluded.add(r.vendor_id)

  const candidates = (vendors as any[]).filter((v) => !excluded.has(v.id))
  if (candidates.length === 0) return out

  const signals = await gatherVendorSignals(svc, params.brokerageId)
  const enriched = candidates.map((v) => {
    const s = signals.get(v.id) ?? { totalBookings: null, totalSpend: null, avgRating: null, fiveStarRatio: null }
    return { id: v.id, name: v.name, category: v.category, ...s }
  })

  const ranked = rankVendorsByRecruitmentPropensity(enriched)
  out.scored = ranked.length
  out.hot = ranked.filter((v) => v.tier === "hot").length

  const brief = buildVendorInviteBrief(ranked)
  if (!brief) return out

  const dedupeTag = `VENDOR RECRUITMENT BRIEF — ${isoWeekKey(now)}`
  const { data: prior } = await svc.from("agent_client_messages").select("id")
    .eq("brokerage_id", params.brokerageId).eq("entity_type", "brokerage").eq("entity_id", params.brokerageId)
    .eq("agent_kind", "recruiting_manager").ilike("rationale", `${dedupeTag}%`).limit(1).maybeSingle()
  if (prior) return out

  try {
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: params.brokerageId, agentKind: "recruiting_manager", entityType: "brokerage", entityId: params.brokerageId,
      recipientContactId: null, audience: "agent",
      subject: brief.subject, body: brief.body,
      rationale: `${dedupeTag} — ${out.hot} hot / ${out.scored} scored; review before it reaches the broker.`,
      channel: "portal",
    }, svc)
    out.briefProposed = res.ok
  } catch { /* best-effort */ }
  return out
}

/** Autonomous: score every brokerage's off-platform vendors (rides the weekly recruit-outreach cron). */
export async function runVendorRecruitmentScoutAll(svc: Svc, now?: Date): Promise<{ brokerages: number; briefs: number; hot: number }> {
  const out = { brokerages: 0, briefs: 0, hot: 0 }
  const { data: rows } = await svc.from("brokerages").select("id").limit(1000)
  for (const b of (rows ?? []) as Array<{ id: string }>) {
    out.brokerages++
    try { const r = await runVendorRecruitmentScout(svc, { brokerageId: b.id, now }); if (r.briefProposed) out.briefs++; out.hot += r.hot } catch { /* keep going */ }
  }
  return out
}
