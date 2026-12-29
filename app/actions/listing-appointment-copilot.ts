"use server"

/**
 * Listing Appointment Co-Pilot — agent-facing reads + actions for the
 * `listing-appt-prep` workflow chain.
 *
 * The chain auto-fires when an agent schedules a listing consultation
 * (event 'listing.appointment_set' emitted from ai-calendar-management).
 * It produces:
 *   - CMA       (cma_reports row)
 *   - Presentation (listing_presentations row)
 *   - Chapter videos (ai_video_projects rows — canonical kernel table)
 *   - Drip touchpoints scheduled (activities rows with scheduled_for)
 *
 * Today there's no single agent surface to review what was produced.
 * This module provides the unified read + the agent acceptance action.
 *
 * Reuses canonical infrastructure end-to-end:
 *   - workflow_runs / workflow_run_steps (migration 1001)
 *   - cma_reports, listing_presentations, ai_video_projects, activities
 *   - users.user_type (kernel canonical, not .role)
 *
 * No new tables. No parallel actions.
 */

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import { isValidUUID } from "@/lib/validations"

// ─── Types ──────────────────────────────────────────────────────────────────

export interface ListingApptStep {
  key:         string
  label:       string
  status:      "pending" | "running" | "done" | "failed" | "skipped" | "needs_approval"
  startedAt:   string | null
  completedAt: string | null
  attempts:    number
  errorMessage: string | null
  output:      Record<string, unknown> | null
}

export interface ListingApptCmaSummary {
  cmaId:               string | null
  recommendedPrice:    number | null
  priceRangeLow:       number | null
  priceRangeHigh:      number | null
  comparableCount:     number | null
  pricingStrategySummary: string | null
  status:              string | null
}

export interface ListingApptPresentationSummary {
  presentationId: string | null
  presentationType: string | null
  status:           string | null
  chapterCount:     number | null
}

export interface ListingApptVideoSummary {
  videoIds:      string[]
  chapterTitles: string[]
  videos: Array<{
    id:            string
    chapter_title: string | null
    status:        string | null
    video_url:     string | null
    thumbnail_url: string | null
  }>
}

export interface ListingApptDripSummary {
  touchpointsScheduled: number
  firstTouchAt:         string | null
  lastTouchAt:          string | null
  /**
   * WHAT THE SELLER ACTUALLY OPENED — the other half of "what we sent".
   *
   * Everything above this line comes from the enroll_drip STEP OUTPUT: it is the
   * plan, recorded at the moment the plan was made. None of it can tell the agent
   * whether the seller ever looked. app/portal/listing-plan/[id] stamps
   * presentation_sections.viewed_at (and moves status delivered → viewed) when the
   * seller opens their plan, and until now NOTHING READ EITHER — a column written
   * by code and read by nobody, which the opposite-missing sweep flagged the same
   * day the writer landed.
   *
   * This is the reader, and it is put HERE rather than anywhere else because of
   * what the drip is for: the owner's whole premise is winning the seller over
   * "before the agent steps inside the home for the appointment". The one moment
   * that information changes what a human does is the pre-appointment brief. An
   * agent walking into a listing appointment knowing the seller watched five of
   * seven segments prepares differently from one whose seller opened nothing.
   *
   * `null` means NOT MEASURED (no presentation, or the read was refused) and is
   * deliberately distinguishable from 0, which means measured-and-none: an
   * unreadable engagement figure must never render as "the seller ignored you".
   */
  sectionsDelivered:    number | null
  sectionsViewed:       number | null
  lastViewedAt:         string | null
}

export interface ListingApptPrepDetail {
  runId:           string
  contactId:       string | null
  contactName:     string | null
  agentUserId:     string | null
  status:          "running" | "paused" | "completed" | "failed" | "cancelled"
  appointmentDate: string | null
  daysUntil:       number | null
  propertyAddress: string | null
  /**
   * THE SUBJECT PROPERTY, carried so the agent can rebuild the presentation on
   * demand instead of waiting for the daily cron.
   *
   * POST /api/workflow/listing-presentation ("Prepare for appointment now" — the
   * same artifact /api/cron/listing-presentation-prep produces) requires
   * propertyAddress AND state, and refuses 400 without them. Every surface that
   * could have called it had the address and not the state, which is why the route
   * sat with no caller in the tree. `workflow_runs.metadata.property_data` already
   * holds the whole subject — listing-lifecycle.ts writes
   * {address, city, state, zip, bedrooms, bathrooms, sqft, yearBuilt} onto it when
   * it fires listing.appointment_set — so nothing new is stored or derived here;
   * it was simply never read out.
   *
   * NOT INVENTED WHEN ABSENT. The AI-ISA booking path may write only {address}
   * (book-seller-appointment.ts derives a minimal shape from `location`), so
   * `state` is genuinely null for those runs and the panel says the rebuild is
   * unavailable rather than guessing a state — the same honest skip the cron makes.
   */
  propertyState:   string | null
  propertyCity:    string | null
  propertyZip:     string | null
  /** listings.id when the appointment is on an in-house listing; null for a
   *  home-value prospect, who has no listing row. */
  listingId:       string | null
  startedAt:       string
  completedAt:     string | null
  steps:           ListingApptStep[]
  cma:             ListingApptCmaSummary | null
  presentation:    ListingApptPresentationSummary | null
  videos:          ListingApptVideoSummary | null
  drip:            ListingApptDripSummary | null
  /**
   * WAVE 157 (157M.3, owner ruling 6): what the seller engaged with, each fact at its recorded confidence (sender receipt /
   * provider-reported delivery / weak open / strong click / portal view / reply), and the seller's own questions QUOTED. Null =
   * not measured (no presentation, or a read was refused) — never "the seller ignored you".
   */
  engagement:      import("@/lib/listing-presentation/presell-engagement").PresellEngagement | null
  /** The booking this prep is for, and the outcome the agent recorded after the meeting (null until recorded). */
  appointmentId:   string | null
  meetingOutcome:  Record<string, unknown> | null
  /** Overall readiness — every step .done counts toward 4/4. */
  readyPercent:    number
}

