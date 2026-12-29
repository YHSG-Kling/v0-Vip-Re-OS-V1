import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { verifyStripeWebhook } from "@/lib/billing/stripe-webhook-secrets"
import { mapStripeEventToStatus, normalizeTier } from "@/lib/kernel/vendor-subscription"
import { withActionLedger, doorTrust } from "@/lib/kernel/action-ledger"
import { stripeSubscriptionRef } from "@/lib/billing/stripe-status"
import {
  applyVendorPayoutProviderEvent,
  releaseEarningsOfFailedPayout,
  VENDOR_PAYOUT_COMPLETION_EVENTS,
} from "@/lib/vendors/vendor-payout-events"

/**
 * VENDOR SUBSCRIPTION WEBHOOK — the vendor-pays-platform billing lifecycle. Handles subscription
 * created/updated/deleted + invoice payment_succeeded/failed, resolves the vendor's marketplace profile
 * (by subscription metadata or Stripe customer id), and applies the status via applyVendorSubscriptionEvent
 * (payment_failed → past_due; cancellation → canceled + account suspended). This is the vendor-side
 * sibling of /api/billing/webhook (brokerage billing).
 *
 * ── WHOSE STRIPE ACCOUNT SIGNS THIS ENDPOINT ────────────────────────────────
 *
 * VENDOR_PLATFORM_TIER (lib/vendors/vendor-money-directions.ts): the vendor pays
 * the PLATFORM for its own marketplace tier. The platform is the payee, so the
 * platform is the merchant and the platform's account signs — see
 * lib/billing/stripe-account-scope.ts, which states that rule once for every path.
 *
 * The secret is no longer the single hardcoded STRIPE_VENDOR_WEBHOOK_SECRET read
 * inline. `verifyStripeWebhook` resolves the platform's signing secret for THIS
 * endpoint (the platform credential's config.vendor_webhook_secret, else
 * STRIPE_VENDOR_WEBHOOK_SECRET) and then every tenant's, and names who signed —
 * so a tenant's own-account delivery landing here is refused BY NAME rather than
 * dismissed as a bad signature.
 *
 * A tenant-signed delivery is refused ON THE SUBSCRIPTION LANE:
 * `vendor_marketplace_profiles` is the platform's record of what a vendor owes
 * the PLATFORM, and a tenant's Stripe account has no authority over it. Without
 * that check any tenant with a Stripe account could suspend or reinstate any
 * vendor by emitting a subscription event carrying that vendor's profile id in
 * metadata.
 *
 * ── PAYOUT COMPLETION LANE (added 2026-08-27) ───────────────────────────────
 * The same endpoint also closes the vendor PAYOUT ledger: transfer.created /
 * transfer.reversed (the Transfer initiateVendorPayout creates on the
 * BROKERAGE's account) and payout.paid / payout.failed (the po_… ids
 * vendor_payouts.stripe_payout_id can carry) land on vendor_payouts.status +
 * completed_at via lib/vendors/vendor-payout-events.ts. That money is the
 * BROKERAGE's, so tenant-signed deliveries are legitimate there — scoped to the
 * signing tenant's own rows inside the applier, never widened by metadata.
 */
