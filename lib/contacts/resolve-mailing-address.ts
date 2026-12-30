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
 * THIS NEVER PAYS: it returns the candidate and its verification state; the one paid Lob check is the mail dispatcher's
 * (lib/providers/dispatch.ts mailedAddressGate), right before the piece.
 *
 *   1. A contact holding a mailing_address of its own: THAT address is the only candidate, never swapped for a lead's older
 *      one. Lob-ruled undeliverable or returned: held.
 *   2. A contact with none: the most recent linked lead's verified address, labelled source "linked_lead".
 *   3. null — caller must not mail.
 *
 * Returns null on tenant mismatch (caller must pass the tenant scope
 * so we never leak an address across brokerages).
 */
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { CASS_SOURCE, RETURNED_MAIL_SOURCE, type MailingGateLead } from "@/lib/providers/mailing-cass-gate"

export interface ResolvedMailingAddress {
  street:  string
  city:    string
  state:   string
  zip:     string
  source:  "contact_direct" | "linked_lead"
  /** "verified" = Lob has ruled it deliverable; "needs_check" = the dispatcher must buy the verdict before mailing. */
  verification: "verified" | "needs_check"
  /** Tag we record on the direct_mail_campaigns row so the analytics
   *  cohort can tell direct vs lead-inherited addresses apart. */
  contactId: string
  leadId:    string | null
}

const verificationOf = (r: { mailing_address_verified: boolean | null; mailing_address_source: string | null }): ResolvedMailingAddress["verification"] =>
  r.mailing_address_verified === true && r.mailing_address_source === CASS_SOURCE ? "verified" : "needs_check"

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
    const { city, state, zip } = own
    if (!city || !state || !zip) return null
    // Already ruled on (Lob said undeliverable, or a piece came back) and unchanged since: not mailable.
    if (c.mailing_address_verified !== true && (c.mailing_address_source === CASS_SOURCE || c.mailing_address_source === RETURNED_MAIL_SOURCE)) return null
    return { street: c.mailing_address, city, state, zip, source: "contact_direct", verification: verificationOf(c), contactId: args.contactId, leadId: null }
  }

  // 2. Inherit from the linked lead (leads.contact_id = this contact).
  //    Pick the most recently updated lead whose address is verified.
  const { data: lead } = await svc
    .from("leads")
    .select("id, mailing_address, mailing_address_verified, mailing_address_source, mailing_city, mailing_state, mailing_zip, updated_at")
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
    mailing_address_source: string | null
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
      verification: verificationOf(l),
      contactId: args.contactId,
      leadId:    l.id,
    }
  }

  // A linked lead whose address a mail re-pull replaced gets its one check at the dispatcher.
  const holder = await mailingAddressHolder({ contactId: args.contactId, brokerageId: args.brokerageId })
  const h = holder?.table === "leads" ? holder.row : null
  if (h?.mailing_city && h.mailing_state && h.mailing_zip && await (await import("@/lib/providers/dispatch")).leadAwaitsRepairCheck(args.brokerageId, h.id, h)) {
    return { street: h.mailing_address as string, city: h.mailing_city, state: h.mailing_state, zip: h.mailing_zip, source: "linked_lead", verification: "needs_check", contactId: args.contactId, leadId: h.id }
  }

  return null
}

/** The record that HOLDS a person's mailing address: the contact's own, else the most recent linked lead with one. */
export async function mailingAddressHolder(args: { contactId?: string | null; leadId?: string | null; brokerageId: string }) {
  const svc = createServiceClient()
  const columns = "id, mailing_address, mailing_city, mailing_state, mailing_zip, mailing_address_verified, mailing_address_source"
  type Held = MailingGateLead & { id: string }
  if (args.contactId) {
    const { data, error } = await svc.from("contacts").select(columns).eq("id", args.contactId).eq("brokerage_id", args.brokerageId).maybeSingle()
    if (error || !data) return null
    if ((data as Held).mailing_address?.trim()) return { table: "contacts" as const, row: data as Held }
  }
  const q = svc.from("leads").select(columns).eq("brokerage_id", args.brokerageId)
  const { data, error } = await (args.contactId ? q.eq("contact_id", args.contactId) : q.eq("id", args.leadId as string)).order("updated_at", { ascending: false })
  const hit = ((data ?? []) as Held[]).find((l) => l.mailing_address?.trim())
  return error || !hit ? null : { table: "leads" as const, row: hit }
}