export interface ListingApptPrepRow {
  runId:           string
  contactId:       string | null
  contactName:     string | null
  appointmentDate: string | null
  daysUntil:       number | null
  propertyAddress: string | null
  readyPercent:    number
  status:          string
  /** Top blocker step label, if any */
  blockedOn:       string | null
}

// ─── Reads ───────────────────────────────────────────────────────────────────

/**
 * Upcoming listing-appt-prep runs for the agent's dashboard widget.
 * Returns runs whose appointment_date is in the future (or null when running).
 */
export async function getAgentUpcomingListingApptPreps(params: {
  agentId: string
  limit?:  number
}): Promise<ListingApptPrepRow[]> {
  const supabase = await createClient()
  const limit = params.limit ?? 5

  // Pull the agent's recent listing-appt-prep runs (running OR completed
  // in the last 7 days so the agent still sees the post-appointment view).
  const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000).toISOString()
  const { data: rows } = await supabase
    .from("workflow_runs")
    .select(
      "id, contact_id, listing_id, status, metadata, started_at, completed_at, step_outputs"
    )
    .eq("chain_key", "listing-appt-prep")
    .eq("agent_user_id", params.agentId)
    .or(`status.eq.running,started_at.gte.${sevenDaysAgo}`)
    .order("started_at", { ascending: false })
    .limit(20)

  if (!rows) return []

  // Hydrate contact names + appointment metadata, compute readiness
  const result: ListingApptPrepRow[] = []
  const contactIds = Array.from(
    new Set(
      (rows as Array<{ contact_id: string | null }>)
        .map((r) => r.contact_id)
        .filter((id): id is string => !!id),
    ),
  )

  const contactMap = new Map<string, { first_name: string | null; last_name: string | null }>()
  if (contactIds.length > 0) {
    const { data: contacts } = await supabase
      .from("contacts")
      .select("id, first_name, last_name")
      .in("id", contactIds)
    for (const c of (contacts ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>) {
      contactMap.set(c.id, c)
    }
  }

  // Pull per-run step status to derive readyPercent + blockedOn
  const runIds = (rows as Array<{ id: string }>).map((r) => r.id)
  const stepsByRun = new Map<string, Array<{ step_index: number; step_label: string | null; status: string }>>()
  if (runIds.length > 0) {
    const { data: steps } = await supabase
      .from("workflow_run_steps")
      .select("run_id, step_index, step_label, status")
      .in("run_id", runIds)
      .order("step_index", { ascending: true })
    for (const s of (steps ?? []) as Array<{ run_id: string; step_index: number; step_label: string | null; status: string }>) {
      if (!stepsByRun.has(s.run_id)) stepsByRun.set(s.run_id, [])
      stepsByRun.get(s.run_id)!.push(s)
    }
  }

  for (const row of rows as Array<{
    id: string
    contact_id: string | null
    listing_id: string | null
    status: string
    metadata: Record<string, unknown> | null
    started_at: string
    completed_at: string | null
    step_outputs: Record<string, unknown> | null
  }>) {
    const contact = row.contact_id ? contactMap.get(row.contact_id) ?? null : null
    const contactName = contact
      ? `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim() || null
      : null

    const apptDate = (row.metadata?.appointment_date as string | undefined) ?? null
    const propData = (row.metadata?.property_data as { address?: string } | undefined) ?? null
    const daysUntil = apptDate
      ? Math.ceil((new Date(apptDate).getTime() - Date.now()) / 86_400_000)
      : null

    // Filter out runs whose appointment is already past 1 day (clutter)
    if (daysUntil != null && daysUntil < -1) continue

    const steps = stepsByRun.get(row.id) ?? []
    const total = Math.max(steps.length, 1)
    const done  = steps.filter((s) => s.status === "done").length
    const readyPercent = Math.round((done / total) * 100)
    const firstBlocker = steps.find(
      (s) => s.status === "pending" || s.status === "running" || s.status === "needs_approval" || s.status === "failed",
    )

    result.push({
      runId:           row.id,
      contactId:       row.contact_id,
      contactName,
      appointmentDate: apptDate,
      daysUntil,
      propertyAddress: propData?.address ?? null,
      readyPercent,
      status:          row.status,
      blockedOn:       firstBlocker?.step_label ?? null,
    })

    if (result.length >= limit) break
  }

  // Sort: soonest appointment first, then by lowest readyPercent (more
  // attention-needed first).
  result.sort((a, b) => {
    const da = a.daysUntil ?? Number.POSITIVE_INFINITY
    const db = b.daysUntil ?? Number.POSITIVE_INFINITY
    if (da !== db) return da - db
    return a.readyPercent - b.readyPercent
  })

  return result
}

/**
 * Full per-run prep detail — used by the comprehensive Co-Pilot panel.
 * Aggregates workflow_run_steps + dereferences cma_reports / presentation /
 * videos so the panel has everything in one round-trip.
 */
export async function getListingAppointmentPrepDetail(params: {
  runId: string
}): Promise<{ success: boolean; error?: string; data?: ListingApptPrepDetail }> {
  if (!isValidUUID(params.runId)) {
    return { success: false, error: "Invalid run id" }
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Unauthorized" }

  const { data: run } = await supabase
    .from("workflow_runs")
    .select("id, chain_key, contact_id, listing_id, agent_user_id, status, metadata, step_outputs, started_at, completed_at")
    .eq("id", params.runId)
    .maybeSingle()
  if (!run) return { success: false, error: "Run not found" }
  if (run.chain_key !== "listing-appt-prep") {
    return { success: false, error: "Run is not a listing-appt-prep chain" }
  }

  const { data: stepsRaw } = await supabase
    .from("workflow_run_steps")
    .select("step_index, step_key, step_label, status, started_at, completed_at, attempt_count, error_message, output")
    .eq("run_id", params.runId)
    .order("step_index", { ascending: true })

  const steps: ListingApptStep[] = ((stepsRaw ?? []) as Array<{
    step_index: number
    step_key: string
    step_label: string | null
    status: ListingApptStep["status"]
    started_at: string | null
    completed_at: string | null
    attempt_count: number
    error_message: string | null
    output: Record<string, unknown> | null
  }>).map((s) => ({
    key:          s.step_key,
    label:        s.step_label ?? s.step_key,
    status:       s.status,
    startedAt:    s.started_at,
    completedAt:  s.completed_at,
    attempts:     s.attempt_count,
    errorMessage: s.error_message,
    output:       s.output,
  }))

  // Contact name
  let contactName: string | null = null
  if (run.contact_id) {
    const { data: c } = await supabase
      .from("contacts")
      .select("first_name, last_name")
      .eq("id", run.contact_id)
      .maybeSingle()
    if (c) contactName = `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || null
  }

  // Appointment date + property
  const apptDate = (run.metadata?.appointment_date as string | undefined) ?? null
  const propertyData = run.metadata?.property_data as
    | { address?: string; city?: string; state?: string; zip?: string }
    | undefined
  const daysUntil = apptDate
    ? Math.ceil((new Date(apptDate).getTime() - Date.now()) / 86_400_000)
    : null

  // Dereference step outputs to richer data
  const stepOutputs = (run.step_outputs ?? {}) as Record<string, Record<string, unknown> | undefined>

  // CMA — live cma_reports schema uses FLAT numeric columns (not jsonb).
  // Fields: recommended_price, price_range_low, price_range_high,
  // comparable_count, market_conditions, status.
  let cma: ListingApptCmaSummary | null = null
  const cmaId = stepOutputs.generate_cma?.cmaId as string | undefined
  if (cmaId) {
    const { data: cmaRow } = await supabase
      .from("cma_reports")
      .select("id, recommended_price, price_range_low, price_range_high, comparable_count, market_conditions, status")
      .eq("id", cmaId)
      .maybeSingle()
    if (cmaRow) {
      cma = {
        cmaId:                  cmaRow.id as string,
        recommendedPrice:       (cmaRow.recommended_price as number | null | undefined) ?? null,
        priceRangeLow:          (cmaRow.price_range_low as number | null | undefined) ?? null,
        priceRangeHigh:         (cmaRow.price_range_high as number | null | undefined) ?? null,
        comparableCount:        (cmaRow.comparable_count as number | null | undefined) ?? null,
        pricingStrategySummary: (cmaRow.market_conditions as string | null | undefined) ?? null,
        status:                 (cmaRow.status as string | undefined) ?? null,
      }
    }
  }

  // Presentation — live listing_presentations schema has structured columns:
  // slide_deck (jsonb), marketing_plan (jsonb), cma_low/mid/high_value,
  // cma_narrative, presentation (text legacy), presentation_type (text),
  // appointment_at, status. Chapters are stored as items in slide_deck.
  let presentation: ListingApptPresentationSummary | null = null
  const presentationId = stepOutputs.generate_presentation?.presentationId as string | undefined
  if (presentationId) {
    const { data: p } = await supabase
      .from("listing_presentations")
      .select("id, presentation_type, status, slide_deck, marketing_plan")
      .eq("id", presentationId)
      .maybeSingle()
    if (p) {
      const slideDeck = p.slide_deck as { chapters?: unknown[]; sections?: unknown[]; slides?: unknown[] } | null
      const chapterCount = Array.isArray(slideDeck?.chapters)
        ? slideDeck.chapters.length
        : Array.isArray(slideDeck?.sections)
        ? slideDeck.sections.length
        : Array.isArray(slideDeck?.slides)
        ? slideDeck.slides.length
        : null
      presentation = {
        presentationId:   p.id as string,
        presentationType: (p.presentation_type as string | undefined) ?? null,
        status:           (p.status as string | undefined) ?? null,
        chapterCount,
      }
    }
  }

  // Videos
  let videos: ListingApptVideoSummary | null = null
  const videoIds = (stepOutputs.generate_chapter_videos?.videoIds as string[] | undefined) ?? []
  const chapterTitles = (stepOutputs.generate_chapter_videos?.chapterTitles as string[] | undefined) ?? []
  if (videoIds.length > 0) {
    const { data: vids } = await supabase
      .from("ai_video_projects")
      .select("id, status, video_url, thumbnail_url")
      .in("id", videoIds)
    const vidArr = (vids ?? []) as Array<{ id: string; status: string | null; video_url: string | null; thumbnail_url: string | null }>
    videos = {
      videoIds,
      chapterTitles,
      videos: vidArr.map((v) => {
        const idx = videoIds.indexOf(v.id)
        return {
          id:            v.id,
          chapter_title: chapterTitles[idx] ?? null,
          status:        v.status,
          video_url:     v.video_url,
          thumbnail_url: v.thumbnail_url,
        }
      }),
    }
  }

  // Drip
  let drip: ListingApptDripSummary | null = null
  const dripOutput = stepOutputs.enroll_drip
  if (dripOutput) {
    // ── WHAT THE SELLER OPENED (the reader for presentation_sections.viewed_at) ──
    // Measured, never assumed. All three stay null when there is no presentation
    // to measure or when the read is REFUSED — supabase-js resolves a refusal with
    // data null and error set (CLAUDE.md §3), and a refused read rendered as 0
    // would tell the agent the seller ignored them. "Not measured" and "measured,
    // nobody looked" are different facts and the brief must not merge them.
    let sectionsDelivered: number | null = null
    let sectionsViewed:    number | null = null
    let lastViewedAt:      string | null = null
    if (presentationId) {
      const { data: secRows, error: secErr } = await supabase
        .from("presentation_sections")
        .select("status, viewed_at")
        .eq("presentation_id", presentationId)
      if (secErr) {
        console.error(
          `[listing-appt-copilot] section engagement read REFUSED for presentation ${presentationId} — the brief will say "not measured" rather than "not viewed":`,
          secErr.message,
        )
      } else {
        const rows = (secRows ?? []) as Array<{ status: string | null; viewed_at: string | null }>
        // `viewed` is a terminal the seller reaches THROUGH `delivered`, so a
        // delivered count that excluded it would shrink as engagement grew.
        sectionsDelivered = rows.filter((r) => r.status === "delivered" || r.status === "viewed").length
        sectionsViewed    = rows.filter((r) => r.viewed_at !== null).length
        lastViewedAt      = rows
          .map((r) => r.viewed_at)
          .filter((v): v is string => typeof v === "string" && v.length > 0)
          .sort()
          .pop() ?? null
      }
    }
    drip = {
      touchpointsScheduled: (dripOutput.touchpointsScheduled as number | undefined) ?? 0,
      firstTouchAt:         (dripOutput.firstTouchAt as string | undefined) ?? null,
      lastTouchAt:          (dripOutput.lastTouchAt as string | undefined) ?? null,
      sectionsDelivered,
      sectionsViewed,
      lastViewedAt,
    }
  }

  // WAVE 157 (157M.3): the seller's recorded engagement + the meeting outcome, through THIS session's client (RLS decides).
  let engagement: ListingApptPrepDetail["engagement"] = null
  if (presentationId) {
    const { readPresellEngagement } = await import("@/lib/listing-presentation/presell-engagement")
    engagement = await readPresellEngagement(supabase, presentationId)
  }
  const appointmentId = typeof run.metadata?.appointment_id === "string" ? (run.metadata.appointment_id as string) : null
  let meetingOutcome: Record<string, unknown> | null = null
  if (appointmentId) {
    const { data: ev, error: evErr } = await supabase.from("calendar_events").select("metadata").eq("id", appointmentId).maybeSingle()
    if (evErr) console.error(`[listing-appt-copilot] appointment ${appointmentId} unreadable: ${evErr.message}`)
    const mo = (ev as { metadata?: Record<string, unknown> | null } | null)?.metadata?.meeting_outcome
    meetingOutcome = mo && typeof mo === "object" ? (mo as Record<string, unknown>) : null
  }

  // Readiness — done steps / total steps (skipped counts toward done)
  const completedish = steps.filter((s) => s.status === "done" || s.status === "skipped").length
  const total = Math.max(steps.length, 1)
  const readyPercent = Math.round((completedish / total) * 100)

  return {
    success: true,
    data: {
      runId:           run.id as string,
      contactId:       run.contact_id as string | null,
      contactName,
      agentUserId:     run.agent_user_id as string | null,
      status:          run.status as ListingApptPrepDetail["status"],
      appointmentDate: apptDate,
      daysUntil,
      propertyAddress: propertyData?.address ?? null,
      // Read straight off what the chain trigger already wrote; null stays null.
      propertyState:   propertyData?.state ?? null,
      propertyCity:    propertyData?.city  ?? null,
      propertyZip:     propertyData?.zip   ?? null,
      listingId:       (run.listing_id as string | null) ?? null,
      startedAt:       run.started_at as string,
      completedAt:     run.completed_at as string | null,
      steps,
      cma,
      presentation,
      videos,
      drip,
      engagement,
      appointmentId,
      meetingOutcome,
      readyPercent,
    },
  }
}

