import { NextRequest, NextResponse } from "next/server"
import { getPlatformStripe } from "@/lib/stripe"
import { verifyStripeWebhook } from "@/lib/billing/stripe-webhook-secrets"
import { createServiceClient } from "@/lib/supabase/service"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { syncBrokeragePlanTier } from "@/lib/billing/sync-plan-tier"
import { setStripeOnboardingByAccount } from "@/lib/connections/vendor-stripe"
import { buildSubscriptionPatch, otherLiveSubscription, upsertBrokerageSubscription, type NormalizedStripeSub } from "@/lib/billing/subscription-activation"
import { deriveSubscriptionSeatState, itemFactsOf, normalizeStripeSubscription, type TierSeatLink } from "@/lib/billing/seat-packages"
import { STRIPE_REFUND_WEBHOOK_EVENTS, TENANT_BILLING_WEBHOOK_EVENTS } from "@/lib/billing/stripe-account-scope"
import { emitSubscriptionTransition, reminderCycle, sendSubscriptionReminder, sendSubscriptionConfirmation, sendCancellationConfirmation, sendPaymentReceipt, sendPaymentFailedNotice, resolveStripeEventTenant, resolveStripeRefundTenant, recordStripeRefund, withStripeEventLedger } from "@/lib/billing/stripe-subscription-ops"
// The tenant-admin roster, DERIVED (CLAUDE.md §4: spread the Set, never retype
// `["broker", "admin", …]`) — lane 140O replaced the inline owner lookup below.
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES, TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import Stripe from "stripe"

/** Every status this webhook moves emits its kernel event (wave 99A, LAW 5) — from the
 *  row's status BEFORE the write (upsertBrokerageSubscription returns it) to the patch's. */
async function emitWebhookTransition(
  brokerageId: string,
  res: { id: string | null; previousStatus?: string | null },
  patch: Record<string, unknown>,
): Promise<void> {
  const to = typeof patch.status === "string" ? patch.status : null
  if (!res.id || !to || (res.previousStatus ?? null) === to) return
  const r = await emitSubscriptionTransition({ brokerageId, subscriptionId: res.id, from: res.previousStatus ?? null, to, source: "webhook" })
  if (!r.ok) console.error("[Billing Webhook] subscription transition event not recorded:", r.error)
}

/** A SECOND subscription is paying while another is in force: the first stays, nothing is cancelled or refunded here. The
 *  exception a person works is ONE append-only 'escalated' row on self_heal_events (exception centre + platform continuity
 *  board), per second subscription. Returns why that ROW is not on file (→ 5xx, redelivered). The bells are best-effort and
 *  never decide the status: a missing recipient is written on the row, not retried until Stripe disables the endpoint. */
async function raiseSecondSubscription(
  svc: ReturnType<typeof createServiceClient>,
  brokerageId: string,
  kept: { id: string; stripe_subscription_id: string; stripe_customer_id: string | null },
  second: { id: string; customer: unknown },
): Promise<string | null> {
  const customer = typeof second.customer === "string" ? second.customer : (second.customer as { id?: string } | null)?.id ?? "unknown"
  const subject = `stripe:second_subscription:${second.id}`
  const { data: prior, error: priorErr } = await svc.from("self_heal_events").select("id")
    .eq("brokerage_id", brokerageId).eq("subject", subject).eq("outcome", "escalated").limit(1)
  if (priorErr) return `second-subscription exception read: ${priorErr.message}`
  if ((prior ?? []).length > 0) return null

  const reason = `Second subscription ${second.id} (customer ${customer}). Kept: ${kept.stripe_subscription_id} (customer ${kept.stripe_customer_id ?? "unknown"}). Not activated; nothing cancelled or refunded — a person must decide in Stripe.`
  let notified = 0
  try {
    const { notifyPlatformStaff } = await import("@/lib/notifications/platform-staff")
    notified = await notifyPlatformStaff(svc, {
      type: "billing_alert", title: "Second subscription is billing — review", body: `Tenant ${brokerageId}. ${reason}`,
      entityType: "brokerage", entityId: brokerageId, priority: "high",
    })
  } catch (err) { console.error("[Billing Webhook] platform staff not notified:", (err as Error)?.message) }
  const recipient = notified > 0 ? "platform_staff" : "no recipient"
  const { error: rowErr } = await svc.from("self_heal_events").insert({
    brokerage_id: brokerageId, domain: "data_flow", subject, action: "none", outcome: "escalated",
    detail: { flow: "stripe_second_subscription", reason, recipient, second_subscription: second.id, second_customer: customer, kept_subscription: kept.stripe_subscription_id },
  })
  if (rowErr) return `second-subscription exception: ${rowErr.message}`

  const body = `A second subscription was started while one is already in force. Your plan is unchanged and the second was not activated. Nothing was cancelled or refunded automatically; it is recorded for platform billing. Reference: ${second.id}.`
  const { data: admins, error: adminErr } = await svc.from("users").select("id").eq("brokerage_id", brokerageId).in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).limit(20)
  const to = (admins ?? []) as Array<{ id: string }>
  const { error: bellErr } = adminErr ? { error: adminErr } : await svc.from("notifications").insert((to.length ? to : [{ id: null }]).map((a) => ({
    user_id: a.id, brokerage_id: brokerageId, type: "billing_alert", title: "Second subscription needs review", body,
    entity_type: "subscription", entity_id: kept.id, priority: "high", channel: "in_app", is_read: false,
  })))
  if (bellErr) console.error("[Billing Webhook] finance admins not told of the second subscription:", bellErr.message)
  return null
}

