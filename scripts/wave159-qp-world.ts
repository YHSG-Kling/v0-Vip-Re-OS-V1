/**
 * scripts/wave159-qp-world.ts — WAVE 159 ROUND QZ, LANE QP. The ONE fake world both QP proofs read: the guard
 * (scripts/wave159-qp-guard.ts) drives the product doors on it, and the screens (scripts/wave159-qp-screens.ts) render the real
 * pages from what those same doors return on it. Three customers and a demo showroom, their people and work, platform staff,
 * and planted secrets / payment instruments a support payload must never carry. Every name, address and number is fake.
 * Dates derive from the run's own clock (RUN); nothing here is judged against a calendar date.
 */
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

// ── the world: three customers and a demo, tenant users, platform staff (fixed uuid-shaped ids) ─────────────────────────────
export const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
export const BA = id("1", 1), BB = id("1", 2), BC = id("1", 3), BDEMO = id("1", 9)
export const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3), LC1 = id("2", 4)
export const U_OWN = id("a", 1), U_ADM = id("a", 2), U_AG1 = id("a", 3), U_AG2 = id("a", 4), U_FORGED = id("a", 5), U_AGB = id("b", 1)
export const U_SUP = id("5", 1), U_SUP2 = id("5", 2), U_MKT = id("5", 3), U_SUPER = id("5", 4)
export const AG1 = id("c", 1), AG2 = id("c", 2), AGB = id("c", 3)
export const T_OPEN = id("6", 1), T_OTHER = id("6", 2), T_CLOSED = id("6", 3), T_INTERNAL = id("6", 4), F_OPEN = id("6", 5), E_OPEN = id("6", 6)
export const LS_A1 = id("8", 1), LS_A2 = id("8", 2), LS_B1 = id("8", 3)
export const RUN = Date.now()
export const at = (minutes: number) => new Date(RUN + minutes * 60_000).toISOString()
export const NOTE = "The agent says a listing vanished from her list after the office move"
// Planted secrets and payment instruments — each sits in a stored row a support payload could carry.
export const PLANTED = {
  stripeKey: "sk_live_PLANTEDsecret0001", twilioSid: `AC${"0123456789abcdef".repeat(2)}`, card: "4242424242424242",
  customer: "cus_PLANTEDcust01", invoice: "in_PLANTEDinv0001", refund: "re_PLANTEDrefund1", credKey: "sk_live_PLANTEDcred0002", webhookSecret: "whsec_PLANTEDhook01",
}
export const CONSUMER_EMAIL = "buyer.one@example.test"
export const FILLER = 25

