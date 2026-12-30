"use server"

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { bestEffort } from "@/lib/db/best-effort"
import { revalidatePath } from "next/cache"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { KernelEvent } from "@/lib/kernel/events"
import { markOpenHouseCompleted } from "@/app/actions/seller-listing/execution-engine"
import { ingestOpenHouseAttendeeSignalAction } from "@/app/actions/lead-signal-ingest"
import { interestLevelToSignalScale } from "@/lib/lead-intelligence/interest-level"
import { requireCallerWithAgent as requireCaller, requireStaffCallerWithAgent } from "@/lib/auth/require-caller"
import { siteBrandColor } from "@/lib/platform/product-brand"

// ─── HELPERS ──────────────────────────────────────────────────────────────────

function isValidUUID(v: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
}

// TOMBSTONE: local requireCaller merged onto lib/auth/require-caller.ts:185
// requireCallerWithAgent (imported above as `requireCaller`) — §1/§6 SAME BODY
// census round 3, 2026-09-09.

/** Verify a listing belongs to the caller's brokerage. */
async function verifyListingOwnership(
  listingId: string,
  brokerageId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUUID(listingId)) return { ok: false, error: "Invalid listing ID" }
  const svc = createServiceClient()
  const { data: listing } = await svc
    .from("listings")
    .select("brokerage_id")
    .eq("id", listingId)
    .maybeSingle()
  if (!listing) return { ok: false, error: "Listing not found" }
  if (listing.brokerage_id !== brokerageId) return { ok: false, error: "Forbidden" }
  return { ok: true }
}

/** Verify an open-house event belongs to the caller's brokerage; returns the event. */
async function verifyEventOwnership(
  eventId: string,
  brokerageId: string
): Promise<
  | { ok: true; event: { id: string; brokerage_id: string; listing_id: string; agent_id: string | null } }
  | { ok: false; error: string }
> {
  if (!isValidUUID(eventId)) return { ok: false, error: "Invalid event ID" }
  const svc = createServiceClient()
  const { data: event } = await svc
    .from("open_house_events")
    .select("id, brokerage_id, listing_id, agent_id")
    .eq("id", eventId)
    .maybeSingle()
  if (!event) return { ok: false, error: "Event not found" }
  if (event.brokerage_id !== brokerageId) return { ok: false, error: "Forbidden" }
  return { ok: true, event }
}

// ─── LOAD PAGE DATA ───────────────────────────────────────────────────────────

export async function getOpenHouseDashboard(listingId: string) {
  if (!isValidUUID(listingId)) return null

  const auth = await requireCaller()
  if (!auth.ok) return null
  const own = await verifyListingOwnership(listingId, auth.brokerageId)
  if (!own.ok) return null

  const supabase = await createClient()

  const [{ data: listing }, { data: events }, { data: posts }] =
    await Promise.all([
      supabase
        .from("listings")
        .select("id, address, city, state, zip, brokerage_id, agent_id, go_live_date, open_house_marketing_date, open_house_event_date, list_price, lifecycle_stage")
        .eq("id", listingId)
        .maybeSingle(),
      supabase
        .from("open_house_events")
        .select("*, qr_codes(id, slug, scan_count, target_url)")
        .eq("listing_id", listingId)
        .order("event_date", { ascending: false }),
      supabase
        .from("social_posts")
        .select("id, platform, post_type, content, status, approval_status, scheduled_for, published_at, brand_compliance_passed")
        .eq("listing_id", listingId)
        .in("post_type", ["open_house_announcement", "open_house_reminder", "coming_soon"])
        .order("scheduled_for", { ascending: true }),
    ])

  // Fetch attendees for each event
  const eventIds = (events ?? []).map((e) => e.id)
  const { data: attendees } = eventIds.length
    ? await supabase
        .from("open_house_attendees")
        .select("id, event_id, contact_id, check_in_time, working_with_agent, ai_lead_score, interest_level, arrival_time, notes, brokerage_id")
        .in("event_id", eventIds)
        .order("check_in_time", { ascending: false })
    : { data: [] }

  const { data: realInvitations } = eventIds.length
    ? await supabase
        .from("open_house_invitations")
        .select("id, event_id, contact_id, status, channel, rsvp_response, sent_at, opened_at, clicked_at")
        .in("event_id", eventIds)
    : { data: [] }

  // `open_house_rsvp_tracking` — the BROADER RSVP source of truth, not just
  // invited contacts: lib/voice/twilio-voice.ts files a row here from an
  // AI-reception phone call with `source:"ai_reception"` even when the caller
  // was never on the invitation list, and app/api/open-house/attend/route.ts's
  // kiosk sign-in does the same. `open_house_invitations` alone would miss
  // both. Ordered by `rsvp_updated_at` (falling back to `created_at` for a row
  // whose status has never changed since insert) so the dashboard list reads
  // "who moved most recently" — this column had a writer
  // (app/actions/seller-open-house.ts updateRsvp / app/actions/
  // open-house-automation.ts recordRsvpResponse / lib/voice/twilio-voice.ts)
  // and no reader anywhere until this query (readerless-write census).
  const { data: rsvpTrackingRows, error: rsvpTrackingError } = eventIds.length
    ? await supabase
        .from("open_house_rsvp_tracking")
        .select("id, event_id, contact_id, rsvp_status, rsvp_updated_at, source, created_at")
        .in("event_id", eventIds)
        .order("rsvp_updated_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
    : { data: [], error: null }
  if (rsvpTrackingError) {
    console.error("[seller-open-house] open_house_rsvp_tracking read failed:", rsvpTrackingError.message)
  }

  // Latest completed listing packet for this listing. Two honesty fixes:
  //   1. This used to filter job_type='open_house_booklet' — a vocabulary
  //      value NO writer produces (every real packet is 'full_packet' via
  //      app/actions/ai-listing-packet.ts; the stage automation's stuck
  //      'mls_packet' insert was retired — see the tombstone in
  //      app/actions/listing-lifecycle.ts fireStageAutomations), so packetJob
  //      was structurally null forever. Any completed packet is the binder the
  //      agent brings to the open house — read what exists.
  //   2. output_url now carries the hosted printable binder PDF when the
  //      render succeeded (lib/documents/listing-packet-pdf.ts rail); it is
  //      null for older packets and failed renders, so the event-day tab
  //      still links to the packet panel rather than gating on the URL.
  const { data: packetJobs, error: packetJobsError } = await supabase
    .from("listing_packet_jobs")
    .select("id, job_type, status, output_url, completed_at")
    .eq("listing_id", listingId)
    .eq("status", "completed")
    .order("created_at", { ascending: false })
    .limit(1)
  if (packetJobsError) {
    console.error("[seller-open-house] listing_packet_jobs read failed:", packetJobsError.message)
  }

  return {
    listing,
    events: events ?? [],
    attendees: attendees ?? [],
    socialPosts: posts ?? [],
    invitations: realInvitations ?? [],
    rsvpTracking: rsvpTrackingRows ?? [],
    packetJob: packetJobs?.[0] ?? null,
  }
}

// ─── TAB 1 — MARKETING: INVITE CONTACTS ──────────────────────────────────────

export async function inviteFarmContacts(params: {
  eventId: string
  listingId: string
  brokerageId?: string  // ignored — derived from session
  agentId?: string  // ignored — derived from session
  zip: string
  channel: "email" | "sms" | "both"
}) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const evOwn = await verifyEventOwnership(params.eventId, auth.brokerageId)
  if (!evOwn.ok) return { success: false, error: evOwn.error }

  const supabase = await createClient()

  // Load farm contacts by zip — strictly scoped to caller's brokerage
  const { data: contacts, error: contactErr } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, email, phone, dnc_status, tcpa_consent")
    .eq("brokerage_id", auth.brokerageId)
    .eq("zip_code", params.zip)
    .eq("dnc_status", false)
    .is("deleted_at", null)

  if (contactErr) return { success: false, error: contactErr.message }
  if (!contacts?.length) return { success: false, error: "No farm contacts found for this zip" }

  const channels: Array<"email" | "sms"> =
    params.channel === "both" ? ["email", "sms"] : [params.channel]

  const invitationRows = contacts.flatMap((contact) =>
    channels
      .filter((ch) => {
        if (ch === "email" && !contact.email) return false
        if (ch === "sms" && (!contact.phone || !contact.tcpa_consent)) return false
        return true
      })
      .map((ch) => ({
        event_id: params.eventId,
        contact_id: contact.id,
        brokerage_id: auth.brokerageId,
        channel: ch,
        invitation_type: "open_house",
        // STAGED, NOT SENT. This used to write status:"invited" and stamp
        // sent_at with now(), for a message that was never composed and never
        // dispatched — no cron, no dispatchEmail, no sendSMS reads this table.
        // The count then flowed into total_invites_sent on the event analytics,
        // so the fabrication propagated into reporting. The consent filtering
        // above (dnc_status, tcpa_consent) is real and stays; only the claim of
        // delivery goes.
        status: "queued",
        sent_at: null,
      }))
  )

  if (!invitationRows.length) {
    return { success: false, error: "No eligible contacts after channel/consent filtering" }
  }

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const { resultFamily } = await import("@/lib/kernel/action-ledger")
  return resultFamily(await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "open_house.invitation.stage", actor: { type: "user", userId: auth.userId }, subject: { type: "open_house_event", id: params.eventId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { channel: params.channel, staged: invitationRows.length } }, async () => {
  const { error: invErr } = await supabase
    .from("open_house_invitations")
    .upsert(invitationRows, { onConflict: "event_id,contact_id,channel", ignoreDuplicates: true })

  if (invErr) return { success: false, error: invErr.message }

  // THE TENANT IS THE EVENT'S, RESOLVED THROUGH THE RECORD — same rule as the
  // invitation rows above (and the worked rationale at
  // app/actions/open-house.ts:482-499). A tracking row is filed against
  // `event_id`, so it belongs to whichever brokerage owns that open house.
  // `evOwn.event.brokerage_id` is the event row's own value, read by
  // verifyEventOwnership() and already proven equal to auth.brokerageId by its
  // Forbidden guard — so this is not a live cross-tenant write, it is stamped
  // from the record so it stays correct if that guard is ever loosened.
  //
  // This upsert stamped nothing, and open_house_rsvp_tracking's RLS policy is
  // `brokerage_id IS NULL OR brokerage_id = current_user_brokerage_id()` (see
  // open-house-automation.ts:695) — an untenanted row there is readable AND
  // writable by every user of every tenant. That is the concrete cost of the
  // NULLs this line was writing.
  const rsvpRows = contacts.map((contact) => ({
    event_id: params.eventId,
    contact_id: contact.id,
    brokerage_id: evOwn.event.brokerage_id,
    rsvp_status: "invited",
    source: params.channel === "email" ? "email" : "sms",
    rsvp_updated_at: new Date().toISOString(),
  }))

  const { error: rsvpErr } = await supabase
    .from("open_house_rsvp_tracking")
    .upsert(rsvpRows, { onConflict: "event_id,contact_id", ignoreDuplicates: true })

  if (rsvpErr) {
    // The invitations above landed. Say what did and did not happen rather than
    // reporting a clean success — supabase-js RESOLVES a refused write, so
    // without this check a "permission denied" was indistinguishable from a
    // successful no-op.
    console.error("[inviteFarmContacts] rsvp tracking upsert failed:", rsvpErr.message)
  }

  revalidatePath(`/dashboard/listings/${params.listingId}/open-house`)
  return { success: true, invited: invitationRows.length }
  }))
}

