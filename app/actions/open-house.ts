"use server"

/**
 * app/actions/open-house.ts
 * System 4.7 — Open House Engine server actions.
 *
 * All queries use getAgentContext() for identity and createServiceClient() for
 * service-role reads/writes. Falls back gracefully if open_house_events table
 * does not exist (it should — see scripts/526-create-open-house-system-v2.sql).
 */

import { createHash } from "node:crypto"
import { revalidatePath } from "next/cache"
import { getAgentContext } from "@/lib/identity"
import { createServiceClient } from "@/lib/supabase/service"
import { EVENT_PRODUCER_REGISTRY, isEventKind, isOnlineEvent, isVirtualProvider, type VirtualProvider } from "@/lib/open-house/event-registry"
import { eventWindow } from "@/lib/open-house/event-attendance"
import { produceEventRow } from "@/lib/kernel/open-house"

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

export interface OpenHouseEvent {
  id: string
  listing_id: string | null
  brokerage_id: string | null
  agent_id: string | null
  event_date: string
  start_time: string
  end_time: string
  status: string
  description: string | null  // public-facing event description
  notes: string | null        // agent private notes
  max_attendees: number | null
  created_at: string
  // C22 (wave 148, lane 148H): the kind, its title (webinars / education sessions have no listing), its online host, and the
  // registration page's approval state + recording — read by the schedule dialog and the Actions tab.
  event_type?: string | null
  title?: string | null
  virtual_provider?: string | null
  is_published?: boolean | null
  marketing_assets?: Record<string, unknown> | null
  replay_url?: string | null
  // Joined
  listing?: {
    id: string
    address: string | null
    city: string | null
    state: string | null
    zip: string | null
    list_price: number | null
  } | null
  attendee_count?: number
  avg_feedback?: number | null
}

export interface OpenHouseAttendee {
  id: string
  event_id: string
  name: string | null
  email: string | null
  phone: string | null
  contact_id: string | null
  working_with_agent: boolean | null
  interest_level: string | null
  ai_lead_score: number | null
  check_in_time: string | null
  notes: string | null
  feedback_rating: number | null
  feedback_comments: string | null
}

export interface OpenHouseFeedback {
  id: string
  attendee_id: string
  event_id: string
  rating: number | null
  liked_most: string | null
  concerns: string | null
  price_opinion: string | null
  interested_in_offer: boolean | null
  submitted_at: string
  // from attendee join
  attendee_name?: string | null
  attendee_email?: string | null
}

// ─────────────────────────────────────────────────────────────────────────────
// CREATE OPEN HOUSE
// ─────────────────────────────────────────────────────────────────────────────

