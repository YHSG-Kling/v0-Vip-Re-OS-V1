"use server"

import { bestEffort } from "@/lib/db/best-effort"
import { createClient } from "@/lib/supabase/server"
import { resolveAgentId } from "@/lib/kernel/agent-identity"
import { revalidatePath } from "next/cache"
import { isValidUUID } from "@/lib/validations"
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import { KernelEvent } from "@/lib/kernel/events"
import { resolveScopedConnection } from "@/lib/connections/resolve-scoped"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
import { requireCaller } from "@/lib/auth/require-caller"
import { decryptSecret } from "@/lib/security/secret-crypto"

// Auth gate — write actions in this file stamp brokerage_id / agent_user_id
// onto lifecycle_events and listing-stage mutations. Without a session-derived
// identity, callers could forge those fields.
// TOMBSTONE (§1.1, 2026-09-08): local `requireCaller` lived here; survivor
// lib/auth/require-caller.ts:requireCaller (this lane's fold-in of the
// 2026-09-03 wave-26 survivor)

/**
 * WAVE 159 (lane 159F2 — R2E-15 code half, R2E-16). THE LISTING'S SHOWINGS ARE ITS AGENT'S WORK. Every door below stopped at the
 * tenant (or, for the four readers, at nothing but row security, whose showing_requests / showing_feedback SELECT is
 * `brokerage_id = tenant` with no staff seat — LIVE READ 159R2-E): a vendor or contact seat of the tenant read showing requests
 * (the buyer agent's name, email and phone) and feedback, and any tenant seat confirmed, declined or rescheduled another agent's
 * showings at ShowingTime with the tenant's credential, or approved and denied their requests. The ONE listing reach now decides
 * (lib/auth/agent-work-oversight.ts assertWorksAgentRecord — the listing's agent, their team lead, an office broker of its
 * office, the tenant owner, a coordinator on an assigned deal): `act "review"` for the readers (the compliance officer reviews),
 * `act "deal"` for the writers (acting for the listing is the listing side's job, never the officer's). A vendor, contact or any
 * other seat is refused. The listing is read on the service client pinned to the SESSION tenant, before the door's own reads,
 * writes or provider calls. A refused read refuses (fail closed). Not exported (a "use server" export is a public endpoint).
 */
async function showingListingReach(
  auth: { userId: string; brokerageId: string; userType?: string | null },
  listingId: string | null | undefined,
  act: "review" | "deal",
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!listingId || !isValidUUID(listingId)) return { ok: false, error: "Invalid listing ID" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: row, error } = await svc.from("listings").select("id, agent_id").eq("id", listingId).eq("brokerage_id", auth.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "This listing could not be read — nothing was shown or changed." }
  if (!row) return { ok: false, error: "Listing not found in your brokerage" }
  const { assertWorksAgentRecord } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertWorksAgentRecord(svc, { userId: auth.userId, brokerageId: auth.brokerageId, userType: auth.userType ?? null }, { kind: "listing", id: listingId, agentId: (row as { agent_id?: string | null }).agent_id ?? null }, "listing", { act })
  return reach.ok ? { ok: true } : { ok: false, error: `${reach.error} Showings are worked by the listing's agent, their team lead or the office's broker.` }
}

/**
 * WAVE 159 (lane QR — owner packet m1369). THE SHOWINGTIME CREDENTIAL, READ AFTER THE GATE ON THE SERVICE CLIENT. The four
 * ShowingTime doors below used to read `platform_credentials.api_key` on the signed-in client; m1369 takes that column's SELECT away
 * from `authenticated`, so that read would be refused whole (42501) and every door would answer "not configured". The row is read on
 * the service client, pinned to the SESSION tenant (`brokerage_id` — the same predicate the table's row security gave a staff seat,
 * so no seat reaches a credential it could not read before), only after the caller's listing reach passed. A refused read refuses
 * (fail closed); the key is decrypted here for the provider call and never returned to a browser. Not exported (a "use server" export is public).
 */
