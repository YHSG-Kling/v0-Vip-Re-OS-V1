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
// THIS IS A SPONSOR / TENANT-BILLING LIFECYCLE, NOT cancel-then-delete-seats. Payer, tenant, membership, office, license
// affiliation, data controller and commission payable are separate relationships, and this module only ever touches TWO of them:
// the payer relationship (who pays for the seat) and — at the person's own activation — the membership (which tenant the seat sits
// in). It never moves a client record, a deal, a document, a commission row or a token.
//
// SURVIVORS (nothing rebuilt — CLAUDE.md §1, OS-CONSTITUTION law 1/2):
//   · THE PAYER OF RECORD is the tenant's ONE subscriptions row (lib/billing/subscription-activation.ts upsertBrokerageSubscription
//     is its writer from Stripe; app/actions/billing.ts cancelSubscription writes cancel_at). One payer = one tenant = one row; a
//     second tenant's row is never read here except to prove a person is not already paying somewhere (one payment relationship).
//   · THE SEAT MODEL: lib/kernel/tier-role-matrix.ts PRODUCER_SEAT_ROLES (agent, team_lead — who a sponsor pays a seat for) and the
//     catalog caps (subscription_tiers.max_agents via normalizeCatalogSeatLimit); prices are the catalog's own cents, and an
//     unset price is lib/billing/subscription-activation.ts planPriceNotConfigured — never a $0 plan (wave 139/140J).
//   · THE NEW TENANT + ITS ONE BILLING RELATIONSHIP: lib/kernel/tenant-creation.ts createTenantCore, billing {mode:"paid"} with
//     adoptExistingOwner — the hosted checkout is lib/billing/subscription-activation.ts createActivationCheckout, and the row stays
//     paywalled ('trialing', trial_end = now) until Stripe's checkout.session.completed flips it (VERIFIED billing). Nothing is
//     charged by this module; the person pays on Stripe's own page.
//   · CUSTODY VOCABULARY: lib/kernel/brokerage-transfer.ts CHILD_TRANSFER_CLASSES (one vocabulary per function, CLAUDE.md §6).
//   · THE DEPARTING AGENT'S BOOK: lib/agents/agent-deactivation.ts classifyContactOwnership / executeAgentDeactivation (the
//     brokerage's own successor decision — the person never waits on it: an open deal or an assigned book becomes CONTROLLER WORK
//     (tasks + decideDepartedDealCustody, escalated by the sweep); this module never moves a contact or a deal itself).
//   · JOIN ANOTHER BROKERAGE: the existing invite rail (user_invitations, issued by that tenant's admin) + its seatGate — no second
//     transfer mechanism (brokerage_transfer_requests moves a whole independent tenant and refuses a brokerage member, by design).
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
import { PRODUCER_SEAT_ROLES, SEAT_OFF_STATUS, normalizeCatalogSeatLimit } from "@/lib/kernel/tier-role-matrix"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES, TENANT_ADMIN_USER_TYPES, TENANT_COMMERCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { TRANSACTION_STATUSES_OPEN } from "@/lib/transactions/transaction-status"
import { SPONSOR_OFFER_LINK_PURPOSE, signPurposeToken, verifyPurposeToken } from "@/lib/security/secret-crypto"
import { classifyContactOwnership, classifyPartnerCustody, isHeldForDepartedAgent } from "@/lib/agents/agent-deactivation"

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
  | "offer_issued" | "payer_summary" | "offer_decided" | "custody_plan" | "pending_deal_decision" | "pending_contract_review"
  | "queued_marketing_recheck" | "window_expiry" | "converted" | "reinstated" | "seat_reconcile"
/** wave 158 (lane 158A, W157 §9 #14): the named state an offer carries when a failed conversion could not put the seat back. */
export const SPONSOR_SEAT_RECONCILE_STATE = "seat_unplaced_reconcile_required"
export const SPONSOR_CONVERSION_ROUTES: Readonly<Record<SponsorConversionTouch, ManagerKey>> = Object.freeze({
  offer_issued: "finance_manager",
  seat_reconcile: "finance_manager",
  payer_summary: "finance_manager",
  offer_decided: "finance_manager",
  converted: "finance_manager",
  reinstated: "finance_manager",
  custody_plan: "data_steward",
  pending_deal_decision: "deal_coordinator",
  pending_contract_review: "compliance_officer",
  queued_marketing_recheck: "campaign_orchestrator",
  window_expiry: "cron_manager",
})

// ── THE CUSTODY MATRIX (D14) — item by item ──────────────────────────────────────────────────────────────────────────────
//
// custodian: former_brokerage = stays with the brokerage that paid (it is the data controller / licensed supervisor);
//            agent = the person's own; both_parties = moves only with the brokerage's written release AND the person's request.
//
// OWNER RULING (2026-12-22, verbatim): "Agent keeps them" — the answer to "When an agent leaves, do their sphere partners and
// past clients go with them?", offered with the industry norm "the agent keeps their personal sphere and past clients; the
// brokerage keeps its leads and the professional bench". So the contacts the agent SOURCED (sphere_contacts — their sphere AND
// their own past clients: every contact_type a sourced contact can carry, lifetime_customer / buyer / seller / both, so past
// clients need no row of their own) and their sphere PARTNERS (sphere_partners) are custodian 'agent': no brokerage release is
// needed. The brokerage keeps brokerage_contacts, its leads and its professional partners. The limits that are LAW do not move:
// deal files and signatures, communications (TCPA / CAN-SPAM evidence) and marketing consent (given under the old brokerage's
// identity) stay; opt-outs TRAVEL with every moved person (copied, never dropped); the old brokerage keeps its own history row.
// What the person takes is exactly identity + relationship + opt-outs (exportSponsorOwnItems) — never a consent row, a
// communication or a deal document. Agent custody is HELD for them on departure, never handed to a successor
// (lib/agents/agent-deactivation.ts executeAgentDeactivation).
// cls: the transfer-rail class this item already carries (lib/kernel/brokerage-transfer.ts CHILD_TRANSFER_CLASSES).
// moved_by_this_module: always false — conversion moves the SEAT, never a record. A whole brokerage CRM is never copied.

export type SponsorCustodian = "former_brokerage" | "agent" | "both_parties"

