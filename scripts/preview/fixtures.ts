/**
 * scripts/preview/fixtures.ts — the INVENTED tenant the preview fixture backend serves (wave 159, round Z, lane ZP).
 *
 * "Larkhaven Realty Group" does not exist. Its two offices, team, people, contacts, homes and figures are made up for
 * screenshots of the running app; nothing here is or was read from any database, and no real brokerage, agent or client
 * is named. A second tenant, "Quietwater Realty", is deliberately EMPTY (one owner seat, nothing else) so every page can
 * also be rendered in its empty state.
 *
 * Every id is deterministic (`fx(<section>, n)`), so a screenshot taken twice shows the same rows.
 * NEVER imported by app/ or lib/.
 */

import type { Db, Row } from "./postgrest"

/** Deterministic uuid: section code (2 hex) + serial. e.g. fx("b1", 1) → 0000b101-0000-4000-8000-000000000001 */
export function fx(section: string, n: number): string {
  const s = section.padStart(2, "0").slice(0, 2)
  return `0000${s}${String(1).padStart(2, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`
}

/**
 * "Now" for relative dates (the capture day). Fixed for the guards that import these fixtures (deterministic). A capture
 * run sets PREVIEW_NOW to its own day: the app under capture reads the REAL clock, and a fixture world frozen on Dec 14
 * photographed ten days later showed a "scheduled" open house that had ended and an expected close already passed — dates
 * no live writer produces relative to its own clock (round QZ pass 5, the 1d67 captures).
 */
const PREVIEW_NOW = process.env.PREVIEW_NOW ? Date.parse(process.env.PREVIEW_NOW) : NaN
export const NOW = Number.isFinite(PREVIEW_NOW) ? PREVIEW_NOW : Date.parse("2026-12-14T15:00:00.000Z")
export const iso = (daysFromNow: number, hour = 15) => new Date(NOW + daysFromNow * 86_400_000 + (hour - 15) * 3_600_000).toISOString()
export const day = (daysFromNow: number) => iso(daysFromNow).slice(0, 10)

export const TENANT = fx("b1", 1)
export const EMPTY_TENANT = fx("b1", 2)
export const OFFICE_HARBOR = fx("c1", 1)
export const OFFICE_CEDAR = fx("c1", 2)
export const TEAM_COASTLINE = fx("c2", 1)
export const TEAM_RIDGE = fx("c2", 2)

export interface Persona {
  key: string
  label: string
  userId: string
  email: string
  firstName: string
  lastName: string
  userType: string
  platformRole: string | null
  brokerageId: string | null
  locationId: string | null
  teamId: string | null
  agentId: string | null
  /** the contact a portal persona IS (contacts.id) */
  contactId?: string
  /** the vendor a vendor seat stands for (user_role_assignments.vendor_id → vendors.id; a lender or title agent is a VENDOR
   *  CATEGORY, never a user type — CLAUDE.md §4) */
  vendorId?: string
}

const U = (n: number) => fx("a1", n)
const A = (n: number) => fx("a2", n)

export const PERSONAS: Record<string, Persona> = {
  owner:        { key: "owner", label: "Broker owner", userId: U(1), email: "dana.whitfield@larkhaven.example", firstName: "Dana", lastName: "Whitfield", userType: "broker_owner", platformRole: null, brokerageId: TENANT, locationId: null, teamId: null, agentId: null },
  officeBroker: { key: "officeBroker", label: "Office broker (Harbor office)", userId: U(2), email: "marcus.ellery@larkhaven.example", firstName: "Marcus", lastName: "Ellery", userType: "broker", platformRole: null, brokerageId: TENANT, locationId: OFFICE_HARBOR, teamId: null, agentId: null },
  teamLead:     { key: "teamLead", label: "Team lead (Coastline Collective)", userId: U(3), email: "priya.nandakumar@larkhaven.example", firstName: "Priya", lastName: "Nandakumar", userType: "team_lead", platformRole: null, brokerageId: TENANT, locationId: OFFICE_HARBOR, teamId: TEAM_COASTLINE, agentId: A(3) },
  agent:        { key: "agent", label: "Agent (Jordan Reyes)", userId: U(4), email: "jordan.reyes@larkhaven.example", firstName: "Jordan", lastName: "Reyes", userType: "agent", platformRole: null, brokerageId: TENANT, locationId: OFFICE_HARBOR, teamId: TEAM_COASTLINE, agentId: A(4) },
  agentCedar:   { key: "agentCedar", label: "Agent (Cedar Hills office)", userId: U(5), email: "sam.okafor@larkhaven.example", firstName: "Sam", lastName: "Okafor", userType: "agent", platformRole: null, brokerageId: TENANT, locationId: OFFICE_CEDAR, teamId: TEAM_RIDGE, agentId: A(5) },
  tc:           { key: "tc", label: "Transaction coordinator", userId: U(6), email: "lena.brandt@larkhaven.example", firstName: "Lena", lastName: "Brandt", userType: "tc", platformRole: null, brokerageId: TENANT, locationId: OFFICE_HARBOR, teamId: null, agentId: null },
  compliance:   { key: "compliance", label: "Compliance officer", userId: U(7), email: "grace.halvorsen@larkhaven.example", firstName: "Grace", lastName: "Halvorsen", userType: "compliance_officer", platformRole: null, brokerageId: TENANT, locationId: null, teamId: null, agentId: null },
  platform:     { key: "platform", label: "Platform support staff", userId: U(8), email: "theo.marsh@platform.example", firstName: "Theo", lastName: "Marsh", userType: "support", platformRole: "support", brokerageId: null, locationId: null, teamId: null, agentId: null },
  seller:       { key: "seller", label: "Seller (portal)", userId: U(9), email: "helen.castillo@mail.example", firstName: "Helen", lastName: "Castillo", userType: "contact", platformRole: null, brokerageId: TENANT, locationId: null, teamId: null, agentId: null, contactId: fx("d1", 1) },
  buyer:        { key: "buyer", label: "Buyer (portal)", userId: U(10), email: "aisha.morgan@mail.example", firstName: "Aisha", lastName: "Morgan", userType: "contact", platformRole: null, brokerageId: TENANT, locationId: null, teamId: null, agentId: null, contactId: fx("d1", 2) },
  emptyOwner:   { key: "emptyOwner", label: "Broker owner, EMPTY tenant", userId: U(11), email: "owner@quietwater.example", firstName: "Rowan", lastName: "Pike", userType: "broker_owner", platformRole: null, brokerageId: EMPTY_TENANT, locationId: null, teamId: null, agentId: null },
  // wave 159 round QZ (lane QU0): the seats the route manifest found with no capture persona — platform administration
  // (superadmin pages) and the three vendor portals (a lender and a title agent are vendor CATEGORIES on a 'vendor' seat).
  platformAdmin: { key: "platformAdmin", label: "Platform administrator (superadmin)", userId: U(13), email: "ines.carver@platform.example", firstName: "Ines", lastName: "Carver", userType: "admin", platformRole: "superadmin", brokerageId: null, locationId: null, teamId: null, agentId: null },
  vendor:       { key: "vendor", label: "Vendor — photographer (portal)", userId: U(14), email: "kai.ortega@lumenphoto.example", firstName: "Kai", lastName: "Ortega", userType: "vendor", platformRole: null, brokerageId: TENANT, locationId: null, teamId: null, agentId: null, vendorId: fx("a5", 1) },
  lender:       { key: "lender", label: "Lender (vendor seat, category lender)", userId: U(15), email: "nora.vance@harborlinelending.example", firstName: "Nora", lastName: "Vance", userType: "vendor", platformRole: null, brokerageId: TENANT, locationId: null, teamId: null, agentId: null, vendorId: fx("a5", 2) },
  titleAgent:   { key: "titleAgent", label: "Title agent (vendor seat, category title)", userId: U(16), email: "omar.reed@keystonetitle.example", firstName: "Omar", lastName: "Reed", userType: "vendor", platformRole: null, brokerageId: TENANT, locationId: null, teamId: null, agentId: null, vendorId: fx("a5", 3) },
  emptyAgent:   { key: "emptyAgent", label: "Agent, EMPTY tenant", userId: U(12), email: "agent@quietwater.example", firstName: "Ari", lastName: "Lund", userType: "agent", platformRole: null, brokerageId: EMPTY_TENANT, locationId: null, teamId: null, agentId: A(12) },
}

/**
 * Seller-private figures the fixture plants on listings, showings and the buyer's own offer. The buyer portal must show
 * none of them; SELLER_PRIVATE_CANARIES are the exact tokens the capture searches for in its rendered text and payload.
 */
export const SELLER_PRIVATE = {
  walkawayPrice: 401237,
  showingInstructions: "Lockbox on the side gate, code KX-4417",
  appointmentNotes: "Seller asks for 2 hours notice; dog in the garage",
  accessCode: "KX-4417",
  sellerNotes: "Seller prefers weekday afternoons only",
  sellerNetEstimate: 387654,
  sellerPresentationNote: "Seller will take 515k if closing is before the holidays",
} as const
export const SELLER_PRIVATE_CANARIES: readonly string[] = ["401,237", "401237", "KX-4417", "2 hours notice", "weekday afternoons only", "387,654", "387654", "515k if closing"]

// ─── a tiny seeded PRNG so the generated rows never change between runs ─────────────────────────────────────────
function prng(seed: number) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }
}

const FIRST = ["Olivia", "Mateo", "Hannah", "Elijah", "Camila", "Noah", "Grace", "Leo", "Nora", "Isaac", "Maya", "Caleb", "Zoe", "Owen", "Lucia", "Ethan", "Ruby", "Miles", "Ivy", "Adrian", "Clara", "Theo", "Julia", "Felix", "Sienna", "Henry", "Ada", "Jonah", "Elena", "Silas"]
const LAST = ["Bennett", "Alvarez", "Kowalski", "Fairbanks", "Delgado", "Nakamura", "Osei", "Hollis", "Marchetti", "Sutherland", "Varga", "Lindqvist", "Abernathy", "Quintero", "Rasmussen", "Takahashi", "Whitlock", "Gallagher", "Ibarra", "Mbeki", "Larsen", "Castellano", "Pemberton", "Duvall", "Achebe", "Romero", "Kessler", "Novak", "Haddad", "Ferreira"]
const STREETS = ["Marsh Hawk Lane", "Tidewater Drive", "Sandpiper Court", "Old Ferry Road", "Heron Bay Way", "Driftwood Place", "Lantern Point Road", "Cypress Bend", "Saltmeadow Lane", "Keel Street", "Bluffview Terrace", "Oyster Shell Road", "Windward Circle", "Pelican Row", "Seagrass Avenue", "Harbor Light Drive", "Cedar Hollow Lane", "Ridgecrest Way", "Mill Pond Road", "Larkspur Court"]
const CITIES = [["Port Wren", "34201"], ["Port Wren", "34203"], ["Cedar Hills", "34210"], ["Bayhollow", "34215"], ["Larkhaven Beach", "34218"]]

