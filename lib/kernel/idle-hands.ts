// lib/kernel/idle-hands.ts
//
// THE IDLE-HANDS INITIATIVE — managers do proactive work BETWEEN commands and crons.
// Everything so far is agent-initiated (voice) or scheduled (loops). A real team's
// managers don't sit on their hands when the inbox is empty — they look around their
// own domain, find the gap, and put finished work on the boss's desk. Overnight, the
// team fills the approval queue instead of waiting to be asked:
//
//   · Marketing Manager — a listing active 7+ days with NO social post in 7 days →
//     drafts the post (social_posts, approval_status='pending' — the existing social
//     approval gate + publish cron take it from there)
//   · Asset Manager — a deal closed in the last 14 days whose listing has NO just_sold
//     reel → dispatches one on the CANONICAL Remotion+D-ID rail (lifecycle policy +
//     cooldown apply — automatic work NEVER bypasses policy)
//   · Sphere Manager — a closing anniversary within 7 days → proposes the anniversary
//     note into the gate (human approves)
//   · Data Steward — contacts missing email/phone with no pending enrichment → queues
//     the re-run (contact_enrichment_queue, source='idle_hands') — data self-heals
//   · AI ISA — the warmest cooling lead (the stand-up's #3) gets the follow-up
//     PRE-DRAFTED into the gate (proposed, NOT auto-approved — morning auto-draft:
//     "do number three" or one tap sends what the team already typed)
//
// THE IDLE RULE: a manager only takes initiative when it has NO pending business —
// no open proposals of its own waiting on the human. Initiative never piles onto a
// backlog; it fills silence. Every move is idempotent and lands on an existing
// governed rail. NOT server-only (simulator-driven; dispatcher seam injectable).

import { createServiceClient } from "@/lib/supabase/service"
import type { ManagerKey } from "@/lib/kernel/manager-registry"
import type { PromoDispatcher } from "@/lib/kernel/voice-delegation"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

type Svc = ReturnType<typeof createServiceClient>

/** Pure: the idle rule — initiative only when the manager's own queue is clear. */
export function isManagerIdle(openProposalsByManager: Record<string, number>, manager: ManagerKey): boolean {
  return (openProposalsByManager[manager] ?? 0) === 0
}

/** Pure: the SEASONAL PLAY for a month (0-11) — the quarter-aware campaign the
 *  Campaign Orchestrator proposes once per season. */
export function seasonalPlayFor(month: number, year: number): { name: string; pitch: string } {
  const season = month >= 2 && month <= 4 ? { key: "Spring Sellers", pitch: "listing season is here — owners thinking of selling want a fresh valuation and a plan" }
    : month >= 5 && month <= 7 ? { key: "Summer Movers", pitch: "families move between school years — buyers on deadline need speed and certainty" }
    : month >= 8 && month <= 9 ? { key: "Fall Market Reset", pitch: "serious buyers stay after summer — price improvements and quieter competition" }
    : { key: "Year-End Gratitude", pitch: "holidays + year-end planning — gratitude touches and tax-aware investor moves" }
  return { name: `${season.key} ${year}`, pitch: season.pitch }
}

export interface IdleHandsResult {
  socialDrafts: number
  justSoldReels: number
  anniversaryNotes: number
  enrichmentsQueued: number
  reengagePredrafts: number
  seasonalPlays: number
  ledgerPosted: boolean
  skippedBusy: ManagerKey[]
  /** OUTCOME LEARNING: managers whose recent drafts the human kept rejecting —
   *  initiative paused until their work is trusted again. */
  skippedUntrusted: ManagerKey[]
}

/**
 * One pass of initiative for a brokerage. Each manager checks the idle rule, then
 * makes at most a few moves (small batches — initiative, not a flood). All idempotent.
 */