// ─── THE ADMIN'S REACH OVER ANOTHER AGENT'S APPOINTMENT (PR #52 review, 2026-12-03) ───────────────────────────────────────────
// The three doors below admitted "the record's agent, or anyone on the tenant admin roster". The roster is a list of user types,
// not a reach: a team lead read and changed another TEAM's seller answers by appointment id, and an office broker another
// OFFICE's. Each door now also asks the one composed scope (lib/auth/agent-work-oversight.ts assertOverseesAgentWork — a team lead:
// the teams they lead; a broker / admin: their office scope; the owner: tenant-wide; a refused read refuses). Returns the refusal
// in words, or null when the door may open. Not exported: in a "use server" file an export is a public endpoint.
async function outOfReach(svc: any, userId: string, me: { brokerage_id: string; user_type?: string | null }, ownerUserId: string | null | undefined, what: string): Promise<string | null> {
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const o = await assertOverseesAgentWork(svc, { userId, brokerageId: me.brokerage_id, userType: me.user_type }, ownerUserId, what)
  return o.ok ? null : o.error
}

// ─── WHOSE APPOINTMENT IS IT? (PR #52 second review, 2026-12-03) ─────────────────────────────────────────────────────────────
// The two appointment doors below compared calendar_events.agent_user_id ALONE. A listing appointment booked without a listing
// (the CRM's consultation scheduler; the seller's own booking) leaves that column empty — the booking records its agent in the
// row's metadata — so the appointment's OWN agent was refused here, while the prep chain had already named that same agent on
// the presentation. The desk now asks the one resolver the chain asks (lib/auth/agent-work-oversight.ts resolveBookingAgentUserId):
// the column, else the booking's recorded agent id PROVEN inside the session's tenant (a users.id, or an agents.id crossed to its
// user — the two id spaces are disjoint, CLAUDE.md §3). An id that is not this tenant's resolves to nobody, and nobody's
// appointment opens only to a tenant-wide seat. Not exported: in a "use server" file an export is a public endpoint.
async function appointmentAgentUserId(svc: any, brokerageId: string, ev: { agent_user_id?: string | null; metadata?: Record<string, unknown> | null }): Promise<string | null> {
  if (ev.agent_user_id) return ev.agent_user_id
  const meta = (ev.metadata ?? {}) as Record<string, unknown>
  const named = [meta.agent_id, meta.agentId].find((v): v is string => typeof v === "string" && v.trim().length > 0)?.trim() ?? null
  if (!named) return null
  const { resolveBookingAgentUserId } = await import("@/lib/auth/agent-work-oversight")
  return resolveBookingAgentUserId(svc, { brokerageId, agentUserIdColumn: null, metadataAgentId: named })
}