export async function POST(req: NextRequest) {
  const sig = req.headers.get("stripe-signature")
  if (!sig) return NextResponse.json({ error: "missing signature" }, { status: 400 })

  const body = await req.text()
  const verification = await verifyStripeWebhook({ endpoint: "vendor_marketplace", body, signature: sig })

  if (verification.status === "no_candidates") {
    console.error("[Vendor Webhook] REFUSED —", verification.message)
    return NextResponse.json({ error: verification.message }, { status: 500 })
  }
  if (verification.status === "unreadable") {
    // Fail CLOSED: we could not check, so we do not claim the sender is wrong.
    // 503 invites Stripe's retry once the credential store is readable again.
    console.error("[Vendor Webhook] REFUSED —", verification.message)
    return NextResponse.json({ error: verification.message }, { status: 503 })
  }
  if (verification.status === "unverified") {
    console.error("[Vendor Webhook] REFUSED —", verification.message)
    return NextResponse.json({ error: `signature verification failed: ${verification.message}` }, { status: 400 })
  }

  const event: import("stripe").Stripe.Event = verification.event

  // ── PAYOUT COMPLETION (owner ruling 2026-08-27: "the vendor payout completed
  // at should come from the providers event completion") ─────────────────────
  //
  // initiateVendorPayout creates a TRANSFER on the BROKERAGE's Stripe account
  // ({ side: "tenant" }), so these deliveries are legitimately signed by a
  // TENANT (direct-mode brokerage) or by the PLATFORM (connect-mode brokerages
  // bank under the platform's account). This lane therefore runs BEFORE the
  // platform-only refusal below, which exists to protect the SUBSCRIPTION
  // ledger (money the vendor owes the PLATFORM) — a different authority
  // question from a brokerage's own payout ledger. Cross-tenant honesty lives
  // inside the applier: the row is found by the stripe id STORED ON IT, and a
  // tenant-signed delivery is refused unless the row's brokerage_id IS the
  // signing tenant (never trusted from event metadata).
  if (VENDOR_PAYOUT_COMPLETION_EVENTS[String(event.type)]) {
    const svc = createServiceClient()
    const obj = event.data.object as { id?: string } | null
    // VendorPayoutDbClient is the STRUCTURAL slice of the supabase client the
    // applier touches (so the simulator can stub it); the real client's chained
    // builders are thenables rather than Promises, hence the seam cast here.
    const result = await applyVendorPayoutProviderEvent(
      svc as unknown as import("@/lib/vendors/vendor-payout-events").VendorPayoutDbClient,
      {
      eventType: String(event.type),
      stripeObjectId: obj?.id ?? null,
      // The PROVIDER's event time — the ruling says completion comes from the
      // provider's event, so completed_at records Stripe's clock, not ours.
      eventCreatedAtIso: new Date(event.created * 1000).toISOString(),
      signer: { ownerType: verification.ownerType, ownerId: verification.ownerId },
    })
    // A PAYOUT THAT FAILED GIVES ITS EARNINGS BACK (wave 155). The payout claimed its earnings before the money moved; a reversal
    // means the vendor is still owed them. Run on the first delivery AND on a redelivery (the release is safe to repeat and never
    // frees an earning a later live payout carries — lib/vendors/vendor-payout-events.ts). A refused release answers 500 so
    // Stripe redelivers and it is tried again; it is never reported as recorded.
    let earningsReleased: number | undefined
    if ((result.outcome === "applied" || result.outcome === "replay") && result.status === "failed") {
      const release = await releaseEarningsOfFailedPayout(svc, result.payoutId)
      if (!release.ok) {
        console.error("[Vendor Webhook] payout", result.payoutId, "failed but its earnings were NOT released —", release.error)
        await parkVendorEvent(event, "payout", { ownerType: verification.ownerType, ownerId: verification.ownerId }, release.error ?? "earnings not released")
        return NextResponse.json({ ok: false, error: `payout ${result.payoutId} recorded as failed, but its earnings were not released: ${release.error}` }, { status: 500 })
      }
      earningsReleased = release.released
    }
    switch (result.outcome) {
      case "applied":
        return NextResponse.json({ ok: true, applied: true, payoutId: result.payoutId, status: result.status, completedAt: result.completedAt, ...(earningsReleased === undefined ? {} : { earningsReleased }) })
      case "replay":
        return NextResponse.json({ ok: true, applied: false, replay: true, payoutId: result.payoutId, status: result.status, ...(earningsReleased === undefined ? {} : { earningsReleased }) })
      case "stale_transition":
        console.warn("[Vendor Webhook] payout event out of order —", result.message)
        return NextResponse.json({ ok: true, applied: false, reason: result.message })
      case "unmatched":
        // A FINDING, not a success (§3): logged loudly, acknowledged with
        // applied:false. 200 on purpose — transfers that are not vendor payouts
        // (agent commission disbursements ride the same v1/transfers) land here
        // by design, and a 5xx would make Stripe redeliver them forever.
        console.warn("[Vendor Webhook] FINDING — payout event matched no ledger row:", result.message)
        return NextResponse.json({ ok: true, applied: false, reason: result.message })
      case "refused_cross_tenant":
        console.error("[Vendor Webhook] REFUSED —", result.message, "event:", event.type)
        return NextResponse.json({ ok: true, applied: false, reason: result.message })
      case "error":
        // Fail closed + retryable: a refused read/update, or an update that
        // matched 0 rows, is answered 500 so Stripe redelivers.
        console.error("[Vendor Webhook] payout event NOT recorded —", result.message)
        await parkVendorEvent(event, "payout", { ownerType: verification.ownerType, ownerId: verification.ownerId }, result.message)
        return NextResponse.json({ ok: false, error: result.message }, { status: 500 })
    }
  }

  if (verification.ownerType !== "platform") {
    const reason =
      `Delivery to /api/webhooks/stripe/vendor was signed by ${verification.ownerType} ${verification.ownerId}'s own Stripe account. ` +
      `The vendor marketplace tier is money the vendor pays the PLATFORM (VENDOR_PLATFORM_TIER), so only platform-signed events may ` +
      `move a vendor's subscription status. Refusing.`
    console.error("[Vendor Webhook] REFUSED —", reason, "event:", event.type)
    return NextResponse.json({ ok: true, applied: false, reason }, { status: 200 })
  }

  try {
    const obj = event.data.object as any
    const metaProfileId: string | null = obj?.metadata?.vendor_profile_id ?? obj?.parent?.subscription_details?.metadata?.vendor_profile_id ?? obj?.subscription_details?.metadata?.vendor_profile_id ?? null
    const customerId: string | null = typeof obj?.customer === "string" ? obj.customer : null
    const subscriptionId: string | null = obj?.id && String(event.type).startsWith("customer.subscription") ? obj.id : stripeSubscriptionRef(obj)

    // Resolve the vendor profile: by metadata first, else by Stripe customer id.
    const svc = createServiceClient()
    let profileId: string | null = metaProfileId
    if (!profileId && customerId) {
      const { data } = await svc.from("vendor_marketplace_profiles").select("id").eq("stripe_customer_id", customerId).maybeSingle()
      profileId = (data as { id?: string } | null)?.id ?? null
    }
    if (!profileId) {
      // Not a vendor-subscription event we own (e.g. a brokerage customer) — acknowledge and ignore.
      return NextResponse.json({ ok: true, ignored: true })
    }

    const result = await applyVendorSubscriptionEvent({
      vendorProfileId: profileId,
      eventType: event.type,
      stripeStatus: obj?.status ?? null,
      stripeSubscriptionId: subscriptionId,
      stripeCustomerId: customerId,
      tier: obj?.metadata?.vendor_tier ?? null,
      eventId: String(event.id),
      eventCreatedAtIso: new Date(event.created * 1000).toISOString(),
    })
    if ("held" in result) {
      await parkVendorEvent(event, "subscription", { ownerType: verification.ownerType, ownerId: verification.ownerId }, result.held, profileId)
      return NextResponse.json({ ok: false, error: result.held }, { status: 500 })
    }
    return NextResponse.json({ ok: true, ...result })
  } catch (err: any) {
    await parkVendorEvent(event, "subscription", { ownerType: verification.ownerType, ownerId: verification.ownerId }, err?.message ?? String(err))
    return NextResponse.json({ ok: false, error: err?.message ?? String(err) }, { status: 500 })
  }
}