export async function createOpenHouse(params: {
  /** Required for every listing-anchored kind; a webinar / education session is not about one listing (m924). */
  listingId?: string | null
  date: string          // ISO date string "YYYY-MM-DD"
  startTime: string     // "HH:MM"
  endTime: string       // "HH:MM"
  maxAttendees?: number
  agentNotes?: string
  publicDescription?: string
  sendInvites?: boolean
  /**
   * WAVE 147 (lane 147Z — lane 147F "Still open": the live CHECK admits broker_open and virtual_open_house and NOTHING produced
   * them; orphan doctrine §1.2 — build the missing half). ONE scheduling door for all three kinds (no twin):
   *   · open_house (default) — the public kiosk captures consumers as consented contacts (C8);
   *   · broker_open — a cooperating-AGENT preview: the kiosk records the agent as an attendee and creates NO consumer contact,
   *     claims no consumer consent and sends no consumer greeting (app/api/open-house/attend/route.ts);
   *   · virtual_open_house — attended online: `joinUrl` (https) is the event's check-in URL; the join door
   *     (app/open-house/[eventId]/join/route.ts) records an invited contact's attendance before it forwards them.
   */
  eventType?: string
  joinUrl?: string
  /**
   * WAVE 148 (lane 148H — C22, owner rulings 14 + 20). The ONE door now produces all FIVE kinds the registry declares
   * (lib/open-house/event-registry.ts): + webinar and education_session (m924 — no listing). An ONLINE event names its host:
   *   · zoom (the default for a virtual open house / webinar) — a REAL Zoom meeting with registration, routed through
   *     routeCapability("virtual_event_hosting") and created on the tenant's own connected account (agent → team → brokerage);
   *     every registrant gets a personal link and the participant webhook VERIFIES attendance;
   *   · youtube — the agent's own YouTube Live URL (registration-gated watch link; attendance is never claimed — YouTube exposes
   *     no per-viewer identity; creating the broadcast through the API is WAITING_EXTERNAL: the channel connection holds only the
   *     youtube.upload scope);
   *   · external_link — any other https meeting link; attendance honestly unverifiable.
   * The registration page and invitation copy are drafted by AI and held for APPROVAL (approveEventMarketing) — nothing is
   * published until a permitted approver says so.
   */
  title?: string
  virtualProvider?: string
  timezone?: string
  /** Wave 149 (149F): a listing-less IN-PERSON kind's venue (a client gathering, an office seminar). */
  venueAddress?: string
  /** Wave 149 (149F, C32): platform staff scheduling the PLATFORM's own event (honoured only for a platform_role, never a tenant). */
  platformEvent?: boolean
}) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Not authenticated" }
    if (!ctx.brokerageId) return { success: false, error: "No brokerage context" }
    // The live open_house_events.event_type CHECK after m924 (scripts/check-vocabularies.ts) = the C22 registry's EVENT_KINDS — one
    // spelling, validated before any write (scripts/event-producer-registry-guard.ts holds CHECK = registry = this list).
    // Wave 148Z: + client_event (the sixth kind — m926 widens the CHECK; WRITTEN, NOT APPLIED until the integrator applies it).
    const OPEN_HOUSE_EVENT_TYPES = ["open_house", "broker_open", "virtual_open_house", "webinar", "education_session", "client_event"] as const
    const eventType = (params.eventType ?? "open_house") as (typeof OPEN_HOUSE_EVENT_TYPES)[number]
    if (!(OPEN_HOUSE_EVENT_TYPES as readonly string[]).includes(eventType)) return { success: false, error: `Unknown event type "${params.eventType}"` }
    const spec = EVENT_PRODUCER_REGISTRY[eventType]
    const listingId = (params.listingId ?? "").trim() || null
    if (spec.listing === "required" && !listingId) return { success: false, error: `A ${spec.label.toLowerCase()} is held at one of your listings — choose the listing` }
    const title = (params.title ?? "").trim().slice(0, 200) || null
    if (spec.listing === "none" && !title) return { success: false, error: `A ${spec.label.toLowerCase()} needs a title` }

    // The host of an ONLINE event (education sessions are online only when a host is named).
    const requested = (params.virtualProvider ?? "").trim()
    const provider: VirtualProvider | null = spec.venue === "in_person" ? null
      : isVirtualProvider(requested) ? requested
      : spec.venue === "online" ? (params.joinUrl ? "external_link" : "zoom") : null
    if (requested && !isVirtualProvider(requested)) return { success: false, error: `Unknown host "${requested}"` }
    let joinUrl: string | null = null
    if (provider === "external_link" || provider === "youtube") {
      try { const u = new URL(String(params.joinUrl ?? "")); if (u.protocol === "https:") joinUrl = u.toString() } catch { joinUrl = null }
      if (!joinUrl) return { success: false, error: provider === "youtube" ? "A YouTube Live event needs its https watch link" : "An online event needs its https join link" }
      if (provider === "youtube" && !/^(www\.|m\.)?(youtube\.com|youtu\.be)$/i.test(new URL(joinUrl).hostname)) return { success: false, error: "That is not a YouTube link" }
    }

    const service = createServiceClient()

    // C32 (wave 149, lane 149F — owner ruling 15): an event is the TENANT's (its brand on every surface) unless PLATFORM STAFF,
    // acting as themselves (never through an impersonation grant), schedule the platform's own event. The request may ASK
    // (`platformEvent`); only the session's platform_role can make it so. A tenant user asking gets a tenant event.
    let brandOwner: "platform" | undefined
    if (params.platformEvent === true && !ctx.isImpersonating && ctx.userId) {
      const { data: me, error: meErr } = await service.from("users").select("platform_role").eq("id", ctx.userId).maybeSingle()
      if (meErr) return { success: false, error: `Could not confirm who is hosting: ${meErr.message}` }
      const { isPlatformStaffRole } = await import("@/lib/platform/platform-staff-roster")
      if (isPlatformStaffRole((me as { platform_role?: string | null } | null)?.platform_role ?? null)) brandOwner = "platform"
    }

    // THE ONE WRITER (lib/kernel/open-house.ts): the listing re-proven to be this tenant's, the creator stamped.
    const produced = await produceEventRow(service, {
      brokerageId: ctx.brokerageId, agentId: ctx.agentId ?? null, createdByUserId: ctx.userId ?? null, kind: eventType, listingId,
      date: params.date, startTime: params.startTime, endTime: params.endTime, title, publicDescription: params.publicDescription ?? null,
      agentNotes: params.agentNotes ?? null, maxAttendees: params.maxAttendees ?? null, timezone: params.timezone ?? null,
      virtualProvider: provider, checkInUrl: joinUrl, venueAddress: spec.listing === "none" && spec.venue !== "online" ? params.venueAddress ?? null : null,
      brandOwner,
    })
    if (!produced.ok) {
      console.error("[createOpenHouse] insert error:", produced.error)
      return { success: false, error: produced.error }
    }
    const event = produced.event

    const warnings: string[] = []
    // ── ZOOM: capability → router → provider (law 3), a REAL meeting with registration, ledgered (law 5) ──
    if (provider === "zoom") {
      const hosted = await hostEventOnZoom(service, { event: event as Record<string, any>, userId: ctx.userId ?? null, brokerageId: ctx.brokerageId })
      if (!hosted.ok) {
        // Honest: the event exists (it can still take a pasted link), but no fabricated Zoom link stands in.
        warnings.push(hosted.detail)
      } else if (!hosted.registrationEnabled) {
        warnings.push("Zoom created the meeting WITHOUT registration (the account cannot register attendees — Zoom answered approval_type 2). Registrants will join on the shared link and attendance can be verified only for people signed in to Zoom with the email they registered with.")
      }
    }

    // ── The registration page + invitations: drafted by AI, held for approval (never published here) ──
    if (spec.registration.required) {
      const { draftEventMarketing } = await import("@/lib/open-house/event-marketing")
      const drafted = await draftEventMarketing(service, (event as { id: string }).id)
      if (!drafted.ok) warnings.push(`registration page copy not drafted: ${drafted.error}`)
      else if (drafted.status === "needs_revision") warnings.push("the drafted copy needs your edits before it can be approved (see the fair-housing / missing-field notes)")
    }

    // Send invites synchronously — fire-and-forget loses the request-scoped cookie context. An event that requires registration
    // waits for its approved copy (approveEventMarketing) — no invitation leaves before a person approves the words.
    if (params.sendInvites && event.id && !spec.registration.required) {
      await sendOpenHouseInvites(event.id).catch((err) => {
        console.warn("[createOpenHouse] invite send failed (non-blocking):", err instanceof Error ? err.message : err)
      })
    }

    revalidatePath("/dashboard/open-houses")
    return { success: true, event, warnings }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    return { success: false, error: msg }
  }
}

/**
 * WAVE 159 (lane 159A3 — audit rows approveEventMarketing, setEventReplay, setEventHandout, getOpenHouses,
 * getOpenHouseAttendees, getOpenHouseFeedback, cancelOpenHouse). Every door below asked the caller's TITLE: an inline
 * `broker || admin` list (so an office broker cancelled, re-linked and mailed other offices' events, while a broker_owner was
 * pinned to their own), or "anyone who is not typed agent" (so a TC, an ISA, a vendor or a client seat in the tenant read every
 * event's private notes and every attendee's name, email and phone). Now ONE question, the reach rule
 * (lib/auth/agent-work-oversight.ts): the event's agent is the caller, on the team they lead, in an office they oversee, or the
 * caller is tenant-wide. The event is read inside the SESSION tenant first; a refused read refuses (fail closed). A write is
 * refused to the compliance officer, whose oversight is read-only (Q33). Not exported — every export of a "use server" file is
 * a public endpoint. (Placed below createOpenHouse, and imported lazily, so the survivor line other files cite stays put.)
 */