export function seedOf(): Record<string, Row[]> {
  const usr = (uid: string, b: string | null, t: string | null, extra: Partial<Row> = {}): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id: null, team_id: null, status: "active", deleted_at: null, first_name: `Person ${uid.slice(-2)}`, last_name: "Example", email: `seat-${uid.slice(-2)}@example.test`, created_at: at(-1000), ...extra })
  const filler = Array.from({ length: FILLER }, (_, i) => usr(id("f", i + 1), BA, "agent", { first_name: `Agent ${String(i + 1).padStart(2, "0")}`, created_at: at(-900 + i) }))
  // WAVE 159 round QZ (lane FJ): Gamma's people. The directory counted members from v_brokerage_onboarding_progress (seeded "5"
  // below) and this world gave Gamma no user rows at all; the directory now counts the people themselves (the view's join
  // inflates by invitations — app/actions/superadmin/brokerage-management.ts readPeopleByBrokerage), so the world carries the
  // five it always claimed. Nothing about Gamma's health changes: five working seats, as before.
  const gamma = Array.from({ length: 5 }, (_, i) => usr(id("4", 21 + i), BC, "agent", { first_name: `Gamma agent ${i + 1}`, created_at: at(-800 + i) }))
  return {
    brokerages: [
      { id: BA, name: "Alpha Realty", slug: "alpha-realty", plan_tier: "multi_location", status: "active", signup_source: "self_serve", onboarding_status: "in_progress", is_demo: false, city: "Pace", state: "FL", created_at: at(-5000), trial_ends_at: null, cancelled_at: null,
        twilio_subaccount_sid: PLANTED.twilioSid,
        billing_metadata: { provisioning: { steps: { create_owner: { status: "done" }, connect_billing: { status: "pending" } } }, stripe_secret: PLANTED.stripeKey, processor_ref: PLANTED.customer, card_number: PLANTED.card } },
      { id: BB, name: "Beta Homes", slug: "beta-homes", plan_tier: "team", status: "active", signup_source: "superadmin", onboarding_status: "completed", is_demo: false, city: "Navarre", state: "FL", created_at: at(-4000), billing_metadata: {} },
      { id: BC, name: "Gamma Group", slug: "gamma-group", plan_tier: "brokerage", status: "active", signup_source: "partner", onboarding_status: "completed", is_demo: null, city: "Destin", state: "FL", created_at: at(-3000), billing_metadata: {} },
      { id: BDEMO, name: "Showroom", slug: "showroom", plan_tier: "solo_agent", status: "active", signup_source: "superadmin", onboarding_status: "pending", is_demo: true, city: null, state: null, created_at: at(-2000), billing_metadata: {} },
    ],
    users: [
      usr(U_OWN, BA, "broker_owner", { first_name: "Dana", last_name: "Reyes" }), usr(U_ADM, BA, "admin", { first_name: "Sam", last_name: "Ortiz" }), usr(U_AG1, BA, "agent", { location_id: LA1, first_name: "Maya", last_name: "Lin" }), usr(U_AG2, BA, "agent", { location_id: LA2, first_name: "Theo", last_name: "Grant" }),
      // A TENANT user who wrote platform_role onto their own row (the shape OWNER SQL m1373 stops at the database).
      usr(U_FORGED, BA, "broker_owner", { platform_role: "support", first_name: "Riley", last_name: "Shaw" }),
      ...filler,
      usr(U_AGB, BB, "agent", { location_id: LB1, first_name: "Jordan", last_name: "Park" }),
      ...gamma,
      // platform staff: platform_role only, no brokerage (CLAUDE.md §4)
      usr(U_SUP, null, "support", { platform_role: "support" }), usr(U_SUP2, null, "support", { platform_role: "support" }),
      usr(U_MKT, null, "system", { platform_role: "marketing" }), usr(U_SUPER, null, "admin", { platform_role: "superadmin" }),
    ],
    locations: [
      { id: LA1, brokerage_id: BA, name: "Pace office", city: "Pace", state: "FL", status: "active", seat_cap: 20, managing_broker_user_id: null },
      { id: LA2, brokerage_id: BA, name: "Navarre office", city: "Navarre", state: "FL", status: "active", seat_cap: null, managing_broker_user_id: null },
      { id: LB1, brokerage_id: BB, name: "Beta main", status: "active", managing_broker_user_id: null },
      { id: LC1, brokerage_id: BC, name: "Gamma main", status: "active", managing_broker_user_id: null },
    ],
    teams: [{ id: id("7", 1), brokerage_id: BA, name: "Coastal team", location_id: LA1, team_lead_id: U_OWN, deleted_at: null }],
    organization_members: [{ id: id("7", 2), brokerage_id: BA, user_id: U_OWN, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null }],
    user_role_assignments: [], team_members: [], transaction_coordinators: [], transaction_assignments: [],
    agents: [
      { id: AG1, user_id: U_AG1, brokerage_id: BA, team_id: null, location_id: LA1, is_active: true },
      { id: AG2, user_id: U_AG2, brokerage_id: BA, team_id: null, location_id: LA2, is_active: true },
      { id: AGB, user_id: U_AGB, brokerage_id: BB, team_id: null, location_id: LB1, is_active: true },
    ],
    transactions: [
      { id: id("d", 1), brokerage_id: BA, agent_id: AG1, deleted_at: null, status: "active" },
      { id: id("d", 2), brokerage_id: BA, agent_id: AG2, deleted_at: null, status: "active" },
      { id: id("d", 3), brokerage_id: BA, agent_id: AG2, deleted_at: null, status: "closed" },
      { id: id("d", 4), brokerage_id: BB, agent_id: AGB, deleted_at: null, status: "active" },
    ],
    listings: [
      { id: LS_A1, brokerage_id: BA, agent_id: AG1, address: "12 Elm Street", city: "Pace", state: "FL", status: "active", deleted_at: null },
      { id: LS_A2, brokerage_id: BA, agent_id: AG2, address: "40 Bay Road", city: "Navarre", state: "FL", status: "active", deleted_at: null },
      { id: LS_B1, brokerage_id: BB, agent_id: AGB, address: "9 Other Lane", city: "Navarre", state: "FL", status: "active", deleted_at: null },
    ],
    contacts: [
      { id: id("9", 1), contact_id: id("9", 11), brokerage_id: BA, agent_id: AG1, email: CONSUMER_EMAIL, phone: "+18505551234", deleted_at: null },
      { id: id("9", 2), contact_id: id("9", 12), brokerage_id: BA, agent_id: AG2, email: "buyer.two@example.test", phone: null, deleted_at: null },
      { id: id("9", 3), contact_id: id("9", 13), brokerage_id: BB, agent_id: AGB, email: "other@example.test", phone: null, deleted_at: null },
    ],
    leads: [{ id: id("9", 21), brokerage_id: BA, agent_id: null }, { id: id("9", 22), brokerage_id: BA, agent_id: AG1 }],
    marketing_campaigns: [{ id: id("9", 31), brokerage_id: BA, status: "active" }],
    activities: [
      { id: id("4", 1), brokerage_id: BA, listing_id: LS_A1, entity_type: "listing", entity_id: LS_A1, activity_type: "seller.decision.transition", metadata: { to_state: "SELLER_PRESENTATION_READY", payment_note: PLANTED.card }, created_at: at(-120) },
    ],
    support_tickets: [
      { id: T_OPEN, brokerage_id: BA, lane: "tenant_to_platform", status: "open", subject: "Listing missing from agent list", priority: "high", created_at: at(-60) },
      { id: T_OTHER, brokerage_id: BB, lane: "tenant_to_platform", status: "open", subject: "Billing question", priority: "medium", created_at: at(-50) },
      { id: T_CLOSED, brokerage_id: BA, lane: "tenant_to_platform", status: "closed", subject: "Old question", priority: "low", created_at: at(-4000) },
      { id: T_INTERNAL, brokerage_id: BA, lane: "user_to_brokerage", status: "open", subject: "Agent asks her broker", priority: "low", created_at: at(-40) },
    ],
    platform_sentinel_actions: [{ id: F_OPEN, brokerage_id: BA, title: "Seat count above plan", status: "proposed", severity: "warn", created_at: at(-30) }],
    automation_errors: [{ id: E_OPEN, brokerage_id: BA, workflow_name: "listing_sync", error_message: "Provider answered 401", severity: "high", status: "open", created_at: at(-20) }],
    connector_health_log: [{ id: id("3", 1), brokerage_id: BA, provider: "listing_feed", status: "error", checked_at: at(-10), error: "Unauthorized", http_status: 401 }],
    tenant_custom_domains: [{ id: id("3", 2), brokerage_id: BA, domain: "alpharealty.example", status: "verified", verified_at: at(-900), error_detail: null }],
    tenant_phone_numbers: [{ id: id("3", 3), brokerage_id: BA, phone_number: "+18505550100", department: "front_desk", is_active: true, twilio_number_sid: "PN0123456789abcdef0123456789abcdef" }],
    integration_credentials: [{ id: id("3", 4), brokerage_id: BA, provider_name: "follow_up_boss", is_active: true, api_key: PLANTED.credKey, api_secret: PLANTED.webhookSecret }],
    subscriptions: [
      { id: id("3", 5), brokerage_id: BA, status: "past_due", tier_id: null, current_period_start: at(-40000), current_period_end: at(3000), trial_end: null, cancel_at: null, extra_seats: 2, custom_seat_limit: null, seat_packages: 0, stripe_customer_id: PLANTED.customer, stripe_subscription_id: "sub_PLANTEDsub001", created_at: at(-40000), updated_at: at(-100) },
      { id: id("3", 6), brokerage_id: BB, status: "active", created_at: at(-30000), updated_at: at(-100) },
      { id: id("3", 7), brokerage_id: BC, status: "active", created_at: at(-20000), updated_at: at(-100) },
    ],
    billing_invoices: [{ id: id("3", 8), brokerage_id: BA, invoice_date: at(-1000), amount_cents: 29900, status: "unpaid", paid_at: null, stripe_invoice_id: PLANTED.invoice, pdf_url: "https://files.example/invoice.pdf" }],
    v_platform_margin: [
      { brokerage_id: BA, mrr_cents: 29900, ai_cost_cents: 1200, margin_cents: 28700, margin_percent: 96, quota_status: "warning", tier_display_name: "Multi-Location" },
      { brokerage_id: BB, mrr_cents: 9900, ai_cost_cents: 100, margin_cents: 9800, margin_percent: 99, quota_status: "ok", tier_display_name: "Team" },
      { brokerage_id: BC, mrr_cents: 19900, ai_cost_cents: 100, margin_cents: 19800, margin_percent: 99, quota_status: "ok", tier_display_name: "Brokerage" },
    ],
    v_brokerage_onboarding_progress: [
      { brokerage_id: BA, team_member_count: 30, pending_invites: 1 }, { brokerage_id: BB, team_member_count: 1, pending_invites: 0 },
      { brokerage_id: BC, team_member_count: 5, pending_invites: 0 }, { brokerage_id: BDEMO, team_member_count: 0, pending_invites: 0 },
    ],
    superadmin_audit_log: [
      { id: id("e", 90), action: "brokerage.refund_issued", actor_user_id: U_SUPER, actor_email: "owner@example.test", target_type: "brokerage", target_id: BA, created_at: at(-3000), details: { reason: "Duplicate charge", stripe_refund_id: PLANTED.refund } },
    ],
    platform_impersonation_sessions: [], ai_subscription_tier: [], platform_role_capability_overrides: [], notifications: [], agent_action_ledger: [],
  }
}
export function world(mutate?: (seed: Record<string, Row[]>) => void, opts: Record<string, unknown> = {}): MemClient {
  const seed = seedOf()
  if (mutate) mutate(seed)
  return memSupabase(seed, { uuidIds: true, stampCreatedAt: true, ...opts } as any)
}
export const rowsOf = (w: MemClient, t: string) => (w.tables[t] ?? []) as Row[]
export const audit = (w: MemClient, action: string) => rowsOf(w, "superadmin_audit_log").filter((r) => r.action === action)
export const sessionsOf = (w: MemClient) => rowsOf(w, "platform_impersonation_sessions")
