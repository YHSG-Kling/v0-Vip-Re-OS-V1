/**
 * lib/lead-pipeline/contact-signal-rescrape.ts
 *
 * Lifecycle re-scrape hooks — when a contact's actionable signal changes (TCPA consent flips on,
 * deal stage advances to under_contract, an inspection completes, etc.) we fire a targeted
 * re-enrichment / re-valuation rather than waiting for the daily cron sweep. Cheaper than blind
 * sweeps + faster signal-to-action.
 *
 * The map below names every signal that triggers a refresh; the dispatch is a single function
 * `triggerSignalRescrape` callers invoke after the underlying state change is persisted. Each
 * task is best-effort and uses the bounded gateway path (never throws, healer observes).
 */
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"

export type ContactSignal =
  | "tcpa_consent_granted"           // contact opted in to phone/SMS → re-check PDL phone validity
  | "deal_under_contract"            // transaction stage flipped → refresh RentCast AVM for the property
  | "inspection_completed"           // refresh property valuation + comps (post-inspection price gap)
  | "appraisal_completed"            // same — value may have shifted
  | "address_changed"                // re-verify mailing address (Lob) + re-pull PDL with new address
  | "email_changed"                  // tier-3 PDL email/validate on the new address
  | "phone_changed"                  // re-pull PDL to confirm new phone is reachable
  | "address_undeliverable"        // Lob ruled the held address out / a piece came back: the PDL re-pull ONLY, through the one queue

export interface SignalRescrapeResult {
  contactId:   string
  signal:      ContactSignal
  tasks:       Array<{ name: string; ok: boolean; via?: string; error?: string; cost?: number }>
  totalCost:   number
}