async function eventInReach(
  service: ReturnType<typeof createServiceClient>,
  ctx: { userId?: string | null; brokerageId?: string | null; userType?: string | null },
  eventId: string,
  mode: "read" | "write",
): Promise<{ ok: true; event: { id: string; agent_id: string | null; brokerage_id: string | null } } | { ok: false; error: string }> {
  if (!ctx.userId || !ctx.brokerageId) return { ok: false, error: "Not authenticated" }
  const { data: ev, error } = await service.from("open_house_events").select("id, agent_id, brokerage_id").eq("id", eventId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The event could not be read right now." }
  if (!ev) return { ok: false, error: "Event not found" }
  if (mode === "write" && String(ctx.userType ?? "") === "compliance_officer") {
    return { ok: false, error: "Compliance oversight is read-only — the event's agent or their broker can change it." }
  }
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOverseesAgentWork(service as never, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType ?? null }, { agentId: (ev as { agent_id: string | null }).agent_id ?? null }, "event")
  if (!reach.ok) return { ok: false, error: reach.error }
  return { ok: true, event: ev as { id: string; agent_id: string | null; brokerage_id: string | null } }
}

/**
 * Host one event on Zoom: routeCapability("virtual_event_hosting") (a Zoom in a failing cool-down is routed around — the event
 * stays, honestly without a Zoom link), then the REAL meeting with registration on the tenant's own account, ledgered once per
 * event. Never exported: a "use server" export is a public endpoint, and this is a step of createOpenHouse.
 */
async function hostEventOnZoom(
  service: ReturnType<typeof createServiceClient>,
  a: { event: Record<string, any>; userId: string | null; brokerageId: string },
): Promise<{ ok: true; registrationEnabled: boolean } | { ok: false; detail: string }> {
  const { routeCapability } = await import("@/lib/ai-isa/property-lookup-rail")
  const { loadProviderHealth } = await import("@/lib/agentic-os/connector-gateway")
  const route = routeCapability("virtual_event_hosting", { zoom: await loadProviderHealth("zoom") })
  if (!route.providers.includes("zoom")) {
    return { ok: false, detail: `Zoom is unavailable right now (${route.skipped.map((s) => s.reason).join("; ")}) — paste a meeting link instead, or retry later` }
  }
  const { data: me } = await service.from("users").select("team_id").eq("id", a.userId ?? "").maybeSingle()
  const { start, end } = eventWindow(a.event as never)
  if (!start) return { ok: false, detail: "the event has no start time Zoom can schedule" }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const { ensureZoomMeetingForAppointment } = await import("@/lib/connections/zoom")
  const outcome = await withActionLedger(
    {
      brokerageId: a.brokerageId, action: "open_house.virtual_meeting.create", actor: { type: "user", userId: a.userId },
      subject: { type: "open_house_event", id: a.event.id }, cycle: "zoom_meeting", channel: "zoom",
      reasonCode: "HUMAN_REQUESTED", reasonDetail: `the agent scheduled a ${a.event.event_type} hosted on Zoom`, systemSource: "open_house_scheduler",
      detail: { capability: "virtual_event_hosting", provider: "zoom" },
    },
    () => ensureZoomMeetingForAppointment(service, {
      // A TENANT event hosts on the tenant cascade (agent → team → brokerage) — never the platform's own account.
      host: { scope: "agent", agentUserId: a.userId, teamId: (me as { team_id?: string | null } | null)?.team_id ?? null, brokerageId: a.brokerageId },
      topic: String(a.event.title ?? a.event.property_address ?? "Virtual open house").slice(0, 200),
      startAt: start, endAt: end, timezoneName: a.event.timezone ?? null, registration: true,
    }),
    {
      settle: (r) => (r.created ? { status: "executed", outcome: "zoom_meeting_created", provider: "zoom", providerRef: r.meetingId } : { status: "failed", outcome: r.reason, provider: "zoom", error: r.detail }),
      replay: (claim) => ({ created: false as const, reason: "api_error" as const, detail: claim.kind === "refused" ? `the action ledger refused: ${claim.error}` : "a Zoom meeting was already requested for this event" }),
    },
  )
  if (!outcome.created) return { ok: false, detail: outcome.detail }
  const registrationEnabled = outcome.registrationEnabled === true
  const { data: upd, error: updErr } = await service.from("open_house_events").update({
    provider_meeting_id: outcome.meetingId,
    check_in_url: outcome.joinUrl,
    provider_meta: { host_owner_type: outcome.hostOwnerType, host_owner_id: outcome.hostOwnerId, registration_enabled: registrationEnabled, provider_join_url: outcome.joinUrl },
  }).eq("id", a.event.id).eq("brokerage_id", a.brokerageId).select("id")
  if (updErr || !Array.isArray(upd) || upd.length !== 1) return { ok: false, detail: `the Zoom meeting was created but not stored on the event: ${updErr?.message ?? "matched no row"}` }
  return { ok: true, registrationEnabled }
}

