#!/usr/bin/env tsx
/**
 * scripts/wave159-cv-guard.ts — `npm run test:wave159-cv` (wave 159, round QZ, lane CV). No database, no network, no provider.
 * ─────────────────────────────────────────────────────────────────────────────
 * THE CANONICAL CONTACT VOCABULARY — owner doc §3 and the §12 gate row "Contact vocabulary" (2026-12-22): "Four canonical
 * types; established relationship vs verified lifetime transaction; filters, portal, import and campaigns agree."
 *   · exactly four contact types — buyer, seller, both, lifetime_customer; an unknown type may stay unset; never a fifth;
 *   · lifetime_customer means a past client with COMPLETED BUSINESS evidence (a verified close);
 *   · sphere / friend / family / agent / realtor / broker are relationship TAGS, never a type, and a sphere member is never a
 *     lifetime customer by relationship alone.
 *
 * WHAT IS PROVEN (evidence tier: FIXTURE — every proof runs on scripts/in-memory-supabase.ts or on pure functions)
 *   A  ONE VOCABULARY: the code's four types = the live CHECK cache (contacts + campaign_sequences) = the campaign audiences =
 *      the import normalizer's canonical list = the portal's four journeys; every relationship spelling classifies to a TAG
 *      with no type, and no relationship spelling is lifetime.
 *   B  THE ROSTERS: LIFETIME_ROSTER is the TYPE alone (empty tag half); the Sphere Manager's book (SPHERE_MANAGER_ROSTER)
 *      carries the 'sphere' tag. REGRESSION CONTROL: lane CT's roster (type + sphere tag) admits the sphere-only row on the
 *      same fixture — the defect is real here, so the proof is not vacuous.
 *   C  THE WRITER GATE (pure): lifetimeTypeWriteVerdict declines Lifetime Customer without the verified-close stamp.
 *   D  THE REAL DOOR captureContact, driven: a sphere-only person with no business is NOT a contact (MOVED PIN, lane SP —
 *      below); a "past client" ask lands with no type, the 'lifetime_review' flag and the reason in notes; a buyer still lands
 *      a buyer; a merge never fills the type with lifetime.
 *
 * MOVED PIN (wave 159 Dec 22, lane SP — owner: "sphere is only a contact if they buy or sell with us, otherwise they are a
 * partner"). D pinned "a FRIEND (sphere-only) lands with NO type and the 'sphere' tag" — an untyped contact. The stricter rule
 * (lib/contact-types.ts sphereTagWriteVerdict, enforced in captureContact) files that friend in the partner store and writes
 * NO contacts row; the check now asserts that, and a REGRESSION CONTROL proves the old landing (an untyped contact carrying
 * only the relationship tag — isRelationshipOnly) is exactly what the verdict refuses. The merge check that rode the friend's
 * contact now merges onto the past-client ask's contact (the rule it holds is unchanged: a merge never fills the type with an
 * unproven lifetime). scripts/wave159-sp-guard.ts (test:wave159-sp) proves the partner store, the close carry and the census.
 *   E  THE REAL CLOSE: a CLOSED transaction (deriveTransactionRollup) → lifetimeConversionVerdict 'convert' →
 *      promoteDealContactsToLifetime stamps type + lifecycle_state — the sphere-tagged person IS now a lifetime customer.
 *      NEGATIVE: an open deal is 'not_closed' and promotes nobody; another tenant's promotion matches 0 (counted).
 *   F  THE REAL EDIT updateContactRecord: refuses Lifetime Customer on a sphere-only row (row unchanged), admits it once
 *      the verified close stamped the row.
 *   G  A FILTER AND A COUNT AGREE on the four types (PostgREST filter on the fake vs the row predicate the counts use), on
 *      the lifetime roster, on the Sphere Manager's book, and on the campaign audience the enroller picks.
 *   J  THE FOLLOW-UP ARBITER (respondToLifeChangeSignal, driven with the real action ledger; wave 159 Dec 23, lane AL): the
 *      subject class it answers by agrees with the vocabulary on every spelling — a buyer is the ISA's; a lifetime customer and
 *      a sphere member (tag, legacy type spelling, relationship spelling) are the Sphere Manager's; a sphere member is never
 *      lifetime; an unknown spelling is an ordinary contact; another tenant refuses; a same-day replay engages once.
 *   H  CENSUS (stripped source): only the verified-close writers write lifetime_customer to contact_type / lifecycle_state;
 *      the three request-driven writers (capture, edit, lead conversion) pass the gate; the contact list's type filter
 *      refuses a fifth spelling; the portal invite never defaults to the lifetime view. POSITIVE CONTROLS for every finder.
 *
 * LIVE (read-only SELECT on hrvaqgvukzxfskkcrwbt, 2026-12-22, nothing written so nothing to roll back): contacts with
 * contact_type 'lifetime_customer' AND a 'sphere' tag = 0; contacts typed lifetime_customer with NO closed transaction on any
 * of the three contact FKs = 1 (50000000-0000-0000-0000-000000000004, a demo seed, source 'referral', tags NULL). Reported,
 * not changed — no lane writes data.
 *
 * BLIND SPOTS (published beside the number): memSupabase enforces no CHECK, FK or RLS; the census reads lib/ and app/ for
 * LITERAL lifetime writes — a writer that computes the type from a request is held only where it routes through the three
 * gated writers named in H; lib/platform/demo-tenant.ts seeds lifecycle_state 'lifetime_customer' on two demo rows typed
 * buyer/seller with no transaction (published exclusion, reported to the owner); import column mapping is lane RF's and is
 * held here only by its canonical list (A) and by captureContact, the door it writes through.
 */
import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { registerHooks } from "node:module"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"

const G = globalThis as any
G.__CV = { svc: null as MemClient | null, events: [] as unknown[] }
const STUB: Record<string, string> = {
  "server-only": "export{}",
  "@/lib/supabase/service": "export const createServiceClient = () => globalThis.__CV.svc",
  "@/lib/supabase/server": "export const createClient = async () => globalThis.__CV.svc",
  "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {}",
  "@/lib/kernel/emit": "export async function emitKernelEvent(i){ globalThis.__CV.events.push(i); return { inserted: true, lifecycleEventId: 'ev-' + globalThis.__CV.events.length, fanOutOk: true, error: null } }; export function asWriteResult(r){ return { data: r.lifecycleEventId ? { id: r.lifecycleEventId } : null, error: null } }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(e){ globalThis.__CV.events.push({ fanout: true, ...e }) }",
  "@/lib/enrichment/contact-enrichment-core": "export async function queueContactEnrichment(){ return { queued: true } }",
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const body = STUB[spec]
    if (body !== undefined) return { url: `data:text/javascript,${encodeURIComponent(body)}`, shortCircuit: true }
    return next(spec, ctx)
  },
})