async function showingTimeCredential(
  brokerageId: string,
  credentialId: string | null | undefined,
): Promise<{ ok: true; cred: { token: string; api_url: string | null; account_id: string | null } } | { ok: false; error: string }> {
  if (!brokerageId || !credentialId || !isValidUUID(credentialId)) return { ok: false, error: "ShowingTime credentials not configured" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data, error } = await svc
    .from("platform_credentials").select("api_key, api_url, account_id, brokerage_id")
    .eq("id", credentialId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The ShowingTime connection could not be read — nothing was sent." }
  const row = data as { api_key?: string | null; api_url?: string | null; account_id?: string | null } | null
  const token = row?.api_key ? decryptSecret(row.api_key) : null // decrypted to nothing is no key: never a "Bearer null" call
  if (!token) return { ok: false, error: "ShowingTime credentials not configured" }
  return { ok: true, cred: { token, api_url: row?.api_url ?? null, account_id: row?.account_id ?? null } }
}

// ─── ROUTING: detect ShowingTime config ──────────────────────────────────────

export async function resolveShowingMode(params: {
  listingId: string
  agentUserId: string
  brokerageId: string
  teamId?: string | null
}): Promise<{ mode: "showingtime" | "manual"; credentialId?: string }> {
  // GATED (wave 155). This is a "use server" export, so it is a public endpoint: it took the tenant and the agent from
  // its arguments and answered, for ANY brokerage, whether ShowingTime is connected and under which credential row.
  // Now: a signed-in caller, the SESSION's tenant (params.brokerageId is ignored), and a listing of that tenant. A caller
  // who is refused gets the manual mode with no credential id — the mode that reads no connection.
  const auth = await requireCaller()
  if (!auth.ok) return { mode: "manual" }
  if (!isValidUUID(params.listingId)) return { mode: "manual" }
  const supabase = await createClient()
  const { data: ownListing, error: listingError } = await supabase
    .from("listings")
    .select("id")
    .eq("id", params.listingId)
    .eq("brokerage_id", auth.brokerageId)
    .maybeSingle()
  if (listingError || !ownListing) return { mode: "manual" }
  if (!(await showingListingReach(auth, params.listingId, "review")).ok) return { mode: "manual" }

  // Unified ownership cascade (agent → team → brokerage → platform, legacy fallback) so a
  // ShowingTime connection from the Connection Center resolves at any tier — including TEAM,
  // which the old agent/brokerage-only read skipped.
  const conn = await resolveScopedConnection("showingtime", {
    agentUserId: params.agentUserId,
    teamId: params.teamId ?? null,
    brokerageId: auth.brokerageId,
  })
  if (conn) return { mode: "showingtime", credentialId: conn.credentialId }

  return { mode: "manual" }
}

// ─── SHOWINGTIME MODE: sync ───────────────────────────────────────────────────

export async function syncShowingTimeShowings(params: {
  listingId: string
  brokerageId?: string  // ignored — derived from session
  credentialId: string
}) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  if (!isValidUUID(params.listingId)) return { success: false, error: "Invalid listing ID" }

  const supabase = await createClient()

  // Verify listing belongs to caller's brokerage
  const { data: listing } = await supabase
    .from("listings")
    .select("brokerage_id")
    .eq("id", params.listingId)
    .maybeSingle()
  if (!listing || listing.brokerage_id !== auth.brokerageId) {
    return { success: false, error: "Forbidden" }
  }
  { const reach = await showingListingReach(auth, params.listingId, "deal"); if (!reach.ok) return { success: false, error: reach.error } }

  // The credential, on the service client pinned to the caller's brokerage (showingTimeCredential — owner packet m1369).
  const credRead = await showingTimeCredential(auth.brokerageId, params.credentialId)
  if (!credRead.ok) return { success: false, error: credRead.error }
  const cred = credRead.cred

  const baseUrl = cred.api_url || "https://api.showingtime.com/v1"
  const resp = await callConnector<{ showings?: any[] }>({
    connector: "showingtime", baseUrl, path: "/showings", method: "GET",
    query: { listing_id: params.listingId }, auth: { style: "bearer", token: cred.token },
  })

  if (!resp.ok) return { success: false, error: `ShowingTime API error: ${resp.status}` }

  const stShowings: any[] = resp.data?.showings ?? []

  // NOT NULL + FK reality: showings.contact_id/agent_id must be REAL rows —
  // the old zero-uuid fallback FK-failed every sync row that lacked one. The
  // honest fallback is the LISTING's own parties (the showing is on their home).
  const { data: fallbackListing } = await supabase
    .from("listings").select("seller_contact_id, contact_id, agent_id")
    .eq("id", params.listingId).maybeSingle()
  const fallbackContactId = (fallbackListing as any)?.seller_contact_id ?? (fallbackListing as any)?.contact_id ?? null
  const fallbackAgentId = (fallbackListing as any)?.agent_id ?? null

  let skippedNoParty = 0
  let skippedForeignShowingId = 0
  let failedWrite = 0
  for (const s of stShowings) {
    const rowContactId = s.contactId ?? fallbackContactId
    const rowAgentId = s.agentId ?? fallbackAgentId
    if (!rowContactId || !rowAgentId) { skippedNoParty++; continue } // honest skip — never a fake FK ref

    // showingtime_id is UNIQUE across the whole table, but a ShowingTime id is only
    // unique within a ShowingTime ACCOUNT. Two brokerages on different accounts can
    // legitimately produce the same id, and this upsert conflicts on it — which
    // repointed the other tenant's showing row (listing_id, contact_id, agent_id) to
    // this caller's listing. Refuse rather than repoint; an external id is not proof
    // of ownership.
    const { data: existing } = await supabase
      .from("showings")
      .select("id, brokerage_id")
      .eq("showingtime_id", s.id)
      .maybeSingle()
    const existingBrokerageId = (existing as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
    if (existingBrokerageId && existingBrokerageId !== auth.brokerageId) {
      skippedForeignShowingId++
      continue
    }

    // STAMP THE TENANT THE GUARD JUST VALIDATED. The skip above only fires when
    // `existing.brokerage_id` is NON-NULL and foreign — a row this very loop
    // wrote unstamped comes back with brokerage_id = NULL, `existingBrokerageId`
    // is null, and the guard falls through and repoints it. So the missing stamp
    // was not merely invisible to readers, it was disarming the cross-account
    // showingtime_id defense that sits directly above it. Stamping makes the
    // guard self-reinforcing: every row this loop writes is one the next pass
    // can adjudicate.
    //
    // The value is the LISTING's own brokerage_id, resolved through the record
    // (app/actions/open-house.ts:482-499) — a showing is filed against
    // `listing_id`, so it belongs to whoever owns that home. It is provably
    // equal to auth.brokerageId here because the check at line 74 returns
    // Forbidden otherwise; taking it from the record keeps the write correct if
    // that check is ever loosened, and it is the same value the guard compares.
    const { error: upsertErr } = await supabase
      .from("showings")
      .upsert(
        {
          listing_id: params.listingId,
          brokerage_id: listing.brokerage_id,
          showingtime_id: s.id,
          scheduled_at: s.scheduledAt,
          scheduled_date: s.date,
          scheduled_time: s.time,
          duration_minutes: s.durationMinutes ?? 30,
          buyer_agent_name: s.buyerAgent?.name ?? null,
          buyer_agent_email: s.buyerAgent?.email ?? null,
          buyer_agent_phone: s.buyerAgent?.phone ?? null,
          status: s.status ?? "scheduled",
          sync_source: "showingtime",
          synced_at: new Date().toISOString(),
          // Required NOT NULL columns — real rows only (see fallback above)
          contact_id: rowContactId,
          agent_id:   rowAgentId,
        },
        { onConflict: "showingtime_id", ignoreDuplicates: false }
      )

    // supabase-js RESOLVES a refused write, so the previous bare `await` counted
    // every row as synced whether or not it landed — "permission denied" and
    // "wrote the row" were the same value. Count the misses instead of
    // reporting a sync that did not happen.
    if (upsertErr) {
      console.error("[syncShowingTimeShowings] upsert failed for showingtime_id", s.id, upsertErr.message)
      failedWrite++
    }
  }

  revalidatePath(`/dashboard/listings/${params.listingId}/showings`)
  return {
    success: true,
    synced: stShowings.length - skippedNoParty - skippedForeignShowingId - failedWrite,
    skippedNoParty,
    skippedForeignShowingId,
    failedWrite,
  }
}

// ─── SHOWINGTIME MODE: per-showing actions ────────────────────────────────────

export async function showingTimeConfirm(params: { showingId: string; credentialId: string }) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const supabase = await createClient()

  // Verify showing belongs to caller's brokerage via listing
  const { data: showing } = await supabase
    .from("showings")
    .select("showingtime_id, listing_id, listings!inner(brokerage_id)")
    .eq("id", params.showingId)
    .single()

  if (!showing?.showingtime_id) return { success: false, error: "No ShowingTime reference on this showing" }
  { const reach = await showingListingReach(auth, (showing as { listing_id?: string | null }).listing_id, "deal"); if (!reach.ok) return { success: false, error: reach.error } }
  const showingBrokerageId = (showing.listings as any)?.brokerage_id
  if (showingBrokerageId !== auth.brokerageId) {
    return { success: false, error: "Forbidden" }
  }
  // The credential, after the reach, on the service client pinned to the caller's brokerage (showingTimeCredential — m1369).
  const credRead = await showingTimeCredential(auth.brokerageId, params.credentialId)
  if (!credRead.ok) return { success: false, error: credRead.error }
  const cred = credRead.cred

  const baseUrl = cred.api_url || "https://api.showingtime.com/v1"
  const resp = await callConnector({
    connector: "showingtime", baseUrl, path: `/showings/${showing.showingtime_id}/confirm`, method: "POST",
    auth: { style: "bearer", token: cred.token }, body: {},
  })

  if (!resp.ok) return { success: false, error: `ShowingTime confirm failed: ${resp.status}` }

  const { error: confirmStampErr } = await supabase
    .from("showings")
    .update({ status: "confirmed", updated_at: new Date().toISOString() })
    .eq("id", params.showingId)
  if (confirmStampErr) return { success: false, error: `ShowingTime confirmed, but the showing was not marked confirmed here: ${confirmStampErr.message}` }

  return { success: true }
}