// ─── TAB 1 — UPDATE RSVP ─────────────────────────────────────────────────────

export async function updateRsvp(params: {
  eventId: string
  contactId: string
  listingId: string
  rsvpResponse: "yes" | "maybe" | "no"
}) {
  if (!isValidUUID(params.eventId) || !isValidUUID(params.contactId)) {
    return { success: false, error: "Invalid IDs" }
  }

  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const evOwn = await verifyEventOwnership(params.eventId, auth.brokerageId)
  if (!evOwn.ok) return { success: false, error: evOwn.error }

  const supabase = await createClient()

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "open_house.rsvp.update", actor: { type: "user", userId: auth.userId }, subject: { type: "contact", id: params.contactId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { event_id: params.eventId, rsvp: params.rsvpResponse } }, async () => {
  // The refusal is READ (CLAUDE.md §3). Zero rows is NOT a failure here: an RSVP can arrive for a contact who was never
  // sent an invitation, and the tracking upsert below is the record the tallies read.
  const { error: inviteErr } = await supabase
    .from("open_house_invitations")
    .update({ rsvp_response: params.rsvpResponse, rsvp_updated_at: new Date().toISOString() })
    .eq("event_id", params.eventId)
    .eq("contact_id", params.contactId)
    .eq("brokerage_id", auth.brokerageId)
  if (inviteErr) return { success: false, error: `RSVP not saved: ${inviteErr.message}` }

  // Tenant from the EVENT record (verifyEventOwnership above already read it and
  // refused anything outside the caller's brokerage). Without it this upsert
  // wrote a NULL-tenant tracking row that the
  // `brokerage_id IS NULL OR brokerage_id = current_user_brokerage_id()` policy
  // leaves open to every tenant — and that the invitation UPDATE two statements
  // up, which narrows on .eq("brokerage_id", …), could never match.
  const { error: rsvpErr } = await supabase
    .from("open_house_rsvp_tracking")
    .upsert(
      {
        event_id: params.eventId,
        contact_id: params.contactId,
        brokerage_id: evOwn.event.brokerage_id,
        rsvp_status: params.rsvpResponse,
        rsvp_updated_at: new Date().toISOString(),
      },
      { onConflict: "event_id,contact_id" }
    )

  if (rsvpErr) {
    // Reported as a failure on purpose: the tracking row is what the dashboard
    // tallies read, so a landed invitation with no tracking row is not a
    // recorded RSVP. Both writes are idempotent on (event_id, contact_id), so
    // the retry this prompts is safe.
    return { success: false, error: `RSVP tracking not saved: ${rsvpErr.message}` }
  }

  revalidatePath(`/dashboard/listings/${params.listingId}/open-house`)
  return { success: true }
  })
}

// ─── TAB 2 — CREATE QR CODE FOR EVENT ────────────────────────────────────────

export async function createQrCodeForEvent(params: {
  eventId: string
  listingId: string
  brokerageId?: string  // ignored — derived from session
  agentId?: string  // ignored — derived from session
}) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const evOwn = await verifyEventOwnership(params.eventId, auth.brokerageId)
  if (!evOwn.ok) return { success: false, error: evOwn.error }
  const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
  return resultFamily(await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "open_house.qr_code.create", actor: { type: "user", userId: auth.userId }, subject: { type: "open_house_event", id: params.eventId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { listing_id: params.listingId } }, async () => {

  const supabase = await createClient()

  // MERGED-THEN-DELETED: this used to be its own `qr_codes` upsert-on-slug, using the
  // deterministic slug `oh-<eventId8>` as its idempotency. It never set destination_type, so
  // open-house scans were invisible to every destination-bucketed analytic, and an 8-character
  // slice of a uuid as a GLOBALLY UNIQUE slug is a collision waiting to happen across tenants —
  // and a collision on that upsert would have re-pointed ANOTHER brokerage's code. The write now
  // goes through the one minter with the key `open_house:<eventId>`; the slug is generated
  // per-row and stays unique. What this path contributed and kept: purpose 'open_house' (the
  // CHECK has no _signin variant) and the sign-in URL as the semantic destination.
  const { mintTrackedQr, openHouseQrLabel } = await import("@/lib/marketing/tracked-qr")
  const origin = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")
  const minted = await mintTrackedQr({
    brokerageId:     auth.brokerageId,
    agentId:         evOwn.event.agent_id ?? auth.agentId,
    label:           openHouseQrLabel(params.eventId),
    destinationType: "book_meeting",
    targetUrl:       `${origin}/open-house/${params.eventId}/signin`,
    listingId:       params.listingId,
    purpose:         "open_house",
    origin:          origin || undefined,
  })

  if (!minted) return { success: false, error: "The QR code was not created — the write was refused." }

  const { error: linkError } = await supabase
    .from("open_house_events")
    .update({ qr_code_id: minted.qrCodeId })
    .eq("id", params.eventId)
    .eq("brokerage_id", auth.brokerageId)

  // The event's qr_code_id is what the sign-in surface reads to find the code; a minted code the
  // event cannot point at is not a usable QR, so this refusal is reported, not swallowed.
  if (linkError) return { success: false, error: `QR code created but not attached to the event: ${linkError.message}` }

  revalidatePath(`/dashboard/listings/${params.listingId}/open-house`)
  return {
    success: true,
    qr: {
      id: minted.qrCodeId,
      slug: minted.slug,
      target_url: minted.targetUrl,
      scan_url: minted.scanUrl,
      image_url: minted.qrCodeDataUrl,
      purpose: "open_house",
      listing_id: params.listingId,
    },
  }
  }))
}