/**
 * A DELIVERY THAT COULD NOT BE RECORDED IS KEPT (wave 159 round Z, lane ZB — Z18 / RA13). Every 500 above already invites
 * Stripe's own bounded redelivery (about three days); once that stops, the event used to be gone. It is parked as an ingress
 * dead letter keyed by the Stripe event id (a duplicate delivery parks nothing new) and the daily reconciler
 * (lib/kernel/ingress-reconciliation.ts) replays a PAYOUT event through the same monotonic applier and reconciles a
 * SUBSCRIPTION event against its own receipt (never re-applied blind); one that never lands ages to abandonment and reaches a
 * person. Only a VERIFIED event is parked — an unverified body is never stored. Never throws (parkIngressEvent is best-effort).
 */
async function parkVendorEvent(
  event: import("stripe").Stripe.Event,
  lane: "payout" | "subscription",
  signer: { ownerType: string; ownerId: string },
  error: string,
  vendorProfileId: string | null = null,
): Promise<void> {
  const { parkIngressEvent } = await import("@/lib/kernel/ingress-continuity")
  const obj = event.data.object as { id?: string } | null
  await parkIngressEvent(createServiceClient(), {
    provider: "stripe", eventKind: "stripe_vendor_event", externalRef: String(event.id),
    payload: {
      lane, event_id: String(event.id), event_type: String(event.type), stripe_object_id: obj?.id ?? null,
      event_created_at: new Date(event.created * 1000).toISOString(), signer_owner_type: signer.ownerType, signer_owner_id: signer.ownerId,
      vendor_profile_id: vendorProfileId, error: String(error).slice(0, 300),
    },
  })
}