export function buildFixtures(): Db {
  const rnd = prng(159)
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]
  const db: Db = {}
  const put = (t: string, r: Row) => { (db[t] ??= []).push(r) }

  // ── tenants ────────────────────────────────────────────────────────────────────────────────────────────────────
  put("brokerages", {
    id: TENANT, name: "Larkhaven Realty Group", slug: "larkhaven-realty", dba: "Larkhaven Realty", plan_tier: "multi_location", status: "active", is_active: true, is_demo: false,
    city: "Port Wren", state: "FL", zip: "34201", address: "200 Harbor Light Drive", phone: "(555) 010-2200", email: "hello@larkhaven.example", website: "https://larkhaven.example",
    // An invented number in the shape Florida's DBPR gives a brokerage CORPORATION ("CQ" + seven digits). It was
    // "BK-0000000", which read as a placeholder on the brokerage profile (wave 159 round QZ, lane FX, item FX5).
    primary_color: "#1F4E5F", logo_url: null, license_number: "CQ1059159", license_state: "FL", onboarding_status: "completed", offers_cda: true,
    billing_metadata: { provisioning: { owner_user_id: PERSONAS.owner.userId, source: "preview_fixture" } },
    default_assignment_method: "round_robin", commission_payout_timing: "at_closing_per_cda", created_at: iso(-400), updated_at: iso(-3), trial_ends_at: null,
  })
  put("brokerages", {
    id: EMPTY_TENANT, name: "Quietwater Realty", slug: "quietwater-realty", plan_tier: "brokerage", status: "active", is_active: true, is_demo: false,
    city: "Bayhollow", state: "FL", zip: "34215", onboarding_status: "completed", primary_color: "#3B5B4A",
    billing_metadata: { provisioning: { owner_user_id: PERSONAS.emptyOwner.userId, source: "preview_fixture" } }, created_at: iso(-30), updated_at: iso(-30),
  })
  for (const [id, b] of [[TENANT, "pro"], [EMPTY_TENANT, "pro"]] as const) {
    put("subscriptions", { id: fx("b2", id === TENANT ? 1 : 2), brokerage_id: id, status: "active", tier_id: b, current_period_start: iso(-14), current_period_end: iso(16), created_at: iso(-400), updated_at: iso(-14) })
  }

  // ── offices & teams ────────────────────────────────────────────────────────────────────────────────────────────
  put("locations", { id: OFFICE_HARBOR, brokerage_id: TENANT, name: "Harbor Office", office_code: "HBR", city: "Port Wren", state: "FL", address: "200 Harbor Light Drive", status: "active", managing_broker_user_id: PERSONAS.officeBroker.userId, created_at: iso(-400), updated_at: iso(-20) })
  put("locations", { id: OFFICE_CEDAR, brokerage_id: TENANT, name: "Cedar Hills Office", office_code: "CDH", city: "Cedar Hills", state: "FL", address: "18 Cedar Hollow Lane", status: "active", managing_broker_user_id: null, created_at: iso(-300), updated_at: iso(-20) })
  put("teams", { id: TEAM_COASTLINE, brokerage_id: TENANT, location_id: OFFICE_HARBOR, name: "Coastline Collective", team_lead_id: PERSONAS.teamLead.userId, deleted_at: null, created_at: iso(-200), updated_at: iso(-10) })
  put("teams", { id: TEAM_RIDGE, brokerage_id: TENANT, location_id: OFFICE_CEDAR, name: "Ridgeline Partners", team_lead_id: null, deleted_at: null, created_at: iso(-180), updated_at: iso(-10) })

  // ── people ─────────────────────────────────────────────────────────────────────────────────────────────────────
  for (const p of Object.values(PERSONAS)) {
    put("users", {
      id: p.userId, email: p.email, first_name: p.firstName, last_name: p.lastName, user_type: p.userType, role: p.userType, platform_role: p.platformRole,
      brokerage_id: p.brokerageId, location_id: p.locationId, team_id: p.teamId, status: "active", is_contact: p.userType === "contact", deleted_at: null,
      phone: "(555) 010-" + String(1000 + Number(p.userId.slice(-2))).slice(-4), created_at: iso(-300), updated_at: iso(-2),
    })
    if (p.agentId) {
      // onboarding_status (wave 159 round QZ, lane UD — FIXTURE): the main tenant's agents finished AND were certified (their
      // agent_onboarding records below are completed), so "completed" is right for them. The EMPTY tenant's agent holds the fresh
      // day-1 record the seat flow writes, and the seat flow writes this column "not_started" beside it (lib/kernel/users.ts
      // inviteTenantMember). "completed" there said the agent was already certified (the certify door's rule,
      // lib/onboarding/onboarding-roster.ts isAgentCertified) on day 1 at 0% — a pair no live writer produces: certifyAgent stamps
      // the record it certifies, and completeOnboarding completes it.
      put("agents", {
        id: p.agentId, user_id: p.userId, brokerage_id: p.brokerageId, location_id: p.locationId, team_id: p.teamId, is_active: true, onboarding_status: p.brokerageId === TENANT ? "completed" : "not_started",
        license_number: "SL-" + p.userId.slice(-6), license_state: "FL", start_date: day(-700), years_experience: p.key === "teamLead" ? 11 : 4, commission_split: 70,
        ytd_gci: 0, ytd_transactions: 0, specializations: ["coastal homes", "first-time buyers"], languages: ["en", "es"],
        created_at: iso(-700), updated_at: iso(-2),
      })
    }
    if (p.brokerageId && p.userType !== "contact") {
      put("user_role_assignments", { id: fx("a3", Number(p.userId.slice(-2))), user_id: p.userId, role: p.userType, brokerage_id: p.brokerageId, agent_id: p.agentId, team_id: p.teamId, vendor_id: p.vendorId ?? null, created_at: iso(-300) })
    }
  }
  // the three vendor seats' vendors (wave 159 round QZ, lane QU0) — one photographer, one lender, one title company
  for (const [n, name, category, email] of [
    [1, "Lumen Coastal Photography", "photographer", PERSONAS.vendor.email],
    [2, "Harborline Lending", "lender", PERSONAS.lender.email],
    [3, "Keystone Title & Escrow", "title", PERSONAS.titleAgent.email],
  ] as const) {
    put("vendors", { id: fx("a5", n), brokerage_id: TENANT, name, category, email, phone: `(555) 016-10${n}0`, status: "active", access_level: "transaction_only", visible_in_portal: true, preferred: n === 2, rating: 4.8, created_at: iso(-200), updated_at: iso(-3) })
  }
  // the owner's recorded tenant leadership grant; the office broker's office grant; the team lead's team grant
  put("organization_members", { id: fx("a4", 1), brokerage_id: TENANT, user_id: PERSONAS.owner.userId, scope_kind: "tenant", access_level: "leadership", source: "provisioning", revoked_at: null, joined_at: iso(-400) })
  put("organization_members", { id: fx("a4", 2), brokerage_id: TENANT, user_id: PERSONAS.officeBroker.userId, scope_kind: "location", location_id: OFFICE_HARBOR, access_level: "leadership", source: "admin_grant", revoked_at: null, joined_at: iso(-300) })
  put("organization_members", { id: fx("a4", 3), brokerage_id: TENANT, user_id: PERSONAS.teamLead.userId, scope_kind: "team", team_id: TEAM_COASTLINE, access_level: "leadership", source: "admin_grant", revoked_at: null, joined_at: iso(-200) })
  put("organization_members", { id: fx("a4", 4), brokerage_id: EMPTY_TENANT, user_id: PERSONAS.emptyOwner.userId, scope_kind: "tenant", access_level: "leadership", source: "provisioning", revoked_at: null, joined_at: iso(-30) })

  // more agents in the roster (no login personas) so rosters and leaderboards are believable
  const rosterAgents: Array<{ agentId: string; userId: string; office: string; team: string | null; name: [string, string] }> = [
    { agentId: A(3), userId: PERSONAS.teamLead.userId, office: OFFICE_HARBOR, team: TEAM_COASTLINE, name: ["Priya", "Nandakumar"] },
    { agentId: A(4), userId: PERSONAS.agent.userId, office: OFFICE_HARBOR, team: TEAM_COASTLINE, name: ["Jordan", "Reyes"] },
    { agentId: A(5), userId: PERSONAS.agentCedar.userId, office: OFFICE_CEDAR, team: TEAM_RIDGE, name: ["Sam", "Okafor"] },
  ]
  const extra: Array<[string, string, string, string | null]> = [["Bianca", "Ortega", OFFICE_HARBOR, TEAM_COASTLINE], ["Wes", "Halloran", OFFICE_HARBOR, null], ["Mina", "Sorensen", OFFICE_CEDAR, TEAM_RIDGE], ["Darius", "Kemp", OFFICE_CEDAR, null]]
  extra.forEach(([f, l, office, team], i) => {
    const userId = U(20 + i), agentId = A(20 + i)
    put("users", { id: userId, email: `${f.toLowerCase()}.${l.toLowerCase()}@larkhaven.example`, first_name: f, last_name: l, user_type: "agent", role: "agent", brokerage_id: TENANT, location_id: office, team_id: team, status: "active", deleted_at: null, created_at: iso(-500 + i * 40), updated_at: iso(-4) })
    put("agents", { id: agentId, user_id: userId, brokerage_id: TENANT, location_id: office, team_id: team, is_active: true, onboarding_status: "completed", license_state: "FL", years_experience: 2 + i * 3, ytd_gci: 0, ytd_transactions: 0, commission_split: 70, created_at: iso(-500 + i * 40), updated_at: iso(-4) })
    put("user_role_assignments", { id: fx("a3", 20 + i), user_id: userId, role: "agent", brokerage_id: TENANT, agent_id: agentId, team_id: team, created_at: iso(-500) })
    rosterAgents.push({ agentId, userId, office, team, name: [f, l] })
  })

  // ── agent onboarding records (wave 159 round QZ, lane SD — FIXTURE gap) ──────────────────────────────────────────────
  // The seat flow writes one agent_onboarding row with every agent seat (lib/kernel/users.ts inviteTenantMember, step 4 —
  // UNIQUE(agent_id), status in_progress, day 1), and the agent's own onboarding page creates it on first open
  // (lib/kernel/agent-onboarding.ts). The fixture seated 7 agents with agents.onboarding_status "completed" and wrote NO
  // record, so the owner's onboarding screen read "7 agents, none with an onboarding record" — a state no writer produces
  // for a seated, completed agent. Each agent now has its record: the main tenant's agents finished it (agreeing with their
  // agents.onboarding_status), and any other tenant's agent holds the fresh day-1 record the seat flow writes.
  ;(db["agents"] ?? []).forEach((a, i) => {
    const done = a.brokerage_id === TENANT
    put("agent_onboarding", {
      id: fx("a9", i + 1), agent_id: a.id, user_id: a.user_id, brokerage_id: a.brokerage_id,
      status: done ? "completed" : "in_progress", completion_percentage: done ? 100 : 0, current_day: done ? 30 : 1,
      certification_achieved: done, certified_at: done ? iso(-400 + i * 10) : null,
      start_date: done ? day(-460 + i * 10) : day(-3), additional_data: {}, additional_settings: {},
      created_at: done ? iso(-460 + i * 10) : iso(-3), updated_at: done ? iso(-400 + i * 10) : iso(-3),
    })
  })

  // ── contacts: assigned to agents by office/team (leads belong to the brokerage, below) ──────────────────────────
  const portalPeople: Array<{ id: string; first: string; last: string; type: string; persona: string; agent: number }> = [
    { id: PERSONAS.seller.contactId!, first: "Helen", last: "Castillo", type: "seller", persona: "downsize", agent: 1 },
    { id: PERSONAS.buyer.contactId!, first: "Aisha", last: "Morgan", type: "buyer", persona: "first_time", agent: 1 },
  ]
  const contacts: Row[] = []
  portalPeople.forEach((p, i) => {
    const ag = rosterAgents[p.agent]
    contacts.push({
      id: p.id, contact_id: fx("d2", i + 1), brokerage_id: TENANT, agent_id: ag.agentId, location_id: ag.office, team_id: ag.team, user_id: i === 0 ? PERSONAS.seller.userId : PERSONAS.buyer.userId,
      first_name: p.first, last_name: p.last, email: i === 0 ? PERSONAS.seller.email : PERSONAS.buyer.email, phone: `(555) 014-20${i}0`, contact_type: p.type, contact_persona: p.persona,
      status: "active", lead_temperature: "hot", timeline: "1-3_months", buyer_stage: p.type === "buyer" ? "BUYER_TOURING" : null, lender_status: p.type === "buyer" ? "pre_approved" : null,
      city: "Port Wren", state: "FL", zip_code: "34201", preferred_language: "en", metadata: {}, tags: [p.type, "portal"], created_at: iso(-60 + i), updated_at: iso(-1), last_contacted_at: iso(-2), deleted_at: null,
    })
  })
  for (let i = 0; i < 46; i++) {
    const ag = rosterAgents[i % rosterAgents.length]
    // "sphere" is a TAG, not a contact_type (m1361: contact_type is one of four; a sphere contact holds no type and the
    // `sphere` tag, as captureContact writes it). The tag line below keeps `[type]`, so a sphere contact is still tagged.
    const type = pick(["buyer", "buyer", "seller", "both", "lifetime_customer", "sphere"])
    const [city, zip] = pick(CITIES)
    contacts.push({
      id: fx("d1", 10 + i), contact_id: fx("d2", 10 + i), brokerage_id: TENANT, agent_id: ag.agentId, location_id: ag.office, team_id: ag.team, user_id: null,
      first_name: FIRST[i % FIRST.length], last_name: LAST[(i * 7) % LAST.length], email: `${FIRST[i % FIRST.length].toLowerCase()}.${LAST[(i * 7) % LAST.length].toLowerCase()}@mail.example`,
      phone: `(555) 01${(i % 9) + 1}-${String(3000 + i * 37).slice(-4)}`, contact_type: type === "sphere" ? null : type, contact_persona: pick(["first_time", "upsize", "downsize", "relocated", "investor", "military", "luxury"]),
      status: pick(["active", "active", "nurture", "qualified", "contacted"]), lead_temperature: pick(["hot", "warm", "warm", "cold"]), timeline: pick(["1-3_months", "3-6_months", "6-12_months"]),
      buyer_stage: type === "buyer" ? pick(["BUYER_SEARCHING", "BUYER_TOURING", "BUYER_SEARCH_CONFIGURED", "BUYER_OFFER_ELIGIBLE"]) : null, lender_status: type === "buyer" ? pick(["pre_approved", "needs_pre_approval", "cash"]) : null,
      city, state: "FL", zip_code: zip, preferred_language: i % 9 === 0 ? "es" : "en", metadata: {}, tags: [type], created_at: iso(-200 + i * 4), updated_at: iso(-(i % 12)), last_contacted_at: iso(-(i % 20)), deleted_at: null,
    })
  }
  db.contacts = contacts

  // ── leads (brokerage-owned; the Lead Desk) ─────────────────────────────────────────────────────────────────────
  // Wave 159 round QZ (lane FR-C): a lead's email matches its name ("lucia.haddad@…", not "lead24@…"), at its own example
  // domain so no lead collides with a contact's address; and the four newest leads came in this week.
  // Wave 159 round QZ pass 11 (lane YC, OI-P10-3): every lead here is unassigned, so its Readiness is what a desk seat can do
  // with it now (lib/lead-readiness/readiness-labels.ts unassignedReadinessState) — a consented lead reads "Ready to assign"
  // and is on the Assign button's count, an isa_qualifying one "AI qualifying", the rest "Not qualified yet"; age and the
  // last lead's pending enrichment are warnings, not states. (This comment used to promise three "Ready to assign" and one
  // "AI qualifying" among the newest four, which this data does not hold.) test:wave159-yc derives the counts from this data.
  for (let i = 0; i < 24; i++) {
    const [city, zip] = pick(CITIES)
    const first = FIRST[(i * 3 + 5) % FIRST.length], last = LAST[(i * 5 + 3) % LAST.length]
    const thisWeek = i >= 20
    put("leads", {
      id: fx("e1", i + 1), brokerage_id: TENANT, first_name: first, last_name: last, email: `${first.toLowerCase()}.${last.toLowerCase()}@inbox.example`, phone: `(555) 017-${String(4100 + i * 13).slice(-4)}`,
      lifecycle_state: pick(["unconsented", "isa_qualifying", "isa_qualifying", "consented", "long_term_nurture"]), lead_temperature: pick(["hot", "warm", "cold"]), urgency_level: pick(["hot", "warm", "cool"]),
      timeline: pick(["1-3_months", "3-6_months", "6-12_months"]), source: pick(["Website — home value", "Open house sign-in", "Zillow referral", "Facebook lead ad", "Past client referral"]), source_origin: "brokerage", source_family: "lead",
      city, state: "FL", zip_code: zip, tcpa_consent: i % 3 !== 0, agent_id: null, contact_id: null, is_active: true, status: "active", lead_score: 40 + ((i * 17) % 55), created_at: iso(thisWeek ? -(26 - i) : -30 + i), updated_at: iso(-(i % 6)),
      ...(i === 23 ? { enrichment_status: "pending" } : {}),
    })
  }

  // ── listings ───────────────────────────────────────────────────────────────────────────────────────────────────
  // UNDER CONTRACT AS THE PRODUCT LEAVES IT (wave 159 round QZ, lane YI — owner, 2026-12-26: "Listing status after a
  // compliance-gate deal should go active-under contract"). 120 Marsh Hawk Lane and 157 Tidewater Drive each carry a deal under
  // contract (the first two deals below), and the product's mover moves a listing to UNDER_CONTRACT / `pending` when its deal is
  // made (lib/transactions/offer-bridge.ts moveListingUnderContract) — so both are `pending` here, not `active`. Their deals' contingencies
  // word them: Marsh Hawk "Active Under Contract" (its inspection is open), Tidewater "Pending" (every contingency removed).
  // Jordan listed both, so Jordan's page would hold no home for sale; the ninth listing is Jordan's active home (an address no
  // deal uses — 416 Saltmeadow Lane is an earlier closing's).
  const listingStages: Array<[string, string]> = [["UNDER_CONTRACT", "pending"], ["UNDER_CONTRACT", "pending"], ["COMING_SOON_ACTIVE", "coming_soon"], ["UNDER_CONTRACT", "pending"], ["LISTING_AGREEMENT_SIGNED", "listing_signed"], ["CLOSED", "sold"], ["MLS_ACTIVE", "active"], ["COMING_SOON_PREP", "coming_soon"], ["MLS_ACTIVE", "active"]]
  listingStages.forEach(([stage, status], i) => {
    // The first listing is Helen Castillo's home, and Helen is Jordan's contact (portalPeople above), so Jordan lists it —
    // and presents it (the stored listing presentation below). It was Priya's listing while Jordan's presentation pitched it
    // (wave 159 round QZ, lane FX, item FX6: "120 Marsh Hawk Lane is not the presenting agent's listing").
    const ag = i === 0 ? rosterAgents[1] : rosterAgents[i % rosterAgents.length]
    const [city, zip] = CITIES[i % CITIES.length]
    const price = 389000 + i * 61500
    put("listings", {
      id: fx("f1", i + 1), brokerage_id: TENANT, agent_id: ag.agentId, location_id: ag.office, team_id: ag.team, contact_id: i === 0 ? PERSONAS.seller.contactId : fx("d1", 10 + i),
      address: `${120 + i * 37} ${i === 8 ? "Ridgecrest Way" : STREETS[i]}`, city, state: "FL", zip, list_price: price, bedrooms: 3 + (i % 3), bathrooms: 2 + (i % 2) * 0.5 + (i % 3 === 0 ? 1 : 0), sqft: 1680 + i * 210,
      year_built: 1998 + i * 2, property_type: i % 4 === 3 ? "townhouse" : "single_family", lifecycle_stage: stage, status, mls_number: `PW${2400000 + i * 173}`,
      public_remarks: "Light-filled coastal home a short walk from the marina, with an updated kitchen, a screened lanai and a fenced yard.", listing_date: day(-40 + i * 4), seller_contact_id: i === 0 ? PERSONAS.seller.contactId : null,
      primary_photo_url: null, photos: [], created_at: iso(-90 + i * 6), updated_at: iso(-(i % 5)), deleted_at: null,
    })
  })

  // ── transactions (deals) ──────────────────────────────────────────────────────────────────────────────────────
  // The first four deals are ON the first four listings (listing_id below), so their contract price sits just under that
  // listing's list price (wave 159 round QZ, lane FL: 157 Tidewater Drive was listed at $450,500 and its deal read $649,000;
  // all four linked deals disagreed with their listing — 120 Marsh Hawk was $389,000 listed and $512,000 under contract).
  const dealDefs: Array<[string, string, string, number, number?]> = [["under_contract", "INSPECTION", "buyer", 384000], ["under_contract", "FINANCING_PENDING", "seller", 446000], ["clear_to_close", "CLOSING_PREP", "buyer", 507500], ["active", "UNDER_CONTRACT", "dual", 568000], ["closed", "CLOSED", "seller", 571000], ["closed", "CLOSED", "buyer", 398000], ["pending", "APPRAISAL", "buyer", 462000]]
  // earlier closings this year, so the books, leaderboards and year-to-date figures have a real ledger beneath them
  const earlierClosings: Array<[string, number, number]> = [["seller", 455000, -320], ["buyer", 362500, -290], ["buyer", 518000, -240], ["seller", 689000, -205], ["buyer", 341000, -170], ["dual", 602000, -133], ["seller", 476500, -96], ["buyer", 425000, -61], ["buyer", 389900, -38]]
  for (const [dealType, price, closedDay] of earlierClosings) dealDefs.push(["closed", "CLOSED", dealType, price, closedDay])
  // agent gross this year, accumulated from the SAME ledger rows written below — agents.ytd_gci is a projection of the
  // ledger (lib/commission/reconcile-tracking.ts compares the two), so a made-up figure would put a false
  // "money figures disagree with the ledger" exception on every leadership screen
  const ytdGross = new Map<string, { gross: number; closings: number }>()
  const yearStart = `${new Date(NOW).getUTCFullYear()}-01-01`
  dealDefs.forEach((def, i) => {
    const [status, stage, dealType, price] = def
    const closedDay = def[4] ?? -10 - i
    const ag = rosterAgents[i % rosterAgents.length]
    const c = contacts[(i + 2) % contacts.length]
    // WAVE 159 · ROUND QZ · LANE XB. The seventh deal (Grace Abernathy's purchase, pending its appraisal, $462,000) has NO
    // listing_id: it is a home outside the brokerage's own listings. Its address came from the same street formula as the
    // listings, so it printed "342 Lantern Point Road" — the address of the brokerage's active $758,000 listing, the one this
    // fixture names "the one active listing with no contract on it" (the threads below; Julia's offer; the open-house
    // campaign). The title and lender portals then showed that house Pending while the buyer portal offered a showing on it.
    // A deal ON a tenant listing carries its listing_id (lib/transactions/offer-bridge.ts writes `listing_id: offer.listing_id`),
    // so this unlinked deal gets a street no listing uses. The deal, its loan and its title order are unchanged otherwise.
    const street = i === 6 ? "Larkspur Court" : STREETS[i % STREETS.length]
    // A deal on one of the tenant's listings carries that listing's seller as seller_contact_id — the product's writer resolves
    // it from the listing (lib/transactions/offer-bridge.ts: `sellerContactId = listing.seller_contact_id`, written as
    // `seller_contact_id: sellerContactId`). Only 120 Marsh Hawk Lane's listing names its seller (Helen), so only the first deal
    // gains one: Helen's portal reads her own sale through the kernel's deal gate (clientTransactionFilter), as live would.
    const onListing = i < 4 ? (db.listings ?? []).find((l) => l.id === fx("f1", i + 1)) : null
    const closed = status === "closed"
    const txnId = fx("f2", i + 1)
    const gross = Math.round(price * 0.03)
    put("transactions", {
      id: txnId, brokerage_id: TENANT, agent_id: ag.agentId, contact_id: c.id, listing_id: i < 4 ? fx("f1", i + 1) : null, seller_contact_id: onListing?.seller_contact_id ?? null, client_name: `${c.first_name} ${c.last_name}`,
      deal_name: `${c.first_name} ${c.last_name} — ${120 + i * 37} ${street}`, deal_type: dealType, status, stage, purchase_price: price,
      property_address: `${120 + i * 37} ${street}`, property_city: CITIES[i % CITIES.length][0], property_state: "FL", property_zip: CITIES[i % CITIES.length][1],
      contract_date: day(closed ? closedDay - 38 : -30 + i * 3), estimated_close_date: day(closed ? closedDay : 9 + i * 5), close_date: closed ? day(closedDay) : null, actual_close_date: closed ? day(closedDay) : null,
      commission_percentage: 3, estimated_commission: gross, commission_amount: closed ? gross : null, health_score: closed ? 100 : 62 + i * 5, win_probability: closed ? 100 : 70 + i * 3,
      created_at: iso(closed ? closedDay - 45 : -45 + i * 2), updated_at: iso(closed ? closedDay : -(i % 4)), deleted_at: null,
      // THE CONTRACT'S CONTINGENCIES (wave 159 round QZ, lane YI): the two deals on the listings above under contract carry what the
      // offer bridge copies (financing_type, the days; lib/transactions/contract-terms.ts) and derives (the deadline = contract date +
      // days; offer-bridge.ts deriveContractDeadlines), and Tidewater's the removals the deal page's "Mark removed" records
      // (lib/transactions/contingency-deadlines.ts recordContingencyRemoval). Marsh Hawk: the inspection is open (Helen's buyers'
      // inspection is this week — the thread below), deadline in two days → "Active Under Contract". Tidewater: inspection and
      // financing both removed before their deadlines, no appraisal contingency in the contract → "Pending". The LENDER's
      // appraisal for the loan is still unordered there (the open finding and task below) — that is the loan's, not a contingency.
      ...(i === 0 ? { financing_type: "conventional", inspection_period_days: 32, inspection_deadline: day(2), inspection_contingency_removed_at: null, financing_contingency_days: 45, financing_deadline: day(6), financing_contingency_removed_at: null } : {}),
      ...(i === 1 ? { financing_type: "conventional", inspection_period_days: 15, inspection_deadline: day(-12), inspection_contingency_removed_at: iso(-13), financing_contingency_days: 25, financing_deadline: day(-2), financing_contingency_removed_at: iso(-3) } : {}),
    })
    if (!closed) return
    // the closing's frozen amount of record and its posted shares (70/30 split, paid at closing per the CDA)
    const agentShare = Math.round(gross * 0.7 * 100) / 100
    const brokerageShare = Math.round((gross - agentShare) * 100) / 100
    put("commission_calculations", { id: fx("f4", i + 1), brokerage_id: TENANT, transaction_id: txnId, agent_id: ag.agentId, total_commission: gross, calculation_version: 1, calculated_at: iso(closedDay), breakdown_json: { split: "70/30" } })
    for (const [k, kind, amount] of [[1, "agent", agentShare], [2, "brokerage", brokerageShare]] as const) {
      put("commission_distributions", {
        id: fx("f5", (i + 1) * 10 + k), brokerage_id: TENANT, transaction_id: txnId, agent_id: kind === "agent" ? ag.agentId : null, team_id: kind === "agent" ? ag.team : null,
        distribution_type: kind, entry_type: "entry", calculation_type: "percent", calculation_value: kind === "agent" ? 70 : 30, calculated_amount: amount, source_of_funds: "buyer",
        cap_status: "pre_cap", status: "paid", paid_at: iso(closedDay + 2), created_at: iso(closedDay),
      })
    }
    if (day(closedDay) >= yearStart) {
      const y = ytdGross.get(ag.agentId) ?? { gross: 0, closings: 0 }
      y.gross += gross; y.closings += 1
      ytdGross.set(ag.agentId, y)
    }
  })
  for (const a of db.agents ?? []) {
    if (a.brokerage_id !== TENANT) continue
    const y = ytdGross.get(a.id as string)
    a.ytd_gci = y?.gross ?? 0
    a.ytd_transactions = y?.closings ?? 0
  }

  // ── tasks ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const taskTitles = ["Send the inspection summary to the Morgans", "Ask the lender to order the appraisal for 157 Tidewater Drive", "Call back Olivia Bennett about the pre-approval", "Order the listing photos for Tidewater Drive", "Review the seller disclosure", "Follow up on the open-house sign-ins"]
  taskTitles.forEach((title, i) => {
    const ag = rosterAgents[i % rosterAgents.length]
    put("tasks", { id: fx("f3", i + 1), brokerage_id: TENANT, assigned_to_agent_id: ag.agentId, created_by_agent_id: ag.agentId, assignee_type: "agent", title, transaction_id: i < 3 ? fx("f2", i + 1) : null, status: i === 5 ? "completed" : "pending", priority: i < 2 ? "high" : "medium", due_date: day(i - 1), contact_id: contacts[i + 2].id, created_at: iso(-5 + i), updated_at: iso(-1) })
  })

  // ── seller-private figures, planted as CANARIES ───────────────────────────────────────────────────────────────
  // Every listing carries the seller's walk-away price, the lockbox instructions and the appointment notes; the buyer's
  // own showing request and offer rows carry the seller-side columns those tables have. The capture scans the buyer
  // portal's rendered text AND its server payload for each token (SELLER_PRIVATE_CANARIES) — a hit is a measured leak.
  for (const l of db.listings ?? []) {
    l.seller_walkaway_price = SELLER_PRIVATE.walkawayPrice
    l.showing_instructions = SELLER_PRIVATE.showingInstructions
    l.appointment_notes = SELLER_PRIVATE.appointmentNotes
    l.commission_rate = 2.75
  }

  // ── the buyer portal: Aisha Morgan's saved homes, searches, showings and one offer ─────────────────────────────
  const buyerId = PERSONAS.buyer.contactId!
  const buyerAgent = rosterAgents[1]
  ;[2, 4, 7, 1].forEach((n, i) => {
    const l = (db.listings ?? [])[n - 1]
    put("saved_properties", {
      id: fx("f6", i + 1), brokerage_id: TENANT, contact_id: buyerId, user_id: PERSONAS.buyer.userId, listing_id: l.id, property_address: l.address, city: l.city, state: "FL", list_price: l.list_price,
      bedrooms: l.bedrooms, bathrooms: l.bathrooms, sqft: l.sqft, property_type: l.property_type, primary_photo_url: null, mls_number: l.mls_number, source: "brokerage_listing",
      interest_level: i === 0 ? "love_it" : "like_it", ai_match_score: 91 - i * 7, match_reasons: ["3+ bedrooms", "inside your price range", "near the marina"], dismissed: i === 3, dismissed_reason: i === 3 ? "Too far from work" : null,
      notes: i === 0 ? "Loved the screened lanai — ask about the roof age." : null, saved_at: iso(-12 + i * 2), last_verified_source: "tenant_listing", last_verified_at: iso(-1), last_verified_price: l.list_price, last_verified_status: l.status,
    })
  })
  put("property_alerts", { id: fx("f7", 1), brokerage_id: TENANT, contact_id: buyerId, agent_user_id: PERSONAS.agent.userId, alert_name: "Port Wren 3-bed under $560k", frequency: "daily", is_active: true, min_price: 380000, max_price: 560000, bedrooms_min: 3, bathrooms_min: 2, cities: ["Port Wren", "Bayhollow"], zip_codes: ["34201", "34203"], property_types: ["single_family", "townhouse"], listing_type: "sale", include_coming_soon: true, source: "agent_created", last_run_at: iso(-0.4), last_match_count: 6, created_at: iso(-40) })
  put("property_alerts", { id: fx("f7", 2), brokerage_id: TENANT, contact_id: buyerId, agent_user_id: PERSONAS.agent.userId, alert_name: "Waterfront watch", frequency: "weekly", is_active: true, min_price: 450000, max_price: 640000, bedrooms_min: 3, bathrooms_min: 2, cities: ["Larkhaven Beach"], listing_type: "sale", source: "buyer_adjusted", last_run_at: iso(-3), last_match_count: 2, created_at: iso(-25) })
  put("property_preferences", { id: fx("f7", 10), brokerage_id: TENANT, contact_id: buyerId, agent_id: buyerAgent.agentId, inferred_min_price: 400000, inferred_max_price: 555000, inferred_beds_min: 3, inferred_baths_min: 2, inferred_cities: ["Port Wren"], inferred_zip_codes: ["34201"], inferred_property_types: ["single_family"], inferred_must_have_features: ["screened lanai", "fenced yard"], confidence_score: 0.78, last_calculated_at: iso(-1), created_at: iso(-30), updated_at: iso(-1) })
  const l2 = (db.listings ?? [])[1], l4 = (db.listings ?? [])[3]
  put("showings", { id: fx("f8", 1), brokerage_id: TENANT, agent_id: buyerAgent.agentId, contact_id: buyerId, listing_id: l2.id, scheduled_at: iso(-6, 17), scheduled_date: day(-6), scheduled_time: "17:00", duration_minutes: 30, status: "completed", is_confirmed: true, confirmed_at: iso(-8), completed_at: iso(-6, 18), buyer_interest_level: "love_it", feedback: "Kitchen is perfect; the second bedroom is small.", rating: 5, access_method: "lockbox", access_code: SELLER_PRIVATE.accessCode, access_instructions: SELLER_PRIVATE.showingInstructions, scheduling_method: "manual_call", sync_source: "manual", created_at: iso(-9) })
  put("showing_requests", { id: fx("f8", 11), brokerage_id: TENANT, contact_id: buyerId, listing_id: l2.id, property_address: l2.address, property_city: l2.city, property_state: "FL", list_price: l2.list_price, requested_date: day(-6), requested_start_time: "17:00", status: "approved", converted_showing_id: fx("f8", 1), buyer_agent_name: "Jordan Reyes", seller_approved: true, seller_notes: SELLER_PRIVATE.sellerNotes, source: "buyer_portal", created_at: iso(-9), updated_at: iso(-8) })
  put("showing_requests", { id: fx("f8", 12), brokerage_id: TENANT, contact_id: buyerId, listing_id: l4.id, property_address: l4.address, property_city: l4.city, property_state: "FL", list_price: l4.list_price, requested_date: day(2), requested_start_time: "10:30", status: "pending", buyer_agent_name: "Jordan Reyes", seller_notes: SELLER_PRIVATE.sellerNotes, source: "buyer_portal", created_at: iso(-1), updated_at: iso(-1) })
  put("offers", {
    id: fx("f9", 1), brokerage_id: TENANT, agent_id: buyerAgent.agentId, contact_id: buyerId, listing_id: l2.id, property_address: l2.address, offer_price: 441000, offer_type: "standard", status: "submitted",
    earnest_money: 10000, down_payment_percent: 10, financing_type: "conventional", inspection_period_days: 10, financing_contingency_days: 21, closing_date: day(34), response_deadline: iso(1, 17),
    seller_net_estimate: SELLER_PRIVATE.sellerNetEstimate, seller_presentation_note: SELLER_PRIVATE.sellerPresentationNote, submitted_at: iso(-1), created_at: iso(-2), updated_at: iso(-1),
  })

  // ── a countered contract on 120 Marsh Hawk Lane, and an executed backup behind it (wave 160, pilot A) ───────────────
  const marsh = (db.listings ?? []).find((l) => l.id === fx("f1", 1))!
  const chainIds = [fx("f9", 10), fx("f9", 11), fx("f9", 12)]
  const chainRow = (n: number, extra: Record<string, unknown>) => put("offers", {
    id: chainIds[n], brokerage_id: TENANT, agent_id: buyerAgent.agentId, contact_id: buyerId, listing_id: marsh.id, property_address: marsh.address,
    parent_offer_id: n ? chainIds[n - 1] : null, offer_type: n ? "counter" : "standard", current_round: n + 1, has_counter: n < 2,
    financing_type: "conventional", earnest_money: 10000, closing_date: day(9), submitted_at: iso(-34 + n), created_at: iso(-34 + n), updated_at: iso(-31), ...extra,
  })
  chainRow(0, { offer_price: 372000, status: "countered", buyer_signed_at: iso(-34), metadata: {} })
  chainRow(1, { offer_price: 392000, status: "countered", seller_signed_at: iso(-33), metadata: { outside_loop: { issued_by: "seller_side" } } })
  chainRow(2, { offer_price: 384000, status: "accepted", buyer_signed_at: iso(-32), seller_signed_at: iso(-31), transaction_id: fx("f2", 1), compliance_passed_at: iso(-31), inspection_period_days: 32, financing_contingency_days: 45, contingencies: ["Inspection", "Financing"], metadata: { outside_loop: { issued_by: "buyer" } } })
  const firstDeal = (db.transactions ?? []).find((t) => t.id === fx("f2", 1))
  // the offer bridge books the deal to the offer's agent, so that agent can open it
  if (firstDeal) Object.assign(firstDeal, { offer_id: chainIds[2], agent_id: buyerAgent.agentId, compliance_passed_at: iso(-31) })
  put("offers", { id: fx("f9", 13), brokerage_id: TENANT, agent_id: buyerAgent.agentId, contact_id: buyerId, listing_id: marsh.id, property_address: marsh.address, offer_price: 388500, offer_type: "backup", current_round: 1, status: "accepted", buyer_signed_at: iso(-6), seller_signed_at: iso(-5), compliance_passed_at: iso(-5), financing_type: "cash", earnest_money: 12000, closing_date: day(45), metadata: { backup: { position: 2, recorded_at: iso(-5) } }, submitted_at: iso(-7), created_at: iso(-7), updated_at: iso(-5) })
  marsh.metadata = { backup_offers: { accepting: true, set_by: PERSONAS.agent.userId, set_at: iso(-8) } }
  // two accepted offers a spouse rule still holds (wave 160, pilot A): a Florida homestead and an Ohio dower, plus Helen recorded as not married
  marsh.metadata = { ...(marsh.metadata as object), spouse_joinder: { fact: "unmarried", stated_by: "Helen Castillo", attested_by: PERSONAS.agent.userId, at: iso(-40) } }
  for (const [n, state, city, address, first, last] of [[20, "FL", "Port Wren", "18 Saltmarsh Court", "Rosalind", "Ferry"], [21, "OH", "Larkmont", "77 Quarry Ridge Road", "Theodore", "Vance"]] as const) {
    const sellerId = fx("d1", 200 + n)
    put("contacts", { id: sellerId, brokerage_id: TENANT, agent_id: buyerAgent.agentId, first_name: first, last_name: last, contact_type: "seller", email: `${first.toLowerCase()}@example.com`, metadata: {}, tags: [], created_at: iso(-60), updated_at: iso(-2), deleted_at: null })
    const home = fx("f1", 100 + n)
    put("listings", { id: home, brokerage_id: TENANT, agent_id: buyerAgent.agentId, address, city, state, zip: "34201", list_price: 415000, status: "active", seller_contact_id: sellerId, contact_id: sellerId, photos: [], metadata: { spouse_joinder: { fact: "married", spouse_name: n === 20 ? "Marco Ferry" : "June Vance", spouse_email: n === 20 ? "marco@example.com" : "june@example.com", stated_by: `${first} ${last}`, attested_by: PERSONAS.agent.userId, at: iso(-3) } }, created_at: iso(-40), updated_at: iso(-2), deleted_at: null })
    put("offers", { id: fx("f9", n + 10), brokerage_id: TENANT, agent_id: buyerAgent.agentId, contact_id: buyerId, listing_id: home, property_address: address, offer_price: 399000, offer_type: "standard", current_round: 1, status: "countered", buyer_signed_at: iso(-3), metadata: {}, created_at: iso(-4), updated_at: iso(-3) })
    put("offers", { id: fx("f9", n), seller_response_type: "accepted", buyer_commission_acknowledged_at: iso(-4), parent_offer_id: fx("f9", n + 10), brokerage_id: TENANT, agent_id: buyerAgent.agentId, contact_id: buyerId, listing_id: home, property_address: address, offer_price: 409000, offer_type: "counter", current_round: 2, status: "accepted", buyer_signed_at: iso(-2), seller_signed_at: iso(-1), financing_type: "cash", earnest_money: 9000, closing_date: day(30), metadata: {}, submitted_at: iso(-3), created_at: iso(-3), updated_at: iso(-1) })
  }
  // the signed deal's own file (wave 160, pilot A): escrow, a non-standard contingency and documents with their signatures
  const dealId = fx("f2", 1)
  const buyerName = "Aisha Morgan", sellerName = "Helen Castillo"
  const sigs = (...who: Array<[string, string, boolean]>) => ({ signatures: who.map(([signer_role, signer_name, signed]) => ({ signer_role, signer_name, signed })), initials: [] })
  put("transaction_title_escrow", { id: fx("e8", 1), brokerage_id: TENANT, transaction_id: dealId, earnest_money_amount: 10000, earnest_money_held_by: "Bayside Title & Escrow", earnest_money_received_date: day(-29), title_company_name: "Bayside Title & Escrow", title_commitment_date: null })
  put("transaction_deadlines", { id: fx("e8", 2), brokerage_id: TENANT, transaction_id: dealId, deadline_type: "contingency_hoa_review", deadline_date: day(-1), extension_date: null, completed_at: null, status: "pending", source_document_id: null, created_at: iso(-31), updated_at: iso(-31) })
  for (const [n, classification, signature_completeness] of [[1, "signed_contract", sigs(["buyer", buyerName, true], ["seller", sellerName, true])], [2, "addendum", sigs(["buyer", buyerName, true], ["seller", sellerName, false])], [3, "inspection_report", null]] as const) {
    put("documents", { id: fx("e8", 10 + n), brokerage_id: TENANT, transaction_id: dealId, contact_id: buyerId, listing_id: marsh.id, classification, document_type: classification, signature_completeness, status: "complete", metadata: {}, created_at: iso(-30 + n), updated_at: iso(-30 + n) })
  }

  // ── buyer offer requests + an outside-listing offer in a counter round (wave 159 round QZ, lane FR-C) ─────────────────
  // /dashboard/offers showed two empty states for a tenant with buyers, so nobody could judge the page. Aisha Morgan (Jordan's
  // buyer) asked in her portal for an offer on a Port Wren home, and Jordan's offer on a home listed by another brokerage is in
  // round 2: the listing agent countered and the buyer has not answered yet.
  put("offer_intents", { id: fx("e6", 1), brokerage_id: TENANT, agent_id: buyerAgent.agentId, contact_id: buyerId, listing_id: null, property_address: "42 Heron Bay Way, Port Wren, FL 34201", status: "requested", source: "buyer_portal", offer_id: null, metadata: {}, created_at: iso(-0.3), updated_at: iso(-0.3), acknowledged_at: null })
  const outsideRoot = fx("f9", 2), outsideCounter = fx("f9", 3)
  put("offers", {
    id: outsideRoot, brokerage_id: TENANT, agent_id: buyerAgent.agentId, contact_id: buyerId, listing_id: null, parent_offer_id: null, property_address: "88 Saltmeadow Lane, Bayhollow, FL 34215",
    offer_price: 512000, offer_type: "standard", current_round: 1, status: "countered", has_counter: true, earnest_money: 10000, financing_type: "conventional", closing_date: day(40),
    metadata: { outside_listing_agent_email: "dana.kirk@baysidehomes.example", outside_loop: { counterparty: { verified_by: "agent_confirmed" } } }, submitted_at: iso(-4), created_at: iso(-5), updated_at: iso(-1),
  })
  put("offers", {
    id: outsideCounter, brokerage_id: TENANT, agent_id: buyerAgent.agentId, contact_id: buyerId, listing_id: null, parent_offer_id: outsideRoot, property_address: "88 Saltmeadow Lane, Bayhollow, FL 34215",
    offer_price: 527500, offer_type: "counter", current_round: 2, status: "submitted", earnest_money: 15000, financing_type: "conventional", closing_date: day(40),
    metadata: { outside_loop: { issued_by: "seller_side" } }, submitted_at: iso(-1), created_at: iso(-1), updated_at: iso(-1),
  })
  put("outside_offer_messages", { id: fx("e7", 1), brokerage_id: TENANT, offer_id: outsideRoot, head_offer_id: outsideRoot, direction: "outbound", kind: "offer_packet", status: "sent", counterparty_email: "dana.kirk@baysidehomes.example", subject: "Offer — 88 Saltmeadow Lane", document_ids: [], sent_at: iso(-4), created_at: iso(-4) })
  put("outside_offer_messages", { id: fx("e7", 2), brokerage_id: TENANT, offer_id: outsideRoot, head_offer_id: outsideRoot, direction: "inbound", kind: "seller_reply", status: "confirmed", classification: "counter", recommended_action: "record_counter", counterparty_email: "dana.kirk@baysidehomes.example", subject: "Re: Offer — 88 Saltmeadow Lane", document_ids: [], received_at: iso(-1), resolved_at: iso(-1), created_at: iso(-1) })

  // ── newsletters: one sent issue, one the editorial review held, one draft ──────────────────────────────────────
  const nl = (n: number, r: Row) => put("newsletter_campaigns", { id: fx("fa", n), brokerage_id: TENANT, agent_id: PERSONAS.agent.agentId, created_by: PERSONAS.agent.userId, is_ai_generated: true, brand_compliance_passed: true, ...r })
  nl(1, { campaign_name: "December — Port Wren market pulse", subject_line: "What December means for Port Wren buyers", status: "sent", approval_status: "approved", send_date: iso(-9), open_rate: 46.2, click_rate: 7.9, unsubscribe_rate: 0.2, created_at: iso(-12) })
  // The held issue carries its body, as every stored issue does (lib/kernel/content-creators.ts createNewsletterCampaign writes the
  // section list as JSON): a figure the editorial review held it on ("figure_not_in_reading" — the 21 days below) and the rest of
  // the issue an approver reads before releasing it (wave 159 round QZ pass 8, lane VE — the Command Center's newsletter card).
  nl(2, { campaign_name: "First-home path — January", subject_line: "Your first home in 2027: the three steps that matter", status: "deferred", approval_status: "pending_review", defer_reason: "editorial_review:figure_not_in_reading", created_at: iso(-2),
    content: JSON.stringify([
      { type: "agent_intro", title: "A note from Jordan", content: "<p>Buying your first home in 2027 comes down to three steps. This issue walks through each one, in order, with what to do this month.</p>" },
      { type: "tips", title: "Step 1 — Know your monthly number", content: "<p>Start with the monthly payment you are comfortable with, not the price. A lender's pre-approval turns that number into a price range you can shop in.</p>" },
      { type: "tips", title: "Step 2 — Get pre-approved before you tour", content: "<p>Sellers in Port Wren expect a pre-approval letter with an offer. Having one first means you can act the week the right home lists.</p>" },
      { type: "market_update", title: "Step 3 — Read the market you are buying in", content: "<p>Homes in Port Wren sold in a median of 21 days last month. That pace leaves time to compare two or three homes before you make an offer.</p>" },
      { type: "cta", title: "Ready for step one?", content: "<p>Reply to this email and I will set up a 20-minute call to work out your monthly number together.</p>", ctaText: "Book a call", ctaUrl: "https://larkhaven.example/contact" },
    ]) })
  nl(3, { campaign_name: "Holiday open-house roundup", subject_line: "Four homes to see before the holidays", status: "draft", approval_status: "draft", created_at: iso(-1) })
  for (let i = 0; i < 18; i++) put("newsletter_subscribers", { id: fx("fb", i + 1), brokerage_id: TENANT, agent_id: PERSONAS.agent.agentId, email: `reader${i + 1}@mail.example`, status: "subscribed", source: "portal", subscribed_at: iso(-90 + i), created_at: iso(-90 + i) })

  // ── coaching: playbooks cached for the stages and personas the agent's clients are in (fresh — no model call) ──
  // One playbook PER STAGE (wave 159 round QZ, lane SA — the review, coaching: a buyer ready to offer, one touring and one searching
  // showed identical talking points, signals and next step; a stage's cached playbook is written for that stage, and so is the
  // live static fallback, lib/intelligence/coaching-engine.ts staticBuyerCoaching).
  const stagePlays: Record<string, { headline: string; body: string; points: string[]; next: string; success: string; risk: string; objection: [string, string]; needs: string[]; duration: string }> = {
    BUYER_SEARCH_CONFIGURED: { headline: "Narrow the search to what they will actually buy", body: "Trim the saved search to the homes they would tour this week, and name the one thing they will not compromise on.",
      points: ["Which of the homes you saved would you tour this weekend?", "What is the one thing a home must have?", "Which area would you give up first if prices run high?"],
      next: "Send three homes that fit the must-have and ask which two they want to see.", success: "They reply to listings with reasons, not just likes", risk: "Saving homes above the pre-approval",
      objection: ["We want to keep our options open", "Keep them open by ranking them: the top three get tours, the rest wait."], needs: ["A short, realistic list"], duration: "2–6 weeks" },
    BUYER_TOURING: { headline: "Turn showings into a short list", body: "Review the last three homes they saw, write down what they liked about each, and agree on one deal-breaker before the next tour.",
      points: ["Which of the last three homes would you have offered on, and why?", "What would make you walk away from a house you otherwise love?", "How soon after a great showing are you ready to write?"],
      next: "Send a two-line recap of the last showing with one question about the deal-breaker.", success: "They compare homes against each other, not against the listing photos", risk: "Touring more than six homes without ranking any",
      objection: ["We want to see more before deciding", "Agree on what 'more' must show you that the best one so far did not."], needs: ["A ranked short list", "A clear deal-breaker"], duration: "2–4 weeks" },
    BUYER_OFFER_ELIGIBLE: { headline: "Prepare the offer before the house appears", body: "Settle the price ceiling, the deposit and the contingencies now, so the offer goes in the same day the right home does.",
      points: ["What is the most you would pay for the right home, all in?", "Which contingencies matter to you, and which could you waive?", "Is your pre-approval letter current for that price?"],
      next: "Confirm the price ceiling and deposit in writing, and ask the lender to refresh the pre-approval letter.", success: "Price ceiling and deposit agreed before the next showing", risk: "The pre-approval letter is older than 60 days",
      objection: ["We'll decide the terms when we find the house", "Deciding now is what lets the offer go in first; the terms can still move."], needs: ["Terms decided before a listing appears"], duration: "1–3 weeks" },
  }
  stagePlays.BUYER_SEARCHING = stagePlays.BUYER_SEARCH_CONFIGURED
  for (const stage of ["BUYER_SEARCHING", "BUYER_TOURING", "BUYER_SEARCH_CONFIGURED", "BUYER_OFFER_ELIGIBLE"]) {
    const play = stagePlays[stage]
    put("buyer_stage_coaching", {
      id: fx("fc", 1 + ["BUYER_SEARCHING", "BUYER_TOURING", "BUYER_SEARCH_CONFIGURED", "BUYER_OFFER_ELIGIBLE"].indexOf(stage)), brokerage_id: null, persona: null, buyer_stage: stage, is_active: true, ai_generated: false, generated_by: "preview_fixture",
      coaching_headline: play.headline,
      coaching_body: play.body,
      suggested_talking_points: play.points,
      common_objections: [{ objection: play.objection[0], response: play.objection[1] }],
      next_action_prompt: play.next,
      success_signals: [play.success], risk_signals: [play.risk], avoid_pitfalls: ["Do not add homes above their pre-approval to 'see what is out there'"],
      buyer_needs_now: play.needs, estimated_stage_duration: play.duration, created_at: iso(-3), updated_at: iso(-1),
    })
  }
  put("seller_stage_coaching", {
    id: fx("fc", 20), brokerage_id: null, persona: null, listing_stage: "MLS_ACTIVE", ai_generated: false, generated_by: "preview_fixture",
    coaching_headline: "First two weeks on the market: read the showings, not the hope", coaching_body: "Share showing feedback every Friday with the count of showings and second visits.",
    suggested_talking_points: ["Here is what buyers said this week, in their words.", "Second showings are the number that predicts an offer."], common_objections: [{ objection: "Should we wait before adjusting?", response: "We set the review date together at listing; this is that date." }],
    next_action_prompt: "Send the Friday showing summary.", success_signals: ["Second showings within ten days"], risk_signals: ["No second showings after 14 days"], avoid_pitfalls: ["Do not discuss price changes over text"],
    seller_needs_now: ["Honest weekly feedback"], estimated_stage_duration: "2–3 weeks", created_at: iso(-3), updated_at: iso(-1),
  })
  const coachAgent = PERSONAS.agent.agentId!
  // FIXTURE (wave 159 round QZ pass 6, lane TA): the Delgado note praises the call, so it is a `strength` at `low` — what THE one
  // writer stores for a call that went well (lib/voice/call-coaching.ts deriveCoachingInsights); that writer files `rapport` ONLY
  // for a caller who left negative. Filed as `rapport`, the coaching page counted it as an improvement note ("0 strengths vs 3
  // improvement notes") beside the same note reading as praise under Call Behavior.
  ;[["objection_handling", "high", "You answered the rate objection with a number before asking what payment they are comfortable with. Ask first."], ["strength", "low", "Strong open on the Delgado call: you used their words for the house they want."], ["closing", "medium", "Two calls ended without a next step on the calendar. Close each call with a date."]].forEach(([type, priority, content], i) =>
    put("call_coaching_insights", { id: fx("fd", i + 1), brokerage_id: TENANT, agent_id: coachAgent, insight_type: type, priority, content, dismissed: false, created_at: iso(-1 - i) }))
  // The people the suggestions name are THIS agent's contacts (wave 159 round QZ final capture — the scorer: "Call Olivia
  // Bennett" and "Ask Hannah Kowalski" named people who are not among the agent's contacts on My Contacts, same persona and
  // tenant). The pre-approved buyer and the past client are read from the contacts built above, so they stay in the book.
  const coachBook = contacts.filter((c) => c.agent_id === coachAgent && c.user_id === null)
  const preApproved = coachBook.find((c) => c.contact_type === "buyer" && c.lender_status === "pre_approved") ?? coachBook[0]
  // the past client is the contact on one of this agent's CLOSED deals (the review asks someone the agent closed with)
  const closedDeals = (db.transactions ?? []).filter((t) => t.agent_id === coachAgent && t.status === "closed" && t.actual_close_date)
  const pastDeal = closedDeals.find((t) => t.contact_id !== preApproved?.id) ?? null
  const pastClient = pastDeal ? coachBook.find((c) => c.id === pastDeal.contact_id) : undefined
  const named = (c: Row | undefined) => (c ? `${c.first_name} ${c.last_name}` : "your client")
  // the closing date is the deal's own (a "closed 38 days ago" sentence would not match the deal the contact closed)
  const closedOn = pastDeal ? new Date(`${String(pastDeal.actual_close_date).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : null
  ;[[`Call ${named(preApproved)} — pre-approval expires in 9 days`, "high", "follow_up"], ["Send the Morgans a recap of Tidewater Drive", "medium", "client_update"], [`Ask ${named(pastClient)} for a review${closedOn ? ` — closed ${closedOn}` : ""}`, "low", "review_request"]].forEach(([title, priority, type], i) =>
    put("smart_assistant_suggestions", { id: fx("fd", 10 + i), brokerage_id: TENANT, agent_id: coachAgent, title, description: null, priority, suggestion_type: type, status: "pending", source_system: "preview_fixture", created_at: iso(-i) }))
  // ── the platform's feature catalogue: the keys app/ and lib/ gate on (mayUseFeature / checkFeatureAccess), each on for
  // every tier. Without a row the gate answers "Feature does not exist" and the Design Studio, newsletters, ads… refuse.
  ;["marketing_studio", "listing_marketing_tiers", "competitor_monitor", "video_generation", "ads_audiences", "seo_blog_engine", "omnipresence_repurposer", "direct_mail", "podcast_generation", "newsletter_engine", "email_campaigns", "campaign_roi_dashboard", "ad_creator", "training_library", "social_automation", "ads_campaigns", "training_progress", "content_performance_predictor", "ai_social_content", "ai_listing_generation"].forEach((key, i) =>
    put("feature_flags", { id: fx("ff", i + 1), feature_key: key, display_name: key.replace(/_/g, " "), enabled: true, beta: false, deprecated: false, superadmin_only: false, solo_agent_access: true, team_access: true, brokerage_access: true, multi_location_access: true, rollout_percentage: 100, created_at: iso(-500), updated_at: iso(-30) }))

  // ── a stored listing presentation (Studio → Create → Listing / CMA presentation offers it, meeting copy or seller copy) ──
  const l1 = (db.listings ?? [])[0]
  const PRESENTATION_NET_SHEET = [372000, 389000, 405000].map((listPrice, i) => ({
    pricePoint: ["low", "mid", "high"][i], listPrice, estimatedCommission: Math.round(listPrice * 0.05), estimatedClosingCosts: Math.round(listPrice * 0.012) + 1850,
    estimatedSellerProceeds: listPrice - Math.round(listPrice * 0.05) - (Math.round(listPrice * 0.012) + 1850), commissionLabel: "Commission from the listing agreement on file (5%)",
  }))
  // Jordan presents the home Jordan lists (l1.agent_id is Jordan's agents.id — see the listings above), at the listing
  // appointment that came BEFORE the listing went live (listing_date is 40 days back), so the deck's "Listing agreement
  // signed — Today" is that day. agent_id is the presenter's agents.id; agent_user_id stays the users.id (§3: disjoint).
  put("listing_presentations", {
    id: fx("fe", 1), brokerage_id: TENANT, agent_user_id: PERSONAS.agent.userId, agent_id: PERSONAS.agent.agentId, property_address: `${l1.address}, ${l1.city}, FL`, built_at: iso(-43), created_at: iso(-44),
    // Round QZ pass 7 (lane UC): `status` was missing, so the Catalog read the deck as "Draft, status not recorded" (reviewers S1, R1).
    // No live row can lack it: listing_presentations.status is NOT NULL with DEFAULT 'draft', and its CHECK
    // (scripts/check-vocabularies.ts listing_presentations.status) holds five values and no null. The fixture server applies no column
    // defaults, so the row now carries the value the database would have written for this insert.
    status: "draft",
    // The deck's seller (integrator, from lane UC's note): l1's seller is Helen Castillo (seller_contact_id above, contacts.id), so
    // the deck names her — the Studio's "shareable copy goes to" line then reads the real recipient instead of the no-seller line.
    contact_id: PERSONAS.seller.contactId,
    // The shape lib/workflow/intelligence/listing-presentation-builder.ts writes (SlideDeckSlide: title, layout, content).
    // The first cut seeded titles with NO layout, and the viewer crashed on it (layoutIcons[undefined]) — a fixture artefact,
    // not something the builder writes; it is listed, not counted as fixed (docs/operations/WAVE159-RUNNING-APP-SCREENS.md).
    cma_low_value: 372000, cma_mid_value: 389000, cma_high_value: 405000, cma_confidence: 0.78,
    cma_narrative: "Three closed sales within half a mile in the last 90 days, adjusted for size and the screened lanai.",
    net_sheet: PRESENTATION_NET_SHEET,
    slide_deck: [
      { title: "Pricing Your Home", layout: "title", content: { propertyAddress: `${l1.address}, ${l1.city}, FL`, subtitle: "Strategy + Marketing + Net to You" } },
      { title: "Estimated Value Range", layout: "value-range", content: { low: 372000, mid: 389000, high: 405000, narrative: "Three closed sales within half a mile in the last 90 days, adjusted for size and the screened lanai." } },
      { title: "Net to You at 3 Price Points", layout: "net-sheet", content: { rows: PRESENTATION_NET_SHEET } },
      { title: "Marketing Plan", layout: "marketing", content: { recommendedTier: "premium", comingSoonStrategy: "Seven days of Coming Soon to the brokerage's buyer list before the MLS goes live.", photographyPlan: "Twilight exterior, lanai and kitchen first; floor plan included.", openHousePlan: "First Saturday and Sunday after going active.", digitalChannels: ["Brokerage website", "Email to matched buyers"], printChannels: ["Feature flyer", "Neighbour postcard"], mlsHighlights: ["Screened lanai", "Updated kitchen", "Fenced yard"], predictedDom: 24 } },
      { title: "Required Forms", layout: "next-steps", content: { forms: ["Exclusive right of sale listing agreement", "Seller's property disclosure"], state: "FL", note: "These are the documents we'll execute together to launch your listing." } },
      { title: "Timeline", layout: "timeline", content: { steps: [{ day: "Today", label: "Listing agreement signed" }, { day: "Day 1-3", label: "Photography + final prep" }, { day: "Day 4-7", label: "Coming Soon marketing" }, { day: "Day 8", label: "MLS active" }, { day: "Day ~24", label: "Offers received" }] } },
    ],
  })
  // ── wave 159 round QZ (lane FL, for lane FG's captures): the Academy, Jordan's video scripts, the help center, the books ──
  // Academy modules in the vocabulary the WRITERS use (lib/education/delivery-format.ts channelsForFormat: "article" or
  // "video"); the /academy page counts them through academyResourceType. Nothing writes a "script" channel, so "Scripts &
  // Templates" stays "Course being prepared" — the fixture does not plant a value no writer produces.
  const MODULES: Array<[string, string, string, number, string[]]> = [
    ["article", "Running a listing appointment, start to finish", "The checklist the Harbor office uses from the first call to the signed agreement.", 14, ["listing_presentation"]],
    ["article", "Writing a clean offer: the ten fields buyers' agents miss", "Financing, contingencies, dates and the earnest-money line, with the common errors called out.", 11, ["offer_writing"]],
    ["article", "Handling the first week under contract", "Inspection, appraisal and lender deadlines, and who to call for each.", 9, ["transaction_management"]],
    ["video", "Pricing conversations with a seller who wants more", "A six-minute walk-through of a pricing conversation built on three closed sales.", 6, ["pricing"]],
    ["video", "Following up after an open house", "What to send within a day, what to send within a week, and when to stop.", 5, ["follow_up"]],
  ]
  MODULES.forEach(([channel, title, summary, minutes, gaps], i) => {
    put("learning_modules", {
      id: fx("e2", i + 1), brokerage_id: TENANT, team_id: null, title, summary, body: `${summary}\n\nWork through each step with a current client in mind, then mark the module complete.`,
      channels: [channel], status: "published", published_at: iso(-60 + i * 7), approved_at: iso(-60 + i * 7), approved_by: PERSONAS.owner.userId, authored_by: i % 2 === 0 ? PERSONAS.owner.userId : PERSONAS.teamLead.userId,
      audience_roles: ["agent"], audience_personas: [], audience_generations: [], audience_age_segs: [], gap_tags: gaps, stage_tags: [], estimated_minutes: minutes, view_count: 40 - i * 6,
      display_priority: i, required: i === 0, is_ai_generated: false, quiz_questions: [], prerequisite_module_ids: [], created_at: iso(-62 + i * 7), updated_at: iso(-60 + i * 7),
    })
  })
  // three of them assigned to Jordan: one open, one viewed, one completed
  ;(["open", "viewed", "completed"] as const).forEach((status, i) =>
    put("learning_assignments", {
      id: fx("e2", 20 + i), brokerage_id: TENANT, module_id: fx("e2", i + 1), agent_user_id: PERSONAS.agent.userId, staff_user_id: null, contact_id: null, status,
      viewed_at: status === "open" ? null : iso(-6 + i), completed_at: status === "completed" ? iso(-3) : null, quiz_score: null, due_at: iso(10 + i * 7), priority_score: 80 - i * 10,
      signal_source: "broker_assigned", signal_metadata: {}, dismissed_at: null, created_at: iso(-12),
    }))
  // Jordan's video scripts — one each draft, waiting for review, approved (the live approval_status CHECK)
  // (round QZ, lane FR-B: each script has its OWN body — all three read "…Open on the marina, then the three points in plain words",
  // reviewer S1; each still opens on its title, as a real script does, which the catalog card no longer repeats)
  ;([["draft", "market_update", "December in Port Wren: what buyers are seeing", "Open on the marina at dusk, then this month's three numbers: new listings, days on market and the price per square foot near the water."], ["pending_review", "buyer_education", "Three costs first-time buyers forget", "Start at a kitchen table with a closing statement: the inspection, the first year of insurance and the HOA dues, each in plain words."], ["approved", "agent_intro", "Meet Jordan Reyes, Coastline Collective", "Walk the boardwalk and say who I help, how long I have sold in Port Wren, and the best way to reach me."]] as const).forEach(([status, type, title, body], i) =>
    put("video_scripts_library", {
      id: fx("e3", i + 1), brokerage_id: TENANT, agent_id: PERSONAS.agent.agentId, created_by: PERSONAS.agent.userId, contact_id: null, listing_id: null, template_id: null,
      title, script_type: type, script_content: `${title}. ${body}`, duration_target_seconds: 60 + i * 15,
      brand_voice_tone: "warm and plain", ai_generated: true, is_active: true, approval_status: status, approved_at: status === "approved" ? iso(-2) : null, approved_by: status === "approved" ? PERSONAS.owner.userId : null,
      rejected_at: null, rejected_by: null, rejection_reason: null, compliance_review_notes: null, required_brand_assets: [], created_at: iso(-8 + i * 2), updated_at: iso(-2 + i),
    }))
  // published help articles for Larkhaven (the live knowledge_articles category/status CHECKs)
  ;([["onboarding", "Setting up your profile and license", "Add your license number and photo so your listings and emails carry them."], ["leads", "How leads reach you", "Leads belong to the brokerage; a lead comes to you once it is qualified or shows real intent."], ["transactions", "Opening a deal after an accepted offer", "Start the deal from the accepted offer so the dates and the parties carry over."], ["marketing", "Getting a newsletter approved", "Drafts go to review before they send; here is what the reviewer checks."]] as const).forEach(([category, title, excerpt], i) =>
    put("knowledge_articles", {
      id: fx("e4", i + 1), brokerage_id: TENANT, author_id: PERSONAS.owner.userId, category, title, excerpt, content: `${excerpt} Step by step, with the screens you will see.`,
      slug: title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""), status: "published", published_at: iso(-90 + i * 10), tags: [category], helpful_count: 12 - i * 2, not_helpful_count: i, view_count: 120 - i * 20,
      content_embedding: null, created_at: iso(-92 + i * 10), updated_at: iso(-30 + i),
    }))
  // the brokerage's books, as lib/finance/brokerage-earnings-writer.ts writes them (one monthly row for the current month,
  // one annual row, one P&L row for the month), FOLDED FROM THE SAME CLOSINGS above (gross 3%, 70/30) — so the summary and
  // the ledger agree. December has no closing yet, so the month reads $0 (true), and no brokerage expense is logged, so the
  // P&L's expense buckets stay NULL (the writer's honest-null rule).
  {
    const monthLabel = new Date(NOW).toISOString().slice(0, 7), year = String(new Date(NOW).getUTCFullYear()), monthStart = `${monthLabel}-01`
    const closedRows = (db.transactions ?? []).filter((t) => t.status === "closed" && typeof t.actual_close_date === "string")
    const fold = (rows: Row[]) => {
      const gci = rows.reduce((s, t) => s + Math.round(Number(t.purchase_price) * 0.03), 0)
      const splits = Math.round(gci * 0.7 * 100) / 100
      return { gci, splits, net: Math.round((gci - splits) * 100) / 100, txCount: rows.length, agentCount: new Set(rows.map((t) => t.agent_id)).size }
    }
    const ytd = fold(closedRows.filter((t) => String(t.actual_close_date) >= `${year}-01-01`))
    const mtd = fold(closedRows.filter((t) => String(t.actual_close_date) >= monthStart))
    ;([["monthly", monthLabel, mtd], ["annual", year, ytd]] as const).forEach(([period_type, period_label, f], i) =>
      put("brokerage_earnings", { id: fx("e5", i + 1), brokerage_id: TENANT, period_type, period_label, gross_commission_income: f.gci, agent_splits_paid: f.splits, brokerage_net: f.net, transaction_count: f.txCount, active_agent_count: f.agentCount, computed_at: iso(-0.5) }))
    put("brokerage_p_l", { id: fx("e5", 10), brokerage_id: TENANT, period_label: monthLabel, gross_commission_income: mtd.gci, agent_splits_paid: mtd.splits, net_profit: mtd.net, profit_margin_pct: mtd.gci > 0 ? Math.round((mtd.net / mtd.gci) * 1000) / 10 : null, marketing_expenses: null, office_expenses: null, operating_expenses: null, tech_expenses: null, notes: null, computed_at: iso(-0.5) })
  }
  // The open deal-health finding on 157 Tidewater Drive states the deal's OWN close date (wave 159 round QZ, lane SA — the review,
  // agent home: "Soonest expected closing … 4 days" beside "the financing deadline is in 9 days", a financing deadline after the
  // closing). A live finding is derived from the deal's dates; this row's canned "in 9 days" was derived from nothing, and the
  // task on the same deal said "Confirm appraisal appointment" for an appraisal the finding says was never ordered.
  //
  // Its next step is THE SAME step as the open task on that deal (wave 159 round QZ pass 7, lane UA — the review: Today's focus
  // said "Order the appraisal … Due Dec 24" while Today's Action Queue said "Ask the lender to confirm the appraisal order
  // today", one asking the agent to order it and the other to have someone confirm an order the finding says does not exist).
  // This one row is the source of both the Action Queue line (lib/agent-action-queue/composer.ts reads issue_detected +
  // ai_recommendation) and the coaching Intervention card (app/dashboard/coaching/coaching-dashboard-client.tsx). A FIXTURE
  // fix, not a product one: no live writer produces "Appraisal is not ordered" — the deal-health scan
  // (app/api/cron/deal-health-scan/route.ts) writes the scorer's issues (lib/deal-health/health-scorer.ts has only "Appraisal
  // ordered but not completed") and a model-written recommendation — so the contradiction existed only in this canned row.
  // The one true step is the live rule's: an unordered appraisal is the LENDER's to order, and the agent's move is to get them
  // to (lib/transactions/closing-orchestration.ts detectAppraisalNotOrdered — "Lender hasn't recorded an appraisal-ordered
  // date … Ping the lender now", suggestedRecipient "lender"). "Confirm the appraisal order" asked to confirm an order that
  // was never placed. The task's name and due date are read from the task row, never restated.
  const appraisalDeal = (db.transactions ?? [])[1]
  const appraisalClose = appraisalDeal?.estimated_close_date ? new Date(`${String(appraisalDeal.estimated_close_date)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : null
  // NO STORED STEP, NO STORED DATE (wave 159 round QZ pass 9, lane XA — the review, coaching: "Your open task … covers this — due
  // Dec 24" on a screen dated Dec 25, the task overdue and the card silent about it). TOMBSTONE: pass 8's sentence naming the task
  // and its due day stood here. A stored sentence cannot keep a due date's tense, and no live writer writes one: the deal-health
  // scan (app/api/cron/deal-health-scan/route.ts) stores `ai_recommendation: result.aiNarrative || null` — a model summary of the
  // deal's health (lib/deal-health/health-scorer.ts generateDealHealthNarrative), never a task or a due date. The step survives
  // where it is TRUE today: the coaching Intervention card reads the open task on the same deal and words its due date with the
  // briefing's one rule when the page is read (app/dashboard/coaching/page.tsx, interventionsWithTasks → taskDueWords), and the
  // agent home's Next best action already names that task. This row now holds what the writer stores when no summary is written.
  put("proactive_interventions", { id: fx("fd", 20), brokerage_id: TENANT, transaction_id: fx("f2", 2), issue_detected: appraisalClose ? `Appraisal is not ordered, and the deal is set to close ${appraisalClose}.` : "Appraisal is not ordered.", ai_recommendation: null, client_impacted: String((db.transactions ?? [])[1]?.client_name ?? ""), severity: "high", resolved: false, created_at: iso(-1) })

  // ══ wave 159 round QZ (lane FX): the rows four "data" captures were missing ════════════════════════════════════════════
  // Ads, the lender and title portals, Jordan's communications and the owner's intelligence page rendered like the EMPTY
  // tenant. Each block seeds what that screen's own loader reads, in the columns it reads (scripts/schema-snapshot.ts) and
  // the values the live CHECKs admit (scripts/check-vocabularies.ts). Nobody is marked consented; nothing here is written to
  // any database. scripts/wave159-fx-guard.ts drives each loader over these rows.
  const deals = db.transactions ?? []
  const after = (isoAt: string, minutes: number) => new Date(Date.parse(isoAt) + minutes * 60_000).toISOString()
  const round2 = (n: number) => Math.round(n * 100) / 100

  // ── FX1 · ads (lib/kernel/ads.ts loadAdsWorkspace): campaigns in five states, their creatives, their results readings ──
  // Housing ads run under the special ad category: 18–65, a 15-mile radius, no interest targeting (the fair-housing floor).
  {
    const targeting = (city: string) => ({ age_min: 18, age_max: 65, locations: [{ city, state: "FL", radius_miles: 15 }], interests: [] as string[], custom_audience_ids: [] as string[], excluded_audience_ids: [] as string[], lookalike_source_audience_id: null, income_percentile: "any", homeowner_status: "any" })
    const darius = rosterAgents[6], priya = rosterAgents[0], sam = rosterAgents[2], jordanSeat = rosterAgents[1]
    type Copy = [headline: string, primary: string, description: string]
    // [n, name, platform, objective, status, daily $, lifetime $, start day, end day, owner, scope, city, [cpm $, ctr %, leads per click], landing path, copy A, copy B]
    const CAMPAIGNS: Array<[number, string, string, string, string, number | null, number | null, number | null, number | null, { userId: string; team: string | null }, string, string, [number, number, number], string, Copy, Copy]> = [
      [1, "342 Lantern Point Road — open-house weekend", "facebook", "leads", "live", 25, null, -9, 5, { userId: darius.userId, team: darius.team }, "agent", "Port Wren", [11, 1.6, 0.09], "/listings/342-lantern-point-road",
        ["Open house Saturday and Sunday, 11–2", "Four bedrooms near the marina, an updated kitchen and a screened lanai. Stop by 342 Lantern Point Road this weekend.", "342 Lantern Point Road, Port Wren"],
        ["See 342 Lantern Point Road this weekend", "Screened lanai, fenced yard, a short walk to the water. Open Saturday and Sunday from 11 to 2.", "Open house · Port Wren"]],
      [2, "First-home seminar — January sign-ups", "instagram", "leads", "live", 18, null, -12, 16, { userId: priya.userId, team: TEAM_COASTLINE }, "team", "Port Wren", [9, 1.2, 0.07], "/events/first-home-seminar",
        ["Buying your first home in 2027?", "A free one-hour seminar on budgets, pre-approval and what to expect at closing. Saturday, January 10, at the Harbor office.", "Free seminar · Harbor office"],
        ["Your first home: the three steps that matter", "Budget, pre-approval and the offer, explained in plain words. Reserve a seat for January 10.", "Reserve a seat"]],
      [3, "Port Wren market report — November", "google", "traffic", "ended", null, 600, -44, -14, { userId: PERSONAS.owner.userId, team: null }, "brokerage", "Port Wren", [6, 2.4, 0], "/market/port-wren",
        ["Port Wren home prices, November", "Median price, days on market and new listings for Port Wren and Bayhollow, updated monthly.", "Larkhaven Realty market report"],
        ["What sold in Port Wren last month", "See closed sales, prices and days on market by neighborhood.", "Monthly market report"]],
      [4, "Cedar Hills new listings", "facebook", "awareness", "paused", 15, null, -20, 10, { userId: sam.userId, team: sam.team }, "agent", "Cedar Hills", [8, 0.9, 0.03], "/listings?city=cedar-hills",
        ["New in Cedar Hills this month", "Homes just listed in Cedar Hills, with photos, prices and open-house times.", "Cedar Hills listings"],
        ["Cedar Hills homes, just listed", "Browse this month's new listings near Ridgecrest Way and Mill Pond Road.", "See the listings"]],
      [5, "What is my home worth? — winter", "facebook", "leads", "draft", 20, null, null, null, { userId: jordanSeat.userId, team: jordanSeat.team }, "agent", "Bayhollow", [0, 0, 0], "/home-value",
        ["What is your home worth this winter?", "Get a free estimate based on recent sales on your street, then talk it through with a local agent.", "Free home-value estimate"],
        ["", "", ""]],
    ]
    for (const [n, name, platform, objective, status, daily, lifetime, start, end, owner, scope, city, [cpm, ctrPct, leadRate], path, copyA, copyB] of CAMPAIGNS) {
      const id = fx("b3", n)
      put("ad_campaigns", {
        id, brokerage_id: TENANT, agent_user_id: owner.userId, created_by: owner.userId, team_id: scope === "team" ? owner.team : null, marketing_campaign_id: null,
        campaign_name: name, platform, objective, status, daily_budget: daily, lifetime_budget: lifetime, start_date: start === null ? null : day(start), end_date: end === null ? null : day(end),
        targeting_config: targeting(city), visibility_scope: scope, created_at: iso((start ?? -2) - 2), updated_at: iso(status === "ended" ? (end ?? -1) : status === "paused" ? -6 : -1),
      })
      const copies = status === "draft" ? [copyA] : [copyA, copyB]
      copies.forEach(([headline, primary_text, description], v) =>
        put("ad_creative_variations", {
          id: fx("b4", n * 10 + v + 1), ad_campaign_id: id, brokerage_id: TENANT, variation_name: `Variation ${v + 1}`, headline, primary_text, description,
          call_to_action: objective === "leads" ? "SIGN_UP" : "LEARN_MORE", destination_url: `https://larkhaven.example${path}`, media_asset_url: null,
          approval_status: status === "draft" ? "draft" : "approved", created_at: iso((start ?? -2) - 2), updated_at: iso((start ?? -1) - 1),
        }))
      if (start === null) continue
      // ONE READING PER SYNC, and each reading is a SNAPSHOT (wave 159 round QZ, lane XG; this fixture is shared — CROSS-LANE): the
      // ingest (lib/ads/ad-performance-ingest.ts) asks each platform for its total over the LAST 30 DAYS and inserts a new row on
      // every pass, so a row is "the last 30 days as of captured_at", never one day's delivery. These rows used to be daily
      // increments, which made the old sum-every-row reader look right on the preview while the live table read up to 120× too
      // high. A sync a day here: a live campaign through yesterday, a paused one until its pause, an ended one to its end; each
      // reading carries what the campaign delivered in the 30 days ending that day, so its NEWEST reading is its last 30 days.
      // creative_variation_id is null because the writer never sets it (toAdPerformanceRow).
      const lastDay = status === "ended" ? (end as number) : status === "paused" ? -6 : -1
      const step = status === "ended" ? 5 : 1
      const days: number[] = []
      for (let d = start; d <= lastDay; d += step) days.push(d)
      // What the campaign delivered on each delivery day (an ended campaign's day stands for its five).
      const delivered = days.map((_, k) => {
        const f = 0.8 + ((k * 37) % 9) / 20
        const spend = round2((daily ?? (lifetime as number) / days.length) * f)
        const impressions = Math.round((spend / cpm) * 1000)
        const clicks = Math.round((impressions * ctrPct) / 100)
        return { spend, impressions, clicks, leads: Math.round(clicks * leadRate), link: Math.max(0, clicks - (k % 3)) }
      })
      days.forEach((d, k) => {
        // The reading on day d: everything delivered in the 30 days ending d (d − 30, d].
        const inWindow = delivered.filter((_, j) => days[j] <= d && days[j] > d - 30)
        const sum = (pick: (x: (typeof delivered)[number]) => number) => inWindow.reduce((s, x) => s + pick(x), 0)
        const spend = round2(sum((x) => x.spend)), impressions = sum((x) => x.impressions), clicks = sum((x) => x.clicks), leads = sum((x) => x.leads)
        put("ad_performance", {
          id: fx("b5", n * 100 + k + 1), ad_campaign_id: id, brokerage_id: TENANT, creative_variation_id: null, captured_at: iso(d, 23),
          impressions, clicks, link_clicks: sum((x) => x.link), ctr: impressions > 0 ? round2((clicks / impressions) * 100) : 0, spend, leads, conversions: leads,
          cost_per_lead: leads > 0 ? round2(spend / leads) : null, revenue_attributed: null, video_plays_3s: null, video_thruplays: null,
        })
      })
    }
  }

  // ── FX2 · the lender and title portals: the two vendor seats ON Larkhaven deals (vendor_assignments — what
  //    lib/kernel/lender-linkage.ts vendorAssignedTransactionIds reads), the lender's applications (approved, denied, pending
  //    and two more) and the title company's orders, one at `issue` ──────────────────────────────────────────────────────
  {
    const LENDER = fx("a5", 2), TITLE = fx("a5", 3)
    const dayAfter = (isoAt: unknown, days: number) => new Date(Date.parse(String(isoAt)) + days * 86_400_000).toISOString()
    let a = 0
    const assign = (vendor: string, type: "lender" | "title", t: Row, status: string) =>
      put("vendor_assignments", {
        id: fx("b6", ++a), vendor_id: vendor, transaction_id: t.id, brokerage_id: TENANT, assigned_by_agent_id: t.agent_id, assignment_type: type, status,
        scheduled_date: null, completed_date: status === "completed" ? t.actual_close_date : null, notes: null, created_at: dayAfter(t.created_at, 1),
      })
    // the lender finances the four buyer-side deals: in underwriting, approved (clear to close), pending (appraisal), closed
    const loans: Array<[number, string, number]> = [[0, "underwriting", 0.8], [2, "approved", 0.8], [6, "pending", 0.9], [5, "closed", 0.8]]
    loans.forEach(([i, status, ltv], k) => {
      const t = deals[i]
      assign(LENDER, "lender", t, status === "closed" ? "completed" : "confirmed")
      put("lender_applications", {
        id: fx("b7", k + 1), brokerage_id: TENANT, lender_id: LENDER, contact_id: t.contact_id, transaction_id: t.id, loan_amount: Math.round(Number(t.purchase_price) * ltv), status,
        approved_at: status === "approved" || status === "closed" ? dayAfter(t.created_at, 18) : null, application_url: `https://apply.harborlinelending.example/loans/HL-${20410 + k}`,
        created_at: dayAfter(t.created_at, 2), updated_at: status === "closed" ? String(t.updated_at) : iso(-(k + 1)),
      })
    })
    // one application the lender declined: a buyer with no deal who still needs a pre-approval (never a portal persona)
    const dealContacts = new Set(deals.map((t) => t.contact_id))
    const free = contacts.filter((c) => !dealContacts.has(c.id) && c.user_id === null)
    const declined = free.find((c) => c.contact_type === "buyer" && c.lender_status === "needs_pre_approval") ?? free.find((c) => c.contact_type === "buyer") ?? free[0]
    put("lender_applications", { id: fx("b7", 5), brokerage_id: TENANT, lender_id: LENDER, contact_id: declined.id, transaction_id: null, loan_amount: 332000, status: "denied", approved_at: null, application_url: "https://apply.harborlinelending.example/loans/HL-20414", created_at: iso(-21), updated_at: iso(-16) })
    // the title company is on the five deals the brokerage opened title for; one search found a problem (`issue`)
    const orders: Array<[number, string, string | null]> = [
      [0, "issue", "Open permit for a 2019 lanai enclosure; the county release is requested and the seller has been told."],
      [1, "in_progress", "Search ordered; the survey is scheduled."],
      [2, "clear", "Clean search. No liens or open permits."],
      [6, "ordered", null],
      [4, "completed", "Policy issued at closing."],
    ]
    orders.forEach(([i, status, notes], k) => {
      const t = deals[i]
      assign(TITLE, "title", t, status === "completed" ? "completed" : status === "ordered" ? "pending" : "in_progress")
      put("title_orders", {
        id: fx("b8", k + 1), brokerage_id: TENANT, vendor_id: TITLE, transaction_id: t.id, property_address: t.property_address, closing_date: t.close_date ?? t.estimated_close_date, status,
        search_result: notes ? { notes } : null, completed_at: status === "completed" ? `${t.actual_close_date}T17:00:00.000Z` : null, created_at: dayAfter(t.created_at, 3), updated_at: iso(-(k + 1)),
      })
    })
  }

  // ── FX3 · Jordan's communications: threads in both directions over the last two weeks (inside the page's 30-day
  //    window), so the reply-gap average (lib/intelligence/conversation-insights.ts averageReplyMinutes) is measured from
  //    real gaps — 14, 52, 31, 118, 44 and 200 minutes — plus one inbound text still waiting; and three active sequence
  //    enrollments of Jordan's own contacts. Outbound rows are written as lib/kernel/communications.ts writes an agent's
  //    reply (no sender_type, status "sent"); inbound as lib/communications/inbound-record.ts does (sender_type "contact"). ──
  {
    const jordan = PERSONAS.agent
    const mine = contacts.filter((c) => c.agent_id === jordan.agentId)
    const byName = (first: string) => mine.find((c) => c.first_name === first) ?? mine[0]
    // Each thread agrees with where that contact stands in the fixture: Helen's home is in its inspection period (the first
    // deal, on 120 Marsh Hawk Lane); Mateo is the seller on 157 Tidewater Drive, waiting on the buyer's appraisal (the open proactive
    // intervention); Isaac bought with Jordan 290 days ago and Ethan 38 days ago; Aisha and Julia are touring the one active
    // listing with no contract on it, 342 Lantern Point Road.
    // [contact, channel, start day, start hour, subject, [direction, minutes after the previous message, body][]]
    const THREADS: Array<[Row, "sms" | "email", number, number, string | null, Array<["inbound" | "outbound", number, string]>]> = [
      [byName("Aisha"), "sms", -2, 13, null, [
        ["inbound", 0, "Could we see the house on Lantern Point Road on Saturday morning?"],
        ["outbound", 14, "Yes. I can do 10:30 on Saturday; I'll confirm with the listing agent and text you the time."],
        ["inbound", 6, "Perfect, thank you!"]]],
      [byName("Helen"), "email", -5, 9, "The buyers' inspection on Thursday", [
        ["inbound", 0, "Hi Jordan, the buyers' inspector comes Thursday. Do I need to be out of the house, and for how long?"],
        ["outbound", 52, "Hi Helen, yes: plan on being out from 9 to noon, and leave the attic hatch and the garage open. I'll send you the report summary when it comes in."]]],
      [byName("Mateo"), "sms", -8, 18, null, [
        ["inbound", 0, "Any word from the buyer's lender? The financing deadline is getting close."],
        ["outbound", 31, "Not yet. I've called their loan officer and will update you by 5 tomorrow."],
        ["inbound", 1440, "Thanks. Has the appraisal been ordered?"],
        ["outbound", 118, "Not yet. I've asked the loan officer to confirm the order and will tell you the moment it is in."]]],
      [byName("Isaac"), "email", -11, 8, "Almost a year in the house", [
        ["outbound", 0, "Hi Isaac, it's almost a year since you moved in. Would you like a quick estimate of what the house is worth now?"],
        ["inbound", 300, "Sure, I'm curious to see it."],
        ["outbound", 44, "I'll send it on Friday with the three recent sales it is based on."]]],
      [byName("Ethan"), "email", -14, 10, "Water heater in the new house", [
        ["inbound", 0, "The water heater in the new house is leaking. Does the home warranty cover it?"],
        ["outbound", 200, "It should. I'll send you the warranty company's claim line and the policy number from your closing file this afternoon."]]],
      [byName("Julia"), "sms", -1, 16, null, [
        ["inbound", 0, "We saw the open house on Lantern Point Road and want to talk about an offer. Are you free tonight at 7?"]]],
    ]
    let m = 0
    THREADS.forEach(([c, type, startDay, hour, subject, steps], k) => {
      const convId = fx("c3", k + 1)
      let at = iso(startDay, hour)
      const rows: Row[] = steps.map(([direction, mins, body], s) => {
        at = after(at, mins + (s === 0 ? 5 + k * 7 : 0))
        const waiting = direction === "inbound" && s === steps.length - 1 && type === "sms" && k === THREADS.length - 1
        return {
          id: fx("c4", ++m), conversation_id: convId, brokerage_id: TENANT, agent_id: jordan.agentId, contact_id: c.id, type, direction,
          ...(direction === "inbound" ? { sender_type: "contact" } : {}), subject: type === "email" ? (s === 0 ? subject : `Re: ${subject}`) : null, body,
          status: direction === "outbound" ? "sent" : waiting ? "unread" : "read", metadata: {}, created_at: at, updated_at: at,
        }
      })
      rows.forEach((r) => put("messages", r))
      put("conversations", {
        id: convId, brokerage_id: TENANT, agent_id: jordan.agentId, contact_id: c.id, type, status: "active", message_count: rows.length,
        unread_count: rows.filter((r) => r.status === "unread").length, last_message_at: rows[rows.length - 1].created_at, created_at: rows[0].created_at, updated_at: rows[rows.length - 1].created_at,
      })
    })
    // two of the brokerage's sequences, their steps, and three of Jordan's contacts enrolled
    const SEQS: Array<[number, string, string, string, string, string, Array<[string, string, number, string | null]>]> = [
      [1, "New buyer — first 30 days", "Five touches that take a new buyer from the first call to a pre-approval.", "nurture", "buyer", "manual", [
        ["Welcome and next steps", "email", 0, "Welcome — here is how we will find your home"], ["Wait two days", "wait", 2, null], ["Check in on the pre-approval", "email", 0, "Where are you with the pre-approval?"],
        ["Call to set the search", "assign_task", 3, null], ["Share three homes that fit", "email", 4, "Three homes that fit what you told me"]]],
      [2, "Past client — first year", "Thank-you, a 90-day check-in and a one-year home anniversary note.", "post_close", "lifetime_customer", "deal_closed", [
        ["Thank you", "email", 0, "Thank you, and welcome home"], ["90-day check-in", "email", 90, "How is the new house treating you?"], ["Home anniversary", "email", 275, "Happy first year in your home"]]],
    ]
    for (const [n, name, description, sequence_type, contact_type, trigger_event, steps] of SEQS) {
      put("campaign_sequences", { id: fx("c5", n), brokerage_id: TENANT, name, description, sequence_type, contact_type, trigger_event, persona: null, is_active: true, is_ab_test: false, compliance_gated: true, created_by: PERSONAS.owner.userId, created_at: iso(-120), updated_at: iso(-30) })
      steps.forEach(([step_name, channel, delay_days, subject], s) =>
        put("campaign_sequence_steps", { id: fx("c6", n * 10 + s + 1), sequence_id: fx("c5", n), step_number: s + 1, step_name, channel, delay_days, delay_hours: 0, subject, body: subject ? `${subject}. A short note in Jordan's voice, edited before it sends.` : null, task_title: channel === "assign_task" ? step_name : null, is_active: true, created_at: iso(-120) }))
    }
    // Julia and Owen are new buyers in the 30-day nurture; Isaac (closed 290 days ago) waits for his one-year anniversary note.
    // `step` below is the step each contact WAITS ON. The engine stores the last step SENT in current_step (the executor sends
    // current_step + 1 and completes the enrollment when no step follows — lib/campaign-sequences/step-executor.ts), so the row
    // holds step - 1. It held `step`, which put an ACTIVE enrollment at 3 of 3 sent: a state the executor never leaves behind
    // (wave 159 round QZ, lane TF — FIXTURE).
    ;([[byName("Julia"), 1, 3, -9, 1], [byName("Owen"), 1, 2, -6, 2], [byName("Isaac"), 2, 3, -288, 75]] as const).forEach(([c, seq, step, enrolledDay, nextDay], k) =>
      put("sequence_enrollments", { id: fx("c7", k + 1), brokerage_id: TENANT, contact_id: c.id, sequence_id: fx("c5", seq), status: "active", current_step: step - 1, enrolled_at: iso(enrolledDay), enrolled_by: jordan.userId, next_step_at: iso(nextDay, 14) }))
  }

  // ── FX4 · the owner's intelligence page: behavioral patterns (the system defaults), detections — four active, four the
  //    detector raised earlier — each with its prediction (the earlier ones scored correct or incorrect), and this month's
  //    points: the ledger (agent_points_log), the boards folded from it as lib/recruiting/leaderboard.ts runLeaderboardSnapshot
  //    folds them, and agents.gamification_points = the ledger's sum (lib/gamification/award-points.ts keeps the two equal). ──
  {
    const PATTERNS: Array<[number, string, string, string, string, string, Row]> = [
      [1, "Offer imminent", "offer_imminent", "buyer", "A buyer is touring and revisiting homes faster than before.", "Confirm the pre-approval is current and prepare the offer paperwork.", { min_showings: 2, min_views: 5, velocity: "accelerating" }],
      [2, "Price reduction likely", "price_reduction_likely", "seller", "A listing has showings but no offer after two weeks on the market.", "Book the pricing review with the seller and bring the latest closed sales.", { min_dom: 15, min_showings: 5, offer_count: 0 }],
      [3, "Disengagement risk", "disengagement_risk", "buyer", "A buyer has stopped touring and is opening fewer listing emails.", "Call with one new home that fits, rather than another email.", { days_no_showing: 14, portal_visits_declining: true }],
      [4, "Financing risk", "financing_risk", "buyer", "A financed deal has a lender deadline close and a step not yet done.", "Ask the lender to confirm the appraisal order today.", { signals: ["appraisal_not_ordered", "financing_deadline_near"] }],
    ]
    for (const [n, pattern_name, pattern_type, entity_type, description, recommended_action, detection_rules] of PATTERNS)
      put("behavioral_patterns", { id: fx("c8", n), brokerage_id: null, pattern_name, pattern_slug: pattern_name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), pattern_type, entity_type, description, recommended_action, detection_rules, confidence_threshold: 0.6, minimum_signals: 2, is_active: true, is_system_default: true, created_at: iso(-300), updated_at: iso(-60) })
    const jordanContact = (first: string) => contacts.find((c) => c.first_name === first && c.agent_id === PERSONAS.agent.agentId) ?? contacts[2]
    const JORDAN_AGENT = PERSONAS.agent.agentId!
    const listing6 = (db.listings ?? [])[6]
    // Each detection agrees with the fixture: the earlier "offer imminent" calls came true within a week (the first deal's
    // contract is 30 days back, the appraisal deal's 12); Owen re-engaged (he is in an active sequence), so the call that he
    // would disengage was wrong; the financing-risk call is on the deal at APPRAISAL whose lender application is pending.
    // [n, pattern, entity type, entity id, agent id, confidence, status, created day, signals, reasoning, outcome]
    const DETECTIONS: Array<[number, number, "contact" | "listing", string, string, number, string, number, Row, string, string | null]> = [
      [1, 1, "contact", jordanContact("Aisha").id, JORDAN_AGENT, 0.84, "active", -3, { property_views: 11, showings: 3, velocity: "accelerating" }, "Three showings in nine days and a second visit to the same street.", null],
      [2, 2, "listing", listing6.id, listing6.agent_id, 0.71, "active", -2, { days_on_market: 16, showings: 6, offers: 0 }, "Six showings in sixteen days with no offer.", null],
      [3, 3, "contact", jordanContact("Grace").id, JORDAN_AGENT, 0.66, "active", -4, { days_since_showing: 19, portal_visits_trend: "declining" }, "No showing in nineteen days; listing views down by half.", null],
      [4, 4, "contact", deals[6].contact_id, deals[6].agent_id, 0.77, "active", -1, { appraisal_ordered: true, appraisal_days_outstanding: 9, financing_deadline_days: 6 }, "The appraisal has been out nine days and the financing deadline is six days away.", null],
      [5, 1, "contact", deals[0].contact_id, deals[0].agent_id, 0.81, "acted_on", -36, { property_views: 14, showings: 4, velocity: "accelerating" }, "Four showings in two weeks and a second visit.", "correct"],
      [6, 3, "contact", jordanContact("Owen").id, JORDAN_AGENT, 0.62, "expired", -15, { days_since_showing: 15 }, "No showing in fifteen days.", "incorrect"],
      [7, 3, "contact", jordanContact("Silas").id, JORDAN_AGENT, 0.63, "acted_on", -21, { days_since_showing: 16, portal_visits_trend: "declining" }, "No showing in sixteen days.", "correct"],
      [8, 1, "contact", deals[6].contact_id, deals[6].agent_id, 0.74, "acted_on", -17, { property_views: 9, showings: 2, velocity: "accelerating" }, "Two showings in a week and nine listing views.", "correct"],
    ]
    for (const [n, p, entity_type, entity_id, agent_id, confidence, status, createdDay, trigger_signals, ai_reasoning, outcome] of DETECTIONS) {
      const pattern = PATTERNS[p - 1]
      put("pattern_detections", { id: fx("c9", n), pattern_id: fx("c8", p), brokerage_id: TENANT, entity_type, entity_id, agent_id, confidence, trigger_signals, ai_reasoning, pattern_type: pattern[2], status, expires_at: iso(createdDay + 7), agent_notified: true, agent_notified_at: iso(createdDay), acted_on_at: status === "acted_on" ? iso(createdDay + 1) : null, created_at: iso(createdDay) })
      put("pattern_predictions", { id: fx("ca", n), detection_id: fx("c9", n), brokerage_id: TENANT, agent_id, entity_type, entity_id, prediction_label: pattern[1], predicted_event: pattern[2], predicted_within_days: 7, predicted_date: day(createdDay + 7), probability: confidence, recommended_action: pattern[5], ai_reasoning, outcome, outcome_recorded_at: outcome ? iso(createdDay + 7) : null, created_at: iso(createdDay) })
    }
    // the points ledger: this month (from the 1st) and the two months before, in the reasons and amounts POINT_VALUES pays
    const EARN: Array<[string, number]> = [["SHOWING_COMPLETED", 50], ["FOLLOWUP_SENT", 10], ["OFFER_SUBMITTED", 50], ["TRAINING_COMPLETED", 25], ["OPEN_HOUSE_HOSTED", 25], ["CONTACT_ASSIGNED", 10]]
    const monthStartMs = Date.UTC(new Date(NOW).getUTCFullYear(), new Date(NOW).getUTCMonth(), 1)
    const daysIntoMonth = Math.floor((NOW - monthStartMs) / 86_400_000)
    let p = 0
    rosterAgents.forEach((ag, ai) => {
      for (let k = 0; k < 3 + ((ai * 3) % 5); k++) {
        const [reason, points] = EARN[(ai + k) % EARN.length]
        put("agent_points_log", { id: fx("cb", ++p), agent_id: ag.agentId, brokerage_id: TENANT, points, reason, reference_type: null, reference_id: null, created_at: iso(-((k * 3 + ai) % (daysIntoMonth + 1)), 14) })
      }
      for (let k = 0; k < 3; k++) {
        const [reason, points] = EARN[(ai + k + 2) % EARN.length]
        put("agent_points_log", { id: fx("cb", ++p), agent_id: ag.agentId, brokerage_id: TENANT, points, reason, reference_type: null, reference_id: null, created_at: iso(-(daysIntoMonth + 4 + k * 17 + ai), 14) })
      }
    })
    // the boards, folded from that ledger the way rankPoints ranks (value desc, then agent id), brokerage and team scope
    const ledger = db.agent_points_log ?? []
    const monthLabel = new Date(NOW).toISOString().slice(0, 7)
    const rank = (rows: Row[], since: number | null) => {
      const totals = new Map<string, number>()
      for (const r of rows) if (since === null || Date.parse(r.created_at) >= since) totals.set(r.agent_id, (totals.get(r.agent_id) ?? 0) + Number(r.points))
      return [...totals.entries()].filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([agent_id, metric_value], i) => ({ agent_id, metric_value, rank_position: i + 1 }))
    }
    const teamOf = new Map(rosterAgents.map((r) => [r.agentId, r.team]))
    let b = 0
    for (const [period_label, since] of [[monthLabel, monthStartMs], ["all_time", null]] as const) {
      for (const r of rank(ledger, since)) put("leaderboard_rankings", { id: fx("cc", ++b), brokerage_id: TENANT, team_id: null, scope: "brokerage", metric_type: "points", period_label, ...r, computed_at: iso(-0.25) })
      for (const team of [TEAM_COASTLINE, TEAM_RIDGE])
        for (const r of rank(ledger.filter((l) => teamOf.get(l.agent_id) === team), since)) put("leaderboard_rankings", { id: fx("cc", ++b), brokerage_id: TENANT, team_id: team, scope: "team", metric_type: "points", period_label, ...r, computed_at: iso(-0.25) })
    }
    for (const a of db.agents ?? []) if (a.brokerage_id === TENANT) a.gamification_points = ledger.filter((l) => l.agent_id === a.id).reduce((s, l) => s + Number(l.points), 0)
  }

  // ── the public pages a visitor sees (wave 159 round QZ, lane SC3): the agent page, the open-house kiosk, a lead form ──
  const userById = new Map((db.users ?? []).map((u) => [u.id, u]))
  for (const a of db.agents ?? []) {
    const u = userById.get(a.user_id)
    if (a.brokerage_id === TENANT && u) a.public_slug = `${u.first_name}-${u.last_name}`.toLowerCase()
  }
  const kioskListing = (db.listings ?? [])[6]
  put("open_house_events", {
    id: fx("eb", 1), brokerage_id: TENANT, agent_id: kioskListing.agent_id, listing_id: kioskListing.id, event_type: "open_house", status: "scheduled",
    title: `Open house — ${kioskListing.address}`, property_address: kioskListing.address, event_date: day(3), start_time: "13:00", end_time: "15:00", timezone: "America/New_York",
    is_published: false, registration_required: false, allow_walkins: true, cancelled_at: null, created_at: iso(-6), updated_at: iso(-1),
  })
  put("lead_capture_forms", {
    id: fx("ec", 1), brokerage_id: TENANT, agent_id: null, name: "Ask us about a home", slug: "larkhaven-ask", magnet_type: "generic_form", is_active: true, submission_count: 0,
    fields: [
      { key: "name", label: "Full name", type: "text", required: true },
      { key: "email", label: "Email", type: "email", required: true },
      // Not "property_address": that key makes the submission a home-value request (lib/kernel/lead-magnets.ts).
      { key: "home_asked_about", label: "Which home or address? (optional)", type: "text" },
      { key: "message", label: "How can we help?", type: "textarea" },
    ],
    thank_you_message: "Thank you — someone from Larkhaven Realty Group will be in touch.", redirect_url: null, tcpa_disclosure_text: null, created_at: iso(-20), updated_at: iso(-2),
  })

  return db
}

/** Tables the fixture serves although the live schema cache does not list them — EMPTY by design. */
export const EXTRA_TABLES = new Set<string>()