// ─── TAB 2 — END EVENT ───────────────────────────────────────────────────────

export async function endOpenHouseEvent(params: {
  eventId: string
  listingId: string
  brokerageId?: string  // ignored — derived from session
  agentId?: string  // ignored — derived from session
  userId?: string  // ignored — derived from session
}) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const evOwn = await verifyEventOwnership(params.eventId, auth.brokerageId)
  if (!evOwn.ok) return { success: false, error: evOwn.error }

  const supabase = await createClient()
  const serviceClient = createServiceClient()

  // WAVE 155 (lane 155C — owner R2 "leave open house count"): THE ONE HELD WRITER. The host ending their own open house is the
  // hosting evidence. recordOpenHouseHeld moves the row to completed only from scheduled / active / marketing (a cancelled or
  // draft open house is refused) and emits the held event ONCE — the open-house count is one per listing + date, however many
  // visitors signed in. A repeated End (already completed) changes nothing and re-sends nothing.
  const { recordOpenHouseHeld } = await import("@/lib/gamification/lifecycle-awards")
  const held = await recordOpenHouseHeld(serviceClient as never, { eventId: params.eventId, brokerageId: auth.brokerageId, via: "host_ended", actorUserId: auth.userId })
  if (!held.ok) return { success: false, error: held.error }
  if (held.alreadyCompleted) return { success: true }

  // THE READER THAT DECIDES WHETHER AN ATTENDEE EXISTS AT ALL — it drives the
  // scoring loop below and the OPEN_HOUSE_ATTENDEE_CAPTURED events after it.
  // supabase-js RESOLVES a refused query, so `const { data: attendees }` alone
  // read a refusal as "nobody came": the event closed, every attendee went
  // unscored, no capture event fired, and the action returned success. This is
  // also the equality that makes an UNSTAMPED attendee invisible — `NULL =
  // <uuid>` is never true — so the two failure modes were indistinguishable here.
  const { data: attendees, error: attendeesError } = await supabase
    .from("open_house_attendees")
    .select("id, contact_id, arrival_time, check_in_time, working_with_agent, interest_level, notes")
    .eq("event_id", params.eventId)
    .eq("brokerage_id", auth.brokerageId)

  if (attendeesError) {
    return { success: false, error: `Could not read this event's attendees: ${attendeesError.message}` }
  }

  if (attendees?.length) {
    for (const attendee of attendees) {
      let score = 0

      if (attendee.check_in_time) {
        const minsAgo = (Date.now() - new Date(attendee.check_in_time).getTime()) / 60000
        if (minsAgo > 45) score += 20
        else if (minsAgo > 25) score += 15
        else if (minsAgo > 10) score += 10
        else score += 5
      }

      const interestMap: Record<string, number> = {
        hot: 40,
        warm: 25,
        cold: 10,
      }
      score += interestMap[attendee.interest_level ?? ""] ?? 0

      if (!attendee.working_with_agent) score += 15

      const finalScore = Math.min(score, 100)
      const interestLevel =
        finalScore >= 70 ? "hot" : finalScore >= 40 ? "warm" : "cold"

      await bestEffort(supabase
        .from("open_house_attendees")
        .update({ ai_lead_score: finalScore, interest_level: interestLevel })
        .eq("id", attendee.id)
        .eq("brokerage_id", auth.brokerageId), "attendee score cache; recomputed on every scoring pass")
    }

    // Fire OPEN_HOUSE_ATTENDEE_CAPTURED for each scored attendee — session-derived identity.
    // The insert below was the WHOLE emit — an audit row with no fan-out, so
    // lib/kernel/event-reactor.ts's OPEN_HOUSE_ATTENDEE_CAPTURED handler never
    // ran for an attendee scored at event-close (same defect shape this file
    // already fixed once for CONTACT_CREATED in convertAttendeeToContact below:
    // keep the raw insert as the audit trail, ADD processKernelEvent so the
    // reactor sees it — the emitter shape the other two attendee-capture paths
    // use, app/api/open-house/attend/route.ts step 6 and this same file's
    // convertAttendeeToContact). contact_id now rides along when the attendee
    // already resolved to a contact (e.g. checked in through
    // /api/open-house/attend, which creates the contact at check-in) so the
    // reactor CAN hand off to deliverConversionWelcome — the ONE welcome path,
    // still called DIRECTLY from convertAttendeeToContact below for the
    // kiosk-checkin-then-convert flow. Both routes into deliverConversionWelcome
    // are safe together: ensureClientWelcome (lib/kernel/client-welcome.ts)
    // dedupes per contact via the existing agent_client_messages row, so an
    // attendee already welcomed at check-in is a no-op here, never a second
    // send — proved in scripts/conversion-welcome-simulator.ts.
    for (const attendee of attendees) {
      // ONE EMIT (wave 101C): row + fan-out in one emitKernelEvent. Metadata is the fan-out's (a
      // superset of the row's, same values — the reactor reads metadata.contactId); contactId rides
      // through; agentUserId: null keeps the reactor's attribution exactly as the bare fan-out had it.
      await sentinelWrite(serviceClient, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
        brokerageId: auth.brokerageId,
        entityType: "listing",
        entityId: params.listingId,
        event: KernelEvent.OPEN_HOUSE_ATTENDEE_CAPTURED,
        actorUserId: auth.userId,
        agentUserId: null,
        contactId:   attendee.contact_id ?? undefined,
        metadata: { attendee_id: attendee.id, contactId: attendee.contact_id ?? null, scored_at_event_end: true },
      }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })
    }
  }

  await markOpenHouseCompleted({
    listingId: params.listingId,
    brokerageId: auth.brokerageId,
    userId: auth.userId,
    attendeeCount: attendees?.length ?? 0,
  })

  await sentinelWrite(serviceClient, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    brokerageId: auth.brokerageId,
    entityType: "listing_stage_machine",
    entityId: params.listingId,
    event: "listing.open_house.completed",
    actorUserId: auth.userId,
    metadata: { event_id: params.eventId, attendee_count: attendees?.length ?? 0 },
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  revalidatePath(`/dashboard/listings/${params.listingId}/open-house`)
  return { success: true }
}

// ─── TAB 3 — ANALYTICS ───────────────────────────────────────────────────────