export async function showingTimeReschedule(params: {
  showingId: string
  credentialId: string
  proposedTimes: string[]
  reason: string
}) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const supabase = await createClient()

  const { data: showing } = await supabase
    .from("showings")
    .select("showingtime_id, listing_id, listings!inner(brokerage_id)")
    .eq("id", params.showingId)
    .single()

  if (!showing?.showingtime_id) return { success: false, error: "No ShowingTime reference" }
  { const reach = await showingListingReach(auth, (showing as { listing_id?: string | null }).listing_id, "deal"); if (!reach.ok) return { success: false, error: reach.error } }
  const showingBrokerageId = (showing.listings as any)?.brokerage_id
  if (showingBrokerageId !== auth.brokerageId) {
    return { success: false, error: "Forbidden" }
  }
  // The credential, after the reach, on the service client pinned to the caller's brokerage (showingTimeCredential — m1369).
  const credRead = await showingTimeCredential(auth.brokerageId, params.credentialId)
  if (!credRead.ok) return { success: false, error: credRead.error }
  const cred = credRead.cred

  const baseUrl = cred.api_url || "https://api.showingtime.com/v1"
  const resp = await callConnector({
    connector: "showingtime", baseUrl, path: `/showings/${showing.showingtime_id}/reschedule`, method: "POST",
    auth: { style: "bearer", token: cred.token },
    body: { proposed_times: params.proposedTimes, reason: params.reason },
  })

  if (!resp.ok) return { success: false, error: `ShowingTime reschedule failed: ${resp.status}` }

  const { error: rescheduleStampErr } = await supabase
    .from("showings")
    .update({ status: "rescheduled", updated_at: new Date().toISOString() })
    .eq("id", params.showingId)
  if (rescheduleStampErr) return { success: false, error: `ShowingTime rescheduled, but the showing was not updated here: ${rescheduleStampErr.message}` }

  return { success: true }
}

