"use server"

import { handleError } from "@/lib/errors"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { createClient } from "@/lib/supabase/server"
import { decideClaimedTenant, resolveActingContext, resolveWriteContextForTenant } from "@/lib/platform/acting-context"
import { requireVendorActor } from "@/lib/kernel/portal-auth"
import { isTenantCommerceAdmin } from "@/lib/auth/resolve-user-role"
// ── WHICH STRIPE ACCOUNT THIS FILE USES, AND WHY IT IS TWO IMPORTS ──────────
//
// OWNER RULING (verbatim): "no sites should move tenant money on the platform key."
//
// `stripe` (the PLATFORM seam) survives here for exactly three CONNECT-PLATFORM
// ADMIN calls — `accounts.create`, `accountLinks.create`, `accounts.retrieve`. An
// `acct_…` is minted and onboarded ON the Connect platform that will own it, this
// product has exactly one, and none of those three moves a cent. That is the same
// reasoning lib/providers/payment/index.ts :: createConnectedAccount states for
// itself.
//
// Every call in this file that MOVES MONEY goes through lib/providers/payment,
// which resolves the account per call scope and refuses when the tenant has none:
//
//   initiateVendorPayout        → createTransfer      { side: "tenant", brokerageId }
//   startVendorInvoiceCheckout  → createCheckoutSession       ditto
//   confirmVendorInvoiceCheckout→ retrieveCheckoutSession     ditto (same account
//                                 as the session's creator, or the read 404s)
//
// The brokerage in every one of those comes from the SESSION (CLAUDE.md §4) — from
// `resolveWriteContext()` on the staff side, and from the session-verified contact
// row on the portal side. Never from a parameter: a body-supplied brokerage id here
// would select whose bank account the money leaves.
//
// scripts/stripe-account-scope-simulator.ts (C8/C9) holds both halves of that.
import { stripe } from "@/lib/stripe"
import { createTransfer, createCheckoutSession, retrieveCheckoutSession, findTransferForPayout } from "@/lib/providers/payment"
import {
  readVendorStripeConnect,
  upsertVendorStripeAccount,
  setVendorStripeOnboarding,
} from "@/lib/connections/vendor-stripe"
import { assertVendorChargeableForPlatformUse } from "@/lib/vendors/vendor-platform-identity"

/** WAVE 159 (lane 159X2, X2-10): the vendor_invoices statuses a brokerage may mark PAID — a bill the vendor has submitted and that
 *  is still unpaid (the CHECK vocabulary, scripts/check-vocabularies.ts vendor_invoices.status; never 'draft', 'disputed',
 *  'cancelled' or 'paid'). Module-private: a "use server" file exports only async functions. */
const PAYABLE_INVOICE_STATUSES: ReadonlySet<string> = new Set(["submitted", "viewed", "overdue"])

// ─── Auth helpers ─────────────────────────────────────────────────────────────
//
// Previously this file auth-gated callers but then BLINDLY trusted
// caller-supplied vendorId / invoiceId / earningId across every payment
// path. Concrete impacts:
//   - markInvoicePaid: any caller could mark ANY tenant's invoice paid
//     AND create vendor_earnings rows, then immediately call
//     initiateVendorPayout to wire money into their own Stripe Connect
//     account. Cross-tenant financial exfiltration.
//   - initiateVendorPayout: stripe.transfers.create() with destination =
//     caller-controlled vendor's stripe_account_id. Any caller could
//     drain another brokerage's available earnings by passing the right
//     vendorId.
//   - initiateStripeConnectOnboarding: could create or repoint Stripe
//     Connect accounts on arbitrary vendors.
//   - createVendorInvoice: could draft invoices under any brokerage
//     against any vendor.
//
// verifyVendorInCallerBrokerage() resolves the vendor's brokerage from
// the `vendors` table (the FK target for vendor_invoices.vendor_id,
// vendor_bookings.vendor_id, etc.). vendor_marketplace_profiles is a
// GLOBAL catalog with no brokerage_id — it cannot be used for tenant
// scoping. Brokerage-side payment ops MUST go through this helper.
async function verifyVendorInCallerBrokerage(
  vendorId: string,
  callerBrokerageId: string,
): Promise<boolean> {
  if (!vendorId) return false
  const svc = createServiceClient()
  const { data } = await svc
    .from("vendors")
    .select("brokerage_id")
    .eq("id", vendorId)
    .maybeSingle()
  return !!data && data.brokerage_id === callerBrokerageId
}

async function verifyInvoiceInCallerBrokerage(
  invoiceId: string,
  callerBrokerageId: string,
): Promise<{ ok: true; vendor_id: string; total_amount: number; brokerage_id: string; billed_to: string; status: string } | { ok: false }> {
  const svc = createServiceClient()
  const { data } = await svc
    .from("vendor_invoices")
    .select("vendor_id, total_amount, brokerage_id, billed_to, status")
    .eq("id", invoiceId)
    .maybeSingle()
  if (!data || data.brokerage_id !== callerBrokerageId) return { ok: false }
  return {
    ok: true,
    vendor_id: data.vendor_id,
    total_amount: data.total_amount,
    brokerage_id: data.brokerage_id,
    billed_to: data.billed_to,
    status: data.status,
  }
}

/**
 * WAVE 159 (lane 159A1 — reach audit rows app/actions/vendor-payments.ts submitVendorInvoice / markVendorChargePaid, Q33). The
 * leadership arm of those doors asked only VENDOR_CHARGE_ADMIN_ROLES — a list of user types that includes every team lead and
 * every office broker — and then acted on ANY draft or charge of the tenant: team A's lead issued team B's draft charge (and the
 * vendor was emailed), an office-1 broker marked office-2 charges collected. Not a new resolver: lane 159A0's list scope
 * (resolveAgentWorkListScope) asked of the invoice's owner — the charge's recorded raiser (the charge_attribution line: its user,
 * then its team), else the linked deal's agent. An invoice that names neither belongs to the whole company's books: only a
 * tenant-wide seat acts on it. A seat that READS the books (the compliance officer) never keeps them. Reads fail closed.
 * Not exported ("use server": every export is a public endpoint).
 */