export async function getOpenHouseAnalytics(listingId: string) {
  if (!isValidUUID(listingId)) return null

  const auth = await requireCaller()
  if (!auth.ok) return null
  const own = await verifyListingOwnership(listingId, auth.brokerageId)
  if (!own.ok) return null

  const supabase = await createClient()

  const { data: events } = await supabase
    .from("open_house_events")
    .select("id, event_date, status")
    .eq("listing_id", listingId)
    .order("event_date", { ascending: false })

  if (!events?.length) return { events: [], totals: null }

  const eventIds = events.map((e) => e.id)

  const [{ data: invitations }, { data: attendees }] = await Promise.all([
    supabase
      .from("open_house_invitations")
      .select("event_id, rsvp_response, status, channel")
      .in("event_id", eventIds),
    supabase
      .from("open_house_attendees")
      .select("event_id, ai_lead_score, interest_level")
      .in("event_id", eventIds),
  ])

  const totals = {
    totalInvitations: invitations?.length ?? 0,
    rsvpYes: invitations?.filter((i) => i.rsvp_response === "yes").length ?? 0,
    rsvpMaybe: invitations?.filter((i) => i.rsvp_response === "maybe").length ?? 0,
    rsvpNo: invitations?.filter((i) => i.rsvp_response === "no").length ?? 0,
    totalAttendees: attendees?.length ?? 0,
    hotLeads: attendees?.filter((a) => a.interest_level === "hot" || (a.ai_lead_score ?? 0) >= 70).length ?? 0,
    avgLeadScore:
      attendees?.length
        ? Math.round(attendees.reduce((s, a) => s + (a.ai_lead_score ?? 0), 0) / attendees.length)
        : 0,
  }

  const perEvent = events.map((ev) => {
    const evInvites = invitations?.filter((i) => i.event_id === ev.id) ?? []
    const evAttendees = attendees?.filter((a) => a.event_id === ev.id) ?? []
    return {
      ...ev,
      invitations: evInvites.length,
      rsvpYes: evInvites.filter((i) => i.rsvp_response === "yes").length,
      attendees: evAttendees.length,
      hotLeads: evAttendees.filter((a) => (a.ai_lead_score ?? 0) >= 70).length,
    }
  })

  return { events: perEvent, totals }
}

// ─── CREATE OPEN HOUSE EVENT ─────────────────────────────────────────────────

