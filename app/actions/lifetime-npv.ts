"use server"

/**
 * Lifetime Customer NPV + Income Forecast — read actions for the UI.
 *
 *   - getAgentLifetimeNpvRanked      — NPV-ranked sphere panel data
 *   - getAgentIncomeForecast         — latest forecast snapshot for hero card
 *   - getDueTouchpoints              — overdue / due-this-week list
 *   - rescanLifetimeNpvForecastAction — admin/agent on-demand rescan
 *
 * THE SEAT COMES FROM THE SESSION (wave 159, lane 159C follow-up 4). Both reads show money valued from ONE agent's own
 * recorded commissions ("based on your N closed deals"), so they answer only for the caller's own agent seat — users.id
 * → agents.id through getAgentContext (the two id spaces are disjoint, CLAUDE.md §3) — and the tenant from the same
 * place (§4). They used to take an `agentId` parameter: both pages handed them a USERS id, which an agents(id) column
 * never matches, so the panel and the card were always empty; and lifetime_customer_npv_scores' RLS admits the whole
 * tenant, so any id in the body read that agent's ledger. The parameter is gone.
 */

import { createClient } from "@/lib/supabase/server"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { SPHERE_UNREADABLE_NOTE, latestByContact as dedupeLedger, sphereBasisNote, storedNpvValue } from "@/lib/lifetime-customer-npv/current"
import { projectAgentSphereReferralValue } from "@/lib/lifetime-customer-npv/scorer"
import { isValidUUID } from "@/lib/validations"
import { revalidatePath } from "next/cache"

// ─── Types ────────────────────────────────────────────────────────────────

export type NpvTier = "platinum" | "gold" | "silver" | "bronze" | "dormant"

export interface NpvFactorBreakdown {
  transactionHistory: number
  referralHistory:    number
  engagement:         number
  wealth:             number
  recency:            number
  previousScore:      number | null
}

export interface NpvRow {
  contactId:          string
  contactName:        string | null
  contactType:        string | null
  npvScore:           number
  /** Null = not estimated (no commission history to price a referral) — print npvWords, never $0. */
  npvDollars:         number | null
  /** "about $X — based on your N closed deals", or "Value not estimated — no commission recorded". */
  npvWords:           string
  /** The basis alone ("based on your N closed deals"), or the not-estimated words. */
  npvNote:            string
  tier:               NpvTier
  recommendedAction:  string | null
  recommendedCadence: string | null
  nextTouchpointDue:  string | null
  signals:            Array<{ label: string; weight?: number; dollars?: number }>
  scoreDelta:         number | null
  computedAt:         string
  factors:            NpvFactorBreakdown
}

export interface AgentIncomeForecast {
  agentId:                string
  brokerageId:            string
  computedAt:             string
  weighted30:             number
  weighted60:             number
  weighted90:             number
  raw30:                  number
  raw60:                  number
  raw90:                  number
  sphereReferralExpected: number
  /** What the sphere term leaves out, in words, or null (contacts with no referral value are never priced). */
  sphereNote:             string | null
  /** What sphereReferralExpected is based on ("… based on your N closed deals"), or null when it is 0 (nothing counted). */
  sphereBasisNote:        string | null
  /** weighted90 + sphereReferralExpected; the pipeline ALONE when totalIncludesSphere is false. */
  totalForecast90:        number
  /** False when no sphere dollars are counted, so the headline is the pipeline only (and the card says so). */
  totalIncludesSphere:    boolean
  lowBandPct:             number
  highBandPct:            number
  dealCount:              number
  activeListingCount:     number
  byStage:                Array<{ stage: string; count: number; weightedGci: number }>
  weighted90Delta:        number | null
}

// ─── NPV ranked sphere ────────────────────────────────────────────────────