export async function showingTimeDecline(params: {
  showingId: string
  credentialId: string
  reason: string
}) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  if (!params.reason?.trim()) return { success: false, error: "Decline reason is required" }

  const supabase = await createClient()

  const { data: showing } = await supabase
    .from("showings")
    .select("showingtime_id, listing_id, listings!inner(brokerage_id)")
    .eq("id", params.showingId)
    .single()

  if (!showing?.showingtime_id) return { success: false, error: "No ShowingTime reference" }
  { const reach = await showingListingReach(auth, (showing as { listing_id?: string | null }).listing_id, "deal"); if (!reach.ok) return { success: false, error: reach.error } }
  const showingBrokerageId = (showing.listings as any)?.brokerage_id
  if (showingBrokerageId !== auth.brokerageId) {
    return { success: false, error: "Forbidden" }
  }
  // The credential, after the reach, on the service client pinned to the caller's brokerage (showingTimeCredential — m1369).
  const credRead = await showingTimeCredential(auth.brokerageId, params.credentialId)
  if (!credRead.ok) return { success: false, error: credRead.error }
  const cred = credRead.cred

  const baseUrl = cred.api_url || "https://api.showingtime.com/v1"
  const resp = await callConnector({
    connector: "showingtime", baseUrl, path: `/showings/${showing.showingtime_id}/decline`, method: "POST",
    auth: { style: "bearer", token: cred.token }, body: { reason: params.reason },
  })

  if (!resp.ok) return { success: false, error: `ShowingTime decline failed: ${resp.status}` }

  const { error: declineStampErr } = await supabase
    .from("showings")
    .update({ status: "cancelled", notes: params.reason, updated_at: new Date().toISOString() })
    .eq("id", params.showingId)
  if (declineStampErr) return { success: false, error: `ShowingTime declined, but the showing was not cancelled here: ${declineStampErr.message}` }

  return { success: true }
}

// ─── MANUAL MODE — Section 1: Request Approval ───────────────────────────────

/** Load pending showing_requests for a listing */
export async function getShowingRequests(listingId: string) {
  if (!isValidUUID(listingId)) return { success: false, error: "Invalid listing ID", requests: [] }
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error, requests: [] }
  { const reach = await showingListingReach(auth, listingId, "review"); if (!reach.ok) return { success: false, error: reach.error, requests: [] } }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from("showing_requests")
    .select("*")
    .eq("listing_id", listingId)
    .eq("brokerage_id", auth.brokerageId)
    .eq("status", "pending")
    .order("requested_date", { ascending: true })

  if (error) return { success: false, error: error.message, requests: [] }
  return { success: true, requests: data ?? [] }
}

/** Load confirmed showings for a listing */
export async function getListingShowings(listingId: string) {
  if (!isValidUUID(listingId)) return { success: false, error: "Invalid listing ID", showings: [] }
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error, showings: [] }
  { const reach = await showingListingReach(auth, listingId, "review"); if (!reach.ok) return { success: false, error: reach.error, showings: [] } }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from("showings")
    .select("*, showing_feedback(id, ai_summary, presentation_rating, cleanliness_rating, overall_impression, buyer_interest_level, sentiment_score)")
    .eq("listing_id", listingId)
    .eq("brokerage_id", auth.brokerageId)
    .order("scheduled_at", { ascending: false })

  if (error) return { success: false, error: error.message, showings: [] }
  return { success: true, showings: data ?? [] }
}

