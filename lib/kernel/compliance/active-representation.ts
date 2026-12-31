/**
 * lib/kernel/compliance/active-representation.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * "Agreement / active deal = consent."
 *
 * A contact who has an open transaction, a signed buyer-broker agreement, a
 * fully-signed listing agreement, or a live offer has an established
 * representation relationship — the agreement itself carries the consent to
 * communicate (E-SIGN/UETA + the contact is an active client of the brokerage).
 * Both compliance gates (the kernel content gate and the dispatch suppression
 * gate) treat this as implied TCPA consent so the servicing team can always
 * reach a client who is actively in a deal, even if the standalone
 * `contacts.tcpa_consent` flag was never set.
 *
 * This is a point-lookup helper (LIMIT 1 per source, indexed) and is only
 * invoked on the block path — i.e. when the explicit consent flag is absent
 * and the channel is consent-gated (sms/phone) — so it adds no cost to the
 * common, already-consented send.
 */

import { TRANSACTION_STATUSES_OPEN } from "@/lib/transactions/transaction-status"
import type { SupabaseClient } from "@supabase/supabase-js"

/** Transaction statuses that mean a deal is open (not closed/lost). */
const OPEN_TRANSACTION_STATUSES = ["active", "under_contract", "closing"] as const
/** Offer statuses that mean the offer is live (not draft/rejected/withdrawn). */
const ACTIVE_OFFER_STATUSES = ["submitted", "accepted", "countered"] as const

export async function hasActiveRepresentation(
  supabase: SupabaseClient,
  contactId: string | null | undefined,
  brokerageId: string
): Promise<boolean> {
  if (!contactId) return false

  // 1. Open transaction with the contact as any party (in-house client, buyer, or seller).
  const { data: txn } = await supabase
    .from("transactions")
    .select("id")
    .eq("brokerage_id", brokerageId)
    .in("status", OPEN_TRANSACTION_STATUSES as unknown as string[])
    .or(
      `contact_id.eq.${contactId},buyer_contact_id.eq.${contactId},seller_contact_id.eq.${contactId}`
    )
    .limit(1)
  if (txn && txn.length > 0) return true

  // 2. Signed (active) buyer-broker agreement.
  const { data: bba } = await supabase
    .from("buyer_broker_agreements")
    .select("id")
    .eq("brokerage_id", brokerageId)
    .eq("buyer_contact_id", contactId)
    .eq("status", "active")
    .limit(1)
  if (bba && bba.length > 0) return true

  // 3. Fully-signed listing agreement (seller side).
  const { data: la } = await supabase
    .from("listing_agreements")
    .select("id")
    .eq("brokerage_id", brokerageId)
    .eq("seller_contact_id", contactId)
    .eq("esign_status", "fully_signed")
    .limit(1)
  if (la && la.length > 0) return true

  // 4. Live offer authored for this contact.
  const { data: off } = await supabase
    .from("offers")
    .select("id")
    .eq("brokerage_id", brokerageId)
    .eq("contact_id", contactId)
    .in("status", ACTIVE_OFFER_STATUSES as unknown as string[])
    .limit(1)
  if (off && off.length > 0) return true

  return false
}

// ═══════════════════════════════════════════════════════════════════════════
// WAVE 156 (lane 156N): A REPRESENTATION AGREEMENT SUPPORTS SERVICING, NOT MARKETING
// ═══════════════════════════════════════════════════════════════════════════
//
// The header above says "Agreement / active deal = consent", and both gates (lib/kernel/compliance.ts Gate 2 and
// lib/kernel/communication-compliance.ts RULE 6/7) applied it to EVERY sms/phone/voicemail send, whatever the send was for.
// So a fully signed listing agreement, by itself, cleared an automated CAMPAIGN text, and the dispatch-side purpose gate
// (lib/providers/dispatch.ts, CAMPAIGN_SMS_REFUSING_BASES) defers `no_record` to exactly that gate.
//
// The rule now: the representation relationship may stand in for a missing `contacts.tcpa_consent` only for SERVICING
// that representation (deadlines, showings, signatures, closing logistics; one-to-one conversation; recipient-initiated
// transactional messages). A `campaign` send is marketing and needs its own channel-specific consent evidence. Opt-outs,
// DNC and the suppression list are untouched: they block servicing too, exactly as before.
//
// WAVE 157 (157R.1): an UNSTATED purpose now gets the PROMOTIONAL treatment (it kept the servicing one through wave 156). The
// servicing contact the owner asked to preserve still goes because every production SMS caller now STATES its purpose; the
// classification of each sender is listed for counsel (PENDING COUNSEL) in the wave-157 lane 157R.1 report and
// docs/legal/TCPA-REPRESENTATION-CONSENT-COUNSEL-MEMO-DRAFT.md stays the questions counsel answers.