// ─────────────────────────────────────────────────────────────────────────────
// APPROVE THE EVENT'S PAGE + INVITATIONS (C22 + C5) — the human's publication decision
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A permitted approver (lib/kernel/approval-authority.ts approverFor, asset kind "publication", scoped to the event's agent)
 * approves the AI-drafted copy — optionally with their own edits, re-scanned for fair housing and the placeholders a send needs.
 * Approval publishes the registration page (is_published). Refused with a reason; ledgered once per approval.
 */
export async function approveEventMarketing(eventId: string, edits?: Record<string, unknown>): Promise<{ success: boolean; error?: string; findings?: unknown[]; qr?: { scanUrl: string; targetUrl: string; imageUrl: string }; qrError?: string }> {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId || !ctx.userId) return { success: false, error: "Not authenticated" }
    const service = createServiceClient()
    const { data: ev, error } = await service.from("open_house_events").select("id, brokerage_id, agent_id, created_by, listing_id, event_type, virtual_provider, marketing_assets").eq("id", eventId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (error) return { success: false, error: `Could not read the event: ${error.message}` }
    if (!ev) return { success: false, error: "Event not found" }
    // C32: the scan knows whose brand the copy must carry (the cascade's reader, which reads brand_owner tolerantly).
    const { resolveEventBrand, HANDOUT_COPY_FIELDS } = await import("@/lib/open-house/event-marketing")
    const brand = await resolveEventBrand(service, ev)
    const promisesHandout = isEventKind(ev.event_type) && EVENT_PRODUCER_REGISTRY[ev.event_type].deliverables.includes("session_handout")
    const { approverFor, permittedApproversInReach } = await import("@/lib/kernel/approval-authority")
    const decision = await approverFor({ brokerageId: ctx.brokerageId, assetKind: "publication", scope: { agentId: ev.agent_id ?? null }, client: service })
    if (!decision.ok) return { success: false, error: decision.reason }
    if (!decision.permittedUserIds.includes(ctx.userId)) return { success: false, error: `You are not an approver of this event's page: ${decision.reason}` }
    // approverFor names the brokerage roster as oversight approvers of EVERY agent's asset — every office's broker. The roster is
    // narrowed to the approvers whose office / team hierarchy covers THIS agent (permittedApproversInReach — the one narrowing
    // requirePublishApprover applies; the owner and the owning team's lead pass on their own C5 arms).
    // WAVE 159 resume (lane 159A3 — the "agent-type approver override" question, resolved by the owner's OC-4 direction:
    // "approval authority comes from the role tiers and grants, never from the approver's agent type alone"). Phase 1 narrowed
    // with assertOverseesAgentWork, which judges the users.user_type: a seat typed `agent` that holds a tenant-pinned roster
    // GRANT (user_role_assignments), or leads the owning team (teams.team_lead_id), was refused although C5 names them. The
    // narrowing now reads the tiers and grants (loadMarketingApproverFacts: user_type + grants, led teams, the hierarchy), so the
    // grant counts and the agent type alone never does — and an ungranted agent is still not in permittedUserIds at all.
    const inReach = await permittedApproversInReach(service as never, ctx.brokerageId, decision, { agentId: ev.agent_id ?? null })
    if (!inReach.includes(ctx.userId)) return { success: false, error: "You are not an approver of this event's page: it belongs to an office or team your approval scope does not cover." }
    const assets = (ev.marketing_assets ?? {}) as Record<string, any>
    const { PUBLISHED_COPY_FIELDS, scanEventCopy } = await import("@/lib/open-house/event-marketing")
    const base = (assets.draft ?? {}) as Record<string, unknown>
    const merged: Record<string, unknown> = { ...base }
    for (const f of [...PUBLISHED_COPY_FIELDS, ...HANDOUT_COPY_FIELDS, "what_you_will_learn"] as const) if (edits && f in edits) merged[f] = edits[f]
    const scan = scanEventCopy(merged, { online: isOnlineEvent(ev.event_type, ev.virtual_provider), brandOwner: brand.owner, promisesHandout })
    if (scan.blocking) return { success: false, error: `Not approvable yet: ${[...scan.findings.filter((x) => x.severity === "high").map((x) => `"${x.phrase}" in ${x.field} (${x.fix})`), ...scan.missing.map((m) => `missing ${m}`)].join("; ")}`, findings: scan.findings }
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    const now = new Date().toISOString()
    const r = await withActionLedger(
      {
        brokerageId: ctx.brokerageId, action: "open_house.event_marketing.approve", actor: { type: "user", userId: ctx.userId },
        subject: { type: "open_house_event", id: ev.id }, idempotencyKey: `open_house.event_marketing.approve:${ev.id}:${createHash("sha256").update(JSON.stringify(merged)).digest("hex").slice(0, 24)}`,
        reasonCode: "HUMAN_REQUESTED", reasonDetail: `approved as ${decision.tier}`, systemSource: "open_house_scheduler", detail: { warnings: scan.findings.length },
      },
      async () => {
        // marketing_assets.status is the COPY's approval state (awaiting_approval | needs_revision | approved), not the event's
        // open_house_events.status (which this update leaves alone) — built outside the update so the two are never confused.
        const approvedAssets: Record<string, unknown> = { ...assets, approved: merged, fair_housing: scan.findings, approved_by: ctx.userId, approved_at: now }
        approvedAssets.status = "approved"
        const { data: upd, error: uErr } = await service.from("open_house_events").update({
          marketing_assets: approvedAssets,
          is_published: true, published_at: now,
        }).eq("id", ev.id).eq("brokerage_id", ctx.brokerageId).select("id")
        return uErr || !Array.isArray(upd) || upd.length !== 1 ? { ok: false as const, error: uErr?.message ?? "matched no row" } : { ok: true as const }
      },
      {
        settle: (x) => (x.ok ? { status: "executed", outcome: "event_marketing_approved" } : { status: "failed", outcome: "approval_not_stored", error: x.error }),
        replay: (claim) => (claim.kind === "refused" ? { ok: false as const, error: `the action ledger refused: ${claim.error}` } : { ok: true as const }),
      },
    )
    if (!r.ok) return { success: false, error: r.error }
    // RULING 11: the published event carries a QR code to its registration page on the TENANT's website (the one QR minter).
    const { ensureEventQr } = await import("@/lib/open-house/event-marketing")
    const qr = await ensureEventQr(service, ev)
    revalidatePath("/dashboard/open-houses")
    return { success: true, findings: scan.findings, ...(qr.ok ? { qr: { scanUrl: qr.scanUrl, targetUrl: qr.targetUrl, imageUrl: qr.imageUrl } } : { qrError: qr.error }) }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unknown error" }
  }
}

/**
 * Record the event's recording (https) and deliver the promised replay to every registration, once each — only now that the asset
 * exists (C22 deliverables; never "delivered" without it). Tenant from the session; the event must be the caller's brokerage's.
 */
export async function setEventReplay(eventId: string, replayUrl: string): Promise<{ success: boolean; error?: string; delivered?: number; skipped?: number }> {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) return { success: false, error: "Not authenticated" }
    let url: string | null = null
    try { const u = new URL(String(replayUrl ?? "")); if (u.protocol === "https:") url = u.toString() } catch { url = null }
    if (!url) return { success: false, error: "The recording needs an https link" }
    const service = createServiceClient()
    // The event's agent must be within the caller's reach (eventInReach above — the one rule, replacing the inline
    // `broker || admin` list). No `superadmin` user_type here: platform staff live in platform_role (CLAUDE.md §4) and act on a
    // tenant's event through impersonation.
    const gate = await eventInReach(service, ctx, eventId, "write")
    if (!gate.ok) return { success: false, error: gate.error }
    const { data: upd, error } = await service.from("open_house_events").update({ replay_url: url }).eq("id", eventId).eq("brokerage_id", ctx.brokerageId).select("id")
    if (error) return { success: false, error: error.message }
    if (!Array.isArray(upd) || upd.length !== 1) return { success: false, error: "Event not found" }
    const { deliverEventReplay } = await import("@/lib/open-house/event-attendance")
    const r = await deliverEventReplay(service, eventId)
    return { success: true, delivered: r.delivered, skipped: r.skipped }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unknown error" }
  }
}

/**
 * WAVE 149 (149F — lane 148H Still open 3): record the session HANDOUT (https) and deliver it to every registration, once each —
 * only now that it exists. Same scope as setEventReplay (tenant from the session; an agent only on their own events). Needs m948's
 * open_house_events.handout_url: before it is applied the write is refused and said, and nothing is sent.
 */