/** Approve a showing request: UPDATE request + INSERT showing */
export async function approveShowingRequest(params: {
  requestId: string
  listingId: string
  brokerageId?: string  // ignored — derived from session
  agentUserId?: string  // ignored — derived from session
  contactId?: string
}) {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // a machine never approves (MN2 P2-3)
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  if (!isValidUUID(params.requestId) || !isValidUUID(params.listingId)) {
    return { success: false, error: "Invalid IDs" }
  }

  const supabase = await createClient()

  // Verify listing belongs to caller's brokerage
  const { data: listing } = await supabase
    .from("listings")
    .select("brokerage_id")
    .eq("id", params.listingId)
    .maybeSingle()
  if (!listing || listing.brokerage_id !== auth.brokerageId) {
    return { success: false, error: "Forbidden" }
  }
  { const reach = await showingListingReach(auth, params.listingId, "deal"); if (!reach.ok) return { success: false, error: reach.error } }

  const { data: req, error: reqErr } = await supabase
    .from("showing_requests")
    .select("*")
    .eq("id", params.requestId)
    .single()

  if (reqErr || !req) return { success: false, error: "Showing request not found" }
  // 159F2: the request must be ON the listing whose reach was just judged — a request id from another listing is not approved
  // under this listing's authority.
  if ((req as { listing_id?: string | null }).listing_id !== params.listingId) return { success: false, error: "Showing request not found" }

  // UPDATE showing_requests.
  // This used to be a bare `await` with NO error check and no `.select()`, so a
  // refused or zero-row update was invisible — and the code below then went on
  // to INSERT a real `showings` row and fire SHOWING_SCHEDULED for an approval
  // that was never recorded. The seller's approval is the load-bearing fact
  // here; if it did not land, nothing after it may happen. (This hardening was
  // ported from app/actions/showings.ts:updateShowingStatus before that
  // duplicate was deleted — wave 4 slice 2.)
  const { data: approvedRows, error: approveErr } = await supabase
    .from("showing_requests")
    .update({
      seller_approved: true,
      seller_approved_at: new Date().toISOString(),
      status: "approved",
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.requestId)
    .select("id")

  if (approveErr) return { success: false, error: approveErr.message }
  if (!approvedRows || approvedRows.length === 0) {
    return { success: false, error: "Showing request not found, or you do not have access to it." }
  }

  // Compose scheduled_at from date + start_time
  const scheduledAt = new Date(
    `${req.requested_date}T${req.requested_start_time}`
  ).toISOString()

  // showings.contact_id is NOT NULL + FKs contacts — when the request carries
  // no contact (an outside buyer's agent), the listing's own seller is the
  // honest deal-context party. Refuse rather than fake a ref.
  const { data: approveListing } = await supabase
    .from("listings").select("seller_contact_id, contact_id")
    .eq("id", params.listingId).maybeSingle()
  const fallbackSellerContactId = (approveListing as any)?.seller_contact_id ?? (approveListing as any)?.contact_id ?? null
  if (!params.contactId && !req.contact_id && !fallbackSellerContactId) {
    return { success: false, error: "This listing has no client on record yet — add the seller before approving showings." }
  }
  // showings.agent_id is also NOT NULL + FKs agents — honest refusal for non-agent seats.
  const approverAgentId = await resolveAgentId(supabase as any, auth.userId)
  if (!approverAgentId) {
    return { success: false, error: "Your account has no agent profile — showings belong to an agent seat." }
  }

  // No showing on a home under contract (owner, 2026-12-29 — lib/transactions/contingency-deadlines.ts readShowingHold).
  const { readShowingHold } = await import("@/lib/transactions/contingency-deadlines")
  const held = await readShowingHold(supabase, params.listingId, auth.brokerageId)
  if (held) return { success: false, error: held }

  // INSERT showings — agent from session, not params
  //
  // brokerage_id from the LISTING record, resolved above at line 364 and proven
  // to equal auth.brokerageId by the Forbidden guard at line 369. The showing is
  // filed against `listing_id`, so the listing's tenant is the row's tenant —
  // the record-resolved answer argued at app/actions/open-house.ts:482-499. This
  // insert stamped nothing, while the sibling writers of this same table
  // (tour-planner.ts:376, ai-showing-management.ts:346) both stamp it; the rows
  // it produced were the ones no .eq("brokerage_id", …) reader could ever see.
  //
  // agent_id stays `approverAgentId`: agents(id), a disjoint id space from
  // brokerages(id) — never bridge the two.
  const { data: showing, error: showErr } = await supabase
    .from("showings")
    .insert({
      listing_id:         params.listingId,
      brokerage_id:       listing.brokerage_id,
      contact_id:         params.contactId ?? req.contact_id ?? fallbackSellerContactId, // real party or refuse — never a fake FK ref
      agent_id:           approverAgentId, // agents(id) — resolved + refused above when absent
      scheduled_at:       scheduledAt,
      scheduled_date:     req.requested_date,
      scheduled_time:     req.requested_start_time,
      duration_minutes:   30,
      buyer_agent_name:   req.buyer_agent_name,
      buyer_agent_email:  req.buyer_agent_email,
      buyer_agent_phone:  req.buyer_agent_phone,
      status:             "confirmed",
      sync_source:        "manual",
    })
    .select("id")
    .single()

  if (showErr) return { success: false, error: showErr.message }

  // UPDATE converted_showing_id on request
  const { error: requestConvertErr } = await supabase
    .from("showing_requests")
    .update({ converted_showing_id: showing.id })
    .eq("id", params.requestId)
  if (requestConvertErr) console.error(`[seller-showings] showing request NOT linked to the created showing: ${requestConvertErr.message}`)

  // Agent calendar event — MERGED from the deleted
  // app/actions/showings.ts:confirmShowing (§1 keep-one, lane E2 2026-08-28):
  // that twin's one capability this survivor lacked. Best-effort: the approval
  // above is already recorded and error-checked; a refused calendar row must
  // not un-confirm a showing the buyer's agent has been told about.
  {
    const { error: calErr } = await supabase.from("calendar_events").insert({
      brokerage_id:        auth.brokerageId,
      entity_type:         "showing_request",
      entity_id:           params.requestId,
      event_type:          "showing",
      start_at:            scheduledAt,
      is_system_generated: true,
    })
    if (calErr) {
      console.error("[seller-showings] approval calendar_events row refused (showing still approved):", calErr.message)
    }
  }

  // Kernel sub-event — brokerage_id / actor from session, not params
  await bestEffort(import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    brokerageId:   auth.brokerageId,
    entityType:    "listing_stage_machine",
    entityId:      params.listingId,
    event:     "listing.showing.confirmed",
    actorUserId:  auth.userId,
    metadata: { showing_id: showing.id, request_id: params.requestId },
  }).then(k.asWriteResult)), "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped")

  await processKernelEvent({
    event:      KernelEvent.SHOWING_SCHEDULED,
    brokerageId: auth.brokerageId,
    entityType: "listing_stage_machine",
    entityId:   params.listingId,
  }).catch(() => {})

  revalidatePath(`/dashboard/listings/${params.listingId}/showings`)
  return { success: true, showingId: showing.id }
}

