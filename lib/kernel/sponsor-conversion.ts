// lib/kernel/sponsor-conversion.ts
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// SPONSOR CANCELLATION → DEPENDENT SELF-PAY CONVERSION (wave 157, lane 157E).
//
// Owner (2026-11-30, verbatim): "if the brokerage or team payers decide to cancel the plan, the payers teams/users have a
// chance to convert to a paying tenant account." Ratified: D13 — a 30-calendar-day self-pay conversion opportunity AFTER the
// sponsorship's PAID-THROUGH date, affirmative agreement before any charge, documented custody of records. D14 — brokerage-owned
// client / legal / deal archives are preserved; only consented or authorized portable information moves; no dual unrestricted
// access.
//
// THIS IS A SPONSOR / TENANT-BILLING LIFECYCLE, NOT cancel-then-delete-seats. Payer, tenant, membership, office, licence
// affiliation, data controller and commission payable are separate relationships, and this module only ever touches TWO of them:
// the payer relationship (who pays for the seat) and — at the person's own activation — the membership (which tenant the seat sits
// in). It never moves a client record, a deal, a document, a commission row or a token.
//
// SURVIVORS (nothing rebuilt — CLAUDE.md §1, OS-CONSTITUTION law 1/2):
//   · THE PAYER OF RECORD is the tenant's ONE subscriptions row (lib/billing/subscription-activation.ts upsertBrokerageSubscription
//     is its writer from Stripe; app/actions/billing.ts cancelSubscription writes cancel_at). One payer = one tenant = one row; a
//     second tenant's row is never read here except to prove a person is not already paying somewhere (one payment relationship).
//   · THE SEAT MODEL: lib/kernel/tier-role-matrix.ts PRODUCER_SEAT_ROLES (agent, team_lead — who a sponsor pays a seat for) and the
//     catalogue caps (subscription_tiers.max_agents via normalizeCatalogSeatLimit); prices are the catalogue's own cents, and an
//     unset price is lib/billing/subscription-activation.ts planPriceNotConfigured — never a $0 plan (wave 139/140J).
//   · THE NEW TENANT + ITS ONE BILLING RELATIONSHIP: lib/kernel/tenant-creation.ts createTenantCore, billing {mode:"paid"} with
//     adoptExistingOwner — the hosted checkout is lib/billing/subscription-activation.ts createActivationCheckout, and the row stays
//     paywalled ('trialing', trial_end = now) until Stripe's checkout.session.completed flips it (VERIFIED billing). Nothing is
//     charged by this module; the person pays on Stripe's own page.
//   · CUSTODY VOCABULARY: lib/kernel/brokerage-transfer.ts CHILD_TRANSFER_CLASSES (one vocabulary per function, CLAUDE.md §6).
//   · THE DEPARTING AGENT'S BOOK: lib/agents/agent-deactivation.ts classifyContactOwnership / executeAgentDeactivation (the
//     brokerage's own successor decision — this module HOLDS activation until it has run; it never moves a contact itself).
//   · MEMBERSHIP END: lib/kernel/tenant-creation.ts revokeScopeMemberships + lib/kernel/authority-reactions.ts reactToMembershipChange
//     (the seat's queued posts held, its enrollments paused, its bundle follow-ons cancelled — the queue recheck). Sends that are
//     still queued are re-judged AT EXECUTION by lib/providers/dispatch.ts's billing gate (mayUseAndAfford 'comms.send').
//   · EVIDENCE: lib/kernel/action-ledger.ts withActionLedger (LAW 5) on every issue / decision / activation / withdrawal / expiry.
//   · HUMANS through REGISTERED managers only (SPONSOR_CONVERSION_ROUTES): finance_manager (offer, billing, proration, reinstatement),
//     data_steward (custody), deal_coordinator + compliance_officer (pending deals / contracts), campaign_orchestrator (queued
//     marketing), cron_manager (the window's expiry sweep). No new manager key.
//
// NOT server-only on purpose: scripts/wave157-e-guard.ts drives every door here on the in-memory client.

import { createHash } from "node:crypto"
import type { ManagerKey } from "@/lib/kernel/manager-registry"
import type { ChildTransferClass } from "@/lib/kernel/brokerage-transfer"
import type { TenantCreationInput, TenantCreationResult } from "@/lib/kernel/tenant-creation"
import { PRODUCER_SEAT_ROLES, normalizeCatalogSeatLimit } from "@/lib/kernel/tier-role-matrix"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES, TENANT_COMMERCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { TRANSACTION_STATUSES_OPEN } from "@/lib/transactions/transaction-status"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Svc = any

// ── VOCABULARY (ONE spelling each; m1115's CHECKs mirror these) ─────────────────────────────────────────────────────────

/** D13: the self-pay conversion opportunity runs this many CALENDAR days after the sponsorship's paid-through date. */
export const SPONSOR_CONVERSION_WINDOW_DAYS = 30

/** What started the cycle. cancel_requested = the payer asked to cancel (cancel_at set, still paid); nonrenewal = the plan ended
 *  (status cancelled); payment_suspension = the payer's payment failed past grace (access expired); sponsorship_removed = the payer
 *  deliberately stopped paying for ONE team or agent while keeping its own plan. */
export const SPONSOR_CONVERSION_TRIGGERS = ["cancel_requested", "nonrenewal", "payment_suspension", "sponsorship_removed"] as const
export type SponsorConversionTrigger = (typeof SPONSOR_CONVERSION_TRIGGERS)[number]

export const SPONSOR_OFFER_KINDS = ["agent", "team"] as const
export type SponsorOfferKind = (typeof SPONSOR_OFFER_KINDS)[number]

/** offered → accepted (the person's affirmative agreement to the exact terms; nothing charged) → converted (their own tenant exists,
 *  its one billing relationship opened on Stripe's page). Or: declined (theirs), expired (the window closed — cron_manager),
 *  withdrawn (the sponsor reinstated — finance_manager). */
export const SPONSOR_OFFER_STATUSES = ["offered", "accepted", "declined", "converted", "expired", "withdrawn"] as const
export type SponsorOfferStatus = (typeof SPONSOR_OFFER_STATUSES)[number]
export const OPEN_SPONSOR_OFFER_STATUSES: readonly SponsorOfferStatus[] = ["offered", "accepted"]

/** Every human touchpoint → the REGISTERED manager that owns it (real registry keys only). */
export type SponsorConversionTouch =
  | "offer_issued" | "payer_summary" | "offer_decided" | "custody_plan" | "pending_deal_hold" | "pending_contract_review"
  | "queued_marketing_recheck" | "window_expiry" | "converted" | "reinstated"
export const SPONSOR_CONVERSION_ROUTES: Readonly<Record<SponsorConversionTouch, ManagerKey>> = Object.freeze({
  offer_issued: "finance_manager",
  payer_summary: "finance_manager",
  offer_decided: "finance_manager",
  converted: "finance_manager",
  reinstated: "finance_manager",
  custody_plan: "data_steward",
  pending_deal_hold: "deal_coordinator",
  pending_contract_review: "compliance_officer",
  queued_marketing_recheck: "campaign_orchestrator",
  window_expiry: "cron_manager",
})

// ── THE CUSTODY MATRIX (D14) — item by item ──────────────────────────────────────────────────────────────────────────────
//
// custodian: former_brokerage = stays with the brokerage that paid (it is the data controller / licensed supervisor);
//            agent = the person's own; both_parties = moves only with the brokerage's written release AND the person's request
//            (and, for a client record, the client's own consent).
// cls: the transfer-rail class this item already carries (lib/kernel/brokerage-transfer.ts CHILD_TRANSFER_CLASSES).
// moved_by_this_module: always false — conversion moves the SEAT, never a record. A whole brokerage CRM is never copied.

export type SponsorCustodian = "former_brokerage" | "agent" | "both_parties"

export interface SponsorCustodyItem {
  item: string
  tables: readonly string[]
  custodian: SponsorCustodian
  cls: ChildTransferClass
  /** What has to be true before anything about this item changes hands. */
  movesWhen: string
  /** Kept by the former brokerage for law / audit, whatever else happens. */
  retained: boolean
  retention: string | null
  moved_by_this_module: false
}