/** Normalize a Stripe subscription into the shape buildSubscriptionPatch wants,
 *  READING THE ITEMS (wave 79A): the plan item names the tier the tenant is
 *  billed for and the seat-package item's quantity is the seats they bought,
 *  so tier + extra seats follow Stripe on every subscription event. Status
 *  still goes through the ONE shared vocabulary (lib/billing/stripe-status.ts)
 *  — Stripe's 'canceled' / 'unpaid' / 'incomplete' spellings are not values
 *  subscriptions.status can hold, and a rejected write once left a cancelled
 *  tenant on a stale 'active'.
 *
 *  TOMBSTONE: the private `normalizeSub` that lived here moved to
 *  lib/billing/seat-packages.ts::normalizeStripeSubscription (the survivor the
 *  daily reconcile shares). A refused catalog read falls back to
 *  metadata.tier_id for the tier and leaves the seat columns UNTOUCHED (the
 *  patch omits them), never zeroing what a tenant bought. */
async function normalizeSub(svc: ReturnType<typeof createServiceClient>, s: Stripe.Subscription): Promise<NormalizedStripeSub> {
  const { data: tiers, error } = await svc
    .from("subscription_tiers")
    .select("id, tier_name, stripe_price_id, stripe_seat_price_id, seat_package_size")
  if (error) {
    console.error("[Billing Webhook] catalog read refused — tier from metadata only, seat columns left alone:", error.message)
    return normalizeStripeSubscription(s, null)
  }
  const seat = deriveSubscriptionSeatState(itemFactsOf(s as any), (tiers ?? []) as TierSeatLink[])
  if (seat.unmatchedPriceIds.length > 0) console.warn("[Billing Webhook] subscription items not in the catalog:", s.id, seat.unmatchedPriceIds)
  return normalizeStripeSubscription(s, seat)
}

// Stripe webhook handler — THE PLATFORM'S BILLING LEDGER.
// Handles: checkout.session.completed, invoice.paid, invoice.payment_failed,
//          customer.subscription.created, customer.subscription.updated,
//          customer.subscription.deleted, customer.subscription.trial_will_end,
//          account.updated
// — exactly TENANT_BILLING_WEBHOOK_EVENTS (lib/billing/stripe-account-scope.ts),
// the ONE vocabulary the Stripe-SDK registration and the launch checklist
// read; scripts/stripe-webhook-events-guard.ts holds this switch equal to it
// (wave 80A). Add a case → add it there → the registration action enables it.
//
// ── WHOSE STRIPE ACCOUNT SIGNS THIS ENDPOINT ────────────────────────────────
//
// Every event handled below writes the PLATFORM's ledger of what tenants owe US:
// `subscriptions`, `billing_invoices`, `brokerages.plan_tier`, and the Connect
// onboarding flag that gates payouts. The merchant on that money is the platform
// (lib/billing/stripe-account-scope.ts — the account belongs to the PAYEE), so
// the only account whose deliveries may write here is the platform's.
//
// Verification no longer reads one hardcoded env secret. `verifyStripeWebhook`
// walks the platform's signing secret and then every TENANT's, and reports WHICH
// account signed — because with per-tenant Stripe accounts a tenant's own
// deliveries WILL arrive here, and answering them "invalid signature" is
// indistinguishable from an attack and so gets investigated as neither.
//
// A tenant-signed delivery is REFUSED for this ledger, by name. That refusal is
// the tenancy gate CLAUDE.md §4 asks for, in the one form available to a request
// with no session: the principal is the account that signed, and
// `metadata.brokerage_id` is written by whoever owns that account. Accepting a
// tenant-signed event here would let any tenant with a Stripe account move any
// other tenant's subscription row by putting their id in metadata — the IDOR
// shape, cryptographically closed instead of argued about.
/** The subscription confirmation (wave 160 LP2): sent once Stripe's row is linked; the daily sweep is the retry. */
async function confirmByEmail(svc: any, brokerageId: string, stripeSubscriptionId: string | null | undefined): Promise<void> {
  if (!stripeSubscriptionId) return
  const { data: row, error } = await svc.from("subscriptions").select("id, brokerage_id, stripe_subscription_id, created_at")
    .eq("brokerage_id", brokerageId).eq("stripe_subscription_id", stripeSubscriptionId).maybeSingle()
  if (error || !row) { if (error) console.error("[Billing Webhook] confirmation row not read:", error.message); return }
  const r = await sendSubscriptionConfirmation(svc, row)
  if (r.error || r.held) console.error("[Billing Webhook] confirmation not sent:", r.error ?? r.held)
}