/** Suggest different time: UPDATE alternative_times on showing_request */
export async function suggestAlternativeTime(params: {
  requestId: string
  listingId: string
  proposedTimes: Array<{ date: string; start_time: string; end_time: string }>
}) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  if (!isValidUUID(params.requestId)) return { success: false, error: "Invalid request ID" }

  const supabase = await createClient()

  // Verify the request's listing belongs to caller's brokerage
  const { data: req } = await supabase
    .from("showing_requests")
    .select("listing_id, listings!inner(brokerage_id)")
    .eq("id", params.requestId)
    .maybeSingle()
  if (!req) return { success: false, error: "Request not found" }
  { const reach = await showingListingReach(auth, (req as { listing_id?: string | null }).listing_id, "deal"); if (!reach.ok) return { success: false, error: reach.error } }
  if ((req.listings as any)?.brokerage_id !== auth.brokerageId) {
    return { success: false, error: "Forbidden" }
  }

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "showing.request.suggest_alternative", actor: { type: "user", userId: auth.userId }, subject: { type: "showing_request", id: params.requestId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { proposed: params.proposedTimes?.length ?? 0 } }, async () => {
  const { data: rescheduledRows, error } = await supabase
    .from("showing_requests")
    .update({
      alternative_times: params.proposedTimes,
      // Ported from the deleted app/actions/showings.ts:updateShowingStatus
      // (wave 4 slice 2). Proposing new times used to write ONLY the
      // alternative_times array and leave status = 'pending', so the request
      // stayed in the "awaiting your decision" queue that getShowingRequests
      // builds (`.eq("status","pending")`) and the agent was asked to decide on
      // it again on every visit. 'needs_reschedule' is live-verified against
      // showing_requests_status_check.
      status:            "needs_reschedule",
      updated_at:        new Date().toISOString(),
    })
    .eq("id", params.requestId)
    .select("id")

  if (error) return { success: false, error: error.message }
  if (!rescheduledRows || rescheduledRows.length === 0) {
    return { success: false, error: "Showing request not found, or you do not have access to it." }
  }

  revalidatePath(`/dashboard/listings/${params.listingId}/showings`)
  return { success: true }
  })
}

/** Deny a showing request */
export async function denyShowingRequest(params: {
  requestId: string
  listingId: string
  reason?: string
}) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  if (!isValidUUID(params.requestId)) return { success: false, error: "Invalid request ID" }

  const supabase = await createClient()

  // Verify the request's listing belongs to caller's brokerage
  const { data: req } = await supabase
    .from("showing_requests")
    .select("listing_id, listings!inner(brokerage_id)")
    .eq("id", params.requestId)
    .maybeSingle()
  if (!req) return { success: false, error: "Request not found" }
  { const reach = await showingListingReach(auth, (req as { listing_id?: string | null }).listing_id, "deal"); if (!reach.ok) return { success: false, error: reach.error } }
  if ((req.listings as any)?.brokerage_id !== auth.brokerageId) {
    return { success: false, error: "Forbidden" }
  }

  // `.select("id")` + a zero-row refusal, ported from the deleted
  // app/actions/showings.ts:updateShowingStatus. Without it an update RLS
  // refused came back with error === null and was reported as { success: true }
  // — the agent was told the request was denied when nothing was written.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "showing.request.deny", actor: { type: "user", userId: auth.userId }, subject: { type: "showing_request", id: params.requestId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const { data: deniedRows, error } = await supabase
    .from("showing_requests")
    .update({
      status:       "denied",
      seller_notes: params.reason ?? null,
      updated_at:   new Date().toISOString(),
    })
    .eq("id", params.requestId)
    .select("id")

  if (error) return { success: false, error: error.message }
  if (!deniedRows || deniedRows.length === 0) {
    return { success: false, error: "Showing request not found, or you do not have access to it." }
  }

  revalidatePath(`/dashboard/listings/${params.listingId}/showings`)
  return { success: true }
  })
}

