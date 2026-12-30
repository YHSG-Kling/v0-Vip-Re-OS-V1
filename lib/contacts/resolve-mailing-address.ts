/**
 * lib/contacts/resolve-mailing-address.ts
 *
 * Wave 36 — single source of truth for "what address do we mail this
 * contact at". Contacts can hold a mailing_address directly (m146) OR
 * inherit one from the lead row they were promoted from. Callers that
 * need to physically mail a contact should always read through here so
 * the precedence is consistent and the verification flag is honored.
 *
 * Precedence (wave 160 TZC):
 *   1. A contact holding a mailing_address of its own: THAT address is the only candidate, never swapped for a lead's older
 *      one. Verified → used. Unverified → verified once through the mail gate's Lob check (deliverable: stamped and used;
 *      undeliverable, returned or no verdict available: held).
 *   2. A contact with none: the most recent linked lead's verified address, labelled source "linked_lead".
 *   3. null — caller must not mail.
 *
 * Returns null on tenant mismatch (caller must pass the tenant scope
 * so we never leak an address across brokerages).
 */
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { CASS_SOURCE, RETURNED_MAIL_SOURCE, interpretLobForGate, type MailingGateLead } from "@/lib/providers/mailing-cass-gate"

export interface ResolvedMailingAddress {
  street:  string
  city:    string
  state:   string
  zip:     string
  source:  "contact_direct" | "linked_lead"
  /** Tag we record on the direct_mail_campaigns row so the analytics
   *  cohort can tell direct vs lead-inherited addresses apart. */
  contactId: string
  leadId:    string | null
}

export async function resolveMailingAddressForContact(args: {
  contactId:   string
  brokerageId: string
}): Promise<ResolvedMailingAddress | null> {
  const svc = createServiceClient()

  // 1. Direct from contacts — preferred path. An unreadable contact holds (it may have an address of its own).
  const { data: contact, error: contactError } = await svc
    .from("contacts")
    .select("id, brokerage_id, mailing_address, mailing_city, mailing_state, mailing_zip, mailing_address_verified, mailing_address_source, city, state, zip_code")
    .eq("id", args.contactId)
    .maybeSingle()
  const c = contact as (MailingGateLead & { brokerage_id: string | null; city: string | null; state: string | null; zip_code: string | null }) | null
  if (contactError || !c) return null
  if (c.brokerage_id !== args.brokerageId) return null

  if (c.mailing_address?.trim()) {
    // The mailing city/state/ZIP belong to the mailing street; a row carrying none of them uses its physical ones. Never mixed.
    const own = c.mailing_city || c.mailing_state || c.mailing_zip
      ? { city: c.mailing_city, state: c.mailing_state, zip: c.mailing_zip }
      : { city: c.city, state: c.state, zip: c.zip_code }
    let street = c.mailing_address
    let { city, state, zip } = own
    if (!city || !state || !zip) return null
    if (c.mailing_address_verified !== true) {
      // Already ruled on (Lob said undeliverable, or a piece came back) and unchanged since: not re-bought, not mailed.
      if (c.mailing_address_source === CASS_SOURCE || c.mailing_address_source === RETURNED_MAIL_SOURCE) return null
      const { verifyAddressViaLob } = await import("@/lib/external/lob-address-verify")
      const { data: lob, cost } = await verifyAddressViaLob({ primary_line: street, city, state, zip_code: zip })
      const decision = interpretLobForGate(lob)
      if (decision.action === "defer") return null
      const { error: stampError } = await svc.from("contacts")
        .update({ ...decision.patch, mailing_address_verified_at: new Date().toISOString() })
        .eq("id", args.contactId).eq("brokerage_id", args.brokerageId)
      if (stampError) console.error(`[resolve-mailing-address] Lob address verdict NOT saved on the contact: ${stampError.message}`)
      if (cost > 0) {
        try {
          const { meterVendorSpend } = await import("@/lib/vendor-governance/meter-vendor")
          await meterVendorSpend({ vendorName: "lob", usageType: "address_verify", cost, brokerageId: args.brokerageId, systemSource: "direct_mail_gate", metadata: { contactId: args.contactId, result: decision.reason } })
        } catch { /* metering never breaks the send */ }
      }
      if (decision.action === "block") return null
      const std = decision.patch as Record<string, string | undefined>
      street = std.mailing_address ?? street
      city = std.mailing_city ?? city
      state = std.mailing_state ?? state
      zip = std.mailing_zip ?? zip
    }
    return { street, city, state, zip, source: "contact_direct", contactId: args.contactId, leadId: null }
  }

  // 2. Inherit from the linked lead (leads.contact_id = this contact).
  //    Pick the most recently updated lead whose address is verified.
  const { data: lead } = await svc
    .from("leads")
    .select("id, mailing_address, mailing_address_verified, mailing_city, mailing_state, mailing_zip, updated_at")
    .eq("contact_id", args.contactId)
    .eq("brokerage_id", args.brokerageId)
    .eq("mailing_address_verified", true)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  const l = lead as {
    id: string
    mailing_address: string | null
    mailing_address_verified: boolean | null
    mailing_city: string | null
    mailing_state: string | null
    mailing_zip: string | null
  } | null
  if (l && l.mailing_address && l.mailing_city && l.mailing_state && l.mailing_zip) {
    return {
      street: l.mailing_address,
      city:   l.mailing_city,
      state:  l.mailing_state,
      zip:    l.mailing_zip,
      source: "linked_lead",
      contactId: args.contactId,
      leadId:    l.id,
    }
  }

  return null
}