// ─── Action: resume the pre-listing parts held for the agent (WAVE 157, 157M.3 — 157J / owner rule 4) ──
// A seller reply or the agent's own takeover HOLDS the next automated part for the agent; the agent resumes it here. Gate first (the
// presentation's agent or a tenant admin; tenant from the session), then the service client; ledgered.
export async function resumeListingPresellDrip(params: { presentationId: string }): Promise<{ success: boolean; error?: string; resumed?: number }> {
  if (!isValidUUID(params?.presentationId)) return { success: false, error: "Invalid presentation id" }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Unauthorized" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: me, error: meErr } = await svc.from("users").select("brokerage_id, user_type").eq("id", user.id).maybeSingle()
  if (meErr || !me?.brokerage_id) return { success: false, error: "Your seat could not be confirmed — nothing was resumed." }
  const { data: pres, error: pErr } = await svc.from("listing_presentations").select("id, agent_user_id").eq("id", params.presentationId).eq("brokerage_id", me.brokerage_id).maybeSingle()
  if (pErr) return { success: false, error: "The presentation could not be read — nothing was resumed." }
  if (!pres) return { success: false, error: "That presentation is not in your brokerage." }
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  if ((pres as { agent_user_id?: string | null }).agent_user_id !== user.id && !TENANT_ADMIN_USER_TYPES.has(String(me.user_type ?? ""))) {
    return { success: false, error: "Only the presentation's agent or a brokerage admin can resume it." }
  }
  const presReach = await outOfReach(svc, user.id, me, (pres as { agent_user_id?: string | null }).agent_user_id, "presentation")
  if (presReach) return { success: false, error: presReach }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const { resumePresellForAgent } = await import("@/lib/listing-presentation/section-drip")
  const now = new Date()
  const res = await ledgerSessionAction(
    { brokerageId: me.brokerage_id, action: "listing.presell_drip.resume", actor: { type: "user", userId: user.id }, subject: { type: "listing_presentation", id: params.presentationId }, cycle: now.toISOString(), riskClass: "LOW_RISK_WRITE", systemSource: "listing_appointment_desk" },
    async () => {
      const r = await resumePresellForAgent(svc, { brokerageId: me.brokerage_id as string, presentationId: params.presentationId, actorUserId: user.id, now })
      return { success: r.ok, error: r.error, resumed: r.resumed }
    },
  )
  revalidatePath("/dashboard/listing-appointments/[runId]", "page")
  return res as { success: boolean; error?: string; resumed?: number }
}