/** Mark showing completed + create feedback_request + feedback rows */
export async function markShowingCompleted(params: {
  showingId: string
  listingId: string
  brokerageId?: string  // ignored — derived from session
  agentUserId?: string  // ignored — derived from session
}) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  if (!isValidUUID(params.showingId)) return { success: false, error: "Invalid showing ID" }

  const supabase = await createClient()

  const { data: showing } = await supabase
    .from("showings")
    .select("buyer_agent_email, buyer_agent_name, listing_id, listings!inner(brokerage_id)")
    .eq("id", params.showingId)
    .single()

  if (!showing) return { success: false, error: "Showing not found" }
  { const reach = await showingListingReach(auth, (showing as { listing_id?: string | null }).listing_id, "deal"); if (!reach.ok) return { success: false, error: reach.error } }
  if ((showing.listings as any)?.brokerage_id !== auth.brokerageId) {
    return { success: false, error: "Forbidden" }
  }

  // UPDATE showings.status
  const { data: completedRows, error: completeErr } = await supabase
    .from("showings")
    .update({ status: "completed", completed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", params.showingId)
    .eq("brokerage_id", auth.brokerageId)
    .select("id")
  if (completeErr) return { success: false, error: `Could not mark the showing completed: ${completeErr.message}` }
  // 159F2: counted (CLAUDE.md §3) — a zero-row update is not a completed showing, and no feedback request follows it.
  if (!completedRows || completedRows.length === 0) return { success: false, error: "The showing was not marked completed — it may have been removed or changed since you opened it." }

  // INSERT showing_feedback_requests — brokerage from session
  const { data: feedbackReq, error: feedbackReqErr } = await supabase
    .from("showing_feedback_requests")
    .insert({
      brokerage_id: auth.brokerageId,
      showing_id:   params.showingId,
      sent_to_email: showing?.buyer_agent_email ?? null,
      sent_at:      new Date().toISOString(),
    })
    .select("id, feedback_token")
    .single()

  if (feedbackReqErr) return { success: false, error: `Showing completed, but the feedback request was not created: ${feedbackReqErr.message}` }
  if (!feedbackReq) return { success: false, error: "Failed to create feedback request" }

  // INSERT showing_feedback stub with same token
  const { error: feedbackStubErr } = await supabase
    .from("showing_feedback")
    .insert({
      brokerage_id:   auth.brokerageId,
      showing_id:     params.showingId,
      feedback_token: feedbackReq.feedback_token,
      request_id:     feedbackReq.id,
    })
  if (feedbackStubErr) console.error(`[seller-showings] feedback stub NOT created (the token link will find no row): ${feedbackStubErr.message}`)

  // Direct lifecycle_events insert — session-derived identity
  await bestEffort(import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    brokerageId:   auth.brokerageId,
    entityType:    "listing_stage_machine",
    entityId:      params.listingId,
    event:     "listing.showing.completed",
    actorUserId:  auth.userId,
    metadata: { showing_id: params.showingId, feedback_token: feedbackReq.feedback_token },
  }).then(k.asWriteResult)), "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped")

  // Kernel notification (non-blocking)
  await processKernelEvent({
    event:       KernelEvent.SHOWING_FEEDBACK_RECEIVED,
    brokerageId: auth.brokerageId,
    entityType:  "listing_stage_machine",
    entityId:    params.listingId,
  }).catch(() => {})

  // SHOWING_COMPLETED — the canonical event app/actions/showings.ts:completeShowing
  // already emits for the same moment (wave 103, lane 103C). This path emitted only
  // the dotted audit row above, and its UI (confirmed-showings-list) awarded
  // gamification points CLIENT-SIDE instead; that award moved onto the event
  // reactor (lib/gamification/award-points.ts:LIFECYCLE_AWARD_RULES, once per
  // showing), so this emit is what now earns it. The owning agent resolves from
  // showings.agent_id (agents.id); the session user is the attribution.
  await bestEffort(import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    event:       KernelEvent.SHOWING_COMPLETED,
    brokerageId: auth.brokerageId,
    entityType:  "showing",
    entityId:    params.showingId,
    listingId:   params.listingId,
    actorUserId: auth.userId,
    metadata:    { listing_id: params.listingId, feedback_token: feedbackReq.feedback_token },
  }).then(k.asWriteResult)), "SHOWING_COMPLETED fan-out (points, sequences, bells) after the completion landed; a lost row is logged, never silent")

  revalidatePath(`/dashboard/listings/${params.listingId}/showings`)
  return { success: true, feedbackToken: feedbackReq.feedback_token }
}

// ─── Section 2: Analytics ─────────────────────────────────────────────────────

export async function getShowingAnalytics(listingId: string) {
  if (!isValidUUID(listingId)) return null
  // 159F2 (R2E-15): the listing's reach first — a refusal reads as "no analytics", the shape this reader always had for nothing.
  const auth = await requireCaller()
  if (!auth.ok || !(await showingListingReach(auth, listingId, "review")).ok) return null

  const supabase = await createClient()
  const { data } = await supabase
    .from("showing_analytics")
    .select("*")
    .eq("listing_id", listingId)
    .eq("brokerage_id", auth.brokerageId)
    .maybeSingle()

  return data
}