export const SPONSOR_CUSTODY_MATRIX: readonly SponsorCustodyItem[] = Object.freeze([
  { item: "Contacts the brokerage acquired (system-sourced leads, brokerage-assigned clients)", tables: ["contacts", "leads"], custodian: "former_brokerage", cls: "explicit_transfer",
    movesWhen: "never by default — the brokerage reassigns them to a successor agent (agent-deactivation) before the seat leaves", retained: true, retention: "client relationship and consent evidence of the brokerage", moved_by_this_module: false },
  { item: "Contacts the agent personally sourced (their sphere — contacts.source_agent_id)", tables: ["contacts"], custodian: "both_parties", cls: "explicit_transfer",
    movesWhen: "the brokerage releases them in writing AND each client consents; then they are re-created in the new account (opt-outs copied, never dropped)", retained: true, retention: "the brokerage keeps its own history of the relationship", moved_by_this_module: false },
  { item: "Uploads tied to a client, listing or deal (documents, client documents)", tables: ["documents", "client_documents", "transaction_documents"], custodian: "former_brokerage", cls: "explicit_transfer",
    movesWhen: "only on an explicit, evidenced release (third-party PII and signatures)", retained: true, retention: "deal-file record retention binds the supervising brokerage", moved_by_this_module: false },
  { item: "Communications sent or received under the brokerage's identity", tables: ["communications", "email_sends", "messages"], custodian: "former_brokerage", cls: "historical_immutable",
    movesWhen: "never — they are TCPA / CAN-SPAM evidence of the brokerage's consent basis", retained: true, retention: "consent and messaging evidence", moved_by_this_module: false },
  { item: "Marketing assets the agent authored with no brokerage branding and no client data", tables: ["marketing_assets"], custodian: "both_parties", cls: "follows_parent",
    movesWhen: "the brokerage releases them (brand and rights check); brokerage-branded or client-bearing assets stay", retained: false, retention: null, moved_by_this_module: false },
  { item: "Calendar: client appointments and deal deadlines", tables: ["calendar_events"], custodian: "former_brokerage", cls: "follows_parent",
    movesWhen: "they follow the client / deal (reassigned to the successor with the book)", retained: false, retention: null, moved_by_this_module: false },
  { item: "Calendar: the agent's own connected calendar account", tables: ["platform_credentials"], custodian: "agent", cls: "not_transferable",
    movesWhen: "the account is the agent's; the old tenant's token is never re-scoped — the agent reconnects it fresh in the new account", retained: false, retention: null, moved_by_this_module: false },
  { item: "Personal QR codes printed under the brokerage", tables: ["qr_codes"], custodian: "former_brokerage", cls: "follows_parent",
    movesWhen: "the code and its scan history stay; a destination redirect only where the brokerage authorizes it; the new account mints its own codes (a QR id is never reused across tenants)", retained: true, retention: "scan / lead attribution history", moved_by_this_module: false },
  { item: "Generated books the agent authored", tables: ["book_projects"], custodian: "both_parties", cls: "follows_parent",
    movesWhen: "the brokerage releases the manuscript (no brokerage brand, no client data); its landing page and captured leads stay", retained: false, retention: null, moved_by_this_module: false },
  { item: "Connected social / email / ad accounts", tables: ["platform_credentials"], custodian: "agent", cls: "not_transferable",
    movesWhen: "bearer tokens never cross tenants — revoked with the old seat; the agent reconnects their own accounts; brokerage ad accounts stay with the brokerage", retained: false, retention: null, moved_by_this_module: false },
  { item: "Pending deals (open transactions, listings under agreement)", tables: ["transactions", "listings"], custodian: "former_brokerage", cls: "explicit_transfer",
    movesWhen: "the brokerage stays the controller of record; a deal changes controller only on an executed assignment / release by the client and both brokerages; a closing record is never deleted", retained: true, retention: "the supervising broker's deal file", moved_by_this_module: false },
  { item: "Earned commissions", tables: ["commission_distributions", "agent_commissions"], custodian: "former_brokerage", cls: "not_transferable",
    movesWhen: "never — commission custody follows the executed agreements and the payout topology (lane 157F); a subscription or sponsor change never rewrites it", retained: true, retention: "financial records", moved_by_this_module: false },
  { item: "Opt-outs and do-not-contact entries", tables: ["contact_suppression_list"], custodian: "former_brokerage", cls: "follows_parent",
    movesWhen: "copied (never moved) alongside any released contact, so the new account is never more permissive", retained: true, retention: "the person's own request", moved_by_this_module: false },
]) as readonly SponsorCustodyItem[]

/** PURE: what the offer says continues for the person vs what stays with the former brokerage. Derived from the matrix. */
export function custodyStatementFromMatrix(matrix: readonly SponsorCustodyItem[] = SPONSOR_CUSTODY_MATRIX): { continues: string[]; needsPermission: string[]; staysWithBrokerage: string[] } {
  return {
    continues: matrix.filter((m) => m.custodian === "agent").map((m) => m.item),
    needsPermission: matrix.filter((m) => m.custodian === "both_parties").map((m) => m.item),
    staysWithBrokerage: matrix.filter((m) => m.custodian === "former_brokerage").map((m) => m.item),
  }
}

// ── SHAPES ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface SponsorPayer {
  payerBrokerageId: string
  payerName: string | null
  payerTier: string | null
  subscriptionId: string
  status: string
  cancelAt: string | null
  currentPeriodStart: string | null
  currentPeriodEnd: string | null
  /** The instant the sponsor's payment for the seats ends — the D13 window starts here. Null = unknown (issuance refuses). */
  paidThroughAt: string | null
  /** True when the payer's plan is live with nothing cancelling it (a reinstated sponsor). */
  live: boolean
  /** What the payer pays for (counts in its own tenant). */
  covers: { producerSeats: number; teams: number; offices: number }
}

export type SponsorScope = { kind: "tenant" } | { kind: "team"; teamId: string } | { kind: "agent"; userId: string }

export interface SponsorDependent {
  kind: SponsorOfferKind
  /** users.id of the person the offer is addressed to (the agent, or the team's lead). */
  subjectUserId: string
  email: string | null
  name: string
  agentId: string | null
  teamId: string | null
  /** Team offers: the users.id of every active member seated under it (lead included). */
  seatUserIds: string[]
  licensed: boolean
}

export interface SponsorDependentGraph {
  ok: boolean
  error?: string
  payerBrokerageId: string
  dependents: SponsorDependent[]
  /** Seats deliberately NOT offered, and why (staff, the payer's own admins, the actor). */
  excluded: Array<{ userId: string; why: string }>
}

export interface SponsorOfferTerms {
  version: 1
  sponsor: { brokerage_id: string; name: string | null }
  kind: SponsorOfferKind
  /** The person (agent offer) or the team (team offer) the offer is for — the new account's name. */
  subject_name: string
  tier: string
  tier_label: string
  seats: number
  seat_cap: number | null
  seat_user_ids: string[]
  price: { configured: boolean; custom_priced: boolean; monthly_cents: number | null; annual_cents: number | null; setup_fee_cents: number | null; currency: "usd" }
  paid_through_at: string
  effective_at: string
  window_ends_at: string
  window_days: number
  charge_statement: string
  continues: string[]
  needs_permission: string[]
  stays_with_brokerage: string[]
  licence_note: string | null
}

export interface SponsorOfferRow {
  id: string
  brokerage_id: string
  payer_subscription_id: string | null
  subject_user_id: string
  subject_kind: SponsorOfferKind
  team_id: string | null
  cycle_key: string
  trigger: SponsorConversionTrigger
  paid_through_at: string
  window_ends_at: string
  status: SponsorOfferStatus
  offered_tier: string
  terms: SponsorOfferTerms
  terms_digest: string
  consent: Record<string, unknown> | null
  holds: Record<string, unknown> | null
  decided_at: string | null
  converted_brokerage_id: string | null
  converted_subscription_id: string | null
  created_at?: string
  updated_at?: string
}

/** @proofSeam — production never passes these; scripts/wave157-e-guard.ts injects counted executors. */
export interface SponsorConversionDeps {
  now?: () => Date
  /** In-app bell to the payer's admins (default lib/notifications/brokerage-admins.ts notifyBrokerageAdmins). */
  notifyAdmins?: (svc: Svc, brokerageId: string, n: { type: string; title: string; body: string; entityType?: string | null; entityId?: string | null; priority?: "low" | "medium" | "high" }) => Promise<number>
  /** Email through the ONE governed egress (default lib/providers/dispatch.ts dispatchEmail, systemSource billing_lifecycle). */
  sendEmail?: (p: Record<string, unknown>) => Promise<{ success: boolean; error?: string }>
  /** THE NEW TENANT + ITS ONE BILLING RELATIONSHIP (default lib/kernel/tenant-creation.ts createTenantCore). */
  createTenant?: (svc: Svc, input: TenantCreationInput) => Promise<TenantCreationResult>
  /** Canonical membership movers (default lib/kernel/users.ts). */
  assignUserToBrokerage?: (p: { userId: string; brokerageId: string; callerUserId: string }) => Promise<{ success: boolean; error?: string }>
  assignUserToTeam?: (p: { userId: string; teamId: string; brokerageId: string; callerUserId: string }) => Promise<{ success: boolean; error?: string }>
  /** The new tenant's seat gate (default lib/kernel/seat-usage.ts seatGate). */
  seatGate?: (svc: Svc, brokerageId: string, role: string, opts?: { subjectUserId?: string | null }) => Promise<{ allowed: boolean; reason: string; message?: string | null }>
  /** The queue recheck once the old seat is gone (default lib/kernel/authority-reactions.ts reactToMembershipChange). */
  membershipRecheck?: (svc: Svc, p: { event: string; brokerageId: string; entityType: string; entityId: string; metadata?: Record<string, unknown> | null }) => Promise<{ decision: string; postsHeld?: number; enrollmentsPaused?: number }>
  /** Public origin for the offer link (default lib/platform/site-url.ts siteUrl). */
  siteUrl?: () => string
  /** The paywall's own access read, for the payment-suspension trigger (default lib/billing/billing-access.ts loadBillingAccess). */
  loadAccess?: (svc: Svc, brokerageId: string, now: Date) => Promise<{ state: string; blocked: boolean }>
}

const DAY_MS = 86_400_000
const LIVE_SUB_STATUSES: ReadonlySet<string> = new Set(["active", "trialing", "past_due", "paused"])
const TIER_LABEL: Record<string, string> = { solo_agent: "Solo Agent", team: "Team", brokerage: "Brokerage", multi_location: "Multi-Location" }
const TIER_WALK = ["solo_agent", "team", "brokerage", "multi_location"] as const
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const iso = (d: Date) => d.toISOString()
const fmtDate = (s: string) => new Date(Date.parse(s)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
const money = (c: number | null) => (c === null ? "price not set" : `$${(c / 100).toFixed(2)}`)

// ── PURE HELPERS ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** PURE: the D13 window — it opens at the paid-through instant and closes SPONSOR_CONVERSION_WINDOW_DAYS calendar days later. */
export function conversionWindow(paidThroughAt: string): { effectiveAt: string; windowEndsAt: string } {
  const t = Date.parse(paidThroughAt)
  return { effectiveAt: new Date(t).toISOString(), windowEndsAt: new Date(t + SPONSOR_CONVERSION_WINDOW_DAYS * DAY_MS).toISOString() }
}

/** PURE: the paid-through instant for a trigger. A failed payment did not pay its current period, so the seat was paid through
 *  the START of that period; a cancellation / non-renewal ran to the END of the period that was paid. Unknown stays null. */
export function paidThroughFor(trigger: SponsorConversionTrigger, sub: { current_period_start?: string | null; current_period_end?: string | null; cancelled_at?: string | null }): string | null {
  if (trigger === "payment_suspension") return sub.current_period_start ?? null
  return sub.current_period_end ?? sub.cancelled_at ?? null
}

/** PURE: sha-256 of the canonical terms — the person agrees to THESE bytes, and a changed offer is a different digest. */
export function sponsorTermsDigest(terms: SponsorOfferTerms): string {
  const canon = (v: unknown): unknown => Array.isArray(v) ? v.map(canon) : v && typeof v === "object"
    ? Object.fromEntries(Object.keys(v as Record<string, unknown>).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])]))
    : v
  return createHash("sha256").update(JSON.stringify(canon(terms))).digest("hex")
}