/**
 * THE ONE ORDERING READ for a vendor's Stripe subscription events (wave 159 Dec 23 round B, lane MN2b — review B P1-4 / P2-1).
 * Stripe does not promise order, so an event OLDER than one already applied never moves the status back — in EITHER direction and
 * on EITHER path. Two records hold what was applied: the executed receipts of the ledgered path (agent_action_ledger
 * vendor.subscription.apply_provider_event, its detail.event_created_at) and the restrictive events applied without a tenant
 * (self_heal_events, brokerage NULL, detail.applied true). Before, each path read only its own record: a cancellation applied
 * without a tenant was undone by an older 'active' redelivered once the seat had its brokerage (P1-4), and an old failed payment
 * retried after the seat lost its tenant restricted a vendor a newer receipt had reinstated (P2-1). The receipts are read by the
 * profile (the subject our own row names) across every tenant the seat has belonged to — timestamps only, for ordering; nothing
 * read here is shown or written anywhere. A refused read is an error: the caller holds the event (500 → Stripe redelivers).
 */
async function vendorEventOrder(svc: ReturnType<typeof createServiceClient>, vendorProfileId: string, eventId: string, eventCreatedAtIso: string | null | undefined): Promise<{ ok: true; newerApplied: boolean; appliedTenantless: boolean } | { ok: false; error: string }> {
  const [receipts, tenantless] = await Promise.all([
    svc.from("agent_action_ledger").select("detail").eq("action", "vendor.subscription.apply_provider_event").eq("subject_type", "vendor_marketplace_profile")
      .eq("subject_id", vendorProfileId).eq("status", "executed").order("created_at", { ascending: false }).limit(200),
    svc.from("self_heal_events").select("subject, detail").is("brokerage_id", null).eq("detail->>vendor_profile_id", vendorProfileId).eq("detail->>applied", "true").limit(500),
  ])
  if (receipts.error) return { ok: false, error: `the order of this vendor's earlier events could not be read: ${receipts.error.message}` }
  if (tenantless.error) return { ok: false, error: `this vendor's earlier tenantless events could not be read (${tenantless.error.message})` }
  type Applied = { subject?: string | null; detail?: { event_created_at?: string | null } | null }
  const applied = [...((receipts.data ?? []) as Applied[]), ...((tenantless.data ?? []) as Applied[])]
  const at = eventCreatedAtIso ? Date.parse(eventCreatedAtIso) : NaN
  return {
    ok: true,
    appliedTenantless: ((tenantless.data ?? []) as Applied[]).some((r) => r.subject === `stripe_vendor:${eventId}`),
    newerApplied: Number.isFinite(at) && applied.some((r) => { const t = Date.parse(String(r.detail?.event_created_at ?? "")); return Number.isFinite(t) && t > at }),
  }
}