export async function getShowingFeedbackCards(listingId: string) {
  if (!isValidUUID(listingId)) return []
  // 159F2 (R2E-15): the listing's reach first; a vendor or contact seat of the tenant no longer reads buyer-agent feedback.
  const auth = await requireCaller()
  if (!auth.ok || !(await showingListingReach(auth, listingId, "review")).ok) return []

  const supabase = await createClient()
  const { data } = await supabase
    .from("showing_feedback")
    .select(`
      id, created_at, ai_summary, request_id,
      presentation_rating, cleanliness_rating, price_opinion,
      meets_buyer_needs, offer_interest, overall_impression,
      buyer_interest_level, sentiment_score,
      submitted_by_agent_name, submitted_by_agent_email,
      showings!inner(listing_id, scheduled_at, buyer_agent_name)
    `)
    .eq("showings.listing_id", listingId)
    .order("created_at", { ascending: false })

  const rows = data ?? []

  // showing_feedback.request_id -> showing_feedback_requests.id carries no
  // live FK constraint (schema-fk-map.ts has no entry for it), so PostgREST
  // cannot auto-embed it — joined by hand instead. Response-latency context
  // (when the request went out vs when feedback actually landed) for the panel.
  const requestIds = [...new Set(rows.map((r: any) => r.request_id).filter(Boolean))] as string[]
  if (requestIds.length > 0) {
    const { data: requests } = await supabase
      .from("showing_feedback_requests")
      .select("id, sent_at, sent_to_email")
      .in("id", requestIds)
    const byId = new Map((requests ?? []).map((r: any) => [r.id, r]))
    for (const r of rows as any[]) {
      r.request = r.request_id ? byId.get(r.request_id) ?? null : null
    }
  }

  return rows
}

/**
 * RECORD THE BUYER'S AGENT on a showing that has none (round QZ pass 6, lane TB). The listing's showings page printed "Buyer's
 * agent not recorded" with no way to record it — and Collect Feedback goes to that agent, so a showing booked by phone could never
 * be asked for feedback. No writer existed (§1.2: build the missing half). The same door as the other writers here: session
 * tenant, the listing's reach with `act "deal"`, the row pinned to the session tenant AND its listing, an empty field refused,
 * an existing agent never overwritten (`buyer_agent_name is null`), and the update COUNTED — zero rows is said, never success.
 */
export async function recordShowingBuyerAgent(params: { showingId: string; name: string; email?: string | null; phone?: string | null }) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false as const, error: auth.error }
  if (!isValidUUID(params.showingId)) return { success: false as const, error: "Invalid showing ID" }
  const name = String(params.name ?? "").trim().slice(0, 120)
  const email = String(params.email ?? "").trim().toLowerCase().slice(0, 254)
  const phone = String(params.phone ?? "").trim().slice(0, 40)
  if (!name) return { success: false as const, error: "Enter the buyer's agent's name." }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { success: false as const, error: "That email address doesn't look right." }

  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: row, error: readErr } = await svc.from("showings").select("id, listing_id, buyer_agent_name").eq("id", params.showingId).eq("brokerage_id", auth.brokerageId).maybeSingle()
  if (readErr) return { success: false as const, error: "This showing could not be read — nothing was changed." }
  if (!row) return { success: false as const, error: "Showing not found in your brokerage" }
  const listingId = (row as { listing_id?: string | null }).listing_id ?? null
  { const reach = await showingListingReach(auth, listingId, "deal"); if (!reach.ok) return { success: false as const, error: reach.error } }
  if ((row as { buyer_agent_name?: string | null }).buyer_agent_name?.trim()) return { success: false as const, error: "This showing already has a buyer's agent on record." }

  // EVIDENCE (architectural law 5; test:os-coverage-ledger found this door unledgered, 2026-12-25): the buyer's agent recorded here
  // is who Collect Feedback writes to, so the write runs inside the action ledger like this file's other writers
  // (showing.request.deny, showing.request.suggest_alternative). The checks above stay outside: a refusal before the write is not an act.
  type BuyerAgent = { name: string | null; email: string | null; phone: string | null }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const result = await ledgerSessionAction({
    brokerageId: auth.brokerageId, action: "showing.buyer_agent.record", actor: { type: "user", userId: auth.userId },
    subject: { type: "showing", id: params.showingId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED",
    detail: { listing_id: listingId, email_given: !!email, phone_given: !!phone },
  }, async (): Promise<{ success: true; buyerAgent: BuyerAgent } | { success: false; error: string }> => {
    const { data: updated, error } = await svc
      .from("showings")
      .update({ buyer_agent_name: name, buyer_agent_email: email || null, buyer_agent_phone: phone || null, updated_at: new Date().toISOString() })
      .eq("id", params.showingId)
      .eq("brokerage_id", auth.brokerageId)
      .eq("listing_id", listingId!)
      .is("buyer_agent_name", null)
      .select("id, buyer_agent_name, buyer_agent_email, buyer_agent_phone")
    if (error) return { success: false, error: `The buyer's agent was not saved: ${error.message}` }
    if (!updated || updated.length === 0) return { success: false, error: "The buyer's agent was not saved — the showing changed since you opened it. Reload and try again." }
    const u = updated[0] as { buyer_agent_name: string | null; buyer_agent_email: string | null; buyer_agent_phone: string | null }
    return { success: true, buyerAgent: { name: u.buyer_agent_name, email: u.buyer_agent_email, phone: u.buyer_agent_phone } }
  })
  if (!("buyerAgent" in result) || result.success !== true) {
    return { success: false as const, error: ("error" in result && result.error) || "The buyer's agent was not saved — nothing was changed." }
  }
  revalidatePath(`/dashboard/listings/${listingId}/showings`)
  return { success: true as const, buyerAgent: result.buyerAgent }
}