/**
 * 02 §5 (legal r3, WIRED BY THIS CHANGE): a cancellation made outside the tenant's own door — in Stripe's customer portal, in the
 * Stripe dashboard, or an immediate end — is confirmed by email on the same rail (sendCancellationConfirmation: once per
 * subscription and end date, so the tenant door's own confirmation of the same end date replays here instead of sending twice).
 * The end date is Stripe's: the scheduled cancel, else the period end of a cancel-at-period-end, else when it ended. The local
 * row is matched on the tenant AND the Stripe id. Best-effort: a send that cannot go tells platform billing.
 */
async function confirmCancellationByEmail(svc: any, brokerageId: string, sub: Stripe.Subscription): Promise<void> {
  // TOMBSTONE (legal r4, P2.2): the end-date rule was written out here; it MOVED to lib/billing/stripe-subscription-ops.ts
  // stripeCancellationEndsAt, which the staff cancel door reads too — one date, one ledger cycle, one email.
  const { stripeCancellationEndsAt } = await import("@/lib/billing/stripe-subscription-ops")
  const endsAt = stripeCancellationEndsAt(sub)
  const { data: row, error } = await svc.from("subscriptions").select("id, brokerage_id")
    .eq("brokerage_id", brokerageId).eq("stripe_subscription_id", sub.id).maybeSingle()
  if (error || !row) { if (error) console.error("[Billing Webhook] cancellation row not read:", error.message); return }
  const r = await sendCancellationConfirmation(svc, row, endsAt)
  if (r.error || r.held) console.error("[Billing Webhook] cancellation confirmation not sent:", r.error ?? r.held)
}