export async function getAgentLifetimeNpvRanked(params?: {
  limit?:   number
  /** Filter to one tier when set */
  tier?:    NpvTier
}): Promise<{ success: boolean; error?: string; rows?: NpvRow[] }> {
  // The seat and the tenant from the SESSION (see the header): never an id from the caller.
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return { success: false, error: "Unauthorized" }
  // No agent seat in a tenant → no ledger of their own: an honest empty list.
  if (!ctx.agentId || !ctx.brokerageId) return { success: true, rows: [] }
  const seat = { agentId: ctx.agentId, brokerageId: ctx.brokerageId }
  const supabase = await createClient()

  // RLS admits the whole tenant, so the read pins BOTH the agent and the tenant, and the rows are re-checked below.
  // We approximate "latest per contact" by ordering DESC and de-duping in JS.
  let q = supabase
    .from("lifetime_customer_npv_scores")
    .select("contact_id, agent_id, brokerage_id, npv_score, npv_dollars, tier, recommended_action, recommended_cadence, next_touchpoint_due, signals, score_delta, computed_at, transaction_history_score, referral_history_score, engagement_score, wealth_score, recency_score, previous_score")
    .eq("agent_id", seat.agentId)
    .eq("brokerage_id", seat.brokerageId)
    .order("computed_at", { ascending: false })
    .limit(2000)
  if (params?.tier) q = q.eq("tier", params.tier)

  const { data, error } = await q
  if (error) return { success: false, error: error.message }

  // Newest ledger row per contact via the ONE shared rule (this table is
  // append-only). The map below preserves this action's richer projection.
  const latestByContact = new Map<string, NpvRow>()
  for (const r of dedupeLedger(((data ?? []) as Array<{
    contact_id: string; agent_id: string | null; brokerage_id: string | null; npv_score: number; npv_dollars: number; tier: NpvTier;
    recommended_action: string | null; recommended_cadence: string | null;
    next_touchpoint_due: string | null;
    signals: Array<{ label: string; weight?: number; dollars?: number }> | null;
    score_delta: number | null; computed_at: string;
    transaction_history_score: number | null; referral_history_score: number | null;
    engagement_score: number | null; wealth_score: number | null;
    recency_score: number | null; previous_score: number | null
  }>).filter((r) => r.agent_id === seat.agentId && r.brokerage_id === seat.brokerageId))) {
    // The ONE reader of a stored lifetime value: a figure only with its basis signal (the agent's own recorded
    // commissions); a row priced from an assumed amount, or with no history, reads as not estimated.
    const value = storedNpvValue(r.npv_dollars, r.signals)
    latestByContact.set(r.contact_id, {
      contactId:          r.contact_id,
      contactName:        null,  // hydrated below
      contactType:        null,
      npvScore:           Number(r.npv_score),
      npvDollars:         value.dollars,
      npvWords:           value.words,
      npvNote:            value.note,
      tier:               r.tier,
      recommendedAction:  r.recommended_action,
      recommendedCadence: r.recommended_cadence,
      nextTouchpointDue:  r.next_touchpoint_due,
      signals:            r.signals ?? [],
      scoreDelta:         r.score_delta != null ? Number(r.score_delta) : null,
      computedAt:         r.computed_at,
      factors: {
        transactionHistory: Number(r.transaction_history_score ?? 0),
        referralHistory:    Number(r.referral_history_score ?? 0),
        engagement:          Number(r.engagement_score ?? 0),
        wealth:              Number(r.wealth_score ?? 0),
        recency:             Number(r.recency_score ?? 0),
        previousScore:       r.previous_score != null ? Number(r.previous_score) : null,
      },
    })
  }

  // Hydrate contact names + types
  const ids = Array.from(latestByContact.keys())
  if (ids.length > 0) {
    const { data: contacts } = await supabase
      .from("contacts")
      .select("id, first_name, last_name, contact_type")
      .in("id", ids)
    for (const c of (contacts ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; contact_type: string | null }>) {
      const row = latestByContact.get(c.id)
      if (!row) continue
      row.contactName = `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || null
      row.contactType = c.contact_type
    }
  }

  const rows = Array.from(latestByContact.values()).sort((a, b) => b.npvScore - a.npvScore)
  return { success: true, rows: rows.slice(0, params?.limit ?? 100) }
}

// ─── Income Forecast — latest snapshot ────────────────────────────────────

export async function getAgentIncomeForecast(): Promise<{ success: boolean; error?: string; data?: AgentIncomeForecast | null }> {
  // The seat and the tenant from the SESSION (see the header): never an id from the caller.
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return { success: false, error: "Unauthorized" }
  // No agent seat in a tenant → no forecast of their own.
  if (!ctx.agentId || !ctx.brokerageId) return { success: true, data: null }
  const seat = { agentId: ctx.agentId, brokerageId: ctx.brokerageId }
  const supabase = await createClient()

  const { data, error } = await supabase
    .from("income_forecast_snapshots")
    .select("*")
    .eq("agent_id", seat.agentId)
    .eq("brokerage_id", seat.brokerageId)
    .order("computed_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) return { success: false, error: error.message }
  if (!data) return { success: true, data: null }

  const r = data as {
    agent_id: string; brokerage_id: string; computed_at: string;
    weighted_30: number; weighted_60: number; weighted_90: number;
    raw_30: number; raw_60: number; raw_90: number;
    sphere_referral_expected: number; low_band_pct: number; high_band_pct: number;
    deal_count: number; active_listing_count: number;
    by_stage: Array<{ stage: string; count: number; weightedGci: number }> | null;
    weighted_90_delta: number | null
  }
  if (r.agent_id !== seat.agentId || r.brokerage_id !== seat.brokerageId) return { success: true, data: null }
  // What the sphere figure LEAVES OUT, and what the figure it keeps is BASED ON, counted from the same ledger with THIS
  // caller's client (RLS), pinned to the session's agent and tenant — the snapshot has no column for either. A refused
  // read is said in words (projectAgentSphereReferralValue: "could not be read"), never as nothing left out.
  let live: Awaited<ReturnType<typeof projectAgentSphereReferralValue>> | null = null
  try {
    live = await projectAgentSphereReferralValue({ agentId: seat.agentId, brokerageId: seat.brokerageId, horizonDays: 90, db: supabase })
  } catch { live = null }
  const sphereNote = live ? live.note : SPHERE_UNREADABLE_NOTE
  // The stored sphere figure has no basis column. It is shown only while the ledger still values this agent's contacts
  // from their own recorded commissions, and with that basis beside it; otherwise it is not added (fail closed, as
  // storedNpvValue reads a stored lifetime value) and the headline is the pipeline only.
  const storedSphere = Number(r.sphere_referral_expected ?? 0)
  const sphere = live && live.counted > 0 && Number.isFinite(storedSphere) && storedSphere > 0 ? storedSphere : 0
  const sphereBasis = sphere > 0 && live
    ? sphereBasisNote({ dollars: sphere, counted: live.counted, horizonDays: 90, deals: live.basisDeals })
    : null
  const result: AgentIncomeForecast = {
    agentId:                r.agent_id,
    brokerageId:            r.brokerage_id,
    computedAt:             r.computed_at,
    weighted30:             Number(r.weighted_30 ?? 0),
    weighted60:             Number(r.weighted_60 ?? 0),
    weighted90:             Number(r.weighted_90 ?? 0),
    raw30:                  Number(r.raw_30 ?? 0),
    raw60:                  Number(r.raw_60 ?? 0),
    raw90:                  Number(r.raw_90 ?? 0),
    sphereReferralExpected: sphere,
    sphereNote,
    sphereBasisNote:        sphereBasis,
    totalForecast90:        Number(r.weighted_90 ?? 0) + sphere,
    totalIncludesSphere:    sphere > 0,
    lowBandPct:             Number(r.low_band_pct ?? 25),
    highBandPct:            Number(r.high_band_pct ?? 15),
    dealCount:              Number(r.deal_count ?? 0),
    activeListingCount:     Number(r.active_listing_count ?? 0),
    byStage:                r.by_stage ?? [],
    weighted90Delta:        r.weighted_90_delta != null ? Number(r.weighted_90_delta) : null,
  }
  return { success: true, data: result }
}

// ─── On-demand rescan ─────────────────────────────────────────────────────

export async function rescanLifetimeNpvForecastAction(params: {
  brokerageId: string
  agentId?:    string
}): Promise<{ success: boolean; error?: string }> {
  if (!isValidUUID(params.brokerageId)) {
    return { success: false, error: "Invalid brokerage id" }
  }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Unauthorized" }

  const secret = process.env.CRON_SECRET
  if (!secret) return { success: false, error: "CRON_SECRET not configured" }
  const base = process.env.NEXT_PUBLIC_APP_URL ?? process.env.VERCEL_URL
  const url = base
    ? `${base.startsWith("http") ? base : `https://${base}`}/api/cron/lifetime-npv-forecast-rollup`
    : "/api/cron/lifetime-npv-forecast-rollup"

  try {
    const r = await fetch(url, {
      method:  "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body:    JSON.stringify({
        brokerage_id: params.brokerageId,
        agent_id:     params.agentId ?? null,
      }),
      cache: "no-store",
    })
    const data = await r.json().catch(() => null)
    if (!r.ok) return { success: false, error: data?.error ?? `Rescan returned ${r.status}` }
    revalidatePath("/dashboard/agent")
    revalidatePath("/lifetime-customers")
    return { success: true }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : "Rescan failed" }
  }
}