/**
 * THE VENDOR SUBSCRIPTION APPLIER — moved here from app/actions/vendor-billing.ts (wave 155, lane 155R5).
 * It was an EXPORT of a "use server" file, which made it a public HTTP endpoint (CLAUDE.md §4): any caller could
 * name any vendorProfileId and suspend or reinstate that vendor without the Stripe signature this route checks.
 * It now runs only behind verifyStripeWebhook + the platform-signer refusal above.
 *
 * RECEIPT (G13): the write runs inside withActionLedger, actor = the provider of record (system / stripe_webhook),
 * keyed `stripe_vendor:<event.id>` — a redelivered event replays the first outcome and adds no second row; a failed
 * write re-claims on Stripe's retry. Tenant of the receipt = the vendor seat's users.brokerage_id read from OUR row,
 * never from event metadata. A seat with NO TENANT OF RECORD (or a profile / seat read that was refused) is HELD, never
 * applied unledgered (wave 159 Dec 23, lane MN — RA13): an escalated exception on the tenantless ledger (self_heal_events,
 * once per event), parked by the route, answered 500 — see the TOMBSTONE at the branch below. Except the RESTRICTIVE
 * direction (round B, lane MN2 — P2-5): a cancellation / failed payment / suspension is applied to the profile its Stripe ids
 * name, status fields only, and recorded there (applied: true); a reinstatement is still held.
 * A non-acting claim (in flight / unknown / ledger refused) applies nothing and answers 500 so Stripe redelivers.
 */