export async function triggerSignalRescrape(params: {
  contactId: string
  signal:    ContactSignal
  /** The caller's gated tenant: a contact of any other tenant is refused. */
  brokerageId?: string
}): Promise<SignalRescrapeResult> {
  const out: SignalRescrapeResult = { contactId: params.contactId, signal: params.signal, tasks: [], totalCost: 0 }
  const svc = createServiceClient()
  const { data: contact } = await svc
    .from("contacts")
    .select("id, first_name, last_name, email, phone, mailing_address, mailing_city, mailing_state, mailing_zip, brokerage_id")
    .eq("id", params.contactId)
    .maybeSingle()
  if (!contact || (params.brokerageId && contact.brokerage_id !== params.brokerageId)) {
    out.tasks.push({ name: "load_contact", ok: false, error: "contact not found" })
    return out
  }
  const addr  = [contact.mailing_address, contact.mailing_city, contact.mailing_state, contact.mailing_zip].filter(Boolean).join(", ")
  const fullName = [contact.first_name, contact.last_name].filter(Boolean).join(" ")

  // No second Lob check for an address just ruled out, and no direct provider call: the one queue and its repurchase guard.
  if (params.signal === "address_undeliverable") {
    const { queueContactEnrichment } = await import("@/lib/enrichment/contact-enrichment-core")
    const { MAIL_ADDRESS_ENRICHMENT_TRIGGER } = await import("@/lib/enrichment/identifier-guard")
    const q = await queueContactEnrichment({ contactId: contact.id as string, brokerageId: contact.brokerage_id as string, triggerType: MAIL_ADDRESS_ENRICHMENT_TRIGGER, supabase: svc })
    out.tasks.push({ name: "enrichment_queue", ok: q.queued || q.reason === "already_queued", via: q.reason ?? "queued", error: q.error })
    return out
  }

  // Per-signal task plan — additive (more than one task may fire for a single signal).
  const wantPdl     = ["tcpa_consent_granted", "address_changed", "email_changed", "phone_changed"].includes(params.signal)
  const wantAddrChk = ["address_changed"].includes(params.signal)
  const wantEmailValidate = ["email_changed"].includes(params.signal)
  const wantAvm     = ["deal_under_contract", "inspection_completed", "appraisal_completed"].includes(params.signal)

  if (wantPdl && (fullName || contact.email || contact.phone)) {
    try {
      const { skipTraceWithPeopleData } = await import("@/lib/external/peopledata-client")
      const r = await skipTraceWithPeopleData({
        capability: "owner_contact", // wave 157 (157K, D04): contact-point re-check — redundant (Versium)
        name: fullName || undefined, email: contact.email ?? undefined, phone: contact.phone ?? undefined, address: addr || undefined,
      })
      out.tasks.push({ name: "pdl_skip_trace", ok: !!r.data, cost: r.cost })
      out.totalCost += r.cost
    } catch (e) { out.tasks.push({ name: "pdl_skip_trace", ok: false, error: (e as Error).message }) }
  }

  if (wantEmailValidate && contact.email) {
    try {
      const { verifyEmailDeep } = await import("@/lib/external/email-verifier")
      const v = await verifyEmailDeep(contact.email)
      // Write the verified flag back so the canonical gate sees it.
      await svc.from("contacts").update({ email_verified: v.verified }).eq("id", contact.id)
      out.tasks.push({ name: "email_verify_deep", ok: true, via: `tier-${v.tier}`, cost: v.cost })
      out.totalCost += v.cost
    } catch (e) { out.tasks.push({ name: "email_verify_deep", ok: false, error: (e as Error).message }) }
  }

  if (wantAddrChk && contact.mailing_address) {
    try {
      const { verifyAddressViaLob } = await import("@/lib/external/lob-address-verify")
      const r = await verifyAddressViaLob({
        primary_line: contact.mailing_address as string,
        city:         contact.mailing_city  ?? undefined,
        state:        contact.mailing_state ?? undefined,
        zip_code:     contact.mailing_zip   ?? undefined,
      })
      if (r.data) {
        // Flip mailing_address_verified per Lob's deliverability verdict.
        // The error is READ. The task below reports ok:true and the Lob call was
        // PAID FOR — a refused flag means the money was spent and the verdict that
        // gates direct-mail spend never landed on the row.
        const { error: addrFlagError } = await svc.from("contacts").update({ mailing_address_verified: r.data.verified }).eq("id", contact.id)
        if (addrFlagError) {
          out.tasks.push({ name: "lob_address_verify", ok: false, error: `verified but NOT persisted: ${addrFlagError.message}`, cost: r.cost })
        } else {
          out.tasks.push({ name: "lob_address_verify", ok: true, cost: r.cost })
        }
      } else {
        out.tasks.push({ name: "lob_address_verify", ok: false, error: "Lob not configured" })
      }
      out.totalCost += r.cost
    } catch (e) { out.tasks.push({ name: "lob_address_verify", ok: false, error: (e as Error).message }) }
  }

  if (wantAvm && addr) {
    try {
      // FIX (wave 70, lane 70C): this used to read RENTCAST_API_KEY and call
      // callRentcastGet directly — a second, unmetered RentCast door that booked no
      // vendor-ledger row (the flat `cost: 0.01` above was a display-only guess, never
      // logged to vendor_usage_tracking) and skipped the platform vendor-budget gate
      // every other RentCast caller in the tree goes through
      // (lib/property/rentcast.ts::gateRentcast). Routed through the ONE metered
      // client so every RentCast request is booked at RENTCAST_USD_PER_REQUEST — see
      // that constant's own header (lib/property/rentcast.ts) for the derivation.
      if (!contact.brokerage_id) {
        out.tasks.push({ name: "rentcast_avm_refresh", ok: false, error: "contact has no brokerage_id to meter against" })
      } else {
        // Wave 99 (lane 99C, LAW 3): the property_valuation CAPABILITY, not a vendor
        // (lib/avm/provider-chain.ts::requestPropertyValuation — RentCast primary, BatchData backup,
        // a failing provider routed around). Each leg meters itself; `costUsd` is what was actually
        // metered (a 14-day cache hit is $0 — the flat RENTCAST_USD_PER_REQUEST here over-reported it).
        const { requestPropertyValuation } = await import("@/lib/avm/provider-chain")
        const v = await requestPropertyValuation({
          brokerageId: contact.brokerage_id,
          address: addr,
          systemSource: "contact_signal_rescrape",
          contactId: contact.id,
          // This sweep only WARMS the RentCast cache (the value is not used here) — a paid BatchData
          // backup would buy nothing but a warm cache, so it is excluded (owner cost-down rule).
          exclude: ["batchdata"],
        })
        const ok = v.valuation !== null
        out.tasks.push({ name: "rentcast_avm_refresh", ok, cost: v.costUsd })
        out.totalCost += v.costUsd
      }
    } catch (e) { out.tasks.push({ name: "rentcast_avm_refresh", ok: false, error: (e as Error).message }) }
  }

  return out
}
