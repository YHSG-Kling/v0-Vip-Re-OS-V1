#!/usr/bin/env tsx
/**
 * scripts/wave159-sp-guard.ts — npm run test:wave159-sp
 *
 * WAVE 159 · DEC 22 · LANE SP — "sphere is only a contact if they buy or sell with us, otherwise they are a partner" (owner,
 * 2026-12-22, verbatim). It refines lane CV's rulings ("a person is only classified as a contact type if they have ever done
 * business with the agent/team/brokerage so there must be listed as a sphere of influence or partner"; "sphere of influence like
 * a friend, agent not lifetime"). CV's proof is scripts/wave159-cv-guard.ts; its friend check is MOVED here (see its header).
 *
 * WHAT IS HELD (each rule: a driven POSITIVE case, a driven NEGATIVE case, and a POSITIVE CONTROL):
 *   A  THE PURE VERDICT lib/contact-types.ts sphereTagWriteVerdict (beside lifetimeTypeWriteVerdict): the 'sphere' tag stands on a
 *      contact only with the close evidence lifetime uses (the verified-close stamp / a stored lifetime type / a recorded closed
 *      transaction) or an import row's own close evidence (importRowCloseEvidence — kept, flagged for lifetime review); without
 *      it the person is a PARTNER. 'referral_partner' never lands on a contact. The vocabulary it files under is the live CHECK's.
 *   B  THE ONE CONTACT WRITER captureContact, driven on scripts/in-memory-supabase.ts: a friend with no business is filed in
 *      public.referral_partners (THE SURVIVOR) and NO contacts row is written; the same person again is `existing` (one row);
 *      a closed deal on the matched contact admits the tag on the merge; the import's row evidence keeps them a contact; a typed
 *      contact mid-deal stays a contact without the tag; a refused read writes nothing. The staff add (lib/kernel/crm.ts) says
 *      it in words.
 *   C  THE CLOSE HOOK lib/kernel/lifetime-conversion.ts promoteDealContactsToLifetime (CV's one hook): the deal contact's
 *      matching sphere partner is carried — the tag joins the contact, the partner retires — exactly once; another tenant and a
 *      non-sphere partner are untouched.
 *   D  THE SPHERE MANAGER: partners are read EXPLICITLY from the store (lib/sphere/next-best-actions.ts listSpherePartners), keyed
 *      by partnerId, never counted as contacts; a refused read throws.
 *   E  CENSUS (stripped source, a positive control per finder) + registration.
 *
 * SURVIVOR DECISION (§6): public.referral_partners. FINDING: the contacts 'referral_partner' TAG and the table were two spellings
 * of "a partner, not a client"; a tagged contacts row is still a CONTACT (on the book, in its counts), so only the store can say
 * "not a contact" — and referrals.partner_id, relationship_edges, the referrer picker, the agreement watch and the reciprocity
 * runner already read it. No door writes the tag now (E); the rosters still READ it on legacy rows.
 *
 * LIVE (read-only SELECT on hrvaqgvukzxfskkcrwbt, 2026-12-22, nothing written so nothing to roll back): contacts tagged 'sphere'
 * or 'referral_partner' = 0; leads tagged either = 0 (of 0 leads); referral_partners rows = 0; business_card_scans with subject
 * 'sphere' = 0; untyped non-deleted contacts = 0. Business card (same day, read-only): business_card_scans = 0 rows (so no scan was
 * ever routed to a vendor or a recruit), vendors = 1, referral_partners.vendor_id / user_id / company_name / address exist, and
 * the routed_entity_type CHECK reads exactly the string m1590's Step 0 refuses on. No data moves with this change.
 *
 * EVIDENCE TIER: fixture (in-memory database) for A–D; stripped-source census for E. BLIND SPOTS (published beside the number):
 * memSupabase enforces no CHECK, FK or RLS (A checks the vocabulary against the generated CHECK cache instead); the import
 * worker is held by census (its auth gate is not driven); the census reads LITERAL 'sphere' / 'referral_partner' tag writes — a
 * writer that copies tags from a variable is held only where it routes through the verdict (the capture and the lead
 * conversion, both named in E).
 *
 *   F  THE BUSINESS CARD (owner, 2026-12-22: "There are many partners including when a busienss card is scanned"; "a partner can
 *      become a vendor and part of the vendor marketplace and a user of the platform"). Driven through the confirmation door
 *      (confirmBusinessCardScan → routeClassifiedCard; session gate and vision provider stubbed for that module only): every card
 *      that is not an existing contact files ONE partner — the profession kept as partner_type, a colleague's user id kept —
 *      and no vendors / recruits / contacts row; a card THE identity verdict matches to an existing contact stays that contact
 *      (merge, no partner, no downgrade); a refused contact read files nothing. Then the promotion: the existing vendor door
 *      (createVendorRecord fromPartnerId) links referral_partners.vendor_id, tenant-pinned and counted. BLIND SPOT: the seat
 *      activation's referral_partners.user_id link (acceptVendorInviteAction) is held by census — it needs a signed-in session
 *      and a token. business_card_scans.routed_entity_type cannot say 'partner' until m1590 (WRITTEN, NOT APPLIED) is applied.
 */
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { registerHooks } from "node:module"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"

const G = globalThis as any
G.__SP = { svc: null as MemClient | null, events: [] as unknown[] }
const STUB: Record<string, string> = {
  "server-only": "export{}",
  "@/lib/supabase/service": "export const createServiceClient = () => globalThis.__SP.svc",
  "@/lib/supabase/server": "export const createClient = async () => globalThis.__SP.svc",
  "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {}",
  "@/lib/kernel/emit": "export async function emitKernelEvent(i){ globalThis.__SP.events.push(i); return { inserted: true, lifecycleEventId: 'ev-' + globalThis.__SP.events.length, fanOutOk: true, error: null } }; export function asWriteResult(r){ return { ok: !r.error, error: r.error ?? null } }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(e){ globalThis.__SP.events.push({ fanout: true, ...e }) }",
  "@/lib/enrichment/contact-enrichment-core": "export async function queueContactEnrichment(){ return { queued: true } }",
}
// The card door's session gate and its vision provider are stubbed for THAT module only (F drives its confirmation door):
// no other module under proof sees a fake session, and no provider can be reached from it.
const CARD_DOOR_STUB: Record<string, string> = {
  "@/lib/auth/require-caller": "export const requireStaffCallerWithAgent = async () => globalThis.__SP.auth; export const requireCallerWithAgent = async () => globalThis.__SP.auth",
  "@/lib/ai/gateway-chat": "export async function gatewayChat(){ throw new Error('no vision provider in the proof') }",
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (String(ctx?.parentURL ?? "").includes("business-card-actions") && CARD_DOOR_STUB[spec] !== undefined) {
      return { url: `data:text/javascript,${encodeURIComponent(CARD_DOOR_STUB[spec])}`, shortCircuit: true }
    }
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
const rows = (c: MemClient, t: string) => (c.tables[t] ?? []) as Row[]
const quiet = async <T>(fn: () => Promise<T>): Promise<T> => {
  const keep = { log: console.log, warn: console.warn, error: console.error }
  console.log = () => {}; console.warn = () => {}; console.error = () => {}
  try { return await fn() } finally { Object.assign(console, keep) }
}
const caught = <T>(p: Promise<T>) => p.then((v) => ({ ok: true as const, v, e: null as any }), (e: any) => ({ ok: false as const, v: null as T | null, e }))
const read = (rel: string) => (existsSync(join(ROOT, rel)) ? readFileSync(join(ROOT, rel), "utf8") : "")
const code = (rel: string) => stripComments(read(rel))

const A = "00000000-0000-4000-8000-0000000d0aa1", B = "00000000-0000-4000-8000-0000000d0bb2"
const AGENT_A = "00000000-0000-4000-8000-0000000d0a01", AGENT_B = "00000000-0000-4000-8000-0000000d0b01"
function world(extra: Record<string, Row[]> = {}, opts: Record<string, unknown> = {}): MemClient {
  return memSupabase({
    brokerages: [{ id: A, name: "Alpha Realty", plan_tier: "brokerage" }, { id: B, name: "Beta Realty", plan_tier: "brokerage" }],
    agents: [
      { id: AGENT_A, brokerage_id: A, user_id: "u-a1", is_active: true, status: "active", created_at: "2026-01-01T00:00:00Z" },
      { id: AGENT_B, brokerage_id: B, user_id: "u-b1", is_active: true, status: "active", created_at: "2026-01-01T00:00:00Z" },
    ],
    users: [{ id: "u-a1", first_name: "Ann", last_name: "Agent" }, { id: "u-b1", first_name: "Bea", last_name: "Broker" }],
    contacts: [], leads: [], referral_partners: [], transactions: [], contact_consent_events: [], lead_enrichment_queue: [], manager_signals: [],
    agent_action_ledger: [], lifecycle_events: [], manager_completions: [], person_identities: [], person_identity_evidence: [], lead_score_history: [],
    assignment_rules: [], activities: [], notifications: [], contact_suppression_list: [], platform_suppression_list: [], compliance_events: [],
    teams: [], contact_lead_history: [], lifetime_customer_touchpoints: [], brokerage_settings: [],
    ...extra,
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]], contact_consent_events: [["brokerage_id", "idempotency_key"]] }, ...opts } as never)
}