export interface ConversionArbitrationFacts {
  offerStatus: SponsorOfferStatus
  sponsorLive: boolean
  now: string
  paidThroughAt: string
  windowEndsAt: string
  openDealRoles: number
  heldContacts: number
  openLeads: number
  queuedSends: number
}
export interface ConversionArbitration {
  verdict: "activate" | "hold" | "wait" | "withdraw" | "expire" | "none"
  winner: ManagerKey
  reasons: string[]
  handoffs: Array<{ manager: ManagerKey; why: string }>
}

/**
 * PURE — THE ARBITER for one conversion step. Several registered managers have a claim on the same moment; the priority is fixed
 * and deterministic so nothing is orphaned and no money moves ahead of custody:
 *   1 finance_manager  — a sponsor that is live again WITHDRAWS every open offer (nothing was charged; no duplicate seat).
 *   2 cron_manager     — a closed window EXPIRES the offer (the person keeps nothing they did not elect).
 *   3 finance_manager  — before the paid-through date the sponsor still pays the seat: WAIT (one payment relationship per seat).
 *   4 deal_coordinator — an open deal role still held in the old tenant HOLDS activation (+ compliance_officer reviews the contract);
 *   5 data_steward     — contacts / leads still assigned there HOLD activation until the brokerage names a successor (D14).
 *   6 finance_manager  — otherwise ACTIVATE; campaign_orchestrator is handed the queued sends to recheck in every verdict that has any.
 */
export function arbitrateSponsorConversion(f: ConversionArbitrationFacts): ConversionArbitration {
  const handoffs: ConversionArbitration["handoffs"] = []
  if (f.queuedSends > 0) handoffs.push({ manager: "campaign_orchestrator", why: `${f.queuedSends} queued send(s) under the old seat are re-judged at execution` })
  if (f.offerStatus !== "accepted" && f.offerStatus !== "offered") return { verdict: "none", winner: "finance_manager", reasons: [`offer is ${f.offerStatus}`], handoffs }
  if (f.sponsorLive) return { verdict: "withdraw", winner: "finance_manager", reasons: ["the sponsor's plan is live again — nothing changes for this seat"], handoffs }
  if (Date.parse(f.now) > Date.parse(f.windowEndsAt)) return { verdict: "expire", winner: "cron_manager", reasons: ["the conversion window closed"], handoffs }
  if (f.offerStatus === "offered") return { verdict: "none", winner: "finance_manager", reasons: ["the person has not accepted"], handoffs }
  if (Date.parse(f.now) < Date.parse(f.paidThroughAt)) return { verdict: "wait", winner: "finance_manager", reasons: [`the sponsor has paid for this seat through ${f.paidThroughAt}`], handoffs }
  const reasons: string[] = []
  if (f.openDealRoles > 0) {
    reasons.push(`${f.openDealRoles} open deal role(s) are still held in the former brokerage`)
    handoffs.push({ manager: "deal_coordinator", why: "name the successor or record the executed assignment for each open deal" })
    handoffs.push({ manager: "compliance_officer", why: "review the pending contracts before the deal changes hands" })
  }
  if (f.heldContacts > 0 || f.openLeads > 0) {
    reasons.push(`${f.heldContacts} contact(s) and ${f.openLeads} lead(s) are still assigned to this seat in the former brokerage`)
    handoffs.push({ manager: "data_steward", why: "the brokerage reassigns or archives the book (D14) before the seat leaves" })
  }
  if (reasons.length) return { verdict: "hold", winner: f.openDealRoles > 0 ? "deal_coordinator" : "data_steward", reasons, handoffs }
  return { verdict: "activate", winner: "finance_manager", reasons: ["accepted, paid-through passed, window open, no custody holds"], handoffs }
}

// ── 1. THE PAYER OF RECORD ─────────────────────────────────────────────────────────────────────────────────────────────

export async function resolveSponsorPayer(svc: Svc, brokerageId: string, trigger: SponsorConversionTrigger = "cancel_requested"): Promise<{ ok: true; payer: SponsorPayer } | { ok: false; error: string }> {
  if (!UUID_RE.test(brokerageId ?? "")) return { ok: false, error: "invalid tenant id" }
  const { data: brk, error: bErr } = await svc.from("brokerages").select("id, name, plan_tier").eq("id", brokerageId).maybeSingle()
  if (bErr) return { ok: false, error: `payer read refused: ${bErr.message}` }
  if (!brk) return { ok: false, error: "payer tenant not found" }
  const { data: subs, error: sErr } = await svc.from("subscriptions")
    .select("id, brokerage_id, status, cancel_at, cancelled_at, current_period_start, current_period_end")
    .eq("brokerage_id", brokerageId).order("created_at", { ascending: false }).limit(1)
  if (sErr) return { ok: false, error: `payer subscription read refused: ${sErr.message}` }
  const sub = ((subs ?? []) as Array<Record<string, string | null>>)[0]
  if (!sub) return { ok: false, error: "this tenant has no subscription — it pays for no one" }
  const [{ data: users, error: uErr }, { data: teams, error: tErr }, { data: locs, error: lErr }] = await Promise.all([
    svc.from("users").select("id, user_type").eq("brokerage_id", brokerageId).is("deleted_at", null),
    svc.from("teams").select("id").eq("brokerage_id", brokerageId).is("deleted_at", null),
    svc.from("locations").select("id").eq("brokerage_id", brokerageId),
  ])
  if (uErr || tErr || lErr) return { ok: false, error: `payer coverage read refused: ${(uErr ?? tErr ?? lErr).message}` }
  const status = String(sub.status ?? "")
  return {
    ok: true,
    payer: {
      payerBrokerageId: brokerageId, payerName: (brk as { name?: string | null }).name ?? null, payerTier: (brk as { plan_tier?: string | null }).plan_tier ?? null,
      subscriptionId: String(sub.id), status, cancelAt: sub.cancel_at ?? null, currentPeriodStart: sub.current_period_start ?? null, currentPeriodEnd: sub.current_period_end ?? null,
      paidThroughAt: paidThroughFor(trigger, sub),
      live: LIVE_SUB_STATUSES.has(status) && status !== "past_due" && !sub.cancel_at,
      covers: {
        producerSeats: ((users ?? []) as Array<{ user_type: string | null }>).filter((r) => (PRODUCER_SEAT_ROLES as readonly string[]).includes(String(r.user_type))).length,
        teams: (teams ?? []).length, offices: (locs ?? []).length,
      },
    },
  }
}

// ── 2. THE DEPENDENT GRAPH ─────────────────────────────────────────────────────────────────────────────────────────────