export async function runIdleHands(
  brokerageId: string,
  opts: { now?: Date; promoDispatcher?: PromoDispatcher } = {},
  client?: Svc,
): Promise<IdleHandsResult> {
  const supabase = client ?? createServiceClient()
  const now = opts.now ?? new Date()
  const result: IdleHandsResult = {
    socialDrafts: 0, justSoldReels: 0, anniversaryNotes: 0,
    enrichmentsQueued: 0, reengagePredrafts: 0, seasonalPlays: 0,
    ledgerPosted: false, skippedBusy: [], skippedUntrusted: [],
  }

  // The idle rule's input: open proposals per manager (the human-facing backlog).
  // FAIL CLOSED (wave 159 round QZ, integrator): a refused read resolved as an empty backlog, so every manager read as idle.
  const { data: open, error: openErr } = await supabase.from("agent_client_messages")
    .select("agent_kind").eq("brokerage_id", brokerageId).eq("status", "proposed").limit(500)
  const backlog: Record<string, number> = {}
  for (const p of (open ?? []) as Array<{ agent_kind: string }>) {
    backlog[p.agent_kind] = (backlog[p.agent_kind] ?? 0) + 1
  }

  // OUTCOME LEARNING: the human's recent approve/reject decisions gate initiative.
  // A manager whose drafts keep getting rejected loses the right to UNASKED work.
  const { computeManagerOutcomes } = await import("@/lib/kernel/outcome-learning")
  const { isManagerTrusted } = await import("@/lib/kernel/outcome-learning")
  // FAIL CLOSED (wave 159 round QZ, integrator): an unreadable backlog or outcome record is not "idle" and not "trusted" — no
  // manager takes unasked work this pass, and the reason is logged. The next pass reads again.
  if (openErr) console.error(`[idle-hands] ${brokerageId}: open proposals unreadable (${openErr.message}) — unasked work paused`)
  const outcomes = await computeManagerOutcomes(brokerageId, supabase).catch((e: unknown) => {
    console.error(`[idle-hands] ${brokerageId}: ${e instanceof Error ? e.message : String(e)} — unasked work paused`)
    return null
  })
  const mayAct = (m: ManagerKey): boolean => {
    if (openErr || !isManagerIdle(backlog, m)) { result.skippedBusy.push(m); return false }
    if (!outcomes || !isManagerTrusted(outcomes, m)) { result.skippedUntrusted.push(m); return false }
    return true
  }

  // ── Campaign Orchestrator (m618: survivor of the retired marketing_agent/"Marketing
  //    Manager" seat): stale listings get a social draft (existing approval gate). ──
  if (mayAct("campaign_orchestrator")) { // m618: survivor of the retired marketing_agent seat
    const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString()
    const { data: stale } = await supabase.from("listings")
      .select("id, address, city, agent_id").eq("brokerage_id", brokerageId)
      .eq("status", "active").lte("created_at", weekAgo).limit(10)
    for (const l of ((stale ?? []) as any[]).slice(0, 3)) {
      const { data: recent } = await supabase.from("social_posts").select("id")
        .eq("listing_id", l.id).gte("created_at", weekAgo).limit(1).maybeSingle()
      if (recent) continue
      const { error } = await supabase.from("social_posts").insert({
        brokerage_id: brokerageId, listing_id: l.id, agent_id: l.agent_id ?? null,
        platform: "all", post_type: "new_listing",
        content: `Still available and worth a look: ${l.address ?? "this home"}${l.city ? ` in ${l.city}` : ""}. Reach out for a private tour.`,
        status: "draft", approval_status: "pending", ai_generated: true,
        post_brief: "IDLE HANDS — Campaign Orchestrator: listing active 7+ days with no social touch this week; keep it in front of buyers.",
      })
      if (!error) result.socialDrafts += 1
    }
  }

  // ── Asset Manager: recent closings get the just_sold reel (canonical rail, policy ON). ──
  {
    const since = new Date(now.getTime() - 14 * 86_400_000).toISOString().slice(0, 10)
    const { data: closed } = await supabase.from("transactions")
      .select("id, listing_id, agent_id").eq("brokerage_id", brokerageId)
      .eq("status", "closed").gte("close_date", since).not("listing_id", "is", null).limit(10)
    const dispatcher: PromoDispatcher = opts.promoDispatcher ?? (async (d) => {
      const { dispatchListingPromoVideo } = await import("@/lib/video/listing-promo-reactor")
      const r = await dispatchListingPromoVideo({ ...d, eventType: d.eventType })
      return { ok: r.ok, status: r.status, reason: r.reason }
    })
    for (const t of ((closed ?? []) as any[]).slice(0, 3)) {
      const { data: existing } = await supabase.from("listing_promo_videos").select("id")
        .eq("listing_id", t.listing_id).eq("event_type", "just_sold").limit(1).maybeSingle()
      if (existing) continue
      const { data: agentRow } = await supabase.from("agents").select("user_id").eq("id", t.agent_id ?? "").maybeSingle()
      const agentUserId = (agentRow as { user_id: string | null } | null)?.user_id
      if (!agentUserId) continue
      // Automatic initiative NEVER bypasses the lifecycle policy (bypassPolicy=false).
      const r = await dispatcher({
        brokerageId, listingId: t.listing_id, agentUserId,
        eventType: "just_sold", bypassPolicy: false,
      })
      if (r.ok && r.status !== "skipped") result.justSoldReels += 1
    }
  }

  // ── Sphere: closing anniversaries within 7 days → the note, into the gate. ──
  if (mayAct("sphere_of_influence")) {
    const { data: anniv } = await supabase.from("transactions")
      .select("id, deal_name, buyer_contact_id, close_date").eq("brokerage_id", brokerageId)
      .eq("status", "closed").not("buyer_contact_id", "is", null).not("close_date", "is", null).limit(500)
    const candidates = ((anniv ?? []) as any[]).filter((t) => {
      const closed = new Date(t.close_date)
      const thisYear = new Date(now.getFullYear(), closed.getMonth(), closed.getDate())
      const days = (thisYear.getTime() - now.getTime()) / 86_400_000
      return now.getFullYear() > closed.getFullYear() && days >= 0 && days <= 7
    })
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    for (const t of candidates.slice(0, 3)) {
      const { data: c } = await supabase.from("contacts")
        .select("first_name, nurture_status").eq("id", t.buyer_contact_id).maybeSingle()
      if (!c || (c as any).nurture_status === "withdrawn") continue
      const { data: already } = await supabase.from("agent_client_messages").select("id")
        .eq("recipient_contact_id", t.buyer_contact_id).ilike("rationale", "IDLE HANDS%anniversary%")
        .gte("proposed_at", new Date(now.getTime() - 30 * 86_400_000).toISOString()).limit(1).maybeSingle()
      if (already) continue
      const res = await proposeClientMessage({
        brokerageId, agentKind: "sphere_of_influence", entityType: "contact",
        entityId: t.buyer_contact_id, recipientContactId: t.buyer_contact_id, audience: "buyer",
        subject: "Happy home anniversary!",
        body: `Hi${(c as any).first_name ? ` ${(c as any).first_name}` : ""} — it's almost a year since ${t.deal_name ?? "your home"} became yours. Hope it's been everything you wanted. If you ever want a fresh look at what it's worth now, just say the word.`,
        rationale: `IDLE HANDS — Sphere Manager: closing anniversary within 7 days; the lifetime relationship gets its moment without anyone asking.`,
        channel: "portal",
      }, supabase)
      if (res.ok) result.anniversaryNotes += 1
    }
  }

  // ── Data Steward: self-healing — missing email/phone → enrichment re-run. ──
  {
    const { data: gaps } = await supabase.from("contacts")
      .select("id").eq("brokerage_id", brokerageId)
      .or("email.is.null,phone.is.null")
      .neq("nurture_status", "withdrawn").limit(20)
    // TOMBSTONE (orphan doctrine §1.1, 2026-09-04) — the existence check and the
    // insert here were both against `contact_enrichment_queue`.
    // SURVIVOR: lib/enrichment/contact-enrichment-core.ts ::
    // queueContactEnrichment, which writes `lead_enrichment_queue` — the queue
    // lib/lead-pipeline/enrichment-orchestrator.ts:processEnrichmentQueue
    // actually drains. `contact_enrichment_queue` has NO DRAIN anywhere in the
    // tree, so every row this loop wrote sat pending forever and the
    // "self-healing data loop" healed nothing. Its `metadata.reason` was the
    // column the opposite-missing census flagged as write-only; the reason now
    // travels as the survivor's free-form `trigger_type`.
    //
    // The survivor subsumes the pending check (its own idempotency guard reads
    // pending/processing on the drained table) and adds the freshness check,
    // the owner's live-deal suppression rule and the backlog cap — so a refusal
    // is a real refusal and is not counted as queued.
    for (const g of ((gaps ?? []) as any[]).slice(0, 5)) {
      const { queueContactEnrichment } = await import("@/lib/enrichment/contact-enrichment-core")
      const q = await queueContactEnrichment({
        contactId: g.id,
        brokerageId,
        triggerType: "idle_hands",
        supabase,
      })
      if (q.queued) result.enrichmentsQueued += 1
      else if (q.reason === "error") {
        console.error(`[idle-hands] enrichment queue refused for ${g.id}: ${q.error ?? "unknown"}`)
      }
    }
  }

  // ── AI ISA: morning auto-draft — pre-draft the warmest cooling lead's follow-up. ──
  if (mayAct("ai_isa")) {
    const { data: contacts } = await supabase.from("contacts")
      .select("id, first_name, last_name, intent_score, engagement_score, last_contacted_at, nurture_status")
      .eq("brokerage_id", brokerageId).not("last_contacted_at", "is", null)
      .order("intent_score", { ascending: false, nullsFirst: false }).limit(50)
    const cutoff = now.getTime() - 14 * 86_400_000
    const cold = ((contacts ?? []) as any[]).find((c) =>
      c.nurture_status !== "withdrawn" && new Date(c.last_contacted_at).getTime() < cutoff)
    if (cold) {
      const { data: already } = await supabase.from("agent_client_messages").select("id")
        .eq("recipient_contact_id", cold.id).eq("status", "proposed")
        .ilike("rationale", "IDLE HANDS%re-engage%").limit(1).maybeSingle()
      if (!already) {
        const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
        const res = await proposeClientMessage({
          brokerageId, agentKind: "ai_isa", entityType: "contact",
          entityId: cold.id, recipientContactId: cold.id, audience: "lead",
          subject: "Thinking of you — anything changed?",
          body: `Hi${cold.first_name ? ` ${cold.first_name}` : ""} — it's been a little while. The market's moved since we last talked; if your plans have too, I'd love to catch you up. No pressure either way.`,
          rationale: `IDLE HANDS — AI ISA: warmest cooling lead (14d+ quiet, propensity-ranked) pre-drafted for re-engage; one tap or 'do number three' sends it.`,
          channel: "portal",
        }, supabase)
        if (res.ok) result.reengagePredrafts += 1
      }
    }
  }

  // ── Campaign Orchestrator: the SEASONAL PLAY — once per season, a quarter-aware
  // campaign sequence is staged INACTIVE (the human activates it; nothing runs until
  // then) + leadership gets the pitch. Idempotent by season name. ──
  if (mayAct("campaign_orchestrator")) {
    const play = seasonalPlayFor(now.getUTCMonth(), now.getUTCFullYear())
    const { data: existing } = await supabase.from("campaign_sequences").select("id")
      .eq("brokerage_id", brokerageId).eq("name", play.name).limit(1).maybeSingle()
    if (!existing) {
      const { data: seq, error } = await supabase.from("campaign_sequences").insert({
        brokerage_id: brokerageId, name: play.name, sequence_type: "nurture",
        trigger_event: "manual", is_active: false,
        description: `SEASONAL PLAY (staged by the Campaign Orchestrator, inactive until you activate it): ${play.pitch}.`,
      }).select("id").single()
      if (!error && seq) result.seasonalPlays += 1
    }
  }

  // ── THE INITIATIVE LEDGER — "what the team did while you were away," ONE card.
  // Posted to leadership only when this pass actually produced work; 12h dedupe. ──
  const produced = result.socialDrafts + result.justSoldReels + result.anniversaryNotes
    + result.enrichmentsQueued + result.reengagePredrafts + result.seasonalPlays
  if (produced > 0) {
    // WAVE 159 (lane 159A4, §7.2): the card sums the WHOLE tenant's pass — the finance roster through the one record scope
    // with no record (lib/kernel/org-recipients.ts scopeOrgRecipients), ordered, cut to five after the scope; a refused
    // roster read tells nobody (logged) rather than falling through to an agent.
    const { data: leaders, error: leadersErr } = await supabase.from("users").select("id, user_type, location_id, created_at")
      .eq("brokerage_id", brokerageId).in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).limit(500)
    if (leadersErr) console.error(`[idle-hands] leadership roster unreadable for ${brokerageId}: ${leadersErr.message}`)
    const { scopeOrgRecipients } = await import("@/lib/kernel/org-recipients")
    let audience = await scopeOrgRecipients(supabase as never, brokerageId, leadersErr ? [] : (leaders ?? []) as Array<{ id: string }>, { limit: 5 })
    const rosterHadSeats = !leadersErr && ((leaders ?? []) as unknown[]).length > 0
    // The solo shop only (no leadership seat at all): an empty SCOPED audience in a staffed tenant is not a solo shop.
    if (audience.length === 0 && !rosterHadSeats && !leadersErr) {
      const { data: anyAgent } = await supabase.from("agents").select("user_id")
        .eq("brokerage_id", brokerageId).not("user_id", "is", null).limit(1).maybeSingle()
      if ((anyAgent as any)?.user_id) audience = [(anyAgent as any).user_id]
    }
    const parts: string[] = []
    if (result.socialDrafts) parts.push(`${result.socialDrafts} social draft${result.socialDrafts === 1 ? "" : "s"}`)
    if (result.justSoldReels) parts.push(`${result.justSoldReels} just-sold reel${result.justSoldReels === 1 ? "" : "s"} queued`)
    if (result.anniversaryNotes) parts.push(`${result.anniversaryNotes} anniversary note${result.anniversaryNotes === 1 ? "" : "s"}`)
    if (result.enrichmentsQueued) parts.push(`${result.enrichmentsQueued} data fix${result.enrichmentsQueued === 1 ? "" : "es"} queued`)
    if (result.reengagePredrafts) parts.push(`${result.reengagePredrafts} re-engage pre-drafted`)
    if (result.seasonalPlays) parts.push(`a seasonal play staged`)
    for (const userId of audience) {
      const { data: recent } = await supabase.from("notifications").select("id")
        .eq("user_id", userId).eq("type", "initiative_ledger")
        .gte("created_at", new Date(now.getTime() - 12 * 3_600_000).toISOString()).limit(1).maybeSingle()
      if (recent) continue
      const { error } = await supabase.from("notifications").insert({
        user_id: userId, brokerage_id: brokerageId, type: "initiative_ledger",
        title: `🌙 While you were away — the team got to work`,
        body: `Your AI team's initiative this pass: ${parts.join(", ")}. Everything is waiting in your approval queue — nothing touched a client.`,
        priority: "low", is_read: false,
      })
      if (!error) result.ledgerPosted = true
    }
  }

  return result
}