// ─── Action: record the meeting outcome (WAVE 157, 157M.3 — owner ruling 6) ──
// THE JOURNEY TRANSITIONS WHEN THE AGENT RECORDS THE OUTCOME. Gate first (the session user is the booking's agent, or a tenant
// admin of the booking's brokerage — the tenant is the SESSION's, never the request's), then the service client; the write is a
// ledgered session action. lib/listing-presentation/meeting-outcome.ts holds the rule; nothing here sets a timer or sends.
export async function recordListingMeetingOutcome(params: {
  appointmentId: string
  outcome: import("@/lib/listing-presentation/meeting-outcome").MeetingOutcomeInput
}): Promise<{ success: boolean; error?: string; transition?: { stage: string }; followOn?: { optionId: string; rationale: string; basis: string[] } | null }> {
  if (!isValidUUID(params?.appointmentId)) return { success: false, error: "Invalid appointment id" }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Unauthorized" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: me, error: meErr } = await svc.from("users").select("brokerage_id, user_type").eq("id", user.id).maybeSingle()
  if (meErr || !me?.brokerage_id) return { success: false, error: "Your seat could not be confirmed — nothing was recorded." }
  const { data: ev, error: evErr } = await svc.from("calendar_events").select("id, brokerage_id, agent_user_id, metadata").eq("id", params.appointmentId).eq("brokerage_id", me.brokerage_id).maybeSingle()
  if (evErr) return { success: false, error: "The appointment could not be read — nothing was recorded." }
  if (!ev) return { success: false, error: "That appointment is not in your brokerage." }
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  const outcomeAgent = await appointmentAgentUserId(svc, me.brokerage_id as string, ev as { agent_user_id?: string | null; metadata?: Record<string, unknown> | null })
  if (outcomeAgent !== user.id && !TENANT_ADMIN_USER_TYPES.has(String(me.user_type ?? ""))) {
    return { success: false, error: "Only the appointment's agent or a brokerage admin can record its outcome." }
  }
  const outcomeReach = await outOfReach(svc, user.id, me, outcomeAgent, "appointment")
  if (outcomeReach) return { success: false, error: outcomeReach }
  const { validateMeetingOutcome, recordMeetingOutcome } = await import("@/lib/listing-presentation/meeting-outcome")
  const v = validateMeetingOutcome(params.outcome)
  if (!v.ok) return { success: false, error: v.errors.join(" ") }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const now = new Date()
  const res = await ledgerSessionAction(
    { brokerageId: me.brokerage_id, action: "listing.meeting_outcome.record", actor: { type: "user", userId: user.id }, subject: { type: "calendar_event", id: params.appointmentId }, cycle: now.toISOString(), riskClass: "LOW_RISK_WRITE", systemSource: "listing_appointment_desk", reasonDetail: `meeting outcome: ${v.value.decision}` },
    async () => {
      const r = await recordMeetingOutcome(svc, { brokerageId: me.brokerage_id as string, appointmentId: params.appointmentId, actorUserId: user.id, outcome: v.value, now })
      return { success: r.ok, error: r.error, transition: r.transition, followOn: r.followOn ?? null }
    },
  )
  revalidatePath("/dashboard/listing-appointments/[runId]", "page")
  return res as { success: boolean; error?: string; transition?: { stage: string }; followOn?: { optionId: string; rationale: string; basis: string[] } | null }
}