export async function POST(request: NextRequest) {
  const body = await request.text()
  const signature = request.headers.get("stripe-signature")

  if (!signature) {
    return NextResponse.json({ error: "No signature" }, { status: 400 })
  }

  const verification = await verifyStripeWebhook({ endpoint: "tenant_billing", body, signature })

  if (verification.status === "no_candidates") {
    console.error("[Billing Webhook] REFUSED —", verification.message)
    return NextResponse.json({ error: verification.message }, { status: 500 })
  }
  if (verification.status === "unreadable") {
    // Fail CLOSED and say so. A 503 asks Stripe to retry; a 400 would tell the
    // sender their signature was bad when in fact WE could not check it.
    console.error("[Billing Webhook] REFUSED —", verification.message)
    return NextResponse.json({ error: verification.message }, { status: 503 })
  }
  if (verification.status === "unverified") {
    console.error("[Billing Webhook] REFUSED —", verification.message)
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 })
  }

  const event: Stripe.Event = verification.event

  if (verification.ownerType !== "platform") {
    // Signed by a TENANT's own Stripe account. Their money, their ledger — not
    // the platform's subscription ledger, which is the only thing this route
    // writes. 200 so Stripe stops retrying a delivery that will never be
    // applicable; `applied:false` and a reason so it is never mistaken for done.
    const reason =
      `Delivery to /api/billing/webhook was signed by ${verification.ownerType} ${verification.ownerId}'s own Stripe account. ` +
      `This endpoint writes the PLATFORM's billing ledger (what tenants owe the platform) and accepts platform-signed events only. ` +
      `Refusing rather than attributing a tenant-account event to the platform's books.`
    console.error("[Billing Webhook] REFUSED —", reason, "event:", event.type)
    return NextResponse.json({ received: true, applied: false, reason }, { status: 200 })
  }

  // THE PLATFORM's Stripe client, resolved (platform-owned credential row first,
  // STRIPE_SECRET_KEY as the platform's own floor) — never a tenant's.
  const stripe = await getPlatformStripe()

  // Webhook is authenticated by Stripe signature verification above. There is
  // no user session in this request, so the RLS-enforced server client would
  // block every upsert (current_user_brokerage_id() returns null → the
  // billing_invoices_tenant_* and subscriptions_tenant_* policies reject the
  // row). Use the service client.
  const supabase = createServiceClient()

  // AT MOST ONCE PER EVENT ID (wave 140J). The tenant is resolved BEFORE the switch
  // so the whole application of this event is one action-ledger claim keyed by the
  // Stripe event id (lib/billing/stripe-subscription-ops.ts withStripeEventLedger):
  // a redelivery replays the recorded outcome and inserts no second bell, emits no
  // second transition, advances no prospect twice. The row writers inside stay
  // idempotent by their own keys — this guards the side effects around them.
  let eventTenant: string | null
  try {
    if (STRIPE_REFUND_WEBHOOK_EVENTS.includes(event.type)) {
      // A REFUND names its tenant through the Stripe customer → brokerage mapping (legal r3e). A customer no brokerage holds is
      // not ours; one that maps to two brokerages, or whose object names another, is refused — nothing is booked to either.
      const rt = await resolveStripeRefundTenant(stripe, supabase, event)
      if (rt.kind !== "tenant") {
        const reason = rt.kind === "cross_tenant" ? rt.reason : `Stripe customer ${rt.customer ?? "(none)"} is no brokerage's; nothing was booked.`
        console.error(`[Billing Webhook] REFUND NOT BOOKED (${rt.kind}) —`, reason, "event:", event.id, event.type)
        return NextResponse.json({ received: true, applied: false, reason }, { status: 200 })
      }
      eventTenant = rt.brokerageId
    } else {
      eventTenant = await resolveStripeEventTenant(stripe, event)
    }
  } catch (err) {
    // Stripe could not say whose event this is — never acknowledged, so it is redelivered.
    console.error("[Billing Webhook] tenant lookup failed:", (err as Error)?.message)
    return NextResponse.json({ error: "tenant lookup failed" }, { status: 503 })
  }

  try {
    const applied = await withStripeEventLedger({ eventId: event.id, eventType: event.type, brokerageId: eventTenant }, async () => {
    // A REFUSED WRITE IS NOT "APPLIED" (wave 160 F2b). Each one is named here and thrown after the switch: the ledger settles
    // the event 'failed', Stripe gets a 5xx and redelivers, and the redelivery re-claims and re-applies the idempotent writes.
    const refused: string[] = []
    switch (event.type) {
      // ─── CHECKOUT COMPLETED → ACTIVATE + LINK (no duplicate row) ──────────────
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session
        const brokerageId = eventTenant
        if (!brokerageId) { console.error("[Billing Webhook] checkout.session.completed: no brokerage_id"); break }

        // Link the Stripe subscription to the brokerage's EXISTING (trialing) row —
        // never insert a duplicate. This is the activation that flips the account live.
        if (session.subscription) {
          const sub = await stripe.subscriptions.retrieve(session.subscription as string)
          const inForce = await otherLiveSubscription(supabase, brokerageId, sub.id)
          if (inForce) {
            const lost = await raiseSecondSubscription(supabase, brokerageId, inForce, sub)
            if (lost) refused.push(lost)
            break
          }
          const patch = buildSubscriptionPatch(await normalizeSub(supabase, sub))
          await emitWebhookTransition(brokerageId, await upsertBrokerageSubscription(supabase, brokerageId, patch), patch)
          await confirmByEmail(supabase, brokerageId, patch.stripe_subscription_id)
          if ((await syncBrokeragePlanTier(brokerageId)) === null) refused.push("brokerages.plan_tier")
          // THE TRIAL → CONVERTED MOMENT (wave 78A). The prospect row was
          // stamped 'trial' when the tenant was created (a free trial or a paid
          // activation awaiting this very event); money has now moved, so every
          // prospect linked to this brokerage advances. COUNTED (§3) — a zero is
          // the direct signer who was never a prospect, and is reported as zero.
          {
            const { data: advanced, error: advErr } = await supabase.from("platform_prospects")
              .update({ status: "converted", updated_at: new Date().toISOString() })
              .eq("converted_brokerage_id", brokerageId).eq("status", "trial")
              .select("id")
            if (advErr) refused.push(`platform_prospects: ${advErr.message}`)
            else if ((advanced ?? []).length > 0) console.log(`[Billing Webhook] ${(advanced ?? []).length} prospect(s) advanced trial→converted for ${brokerageId}`)
          }
          // Safety: ensure the paid account is fully provisioned (idempotent no-op
          // when signup already provisioned it).
          try {
            // THE OWNER = the seat the tenant-creation record names (the ONE owner-of-record reader,
            // lib/kernel/resolve-user-office.ts resolveOwnerOfRecordSeat), on the admin roster OR the
            // agent / team_lead a solo tenant adopted with their REAL user_type (createTenantCore
            // adoptExistingOwner — never re-typed admin); the oldest such seat stands in only when the
            // record names nobody. `agent` is the one deliberate addition to the roster; the roster itself
            // is spread, not retyped. READ the error (§3): a refused read is not "no owner".
            const { resolveOwnerOfRecordSeat } = await import("@/lib/kernel/resolve-user-office")
            const ownerRes = await resolveOwnerOfRecordSeat(supabase, brokerageId, { roster: ["agent", ...TENANT_ADMIN_USER_TYPES] })
            if (!ownerRes.ok) console.error("[Billing Webhook] owner lookup for the safety repair refused:", ownerRes.error)
            const owner = ownerRes.ok ? ownerRes.seat : null
            if (owner?.id) {
              const { repairIncompleteAccountSetup } = await import("@/lib/kernel/users")
              await repairIncompleteAccountSetup(owner.id)
            }
            // SUBSCRIBER CONVERGENCE (wave 140C): money landed — if the tenant's
            // provisioning record (lib/kernel/tenant-creation.ts) still carries a
            // failed or missing step, the ONE core re-runs ONLY that step. A
            // complete record is a no-op, so a duplicate delivery of this event
            // can never mint a second website, actor, assistant, event or row.
            const { resumeTenantProvisioning } = await import("@/lib/kernel/tenant-creation")
            const resumed = await resumeTenantProvisioning(supabase, brokerageId)
            if (resumed.resumable && !resumed.result.ok) console.error("[Billing Webhook] provisioning resume refused:", resumed.result.error)
            else if (resumed.resumable) console.log(`[Billing Webhook] provisioning resumed for ${brokerageId}: pending ${resumed.result.provisioning?.completed_at ? "none" : "still open"}`)
          } catch (err) { console.warn("[Billing Webhook] provisioning safety-repair failed:", (err as any)?.message) }
          // IMMEDIATE POST-CONDITION (wave 141B — billing_activation), after the link + the safety net:
          // re-read the tenant's subscription row and verify it carries THIS Stripe subscription in an
          // operating state. Money: the consumer never auto-corrects it — the readiness subscription /
          // billing checks are BLOCKED to Finance and a human is told NOW, not on the next drift sweep.
          // The tenant sees only the activation sentence; the evidence row carries the Stripe ids.
          try {
            const { data: subRow, error: subErr } = await supabase.from("subscriptions").select("id, status, stripe_subscription_id, stripe_customer_id")
              .eq("brokerage_id", brokerageId).order("created_at", { ascending: false }).limit(1).maybeSingle()
            const row = subRow as { id: string; status: string | null; stripe_subscription_id: string | null; stripe_customer_id: string | null } | null
            const linked = !!row && row.stripe_subscription_id === sub.id && (row.status === "active" || row.status === "trialing")
            const { reportOperationOutcome } = await import("@/lib/kernel/immediate-operations")
            await reportOperationOutcome(supabase, {
              operation: "billing_activation", brokerageId, ok: !subErr && linked,
              subjectType: "subscription", subjectId: row?.id ?? null, source: "webhook", platformVisible: true,
              evidence: { stripe_event: event.id, expected_subscription: sub.id, row: row ? { id: row.id, status: row.status, linked_subscription: row.stripe_subscription_id === sub.id, has_customer: !!row.stripe_customer_id } : null },
              error: subErr ? `subscription re-read refused: ${subErr.message}` : linked ? null : `subscription row ${row ? `is ${row.status ?? "null"} / linked ${row.stripe_subscription_id ?? "none"}` : "absent"} after activation`,
              tenantFacing: !subErr && linked ? null : "your plan activation is being verified by Finance — you will hear from us if anything is needed",
            })
          } catch (verifyErr) { console.warn("[Billing Webhook] activation post-condition not reported:", (verifyErr as Error)?.message) }
        }
        break
      }

      // ─── INVOICE PAID ────────────────────────────────────────────────────────
      case "invoice.paid": {
        const invoice = event.data.object as Stripe.Invoice
        const stripeInvoiceId = invoice.id

        // The tenant from the invoice's subscription metadata (resolved once, above).
        const brokerageId = eventTenant
        if (!brokerageId) {
          console.error("[Billing Webhook] No brokerage_id in subscription metadata")
          break
        }

        // Update or insert invoice record
        const { error } = await supabase
          .from("billing_invoices")
          .upsert({
            stripe_invoice_id: stripeInvoiceId,
            brokerage_id: brokerageId,
            amount_cents: invoice.amount_paid,
            status: "paid",
            invoice_date: new Date(invoice.created * 1000).toISOString().split("T")[0],
            paid_at: new Date().toISOString(),
            pdf_url: invoice.invoice_pdf || null,
          }, {
            onConflict: "stripe_invoice_id",
          })

        if (error) {
          refused.push(`billing_invoices: ${error.message}`)
        } else {
          // THE RECEIPT of a renewal (OI-W160-14). Once per invoice per person (action ledger); a failure lets Stripe redeliver.
          const inv = invoice as any
          const stripeSubId = inv.parent?.subscription_details?.subscription ?? inv.subscription
          if (inv.billing_reason === "subscription_cycle" && typeof stripeSubId === "string") {
            const { data: row, error: rowErr } = await supabase.from("subscriptions").select("id, brokerage_id")
              .eq("stripe_subscription_id", stripeSubId).eq("brokerage_id", brokerageId).maybeSingle()
            const receipt = row ? await sendPaymentReceipt(supabase, row, inv) : null
            if (rowErr || receipt?.error) refused.push(`payment receipt: ${rowErr?.message ?? receipt?.error}`)
          }
          // RECONCILIATION (wave 141H, m777): the discount STRIPE applied, from the invoice's own
          // total_discount_amounts — amount_cents above is already the discounted amount_paid. A
          // SEPARATE write: until m777 is applied the column is absent and this UPDATE is refused
          // entirely (PGRST204) — logged, and the invoice row above is untouched by it.
          const { invoiceDiscountCents } = await import("@/lib/billing/discount-codes")
          const discountCents = invoiceDiscountCents(invoice as any)
          if (discountCents > 0) {
            const { data: stamped, error: dErr } = await supabase.from("billing_invoices")
              .update({ discount_cents: discountCents }).eq("stripe_invoice_id", stripeInvoiceId).eq("brokerage_id", brokerageId).select("id")
            if (dErr && (dErr.code === "PGRST204" || dErr.code === "42703")) console.error("[Billing Webhook] invoice discount_cents not recorded (m777 applied?):", dErr.message)
            else if (dErr) refused.push(`billing_invoices.discount_cents: ${dErr.message}`)
            else if ((stamped ?? []).length !== 1) console.error(`[Billing Webhook] invoice discount_cents matched ${(stamped ?? []).length} rows for ${stripeInvoiceId}`)
          }
        }
        break
      }

      // ─── INVOICE PAYMENT FAILED ──────────────────────────────────────────────
      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice
        const stripeInvoiceId = invoice.id

        // The tenant from the invoice's subscription metadata (resolved once, above).
        const brokerageId = eventTenant
        if (!brokerageId) {
          console.error("[Billing Webhook] No brokerage_id in subscription metadata")
          break
        }

        // A redelivered failure arriving after the invoice was paid must not re-open it (and ring the bell again).
        const { data: known, error: knownErr } = await supabase
          .from("billing_invoices").select("status").eq("stripe_invoice_id", stripeInvoiceId).maybeSingle()
        if (knownErr) { refused.push(`billing_invoices read: ${knownErr.message}`); break }
        if ((known as { status?: string } | null)?.status === "paid") break

        // Update invoice status to open (unpaid)
        const { error } = await supabase
          .from("billing_invoices")
          .upsert({
            stripe_invoice_id: stripeInvoiceId,
            brokerage_id: brokerageId,
            amount_cents: invoice.amount_due,
            status: "open",
            invoice_date: new Date(invoice.created * 1000).toISOString().split("T")[0],
            pdf_url: invoice.invoice_pdf || null,
          }, {
            onConflict: "stripe_invoice_id",
          })

        if (error) {
          refused.push(`billing_invoices: ${error.message}`)
          break // the bell rings on the delivery that records the invoice — once
        }

        // Emit payment failed alert notification. Blind-spot burn-down (lane
        // 75D, notification fan-out census) — sentinelWrite (service-role client).
        await sentinelWrite(supabase, supabase.from("notifications").insert({
          brokerage_id: brokerageId,
          type: "billing_alert",
          title: "Payment Failed",
          body: `Your subscription payment of $${(invoice.amount_due / 100).toFixed(2)} failed. Please update your payment method.`,
          priority: "high",
        }), { table: "notifications", flow: "billing_payment_failed_alert", brokerageId, reason: "the invoice row itself already recorded the failure; this is only the in-app alert" })

        // Legal r4 (P2.6): the people who answer for the charge are EMAILED — once per invoice, on the billing rail (dispatchEmail,
        // the send ledger's payment_failed:<invoice> cycle), so Stripe's retries of this invoice and a redelivery send nothing more.
        {
          const inv = invoice as any
          const stripeSubId = inv.parent?.subscription_details?.subscription ?? inv.subscription
          const subId = typeof stripeSubId === "string" ? stripeSubId : typeof stripeSubId?.id === "string" ? stripeSubId.id : null
          if (subId) {
            const { data: row, error: rowErr } = await supabase.from("subscriptions").select("id, brokerage_id")
              .eq("stripe_subscription_id", subId).eq("brokerage_id", brokerageId).maybeSingle()
            const told = row ? await sendPaymentFailedNotice(supabase, row as { id: string; brokerage_id: string }, {
              id: stripeInvoiceId, amountDueCents: typeof inv.amount_due === "number" ? inv.amount_due : null, currency: inv.currency ?? null,
              nextAttemptAt: typeof inv.next_payment_attempt === "number" ? new Date(inv.next_payment_attempt * 1000).toISOString() : null,
              payUrl: typeof inv.hosted_invoice_url === "string" ? inv.hosted_invoice_url : null,
            }) : null
            // A read that failed, or a send not accepted, is retried by Stripe's redelivery (the ledger keeps it once per person);
            // a notice HELD (nobody to tell, no amount) is already with platform billing, and a redelivery would not change it.
            if (rowErr || told?.unchecked || (told && told.sent < told.attempted)) refused.push(`payment failed notice: ${rowErr?.message ?? told?.error}`)
            else if (!row || told?.held) console.error(`[Billing Webhook] payment failed notice not sent for invoice ${stripeInvoiceId}: ${told?.held ?? "no subscription row for this invoice"}`)
          } else {
            console.error(`[Billing Webhook] payment failed on invoice ${stripeInvoiceId} with no subscription: no notice sent`)
          }
        }

        break
      }

      // ─── SUBSCRIPTION CREATED / UPDATED (items: tier + seat packages) ────────
      // A tier change made in the Stripe dashboard, a seat-package quantity
      // change, a downgrade, a reprice — every one arrives here and the row
      // follows the ITEMS (wave 79A: "subscriptions will be setup in stripe so
      // they sync"). `created` is handled by the same branch so a subscription
      // staff mint directly in Stripe (custom multi_location pricing) lands too.
      case "customer.subscription.created":
      case "customer.subscription.updated": {
        const subscription = event.data.object as Stripe.Subscription
        const brokerageId = subscription.metadata?.brokerage_id

        if (!brokerageId) {
          console.error("[Billing Webhook] No brokerage_id in subscription metadata")
          break
        }

        // Link/update the brokerage's ONE subscription row (never a duplicate) —
        // the signup row has no stripe_subscription_id, so a raw upsert-by-that-id
        // used to insert a second row here.
        // The CURRENT subscription from Stripe, not the event's snapshot: a redelivery (now that a refused write is retried)
        // can arrive after a later event, and a stale 'active' snapshot would re-open a cancelled account. A failed read throws.
        const inForce = await otherLiveSubscription(supabase, brokerageId, subscription.id)
        if (inForce) {
          const lost = await raiseSecondSubscription(supabase, brokerageId, inForce, subscription)
          if (lost) refused.push(lost)
          break
        }
        const current = await stripe.subscriptions.retrieve(subscription.id)
        const patch = buildSubscriptionPatch(await normalizeSub(supabase, current))
        await emitWebhookTransition(brokerageId, await upsertBrokerageSubscription(supabase, brokerageId, patch), patch)
        await confirmByEmail(supabase, brokerageId, patch.stripe_subscription_id)
        // A cancel set in the portal or the dashboard arrives here (cancel_at_period_end / cancel_at), not as a deletion.
        if ((current as any)?.cancel_at_period_end || (current as any)?.cancel_at) await confirmCancellationByEmail(supabase, brokerageId, current)

        // Keep brokerages.plan_tier in sync with the active subscription so
        // cap-enforcement reflects upgrades/downgrades immediately. Failure
        // here is logged but doesn't fail the webhook.
        if ((await syncBrokeragePlanTier(brokerageId)) === null) refused.push("brokerages.plan_tier")

        // RECONCILIATION (wave 141H, m777): the coupon Stripe actually carries on this subscription
        // stamps the tenant's redemption row (stripe_discount_id / stripe_applied_at) — the ledger
        // learns from Stripe, never the other way round. Separate write; refused-and-logged until m777.
        {
          const { subscriptionDiscountCoupon, stampCouponStripeApplication } = await import("@/lib/billing/discount-codes")
          const carried = subscriptionDiscountCoupon(subscription)
          if (carried) {
            const r = await stampCouponStripeApplication(supabase, { brokerageId, stripeCouponId: carried.stripeCouponId, stripeDiscountId: carried.stripeDiscountId, appliedAt: new Date().toISOString() })
            if (!r.ok && /column .* does not exist|could not find the .* column/i.test(r.error ?? "")) console.error("[Billing Webhook] coupon redemption not reconciled to Stripe (m777 applied?):", r.error)
            else if (!r.ok) refused.push(`platform_coupon_redemptions: ${r.error}`)
          }
        }
        break
      }

      // ─── SUBSCRIPTION DELETED/CANCELLED ──────────────────────────────────────
      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription
        const brokerageId = subscription.metadata?.brokerage_id

        if (!brokerageId) {
          console.error("[Billing Webhook] No brokerage_id in subscription metadata")
          break
        }

        // Update subscription status to cancelled
        const { data: cancelledRows, error } = await supabase
          .from("subscriptions")
          .update({
            status: "cancelled",
            cancelled_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("stripe_subscription_id", subscription.id)
          .select("id")

        if (error) {
          refused.push(`subscriptions cancel: ${error.message}`)
          break
        } else if ((cancelledRows ?? []).length === 0) {
          // An UPDATE matching nothing resolves too (§3) — say so, never read it as done.
          console.error(`[Billing Webhook] customer.subscription.deleted matched no local row for ${subscription.id}`)
        }
        // Cap-enforcement: with no active subscription the brokerage falls
        // back to the entry-level tier. Caps tighten immediately so we can't
        // burn paid features on a cancelled account.
        if ((await syncBrokeragePlanTier(brokerageId)) === null) refused.push("brokerages.plan_tier")
        if (refused.length === 0) {
          for (const row of (cancelledRows ?? []) as Array<{ id: string }>) {
            await emitWebhookTransition(brokerageId, { id: row.id, previousStatus: null }, { status: "cancelled" })
          }
        }

        // Said once, on the delivery where every write landed.
        // (No local row = a subscription never activated, e.g. a held second one: the tenant's access did not end.)
        if (refused.length > 0 || (cancelledRows ?? []).length === 0) break

        // Notify brokerage
        await sentinelWrite(supabase, supabase.from("notifications").insert({
          brokerage_id: brokerageId,
          type: "billing_alert",
          title: "Subscription Cancelled",
          body: "Your subscription has been cancelled. Your access will be limited.",
          priority: "high",
        }), { table: "notifications", flow: "billing_subscription_cancelled_alert", brokerageId, reason: "the tier downgrade itself already applied; this is only the in-app alert" })
        await confirmCancellationByEmail(supabase, brokerageId, subscription)

        break
      }

      // ─── TRIAL WILL END (wave 99A) — Stripe's 3-day notice → the trial reminder ──
      // The SAME sender and ledger cycle the daily sweep uses
      // (lib/billing/stripe-subscription-ops.ts sendSubscriptionReminder,
      // cycle = trial_end:<date>:<recipient>), so whichever of the two arrives
      // first sends and the other replays from the action ledger. The tenant is
      // the platform-signed event's metadata AND must match a row carrying this
      // Stripe subscription id — never a body field.
      case "customer.subscription.trial_will_end": {
        const subscription = event.data.object as Stripe.Subscription
        const brokerageId = subscription.metadata?.brokerage_id
        if (!brokerageId || !subscription.trial_end) {
          console.error("[Billing Webhook] trial_will_end without brokerage_id or trial_end:", subscription.id)
          break
        }
        const { data: row, error: rowErr } = await supabase
          .from("subscriptions").select("id, brokerage_id")
          .eq("stripe_subscription_id", subscription.id).eq("brokerage_id", brokerageId)
          .maybeSingle()
        if (rowErr || !row) {
          if (rowErr) refused.push(`subscriptions read: ${rowErr.message}`)
          console.error("[Billing Webhook] trial_will_end: no local subscription row —", rowErr?.message ?? subscription.id)
          break
        }
        const aboutIso = new Date(subscription.trial_end * 1000).toISOString()
        const sent = await sendSubscriptionReminder(supabase, row as { id: string; brokerage_id: string }, { kind: "trial_end", cycle: reminderCycle("trial_end", aboutIso), aboutIso })
        if (sent.error) console.error("[Billing Webhook] trial reminder not sent:", sent.error)
        break
      }

      // ─── REFUNDS AND CREDIT NOTES (legal r3e) ──────────────────────────────────
      // A refund made with the staff button or in the Stripe Dashboard is booked ONCE (billing_refunds, keyed on the refund id or
      // the credit note), and the invoice row above carries the net. A failed refund raises one staff exception. No email.
      case "refund.created":
      case "refund.updated":
      case "refund.failed":
      case "charge.refunded":
      case "credit_note.created":
      case "credit_note.voided": {
        // Legal r4 (P3): booked only inside the event ledger (withStripeEventLedger above), so only for a tenant the event names.
        // A refund no tenant maps to is not this OS's to book (billing_refunds.brokerage_id is required): said, never written.
        if (!eventTenant) { console.error(`[Billing Webhook] ${event.type} ${event.id}: no tenant for this refund — not booked`); break }
        const booked = await recordStripeRefund(supabase, { brokerageId: eventTenant, event: event as { type: string; data: { object: any } } }, { client: stripe })
        refused.push(...booked.refused)
        break
      }

      // ─── STRIPE CONNECT: ACCOUNT UPDATED (onboarding complete) ───────────────
      case "account.updated": {
        const account = event.data.object as Stripe.Account
        // PASS the computed boolean, do not GATE on it. This branch used to be
        // `if (details_submitted && charges_enabled) set(..., true)` — it could
        // only ever promote. When Stripe later RESTRICTS a connected account
        // (expired verification documents, failed KYC, charges_enabled flipping
        // back to false) that fires another account.updated with the flag false,
        // and the old shape simply ignored it: `stripe_onboarding_complete`
        // stayed true forever.
        //
        // That is a money defect, not a cosmetic one. `initiateVendorPayout`
        // hard-gates on `connect.onboardingComplete` immediately before
        // `stripe.transfers.create()`, so a stale-true flag kept the payout lane
        // transferring to a destination that can no longer receive.
        //
        // Merged from app/actions/vendor-payments.ts:completeStripeConnectOnboarding,
        // which computed the same boolean and passed it through — the only
        // implementation in the tree that could DEMOTE. (Orphan burn-down w2s2:
        // the orphan held the correct behavior and the wired survivor held the
        // hole — the same shape as the voice-clone ownership guard in wave 1.)
        await setStripeOnboardingByAccount(
          supabase,
          account.id,
          Boolean(account.details_submitted && account.charges_enabled),
        )
        break
      }

      default:
        // A delivery of an event the registration vocabulary NAMES but this
        // switch does not handle is drift between the two — the guard holds
        // them equal at build time; at run time it is logged as an error, not
        // as the routine "unhandled" line Stripe's extra events get.
        if (TENANT_BILLING_WEBHOOK_EVENTS.includes(event.type)) {
          console.error(`[Billing Webhook] DRIFT — ${event.type} is in TENANT_BILLING_WEBHOOK_EVENTS but has no case here`)
        } else {
          console.log(`[Billing Webhook] Unhandled event type: ${event.type}`)
        }
    }
    if (refused.length > 0) throw new Error(`stripe event not fully applied — refused: ${refused.join("; ")}`)
    return "applied" as const
    })

    switch (applied.kind) {
      case "applied":
        return NextResponse.json({ received: true, ledgered: applied.ledgered })
      case "replay":
        // The SAME event id was already applied — acknowledged, nothing re-ran.
        console.log(`[Billing Webhook] replay of ${event.id} (${event.type}) — already applied, nothing re-ran`)
        return NextResponse.json({ received: true, applied: false, replay: true })
      case "in_flight":
        // Not 2xx: the other delivery may still fail, and a 200 here would end Stripe's retries.
        return NextResponse.json({ received: false, applied: false, reason: "a concurrent delivery of this event is being applied" }, { status: 409 })
      case "unknown":
        // Never acknowledged: the daily reconcile (lib/billing/seat-sync.ts, billing-dunning cron) mirrors subscription STATUS only —
        // not invoices, plan tier or prospects — so Stripe keeps this event visible and retrying.
        console.error(`[Billing Webhook] ${event.id} (${event.type}): an earlier attempt's outcome is unknown — not re-run; a person must reconcile it`)
        return NextResponse.json({ received: false, applied: false, reason: "earlier attempt outcome unknown" }, { status: 503 })
      case "refused":
        // Fail CLOSED and retryable: without the at-most-once claim this event is not applied.
        console.error("[Billing Webhook] REFUSED — action ledger claim:", applied.error)
        return NextResponse.json({ error: applied.error }, { status: 503 })
    }
  } catch (err) {
    console.error("[Billing Webhook] Error processing event:", err)
    return NextResponse.json({ error: "Webhook handler failed" }, { status: 500 })
  }
}