import type { ChannelPurpose } from "@/lib/providers/dispatch"

/** The one channel-purpose vocabulary (lib/providers/dispatch.ts ChannelPurpose), re-exported for the gates as a TYPE. */
export type RepresentationSendPurpose = ChannelPurpose

/** The purposes a representation relationship may serve as consent for. Everything not listed is marketing. */
export const REPRESENTATION_SERVICING_PURPOSES: ReadonlySet<ChannelPurpose> = new Set<ChannelPurpose>(["conversation", "update", "transactional"])

/** PURE. May an active representation stand in for missing TCPA consent for a send of this purpose? */
export function representationConsentCovers(purpose: ChannelPurpose | null | undefined): boolean {
  // WAVE 157 (lane 157R.1, owner ruling D11, integrator round 2): an UNSTATED purpose is never the permissive one. It used to
  // keep the servicing treatment (so a sender that forgot to say cleared a signed agreement as consent); it now gets the
  // promotional treatment — the representation does not stand in. Every production SMS caller states its purpose
  // (lib/providers/dispatch.ts smsChannelPurpose; enumerated by scripts/wave157-r1-guard.ts §D), so servicing still goes.
  if (purpose === null || purpose === undefined) return false
  return REPRESENTATION_SERVICING_PURPOSES.has(purpose)
}

// ═══════════════════════════════════════════════════════════════════════════
// WAVE 159 (lane 159K3, CM-17-01 from lane 159L): THE RELATIONSHIP CARD READS THE SAME AGREEMENTS AS THE GATE ABOVE
// ═══════════════════════════════════════════════════════════════════════════
//
// The consumer deal view had no card saying what the client's relationship with the brokerage is (01-CLAUSE-MAP CM-17-01,
// "Not found"). Owner ruling: buyer and seller agreements are tied to their LOCATION brokerage. So the card is read from the
// recorded agreement itself — the active buyer agreement (buyer_broker_agreements, as rule 2 above) or the fully signed
// listing agreement (listing_agreements, as rule 3 above) — and from the agent on it to that agent's location (the office
// whose legal name and license the agreement was signed under). It lives HERE, beside hasActiveRepresentation, so the card
// and the gate can never disagree about what "signed agreement on file" means (one canonical path, CLAUDE.md §1 law 2).
//
// Rules: the tenant is a PARAMETER the caller took from a row its own session could read, never from a request; every read
// is pinned to it. Nothing is guessed — no agreement is "not_recorded" in words, an agreement whose office is unknown says
// the office is not recorded, and any refused read is "unavailable" (fail closed: "nobody could check" never renders as
// "checked and none"). The labels are the product's status words (draft 17 A.1's table); the held consumer sentence of
// draft 17 A.3 is NOT used — it waits for counsel.

export type RepresentationSide = "buyer" | "seller"

export interface RepresentationOffice {
  /** The location's legal name, else its DBA, else its name. */
  name: string
  licenseState: string | null
  licenseNumber: string | null
}

export interface RepresentationAgreementLine {
  side: RepresentationSide
  /** "Represented buyer — signed agreement on file" / "Represented seller — signed listing agreement on file". */
  label: string
  signedAt: string | null
  /** The location brokerage the agreement is tied to; null = not recorded (said in words by the card). */
  office: RepresentationOffice | null
}

export type RepresentationStatus =
  | { kind: "recorded"; lines: RepresentationAgreementLine[] }
  | { kind: "not_recorded"; label: "Not recorded"; detail: string }
  | { kind: "unavailable"; label: "Could not be read"; detail: string }