// ─── The seller intake on the agent's desk (WAVE 158, lane 158E) ────────────
// The ONE seller intake (lib/cma/seller-upgrades.ts) for an appointment: read it, or record/correct an answer. Gate first (the
// booking's agent, or a tenant admin WITHIN THEIR OFFICE / TEAM REACH — outOfReach above; the tenant is the SESSION's), then the service client. An agent's correction is stored as
// the agent's, with the seller's earlier answer kept in history; the payload can never set tenant, speaker or provenance.
async function gateIntakeDesk(appointmentId: string): Promise<{ ok: true; svc: any; brokerageId: string; userId: string; contactId: string | null } | { ok: false; error: string }> {
  if (!isValidUUID(appointmentId)) return { ok: false, error: "Invalid appointment id" }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthorized" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: me, error: meErr } = await svc.from("users").select("brokerage_id, user_type").eq("id", user.id).maybeSingle()
  if (meErr || !me?.brokerage_id) return { ok: false, error: "Your seat could not be confirmed." }
  const { data: ev, error: evErr } = await svc.from("calendar_events").select("id, agent_user_id, entity_type, entity_id, metadata").eq("id", appointmentId).eq("brokerage_id", me.brokerage_id).maybeSingle()
  if (evErr) return { ok: false, error: "The appointment could not be read." }
  if (!ev) return { ok: false, error: "That appointment is not in your brokerage." }
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  const deskAgent = await appointmentAgentUserId(svc, me.brokerage_id as string, ev as { agent_user_id?: string | null; metadata?: Record<string, unknown> | null })
  if (deskAgent !== user.id && !TENANT_ADMIN_USER_TYPES.has(String(me.user_type ?? ""))) {
    return { ok: false, error: "Only the appointment's agent or a brokerage admin can see or edit the seller's answers." }
  }
  const deskReach = await outOfReach(svc, user.id, me, deskAgent, "appointment")
  if (deskReach) return { ok: false, error: deskReach }
  const e = ev as { entity_type?: string | null; entity_id?: string | null; metadata?: Record<string, unknown> | null }
  const contactId = e.entity_type === "contact" ? e.entity_id ?? null : typeof e.metadata?.contact_id === "string" ? (e.metadata.contact_id as string) : null
  return { ok: true, svc, brokerageId: me.brokerage_id as string, userId: user.id, contactId }
}

