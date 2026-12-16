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

/** Fixed "now" for relative dates (the capture day). */
export const NOW = Date.parse("2026-12-14T15:00:00.000Z")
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
    primary_color: "#1F4E5F", logo_url: null, license_number: "BK-0000000", license_state: "FL", onboarding_status: "completed", offers_cda: true,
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
      put("agents", {
        id: p.agentId, user_id: p.userId, brokerage_id: p.brokerageId, location_id: p.locationId, team_id: p.teamId, is_active: true, onboarding_status: "completed",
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
  for (let i = 0; i < 24; i++) {
    const [city, zip] = pick(CITIES)
    put("leads", {
      id: fx("e1", i + 1), brokerage_id: TENANT, first_name: FIRST[(i * 3 + 5) % FIRST.length], last_name: LAST[(i * 5 + 3) % LAST.length], email: `lead${i + 1}@mail.example`, phone: `(555) 017-${String(4100 + i * 13).slice(-4)}`,
      lifecycle_state: pick(["unconsented", "isa_qualifying", "isa_qualifying", "consented", "long_term_nurture"]), lead_temperature: pick(["hot", "warm", "cold"]), urgency_level: pick(["hot", "warm", "cool"]),
      timeline: pick(["1-3_months", "3-6_months", "6-12_months"]), source: pick(["Website — home value", "Open house sign-in", "Zillow referral", "Facebook lead ad", "Past client referral"]), source_origin: "brokerage", source_family: "lead",
      city, state: "FL", zip_code: zip, tcpa_consent: i % 3 !== 0, agent_id: null, contact_id: null, is_active: true, status: "active", lead_score: 40 + ((i * 17) % 55), created_at: iso(-30 + i), updated_at: iso(-(i % 6)),
    })
  }

  // ── listings ───────────────────────────────────────────────────────────────────────────────────────────────────
  const listingStages: Array<[string, string]> = [["MLS_ACTIVE", "active"], ["MLS_ACTIVE", "active"], ["COMING_SOON_ACTIVE", "coming_soon"], ["UNDER_CONTRACT", "pending"], ["LISTING_AGREEMENT_SIGNED", "listing_signed"], ["CLOSED", "sold"], ["MLS_ACTIVE", "active"], ["COMING_SOON_PREP", "coming_soon"]]
  listingStages.forEach(([stage, status], i) => {
    const ag = rosterAgents[i % rosterAgents.length]
    const [city, zip] = CITIES[i % CITIES.length]
    const price = 389000 + i * 61500
    put("listings", {
      id: fx("f1", i + 1), brokerage_id: TENANT, agent_id: ag.agentId, location_id: ag.office, team_id: ag.team, contact_id: i === 0 ? PERSONAS.seller.contactId : fx("d1", 10 + i),
      address: `${120 + i * 37} ${STREETS[i]}`, city, state: "FL", zip, list_price: price, bedrooms: 3 + (i % 3), bathrooms: 2 + (i % 2) * 0.5 + (i % 3 === 0 ? 1 : 0), sqft: 1680 + i * 210,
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
    const street = STREETS[i % STREETS.length]
    const closed = status === "closed"
    const txnId = fx("f2", i + 1)
    const gross = Math.round(price * 0.03)
    put("transactions", {
      id: txnId, brokerage_id: TENANT, agent_id: ag.agentId, contact_id: c.id, listing_id: i < 4 ? fx("f1", i + 1) : null, client_name: `${c.first_name} ${c.last_name}`,
      deal_name: `${c.first_name} ${c.last_name} — ${120 + i * 37} ${street}`, deal_type: dealType, status, stage, purchase_price: price,
      property_address: `${120 + i * 37} ${street}`, property_city: CITIES[i % CITIES.length][0], property_state: "FL", property_zip: CITIES[i % CITIES.length][1],
      contract_date: day(closed ? closedDay - 38 : -30 + i * 3), estimated_close_date: day(closed ? closedDay : 9 + i * 5), close_date: closed ? day(closedDay) : null, actual_close_date: closed ? day(closedDay) : null,
      commission_percentage: 3, estimated_commission: gross, commission_amount: closed ? gross : null, health_score: closed ? 100 : 62 + i * 5, win_probability: closed ? 100 : 70 + i * 3,
      created_at: iso(closed ? closedDay - 45 : -45 + i * 2), updated_at: iso(closed ? closedDay : -(i % 4)), deleted_at: null,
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
  const taskTitles = ["Send the inspection summary to the Morgans", "Confirm appraisal appointment", "Call back Olivia Bennett about the pre-approval", "Order the listing photos for Tidewater Drive", "Review the seller disclosure", "Follow up on the open-house sign-ins"]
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
      notes: i === 0 ? "Loved the screened lanai — ask about the roof age." : null, saved_at: iso(-12 + i * 2), last_verified_source: "tenant_listing", last_verified_at: iso(-1), last_verified_price: l.list_price, last_verified_status: "active",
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

  // ── newsletters: one sent issue, one the editorial review held, one draft ──────────────────────────────────────
  const nl = (n: number, r: Row) => put("newsletter_campaigns", { id: fx("fa", n), brokerage_id: TENANT, agent_id: PERSONAS.agent.agentId, created_by: PERSONAS.agent.userId, is_ai_generated: true, brand_compliance_passed: true, ...r })
  nl(1, { campaign_name: "December — Port Wren market pulse", subject_line: "What December means for Port Wren buyers", status: "sent", approval_status: "approved", send_date: iso(-9), open_rate: 46.2, click_rate: 7.9, unsubscribe_rate: 0.2, created_at: iso(-12) })
  nl(2, { campaign_name: "First-home path — January", subject_line: "Your first home in 2027: the three steps that matter", status: "deferred", approval_status: "pending_review", defer_reason: "editorial_review:figure_not_in_reading", created_at: iso(-2) })
  nl(3, { campaign_name: "Holiday open-house roundup", subject_line: "Four homes to see before the holidays", status: "draft", approval_status: "draft", created_at: iso(-1) })
  for (let i = 0; i < 18; i++) put("newsletter_subscribers", { id: fx("fb", i + 1), brokerage_id: TENANT, agent_id: PERSONAS.agent.agentId, email: `reader${i + 1}@mail.example`, status: "subscribed", source: "portal", subscribed_at: iso(-90 + i), created_at: iso(-90 + i) })

  // ── coaching: playbooks cached for the stages and personas the agent's clients are in (fresh — no model call) ──
  for (const stage of ["BUYER_SEARCHING", "BUYER_TOURING", "BUYER_SEARCH_CONFIGURED", "BUYER_OFFER_ELIGIBLE"]) {
    put("buyer_stage_coaching", {
      id: fx("fc", 1 + ["BUYER_SEARCHING", "BUYER_TOURING", "BUYER_SEARCH_CONFIGURED", "BUYER_OFFER_ELIGIBLE"].indexOf(stage)), brokerage_id: null, persona: null, buyer_stage: stage, is_active: true, ai_generated: false, generated_by: "preview_fixture",
      coaching_headline: stage === "BUYER_TOURING" ? "Turn showings into a short list" : stage === "BUYER_OFFER_ELIGIBLE" ? "Prepare the offer before the house appears" : "Narrow the search to what they will actually buy",
      coaching_body: "Review the last three homes they saw, write down what they liked about each, and agree on one deal-breaker before the next tour.",
      suggested_talking_points: ["Which of the last three homes would you have offered on, and why?", "What would make you walk away from a house you otherwise love?", "How soon after a great showing are you ready to write?"],
      common_objections: [{ objection: "We want to see more before deciding", response: "Agree on what 'more' must show you that the best one so far did not." }],
      next_action_prompt: "Send a two-line recap of the last showing with one question about the deal-breaker.",
      success_signals: ["They compare homes against each other, not against the listing photos"], risk_signals: ["Touring more than six homes without ranking any"], avoid_pitfalls: ["Do not add homes above their pre-approval to 'see what is out there'"],
      buyer_needs_now: ["A ranked short list", "A clear deal-breaker"], estimated_stage_duration: "2–4 weeks", created_at: iso(-3), updated_at: iso(-1),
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
  ;[["objection_handling", "high", "You answered the rate objection with a number before asking what payment they are comfortable with. Ask first."], ["rapport", "medium", "Strong open on the Delgado call: you used their words for the house they want."], ["closing", "medium", "Two calls ended without a next step on the calendar. Close each call with a date."]].forEach(([type, priority, content], i) =>
    put("call_coaching_insights", { id: fx("fd", i + 1), brokerage_id: TENANT, agent_id: coachAgent, insight_type: type, priority, content, dismissed: false, created_at: iso(-1 - i) }))
  ;[["Call Olivia Bennett — pre-approval expires in 9 days", "high", "follow_up"], ["Send the Morgans a recap of Tidewater Drive", "medium", "client_update"], ["Ask Hannah Kowalski for a review — closed 38 days ago", "low", "review_request"]].forEach(([title, priority, type], i) =>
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
  put("listing_presentations", {
    id: fx("fe", 1), brokerage_id: TENANT, agent_user_id: PERSONAS.agent.userId, property_address: `${l1.address}, ${l1.city}, FL`, built_at: iso(-4), created_at: iso(-6),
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
  ;([["draft", "market_update", "December in Port Wren: what buyers are seeing"], ["pending_review", "buyer_education", "Three costs first-time buyers forget"], ["approved", "agent_intro", "Meet Jordan Reyes, Coastline Collective"]] as const).forEach(([status, type, title], i) =>
    put("video_scripts_library", {
      id: fx("e3", i + 1), brokerage_id: TENANT, agent_id: PERSONAS.agent.agentId, created_by: PERSONAS.agent.userId, contact_id: null, listing_id: null, template_id: null,
      title, script_type: type, script_content: `${title}. Open on the marina, then the three points in plain words, then how to reach me.`, duration_target_seconds: 60 + i * 15,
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
  put("proactive_interventions", { id: fx("fd", 20), brokerage_id: TENANT, transaction_id: fx("f2", 2), issue_detected: "Appraisal is not ordered and the financing deadline is in 9 days.", ai_recommendation: "Ask the lender to confirm the appraisal order today.", client_impacted: "Mateo Alvarez", severity: "high", resolved: false, created_at: iso(-1) })

  return db
}

/** Tables the fixture serves although the live schema cache does not list them — EMPTY by design. */
export const EXTRA_TABLES = new Set<string>()
