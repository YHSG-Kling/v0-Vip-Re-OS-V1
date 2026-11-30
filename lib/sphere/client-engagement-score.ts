/**
 * lib/sphere/client-engagement-score.ts — THE ONE past-client engagement score (wave 157, lane 157O.3, owner D26: "finish the
 * engagement-score scheduler as a real product door with receipts and recovery").
 *
 * client_engagement_scores is read by the past-clients screen (app/actions/lifetime-customers.ts → app/lifetime-customers/page.tsx)
 * and the referrals sphere maths (app/referrals/page.tsx), and its only writer — app/actions/lifetime-customer-touchpoints.ts
 * calculateEngagementScore — had no caller, so the score those screens show was never computed. This module is that writer's
 * body, made callable with no session so BOTH doors run the same arithmetic:
 *   · the person's "Recalculate" (the session action, gated + one receipt per press), and
 *   · the nightly scheduler (app/api/cron/engagement-scores → recalculateClientEngagementScores below; the cron run record is the
 *     receipt, with counts, and every per-client failure is listed, never swallowed).
 *
 * FIXED ON THE WAY (a scheduler would have made it visible on every client): the old body stamped `last_interaction` with the
 * CALCULATION time, and the screen reads it as "last touchpoint" — so a recalculation told the agent every client was contacted
 * "Today". It is now the latest SENT touchpoint's date (null when none was ever sent).
 *
 * Tenant: every read and the write are pinned to the caller-verified brokerage; the contact is proven in it before the upsert
 * (the table is UNIQUE(contact_id), so an unproven id could overwrite another tenant's client). Refused reads THROW (a refused
 * read must not score a client 0); the upsert is counted.
 */

type Svc = { from: (table: string) => any }

export interface EngagementScoreResult {
  engagementScore: number
  referralPotentialScore: number
  touchpoints: number
  referralsGiven: number
  lastInteraction: string | null
}

/** PURE — the score from the facts (the arithmetic the screens have always described). */
export function scoreEngagement(f: { sent: number; replied: number; referralsGiven: number }): { engagementScore: number; referralPotentialScore: number } {
  const responseRate = f.sent > 0 ? (f.replied / f.sent) * 100 : 0
  const engagementScore = Math.min(100, Math.round(responseRate * 0.6 + f.referralsGiven * 10 + f.sent * 2))
  const referralPotentialScore = Math.min(100, Math.round(responseRate * 0.4 + engagementScore * 0.4 + f.referralsGiven * 5))
  return { engagementScore, referralPotentialScore }
}

export async function computeClientEngagementScore(
  svc: Svc,
  input: { brokerageId: string; contactId: string; agentId: string | null; now?: Date },
): Promise<EngagementScoreResult> {
  const { brokerageId, contactId } = input
  if (!brokerageId || !contactId) throw new Error("A score needs a verified brokerage and a contact")
  const { data: contact, error: contactError } = await svc
    .from("contacts").select("id").eq("id", contactId).eq("brokerage_id", brokerageId).maybeSingle()
  if (contactError) throw new Error(`Could not verify the contact: ${contactError.message}`)
  if (!contact) throw new Error("Contact not found in your brokerage")

  const { data: touchpoints, error: touchpointsError } = await svc
    .from("lifetime_customer_touchpoints")
    .select("id, engagement_data, sent_date, scheduled_date")
    .eq("contact_id", contactId).eq("brokerage_id", brokerageId).eq("status", "sent")
  if (touchpointsError) throw new Error(`Could not read the touchpoints: ${touchpointsError.message}`)

  // Referrals given BY this contact: canonical column is referred_by (text) — the same reading the score has always used.
  const { data: referrals, error: referralsError } = await svc
    .from("referrals").select("id").eq("brokerage_id", brokerageId).eq("referred_by", contactId)
  if (referralsError) throw new Error(`Could not read the referrals: ${referralsError.message}`)

  const sent = (touchpoints ?? []) as Array<{ engagement_data?: { replied?: unknown } | null; sent_date?: string | null; scheduled_date?: string | null }>
  const replied = sent.filter((t) => !!t.engagement_data?.replied).length
  const referralsGiven = (referrals ?? []).length
  const { engagementScore, referralPotentialScore } = scoreEngagement({ sent: sent.length, replied, referralsGiven })
  const dates = sent.map((t) => t.sent_date ?? t.scheduled_date ?? null).filter((d): d is string => !!d).sort()
  const lastInteraction = dates.length > 0 ? dates[dates.length - 1] : null

  const { data: written, error } = await svc.from("client_engagement_scores").upsert({
    brokerage_id: brokerageId,
    contact_id: contactId,
    agent_id: input.agentId,
    score: engagementScore,
    touchpoints_count: sent.length,
    referrals_given: referralsGiven,
    last_interaction: lastInteraction,
    calculated_at: (input.now ?? new Date()).toISOString(),
  }, { onConflict: "contact_id" }).select("contact_id")
  if (error) throw new Error(`The engagement score was not recorded: ${error.message}`)
  if (!written || written.length === 0) throw new Error("The engagement score was not recorded")
  return { engagementScore, referralPotentialScore, touchpoints: sent.length, referralsGiven, lastInteraction }
}