export async function setEventHandout(eventId: string, handoutUrl: string): Promise<{ success: boolean; error?: string; delivered?: number; skipped?: number }> {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) return { success: false, error: "Not authenticated" }
    let url: string | null = null
    try { const u = new URL(String(handoutUrl ?? "")); if (u.protocol === "https:") url = u.toString() } catch { url = null }
    if (!url) return { success: false, error: "The handout needs an https link" }
    const service = createServiceClient()
    const gate = await eventInReach(service, ctx, eventId, "write")
    if (!gate.ok) return { success: false, error: gate.error }
    const { data: upd, error } = await service.from("open_house_events").update({ handout_url: url }).eq("id", eventId).eq("brokerage_id", ctx.brokerageId).select("id")
    if (error) return { success: false, error: `The handout link was not stored: ${error.message}` }
    if (!Array.isArray(upd) || upd.length !== 1) return { success: false, error: "Event not found" }
    const { deliverEventHandout } = await import("@/lib/open-house/event-attendance")
    const r = await deliverEventHandout(service, eventId)
    return { success: true, delivered: r.delivered, skipped: r.skipped }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Unknown error" }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// THE SPHERE'S EVENTS (wave 149, lane 149F — survivor of ai-sphere-management.ts aiGenerateEventInvitation, tombstoned there)
// ─────────────────────────────────────────────────────────────────────────────

/** The sphere panel's event kinds → the C22 kinds (one vocabulary). `open_house_vip` is the listing's own open house — not here. */
const SPHERE_EVENT_KIND = { client_appreciation: "client_event", holiday_party: "client_event", educational_seminar: "education_session", market_update: "webinar" } as const

/**
 * A client gathering, a seminar or a market update for the agent's sphere — a REAL event through THE scheduling door above
 * (session tenant + host; the registry's rules; THE writer), so it is stored, registered (C15), attended (kiosk / Zoom), followed
 * up (the arbiter) and branded as the tenant (C32). Its registration page, invitation and reminder are drafted by AI in the
 * tenant's brand and held for a person's approval; publication mints the QR to the page on the tenant's website.
 */