export async function getSellerIntakeForAppointment(params: { appointmentId: string }): Promise<{ success: boolean; error?: string; intake?: { id: string; status: string; answers: Record<string, unknown>; sources: Record<string, string> } | null; questions?: Array<{ key: string; ask: string; why: string; kind: string; choices?: readonly string[] }> }> {
  const g = await gateIntakeDesk(params?.appointmentId)
  if (!g.ok) return { success: false, error: g.error }
  const I = await import("@/lib/cma/seller-upgrades")
  const questions = I.SELLER_INTAKE_QUESTIONS.map((q) => ({ ...q }))
  if (!g.contactId) return { success: true, intake: null, questions }
  const r = await I.readSellerIntake(g.svc, { brokerageId: g.brokerageId, contactId: g.contactId })
  if (!r.ok) return { success: false, error: "The seller's answers could not be read right now." }
  if (!r.intake) return { success: true, intake: null, questions }
  const answers = (r.intake.answers ?? {}) as Record<string, import("@/lib/cma/seller-upgrades").StoredAnswer>
  const sources = Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, I.describeAnswerSource(a)]))
  return { success: true, intake: { id: r.intake.id, status: r.intake.status, answers, sources }, questions }
}

export async function editSellerIntakeAnswers(params: { appointmentId: string; answers: Record<string, unknown> }): Promise<{ success: boolean; error?: string; recorded?: string[]; dropped?: string[] }> {
  const g = await gateIntakeDesk(params?.appointmentId)
  if (!g.ok) return { success: false, error: g.error }
  if (!g.contactId) return { success: false, error: "This appointment has no seller on file." }
  const I = await import("@/lib/cma/seller-upgrades")
  const r = await I.readSellerIntake(g.svc, { brokerageId: g.brokerageId, contactId: g.contactId })
  if (!r.ok) return { success: false, error: "The seller's answers could not be read right now." }
  if (!r.intake) return { success: false, error: "No intake has been opened for this seller yet." }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const now = new Date()
  const intakeId = r.intake.id
  const res = await ledgerSessionAction(
    { brokerageId: g.brokerageId, action: "listing.seller_intake.edit", actor: { type: "user", userId: g.userId }, subject: { type: "seller_intake", id: intakeId }, cycle: now.toISOString(), riskClass: "LOW_RISK_WRITE", systemSource: "listing_appointment_desk" },
    async () => {
      const w = await I.recordSellerIntakeAnswers(g.svc, { target: { brokerageId: g.brokerageId, intakeId }, speaker: "agent", speakerUserId: g.userId, door: "agent_calendar", answers: params?.answers, now })
      return w.ok ? { success: true, recorded: w.recorded, dropped: w.dropped } : { success: false, error: w.reason }
    },
  )
  revalidatePath("/dashboard/listing-appointments/[runId]", "page")
  return res as { success: boolean; error?: string; recorded?: string[]; dropped?: string[] }
}