async function applyVendorSubscriptionEvent(input: {
  vendorProfileId: string
  eventType: string
  stripeStatus?: string | null
  stripeSubscriptionId?: string | null
  /** the event's Stripe customer id — with the subscription id, what ties a tenantless restrictive event to the profile (lane MN2). */
  stripeCustomerId?: string | null
  tier?: string | null
  eventId: string
  /** the PROVIDER's event time — an older event delivered after a newer one never moves the status back (RA13). */
  eventCreatedAtIso?: string | null
}): Promise<{ status: string; suspended: boolean; stale?: true } | { held: string }> {
  const svc = createServiceClient()
  const mapped = mapStripeEventToStatus(input.eventType, input.stripeStatus)
  const update: Record<string, unknown> = { subscription_status: mapped.status, updated_at: new Date().toISOString() }
  if (input.stripeSubscriptionId) update.stripe_subscription_id = input.stripeSubscriptionId
  if (input.tier) update.subscription_tier = normalizeTier(input.tier)
  if (mapped.suspendAccount) update.status = "suspended"
  else if (mapped.status === "active") update.status = "approved"
  const result = { status: mapped.status, suspended: mapped.suspendAccount }
  const write = async (): Promise<{ saved: boolean; error: string | null }> => {
    const { error: subStatusErr } = await svc.from("vendor_marketplace_profiles").update(update).eq("id", input.vendorProfileId)
    if (subStatusErr) console.error(`[vendor-billing] vendor subscription status NOT saved: ${subStatusErr.message}`)
    return { saved: !subStatusErr, error: subStatusErr?.message ?? null }
  }

  const { data: prof, error: profErr } = await svc.from("vendor_marketplace_profiles").select("user_id").eq("id", input.vendorProfileId).maybeSingle()
  const vendorUserId = (prof as { user_id?: string | null } | null)?.user_id ?? null
  let brokerageId: string | null = null
  let seatErr: { message: string } | null = null
  if (vendorUserId) {
    const seatRead = await svc.from("users").select("brokerage_id").eq("id", vendorUserId).maybeSingle()
    seatErr = seatRead.error
    if (seatErr) console.error(`[Vendor Webhook] vendor seat tenant read refused — receipt cannot be keyed: ${seatErr.message}`)
    brokerageId = (seatRead.data as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  }
  if (!brokerageId) {
    // TOMBSTONE (wave 159 Dec 23, lane MN — RA13): this branch used to APPLY the event "exactly as before, unledgered" — no receipt
    // to order it (an older 'active' delivered after a cancellation reinstated the vendor), and a REFUSED profile or seat read
    // read as "no tenant" and applied blind. Survivor: the HELD path below + parkVendorEvent (this file) + the ingress
    // reconciler's subscription lane (lib/kernel/ingress-reconciliation.ts replayParkedStripeVendorEvent), which reconciles ONLY
    // from a `stripe_vendor:<event id>` receipt and otherwise ages the letter to a person. The action ledger cannot hold it:
    // agent_action_ledger.brokerage_id is NOT NULL with an FK to brokerages (measured live 2026-12-23) and a marketplace vendor
    // profile has no tenant of its own (lib/vendors/vendor-platform-identity.ts), so a receipt here would have to be filed under
    // a tenant that does not own it. Nothing is applied without a receipt: the event is HELD as a named exception (500 — Stripe
    // redelivers; parked by its verified event id; a person fixes the seat's tenant and the redelivery applies it ledgered).
    const why = profErr ? `the vendor profile could not be read (${profErr.message})`
      : !prof ? `vendor profile ${input.vendorProfileId} does not exist`
      : !vendorUserId ? `vendor profile ${input.vendorProfileId} has no seat`
      : seatErr ? `the vendor seat's tenant could not be read (${seatErr.message})`
      : `the vendor seat of profile ${input.vendorProfileId} belongs to no brokerage`
    const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
    const subject = `stripe_vendor:${input.eventId}`
    // THE RESTRICTIVE DIRECTION STILL BINDS (wave 159 Dec 23 round B, lane MN2 — independent review A, P2-5). Holding EVERY
    // tenantless event meant a cancellation, a failed payment or a suspension of a vendor whose seat lost its brokerage left the
    // vendor live and listed until a person fixed the seat — the provider had said stop, and nothing stopped. Now an event that
    // only TAKES AWAY (canceled / past_due / suspended, lib/kernel/vendor-subscription.ts mapStripeEventToStatus) is applied to the
    // vendor's OWN profile — the one this event's Stripe customer or subscription id is recorded on (a metadata-named profile the
    // Stripe ids do not tie is not enough) — touching only its status fields, pinned to the profile id AND the matching Stripe id,
    // counted. It is recorded on the tenantless self-heal ledger (escalated, applied: true — a person still gives the seat its
    // brokerage) and that record is read back: one that cannot be confirmed holds the event (500 → redelivery applies the same
    // status again and records it). A redelivery of an applied event writes nothing; an event OLDER than one already applied — on
    // either path (vendorEventOrder, MN2b) — is stale. The PERMISSIVE direction (active / trialing — a reinstatement) is still HELD below: nothing grants without a
    // tenant's receipt.
    const restrictive = mapped.suspendAccount || mapped.status === "past_due" || mapped.status === "canceled"
    let restrictiveWhy: string | null = null
    if (restrictive && !profErr && prof) {
      const { data: ids, error: idsErr } = await svc.from("vendor_marketplace_profiles").select("stripe_customer_id, stripe_subscription_id").eq("id", input.vendorProfileId).maybeSingle()
      const own = ids as { stripe_customer_id?: string | null; stripe_subscription_id?: string | null } | null
      // MN2b (review B P2-2): the SUBSCRIPTION ties first. When the profile records a subscription and the event names another, the
      // event is about a superseded subscription — it never suspends the vendor's current one (held, by name). The customer id
      // ties only an event that names no subscription, or a profile that records none.
      const recordedSub = own?.stripe_subscription_id || null
      const eventSub = input.stripeSubscriptionId || null
      const otherSub = !!recordedSub && !!eventSub && recordedSub !== eventSub
      const tiedBy: { col: "stripe_customer_id" | "stripe_subscription_id"; value: string } | null = idsErr || !own || otherSub ? null
        : recordedSub && eventSub ? { col: "stripe_subscription_id", value: eventSub }
          : input.stripeCustomerId && own.stripe_customer_id === input.stripeCustomerId ? { col: "stripe_customer_id", value: input.stripeCustomerId }
            : null
      if (idsErr) restrictiveWhy = `the profile's Stripe ids could not be read (${idsErr.message})`
      else if (otherSub) restrictiveWhy = `the event is for Stripe subscription ${eventSub}, not the one recorded on the profile (${recordedSub}) — a superseded subscription never suspends the vendor`
      else if (!tiedBy) restrictiveWhy = "the event's Stripe customer / subscription id is not the one recorded on the profile"
      else {
        const order = await vendorEventOrder(svc, input.vendorProfileId, input.eventId, input.eventCreatedAtIso)
        if (!order.ok) restrictiveWhy = order.error
        else {
          if (order.appliedTenantless) return result
          if (order.newerApplied) return { ...result, stale: true }
          const restrict: Record<string, unknown> = { subscription_status: mapped.status, updated_at: new Date().toISOString(), ...(mapped.suspendAccount ? { status: "suspended" } : {}) }
          const { data: hit, error: upErr } = await svc.from("vendor_marketplace_profiles").update(restrict).eq("id", input.vendorProfileId).eq(tiedBy.col, tiedBy.value).select("id")
          const n = Array.isArray(hit) ? hit.length : 0
          if (upErr || n !== 1) restrictiveWhy = upErr ? `the restrictive status was not saved (${upErr.message})` : `the restrictive status write matched ${n} profiles`
          else {
            await recordSelfHeal(svc, {
              brokerageId: null, domain: "data_flow", subject, action: "applied_restrictive_status", outcome: "escalated",
              detail: { flow: "stripe_vendor_event_orphan", provider: "stripe", lane: "subscription", event_type: input.eventType, vendor_profile_id: input.vendorProfileId, reason: `no_tenant_of_record: ${why}`, applied: true, direction: "restrictive", tied_by: tiedBy.col, mapped_status: mapped.status, suspended: mapped.suspendAccount, event_created_at: input.eventCreatedAtIso ?? null },
            })
            const { data: confirmed, error: confirmErr } = await svc.from("self_heal_events").select("id").is("brokerage_id", null).eq("subject", subject).eq("detail->>applied", "true").limit(1)
            if (!confirmErr && Array.isArray(confirmed) && confirmed.length === 1) {
              console.error(`[Vendor Webhook] EXCEPTION — ${input.eventType} ${input.eventId} APPLIED (restrictive, no tenant of record): ${why}`)
              return result
            }
            restrictiveWhy = "the restrictive status was saved but its record on the self-heal ledger could not be confirmed — held so the redelivery records it"
          }
        }
      }
    }
    console.error(`[Vendor Webhook] EXCEPTION — ${input.eventType} ${input.eventId} HELD, not applied: ${why}${restrictiveWhy ? ` (restrictive: ${restrictiveWhy})` : ""}`)
    // The exception is LEDGERED at once on the platform's tenantless ledger (self_heal_events, the same flow the reconciler
    // escalates — FLOW_CONTRACTS.stripe_vendor_event_orphan), once per event: a redelivery of the same held event adds no row.
    const { data: prior, error: priorErr } = await svc.from("self_heal_events").select("id").is("brokerage_id", null).eq("subject", subject).eq("outcome", "escalated").limit(1)
    if (priorErr || !Array.isArray(prior) || prior.length === 0) {
      await recordSelfHeal(svc, {
        brokerageId: null, domain: "data_flow", subject, action: "none", outcome: "escalated",
        detail: { flow: "stripe_vendor_event_orphan", provider: "stripe", lane: "subscription", event_type: input.eventType, vendor_profile_id: input.vendorProfileId, reason: `no_tenant_of_record: ${why}`, applied: false, direction: restrictive ? "restrictive" : "permissive", ...(restrictiveWhy ? { restrictive_not_applied: restrictiveWhy } : {}) },
      })
    }
    return { held: `no_tenant_of_record: ${why} — the event was held, not applied without a receipt${restrictiveWhy ? ` (${restrictiveWhy})` : ""}; give the vendor's seat its brokerage, then redeliver the event` }
  }

  // WAVE 159 round Z (lane ZB, RA13 — out-of-order delivery): Stripe does not promise order, so a `subscription.updated (active)`
  // delivered after the `subscription.deleted` it preceded used to reinstate a cancelled vendor. The receipts of this vendor's
  // applied events carry the provider's event time; an event OLDER than one already applied settles `skipped` and writes nothing.
  // The ordering read is part of the decision, so a refused read holds the event (500 → Stripe redelivers, and it is parked).
  // MN2b (review B P1-4): the ONE ordering read (vendorEventOrder) — this vendor's executed receipts AND the restrictive events
  // applied without a tenant. An older event redelivered after the seat got its brokerage never undoes a newer tenantless one.
  const ledgeredWrite = async (): Promise<{ saved: boolean; error: string | null; stale?: true }> => {
    const order = await vendorEventOrder(svc, input.vendorProfileId, input.eventId, input.eventCreatedAtIso)
    if (!order.ok) return { saved: false, error: order.error }
    if (order.newerApplied) return { saved: false, error: null, stale: true }
    return write()
  }

  let held: string | null = null
  const applied = await withActionLedger(
    {
      brokerageId,
      action: "vendor.subscription.apply_provider_event",
      actor: { type: "system" }, ...doorTrust("signature_verified_provider"),
      subject: { type: "vendor_marketplace_profile", id: input.vendorProfileId },
      idempotencyKey: `stripe_vendor:${input.eventId}`,
      reasonCode: "SUBSCRIPTION_LIFECYCLE",
      riskClass: "FINANCIAL",
      systemSource: "stripe_webhook",
      detail: { event_type: input.eventType, mapped_status: mapped.status, suspended: mapped.suspendAccount, event_created_at: input.eventCreatedAtIso ?? null },
    },
    ledgeredWrite,
    {
      settle: (w) => w.saved
        ? { status: "executed", outcome: mapped.status, provider: "stripe", providerRef: input.eventId }
        : w.stale
          ? { status: "skipped", outcome: "stale_out_of_order", provider: "stripe", providerRef: input.eventId, error: "an event newer than this one was already applied — nothing written" }
          : { status: "failed", outcome: "write_refused", provider: "stripe", providerRef: input.eventId, error: w.error },
      replay: (claim) => {
        if (claim.kind !== "replay") held = claim.kind === "refused" ? claim.error : `an earlier delivery of ${input.eventId} is ${claim.kind}`
        return { saved: claim.kind === "replay", error: null }
      },
    },
  )
  // A refused write is NOT a success (wave 159 round Z, lane ZB): it used to answer 200, so Stripe never redelivered the event
  // the receipt said would "re-claim on Stripe's retry". It is held now — 500, parked, and the failed receipt re-claims.
  if (!held && !applied.saved && !applied.stale) held = applied.error ?? `the vendor's status for ${input.eventId} was not saved`
  if (held) return { held }
  return applied.stale ? { ...result, stale: true } : result
}