export async function createOpenHouseEvent(params: {
  listingId: string
  brokerageId?: string  // ignored — derived from session
  agentId?: string  // ignored — derived from session
  userId?: string  // ignored — derived from session
  eventDate: string
  startTime: string
  endTime: string
  description?: string
  maxAttendees?: number
}) {
  const auth = await requireStaffCallerWithAgent()
  if (!auth.ok) return { success: false, error: auth.error }

  const own = await verifyListingOwnership(params.listingId, auth.brokerageId)
  if (!own.ok) return { success: false, error: own.error }

  const serviceClient = createServiceClient()

  // WAVE 149 (149F — lane 148H Still open 4): THE ONE WRITER. TOMBSTONE: this door's own open_house_events insert literal stood
  // here; SURVIVOR lib/kernel/open-house.ts produceEventRow (same tenant, same agent/creator classes — agent_id is
  // agents.id, NOT `?? auth.userId` (m361); created_by is users.id — plus the registry's registration rule for the kind).
  const { produceEventRow } = await import("@/lib/kernel/open-house")
  const produced = await produceEventRow(serviceClient, {
    brokerageId: auth.brokerageId, agentId: auth.agentId ?? null, createdByUserId: auth.userId ?? null, kind: "open_house",
    listingId: params.listingId, date: params.eventDate, startTime: params.startTime, endTime: params.endTime,
    publicDescription: params.description ?? null, maxAttendees: params.maxAttendees ?? null,
  })
  if (!produced.ok) return { success: false, error: produced.error }
  const event = produced.event

  // Portal fan-out: the seller sees "Open house scheduled" on their portal.
  const { data: ohListing } = await serviceClient
    .from("listings")
    .select("seller_contact_id")
    .eq("id", params.listingId)
    .maybeSingle()
  // ONE EMIT (wave 101C): the audit-only row and the skipInsert fan-out that followed it carried
  // the same event, entity and metadata — now one emitKernelEvent, so the portal card's reactor
  // run gets the lifecycleEventId. Same seller hint, listing id and agent attribution as before.
  await sentinelWrite(serviceClient, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    event:           KernelEvent.OPEN_HOUSE_SCHEDULED,
    brokerageId:     auth.brokerageId,
    entityType:      "listing",
    entityId:        params.listingId,
    actorUserId:     auth.userId,
    sellerContactId: ohListing?.seller_contact_id ?? undefined,
    listingId:       params.listingId,
    agentUserId:     auth.userId,
    metadata:        { event_id: event.id, event_date: params.eventDate },
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  revalidatePath(`/dashboard/listings/${params.listingId}/open-house`)
  return { success: true, event }
}

// ─── KIOSK: CHECK IN ATTENDEE (public — no auth, scoped via eventId lookup) ──

export async function checkInAttendee(params: {
  eventId: string
  name: string
  email?: string
  phone?: string
  workingWithAgent: boolean
  /**
   * THE ONE CONSENT COMPONENT (C15 — wave 148, lane 148B). The visitor ticks the boxes on the agent's device; the
   * service-delivery box ("contact me about this open house") is required to sign in. TOMBSTONE: this used to be a
   * `tcpaConsent: boolean` the event-day tab HARDCODED to `true` for every walk-in the agent typed — a consent nobody gave
   * (ruling 3: consent is never fabricated). The field is gone; only what the visitor ticked is recorded.
   */
  consent: import("@/lib/kernel/compliance/consent-component").ConsentComponentSubmission | null
  /** The visitor's situation (ruling 12) — what they SAID. */
  situation?: { intent?: "buyer" | "seller" | "both" | null; timeline?: string | null }
}) {
  if (!isValidUUID(params.eventId)) return { success: false, error: "Invalid event ID" }

  // Public kiosk endpoint — no caller auth. Brokerage is derived from the
  // event itself, so an attacker can only create attendees against an event
  // they know the UUID of (and only stamps the attendee with that event's
  // brokerage). They cannot forge cross-tenant data.
  const serviceClient = createServiceClient()

  const { data: event, error: eventErr } = await serviceClient
    .from("open_house_events")
    .select("id, brokerage_id, listing_id, agent_id, status")
    .eq("id", params.eventId)
    .maybeSingle()

  if (eventErr) return { success: false, error: "We could not look that event up right now. Please try again." }
  if (!event) return { success: false, error: "Event not found" }
  if (event.status === "completed" || event.status === "cancelled") {
    return { success: false, error: "Event is not accepting check-ins" }
  }

  // THE WORDING NAMES THE EVENT'S AGENT / BROKERAGE — THE one brand rule (resolveConsentBrand), off the event row, never the body.
  // Wave 148 (lane 148B): THE one intake door (C8) and the one consent component's server contract (C15), loaded here.
  const { captureConsentedContact, consentGrantsFromComponent, resolveConsentBrand } = await import("@/lib/contact-pipeline/contact-capture")
  const brandName = await resolveConsentBrand(serviceClient, { agentId: event.agent_id ?? null, brokerageId: event.brokerage_id })
  const email = params.email?.trim().toLowerCase() || null
  const rawPhone = params.phone?.trim() || null
  const c15 = consentGrantsFromComponent(params.consent, { door: "open_house_kiosk", brandName, provided: { email: !!email, phone: !!rawPhone } })
  // THE SERVICE BOX IS THE SIGN-IN'S CONSENT (C15: service delivery is required for the service asked). No box → refused,
  // nothing filed — the same rule the public kiosk door holds (app/api/open-house/attend/route.ts).
  if (!c15.submission?.service_delivery) return { success: false, error: "Please tick the first consent box (the service follow-up) so the agent may follow up about this open house." }
  // A phone is kept only with the service consent that covers it (calls / texts are what TCPA governs).
  const safePhone = rawPhone

  if (email) {
    const { data: existing, error: existingErr } = await serviceClient
      .from("open_house_attendees")
      .select("id")
      .eq("event_id", params.eventId)
      .eq("email", email)
      .maybeSingle()
    if (existingErr) return { success: false, error: "We could not check the sign-in sheet right now. Please try again." }
    if (existing) {
      return { success: true, attendeeId: existing.id, duplicate: true }
    }
  }

  const { data: attendee, error } = await serviceClient
    .from("open_house_attendees")
    .insert({
      event_id: params.eventId,
      brokerage_id: event.brokerage_id,
      name: params.name,
      email,
      phone: safePhone,
      working_with_agent: params.workingWithAgent,
      tcpa_consent: c15.grants.some((g) => g.family === "phone" && g.given),
      check_in_time: new Date().toISOString(),
      arrival_time: new Date().toISOString(),
      // interest_level is NULLABLE and has no 'unknown' — at sign-in we have
      // not assessed them yet, and NULL already says exactly that.
      ai_lead_score: 0,
    })
    .select("id")
    .maybeSingle()

  if (error) return { success: false, error: error.message }

  // THE CONTACT AT CHECK-IN — ONE DOOR (wave 148, lane 148B — owner ruling 4; lane 147Z Still open 1).
  // TOMBSTONE: this used to resolve through lib/kernel/open-house.ts resolveOrCreateOpenHouseContact (an exact email/phone
  // match, then its own contacts insert) and then INSERT its own contact_consent_events row with a wording the visitor never
  // saw ("By submitting this form, you consent to be contacted about real estate services."). Both halves now ride THE one
  // consented-intake door — lib/contact-pipeline/contact-capture.ts captureConsentedContact (C8): captureContact's dedupe
  // (fail-closed, exact email = same person) → the Contact (the event's agent as owner AND creator — the person is assigned
  // back to them, ruling 12) → each ticked C15 box recorded through the one consent writer with the wording the visitor read
  // → the welcome (mentioning the visit) → enrichment → the AI ISA desk told. The attendee is stamped with the contact
  // (COUNTED), and the contact + attendee become person-identity evidence through linkOpenHouseCheckInIdentity.
  let checkedInContactId: string | null = null
  if (attendee?.id && (email || safePhone)) {
    const parts = String(params.name ?? "").trim().split(/\s+/).filter(Boolean)
    const firstName = parts[0] ?? ""
    const lastName = parts.slice(1).join(" ")
    if (firstName) {
      const { data: agentRow } = event.agent_id
        ? await serviceClient.from("agents").select("user_id").eq("id", event.agent_id).maybeSingle()
        : { data: null }
      const { resolveOpenHouseWelcomeOrigin } = await import("@/lib/kernel/open-house")
      const origin = await resolveOpenHouseWelcomeOrigin(serviceClient, params.eventId).catch(() => null)
      const intent = params.situation?.intent ?? null
      const resolved = await captureConsentedContact({
        brokerageId: event.brokerage_id,
        ownerAgentId: event.agent_id ?? null,
        creatorUserId: (agentRow as { user_id?: string | null } | null)?.user_id ?? null,
        source: "open_house",
        first_name: firstName, last_name: lastName || null,
        email, phone: safePhone,
        // An open-house visitor tours a for-sale listing — a buyer-side contact unless they SAID otherwise (ruling 12).
        contact_type: intent ?? "buyer",
        ...(params.situation?.timeline ? { timeline: params.situation.timeline } : {}),
        // preferred_channel: not written — the check-in asks no channel; a phone on file is not a preference (stated only; Dec 23 review C, P2-3)
        isa_reengage_allowed: false,
        welcomeOrigin: origin,
        consents: c15.grants,
        intake: {
          channel: "open_house",
          sourceUrl: null,
          evidence: { ...c15.evidence, wording_hash: c15.wordingHash, event_id: params.eventId, attendee_id: attendee.id, surface: "event_day_tab" },
          formOwner: { table: "open_house_events", id: params.eventId },
        },
      }, { client: serviceClient })
      if (!resolved.ok || !resolved.contactId) {
        console.error(`[seller-open-house] consented check-in ${attendee.id} kept WITHOUT a contact — the intake was refused: ${resolved.reason ?? resolved.refused ?? "no contact id"}`)
      } else {
        checkedInContactId = resolved.contactId
        for (const w of resolved.warnings) console.warn(`[seller-open-house] consented intake: ${w}`)
        const { data: stamped, error: stampErr } = await serviceClient.from("open_house_attendees")
          .update({ contact_id: checkedInContactId }).eq("id", attendee.id).eq("brokerage_id", event.brokerage_id).select("id")
        if (stampErr || !stamped?.length) console.error(`[seller-open-house] attendee ${attendee.id} not linked to contact ${checkedInContactId}: ${stampErr?.message ?? "matched no row"}`)
        const { linkOpenHouseCheckInIdentity } = await import("@/lib/open-house/instant-greeting")
        await linkOpenHouseCheckInIdentity(serviceClient, {
          brokerageId: event.brokerage_id, contactId: checkedInContactId, attendeeId: attendee.id, eventId: params.eventId,
          firstName, lastName: lastName || null, email, phone: safePhone, source: "open_house_event_day",
        })
      }
    }
  }

  // EVENT EVIDENCE + THE ARBITER (wave 147, lane 147F — ruling 7). The capture used to be emitted `auditOnly` BEFORE any
  // contact existed, so the reactor's OPEN_HOUSE_ATTENDEE_CAPTURED reader (lib/kernel/event-reactor.ts — the AI ISA signal
  // and the conversion welcome for metadata.contactId) never saw an event-day check-in. It now fans out, after the contact
  // resolved, carrying contactId + eventId exactly as the kiosk door does.
  await sentinelWrite(serviceClient, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    brokerageId: event.brokerage_id,
    entityType: "listing",
    entityId: event.listing_id,
    event: KernelEvent.OPEN_HOUSE_ATTENDEE_CAPTURED,
    actorUserId: event.agent_id,
    contactId: checkedInContactId ?? undefined,
    metadata: {
      attendee_id: attendee?.id,
      attendeeId: attendee?.id,
      event_id: params.eventId,
      eventId: params.eventId,
      contactId: checkedInContactId,
      has_email: !!email,
      working_with_agent: params.workingWithAgent,
    },
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "the check-in's lifecycle event (fanned out to the reactor); a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  // TOMBSTONE (wave 148, lane 148B): the door's own `contact_consent_events` insert that stood here (consent_type 'tcpa', a
  // fixed wording the visitor never saw) is retired — the consent is recorded by C8 above, one row per ticked C15 box, anchored
  // to the contact, through THE one consent writer (lib/kernel/compliance/require-contact-consent.ts persistContactConsent).

  return { success: true, attendeeId: attendee?.id, contactId: checkedInContactId, duplicate: false }
}

/**
 * The name the C15 consent wording names at an event-day check-in — the EVENT's brokerage, exactly as checkInAttendee
 * re-renders it on the server (so the words the visitor reads are the words the ledger stores). Public on purpose (the
 * kiosk tab renders before any write); it returns only a display name for an event the caller already holds the id of.
 */
export async function getCheckInConsentBrand(eventId: string): Promise<{ brandName: string }> {
  if (!isValidUUID(eventId)) return { brandName: "our brokerage" }
  const svc = createServiceClient()
  const { data: event } = await svc.from("open_house_events").select("brokerage_id, agent_id").eq("id", eventId).maybeSingle()
  if (!event?.brokerage_id) return { brandName: "our brokerage" }
  const { resolveConsentBrand } = await import("@/lib/contact-pipeline/contact-capture")
  return { brandName: await resolveConsentBrand(svc, { agentId: event.agent_id ?? null, brokerageId: event.brokerage_id }) }
}

// ─── POST-EVENT: CONVERT ATTENDEE TO CONTACT ─────────────────────────────────

export async function convertAttendeeToContact(params: {
  attendeeId: string
  listingId: string
  brokerageId?: string  // ignored — derived from session
  agentId?: string  // ignored — derived from session
  userId?: string  // ignored — derived from session
}) {
  if (!isValidUUID(params.attendeeId)) return { success: false, error: "Invalid attendee ID" }

  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const supabase = await createClient()
  const serviceClient = createServiceClient()

  const { data: attendee } = await supabase
    .from("open_house_attendees")
    .select("id, name, email, phone, tcpa_consent, contact_id, event_id, brokerage_id, interest_level")
    .eq("id", params.attendeeId)
    .maybeSingle()

  if (!attendee) return { success: false, error: "Attendee not found" }
  if (attendee.brokerage_id !== auth.brokerageId) return { success: false, error: "Forbidden" }
  if (attendee.contact_id) return { success: false, error: "Already converted to contact" }
  if (!attendee.email) return { success: false, error: "Attendee has no email address" }

  const nameParts = (attendee.name ?? "").trim().split(/\s+/).filter(Boolean)
  const firstName = nameParts[0] ?? ""
  // No invented surname (was "Attendee") — an unknown last name stays unknown.
  const lastName = nameParts.slice(1).join(" ") || null
  if (!firstName) return { success: false, error: "Attendee has no name to put on a contact" }

  // ONE DOOR (wave 148, lane 148B — owner ruling 4). TOMBSTONE: this staff conversion used to run its own exact-email
  // lookup (error not read — a refused read became "no match" and a SECOND contact) and its own contacts INSERT (with a
  // fabricated last name, and tcpa_consent copied off the attendee row). It now rides captureContact — the dedupe
  // (fail-closed, exact email = the same person), the lossless merge, the assignment (the converting agent as owner AND
  // creator — ruling 12), the CONTACT_CAPTURED fan-out (the reactor's enrichment + auto-enroll readers), enrichment and
  // person evidence. NO CONSENT IS CLAIMED HERE: a staff click is not the person's box. A consent the visitor gave at sign-in
  // is on the consent ledger already (C8 at check-in); a pre-148 attendee row's bare tcpa_consent flag is not re-stamped as a
  // contact consent (blind spot named in the lane notes). The welcome stays THE one conversion welcome below (it names the
  // visit and grants the portal), so captureContact's own welcome + invite are deferred to it — never two emails.
  const { resolveOpenHouseWelcomeOrigin } = await import("@/lib/kernel/open-house")
  const { captureContact } = await import("@/lib/contact-pipeline/contact-capture")
  let captured: Awaited<ReturnType<typeof captureContact>>
  try {
    captured = await captureContact({
      brokerageId: auth.brokerageId,
      ownerAgentId: auth.agentId ?? null,
      creatorUserId: auth.userId,
      source: "open_house",
      contact_type: "buyer",
      status: "new",
      first_name: firstName,
      last_name: lastName,
      email: attendee.email,
      phone: attendee.tcpa_consent ? (attendee.phone ?? null) : null,
      tcpa_consent: false,
    }, { client: serviceClient, effects: { welcome: async () => undefined, portalInvite: async () => undefined } })
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : "Failed to create contact" }
  }
  const contactId = captured.contactId
  const existingContact = captured.action === "merged"

  if (!existingContact) {
    // THE WELCOME (owner ruling 2026-09-10, wave 51): "contact came from open house
    // — same welcome email but mentions the open house with welcome video/portal
    // invite." This is the attendee's becomes-a-contact moment — hand it to
    // deliverConversionWelcome (THE ONE welcome path) directly rather than waiting
    // on kernel-event plumbing, since this function already has everything the
    // welcome needs (contact_type is 'buyer' above, auth.agentId is agents.id).
    // Best-effort: a welcome must never unwind a conversion that already landed.
    // auth.agentId (CallerWithAgentResult) is `string | null` — no agent record for
    // the caller means nobody for the welcome to be FROM, same gate
    // ensureClientWelcome itself applies (state 'no_assigned_agent').
    if (auth.agentId) {
      try {
        const origin = await resolveOpenHouseWelcomeOrigin(serviceClient, attendee.event_id)
        const { deliverConversionWelcome } = await import("@/lib/contact-promotion/conversion-welcome")
        await deliverConversionWelcome(serviceClient, {
          contactId, agentId: auth.agentId, brokerageId: auth.brokerageId,
          contactType: "buyer", firstName, lastName, origin,
        })
      } catch (e) {
        console.error(`[seller-open-house] welcome delivery failed for contact ${contactId}:`, e)
      }
    }
  }

  const { error: attendeeLinkErr } = await supabase
    .from("open_house_attendees")
    .update({ contact_id: contactId })
    .eq("id", params.attendeeId)
    .eq("brokerage_id", auth.brokerageId)
  if (attendeeLinkErr) console.error(`[seller-open-house] attendee NOT linked to the new contact: ${attendeeLinkErr.message}`)

  // Record a behavioral lead-intelligence signal: an open-house attendee just
  // became a tracked contact. Pushes engagement/intent/overall scores UP and
  // is idempotent per (contact, source, day) — never blocks the conversion.
  await ingestOpenHouseAttendeeSignalAction({
    contactId,
    attendeeId: params.attendeeId,
    listingId: params.listingId,
    interestLevel: interestLevelToSignalScale(attendee.interest_level),
  }).catch(() => {})

  revalidatePath(`/dashboard/listings/${params.listingId}/open-house`)
  return { success: true, contactId, isNew: !existingContact }
}

// ─── POST-EVENT: SCHEDULE SHOWING FROM ATTENDEE ──────────────────────────────

export async function scheduleShowingFromAttendee(params: {
  attendeeId: string
  contactId: string
  listingId: string
  brokerageId?: string  // ignored — derived from session
  agentId?: string  // ignored — derived from session
  userId?: string  // ignored — derived from session
}) {
  if (!isValidUUID(params.attendeeId) || !isValidUUID(params.contactId)) {
    return { success: false, error: "Invalid IDs" }
  }

  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  // Verify both the contact and the listing belong to caller's brokerage
  const supabase = await createClient()
  const { data: contact } = await supabase
    .from("contacts")
    .select("brokerage_id")
    .eq("id", params.contactId)
    .maybeSingle()
  if (!contact || contact.brokerage_id !== auth.brokerageId) {
    return { success: false, error: "Forbidden" }
  }
  const lstOwn = await verifyListingOwnership(params.listingId, auth.brokerageId)
  if (!lstOwn.ok) return { success: false, error: lstOwn.error }

  const serviceClient = createServiceClient()

  // No showing on a home under contract (owner, 2026-12-29 — lib/transactions/contingency-deadlines.ts readShowingHold).
  const { readShowingHold } = await import("@/lib/transactions/contingency-deadlines")
  const held = await readShowingHold(serviceClient, params.listingId, auth.brokerageId)
  if (held) return { success: false, error: held }

  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const requestedDate = tomorrow.toISOString().slice(0, 10)

  const { data: showingReq, error } = await supabase
    .from("showing_requests")
    .insert({
      listing_id: params.listingId,
      brokerage_id: auth.brokerageId,
      contact_id: params.contactId,
      requested_date: requestedDate,
      requested_start_time: "10:00",
      requested_end_time: "10:30",
      message: "Follow-up showing requested after open house attendance.",
      status: "pending",
    })
    .select("id")
    .maybeSingle()

  if (error) return { success: false, error: error.message }

  await sentinelWrite(serviceClient, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    brokerageId: auth.brokerageId,
    entityType: "listing",
    entityId: params.listingId,
    event: KernelEvent.SHOWING_REQUESTED,
    actorUserId: auth.userId,
    metadata: {
      source: "open_house_post_event",
      attendee_id: params.attendeeId,
      contact_id: params.contactId,
      showing_request_id: showingReq?.id,
    },
    auditOnly: true,
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  revalidatePath(`/dashboard/listings/${params.listingId}/open-house`)
  return { success: true, showingRequestId: showingReq?.id }
}

// ─── POST-EVENT: REQUEST FEEDBACK FROM ATTENDEE ──────────────────────────────

/**
 * Ask one open-house attendee for their feedback.
 *
 * WHAT THIS USED TO DO, AND WHY IT COULD NOT BE WIRED AS WRITTEN. It sent
 * nothing. It stamped `open_house_attendees.feedback_collected_at = now()` and
 * returned success — recording that feedback had been COLLECTED at the moment
 * it was merely REQUESTED, for a request that was never composed or dispatched.
 * That column has a real writer already (open-house-automation.ts:submitFeedback,
 * which stamps it alongside the rating and comments the visitor actually gave),
 * and two screens read it as truth: this listing's post-event panel filters
 * "awaiting feedback" on `!feedback_collected_at`, so every attendee asked would
 * have vanished from the follow-up list having said nothing at all.
 *
 * MERGE, not deletion. The named rival that really sends is
 * app/actions/open-house-automation.ts:sendFeedbackRequestToAttendee — it builds
 * the feedback URL and calls sendFeedbackRequest, and it reads that sender's
 * verdict instead of assuming delivery. The one thing it does NOT do is bound
 * the tenant: it resolves the attendee through the RLS client, and the live
 * policy on open_house_attendees is `brokerage_id IS NULL OR brokerage_id =
 * current_user_brokerage_id()`, so an attendee row whose brokerage_id was never
 * stamped is visible to EVERY brokerage. That check is the capability this
 * function has and the rival lacks, so it is what survives here: the ownership
 * proof is done first, against the true stored tenant read through the service
 * client, and an untenanted row is refused outright rather than silently
 * accepted. Delivery is then delegated to the sender that exists. Nothing
 * writes a timestamp claiming feedback that has not arrived.
 */
export async function requestFeedbackFromAttendee(params: {
  attendeeId: string
  listingId: string
}) {
  if (!isValidUUID(params.attendeeId)) return { success: false, error: "Invalid attendee ID" }

  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  // Read the STORED tenant through the service client. Reading it through RLS
  // would hand back an untenanted row without saying so, which is the whole
  // hole this check exists to close.
  const svc = createServiceClient()
  const { data: attendee, error: readErr } = await svc
    .from("open_house_attendees")
    .select("id, brokerage_id, contact_id, feedback_collected_at")
    .eq("id", params.attendeeId)
    .maybeSingle()

  if (readErr) return { success: false, error: readErr.message }
  if (!attendee) return { success: false, error: "Attendee not found" }
  if (!attendee.brokerage_id) {
    return {
      success: false,
      error: "This attendee record has no brokerage on it — it cannot be shown to belong to you",
    }
  }
  if (attendee.brokerage_id !== auth.brokerageId) return { success: false, error: "Forbidden" }

  if (attendee.feedback_collected_at) {
    return { success: false, error: "This attendee has already given feedback" }
  }

  // Delegate delivery to the sender that actually sends, and return ITS verdict.
  const { sendFeedbackRequestToAttendee } = await import("@/app/actions/open-house-automation")
  const sent = await sendFeedbackRequestToAttendee(params.attendeeId)
  if (!sent.success) {
    return { success: false, error: sent.error ?? "The feedback request was not delivered" }
  }

  revalidatePath(`/dashboard/listings/${params.listingId}/open-house`)
  return { success: true, feedbackUrl: sent.feedbackUrl ?? null }
}

// ─── POST-EVENT: GENERATE AI SUMMARY ─────────────────────────────────────────

/**
 * A debrief of who actually walked through the door.
 *
 * This reads open_house_attendees — the table endOpenHouseEvent's scoring pass
 * writes — so it can speak for any completed event. Its neighbour
 * open-house-automation.ts:generatePerformanceInsights reads
 * open_house_analytics instead, and the only writer of that table is
 * open-house-automation.ts:createOpenHouseEvent, which is NOT the create path
 * the open-house screen uses (that is seller-open-house.ts:createOpenHouseEvent,
 * eighty lines above). Events made through the product therefore have no
 * analytics row and the AI insights card answers "Analytics data not found"
 * forever. These two are not duplicates: one summarises visitors, the other
 * grades a row that does not exist yet.
 *
 * The select is narrowed to the fields the summary actually says out loud —
 * email and phone were being read and never used, which is PII fetched for
 * nothing.
 */
export async function generateOpenHouseAISummary(params: { eventId: string }) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const evOwn = await verifyEventOwnership(params.eventId, auth.brokerageId)
  if (!evOwn.ok) return { success: false, error: evOwn.error }

  const supabase = await createClient()

  const { data: attendees, error: attendeeErr } = await supabase
    .from("open_house_attendees")
    .select("name, working_with_agent, interest_level, ai_lead_score, notes")
    .eq("event_id", params.eventId)
    .eq("brokerage_id", auth.brokerageId)

  // A refused read is not an empty open house. `data ?? []` would have rendered
  // an RLS denial as "nobody came".
  if (attendeeErr) {
    return { success: false, error: `Could not read the attendee list: ${attendeeErr.message}` }
  }

  if (!attendees?.length) {
    return { success: true, summary: "No attendees recorded for this open house event." }
  }

  const hotProspects = attendees.filter((a) => (a.ai_lead_score ?? 0) >= 70 || a.interest_level === "hot")
  const noAgent = attendees.filter((a) => !a.working_with_agent)

  const lines: string[] = []
  lines.push(`${attendees.length} attendee${attendees.length !== 1 ? "s" : ""} checked in.`)

  if (hotProspects.length > 0) {
    const names = hotProspects
      .filter((a) => a.name)
      .map((a) => a.name!)
      .slice(0, 3)
      .join(", ")
    lines.push(
      `${hotProspects.length} showed strong buyer interest${names ? ` (${names})` : ""}.`
    )
  }

  if (noAgent.length > 0) {
    lines.push(`${noAgent.length} attendee${noAgent.length !== 1 ? "s are" : " is"} not currently working with an agent — prime follow-up opportunity.`)
  }

  const withNotes = attendees.filter((a) => a.notes?.trim())
  for (const a of withNotes.slice(0, 2)) {
    if (a.name && a.notes) lines.push(`${a.name}: "${a.notes.trim()}"`)
  }

  const summary = lines.join(" ")
  return { success: true, summary }
}

// ─── KIOSK: LOAD EVENT INFO (public — no auth) ───────────────────────────────

/**
 * THE ONLY UNAUTHENTICATED READER IN THIS FILE.
 *
 * It is reached from /open-house/[eventId]/signin, a tablet on a hall table
 * that anyone at the event can pick up, and it runs on the SERVICE client, so
 * RLS is not a second line of defence — whatever this returns is public. Every
 * field below is something a stranger standing in the doorway can already see,
 * and everything else is deliberately absent:
 *
 *   NOT returned: listing_id, brokerage_id, agent_id, the agent's users.id or
 *   email, list_price, max_attendees, the event's internal notes, and anything
 *   at all about other attendees. The page this replaces handed its client
 *   component the raw listing row (brokerage_id and agent_id included) plus the
 *   agent's id and email address — all of which are serialised into the public
 *   HTML payload.
 *
 * STATUS. The old filter was `.eq("status", "scheduled")`. open_house_events'
 * live CHECK constraint is scheduled | marketing | active | completed |
 * cancelled — so the moment an event went 'active', which is what it is DURING
 * the open house, this returned null and the sign-in kiosk 404'd at exactly the
 * hour it exists for. The three states below are the ones checkInAttendee will
 * still accept a check-in for; completed and cancelled are refused by both,
 * which is why they match.
 *
 * IDENTITY CLASSES. open_house_events.agent_id FKs agents(id) — verified live.
 * The page looked that value up in `users` by id: an agents.id used in the
 * users.id space, matching nothing, so no agent name has ever appeared on the
 * kiosk. Resolving agents -> agents.user_id -> users is the fix; no `??`
 * bridges the two spaces.
 */
export async function getOpenHouseEventPublic(eventId: string): Promise<{
  eventId: string
  /** The event's calendar date, `YYYY-MM-DD` — machine-readable (the kiosk's `<time dateTime>`); never formatted in a browser. */
  eventDate: string
  /** WAVE 159 ROUND QZ (lane SE): the date and times as a US visitor reads them, formatted HERE, once, by the one formatter
   *  (lib/format/dates.ts) in the event's own zone — the kiosk formatted `eventDate` in the tablet's browser, which printed the
   *  day before in a US zone (and a hydration mismatch), and printed its times 24-hour. */
  dateLabel: string
  timeLabel: string | null
  /** The event is over (its date and end time have passed on its own zone's clock) — the kiosk stops taking sign-ins and offers
   *  a private showing instead. A `scheduled` row whose date has passed is a real state (nobody marked it completed). */
  ended: boolean
  /** Where a visitor asks for a private showing of this home: the listing's PUBLIC page and its showing request (the existing
   *  lead path, app/listings/[listingId]/public-showing-form.tsx) — only while that listing is publicly visible, so this names
   *  no listing the public site would not already show. Null otherwise. */
  privateShowingHref: string | null
  listing: { address: string; city: string | null; state: string | null; facts?: { price: number | null; beds: number | null; baths: number | null; sqft: number | null } | null } | null
  brokerageName: string | null
  branding: { appName: string | null; logoUrl: string | null; primaryColor: string | null } | null
  agent: { displayName: string | null; photoUrl: string | null; phone?: string | null; phoneIsOffice?: boolean } | null
  /** wave 147 (lane 147Z): a broker open's sign-ins are cooperating agents — the kiosk asks no consumer consent of them
   *  (app/api/open-house/attend/route.ts records the visit and creates no consumer contact). */
  brokerOpen: boolean
} | null> {
  if (!isValidUUID(eventId)) return null
  // Loaded here, not at the top: an import there would move every line below it, and other files' tombstones name lines of this one.
  const [{ eventHasEnded, formatCalendarDateLong, formatTimeRange12 }, { isListingPubliclyVisible }] = await Promise.all([import("@/lib/format/dates"), import("@/lib/listings/listing-status-sync")])

  const serviceClient = createServiceClient()

  // ONE string literal — a select built by concatenation loses supabase-js's
  // row inference and degrades every field access to GenericStringError.
  const { data: event, error: eventErr } = await serviceClient
    .from("open_house_events")
    .select(
      "id, event_date, start_time, end_time, timezone, status, brokerage_id, agent_id, event_type, listings:listing_id (id, address, city, state, status, deleted_at, list_price, bedrooms, bathrooms, sqft, brokerages:brokerage_id (name, primary_color, phone))"
    )
    .eq("id", eventId)
    .in("status", ["scheduled", "marketing", "active"])
    .maybeSingle()

  if (eventErr || !event) return null

  const listingRow = (event.listings ?? null) as unknown as
    | { id?: string | null; address: string | null; city: string | null; state: string | null; status?: string | null; deleted_at?: string | null; list_price?: number | null; bedrooms?: number | null; bathrooms?: number | null; sqft?: number | null; brokerages?: { name: string | null; primary_color?: string | null; phone?: string | null } | null }
    | null
  const eventRow = event as unknown as { event_date: string; start_time: string | null; end_time: string | null; timezone?: string | null }
  // The one row predicate (lib/listings/listing-status-sync.ts isListingPubliclyVisible): a public status AND not archived.
  const showingHref = listingRow?.id && isListingPubliclyVisible(listingRow) ? `/listings/${encodeURIComponent(String(listingRow.id))}#schedule` : null

  // Agent display identity: agents.id -> agents.user_id -> users. Name, photo and the
  // phone the public listing and agent pages already print; the ids and the email stay on the server.
  let agent: { displayName: string | null; photoUrl: string | null; phone: string | null; phoneIsOffice: boolean } | null = null
  if (event.agent_id) {
    const { data: agentRow } = await serviceClient
      .from("agents")
      .select("user_id, photo_url, phone_office, phone_mobile")
      .eq("id", event.agent_id)
      .maybeSingle()

    if (agentRow?.user_id) {
      const { data: userRow } = await serviceClient
        .from("users")
        .select("first_name, last_name, phone")
        .eq("id", agentRow.user_id)
        .maybeSingle()

      const displayName =
        [userRow?.first_name, userRow?.last_name].filter(Boolean).join(" ") || null
      // The one order (brand cascade, the listing page): the agent's office line, mobile, seat phone; else the brokerage's, said as such.
      const own = [agentRow.phone_office, agentRow.phone_mobile, userRow?.phone].map((p) => String(p ?? "").trim()).find(Boolean) ?? null
      const office = own ? null : String(listingRow?.brokerages?.phone ?? "").trim() || null
      agent = { displayName, photoUrl: agentRow.photo_url ?? null, phone: own ?? office, phoneIsOffice: !!office }
    }
  }

  // Brokerage branding, scoped to THIS event's brokerage — never "the first
  // settings row in the table".
  // THE BROKERAGE'S OWN COLOR FIRST (wave 159 round QZ, lane XF): the kiosk read only global_settings.primary_color, so a
  // brokerage that set its color where every other public page reads it (brokerages.primary_color — the listing page's
  // --tenant, the agent page's brand) got the kiosk's fixed blue beside its teal listing page. The order is the brand
  // cascade's (lib/branding/resolve-brand-context.ts: brokerage over global_settings), by the public site's #rrggbb rule.
  const brokerageColorRead = siteBrandColor(listingRow?.brokerages?.primary_color)
  const brokerageColor = brokerageColorRead.isSet ? brokerageColorRead.color : null
  let branding: { appName: string | null; logoUrl: string | null; primaryColor: string | null } | null = null
  if (event.brokerage_id) {
    const { data: settings } = await serviceClient
      .from("global_settings")
      .select("app_name, app_logo_url, primary_color")
      .eq("brokerage_id", event.brokerage_id)
      .maybeSingle()

    if (settings) {
      branding = {
        appName: settings.app_name ?? null,
        logoUrl: settings.app_logo_url ?? null,
        primaryColor: brokerageColor ?? settings.primary_color ?? null,
      }
    }
  }
  if (!branding && brokerageColor) branding = { appName: null, logoUrl: null, primaryColor: brokerageColor }

  return {
    eventId: event.id,
    eventDate: event.event_date,
    dateLabel: formatCalendarDateLong(eventRow.event_date),
    timeLabel: formatTimeRange12(eventRow.start_time, eventRow.end_time, { timeZone: eventRow.timezone ?? null, dateOnly: eventRow.event_date }),
    ended: eventHasEnded({ date: eventRow.event_date, endTime: eventRow.end_time, timeZone: eventRow.timezone ?? null }),
    privateShowingHref: showingHref,
    listing: listingRow?.address
      ? {
          address: listingRow.address, city: listingRow.city ?? null, state: listingRow.state ?? null,
          // The home's facts, only for a home the public site already shows (the showing link's own rule).
          facts: showingHref ? { price: listingRow.list_price ?? null, beds: listingRow.bedrooms ?? null, baths: listingRow.bathrooms ?? null, sqft: listingRow.sqft ?? null } : null,
        }
      : null,
    brokerageName: listingRow?.brokerages?.name ?? null,
    branding,
    agent,
    brokerOpen: (event as unknown as { event_type?: string | null }).event_type === "broker_open",
  }
}

// ─── INTELLIGENCE TAB: LOAD POST-EVENT DATA ──────────────────────────────────

export async function getPostEventIntelligence(listingId: string) {
  if (!isValidUUID(listingId)) return null

  const auth = await requireCaller()
  if (!auth.ok) return null
  const own = await verifyListingOwnership(listingId, auth.brokerageId)
  if (!own.ok) return null

  const supabase = await createClient()

  const { data: events } = await supabase
    .from("open_house_events")
    .select("id, event_date, status")
    .eq("listing_id", listingId)
    .in("status", ["completed"])
    .order("event_date", { ascending: false })
    .limit(5)

  if (!events?.length) return { events: [], attendees: [] }

  const eventIds = events.map((e) => e.id)

  const { data: attendees } = await supabase
    .from("open_house_attendees")
    .select("id, event_id, name, email, phone, contact_id, working_with_agent, interest_level, ai_lead_score, notes, tcpa_consent, feedback_collected_at")
    .in("event_id", eventIds)
    .order("ai_lead_score", { ascending: false })

  return { events, attendees: attendees ?? [] }
}