export const REPRESENTATION_LABELS = Object.freeze({
  buyer: "Represented buyer — signed agreement on file",
  seller: "Represented seller — signed listing agreement on file",
  notRecorded: "No signed representation agreement is recorded for you on this transaction.",
  unavailable: "Your relationship details could not be read right now. Ask your agent; nothing here is assumed.",
})

const representationUnavailable = (): RepresentationStatus => ({
  kind: "unavailable",
  label: "Could not be read",
  detail: REPRESENTATION_LABELS.unavailable,
})

/**
 * Reads the contact's recorded representation with this brokerage. `db` must be a client the caller has already GATED
 * (the contact's own session proven, or tenant staff on their RLS client). Never throws; a refusal is "unavailable".
 */
export async function readRepresentationStatus(
  db: SupabaseClient,
  args: { brokerageId: string | null | undefined; contactId: string | null | undefined; listingId?: string | null },
): Promise<RepresentationStatus> {
  const { brokerageId, contactId } = args
  if (!brokerageId || !contactId) return representationUnavailable()
  try {
    const [bbaRes, laRes] = await Promise.all([
      db
        .from("buyer_broker_agreements")
        .select("id, agent_id, signed_at")
        .eq("brokerage_id", brokerageId)
        .eq("buyer_contact_id", contactId)
        .eq("status", "active")
        .order("signed_at", { ascending: false })
        .limit(1),
      db
        .from("listing_agreements")
        .select("id, agent_user_id, listing_id, fully_executed_at")
        .eq("brokerage_id", brokerageId)
        .eq("seller_contact_id", contactId)
        .eq("esign_status", "fully_signed")
        .order("fully_executed_at", { ascending: false })
        .limit(5),
    ])
    if (bbaRes.error || laRes.error) return representationUnavailable()
    const bba = (bbaRes.data ?? [])[0] as { agent_id: string | null; signed_at: string | null } | undefined
    const las = (laRes.data ?? []) as Array<{ agent_user_id: string | null; listing_id: string | null; fully_executed_at: string | null }>
    // The listing agreement for THIS deal's listing when there is one; otherwise the contact's latest signed one.
    const la = (args.listingId ? las.find((r) => r.listing_id === args.listingId) : undefined) ?? las[0]
    if (!bba && !la) return { kind: "not_recorded", label: "Not recorded", detail: REPRESENTATION_LABELS.notRecorded }

    // agent on the agreement → that agent's location (agents.id for a buyer agreement; agents.user_id for a listing one —
    // agents.id and users.id are DISJOINT, CLAUDE.md §3).
    const officeFor = async (by: "id" | "user_id", value: string | null): Promise<RepresentationOffice | null | "refused"> => {
      if (!value) return null
      const { data: ag, error: agErr } = await db
        .from("agents")
        .select("location_id")
        .eq("brokerage_id", brokerageId)
        .eq(by, value)
        .limit(1)
      if (agErr) return "refused"
      const locationId = ((ag ?? [])[0] as { location_id?: string | null } | undefined)?.location_id
      if (!locationId) return null
      const { data: loc, error: locErr } = await db
        .from("locations")
        .select("legal_name, dba, name, license_state, license_number")
        .eq("brokerage_id", brokerageId)
        .eq("id", locationId)
        .limit(1)
      if (locErr) return "refused"
      const l = (loc ?? [])[0] as
        | { legal_name: string | null; dba: string | null; name: string | null; license_state: string | null; license_number: string | null }
        | undefined
      const name = (l?.legal_name || l?.dba || l?.name || "").trim()
      if (!l || !name) return null
      return { name, licenseState: l.license_state ?? null, licenseNumber: l.license_number ?? null }
    }

    const lines: RepresentationAgreementLine[] = []
    if (bba) {
      const office = await officeFor("id", bba.agent_id)
      if (office === "refused") return representationUnavailable()
      lines.push({ side: "buyer", label: REPRESENTATION_LABELS.buyer, signedAt: bba.signed_at ?? null, office })
    }
    if (la) {
      const office = await officeFor("user_id", la.agent_user_id)
      if (office === "refused") return representationUnavailable()
      lines.push({ side: "seller", label: REPRESENTATION_LABELS.seller, signedAt: la.fully_executed_at ?? null, office })
    }
    return { kind: "recorded", lines }
  } catch {
    return representationUnavailable()
  }
}