export async function computeSponsorDependentGraph(svc: Svc, p: { payerBrokerageId: string; payerTier: string | null; scope: SponsorScope; actorUserId: string | null }): Promise<SponsorDependentGraph> {
  const out: SponsorDependentGraph = { ok: true, payerBrokerageId: p.payerBrokerageId, dependents: [], excluded: [] }
  const { data: users, error: uErr } = await svc.from("users")
    .select("id, email, first_name, last_name, user_type, team_id, status, deleted_at").eq("brokerage_id", p.payerBrokerageId).is("deleted_at", null)
  if (uErr) return { ...out, ok: false, error: `members read refused: ${uErr.message}` }
  const { data: agents, error: aErr } = await svc.from("agents").select("id, user_id, team_id, license_number, is_active").eq("brokerage_id", p.payerBrokerageId)
  if (aErr) return { ...out, ok: false, error: `agents read refused: ${aErr.message}` }
  const { data: teams, error: tErr } = await svc.from("teams").select("id, name, team_lead_id").eq("brokerage_id", p.payerBrokerageId).is("deleted_at", null)
  if (tErr) return { ...out, ok: false, error: `teams read refused: ${tErr.message}` }
  const agentByUser = new Map(((agents ?? []) as Array<Record<string, any>>).map((a) => [String(a.user_id), a]))
  const teamOf = (u: Record<string, any>) => (agentByUser.get(String(u.id))?.team_id ?? u.team_id ?? null) as string | null
  const producers: Array<Record<string, any>> = []
  for (const u of (users ?? []) as Array<Record<string, any>>) {
    const id = String(u.id)
    if (p.actorUserId && id === p.actorUserId) { out.excluded.push({ userId: id, why: "the payer's own actor" }); continue }
    if (BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(String(u.user_type))) { out.excluded.push({ userId: id, why: `payer admin (${u.user_type})` }); continue }
    // A SOLO / TEAM payer's own account holder (its team lead) IS the payer — never its own dependent. In a brokerage, a team lead
    // is a sponsored producer seat and stays eligible.
    if ((p.payerTier === "team" || p.payerTier === "solo_agent") && TENANT_COMMERCE_ADMIN_USER_TYPES.has(String(u.user_type))) { out.excluded.push({ userId: id, why: `the ${p.payerTier} payer's own account holder` }); continue }
    if (!(PRODUCER_SEAT_ROLES as readonly string[]).includes(String(u.user_type))) { out.excluded.push({ userId: id, why: `not a sponsored producer seat (${u.user_type})` }); continue }
    if (u.status === "suspended" || u.status === "inactive") { out.excluded.push({ userId: id, why: `seat ${u.status}` }); continue }
    producers.push(u)
  }
  const inScope = producers.filter((u) => p.scope.kind === "tenant" ? true
    : p.scope.kind === "team" ? teamOf(u) === p.scope.teamId
    : String(u.id) === p.scope.userId)
  const name = (u: Record<string, any>) => [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || String(u.email ?? "Agent")
  for (const u of inScope) {
    const a = agentByUser.get(String(u.id))
    out.dependents.push({ kind: "agent", subjectUserId: String(u.id), email: u.email ?? null, name: name(u), agentId: a?.id ?? null, teamId: teamOf(u), seatUserIds: [String(u.id)], licensed: !!(a?.license_number) })
  }
  // TEAM offers only where the payer SPONSORS a team inside a larger tenant: a team-tier payer IS the team (its own cancellation).
  if (p.payerTier !== "team" && p.payerTier !== "solo_agent" && p.scope.kind !== "agent") {
    for (const t of (teams ?? []) as Array<{ id: string; name: string | null; team_lead_id: string | null }>) {
      if (p.scope.kind === "team" && t.id !== p.scope.teamId) continue
      const lead = t.team_lead_id ? inScope.find((u) => String(u.id) === t.team_lead_id) : undefined
      if (!lead) continue
      const seats = inScope.filter((u) => teamOf(u) === t.id).map((u) => String(u.id))
      if (!seats.includes(String(lead.id))) seats.unshift(String(lead.id))
      out.dependents.push({ kind: "team", subjectUserId: String(lead.id), email: lead.email ?? null, name: t.name ?? `${name(lead)}'s team`, agentId: agentByUser.get(String(lead.id))?.id ?? null, teamId: t.id, seatUserIds: seats, licensed: !!agentByUser.get(String(lead.id))?.license_number })
    }
  }
  return out
}

// ── 3. TERMS ───────────────────────────────────────────────────────────────────────────────────────────────────────────

interface TierRow { tier_name: string; display_name: string | null; max_agents: number | null; monthly_price_cents: number | null; annual_price_cents: number | null; setup_fee_cents: number | null; is_active: boolean | null }

/** PURE: the existing tier that seats this many producers (catalogue caps; a team never lands on solo). */
export function tierForDependent(kind: SponsorOfferKind, seats: number, catalog: TierRow[]): { tier: string; cap: number | null } | null {
  const start = kind === "team" ? 1 : 0
  for (const name of TIER_WALK.slice(start)) {
    const row = catalog.find((r) => r.tier_name === name && r.is_active !== false)
    if (!row) continue
    const cap = normalizeCatalogSeatLimit(row.max_agents)
    if (cap === null || seats <= cap) return { tier: name, cap }
  }
  return null
}

export function buildSponsorOfferTerms(p: { payer: SponsorPayer; dependent: SponsorDependent; catalog: TierRow[]; paidThroughAt: string }): SponsorOfferTerms | null {
  const seats = p.dependent.seatUserIds.length
  const fit = tierForDependent(p.dependent.kind, seats, p.catalog)
  if (!fit) return null
  const row = p.catalog.find((r) => r.tier_name === fit.tier)!
  const custom = fit.tier === "multi_location"
  const monthly = typeof row.monthly_price_cents === "number" && row.monthly_price_cents > 0 ? row.monthly_price_cents : null
  const annual = typeof row.annual_price_cents === "number" && row.annual_price_cents > 0 ? row.annual_price_cents : null
  const setup = typeof row.setup_fee_cents === "number" && row.setup_fee_cents >= 0 ? row.setup_fee_cents : null
  const configured = !custom && (monthly !== null || annual !== null)
  const { effectiveAt, windowEndsAt } = conversionWindow(p.paidThroughAt)
  const custody = custodyStatementFromMatrix()
  return {
    version: 1,
    sponsor: { brokerage_id: p.payer.payerBrokerageId, name: p.payer.payerName },
    kind: p.dependent.kind, subject_name: p.dependent.name, tier: fit.tier, tier_label: row.display_name ?? TIER_LABEL[fit.tier] ?? fit.tier,
    seats, seat_cap: fit.cap, seat_user_ids: [...p.dependent.seatUserIds].sort(),
    price: { configured, custom_priced: custom, monthly_cents: monthly, annual_cents: annual, setup_fee_cents: setup, currency: "usd" },
    paid_through_at: effectiveAt, effective_at: effectiveAt, window_ends_at: windowEndsAt, window_days: SPONSOR_CONVERSION_WINDOW_DAYS,
    charge_statement: `Nothing is charged unless you accept these exact terms and then complete payment yourself on the secure checkout page. ${p.payer.payerName ?? "Your brokerage"} has paid for your seat through ${fmtDate(effectiveAt)}; your own plan would begin then. If you do nothing, nothing is charged and the offer closes on ${fmtDate(windowEndsAt)}.`,
    continues: custody.continues, needs_permission: custody.needsPermission, stays_with_brokerage: custody.staysWithBrokerage,
    licence_note: p.dependent.licensed ? "Your license must be held by a supervising broker — declare that affiliation on your new account." : "No license is on file for this seat — a license held by a supervising broker is required before you can practice under your own account.",
  }
}

// ── 4. ISSUE THE OFFERS ────────────────────────────────────────────────────────────────────────────────────────────────

export interface IssueSponsorOffersInput {
  /** The payer tenant — the caller's SESSION tenant or the event's tenant, never a request body. */
  payerBrokerageId: string
  trigger: SponsorConversionTrigger
  scope?: SponsorScope
  actorUserId: string | null
}
export interface IssueSponsorOffersResult {
  ok: boolean
  code?: "payer_unreadable" | "payer_reinstated" | "paid_through_unknown" | "graph_unreadable" | "catalog_unreadable" | "ledger_refused"
  error?: string
  cycleKey?: string
  issued: number
  alreadyIssued: number
  untierable: string[]
  notifications: number
  emails: number
  payerNotified: number
}

async function ledgered<T>(svc: Svc, ctx: { brokerageId: string; action: string; actor: { type: "user"; userId: string } | { type: "manager"; managerKey: ManagerKey } | { type: "system" }; subjectId: string; key: string; riskClass: "LOW_RISK_WRITE" | "FINANCIAL"; reasonCode: "SUBSCRIPTION_LIFECYCLE" | "HUMAN_REQUESTED"; detail: Record<string, unknown> }, run: () => Promise<T & { ok: boolean; error?: string }>, onReplay: (why: string) => T & { ok: boolean; error?: string }): Promise<T & { ok: boolean; error?: string }> {
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger<T & { ok: boolean; error?: string }>({
    brokerageId: ctx.brokerageId, action: ctx.action, actor: ctx.actor as never,
    subject: { type: "sponsor_conversion", id: ctx.subjectId, ref: ctx.key },
    reasonCode: ctx.reasonCode, idempotencyKey: ctx.key, riskClass: ctx.riskClass, systemSource: "sponsor_conversion", detail: ctx.detail,
  } as never, run, {
    settle: (r) => r.ok ? { status: "executed", outcome: ctx.action.split(".").pop() ?? "done", providerRef: ctx.subjectId, error: null } : { status: "failed", outcome: "refused", error: r.error ?? null },
    replay: (claim) => onReplay(claim.kind === "refused" ? claim.error : claim.kind),
  }, { client: svc })
}

async function bellSubject(svc: Svc, row: Pick<SponsorOfferRow, "id" | "brokerage_id" | "subject_user_id">, type: string, title: string, body: string): Promise<boolean> {
  const { error } = await svc.from("notifications").insert({
    user_id: row.subject_user_id, brokerage_id: row.brokerage_id, type, title: title.slice(0, 200), body: body.slice(0, 480),
    entity_type: "sponsor_conversion_offer", entity_id: row.id, priority: "high", channel: "in_app", is_read: false,
  })
  if (error) console.warn("[sponsor-conversion] subject bell refused:", error.message)
  return !error
}

async function notifyPayer(svc: Svc, deps: SponsorConversionDeps, brokerageId: string, touch: SponsorConversionTouch, body: string, entityId: string | null): Promise<number> {
  try {
    const notify = deps.notifyAdmins ?? (await import("@/lib/notifications/brokerage-admins")).notifyBrokerageAdmins
    return await notify(svc, brokerageId, { type: `sponsor_conversion_${touch}`, title: `${SPONSOR_CONVERSION_ROUTES[touch].replace(/_/g, " ")}: ${touch.replace(/_/g, " ")}`, body, entityType: "sponsor_conversion_offer", entityId, priority: "high" })
  } catch (e) {
    console.warn("[sponsor-conversion] payer admins not notified:", (e as Error)?.message)
    return 0
  }
}

/**
 * On cancel_requested / nonrenewal / payment_suspension / sponsorship_removed: compute the dependent graph and issue ONE offer per
 * eligible person (and one per sponsored team, to its lead) for THIS cycle. Idempotent on (payer, subject, kind, cycle): a second
 * run issues nothing and sends nothing. Charges nothing, creates no subscription, moves no member.
 */
export async function issueSponsorConversionOffers(svc: Svc, input: IssueSponsorOffersInput, deps: SponsorConversionDeps = {}): Promise<IssueSponsorOffersResult> {
  const now = (deps.now ?? (() => new Date()))()
  const empty = { issued: 0, alreadyIssued: 0, untierable: [] as string[], notifications: 0, emails: 0, payerNotified: 0 }
  const payerRes = await resolveSponsorPayer(svc, input.payerBrokerageId, input.trigger)
  if (!payerRes.ok) return { ok: false, code: "payer_unreadable", error: payerRes.error, ...empty }
  const payer = payerRes.payer
  // A removal keeps the payer's own plan live by definition; every other trigger needs the plan to be ending.
  if (input.trigger !== "sponsorship_removed" && payer.live) return { ok: false, code: "payer_reinstated", error: "the payer's plan is live with nothing cancelling it — no one needs an offer", ...empty }
  const paidThrough = input.trigger === "sponsorship_removed" ? (payer.currentPeriodEnd ?? null) : payer.paidThroughAt
  if (!paidThrough || !Number.isFinite(Date.parse(paidThrough))) return { ok: false, code: "paid_through_unknown", error: "the paid-through date of the sponsorship is unknown — the window cannot be stated, so no offer is issued (Finance Manager resolves the subscription row first)", ...empty }
  const graph = await computeSponsorDependentGraph(svc, { payerBrokerageId: payer.payerBrokerageId, payerTier: payer.payerTier, scope: input.scope ?? { kind: "tenant" }, actorUserId: input.actorUserId })
  if (!graph.ok) return { ok: false, code: "graph_unreadable", error: graph.error, ...empty }
  const { data: catalog, error: cErr } = await svc.from("subscription_tiers").select("tier_name, display_name, max_agents, monthly_price_cents, annual_price_cents, setup_fee_cents, is_active")
  if (cErr) return { ok: false, code: "catalog_unreadable", error: `plan catalogue read refused: ${cErr.message}`, ...empty }
  const cycleKey = `${payer.subscriptionId}:${new Date(Date.parse(paidThrough)).toISOString().slice(0, 10)}`
  const out: IssueSponsorOffersResult = { ok: true, cycleKey, ...empty }

  return ledgered<IssueSponsorOffersResult>(svc, {
    brokerageId: payer.payerBrokerageId, action: "sponsor_conversion.offers.issue",
    actor: input.actorUserId ? { type: "user", userId: input.actorUserId } : { type: "manager", managerKey: "finance_manager" },
    subjectId: payer.subscriptionId, key: `sponsor_conversion:issue:${payer.payerBrokerageId}:${cycleKey}:${input.scope?.kind ?? "tenant"}:${input.scope && input.scope.kind !== "tenant" ? (input.scope.kind === "team" ? input.scope.teamId : input.scope.userId) : "*"}`,
    riskClass: "LOW_RISK_WRITE", reasonCode: "SUBSCRIPTION_LIFECYCLE",
    detail: { trigger: input.trigger, cycle: cycleKey, paid_through_at: paidThrough, dependents: graph.dependents.length, excluded: graph.excluded.length, decided_by: "computeSponsorDependentGraph + catalogue tiers" },
  }, async () => {
    const send = deps.sendEmail ?? (async (p: Record<string, unknown>) => (await import("@/lib/providers/dispatch")).dispatchEmail(p as never))
    const base = deps.siteUrl ? deps.siteUrl() : (await import("@/lib/platform/site-url")).siteUrl()
    for (const d of graph.dependents) {
      const terms = buildSponsorOfferTerms({ payer, dependent: d, catalog: (catalog ?? []) as TierRow[], paidThroughAt: paidThrough })
      if (!terms) { out.untierable.push(`${d.kind}:${d.subjectUserId}`); continue }
      const { data: existing, error: exErr } = await svc.from("sponsor_conversion_offers").select("id")
        .eq("brokerage_id", payer.payerBrokerageId).eq("subject_user_id", d.subjectUserId).eq("subject_kind", d.kind).eq("cycle_key", cycleKey).limit(1)
      if (exErr) throw new Error(`offer read refused: ${exErr.message}`)
      if ((existing ?? []).length) { out.alreadyIssued++; continue }
      const row = {
        brokerage_id: payer.payerBrokerageId, payer_subscription_id: payer.subscriptionId, subject_user_id: d.subjectUserId, subject_kind: d.kind, team_id: d.teamId,
        cycle_key: cycleKey, trigger: input.trigger, paid_through_at: terms.paid_through_at, window_ends_at: terms.window_ends_at, status: "offered",
        offered_tier: terms.tier, terms, terms_digest: sponsorTermsDigest(terms), consent: null, holds: null, decided_at: null,
        converted_brokerage_id: null, converted_subscription_id: null, created_at: iso(now), updated_at: iso(now),
      }
      const { data: ins, error: insErr } = await svc.from("sponsor_conversion_offers").insert(row).select("id")
      if (insErr) {
        if (String((insErr as { code?: string }).code) === "23505") { out.alreadyIssued++; continue }
        throw new Error(`offer write refused: ${insErr.message}`)
      }
      const offerId = String(((ins ?? []) as Array<{ id: string }>)[0]?.id ?? "")
      if (!offerId) throw new Error("offer write matched no row")
      out.issued++
      const title = d.kind === "team" ? `Keep ${d.name} running on your own plan` : "Keep your account on your own plan"
      const body = `${payer.payerName ?? "Your brokerage"} is ending its payment for your ${d.kind === "team" ? "team's seats" : "seat"} on ${fmtDate(terms.effective_at)}. You can continue on the ${terms.tier_label} plan (${terms.price.configured ? `${money(terms.price.monthly_cents)}/month` : terms.price.custom_priced ? "custom pricing — a person will quote it" : "price not yet set"}) starting then, or decline. Nothing is charged unless you accept and pay. Decide by ${fmtDate(terms.window_ends_at)}.`
      if (await bellSubject(svc, { id: offerId, brokerage_id: payer.payerBrokerageId, subject_user_id: d.subjectUserId }, "sponsor_conversion_offer", title, body)) out.notifications++
      if (d.email) {
        const link = `${base}/dashboard/admin/billing?offer=${offerId}`
        const r = await send({
          brokerageId: payer.payerBrokerageId, to: d.email, subject: title, text: `${body}\n\nReview the offer: ${link}`, html: `<p>${body}</p><p><a href="${link}">Review the offer</a></p>`,
          systemSource: "billing_lifecycle", channelPurpose: "transactional",
          ledger: { subject: { type: "sponsor_conversion_offer", id: offerId }, reasonCode: "COMPLIANCE_NOTICE", reasonDetail: "sponsor conversion offer", cycle: `sponsor_offer:${offerId}` },
        }).catch((e: unknown) => ({ success: false, error: (e as Error)?.message }))
        if (r.success) out.emails++
      }
    }
    if (out.issued > 0) out.payerNotified = await notifyPayer(svc, deps, payer.payerBrokerageId, "payer_summary",
      `${out.issued} team(s)/agent(s) your plan paid for were offered their own plan, effective ${fmtDate(paidThrough)}. Each person decides for themselves; you will see only whether they accepted, not their billing. Pending deals stay under your control.`, null)
    return out
  }, (why) => ({ ...out, ok: true, error: `already recorded (${why})` }))
}

// ── 5. THE PERSON'S DECISION (accept = affirmative agreement; NOTHING is charged here) ─────────────────────────────────

export interface SponsorDecisionInput {
  offerId: string
  /** The SESSION's user and tenant — never a body. */
  actor: { userId: string; brokerageId: string | null }
  decision: "accept" | "decline"
  /** The digest of the terms the person was shown — must equal the stored offer's (agreement to THESE terms). */
  termsDigest?: string | null
  billingCycle?: "monthly" | "annual"
  statement?: string | null
}
export interface SponsorDecisionResult {
  ok: boolean
  code?: "not_found" | "not_your_offer" | "not_open" | "expired" | "terms_changed" | "price_not_configured" | "custom_priced" | "already_covered" | "write_refused"
  error?: string
  status?: SponsorOfferStatus
  /** Always 0 — a decision never charges. Counted so the guard can hold it. */
  charges: 0
}

async function readOffer(svc: Svc, id: string): Promise<{ row: SponsorOfferRow | null; error: string | null }> {
  if (!UUID_RE.test(id ?? "")) return { row: null, error: null }
  const { data, error } = await svc.from("sponsor_conversion_offers").select("*").eq("id", id).maybeSingle()
  if (error) return { row: null, error: error.message }
  return { row: (data ?? null) as SponsorOfferRow | null, error: null }
}

/** Does this person already hold (or will hold) a payment relationship in this cycle — their own conversion, or a seat on a team
 *  conversion that was accepted? One active payment relationship per seat. */
async function coveredElsewhere(svc: Svc, offer: SponsorOfferRow): Promise<{ refusal: string | null; teamSeat: boolean }> {
  const { data, error } = await svc.from("sponsor_conversion_offers").select("id, subject_user_id, subject_kind, status, terms")
    .eq("brokerage_id", offer.brokerage_id).eq("cycle_key", offer.cycle_key).in("status", ["accepted", "converted"])
  if (error) return { refusal: `offers read refused: ${error.message}`, teamSeat: false }
  let teamSeat = false
  for (const o of (data ?? []) as Array<SponsorOfferRow>) {
    if (o.id === offer.id) continue
    if (offer.subject_kind === "team" && o.subject_kind === "agent" && o.subject_user_id === offer.subject_user_id) return { refusal: "you already accepted a plan for your own seat", teamSeat: false }
    // A member whose seat is on their team's ACCEPTED plan: accepting means JOINING it — the team pays, the member is never billed.
    if (offer.subject_kind === "agent" && o.subject_kind === "team" && (o.terms?.seat_user_ids ?? []).includes(offer.subject_user_id)) teamSeat = true
  }
  return { refusal: null, teamSeat }
}

export async function respondToSponsorConversionOffer(svc: Svc, input: SponsorDecisionInput, deps: SponsorConversionDeps = {}): Promise<SponsorDecisionResult> {
  const now = (deps.now ?? (() => new Date()))()
  const { row: offer, error: rErr } = await readOffer(svc, input.offerId)
  if (rErr) return { ok: false, code: "write_refused", error: `offer read refused: ${rErr}`, charges: 0 }
  if (!offer) return { ok: false, code: "not_found", error: "That offer does not exist.", charges: 0 }
  // Only the person it is addressed to — from their own session, in the tenant that sponsored them.
  if (offer.subject_user_id !== input.actor.userId || (input.actor.brokerageId && input.actor.brokerageId !== offer.brokerage_id)) return { ok: false, code: "not_your_offer", error: "This offer is addressed to someone else.", charges: 0 }
  const decisionStatus: SponsorOfferStatus = input.decision === "accept" ? "accepted" : "declined"
  if (offer.status === decisionStatus) return { ok: true, status: offer.status, charges: 0 }
  if (offer.status !== "offered") return { ok: false, code: "not_open", error: `This offer is ${offer.status}.`, status: offer.status, charges: 0 }
  if (now.getTime() > Date.parse(offer.window_ends_at)) return { ok: false, code: "expired", error: `This offer closed on ${fmtDate(offer.window_ends_at)}.`, charges: 0 }
  let seatTrim: string[] | null = null
  let joinTeam = false
  if (input.decision === "accept") {
    if (!input.termsDigest || input.termsDigest !== offer.terms_digest) return { ok: false, code: "terms_changed", error: "The terms on your screen are not the current offer — reload and review them before agreeing.", charges: 0 }
    const covered = await coveredElsewhere(svc, offer)
    if (covered.refusal) return { ok: false, code: covered.refusal.startsWith("offers read refused") ? "write_refused" : "already_covered", error: covered.refusal, charges: 0 }
    joinTeam = covered.teamSeat
  }
  if (input.decision === "accept" && !joinTeam) {
    if (offer.terms.price.custom_priced) return { ok: false, code: "custom_priced", error: "This plan is custom-priced — a person will quote it before anything can be agreed.", charges: 0 }
    if (!offer.terms.price.configured) return { ok: false, code: "price_not_configured", error: "This plan's price is not set yet, so it cannot be agreed to. Nothing has been charged.", charges: 0 }
    const cycle = input.billingCycle ?? "monthly"
    if ((cycle === "monthly" ? offer.terms.price.monthly_cents : offer.terms.price.annual_cents) === null) return { ok: false, code: "price_not_configured", error: `There is no ${cycle} price for this plan.`, charges: 0 }
    // A team accepting: members who already took their own plan are not seated (and not billed) twice.
    if (offer.subject_kind === "team") {
      const { data: own, error: oErr } = await svc.from("sponsor_conversion_offers").select("subject_user_id")
        .eq("brokerage_id", offer.brokerage_id).eq("cycle_key", offer.cycle_key).eq("subject_kind", "agent").in("status", ["accepted", "converted"])
      if (oErr) return { ok: false, code: "write_refused", error: `offers read refused: ${oErr.message}`, charges: 0 }
      const taken = new Set(((own ?? []) as Array<{ subject_user_id: string }>).map((r) => r.subject_user_id))
      taken.delete(offer.subject_user_id)
      seatTrim = (offer.terms.seat_user_ids ?? []).filter((u) => !taken.has(u))
    }
  }
  const consent = {
    user_id: input.actor.userId, at: iso(now), decision: input.decision, channel: "in_app",
    statement: (input.statement ?? (input.decision === "accept"
      ? (joinTeam ? "I agree to join my team's own plan on the effective date. My team's plan pays for my seat; nothing is charged to me."
        : "I agree to continue on my own plan on the terms shown, starting on the effective date. I understand nothing is charged until I complete payment myself.")
      : "I decline to continue on my own plan.")).slice(0, 500),
    terms_digest: offer.terms_digest, billing_cycle: input.decision === "accept" && !joinTeam ? (input.billingCycle ?? "monthly") : null, join_team: joinTeam,
    seats_after_trim: seatTrim,
  }
  return ledgered<SponsorDecisionResult>(svc, {
    brokerageId: offer.brokerage_id, action: `sponsor_conversion.offer.${input.decision}`, actor: { type: "user", userId: input.actor.userId },
    subjectId: offer.id, key: `sponsor_conversion:decision:${offer.id}`, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED",
    detail: { decision: input.decision, terms_digest: offer.terms_digest, tier: offer.offered_tier, cycle: offer.cycle_key, charges: 0 },
  }, async () => {
    const patch: Record<string, unknown> = { status: decisionStatus, consent, decided_at: iso(now), updated_at: iso(now) }
    if (seatTrim) patch.terms = { ...offer.terms, seat_user_ids: seatTrim, seats: seatTrim.length }
    const { data: up, error: upErr } = await svc.from("sponsor_conversion_offers").update(patch).eq("id", offer.id).eq("status", "offered").select("id")
    if (upErr) return { ok: false, code: "write_refused", error: `decision write refused: ${upErr.message}`, charges: 0 }
    if ((up ?? []).length !== 1) return { ok: false, code: "not_open", error: "This offer changed while you were deciding — reload it.", charges: 0 }
    await notifyPayer(svc, deps, offer.brokerage_id, "offer_decided", `A ${offer.subject_kind} you sponsored ${input.decision === "accept" ? "accepted" : "declined"} their own plan. Their billing is private to them.`, offer.id)
    return { ok: true, status: decisionStatus, charges: 0 }
  }, (why) => ({ ok: false, code: "write_refused", error: `this decision was already recorded (${why})`, charges: 0 }))
}

// ── 6. ACTIVATION — the person's own door, after the paid-through date ────────────────────────────────────────────────

export interface ActivateSponsorConversionInput {
  offerId: string
  actor: { userId: string; brokerageId: string | null }
}
export interface ActivateSponsorConversionResult {
  ok: boolean
  code?: "not_found" | "not_your_offer" | "not_accepted" | "withdrawn" | "expired" | "wait" | "custody_hold" | "already_paying" | "seat_gate" | "team_not_converted" | "membership_refused" | "tenant_refused" | "write_refused"
  error?: string
  arbitration?: ConversionArbitration
  /** The new tenant (agent / team conversion) or the team's converted tenant (a member joining it). */
  brokerageId?: string | null
  /** Stripe's hosted page — the person pays there; nothing is charged by this call. */
  checkoutUrl?: string | null
  /** Billing relationships this call opened: 1 for an own conversion, 0 for a member joining their team's plan. */
  billingRelationships: number
}

async function custodyFacts(svc: Svc, sponsor: string, userId: string): Promise<{ openDealRoles: number; heldContacts: number; openLeads: number; queuedSends: number; error: string | null }> {
  const { data: a, error: aErr } = await svc.from("agents").select("id").eq("brokerage_id", sponsor).eq("user_id", userId).limit(1)
  if (aErr) return { openDealRoles: 0, heldContacts: 0, openLeads: 0, queuedSends: 0, error: `agent read refused: ${aErr.message}` }
  const agentId = ((a ?? []) as Array<{ id: string }>)[0]?.id ?? null
  let openDealRoles = 0, heldContacts = 0, openLeads = 0
  if (agentId) {
    for (const col of ["agent_id", "buyer_agent_id", "seller_agent_id"]) {
      const { data, error } = await svc.from("transactions").select("id").eq("brokerage_id", sponsor).eq(col, agentId).in("status", TRANSACTION_STATUSES_OPEN as unknown as string[])
      if (error) return { openDealRoles, heldContacts, openLeads, queuedSends: 0, error: `deals read refused: ${error.message}` }
      openDealRoles += (data ?? []).length
    }
    const { data: c, error: cErr } = await svc.from("contacts").select("id").eq("brokerage_id", sponsor).eq("agent_id", agentId).is("deleted_at", null)
    if (cErr) return { openDealRoles, heldContacts, openLeads, queuedSends: 0, error: `contacts read refused: ${cErr.message}` }
    heldContacts = (c ?? []).length
    const { data: l, error: lErr } = await svc.from("leads").select("id").eq("brokerage_id", sponsor).eq("agent_id", agentId)
    if (lErr) return { openDealRoles, heldContacts, openLeads, queuedSends: 0, error: `leads read refused: ${lErr.message}` }
    openLeads = (l ?? []).length
  }
  const { data: q, error: qErr } = await svc.from("sequence_enrollments").select("id").eq("brokerage_id", sponsor).eq("enrolled_by", userId).eq("status", "active")
  return { openDealRoles, heldContacts, openLeads, queuedSends: qErr ? 0 : (q ?? []).length, error: null }
}

/** The person already pays somewhere else (a live subscription on a tenant they own that is NOT the sponsor). */
async function alreadyPaying(svc: Svc, userId: string, sponsor: string): Promise<string | null> {
  const { data: u, error } = await svc.from("users").select("brokerage_id").eq("id", userId).maybeSingle()
  if (error) return `seat read refused: ${error.message}`
  const home = (u as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  if (!home || home === sponsor) return null
  const { data: s, error: sErr } = await svc.from("subscriptions").select("id, status").eq("brokerage_id", home).in("status", [...LIVE_SUB_STATUSES]).limit(1)
  if (sErr) return `subscription read refused: ${sErr.message}`
  return (s ?? []).length ? "this account already belongs to a paying workspace" : null
}

export async function activateSponsorConversion(svc: Svc, input: ActivateSponsorConversionInput, deps: SponsorConversionDeps = {}): Promise<ActivateSponsorConversionResult> {
  const now = (deps.now ?? (() => new Date()))()
  const { row: offer, error: rErr } = await readOffer(svc, input.offerId)
  if (rErr) return { ok: false, code: "write_refused", error: `offer read refused: ${rErr}`, billingRelationships: 0 }
  if (!offer) return { ok: false, code: "not_found", error: "That offer does not exist.", billingRelationships: 0 }
  if (offer.subject_user_id !== input.actor.userId) return { ok: false, code: "not_your_offer", error: "This offer is addressed to someone else.", billingRelationships: 0 }
  if (offer.status === "converted") return { ok: true, brokerageId: offer.converted_brokerage_id, billingRelationships: 0 }
  const payerRes = await resolveSponsorPayer(svc, offer.brokerage_id, offer.trigger)
  const sponsorLive = offer.trigger !== "sponsorship_removed" && payerRes.ok && payerRes.payer.live
  const facts = await custodyFacts(svc, offer.brokerage_id, offer.subject_user_id)
  if (facts.error) return { ok: false, code: "write_refused", error: facts.error, billingRelationships: 0 }
  const arbitration = arbitrateSponsorConversion({ offerStatus: offer.status, sponsorLive, now: iso(now), paidThroughAt: offer.paid_through_at, windowEndsAt: offer.window_ends_at, ...facts })
  if (arbitration.verdict === "none") return { ok: false, code: "not_accepted", error: "Accept the offer first.", arbitration, billingRelationships: 0 }
  if (arbitration.verdict === "withdraw") return { ok: false, code: "withdrawn", error: "Your brokerage reinstated its plan — your seat continues as before and nothing is charged.", arbitration, billingRelationships: 0 }
  if (arbitration.verdict === "expire") return { ok: false, code: "expired", error: `This offer closed on ${fmtDate(offer.window_ends_at)}.`, arbitration, billingRelationships: 0 }
  if (arbitration.verdict === "wait") return { ok: false, code: "wait", error: `Your brokerage has paid for your seat through ${fmtDate(offer.paid_through_at)} — your own plan starts then. Come back on that date.`, arbitration, billingRelationships: 0 }
  if (arbitration.verdict === "hold") {
    const holds = { at: iso(now), reasons: arbitration.reasons, handoffs: arbitration.handoffs, ...facts }
    const { error: hErr } = await svc.from("sponsor_conversion_offers").update({ holds, updated_at: iso(now) }).eq("id", offer.id).eq("status", "accepted").select("id")
    if (hErr) console.warn("[sponsor-conversion] hold record refused:", hErr.message)
    if (facts.openDealRoles > 0) await notifyPayer(svc, deps, offer.brokerage_id, "pending_deal_hold", `A seat that accepted its own plan still holds ${facts.openDealRoles} open deal role(s). Name a successor or record the executed assignment — the deal stays under your control and no closing record is changed. Their own plan cannot start until you do.`, offer.id)
    if (facts.heldContacts > 0 || facts.openLeads > 0) await notifyPayer(svc, deps, offer.brokerage_id, "custody_plan", `A seat that accepted its own plan still has ${facts.heldContacts} contact(s) and ${facts.openLeads} lead(s) assigned. Reassign or archive them (Team → deactivate agent); your records stay yours.`, offer.id)
    return { ok: false, code: "custody_hold", error: "Your former brokerage still has to hand over your open work before your own plan can start. They have been asked; nothing is charged meanwhile.", arbitration, billingRelationships: 0 }
  }
  const paying = await alreadyPaying(svc, offer.subject_user_id, offer.brokerage_id)
  if (paying) return { ok: false, code: paying.includes("refused") ? "write_refused" : "already_paying", error: paying, arbitration, billingRelationships: 0 }

  return ledgered<ActivateSponsorConversionResult>(svc, {
    brokerageId: offer.brokerage_id, action: "sponsor_conversion.seat.activate", actor: { type: "user", userId: input.actor.userId },
    subjectId: offer.id, key: `sponsor_conversion:activate:${offer.id}`, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED",
    detail: { tier: offer.offered_tier, kind: offer.subject_kind, consent_digest: (offer.consent as { terms_digest?: string } | null)?.terms_digest ?? null, arbitration },
  }, async () => {
    // (0) DECIDE THE PATH BEFORE ANYTHING MOVES: a member whose seat sits on their team's accepted plan JOINS that tenant (the team
    //     pays — no relationship for the member); its refusals (team not started, no free seat) leave the seat exactly where it is.
    let join: { brokerageId: string } | null = null
    if (offer.subject_kind === "agent" && offer.team_id) {
      const { data: teamOffer, error: tErr } = await svc.from("sponsor_conversion_offers").select("id, status, converted_brokerage_id, terms")
        .eq("brokerage_id", offer.brokerage_id).eq("cycle_key", offer.cycle_key).eq("subject_kind", "team").eq("team_id", offer.team_id).in("status", ["accepted", "converted"]).limit(1)
      if (tErr) return { ok: false, code: "write_refused", error: `team offer read refused: ${tErr.message}`, billingRelationships: 0 }
      const t = ((teamOffer ?? []) as SponsorOfferRow[])[0]
      if (t && (t.terms?.seat_user_ids ?? []).includes(offer.subject_user_id)) {
        if (t.status !== "converted" || !t.converted_brokerage_id) return { ok: false, code: "team_not_converted", error: "Your team lead accepted the team plan but has not started it yet — you will join it once they do.", billingRelationships: 0 }
        const gate = deps.seatGate ?? (async (s: Svc, b: string, role: string, o?: { subjectUserId?: string | null }) => (await import("@/lib/kernel/seat-usage")).seatGate(s, b, role, o as never))
        const g = await gate(svc, t.converted_brokerage_id, "agent", { subjectUserId: offer.subject_user_id })
        if (!g.allowed) return { ok: false, code: "seat_gate", error: g.message ?? `the team's plan has no free seat (${g.reason})`, billingRelationships: 0 }
        join = { brokerageId: t.converted_brokerage_id }
      }
    }

    // (a) THE OLD AUTHORITY ENDS NOW: the seat leaves the sponsor (CAS on the sponsor id), its sponsor memberships are revoked and
    //     its queue is rechecked. Records stay where they are (D14).
    const { data: detached, error: dErr } = await svc.from("users").update({ brokerage_id: null, team_id: null, updated_at: iso(now) })
      .eq("id", offer.subject_user_id).eq("brokerage_id", offer.brokerage_id).select("id")
    if (dErr) return { ok: false, code: "membership_refused", error: `the seat could not leave the former brokerage: ${dErr.message}`, billingRelationships: 0 }
    if ((detached ?? []).length !== 1) return { ok: false, code: "membership_refused", error: "the seat is no longer in the former brokerage", billingRelationships: 0 }
    const restore = async () => { await svc.from("users").update({ brokerage_id: offer.brokerage_id, updated_at: iso(now) }).eq("id", offer.subject_user_id).is("brokerage_id", null).select("id") }
    const { revokeScopeMemberships } = await import("@/lib/kernel/tenant-creation")
    const rev = await revokeScopeMemberships(svc, { brokerageId: offer.brokerage_id, userId: offer.subject_user_id, actorUserId: input.actor.userId, scopes: ["tenant", "location", "team"], evidence: { reason: "sponsor_conversion", offer_id: offer.id } })
    if (!rev.ok) console.warn("[sponsor-conversion] sponsor memberships not revoked:", rev.error)
    const recheck = deps.membershipRecheck ?? (async (s: Svc, p: { event: string; brokerageId: string; entityType: string; entityId: string; metadata?: Record<string, unknown> | null }) => (await import("@/lib/kernel/authority-reactions")).reactToMembershipChange(s, p))
    await recheck(svc, { event: "sponsor_conversion.seat_left", brokerageId: offer.brokerage_id, entityType: "user", entityId: offer.subject_user_id, metadata: { offerId: offer.id } })
      .catch((e: unknown) => console.warn("[sponsor-conversion] queue recheck failed (dispatch's billing gate still refuses):", (e as Error)?.message))

    // (b) JOIN the team's converted tenant through the canonical movers.
    if (join) {
      const move = deps.assignUserToBrokerage ?? (async (p: { userId: string; brokerageId: string; callerUserId: string }) => (await import("@/lib/kernel/users")).assignUserToBrokerage(p))
      const m = await move({ userId: offer.subject_user_id, brokerageId: join.brokerageId, callerUserId: input.actor.userId })
      if (!m.success) { await restore(); return { ok: false, code: "membership_refused", error: m.error ?? "the seat could not join the team's account", billingRelationships: 0 } }
      const { data: newTeam } = await svc.from("teams").select("id").eq("brokerage_id", join.brokerageId).limit(1)
      const newTeamId = ((newTeam ?? []) as Array<{ id: string }>)[0]?.id ?? null
      if (newTeamId) {
        const toTeam = deps.assignUserToTeam ?? (async (p: { userId: string; teamId: string; brokerageId: string; callerUserId: string }) => (await import("@/lib/kernel/users")).assignUserToTeam(p))
        const tm = await toTeam({ userId: offer.subject_user_id, teamId: newTeamId, brokerageId: join.brokerageId, callerUserId: input.actor.userId })
        if (!tm.success) console.warn("[sponsor-conversion] joined the team's account but not its team row:", tm.error)
      }
      const { data: done, error: cErr } = await svc.from("sponsor_conversion_offers").update({ status: "converted", converted_brokerage_id: join.brokerageId, converted_subscription_id: null, holds: null, updated_at: iso(now) })
        .eq("id", offer.id).eq("status", "accepted").select("id")
      if (cErr || (done ?? []).length !== 1) return { ok: false, code: "write_refused", error: `conversion record refused: ${cErr?.message ?? "matched no row"}`, billingRelationships: 0 }
      return { ok: true, brokerageId: join.brokerageId, checkoutUrl: null, arbitration, billingRelationships: 0 }
    }

    // (c) THEIR OWN TENANT, ONE BILLING RELATIONSHIP: the existing paid-activation door (hosted checkout; paywalled until Stripe
    //     confirms). The person pays on Stripe's page — this call charges nothing.
    const { data: who } = await svc.from("users").select("email, first_name, last_name, user_type").eq("id", offer.subject_user_id).maybeSingle()
    const w = (who ?? {}) as { email?: string | null; first_name?: string | null; last_name?: string | null; user_type?: string | null }
    const display = [w.first_name, w.last_name].filter(Boolean).join(" ").trim() || String(w.email ?? "Agent").split("@")[0]
    const create = deps.createTenant ?? (async (s: Svc, i: TenantCreationInput) => (await import("@/lib/kernel/tenant-creation")).createTenantCore(s, i))
    const cycle = ((offer.consent as { billing_cycle?: string } | null)?.billing_cycle === "annual" ? "annual" : "monthly") as "monthly" | "annual"
    const created = await create(svc, {
      brokerageName: offer.subject_kind === "team" ? (offer.terms.subject_name || `${display}'s Team`) : `${display}'s Brokerage`,
      adminEmail: String(w.email ?? ""), adminFirstName: String(w.first_name ?? display), adminLastName: String(w.last_name ?? ""),
      tier: offer.offered_tier as TenantCreationInput["tier"], brokerageOnPlatform: false, teamOnPlatform: offer.subject_kind === "team",
      signupSource: "self_serve", billing: { mode: "paid", billingCycle: cycle }, callerUserId: offer.subject_user_id,
      adoptExistingOwner: { userId: offer.subject_user_id, userType: String(w.user_type ?? "agent") },
      provisioningKey: `sponsor_conversion:${offer.id}`,
    })
    if (!created.ok || !created.brokerageId) {
      // Put the seat back where it was — the person keeps the sponsor's (now ended) seat and can retry; nothing was charged.
      await restore()
      return { ok: false, code: "tenant_refused", error: created.error ?? "your new account could not be created", billingRelationships: 0 }
    }
    const { data: done, error: cErr } = await svc.from("sponsor_conversion_offers").update({ status: "converted", converted_brokerage_id: created.brokerageId, converted_subscription_id: created.subscriptionId ?? null, holds: null, updated_at: iso(now) })
      .eq("id", offer.id).eq("status", "accepted").select("id")
    if (cErr || (done ?? []).length !== 1) return { ok: false, code: "write_refused", error: `conversion record refused: ${cErr?.message ?? "matched no row"}`, brokerageId: created.brokerageId, billingRelationships: created.subscriptionId ? 1 : 0 }
    await notifyPayer(svc, deps, offer.brokerage_id, "converted", `A ${offer.subject_kind} you sponsored started their own plan. Their records you control stay with you; their billing is private to them.`, offer.id)
    return { ok: true, brokerageId: created.brokerageId, checkoutUrl: created.checkoutUrl ?? null, arbitration, billingRelationships: created.subscriptionId ? 1 : 0 }
  }, (why) => ({ ok: false, code: "write_refused", error: `this activation was already recorded (${why})`, billingRelationships: 0 }))
}

// ── 7. REINSTATEMENT + EXPIRY (the sweep cron_manager runs; the reactor calls reconcile on a restoring event) ───────────

export interface SponsorReinstatementResult { ok: boolean; error?: string; reinstated: boolean; withdrawn: number; notified: number; converted: number }

/**
 * The sponsor's plan is live again (un-cancelled, payment recovered). Every OPEN offer (offered / accepted) of that payer is
 * withdrawn ONCE — nothing was ever charged on one, and the seat never left, so there is no membership to re-add and no second seat
 * or subscription to create. A seat that already CONVERTED keeps its own plan (one payment relationship) and is NOT re-seated here.
 * Idempotent: a second run withdraws nothing and notifies no one.
 */
export async function reconcileSponsorReinstatement(svc: Svc, p: { payerBrokerageId: string }, deps: SponsorConversionDeps = {}): Promise<SponsorReinstatementResult> {
  const now = (deps.now ?? (() => new Date()))()
  const payerRes = await resolveSponsorPayer(svc, p.payerBrokerageId)
  if (!payerRes.ok) return { ok: false, error: payerRes.error, reinstated: false, withdrawn: 0, notified: 0, converted: 0 }
  if (!payerRes.payer.live) return { ok: true, reinstated: false, withdrawn: 0, notified: 0, converted: 0 }
  const { data: open, error } = await svc.from("sponsor_conversion_offers").select("id, brokerage_id, subject_user_id, status, trigger, cycle_key")
    .eq("brokerage_id", p.payerBrokerageId).in("status", [...OPEN_SPONSOR_OFFER_STATUSES])
  if (error) return { ok: false, error: `offers read refused: ${error.message}`, reinstated: true, withdrawn: 0, notified: 0, converted: 0 }
  const { data: conv } = await svc.from("sponsor_conversion_offers").select("id").eq("brokerage_id", p.payerBrokerageId).eq("status", "converted")
  const out: SponsorReinstatementResult = { ok: true, reinstated: true, withdrawn: 0, notified: 0, converted: (conv ?? []).length }
  // A deliberate removal of ONE seat is not undone by the payer's own plan being live.
  for (const o of ((open ?? []) as SponsorOfferRow[]).filter((r) => r.trigger !== "sponsorship_removed")) {
    const { data: up, error: uErr } = await svc.from("sponsor_conversion_offers").update({ status: "withdrawn", holds: { withdrawn_at: iso(now), reason: "sponsor_reinstated" }, updated_at: iso(now) })
      .eq("id", o.id).in("status", [...OPEN_SPONSOR_OFFER_STATUSES]).select("id")
    if (uErr) return { ...out, ok: false, error: `withdrawal refused: ${uErr.message}` }
    if ((up ?? []).length !== 1) continue
    out.withdrawn++
    if (await bellSubject(svc, o, "sponsor_conversion_withdrawn", "Your brokerage reinstated its plan", "Your seat continues exactly as before. The conversion offer is closed and nothing was charged.")) out.notified++
  }
  if (out.withdrawn > 0) await notifyPayer(svc, deps, p.payerBrokerageId, "reinstated", `Your plan is live again: ${out.withdrawn} open conversion offer(s) were closed and nothing was charged. ${out.converted} seat(s) had already moved to their own plan and keep it.`, null)
  return out
}

export interface SponsorSweepResult { reconciled: number; expired: number; issued: number; errors: string[] }

/**
 * cron_manager's daily sweep (rides app/api/cron/billing-dunning): (1) a payer whose plan is live again → reconcile; (2) an open
 * offer past its window → expired (nothing charged, nothing moved); (3) a payer whose plan is ending with no offers yet for the
 * cycle (a portal cancellation, a non-renewal, a payment that failed past grace) → issue. Each step is idempotent.
 */
export async function runSponsorConversionSweep(svc: Svc, deps: SponsorConversionDeps = {}): Promise<SponsorSweepResult> {
  const now = (deps.now ?? (() => new Date()))()
  const out: SponsorSweepResult = { reconciled: 0, expired: 0, issued: 0, errors: [] }
  const { data: open, error } = await svc.from("sponsor_conversion_offers").select("id, brokerage_id, status, window_ends_at").in("status", [...OPEN_SPONSOR_OFFER_STATUSES]).limit(1000)
  if (error) { out.errors.push(`offers read refused: ${error.message}`); return out }
  const payers = new Set(((open ?? []) as SponsorOfferRow[]).map((r) => r.brokerage_id))
  for (const b of payers) {
    const r = await reconcileSponsorReinstatement(svc, { payerBrokerageId: b }, deps)
    if (!r.ok) out.errors.push(`${b}: ${r.error}`)
    if (r.reinstated && r.withdrawn) out.reconciled += r.withdrawn
  }
  for (const o of (open ?? []) as SponsorOfferRow[]) {
    if (now.getTime() <= Date.parse(o.window_ends_at)) continue
    const { data: up, error: uErr } = await svc.from("sponsor_conversion_offers").update({ status: "expired", updated_at: iso(now) }).eq("id", o.id).in("status", [...OPEN_SPONSOR_OFFER_STATUSES]).select("id")
    if (uErr) { out.errors.push(`${o.id}: ${uErr.message}`); continue }
    out.expired += (up ?? []).length
  }
  const { data: ending, error: eErr } = await svc.from("subscriptions").select("id, brokerage_id, status, cancel_at")
    .in("status", ["cancelled", "past_due", "active", "trialing", "paused"]).limit(2000)
  if (eErr) { out.errors.push(`ending subscriptions read refused: ${eErr.message}`); return out }
  for (const s of (ending ?? []) as Array<Record<string, any>>) {
    let trigger: SponsorConversionTrigger | null = null
    if (s.status === "cancelled") trigger = "nonrenewal"
    else if (s.cancel_at && LIVE_SUB_STATUSES.has(String(s.status))) trigger = "cancel_requested"
    else if (s.status === "past_due") {
      // The grace clock is the paywall's own (loadBillingAccess → episodeAnchor): suspension = past due AND access now refused.
      const load = deps.loadAccess ?? (async (c: Svc, b: string, n: Date) => (await import("@/lib/billing/billing-access")).loadBillingAccess(c, b, n))
      const access = await load(svc, String(s.brokerage_id), now).catch(() => null)
      trigger = access && access.state === "past_due" && access.blocked ? "payment_suspension" : null
    }
    if (!trigger) continue
    const r = await issueSponsorConversionOffers(svc, { payerBrokerageId: String(s.brokerage_id), trigger, actorUserId: null }, deps)
    if (r.ok) out.issued += r.issued
    else if (r.code !== "payer_reinstated") out.errors.push(`${s.brokerage_id}: ${r.code}`)
  }
  return out
}

// ── 8. READERS (the person's offer, the payer's view, the custody plan) ───────────────────────────────────────────────

/** The person's own open / recent offers — nothing about anyone else's. */
export async function listMySponsorOffers(svc: Svc, userId: string): Promise<{ ok: boolean; error?: string; offers: SponsorOfferRow[] }> {
  const { data, error } = await svc.from("sponsor_conversion_offers").select("*").eq("subject_user_id", userId).order("created_at", { ascending: false }).limit(10)
  if (error) return { ok: false, error: error.message, offers: [] }
  return { ok: true, offers: (data ?? []) as SponsorOfferRow[] }
}

export interface PayerOfferView { id: string; subject_user_id: string; subject_kind: SponsorOfferKind; status: SponsorOfferStatus; window_ends_at: string; held: boolean }

/** The payer's view: who was offered and whether they decided — NEVER the plan, price, cycle or billing they chose (private). */
export async function listPayerSponsorOffers(svc: Svc, payerBrokerageId: string): Promise<{ ok: boolean; error?: string; offers: PayerOfferView[] }> {
  const { data, error } = await svc.from("sponsor_conversion_offers").select("id, subject_user_id, subject_kind, status, window_ends_at, holds")
    .eq("brokerage_id", payerBrokerageId).order("created_at", { ascending: false }).limit(500)
  if (error) return { ok: false, error: error.message, offers: [] }
  return { ok: true, offers: ((data ?? []) as Array<Record<string, any>>).map((r) => ({ id: r.id, subject_user_id: r.subject_user_id, subject_kind: r.subject_kind, status: r.status, window_ends_at: r.window_ends_at, held: !!(r.holds && r.holds.reasons) })) }
}

export interface SponsorCustodyPlanRow { item: string; custodian: SponsorCustodian; cls: ChildTransferClass; count: number | null; movesWhen: string; retained: boolean }

/** data_steward's READ-ONLY custody plan for one departing seat: the matrix with this seat's own counts (ids never leave). */
export async function planSponsorDepartureCustody(svc: Svc, p: { sponsorBrokerageId: string; userId: string }): Promise<{ ok: boolean; error?: string; rows: SponsorCustodyPlanRow[] }> {
  const { data: a, error: aErr } = await svc.from("agents").select("id").eq("brokerage_id", p.sponsorBrokerageId).eq("user_id", p.userId).limit(1)
  if (aErr) return { ok: false, error: `agent read refused: ${aErr.message}`, rows: [] }
  const agentId = ((a ?? []) as Array<{ id: string }>)[0]?.id ?? null
  const count = async (table: string, col: string, val: string | null, extra?: (q: any) => any): Promise<number | null> => {
    if (!val) return 0
    let q = svc.from(table).select("id").eq("brokerage_id", p.sponsorBrokerageId).eq(col, val)
    if (extra) q = extra(q)
    const { data, error } = await q
    return error ? null : (data ?? []).length
  }
  const { data: cs, error: cErr } = agentId ? await svc.from("contacts").select("id, source_agent_id").eq("brokerage_id", p.sponsorBrokerageId).eq("agent_id", agentId).is("deleted_at", null) : { data: [], error: null }
  const sourced = cErr ? null : ((cs ?? []) as Array<{ source_agent_id: string | null }>).filter((c) => c.source_agent_id === p.userId || c.source_agent_id === agentId).length
  const brokerageContacts = cErr || sourced === null ? null : (cs ?? []).length - sourced
  const openDeals = agentId ? await count("transactions", "agent_id", agentId, (q) => q.in("status", TRANSACTION_STATUSES_OPEN as unknown as string[])) : 0
  const counts: Record<string, number | null> = {
    [SPONSOR_CUSTODY_MATRIX[0].item]: brokerageContacts,
    [SPONSOR_CUSTODY_MATRIX[1].item]: sourced,
    [SPONSOR_CUSTODY_MATRIX[4].item]: await count("marketing_assets", "agent_user_id", p.userId, (q) => q.is("contact_id", null).is("listing_id", null)),
    [SPONSOR_CUSTODY_MATRIX[5].item]: await count("calendar_events", "agent_user_id", p.userId),
    [SPONSOR_CUSTODY_MATRIX[7].item]: await count("qr_codes", "agent_id", agentId),
    [SPONSOR_CUSTODY_MATRIX[8].item]: await count("book_projects", "agent_id", agentId),
    [SPONSOR_CUSTODY_MATRIX[9].item]: await count("platform_credentials", "agent_user_id", p.userId),
    [SPONSOR_CUSTODY_MATRIX[10].item]: openDeals,
  }
  return { ok: true, rows: SPONSOR_CUSTODY_MATRIX.map((m) => ({ item: m.item, custodian: m.custodian, cls: m.cls, count: Object.prototype.hasOwnProperty.call(counts, m.item) ? counts[m.item] : null, movesWhen: m.movesWhen, retained: m.retained })) }
}