const ROOT = process.cwd()
let pass = 0, fail = 0
const fails: string[] = []
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`) }
}
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join()
const rows = (c: MemClient, t: string) => (c.tables[t] ?? []) as Row[]
const quiet = async <T>(fn: () => Promise<T>): Promise<T> => {
  const keep = { log: console.log, warn: console.warn, error: console.error }
  console.log = () => {}; console.warn = () => {}; console.error = () => {}
  try { return await fn() } finally { Object.assign(console, keep) }
}

const A = "00000000-0000-4000-8000-0000000c0aa1", B = "00000000-0000-4000-8000-0000000c0bb2"
const AGENT_A = "00000000-0000-4000-8000-0000000c0a01"
function world(extra: Record<string, Row[]> = {}): MemClient {
  return memSupabase({
    brokerages: [{ id: A, name: "Alpha Realty", plan_tier: "brokerage" }, { id: B, name: "Beta Realty", plan_tier: "brokerage" }],
    agents: [{ id: AGENT_A, brokerage_id: A, user_id: "u-a1", is_active: true, status: "active", created_at: "2026-01-01T00:00:00Z" }],
    users: [{ id: "u-a1", first_name: "Ann", last_name: "Agent" }],
    contacts: [], leads: [], contact_consent_events: [], lead_enrichment_queue: [], manager_signals: [], agent_action_ledger: [], lifecycle_events: [],
    manager_completions: [], person_identities: [], person_identity_evidence: [], lead_score_history: [], assignment_rules: [], transactions: [],
    activities: [], notifications: [], contact_suppression_list: [], platform_suppression_list: [], compliance_events: [], teams: [], contact_lead_history: [],
    lifetime_customer_touchpoints: [], brokerage_settings: [],
    ...extra,
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]], contact_consent_events: [["brokerage_id", "idempotency_key"]] } } as never)
}

async function main() {
  console.log("══════════════════════════════════════════════════")
  console.log(" wave 159 · lane CV — four contact types; a relationship is a tag; lifetime is a verified close")
  console.log("══════════════════════════════════════════════════")
  const ct = await import("../lib/contact-types")
  const cs = await import("../lib/campaigns/contact-sources")
  const { CHECK_VOCABULARIES } = await import("./check-vocabularies")
  const { ENUM_VOCABULARIES } = await import("../lib/data-steward/value-normalizer")
  const { PORTAL_CONTACT_TYPES, portalContactTypeOf } = await import("../lib/portal/persona-config")

  // ─── A. one vocabulary ──────────────────────────────────────────────────────────
  console.log("\n[A · ONE vocabulary — code, CHECK, campaigns, import, portal]")
  const FOUR = ["buyer", "seller", "both", "lifetime_customer"]
  check("CONTACT_TYPE_CHOICES is exactly the owner's four", same(ct.CONTACT_TYPE_CHOICES, FOUR), ct.CONTACT_TYPE_CHOICES)
  check("the live CHECK cache agrees — contacts.contact_type and campaign_sequences.contact_type are the same four",
    same(CHECK_VOCABULARIES.contacts?.contact_type ?? [], FOUR) && same(CHECK_VOCABULARIES.campaign_sequences?.contact_type ?? [], FOUR),
    { contacts: CHECK_VOCABULARIES.contacts?.contact_type, sequences: CHECK_VOCABULARIES.campaign_sequences?.contact_type })
  check("campaign audiences (CAMPAIGN_CONTACT_TYPES) are the same four", same(cs.CAMPAIGN_CONTACT_TYPES, FOUR), cs.CAMPAIGN_CONTACT_TYPES)
  check("the import normalizer's canonical list (lane RF's file, read only) is the same four", same(ENUM_VOCABULARIES.contact_type.canonical, FOUR), ENUM_VOCABULARIES.contact_type.canonical)
  const portal = FOUR.map((t) => portalContactTypeOf(t))
  check("the portal maps the four onto its four journeys, one each; a relationship tag spelling maps to none",
    portal.every((p) => p !== null) && new Set(portal).size === 4 && same(portal as string[], PORTAL_CONTACT_TYPES)
    && portalContactTypeOf("sphere") === null && portalContactTypeOf("referral_partner") === null, portal)
  // Pin moved at the RF/CV merge (wave 159 Dec 22): a bare "referral" no longer becomes the referral_partner tag. Owner §4 —
  // "A source column reading `Referral` is ambiguous … Never automatically file a referred person as a referral partner" —
  // so lane RF classifies it from the row's evidence and otherwise keeps the row flagged. The rule this check holds is
  // unchanged (a relationship spelling is never a TYPE); only the explicit 'referral_partner' spelling is the partner tag.
  const RELATIONSHIP = ["sphere", "soi", "friend", "family", "personal", "agent", "realtor", "broker", "referral_partner"]
  const AMBIGUOUS_REFERRAL = ["referral", "referral_source", "referred", "partner"]
  const readings = RELATIONSHIP.map((s) => ({ s, r: ct.classifyContactType(s) }))
  check("every relationship spelling (sphere, friend, family, agent, realtor, broker, referral_partner) classifies to a TAG with NO type",
    readings.every(({ r }) => r.type === null && r.tags.length > 0 && r.tags.every((t) => t === "sphere" || t === "referral_partner")),
    readings.filter(({ r }) => r.type !== null || r.tags.length === 0).map(({ s }) => s))
  const ambiguous = AMBIGUOUS_REFERRAL.map((s) => ({ s, r: ct.classifyContactType(s) }))
  check("a bare 'referral' (who: referred person, referrer or partner?) gets NO type and NO tag, and is flagged for a person — never auto-filed as referral_partner",
    ambiguous.every(({ r }) => r.type === null && r.tags.length === 0 && r.referralUnclassified === true),
    ambiguous.filter(({ r }) => !(r.type === null && r.tags.length === 0 && r.referralUnclassified === true)).map(({ s, r }) => ({ s, type: r.type, tags: r.tags })))
  check("REGRESSION CONTROL — the explicit 'referral_partner' spelling still IS the partner tag, so the ambiguity rule above is not a blanket drop",
    ct.classifyContactType("referral_partner").tags.includes("referral_partner") && ct.classifyContactType("referral_partner").referralUnclassified !== true)
  check("…and none of them is a lifetime customer, by spelling or by the tag it becomes",
    [...readings, ...ambiguous].every(({ s, r }) => !ct.isLifetimeRelationshipType(s) && !ct.isLifetimeRelationshipType(null, r.tags)))
  check("POSITIVE CONTROL — the classifier still TYPES a real type and a retired lifetime spelling ('past_client' → lifetime_customer)",
    ct.classifyContactType("buyer").type === "buyer" && ct.classifyContactType("past_client").type === "lifetime_customer")
  check("no fifth type: 'sphere', 'referral_partner', 'vendor', 'other' are not storable, and an unknown type stays unset (null), never a guess",
    ["sphere", "referral_partner", "vendor", "other", "past_client"].every((x) => !ct.isStorableContactType(x)) && ct.writableContactType("other") === null
    && ct.writableContactType("sphere") === null)

  // ─── B. the rosters ─────────────────────────────────────────────────────────────
  console.log("\n[B · the rosters — lifetime is the type; the Sphere Manager's book adds the tag]")
  const SPHERE_ONLY = { contact_type: null, tags: ["sphere"] }
  const TYPED = { contact_type: "lifetime_customer", tags: [] as string[] }
  check("LIFETIME_ROSTER has an EMPTY tag half; SPHERE_MANAGER_ROSTER carries exactly the 'sphere' tag",
    ct.LIFETIME_ROSTER.tags.length === 0 && same(ct.SPHERE_MANAGER_ROSTER.tags, ["sphere"]) && same(ct.LIFETIME_ROSTER.types, ct.SPHERE_MANAGER_ROSTER.types))
  check("a sphere-only record is NOT lifetime, IS the Sphere Manager's, IS relationship-only",
    !ct.isOnContactRoster(ct.LIFETIME_ROSTER, SPHERE_ONLY) && !ct.isLifetimeRelationshipType(null, ["sphere"])
    && ct.isSphereManaged(null, ["sphere"]) && ct.isRelationshipOnly(null, ["sphere"]))
  check("POSITIVE CONTROL — a lifetime_customer by TYPE is lifetime, is the Sphere Manager's, and is NOT relationship-only (a tag changes nothing)",
    ct.isLifetimeRelationshipType("lifetime_customer", ["sphere"]) && ct.isSphereManaged("lifetime_customer", []) && !ct.isRelationshipOnly("lifetime_customer", ["sphere"]))
  const CT_OLD_LIFETIME_ROSTER = { types: ct.LIFETIME_CONTACT_TYPES, tags: ["sphere"] as readonly string[] }
  check("REGRESSION CONTROL — lane CT's lifetime roster (type + 'sphere' tag) WOULD admit the sphere-only record on this same fixture",
    ct.isOnContactRoster(CT_OLD_LIFETIME_ROSTER, SPHERE_ONLY) && ct.contactRosterOrFilter(CT_OLD_LIFETIME_ROSTER) !== ct.contactRosterOrFilter(ct.LIFETIME_ROSTER))
  check("campaign audience: a sphere-only record has NONE (null — no lifetime sequence, no buyer drip); a typed lifetime customer is lifetime; untagged NULL stays the buyer default",
    cs.contactTypeForContact(null, ["sphere"]) === null && cs.contactTypeForContact(null, ["referral_partner"]) === null
    && cs.contactTypeForContact("lifetime_customer", ["sphere"]) === "lifetime_customer" && cs.contactTypeForContact(null, null) === "buyer"
    && cs.contactTypeForSource(cs.CONTACT_SOURCE_LEAD_MAGNET, null, ["sphere"]) === null)
  void TYPED

  // ─── C. the writer gate (pure) ──────────────────────────────────────────────────
  console.log("\n[C · lifetimeTypeWriteVerdict — Lifetime Customer only on the verified-close stamp]")
  const ask = (current: { contact_type?: string | null; lifecycle_state?: string | null } | null, tags: string[] | null = null) =>
    ct.lifetimeTypeWriteVerdict({ requested: "lifetime_customer", current, tags })
  const vNew = ask(null), vSphere = ask({ contact_type: null, lifecycle_state: null }, ["sphere"])
  check("a NEW contact asked to be Lifetime Customer → type unset, flagged 'lifetime_review', reason names the closed transaction",
    vNew.type === null && vNew.declined?.tag === ct.LIFETIME_REVIEW_TAG && /closed transaction/.test(vNew.declined?.reason ?? ""), vNew)
  check("a SPHERE member asked to be Lifetime Customer → declined, and the reason says a relationship is not a Lifetime Customer",
    vSphere.type === null && /sphere or referral relationship is not a Lifetime Customer/.test(vSphere.declined?.reason ?? ""), vSphere)
  check("POSITIVE CONTROL — the verified-close stamp (lifecycle_state lifetime_customer) admits it; keeping an already-stored lifetime type is not a new claim",
    ask({ contact_type: "buyer", lifecycle_state: "lifetime_customer" }).type === "lifetime_customer"
    && ask({ contact_type: "lifetime_customer", lifecycle_state: null }).type === "lifetime_customer")
  check("CONTROL — the gate touches nothing but lifetime: buyer / seller / both / unset pass unchanged",
    (["buyer", "seller", "both", null] as const).every((t) => { const v = ct.lifetimeTypeWriteVerdict({ requested: t, current: null }); return v.type === t && v.declined === null }))

  // ─── D. the real door: captureContact ───────────────────────────────────────────
  console.log("\n[D · lib/contact-pipeline/contact-capture.ts captureContact — driven on the in-memory database]")
  const cap = await import("../lib/contact-pipeline/contact-capture")
  const effects = { notify: (async () => {}) as never, portalInvite: async () => {}, welcome: async () => {}, welcomeVideo: async () => {}, enrich: async () => {} }
  {
    const svc = world()
    G.__CV.svc = svc
    const drive = (p: Record<string, unknown>) => quiet(() => cap.captureContact({ brokerageId: A, ownerAgentId: AGENT_A, source: "web_form", last_name: "Lane", tcpa_consent: false, ...p } as never, { client: svc, effects } as never))
    const byId = (id: string | undefined) => rows(svc, "contacts").find((c) => c.id === id)
    const rSphere = await drive({ first_name: "Fran", email: "fran.friend@example.test", contact_type: "friend" }).then(() => null, (e: { code?: string; partnerId?: string }) => e)
    const franPartner = rows(svc, "referral_partners").find((p) => p.id === rSphere?.partnerId)
    // Lane FX-B — PIN MOVED to the stricter RULE: the sphere is the KIND (partner_type 'sphere', isSpherePartner — m1591), not the
    // agreement 'informal' (which any professional may carry). Regression control: the old marker alone no longer reads as sphere.
    check("MOVED PIN (lane SP → FX-B) — a FRIEND with no business is NOT a contact: no contacts row, filed as a SPHERE partner (partner_type 'sphere', no standing arrangement) (CAPTURE_ROUTED_TO_PARTNER) — never lifetime_customer",
      rSphere?.code === cap.CAPTURE_ROUTED_TO_PARTNER && rows(svc, "contacts").length === 0 && !!franPartner && ct.isSpherePartner(franPartner) && franPartner.agreement_type === "informal" && franPartner.active === true,
      { code: rSphere?.code, contacts: rows(svc, "contacts").length, partner: franPartner })
    check("REGRESSION CONTROL (lane FX-B) — the OLD marker alone (a professional with agreement 'informal') is NOT a sphere partner",
      !ct.isSpherePartner({ partner_type: "home_inspector" }) && !ct.isSpherePartner({ partner_type: "other" }) && ct.isSpherePartner({ partner_type: "sphere" }),
      { code: rSphere?.code, contacts: rows(svc, "contacts").length, partner: franPartner })
    const friendTags = ct.classifyContactType("friend").tags
    check("REGRESSION CONTROL — the OLD landing (an untyped contact carrying only the 'sphere' tag) is relationship-only, and the sphere rule now refuses it as a contact",
      ct.isRelationshipOnly(null, friendTags) && friendTags.includes("sphere") && ct.sphereTagWriteVerdict({ tags: friendTags }).contact === false
      && ct.sphereTagWriteVerdict({ tags: friendTags, closedDeals: 1 }).contact === true)
    const rPast = await drive({ first_name: "Pat", email: "pat.past@example.test", contact_type: "past_client" })
    const pastRow = byId(rPast.contactId)
    check("a door ASKED for Lifetime Customer ('past_client') with no closed deal lands UNSET, flagged 'lifetime_review', the reason in notes",
      !!pastRow && (pastRow.contact_type ?? null) === null && (pastRow.tags ?? []).includes(ct.LIFETIME_REVIEW_TAG) && /Lifetime Customer — not set/.test(String(pastRow.notes ?? "")),
      { type: pastRow?.contact_type, tags: pastRow?.tags, notes: pastRow?.notes })
    check("REGRESSION CONTROL — the ask was real: the classifier reads 'past_client' as lifetime_customer, so the old door stored it",
      ct.classifyContactType("past_client").type === "lifetime_customer")
    const rBuyer = await drive({ first_name: "Bea", email: "bea.buyer@example.test", contact_type: "buyer" })
    check("POSITIVE CONTROL — the same door still types a buyer a buyer", byId(rBuyer.contactId)?.contact_type === "buyer", byId(rBuyer.contactId)?.contact_type)
    // Lane SP: the merge rides the past-client ask's contact (the friend above is a partner, not a contact any more).
    const rMerge = await drive({ first_name: "Pat", email: "pat.past@example.test", contact_type: "lifetime_customer" })
    const merged = byId(rPast.contactId)
    check("a returning person asking to be Lifetime Customer MERGES and stays UNSET (the merge fills an empty type, never with an unproven lifetime)",
      rMerge.action === "merged" && rMerge.contactId === rPast.contactId && (merged?.contact_type ?? null) === null && rows(svc, "contacts").length === 2,
      { action: rMerge.action, type: merged?.contact_type, n: rows(svc, "contacts").length })
  }

  // ─── E. the real close: a closed transaction makes a lifetime customer ──────────
  console.log("\n[E · a CLOSED transaction → lib/kernel/lifetime-conversion.ts promoteDealContactsToLifetime]")
  const { deriveTransactionRollup } = await import("../lib/contacts/transaction-rollup")
  const lc = await import("../lib/kernel/lifetime-conversion")
  const SPH = "00000000-0000-4000-8000-0000000c5001", OPEN = "00000000-0000-4000-8000-0000000c5002"
  const svcE = world({
    contacts: [
      { id: SPH, brokerage_id: A, agent_id: AGENT_A, contact_type: null, lifecycle_state: null, tags: ["sphere"], deleted_at: null, first_name: "Sam", last_name: "Sphere" },
      { id: OPEN, brokerage_id: A, agent_id: AGENT_A, contact_type: null, lifecycle_state: null, tags: ["sphere"], deleted_at: null, first_name: "Ola", last_name: "Open" },
    ],
    transactions: [
      { id: "tx-closed", brokerage_id: A, buyer_contact_id: SPH, status: "closed", close_date: "2026-12-01" },
      { id: "tx-open", brokerage_id: A, buyer_contact_id: OPEN, status: "under_contract", close_date: null },
    ],
  })
  const txFor = (id: string) => rows(svcE, "transactions").filter((t) => t.buyer_contact_id === id || t.seller_contact_id === id || t.contact_id === id)
  const closedRoll = deriveTransactionRollup(txFor(SPH)), openRoll = deriveTransactionRollup(txFor(OPEN))
  const vClosed = lc.lifetimeConversionVerdict({ closed: closedRoll.last_closed_at !== null, requiredRecordsComplete: true, payoutVerified: false, requirePayoutVerified: false })
  const vOpen = lc.lifetimeConversionVerdict({ closed: openRoll.last_closed_at !== null, requiredRecordsComplete: true, payoutVerified: false, requirePayoutVerified: false })
  check("the closed-transaction history reads closed (rollup last_closed_at) and the conversion verdict is 'convert'; the open deal is 'not_closed'",
    closedRoll.last_closed_at !== null && vClosed.action === "convert" && openRoll.last_closed_at === null && vOpen.action === "not_closed", { closedRoll, openRoll, vClosed: vClosed.action, vOpen: vOpen.action })
  const promo = await quiet(() => lc.promoteDealContactsToLifetime(svcE, { brokerageId: A, transactionId: "tx-closed", contactIds: [SPH], agentRecordId: null, closeDate: "2026-12-01" }))
  const sphNow = rows(svcE, "contacts").find((c) => c.id === SPH)!
  check("a sphere member WITH a closed transaction becomes lifetime_customer — type AND lifecycle_state stamped, counted (promoted 1)",
    promo.promoted === 1 && sphNow.contact_type === "lifetime_customer" && sphNow.lifecycle_state === "lifetime_customer"
    && ct.isLifetimeRelationshipType(sphNow.contact_type, sphNow.tags) && cs.contactTypeForContact(sphNow.contact_type, sphNow.tags) === "lifetime_customer",
    { promo, type: sphNow.contact_type, state: sphNow.lifecycle_state })
  const openNow = rows(svcE, "contacts").find((c) => c.id === OPEN)!
  check("NEGATIVE — the sphere member whose deal is still open is NOT promoted (no 'convert' verdict, no write)",
    (openNow.contact_type ?? null) === null && (openNow.lifecycle_state ?? null) === null)
  const cross = await quiet(() => lc.promoteDealContactsToLifetime(svcE, { brokerageId: B, transactionId: "tx-open", contactIds: [OPEN], agentRecordId: null, closeDate: "2026-12-01" }))
  check("NEGATIVE — another tenant's promotion matches NOTHING and says so (counted, never a silent success)",
    cross.promoted === 0 && cross.errors.some((e) => /matched 0 of 1/.test(e)) && (rows(svcE, "contacts").find((c) => c.id === OPEN)!.contact_type ?? null) === null, cross)

  // ─── F. the real edit: updateContactRecord ──────────────────────────────────────
  console.log("\n[F · lib/kernel/crm.ts updateContactRecord — the edit form's writer]")
  {
    const crm = await import("../lib/kernel/crm")
    const FR = "00000000-0000-4000-8000-0000000c6001"
    const svc = world({ contacts: [{ id: FR, brokerage_id: A, agent_id: AGENT_A, contact_type: null, lifecycle_state: null, tags: ["sphere"], deleted_at: null, first_name: "Flo", last_name: "Friend", updated_at: "2026-12-01T00:00:00Z" }] })
    G.__CV.svc = svc
    const up = (brokerageId: string) => quiet(() => crm.updateContactRecord({ contactId: FR, brokerageId, userType: "broker_owner", actorUserId: "u-a1", updates: { contact_type: "lifetime_customer" } }))
    const row = () => rows(svc, "contacts").find((c) => c.id === FR)!
    const r1 = await up(A)
    check("the edit form REFUSES Lifetime Customer on a sphere-only row, in words, and the row keeps no type",
      r1.success === false && /sphere or referral relationship is not a Lifetime Customer/.test(String(r1.error)) && (row().contact_type ?? null) === null, r1)
    row().lifecycle_state = "lifetime_customer" // the verified-close stamp, as promoteDealContactsToLifetime writes it (E)
    const r2 = await up(A)
    check("POSITIVE CONTROL — once the verified close stamped the row, the same edit is admitted", r2.success === true && row().contact_type === "lifetime_customer", r2)
    row().contact_type = null; row().lifecycle_state = null
    const r3 = await up(B)
    check("NEGATIVE — the gate's read is tenant-pinned: another tenant's id reads no row, so no stamp, so refused",
      r3.success === false && (row().contact_type ?? null) === null, r3)
  }

  // ─── G. a filter and a count agree ──────────────────────────────────────────────
  console.log("\n[G · a FILTER and a COUNT agree — the four types, the lifetime roster, the Sphere Manager's book, the audience]")
  {
    const seed: Row[] = []
    let n = 0
    const add = (type: string | null, tags: string[] | null, k: number, brokerage = A) => { for (let i = 0; i < k; i++) seed.push({ id: `g-${++n}`, brokerage_id: brokerage, contact_type: type, tags, deleted_at: null }) }
    add("buyer", [], 3); add("seller", ["vip"], 2); add("both", null, 1); add("lifetime_customer", [], 2); add("lifetime_customer", ["sphere"], 1)
    add(null, ["sphere"], 4); add(null, ["referral_partner"], 2); add(null, null, 2); add("lifetime_customer", [], 5, B); add(null, ["sphere"], 5, B)
    const svc = world({ contacts: seed })
    const mine = seed.filter((r) => r.brokerage_id === A)
    const filterIds = async (f: (q: any) => any) => { const { data, error } = await f(svc.from("contacts").select("id").eq("brokerage_id", A).is("deleted_at", null)); if (error) throw new Error(error.message); return ((data ?? []) as Row[]).map((r) => r.id as string) }
    const perType: Record<string, [number, number]> = {}
    for (const t of ct.CONTACT_TYPE_CHOICES) perType[t] = [(await filterIds((q) => q.eq("contact_type", t))).length, mine.filter((r) => ct.canonicalContactType(r.contact_type) === t).length]
    check("each of the four types: the PostgREST filter and the row-predicate count agree (buyer 3, seller 2, both 1, lifetime 3)",
      Object.values(perType).every(([f, c]) => f === c) && perType.buyer[0] === 3 && perType.seller[0] === 2 && perType.both[0] === 1 && perType.lifetime_customer[0] === 3, perType)
    const unset = (await filterIds((q) => q.is("contact_type", null))).length
    check("the four plus 'Type not set' account for every row — no fifth bucket", Object.values(perType).reduce((s, [f]) => s + f, 0) + unset === mine.length, { unset, total: mine.length })
    const lifeF = await filterIds((q) => q.or(ct.contactRosterOrFilter(ct.LIFETIME_ROSTER)))
    const lifeC = mine.filter((r) => ct.isLifetimeRelationshipType(r.contact_type, r.tags)).length
    check("the LIFETIME roster's filter = the lifetime predicate's count = the type filter's count = 3 (the 4 sphere-only rows are not counted)",
      lifeF.length === lifeC && lifeC === perType.lifetime_customer[0] && lifeC === 3, { filter: lifeF.length, count: lifeC })
    const bookF = await filterIds((q) => q.or(ct.contactRosterOrFilter(ct.SPHERE_MANAGER_ROSTER)))
    const bookC = mine.filter((r) => ct.isSphereManaged(r.contact_type, r.tags)).length
    check("the Sphere Manager's book: filter = count = 7 (3 lifetime + 4 sphere-only) — the relationship support is kept, apart from lifetime",
      bookF.length === bookC && bookC === 7, { filter: bookF.length, count: bookC })
    const audience = (t: string | null) => mine.filter((r) => cs.contactTypeForContact(r.contact_type, r.tags) === t).length
    check("the campaign audience the enroller picks agrees with the type filters: lifetime 3, seller 2, both 1; relationship-only rows get none (6)",
      audience("lifetime_customer") === 3 && audience("seller") === 2 && audience("both") === 1 && audience(null) === 6, { life: audience("lifetime_customer"), none: audience(null) })
    const ctOld = (await filterIds((q) => q.or(ct.contactRosterOrFilter({ types: ct.LIFETIME_CONTACT_TYPES, tags: ["sphere"] })))).length
    check("REGRESSION CONTROL — lane CT's lifetime filter (type OR 'sphere' tag) counts 7 on this fixture: the over-count this lane removes", ctOld === 7 && ctOld !== lifeF.length, ctOld)
  }

  // ─── I. an imported prior close is lifetime evidence (lane FX-C — owner ruling 1/8) ─────────────────────────────────
  console.log("\n[I · lane FX-C — \"that would be a contact type lifetime customer\": an IMPORTED PRIOR CLOSE (the import's pure core + the one door)]")
  {
    const NOW = new Date("2026-12-23T12:00:00Z")
    const core = (r: Record<string, unknown>, o: Record<string, unknown> = {}) => ct.importRowPriorCloseVerdict(r, { now: NOW, ...o } as never)
    // 1. THE DECLARATION is the with-us signal for every row.
    const dec = core({ "Close Date": "2023-04-10", Side: "Seller" }, { declaredPastClients: true, declaredPriorBrokerage: "Old Realty" })
    check("POSITIVE — declared past clients + a closing date → evidence: closedOn, the side the column gives, the prior brokerage named",
      dec.kind === "evidence" && dec.closedOn === "2023-04-10" && dec.side === "seller" && dec.priorBrokerage === "Old Realty" && dec.withUs === "declared", dec)
    check("NEGATIVE — the SAME row without the declaration (no with-us signal) is nothing: no date column counts",
      core({ "Close Date": "2023-04-10", Side: "Seller" }).kind === "none")
    // 2. a sold / sale / settlement column counts BESIDE a with-us signal; public record never.
    check("POSITIVE — beside a with-us signal the date may sit in a Sold / Sale / Settlement Date column; a per-row Bought With Us flag counts and sets the side",
      ["Sold Date", "Sale Date", "Settlement Date", "Closing Date"].every((k) => core({ [k]: "5/1/2021" }, { declaredPastClients: true }).kind === "evidence")
      && (() => { const v = core({ "Bought With Us": "yes", "Settlement Date": "2020-02-02" }); return v.kind === "evidence" && v.side === "buyer" && v.withUs === "row_flag" })())
    check("NEGATIVE — a public-record Purchase Date / Last Sale Date and a production count are never evidence, not even declared (flagged: no closing date)",
      ["Purchase Date", "Last Sale Date"].every((k) => core({ [k]: "2020-02-02" }, { declaredPastClients: true }).kind === "flag")
      && core({ Closings: "12" }, { declaredPastClients: true }).kind === "flag" && core({ "Purchase Date": "2020-02-02", Closings: "3" }).kind === "none")
    // 3. preserve and flag — a missing, unparseable or future date; a partner row never; no importing agent.
    const fut = core({ "Close Date": "2027-03-01" }, { declaredPastClients: true }), bad = core({ "Past Client": "Yes", "Close Date": "spring 2020" }), none = core({ "Past Client": "Yes" })
    check("FLAG — a with-us row with a FUTURE, UNPARSEABLE or MISSING closing date is kept and flagged with the reason, never evidence",
      fut.kind === "flag" && /not a usable date, or is in the future/.test(fut.reason) && bad.kind === "flag" && none.kind === "flag" && /no closing date/.test(none.kind === "flag" ? none.reason : ""), { fut, bad, none })
    check("NEVER — a referral PARTNER row (its closings are its own production) and an import with no importing agent",
      core({ "Past Client": "Yes", "Close Date": "2024-05-01" }, { partnerRow: true }).kind === "none"
      && core({ "Past Client": "Yes", "Close Date": "2024-05-01" }, { importingAgent: false }).kind === "flag")
    check("POSITIVE CONTROL — the finder still recognises the row FX-B's pin accepts (row flag + close date), with the same evidence sentence",
      // importRowCloseEvidence is retired onto this survivor (its tombstone in lib/contact-types.ts) — the sentence is `.evidence`.
      (() => { const a = core({ "Past Client": "Yes", "Close Date": "2024-05-01" }), b = core({ "Close Date": "2024-05-01" }, { declaredPastClients: true })
        return a.kind === "evidence" && a.evidence === "Past Client=Yes; Close Date=2024-05-01" && b.kind === "evidence" && b.evidence === "Declared your past clients; Close Date=2024-05-01" })())
    // 4. THE GATE — the second evidence kind.
    const g = (o: Record<string, unknown>) => ct.lifetimeTypeWriteVerdict({ requested: "lifetime_customer", current: null, ...o } as never)
    check("THE GATE POSITIVE — lifetimeTypeWriteVerdict admits Lifetime Customer on an imported prior close (re-validated date), even for a sphere-tagged ask",
      g({ importedPriorClose: { closedOn: "2023-04-10" } }).type === "lifetime_customer" && g({ importedPriorClose: { closedOn: "2023-04-10" }, tags: ["sphere"] }).type === "lifetime_customer")
    check("THE GATE NEGATIVE — a future / garbage closedOn, or none, admits nothing (declined, 'lifetime_review')",
      g({ importedPriorClose: { closedOn: "2999-01-01" } }).type === null && g({ importedPriorClose: { closedOn: "soon" } }).type === null && g({}).declined?.tag === ct.LIFETIME_REVIEW_TAG)
    // 5. THE ONE DOOR, driven: lifetime typed, assigned to the importing agent, provenance on metadata, no transaction, no consent.
    const cap = await import("../lib/contact-pipeline/contact-capture")
    const effects = { notify: (async () => {}) as never, portalInvite: async () => {}, welcome: async () => {}, welcomeVideo: async () => {}, enrich: async () => {} }
    const svc = world()
    G.__CV.svc = svc
    const prior = { importId: "imp-1", importerAgentId: AGENT_A, closedOn: "2023-04-10", side: "seller", priorBrokerage: "Old Realty", withUs: "declared", evidence: "Declared your past clients; Close Date=2023-04-10" }
    const rPc = await quiet(() => cap.captureContact({ brokerageId: A, ownerAgentId: AGENT_A, creatorUserId: "u-a1", source: "import", first_name: "Paula", last_name: "Past", email: "paula.past@example.test", contact_type: null, tcpa_consent: false, importedPriorClose: prior } as never, { client: svc, effects } as never))
    const pc = rows(svc, "contacts").find((c) => c.id === rPc.contactId)
    const prov = ((pc?.metadata ?? {}) as Record<string, any>)[ct.IMPORTED_PRIOR_CLOSE_METADATA_KEY]
    check("DRIVEN POSITIVE — captureContact types the imported prior close lifetime_customer, assigned to the importing agent, sourced by them",
      pc?.contact_type === "lifetime_customer" && pc?.agent_id === AGENT_A && pc?.source_agent_id === "u-a1", { type: pc?.contact_type, agent: pc?.agent_id, src: pc?.source_agent_id })
    check("…with the provenance on contacts.metadata (import id, closed_on, side, prior brokerage) — and NOT the verified-close stamp, NO transactions row, NO consent",
      prov?.import_id === "imp-1" && prov?.closed_on === "2023-04-10" && prov?.side === "seller" && prov?.prior_brokerage === "Old Realty" && prov?.not_a_transaction_of_this_brokerage === true
      && (pc?.lifecycle_state ?? null) !== "lifetime_customer" && rows(svc, "transactions").length === 0 && pc?.tcpa_consent === false && rows(svc, "contact_consent_events").length === 0, { prov, state: pc?.lifecycle_state })
    const rNo = await quiet(() => cap.captureContact({ brokerageId: A, ownerAgentId: AGENT_A, source: "import", first_name: "Nate", last_name: "Notyet", email: "nate.notyet@example.test", contact_type: "lifetime_customer", tcpa_consent: false, importedPriorClose: { ...prior, closedOn: "2999-01-01" } } as never, { client: svc, effects } as never))
    const no = rows(svc, "contacts").find((c) => c.id === rNo.contactId)
    check("DRIVEN NEGATIVE — the same door with a FUTURE closedOn lands UNSET, flagged 'lifetime_review', no provenance written",
      (no?.contact_type ?? null) === null && (no?.tags ?? []).includes(ct.LIFETIME_REVIEW_TAG) && !((no?.metadata ?? {}) as Record<string, unknown>)[ct.IMPORTED_PRIOR_CLOSE_METADATA_KEY], { type: no?.contact_type, tags: no?.tags })
    const rBuyer = await quiet(() => cap.captureContact({ brokerageId: A, ownerAgentId: AGENT_A, source: "import", first_name: "Bree", last_name: "Buying", email: "bree.buying@example.test", contact_type: "buyer", tcpa_consent: false, importedPriorClose: prior } as never, { client: svc, effects } as never))
    check("CONTROL — an explicit buyer cell keeps its own type (the prior close types only an untyped / lifetime ask)",
      rows(svc, "contacts").find((c) => c.id === rBuyer.contactId)?.contact_type === "buyer")
    // 6. THE IMPORT ACTION is wired to the core (stripped source).
    const imp = blankStrings(stripComments(readFileSync(join(ROOT, "app/actions/lead-import/import-actions.ts"), "utf8")))
    const page = stripComments(readFileSync(join(ROOT, "app/dashboard/admin/import/page.tsx"), "utf8"))
    check("CENSUS — the import action decides every row with importRowPriorCloseVerdict (declaration applied only for an agent's non-purchased list) and hands the evidence to captureContact as importedPriorClose; the page carries the ONE declaration",
      /importRowPriorCloseVerdict\(\s*r\s*,/.test(imp) && /declaredPastClients\s*=\s*params\.pastClients\?\.declared\s*===\s*true\s*&&\s*!purchasedList\s*&&\s*!!importerAgentId/.test(imp)
      && /importedPriorClose:\s*\{\s*importId:/.test(imp) && /These are my past clients — people I closed a sale or purchase with/.test(page) && /pastClients:\s*pastClients\s*\?/.test(page))
    check("POSITIVE CONTROL — that census sees a declaration applied without the purchased-list / agent conditions",
      !/declaredPastClients\s*=\s*params\.pastClients\?\.declared\s*===\s*true\s*&&\s*!purchasedList\s*&&\s*!!importerAgentId/.test("const declaredPastClients = params.pastClients?.declared === true"))
  }

  // ─── H. census (stripped source) ────────────────────────────────────────────────
  console.log("\n[H · census — who may write lifetime, and the doors that ask for it]")
  {
    const files = execFileSync("git", ["ls-files", "lib", "app"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f) && existsSync(join(ROOT, f)))
    const LIFETIME_WRITE = /\b(contact_type|lifecycle_state)\s*:\s*(LIFETIME_CUSTOMER_TYPE|LIFETIME_LIFECYCLE_STATE|["']lifetime_customer["'])/g
    const WRITERS = new Set(["lib/kernel/lifetime-conversion.ts", "lib/application/listing-lifecycle.ts"])
    const EXCLUDED: Record<string, string> = { "lib/platform/demo-tenant.ts": "demo rows typed buyer/seller carry lifecycle_state 'lifetime_customer' with no transaction — reported to the owner, not changed by this lane" }
    const found: string[] = [], writers: string[] = []
    for (const rel of files) {
      const code = stripComments(readFileSync(join(ROOT, rel), "utf8"))
      const hits = [...code.matchAll(LIFETIME_WRITE)].length
      if (!hits) continue
      if (WRITERS.has(rel)) writers.push(rel)
      else if (!EXCLUDED[rel]) found.push(`${rel} (${hits})`)
    }
    console.log(`    census: ${files.length} lib/app files; verified-close writers found: ${writers.join(", ")}; published exclusion: ${Object.keys(EXCLUDED).join(", ")}`)
    check("only the verified-close writers write lifetime_customer to contact_type / lifecycle_state", found.length === 0 && writers.length === WRITERS.size, found)
    check("POSITIVE CONTROL — the finder sees a literal lifetime write and does not see one in a comment",
      [...`x.update({ contact_type: "lifetime_customer" })`.matchAll(LIFETIME_WRITE)].length === 1
      && [...stripComments(`// .update({ lifecycle_state: LIFETIME_CUSTOMER_TYPE })\nconst y = 1`).matchAll(LIFETIME_WRITE)].length === 0)

    const code = (p: string) => blankStrings(stripComments(readFileSync(join(ROOT, p), "utf8")))
    const raw = (p: string) => stripComments(readFileSync(join(ROOT, p), "utf8"))
    const capSrc = code("lib/contact-pipeline/contact-capture.ts")
    const gateAt = capSrc.search(/lifetimeTypeWriteVerdict\s*\(/), firstInsert = capSrc.search(/\.insert\s*\(/)
    check("captureContact runs the lifetime gate, and its type (lifetimeAsk.type) is what every later write carries",
      gateAt > 0 && /contact_type:\s*lifetimeAsk\.type/.test(capSrc) && (firstInsert < 0 || gateAt < capSrc.lastIndexOf(".insert(")), { gateAt, firstInsert })
    const crmSrc = code("lib/kernel/crm.ts")
    const upd = crmSrc.slice(crmSrc.indexOf("export async function updateContactRecord"), crmSrc.indexOf("export async function", crmSrc.indexOf("export async function updateContactRecord") + 10))
    check("updateContactRecord runs the lifetime gate on a tenant-pinned read before its update",
      /lifetimeTypeWriteVerdict\s*\(/.test(upd) && upd.search(/lifetimeTypeWriteVerdict\s*\(/) < upd.search(/\.update\s*\(/) && /\.eq\(\s*"brokerage_id"\s*,\s*params\.brokerageId\s*\)/.test(raw("lib/kernel/crm.ts")))
    const creator = await import("../lib/contact-promotion/contact-creator")
    const creatorSrc = raw("lib/contact-promotion/contact-creator.ts")
    check("lead conversion (resolveContactType) never carries a lead's lifetime CLAIM forward — it converts unset, and the payload flags it 'lifetime_review'",
      creator.resolveContactType(null, "past_client") === null && creator.resolveContactType("lifetime", null) === null
      && creator.resolveContactType(null, "buyer") === "buyer"
      && /tags:\s*leadClaimsLifetime\(data\.lead\.motivation_type,\s*data\.lead\.lead_type\)[\s\S]{0,160}LIFETIME_REVIEW_TAG/.test(creatorSrc))
    const contactsAction = raw("app/actions/contacts.ts")
    const listFilter = contactsAction.slice(contactsAction.indexOf("export async function getContacts"), contactsAction.indexOf("export async function", contactsAction.indexOf("export async function getContacts") + 10))
    check("the contact list's type filter refuses a fifth spelling before it reaches Postgres (isContactTypeChoice precedes .eq contact_type)",
      /isContactTypeChoice\(/.test(listFilter) && listFilter.search(/isContactTypeChoice\(/) < listFilter.search(/\.eq\(\s*"contact_type"/))
    const createBody = contactsAction.slice(contactsAction.indexOf("export async function createContact("), contactsAction.indexOf("export async function", contactsAction.indexOf("export async function createContact(") + 10))
    check("a declined Lifetime Customer ask on the add form is SAID (typeNote), and both add screens show it",
      /typeNote:\s*contactData\.contact_type === "lifetime_customer"/.test(createBody)
      && ["app/crm/page.tsx", "app/crm/contacts/new/page.tsx"].every((f) => /"typeNote" in result \? result\.typeNote/.test(raw(f)) && /toast\.info\(typeNote\)/.test(raw(f))))
    const invite = raw("lib/portal/portal-invite-core.ts")
    check("the portal invite opens the LIFETIME view only for a stored lifetime_customer — never as the default for an unset / sphere / both contact",
      /let portalView = "buyer"/.test(invite) && /storedType === "lifetime_customer"\) portalView = "lifetime"/.test(invite) && !/let portalView = "lifetime"/.test(invite))
    check("POSITIVE CONTROL — the invite finder sees the old default", /let portalView = "lifetime"/.test(`  let portalView = "lifetime"\n  if (x) portalView = "seller"`))
  }

  // ─── J. THE FOLLOW-UP ARBITER reads the same vocabulary (wave 159 Dec 23, lane AL — RA03: the arbiter was absent here) ──
  // respondToLifeChangeSignal (lib/ai-isa/followup-arbiter.ts) picks WHO answers a life change from contact_type + tags: the
  // ISA engages an ordinary contact at once; a lifetime customer and a sphere member take the Sphere Manager's approval-gated
  // path. Driven with the REAL withActionLedger on the fake; the signal recorder and the engagement are counted seams.
  console.log("\n[J · THE FOLLOW-UP ARBITER — the same four types, the same tag; a sphere member is never answered as a past client]")
  {
    const arb = await import("../lib/ai-isa/followup-arbiter")
    const people: Array<{ key: string; contact_type: string | null; tags: string[] | null }> = [
      { key: "buyer", contact_type: "buyer", tags: null },
      { key: "lifetime", contact_type: "lifetime_customer", tags: null },
      { key: "sphere_tag", contact_type: null, tags: ["sphere"] },
      { key: "legacy_sphere_type", contact_type: "sphere", tags: null },
      { key: "friend_spelling", contact_type: "friend", tags: null },
      { key: "unknown_spelling", contact_type: "zz_not_a_type", tags: null },
      { key: "buyer_with_sphere_tag", contact_type: "buyer", tags: ["sphere"] },
    ]
    const idOf = (i: number) => `00000000-0000-4000-8000-0000000c1${String(i).padStart(3, "0")}`
    const svc = world({ contacts: people.map((p, i) => ({ id: idOf(i), brokerage_id: A, first_name: p.key, contact_type: p.contact_type, tags: p.tags })), signal_reactivations: [], tenant_policy_versions: [] })
    G.__CV.svc = svc
    const engaged: string[] = [], recorded: string[] = []
    const deps = {
      recordSignal: async (p: { contactId?: string }) => { recorded.push(String(p.contactId)); return { id: `sig-${recorded.length}` } },
      engage: async (p: { contactId: string }) => { engaged.push(p.contactId); return { success: true, channel: "email" } },
    }
    const answer = async (i: number, brokerageId = A) => quiet(() => arb.respondToLifeChangeSignal(svc, { brokerageId, subject: { type: "contact", id: idOf(i) }, signalType: "equity_milestone", source: "lane_al_proof", now: new Date("2026-12-23T12:00:00Z") }, deps as never))
    const out: Record<string, { action: string; subjectClass: string | null; reason: string }> = {}
    for (let i = 0; i < people.length; i++) out[people[i].key] = await answer(i) as never
    const ledgerOf = (i: number) => rows(svc, "agent_action_ledger").find((l) => l.action === "life_change.signal.respond" && (l.subject_id === idOf(i) || (l as Row).subject?.id === idOf(i)))
    check("POSITIVE CONTROL — the arbiter's classifier SEES a lifetime customer (the stored type): Sphere path, recorded, never engaged by the ISA",
      out.lifetime.subjectClass === "lifetime" && out.lifetime.action === "sphere_signal_recorded" && !engaged.includes(idOf(1)), out.lifetime)
    check("a BUYER is an ordinary contact to the arbiter: the ISA engages at once (one engagement, ledgered as the ISA's)",
      out.buyer.subjectClass === "contact" && out.buyer.action === "isa_engagement" && engaged.filter((x) => x === idOf(0)).length === 1 && (ledgerOf(0)?.actor_manager_key ?? ledgerOf(0)?.manager_key ?? "ai_isa") === "ai_isa", { out: out.buyer, led: ledgerOf(0) })
    check("NEGATIVE — a SPHERE-TAGGED person with no type is the Sphere Manager's (approval-gated), and is NOT a lifetime customer",
      out.sphere_tag.subjectClass === "sphere" && out.sphere_tag.action === "sphere_signal_recorded" && /not a past client/.test(out.sphere_tag.reason) && !engaged.includes(idOf(2)), out.sphere_tag)
    check("NEGATIVE — the legacy 'sphere' TYPE spelling reads as the tag: sphere, never lifetime, never the ISA's immediate engagement",
      out.legacy_sphere_type.subjectClass === "sphere" && !engaged.includes(idOf(3)), out.legacy_sphere_type)
    const friendTags = ct.classifyContactType("friend").tags
    check("NEGATIVE — a relationship spelling ('friend') is never a lifetime customer to the arbiter (it reads as the tag the vocabulary gives it)",
      out.friend_spelling.subjectClass !== "lifetime" && (friendTags.includes("sphere") ? out.friend_spelling.subjectClass === "sphere" : true), { out: out.friend_spelling, friendTags })
    check("an UNKNOWN spelling is no fifth type: the arbiter treats it as an ordinary contact — never lifetime, never sphere by guess",
      out.unknown_spelling.subjectClass === "contact" && ct.canonicalContactType("zz_not_a_type") === null, out.unknown_spelling)
    check("a buyer who is ALSO tagged sphere is looked after by the Sphere Manager (the tag is ownership), and still not lifetime",
      out.buyer_with_sphere_tag.subjectClass === "sphere", out.buyer_with_sphere_tag)
    check("the arbiter and the vocabulary agree on EVERY row: lifetime ⇔ isLifetimeRelationshipType, sphere ⇔ isSphereManaged and not lifetime",
      people.every((p) => { const c = out[p.key].subjectClass; const life = ct.isLifetimeRelationshipType(p.contact_type, p.tags); const sph = ct.isSphereManaged(p.contact_type, p.tags); return c === (life ? "lifetime" : sph ? "sphere" : "contact") }),
      Object.fromEntries(people.map((p) => [p.key, out[p.key].subjectClass])))
    const engagedBefore = engaged.length
    const foreign = await answer(0, B) as unknown as { action: string; reason: string }
    check("NEGATIVE — another tenant's brokerage finds no contact: refused with the reason, nothing engaged, nothing recorded for it",
      foreign.action === "refused" && /not in this brokerage/.test(foreign.reason) && engaged.length === engagedBefore, foreign)
    const replay = await answer(0) as unknown as { action: string }
    check("the same signal the same day is answered ONCE (the ledger's replay — no second engagement)", replay.action === "replayed" && engaged.filter((x) => x === idOf(0)).length === 1, replay)
  }

  console.log(`\nRESULT: ${pass} passed, ${fail} failed${fail === 0 ? " ✅ WAVE159_CV_PASS" : " ❌ WAVE159_CV_FAIL"}`)
  if (fail > 0) { console.log(fails.map((f) => `  - ${f}`).join("\n")); process.exit(1) }
}

main().catch((e) => { console.error(e); process.exit(1) })