/** Every .ts / .tsx under a product root (lib, app) — the census denominator. */
function walk(dir: string): string[] {
  const out: string[] = []
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) return out
  for (const name of readdirSync(abs)) {
    if (name === "node_modules" || name.startsWith(".")) continue
    const rel = `${dir}/${name}`
    const st = statSync(join(ROOT, rel))
    if (st.isDirectory()) out.push(...walk(rel))
    else if (/\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name)) out.push(rel)
  }
  return out
}

async function main() {
  console.log("══════════════════════════════════════════════════")
  console.log(" wave 159 · lane SP — a sphere member is a contact only once they buy or sell with us")
  console.log("══════════════════════════════════════════════════")
  const ct = await import("../lib/contact-types")
  const { CHECK_VOCABULARIES } = await import("./check-vocabularies")

  // ─── A. the pure verdict ────────────────────────────────────────────────────────
  console.log("\n[A · lib/contact-types.ts sphereTagWriteVerdict — the 'sphere' tag needs a close; otherwise a partner]")
  const friend = ct.classifyContactType("friend").tags
  const vNone = ct.sphereTagWriteVerdict({ tags: friend })
  check("NEGATIVE — a friend with no business is NOT a contact: filed as an informal sphere partner, the tag withheld, the reason says so",
    vNone.applies && vNone.contact === false && vNone.partner?.kind === "sphere" && vNone.partner.agreementType === "informal"
    && !vNone.contactTags.includes("sphere") && /contact only once they buy or sell with you/.test(vNone.reason ?? ""), vNone)
  const vDeal = ct.sphereTagWriteVerdict({ tags: friend, current: { contact_type: "buyer", lifecycle_state: "new" }, closedDeals: 1 })
  const vStamp = ct.sphereTagWriteVerdict({ tags: friend, current: { contact_type: null, lifecycle_state: "lifetime_customer" } })
  const vStored = ct.sphereTagWriteVerdict({ tags: friend, current: { contact_type: "lifetime_customer", lifecycle_state: null } })
  check("POSITIVE — a recorded closed deal, the verified-close stamp, or a stored lifetime type each admits the 'sphere' tag on a contact (no partner filed)",
    [vDeal, vStamp, vStored].every((v) => v.contact && v.contactTags.includes("sphere") && v.partner === null && !v.lifetimeReview), { vDeal, vStamp, vStored })
  const vRow = ct.sphereTagWriteVerdict({ tags: friend, rowStatesClose: "Close Date=2024-05-01" })
  check("POSITIVE — an import row's OWN close evidence keeps the person a contact with the tag, flagged for lifetime review (the row's word is a claim)",
    vRow.contact && vRow.contactTags.includes("sphere") && vRow.partner === null && vRow.lifetimeReview && /Close Date=2024-05-01/.test(vRow.reason ?? ""), vRow)
  const vTyped = ct.sphereTagWriteVerdict({ tags: friend, current: { contact_type: "buyer", lifecycle_state: "new" }, closedDeals: 0 })
  check("a typed contact mid-deal (a buyer, no close) STAYS a contact — the label demotes nobody — but the tag waits; the relationship is filed as a partner",
    vTyped.contact && !vTyped.contactTags.includes("sphere") && vTyped.partner?.kind === "sphere" && !vTyped.lifetimeReview, vTyped)
  const rp = ct.classifyContactType("referral_partner").tags
  const vRp = ct.sphereTagWriteVerdict({ tags: rp }), vRpBiz = ct.sphereTagWriteVerdict({ tags: rp, closedDeals: 2 })
  check("'referral_partner' always files the partner (no agreement invented) and NEVER lands on a contact — not even with business",
    vRp.contact === false && vRp.partner?.kind === "referral_partner" && vRp.partner.agreementType === null
    && vRpBiz.contact && vRpBiz.partner?.kind === "referral_partner" && !vRpBiz.contactTags.includes("referral_partner"), { vRp, vRpBiz })
  const vPlain = ct.sphereTagWriteVerdict({ tags: ["vip", "investor"] })
  check("CONTROL — an ask with no relationship tag is untouched (applies false, a contact, tags as given)",
    !vPlain.applies && vPlain.contact && vPlain.partner === null && vPlain.contactTags.join() === "vip,investor", vPlain)
  check("REGRESSION CONTROL — the OLD landing (an untyped contact carrying only 'sphere', lane CV's pin) is relationship-only, and the verdict now refuses exactly it",
    ct.isRelationshipOnly(null, ["sphere"]) && ct.sphereTagWriteVerdict({ tags: ["sphere"], type: null, current: null, closedDeals: 0 }).contact === false)
  check("relationshipPartnerType: an 'agent' / 'realtor' / 'broker' spelling files as real_estate_agent; a friend / family / sphere as other",
    ["agent", "Realtor", "broker", "real estate agent"].every((s) => ct.relationshipPartnerType(s) === "real_estate_agent")
    && ["friend", "family", "sphere", "SOI", null].every((s) => ct.relationshipPartnerType(s) === "other"))
  const ev = (r: Record<string, unknown>) => ct.importRowCloseEvidence(r)
  check("importRowCloseEvidence POSITIVE: a close / sale date, a closings count above zero, an explicit past-client flag",
    ev({ "Close Date": "2024-05-01" }) === "Close Date=2024-05-01" && ev({ Closings: "2" }) === "Closings=2" && ev({ "Past Client": "Yes" }) === "Past Client=Yes" && !!ev({ sold_date: "3/1/2021" }))
  check("importRowCloseEvidence NEGATIVE: no column, an empty / 'No' / 'N/A' cell, a zero count, an unrelated date — no evidence",
    ev({}) === null && ev({ "Close Date": "" }) === null && ev({ "Close Date": "N/A" }) === null && ev({ Closings: "0" }) === null
    && ev({ "Past Client": "No" }) === null && ev({ Birthday: "1990-01-01", "Move-in Date": "2024-05-01" }) === null && ev(null) === null)
  const rv = CHECK_VOCABULARIES.referral_partners ?? {} as Record<string, string[]>
  check("the vocabulary the route files under is the LIVE CHECK's (generated cache): agreement 'informal', types 'other' and 'real_estate_agent'",
    (rv.agreement_type ?? []).includes(ct.SPHERE_PARTNER_AGREEMENT_TYPE) && (rv.partner_type ?? []).includes("other") && (rv.partner_type ?? []).includes("real_estate_agent"), rv)
  check("POSITIVE CONTROL — the cache check would catch a spelling the CHECK refuses", !(rv.agreement_type ?? []).includes("sphere") && !(rv.partner_type ?? []).includes("friend"))

  // ─── B. the one contact writer ──────────────────────────────────────────────────
  console.log("\n[B · lib/contact-pipeline/contact-capture.ts captureContact — driven on the in-memory database]")
  const cap = await import("../lib/contact-pipeline/contact-capture")
  const effects = { notify: (async () => {}) as never, portalInvite: async () => {}, welcome: async () => {}, welcomeVideo: async () => {}, enrich: async () => {} }
  const driveOn = (svc: MemClient, p: Record<string, unknown>, brokerageId = A, owner: string | null = AGENT_A) =>
    caught(quiet(() => cap.captureContact({ brokerageId, ownerAgentId: owner, source: "web_form", last_name: "Lane", tcpa_consent: false, ...p } as never, { client: svc, effects } as never)))
  {
    const svc = world({ referral_partners: [{ id: "rp-b-tenant", brokerage_id: B, agent_id: AGENT_B, partner_name: "Fran Lane", partner_type: "other", agreement_type: "informal", email: "fran.friend@example.test", active: true }] })
    G.__SP.svc = svc
    const mineP = () => rows(svc, "referral_partners").filter((p) => p.brokerage_id === A)
    const r1 = await driveOn(svc, { first_name: "Fran", email: "fran.friend@example.test", phone: "(555) 201-3344", contact_type: "friend", notes: "Met at the school fair" })
    const p1 = mineP()[0]
    check("NEGATIVE — a FRIEND with no business writes NO contacts row and throws CAPTURE_ROUTED_TO_PARTNER (counted by the caller, never dropped)",
      !r1.ok && r1.e?.code === cap.CAPTURE_ROUTED_TO_PARTNER && rows(svc, "contacts").length === 0, { code: r1.e?.code, msg: String(r1.e?.message ?? ""), contacts: rows(svc, "contacts").length })
    check("…and is FILED in the partner store: one active informal row in THIS tenant, kept by the owner agent, type 'other', the door's notes kept, no fee",
      mineP().length === 1 && p1?.partner_type === "other" && p1?.agreement_type === "informal" && p1?.active === true && p1?.agent_id === AGENT_A
      && p1?.partner_name === "Fran Lane" && /school fair/.test(String(p1?.notes)) && /Filed by web_form/.test(String(p1?.notes))
      && (p1?.referral_fee_flat ?? null) === null && (p1?.commission_split_percentage ?? null) === null && r1.e?.partnerId === p1?.id && r1.e?.partnerAction === "filed", p1)
    check("NEGATIVE (tenant) — another tenant's partner with the same email was neither matched nor touched",
      rows(svc, "referral_partners").find((p) => p.id === "rp-b-tenant")?.brokerage_id === B && r1.e?.partnerId !== "rp-b-tenant")
    const r2 = await driveOn(svc, { first_name: "Fran", email: "FRAN.friend@example.test", contact_type: "Sphere of Influence" })
    check("IDEMPOTENT — the same person again is the SAME partner (`existing`), still one row, still no contact",
      !r2.ok && r2.e?.code === cap.CAPTURE_ROUTED_TO_PARTNER && r2.e?.partnerAction === "existing" && r2.e?.partnerId === p1?.id && mineP().length === 1 && rows(svc, "contacts").length === 0,
      { action: r2.e?.partnerAction, n: mineP().length })
    const r3 = await driveOn(svc, { first_name: "Rex", last_name: "Realtor", email: "rex.realtor@example.test", contact_type: "realtor" })
    const p3 = mineP().find((p) => p.email === "rex.realtor@example.test")
    check("a 'realtor' spelling (a known agent, sphere) is filed as partner_type real_estate_agent, informal — not a contact",
      !r3.ok && r3.e?.code === cap.CAPTURE_ROUTED_TO_PARTNER && p3?.partner_type === "real_estate_agent" && p3?.agreement_type === "informal" && rows(svc, "contacts").length === 0, { p3: p3 ?? null, code: r3.e?.code ?? null, msg: String(r3.e?.message ?? "") })
    const nBefore = rows(svc, "referral_partners").length
    const r3b = await driveOn(svc, { first_name: "Ann", last_name: "Agentry", email: "ann.agentry@example.test", contact_type: "agent" })
    check("CONTROL — the bare type 'agent' at the capture stays the RECRUIT refusal it was (stale-recruit-policy, owner: 'recruiting would never be a contact'): nothing filed, nothing created",
      !r3b.ok && r3b.e?.code !== cap.CAPTURE_ROUTED_TO_PARTNER && /being recruited/.test(String(r3b.e?.message)) && rows(svc, "referral_partners").length === nBefore && rows(svc, "contacts").length === 0)
    const r4 = await driveOn(svc, { first_name: "Rita", last_name: "Partner", email: "rita.partner@example.test", contact_type: "referral_partner" })
    const p4 = mineP().find((p) => p.email === "rita.partner@example.test")
    check("a 'referral_partner' ask is filed with NO agreement (never invented) and no contact carries the tag",
      !r4.ok && r4.e?.code === cap.CAPTURE_ROUTED_TO_PARTNER && !!p4 && (p4.agreement_type ?? null) === null && rows(svc, "contacts").every((c) => !(c.tags ?? []).includes("referral_partner")), p4)
    const r5 = await driveOn(svc, { first_name: "Bo", last_name: "Buyer", email: "bo.buyer@example.test", contact_type: "buyer" })
    check("CONTROL — a buyer ask is untouched: one contact created, typed buyer, no partner filed",
      r5.ok && (r5.v as any)?.action === "created" && rows(svc, "contacts").length === 1 && rows(svc, "contacts")[0].contact_type === "buyer" && !mineP().some((p) => p.email === "bo.buyer@example.test"), r5.e?.message)
  }
  {
    // A person already in the book. CLOSED: a contact with a recorded closed deal. MID: a typed buyer with an open deal.
    const CLOSED = "00000000-0000-4000-8000-0000000d1001", MID = "00000000-0000-4000-8000-0000000d1002"
    const svc = world({
      contacts: [
        { id: CLOSED, brokerage_id: A, agent_id: AGENT_A, contact_type: "buyer", lifecycle_state: "converted", tags: ["vip"], deleted_at: null, first_name: "Cal", last_name: "Closed", email: "cal.closed@example.test", source: "manual" },
        { id: MID, brokerage_id: A, agent_id: AGENT_A, contact_type: "buyer", lifecycle_state: "active", tags: null, deleted_at: null, first_name: "Mia", last_name: "Mid", email: "mia.mid@example.test", source: "manual" },
      ],
      transactions: [
        { id: "tx-closed", brokerage_id: A, buyer_contact_id: CLOSED, status: "closed", close_date: "2026-11-02" },
        { id: "tx-open", brokerage_id: A, buyer_contact_id: MID, status: "under_contract", close_date: null },
      ],
    })
    G.__SP.svc = svc
    const r1 = await driveOn(svc, { first_name: "Cal", last_name: "Closed", email: "cal.closed@example.test", contact_type: "friend" })
    const cal = rows(svc, "contacts").find((c) => c.id === CLOSED)!
    check("POSITIVE — a sphere ask on a person WITH a recorded closed deal MERGES and the 'sphere' tag joins the stored tags (nothing dropped); no partner filed",
      r1.ok && (r1.v as any)?.action === "merged" && (r1.v as any)?.contactId === CLOSED && (cal.tags ?? []).includes("sphere") && (cal.tags ?? []).includes("vip")
      && rows(svc, "contacts").length === 2 && rows(svc, "referral_partners").length === 0, { r: r1.v, err: r1.e?.message, tags: cal.tags })
    const r2 = await driveOn(svc, { first_name: "Mia", last_name: "Mid", email: "mia.mid@example.test", contact_type: "family" })
    const mia = rows(svc, "contacts").find((c) => c.id === MID)!
    const miaP = rows(svc, "referral_partners").find((p) => p.email === "mia.mid@example.test")
    check("a typed buyer mid-deal (no close) MERGES and stays a buyer, WITHOUT the tag; the relationship is kept as an informal partner for the close to carry",
      r2.ok && (r2.v as any)?.action === "merged" && mia.contact_type === "buyer" && !(mia.tags ?? []).includes("sphere") && miaP?.agreement_type === "informal" && miaP?.active === true,
      { r: r2.v, err: r2.e?.message, tags: mia.tags, miaP })
    const r3 = await driveOn(svc, { first_name: "Rae", last_name: "Row", email: "rae.row@example.test", contact_type: "sphere", businessEvidence: "Close Date=2024-05-01" })
    const rae = rows(svc, "contacts").find((c) => c.email === "rae.row@example.test")
    check("POSITIVE — the import's row evidence keeps a NEW sphere person a contact with the tag (no type: lifetime waits for a recorded close), reason in notes, no partner",
      r3.ok && (r3.v as any)?.action === "created" && !!rae && (rae.contact_type ?? null) === null && (rae.tags ?? []).includes("sphere") && /Close Date=2024-05-01/.test(String(rae.notes))
      && !rows(svc, "referral_partners").some((p) => p.email === "rae.row@example.test"), { err: r3.e?.message, rae })
  }
  {
    // FAIL CLOSED: a refused partner read, and a refused closed-deal read, write nothing.
    const svc = world({}, { refuse: { referral_partners: "permission denied for table referral_partners" } })
    G.__SP.svc = svc
    const r = await driveOn(svc, { first_name: "Una", email: "una.unread@example.test", contact_type: "friend" })
    check("NEGATIVE — a REFUSED partner-store read throws (not the routed code), and NO contact and NO partner is written",
      !r.ok && r.e?.code !== cap.CAPTURE_ROUTED_TO_PARTNER && /refused/.test(String(r.e?.message)) && rows(svc, "contacts").length === 0, { code: r.e?.code, msg: String(r.e?.message ?? "") })
    const KNOWN = "00000000-0000-4000-8000-0000000d1101"
    const svc2 = world({ contacts: [{ id: KNOWN, brokerage_id: A, agent_id: AGENT_A, contact_type: null, lifecycle_state: null, tags: null, deleted_at: null, first_name: "Kai", last_name: "Known", email: "kai.known@example.test" }] },
      { refuse: { transactions: "permission denied for table transactions" } })
    G.__SP.svc = svc2
    const before = JSON.stringify(rows(svc2, "contacts"))
    const r2 = await driveOn(svc2, { first_name: "Kai", last_name: "Known", email: "kai.known@example.test", contact_type: "friend" })
    check("NEGATIVE — a REFUSED closed-deal read on a matched person throws; the stored contact is unchanged and no partner is filed (never decided on a guess)",
      !r2.ok && /Closed-transaction read refused/.test(String(r2.e?.message)) && JSON.stringify(rows(svc2, "contacts")) === before && rows(svc2, "referral_partners").length === 0, String(r2.e?.message ?? ""))
  }
  {
    // The staff add (lib/kernel/crm.ts createOrUpdateContactFromDirectIntake → captureContact) says it in words.
    const crm = await import("../lib/kernel/crm")
    const svc = world()
    G.__SP.svc = svc
    const r = await quiet(() => crm.createOrUpdateContactFromDirectIntake({ brokerage_id: A, agent_id: AGENT_A, first_name: "Flo", last_name: "Friend", email: "flo.friend@example.test", contact_type: "friend" } as never))
    check("the staff add of a friend returns success:false IN WORDS (filed as a partner), writes no contact and files one partner",
      r.success === false && /contact only once they buy or sell with you/.test(String(r.error)) && rows(svc, "contacts").length === 0 && rows(svc, "referral_partners").length === 1, r)
    const r2 = await quiet(() => crm.createOrUpdateContactFromDirectIntake({ brokerage_id: A, agent_id: AGENT_A, first_name: "Ben", last_name: "Buyer", email: "ben.buyer@example.test", contact_type: "buyer" } as never))
    check("CONTROL — the same staff add of a buyer still creates the contact", r2.success === true && rows(svc, "contacts").length === 1, r2)
  }

  // ─── C. the close hook ──────────────────────────────────────────────────────────
  console.log("\n[C · lib/kernel/lifetime-conversion.ts promoteDealContactsToLifetime — the partner is carried at the close, once]")
  const lc = await import("../lib/kernel/lifetime-conversion")
  {
    const SAM = "00000000-0000-4000-8000-0000000d2001", NOPE = "00000000-0000-4000-8000-0000000d2002"
    const svc = world({
      contacts: [
        { id: SAM, brokerage_id: A, agent_id: AGENT_A, contact_type: "buyer", lifecycle_state: "converted", tags: ["vip"], deleted_at: null, first_name: "Sam", last_name: "Sphere", email: "sam.sphere@example.test" },
        { id: NOPE, brokerage_id: A, agent_id: AGENT_A, contact_type: "seller", lifecycle_state: "converted", tags: null, deleted_at: null, first_name: "Nia", last_name: "Nope", email: "nia.nope@example.test" },
      ],
      referral_partners: [
        { id: "rp-sam", brokerage_id: A, agent_id: AGENT_A, partner_name: "Sam Sphere", partner_type: "other", agreement_type: "informal", email: "sam.sphere@example.test", active: true, notes: "Filed by import" },
        { id: "rp-sam-b", brokerage_id: B, agent_id: AGENT_B, partner_name: "Sam Sphere", partner_type: "other", agreement_type: "informal", email: "sam.sphere@example.test", active: true },
        { id: "rp-nia-paid", brokerage_id: A, agent_id: AGENT_A, partner_name: "Nia Nope", partner_type: "mortgage_broker", agreement_type: "reciprocal", email: "nia.nope@example.test", active: true },
      ],
      transactions: [{ id: "tx-sam", brokerage_id: A, buyer_contact_id: SAM, seller_contact_id: NOPE, status: "closed", close_date: "2026-12-01" }],
    })
    G.__SP.svc = svc
    const promote = (brokerageId: string) => quiet(() => lc.promoteDealContactsToLifetime(svc, { brokerageId, transactionId: "tx-sam", contactIds: [SAM, NOPE], agentRecordId: null, closeDate: "2026-12-01" }))
    const first = await promote(A)
    const sam = rows(svc, "contacts").find((c) => c.id === SAM)!
    const rpSam = rows(svc, "referral_partners").find((p) => p.id === "rp-sam")!
    check("POSITIVE — at the close the sphere partner who bought IS the deal's contact: the 'sphere' tag joins (stored tags kept), the partner retires with a note (never deleted), carried 1",
      first.sphere?.carried === 1 && (sam.tags ?? []).includes("sphere") && (sam.tags ?? []).includes("vip") && rpSam.active === false && /now contact/.test(String(rpSam.notes)) && /Filed by import/.test(String(rpSam.notes)),
      { sphere: first.sphere, tags: sam.tags, rpSam })
    check("…and the conversion itself is CV's, unchanged (type + stamp from the deal), and the carry adds nothing to the close's errors",
      sam.contact_type === "lifetime_customer" && sam.lifecycle_state === "lifetime_customer" && !first.errors.some((e) => /sphere/i.test(e)), first.errors)
    check("NEGATIVE — a NON-sphere partner (a reciprocal mortgage broker) on the same deal is not carried, and another tenant's partner is untouched",
      rows(svc, "referral_partners").find((p) => p.id === "rp-nia-paid")!.active === true && !(rows(svc, "contacts").find((c) => c.id === NOPE)!.tags ?? []).includes("sphere")
      && rows(svc, "referral_partners").find((p) => p.id === "rp-sam-b")!.active === true)
    const second = await promote(A)
    check("EXACTLY ONCE — the same close again carries 0 and the tag is not doubled", second.sphere?.carried === 0 && (rows(svc, "contacts").find((c) => c.id === SAM)!.tags ?? []).filter((t: string) => t === "sphere").length === 1, second.sphere)
    rows(svc, "referral_partners").find((p) => p.id === "rp-sam-b")!.active = true
    const cross = await promote(B)
    check("NEGATIVE (tenant) — tenant B promoting tenant A's contact ids reads no contact, so carries nothing and retires nothing",
      cross.sphere?.carried === 0 && rows(svc, "referral_partners").find((p) => p.id === "rp-sam-b")!.active === true, cross.sphere)
    check("POSITIVE CONTROL — the carry's finder sees the partner it carried (re-activated, it matches again)", await (async () => {
      const { matchSpherePartner } = await import("../lib/referrals/referral-record")
      rpSam.active = true
      const m = await matchSpherePartner(svc, A, { first_name: "Sam", last_name: "Sphere", email: "sam.sphere@example.test" })
      rpSam.active = false
      return m.verdict === "match" && m.partnerId === "rp-sam"
    })())
  }

  // ─── D. the Sphere Manager's partner list ───────────────────────────────────────
  console.log("\n[D · lib/sphere/next-best-actions.ts listSpherePartners — partners selected explicitly, never counted as contacts]")
  const nba = await import("../lib/sphere/next-best-actions")
  {
    const svc = world({
      contacts: [{ id: "c-1", brokerage_id: A, agent_id: AGENT_A, contact_type: "buyer", tags: [], deleted_at: null, first_name: "Ola", last_name: "One" }],
      referral_partners: [
        { id: "rp-1", brokerage_id: A, agent_id: AGENT_A, partner_name: "Fay Friend", partner_type: "other", agreement_type: "informal", active: true, updated_at: "2026-10-01T00:00:00Z" },
        { id: "rp-2", brokerage_id: A, agent_id: AGENT_A, partner_name: "Al Agent", partner_type: "real_estate_agent", agreement_type: "informal", active: true, updated_at: "2026-09-01T00:00:00Z" },
        { id: "rp-old", brokerage_id: A, agent_id: AGENT_A, partner_name: "Carried Over", partner_type: "other", agreement_type: "informal", active: false },
        { id: "rp-paid", brokerage_id: A, agent_id: AGENT_A, partner_name: "Paid Pro", partner_type: "mortgage_broker", agreement_type: "paid", active: true },
        { id: "rp-b", brokerage_id: B, agent_id: AGENT_B, partner_name: "Other Tenant", partner_type: "other", agreement_type: "informal", active: true },
      ],
    })
    const list = await nba.listSpherePartners(svc, { brokerageId: A, agentId: AGENT_A })
    check("POSITIVE — the active informal partners of THIS tenant and agent, longest untouched first, keyed by partnerId (no contactId)",
      list.map((p) => p.partnerId).join() === "rp-2,rp-1" && list.every((p) => !("contactId" in p)) && /not a client/.test(list[0].why) && /An agent you know/.test(list[0].why), list)
    check("NEGATIVE — a retired (carried) partner, a paid partner and another tenant's partner are not on it",
      !list.some((p) => ["rp-old", "rp-paid", "rp-b"].includes(p.partnerId)))
    const other = await nba.listSpherePartners(svc, { brokerageId: A, agentId: "00000000-0000-4000-8000-0000000d0a99" })
    check("agent-scoped: another agent's view lists none of these", other.length === 0)
    const refused = await caught(nba.listSpherePartners(world({}, { refuse: { referral_partners: "denied" } }), { brokerageId: A }))
    check("FAIL CLOSED — a refused read THROWS (said on the card), never renders as 'no partners'", !refused.ok && /could not be read/.test(String(refused.e?.message)))
    const sphereFilter = ct.contactRosterOrFilter(ct.SPHERE_MANAGER_ROSTER)
    check("partners are not contacts: the contact book holds 1 row however many partners exist, and the Sphere Manager's contact roster filter reads contacts only",
      rows(svc, "contacts").length === 1 && typeof sphereFilter === "string" && !/referral_partners/.test(sphereFilter))
  }

  // ─── E. census + registration ───────────────────────────────────────────────────
  console.log("\n[F · the business card — a PARTNER unless it is an existing contact; a partner is promoted to a vendor through the existing door]")
  {
    const { partnerTypeForCardProfession } = await import("../lib/referrals/partner-vocabulary")
    const { CHECK_VOCABULARIES } = await import("./check-vocabularies")
    const live = ((CHECK_VOCABULARIES as any).referral_partners?.partner_type ?? []) as string[]
    const mapped = [
      partnerTypeForCardProfession({ vendorCategory: "lender" }), partnerTypeForCardProfession({ vendorCategory: "refinance_lender" }),
      partnerTypeForCardProfession({ vendorCategory: "title" }), partnerTypeForCardProfession({ vendorCategory: "inspector" }),
      partnerTypeForCardProfession({ vendorCategory: "attorney" }), partnerTypeForCardProfession({ vendorCategory: "insurance" }),
      partnerTypeForCardProfession({ vendorCategory: "property_management" }), partnerTypeForCardProfession({ vendorCategory: "Plumber " }),
      partnerTypeForCardProfession({ realEstateAgent: true }),
    ]
    check("POSITIVE: a card's profession maps onto the partner type that says it (lender → mortgage_broker, title → title_company, inspector → home_inspector, attorney, insurance → insurance_agent, property_management → property_manager, a trade → contractor, a realtor → real_estate_agent)",
      mapped.join(",") === "mortgage_broker,mortgage_broker,title_company,home_inspector,attorney,insurance_agent,property_manager,contractor,real_estate_agent", mapped)
    check("NEGATIVE: a profession with no partner type of its own (photographer) and no profession (a friend's card) file as 'other' — never an invented type",
      partnerTypeForCardProfession({ vendorCategory: "photographer" }) === "other" && partnerTypeForCardProfession({}) === "other" && partnerTypeForCardProfession({ vendorCategory: null }) === "other")
    check("POSITIVE CONTROL: every type the map can produce is admitted by the live partner_type CHECK (generated cache)", live.length >= 9 && [...mapped, "other"].every((t) => live.includes(t)), live)

    const C1 = "00000000-0000-4000-8000-0000000dc001"
    const scan = (id: string, pick: string) => ({ id, brokerage_id: A, agent_id: AGENT_A, contact_id: null, review_status: "pending", extracted_data: {}, subject_notes: null, card_subject_type: pick, classified_by: "picker", routed_entity_type: null })
    const S = { vendor: "00000000-0000-4000-8000-0000000dcf01", vendor2: "00000000-0000-4000-8000-0000000dcf02", agent: "00000000-0000-4000-8000-0000000dcf03", sphere: "00000000-0000-4000-8000-0000000dcf04", match: "00000000-0000-4000-8000-0000000dcf05", fresh: "00000000-0000-4000-8000-0000000dcf06", refused: "00000000-0000-4000-8000-0000000dcf07" }
    const cardWorld = (opts: Record<string, unknown> = {}) => world({
      business_card_scans: [scan(S.vendor, "vendor"), scan(S.vendor2, "vendor"), scan(S.agent, "agent"), scan(S.sphere, "sphere"), scan(S.match, "vendor"), scan(S.fresh, "contact"), scan(S.refused, "vendor")],
      users: [{ id: "u-a1", first_name: "Ann", last_name: "Agent" }, { id: "u-b1", first_name: "Bea", last_name: "Broker" }, { id: "u-col", brokerage_id: A, email: "cole@alpha.test", user_type: "agent", first_name: "Cole", last_name: "League" }],
      contacts: [{ id: C1, contact_id: "00000000-0000-4000-8000-0000000dc0c1", brokerage_id: A, first_name: "Pat", last_name: "Past", email: "pat.past@example.test", contact_type: "buyer", tags: [], is_deleted: false }],
      vendors: [], recruits: [],
    }, opts)
    const svc = cardWorld()
    G.__SP.svc = svc
    G.__SP.auth = { ok: true, userId: "u-a1", brokerageId: A, agentId: AGENT_A }
    const { confirmBusinessCardScan } = await import("../app/actions/business-card/business-card-actions")
    const confirm = (scanId: string, subjectType: string, fields: Record<string, string>) => quiet(() => caught(confirmBusinessCardScan({ scanId, subjectType: subjectType as never, fields })))
    const scanRow = (c: MemClient, id: string) => rows(c, "business_card_scans").find((r) => r.id === id) as Row

    const v = await confirm(S.vendor, "vendor", { first_name: "Ivy", last_name: "Inspector", email: "ivy@acme-inspect.test", phone: "5125550101", company: "Acme Inspections", title: "Home Inspector" })
    const partners = () => rows(svc, "referral_partners")
    const ivy = partners().find((p) => p.email === "ivy@acme-inspect.test")
    const vr = (v.v as any)?.result
    check("DRIVEN: a VENDOR's card files ONE partner (home_inspector, company kept, no agreement stated, the scanning agent as keeper) — and NO vendors row, NO recruits row, NO contact",
      v.ok && (v.v as any)?.ok === true && !!ivy && ivy.partner_type === "home_inspector" && ivy.company_name === "Acme Inspections" && ivy.agreement_type === null && ivy.agent_id === AGENT_A && ivy.brokerage_id === A && ivy.active === true
      && rows(svc, "vendors").length === 0 && rows(svc, "recruits").length === 0 && rows(svc, "contacts").length === 1, { v: v.e?.message ?? v.v, ivy })
    const sv = scanRow(svc, S.vendor)
    check("…the scan names the partner (extracted_data routed_to 'referral_partner' + referral_partner_id, profession kept), its typed column says 'none' (live CHECK), and the result says entity partner",
      sv?.routed_entity_type === "none" && (sv?.extracted_data as any)?.routed_to === "referral_partner" && (sv?.extracted_data as any)?.referral_partner_id === ivy?.id && (sv?.extracted_data as any)?.profession === "inspector"
      && vr?.entity?.kind === "partner" && vr?.entity?.id === ivy?.id && vr?.partnerId === ivy?.id && vr?.vendorId === null && vr?.contactId === null, { sv, vr })
    const v2 = await confirm(S.vendor2, "vendor", { first_name: "Ivy", last_name: "Inspector", email: "ivy@acme-inspect.test", phone: "5125550101", company: "Acme Inspections", title: "Home Inspector" })
    check("DRIVEN, IDEMPOTENT: the same person's card scanned again finds the SAME partner (action existing) — one partner row",
      v2.ok && (scanRow(svc, S.vendor2)?.extracted_data as any)?.partner_action === "existing" && partners().filter((p) => p.email === "ivy@acme-inspect.test").length === 1, v2.e?.message)

    const a = await confirm(S.agent, "agent", { first_name: "Cole", last_name: "League", email: "cole@alpha.test" })
    const cole = partners().find((p) => p.email === "cole@alpha.test")
    check("DRIVEN: a colleague's card (already a seat of this tenant) files a real_estate_agent partner carrying their users.id — no recruit, no user minted",
      a.ok && !!cole && cole.partner_type === "real_estate_agent" && cole.user_id === "u-col" && rows(svc, "recruits").length === 0 && rows(svc, "users").length === 3 && (a.v as any)?.result?.existingUserId === "u-col", { e: a.e?.message, cole })

    const sp = await confirm(S.sphere, "sphere", { first_name: "Fran", last_name: "Friend", phone: "5125550144" })
    const fran = partners().find((p) => p.partner_name === "Fran Friend")
    check("DRIVEN: a sphere card files an 'informal' partner (the sphere rule's marker) of type 'other' — not a contact",
      sp.ok && !!fran && fran.agreement_type === "informal" && fran.partner_type === "other" && rows(svc, "contacts").length === 1, { e: sp.e?.message, fran })

    const fr = await confirm(S.fresh, "contact", { first_name: "Nia", last_name: "New", email: "nia.new@example.test" })
    check("DRIVEN: a card picked 'contact' for a person who is NOT on the book files a PARTNER — a scan never makes a contact (owner: a partner becomes a contact only through business)",
      fr.ok && partners().some((p) => p.email === "nia.new@example.test") && rows(svc, "contacts").length === 1 && (fr.v as any)?.result?.entity?.kind === "partner", fr.e?.message ?? fr.v)

    const before = partners().length
    const m = await confirm(S.match, "vendor", { first_name: "Pat", last_name: "Past", email: "pat.past@example.test", title: "Home Inspector", company: "Past Inspections" })
    const pat = rows(svc, "contacts").find((c) => c.id === C1)
    check("DRIVEN EXCEPTION: a card THE identity verdict matches to an EXISTING contact stays that contact — merged, no duplicate, no partner, no vendors row, and its type is not downgraded",
      m.ok && (m.v as any)?.result?.entity?.kind === "contact" && (m.v as any)?.result?.entity?.id === C1 && rows(svc, "contacts").length === 1 && pat?.contact_type === "buyer"
      && partners().length === before && rows(svc, "vendors").length === 0 && scanRow(svc, S.match)?.routed_entity_type === "contact" && scanRow(svc, S.match)?.contact_id === C1, { e: m.e?.message, r: (m.v as any)?.result?.entity })

    const refusedSvc = cardWorld({ refuse: { contacts: "permission denied for table contacts" } })
    G.__SP.svc = refusedSvc
    const rf = await confirm(S.refused, "vendor", { first_name: "Rae", last_name: "Refused", email: "rae@acme-inspect.test", title: "Home Inspector" })
    check("DRIVEN, FAIL CLOSED: a refused contact read files NOTHING — no partner over a possible contact, no vendors row (\"nobody checked\" never reads as \"not a contact\")",
      (!rf.ok || (rf.v as any)?.ok === false) && /permission denied/i.test(String(rf.e?.message ?? (rf.v as any)?.error ?? "")) && rows(refusedSvc, "referral_partners").length === 0 && rows(refusedSvc, "vendors").length === 0, rf.ok ? rf.v : rf.e?.message)
    G.__SP.svc = svc

    // THE PROMOTION — the existing vendor door, linked back to the partner through referral_partners.vendor_id.
    const { createVendorRecord } = await import("../lib/kernel/vendors")
    const pv = await quiet(() => createVendorRecord({ brokerageId: A, agentUserId: "u-a1", name: "Acme Inspections", category: "inspector", fromPartnerId: ivy?.id ?? null }))
    const ivyAfter = partners().find((p) => p.id === ivy?.id)
    check("DRIVEN PROMOTION: createVendorRecord(fromPartnerId) creates the vendors row and links the partner's vendor_id — the partner stays a partner, not a contact",
      pv.success && !!pv.data?.vendorId && ivyAfter?.vendor_id === pv.data?.vendorId && !pv.warning && rows(svc, "vendors").length === 1 && rows(svc, "contacts").length === 1, pv)
    const bPartner = { id: "00000000-0000-4000-8000-0000000dcb01", brokerage_id: B, agent_id: AGENT_B, partner_name: "Bo Beta", partner_type: "other", active: true, vendor_id: null }
    ;(svc.tables.referral_partners as Row[]).push(bPartner as Row)
    const cross = await quiet(() => createVendorRecord({ brokerageId: A, agentUserId: "u-a1", name: "Bo Beta Plumbing", category: "plumber", fromPartnerId: bPartner.id }))
    check("NEGATIVE: a partner of ANOTHER tenant is never linked — the vendor is created in the caller's tenant, the link is refused and SAID (warning), the foreign partner untouched",
      cross.success && !!cross.warning && (partners().find((p) => p.id === bPartner.id) as Row)?.vendor_id === null, cross)
    const again = await quiet(() => createVendorRecord({ brokerageId: A, agentUserId: "u-a1", name: "Acme Inspections Two", category: "inspector", fromPartnerId: ivy?.id ?? null }))
    check("NEGATIVE: an already-linked partner is never re-pointed to a second vendor — said, the first link kept",
      again.success && !!again.warning && partners().find((p) => p.id === ivy?.id)?.vendor_id === pv.data?.vendorId, again)
    const plain = await quiet(() => createVendorRecord({ brokerageId: A, agentUserId: "u-a1", name: "Plain Vendor Co", category: "inspector" }))
    check("POSITIVE CONTROL: without fromPartnerId the door is unchanged (a vendor, no partner touched, no warning)",
      plain.success && !plain.warning && partners().filter((p) => p.vendor_id).length === 1, plain)

    // Census: the seat activation (needs a signed-in session + a token) links the partner's user_id through the existing column.
    const invite = code("app/actions/vendor-invite.ts")
    const accept = invite.slice(invite.indexOf("export async function acceptVendorInviteAction"))
    const LINK = /from\("referral_partners"\)\s*\.update\(\{ user_id: user\.id[^}]*\}\)\s*\.eq\("vendor_id", invitation\.vendor_id as string\)\s*\.eq\("brokerage_id", invitation\.brokerage_id as string\)\s*\.is\("user_id", null\)\s*\.select\("id"\)/
    check("CENSUS: the vendor seat activation (acceptVendorInviteAction) links referral_partners.user_id — same tenant as the invitation, only onto an unlinked partner, counted",
      LINK.test(accept) && accept.search(LINK) > accept.indexOf("user_role_assignments"))
    check("POSITIVE CONTROL: the link finder rejects a tenant-blind link", !LINK.test('from("referral_partners").update({ user_id: user.id }).eq("vendor_id", invitation.vendor_id as string).is("user_id", null).select("id")'))
  }

  console.log("\n[E · CENSUS over comment-stripped lib/ + app/ — one partner insert, no partner-tag writer, one carry, every door routed]")
  const files = [...walk("lib"), ...walk("app")]
  // E1: no door writes the 'referral_partner' TAG onto a row. (Strings kept: the literal IS the token; comments stripped.)
  const RP_TAG_WRITE = /\btags\s*:\s*\[[^\]]*["']referral_partner["']/
  const rpWriters = files.filter((f) => RP_TAG_WRITE.test(code(f)))
  check("POSITIVE CONTROL — the partner-tag finder sees a planted write, and not a plain tag write or a commented one",
    RP_TAG_WRITE.test("await db.from('contacts').insert({ tags: ['vip', 'referral_partner'] })") && !RP_TAG_WRITE.test("insert({ tags: ['vip'] })")
    && !RP_TAG_WRITE.test(stripComments("// tags: ['referral_partner'] was the old landing\nconst x = 1")))
  check(`no product file writes the 'referral_partner' tag (of ${files.length} files)`, rpWriters.length === 0, rpWriters)
  // E2: the 'sphere' tag literal is written only by the close carry.
  const SPHERE_TAG_WRITE = /\btags\s*:\s*\[[^\]]*["']sphere["']/
  const sphereWriters = files.filter((f) => SPHERE_TAG_WRITE.test(code(f)))
  check("POSITIVE CONTROL — the sphere-tag finder sees a planted write", SPHERE_TAG_WRITE.test("update({ tags: [...tags, \"sphere\"] })"))
  check("the 'sphere' tag literal is written ONLY by the close carry (lib/kernel/lifetime-conversion.ts); captureContact writes it only through the verdict's contactTags",
    sphereWriters.length === 1 && sphereWriters[0] === "lib/kernel/lifetime-conversion.ts", sphereWriters)
  // E3: ONE referral_partners insert.
  const RP_INSERT = /\.from\(\s*["']referral_partners["']\s*\)\s*\.(insert|upsert)\(/
  const inserters = files.filter((f) => RP_INSERT.test(code(f)))
  check("POSITIVE CONTROL — the partner-insert finder sees the createPartner shape it replaced", RP_INSERT.test('await db\n    .from("referral_partners")\n    .insert({ agent_id })'))
  check("ONE referral_partners insert: lib/referrals/referral-record.ts insertReferralPartner (createPartner and the sphere route share it)",
    inserters.length === 1 && inserters[0] === "lib/referrals/referral-record.ts" && /\binsertReferralPartner\(db,/.test(code("app/actions/referrals/referral-actions.ts")), inserters)
  // E4: the carry runs at ONE call site, inside promoteDealContactsToLifetime.
  const CARRY_CALL = /(?<!function\s+)\bcarrySpherePartnersOntoDealContacts\(\s*svc\b/g
  const carryCalls = files.flatMap((f) => [...blankStrings(code(f)).matchAll(CARRY_CALL)].map(() => f))
  const promoteBody = (() => { const s = blankStrings(code("lib/kernel/lifetime-conversion.ts")); const i = s.indexOf("export async function promoteDealContactsToLifetime("); return i < 0 ? "" : s.slice(i, s.indexOf("\nexport ", i + 10)) })()
  check("POSITIVE CONTROL — the carry-call finder counts a planted call and not the declaration",
    [..."x = await carrySpherePartnersOntoDealContacts(svc, {})".matchAll(CARRY_CALL)].length === 1 && [..."async function carrySpherePartnersOntoDealContacts(\n  svc: Svc,".matchAll(CARRY_CALL)].length === 0)
  check("the close carry is wired ONCE, inside promoteDealContactsToLifetime (CV's one close hook)",
    carryCalls.length === 1 && carryCalls[0] === "lib/kernel/lifetime-conversion.ts" && /carrySpherePartnersOntoDealContacts\(svc,/.test(promoteBody), carryCalls)
  // E5: one closed-deal evidence reader for both rules.
  const life = blankStrings(code("lib/kernel/lifetime-conversion.ts")), capSrc = blankStrings(code("lib/contact-pipeline/contact-capture.ts"))
  check("ONE closed-deal evidence reader: the lifetime settle and the sphere rule both call readClosedDealsForContact",
    /readClosedDealsForContact\(svc, p\)/.test(life) && /readClosedDealsForContact\(supabase,/.test(capSrc))
  // E6: the capture routes BEFORE any contact write, and the fast path cannot skip it.
  const routeAt = capSrc.indexOf("sphereTagWriteVerdict("), fastAt = capSrc.indexOf("const isLeadConversion"), insertAt = code("lib/contact-pipeline/contact-capture.ts").search(/\.from\(\s*'contacts'\s*\)\s*\.insert\(/)
  check("captureContact decides the sphere rule BEFORE the lead-conversion fast path and before any contacts insert; the fast path excludes a relationship ask",
    routeAt > 0 && fastAt > routeAt && insertAt > routeAt && /&& !relationshipAsk/.test(capSrc), { routeAt, fastAt, insertAt })
  // E7: every relationship-capable door handles the routed code.
  const imp = code("app/actions/lead-import/import-actions.ts"), crmSrc = code("lib/kernel/crm.ts")
  check("the import passes the row's own close evidence and COUNTS a routed row (partnersFiled), never as a failure",
    /businessEvidence:\s*rowCloseEvidence/.test(imp) && /importRowCloseEvidence\(r\)/.test(imp) && /code === CAPTURE_ROUTED_TO_PARTNER\)\s*\{\s*partnersFiled\+\+/.test(imp) && /partners_filed:\s*partnersFiled/.test(imp))
  check("…and keeps lane RF's referral-partner relay (referred-person-guard's pin) — the partner lands in the store through the same door",
    /referral\.role === 'partner' \? 'referral_partner'/.test(imp))
  check("the staff add (crm.ts) answers the routed code in words", /code === CAPTURE_ROUTED_TO_PARTNER\)\s*\{\s*return \{ success: false/.test(crmSrc))
  const creator = code("lib/contact-promotion/contact-creator.ts")
  const CARRY_VIA_VERDICT = /sphereTagWriteVerdict\(\{ tags: data\.lead\.tags \}\)\.contactTags/g
  const OLD_VERBATIM_CARRY = /\?\s*\[\.\.\.new Set\(\[\.\.\.\(Array\.isArray\(data\.lead\.tags\) \? data\.lead\.tags : \[\]\)|:\s*\(data\.lead\.tags \?\? null\),/
  check("the lead conversion's tag carry rides the verdict on BOTH branches (a relationship tag on the lead does not land on the contact; the lead keeps it)",
    (creator.match(CARRY_VIA_VERDICT) ?? []).length === 2 && !OLD_VERBATIM_CARRY.test(creator))
  check("POSITIVE CONTROL — the old verbatim carry is what the finder flags",
    OLD_VERBATIM_CARRY.test("        : (data.lead.tags ?? null),") && OLD_VERBATIM_CARRY.test("? [...new Set([...(Array.isArray(data.lead.tags) ? data.lead.tags : []), LIFETIME_REVIEW_TAG])]"))
  // E8: the Sphere Manager surface reads the partner list apart from contacts.
  const page = code("app/dashboard/jobs/page.tsx"), client = code("app/dashboard/jobs/jobs-client.tsx")
  check("the Jobs page reads listSpherePartners and renders them keyed by partnerId under 'Sphere partners — not contacts', a refusal said",
    /listSpherePartners\(createServiceClient\(\)/.test(page) && /spherePartners=\{spherePartners\}/.test(page) && /key=\{p\.partnerId\}/.test(client) && /Sphere partners — not contacts/.test(client) && /could not be loaded/.test(client))
  // E9: registration.
  const pkg = JSON.parse(read("package.json"))
  const chain = String(pkg.scripts?.guard ?? "").split(" && ")
  const cvAt = chain.indexOf("npm run test:wave159-cv")
  check("registered: test:wave159-sp runs this file, and the guard chain runs it right after test:wave159-cv",
    pkg.scripts?.["test:wave159-sp"] === "tsx scripts/wave159-sp-guard.ts" && cvAt >= 0 && chain[cvAt + 1] === "npm run test:wave159-sp" && chain.filter((s) => s === "npm run test:wave159-sp").length === 1)
  const { MAINTENANCE_DOMAINS } = await import("../lib/kernel/manager-registry")
  const dom = Object.entries(MAINTENANCE_DOMAINS).filter(([, d]) => d.proof === "test:wave159-sp")
  check("owned: one MAINTENANCE_DOMAINS row names this proof, accountable data_steward", dom.length === 1 && dom[0][1].manager === "data_steward", dom.map(([k]) => k))

  console.log(`\nRESULT: ${pass} passed, ${fail} failed ${fail === 0 ? "✅ WAVE159_SP_PASS" : "❌ WAVE159_SP_FAIL"}`)
  if (fail) { for (const f of fails) console.log(`  - ${f}`); process.exit(1) }
}

main().catch((e) => { console.error(e); console.log(`\nRESULT: ${pass} passed, ${fail + 1} failed ❌ WAVE159_SP_FAIL`); process.exit(1) })