async function vendorInvoiceInReach(
  ctx: { userId: string; brokerageId: string; userType: string | null | undefined },
  invoiceId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const svc = createServiceClient()
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const reach = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
  if (!reach.ok) return { ok: false, error: reach.error }
  if (!reach.scope.canWrite) return { ok: false, error: "Your seat reads these books and does not keep them." }
  if (reach.scope.kind === "tenant") return { ok: true }
  const { data: inv, error: invErr } = await svc.from("vendor_invoices").select("line_items, transaction_id").eq("id", invoiceId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (invErr) return { ok: false, error: "This invoice could not be read — nothing was changed." }
  if (!inv) return { ok: false, error: "Forbidden" }
  const raised = findChargeAttribution((inv as { line_items?: unknown }).line_items)
  if (raised) {
    if (raised.user_id === ctx.userId) return { ok: true }
    if (agentWorkInListScope(reach.scope, { brokerageId: ctx.brokerageId, userId: raised.user_id })) return { ok: true }
    if (raised.team_id && agentWorkInListScope(reach.scope, { brokerageId: ctx.brokerageId, teamId: raised.team_id })) return { ok: true }
    return { ok: false, error: "This vendor charge was raised outside your office or team — the tenant owner, or that office's broker, acts on it." }
  }
  const dealId = (inv as { transaction_id?: string | null }).transaction_id ?? null
  if (dealId) {
    const { data: deal, error: dealErr } = await svc.from("transactions").select("agent_id").eq("id", dealId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (dealErr) return { ok: false, error: "This invoice's deal could not be read — nothing was changed." }
    const agentId = (deal as { agent_id?: string | null } | null)?.agent_id ?? null
    if (agentId && agentWorkInListScope(reach.scope, { brokerageId: ctx.brokerageId, agentId })) return { ok: true }
    return { ok: false, error: "This invoice belongs to a deal outside your office or team." }
  }
  return { ok: false, error: "This invoice is on the whole company's books — the tenant owner acts on it." }
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface InvoiceLineItem {
  description: string
  quantity: number
  unitPrice: number
  amount: number
}

export interface CreateInvoiceParams {
  vendorId: string
  bookingId?: string
  transactionId?: string
  listingId?: string
  /**
   * Who receives the invoice:
   *   'brokerage' — vendor bills the tenant (the original lane)
   *   'contact'   — vendor bills the buyer/seller directly (portal + pay-online lane)
   *   'vendor'    — the TENANT bills the vendor (general tenant→vendor charge).
   *                 Requires migration 1104 (billed_to CHECK loosened to include 'vendor').
   */
  billedTo: "brokerage" | "contact" | "vendor"
  contactId?: string
  invoiceNumber?: string
  invoiceDate?: string
  dueDate?: string
  lineItems: InvoiceLineItem[]
  taxRate?: number
  notes?: string
}

export interface InvoiceResult {
  success: boolean
  invoiceId?: string
  error?: string
}

export interface VendorEarningsSummary {
  /** WAVE 159 resume (159A1, OC-10): why nothing is shown, in words — a refusal or a blind read, never a silent zero. */
  error?: string
  /** Whose view this is: the vendor's own, the sponsoring office's, or a tenant-wide books seat's. */
  viewedAs?: "vendor" | "sponsoring_office" | "tenant"
  grossTotal: number
  netTotal: number
  pendingAmount: number
  availableAmount: number
  paidOutAmount: number
  invoices: Array<{
    id: string
    invoiceNumber: string | null
    total: number
    status: string
    dueDate: string | null
    paidAt: string | null
    billedTo: string
  }>
  payouts: Array<{
    id: string
    amount: number
    method: string
    status: string
    initiatedAt: string
    completedAt: string | null
    /** Manual Cash App transaction reference — how the vendor matches the row
     *  to the payment that reached them. Null for Stripe/other methods. */
    cashAppReference: string | null
    /** The Stripe transfer reference (tr_…) for the Stripe method — the same
     *  reconciliation handle as cashAppReference, other rail. Null otherwise. */
    stripeTransferId: string | null
    /** The brokerage's free-text note on this payout, written at creation
     *  (`params.note`) and, until now, read by nobody — so a payout that
     *  covered an unusual adjustment arrived with the explanation stranded in
     *  the row. This is the payee's side of a money record; it belongs to them. */
    note: string | null
    /** How many vendor_earnings rows this payout settled. The ids themselves are
     *  the brokerage's bookkeeping, but a lump transfer the vendor cannot tie to
     *  a number of jobs is a number they cannot reconcile — and this is the only
     *  place the count exists (vendor_earnings.status flips to 'paid_out' with
     *  no back-reference to the payout that did it). */
    coveredEarningsCount: number
  }>
}

// ---------------------------------------------------------------------------
// createVendorInvoice — TC or vendor drafts an invoice
// ---------------------------------------------------------------------------

/** Module-private proof that a billed_to='vendor' draft comes from issueVendorCharge, which has already applied the "their
 *  vendors" gate and written the attribution line (who raised it). An object's IDENTITY cannot cross the server-action wire —
 *  whatever a browser sends arrives as a fresh value — so a public caller cannot present it. Not exported. */
const RAISED_THROUGH_VENDOR_CHARGES: object = Object.freeze({ lane: "issueVendorCharge" })

export async function createVendorInvoice(
  params: CreateInvoiceParams,
  raisedThrough?: unknown,
): Promise<InvoiceResult> {
  // WAVE 159 (lane 159A1 — reach audit §7.2 "createVendorInvoice: no gate"). This export is a public endpoint, and it admitted
  // ANY signed-in seat of the tenant: a contact seat drafted invoices, a vendor seat drafted them under ANOTHER vendor, and any
  // seat wrote billed_to='vendor' — a charge ON a vendor — skipping issueVendorCharge's "their vendors" gate and its record of
  // who raised it (the attribution line markVendorChargePaid and submitVendorInvoice judge by). Now:
  //   · a vendor CHARGE is drafted only for issueVendorCharge (RAISED_THROUGH_VENDOR_CHARGES above);
  //   · a vendor seat drafts only as ITSELF (requireVendorActor — the canonical vendor-seat gate);
  //   · otherwise a staff seat that arranges vendor work: the tenant roster, an agent, a coordinator.
  // A draft moves no money; issuing it is submitVendorInvoice's act, which asks the invoice's reach.
  const viaCharges = raisedThrough === RAISED_THROUGH_VENDOR_CHARGES
  if (params.billedTo === "vendor" && !viaCharges) {
    return { success: false, error: "A charge on a vendor is raised from Vendor Charges, where who raised it is recorded." }
  }
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }
  if (!viaCharges) {
    const seat = String(ctx.userType ?? "").toLowerCase()
    if (seat === "vendor") {
      try { await requireVendorActor(params.vendorId) } catch { return { success: false, error: "Forbidden: a vendor drafts invoices only as itself" } }
    } else {
      const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
      if (!TENANT_ADMIN_USER_TYPES.has(seat) && seat !== "agent" && seat !== "tc") {
        return { success: false, error: "Forbidden: invoices are drafted by the brokerage's staff or by the vendor itself" }
      }
    }
  }

  // Verify vendor + every referenced row belongs to caller's brokerage
  if (!await verifyVendorInCallerBrokerage(params.vendorId, ctx.brokerageId)) {
    return { success: false, error: "Forbidden: vendor not in your brokerage" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "vendor.invoice.create", actor: { type: "user", userId: ctx.actorUserId }, subject: { type: "vendor", id: params.vendorId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { billed_to: params.billedTo } }, async (): Promise<InvoiceResult> => {

  const svc = createServiceClient()

  // ── NO DOUBLE CHARGE FOR PLATFORM USE ──────────────────────────────────────
  // billed_to='vendor' is the ONE tenant→vendor ledger, and every charge on it is
  // a PLATFORM-USE charge (VENDOR_PACKAGE.isPlatformUse) — the tenant billing the
  // vendor for access and placement in the tenant's marketplace. The owner ruling
  // forbids raising one against a vendor already paying for platform use, whether
  // they pay the platform directly or another brokerage.
  //
  // The gate sits HERE rather than only in issueVendorCharge because this is a
  // "use server" file: createVendorInvoice is itself a public HTTP endpoint, and a
  // caller that skipped issueVendorCharge would otherwise write the identical
  // billed_to='vendor' row with none of its checks. billed_to='brokerage' (the
  // vendor billing US for a job) and 'contact' are untouched — a vendor that pays
  // for platform use must still be paid for the work it does.
  if (params.billedTo === "vendor") {
    const platformUse = await assertVendorChargeableForPlatformUse(svc, {
      vendorId: params.vendorId,
      brokerageId: ctx.brokerageId,
    })
    if (!platformUse.chargeable) return { success: false, error: platformUse.reason }
  }

  if (params.transactionId) {
    const { data: tx } = await svc
      .from("transactions").select("brokerage_id").eq("id", params.transactionId).maybeSingle()
    if (!tx || tx.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden: transaction not in your brokerage" }
    }
  }
  if (params.listingId) {
    const { data: lst } = await svc
      .from("listings").select("brokerage_id").eq("id", params.listingId).maybeSingle()
    if (!lst || lst.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden: listing not in your brokerage" }
    }
  }
  if (params.contactId) {
    const { data: ct } = await svc
      .from("contacts").select("brokerage_id").eq("id", params.contactId).maybeSingle()
    if (!ct || ct.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden: contact not in your brokerage" }
    }
  }
  if (params.bookingId) {
    const { data: bk } = await svc
      .from("vendor_bookings").select("brokerage_id").eq("id", params.bookingId).maybeSingle()
    if (!bk || bk.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden: booking not in your brokerage" }
    }
  }

  const subtotal = params.lineItems.reduce((s, l) => s + l.amount, 0)
  const taxRate = params.taxRate ?? 0
  const taxAmount = parseFloat((subtotal * taxRate).toFixed(2))
  const totalAmount = parseFloat((subtotal + taxAmount).toFixed(2))

  const { data, error } = await svc
    .from("vendor_invoices")
    .insert({
      brokerage_id: ctx.brokerageId,
      vendor_id: params.vendorId,
      booking_id: params.bookingId ?? null,
      transaction_id: params.transactionId ?? null,
      listing_id: params.listingId ?? null,
      billed_to: params.billedTo,
      contact_id: params.contactId ?? null,
      invoice_number: params.invoiceNumber ?? null,
      invoice_date: params.invoiceDate ?? new Date().toISOString().slice(0, 10),
      due_date: params.dueDate ?? null,
      line_items: params.lineItems,
      subtotal,
      tax_rate: taxRate,
      tax_amount: taxAmount,
      total_amount: totalAmount,
      status: "draft",
      notes: params.notes ?? null,
    })
    .select("id")
    .single()

  if (error || !data) {
    // Pre-migration honesty: billed_to='vendor' needs the CHECK loosened (migration 1104).
    if (params.billedTo === "vendor" && /billed_to/i.test(error?.message ?? "")) {
      return {
        success: false,
        error: "Charging a vendor requires database migration 1104 (vendor_invoices.billed_to 'vendor') — ask your administrator to apply it.",
      }
    }
    return { success: false, error: error?.message ?? "Failed to create invoice" }
  }

  return { success: true, invoiceId: data.id }
  })
}

// ---------------------------------------------------------------------------
// submitVendorInvoice — mark submitted (moves draft → submitted)
// ---------------------------------------------------------------------------

export async function submitVendorInvoice(invoiceId: string): Promise<InvoiceResult> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }

  const verify = await verifyInvoiceInCallerBrokerage(invoiceId, ctx.brokerageId)
  if (!verify.ok) return { success: false, error: "Forbidden" }

  // WAVE 157 (lane 157O.3, owner D26 — "finish vendor invoice submit as a real product door"): WIRED. The vendor panels
  // (app/dashboard/vendors/vendor-charges-panel.tsx, vendor-bills-panel.tsx) show a DRAFT with a Submit control; the draft is what
  // createVendorInvoice writes and what issueVendorCharge leaves behind when its issue step is refused ("still a draft, and the
  // vendor has not been notified") — so this door is that charge's RECOVERY. What it lacked and now has:
  //   · a state rule: only a DRAFT is submitted (`.eq("status","draft")` on the write) — it used to move ANY status, so a paid or
  //     cancelled invoice could be pushed back to 'submitted' and reappear as owed;
  //   · an authority rule (D16 — submit is its own act): brokerage leadership (VENDOR_CHARGE_ADMIN_ROLES) for any draft; an agent
  //     only for a vendor charge they raised (the charge_attribution line, canManageVendorCharge — the rule markVendorChargePaid uses);
  //   · ONE transition writer: issueVendorCharge's inline draft → submitted now calls the same issueDraftVendorInvoice below;
  //   · the vendor is told, as issueVendorCharge tells them, when a vendor CHARGE (billed_to='vendor') is issued;
  //   · at most once: the transition itself is the lock — the write is pinned to status='draft', so a second submit changes
  //     nothing and says so. The receipt (vendor.invoice.submit) carries NO idempotency key: it is a person's request, and a
  //     key would replay the first attempt's refusal to a second, legitimate one (test:ledger-receipts-platform1).
  if (verify.status !== "draft") return { success: false, error: verify.status === "submitted" ? "That invoice has already been submitted." : `Only a draft can be submitted — this invoice is ${verify.status}.` }
  if (!VENDOR_CHARGE_ADMIN_ROLES.has(ctx.userType)) {
    let allowed = false
    if (verify.billed_to === "vendor") {
      const { data: invRow, error: invErr } = await createServiceClient()
        .from("vendor_invoices").select("line_items").eq("id", invoiceId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
      if (invErr) return { success: false, error: `Could not verify who raised this charge: ${invErr.message}` }
      allowed = canManageVendorCharge({ userType: ctx.userType, callerUserId: ctx.userId, attribution: findChargeAttribution(invRow?.line_items) })
    }
    if (!allowed) return { success: false, error: "Forbidden: only brokerage leadership, or the agent who raised this charge, can submit it" }
  } else {
    // WAVE 159 (lane 159A1, Q33): leadership acts on the drafts inside its reach (vendorInvoiceInReach above) — before the
    // ledger claim, the transition and the vendor's email.
    const inReach = await vendorInvoiceInReach({ userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, invoiceId)
    if (!inReach.ok) return { success: false, error: inReach.error }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "vendor.invoice.submit", actor: { type: "user", userId: ctx.actorUserId }, subject: { type: "vendor_invoice", id: invoiceId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { billed_to: verify.billed_to } }, async (): Promise<InvoiceResult> => {
  const svc = createServiceClient()
  const issued = await issueDraftVendorInvoice(svc, { invoiceId, brokerageId: ctx.brokerageId! })
  if (!issued.ok) {
    if (issued.error) return { success: false, error: issued.error }
    const { tenantPayerWords, resolveTenantPayer } = await import("@/lib/errors"); return { success: false, error: `Nothing was submitted — that invoice is no longer a draft of ${tenantPayerWords(await resolveTenantPayer(svc, ctx.brokerageId!)).payerPossessive} invoices.` } // wave 156 (156Q → 156N): the owner noun follows the tenant (a solo agent never reads "your brokerage")
  }
  if (verify.billed_to === "vendor") {
    const { data: inv } = await svc.from("vendor_invoices").select("invoice_number, total_amount, due_date, notes").eq("id", invoiceId).eq("brokerage_id", ctx.brokerageId!).maybeSingle()
    await notifyVendorOfIssuedCharge(svc, {
      brokerageId: ctx.brokerageId!, userId: ctx.userId, vendorId: verify.vendor_id, invoiceId,
      invoiceNumber: (inv?.invoice_number as string | null) ?? invoiceId.slice(0, 8), total: Number(inv?.total_amount ?? verify.total_amount ?? 0),
      dueDate: (inv?.due_date as string | null) ?? null, notes: (inv?.notes as string | null) ?? null,
    })
  }
  return { success: true, invoiceId }
  })
}

/**
 * THE ONE draft → submitted transition (wave 157, lane 157O.3). Not exported ("use server": every export is an endpoint).
 * Counted, tenant-pinned and state-pinned: a zero-row match (already submitted, paid, cancelled, moved tenant) is `ok: false`
 * with no error — the caller words it; a refusal carries the database's message.
 */
async function issueDraftVendorInvoice(svc: ReturnType<typeof createServiceClient>, input: { invoiceId: string; brokerageId: string }): Promise<{ ok: true } | { ok: false; error: string | null }> {
  const { data, error } = await svc
    .from("vendor_invoices")
    .update({ status: "submitted" })
    .eq("id", input.invoiceId)
    .eq("brokerage_id", input.brokerageId)
    .eq("status", "draft")
    .select("id")
  if (error) return { ok: false, error: error.message }
  if (!data || data.length === 0) return { ok: false, error: null }
  return { ok: true }
}

/** The vendor's "new invoice" notice for an issued vendor CHARGE (billed_to='vendor') — one body for issueVendorCharge and
 *  submitVendorInvoice. Best-effort: the charge is issued whether or not the vendor has an email; a send failure is logged. */
async function notifyVendorOfIssuedCharge(
  svc: ReturnType<typeof createServiceClient>,
  p: { brokerageId: string; userId: string; vendorId: string; invoiceId: string; invoiceNumber: string; total: number; dueDate: string | null; notes: string | null },
): Promise<void> {
  try {
    const { data: vendorRow } = await svc
      .from("vendors").select("name, email").eq("id", p.vendorId).maybeSingle()
    if (!vendorRow?.email) return
    const { dispatchEmail } = await import("@/lib/providers/dispatch")
    const { PLATFORM_CONTROLLER_NAME } = await import("@/lib/kernel/compliance/consent-component") // 159I OC-27: the company sends
    const esc = (s: string) => s.replace(/</g, "&lt;")
    const fromEmail = process.env.SENDGRID_FROM_EMAIL ?? "noreply@vip-re.com"
    await dispatchEmail({
      brokerageId: p.brokerageId,
      userId: p.userId,
      systemSource: "vendor_charge",
      channelPurpose: "transactional",
      from: `${PLATFORM_CONTROLLER_NAME} <${fromEmail}>`,
      to: vendorRow.email,
      subject: `Invoice ${p.invoiceNumber} from your brokerage partner — $${p.total.toFixed(2)}`,
      html: `<!DOCTYPE html><html><body style="font-family:system-ui,sans-serif;background:#f9fafb;padding:32px 0">
          <table width="560" style="margin:0 auto;background:#fff;border-radius:8px;overflow:hidden">
            <tr><td style="padding:20px;background:#1f2937;color:#fff"><h2 style="margin:0">New invoice</h2></td></tr>
            <tr><td style="padding:20px;font-size:14px">
              <p style="margin:0 0 12px">Hi ${esc(vendorRow.name ?? "there")},</p>
              <p style="margin:0 0 12px">Your brokerage partner issued invoice <strong>${esc(p.invoiceNumber)}</strong> for <strong>$${p.total.toFixed(2)}</strong>${p.dueDate ? `, due ${esc(p.dueDate)}` : ""}.</p>
              ${p.notes ? `<p style="margin:0 0 12px;color:#6b7280">${esc(p.notes)}</p>` : ""}
              <p style="margin:0">You can view your invoices in your vendor portal under Invoices.</p>
            </td></tr>
          </table></body></html>`,
      metadata: { vendor_invoice_id: p.invoiceId, vendor_id: p.vendorId },
    })
  } catch (err) {
    console.error("[vendor-charge] vendor notification failed (non-blocking):", err)
  }
}

// ---------------------------------------------------------------------------
// markInvoicePaid — brokerage marks an invoice it OWES A VENDOR as paid
// ---------------------------------------------------------------------------

/**
 * WIRED (w4s1) — `app/dashboard/vendors/vendor-bills-panel.tsx` (the "Vendor Bills"
 * card on the brokerage vendor directory).
 *
 * This closes the marketplace's core money loop, which had a live producer and no
 * consumer. `app/actions/multi-persona.ts:submitVendorInvoice` (wired to the
 * dashboard vendor-bookings panel) creates `billed_to='brokerage'` invoices with
 * status 'submitted' — a vendor billing the brokerage for booked work. NOTHING on
 * the platform could then mark one paid, so `vendor_earnings` was never minted from
 * that lane, the vendor earnings page showed nothing, and `initiateVendorPayout`
 * had nothing to pay out. Vendors did work, invoiced for it, and could never be
 * paid through the product.
 *
 * NOT a duplicate of `markVendorChargePaid` — that one explicitly refuses
 * `billed_to !== 'vendor'` (it settles money flowing vendor→brokerage and mints no
 * earnings). This is the opposite direction. It is also not
 * `markClientInvoiceCollected` (billed_to='contact', vendor-collected).
 */
export async function markInvoicePaid(params: {
  invoiceId: string
  paymentMethod?: string
  stripePaymentIntentId?: string
}): Promise<InvoiceResult> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }

  // ROLE GATE. Asserting a bill is paid MINTS a `vendor_earnings` row with status
  // 'available', which `initiateVendorPayout` wires out over Stripe Connect — this
  // is a spend authorization, not bookkeeping. It was gated on tenancy alone, so any
  // authenticated member of the brokerage could create a payable claim. Matches the
  // sibling money lane `markVendorChargePaid`, minus the 'agent' branch: an agent may
  // settle a charge THEY raised (money coming IN), but authorizing a payment OUT of
  // brokerage funds is leadership's.
  if (!VENDOR_CHARGE_ADMIN_ROLES.has(ctx.userType)) {
    return { success: false, error: "Forbidden: broker, admin, or team lead only" }
  }

  // CRITICAL: verify invoice belongs to caller's brokerage before
  // marking paid + creating vendor_earnings. Without this, any caller
  // could mark any tenant's invoice paid, generate available earnings,
  // and pair it with initiateVendorPayout to wire funds out.
  const verify = await verifyInvoiceInCallerBrokerage(params.invoiceId, ctx.brokerageId)
  if (!verify.ok) return { success: false, error: "Forbidden" }
  // WAVE 159 (lane 159A1, Q33 — the sibling of submitVendorInvoice / markVendorChargePaid, same root cause): asserting a vendor's
  // bill paid MINTS that vendor's payable earnings, and the leadership list admitted every team lead and every office broker on
  // ANY bill of the tenant. Leadership now acts on the bills inside its reach (vendorInvoiceInReach: the bill's deal agent; a bill
  // on no deal is the whole company's, the tenant owner's) — before the ledger claim and the earnings row.
  const inReach = await vendorInvoiceInReach({ userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, params.invoiceId)
  if (!inReach.ok) return { success: false, error: inReach.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "vendor.invoice.mark_paid", actor: { type: "user", userId: ctx.actorUserId }, subject: { type: "vendor_invoice", id: params.invoiceId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<InvoiceResult> => {

  // 🐛 NOT IDEMPOTENT — this minted a fresh PAYOUT CLAIM on every call.
  //
  // `status` was already being selected by verifyInvoiceInCallerBrokerage and then
  // never read. It has to be read, because the insert below writes a
  // `vendor_earnings` row with status 'available', `vendor_earnings` has NO unique
  // index on invoice_id (verified live — only the pkey and two non-unique indexes),
  // and `initiateVendorPayout` pays out whatever is 'available'. So calling this
  // twice on one invoice — a double-clicked button, a retried request, or a TC
  // marking paid an invoice the client had already paid online through
  // confirmVendorInvoiceCheckout (which mints its own earnings row via
  // recordDirectCollectionEarnings) — doubled the vendor's payable balance against a
  // single collected invoice. Real money, out the door, on a duplicate row.
  //
  // Two guards, because they catch different paths: the status check catches the
  // repeat of THIS action, and the earnings-existence check catches the
  // cross-path collision with the direct-collection lane, which leaves the invoice
  // 'paid' by a route that never touched this function.
  if (verify.status === "paid") {
    return { success: true, invoiceId: params.invoiceId }
  }
  if (verify.status === "cancelled") {
    return { success: false, error: "Invoice was cancelled" }
  }
  // WAVE 159 (lane 159X2, X2-10 — 159F1 OPEN): a 'draft' (or disputed) bill could be marked paid, minting the vendor a payable
  // claim for a bill the vendor never submitted. Only a bill the vendor has SUBMITTED — 'submitted', or its later unpaid states
  // 'viewed' / 'overdue' (vendor_invoices.status CHECK: cancelled, disputed, draft, overdue, paid, submitted, viewed; there is no
  // 'approved') — may be marked paid, and the update below is pinned to that status and counted.
  if (!PAYABLE_INVOICE_STATUSES.has(String(verify.status ?? ""))) {
    return { success: false, error: verify.status === "disputed" ? "This invoice is disputed — resolve the dispute before marking it paid. Nothing was changed." : "This invoice has not been submitted by the vendor yet, so it cannot be marked paid. Nothing was changed." }
  }

  // LANE GUARD. Three billing lanes share this table and each has its OWN
  // settlement action; only the brokerage-billed lane belongs here:
  //   billed_to='brokerage' → this action (brokerage pays the vendor; mints earnings)
  //   billed_to='vendor'    → markVendorChargePaid (vendor pays the brokerage)
  //   billed_to='contact'   → markClientInvoiceCollected / confirmVendorInvoiceCheckout
  //                           (the vendor collects DIRECTLY from the client, and
  //                            recordDirectCollectionEarnings records those earnings
  //                            as already paid_out because the platform never held
  //                            the funds)
  // Without this, a brokerage marking a CONTACT invoice paid would mint an
  // 'available' earning — a payout claim against brokerage funds for money the
  // brokerage never collected and does not owe. The billed_to='vendor' early return
  // further down is kept as the second door on the same rule.
  if (verify.billed_to === "contact") {
    return {
      success: false,
      error: "This invoice is billed to a client — the vendor collects it directly. Use the vendor's invoice center to record collection.",
    }
  }

  const svc = createServiceClient()

  const { data: updated, error: updateErr } = await svc
    .from("vendor_invoices")
    .update({
      status: "paid",
      paid_at: new Date().toISOString(),
      payment_method: params.paymentMethod ?? "manual",
      stripe_payment_intent_id: params.stripePaymentIntentId ?? null,
    })
    .eq("id", params.invoiceId)
    .eq("brokerage_id", ctx.brokerageId)
    .in("status", [...PAYABLE_INVOICE_STATUSES])
    .select("id")

  if (updateErr) return { success: false, error: updateErr.message }
  // Zero rows means the invoice moved out from under us between the verify and the
  // write. It must not report a payment it did not record.
  if (!updated?.length) return { success: false, error: "Invoice not found" }

  // A tenant→vendor CHARGE (billed_to='vendor') is money flowing vendor→brokerage —
  // marking it paid must NOT mint vendor earnings (that would offer the vendor a payout
  // of funds they OWED the brokerage).
  if (verify.billed_to === "vendor") {
    return { success: true, invoiceId: params.invoiceId }
  }

  // Never mint a second payout claim for an invoice that already has one.
  // `error` is destructured deliberately: supabase-js resolves a refused read, and
  // treating a refusal as "no earnings yet" here would mint the duplicate this
  // guard exists to prevent. A refused read fails CLOSED — no earnings row.
  const { data: existingEarnings, error: earningsReadErr } = await svc
    .from("vendor_earnings")
    .select("id")
    .eq("invoice_id", params.invoiceId)
    .limit(1)

  if (earningsReadErr) {
    return {
      success: false,
      error: "Invoice marked paid, but the earnings record could not be verified. Please re-check before paying out.",
    }
  }

  if (existingEarnings?.length) {
    return { success: true, invoiceId: params.invoiceId }
  }

  // Create earnings record so the vendor sees the payment. The platform does NOT take a cut of a
  // vendor's client invoice — vendors are billed separately for platform use — so the vendor keeps the
  // full amount (platform_fee 0, net = gross).
  const gross = verify.total_amount ?? 0

  const { error: earningsErr } = await svc.from("vendor_earnings").insert({
    vendor_id: verify.vendor_id,
    brokerage_id: ctx.brokerageId,
    invoice_id: params.invoiceId,
    gross_amount: gross,
    platform_fee: 0,
    net_amount: gross,
    status: "available",
  })

  // The insert result was previously discarded entirely, so a failed earnings write
  // reported a fully successful payment and the vendor was simply never credited.
  if (earningsErr) {
    return {
      success: false,
      error: `Invoice marked paid, but the vendor earnings record failed to save: ${earningsErr.message}`,
    }
  }

  return { success: true, invoiceId: params.invoiceId }
  })
}

// ---------------------------------------------------------------------------
// initiateStripeConnectOnboarding — generates a Stripe Connect onboarding URL
// ---------------------------------------------------------------------------

export async function initiateStripeConnectOnboarding(vendorId: string): Promise<{
  success: boolean
  url?: string
  error?: string
}> {
  // Must be the vendor themselves. requireVendorActor() verifies the
  // session user has a vendor role for THIS vendorId. Otherwise any
  // caller could create or repoint another vendor's Stripe Connect
  // account.
  let actor
  try {
    actor = await requireVendorActor(vendorId)
  } catch {
    return { success: false, error: "Unauthorized" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: actor.brokerageId, action: "vendor.stripe_connect.start", actor: { type: "user", userId: actor.userId }, subject: { type: "vendor", id: vendorId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const svc = createServiceClient()

  // The vendor's Connect account lives on the unified owner model
  // (platform_credentials, owner_type="vendor") — the same record the
  // Connection Center writes, so onboarding via either surface is one account.
  const connect = await readVendorStripeConnect(svc, vendorId)

  let accountId: string

  if (connect.accountId) {
    accountId = connect.accountId
  } else {
    // Create a Stripe Express account
    const account = await stripe.accounts.create({ type: "express" })
    accountId = account.id

    const { error } = await upsertVendorStripeAccount(svc, {
      vendorId,
      brokerageId: actor.brokerageId,
      accountId,
    })
    if (error) return { success: false, error }
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"
  // Return to the surface that STARTED onboarding. These used to point at
  // /vendor/settings, which is a bare `redirect('/settings/general')` stub — it
  // drops the query string entirely, so a vendor finishing Stripe's hosted flow
  // landed on an unrelated page and nothing ever reconciled the account. The
  // Connect UI lives on /vendor/earnings (stripe-connect.tsx), and that page now
  // reads ?stripe=complete and calls completeStripeConnectOnboarding().
  const link = await stripe.accountLinks.create({
    account: accountId,
    refresh_url: `${appUrl}/vendor/earnings?stripe=refresh`,
    return_url: `${appUrl}/vendor/earnings?stripe=complete`,
    type: "account_onboarding",
  })

  return { success: true, url: link.url }
  })
}

// ---------------------------------------------------------------------------
// initiateVendorPayout — transfer available earnings to vendor via Stripe Connect
// ---------------------------------------------------------------------------

export async function initiateVendorPayout(params: {
  vendorId: string
  amount: number
  earningIds?: string[]
  method?: "stripe" | "cash_app" | "check" | "manual"
  cashAppReference?: string
  note?: string
}): Promise<{ success: boolean; payoutId?: string; error?: string; w9Warning?: string; earningsWarning?: string }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }

  // ── WHO MAY ASK (owner task, wave 155: "bind vendor payout to the vendor seat and earnings") ─────────────────────────
  // Two seats, and nobody else:
  //   · a TENANT COMMERCE ADMIN (CLAUDE.md §4 — TENANT_COMMERCE_ADMIN_USER_TYPES, lib/auth/resolve-user-role.ts: may
  //     obligate the brokerage to pay; the operational roster minus compliance_officer, derived, never retyped). Under an
  //     act-as grant the EFFECTIVE identity is judged (the grant never exceeds the account it walks, §5);
  //   · THE VENDOR'S OWN SEAT — the session user holds a role row for THIS vendor (requireVendorActor: the one vendor
  //     gate) and that grant is in the session's tenant (decideClaimedTenant — never a hand-written comparison).
  // Lane 155S1 closed the first hole (any seat of the tenant could move the brokerage's money) by admitting admins only,
  // which also refused the vendor's own "Request payout" button. The vendor is admitted again — for its OWN vendor only —
  // because what a payout may cover is now bound below: it is never a number the caller sends.
  // Checked FIRST, before any vendor, W-9, earnings or Stripe read, so a refused seat reaches nothing.
  let requester: "commerce_admin" | "vendor_seat" | null = isTenantCommerceAdmin({ user_type: ctx.userType }) ? "commerce_admin" : null
  const vendorSeat = async (): Promise<boolean> => {
    try {
      const self = await requireVendorActor(params.vendorId)
      return decideClaimedTenant({ actingBrokerageId: ctx.brokerageId, claimedBrokerageId: self.brokerageId }).ok
    } catch {
      return false // not this vendor's seat (or the grant could not be verified) — fail closed
    }
  }
  if (!requester && (await vendorSeat())) requester = "vendor_seat"
  if (!requester) {
    return { success: false, error: "Only this vendor's own account, or a brokerage admin who may commit the brokerage's money, can request this payout." }
  }

  // CRITICAL: caller-supplied vendorId fed straight into stripe.transfers
  // .create() destination. Without this check, any signed-in user could
  // wire money to any other tenant's vendor Stripe Connect account by
  // passing that vendor's id.
  if (!await verifyVendorInCallerBrokerage(params.vendorId, ctx.brokerageId)) {
    return { success: false, error: "Forbidden: vendor not in your brokerage" }
  }

  // WAVE 159 (lane 159F1, finding R2A-04 — owner OC-10, "vendor earnings to be visible per office that sponsors the vendor"): the
  // commerce roster is WHO may commit the brokerage's money, not WHOSE vendor. A team lead or an office broker started a payout for
  // ANY vendor of the tenant — paying out earnings lane 159A1 had already hidden from the same seats. A brokerage-side request now
  // asks the SAME sponsoring-office rule the earnings view asks (vendorSponsorReach), BEFORE any W-9, Stripe, earnings or payout
  // read or write. A seat that fails it is still admitted as the vendor's OWN seat when it is one; otherwise refused in words.
  if (requester === "commerce_admin") {
    const reach = await vendorSponsorReach({ userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, params.vendorId, "payout")
    if (!reach.ok) {
      if (await vendorSeat()) requester = "vendor_seat"
      else return { success: false, error: reach.error }
    }
  }

  const svc = createServiceClient()
  const method = params.method ?? "stripe"

  // ── W-9 SOFT gate (owner round 43): the payout NEVER hard-blocks on a
  // missing W-9 (existing vendors have earned funds mid-flight) — it proceeds
  // and surfaces the honest warning; the governed once-per-period reminder is
  // triggered after the payout lands. Best-effort: a W-9 read failure
  // (pre-migration m275) never touches the money path.
  let w9Warning: string | undefined
  try {
    const { readVendorW9, w9SoftGateWarning } = await import("@/lib/vendors/w9")
    const w9 = await readVendorW9(svc, params.vendorId)
    w9Warning = w9SoftGateWarning(w9.status) ?? undefined
  } catch { /* soft gate stays silent on read failure */ }

  // Stripe: the Connect account is read BEFORE anything is claimed, so "not set up" changes nothing.
  // Vendor Connect account on the unified owner model — tenant scope was
  // already enforced by verifyVendorInCallerBrokerage above.
  const connect = method === "stripe" ? await readVendorStripeConnect(svc, params.vendorId) : null
  if (method === "stripe" && (!connect?.accountId || !connect.onboardingComplete)) {
    return { success: false, error: "Vendor Stripe account not set up", w9Warning }
  }

  // ── WAVE 156 (156N, C26): RECONCILE BEFORE ANY NEW TRANSFER ─────────────────────────────────────────────────────────
  // A Stripe payout still 'pending' with no transfer id is one whose answer was lost (a crash, a timeout, a 5xx between the
  // transfer and the row update). Its earnings stay claimed and it is settled HERE, before anything new is claimed or sent:
  // found on Stripe → the row takes the transfer id; provably absent → it is re-sent under its OWN idempotency key (Stripe
  // hands back the original if it did land); still unknown → this request is refused and nothing new moves.
  const gates = ["resolveWriteContextForTenant (session tenant)", requester === "vendor_seat" ? "the vendor's own seat (requireVendorActor + decideClaimedTenant)" : "isTenantCommerceAdmin (TENANT_COMMERCE_ADMIN_USER_TYPES)", "verifyVendorInCallerBrokerage", "amount = the vendor's AVAILABLE earnings, claimed once (available → paid_out)", "payout row written before the transfer", "Stripe Connect onboarding complete"]
  const recon = await reconcileUnconfirmedStripePayouts(svc, { vendorId: params.vendorId, brokerageId: ctx.brokerageId, actorUserId: ctx.actorUserId, requester, gates })
  if (recon.unresolved.length > 0) {
    return { success: false, error: `An earlier Stripe payout (${recon.unresolved.join(", ")}) has not been confirmed with Stripe yet, so nothing new was sent. Try again shortly.`, w9Warning, earningsWarning: recon.warning }
  }

  // ── WHAT A PAYOUT MAY COVER: THE VENDOR'S AVAILABLE EARNINGS, EACH ONCE ─────────────────────────────────────────────
  // The amount used to be the caller's number, and the vendor button sent no earningIds — so nothing was ever marked
  // paid out and the same "available" balance could be requested again and again. claimAvailableEarnings reads this
  // vendor's 'available' earnings in THIS brokerage (the selected ones when earningIds are given), refuses an amount that
  // is not their sum, and CLAIMS them ('available' → 'paid_out', counted). A second request finds nothing left to claim.
  const bound = await claimAvailableEarnings(svc, { vendorId: params.vendorId, brokerageId: ctx.brokerageId, earningIds: params.earningIds, requestedAmount: params.amount })
  if (!bound.ok && recon.settled.length > 0) {
    // The retry WAS the reconcile: the earlier payout is now recorded with its transfer and nothing new was owed.
    return { success: true, payoutId: recon.settled[0], w9Warning, earningsWarning: recon.warning ?? `An earlier payout was confirmed with Stripe; nothing new was sent.` }
  }
  if (!bound.ok) return { success: false, error: bound.error, w9Warning }

  // The payout row is written BEFORE the transfer (status 'pending'): every claim has an owning record while its money is
  // in flight, and a crash between here and the transfer leaves a visible pending payout — not earnings that silently
  // read "paid out". (It used to be written after the transfer, so a failed insert left money moved with no record.)
  //
  // WAVE 159 (lane 159X2, X2-09 — 159F1 OPEN): a payout by CHECK, CASH APP or MANUAL record moves the brokerage's money outside
  // Stripe and left NO action-ledger row (only the Stripe transfer below is ledgered). Its record — the payout row that owns the
  // claimed earnings — is now written INSIDE withActionLedger (claim → write → settle, keyed by the payout's own id), and the
  // replay hook READS the claim: anything but a fresh claim (a replay, an in-flight or refused claim) writes NO row and returns the
  // claim's own refusal, so the claimed earnings are given back below. Stripe keeps its own ledgered transfer (ledgerToolCall).
  const payoutRowId = crypto.randomUUID()
  // The builder is awaited HERE and its { data, error } handed back whole — the refusal is read at the write (swallowed-refusal-census).
  const writePayoutRow = async () => {
    const { data, error } = await svc
    .from("vendor_payouts")
    .insert({
      id: payoutRowId,
      vendor_id: params.vendorId,
      brokerage_id: ctx.brokerageId,
      amount: bound.amount,
      payout_method: method,
      // `stripe_transfer_id` IS NOT WRITE-ONLY — its reader is the webhook
      // matcher at lib/vendors/vendor-payout-events.ts:130, which finds this
      // row by `.eq(mapping.column, …)` where `mapping.column` comes from
      // VENDOR_PAYOUT_COMPLETION_EVENTS (:77-78). Because the column name is a
      // VARIABLE, no static scanner can resolve the term — the opposite-missing
      // census counts it under "unresolvable filter terms" and reports the
      // column as read by nobody. It is the id transfer.created / transfer.reversed
      // arrive quoting, so deleting it would strand every Stripe payout in
      // 'processing' forever. Nothing to build and nothing to delete (§1).
      // Set by the update below once the transfer exists.
      stripe_transfer_id: null,
      cash_app_reference: params.cashAppReference ?? null,
      status: "pending",
      earnings_ids: bound.ids,
      note: params.note ?? null,
    })
    .select("id")
    .single()
    return { data, error }
  }
  type PayoutRowWrite = { data: { id: string } | null; error: { message: string } | null }
  const written: PayoutRowWrite = method === "stripe"
    ? ((await writePayoutRow()) as PayoutRowWrite)
    : await (await import("@/lib/kernel/action-ledger")).withActionLedger<PayoutRowWrite>({
        brokerageId: ctx.brokerageId, action: "vendor.payout.record_offline", actor: { type: "user", userId: ctx.actorUserId },
        subject: { type: "vendor_payout", id: payoutRowId }, cycle: payoutRowId, riskClass: "FINANCIAL", systemSource: "vendor_payout",
        reasonCode: "HUMAN_REQUESTED", trustClass: "authorized_human", approvalBasis: "policy_permitted",
        dependencies: [{ type: "vendor", id: params.vendorId, version: null }, ...bound.ids.slice(0, 20).map((eid) => ({ type: "vendor_earning", id: eid, version: null }))],
        detail: { vendor_id: params.vendorId, amount: bound.amount, method, earnings: bound.ids.length, requested_by: requester, has_reference: !!params.cashAppReference, gates },
      }, async () => (await writePayoutRow()) as PayoutRowWrite, {
        settle: (r) => (r.error || !r.data ? { status: "failed", outcome: "payout_not_recorded", error: r.error?.message ?? "no row" } : { status: "executed", outcome: "payout_recorded_offline", providerRef: r.data.id }),
        replay: (claim) => ({ data: null, error: { message: claim.kind === "replay" ? "This payout was already recorded — nothing new was recorded." : claim.kind === "refused" ? `The payout could not be recorded: ${claim.error}` : "This payout is already being recorded — nothing new was recorded." } }),
      })
  const payout = written.data
  const error = written.error

  if (error || !payout) {
    // Nothing moved. Give the claim back, and say so if that could not be done.
    const undo = await releaseClaimedEarnings(svc, { vendorId: params.vendorId, brokerageId: ctx.brokerageId, ids: bound.ids })
    return { success: false, error: error?.message ?? "The payout could not be recorded — nothing was paid.", w9Warning, earningsWarning: undo.warning }
  }

  let earningsWarning: string | undefined

  if (method === "stripe" && connect) {
    // ── THE BROKERAGE'S MONEY LEAVES THE BROKERAGE'S ACCOUNT ─────────────────
    //
    // `vendor_job_bill` (lib/billing/stripe-account-scope.ts): the payer is the
    // BROKERAGE and the payee is the vendor. This used to be
    // `stripe.transfers.create()` on the platform seam, so the funds left the
    // PRODUCT's balance — a payout that succeeded, returned a transfer id and
    // rendered a green badge while paying a vendor the product never hired, out of
    // a balance that owes them nothing, on a 1099 issued by the wrong entity.
    //
    // The scope is the BROKERAGE and deliberately not `ctx.userId` / the caller's
    // team: `vendor_payouts.brokerage_id` and `vendor_earnings.brokerage_id` name
    // the brokerage as the party on the hook, and the rule this repo states once is
    // that the account belongs to the PAYER/PAYEE — never to whoever clicked. An
    // agent-scoped resolution would let WHO PRESSED THE BUTTON pick the balance.
    //
    // Fail-closed: a brokerage with no Stripe credential gets the resolver's
    // sentence back as `error`, which app/vendor/earnings/payout-button.tsx renders
    // verbatim. It never falls through to the platform's account.
    // WAVE 155 (lane 155R8, D 152): a SECOND payout door (a vendor invoice is not a commission — the commission release gate does
    // not apply), so it writes its OWN decision record: the transfer runs inside ledgerToolCall (session human → authorized_human;
    // claim → transfer → settle on ONE row, its detail.governance naming the gates above). Secrets never enter the detail.
    // WAVE 156 (156N, C26): the send and its settlement are ONE helper (sendAndSettleStripePayout, below) shared with the
    // reconcile-before-retry path, so a first send and a re-send carry the same idempotency key and read failures the same way.
    const sent = await sendAndSettleStripePayout(svc, {
      payout: { id: payout.id, amount: bound.amount, earningsCount: bound.ids.length, earningIds: bound.ids },
      vendorId: params.vendorId, brokerageId: ctx.brokerageId, actorUserId: ctx.actorUserId, requester, gates, destinationAccountId: connect.accountId!,
    })
    earningsWarning = sent.warning
    if (sent.state !== "sent") {
      return { success: false, error: sent.error ?? "The payout could not be sent.", w9Warning, earningsWarning }
    }
  }

  // THE CHASE: payout activity with no W-9 on file → governed b2b transactional
  // reminder, deduped once per period inside maybeSendVendorW9Reminder.
  // Best-effort — never blocks or fails the payout.
  if (w9Warning) {
    try {
      const { maybeSendVendorW9Reminder } = await import("@/lib/vendors/w9")
      await maybeSendVendorW9Reminder(svc, {
        vendorId: params.vendorId,
        brokerageId: ctx.brokerageId,
        userId: ctx.userId,
        trigger: "payout",
      })
    } catch (err) {
      console.error("[initiateVendorPayout] W-9 reminder failed (non-blocking):", err)
    }
  }

  return { success: true, payoutId: payout.id, w9Warning, earningsWarning }
}

// ── WAVE 156 (lane 156N, canary C26): send → settle, and reconcile before any re-send (module-private) ──────────────
//
// THE DEFECT (red at b261c474): every failed create was read as "no money moved", so a timeout or a 5xx AFTER Stripe had
// created the transfer marked the payout 'failed' and released its earnings, and the vendor's next request paid them a
// second time. A crash between the transfer and the row update left the row 'pending' with no transfer id, which nothing
// ever read again. Now: the create carries an idempotency key derived from the payout row and the row's id as its
// transfer_group; only a PROVABLE refusal releases earnings; an unknown answer is looked up on Stripe first, and a row
// still unconfirmed blocks every new payout for that vendor until it is settled.

type StripePayoutSendState = "sent" | "failed" | "unconfirmed"

/** The idempotency key a payout row's transfer is created under: the same row always sends under the same key. */
function vendorPayoutIdempotencyKey(payoutId: string): string {
  return `vendor-payout-${payoutId}`
}

async function sendAndSettleStripePayout(
  svc: PayoutDb,
  a: {
    payout: { id: string; amount: number; earningsCount: number; earningIds: string[] }
    vendorId: string; brokerageId: string; actorUserId: string; requester: string; gates: string[]; destinationAccountId: string; resend?: boolean
  },
): Promise<{ state: StripePayoutSendState; transferId?: string; error?: string; warning?: string }> {
  const { ledgerToolCall, governanceRecord, decisionRefFromRow } = await import("@/lib/kernel/action-ledger")
  const scope = { side: "tenant" as const, brokerageId: a.brokerageId }
  // ── THE ONE GATE IN FRONT OF THE ONE SEAM (every provider call of this door — first send and reconcile re-send — is below) ──
  // The vendor is verified in the caller's tenant, and the money rides a claim: a first send rides the claim its caller just made
  // with claimAvailableEarnings; a re-send rides the claim its payout row ALREADY holds. confirmClaimedEarnings proves that claim
  // here (the row is this vendor's, this tenant's, still pending without a transfer, its earnings read paid out in this tenant and
  // sum to its amount) — so neither path reaches Stripe on a claim it cannot show.
  if (!(await verifyVendorInCallerBrokerage(a.vendorId, a.brokerageId))) return { state: "unconfirmed", error: "Forbidden: vendor not in your workspace" }
  const claim = await confirmClaimedEarnings(svc, { payoutId: a.payout.id, vendorId: a.vendorId, brokerageId: a.brokerageId, earningIds: a.payout.earningIds, amount: a.payout.amount })
  if (!claim.ok) return { state: "unconfirmed", error: claim.error, warning: `Payout ${a.payout.id} was not sent: ${claim.error}` }
  // A RE-SEND IS THE SAME PAYOUT THE PERSON ALREADY AUTHORIZED: it carries that recorded decision (the first transfer's ledger row,
  // read by decisionRefFromRow — checked at the sink for tenant and superseded facts), never a new authorization minted by the
  // later request. A first send has no prior decision: the person's click is the decision.
  let carried: ReturnType<typeof decisionRefFromRow> = null
  if (a.resend) {
    const { data: prior } = await svc.from("agent_action_ledger").select("id, brokerage_id, actor_manager_key, actor_user_id, detail")
      .eq("brokerage_id", a.brokerageId).eq("action", "vendor.payout.transfer").eq("detail->>payout_id", a.payout.id).order("created_at", { ascending: true }).limit(1)
    carried = decisionRefFromRow(((prior ?? []) as Array<Record<string, any>>)[0] as never)
  }
  const transfer = (await ledgerToolCall({
    brokerageId: a.brokerageId, action: "vendor.payout.transfer", channel: "payout_sink", actor: { type: "user", userId: a.actorUserId },
    subject: { type: "vendor", id: a.vendorId }, riskClass: "IRREVERSIBLE", systemSource: "vendor_payout", reasonCode: "HUMAN_REQUESTED",
    ...(carried ? { sink: { decision: carried, decisionRequired: true } } : {}),
    trustClass: "authorized_human", approvalBasis: "policy_permitted", dependencies: [{ type: "vendor", id: a.vendorId, version: null }, { type: "vendor_payout", id: a.payout.id, version: null }, ...a.payout.earningIds.slice(0, 20).map((id) => ({ type: "vendor_earning", id, version: null }))],
    detail: { amount: a.payout.amount, earnings: a.payout.earningsCount, requested_by: a.requester, payout_id: a.payout.id, idempotency_key: vendorPayoutIdempotencyKey(a.payout.id), authorized_by: carried ? `the decision recorded when this payout was first sent (${carried.id})` : a.resend ? "this request (no recorded first-send decision — a payout from before the ledger)" : "this request", governance: governanceRecord({
      plane: "tool_boundary", verdict: "allow", scope: { brokerageId: a.brokerageId, userId: a.actorUserId }, actor: { type: "user", id: a.actorUserId },
      entity: { type: "vendor", id: a.vendorId, version: null }, objective: "vendor.payout.transfer", policyConstraints: ["sink rule (D 152): irreversible payout — second door", ...a.gates],
      rationale: "a vendor payout from the brokerage's own Stripe account", trustClass: "authorized_human", approvalBasis: "policy_permitted",
    }) },
  }, () => createTransfer(
    {
      amount: a.payout.amount,
      destinationAccountId: a.destinationAccountId,
      description: `Vendor payout — ${a.vendorId}`,
      metadata: { vendorId: a.vendorId, brokerageId: a.brokerageId, payoutId: a.payout.id },
      idempotencyKey: vendorPayoutIdempotencyKey(a.payout.id),
      transferGroup: a.payout.id,
    },
    { side: "tenant", brokerageId: a.brokerageId },
  ))) as Awaited<ReturnType<typeof createTransfer>> & { governance?: unknown }

  let transferId = transfer.success ? transfer.transferId : undefined
  let reconciled = false
  if (!transferId) {
    // A refusal at the action-ledger sink never ran the call; a provider refusal is definite. Anything else may have landed.
    const provablyRefused = transfer.outcome === "refused" || (transfer.governance !== undefined && !("outcome" in transfer))
    if (provablyRefused) {
      // No money moved. The payout row says so ('failed' — an honest record of the attempt, never a pending payout nobody is
      // going to make) and its earnings go back to 'available' through the ONE release rule (lib/vendors/vendor-payout-events.ts).
      const { data: marked, error: markErr } = await svc
        .from("vendor_payouts")
        .update({ status: "failed" })
        .eq("id", a.payout.id)
        .eq("brokerage_id", a.brokerageId)
        .eq("status", "pending")
        .select("id")
      let warning: string | undefined
      if (markErr || (marked ?? []).length !== 1) {
        warning = `Payout ${a.payout.id} did not send, but its record could not be marked failed (${markErr?.message ?? "no row matched"}) — its earnings stay reserved until that is corrected.`
      } else {
        const { releaseEarningsOfFailedPayout } = await import("@/lib/vendors/vendor-payout-events")
        const release = await releaseEarningsOfFailedPayout(svc, a.payout.id)
        if (!release.ok || release.released !== a.payout.earningsCount) {
          warning = `Payout ${a.payout.id} did not send, but only ${release.released} of ${a.payout.earningsCount} earnings were made available again${release.error ? ` (${release.error})` : ""}.`
        }
      }
      if (warning) console.error(`[initiateVendorPayout] ${warning}`)
      return { state: "failed", error: transfer.error ?? "The payout could not be sent.", warning }
    }
    // UNKNOWN: ask Stripe whether this payout's transfer exists before anything is released or re-sent.
    const found = await findTransferForPayout({ payoutId: a.payout.id, destinationAccountId: a.destinationAccountId }, scope)
    if (!found.ok || !found.transfer) {
      const warning = `Stripe did not confirm payout ${a.payout.id} (${transfer.error ?? "no answer"}${found.ok ? "" : `; lookup: ${found.error ?? "failed"}`}). It stays pending with its earnings reserved and is confirmed before anything else is sent.`
      console.error(`[initiateVendorPayout] ${warning}`)
      return { state: "unconfirmed", error: "Stripe did not confirm this payout. It is held as pending and will be confirmed before anything else is sent.", warning }
    }
    transferId = found.transfer.id
    reconciled = true
  }

  // The money moved. The row now carries the transfer id the provider's completion event will quote, and reads
  // 'processing' until that event closes it (the writer never marks a payout paid itself).
  const { data: sentRows, error: sentErr } = await svc
    .from("vendor_payouts")
    .update({ stripe_transfer_id: transferId, status: "processing" })
    .eq("id", a.payout.id)
    .eq("brokerage_id", a.brokerageId)
    .eq("status", "pending")
    .select("id")
  if (sentErr || (sentRows ?? []).length !== 1) {
    // The transfer EXISTS; the next request's reconcile finds it by the same lookup. The record that could not be updated
    // rides beside the success, loudly.
    const warning = `Transfer ${transferId} was sent, but payout ${a.payout.id} still reads pending (${sentErr?.message ?? "no row matched"}) — it is reconciled before the next payout for this vendor.`
    console.error(`[initiateVendorPayout] ${warning}`)
    return { state: "sent", transferId, warning }
  }
  return { state: "sent", transferId, warning: reconciled ? `Stripe's answer was lost, but transfer ${transferId} for payout ${a.payout.id} was found and recorded.` : undefined }
}

/**
 * Every Stripe payout of this vendor in this brokerage still 'pending' with no transfer id: settled BEFORE any new claim or
 * transfer. Found on Stripe → recorded (no new transfer). Provably absent → re-sent under the row's own idempotency key and the
 * row's OWN amount (never a new number). Unconfirmed → returned, and the caller refuses the new request.
 */
async function reconcileUnconfirmedStripePayouts(
  svc: PayoutDb,
  a: { vendorId: string; brokerageId: string; actorUserId: string; requester: string; gates: string[] },
): Promise<{ unresolved: string[]; settled: string[]; warning?: string }> {
  const { data, error } = await svc
    .from("vendor_payouts")
    .select("id, amount, earnings_ids, initiated_at")
    .eq("vendor_id", a.vendorId)
    .eq("brokerage_id", a.brokerageId)
    .eq("payout_method", "stripe")
    .eq("status", "pending")
    .is("stripe_transfer_id", null)
  if (error) return { unresolved: ["(unreadable)"], settled: [], warning: `Earlier payouts could not be read (${error.message}) — nothing new was sent.` }
  const rows = (data ?? []) as Array<{ id: string; amount: number | string; earnings_ids: string[] | null; initiated_at?: string | null }>
  if (rows.length === 0) return { unresolved: [], settled: [] }
  const connect = await readVendorStripeConnect(svc, a.vendorId)
  if (!connect?.accountId) return { unresolved: rows.map((r) => r.id), settled: [], warning: "The vendor's Stripe account could not be read to confirm an earlier payout." }
  const scope = { side: "tenant" as const, brokerageId: a.brokerageId }
  const unresolved: string[] = [], settled: string[] = []
  const warnings: string[] = []
  for (const row of rows) {
    const found = await findTransferForPayout({ payoutId: row.id, destinationAccountId: connect.accountId, createdSince: row.initiated_at ?? null }, scope)
    if (!found.ok) { unresolved.push(row.id); warnings.push(found.error ?? "lookup failed"); continue }
    if (found.transfer) {
      const { data: rec, error: recErr } = await svc
        .from("vendor_payouts")
        .update({ stripe_transfer_id: found.transfer.id, status: "processing" })
        .eq("id", row.id)
        .eq("brokerage_id", a.brokerageId)
        .eq("status", "pending")
        .is("stripe_transfer_id", null)
        .select("id")
      if (recErr || (rec ?? []).length !== 1) { unresolved.push(row.id); warnings.push(`payout ${row.id}: transfer ${found.transfer.id} found but not recorded`) } else { settled.push(row.id); warnings.push(`Stripe transfer ${found.transfer.id} for earlier payout ${row.id} was found and recorded; nothing was sent twice.`) }
      continue
    }
    const ids = row.earnings_ids ?? []
    const resent = await sendAndSettleStripePayout(svc, {
      payout: { id: row.id, amount: Number(row.amount), earningsCount: ids.length, earningIds: ids },
      vendorId: a.vendorId, brokerageId: a.brokerageId, actorUserId: a.actorUserId, requester: a.requester, gates: [...a.gates, "reconciled before re-send (C26)"], destinationAccountId: connect.accountId, resend: true,
    })
    if (resent.state === "unconfirmed") unresolved.push(row.id); else if (resent.state === "sent") settled.push(row.id)
    if (resent.warning) warnings.push(resent.warning)
  }
  return { unresolved, settled, warning: warnings.length ? warnings.join(" ") : undefined }
}

/**
 * The claim a payout row holds, proven before any provider call: the row is this vendor's and this tenant's, still 'pending' with no
 * transfer id, and every earning it names reads 'paid_out' for this vendor in this tenant and they sum to the row's amount. A first
 * send passes because claimAvailableEarnings just made exactly that claim; a re-send passes only while the original claim stands.
 */
async function confirmClaimedEarnings(
  svc: PayoutDb,
  a: { payoutId: string; vendorId: string; brokerageId: string; earningIds: string[]; amount: number },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: row, error } = await svc.from("vendor_payouts").select("id, amount, status, stripe_transfer_id")
    .eq("id", a.payoutId).eq("vendor_id", a.vendorId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error || !row) return { ok: false, error: "the payout record could not be read in this workspace" }
  const r = row as { amount: number | string; status: string; stripe_transfer_id: string | null }
  if (r.status !== "pending" || r.stripe_transfer_id) return { ok: false, error: "the payout is no longer waiting to be sent" }
  if (!a.earningIds.length) return { ok: false, error: "the payout names no earnings" }
  const { data: held, error: heldErr } = await svc.from("vendor_earnings").select("id, net_amount")
    .in("id", a.earningIds).eq("vendor_id", a.vendorId).eq("brokerage_id", a.brokerageId).eq("status", "paid_out")
  if (heldErr) return { ok: false, error: "the payout's earnings could not be read" }
  const rows = (held ?? []) as Array<{ net_amount: number | string | null }>
  const cents = rows.reduce((s, e) => s + Math.round(Number(e.net_amount ?? 0) * 100), 0)
  if (rows.length !== a.earningIds.length || cents !== Math.round(Number(r.amount) * 100) || cents !== Math.round(a.amount * 100)) {
    return { ok: false, error: "the payout's earnings no longer match its claim" }
  }
  return { ok: true }
}

// ── the binding's two halves (module-private: a "use server" file exports only its actions) ──────────────────────────

type PayoutDb = ReturnType<typeof createServiceClient>

/**
 * Read this vendor's AVAILABLE earnings in this brokerage, refuse an amount that is not their sum, and CLAIM them.
 * The claim is one conditional update ('available' → 'paid_out', pinned to vendor + brokerage, `.select()`ed and
 * COUNTED — CLAUDE.md §3): two requests racing for the same earnings cannot both match them, so the loser gets fewer
 * rows than it read, gives back what it took, and is refused. The amount returned is the sum of what was claimed.
 */
async function claimAvailableEarnings(
  svc: PayoutDb,
  a: { vendorId: string; brokerageId: string; earningIds?: string[]; requestedAmount: number },
): Promise<{ ok: true; ids: string[]; amount: number } | { ok: false; error: string }> {
  const wanted = a.earningIds?.length ? [...new Set(a.earningIds)] : null
  let q = svc
    .from("vendor_earnings")
    .select("id, net_amount")
    .eq("vendor_id", a.vendorId)
    .eq("brokerage_id", a.brokerageId)
    .eq("status", "available")
  if (wanted) q = q.in("id", wanted)
  const { data: availableRows, error: readErr } = await q
  if (readErr) return { ok: false, error: "The available earnings could not be read — nothing was paid." }
  const rows = (availableRows ?? []) as Array<{ id: string; net_amount: number | string | null }>
  if (wanted && rows.length !== wanted.length) {
    return { ok: false, error: "Some of the selected earnings are not available for payout — they are already paid out, on hold, or not this vendor's." }
  }
  const cents = rows.reduce((sum, r) => sum + Math.round(Number(r.net_amount ?? 0) * 100), 0)
  if (rows.length === 0 || !(cents > 0)) return { ok: false, error: "There are no available earnings to pay out." }
  const due = cents / 100
  if (!Number.isFinite(Number(a.requestedAmount)) || Math.abs(Number(a.requestedAmount) - due) > 0.005) {
    // Lane 159F1 (R2A-04): a refusal never carries a money figure — the amount is read on the earnings page by whoever may see it.
    return { ok: false, error: "A payout must equal the available earnings, and they have changed since the page loaded. Refresh the page and try again." }
  }
  const ids = rows.map((r) => r.id)
  const { data: claimedRows, error: claimErr } = await svc
    .from("vendor_earnings")
    .update({ status: "paid_out" })
    .in("id", ids)
    .eq("vendor_id", a.vendorId)
    .eq("brokerage_id", a.brokerageId)
    .eq("status", "available")
    .select("id")
  if (claimErr) return { ok: false, error: "The available earnings could not be reserved — nothing was paid." }
  const claimed = ((claimedRows ?? []) as Array<{ id: string }>).map((r) => r.id)
  if (claimed.length !== ids.length) {
    // Another request took some of them between the read and the claim. Give back what this one took.
    const undo = await releaseClaimedEarnings(svc, { vendorId: a.vendorId, brokerageId: a.brokerageId, ids: claimed })
    if (undo.warning) console.error(`[initiateVendorPayout] ${undo.warning}`)
    return { ok: false, error: "These earnings were just claimed by another payout request. Refresh the page and try again." }
  }
  return { ok: true, ids: claimed, amount: due }
}

/** Give a claim back when NO payout row holds it yet ('paid_out' → 'available', pinned and counted). */
async function releaseClaimedEarnings(
  svc: PayoutDb,
  a: { vendorId: string; brokerageId: string; ids: string[] },
): Promise<{ released: number; warning?: string }> {
  if (a.ids.length === 0) return { released: 0 }
  const { data, error } = await svc
    .from("vendor_earnings")
    .update({ status: "available" })
    .in("id", a.ids)
    .eq("vendor_id", a.vendorId)
    .eq("brokerage_id", a.brokerageId)
    .eq("status", "paid_out")
    .select("id")
  const released = (data ?? []).length
  if (error || released !== a.ids.length) {
    return { released, warning: `Only ${released} of ${a.ids.length} reserved earnings were made available again${error ? ` (${error.message})` : ""} — the rest still read paid out with no payout behind them.` }
  }
  return { released }
}

/**
 * THE SPONSORING OFFICE'S REACH OVER ONE VENDOR'S MONEY (lane 159A1's OC-10 rule, lifted here by lane 159F1 so the payout door asks
 * the SAME question the earnings view asks — finding R2A-04). "Vendor earnings are visible per office that sponsors the vendor":
 * the vendor's sponsor (lib/vendors/vendor-scope.ts readVendorSponsorOffices, vendors.sponsor_location_id — m1365) judged by the
 * office-billing rule (lib/auth/agent-work-oversight.ts assertOfficeBillingReach, act "read"): a tenant-wide books seat reaches
 * every vendor; an office broker only a vendor their office sponsors; an unrecorded sponsor is the tenant account's (owner /
 * finance only); a team lead is not a books seat and reaches none. Module-private ("use server": every export is an endpoint).
 * Fail closed: a refused read refuses, in words that name who can — never a figure.
 */
async function vendorSponsorReach(
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  vendorId: string,
  what: "earnings" | "payout",
): Promise<{ ok: true; tenantWide: boolean } | { ok: false; error: string }> {
  const { assertVendorSponsorReach } = await import("@/lib/vendors/vendor-scope")
  const reach = await assertVendorSponsorReach(createServiceClient(), viewer, vendorId)
  if (reach.ok) return { ok: true, tenantWide: reach.tenantWide }
  const sponsorOffice = reach.sponsorOffice
  // A blind sponsor read keeps its own sentence (the earnings view's words, unchanged); a blind office read says itself.
  if (reach.unreadable === "sponsor") return { ok: false, error: what === "earnings" ? `${reach.error} Nothing is shown until it can be.` : `${reach.error} Nothing was paid.` }
  if (reach.unreadable === "office") return { ok: false, error: reach.error }
  if (what === "payout") {
    return { ok: false, error: sponsorOffice
      ? "This vendor is sponsored by an office outside your assignment — its payouts are started by that office's broker or by the tenant owner or finance."
      : "This vendor's sponsoring office is not recorded — its payouts are started by the tenant owner or finance only." }
  }
  return { ok: false, error: sponsorOffice
    ? "This vendor is sponsored by an office outside your assignment — its earnings are shown to that office's broker and to the tenant owner or finance."
    : "This vendor's sponsoring office is not recorded — its earnings are shown to the tenant owner or finance only." }
}

// ---------------------------------------------------------------------------
// getVendorEarningsSummary — used by vendor earnings page
// ---------------------------------------------------------------------------

export async function getVendorEarningsSummary(
  vendorId: string
): Promise<VendorEarningsSummary> {
  // Allow either the vendor themselves (portal session) or the brokerage seats the OC-10 rule below admits.
  // WAVE 159 (lane 159A1 — reach audit §7.2 "getVendorEarningsSummary: no gate"): the tenant arm admitted ANY signed-in member
  // of the vendor's brokerage — an agent, an isa, a coordinator, a contact seat — to the vendor's gross and net earnings, its
  // invoices and its payouts (CLAUDE.md §5: a vendor's money is the vendor's and the brokerage's books', nobody else's). It was
  // then narrowed to the commerce tier (isTenantCommerceAdmin); the resume's OC-10 rule below replaces that tier.
  //
  // WAVE 159 resume (lane 159A1 — owner ruling OC-10, canaries 32/33): "vendor earnings are visible at the SPONSORING office;
  // owner/finance see the tenant aggregate; the vendor sees only their own; an unrelated office sees nothing." The brokerage arm
  // is no longer "any commerce seat of the tenant": it is lane 159A0's office-billing rule (lib/auth/agent-work-oversight.ts
  // assertOfficeBillingReach, act "read") asked of the vendor's SPONSORING office (lib/vendors/vendor-scope.ts
  // readVendorSponsorOffices — vendors.sponsor_location_id, m1365). A tenant-wide books seat reads every vendor; an office broker
  // reads only a vendor their office sponsors; a sponsor that is not recorded (m1365 not applied, or the inviter had no office)
  // is the tenant account's — owner / finance only. A team lead is not a books seat (m472) and reads none. Every read's error
  // is read; a refusal or a blind read says so in `error`, never a silent zero.
  const nothing = (error: string): VendorEarningsSummary => ({
    error, grossTotal: 0, netTotal: 0, pendingAmount: 0, availableAmount: 0, paidOutAmount: 0, invoices: [], payouts: [],
  })
  let brokerageId: string | null = null
  let viewedAs: VendorEarningsSummary["viewedAs"] = undefined
  try {
    const actor = await requireVendorActor(vendorId)
    brokerageId = actor.brokerageId
    viewedAs = "vendor"
  } catch {
    const ctx = await resolveActingContext()
    if (!ctx.ok || !ctx.brokerageId) return nothing("Sign in to see this vendor's earnings.")
    if (!(await verifyVendorInCallerBrokerage(vendorId, ctx.brokerageId))) return nothing("This vendor is not one of your brokerage's vendors.")
    const reach = await vendorSponsorReach({ userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, vendorId, "earnings")
    if (!reach.ok) return nothing(reach.error)
    brokerageId = ctx.brokerageId
    viewedAs = reach.tenantWide ? "tenant" : "sponsoring_office"
  }

  if (!brokerageId) return nothing("This vendor's earnings could not be opened.")

  const svc = createServiceClient()

  const [{ data: earnings, error: earningsErr }, { data: invoices, error: invoicesErr }, { data: payouts, error: payoutsErr }] =
    await Promise.all([
      svc
        .from("vendor_earnings")
        .select("*")
        .eq("vendor_id", vendorId)
        .eq("brokerage_id", brokerageId),
      svc
        .from("vendor_invoices")
        .select("id, invoice_number, total_amount, status, due_date, paid_at, billed_to")
        .eq("vendor_id", vendorId)
        .eq("brokerage_id", brokerageId)
        .order("created_at", { ascending: false }),
      svc
        .from("vendor_payouts")
        // cash_app_reference is the manual-payout transaction ref written at
        // payout creation and read by nobody — without it a vendor could not
        // match a "cash_app" payout row to the payment that actually reached them.
        // `note` and `earnings_ids` were the same shape of orphan write: the
        // brokerage's explanation of the payout, and the set of earnings it
        // settled. Both are written by initiateVendorPayout above and neither had
        // a reader, so a vendor saw an amount with no account of what it covered.
        // `stripe_transfer_id` is the SAME shape for the Stripe method: the tr_…
        // reference the payee matches against their own Stripe balance. Read here
        // (2026-09-07) beside cash_app_reference — the webhook matcher at
        // lib/vendors/vendor-payout-events.ts:130 reads it too, but through a
        // variable column name no static scan can see.
        .select("id, amount, payout_method, status, initiated_at, completed_at, cash_app_reference, stripe_transfer_id, note, earnings_ids")
        .eq("vendor_id", vendorId)
        .eq("brokerage_id", brokerageId)
        .order("initiated_at", { ascending: false }),
    ])

  // A refused read is not "no earnings": say so (CLAUDE.md §3 — supabase-js resolves refusals).
  if (earningsErr || invoicesErr || payoutsErr) return nothing("This vendor's earnings could not be read right now — nothing is shown until they can be.")

  const earningsData = earnings ?? []
  const grossTotal = earningsData.reduce((s: number, e: any) => s + (e.gross_amount ?? 0), 0)
  const netTotal = earningsData.reduce((s: number, e: any) => s + (e.net_amount ?? 0), 0)
  const pendingAmount = earningsData.filter((e: any) => e.status === "pending").reduce((s: number, e: any) => s + e.net_amount, 0)
  const availableAmount = earningsData.filter((e: any) => e.status === "available").reduce((s: number, e: any) => s + e.net_amount, 0)
  const paidOutAmount = earningsData.filter((e: any) => e.status === "paid_out").reduce((s: number, e: any) => s + e.net_amount, 0)

  return {
    viewedAs,
    grossTotal,
    netTotal,
    pendingAmount,
    availableAmount,
    paidOutAmount,
    invoices: (invoices ?? []).map((i: any) => ({
      id: i.id,
      invoiceNumber: i.invoice_number,
      total: i.total_amount,
      status: i.status,
      dueDate: i.due_date,
      paidAt: i.paid_at,
      billedTo: i.billed_to,
    })),
    payouts: (payouts ?? []).map((p: any) => ({
      id: p.id,
      amount: p.amount,
      method: p.payout_method,
      status: p.status,
      initiatedAt: p.initiated_at,
      completedAt: p.completed_at,
      cashAppReference: p.cash_app_reference ?? null,
      stripeTransferId: p.stripe_transfer_id ?? null,
      note: p.note ?? null,
      // The column is a uuid[] with DEFAULT '{}'. A non-array (legacy null) must
      // read as 0 covered earnings, never as a crash on .length.
      coveredEarningsCount: Array.isArray(p.earnings_ids) ? p.earnings_ids.length : 0,
    })),
  }
}

// ---------------------------------------------------------------------------
// completeStripeConnectOnboarding — called from the return URL to mark complete
// ---------------------------------------------------------------------------

/**
 * WIRED (w4s1) — `app/vendor/earnings/page.tsx` calls this when Stripe redirects
 * the vendor back with `?stripe=complete`. It is also the only implementation that
 * can turn `stripe_onboarding_complete` back OFF.
 *
 * Survivor for the "flip the flag on" half: `app/api/billing/webhook/route.ts`,
 * the `account.updated` branch → `lib/connections/vendor-stripe.ts:
 * setStripeOnboardingByAccount`. That path is wired and works, so this is not the
 * only writer and cannot simply be "wired" as the missing one.
 *
 * But it is NOT redundant, because the webhook branch is
 *     if (details_submitted && charges_enabled) setStripeOnboardingByAccount(..., true)
 * — it only ever sets TRUE. This function computes the same boolean and passes it
 * through, so it also DEMOTES. That matters on a money path: when Stripe later
 * restricts a connected account (expired documents, failed verification,
 * `charges_enabled` goes false), the webhook leaves the flag true forever, and
 * `initiateVendorPayout` hard-gates on exactly that flag before calling
 * `stripe.transfers.create()`. So the payout lane keeps transferring to a
 * destination that can no longer receive, on a stale flag.
 *
 * It is also the synchronous confirmation for a vendor returning from Stripe's
 * hosted flow — webhooks are eventually consistent, and Connect events have to be
 * separately enabled on the endpoint for that branch to ever fire.
 *
 * Correctly gated (`requireVendorActor(vendorId)` — the caller must BE this vendor),
 * so the vendorId passed in must be a `vendors.id` (the canonical linkage is
 * `user_role_assignments.vendor_id`; `vendors` has no user_id).
 *
 * DONE (was a handoff): the survivor's promote-only hole is fixed — the webhook's
 * `account.updated` branch now passes the computed boolean instead of gating on it.
 * DONE (was a handoff): `initiateStripeConnectOnboarding` now returns the vendor to
 * `/vendor/earnings?stripe=complete` (it pointed at `/vendor/settings`, a bare
 * `redirect('/settings/general')` stub that drops the query string), and that page
 * calls this on the param.
 */
export async function completeStripeConnectOnboarding(vendorId: string): Promise<{
  success: boolean
  error?: string
}> {
  // Called from the Stripe redirect — must be the vendor themselves
  let actor
  try {
    actor = await requireVendorActor(vendorId)
  } catch {
    return { success: false, error: "Unauthorized" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: actor.brokerageId, action: "vendor.stripe_connect.complete", actor: { type: "user", userId: actor.userId }, subject: { type: "vendor", id: vendorId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const svc = createServiceClient()

  // Connect account on the unified owner model; tenant scope enforced via
  // requireVendorActor() above.
  const connect = await readVendorStripeConnect(svc, vendorId)

  if (!connect.accountId) {
    return { success: false, error: "No Stripe account found" }
  }

  // Verify the account is actually onboarded in Stripe
  const account = await stripe.accounts.retrieve(connect.accountId)
  const complete = Boolean(account.details_submitted && account.charges_enabled)

  await setVendorStripeOnboarding(svc, vendorId, complete)

  return { success: complete, error: complete ? undefined : "Onboarding not yet complete in Stripe" }
  })
}

// ═══════════════════════════════════════════════════════════════════════════
// VENDOR → BUYER/SELLER INVOICING (the client-billing lane)
//
// MIGRATION NOTE (1104 — write the SQL, do not apply here):
//   ALTER TABLE vendor_invoices DROP CONSTRAINT IF EXISTS vendor_invoices_billed_to_check;
//   ALTER TABLE vendor_invoices ADD CONSTRAINT vendor_invoices_billed_to_check
//     CHECK (billed_to IN ('brokerage', 'contact', 'vendor'));
//   ALTER TABLE vendor_invoices
//     ADD COLUMN IF NOT EXISTS quickbooks_invoice_id TEXT,
//     ADD COLUMN IF NOT EXISTS quickbooks_synced_at TIMESTAMPTZ;
// billed_to='contact' + the contact-billing lane below work WITHOUT the migration;
// only billed_to='vendor' (tenant→vendor charges) and QBO sync recording need it.
// ═══════════════════════════════════════════════════════════════════════════

/** Direct-collection settlement: the money went straight to the vendor (Stripe
 *  destination charge on their connected account, or off-platform collection they
 *  asserted) — record earnings as ALREADY paid out so the payout lane never offers
 *  to transfer funds the platform does not hold. */
async function recordDirectCollectionEarnings(args: {
  vendorId: string
  brokerageId: string
  invoiceId: string
  gross: number
}): Promise<void> {
  const svc = createServiceClient()
  await sentinelWrite(svc, svc.from("vendor_earnings").insert({
    vendor_id: args.vendorId,
    brokerage_id: args.brokerageId,
    invoice_id: args.invoiceId,
    gross_amount: args.gross,
    platform_fee: 0,
    net_amount: args.gross,
    status: "paid_out",
  }), { table: "vendor_earnings", flow: "vendor_direct_collection_earnings", brokerageId: args.brokerageId, reason: "earnings history for a collection that already happened off-platform (never offered for payout); a lost row is ledgered, never fails the paid invoice" })
}

/** Best-effort push of a paid/issued invoice into the VENDOR's QuickBooks. Never
 *  blocks the calling flow; "not connected" is a silent no-op (honest not-synced). */
async function tryVendorQuickBooksSync(vendorId: string, invoiceId: string): Promise<void> {
  try {
    const { pushVendorInvoiceToQuickBooks } = await import("@/lib/connections/vendor-quickbooks")
    await pushVendorInvoiceToQuickBooks(createServiceClient(), { vendorId, invoiceId })
  } catch (err) {
    console.error("[vendor-payments] QuickBooks sync failed (non-blocking):", err)
  }
}

export interface VendorClientInvoiceParams {
  vendorId: string
  bookingId?: string
  transactionId?: string
  listingId?: string
  billedTo: "brokerage" | "contact"
  contactId?: string
  invoiceNumber?: string
  dueDate?: string
  lineItems: InvoiceLineItem[]
  taxRate?: number
  notes?: string
}

export interface VendorClientInvoiceResult {
  success: boolean
  invoiceId?: string
  /** True only when the notification email was ACCEPTED by the provider. The invoice
   *  is visible in the client's portal regardless — this reports the email honestly. */
  emailSent?: boolean
  emailError?: string
  /** W-9 SOFT gate (round 43): issuance is never blocked, but a missing/expired
   *  W-9 surfaces this honest warning to the vendor. */
  w9Warning?: string
  error?: string
}

/**
 * createAndSendVendorClientInvoice — the VENDOR (portal actor) raises an invoice from an
 * accepted/completed job and ISSUES it (status 'submitted' = issued & awaiting payment,
 * the same vocabulary the premium-placement lane uses). When billed to a contact, the
 * buyer/seller is notified through the governed dispatchEmail as TRANSACTIONAL — the
 * recipient initiated this business relationship by booking the vendor — with a link to
 * their portal invoice surface, where they can pay online (vendor Stripe Connect) or see
 * direct-payment instructions.
 */
export async function createAndSendVendorClientInvoice(
  params: VendorClientInvoiceParams
): Promise<VendorClientInvoiceResult> {
  // Vendor portal gate — the caller must BE this vendor (user_role_assignments).
  let actor
  try {
    actor = await requireVendorActor(params.vendorId)
  } catch {
    return { success: false, error: "Unauthorized" }
  }

  const svc = createServiceClient()

  // Every referenced row must live in the vendor's brokerage (tenant anchor).
  if (params.bookingId) {
    const { data: bk } = await svc
      .from("vendor_bookings")
      .select("brokerage_id, vendor_id")
      .eq("id", params.bookingId)
      .maybeSingle()
    if (!bk || bk.brokerage_id !== actor.brokerageId || bk.vendor_id !== actor.vendorId) {
      return { success: false, error: "Booking is not yours" }
    }
  }
  if (params.transactionId) {
    const { data: tx } = await svc
      .from("transactions").select("brokerage_id").eq("id", params.transactionId).maybeSingle()
    if (!tx || tx.brokerage_id !== actor.brokerageId) {
      return { success: false, error: "Transaction not in your brokerage" }
    }
  }
  if (params.listingId) {
    const { data: lst } = await svc
      .from("listings").select("brokerage_id").eq("id", params.listingId).maybeSingle()
    if (!lst || lst.brokerage_id !== actor.brokerageId) {
      return { success: false, error: "Listing not in your brokerage" }
    }
  }

  let contact: { id: string; first_name: string | null; last_name: string | null; email: string | null } | null = null
  if (params.billedTo === "contact") {
    if (!params.contactId) return { success: false, error: "Select the buyer or seller to bill" }
    const { data: ct } = await svc
      .from("contacts")
      .select("id, brokerage_id, first_name, last_name, email")
      .eq("id", params.contactId)
      .maybeSingle()
    if (!ct || ct.brokerage_id !== actor.brokerageId) {
      return { success: false, error: "Contact not in your brokerage" }
    }
    contact = ct
  }

  const subtotal = params.lineItems.reduce((s, l) => s + l.amount, 0)
  if (!(subtotal > 0)) return { success: false, error: "Add at least one line item with a price" }
  const taxRate = params.taxRate ?? 0
  const taxAmount = parseFloat((subtotal * taxRate).toFixed(2))
  const totalAmount = parseFloat((subtotal + taxAmount).toFixed(2))
  const invoiceNumber =
    params.invoiceNumber ?? `INV-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

  const { data: invoice, error } = await svc
    .from("vendor_invoices")
    .insert({
      brokerage_id: actor.brokerageId,
      vendor_id: actor.vendorId,
      booking_id: params.bookingId ?? null,
      transaction_id: params.transactionId ?? null,
      listing_id: params.listingId ?? null,
      billed_to: params.billedTo,
      contact_id: params.billedTo === "contact" ? params.contactId : null,
      invoice_number: invoiceNumber,
      invoice_date: new Date().toISOString().slice(0, 10),
      due_date: params.dueDate ?? null,
      line_items: params.lineItems,
      subtotal,
      tax_rate: taxRate,
      tax_amount: taxAmount,
      total_amount: totalAmount,
      // 'submitted' = issued & awaiting payment (live CHECK vocabulary — no 'sent'/'pending').
      status: "submitted",
      notes: params.notes ?? null,
    })
    .select("id")
    .single()

  if (error || !invoice) {
    return { success: false, error: error?.message ?? "Failed to create invoice" }
  }

  // ── W-9 SOFT gate (owner round 43): invoice issuance is NEVER blocked on a
  // missing W-9 — the invoice went out; the vendor sees the honest warning and
  // the governed once-per-period reminder fires. Best-effort throughout.
  let w9Warning: string | undefined
  try {
    const { readVendorW9, w9SoftGateWarning, maybeSendVendorW9Reminder } = await import("@/lib/vendors/w9")
    const w9 = await readVendorW9(svc, actor.vendorId)
    w9Warning = w9SoftGateWarning(w9.status) ?? undefined
    if (w9Warning) {
      await maybeSendVendorW9Reminder(svc, {
        vendorId: actor.vendorId,
        brokerageId: actor.brokerageId,
        userId: actor.userId,
        trigger: "invoice",
      })
    }
  } catch { /* soft gate never touches the invoice path */ }

  // ── Client notification — governed dispatchEmail, TRANSACTIONAL purpose ──────
  let emailSent = false
  let emailError: string | undefined
  if (params.billedTo === "contact" && contact) {
    if (!contact.email) {
      emailError = "Contact has no email on file — the invoice is visible in their portal, but no notification was sent."
    } else {
      try {
        const { dispatchEmail } = await import("@/lib/providers/dispatch")
        const { PLATFORM_CONTROLLER_NAME } = await import("@/lib/kernel/compliance/consent-component") // 159I OC-27: the company sends
        const { data: vendorRow } = await svc
          .from("vendors").select("name").eq("id", actor.vendorId).maybeSingle()
        const vendorName = vendorRow?.name ?? "Your service provider"
        const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"
        const portalLink = `${appUrl}/portal/${contact.id}/invoices`
        const esc = (s: string) => s.replace(/</g, "&lt;")
        const linesHtml = params.lineItems
          .map(
            (l) =>
              `<tr><td style="padding:6px 0">${esc(l.description || "Service")}</td><td style="padding:6px 0;text-align:right">$${l.amount.toFixed(2)}</td></tr>`
          )
          .join("")
        const fromEmail = process.env.SENDGRID_FROM_EMAIL ?? "noreply@vip-re.com"
        const result = await dispatchEmail({
          brokerageId: actor.brokerageId,
          userId: actor.userId,
          contactId: contact.id,
          systemSource: "vendor_client_invoice",
          channelPurpose: "transactional",
          from: `${PLATFORM_CONTROLLER_NAME} <${fromEmail}>`,
          to: contact.email,
          subject: `Invoice ${invoiceNumber} from ${vendorName} — $${totalAmount.toFixed(2)}`,
          html: `<!DOCTYPE html><html><body style="font-family:system-ui,sans-serif;background:#f9fafb;padding:32px 0">
            <table width="560" style="margin:0 auto;background:#fff;border-radius:8px;overflow:hidden">
              <tr><td style="padding:20px;background:#1f2937;color:#fff">
                <h2 style="margin:0">Invoice from ${esc(vendorName)}</h2>
                <p style="margin:4px 0 0;opacity:.85;font-size:13px">Hi ${esc(contact.first_name ?? "there")},</p>
              </td></tr>
              <tr><td style="padding:20px">
                <p style="margin:0 0 12px;font-size:14px">${esc(vendorName)} sent you invoice <strong>${esc(invoiceNumber)}</strong> for services on your transaction.</p>
                <table style="width:100%;font-size:13px">${linesHtml}
                  <tr><td style="padding:8px 0;border-top:1px solid #e5e7eb"><strong>Total</strong></td><td style="padding:8px 0;border-top:1px solid #e5e7eb;text-align:right"><strong>$${totalAmount.toFixed(2)}</strong></td></tr>
                </table>
                ${params.dueDate ? `<p style="margin:8px 0 0;font-size:13px;color:#6b7280">Due ${esc(params.dueDate)}</p>` : ""}
                <p style="margin:16px 0 0;font-size:14px"><a href="${portalLink}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">View &amp; pay in your portal</a></p>
              </td></tr>
            </table></body></html>`,
          metadata: { vendor_invoice_id: invoice.id, vendor_id: actor.vendorId },
        })
        emailSent = result.success
        if (!result.success) emailError = result.error
      } catch (err) {
        emailError = err instanceof Error ? err.message : String(err)
      }
    }
  }

  return { success: true, invoiceId: invoice.id, emailSent, emailError, w9Warning }
}

// ---------------------------------------------------------------------------
// markClientInvoiceCollected — the vendor's ASSERTION of off-platform collection
// (the premium-placement idiom: nothing is simulated; this documents that the
// vendor collected check / cash / card outside the platform).
// ---------------------------------------------------------------------------

export async function markClientInvoiceCollected(params: {
  vendorId: string
  invoiceId: string
  paymentMethod?: string
}): Promise<InvoiceResult> {
  let actor
  try {
    actor = await requireVendorActor(params.vendorId)
  } catch {
    return { success: false, error: "Unauthorized" }
  }

  const svc = createServiceClient()
  const { data: invoice } = await svc
    .from("vendor_invoices")
    .select("id, vendor_id, brokerage_id, billed_to, status, total_amount")
    .eq("id", params.invoiceId)
    .eq("vendor_id", actor.vendorId)
    .eq("brokerage_id", actor.brokerageId)
    .maybeSingle()

  if (!invoice) return { success: false, error: "Invoice not found in your scope" }
  if (invoice.status === "paid") return { success: false, error: "Invoice already marked paid" }
  if (invoice.status === "cancelled") return { success: false, error: "Invoice was cancelled" }

  const { error } = await svc
    .from("vendor_invoices")
    .update({
      status: "paid",
      paid_at: new Date().toISOString(),
      // Assertion of off-platform collection — kept distinct from 'stripe' so the
      // ledger never claims a provider-verified payment it didn't have.
      payment_method: params.paymentMethod || "off_platform",
    })
    .eq("id", params.invoiceId)
    .eq("vendor_id", actor.vendorId)
    .neq("status", "paid")

  if (error) return { success: false, error: error.message }

  await recordDirectCollectionEarnings({
    vendorId: actor.vendorId,
    brokerageId: actor.brokerageId,
    invoiceId: params.invoiceId,
    gross: invoice.total_amount ?? 0,
  })
  void tryVendorQuickBooksSync(actor.vendorId, params.invoiceId)

  return { success: true, invoiceId: params.invoiceId }
}

// ---------------------------------------------------------------------------
// Contact pay-online lane — Stripe Checkout DESTINATION CHARGE on the vendor's
// connected account. The BROKERAGE's Stripe account creates the session (it is the
// merchant of record — the name on the hosted page and on the payer's statement);
// funds settle on the VENDOR's Stripe account (transfer_data.destination). 'paid'
// is only recorded after Stripe confirms payment_status='paid' on the session (real
// provider acceptance — never on redirect alone).
//
// It was the PLATFORM's key that created the session until the ruling "no sites
// should move tenant money on the platform key"; see the import header at the top
// of this file for where each half went.
// ---------------------------------------------------------------------------

async function verifyContactCaller(
  contactId: string,
  opts?: { allowStaff?: boolean },
): Promise<
  | { ok: true; contact: { id: string; brokerage_id: string; first_name: string | null; email: string | null } }
  | { ok: false; error: string }
> {
  const authClient = await createClient()
  const { data: { user } } = await authClient.auth.getUser()
  if (!user) return { ok: false, error: "Unauthorized" }

  const svc = createServiceClient()
  const { data: contact } = await svc
    .from("contacts")
    .select("id, brokerage_id, first_name, email, contact_user_id")
    .eq("id", contactId)
    .maybeSingle()
  if (!contact) return { ok: false, error: "Contact not found" }

  const isSelf =
    contact.contact_user_id === user.id ||
    (!!contact.email && !!user.email && contact.email.toLowerCase() === user.email.toLowerCase())

  if (isSelf) return { ok: true, contact }

  if (opts?.allowStaff) {
    const { data: caller } = await svc
      .from("users").select("brokerage_id").eq("id", user.id).maybeSingle()
    if (caller?.brokerage_id && caller.brokerage_id === contact.brokerage_id) {
      return { ok: true, contact }
    }
  }
  return { ok: false, error: "Forbidden" }
}

const PAYABLE_STATUSES = new Set(["submitted", "viewed", "overdue"])

export async function startVendorInvoiceCheckout(params: {
  contactId: string
  invoiceId: string
}): Promise<{ success: boolean; url?: string; error?: string }> {
  // Only the contact themselves initiates their own payment.
  const gate = await verifyContactCaller(params.contactId)
  if (!gate.ok) return { success: false, error: gate.error }

  const svc = createServiceClient()
  const { data: invoice } = await svc
    .from("vendor_invoices")
    .select("id, vendor_id, brokerage_id, contact_id, billed_to, status, total_amount, invoice_number")
    .eq("id", params.invoiceId)
    .eq("contact_id", params.contactId)
    .eq("billed_to", "contact")
    .maybeSingle()

  if (!invoice) return { success: false, error: "Invoice not found" }
  if (invoice.status === "paid") return { success: false, error: "Invoice is already paid" }
  if (!PAYABLE_STATUSES.has(invoice.status)) {
    return { success: false, error: `Invoice is not payable (status: ${invoice.status})` }
  }

  // THE TENANT COMES FROM THE SESSION (CLAUDE.md §4). `gate.contact` is the row
  // verifyContactCaller matched against the SIGNED-IN user; its brokerage_id is the
  // only tenant claim on this request that the caller did not supply. The invoice's
  // own brokerage_id is caller-reachable data, so it is CHECKED against the session's
  // rather than trusted — otherwise the invoice id would be selecting which
  // brokerage's Stripe account collects, which is the IDOR shape this repo keeps
  // finding, pointed at a bank account.
  const sessionBrokerageId = gate.contact.brokerage_id
  if (!sessionBrokerageId || invoice.brokerage_id !== sessionBrokerageId) {
    return { success: false, error: "Invoice not found" }
  }

  // The vendor must have completed Stripe Connect onboarding — otherwise the portal
  // shows honest pay-the-vendor-directly instructions instead of this button.
  const connect = await readVendorStripeConnect(svc, invoice.vendor_id)
  if (!connect.accountId || !connect.onboardingComplete) {
    return { success: false, error: "This vendor does not accept online payments yet — pay them directly." }
  }

  const amountCents = Math.round(Number(invoice.total_amount ?? 0) * 100)
  if (!(amountCents > 0)) return { success: false, error: "Invoice total is zero" }

  const { data: vendorRow } = await svc
    .from("vendors").select("name").eq("id", invoice.vendor_id).maybeSingle()
  const vendorName = vendorRow?.name ?? "Vendor"

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"
  const invoiceLabel = invoice.invoice_number ?? `INV-${invoice.id.slice(0, 8).toUpperCase()}`

  // ── THE MERCHANT OF RECORD IS THE BROKERAGE, NOT THE PRODUCT ──────────────
  //
  // `client_payment` (lib/billing/stripe-account-scope.ts): a contact pays; the
  // brokerage collects. This used to be `stripe.checkout.sessions.create()` on the
  // platform seam, which made the PRODUCT the merchant on a sale it had no part in
  // — Stripe's hosted page carries the account's business name and support email,
  // and the buyer's card statement carries its descriptor, so the wrong merchant was
  // not a bookkeeping detail here but the thing the payer actually read. The refund
  // would have come out of the product's balance too.
  //
  // The DESTINATION CHARGE is unchanged in intent — funds still settle on the
  // VENDOR's connected account — but it is now made FROM the brokerage's account, so
  // the two sides of the charge finally name the same tenant. `createCheckoutSession`
  // refuses, with a sentence, when those two cannot address each other.
  const checkout = await createCheckoutSession(
    {
      amount: Number(invoice.total_amount ?? 0),
      currency: "usd",
      productName: `Invoice ${invoiceLabel} — ${vendorName}`,
      destinationAccountId: connect.accountId,
      customerEmail: gate.contact.email ?? undefined,
      metadata: { vendor_invoice_id: invoice.id, contact_id: params.contactId },
      paymentIntentMetadata: {
        vendor_invoice_id: invoice.id,
        vendor_id: invoice.vendor_id,
        brokerage_id: sessionBrokerageId,
      },
      successUrl: `${appUrl}/portal/${params.contactId}/invoices?checkout=success&invoice=${invoice.id}&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${appUrl}/portal/${params.contactId}/invoices?checkout=cancelled&invoice=${invoice.id}`,
    },
    { side: "tenant", brokerageId: sessionBrokerageId },
  )
  if (!checkout.success || !checkout.url) {
    return { success: false, error: handleError(checkout.error ?? "Could not start checkout", "vendor-payments.checkout").error }
  }
  return { success: true, url: checkout.url }
}

export async function confirmVendorInvoiceCheckout(params: {
  contactId: string
  invoiceId: string
  sessionId: string
}): Promise<{ success: boolean; alreadyPaid?: boolean; error?: string }> {
  // Contact-self or same-brokerage staff (staff may land on the portal preview).
  const gate = await verifyContactCaller(params.contactId, { allowStaff: true })
  if (!gate.ok) return { success: false, error: gate.error }

  const svc = createServiceClient()
  const { data: invoice } = await svc
    .from("vendor_invoices")
    .select("id, vendor_id, brokerage_id, contact_id, status, total_amount")
    .eq("id", params.invoiceId)
    .eq("contact_id", params.contactId)
    .eq("billed_to", "contact")
    .maybeSingle()

  if (!invoice) return { success: false, error: "Invoice not found" }
  if (invoice.status === "paid") return { success: true, alreadyPaid: true }

  // Same session-derived tenant as startVendorInvoiceCheckout, and checked the same
  // way — the session lives on the BROKERAGE's Stripe account, so this read has to
  // be made on that same account or Stripe answers "no such checkout session" and a
  // genuinely paid invoice never settles.
  const sessionBrokerageId = gate.contact.brokerage_id
  if (!sessionBrokerageId || invoice.brokerage_id !== sessionBrokerageId) {
    return { success: false, error: "Invoice not found" }
  }

  // REAL provider acceptance: retrieve the session and require payment_status='paid'
  // for THIS invoice. A redirect with an unpaid/foreign session changes nothing.
  const session = await retrieveCheckoutSession(params.sessionId, {
    side: "tenant",
    brokerageId: sessionBrokerageId,
  })
  if (!session.success) {
    return { success: false, error: handleError(session.error ?? "The payment could not be verified with Stripe.", "vendor-payments.verify").error }
  }
  if (session.metadata?.vendor_invoice_id !== params.invoiceId) {
    return { success: false, error: "Checkout session does not match this invoice" }
  }
  if (session.paymentStatus !== "paid") {
    return { success: false, error: "Payment not completed" }
  }

  const paymentIntentId = session.paymentIntentId

  const { error } = await svc
    .from("vendor_invoices")
    .update({
      status: "paid",
      paid_at: new Date().toISOString(),
      payment_method: "stripe",
      stripe_payment_intent_id: paymentIntentId,
    })
    .eq("id", params.invoiceId)
    .neq("status", "paid") // double-confirm guard

  if (error) return { success: false, error: error.message }

  // Funds settled directly on the vendor's connected account — earnings are paid_out.
  await recordDirectCollectionEarnings({
    vendorId: invoice.vendor_id,
    brokerageId: invoice.brokerage_id,
    invoiceId: params.invoiceId,
    gross: invoice.total_amount ?? 0,
  })
  void tryVendorQuickBooksSync(invoice.vendor_id, params.invoiceId)

  return { success: true }
}

// ---------------------------------------------------------------------------
// syncVendorInvoiceToQuickBooksAction — vendor-initiated push of ONE invoice
// into THEIR OWN QuickBooks company (owner-scoped credential, oauth route).
// ---------------------------------------------------------------------------

export async function syncVendorInvoiceToQuickBooksAction(params: {
  vendorId: string
  invoiceId: string
}): Promise<{ success: boolean; externalId?: string; error?: string }> {
  let actor
  try {
    actor = await requireVendorActor(params.vendorId)
  } catch {
    return { success: false, error: "Unauthorized" }
  }

  const { pushVendorInvoiceToQuickBooks } = await import("@/lib/connections/vendor-quickbooks")
  const outcome = await pushVendorInvoiceToQuickBooks(createServiceClient(), {
    vendorId: actor.vendorId,
    invoiceId: params.invoiceId,
  })
  if (!outcome.attempted && !outcome.error) {
    return { success: false, error: "QuickBooks is not connected — connect it in your vendor settings first." }
  }
  return { success: outcome.success, externalId: outcome.externalId, error: outcome.error }
}

// ═══════════════════════════════════════════════════════════════════════════
// TENANT → VENDOR CHARGING (general charge beyond premium placement)
//
// ROUND 37 — "agents and teams can charge THEIR vendors": the SAME lane now
// serves three scopes (no forked tables, no second ledger):
//   · broker/admin/team_lead — charge ANY vendor in the brokerage (unchanged);
//   · agent — charge only vendors ATTRIBUTED to them (vendors.invited_by_user_id
//     = them, or invited_by_team_id = their team — migration 1106);
//   · every charge carries a zero-amount typed `charge_attribution` entry in
//     line_items (the premium-placement typed-line-item idiom — vendor_invoices
//     has no metadata column) recording {scope, user_id, team_id}. Totals are
//     untouched; brokerage admins see agent/team-raised charges in the same
//     brokerage-wide query (billed_to='vendor') they always used.
// ═══════════════════════════════════════════════════════════════════════════

import {
  VENDOR_CHARGE_ADMIN_ROLES,
  buildChargeAttribution,
  findChargeAttribution,
  agentMayChargeVendor,
  canManageVendorCharge,
  resolveVendorActorScope,
} from "@/lib/vendors/vendor-scope"

/**
 * issueVendorCharge — the tenant bills a vendor (billed_to='vendor', status
 * 'submitted' = issued & awaiting payment). Collection is off-platform
 * (check / ACH / an externally-sent Stripe invoice) exactly like premium
 * placement; markVendorChargePaid below is the tenant's assertion of collection.
 * Requires migration 1104 (billed_to CHECK includes 'vendor') — a pre-migration
 * attempt fails with an honest migration message, never a silent fallback.
 * Agent callers additionally require migration 1106 (vendor attribution).
 */
export async function issueVendorCharge(params: {
  vendorId: string
  lineItems: InvoiceLineItem[]
  dueDate?: string
  notes?: string
}): Promise<{ success: boolean; invoiceId?: string; invoiceNumber?: string; error?: string }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId) return { success: false, error: "Unauthorized" }
  const isAdminCharger = VENDOR_CHARGE_ADMIN_ROLES.has(ctx.userType)
  if (!isAdminCharger && ctx.userType !== "agent") {
    return { success: false, error: "Forbidden: broker, admin, team lead, or agent only" }
  }
  if (!await verifyVendorInCallerBrokerage(params.vendorId, ctx.brokerageId)) {
    return { success: false, error: "Forbidden: vendor not in your brokerage" }
  }

  const svcScope = createServiceClient()
  const actorScope = await resolveVendorActorScope(svcScope, {
    userId: ctx.userId,
    userType: ctx.userType,
    brokerageId: ctx.brokerageId,
  })

  // AGENT gate — "THEIR vendors" only: the vendor must be attributed to the
  // caller (their invite) or to their team (migration 1106 columns).
  if (!isAdminCharger) {
    const { data: vRow, error: vErr } = await svcScope
      .from("vendors")
      .select("invited_by_user_id, invited_by_team_id")
      .eq("id", params.vendorId)
      .maybeSingle()
    if (vErr) {
      return /invited_by/i.test(vErr.message)
        ? { success: false, error: "Charging your own vendors requires database migration 1106 (vendors.invited_by_user_id / invited_by_team_id) — ask your administrator to apply it." }
        : { success: false, error: vErr.message }
    }
    const mine = agentMayChargeVendor(
      {
        invitedByUserId: (vRow?.invited_by_user_id as string | null) ?? null,
        invitedByTeamId: (vRow?.invited_by_team_id as string | null) ?? null,
      },
      { userId: ctx.userId, teamId: actorScope.teamId },
    )
    if (!mine) {
      return { success: false, error: "Forbidden: you can only charge vendors you (or your team) brought to the platform — ask your broker to charge this vendor." }
    }
  }

  const invoiceNumber = `VC-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
  const created = await createVendorInvoice({
    vendorId: params.vendorId,
    billedTo: "vendor",
    invoiceNumber,
    dueDate: params.dueDate,
    lineItems: [
      ...params.lineItems,
      // Zero-amount attribution entry — records which scope raised the charge
      // without touching totals (subtotal = Σ amount; this adds 0).
      buildChargeAttribution({
        scope: actorScope.scope,
        userId: ctx.userId,
        teamId: actorScope.teamId,
      }) as unknown as InvoiceLineItem,
    ],
    notes: params.notes,
  }, RAISED_THROUGH_VENDOR_CHARGES)
  if (!created.success || !created.invoiceId) return { success: false, error: created.error }

  // createVendorInvoice writes 'draft' — issue it through the ONE draft → submitted transition (issueDraftVendorInvoice — wave 157,
  // lane 157O.3: the same writer submitVendorInvoice uses; it was an inline copy here).
  //
  // The counted, state-pinned update is load-bearing: a supabase-js UPDATE that matches nothing resolves with `error` null
  // (CLAUDE.md §3), so without the count this reported {success:true} AND SENT THE VENDOR AN EMAIL saying an invoice had been
  // issued, while the row sat at 'draft' — a bill announced to the payer that the ledger says was never raised.
  const svc = createServiceClient()
  const issued = await issueDraftVendorInvoice(svc, { invoiceId: created.invoiceId, brokerageId: ctx.brokerageId })
  if (!issued.ok) {
    // RECOVERY: the draft stays; the Vendor Charges panel shows it with a Submit control (submitVendorInvoice).
    return { success: false, error: issued.error ?? "The charge was drafted but could not be issued — it is still a draft, and the vendor has not been notified. Submit it from Vendor Charges." }
  }

  // Best-effort B2B transactional notification to the vendor (one body: notifyVendorOfIssuedCharge).
  await notifyVendorOfIssuedCharge(svc, {
    brokerageId: ctx.brokerageId, userId: ctx.userId, vendorId: params.vendorId, invoiceId: created.invoiceId, invoiceNumber,
    total: params.lineItems.reduce((s, l) => s + l.amount, 0), dueDate: params.dueDate ?? null, notes: params.notes ?? null,
  })

  return { success: true, invoiceId: created.invoiceId, invoiceNumber }
}

/**
 * markVendorChargePaid — the tenant's assertion that a vendor charge was collected
 * off-platform (premium-placement idiom). Never mints vendor_earnings: the money
 * flowed vendor → brokerage.
 * Callers: brokerage leadership for ANY charge; an AGENT only for a charge THEY
 * raised (line-item attribution user_id match — one agent can never assert
 * collection of another scope's charge).
 */
export async function markVendorChargePaid(params: {
  invoiceId: string
  paymentMethod?: string
}): Promise<InvoiceResult> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId) return { success: false, error: "Unauthorized" }
  if (!VENDOR_CHARGE_ADMIN_ROLES.has(ctx.userType) && ctx.userType !== "agent") {
    return { success: false, error: "Forbidden: broker, admin, team lead, or agent only" }
  }

  const verify = await verifyInvoiceInCallerBrokerage(params.invoiceId, ctx.brokerageId)
  if (!verify.ok) return { success: false, error: "Forbidden" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "vendor.charge.mark_paid", actor: { type: "user", userId: ctx.actorUserId }, subject: { type: "vendor_invoice", id: params.invoiceId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<InvoiceResult> => {
  if (verify.billed_to !== "vendor") return { success: false, error: "Not a vendor charge" }
  if (verify.status === "paid") return { success: false, error: "Invoice already marked paid" }
  if (verify.status === "cancelled") return { success: false, error: "Invoice was cancelled" }

  const svc = createServiceClient()

  // Agent callers: only the raiser of the charge may assert its collection.
  if (!VENDOR_CHARGE_ADMIN_ROLES.has(ctx.userType)) {
    const { data: invRow, error: invErr } = await svc
      .from("vendor_invoices")
      .select("line_items")
      .eq("id", params.invoiceId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()
    if (invErr) return { success: false, error: "Could not confirm who raised this charge — nothing was changed." }
    const allowed = canManageVendorCharge({
      userType: ctx.userType,
      callerUserId: ctx.userId,
      attribution: findChargeAttribution(invRow?.line_items),
    })
    if (!allowed) {
      return { success: false, error: "Forbidden: only the agent who raised this charge (or brokerage leadership) can mark it paid" }
    }
  } else {
    // WAVE 159 (lane 159A1, Q33): leadership asserts collection only of a charge inside its reach (vendorInvoiceInReach).
    const inReach = await vendorInvoiceInReach({ userId: ctx.userId, brokerageId: ctx.brokerageId!, userType: ctx.userType }, params.invoiceId)
    if (!inReach.ok) return { success: false, error: inReach.error }
  }
  // COUNTED (CLAUDE.md §3; wave 159): an UPDATE that matches nothing resolves with `error` null — a charge marked paid a moment
  // ago by someone else, or cancelled in between, read as "collected" here. Zero rows is a refusal in words.
  const { data: marked, error } = await svc
    .from("vendor_invoices")
    .update({
      status: "paid",
      paid_at: new Date().toISOString(),
      payment_method: params.paymentMethod || "off_platform",
    })
    .eq("id", params.invoiceId)
    .eq("brokerage_id", ctx.brokerageId)
    .neq("status", "paid")
    .select("id")

  if (error) return { success: false, error: error.message }
  if (!marked || marked.length === 0) return { success: false, error: "Nothing was marked collected — that charge is no longer open." }
  return { success: true, invoiceId: params.invoiceId }
  })
}