/**
 * A FRESH LINK FOR THE SELLER (wave 158, lane 158E second follow-up). Rotates the intake's bearer token
 * (lib/cma/seller-upgrades.ts rotateSellerIntakeLink — the old link stops working at once) and returns the link that opens the
 * questions on the seller's own home-value page (app/home-value/result/[requestId]?intake=…, the page the seller already has).
 * Gate first (the booking's agent or a tenant admin, tenant from the SESSION), then the service client; ledgered. A seller with
 * no home-value page has nowhere the link could open, so NOTHING is rotated and the agent is told so (the old link keeps
 * working; the agent can record the answers here instead).
 */
export async function issueSellerIntakeLink(params: { appointmentId: string }): Promise<{ success: boolean; error?: string; link?: string }> {
  const g = await gateIntakeDesk(params?.appointmentId)
  if (!g.ok) return { success: false, error: g.error }
  if (!g.contactId) return { success: false, error: "This appointment has no seller on file." }
  const I = await import("@/lib/cma/seller-upgrades")
  const r = await I.readSellerIntake(g.svc, { brokerageId: g.brokerageId, contactId: g.contactId })
  if (!r.ok) return { success: false, error: "The seller's questions could not be read right now." }
  if (!r.intake) return { success: false, error: "No intake has been opened for this seller yet." }
  const { data: vr, error: vrErr } = await g.svc.from("valuation_requests").select("id")
    .eq("brokerage_id", g.brokerageId).eq("contact_id", g.contactId).order("submitted_at", { ascending: false }).limit(5) // valuation_requests has no created_at; submitted_at is when the seller asked
  if (vrErr) return { success: false, error: "The seller's home-value page could not be found right now." }
  const ids = ((vr ?? []) as Array<{ id: string }>).map((x) => x.id)
  let requestId: string | null = null
  if (ids.length) {
    const { data: est, error: estErr } = await g.svc.from("home_value_estimates").select("valuation_request_id").in("valuation_request_id", ids)
    if (estErr) return { success: false, error: "The seller's home-value page could not be found right now." }
    const withPage = new Set(((est ?? []) as Array<{ valuation_request_id: string }>).map((x) => x.valuation_request_id))
    requestId = ids.find((id) => withPage.has(id)) ?? null
  }
  if (!requestId) return { success: false, error: "This seller has no home-value page for the link to open on, so no new link was made. Ask the questions at your meeting, or record their answers here." }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const now = new Date()
  const intakeId = r.intake.id
  const res = await ledgerSessionAction(
    { brokerageId: g.brokerageId, action: "listing.seller_intake.rotate_link", actor: { type: "user", userId: g.userId }, subject: { type: "seller_intake", id: intakeId }, cycle: now.toISOString(), riskClass: "LOW_RISK_WRITE", systemSource: "listing_appointment_desk" },
    async () => {
      const rot = await I.rotateSellerIntakeLink(g.svc, { brokerageId: g.brokerageId, intakeId })
      if (!rot.ok) return { success: false, error: rot.reason }
      const { siteUrl } = await import("@/lib/platform/site-url")
      return { success: true, link: `${siteUrl()}/home-value/result/${requestId}?intake=${encodeURIComponent(rot.sellerToken)}#listing-appointment` }
    },
  )
  return res as { success: boolean; error?: string; link?: string }
}

// ─── Action: mark prep ready ────────────────────────────────────────────────
// When all steps are done the agent flips the workflow_run to 'completed'
// (acknowledging they've reviewed everything). Status update is the agent's
// "I'm ready to present" signal — useful for analytics + the dashboard
// widget's "completed in last 7 days" filter.

export async function markListingApptPrepReady(params: {
  runId: string
}): Promise<{ success: boolean; error?: string }> {
  if (!isValidUUID(params.runId)) {
    return { success: false, error: "Invalid run id" }
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Unauthorized" }

  const { data: run } = await supabase
    .from("workflow_runs")
    .select("id, chain_key, status, agent_user_id, contact_id")
    .eq("id", params.runId)
    .maybeSingle()
  if (!run) return { success: false, error: "Run not found" }
  if (run.chain_key !== "listing-appt-prep") {
    return { success: false, error: "Not a listing-appt-prep run" }
  }

  if (run.status === "completed") return { success: true }   // idempotent

  const write = async (): Promise<{ success: boolean; error?: string }> => {
  const { error } = await supabase
    .from("workflow_runs")
    .update({
      status:       "completed",
      completed_at: new Date().toISOString(),
      updated_at:   new Date().toISOString(),
    })
    .eq("id", params.runId)

  if (error) return { success: false, error: error.message }

  if (run.contact_id) {
    revalidatePath(`/dashboard/agent`)
  }
  return { success: true }
  }
  // WAVE 155 (155R14): the receipt — the SESSION's tenant (one read); a seat with no tenant runs exactly as before.
  const { data: callerRow } = await supabase.from("users").select("brokerage_id").eq("id", user.id).maybeSingle()
  if (!callerRow?.brokerage_id) return write()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: callerRow.brokerage_id, action: "listing.appointment_prep.mark_ready", actor: { type: "user", userId: user.id }, subject: { type: "workflow_run", id: params.runId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { contact_id: run.contact_id ?? null } }, write)
}