export async function aiGenerateEventInvitation(params: {
  eventType?: keyof typeof SPHERE_EVENT_KIND
  /** "YYYY-MM-DDTHH:MM" (the dialog's datetime-local). */
  startsAt: string
  /** "HH:MM" — when it ends (the agent's, never a default length). */
  endTime: string
  title: string
  location?: string
  description?: string
}): Promise<{ success: boolean; error?: string; data?: { eventId: string; kind: string; manageUrl: string; note: string; warnings: string[] } }> {
  const kind = SPHERE_EVENT_KIND[params.eventType ?? "client_appreciation"] ?? "client_event"
  const date = String(params.startsAt ?? "").slice(0, 10)
  const startTime = /T(\d{2}:\d{2})/.exec(String(params.startsAt ?? ""))?.[1] ?? ""
  const endTime = /^\d{2}:\d{2}/.test(String(params.endTime ?? "")) ? String(params.endTime).slice(0, 5) : ""
  if (!String(params.title ?? "").trim() || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !startTime || !endTime) {
    return { success: false, error: "An event needs a name, a start date and time, and an end time" }
  }
  const location = String(params.location ?? "").trim()
  let joinUrl: string | undefined
  if (kind === "webinar" && location) { try { const u = new URL(location); if (u.protocol === "https:") joinUrl = u.toString() } catch { joinUrl = undefined } }
  const r = await createOpenHouse({
    eventType: kind, title: String(params.title).trim(), date, startTime, endTime, publicDescription: params.description?.trim() || undefined,
    ...(kind === "webinar" ? (joinUrl ? { virtualProvider: "external_link", joinUrl } : {}) : { venueAddress: location || undefined }),
  })
  if (!r.success || !r.event) return { success: false, error: r.error ?? "The event was not created" }
  return {
    success: true,
    data: {
      eventId: (r.event as { id: string }).id, kind, manageUrl: "/dashboard/open-houses",
      note: "The event is created. Its registration page, invitation and reminder are drafted in your brand and waiting for your approval in Open Houses — publishing them also creates the QR code to the registration page.",
      warnings: (r as { warnings?: string[] }).warnings ?? [],
    },
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// GET OPEN HOUSES (agent-scoped, with attendee counts)
// ─────────────────────────────────────────────────────────────────────────────

export async function getOpenHouses(): Promise<{
  success: boolean
  events?: OpenHouseEvent[]
  error?: string
}> {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Not authenticated" }

    const service = createServiceClient()

    // Build base query — agent sees their own events; broker sees all brokerage events
    let query = service
      .from("open_house_events")
      .select(`
        id,
        listing_id,
        brokerage_id,
        agent_id,
        event_date,
        start_time,
        end_time,
        status,
        description,
        notes,
        max_attendees,
        created_at,
        event_type,
        title,
        virtual_provider,
        is_published,
        marketing_assets,
        replay_url,
        listings (
          id,
          address,
          city,
          state,
          zip,
          list_price
        )
      `)
      .order("event_date", { ascending: true })
      .order("start_time", { ascending: true })

    // WAVE 159 (lane 159A3): the list is the caller's REACH (resolveAgentWorkListScope — own events, the teams they lead, the
    // offices they oversee, or the tenant), applied on the event's agent. It was "an agent sees their own; ANY other seat sees the
    // whole tenant" — a TC, an ISA, a vendor or a client seat read every agent's events and private notes. A seat that oversees
    // no agent's work gets an impossible filter (no rows), never "no filter"; an unreadable scope refuses.
    if (!ctx.brokerageId || !ctx.userId) return { success: false, error: "Brokerage context required" }
    const { resolveAgentWorkListScope, applyAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
    const listScope = await resolveAgentWorkListScope(service as never, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType ?? null })
    if (!listScope.ok) return { success: false, error: listScope.error }
    query = applyAgentWorkListScope(query, listScope.scope, { agent: "agent_id" })

    const { data: events, error } = await query

    if (error) {
      console.error("[getOpenHouses] query error:", error.message)
      return { success: false, error: error.message }
    }

    const eventList = events ?? []
    if (eventList.length === 0) return { success: true, events: [] }

    // Fetch attendee counts
    const eventIds = eventList.map((e) => e.id)
    const { data: attendees, error: attendeesErr } = await service
      .from("open_house_attendees")
      .select("event_id")
      .in("event_id", eventIds)

    // Fetch avg feedback per event from attendees (feedback_rating column)
    const { data: feedbackRows, error: feedbackErr } = await service
      .from("open_house_attendees")
      .select("event_id, feedback_rating")
      .in("event_id", eventIds)
      .not("feedback_rating", "is", null)
    // A refused count read would render as "0 attendees" — say it instead.
    if (attendeesErr || feedbackErr) return { success: false, error: "Attendance for these events could not be read right now." }

    // Build lookup maps
    const attendeeCountMap: Record<string, number> = {}
    for (const a of attendees ?? []) {
      attendeeCountMap[a.event_id] = (attendeeCountMap[a.event_id] ?? 0) + 1
    }

    const feedbackSumMap: Record<string, { sum: number; count: number }> = {}
    for (const f of feedbackRows ?? []) {
      if (f.feedback_rating != null) {
        const cur = feedbackSumMap[f.event_id] ?? { sum: 0, count: 0 }
        feedbackSumMap[f.event_id] = { sum: cur.sum + f.feedback_rating, count: cur.count + 1 }
      }
    }

    const enriched: OpenHouseEvent[] = eventList.map((e) => ({
      id: e.id,
      listing_id: e.listing_id,
      brokerage_id: e.brokerage_id,
      agent_id: e.agent_id,
      event_date: e.event_date,
      start_time: e.start_time,
      end_time: e.end_time,
      status: e.status ?? "scheduled",
      description: e.description,
      notes: e.notes,
      max_attendees: e.max_attendees,
      created_at: e.created_at,
      listing: Array.isArray(e.listings) ? (e.listings[0] ?? null) : (e.listings as OpenHouseEvent["listing"] ?? null),
      attendee_count: attendeeCountMap[e.id] ?? 0,
      avg_feedback: feedbackSumMap[e.id]
        ? Math.round((feedbackSumMap[e.id].sum / feedbackSumMap[e.id].count) * 10) / 10
        : null,
    }))

    return { success: true, events: enriched }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    return { success: false, error: msg }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// GET ATTENDEES FOR AN EVENT
// ─────────────────────────────────────────────────────────────────────────────

export async function getOpenHouseAttendees(openHouseId: string): Promise<{
  success: boolean
  attendees?: OpenHouseAttendee[]
  error?: string
}> {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Not authenticated" }

    const service = createServiceClient()

    // The event, in the session tenant, whose agent is within the caller's reach (eventInReach — the one rule; it was "anyone
    // not typed agent", which handed attendee names, emails and phones to every TC, ISA, vendor and client seat of the tenant).
    const gate = await eventInReach(service, ctx, openHouseId, "read")
    if (!gate.ok) return { success: false, error: gate.error }

    const { data, error } = await service
      .from("open_house_attendees")
      .select(
        "id, event_id, name, email, phone, contact_id, working_with_agent, interest_level, ai_lead_score, check_in_time, notes, feedback_rating, feedback_comments"
      )
      .eq("event_id", openHouseId)
      .order("check_in_time", { ascending: false })

    if (error) return { success: false, error: error.message }

    return { success: true, attendees: (data ?? []) as OpenHouseAttendee[] }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    return { success: false, error: msg }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// GET FEEDBACK FOR AN EVENT
// ─────────────────────────────────────────────────────────────────────────────

export async function getOpenHouseFeedback(openHouseId: string): Promise<{
  success: boolean
  feedback?: OpenHouseFeedback[]
  error?: string
}> {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Not authenticated" }

    const service = createServiceClient()

    // The event, in the session tenant, whose agent is within the caller's reach (eventInReach — the one rule).
    const gate = await eventInReach(service, ctx, openHouseId, "read")
    if (!gate.ok) return { success: false, error: gate.error }

    // Try open_house_feedback table first (may exist), else fall back to
    // feedback_rating/feedback_comments columns on open_house_attendees
    const { data: fbRows, error: fbError } = await service
      .from("open_house_feedback")
      .select("id, attendee_id, event_id, rating, liked_most, concerns, price_opinion, interested_in_offer, submitted_at:created_at")
      .eq("event_id", openHouseId)
      .order("created_at", { ascending: false })

    if (!fbError && fbRows) {
      // Enrich with attendee name/email
      const attendeeIds = fbRows.map((f) => f.attendee_id).filter(Boolean)
      let attendeeMap: Record<string, { name: string | null; email: string | null }> = {}
      if (attendeeIds.length > 0) {
        const { data: attendeeRows, error: attendeeErr } = await service
          .from("open_house_attendees")
          .select("id, name, email")
          .in("id", attendeeIds)
          .eq("event_id", openHouseId)
        if (attendeeErr) return { success: false, error: "The attendees behind this feedback could not be read right now." }
        for (const a of attendeeRows ?? []) {
          attendeeMap[a.id] = { name: a.name, email: a.email }
        }
      }

      const feedback: OpenHouseFeedback[] = fbRows.map((f) => ({
        id: f.id,
        attendee_id: f.attendee_id,
        event_id: f.event_id,
        rating: f.rating,
        liked_most: f.liked_most,
        concerns: f.concerns,
        price_opinion: f.price_opinion,
        interested_in_offer: f.interested_in_offer,
        submitted_at: f.submitted_at,
        attendee_name: attendeeMap[f.attendee_id]?.name ?? null,
        attendee_email: attendeeMap[f.attendee_id]?.email ?? null,
      }))
      return { success: true, feedback }
    }

    // Fallback: read from attendees table
    const { data: attendees, error: attError } = await service
      .from("open_house_attendees")
      .select("id, event_id, name, email, feedback_rating, feedback_comments, check_in_time")
      .eq("event_id", openHouseId)
      .not("feedback_rating", "is", null)

    if (attError) return { success: false, error: attError.message }

    const feedback: OpenHouseFeedback[] = (attendees ?? []).map((a) => ({
      id: a.id,
      attendee_id: a.id,
      event_id: a.event_id,
      rating: a.feedback_rating,
      liked_most: null,
      concerns: a.feedback_comments,
      price_opinion: null,
      interested_in_offer: null,
      submitted_at: a.check_in_time ?? new Date().toISOString(),
      attendee_name: a.name,
      attendee_email: a.email,
    }))

    return { success: true, feedback }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    return { success: false, error: msg }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SEND INVITES (fire-and-forget)
// ─────────────────────────────────────────────────────────────────────────────

export async function sendOpenHouseInvites(openHouseId: string): Promise<{
  success: boolean
  sent?: number
  /** WAVE 159 (lane 159X2, X2-06): invitations the dispatcher did NOT send (refused by consent / suppression, no address, …). */
  notSent?: number
  error?: string
}> {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Not authenticated" }
    if (!ctx.brokerageId) return { success: false, error: "No brokerage context" }
    const tenantId: string = ctx.brokerageId // the checked tenant, held for the ledger callback (a property narrowing does not survive into it)

    const service = createServiceClient()

    // Fetch the event to get listing_id.
    //
    // DESTRUCTURED: supabase-js RESOLVES a refused read, so `const { data:
    // event }` alone reports "permission denied" as `event === null`, which the
    // next line renders as "Event not found" — an authorization failure wearing
    // a missing-record message, sending the operator to look for a row that is
    // sitting right there.
    const { data: event, error: eventError } = await service
      .from("open_house_events")
      .select("id, listing_id, brokerage_id, event_date")
      .eq("id", openHouseId)
      .maybeSingle()

    if (eventError) {
      return { success: false, error: `Could not read the open house: ${eventError.message}` }
    }
    if (!event) return { success: false, error: "Event not found" }

    if (event.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }
    // WAVE 155 (lane 155R19): the invitation rows (queued to buyer Contacts) and the event's status leave ONE receipt.
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "open_house.invitation.send", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null }, subject: { type: "open_house_event", id: openHouseId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED" }, async () => {

    // Find buyer contacts with active searches in brokerage
    // When caller is an agent, scope to their own contacts only
    if (ctx.userType === "agent" && !ctx.agentId) {
      return { success: false, error: "Agent identity required" }
    }

    let contactsQuery = service
      .from("contacts")
      .select("id, first_name, last_name, email")
      .eq("brokerage_id", ctx.brokerageId)
      .eq("contact_type", "buyer")
      .not("email", "is", null)
      .limit(100)

    if (ctx.agentId) {
      contactsQuery = contactsQuery.eq("agent_id", ctx.agentId)
    } else {
      // WAVE 159 (lane 159X2, X2-06 / R2E-13): a seat with no agents row used to invite EVERY buyer of the tenant. Its list is now
      // the ONE list scope (lib/auth/agent-work-oversight.ts: led teams, overseen offices, the tenant owner); a seat that oversees
      // nobody's contacts (vendor, contact, the lead desk) is refused in words, never handed the tenant.
      const { resolveAgentWorkListScope, applyAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
      const ls = await resolveAgentWorkListScope(service as never, { userId: ctx.userId, brokerageId: tenantId, userType: ctx.userType })
      if (!ls.ok) return { success: false, error: ls.error }
      if (ls.scope.kind === "none" || ls.scope.kind === "lead_desk") return { success: false, error: "Your seat does not invite contacts — the contacts' agents or their broker do." }
      contactsQuery = applyAgentWorkListScope(contactsQuery, ls.scope, { agent: "agent_id", record: "contact" })
    }

    const { data: contacts, error: contactsError } = await contactsQuery
    if (contactsError) return { success: false, error: "The buyers to invite could not be read — nothing was sent." }

    if (!contacts || contacts.length === 0) return { success: true, sent: 0 }

    // Insert invitations (skip duplicates via on-conflict)
    //
    // THE TENANT IS THE EVENT'S, RESOLVED THROUGH THE RECORD — not the caller's.
    // An invitation is filed against `event_id`, so the row belongs to whichever
    // brokerage owns that open house. The two values are provably equal HERE,
    // because the guard 25 lines above returns "Unauthorized" unless
    // `event.brokerage_id === ctx.brokerageId` — so this is not a live
    // cross-tenant write today. It is stamped from the record anyway for the
    // reason settled in wave 26: of the 28 brokerage-equality readers in this
    // class, 26 compare the CALLER's `users.brokerage_id` and 2 compare the
    // RECORD's own, they coincide only under the tenancy invariant, and the
    // record-based answer is also what the DB-side triggers compute. Resolving
    // through the record satisfies both families, and it keeps this insert
    // correct if the guard above is ever loosened (e.g. to let a platform admin
    // send invites for a brokerage that is not their own) — at which point
    // `ctx.brokerageId` would start filing rows across the boundary silently.
    //
    // WHO SENT IT (wave 159, integrator): this row used to carry `agent_id: ctx.agentId`, but
    // public.open_house_invitations has NO agent_id column (read live 2026-12-08, catalog only;
    // scripts/schema-snapshot.ts agrees) — so PostgREST refused the WHOLE upsert (PGRST204,
    // CLAUDE.md §3) and no invitation row was ever written by this door. The sender is recorded
    // where it has a column: the action-ledger receipt's actor (open_house.invitation.send).
    //
    // WAVE 159 (lane 159X2, X2-06 / R2E-13): STAGED IS NOT SENT. Every row used to be written with sent_at = now() and the door
    // returned `sent: contacts.length` — with NO send anywhere (the event analytics then counted "invites sent" that never left).
    // Rows are now staged 'queued' with no sent_at; each is handed to THE invitation sender (lib/communications/send-invitation.ts
    // sendOpenHouseInvitation → lib/providers/dispatch.ts: consent, suppression, DNC, quiet hours, de-confliction), and a row reads
    // 'sent' (with its provider message id) ONLY when the dispatcher returned one. `sent` counts those; `notSent` the rest.
    const invitations = contacts.map((c) => ({
      event_id: openHouseId,
      contact_id: c.id,
      brokerage_id: event.brokerage_id,
      channel: "email",
      status: "queued",
      sent_at: null,
    }))

    const { error: upsertError } = await service
      .from("open_house_invitations")
      .upsert(invitations, { onConflict: "event_id,contact_id,channel", ignoreDuplicates: true })
    if (upsertError) {
      console.error("[sendOpenHouseInvites] upsert failed:", upsertError.message)
      return { success: false, error: upsertError.message }
    }

    // The staged rows still waiting to go (a contact already sent to for this event is not sent to twice).
    const { data: staged, error: stagedError } = await service
      .from("open_house_invitations")
      .select("id, contact_id")
      .eq("event_id", openHouseId)
      .eq("brokerage_id", event.brokerage_id)
      .eq("channel", "email")
      .eq("status", "queued")
      .in("contact_id", contacts.map((c) => c.id))
    if (stagedError) return { success: false, error: "The staged invitations could not be read — nothing was sent." }

    const { sendOpenHouseInvitation } = await import("@/lib/communications/send-invitation")
    let delivered = 0
    let firstRefusal: string | null = null
    const stagedRows = (staged ?? []) as Array<{ id: string; contact_id: string }>
    for (const row of stagedRows) {
      const res = await sendOpenHouseInvitation({ contactId: row.contact_id, eventId: openHouseId, method: "email", invitationId: row.id })
      const messageId = res.success ? (res.email?.messageId ?? null) : null
      if (!messageId) {
        firstRefusal = firstRefusal ?? (res.email?.error ?? res.error ?? "The e-mail provider did not accept the invitation.")
        continue
      }
      const { data: marked, error: markErr } = await service
        .from("open_house_invitations")
        .update({ status: "sent", sent_at: new Date().toISOString(), message_id: messageId })
        .eq("id", row.id)
        .eq("brokerage_id", event.brokerage_id)
        .select("id")
      if (markErr || !marked?.length) console.error("[sendOpenHouseInvites] invitation sent but NOT marked sent:", markErr?.message ?? "zero rows")
      delivered++
    }
    const notSent = stagedRows.length - delivered

    // Update event status — only once at least one invitation actually left.
    if (delivered > 0) {
      const { error: statusError } = await service
        .from("open_house_events")
        .update({ status: "marketing" })
        .eq("id", openHouseId)
        .eq("brokerage_id", event.brokerage_id)
      if (statusError) {
        // Non-fatal — invites were sent, just status flag failed
        console.warn("[sendOpenHouseInvites] status update failed:", statusError.message)
      }
    }

    revalidatePath("/dashboard/open-houses")
    if (stagedRows.length > 0 && delivered === 0) {
      return { success: false, sent: 0, notSent, error: `No invitation was sent: ${firstRefusal ?? "the e-mail provider did not accept them."}` }
    }
    return { success: true, sent: delivered, notSent }
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    return { success: false, error: msg }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// RECORD ATTENDEE — REMOVED. Both of its branches have named, working homes.
//
// It could never insert an attendee at all: its payload omits contact_id, and
// open_house_attendees.contact_id is NOT NULL — probed live with the exact
// insert shape and refused with SQLSTATE 23502. The table holds zero rows.
//
//   authenticated agent walk-in  ->  lib/kernel/open-house.ts
//                                    resolveOrCreateOpenHouseContact +
//                                    createOpenHouseAttendeeFromContact,
//                                    wired to /dashboard/open-houses. Supplies
//                                    contact_id and the tenant stamp this one
//                                    omitted.
//   public QR / kiosk check-in   ->  app/api/open-house/attend/route.ts, which
//                                    resolves the contact, upserts on
//                                    (event_id, contact_id) and writes the
//                                    lifecycle event. It REQUIRES tcpaConsent
//                                    and answers 400 without it.
//
// The one thing this function did that the kernel did not was gate phone
// storage on TCPA consent. That was MOVED onto createOpenHouseAttendeeFromContact
// (and surfaced as a consent checkbox on the walk-in form) BEFORE this was
// removed — otherwise retiring it would have started storing walk-in mobile
// numbers with consent recorded as false.
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// GET AGENT LISTINGS (for the schedule dialog dropdown)
// ─────────────────────────────────────────────────────────────────────────────

export async function getAgentListings(): Promise<{
  success: boolean
  listings?: Array<{ id: string; address: string; city: string | null; state: string | null; status: string }>
  error?: string
}> {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Not authenticated" }

    const service = createServiceClient()

    let query = service
      .from("listings")
      .select("id, address, city, state, status")
      .in("status", ["active", "coming_soon", "pending"])
      .order("created_at", { ascending: false })
      .limit(50)

    if (ctx.agentId) {
      query = query.eq("agent_id", ctx.agentId)
    } else if (ctx.brokerageId) {
      query = query.eq("brokerage_id", ctx.brokerageId)
    } else {
      // No scoping context — deny rather than expose all listings via service client
      return { success: false, error: "No scoping context available" }
    }

    const { data, error } = await query

    if (error) return { success: false, error: error.message }
    return { success: true, listings: data ?? [] }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    return { success: false, error: msg }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// CANCEL OPEN HOUSE
// ─────────────────────────────────────────────────────────────────────────────

export async function cancelOpenHouse(
  openHouseId: string,
  /** C23 (wave 148, lane 148I — owner ruling 13): cancelling is a manual status change — the person says why. */
  change?: { reason?: string | null },
): Promise<{
  success: boolean
  error?: string
}> {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) return { success: false, error: "Unauthorized" }
    const brokerageId = ctx.brokerageId

    const service = createServiceClient()

    // The event's agent must be within the caller's reach (eventInReach — the one rule). It replaced an inline
    // `broker || admin || superadmin` list: 'superadmin' is no live user_type (CLAUDE.md §4), an office broker cancelled other
    // offices' events, and a broker_owner was pinned to their own.
    const gate = await eventInReach(service, ctx, openHouseId, "write")
    if (!gate.ok) return { success: false, error: gate.error }

    // The event as it stands — its status is the C23 `from`, its updated_at the ledger's row version (the same click twice
    // replays; a later cancel of a re-scheduled event is a new action).
    const read = service.from("open_house_events").select("id, status, updated_at").eq("id", openHouseId).eq("brokerage_id", brokerageId)
    const { data: current, error: readErr } = await read.maybeSingle()
    if (readErr) return { success: false, error: readErr.message }
    if (!current) return { success: false, error: "Event not found or not cancellable" }

    const [{ overrideStatus }, { withActionLedger }] = await Promise.all([import("@/lib/kernel/status-override"), import("@/lib/kernel/action-ledger")])
    const r = await overrideStatus(
      { entity: "open_house_event", from: (current as { status: string | null }).status, to: "cancelled", reason: change?.reason ?? null, actor: { userId: ctx.userId ?? null, userType: ctx.userType ?? null } },
      {
        brokerageId, subject: { type: "open_house_event", id: openHouseId }, rowVersion: (current as { updated_at?: string | null }).updated_at ?? null,
        systemSource: "open-house", action: "open_house.event.cancel",
        apply: async () => {
          const query = service
            .from("open_house_events")
            .update({ status: "cancelled", cancelled_at: new Date().toISOString(), cancellation_reason: (change?.reason ?? "").trim().slice(0, 500) })
            .eq("id", openHouseId)
            .eq("brokerage_id", brokerageId)
          const { data: updated, error } = await query.select("id")
          if (error) return { ok: false, error: error.message }
          if (!updated?.length) return { ok: false, error: "Event not found or not cancellable" }
          return { ok: true }
        },
      },
      { ledger: withActionLedger, client: service },
    )
    if (!r.ok) return { success: false, error: r.message }

    revalidatePath("/dashboard/open-houses")
    return { success: true }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    return { success: false, error: msg }
  }
}