// ─── THE OPEN DEAL, AND A STOP REQUEST (wave 160 LP1) ────────────────────────
// Owner, 2026-12-30, verbatim: "yes an agent may still hand dial a client about an open deal since those are transaction
// related calls". After a stop request, automated calls and texts are blocked; a person may still hand dial ONLY a party to an
// open transaction with this brokerage, behind a warning naming the request date. Everyone else stays refused.

/** contacts.opt_out_source / contact_suppression_list.source values that mean the person ASKED (texted or spoken). */
export const STOP_REQUEST_SOURCES: ReadonlySet<string> = new Set(["inbound_call", "inbound_sms", "sms_stop", "whatsapp_stop", "rcs_stop", "inbound_social"])

export interface OpenDeal { id: string; address: string | null }

/** The contact's open transaction with this brokerage (lib/transactions/transaction-status.ts), if any. A refused read is
 *  ok:false — never "no deal" said as a fact, and never "a deal". */
export async function openDealFor(
  db: SupabaseClient,
  args: { brokerageId: string; contactId: string },
): Promise<{ ok: true; deal: OpenDeal | null } | { ok: false; error: string }> {
  const { brokerageId, contactId } = args
  if (!brokerageId || !/^[0-9a-zA-Z_-]+$/.test(contactId ?? "")) return { ok: false, error: "no contact or brokerage to read a deal for" }
  const { data, error } = await db
    .from("transactions")
    .select("id, property_address")
    .eq("brokerage_id", brokerageId)
    .or(`contact_id.eq.${contactId},buyer_contact_id.eq.${contactId},seller_contact_id.eq.${contactId}`)
    .in("status", [...TRANSACTION_STATUSES_OPEN])
    .is("deleted_at", null)
    .limit(1)
  if (error) return { ok: false, error: error.message }
  const row = (data ?? [])[0] as { id: string; property_address: string | null } | undefined
  return { ok: true, deal: row ? { id: row.id, address: row.property_address ?? null } : null }
}

export interface SpokenStop { name: string; at: string | null }

/**
 * The contact's stop request, ONLY when it is the whole reason a call is blocked: call_stop_flag set by a request, and no
 * do-not-call, no global opt-out, no deletion and no suppression row from any other source. Null otherwise (and on any refused
 * read), so nothing widens past a stop request.
 */
export async function readSpokenStop(db: SupabaseClient, args: { brokerageId: string; contactId: string }): Promise<SpokenStop | null> {
  const { data, error } = await db
    .from("contacts")
    .select("first_name, last_name, call_stop_flag, opt_out_source, opted_out_at, updated_at, dnc_status, deleted_at, phone")
    .eq("id", args.contactId)
    .eq("brokerage_id", args.brokerageId)
    .maybeSingle()
  if (error || !data) return null
  const c = data as { first_name: string | null; last_name: string | null; call_stop_flag: boolean | null; opt_out_source: string | null; opted_out_at: string | null; updated_at: string | null; dnc_status: boolean | null; deleted_at: string | null }
  if (c.call_stop_flag !== true || !STOP_REQUEST_SOURCES.has(String(c.opt_out_source ?? ""))) return null
  if (c.dnc_status || c.opted_out_at || c.deleted_at) return null
  const { data: rows, error: listError } = await db
    .from("contact_suppression_list")
    .select("source, created_at")
    .eq("brokerage_id", args.brokerageId)
    .eq("contact_id", args.contactId)
    .in("channel", ["phone", "sms"])
  if (listError) return null
  const listed = (rows ?? []) as Array<{ source: string | null; created_at: string | null }>
  if (listed.some((r) => !STOP_REQUEST_SOURCES.has(String(r.source ?? "")))) return null
  const at = listed.map((r) => r.created_at).filter(Boolean).sort().at(-1) ?? c.updated_at
  return { name: [c.first_name, c.last_name].filter(Boolean).join(" ") || "This person", at }
}

/** PURE — what the agent reads before a hand dial to someone who asked for a stop. */
export function spokenStopWarning(stop: SpokenStop, deal: OpenDeal): string {
  const on = stop.at ? new Date(stop.at).toISOString().slice(0, 10) : "an unrecorded date"
  return `${stop.name} asked not to be called on ${on}. Call only about your open deal${deal.address ? ` at ${deal.address}` : ""}.`
}
