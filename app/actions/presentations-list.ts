"use server"

/**
 * Thin server action returning the agent's upcoming listing presentations
 * (built by the Sprint J cron). Used by the PresentationReadyBanner widget
 * on the agent dashboard.
 *
 * Filter rules:
 *   - Only the authenticated agent's own presentations
 *   - status = 'ready'
 *   - appointment_at within the next 7 days OR null (just-built, no appt)
 */

import { createClient } from "@/lib/supabase/server"

export interface UpcomingPresentation {
  id:               string
  propertyAddress:  string | null
  appointmentAt:    string | null
  cmaLow:           number
  cmaMid:           number
  cmaHigh:          number
  state:            string | null
  packetDocumentId: string | null
}

export async function loadUpcomingPresentations(): Promise<UpcomingPresentation[]> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const sevenDaysFromNow = new Date(Date.now() + 7 * 86_400_000).toISOString()

  const { data } = await supabase
    .from("listing_presentations")
    .select("id, property_address, appointment_at, cma_low_value, cma_mid_value, cma_high_value, state, packet_document_id, status")
    .eq("agent_user_id", user.id)
    .eq("status", "ready")
    .or(`appointment_at.is.null,appointment_at.lte.${sevenDaysFromNow}`)
    .order("appointment_at", { ascending: true, nullsFirst: false })
    .limit(10)

  return (data ?? []).map(row => ({
    id:               row.id,
    propertyAddress:  row.property_address,
    appointmentAt:    row.appointment_at,
    cmaLow:           Number(row.cma_low_value  ?? 0),
    cmaMid:           Number(row.cma_mid_value  ?? 0),
    cmaHigh:          Number(row.cma_high_value ?? 0),
    state:            row.state,
    packetDocumentId: row.packet_document_id,
  }))
}

/**
 * LINK A SELLER PRESENTATION TO ITS LISTING'S SELLER (round QZ pass 6, lane TB). A presentation built in the studio carries an
 * address and no seller, so it could never issue the seller's private link — and the screen told the agent to book a listing
 * appointment for a home already listed. No writer existed (§1.2: the missing half is built). The door:
 *   · the SESSION decides the tenant and the seat; the presentation is read on the session client (row security) and must sit in
 *     the caller's brokerage; only its presenter or a tenant admin may link it;
 *   · a buyer consultation is refused (a buyer is never a seller's audience), and a presentation that already names a seller is
 *     never re-pointed;
 *   · WHICH seller is never the caller's to say: it is the seller_contact_id of the ONE listing the presentation's address names in
 *     the same tenant (lib/listing-presentation/presell-policy.ts loadPresentationListing — the page's own reader);
 *   · the write is pinned to the tenant and to `contact_id is null`, and COUNTED — zero rows is said, never success.
 */
export async function linkPresentationToListingSeller(presentationId: string): Promise<{ success: true; sellerName: string | null } | { success: false; error: string }> {
  const id = String(presentationId ?? "")
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { success: false, error: "Invalid presentation ID" }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Sign in to link the seller." }
  const { data: me, error: meErr } = await supabase.from("users").select("brokerage_id, user_type").eq("id", user.id).maybeSingle()
  if (meErr || !me?.brokerage_id) return { success: false, error: "Your brokerage could not be read — nothing was changed." }
  const { data: pres, error: pErr } = await supabase.from("listing_presentations")
    .select("id, brokerage_id, contact_id, property_address, agent_user_id, presentation_type").eq("id", id).maybeSingle()
  if (pErr) return { success: false, error: "This presentation could not be read — nothing was changed." }
  if (!pres || pres.brokerage_id !== me.brokerage_id) return { success: false, error: "Presentation not found in your brokerage" }
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  if (pres.agent_user_id !== user.id && !TENANT_ADMIN_USER_TYPES.has(String(me.user_type ?? "").toLowerCase())) {
    return { success: false, error: "Only the presenting agent or a brokerage admin can link this presentation's seller." }
  }
  const { isBuyerConsultationType, loadPresentationListing } = await import("@/lib/listing-presentation/presell-policy")
  if (isBuyerConsultationType(pres.presentation_type)) return { success: false, error: "A buyer consultation has no seller to link." }
  if (pres.contact_id) return { success: false, error: "This presentation is already linked to a seller." }

  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const facts = await loadPresentationListing(svc, { brokerage_id: me.brokerage_id, property_address: pres.property_address ?? null })
  if (!facts.ok) return { success: false, error: `Nothing was changed: ${facts.reason}.` }
  if (!facts.listing || !facts.seller) return { success: false, error: "No listing with a seller on record matches this presentation's address." }
  // WHOSE seller (Vercel review on 7a0297fef): the lookup above runs on the service client, so it sees every listing in the tenant —
  // and an agent presenting an address that names ANOTHER agent's listing would attach that agent's seller (and be told the name).
  // Agents see their own contacts only (CLAUDE.md §5), so a non-admin may link a seller only from a listing that is THEIRS:
  // listings.agent_id is agents.id, crossed from the session user through agents.user_id (CLAUDE.md §3). Fail closed on a refused read.
  if (!TENANT_ADMIN_USER_TYPES.has(String(me.user_type ?? "").toLowerCase())) {
    const { data: mine, error: mineErr } = await svc.from("agents").select("id").eq("user_id", user.id).eq("brokerage_id", me.brokerage_id)
    if (mineErr) return { success: false, error: "Your agent record could not be read — nothing was changed." }
    const myAgentIds = new Set(((mine ?? []) as Array<{ id: string }>).map((a) => a.id))
    if (!facts.listing.agent_id || !myAgentIds.has(facts.listing.agent_id)) {
      return { success: false, error: "That listing belongs to another agent — ask a brokerage admin to link its seller." }
    }
  }

  // EVIDENCE (architectural law 5; test:os-coverage-ledger found this door unledgered, 2026-12-25): pointing a presentation at a
  // seller decides who may receive its private link, so the write runs inside the action ledger — who linked it, which listing's
  // seller was chosen, and what happened. The checks above stay outside: a refusal before the write is not an act.
  const seller = facts.seller
  const listingId = facts.listing.id
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const result = await ledgerSessionAction({
    brokerageId: me.brokerage_id, action: "seller.presentation.link_seller", actor: { type: "user", userId: user.id },
    subject: { type: "listing_presentation", id }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED",
    detail: { listing_id: listingId, seller_contact_id: seller.id },
  }, async (): Promise<{ success: true; sellerName: string | null } | { success: false; error: string }> => {
    const { data: linked, error } = await svc.from("listing_presentations")
      .update({ contact_id: seller.id, updated_at: new Date().toISOString() })
      .eq("id", id).eq("brokerage_id", me.brokerage_id).is("contact_id", null)
      .select("id")
    if (error) return { success: false, error: `The seller was not linked: ${error.message}` }
    if (!linked || linked.length === 0) return { success: false, error: "The seller was not linked — the presentation changed since you opened it. Reload and try again." }
    return { success: true, sellerName: seller.name }
  })
  if (!("sellerName" in result) || result.success !== true) {
    return { success: false, error: ("error" in result && result.error) || "The seller was not linked — nothing was changed." }
  }
  const { revalidatePath } = await import("next/cache")
  revalidatePath(`/dashboard/listings/presentations/${id}`)
  return { success: true, sellerName: result.sellerName }
}