export interface SponsorCustodyItem {
  /** Stable key — the export and the release request name items by it. */
  key: SponsorCustodyKey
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

export const SPONSOR_CUSTODY_KEYS = [
  "brokerage_contacts", "sphere_contacts", "deal_uploads", "communications", "authored_assets", "client_calendar", "personal_calendar",
  "own_profile", "connected_calendar", "qr_codes", "books", "connected_accounts", "pending_deals", "earned_commissions", "opt_outs",
  "sphere_partners", "professional_partners", "marketing_consent",
] as const
export type SponsorCustodyKey = (typeof SPONSOR_CUSTODY_KEYS)[number]

export const SPONSOR_CUSTODY_MATRIX: readonly SponsorCustodyItem[] = Object.freeze([
  { key: "brokerage_contacts", item: "Contacts the brokerage acquired (system-sourced leads, brokerage-assigned clients)", tables: ["contacts", "leads"], custodian: "former_brokerage", cls: "explicit_transfer",
    movesWhen: "never — the brokerage reassigns them to a successor agent (agent-deactivation); the departing seat keeps no access", retained: true, retention: "client relationship and consent evidence of the brokerage", moved_by_this_module: false },
  { key: "sphere_contacts", item: "Contacts the agent personally sourced — their sphere and their own past clients (contacts.source_agent_id; any contact type)", tables: ["contacts"], custodian: "agent", cls: "explicit_transfer",
    movesWhen: "the person's own (owner, 2026-12-22: \"Agent keeps them\") — no brokerage release; held for them on departure (never reassigned to a successor; a client with a deal in flight still moves with the deal) and downloadable by them during the window: identity, relationship and opt-outs only (opt-outs copied, never dropped) — never a consent record, a communication or a deal document; the new account records its own consent", retained: true, retention: "the brokerage keeps its own history row of the relationship", moved_by_this_module: false },
  { key: "deal_uploads", item: "Uploads tied to a client, listing or deal (documents, client documents)", tables: ["documents", "client_documents", "transaction_documents"], custodian: "former_brokerage", cls: "explicit_transfer",
    movesWhen: "only on an explicit, evidenced release (third-party PII and signatures)", retained: true, retention: "deal-file record retention binds the supervising brokerage", moved_by_this_module: false },
  { key: "communications", item: "Communications sent or received under the brokerage's identity", tables: ["communications", "email_sends", "messages"], custodian: "former_brokerage", cls: "historical_immutable",
    movesWhen: "never — they are TCPA / CAN-SPAM evidence of the brokerage's consent basis", retained: true, retention: "consent and messaging evidence", moved_by_this_module: false },
  { key: "authored_assets", item: "Marketing assets the agent authored with no brokerage branding and no client data", tables: ["marketing_assets"], custodian: "both_parties", cls: "follows_parent",
    movesWhen: "the person asks (a recorded release request) and the brokerage releases them (brand and rights check); brokerage-branded or client-bearing assets stay", retained: false, retention: null, moved_by_this_module: false },
  { key: "client_calendar", item: "Calendar: client appointments and deal deadlines", tables: ["calendar_events"], custodian: "former_brokerage", cls: "follows_parent",
    movesWhen: "they follow the client / deal (reassigned to the successor with the book)", retained: false, retention: null, moved_by_this_module: false },
  { key: "personal_calendar", item: "Calendar: the agent's own entries with no client, listing or deal attached", tables: ["calendar_events"], custodian: "agent", cls: "follows_parent",
    movesWhen: "the person's own — downloadable by them during the window (title, time, place; never attendees)", retained: false, retention: null, moved_by_this_module: false },
  { key: "own_profile", item: "The agent's own profile (name, contact details, license on record, bio)", tables: ["users", "agents"], custodian: "agent", cls: "follows_parent",
    movesWhen: "the person's own — downloadable by them during the window; it follows them to their new account", retained: false, retention: null, moved_by_this_module: false },
  { key: "connected_calendar", item: "Calendar: the agent's own connected calendar account", tables: ["platform_credentials"], custodian: "agent", cls: "not_transferable",
    movesWhen: "the account is the agent's; the old tenant's token is never re-scoped or exported — the download lists which accounts to reconnect fresh", retained: false, retention: null, moved_by_this_module: false },
  { key: "qr_codes", item: "Personal QR codes printed under the brokerage", tables: ["qr_codes"], custodian: "former_brokerage", cls: "follows_parent",
    movesWhen: "the code and its scan history stay; a destination redirect only where the brokerage authorizes it; the new account mints its own codes (a QR id is never reused across tenants)", retained: true, retention: "scan / lead attribution history", moved_by_this_module: false },
  { key: "books", item: "Generated books the agent authored", tables: ["book_projects"], custodian: "both_parties", cls: "follows_parent",
    movesWhen: "the person asks (a recorded release request) and the brokerage releases the manuscript (no brokerage brand, no client data); its landing page and captured leads stay", retained: false, retention: null, moved_by_this_module: false },
  { key: "connected_accounts", item: "Connected social / email / ad accounts", tables: ["platform_credentials"], custodian: "agent", cls: "not_transferable",
    movesWhen: "bearer tokens never cross tenants and are never exported — the download lists the accounts to reconnect; brokerage ad accounts stay with the brokerage", retained: false, retention: null, moved_by_this_module: false },
  { key: "pending_deals", item: "Pending deals (open transactions, listings under agreement)", tables: ["transactions", "listings"], custodian: "former_brokerage", cls: "explicit_transfer",
    movesWhen: "the brokerage stays the controller of record and the only tenant that can edit the contract; the brokerage names a successor or records that the departing agent continues on that one deal under its supervision (revocable); a closing record is never deleted", retained: true, retention: "the supervising broker's deal file", moved_by_this_module: false },
  { key: "earned_commissions", item: "Earned commissions", tables: ["commission_distributions", "agent_commissions"], custodian: "former_brokerage", cls: "not_transferable",
    movesWhen: "never — commission custody follows the executed agreements and the payout topology (lane 157F); a subscription or sponsor change never rewrites it", retained: true, retention: "financial records", moved_by_this_module: false },
  { key: "opt_outs", item: "Opt-outs and do-not-contact entries", tables: ["contact_suppression_list"], custodian: "former_brokerage", cls: "follows_parent",
    movesWhen: "copied (never moved) with every person who goes with the agent — each sourced contact and sphere partner in the download carries its own — so the new account is never more permissive", retained: true, retention: "the person's own request", moved_by_this_module: false },
  { key: "sphere_partners", item: "Sphere partners — the people the agent filed as their sphere (referral_partners of partner type 'sphere', agent_id = the agent)", tables: ["referral_partners"], custodian: "agent", cls: "explicit_transfer",
    movesWhen: "the person's own (owner, 2026-12-22: \"Agent keeps them\") — no brokerage release; held for them on departure (inactive, never reassigned) and downloadable by them during the window: identity, relationship and opt-outs only", retained: true, retention: "the brokerage keeps its own history row of the partner", moved_by_this_module: false },
  { key: "professional_partners", item: "Professional partners — lenders, inspectors, title, other agents (every referral_partners row of another partner type, whatever its agreement)", tables: ["referral_partners"], custodian: "former_brokerage", cls: "explicit_transfer",
    movesWhen: "never — the brokerage keeps its professional bench; the departing seat keeps no access", retained: true, retention: "the brokerage's partner and referral-fee records", moved_by_this_module: false },
  { key: "marketing_consent", item: "Marketing consent records (given under the brokerage's identity)", tables: ["contact_consent_events"], custodian: "former_brokerage", cls: "historical_immutable",
    movesWhen: "never — consent was given to the former brokerage; a person who goes with the agent arrives with no consent beyond what the new account records itself", retained: true, retention: "consent evidence of the brokerage", moved_by_this_module: false },
]) as readonly SponsorCustodyItem[]

/** PURE: what the offer says continues for the person vs what stays with the former brokerage. Derived from the matrix. */
function custodyStatementFromMatrix(matrix: readonly SponsorCustodyItem[] = SPONSOR_CUSTODY_MATRIX): { continues: string[]; needsPermission: string[]; staysWithBrokerage: string[] } {
  return {
    continues: matrix.filter((m) => m.custodian === "agent").map((m) => m.item),
    needsPermission: matrix.filter((m) => m.custodian === "both_parties").map((m) => m.item),
    staysWithBrokerage: matrix.filter((m) => m.custodian === "former_brokerage").map((m) => m.item),
  }
}

// ── SHAPES ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

interface SponsorPayer {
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

interface SponsorDependent {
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
  /** The license as the product RECORDS it (agents.license_*), or null where nothing is recorded. */
  licence: { number: string | null; state: string | null; expiry: string | null } | null
}

interface SponsorDependentGraph {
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
  /** What the brokerage's deal-decision deadline is — and is not. */
  controller_deadline_note: string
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
  /** Platform support's bell for an unplaced seat (default lib/notifications/platform-staff.ts notifyPlatformStaff) — wave 158. */
  notifyStaff?: (svc: Svc, n: Record<string, unknown>) => Promise<number>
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
  /** The joined tenant's agent record (default lib/kernel/users.ts createOrRepairUserDomainRecords). */
  domainRecords?: (p: Record<string, unknown>) => Promise<{ success: boolean; error?: string }>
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
function sponsorTermsDigest(terms: SponsorOfferTerms): string {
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
  verdict: "activate" | "wait" | "withdraw" | "expire" | "none"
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
 *   4 finance_manager  — otherwise ACTIVATE. An open deal role still held in the old tenant is handed to deal_coordinator +
 *                        compliance_officer as CONTROLLER WORK, a still-assigned book to data_steward — neither holds the person
 *                        (owner W157-12: "agent converts WHILE closing and commission remain under correct controller");
 *                        campaign_orchestrator is handed the queued sends to recheck in every verdict that has any.
 */
export function arbitrateSponsorConversion(f: ConversionArbitrationFacts): ConversionArbitration {
  const handoffs: ConversionArbitration["handoffs"] = []
  if (f.queuedSends > 0) handoffs.push({ manager: "campaign_orchestrator", why: `${f.queuedSends} queued send(s) under the old seat are re-judged at execution` })
  if (f.offerStatus !== "accepted" && f.offerStatus !== "offered") return { verdict: "none", winner: "finance_manager", reasons: [`offer is ${f.offerStatus}`], handoffs }
  if (f.sponsorLive) return { verdict: "withdraw", winner: "finance_manager", reasons: ["the sponsor's plan is live again — nothing changes for this seat"], handoffs }
  if (Date.parse(f.now) > Date.parse(f.windowEndsAt)) return { verdict: "expire", winner: "cron_manager", reasons: ["the conversion window closed"], handoffs }
  if (f.offerStatus === "offered") return { verdict: "none", winner: "finance_manager", reasons: ["the person has not accepted"], handoffs }
  if (Date.parse(f.now) < Date.parse(f.paidThroughAt)) return { verdict: "wait", winner: "finance_manager", reasons: [`the sponsor has paid for this seat through ${f.paidThroughAt}`], handoffs }
  // An open deal or a still-assigned book is WORK FOR THE CONTROLLER (the former brokerage), never a hold on the person: the deal,
  // its documents, CDA / escrow and commission stay where they are, and the brokerage decides successor vs supervised continuation.
  const reasons: string[] = ["accepted, paid-through passed, window open"]
  if (f.openDealRoles > 0) {
    reasons.push(`${f.openDealRoles} open deal role(s) stay with the former brokerage — controller work issued`)
    handoffs.push({ manager: "deal_coordinator", why: "name a successor, or record that the departing agent continues on that one deal under the brokerage's supervision" })
    handoffs.push({ manager: "compliance_officer", why: "review the pending contracts the departing agent was on" })
  }
  if (f.heldContacts > 0 || f.openLeads > 0) {
    reasons.push(`${f.heldContacts} contact(s) and ${f.openLeads} lead(s) stay with the former brokerage — reassignment work issued`)
    handoffs.push({ manager: "data_steward", why: "the brokerage reassigns or archives the book (D14); the departing seat keeps no access" })
  }
  return { verdict: "activate", winner: "finance_manager", reasons, handoffs }
}

// ── 1. THE PAYER OF RECORD ─────────────────────────────────────────────────────────────────────────────────────────────

async function resolveSponsorPayer(svc: Svc, brokerageId: string, trigger: SponsorConversionTrigger = "cancel_requested"): Promise<{ ok: true; payer: SponsorPayer } | { ok: false; error: string }> {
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

async function computeSponsorDependentGraph(svc: Svc, p: { payerBrokerageId: string; payerTier: string | null; scope: SponsorScope; actorUserId: string | null }): Promise<SponsorDependentGraph> {
  const out: SponsorDependentGraph = { ok: true, payerBrokerageId: p.payerBrokerageId, dependents: [], excluded: [] }
  const { data: users, error: uErr } = await svc.from("users")
    .select("id, email, first_name, last_name, user_type, team_id, status, deleted_at").eq("brokerage_id", p.payerBrokerageId).is("deleted_at", null)
  if (uErr) return { ...out, ok: false, error: `members read refused: ${uErr.message}` }
  const { data: agents, error: aErr } = await svc.from("agents").select("id, user_id, team_id, license_number, license_state, license_expiry, is_active").eq("brokerage_id", p.payerBrokerageId)
  if (aErr) return { ...out, ok: false, error: `agents read refused: ${aErr.message}` }
  const { data: teams, error: tErr } = await svc.from("teams").select("id, name, team_lead_id").eq("brokerage_id", p.payerBrokerageId).is("deleted_at", null)
  if (tErr) return { ...out, ok: false, error: `teams read refused: ${tErr.message}` }
  const agentByUser = new Map(((agents ?? []) as Array<Record<string, any>>).map((a) => [String(a.user_id), a]))
  const teamOf = (u: Record<string, any>) => (agentByUser.get(String(u.id))?.team_id ?? u.team_id ?? null) as string | null
  const producers: Array<Record<string, any>> = []
  for (const u of (users ?? []) as Array<Record<string, any>>) {
    const id = String(u.id)
    if (p.actorUserId && id === p.actorUserId) { out.excluded.push({ userId: id, why: "the payer's own actor" }); continue }
    // WHO THE PAYER SPONSORS — the ONE rule, sponsorSeatExclusion (end of this file): the payer's finance admins and, on a solo or
    // team plan, its account holder ARE the payer, never its dependent; a seat that is not a producer seat is not sponsored. The seat
    // ledger (lib/kernel/seat-usage.ts resolveSeatLedger) reads the same rule, so the conversion and the bill cannot disagree.
    const exclusion = sponsorSeatExclusion(u.user_type, p.payerTier)
    if (exclusion) { out.excluded.push({ userId: id, why: exclusion.why }); continue }
    if (u.status === "suspended" || u.status === "inactive") { out.excluded.push({ userId: id, why: `seat ${u.status}` }); continue }
    producers.push(u)
  }
  const inScope = producers.filter((u) => p.scope.kind === "tenant" ? true
    : p.scope.kind === "team" ? teamOf(u) === p.scope.teamId
    : String(u.id) === p.scope.userId)
  const licenceOf = (a: Record<string, any> | undefined) => (a && (a.license_number || a.license_state) ? { number: a.license_number ?? null, state: a.license_state ?? null, expiry: a.license_expiry ?? null } : null)
  const name = (u: Record<string, any>) => [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || String(u.email ?? "Agent")
  for (const u of inScope) {
    const a = agentByUser.get(String(u.id))
    out.dependents.push({ kind: "agent", subjectUserId: String(u.id), email: u.email ?? null, name: name(u), agentId: a?.id ?? null, teamId: teamOf(u), seatUserIds: [String(u.id)], licensed: !!(a?.license_number), licence: licenceOf(a) })
  }
  // TEAM offers only where the payer SPONSORS a team inside a larger tenant: a team-tier payer IS the team (its own cancellation).
  if (p.payerTier !== "team" && p.payerTier !== "solo_agent" && p.scope.kind !== "agent") {
    for (const t of (teams ?? []) as Array<{ id: string; name: string | null; team_lead_id: string | null }>) {
      if (p.scope.kind === "team" && t.id !== p.scope.teamId) continue
      const lead = t.team_lead_id ? inScope.find((u) => String(u.id) === t.team_lead_id) : undefined
      if (!lead) continue
      const seats = inScope.filter((u) => teamOf(u) === t.id).map((u) => String(u.id))
      if (!seats.includes(String(lead.id))) seats.unshift(String(lead.id))
      out.dependents.push({ kind: "team", subjectUserId: String(lead.id), email: lead.email ?? null, name: t.name ?? `${name(lead)}'s team`, agentId: agentByUser.get(String(lead.id))?.id ?? null, teamId: t.id, seatUserIds: seats, licensed: !!agentByUser.get(String(lead.id))?.license_number, licence: licenceOf(agentByUser.get(String(lead.id))) })
    }
  }
  return out
}

// ── 3. TERMS ───────────────────────────────────────────────────────────────────────────────────────────────────────────

interface TierRow { tier_name: string; display_name: string | null; max_agents: number | null; monthly_price_cents: number | null; annual_price_cents: number | null; setup_fee_cents: number | null; is_active: boolean | null }

/** PURE: the existing tier that seats this many producers (catalog caps; a team never lands on solo). */
function tierForDependent(kind: SponsorOfferKind, seats: number, catalog: TierRow[]): { tier: string; cap: number | null } | null {
  const start = kind === "team" ? 1 : 0
  for (const name of TIER_WALK.slice(start)) {
    const row = catalog.find((r) => r.tier_name === name && r.is_active !== false)
    if (!row) continue
    const cap = normalizeCatalogSeatLimit(row.max_agents)
    if (cap === null || seats <= cap) return { tier: name, cap }
  }
  return null
}

/** PURE: the license sentence comes FROM THE RECORD (agents.license_number / license_state / license_expiry). The product records no
 *  supervising-broker affiliation for a person outside a brokerage, so that half is said plainly as NOT checked here. */
function licenceNoteFromRecord(lic: SponsorDependent["licence"], formerName: string | null, now: string | null): string {
  if (!lic) return "Your license affiliation is not recorded here — confirm it with your broker before you practice under your own account."
  const id = [lic.state, lic.number].filter(Boolean).join(" ")
  const expired = lic.expiry && now && Date.parse(lic.expiry) < Date.parse(now)
  const exp = lic.expiry ? (expired ? ` — it is recorded as EXPIRED on ${fmtDate(lic.expiry)}; renew it before you practice` : ` (recorded expiry ${fmtDate(lic.expiry)})`) : ""
  return `License on record: ${id || "number not recorded"}${exp}. It was recorded while you were with ${formerName ?? "your brokerage"}; this account does not record or check which supervising broker holds it — confirm that with your broker.`
}

function buildSponsorOfferTerms(p: { payer: SponsorPayer; dependent: SponsorDependent; catalog: TierRow[]; paidThroughAt: string; now?: string | null }): SponsorOfferTerms | null {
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
    licence_note: licenceNoteFromRecord(p.dependent.licence, p.payer.payerName, p.now ?? null),
    controller_deadline_note: `If you are on open deals, your former brokerage keeps them and is reminded to decide who works each one within ${CONTROLLER_DECISION_DAYS} days of your start. That is a working default for the brokerage's staff (escalated to them if missed) — not a legal period, and it does not change your rights or your start date.`,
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

/** A pass-through to withActionLedger: returns the callback's OWN result (T) — or onReplay's, which is a T too — never a reshaped one
 *  (test:swallowed-refusal-census holds every `ledgered` declaration to `<T>(… () => Promise<T> …): Promise<T>`). */
async function ledgered<T extends { ok: boolean; error?: string }>(svc: Svc, ctx: { brokerageId: string; action: string; actor: { type: "user"; userId: string } | { type: "manager"; managerKey: ManagerKey } | { type: "system" }; subjectId: string; key: string; riskClass: "LOW_RISK_WRITE" | "FINANCIAL"; reasonCode: "SUBSCRIPTION_LIFECYCLE" | "HUMAN_REQUESTED"; detail: Record<string, unknown> }, run: () => Promise<T>, onReplay: (why: string) => T): Promise<T> {
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger<T>({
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

/** PURE: the cycle key of one generation. The paid period alone is NOT the cycle (a payer can cancel, reinstate and cancel again
 *  inside one period); the generation counts the reinstatements that closed earlier offers of that period. */
function sponsorCycleKey(subscriptionId: string, paidThrough: string, generation: number): string {
  return `${subscriptionId}:${new Date(Date.parse(paidThrough)).toISOString().slice(0, 10)}#${generation}`
}

/** The generation to issue in: the latest one for this payer + period, or the next one when a reinstatement withdrew the latest.
 *  A REPLAY of the same cancellation finds the same generation (and the ledger / unique key issue nothing); a NEW cancellation after
 *  a reinstatement finds the latest generation withdrawn by 'sponsor_reinstated' and opens the next. */
async function currentCycleGeneration(svc: Svc, payer: string, subscriptionId: string, paidThrough: string): Promise<{ ok: true; cycleKey: string; generation: number } | { ok: false; error: string }> {
  const base = sponsorCycleKey(subscriptionId, paidThrough, 0).replace(/#0$/, "")
  const { data, error } = await svc.from("sponsor_conversion_offers").select("cycle_key, status, holds").eq("brokerage_id", payer).eq("payer_subscription_id", subscriptionId)
  if (error) return { ok: false, error: `offers read refused: ${error.message}` }
  const rows = ((data ?? []) as Array<{ cycle_key: string; status: string; holds: Record<string, unknown> | null }>).filter((r) => r.cycle_key.startsWith(`${base}#`))
  if (!rows.length) return { ok: true, cycleKey: `${base}#1`, generation: 1 }
  const latest = Math.max(...rows.map((r) => Number(r.cycle_key.slice(base.length + 1)) || 1))
  const latestRows = rows.filter((r) => (Number(r.cycle_key.slice(base.length + 1)) || 1) === latest)
  const closedByReinstatement = latestRows.some((r) => r.status === "withdrawn" && r.holds?.reason === "sponsor_reinstated")
  const g = closedByReinstatement ? latest + 1 : latest
  return { ok: true, cycleKey: `${base}#${g}`, generation: g }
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
  if (cErr) return { ok: false, code: "catalog_unreadable", error: `plan catalog read refused: ${cErr.message}`, ...empty }
  const gen = await currentCycleGeneration(svc, payer.payerBrokerageId, payer.subscriptionId, paidThrough)
  if (!gen.ok) return { ok: false, code: "graph_unreadable", error: gen.error, ...empty }
  const cycleKey = gen.cycleKey
  const out: IssueSponsorOffersResult = { ok: true, cycleKey, ...empty }

  return ledgered<IssueSponsorOffersResult>(svc, {
    brokerageId: payer.payerBrokerageId, action: "sponsor_conversion.offers.issue",
    actor: input.actorUserId ? { type: "user", userId: input.actorUserId } : { type: "manager", managerKey: "finance_manager" },
    subjectId: payer.subscriptionId, key: `sponsor_conversion:issue:${payer.payerBrokerageId}:${cycleKey}:${input.scope?.kind ?? "tenant"}:${input.scope && input.scope.kind !== "tenant" ? (input.scope.kind === "team" ? input.scope.teamId : input.scope.userId) : "*"}`,
    riskClass: "LOW_RISK_WRITE", reasonCode: "SUBSCRIPTION_LIFECYCLE",
    detail: { trigger: input.trigger, cycle: cycleKey, paid_through_at: paidThrough, dependents: graph.dependents.length, excluded: graph.excluded.length, decided_by: "computeSponsorDependentGraph + catalog tiers" },
  }, async () => {
    const send = deps.sendEmail ?? (async (p: Record<string, unknown>) => (await import("@/lib/providers/dispatch")).dispatchEmail(p as never))
    const base = deps.siteUrl ? deps.siteUrl() : (await import("@/lib/platform/site-url")).siteUrl()
    for (const d of graph.dependents) {
      const terms = buildSponsorOfferTerms({ payer, dependent: d, catalog: (catalog ?? []) as TierRow[], paidThroughAt: paidThrough, now: iso(now) })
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
        // THE OFFER LINK (wave 159 round QZ, lane QM2): the signed, expiring link bound to this person and this offer opens the offer
        // OUTSIDE the tenant shell, so a person whose seat is switched off can still read and decide it. With no signing key the link
        // falls back to the in-app billing page, which needs a session (fail closed — nothing is reachable without one).
        const token = sponsorOfferLink({ id: offerId, subject_user_id: d.subjectUserId, status: "offered", window_ends_at: terms.window_ends_at }, now)
        const link = token ? `${base}${SPONSOR_OFFER_LINK_ROUTE}/${token}` : `${base}/dashboard/admin/billing?offer=${offerId}`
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
  /** own_plan (default) — their own subscription; join_other — an invitation ANOTHER tenant's admin issued through the existing
   *  invite rail (user_invitations), seated within THAT tenant's cap and paid by it. Joining their team's accepted plan is automatic. */
  choice?: "own_plan" | "join_other"
  invitationId?: string | null
  /** Where the agreement was given: the signed-in app (default) or the signed offer link (wave 159 round QZ, lane QM2). */
  channel?: "in_app" | "offer_link"
}
export interface SponsorDecisionResult {
  ok: boolean
  code?: "not_found" | "not_your_offer" | "not_open" | "expired" | "terms_changed" | "price_not_configured" | "custom_priced" | "already_covered" | "write_refused" | "invitation_invalid"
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

/** The invitation another tenant's ADMIN issued through the existing invite rail (lib/kernel/users.ts inviteTenantMember →
 *  user_invitations): pending, unexpired, addressed to this person's account email, from a tenant that is not the sponsor, issued by
 *  one of that tenant's operational admins, and that tenant's plan is current. Nothing of the former brokerage moves. */
async function verifyJoinInvitation(svc: Svc, offer: SponsorOfferRow, invitationId: string | null, now: Date): Promise<{ ok: true; invitationId: string; targetBrokerageId: string } | { ok: false; error: string }> {
  if (!invitationId || !UUID_RE.test(invitationId)) return { ok: false, error: "Choose the invitation you want to accept." }
  const { data: inv, error } = await svc.from("user_invitations").select("id, brokerage_id, email, status, expires_at, invited_by, user_type").eq("id", invitationId).maybeSingle()
  if (error) return { ok: false, error: `invitation read refused: ${error.message}` }
  const i = inv as { id: string; brokerage_id: string; email: string | null; status: string; expires_at: string | null; invited_by: string | null; user_type: string | null } | null
  const { data: me } = await svc.from("users").select("email").eq("id", offer.subject_user_id).maybeSingle()
  const email = String((me as { email?: string | null } | null)?.email ?? "").toLowerCase()
  if (!i || i.status !== "pending" || String(i.email ?? "").toLowerCase() !== email || !email) return { ok: false, error: "That invitation is not an open invitation addressed to you." }
  if (i.expires_at && Date.parse(i.expires_at) < now.getTime()) return { ok: false, error: "That invitation has expired — ask the brokerage to send a new one." }
  if (i.brokerage_id === offer.brokerage_id) return { ok: false, error: "That invitation is from your former brokerage." }
  if (!(PRODUCER_SEAT_ROLES as readonly string[]).includes(String(i.user_type ?? "agent"))) return { ok: false, error: "That invitation is not for a producing seat." }
  const { data: inviter } = await svc.from("users").select("brokerage_id, user_type").eq("id", i.invited_by ?? "").maybeSingle()
  const by = inviter as { brokerage_id?: string | null; user_type?: string | null } | null
  if (!by || by.brokerage_id !== i.brokerage_id || !TENANT_ADMIN_USER_TYPES.has(String(by.user_type ?? ""))) return { ok: false, error: "That invitation was not issued by an admin of the inviting brokerage." }
  const payer = await resolveSponsorPayer(svc, i.brokerage_id)
  if (!payer.ok || !(payer.payer.status === "active" || payer.payer.status === "trialing")) return { ok: false, error: "The inviting brokerage's plan is not current, so it cannot seat you right now." }
  return { ok: true, invitationId: i.id, targetBrokerageId: i.brokerage_id }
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
  let joinOther: { invitation_id: string; target_brokerage_id: string } | null = null
  if (input.decision === "accept" && !joinTeam && input.choice === "join_other") {
    const inv = await verifyJoinInvitation(svc, offer, input.invitationId ?? null, now)
    if (!inv.ok) return { ok: false, code: "invitation_invalid", error: inv.error, charges: 0 }
    joinOther = { invitation_id: inv.invitationId, target_brokerage_id: inv.targetBrokerageId }
  }
  if (input.decision === "accept" && !joinTeam && !joinOther) {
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
    user_id: input.actor.userId, at: iso(now), decision: input.decision, channel: input.channel === "offer_link" ? "offer_link" : "in_app",
    statement: (input.statement ?? (input.decision === "accept"
      ? (joinTeam ? "I agree to join my team's own plan on the effective date. My team's plan pays for my seat; nothing is charged to me."
        : joinOther ? "I accept the invitation to join the brokerage that invited me, on the effective date. That brokerage's plan pays for my seat; nothing is charged to me."
        : "I agree to continue on my own plan on the terms shown, starting on the effective date. I understand nothing is charged until I complete payment myself.")
      : "I decline to continue on my own plan.")).slice(0, 500),
    terms_digest: offer.terms_digest, billing_cycle: input.decision === "accept" && !joinTeam && !joinOther ? (input.billingCycle ?? "monthly") : null, join_team: joinTeam,
    choice: input.decision !== "accept" ? null : joinTeam ? "join_team" : joinOther ? "join_other" : "own_plan", join_other: joinOther,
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
  code?: "not_found" | "not_your_offer" | "not_accepted" | "withdrawn" | "expired" | "wait" | "already_paying" | "seat_gate" | "team_not_converted" | "membership_refused" | "tenant_refused" | "write_refused"
  error?: string
  arbitration?: ConversionArbitration
  /** The new tenant (agent / team conversion) or the team's converted tenant (a member joining it). */
  brokerageId?: string | null
  /** Stripe's hosted page — the person pays there; nothing is charged by this call. */
  checkoutUrl?: string | null
  /** Billing relationships this call opened: 1 for an own conversion, 0 for a member joining their team's / another tenant's plan. */
  billingRelationships: number
  /** Something that did NOT carry over although the seat moved (e.g. the profile copy was refused) — said, never hidden (157X1). */
  warnings?: string[]
  /** Controller work issued in the FORMER brokerage (tasks), never anything moved. */
  controllerWork?: { dealTasks: number; bookTasks: number; unwritten?: string[] }
  /** The former brokerage's seat-off (a departure) was lifted in the account the seat now sits in — wave 159 round QZ, lane QM2. */
  seatReactivated?: boolean
}

/**
 * WAVE 159 round QZ (lane QM2): THE FORMER BROKERAGE'S SEAT-OFF DOES NOT FOLLOW THE PERSON INTO THE ACCOUNT THEY NOW HOLD. A departure
 * (trigger sponsorship_removed — app/actions/agent-deactivation.ts issues this offer, then lib/agents/agent-deactivation.ts switches
 * the seat off with SEAT_OFF_STATUS) leaves users.status at the seat-off value, which sign-in reads before any tenant
 * (app/actions/auth.ts rejectIfSuspended): the person who just started their own plan could never open it. Lifted ONLY for that
 * trigger, only from the seat-off value, pinned to the account the seat now sits in (compare-and-set), counted; a refusal is SAID on
 * the result, never hidden. Any other trigger leaves the status exactly as it is.
 */
async function liftDepartureSeatOff(svc: Svc, offer: SponsorOfferRow, seatBrokerageId: string, now: Date): Promise<{ lifted: boolean; warning: string | null }> {
  if (offer.trigger !== "sponsorship_removed") return { lifted: false, warning: null }
  const { data, error } = await svc.from("users").update({ status: "active", updated_at: iso(now) })
    .eq("id", offer.subject_user_id).eq("brokerage_id", seatBrokerageId).eq("status", SEAT_OFF_STATUS).select("id")
  if (error) return { lifted: false, warning: `Your sign-in could not be switched back on (${error.message}) — contact support before you sign in.` }
  return { lifted: (data ?? []).length === 1, warning: null }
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
    // Only the BROKERAGE's contacts are reassignment work for the controller. The ones the agent sourced are the agent's own
    // (owner, 2026-12-22, "Agent keeps them" — SPONSOR_CUSTODY_MATRIX sphere_contacts): held for them, never handed to a successor.
    const { data: c, error: cErr } = await svc.from("contacts").select("id, source_agent_id").eq("brokerage_id", sponsor).eq("agent_id", agentId).is("deleted_at", null)
    if (cErr) return { openDealRoles, heldContacts, openLeads, queuedSends: 0, error: `contacts read refused: ${cErr.message}` }
    heldContacts = ((c ?? []) as Array<{ source_agent_id: string | null }>).filter((x) => classifyContactOwnership(x, { agentId, userId }) === "system_acquired").length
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
  const paying = await alreadyPaying(svc, offer.subject_user_id, offer.brokerage_id)
  if (paying) return { ok: false, code: paying.includes("refused") ? "write_refused" : "already_paying", error: paying, arbitration, billingRelationships: 0 }

  return ledgered<ActivateSponsorConversionResult>(svc, {
    brokerageId: offer.brokerage_id, action: "sponsor_conversion.seat.activate", actor: { type: "user", userId: input.actor.userId },
    subjectId: offer.id, key: `sponsor_conversion:activate:${offer.id}`, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED",
    detail: { tier: offer.offered_tier, kind: offer.subject_kind, consent_digest: (offer.consent as { terms_digest?: string } | null)?.terms_digest ?? null, arbitration },
  }, async () => {
    // (0) DECIDE THE PATH BEFORE ANYTHING MOVES: a member whose seat sits on their team's accepted plan JOINS that tenant (the team
    //     pays — no relationship for the member); its refusals (team not started, no free seat) leave the seat exactly where it is.
    let join: { brokerageId: string; invitationId?: string } | null = null
    const other = (offer.consent as { join_other?: { invitation_id: string; target_brokerage_id: string } | null } | null)?.join_other ?? null
    if (other) {
      // JOIN ANOTHER TENANT — the invitation is re-verified NOW (it may have been revoked) and THAT tenant's real seat cap decides.
      const inv = await verifyJoinInvitation(svc, offer, other.invitation_id, now)
      if (!inv.ok || inv.targetBrokerageId !== other.target_brokerage_id) return { ok: false, code: "membership_refused", error: inv.ok ? "The invitation changed — choose again." : inv.error, billingRelationships: 0 }
      const gate = deps.seatGate ?? (async (s: Svc, b: string, role: string, o?: { subjectUserId?: string | null }) => (await import("@/lib/kernel/seat-usage")).seatGate(s, b, role, o as never))
      const g = await gate(svc, inv.targetBrokerageId, "agent", { subjectUserId: offer.subject_user_id })
      if (!g.allowed) return { ok: false, code: "seat_gate", error: g.message ?? `the inviting brokerage's plan has no free seat (${g.reason})`, billingRelationships: 0 }
      join = { brokerageId: inv.targetBrokerageId, invitationId: inv.invitationId }
    }
    if (!join && offer.subject_kind === "agent" && offer.team_id) {
      const { data: teamOffer, error: tErr } = await svc.from("sponsor_conversion_offers").select("id, status, converted_brokerage_id, terms")
        .eq("brokerage_id", offer.brokerage_id).eq("cycle_key", offer.cycle_key).eq("subject_kind", "team").eq("team_id", offer.team_id).in("status", ["accepted", "converted"]).limit(1)
      if (tErr) return { ok: false, code: "write_refused", error: `team offer read refused: ${tErr.message}`, billingRelationships: 0 }
      const teamOfferRow = ((teamOffer ?? []) as SponsorOfferRow[])[0]
      if (teamOfferRow && (teamOfferRow.terms?.seat_user_ids ?? []).includes(offer.subject_user_id)) {
        if (teamOfferRow.status !== "converted" || !teamOfferRow.converted_brokerage_id) return { ok: false, code: "team_not_converted", error: "Your team lead accepted the team plan but has not started it yet — you will join it once they do.", billingRelationships: 0 }
        const gate = deps.seatGate ?? (async (s: Svc, b: string, role: string, o?: { subjectUserId?: string | null }) => (await import("@/lib/kernel/seat-usage")).seatGate(s, b, role, o as never))
        const g = await gate(svc, teamOfferRow.converted_brokerage_id, "agent", { subjectUserId: offer.subject_user_id })
        if (!g.allowed) return { ok: false, code: "seat_gate", error: g.message ?? `the team's plan has no free seat (${g.reason})`, billingRelationships: 0 }
        join = { brokerageId: teamOfferRow.converted_brokerage_id }
      }
    }

    // (a) THE OLD AUTHORITY ENDS NOW: the seat leaves the sponsor (CAS on the sponsor id), its sponsor memberships are revoked and
    //     its queue is rechecked. Records stay where they are (D14).
    const { data: detached, error: dErr } = await svc.from("users").update({ brokerage_id: null, team_id: null, updated_at: iso(now) })
      .eq("id", offer.subject_user_id).eq("brokerage_id", offer.brokerage_id).select("id")
    if (dErr) return { ok: false, code: "membership_refused", error: `the seat could not leave the former brokerage: ${dErr.message}`, billingRelationships: 0 }
    if ((detached ?? []).length !== 1) return { ok: false, code: "membership_refused", error: "the seat is no longer in the former brokerage", billingRelationships: 0 }
    // (a1) THE FORMER BROKERAGE KEEPS ITS AGENT ROW where its history is (W157-34): its deals, waterfall lines, earnings records,
    //      team route and settlement graph all key on agents.id INSIDE that brokerage, so the row is NOT moved out from under them.
    //      agents.user_id is UNIQUE, so the row is UNLINKED from the person (user_id null, inactive) and the person gets a NEW agents
    //      row in their new tenant; who the row was is kept as the departure snapshot on this offer (agentOfRecordIdentity reads it).
    // PUT THE SEAT BACK (every failure path below): the seat returns to the former brokerage (CAS on brokerage_id null) and, when it
    // was unlinked, its agent row is re-linked. Each write's refusal AND each write that matched nothing is READ (157X1, CLAUDE.md §3):
    // null = back in place; otherwise the words a person needs, because the seat is then in NO account until support restores it.
    const putSeatBack = async (relinkAgentId: string | null): Promise<string | null> => {
      const problems: string[] = []
      const { data: seatBack, error: seatBackErr } = await svc.from("users").update({ brokerage_id: offer.brokerage_id, updated_at: iso(now) }).eq("id", offer.subject_user_id).is("brokerage_id", null).select("id")
      if (seatBackErr || (seatBack ?? []).length !== 1) problems.push(`the seat was not returned to the former brokerage (${seatBackErr?.message ?? "matched no row"})`)
      if (relinkAgentId) {
        const { data: agentBack, error: agentBackErr } = await svc.from("agents").update({ user_id: offer.subject_user_id, is_active: true }).eq("id", relinkAgentId).eq("brokerage_id", offer.brokerage_id).is("user_id", null).select("id")
        if (agentBackErr || (agentBack ?? []).length !== 1) problems.push(`the former brokerage's agent record was not re-linked (${agentBackErr?.message ?? "matched no row"})`)
      }
      return problems.length ? `${problems.join("; ")} — nothing was charged, but your seat is not in any account right now: contact support with offer ${offer.id} to restore it` : null
    }
    // W157 §9 #14 (wave 158, lane 158A): when the seat could NOT be put back the person sits in no account. That is never left
    // silent: the offer carries the NAMED reconcile state (holds.reconcile.state = "seat_unplaced_reconcile_required", with what
    // failed), the former brokerage's admins (finance_manager touch) and platform support are told, and the words say so.
    const undone = async (msg: string, back: string | null): Promise<string> => {
      if (!back) return msg
      const { data: marked, error: markErr } = await svc.from("sponsor_conversion_offers")
        .update({ holds: { ...(offer.holds ?? {}), reconcile: { state: SPONSOR_SEAT_RECONCILE_STATE, at: iso(now), failure: msg.slice(0, 300), problems: back.slice(0, 600) } }, updated_at: iso(now) })
        .eq("id", offer.id).select("id")
      const recorded = !markErr && (marked ?? []).length === 1
      const told = await notifyPayer(svc, deps, offer.brokerage_id, "seat_reconcile", `A person's conversion failed and their seat could not be put back — they are in no account until it is restored (offer ${offer.id}). ${back}`, offer.id)
      let staffTold = 0
      try {
        const notify = deps.notifyStaff ?? (async (client: Svc, n: Record<string, unknown>) => (await import("@/lib/notifications/platform-staff")).notifyPlatformStaff(client as never, n as never))
        staffTold = await notify(svc, { type: "sponsor_conversion_seat_reconcile", title: "Seat unplaced — reconcile required", body: `Offer ${offer.id}: ${back}`, entityType: "sponsor_conversion_offer", entityId: offer.id, priority: "high" })
      } catch (e) { console.warn("[sponsor-conversion] platform staff not told of the unplaced seat:", (e as Error)?.message) }
      return `${msg}. ALSO: ${back}${recorded ? ` — recorded as "seat unplaced, reconcile required"; ${told} former-brokerage admin(s) and ${staffTold} platform support member(s) were told` : ` — the reconcile state could not be recorded (${markErr?.message ?? "matched no row"})`}`
    }
    const { data: oldA, error: oaErr } = await svc.from("agents").select("id, team_id, license_number, license_state, license_expiry, bio, languages, specializations, years_experience, phone_mobile, photo_url")
      .eq("user_id", offer.subject_user_id).eq("brokerage_id", offer.brokerage_id).limit(1)
    if (oaErr) return { ok: false, code: "membership_refused", error: await undone(`the former brokerage's agent record could not be read: ${oaErr.message}`, await putSeatBack(null)), billingRelationships: 0 }
    const oldAgent = ((oldA ?? []) as Array<Record<string, any>>)[0] ?? null
    const { data: whoNow } = await svc.from("users").select("email, first_name, last_name").eq("id", offer.subject_user_id).maybeSingle()
    const wn = (whoNow ?? {}) as { email?: string | null; first_name?: string | null; last_name?: string | null }
    const departure = {
      agent_id: oldAgent?.id ?? null, user_id: offer.subject_user_id, team_id: oldAgent?.team_id ?? null, departed_at: iso(now),
      display_name: [wn.first_name, wn.last_name].filter(Boolean).join(" ").trim() || String(wn.email ?? "") || null, email: wn.email ?? null,
    }
    if (oldAgent) {
      const { data: un, error: unErr } = await svc.from("agents").update({ user_id: null, is_active: false })
        .eq("id", oldAgent.id).eq("brokerage_id", offer.brokerage_id).eq("user_id", offer.subject_user_id).select("id")
      if (unErr || (un ?? []).length !== 1) {
        return { ok: false, code: "membership_refused", error: await undone(`the former brokerage's agent record could not be kept in place: ${unErr?.message ?? "matched no row"}`, await putSeatBack(null)), billingRelationships: 0 }
      }
    }
    const restore = async (): Promise<string | null> => putSeatBack(oldAgent?.id ?? null)
    /** The person's OWN profile facts follow them onto their new agent row (custody: own_profile → agent). The seat has moved by
     *  then, so a refused copy does not undo the move — it is SAID (a warning on the result), never reported as carried. */
    const warnings: string[] = []
    const carryProfile = async (brokerageId: string) => {
      const portable = oldAgent ? Object.fromEntries(["license_number", "license_state", "license_expiry", "bio", "languages", "specializations", "years_experience", "phone_mobile", "photo_url"].filter((k) => oldAgent[k] !== undefined && oldAgent[k] !== null).map((k) => [k, oldAgent[k]])) : {}
      const { data: carried, error: carryErr } = await svc.from("agents").update({ ...portable, is_active: true }).eq("user_id", offer.subject_user_id).eq("brokerage_id", brokerageId).select("id")
      if (carryErr || (carried ?? []).length === 0) {
        const why = carryErr?.message ?? "no agent record in the new account yet"
        console.warn(`[sponsor-conversion] profile not carried for ${offer.subject_user_id}: ${why}`)
        warnings.push(`Your profile details (license, bio, languages …) were not copied to your new account (${why}) — re-enter them in Settings → Profile.`)
      }
    }
    const { revokeScopeMemberships } = await import("@/lib/kernel/tenant-creation")
    const rev = await revokeScopeMemberships(svc, { brokerageId: offer.brokerage_id, userId: offer.subject_user_id, actorUserId: input.actor.userId, scopes: ["tenant", "location", "team"], evidence: { reason: "sponsor_conversion", offer_id: offer.id } })
    if (!rev.ok) console.warn("[sponsor-conversion] sponsor memberships not revoked:", rev.error)
    // THE OLD ROSTER MEMBERSHIP ENDS TOO (wave 159 round QZ, lane QM2 — QZ11: "brokerage-to-brokerage moves mark the old membership
    // inactive"). The former brokerage's team_members rows for the agent profile left behind stayed ACTIVE, so every roster reader
    // (the old team lead's voice board, the lead-desk bell, the approval authority, a staff grant's reach) still counted a person
    // who had left. Ended the way removeTeamMember ends one (is_active false, effective_to today — the split terms stay as history),
    // pinned to the former tenant, counted. The person has already moved: a refused end is SAID on the result, never undone silently.
    if (oldAgent) {
      const { data: ended, error: endErr } = await svc.from("team_members").update({ is_active: false, effective_to: iso(now).slice(0, 10) })
        .eq("brokerage_id", offer.brokerage_id).eq("agent_id", oldAgent.id).eq("is_active", true).select("id")
      if (endErr) {
        console.warn("[sponsor-conversion] former team roster not ended:", endErr.message)
        warnings.push(`Your team membership at your former brokerage could not be closed (${endErr.message}) — its admin has to end it under Team → Members.`)
      } else if ((ended ?? []).length) console.info(`[sponsor-conversion] ended ${(ended ?? []).length} former team roster row(s) for ${offer.subject_user_id}`)
    }
    const recheck = deps.membershipRecheck ?? (async (s: Svc, p: { event: string; brokerageId: string; entityType: string; entityId: string; metadata?: Record<string, unknown> | null }) => (await import("@/lib/kernel/authority-reactions")).reactToMembershipChange(s, p))
    await recheck(svc, { event: "sponsor_conversion.seat_left", brokerageId: offer.brokerage_id, entityType: "user", entityId: offer.subject_user_id, metadata: { offerId: offer.id } })
      .catch((e: unknown) => console.warn("[sponsor-conversion] queue recheck failed (dispatch's billing gate still refuses):", (e as Error)?.message))

    // (a2) CONTROLLER WORK in the former brokerage for whatever the departing seat still held there (it stays there).
    const work = await issueControllerWork(svc, deps, offer, facts, now, oldAgent?.id ?? null)

    // (b) JOIN the team's converted tenant / the inviting tenant through the canonical movers.
    if (join) {
      const move = deps.assignUserToBrokerage ?? (async (p: { userId: string; brokerageId: string; callerUserId: string }) => (await import("@/lib/kernel/users")).assignUserToBrokerage(p))
      const m = await move({ userId: offer.subject_user_id, brokerageId: join.brokerageId, callerUserId: input.actor.userId })
      if (!m.success) return { ok: false, code: "membership_refused", error: await undone(m.error ?? "the seat could not join the team's account", await restore()), billingRelationships: 0 }
      // A NEW agents row in the joined tenant (the former brokerage's row stayed with its history).
      const { data: tb } = await svc.from("brokerages").select("plan_tier").eq("id", join.brokerageId).maybeSingle()
      const { data: ut } = await svc.from("users").select("user_type").eq("id", offer.subject_user_id).maybeSingle()
      const domain = deps.domainRecords ?? (async (p: Record<string, unknown>) => (await import("@/lib/kernel/users")).createOrRepairUserDomainRecords(p as never))
      const dr = await domain({ userId: offer.subject_user_id, email: departure.email, userType: String((ut as { user_type?: string | null } | null)?.user_type ?? "agent"), brokerageId: join.brokerageId, teamId: null, tier: String((tb as { plan_tier?: string | null } | null)?.plan_tier ?? "brokerage"), callerUserId: input.actor.userId })
      if (!dr.success) console.warn("[sponsor-conversion] the joined tenant's agent record was not created:", dr.error)
      await carryProfile(join.brokerageId)
      if (join.invitationId) {
        const { error: invErr } = await svc.from("user_invitations").update({ status: "accepted", accepted_at: iso(now), accepted_user_id: offer.subject_user_id, updated_at: iso(now) })
          .eq("id", join.invitationId).eq("status", "pending").select("id")
        if (invErr) console.warn("[sponsor-conversion] invitation not marked accepted:", invErr.message)
      }
      const { data: newTeam } = join.invitationId ? { data: [] } : await svc.from("teams").select("id").eq("brokerage_id", join.brokerageId).limit(1)
      const newTeamId = ((newTeam ?? []) as Array<{ id: string }>)[0]?.id ?? null
      if (newTeamId) {
        const toTeam = deps.assignUserToTeam ?? (async (p: { userId: string; teamId: string; brokerageId: string; callerUserId: string }) => (await import("@/lib/kernel/users")).assignUserToTeam(p))
        const tm = await toTeam({ userId: offer.subject_user_id, teamId: newTeamId, brokerageId: join.brokerageId, callerUserId: input.actor.userId })
        if (!tm.success) console.warn("[sponsor-conversion] joined the team's account but not its team row:", tm.error)
      }
      const { data: done, error: cErr } = await svc.from("sponsor_conversion_offers").update({ status: "converted", converted_brokerage_id: join.brokerageId, converted_subscription_id: null, holds: { departure }, updated_at: iso(now) })
        .eq("id", offer.id).eq("status", "accepted").select("id")
      if (cErr || (done ?? []).length !== 1) return { ok: false, code: "write_refused", error: `conversion record refused: ${cErr?.message ?? "matched no row"}`, billingRelationships: 0 }
      const seatOn = await liftDepartureSeatOff(svc, offer, join.brokerageId, now)
      if (seatOn.warning) warnings.push(seatOn.warning)
      return { ok: true, brokerageId: join.brokerageId, checkoutUrl: null, arbitration, billingRelationships: 0, controllerWork: work, seatReactivated: seatOn.lifted, ...(warnings.length ? { warnings } : {}) }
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
      return { ok: false, code: "tenant_refused", error: await undone(created.error ?? "your new account could not be created", await restore()), billingRelationships: 0 }
    }
    // The person's NEW agent row (createTenantCore's domain records) carries their own profile facts and is active.
    await carryProfile(created.brokerageId)
    const { data: done, error: cErr } = await svc.from("sponsor_conversion_offers").update({ status: "converted", converted_brokerage_id: created.brokerageId, converted_subscription_id: created.subscriptionId ?? null, holds: { departure }, updated_at: iso(now) })
      .eq("id", offer.id).eq("status", "accepted").select("id")
    if (cErr || (done ?? []).length !== 1) return { ok: false, code: "write_refused", error: `conversion record refused: ${cErr?.message ?? "matched no row"}`, brokerageId: created.brokerageId, billingRelationships: created.subscriptionId ? 1 : 0 }
    await notifyPayer(svc, deps, offer.brokerage_id, "converted", `A ${offer.subject_kind} you sponsored started their own plan. Their records you control stay with you; their billing is private to them.`, offer.id)
    const seatOn = await liftDepartureSeatOff(svc, offer, created.brokerageId, now)
    if (seatOn.warning) warnings.push(seatOn.warning)
    return { ok: true, brokerageId: created.brokerageId, checkoutUrl: created.checkoutUrl ?? null, arbitration, billingRelationships: created.subscriptionId ? 1 : 0, controllerWork: work, seatReactivated: seatOn.lifted, ...(warnings.length ? { warnings } : {}) }
  }, (why) => ({ ok: false, code: "write_refused", error: `this activation was already recorded (${why})`, billingRelationships: 0 }))
}

// ── 6b. THE OFFER LINK — the person's own door WITHOUT a seat (wave 159 round QZ, lane QM2) ───────────────────────────────
//
// Integrator ruling on the 157E open item: "only active memberships or seats have access" governs the TENANT's data, and a departing
// agent's own-plan offer is not tenant data. A person whose seat was switched off cannot sign in (app/actions/auth.ts
// rejectIfSuspended), so the offer reaches them as a SIGNED LINK — the one purpose-token mechanism (lib/security/secret-crypto.ts
// signPurposeToken / verifyPurposeToken, purpose SPONSOR_OFFER_LINK_PURPOSE), nothing new built:
//   · bound to the person's user id, the offer id and the offer's STATE when it was minted ('offered' → decide; 'accepted' → start);
//   · expiring at the offer's own window end (never past the purpose's ceiling);
//   · SINGLE USE PER STEP without a token store: using it moves the offer out of the state it names, so the same link presented
//     again is refused ("already used"); the accept step mints the 'accepted' link that starts the plan, and starting retires it;
//   · its doors (app/actions/sponsor-conversion.ts …ByLinkAction, landing app/own-plan/[token]/page.tsx — outside the tenant shell)
//     read ONE row, the offer, and return a projection of its terms: no id, no roster, no record of the former brokerage. The
//     decision and the start run the SAME kernel functions as the signed-in doors (respondToSponsorConversionOffer /
//     activateSponsorConversion), with the link's user as the actor and no tenant.
// A link is not a session: it opens no tenant surface, and the seat stays switched off until the person's own account exists.

/** The landing route, outside the tenant shell (app/own-plan/[token]/page.tsx; public by name in app/constants/auth.ts). */
export const SPONSOR_OFFER_LINK_ROUTE = "/own-plan"
export type SponsorOfferLinkState = "offered" | "accepted"
export interface SponsorOfferLinkClaims { userId: string; offerId: string; state: SponsorOfferLinkState }

/** Mint the offer link for the offer's CURRENT state. null = the offer is in no state a link can act in, its window has closed, or
 *  no signing key is configured (the caller then falls back to a door that needs a session — fail closed). Not exported: both
 *  minting moments (issuance, acceptance) are in this file. */
function sponsorOfferLink(offer: Pick<SponsorOfferRow, "id" | "subject_user_id" | "status" | "window_ends_at">, now: Date = new Date()): string | null {
  if (offer.status !== "offered" && offer.status !== "accepted") return null
  if (!UUID_RE.test(offer.id ?? "") || !UUID_RE.test(offer.subject_user_id ?? "")) return null
  const ttlSeconds = Math.floor((Date.parse(offer.window_ends_at) - now.getTime()) / 1000)
  if (!(ttlSeconds > 0)) return null
  return signPurposeToken(SPONSOR_OFFER_LINK_PURPOSE, { u: offer.subject_user_id, o: offer.id, s: offer.status }, { ttlSeconds, now: now.getTime() })
}

/** Verify an offer link: its claims, or null when it is forged, tampered, minted for another purpose, expired or malformed. */
export function verifySponsorOfferLink(token: string | null | undefined, now: Date = new Date()): SponsorOfferLinkClaims | null {
  const c = verifyPurposeToken(SPONSOR_OFFER_LINK_PURPOSE, token, { now: now.getTime() })
  if (!c) return null
  if (!UUID_RE.test(c.u ?? "") || !UUID_RE.test(c.o ?? "") || (c.s !== "offered" && c.s !== "accepted")) return null
  return { userId: c.u, offerId: c.o, state: c.s }
}

export type SponsorOfferLinkRefusal = "link_invalid" | "link_used" | "not_your_offer" | "not_found" | "read_refused"

/** What the landing page may show: the terms the person agrees to, and nothing of the tenant (no id, no roster, no record). */
export interface SponsorOfferLinkTerms {
  state: SponsorOfferLinkState
  kind: SponsorOfferKind
  sponsorName: string | null
  subjectName: string
  tierLabel: string
  price: { configured: boolean; customPriced: boolean; monthlyCents: number | null; annualCents: number | null; setupFeeCents: number | null }
  startsAt: string
  windowEndsAt: string
  chargeStatement: string
  continues: string[]
  staysWithBrokerage: string[]
  licenceNote: string | null
  termsDigest: string
  /** 'accepted' links: the own plan can start now (the paid-through date has passed and the window is open). */
  canStart: boolean
}
export interface SponsorOfferLinkView { ok: boolean; code?: SponsorOfferLinkRefusal; error?: string; status?: SponsorOfferStatus; terms?: SponsorOfferLinkTerms }

async function openOfferLink(svc: Svc, token: string | null | undefined, now: Date): Promise<{ ok: true; link: SponsorOfferLinkClaims; offer: SponsorOfferRow } | { ok: false; code: SponsorOfferLinkRefusal; error: string; status?: SponsorOfferStatus }> {
  const link = verifySponsorOfferLink(token, now)
  if (!link) return { ok: false, code: "link_invalid", error: "This link has expired or is not valid." }
  const { row, error } = await readOffer(svc, link.offerId)
  if (error) return { ok: false, code: "read_refused", error: `the offer could not be read: ${error}` }
  if (!row) return { ok: false, code: "not_found", error: "That offer no longer exists." }
  if (row.subject_user_id !== link.userId) return { ok: false, code: "not_your_offer", error: "This link is addressed to someone else." }
  // SINGLE USE PER STEP: the link names the state it was minted in; once the offer has left it, the link is spent.
  if (row.status !== link.state) return { ok: false, code: "link_used", error: `This link was already used — the offer is ${row.status}.`, status: row.status }
  return { ok: true, link, offer: row }
}

/** The landing page's ONE read: the offer the link names, as a projection of its terms. */
export async function readSponsorOfferByLink(svc: Svc, token: string, deps: SponsorConversionDeps = {}): Promise<SponsorOfferLinkView> {
  const now = (deps.now ?? (() => new Date()))()
  const opened = await openOfferLink(svc, token, now)
  if (!opened.ok) return { ok: false, code: opened.code, error: opened.error, ...(opened.status ? { status: opened.status } : {}) }
  const { offer, link } = opened
  const t = offer.terms
  return {
    ok: true, status: offer.status,
    terms: {
      state: link.state, kind: offer.subject_kind, sponsorName: t.sponsor?.name ?? null, subjectName: t.subject_name, tierLabel: t.tier_label,
      price: { configured: !!t.price?.configured, customPriced: !!t.price?.custom_priced, monthlyCents: t.price?.monthly_cents ?? null, annualCents: t.price?.annual_cents ?? null, setupFeeCents: t.price?.setup_fee_cents ?? null },
      startsAt: offer.paid_through_at, windowEndsAt: offer.window_ends_at, chargeStatement: t.charge_statement,
      continues: [...(t.continues ?? [])], staysWithBrokerage: [...(t.stays_with_brokerage ?? [])], licenceNote: t.licence_note ?? null,
      termsDigest: offer.terms_digest,
      canStart: link.state === "accepted" && now.getTime() >= Date.parse(offer.paid_through_at) && now.getTime() <= Date.parse(offer.window_ends_at),
    },
  }
}

export interface SponsorOfferLinkDecision { ok: boolean; code?: SponsorOfferLinkRefusal | SponsorDecisionResult["code"]; error?: string; status?: SponsorOfferStatus; nextLink?: string | null; emailed?: boolean; charges: 0 }

/** Accept or decline THROUGH THE LINK: the same decision door as the signed-in card, the link's user as the actor, no tenant. An
 *  acceptance mints the 'accepted' link (the one that starts the plan on its date) and e-mails it to the person's own address. */
export async function respondToSponsorOfferByLink(svc: Svc, input: { token: string; decision: "accept" | "decline"; termsDigest?: string | null; billingCycle?: "monthly" | "annual" }, deps: SponsorConversionDeps = {}): Promise<SponsorOfferLinkDecision> {
  const now = (deps.now ?? (() => new Date()))()
  const opened = await openOfferLink(svc, input.token, now)
  if (!opened.ok) return { ok: false, code: opened.code, error: opened.error, ...(opened.status ? { status: opened.status } : {}), charges: 0 }
  if (opened.link.state !== "offered") return { ok: false, code: "link_used", error: "This link starts your plan — the offer was already decided.", status: opened.offer.status, charges: 0 }
  const r = await respondToSponsorConversionOffer(svc, {
    offerId: opened.offer.id, actor: { userId: opened.link.userId, brokerageId: null }, decision: input.decision === "accept" ? "accept" : "decline",
    termsDigest: input.termsDigest ?? null, billingCycle: input.billingCycle === "annual" ? "annual" : "monthly", choice: "own_plan", channel: "offer_link",
  }, { ...deps, now: () => now })
  if (!r.ok || r.status !== "accepted") return { ok: r.ok, code: r.code, error: r.error, status: r.status, nextLink: null, charges: 0 }
  const nextLink = sponsorOfferLink({ ...opened.offer, status: "accepted" }, now)
  let emailed = false
  if (nextLink) {
    const { data: me, error: meErr } = await svc.from("users").select("email").eq("id", opened.offer.subject_user_id).maybeSingle()
    const to = meErr ? "" : String((me as { email?: string | null } | null)?.email ?? "")
    if (to) {
      const send = deps.sendEmail ?? (async (p: Record<string, unknown>) => (await import("@/lib/providers/dispatch")).dispatchEmail(p as never))
      const base = deps.siteUrl ? deps.siteUrl() : (await import("@/lib/platform/site-url")).siteUrl()
      const link = `${base}${SPONSOR_OFFER_LINK_ROUTE}/${nextLink}`
      const body = `You accepted the ${opened.offer.terms.tier_label} plan. It starts on ${fmtDate(opened.offer.paid_through_at)} — open this link on or after that date (and before ${fmtDate(opened.offer.window_ends_at)}) to start it. Nothing is charged until you pay on the checkout page.`
      const sent = await send({
        brokerageId: opened.offer.brokerage_id, to, subject: "Start your own plan", text: `${body}\n\nStart your plan: ${link}`, html: `<p>${body}</p><p><a href="${link}">Start your plan</a></p>`,
        systemSource: "billing_lifecycle", channelPurpose: "transactional",
        ledger: { subject: { type: "sponsor_conversion_offer", id: opened.offer.id }, reasonCode: "COMPLIANCE_NOTICE", reasonDetail: "sponsor conversion start link", cycle: `sponsor_offer_start:${opened.offer.id}` },
      }).catch((e: unknown) => ({ success: false, error: (e as Error)?.message }))
      emailed = !!sent.success
    }
  }
  return { ok: true, status: "accepted", nextLink, emailed, charges: 0 }
}

export interface SponsorOfferLinkStart { ok: boolean; code?: SponsorOfferLinkRefusal | ActivateSponsorConversionResult["code"]; error?: string; checkoutUrl?: string | null; started?: boolean; warnings?: string[] }

/** Start the own plan THROUGH THE ('accepted') LINK: the same activation door as the signed-in card. Returns only what the person
 *  needs next — the checkout page, or the words of a refusal — never the arbitration, the controller work or a record count. */
export async function startSponsorOwnPlanByLink(svc: Svc, input: { token: string }, deps: SponsorConversionDeps = {}): Promise<SponsorOfferLinkStart> {
  const now = (deps.now ?? (() => new Date()))()
  const opened = await openOfferLink(svc, input.token, now)
  if (!opened.ok) return { ok: false, code: opened.code, error: opened.error }
  if (opened.link.state !== "accepted") return { ok: false, code: "not_accepted", error: "Accept the offer first." }
  const r = await activateSponsorConversion(svc, { offerId: opened.offer.id, actor: { userId: opened.link.userId, brokerageId: null } }, { ...deps, now: () => now })
  if (!r.ok) return { ok: false, code: r.code, error: r.code === "wait" ? `Your own plan starts on ${fmtDate(opened.offer.paid_through_at)} — open this link again on that date.` : r.error }
  return { ok: true, started: true, checkoutUrl: r.checkoutUrl ?? null, ...(r.warnings?.length ? { warnings: r.warnings } : {}) }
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

export interface SponsorSweepResult { reconciled: number; expired: number; issued: number; escalated: number; errors: string[] }

/**
 * cron_manager's daily sweep (rides app/api/cron/billing-dunning): (1) a payer whose plan is live again → reconcile; (2) an open
 * offer past its window → expired (nothing charged, nothing moved); (3) a payer whose plan is ending with no offers yet for the
 * cycle (a portal cancellation, a non-renewal, a payment that failed past grace) → issue. Each step is idempotent.
 */
export async function runSponsorConversionSweep(svc: Svc, deps: SponsorConversionDeps = {}): Promise<SponsorSweepResult> {
  const now = (deps.now ?? (() => new Date()))()
  const out: SponsorSweepResult = { reconciled: 0, expired: 0, issued: 0, escalated: 0, errors: [] }
  // Controller work nobody decided by its due date is escalated once (the deal is never orphaned).
  const esc = await escalateUndecidedControllerWork(svc, deps)
  out.escalated = esc.escalated
  if (esc.error) out.errors.push(`controller work read refused: ${esc.error}`)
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

export interface SponsorCustodyPlanRow { key: SponsorCustodyKey; item: string; custodian: SponsorCustodian; cls: ChildTransferClass; count: number | null; movesWhen: string; retained: boolean }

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
  const brokerageContacts = cErr ? null : ((cs ?? []) as Array<{ source_agent_id: string | null }>).filter((c) => classifyContactOwnership(c, { agentId: agentId ?? "", userId: p.userId }) === "system_acquired").length
  // sphere_contacts is what the agent SOURCED, wherever it sits now (a client whose deal moved it to a successor is still theirs).
  const sourcedBy = [p.userId, ...(agentId ? [agentId] : [])]
  const { data: sc, error: scErr } = await svc.from("contacts").select("id").eq("brokerage_id", p.sponsorBrokerageId).in("source_agent_id", sourcedBy).is("deleted_at", null).is("privacy_anonymized_at", null)
  const sourced = scErr ? null : (sc ?? []).length
  // Partners by custody (classifyPartnerCustody — the one sphere predicate): the agent's sphere (active, or held for them on departure)
  // vs the professional bench.
  const { data: ps, error: pErr } = agentId ? await svc.from("referral_partners").select("id, partner_type, active, notes").eq("brokerage_id", p.sponsorBrokerageId).eq("agent_id", agentId) : { data: [], error: null }
  const partners = pErr ? null : ((ps ?? []) as Array<{ partner_type: string | null; active: boolean | null; notes: string | null }>)
  const spherePartners = partners === null ? null : partners.filter((x) => classifyPartnerCustody(x) === "sphere_partner" && (x.active !== false || isHeldForDepartedAgent(x))).length
  const professionalPartners = partners === null ? null : partners.filter((x) => classifyPartnerCustody(x) === "professional_partner").length
  const openDeals = agentId ? await count("transactions", "agent_id", agentId, (q) => q.in("status", TRANSACTION_STATUSES_OPEN as unknown as string[])) : 0
  const { data: me, error: meErr } = await svc.from("users").select("id").eq("id", p.userId).limit(1)
  const counts: Partial<Record<SponsorCustodyKey, number | null>> = {
    brokerage_contacts: brokerageContacts,
    sphere_contacts: sourced,
    sphere_partners: spherePartners,
    professional_partners: professionalPartners,
    authored_assets: await count("marketing_assets", "agent_user_id", p.userId, (q) => q.is("contact_id", null).is("listing_id", null)),
    client_calendar: await count("calendar_events", "agent_user_id", p.userId, (q) => q.not("entity_id", "is", null)),
    personal_calendar: await count("calendar_events", "agent_user_id", p.userId, (q) => q.is("entity_id", null)),
    own_profile: meErr ? null : (me ?? []).length,
    qr_codes: await count("qr_codes", "agent_id", agentId),
    books: await count("book_projects", "agent_id", agentId),
    connected_accounts: await count("platform_credentials", "agent_user_id", p.userId),
    pending_deals: openDeals,
  }
  return { ok: true, rows: SPONSOR_CUSTODY_MATRIX.map((m) => ({ key: m.key, item: m.item, custodian: m.custodian, cls: m.cls, count: Object.prototype.hasOwnProperty.call(counts, m.key) ? (counts[m.key] ?? null) : null, movesWhen: m.movesWhen, retained: m.retained })) }
}

// ── 9. CONTROLLER WORK (owner W157-12: the person converts; the former brokerage keeps the deal and DECIDES) ─────────────
//
// An open deal the departing agent was on stays with the former brokerage — the controller of record and the ONLY tenant whose
// members can edit its contract. Its documents, CDA / escrow and commission rows are not copied or moved. What the open deal creates is
// WORK FOR THE CONTROLLER: one task per deal (and one for a still-assigned book) on the existing `tasks` rail (no CHECK on source /
// assignee_type / status; KernelEvent.TASK_DUE already routes a due task to deal_coordinator), the payer's admins told now, and an
// escalation by the daily sweep if nobody decides by the due date. The decision is the brokerage's: name a successor, or record that
// the departing agent continues on THAT ONE deal under its supervision (a deal-scoped grant, revocable) — never assumed by the agent.

export const CONTROLLER_DEAL_TASK_SOURCE = "sponsor_conversion_deal_custody"
export const CONTROLLER_BOOK_TASK_SOURCE = "sponsor_conversion_book_custody"
export const RELEASE_REQUEST_TASK_SOURCE = "sponsor_conversion_release_request"
/** Days the controller has to decide before the sweep escalates (a work deadline, not a grace period on anyone's rights). */
export const CONTROLLER_DECISION_DAYS = 3
/** Who may decide for the controller: the operational admin roster (CLAUDE.md §4 — spread, never retyped) minus team_lead, whose
 *  authority is its own team's board, not the brokerage's deal custody. compliance_officer is in. */
export const CONTROLLER_DECIDER_USER_TYPES: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead"))

const day10 = (d: Date) => d.toISOString().slice(0, 10)

// Returned as `openTasks`, not `rows`: `rows` in this file also names offer, subscription and invitation rows, and a shared name
// made the vocabulary census judge a task's status against those tables' CHECKs (test:check-vocabulary).
async function openTasksBySource(svc: Svc, brokerageId: string, sources: string[]): Promise<{ openTasks: Array<Record<string, any>>; error: string | null }> {
  const { data, error } = await svc.from("tasks").select("id, brokerage_id, transaction_id, title, description, status, priority, source, tags, due_date, completed_at")
    .eq("brokerage_id", brokerageId).in("source", sources)
  return { openTasks: (data ?? []) as Array<Record<string, any>>, error: error ? error.message : null }
}

/**
 * WHO HOLDS A CONTROLLER TASK (lane TR2c): `tasks.assigned_to_agent_id` is NOT NULL, so every task of this conversion goes to
 * the former brokerage's responsible person's agents row (lib/notifications/brokerage-admins.ts taskAssignee), ordered by the
 * departed agent's office. `notify: false` — this module tells the payer itself, naming what could not be written.
 */
async function controllerHolder(svc: Svc, brokerageId: string, departedAgentId: string | null, title: string, body: string, entity: { type: string; id: string }) {
  const { taskAssignee } = await import("@/lib/notifications/brokerage-admins")
  return taskAssignee(svc, brokerageId, { title, body, flow: "sponsor_conversion_controller_task", entityType: entity.type, entityId: entity.id, record: departedAgentId ? { agentId: departedAgentId } : null, notify: false })
}

/** A controller task or the read behind it that failed: ledgered (a console line alone is where this work used to vanish). */
async function ledgerControllerLoss(svc: Svc, brokerageId: string, message: string): Promise<void> {
  const { recordBestEffortLoss } = await import("@/lib/kernel/write-sentinel")
  await recordBestEffortLoss(svc, { table: "tasks", flow: "sponsor_conversion_controller_task", brokerageId }, message)
}

const NOT_ON_A_TASK_LIST = "could not be put on a task list (no broker or admin holding an agent record, or the write was refused) — handle it directly"

async function issueControllerWork(svc: Svc, deps: SponsorConversionDeps, offer: SponsorOfferRow, facts: { openDealRoles: number; heldContacts: number; openLeads: number }, now: Date, agentId: string | null): Promise<{ dealTasks: number; bookTasks: number; unwritten?: string[] }> {
  const out: { dealTasks: number; bookTasks: number; unwritten?: string[] } = { dealTasks: 0, bookTasks: 0 }
  if (facts.openDealRoles === 0 && facts.heldContacts === 0 && facts.openLeads === 0) return out
  const unwritten: string[] = []
  let unwrittenDeals = 0, unwrittenBook = 0, dealsUnreadable = false
  const existing = await openTasksBySource(svc, offer.brokerage_id, [CONTROLLER_DEAL_TASK_SOURCE, CONTROLLER_BOOK_TASK_SOURCE])
  // Unreadable existing tasks: a duplicate is better than a brokerage never told — said, ledgered, and the work is still issued.
  if (existing.error) { unwritten.push(`open tasks unreadable: ${existing.error}`); await ledgerControllerLoss(svc, offer.brokerage_id, `open controller tasks unreadable: ${existing.error}`) }
  const has = (tx: string | null, src: string) => existing.openTasks.some((r) => r.source === src && (r.transaction_id ?? null) === tx && (r.tags ?? []).includes(`offer:${offer.id}`))
  const due = day10(new Date(now.getTime() + CONTROLLER_DECISION_DAYS * DAY_MS))
  const tags = ["sponsor_conversion", `offer:${offer.id}`, `departed_user:${offer.subject_user_id}`, ...(agentId ? [`departed_agent:${agentId}`] : [])]
  if (agentId && facts.openDealRoles > 0) {
    const txIds = new Set<string>()
    for (const col of ["agent_id", "buyer_agent_id", "seller_agent_id"]) {
      const { data, error } = await svc.from("transactions").select("id").eq("brokerage_id", offer.brokerage_id).eq(col, agentId).in("status", TRANSACTION_STATUSES_OPEN as unknown as string[])
      if (error) { dealsUnreadable = true; unwritten.push(`open deals unreadable (${col}): ${error.message}`); await ledgerControllerLoss(svc, offer.brokerage_id, `open deals unreadable (${col}): ${error.message}`) }
      for (const r of (data ?? []) as Array<{ id: string }>) txIds.add(r.id)
    }
    for (const tx of txIds) {
      if (has(tx, CONTROLLER_DEAL_TASK_SOURCE)) continue
      const title = "A departing agent's open deal needs your decision"
      const description = "The agent on this deal has left for their own account. The deal, its documents, CDA / escrow and commission stay with your brokerage. Decide: name a successor agent, or keep the departing agent on THIS deal under your supervision (revocable)."
      const holder = await controllerHolder(svc, offer.brokerage_id, agentId, title, description, { type: "transaction", id: tx })
      if (!holder.agentId) { unwrittenDeals++; unwritten.push(`deal ${tx}: ${holder.error}`); continue }
      const { error } = await svc.from("tasks").insert({
        brokerage_id: offer.brokerage_id, transaction_id: tx, title, description,
        assignee_type: "brokerage_admin", assigned_to_agent_id: holder.agentId, priority: "high", status: "pending", source: CONTROLLER_DEAL_TASK_SOURCE,
        auto_generated: true, due_date: due, tags, created_at: iso(now), updated_at: iso(now),
      })
      if (!error) out.dealTasks++
      else { unwrittenDeals++; unwritten.push(`deal ${tx}: ${error.message}`); await ledgerControllerLoss(svc, offer.brokerage_id, `deal custody task refused for ${tx}: ${error.message}`) }
    }
  }
  if ((facts.heldContacts > 0 || facts.openLeads > 0) && !has(null, CONTROLLER_BOOK_TASK_SOURCE)) {
    const title = "Reassign a departed agent's contacts and leads"
    const description = `${facts.heldContacts} contact(s) and ${facts.openLeads} lead(s) are still assigned to an agent who left for their own account. They are your brokerage's records — reassign or archive them (Team → deactivate agent). The departed agent has no access to them. Contacts the agent sourced themselves and their sphere partners are theirs and are held for them — they are not counted here and are not reassigned.`
    const holder = await controllerHolder(svc, offer.brokerage_id, agentId, title, description, { type: "sponsor_conversion_offer", id: offer.id })
    if (!holder.agentId) { unwrittenBook++; unwritten.push(`book: ${holder.error}`) }
    else {
      const { error } = await svc.from("tasks").insert({
        brokerage_id: offer.brokerage_id, transaction_id: null, title, description,
        assignee_type: "brokerage_admin", assigned_to_agent_id: holder.agentId, priority: "high", status: "pending", source: CONTROLLER_BOOK_TASK_SOURCE,
        auto_generated: true, due_date: due, tags, created_at: iso(now), updated_at: iso(now),
      })
      if (!error) out.bookTasks++
      else { unwrittenBook++; unwritten.push(`book: ${error.message}`); await ledgerControllerLoss(svc, offer.brokerage_id, `book custody task refused: ${error.message}`) }
    }
  }
  // The payer is told about the WORK, written or not — a count of written tasks alone left the brokerage hearing nothing.
  const deals = out.dealTasks + unwrittenDeals
  if (deals) await notifyPayer(svc, deps, offer.brokerage_id, "pending_deal_decision", `${unwrittenDeals ? `${unwrittenDeals} item(s) ${NOT_ON_A_TASK_LIST}. ` : ""}An agent who left for their own account was on ${deals} open deal(s). Each deal stays with you — decide by ${fmtDate(due)}: name a successor, or keep them on that deal under your supervision.`, offer.id)
  if (deals) await notifyPayer(svc, deps, offer.brokerage_id, "pending_contract_review", `Review the ${deals} pending contract(s) a departed agent was on before ${fmtDate(due)}.`, offer.id)
  if (dealsUnreadable) await notifyPayer(svc, deps, offer.brokerage_id, "pending_deal_decision", "An agent left for their own account and their open deals could not all be read, so some may not be on your task list. Check the deals they were on — each stays with you.", offer.id)
  if (out.bookTasks + unwrittenBook) await notifyPayer(svc, deps, offer.brokerage_id, "custody_plan", `${unwrittenBook ? `This ${NOT_ON_A_TASK_LIST}. ` : ""}A departed agent still has ${facts.heldContacts} contact(s) and ${facts.openLeads} lead(s) assigned — reassign or archive them; they are yours.`, offer.id)
  if (unwritten.length) out.unwritten = unwritten
  return out
}

export interface DealCustodyDecisionInput {
  taskId: string
  /** The SESSION's user and tenant — never a body. */
  actor: { userId: string; brokerageId: string | null }
  /** successor — the deal role moves to another agent of the brokerage. retain_agent_of_record — the brokerage RECORDS that the
   *  departing agent stays the agent of record on this one deal while the brokerage's own staff work it; it grants NO sign-in access.
   *  revoke_agent_of_record — the brokerage withdraws that record; a successor task reopens. */
  decision: "successor" | "retain_agent_of_record" | "revoke_agent_of_record"
  successorAgentId?: string | null
}
export interface DealCustodyDecisionResult { ok: boolean; code?: "not_found" | "forbidden" | "not_open" | "bad_successor" | "write_refused"; error?: string; moved?: number; retained?: boolean; revoked?: boolean }

/** Where the decision is RECORDED: tags on the controller task itself (never deal_team_members — the client portals render that
 *  table as the deal team, and member_type 'agent' with portal flags would read as an access grant to any future gate). */
export const AGENT_OF_RECORD_RETAINED_TAG = "decision:agent_of_record_retained"
export const AGENT_OF_RECORD_REVOKED_TAG = "decision:agent_of_record_revoked"
/** Said to the brokerage and to the departing agent, in these words. */
export const AGENT_OF_RECORD_STATEMENT = "Recorded: the departing agent stays the agent of record on this one deal. Your brokerage's own staff work the deal in the system; the departing agent has no sign-in access to it. The deal, its documents and its commission stay with your brokerage."

/** THE CONTROLLER'S DECISION on one departed agent's open deal. Only the former brokerage's operational admins (compliance included). */
export async function decideDepartedDealCustody(svc: Svc, input: DealCustodyDecisionInput, deps: SponsorConversionDeps = {}): Promise<DealCustodyDecisionResult> {
  const now = (deps.now ?? (() => new Date()))()
  if (!UUID_RE.test(input.taskId ?? "")) return { ok: false, code: "not_found", error: "That task does not exist." }
  const { data: taskRow, error: tErr } = await svc.from("tasks").select("id, brokerage_id, transaction_id, status, source, tags").eq("id", input.taskId).maybeSingle()
  if (tErr) return { ok: false, code: "write_refused", error: `task read refused: ${tErr.message}` }
  const task = taskRow as { id: string; brokerage_id: string; transaction_id: string | null; status: string; source: string; tags: string[] | null } | null
  if (!task || task.source !== CONTROLLER_DEAL_TASK_SOURCE || !task.transaction_id) return { ok: false, code: "not_found", error: "That task does not exist." }
  // Gate first: the actor sits in the CONTROLLER tenant, with the controller's authority.
  const { data: me, error: meErr } = await svc.from("users").select("id, brokerage_id, user_type").eq("id", input.actor.userId).maybeSingle()
  const actor = me as { brokerage_id: string | null; user_type: string | null } | null
  if (meErr || !actor || actor.brokerage_id !== task.brokerage_id || (input.actor.brokerageId && input.actor.brokerageId !== task.brokerage_id) || !CONTROLLER_DECIDER_USER_TYPES.has(String(actor.user_type ?? ""))) {
    return { ok: false, code: "forbidden", error: "Only the deal's own brokerage admins or compliance officer can decide this." }
  }
  const tag = (prefix: string) => (task.tags ?? []).find((x) => x.startsWith(prefix))?.slice(prefix.length) ?? null
  const departedUser = tag("departed_user:"), departedAgent = tag("departed_agent:")
  if (!departedUser) return { ok: false, code: "not_found", error: "This task does not name the departed agent." }
  // WAVE 159 (lane 159A4 — "owners tenant wide, brokers per location"): CONTROLLER_DECIDER_USER_TYPES is a ROLE, not a reach.
  // In a multi-office tenant one office's broker decided another office's departed agent's deal and named any agent of the
  // tenant as successor. The decider's reach is now the ONE list scope (lib/auth/agent-work-oversight.ts): tenant-wide (the
  // owner; the compliance officer, whom this decider set names) decides any; a narrower seat only a deal whose departed agent
  // it holds, and only names a successor it holds. Unreadable → refused. Before the ledger and every write.
  {
    const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
    const listed = await resolveAgentWorkListScope(svc, { userId: input.actor.userId, brokerageId: task.brokerage_id, userType: actor.user_type })
    if (!listed.ok) return { ok: false, code: "forbidden", error: listed.error }
    const scope = listed.scope
    if (scope.kind !== "tenant") {
      if (!departedAgent || !agentWorkInListScope(scope, { agentId: departedAgent })) return { ok: false, code: "forbidden", error: "This deal belongs to an office outside the offices you oversee." }
      if (input.decision === "successor" && !agentWorkInListScope(scope, { agentId: String(input.successorAgentId ?? "") })) return { ok: false, code: "bad_successor", error: "Choose an active agent in the offices you oversee." }
    }
  }
  if (input.decision === "revoke_agent_of_record" ? !(task.tags ?? []).includes(AGENT_OF_RECORD_RETAINED_TAG) || (task.tags ?? []).includes(AGENT_OF_RECORD_REVOKED_TAG) : task.status !== "pending") {
    return { ok: false, code: "not_open", error: input.decision === "revoke_agent_of_record" ? "There is no standing agent-of-record decision on this task to withdraw." : `This task is ${task.status}.` }
  }
  return ledgered<DealCustodyDecisionResult>(svc, {
    brokerageId: task.brokerage_id, action: `sponsor_conversion.deal_custody.${input.decision}`, actor: { type: "user", userId: input.actor.userId },
    subjectId: task.transaction_id, key: `sponsor_conversion:deal_custody:${task.id}:${input.decision}`, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED",
    detail: { transaction_id: task.transaction_id, departed_user: departedUser, decision: input.decision, successor: input.successorAgentId ?? null, access_granted: false },
  }, async () => {
    const patchTask = async (patch: Record<string, unknown>) => {
      const { data: up, error } = await svc.from("tasks").update({ ...patch, updated_at: iso(now) }).eq("id", task.id).eq("brokerage_id", task.brokerage_id).select("id")
      return !error && (up ?? []).length === 1
    }
    if (input.decision === "successor") {
      const succ = String(input.successorAgentId ?? "")
      const { data: s0, error: sErr } = await svc.from("agents").select("id, is_active, user_id").eq("id", succ).eq("brokerage_id", task.brokerage_id).maybeSingle()
      if (sErr || !s0 || (s0 as { is_active?: boolean }).is_active === false || !(s0 as { user_id?: string | null }).user_id) return { ok: false, code: "bad_successor", error: "Choose an active agent of your brokerage." }
      let moved = 0
      for (const col of ["agent_id", "buyer_agent_id", "seller_agent_id"]) {
        if (!departedAgent) break
        const { data: up, error } = await svc.from("transactions").update({ [col]: succ, updated_at: iso(now) }).eq("id", task.transaction_id).eq("brokerage_id", task.brokerage_id).eq(col, departedAgent).select("id")
        if (error) return { ok: false, code: "write_refused", error: `the deal role could not be reassigned: ${error.message}` }
        moved += (up ?? []).length
      }
      await patchTask({ status: "completed", completed_at: iso(now), description: "Successor named — the deal stays with this brokerage." })
      return { ok: true, moved }
    }
    if (input.decision === "retain_agent_of_record") {
      // A RECORD on the controller's own task — no row anywhere that a gate could read as access.
      const ok = await patchTask({ status: "completed", completed_at: iso(now), description: AGENT_OF_RECORD_STATEMENT, tags: [...(task.tags ?? []), AGENT_OF_RECORD_RETAINED_TAG] })
      if (!ok) return { ok: false, code: "write_refused", error: "the decision could not be recorded" }
      return { ok: true, retained: true }
    }
    // revoke_agent_of_record — the brokerage withdraws the record and the deal needs a successor again. The SUCCESSOR task is
    // written first (lane TR2c): a withdrawal tag on the old task with no successor behind it left the deal asked of nobody.
    // THIS departed person's follow-up only (lane TR3): the other side's pending task on the same deal asks about someone else.
    const whose = departedAgent ? `departed_agent:${departedAgent}` : departedUser ? `departed_user:${departedUser}` : null
    let nextRead = svc.from("tasks").select("id").eq("brokerage_id", task.brokerage_id).eq("transaction_id", task.transaction_id).eq("source", CONTROLLER_DEAL_TASK_SOURCE).eq("status", "pending")
    if (whose) nextRead = nextRead.contains("tags", [whose])
    const openNext = await nextRead.limit(1)
    if (openNext.error) return { ok: false, code: "write_refused", error: `the follow-up task could not be checked: ${openNext.error.message}` }
    if (!(openNext.data ?? []).length) {
      const title = "Name a successor for a deal whose departed agent of record was withdrawn"
      const description = "Your brokerage withdrew the record that the departed agent stays agent of record on this deal. Name a successor."
      const holder = await controllerHolder(svc, task.brokerage_id, departedAgent, title, description, { type: "transaction", id: task.transaction_id as string })
      if (!holder.agentId) return { ok: false, code: "write_refused", error: `the withdrawal was not recorded — the follow-up task could not be filed: ${holder.error}` }
      const { error: reErr } = await svc.from("tasks").insert({
        brokerage_id: task.brokerage_id, transaction_id: task.transaction_id, title, description, assignee_type: "brokerage_admin",
        assigned_to_agent_id: holder.agentId, priority: "high", status: "pending", source: CONTROLLER_DEAL_TASK_SOURCE, auto_generated: true,
        due_date: day10(new Date(now.getTime() + CONTROLLER_DECISION_DAYS * DAY_MS)), tags: (task.tags ?? []).filter((x) => x !== "escalated" && !x.startsWith("decision:")), created_at: iso(now), updated_at: iso(now),
      })
      if (reErr) {
        await ledgerControllerLoss(svc, task.brokerage_id, `successor task refused for ${task.transaction_id}: ${reErr.message}`)
        return { ok: false, code: "write_refused", error: `the follow-up task could not be filed: ${reErr.message}` }
      }
    }
    if (!(await patchTask({ tags: [...(task.tags ?? []), AGENT_OF_RECORD_REVOKED_TAG] }))) return { ok: false, code: "write_refused", error: "the follow-up task is filed, but the withdrawal could not be recorded — try again" }
    return { ok: true, revoked: true }
  }, (why) => ({ ok: false, code: "write_refused", error: `this decision was already recorded (${why})` }))
}

/** WHO IS THE AGENT OF RECORD on a deal of THIS brokerage — the live person, or (for a seat that converted away, whose agents row
 *  stayed here unlinked) the display identity snapshotted at departure. Never "unassigned" while an agent row is named. */
export async function agentOfRecordIdentity(svc: Svc, brokerageId: string, agentId: string | null): Promise<{ name: string | null; departed: boolean; departedAt: string | null; retainedOnDeal?: boolean } | null> {
  if (!agentId) return null
  const { data: a, error } = await svc.from("agents").select("id, user_id").eq("id", agentId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error || !a) return null
  const userId = (a as { user_id?: string | null }).user_id ?? null
  if (userId) {
    const { data: u } = await svc.from("users").select("first_name, last_name, email").eq("id", userId).maybeSingle()
    const w = (u ?? {}) as { first_name?: string | null; last_name?: string | null; email?: string | null }
    return { name: [w.first_name, w.last_name].filter(Boolean).join(" ").trim() || w.email || null, departed: false, departedAt: null }
  }
  const { data: offers } = await svc.from("sponsor_conversion_offers").select("holds, status").eq("brokerage_id", brokerageId).eq("status", "converted")
  const snap = ((offers ?? []) as Array<{ holds: Record<string, any> | null }>).map((o) => o.holds?.departure).find((d) => d && d.agent_id === agentId)
  if (!snap) return { name: null, departed: true, departedAt: null }
  return { name: snap.display_name ?? snap.email ?? null, departed: true, departedAt: snap.departed_at ?? null }
}

/** The sweep's escalation: controller work nobody decided by its due date is raised to urgent and the payer told again — once. */
export async function escalateUndecidedControllerWork(svc: Svc, deps: SponsorConversionDeps = {}): Promise<{ escalated: number; error: string | null }> {
  const now = (deps.now ?? (() => new Date()))()
  const { data, error } = await svc.from("tasks").select("id, brokerage_id, status, due_date, tags, source").in("source", [CONTROLLER_DEAL_TASK_SOURCE, CONTROLLER_BOOK_TASK_SOURCE]).eq("status", "pending").limit(1000)
  if (error) return { escalated: 0, error: error.message }
  let escalated = 0
  for (const t of (data ?? []) as Array<{ id: string; brokerage_id: string; due_date: string | null; tags: string[] | null; source: string }>) {
    if (!t.due_date || t.due_date >= day10(now) || (t.tags ?? []).includes("escalated")) continue
    const { data: up, error: uErr } = await svc.from("tasks").update({ priority: "urgent", tags: [...(t.tags ?? []), "escalated"], updated_at: iso(now) }).eq("id", t.id).eq("status", "pending").select("id")
    if (uErr || (up ?? []).length !== 1) continue
    escalated++
    await notifyPayer(svc, deps, t.brokerage_id, t.source === CONTROLLER_DEAL_TASK_SOURCE ? "pending_contract_review" : "custody_plan",
      "ESCALATED: a departed agent's open work is past its decision date and nobody has decided. The deal stays with you; name a successor or record a supervised continuation now.", t.id)
  }
  return { escalated, error: null }
}

// ── 10. THE PERSON'S OWN ITEMS (D14: only what is theirs; a both-parties item is a RECORDED request, never a silent copy) ──

/** One opt-out / do-not-contact entry COPIED from the former brokerage's suppression list (never its id, never moved). */
export interface AgentCustodySuppression { channel: string | null; suppression_reason: string | null; source: string | null; created_at: string | null; email: string | null; phone: string | null; mailing_address_key: string | null }

/** A person the agent SOURCED (sphere_contacts): identity + relationship + opt-outs — owner, 2026-12-22. Never a consent
 *  record, a communication or a deal document; the new account records its own consent. */
export interface AgentCustodyContact {
  identity: Record<(typeof AGENT_CUSTODY_CONTACT_IDENTITY)[number], unknown>
  relationship: { kind: "sourced_contact"; contact_type: string | null; since: string | null }
  opt_outs: { flags: Record<(typeof AGENT_CUSTODY_CONTACT_OPT_OUT_FLAGS)[number], unknown>; suppressions: AgentCustodySuppression[] }
}
/** A sphere partner (sphere_partners): identity + relationship + opt-outs — the same three things, nothing else. */
export interface AgentCustodyPartner {
  identity: Record<(typeof AGENT_CUSTODY_PARTNER_IDENTITY)[number], unknown>
  relationship: { kind: "sphere_partner"; partner_type: string | null; agreement_type: string | null; since: string | null }
  opt_outs: { suppressions: AgentCustodySuppression[] }
}

/** THE ONLY columns a person who goes with the agent carries (each list is the whole of its part; the select strings in
 *  exportSponsorOwnItems name exactly these). Consent columns (tcpa_consent*), notes, financials and every deal / message
 *  column are absent BY CONSTRUCTION — scripts/wave159-fx-a-guard.ts holds the lists and the driven bundle to that. */
export const AGENT_CUSTODY_CONTACT_IDENTITY = ["first_name", "last_name", "preferred_name", "email", "phone", "phone_secondary", "address", "city", "state", "zip_code", "mailing_address", "mailing_city", "mailing_state", "mailing_zip"] as const
export const AGENT_CUSTODY_CONTACT_OPT_OUT_FLAGS = ["email_opt_out", "email_unsubscribed", "email_unsubscribed_at", "sms_opt_out", "sms_unsubscribed", "sms_unsubscribed_at", "phone_opt_out", "phone_secondary_opt_out", "call_stop_flag", "direct_mail_opt_out", "video_opt_out", "dnc_status", "phone_secondary_dnc_status", "opt_out_channels", "opt_out_reason", "opt_out_source", "opted_out_at"] as const
export const AGENT_CUSTODY_PARTNER_IDENTITY = ["partner_name", "company_name", "email", "phone", "address"] as const

export interface SponsorExportBundle {
  generated_at: string
  offer_id: string
  former_brokerage: string | null
  items: {
    own_profile: { user: Record<string, unknown> | null; agent: Record<string, unknown> | null }
    personal_calendar: Array<Record<string, unknown>>
    connected_accounts: Array<{ platform: string | null; account_name: string | null }>
    /** Owner, 2026-12-22 ("Agent keeps them"): the contacts the agent sourced — their sphere and their own past clients. */
    sphere_contacts: AgentCustodyContact[]
    /** …and their sphere partners (classifyPartnerCustody). */
    sphere_partners: AgentCustodyPartner[]
  }
  /** What the receiving account must do with the people above (it records its own consent; it applies every opt-out). */
  receiving_account: string
  not_included: string[]
}

async function ownOfferForActor(svc: Svc, offerId: string, actor: { userId: string; brokerageId: string | null }, now: Date): Promise<{ ok: true; offer: SponsorOfferRow } | { ok: false; code: "not_found" | "not_your_offer" | "closed"; error: string }> {
  const { row: offer, error } = await readOffer(svc, offerId)
  if (error || !offer) return { ok: false, code: "not_found", error: "That offer does not exist." }
  if (offer.subject_user_id !== actor.userId) return { ok: false, code: "not_your_offer", error: "This offer is addressed to someone else." }
  // From another tenant's session: only the sponsor or the person's own converted tenant.
  if (actor.brokerageId && actor.brokerageId !== offer.brokerage_id && actor.brokerageId !== offer.converted_brokerage_id) return { ok: false, code: "not_your_offer", error: "This offer is addressed to someone else." }
  if (!["offered", "accepted", "converted"].includes(offer.status) || now.getTime() > Date.parse(offer.window_ends_at)) return { ok: false, code: "closed", error: "The transition window for this offer has closed." }
  return { ok: true, offer }
}

const pick = <K extends string>(row: Record<string, any>, keys: readonly K[]): Record<K, unknown> =>
  Object.fromEntries(keys.map((k) => [k, row[k] ?? null])) as Record<K, unknown>
const phoneDigits = (p: unknown): string => String(p ?? "").replace(/\D/g, "").slice(-10)
const lc = (e: unknown): string => String(e ?? "").trim().toLowerCase()

/** The former brokerage's opt-outs for these people, COPIED (by contact id, email or phone). A refused read refuses the export —
 *  a person must never arrive in the new account more permissive than they left (fail closed). */
async function suppressionsFor(svc: Svc, brokerageId: string, people: { contactIds: string[]; emails: string[]; phones: string[] }): Promise<{ rows: Array<Record<string, any>>; error: string | null }> {
  const cols = "id, contact_id, channel, suppression_reason, source, created_at, email, phone, mailing_address_key"
  const byId = new Map<string, Record<string, any>>()
  const phoneForms = [...new Set(people.phones.flatMap((p) => { const d = phoneDigits(p); return d.length === 10 ? [String(p), d, `1${d}`, `+1${d}`] : [String(p)] }).filter(Boolean))]
  const emailForms = [...new Set(people.emails.flatMap((e) => [String(e).trim(), lc(e)]).filter(Boolean))]
  const asks: Array<[string, string[]]> = [["contact_id", people.contactIds], ["email", emailForms], ["phone", phoneForms]]
  for (const [col, vals] of asks) {
    for (let i = 0; i < vals.length; i += 200) {
      const { data, error } = await svc.from("contact_suppression_list").select(cols).eq("brokerage_id", brokerageId).in(col, vals.slice(i, i + 200))
      if (error) return { rows: [], error: error.message }
      for (const r of (data ?? []) as Array<Record<string, any>>) byId.set(String(r.id), r)
    }
  }
  return { rows: [...byId.values()], error: null }
}

const copySuppression = (r: Record<string, any>): AgentCustodySuppression => ({
  channel: r.channel ?? null, suppression_reason: r.suppression_reason ?? null, source: r.source ?? null, created_at: r.created_at ?? null,
  email: r.email ?? null, phone: r.phone ?? null, mailing_address_key: r.mailing_address_key ?? null,
})

/** The columns an agent's own-profile download carries for a contact they sourced: identity, relationship and opt-outs —
 *  never consent, communications or deal files (owner, 2026-12-22). Named here so the read keeps its tenant predicate in
 *  plain sight. */
const OWN_PROFILE_CONTACT_COLUMNS =
  "id, first_name, last_name, preferred_name, email, phone, phone_secondary, address, city, state, zip_code, mailing_address, mailing_city, mailing_state, mailing_zip, contact_type, created_at, email_opt_out, email_unsubscribed, email_unsubscribed_at, sms_opt_out, sms_unsubscribed, sms_unsubscribed_at, phone_opt_out, phone_secondary_opt_out, call_stop_flag, direct_mail_opt_out, video_opt_out, dnc_status, phone_secondary_dnc_status, opt_out_channels, opt_out_reason, opt_out_source, opted_out_at, source_agent_id"

/** The person downloads the items the custody matrix classifies as THEIRS (custodian 'agent') — their rows only, no BROKERAGE client
 *  record, no token, an audit receipt on the action ledger. Owner, 2026-12-22 ("Agent keeps them"): that now includes the contacts
 *  they sourced (their sphere and past clients) and their sphere partners — each as identity + relationship + opt-outs, and NEVER a
 *  consent record, a communication or a deal document. Brokerage-controlled and both-parties items are named as not included. */
export async function exportSponsorOwnItems(svc: Svc, input: { offerId: string; actor: { userId: string; brokerageId: string | null } }, deps: SponsorConversionDeps = {}): Promise<{ ok: boolean; code?: string; error?: string; bundle?: SponsorExportBundle }> {
  const now = (deps.now ?? (() => new Date()))()
  const g = await ownOfferForActor(svc, input.offerId, input.actor, now)
  if (!g.ok) return { ok: false, code: g.code, error: g.error }
  const offer = g.offer
  const uid = offer.subject_user_id
  const [{ data: u }, { data: a }, { data: cal }, { data: cred }, { data: seat, error: seatErr }] = await Promise.all([
    svc.from("users").select("first_name, last_name, email, phone").eq("id", uid).maybeSingle(),
    svc.from("agents").select("license_number, license_state, license_expiry, bio, languages, specializations, years_experience, phone_mobile").eq("user_id", uid).limit(1),
    svc.from("calendar_events").select("title, start_at, end_at, location, event_type, timezone_name, entity_id, entity_type, attendees").eq("brokerage_id", offer.brokerage_id).eq("agent_user_id", uid).is("entity_id", null),
    svc.from("platform_credentials").select("platform, account_name").eq("agent_user_id", uid),
    // The agent row IN THE FORMER BROKERAGE: sphere partners key on agents.id; a sourced contact on either id.
    svc.from("agents").select("id").eq("brokerage_id", offer.brokerage_id).eq("user_id", uid).limit(1),
  ])
  if (seatErr) return { ok: false, code: "unreadable", error: `Your agent record could not be read (${seatErr.message}) — nothing was exported.` }
  const agentId = ((seat ?? []) as Array<{ id: string }>)[0]?.id ?? null
  // AGENT CUSTODY (owner, 2026-12-22). Every read is pinned to the former brokerage; a refused one refuses the download.
  const { data: sc, error: scErr } = await svc.from("contacts")
    .select(OWN_PROFILE_CONTACT_COLUMNS)
    .eq("brokerage_id", offer.brokerage_id).in("source_agent_id", [uid, ...(agentId ? [agentId] : [])]).is("deleted_at", null).is("privacy_anonymized_at", null)
  if (scErr) return { ok: false, code: "unreadable", error: `The contacts you sourced could not be read (${scErr.message}) — nothing was exported.` }
  const sourced = ((sc ?? []) as Array<Record<string, any>>).filter((c) => classifyContactOwnership(c as { source_agent_id: string | null }, { agentId: agentId ?? "", userId: uid }) === "agent_book")
  const { data: ps, error: psErr } = agentId
    ? await svc.from("referral_partners").select("id, partner_name, company_name, email, phone, address, partner_type, agreement_type, created_at, active, notes")
      .eq("brokerage_id", offer.brokerage_id).eq("agent_id", agentId)
    : { data: [], error: null }
  if (psErr) return { ok: false, code: "unreadable", error: `Your sphere partners could not be read (${psErr.message}) — nothing was exported.` }
  // The sphere only (classifyPartnerCustody — the one sphere predicate), still a partner or HELD for the departed agent — never the professional bench, and never
  // a partner retired for another reason (lane SP's carry onto a contact at close; that person travels as a contact if sourced).
  const partners = ((ps ?? []) as Array<Record<string, any>>).filter((p) => classifyPartnerCustody(p as { partner_type: string | null }) === "sphere_partner" && (p.active !== false || isHeldForDepartedAgent(p as { active: boolean | null; notes: string | null })))
  const sup = await suppressionsFor(svc, offer.brokerage_id, {
    contactIds: sourced.map((c) => String(c.id)),
    emails: [...sourced.flatMap((c) => [c.email]), ...partners.map((p) => p.email)].filter(Boolean),
    phones: [...sourced.flatMap((c) => [c.phone, c.phone_secondary]), ...partners.map((p) => p.phone)].filter(Boolean),
  })
  if (sup.error) return { ok: false, code: "unreadable", error: `The opt-outs could not be read (${sup.error}) — nothing was exported, so nobody arrives more permissive than they left.` }
  const matches = (r: Record<string, any>, who: { contactId?: string; emails: unknown[]; phones: unknown[] }) =>
    (!!who.contactId && r.contact_id === who.contactId) ||
    (!!r.email && who.emails.some((e) => !!e && lc(e) === lc(r.email))) ||
    (!!r.phone && phoneDigits(r.phone).length >= 7 && who.phones.some((p) => !!p && phoneDigits(p) === phoneDigits(r.phone)))
  const sphereContacts: AgentCustodyContact[] = sourced.map((c) => ({
    identity: pick(c, AGENT_CUSTODY_CONTACT_IDENTITY),
    relationship: { kind: "sourced_contact", contact_type: c.contact_type ?? null, since: c.created_at ?? null },
    opt_outs: { flags: pick(c, AGENT_CUSTODY_CONTACT_OPT_OUT_FLAGS), suppressions: sup.rows.filter((r) => matches(r, { contactId: String(c.id), emails: [c.email], phones: [c.phone, c.phone_secondary] })).map(copySuppression) },
  }))
  const spherePartners: AgentCustodyPartner[] = partners.map((p) => ({
    identity: pick(p, AGENT_CUSTODY_PARTNER_IDENTITY),
    relationship: { kind: "sphere_partner", partner_type: p.partner_type ?? null, agreement_type: p.agreement_type ?? null, since: p.created_at ?? null },
    opt_outs: { suppressions: sup.rows.filter((r) => matches(r, { emails: [p.email], phones: [p.phone] })).map(copySuppression) },
  }))
  const bundle: SponsorExportBundle = {
    generated_at: iso(now), offer_id: offer.id, former_brokerage: offer.terms?.sponsor?.name ?? null,
    items: {
      own_profile: { user: (u ?? null) as Record<string, unknown> | null, agent: ((a ?? []) as Array<Record<string, unknown>>)[0] ?? null },
      // A personal entry carries its title / place only when NOTHING links it to a client (no contact, deal or attendee); otherwise
      // the time block alone — a client's name in a title is the brokerage's client record, not the person's.
      personal_calendar: ((cal ?? []) as Array<Record<string, any>>).map((e) => {
        const linked = !!e.entity_id || !!e.entity_type || (Array.isArray(e.attendees) ? e.attendees.length > 0 : !!e.attendees)
        return linked ? { start_at: e.start_at ?? null, end_at: e.end_at ?? null, timezone_name: e.timezone_name ?? null, title: "Busy" } : { title: e.title ?? null, start_at: e.start_at ?? null, end_at: e.end_at ?? null, location: e.location ?? null, event_type: e.event_type ?? null, timezone_name: e.timezone_name ?? null }
      }),
      connected_accounts: ((cred ?? []) as Array<{ platform: string | null; account_name: string | null }>).map((c) => ({ platform: c.platform ?? null, account_name: c.account_name ?? null })),
      sphere_contacts: sphereContacts,
      sphere_partners: spherePartners,
    },
    receiving_account: "Add these people to your new account as your own, through its normal contact and partner forms. They arrive with NO marketing consent — consent given to your former brokerage does not travel; ask each person again. Apply every opt-out listed with them before any message is sent.",
    not_included: SPONSOR_CUSTODY_MATRIX.filter((m) => m.custodian !== "agent").map((m) => `${m.item} — ${m.custodian === "both_parties" ? "ask the brokerage to release it" : "stays with the brokerage"}`),
  }
  return ledgered<{ ok: boolean; error?: string; bundle?: SponsorExportBundle }>(svc, {
    brokerageId: offer.brokerage_id, action: "sponsor_conversion.export.download", actor: { type: "user", userId: uid },
    subjectId: offer.id, key: `sponsor_conversion:export:${offer.id}:${iso(now)}`, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED",
    detail: {
      items: ["own_profile", "personal_calendar", "connected_calendar", "connected_accounts", "sphere_contacts", "sphere_partners"],
      personal_calendar: bundle.items.personal_calendar.length, connected_accounts: bundle.items.connected_accounts.length,
      sphere_contacts: sphereContacts.length, sphere_partners: spherePartners.length,
      opt_outs_copied: sphereContacts.reduce((n, c) => n + c.opt_outs.suppressions.length, 0) + spherePartners.reduce((n, p) => n + p.opt_outs.suppressions.length, 0),
      tokens_exported: 0, brokerage_client_records_exported: 0, consent_records_exported: 0, communications_exported: 0, deal_documents_exported: 0,
    },
  }, async () => ({ ok: true, bundle }), (why) => ({ ok: false, error: `the download receipt could not be recorded (${why}) — nothing was exported` }))
}

/** A both-parties item (authored assets, books) is REQUESTED from the brokerage — a recorded task, never a copy. Sphere contacts
 *  left this list with the owner's 2026-12-22 ruling ("Agent keeps them"): they are the person's own and are downloaded, so asking
 *  the brokerage to release them is refused as not_releasable (it would put a permission in front of what is already theirs). */
export async function requestSponsorItemsRelease(svc: Svc, input: { offerId: string; actor: { userId: string; brokerageId: string | null }; items: string[] }, deps: SponsorConversionDeps = {}): Promise<{ ok: boolean; code?: string; error?: string; requested: number; already: number }> {
  const now = (deps.now ?? (() => new Date()))()
  const g = await ownOfferForActor(svc, input.offerId, input.actor, now)
  if (!g.ok) return { ok: false, code: g.code, error: g.error, requested: 0, already: 0 }
  const offer = g.offer
  const keys = [...new Set((input.items ?? []).map(String))]
  const bad = keys.filter((k) => SPONSOR_CUSTODY_MATRIX.find((m) => m.key === k)?.custodian !== "both_parties")
  const yours = bad.filter((k) => SPONSOR_CUSTODY_MATRIX.find((m) => m.key === k)?.custodian === "agent")
  if (!keys.length || bad.length) return { ok: false, code: "not_releasable", error: bad.length ? `Only items that need both parties' permission can be requested (${bad.join(", ")} cannot${yours.length ? ` — ${yours.join(", ")} ${yours.length === 1 ? "is" : "are"} already yours: download ${yours.length === 1 ? "it" : "them"}` : ""}).` : "Choose what to request.", requested: 0, already: 0 }
  const existing = await openTasksBySource(svc, offer.brokerage_id, [RELEASE_REQUEST_TASK_SOURCE])
  if (existing.error) return { ok: false, code: "write_refused", error: existing.error, requested: 0, already: 0 }
  let requested = 0, already = 0
  const unwritten: string[] = []
  for (const k of keys) {
    const tag = `release:${offer.id}:${k}`
    if (existing.openTasks.some((r) => (r.tags ?? []).includes(tag))) { already++; continue }
    const item = SPONSOR_CUSTODY_MATRIX.find((m) => m.key === k)!
    const title = `A departing agent asks you to release: ${item.item}`
    const description = `${item.movesWhen}. Nothing has been copied. Approve or decline the release.`
    const holder = await controllerHolder(svc, offer.brokerage_id, null, title, description, { type: "sponsor_conversion_offer", id: offer.id })
    if (!holder.agentId) { unwritten.push(`${item.item}: ${holder.error}`); continue }
    const { error } = await svc.from("tasks").insert({
      brokerage_id: offer.brokerage_id, transaction_id: null, title, description,
      assignee_type: "brokerage_admin", assigned_to_agent_id: holder.agentId, priority: "medium", status: "pending", source: RELEASE_REQUEST_TASK_SOURCE,
      auto_generated: false, due_date: day10(new Date(Date.parse(offer.window_ends_at))), tags: ["sponsor_conversion", `offer:${offer.id}`, tag, `departed_user:${offer.subject_user_id}`], created_at: iso(now), updated_at: iso(now),
    })
    if (error) {
      unwritten.push(`${item.item}: ${error.message}`)
      await ledgerControllerLoss(svc, offer.brokerage_id, `release request task refused: ${error.message}`)
      continue
    }
    requested++
  }
  if (requested) {
    await notifyPayer(svc, deps, offer.brokerage_id, "custody_plan", `A departing agent asked you to release ${requested} item(s) of theirs that need your permission. Nothing was copied.`, offer.id)
    await ledgered(svc, { brokerageId: offer.brokerage_id, action: "sponsor_conversion.release.request", actor: { type: "user", userId: offer.subject_user_id }, subjectId: offer.id, key: `sponsor_conversion:release:${offer.id}:${keys.sort().join(",")}`, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { items: keys, copied: 0 } },
      async () => ({ ok: true }), () => ({ ok: true }))
  }
  if (unwritten.length) {
    // The request is NOT recorded as a task: the former brokerage is still told it was made, and the asker is told the truth.
    const told = await notifyPayer(svc, deps, offer.brokerage_id, "custody_plan", `A departing agent asked you to release ${unwritten.length} item(s) that ${NOT_ON_A_TASK_LIST}. Nothing was copied.`, offer.id)
    return { ok: false, code: "write_refused", error: `the request could not be recorded as a task (${unwritten.join("; ")})${told ? " — your former brokerage's admins were told you asked" : " — and nobody at your former brokerage could be told"}`, requested, already }
  }
  return { ok: true, requested, already }
}

// ── 11. HONEST BILLING STATE of a conversion (the offer says what Stripe has and has not confirmed) ───────────────────────

export type SponsorConversionBillingState = "not_started" | "awaiting_payment" | "active" | "payment_failed" | "covered_by_other_plan" | "unreadable"

export async function sponsorConversionBillingState(svc: Svc, offer: Pick<SponsorOfferRow, "status" | "converted_brokerage_id" | "converted_subscription_id">, now: Date = new Date()): Promise<SponsorConversionBillingState> {
  if (offer.status !== "converted" || !offer.converted_brokerage_id) return "not_started"
  if (!offer.converted_subscription_id) return "covered_by_other_plan"
  const { data, error } = await svc.from("subscriptions").select("id, status, trial_end").eq("id", offer.converted_subscription_id).eq("brokerage_id", offer.converted_brokerage_id).maybeSingle()
  if (error || !data) return "unreadable"
  const row = data as { status: string | null; trial_end: string | null }
  if (row.status === "past_due") return "payment_failed"
  const { resolveBillingAccess } = await import("@/lib/billing/billing-access")
  const access = resolveBillingAccess({ status: row.status, trial_end: row.trial_end }, now)
  if (row.status === "active" && !access.blocked) return "active"
  return access.blocked ? "awaiting_payment" : row.status === "trialing" ? "awaiting_payment" : "active"
}

/** Open invitations ANOTHER tenant's admin sent this person through the existing invite rail — the "join another payer" choices. */
export async function listMyJoinInvitations(svc: Svc, userId: string, sponsorBrokerageId: string): Promise<Array<{ id: string; brokerage_id: string; brokerage_name: string | null; expires_at: string | null }>> {
  const { data: me } = await svc.from("users").select("email").eq("id", userId).maybeSingle()
  const email = String((me as { email?: string | null } | null)?.email ?? "").toLowerCase()
  if (!email) return []
  const { data } = await svc.from("user_invitations").select("id, brokerage_id, email, status, expires_at").ilike("email", email).eq("status", "pending")
  const rows = ((data ?? []) as Array<{ id: string; brokerage_id: string; expires_at: string | null }>).filter((r) => r.brokerage_id !== sponsorBrokerageId)
  const out: Array<{ id: string; brokerage_id: string; brokerage_name: string | null; expires_at: string | null }> = []
  for (const r of rows) {
    const { data: b } = await svc.from("brokerages").select("name").eq("id", r.brokerage_id).maybeSingle()
    out.push({ id: r.id, brokerage_id: r.brokerage_id, brokerage_name: (b as { name?: string | null } | null)?.name ?? null, expires_at: r.expires_at })
  }
  return out
}

/** The controller's open custody work, for the payer's billing card. */
export async function listPayerCustodyTasks(svc: Svc, payerBrokerageId: string): Promise<{ ok: boolean; error?: string; tasks: Array<{ id: string; transaction_id: string | null; title: string; status: string; priority: string | null; due_date: string | null; source: string; escalated: boolean }> }> {
  const custody = await openTasksBySource(svc, payerBrokerageId, [CONTROLLER_DEAL_TASK_SOURCE, CONTROLLER_BOOK_TASK_SOURCE, RELEASE_REQUEST_TASK_SOURCE])
  if (custody.error) return { ok: false, error: custody.error, tasks: [] }
  return { ok: true, tasks: custody.openTasks.filter((openTask) => openTask.status === "pending" || openTask.status === "in_progress").map((openTask) => ({ id: openTask.id, transaction_id: openTask.transaction_id ?? null, title: openTask.title, status: openTask.status, priority: openTask.priority ?? null, due_date: openTask.due_date ?? null, source: openTask.source, escalated: (openTask.tags ?? []).includes("escalated") })) }
}

// ── 12. COORDINATED POSTING: the sponsorship-aware seat standing (lane 157C's seam, lib/social/coordinated-posting.ts) ────

/**
 * Wraps lane 157C's default standing (seatAndWorkspaceStanding — the owner's seat active in THIS workspace and the workspace active)
 * with the sponsorship facts, re-read at SEND time:
 *   · the sender holds an OPEN conversion offer whose paid-through date has passed (the sponsorship ended, their own plan has not
 *     started) → no coordinated post from that seat;
 *   · the workspace's payer is not live and its paid-through date has passed → no coordinated post from any of its seats;
 *   · a person who CONVERTED sits in their new tenant, so the base check already refuses a post staged under the old one — they
 *     publish under their NEW tenant only.
 * Every refusal is final=false (held, never cancelled): a reinstatement or a started plan lets the row go out on a later tick. An
 * unreadable fact holds (fail closed).
 */
export function makeSponsorshipSeatStanding(now: Date = new Date(), base?: import("@/lib/social/coordinated-posting").SeatStandingCheck): import("@/lib/social/coordinated-posting").SeatStandingCheck {
  return async (svc, a) => {
    const inner = base ?? (await import("@/lib/social/coordinated-posting")).seatAndWorkspaceStanding
    const st = await inner(svc, a)
    if (!st.ok) return st
    const { data: offers, error } = await svc.from("sponsor_conversion_offers").select("id, status, paid_through_at")
      .eq("brokerage_id", a.brokerageId).eq("subject_user_id", a.ownerUserId).in("status", [...OPEN_SPONSOR_OFFER_STATUSES])
    if (error) return { ok: false, final: false, why: "The sender's sponsorship could not be re-checked — held, not sent." }
    if (((offers ?? []) as Array<{ paid_through_at: string }>).some((o) => Date.parse(o.paid_through_at) <= now.getTime())) {
      return { ok: false, final: false, why: "This agent's sponsored seat has ended and their own plan has not started — coordinated posts from this seat are paused." }
    }
    // The payer's own row (the tenant's ONE subscriptions row). A refused read holds; a tenant with NO row has no sponsorship to judge
    // (the base check already judged the workspace itself).
    const { data: subs, error: sErr } = await svc.from("subscriptions").select("status, cancel_at, cancelled_at, current_period_start, current_period_end")
      .eq("brokerage_id", a.brokerageId).order("created_at", { ascending: false }).limit(1)
    if (sErr) return { ok: false, final: false, why: "The workspace's plan could not be re-checked — held, not sent." }
    const sub = ((subs ?? []) as Array<Record<string, string | null>>)[0]
    if (sub) {
      const status = String(sub.status ?? "")
      const live = LIVE_SUB_STATUSES.has(status) && status !== "past_due" && !sub.cancel_at
      const paidThrough = status === "past_due" ? paidThroughFor("payment_suspension", sub) : paidThroughFor("cancel_requested", sub)
      if (!live && paidThrough && Date.parse(paidThrough) <= now.getTime()) {
        return { ok: false, final: false, why: "The workspace's plan has ended its paid period — coordinated posts are paused until it is renewed." }
      }
    }
    return st
  }
}

/**
 * WHO A PAYER SPONSORS (wave 159 round QZ, lane QC1 — the ONE rule, moved unchanged out of the dependent loop in computeSponsorDependentGraph so the seat
 * ledger (lib/kernel/seat-usage.ts resolveSeatLedger) and the conversion read the same answer). A PRODUCER seat (agent / team lead)
 * is SPONSORED — the brokerage's subscription pays it for the person. The payer's own finance admins, and on a solo or team plan the
 * account holder (its team lead), ARE the payer — never their own dependent. Anything else is not a sponsored producer seat.
 * Returns null for a sponsored seat, else which exclusion applies and the sentence the conversion records.
 */
export function sponsorSeatExclusion(userType: string | null | undefined, payerTier: string | null | undefined): { kind: "payer_admin" | "account_holder" | "not_producer"; why: string } | null {
  const t = String(userType ?? "")
  if (BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(t)) return { kind: "payer_admin", why: `payer admin (${userType})` }
  // A SOLO / TEAM payer's own account holder (its team lead) IS the payer — never its own dependent. In a brokerage, a team lead
  // is a sponsored producer seat and stays eligible.
  if ((payerTier === "team" || payerTier === "solo_agent") && TENANT_COMMERCE_ADMIN_USER_TYPES.has(t)) return { kind: "account_holder", why: `the ${payerTier} payer's own account holder` }
  if (!(PRODUCER_SEAT_ROLES as readonly string[]).includes(t)) return { kind: "not_producer", why: `not a sponsored producer seat (${userType})` }
  return null
}