export interface EngagementSweepResult {
  candidates: number
  updated: number
  skippedFresh: number
  failures: Array<{ contactId: string; brokerageId: string; error: string }>
}

/**
 * THE SCHEDULER'S PASS. Candidates: every (tenant, client, agent) with a SENT lifetime touchpoint — the clients the past-clients
 * screen scores. A client scored within `freshHours` is skipped (a re-run the same night recomputes nothing — at most once a
 * day). Bounded by `limit`. Each client's failure is recorded and the sweep continues (RECOVERY: the next night re-tries it,
 * because a failed client keeps its stale calculated_at).
 */
export async function recalculateClientEngagementScores(
  svc: Svc,
  opts: { now?: Date; limit?: number; freshHours?: number } = {},
): Promise<EngagementSweepResult> {
  const now = opts.now ?? new Date()
  const limit = Math.max(1, Math.min(opts.limit ?? 200, 1000))
  const freshMs = (opts.freshHours ?? 20) * 3_600_000
  const out: EngagementSweepResult = { candidates: 0, updated: 0, skippedFresh: 0, failures: [] }

  const { data: rows, error } = await svc
    .from("lifetime_customer_touchpoints").select("brokerage_id, contact_id, agent_id").eq("status", "sent").limit(5000)
  if (error) throw new Error(`Could not read the sent touchpoints: ${error.message}`)
  const seen = new Map<string, { brokerageId: string; contactId: string; agentId: string | null }>()
  for (const r of (rows ?? []) as Array<{ brokerage_id: string | null; contact_id: string | null; agent_id: string | null }>) {
    if (!r.brokerage_id || !r.contact_id) continue
    const key = `${r.brokerage_id}:${r.contact_id}`
    if (!seen.has(key)) seen.set(key, { brokerageId: r.brokerage_id, contactId: r.contact_id, agentId: r.agent_id ?? null })
  }
  const all = [...seen.values()]
  out.candidates = all.length
  if (all.length === 0) return out

  const { data: existing, error: existingError } = await svc
    .from("client_engagement_scores").select("contact_id, brokerage_id, calculated_at").in("contact_id", all.map((c) => c.contactId))
  if (existingError) throw new Error(`Could not read the existing scores: ${existingError.message}`)
  const lastAt = new Map<string, number>()
  for (const e of (existing ?? []) as Array<{ contact_id: string; brokerage_id: string | null; calculated_at: string | null }>) {
    if (e.calculated_at) lastAt.set(`${e.brokerage_id}:${e.contact_id}`, new Date(e.calculated_at).getTime())
  }

  let done = 0
  for (const c of all) {
    if (done >= limit) break
    const prev = lastAt.get(`${c.brokerageId}:${c.contactId}`)
    if (prev !== undefined && now.getTime() - prev < freshMs) { out.skippedFresh++; continue }
    done++
    try {
      await computeClientEngagementScore(svc, { ...c, now })
      out.updated++
    } catch (e) {
      out.failures.push({ contactId: c.contactId, brokerageId: c.brokerageId, error: e instanceof Error ? e.message : String(e) })
    }
  }
  return out
}
