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
 *      transaction) or an import row's own close evidence (importRowPriorCloseVerdict — lane FX-C: an imported prior close, typed lifetime_customer); without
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
 *
 * LANE SP2 (same day — the partner's promotions, through the doors that exist; nothing automatic). Each: driven POSITIVE and
 * NEGATIVE cases and a POSITIVE CONTROL.
 *   G  PARTNER → VENDOR: app/actions/referrals/referral-actions.ts promotePartnerToVendor → createVendorRecord(fromPartnerId) —
 *      the partner's name / company / email / phone carried, partner_type mapped onto vendors.category by the DERIVED inverse of
 *      the card map (vendorCategoriesForPartnerType), the same insert and event as a vendor added by hand; another tenant's
 *      partner refused with NO vendor; an already-linked partner answered with its vendor and NO second one; an unmapped type
 *      refused in words; ledgered (referral.partner.promote_vendor). F's two pins MOVED (old rule → new rule, regression control).
 *   H  PARTNER → PLATFORM USER: a vendor partner reaches inviteVendorToPlatformAction from the partner card (census); an agent
 *      partner is added to recruiting through processRawRecruit (the intake door's member / duplicate verdict), once, linked back
 *      (raw_recruit_prospects.source_record_id = the partner; recruits.notes names it — recruits has no partner link column).
 *   I  LANE SP's OPEN ITEMS: the post-scan sheet edits the partner the scan FILED (updatePartner) instead of creating a second;
 *      listReferrerChoices offers ACTIVE partners only while listPartnersWithReferrals keeps the inactive ones (marked).
 *   J  RATINGS: vendors.rating has no product writer, so its two readers (the vendors page, resolveContactVendors) read the
 *      vendor_ratings rollup (review_avg / review_count, this brokerage); no rollup / a refused read → no rating; a planted
 *      vendors.rating read is caught.
 *   K  A SPHERE PARTNER SAYS THEY WANT TO BUY / SELL (owner: "Their agent directly"): lib/referrals/referral-record.ts
 *      recordSpherePartnerIntent — the direct-book workflow (landDirectBookContact, shared with the referral door).
 *   L  WHOSE PARTNERS (finding B): a sphere partner is matched within its keeping agent; a professional one, per brokerage.
 * EVIDENCE TIER G–L: fixture (in-memory database; the staff session stubbed for the referral-actions module only). BLIND SPOTS:
 * no CHECK / FK / RLS in memory; the React screens are held by census (no browser driven); the vendor seat invite is not driven
 * (it reads a signed-in user and sends an email — no outbound in a proof).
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
// Lane SP2: the partner actions' staff session is stubbed for THAT module only (G–K drive app/actions/referrals/referral-actions.ts).
const PARTNER_DOOR_STUB: Record<string, string> = {
  "@/lib/auth/require-caller": "export const getStaffAgentContext = async () => globalThis.__SP.staff",
  "@/lib/identity/get-agent-context": "export const getAgentContext = async () => globalThis.__SP.staff",
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (String(ctx?.parentURL ?? "").includes("referral-actions") && PARTNER_DOOR_STUB[spec] !== undefined) {
      return { url: `data:text/javascript,${encodeURIComponent(PARTNER_DOOR_STUB[spec])}`, shortCircuit: true }
    }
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
  console.log(" wave 159 · lanes SP + SP2 — a sphere member is a contact only once they buy or sell with us; a partner's promotions")
  console.log("══════════════════════════════════════════════════")
  const ct = await import("../lib/contact-types")
  const { CHECK_VOCABULARIES } = await import("./check-vocabularies")

  // ─── A. the pure verdict ────────────────────────────────────────────────────────
  console.log("\n[A · lib/contact-types.ts sphereTagWriteVerdict — the 'sphere' tag needs a close; otherwise a partner]")
  const friend = ct.classifyContactType("friend").tags
  const vNone = ct.sphereTagWriteVerdict({ tags: friend })
  check("NEGATIVE — a friend with no business is NOT a contact: filed as a SPHERE partner (lane FX-B: the KIND partner_type 'sphere', no standing arrangement), the tag withheld, the reason says so",
    vNone.applies && vNone.contact === false && vNone.partner?.kind === "sphere" && vNone.partner.partnerType === ct.SPHERE_PARTNER_TYPE && ct.isSpherePartner({ partner_type: vNone.partner.partnerType }) && vNone.partner.agreementType === "informal"
    && !vNone.contactTags.includes("sphere") && /contact only once they buy or sell with you/.test(vNone.reason ?? ""), vNone)
  const vDeal = ct.sphereTagWriteVerdict({ tags: friend, current: { contact_type: "buyer", lifecycle_state: "new" }, closedDeals: 1 })
  const vStamp = ct.sphereTagWriteVerdict({ tags: friend, current: { contact_type: null, lifecycle_state: "lifetime_customer" } })
  const vStored = ct.sphereTagWriteVerdict({ tags: friend, current: { contact_type: "lifetime_customer", lifecycle_state: null } })
  check("POSITIVE — a recorded closed deal, the verified-close stamp, or a stored lifetime type each admits the 'sphere' tag on a contact (no partner filed)",
    [vDeal, vStamp, vStored].every((v) => v.contact && v.contactTags.includes("sphere") && v.partner === null), { vDeal, vStamp, vStored })
  // PIN MOVED (lane FX-C — owner ruling 1/8, "that would be a contact type lifetime customer"). OLD RULE: the row evidence was a
  // CLAIM, flagged `lifetimeReview` until a recorded close. NEW RULE: the evidence importRowPriorCloseVerdict returns (a with-us signal AND
  // a usable closing date) is an IMPORTED PRIOR CLOSE — lifetime evidence (lifetimeTypeWriteVerdict importedPriorClose), so the
  // verdict carries no review field at all (tombstone in lib/contact-types.ts). Regression control: the reason no longer says it waits.
  const vRow = ct.sphereTagWriteVerdict({ tags: friend, rowStatesClose: "Past Client=Yes; Close Date=2024-05-01" })
  check("POSITIVE (PIN MOVED, FX-C) — an import row's imported prior close keeps the person a contact with the tag, the evidence named, no review flag",
    vRow.contact && vRow.contactTags.includes("sphere") && vRow.partner === null && !("lifetimeReview" in vRow) && /Close Date=2024-05-01/.test(vRow.reason ?? "") && /imported prior close/.test(vRow.reason ?? ""), vRow)
  check("REGRESSION CONTROL (FX-C) — the old reason ('Lifetime Customer waits for a recorded closed transaction') is not what the verdict says for row evidence",
    !/waits for a recorded closed transaction/.test(vRow.reason ?? ""), vRow.reason)
  const vTyped = ct.sphereTagWriteVerdict({ tags: friend, current: { contact_type: "buyer", lifecycle_state: "new" }, closedDeals: 0 })
  check("a typed contact mid-deal (a buyer, no close) STAYS a contact — the label demotes nobody — but the tag waits; the relationship is filed as a partner",
    vTyped.contact && !vTyped.contactTags.includes("sphere") && vTyped.partner?.kind === "sphere", vTyped)
  const rp = ct.classifyContactType("referral_partner").tags
  const vRp = ct.sphereTagWriteVerdict({ tags: rp }), vRpBiz = ct.sphereTagWriteVerdict({ tags: rp, closedDeals: 2 })
  check("'referral_partner' always files the partner (no agreement invented) and NEVER lands on a contact — not even with business",
    vRp.contact === false && vRp.partner?.kind === "referral_partner" && vRp.partner.agreementType === null && vRp.partner.partnerType === null
    && vRpBiz.contact && vRpBiz.partner?.kind === "referral_partner" && !vRpBiz.contactTags.includes("referral_partner"), { vRp, vRpBiz })
  const vPlain = ct.sphereTagWriteVerdict({ tags: ["vip", "investor"] })
  check("CONTROL — an ask with no relationship tag is untouched (applies false, a contact, tags as given)",
    !vPlain.applies && vPlain.contact && vPlain.partner === null && vPlain.contactTags.join() === "vip,investor", vPlain)
  check("REGRESSION CONTROL — the OLD landing (an untyped contact carrying only 'sphere', lane CV's pin) is relationship-only, and the verdict now refuses exactly it",
    ct.isRelationshipOnly(null, ["sphere"]) && ct.sphereTagWriteVerdict({ tags: ["sphere"], type: null, current: null, closedDeals: 0 }).contact === false)
  check("relationshipPartnerType: an 'agent' / 'realtor' / 'broker' spelling files as real_estate_agent; a friend / family / sphere as other",
    ["agent", "Realtor", "broker", "real estate agent"].every((s) => ct.relationshipPartnerType(s) === "real_estate_agent")
    && ["friend", "family", "sphere", "SOI", null].every((s) => ct.relationshipPartnerType(s) === "other"))
  // PIN MOVED (lane FX-B, review P2-4 — owner: "that would be a contact type lifetime customer", past clients the agent CLOSED
  // WITH, imported with a closing date). OLD RULE: any ONE of a close / sale / PURCHASE date, a closings / homes-sold COUNT, or a
  // past-client flag was "bought or sold with us". NEW RULE (stricter): an explicit WITH-US flag AND a parseable, not-future
  // CLOSING date, both; public-record dates and production counts alone are kept and named (importRowCloseUnproven), never
  // evidence. The clock is pinned so "future" is deterministic.
  const NOW = new Date("2026-12-22T12:00:00Z")
  // Lane FX-C: importRowCloseEvidence is retired onto its survivor (lib/contact-types.ts importRowPriorCloseVerdict) — the same
  // evidence sentence, read off the verdict. The checks below are unchanged.
  const ev = (r: Record<string, unknown> | null) => { const v = ct.importRowPriorCloseVerdict(r, { now: NOW }); return v.kind === "evidence" ? v.evidence : null } // lane SP2: `| null` — ev(null) below did not type-check
  check("import row close evidence (importRowPriorCloseVerdict) POSITIVE: an explicit with-us flag AND a parseable past closing date (ISO, M/D/YYYY, M/D/YY)",
    ev({ "Past Client": "Yes", "Close Date": "2024-05-01" }) === "Past Client=Yes; Close Date=2024-05-01" && !!ev({ "Sold With Us": "x", "Closing Date": "3/1/2021" })
    && !!ev({ bought_with_us: "TRUE", date_closed: "12/22/26" }))
  check("import row close evidence (importRowPriorCloseVerdict) NEGATIVE (THE P2-4 DEFECT): a PURCHASE / LAST-SALE date (public record) and a CLOSINGS / HOMES-SOLD count (someone's own production) are NOT evidence — even beside a with-us flag",
    ev({ "Purchase Date": "2019-06-01" }) === null && ev({ "Last Sale Date": "2020-02-02" }) === null && ev({ sold_date: "3/1/2021" }) === null
    && ev({ Closings: "12" }) === null && ev({ "Homes Sold": "40" }) === null && ev({ "Past Client": "Yes", "Purchase Date": "2020-01-01", Closings: "3" }) === null)
  check("import row close evidence (importRowPriorCloseVerdict) NEGATIVE: one signal alone (a closing date with no flag; a flag with no date), a FUTURE date, an unparseable or impossible date, a 'No' flag",
    ev({ "Close Date": "2024-05-01" }) === null && ev({ "Past Client": "Yes" }) === null && ev({ "Past Client": "Yes", "Close Date": "2027-01-15" }) === null
    && ev({ "Past Client": "Yes", "Close Date": "13/45/2020" }) === null && ev({ "Past Client": "Yes", "Close Date": "2023-02-30" }) === null && ev({ "Past Client": "Yes", "Close Date": "spring 2020" }) === null
    && ev({ "Past Client": "No", "Close Date": "2024-05-01" }) === null)
  check("import row close evidence (importRowPriorCloseVerdict) NEGATIVE (kept from the old pin): no column, an empty / 'N/A' cell, an unrelated date — no evidence",
    ev({}) === null && ev({ "Close Date": "" }) === null && ev({ "Close Date": "N/A" }) === null && ev({ Birthday: "1990-01-01", "Move-in Date": "2024-05-01" }) === null && ev(null) === null)
  const un = (r: Record<string, unknown>) => ct.importRowCloseUnproven(r, NOW)
  check("PRESERVE AND FLAG: what the row said but did not prove is NAMED for the note — the public-record date, the production count, the lone flag, the future date; nothing when the row proves it or says nothing",
    /Purchase Date=2019-06-01 \(a sale on public record/.test(String(un({ "Purchase Date": "2019-06-01" }))) && /Closings=12 \(someone's own production/.test(String(un({ Closings: "12" })))
    && /no usable closing date/.test(String(un({ "Past Client": "Yes" }))) && /not a usable date, or in the future/.test(String(un({ "Past Client": "Yes", "Close Date": "2027-01-15" })))
    && /no Past Client/.test(String(un({ "Close Date": "2024-05-01" }))) && un({ "Past Client": "Yes", "Close Date": "2024-05-01" }) === null && un({ Birthday: "1990-01-01" }) === null)
  check("REGRESSION CONTROL — each row the OLD rule accepted (a lone close date, a closings count, a lone past-client flag, a sale date) is now refused, and the new rule still accepts the row that proves it",
    [{ "Close Date": "2024-05-01" }, { Closings: "2" }, { "Past Client": "Yes" }, { sold_date: "3/1/2021" }].every((r) => ev(r) === null) && ev({ "Past Client": "Yes", "Close Date": "2024-05-01" }) !== null)
  const vPartnerRow = ct.sphereTagWriteVerdict({ tags: ["referral_partner"], rowStatesClose: "Past Client=Yes; Close Date=2024-05-01" })
  check("NEVER FOR A PARTNER ROW: a referral-partner ask carrying a row claim stays a PARTNER — not a contact; the core reads nothing for it",
    vPartnerRow.contact === false && vPartnerRow.partner?.kind === "referral_partner"
    && ct.importRowPriorCloseVerdict({ "Past Client": "Yes", "Close Date": "2024-05-01" }, { partnerRow: true, now: new Date("2026-12-22T12:00:00Z") }).kind === "none", vPartnerRow)
  const rv = CHECK_VOCABULARIES.referral_partners ?? {} as Record<string, string[]>
  // Lane FX-B — PIN MOVED: the sphere is the KIND partner_type 'sphere' (m1591, applied live), written with agreement 'informal'.
  check("the vocabulary the route files under is the LIVE CHECK's (generated cache): the KIND 'sphere' (m1591) and the agreement it is written with ('informal'), types 'other' and 'real_estate_agent'",
    (rv.partner_type ?? []).includes(ct.SPHERE_PARTNER_TYPE) && (rv.agreement_type ?? []).includes(ct.SPHERE_PARTNER_WRITTEN_AGREEMENT) && (rv.partner_type ?? []).includes("other") && (rv.partner_type ?? []).includes("real_estate_agent"), rv)
  check("POSITIVE CONTROL — the cache check would catch a spelling the CHECK refuses", !(rv.agreement_type ?? []).includes("sphere") && !(rv.partner_type ?? []).includes("friend"))

  // ─── B. the one contact writer ──────────────────────────────────────────────────
  console.log("\n[B · lib/contact-pipeline/contact-capture.ts captureContact — driven on the in-memory database]")
  const cap = await import("../lib/contact-pipeline/contact-capture")
  const effects = { notify: (async () => {}) as never, portalInvite: async () => {}, welcome: async () => {}, welcomeVideo: async () => {}, enrich: async () => {} }
  const driveOn = (svc: MemClient, p: Record<string, unknown>, brokerageId = A, owner: string | null = AGENT_A) =>
    caught(quiet(() => cap.captureContact({ brokerageId, ownerAgentId: owner, source: "web_form", last_name: "Lane", tcpa_consent: false, ...p } as never, { client: svc, effects } as never)))
  {
    const svc = world({ referral_partners: [{ id: "rp-b-tenant", brokerage_id: B, agent_id: AGENT_B, partner_name: "Fran Lane", partner_type: "sphere", agreement_type: "informal", email: "fran.friend@example.test", active: true }] })
    G.__SP.svc = svc
    const mineP = () => rows(svc, "referral_partners").filter((p) => p.brokerage_id === A)
    const r1 = await driveOn(svc, { first_name: "Fran", email: "fran.friend@example.test", phone: "(555) 201-3344", contact_type: "friend", notes: "Met at the school fair" })
    const p1 = mineP()[0]
    check("NEGATIVE — a FRIEND with no business writes NO contacts row and throws CAPTURE_ROUTED_TO_PARTNER (counted by the caller, never dropped)",
      !r1.ok && r1.e?.code === cap.CAPTURE_ROUTED_TO_PARTNER && rows(svc, "contacts").length === 0, { code: r1.e?.code, msg: String(r1.e?.message ?? ""), contacts: rows(svc, "contacts").length })
    check("…and is FILED in the partner store: one active SPHERE row (partner_type 'sphere', agreement 'informal') in THIS tenant, kept by the owner agent, the door's notes kept, no fee",
      mineP().length === 1 && ct.isSpherePartner(p1) && p1?.agreement_type === "informal" && p1?.active === true && p1?.agent_id === AGENT_A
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
    // Lane FX-B — PIN MOVED. Old rule: a 'realtor' spelling filed partner_type real_estate_agent + agreement 'informal' (the old
    // marker). New rule: a sphere ask files THE sphere KIND (personal, never a fee); the profession rides the note.
    check("a 'realtor' spelling (a known agent, sphere) is filed as THE sphere KIND (partner_type 'sphere'), its note saying 'An agent you know' — not a contact",
      !r3.ok && r3.e?.code === cap.CAPTURE_ROUTED_TO_PARTNER && ct.isSpherePartner(p3) && p3?.agreement_type === "informal" && String(p3?.notes ?? "").includes(ct.SPHERE_AGENT_YOU_KNOW_NOTE) && rows(svc, "contacts").length === 0, { p3: p3 ?? null, code: r3.e?.code ?? null, msg: String(r3.e?.message ?? "") })
    check("REGRESSION CONTROL (lane FX-B) — the OLD landing (real_estate_agent + agreement 'informal') is not what was written, and is NOT a sphere partner by the one predicate",
      p3?.partner_type !== "real_estate_agent" && !ct.isSpherePartner({ partner_type: "real_estate_agent" }) && !String(mineP()[0]?.notes ?? "").includes(ct.SPHERE_AGENT_YOU_KNOW_NOTE))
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
      r2.ok && (r2.v as any)?.action === "merged" && mia.contact_type === "buyer" && !(mia.tags ?? []).includes("sphere") && ct.isSpherePartner(miaP) && miaP?.agreement_type === "informal" && miaP?.active === true,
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
        { id: "rp-sam", brokerage_id: A, agent_id: AGENT_A, partner_name: "Sam Sphere", partner_type: "sphere", agreement_type: "informal", email: "sam.sphere@example.test", active: true, notes: "Filed by import" },
        { id: "rp-sam-b", brokerage_id: B, agent_id: AGENT_B, partner_name: "Sam Sphere", partner_type: "sphere", agreement_type: "informal", email: "sam.sphere@example.test", active: true },
        // Lane FX-B — THE DEFECT: a professional with no standing arrangement ('informal') on the same deal is NOT sphere.
        { id: "rp-nia-informal", brokerage_id: A, agent_id: AGENT_A, partner_name: "Nia Nope", partner_type: "home_inspector", agreement_type: "informal", email: "nia.nope@example.test", active: true },
        { id: "rp-nia-paid", brokerage_id: A, agent_id: AGENT_A, partner_name: "Nia Nope", partner_type: "mortgage_broker", agreement_type: "reciprocal", email: "nia.nope@example.test", active: true },
      ],
      transactions: [{ id: "tx-sam", brokerage_id: A, buyer_contact_id: SAM, seller_contact_id: NOPE, status: "closed", close_date: "2026-12-01" }],
    })
    G.__SP.svc = svc
    // Lane SP2 (finding B) — PIN MOVED: the close carry reads the DEAL AGENT's own sphere, so the close names its agent
    // (transactions.agent_id). Old rule: `agentRecordId: null` still carried a tenant-wide match. Regression control below.
    const promote = (brokerageId: string, agentRecordId: string | null = brokerageId === A ? AGENT_A : AGENT_B) => quiet(() => lc.promoteDealContactsToLifetime(svc, { brokerageId, transactionId: "tx-sam", contactIds: [SAM, NOPE], agentRecordId, closeDate: "2026-12-01" }))
    const first = await promote(A)
    const sam = rows(svc, "contacts").find((c) => c.id === SAM)!
    const rpSam = rows(svc, "referral_partners").find((p) => p.id === "rp-sam")!
    check("POSITIVE — at the close the sphere partner who bought IS the deal's contact: the 'sphere' tag joins (stored tags kept), the partner retires with a note (never deleted), carried 1",
      first.sphere?.carried === 1 && (sam.tags ?? []).includes("sphere") && (sam.tags ?? []).includes("vip") && rpSam.active === false && /now contact/.test(String(rpSam.notes)) && /Filed by import/.test(String(rpSam.notes)),
      { sphere: first.sphere, tags: sam.tags, rpSam })
    check("…and the conversion itself is CV's, unchanged (type + stamp from the deal), and the carry adds nothing to the close's errors",
      sam.contact_type === "lifetime_customer" && sam.lifecycle_state === "lifetime_customer" && !first.errors.some((e) => /sphere/i.test(e)), first.errors)
    check("NEGATIVE — a NON-sphere partner (a reciprocal mortgage broker, and — lane FX-B — an INFORMAL home inspector) on the same deal is not carried, and another tenant's partner is untouched",
      rows(svc, "referral_partners").find((p) => p.id === "rp-nia-paid")!.active === true && rows(svc, "referral_partners").find((p) => p.id === "rp-nia-informal")!.active === true && !(rows(svc, "contacts").find((c) => c.id === NOPE)!.tags ?? []).includes("sphere")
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
      const m = await matchSpherePartner(svc, A, AGENT_A, { first_name: "Sam", last_name: "Sphere", email: "sam.sphere@example.test" })
      rpSam.active = false
      return m.verdict === "match" && m.partnerId === "rp-sam"
    })())
  }
  {
    // Lane SP2 (finding B): the carry matches within the DEAL AGENT's own sphere. A2 keeps a friend with the same email as the
    // deal contact; a deal closed by AGENT_A carries nothing of A2's. And the OLD shape (no deal agent) now carries nothing, said.
    const AGENT_A2 = "00000000-0000-4000-8000-0000000d0a02"
    const SID = "00000000-0000-4000-8000-0000000d2101"
    const svc = world({
      agents: [
        { id: AGENT_A, brokerage_id: A, user_id: "u-a1", is_active: true, status: "active" },
        { id: AGENT_A2, brokerage_id: A, user_id: "u-a2", is_active: true, status: "active" },
      ],
      contacts: [{ id: SID, brokerage_id: A, agent_id: AGENT_A, contact_type: "buyer", lifecycle_state: "converted", tags: [], deleted_at: null, first_name: "Sid", last_name: "Shared", email: "sid.shared@example.test" }],
      referral_partners: [{ id: "rp-sid-a2", brokerage_id: A, agent_id: AGENT_A2, partner_name: "Sid Shared", partner_type: "sphere", agreement_type: "informal", email: "sid.shared@example.test", active: true }],
      transactions: [{ id: "tx-sid", brokerage_id: A, buyer_contact_id: SID, status: "closed", close_date: "2026-12-02", agent_id: AGENT_A }],
    })
    G.__SP.svc = svc
    const run = (agentRecordId: string | null) => quiet(() => lc.promoteDealContactsToLifetime(svc, { brokerageId: A, transactionId: "tx-sid", contactIds: [SID], agentRecordId, closeDate: "2026-12-02" }))
    const byA = await run(AGENT_A)
    check("NEGATIVE (finding B) — another agent's sphere friend is NOT carried by this agent's close: A2's partner stays active, the contact gets no tag",
      byA.sphere?.carried === 0 && rows(svc, "referral_partners")[0].active === true && !(rows(svc, "contacts")[0].tags ?? []).includes("sphere"), byA.sphere)
    const none = await run(null)
    check("REGRESSION CONTROL — the OLD call shape (no deal agent) now carries NOTHING and says why (a sphere is never read tenant-wide)",
      none.sphere?.carried === 0 && (none.sphere?.warnings ?? []).some((w) => /no deal agent/.test(w)) && rows(svc, "referral_partners")[0].active === true, none.sphere)
    const byA2 = await run(AGENT_A2)
    check("POSITIVE CONTROL — the same close credited to the agent who KEEPS the friend carries them (the finder still matches within that agent)",
      byA2.sphere?.carried === 1 && rows(svc, "referral_partners")[0].active === false && (rows(svc, "contacts")[0].tags ?? []).includes("sphere"), byA2.sphere)
  }

  // ─── D. the Sphere Manager's partner list ───────────────────────────────────────
  console.log("\n[D · lib/sphere/next-best-actions.ts listSpherePartners — partners selected explicitly, never counted as contacts]")
  const nba = await import("../lib/sphere/next-best-actions")
  {
    const svc = world({
      contacts: [{ id: "c-1", brokerage_id: A, agent_id: AGENT_A, contact_type: "buyer", tags: [], deleted_at: null, first_name: "Ola", last_name: "One" }],
      referral_partners: [
        { id: "rp-1", brokerage_id: A, agent_id: AGENT_A, partner_name: "Fay Friend", partner_type: "sphere", agreement_type: "informal", active: true, updated_at: "2026-10-01T00:00:00Z" },
        { id: "rp-2", brokerage_id: A, agent_id: AGENT_A, partner_name: "Al Agent", partner_type: "sphere", agreement_type: "informal", active: true, updated_at: "2026-09-01T00:00:00Z", notes: `Filed by import.\n${ct.SPHERE_AGENT_YOU_KNOW_NOTE}` },
        { id: "rp-old", brokerage_id: A, agent_id: AGENT_A, partner_name: "Carried Over", partner_type: "sphere", agreement_type: "informal", active: false },
        { id: "rp-paid", brokerage_id: A, agent_id: AGENT_A, partner_name: "Paid Pro", partner_type: "mortgage_broker", agreement_type: "paid", active: true },
        { id: "rp-b", brokerage_id: B, agent_id: AGENT_B, partner_name: "Other Tenant", partner_type: "sphere", agreement_type: "informal", active: true },
        // Lane FX-B — THE DEFECT: an inspector with no standing arrangement was listed as the agent's friend.
        { id: "rp-insp-informal", brokerage_id: A, agent_id: AGENT_A, partner_name: "Ira Inspector", partner_type: "home_inspector", agreement_type: "informal", active: true, updated_at: "2026-01-01T00:00:00Z" },
      ],
    })
    const list = await nba.listSpherePartners(svc, { brokerageId: A, agentId: AGENT_A })
    check("POSITIVE — the active informal partners of THIS tenant and agent, longest untouched first, keyed by partnerId (no contactId)",
      list.map((p) => p.partnerId).join() === "rp-2,rp-1" && list.every((p) => !("contactId" in p)) && /not a client/.test(list[0].why) && /An agent you know/.test(list[0].why), list)
    check("NEGATIVE — a retired (carried) partner, a paid partner, another tenant's partner and (lane FX-B) an INFORMAL professional are not on it",
      !list.some((p) => ["rp-old", "rp-paid", "rp-b", "rp-insp-informal"].includes(p.partnerId)))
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
    const S = { vendor: "00000000-0000-4000-8000-0000000dcf01", vendor2: "00000000-0000-4000-8000-0000000dcf02", agent: "00000000-0000-4000-8000-0000000dcf03", sphere: "00000000-0000-4000-8000-0000000dcf04", match: "00000000-0000-4000-8000-0000000dcf05", fresh: "00000000-0000-4000-8000-0000000dcf06", refused: "00000000-0000-4000-8000-0000000dcf07",
      pc: "00000000-0000-4000-8000-0000000dcf08", unk: "00000000-0000-4000-8000-0000000dcf09", vRealtor: "00000000-0000-4000-8000-0000000dcf0a", aLender: "00000000-0000-4000-8000-0000000dcf0b" }
    const cardWorld = (opts: Record<string, unknown> = {}) => world({
      business_card_scans: [scan(S.vendor, "vendor"), scan(S.vendor2, "vendor"), scan(S.agent, "agent"), scan(S.sphere, "sphere"), scan(S.match, "vendor"), scan(S.fresh, "contact"), scan(S.refused, "vendor"),
        scan(S.pc, "potential_contact"), scan(S.unk, "unknown"), scan(S.vRealtor, "vendor"), scan(S.aLender, "agent")],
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
    // Lane FX-B — PIN MOVED. Old rule: a sphere card filed partner_type 'other' + agreement 'informal' (the old marker). New rule:
    // THE sphere KIND. Regression control: the old shape is not what was written.
    check("DRIVEN: a sphere card files THE sphere KIND (partner_type 'sphere', no standing arrangement) — not a contact",
      sp.ok && !!fran && ct.isSpherePartner(fran) && fran.agreement_type === "informal" && rows(svc, "contacts").length === 1, { e: sp.e?.message, fran })
    check("REGRESSION CONTROL (lane FX-B) — the OLD sphere-card shape (type 'other') is not what was written; a professional card is never the sphere kind",
      fran?.partner_type !== "other" && !ct.isSpherePartner(ivy) && !ct.isSpherePartner(cole))

    const fr = await confirm(S.fresh, "contact", { first_name: "Nia", last_name: "New", email: "nia.new@example.test" })
    check("DRIVEN: a card picked 'contact' for a person who is NOT on the book files a PARTNER — a scan never makes a contact (owner: a partner becomes a contact only through business)",
      fr.ok && partners().some((p) => p.email === "nia.new@example.test") && rows(svc, "contacts").length === 1 && (fr.v as any)?.result?.entity?.kind === "partner", fr.e?.message ?? fr.v)
    // ── P3-1 (lane FX-B): a CONSUMER-class card (contact / potential contact / unknown) is a person, not a business — it files
    // the sphere KIND under the scanning agent (per-agent, carried at a close), never the brokerage's professional bench.
    const pc = await confirm(S.pc, "potential_contact", { first_name: "Pia", last_name: "Prospect", email: "pia.p@example.test" })
    const unk = await confirm(S.unk, "unknown", { first_name: "Uma", last_name: "Unknown", phone: "5125550199" })
    const nia = partners().find((p) => p.email === "nia.new@example.test"), pia = partners().find((p) => p.email === "pia.p@example.test"), uma = partners().find((p) => p.partner_name === "Uma Unknown")
    check("P3-1 DRIVEN: a card picked contact / potential contact / unknown files THE sphere KIND under the scanning agent (no agreement but 'informal', no fee) — never 'other' on the bench",
      pc.ok && unk.ok && [nia, pia, uma].every((p) => !!p && ct.isSpherePartner(p) && p.agent_id === AGENT_A && p.agreement_type === "informal" && (p.referral_fee_flat ?? null) === null), { nia, pia, uma, e: [pc.e?.message, unk.e?.message] })
    // ── P3-2 (lane FX-B): the HUMAN pick wins over the reader — a 'Realtor' title picked vendor is not filed as an agent, and a
    // lender's title picked agent IS an agent.
    const vr2 = await confirm(S.vRealtor, "vendor", { first_name: "Ray", last_name: "Realty", email: "ray@realty.test", title: "Realtor" })
    const ray = partners().find((p) => p.email === "ray@realty.test")
    check("P3-2 DRIVEN: a card the READER calls an agent ('Realtor') but a person PICKED vendor is NOT filed real_estate_agent — the human pick wins",
      vr2.ok && !!ray && ray.partner_type !== "real_estate_agent" && !ct.isSpherePartner(ray), { ray, e: vr2.e?.message })
    const al = await confirm(S.aLender, "agent", { first_name: "Lou", last_name: "Lender", email: "lou@bank.test", title: "Mortgage Loan Officer" })
    const lou = partners().find((p) => p.email === "lou@bank.test")
    check("P3-2 POSITIVE CONTROL: a card picked AGENT is a real_estate_agent partner whatever the reader saw on it (a loan officer's title)", al.ok && lou?.partner_type === "real_estate_agent", { lou, e: al.e?.message })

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
    // Lane SP2 — PINS MOVED. Old rule: the vendor was created FIRST and a failed link only WARNED (success + warning), so another
    // tenant's partner, or a second promotion, still left a new vendors row. New rule: the partner is read BEFORE any write.
    const vendorsBefore = rows(svc, "vendors").length
    const cross = await quiet(() => createVendorRecord({ brokerageId: A, agentUserId: "u-a1", name: "Bo Beta Plumbing", category: "plumber", fromPartnerId: bPartner.id }))
    check("NEGATIVE: a partner of ANOTHER tenant is REFUSED in words and NO vendor is created; the foreign partner untouched",
      !cross.success && /not in your brokerage/.test(String(cross.error)) && rows(svc, "vendors").length === vendorsBefore && (partners().find((p) => p.id === bPartner.id) as Row)?.vendor_id === null, cross)
    check("REGRESSION CONTROL — the OLD outcome (a vendor created, success + warning) is what no longer happens",
      !(cross.success && !!cross.warning) && !rows(svc, "vendors").some((v) => v.name === "Bo Beta Plumbing"))
    const again = await quiet(() => createVendorRecord({ brokerageId: A, agentUserId: "u-a1", name: "Acme Inspections Two", category: "inspector", fromPartnerId: ivy?.id ?? null }))
    check("NEGATIVE: an already-linked partner makes NO second vendor — refused, answered with the vendor it already is, the first link kept",
      !again.success && again.data?.alreadyLinked === true && again.data?.vendorId === pv.data?.vendorId && rows(svc, "vendors").length === vendorsBefore
      && !rows(svc, "vendors").some((v) => v.name === "Acme Inspections Two") && partners().find((p) => p.id === ivy?.id)?.vendor_id === pv.data?.vendorId, again)
    const blindDedup = await quiet(() => createVendorRecord({ brokerageId: A, agentUserId: "u-a1", name: "Unchecked Co", category: "inspector" }).then(async (r) => r))
    const refusedVendors = world({}, { refuse: { vendors: "permission denied for table vendors" } })
    G.__SP.svc = refusedVendors
    const failClosed = await quiet(() => createVendorRecord({ brokerageId: A, agentUserId: "u-a1", name: "Blind Co", category: "inspector" }))
    G.__SP.svc = svc
    check("FAIL CLOSED (lane SP2): a REFUSED name-dedup read refuses — \"nobody checked\" never reads as \"no duplicate\"",
      !failClosed.success && /could not be checked/.test(String(failClosed.error)) && blindDedup.success, failClosed)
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

  // ═══ LANE SP2 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  const AGENT_A2 = "00000000-0000-4000-8000-0000000d0a02", AGENT_AX = "00000000-0000-4000-8000-0000000d0a0f"
  const sp2World = (extra: Record<string, Row[]> = {}, opts: Record<string, unknown> = {}) => world({
    agents: [
      { id: AGENT_A, brokerage_id: A, user_id: "u-a1", is_active: true, status: "active", team_id: null, created_at: "2026-01-01T00:00:00Z" },
      { id: AGENT_A2, brokerage_id: A, user_id: "u-a2", is_active: true, status: "active", team_id: null, created_at: "2026-01-01T00:00:00Z" },
      { id: AGENT_AX, brokerage_id: A, user_id: "u-ax", is_active: false, status: "inactive", team_id: null, created_at: "2026-01-01T00:00:00Z" },
      { id: AGENT_B, brokerage_id: B, user_id: "u-b1", is_active: true, status: "active", team_id: null, created_at: "2026-01-01T00:00:00Z" },
    ],
    vendors: [], recruits: [], raw_recruit_prospects: [], referrals: [], vendor_ratings: [],
    ...extra,
  }, { unique: { agent_action_ledger: [["idempotency_key"]], contact_consent_events: [["brokerage_id", "idempotency_key"]], raw_recruit_prospects: [["source", "source_record_id"]] }, ...opts })
  const STAFF_A = { isAuthenticated: true, userId: "u-a1", agentId: AGENT_A, brokerageId: A }
  const ledgerRows = (c: MemClient, action: string) => rows(c, "agent_action_ledger").filter((r) => r.action === action)
  const actions = await import("../app/actions/referrals/referral-actions")
  const vocab = await import("../lib/referrals/partner-vocabulary")
  const { VENDOR_CATEGORIES } = await import("../lib/kernel/vendor-categories")

  console.log("\n[G · PARTNER → VENDOR — promotePartnerToVendor through the existing vendor door (createVendorRecord fromPartnerId)]")
  {
    const inv = vocab.vendorCategoriesForPartnerType
    check("PURE: one candidate where the card map has one (home_inspector → inspector, title_company → title, attorney, insurance_agent → insurance, property_manager → property_management)",
      inv("home_inspector").join() === "inspector" && inv("title_company").join() === "title" && inv("attorney").join() === "attorney" && inv("insurance_agent").join() === "insurance" && inv("property_manager").join() === "property_management")
    check("PURE: several where staff must choose (mortgage_broker → lender / refinance_lender; contractor → the eight trades incl. plumber)",
      inv("mortgage_broker").join() === "lender,refinance_lender" && inv("contractor").length === 8 && inv("contractor").includes("plumber" as never))
    check("PURE NEGATIVE: a real estate agent and an unknown type have NO vendor category (refused, never guessed)", inv("real_estate_agent").length === 0 && inv("individual").length === 0 && inv(null).length === 0)
    check("POSITIVE CONTROL: the inverse is DERIVED — every category it offers maps back to the same partner type, and is a live vendors.category value",
      (["mortgage_broker", "contractor", "other", "home_inspector"] as const).every((t) => inv(t).length > 0 && inv(t).every((c) => vocab.partnerTypeForCardProfession({ vendorCategory: c }) === t && (VENDOR_CATEGORIES as readonly string[]).includes(c))))

    const P = { insp: "00000000-0000-4000-8000-0000000de001", lend: "00000000-0000-4000-8000-0000000de002", agent: "00000000-0000-4000-8000-0000000de003", odd: "00000000-0000-4000-8000-0000000de004", beta: "00000000-0000-4000-8000-0000000de005" }
    const svc = sp2World({ referral_partners: [
      { id: P.insp, brokerage_id: A, agent_id: AGENT_A, partner_name: "Lia Lake", company_name: "Lake Inspections", partner_type: "home_inspector", agreement_type: null, email: "lia@lake-inspect.test", phone: "5125550190", active: true, vendor_id: null },
      { id: P.lend, brokerage_id: A, agent_id: AGENT_A, partner_name: "Mo Lender", company_name: null, partner_type: "mortgage_broker", agreement_type: "reciprocal", email: "mo@lend.test", phone: null, active: true, vendor_id: null },
      { id: P.agent, brokerage_id: A, agent_id: AGENT_A, partner_name: "Rhea Realtor", company_name: "Other Brokerage", partner_type: "real_estate_agent", agreement_type: null, email: "rhea@other.test", phone: null, active: true, vendor_id: null, user_id: null },
      { id: P.odd, brokerage_id: A, agent_id: AGENT_A, partner_name: "Legacy Row", partner_type: "individual", agreement_type: null, email: "legacy@x.test", active: true, vendor_id: null },
      { id: P.beta, brokerage_id: B, agent_id: AGENT_B, partner_name: "Bea Beta", company_name: "Beta Inspect", partner_type: "home_inspector", agreement_type: null, email: "bea@beta.test", active: true, vendor_id: null },
    ] })
    G.__SP.svc = svc; G.__SP.staff = STAFF_A; G.__SP.events = []
    const r1 = await quiet(() => actions.promotePartnerToVendor({ partnerId: P.insp }))
    const v1 = rows(svc, "vendors")[0]
    const insp = rows(svc, "referral_partners").find((p) => p.id === P.insp)!
    check("DRIVEN POSITIVE: an inspector partner becomes ONE vendor — named for its company, category inspector, email + phone carried — and the partner links to it (vendor_id)",
      r1.success && rows(svc, "vendors").length === 1 && v1?.name === "Lake Inspections" && v1?.category === "inspector" && v1?.email === "lia@lake-inspect.test" && v1?.phone === "5125550190"
      && v1?.brokerage_id === A && insp.vendor_id === v1?.id && r1.vendorId === v1?.id, { r1, v1 })
    const plainV = await quiet(async () => { const { createVendorRecord } = await import("../lib/kernel/vendors"); return createVendorRecord({ brokerageId: A, agentUserId: "u-a1", name: "Hand Added Inspect", category: "inspector", email: "hand@x.test", phone: "5125550199" }) })
    const vHand = rows(svc, "vendors").find((v) => v.name === "Hand Added Inspect")
    // The vendor door emits through its own relative import (./emit → lifecycle_events), so the event is read off the store.
    const evOf = (id: unknown) => rows(svc, "lifecycle_events").filter((r) => r.entity_id === id).map((r) => String(r.event_type ?? r.event ?? r.event_name ?? ""))
    check("…it ENTERS THE SAME VERIFICATION AND ONBOARDING as a vendor added by hand: the same vendors columns written and the same lifecycle event",
      plainV.success && !!vHand && Object.keys(v1 ?? {}).sort().join() === Object.keys(vHand ?? {}).sort().join() && evOf(v1?.id).length === 1 && evOf(v1?.id).join() === evOf(vHand?.id).join(),
      { keys1: Object.keys(v1 ?? {}), keys2: Object.keys(vHand ?? {}), ev1: evOf(v1?.id), ev2: evOf(vHand?.id), le: rows(svc, "lifecycle_events").slice(0, 2) })
    check("…ledgered: one referral.partner.promote_vendor row, executed, a user actor, the partner as subject",
      ledgerRows(svc, "referral.partner.promote_vendor").length === 1 && ledgerRows(svc, "referral.partner.promote_vendor")[0].status === "executed", ledgerRows(svc, "referral.partner.promote_vendor"))
    const nV = rows(svc, "vendors").length
    const r2 = await quiet(() => actions.promotePartnerToVendor({ partnerId: P.insp }))
    check("DRIVEN NEGATIVE: an ALREADY-LINKED partner shows its linked vendor and NO second vendor is created",
      !r2.success && r2.alreadyLinked === true && r2.vendorId === v1?.id && rows(svc, "vendors").length === nV, r2)
    const r3 = await quiet(() => actions.promotePartnerToVendor({ partnerId: P.beta }))
    check("DRIVEN NEGATIVE: ANOTHER TENANT's partner is refused in words (the tenant is the session's) — no vendor, the foreign partner untouched",
      !r3.success && /not in your brokerage/.test(String(r3.error)) && rows(svc, "vendors").length === nV && rows(svc, "referral_partners").find((p) => p.id === P.beta)!.vendor_id === null, r3)
    const r4 = await quiet(() => actions.promotePartnerToVendor({ partnerId: P.agent }))
    const r5 = await quiet(() => actions.promotePartnerToVendor({ partnerId: P.odd }))
    check("DRIVEN NEGATIVE: an UNMAPPED partner_type is refused IN WORDS, never guessed — a real estate agent (→ recruiting) and a legacy 'individual' row; no vendor",
      !r4.success && /recruiting/.test(String(r4.error)) && !r5.success && /has no vendor category/.test(String(r5.error)) && rows(svc, "vendors").length === nV, { r4, r5 })
    const r6 = await quiet(() => actions.promotePartnerToVendor({ partnerId: P.lend }))
    const r7 = await quiet(() => actions.promotePartnerToVendor({ partnerId: P.lend, category: "plumber" }))
    check("several categories fit (a mortgage broker): nothing is created until staff choose — and a category outside the partner's candidates is refused",
      !r6.success && (r6.chooseCategory ?? []).map((c) => c.value).join() === "lender,refinance_lender" && !r7.success && /not a vendor category for/.test(String(r7.error)) && rows(svc, "vendors").length === nV, { r6, r7 })
    const r8 = await quiet(() => actions.promotePartnerToVendor({ partnerId: P.lend, category: "refinance_lender" }))
    check("POSITIVE: with the category chosen the mortgage broker becomes a refinance-lender vendor under the partner's own name (no company on the row)",
      r8.success && rows(svc, "vendors").some((v) => v.id === r8.vendorId && v.category === "refinance_lender" && v.name === "Mo Lender"), r8)
    G.__SP.staff = { isAuthenticated: false, userId: "", agentId: null, brokerageId: null, refusedSeat: true }
    const nV2 = rows(svc, "vendors").length
    const r9 = await quiet(() => actions.promotePartnerToVendor({ partnerId: P.odd }))
    check("FAIL CLOSED: no staff seat → refused, nothing written", !r9.success && /staff account/.test(String(r9.error)) && rows(svc, "vendors").length === nV2, r9)
    G.__SP.staff = STAFF_A
  }

  console.log("\n[H · PARTNER → PLATFORM USER — the vendor seat invite from the partner card; an agent partner into recruiting through processRawRecruit]")
  {
    const page = blankStrings(code("app/dashboard/agent/referrals/page.tsx")), pageS = code("app/dashboard/agent/referrals/page.tsx")
    const INVITE = /inviteVendorToPlatformAction\(\{\s*vendorId:\s*partner\.vendor_id as string\s*\}\)/
    check("CENSUS: the partner card reaches the EXISTING vendor seat invite (inviteVendorToPlatformAction) for a partner already linked to a vendor — never a second invite door",
      INVITE.test(pageS) && /import \{ inviteVendorToPlatformAction \} from "@\/app\/actions\/vendor-invite"/.test(pageS) && /activePartner\.vendor_id \?/.test(page) && /\/dashboard\/vendors\?vendor=/.test(pageS))
    check("POSITIVE CONTROL: the invite finder rejects an invite that is not the partner's linked vendor", !INVITE.test("inviteVendorToPlatformAction({ vendorId: someOtherId })"))

    const P = { agent: "00000000-0000-4000-8000-0000000df001", member: "00000000-0000-4000-8000-0000000df002", user: "00000000-0000-4000-8000-0000000df003", insp: "00000000-0000-4000-8000-0000000df004", beta: "00000000-0000-4000-8000-0000000df005" }
    const svc = sp2World({
      users: [{ id: "u-a1", first_name: "Ann", last_name: "Agent" }, { id: "u-m1", brokerage_id: A, email: "max@alpha.test", status: "active", user_type: "agent", first_name: "Max", last_name: "Member" }],
      referral_partners: [
        { id: P.agent, brokerage_id: A, agent_id: AGENT_A, partner_name: "Rhea Realtor", company_name: "Other Brokerage", partner_type: "real_estate_agent", email: "rhea@other.test", phone: "5125550170", active: true, user_id: null },
        { id: P.member, brokerage_id: A, agent_id: AGENT_A, partner_name: "Max Member", company_name: "Alpha Realty", partner_type: "real_estate_agent", email: "max@alpha.test", active: true, user_id: null },
        { id: P.user, brokerage_id: A, agent_id: AGENT_A, partner_name: "Uma User", partner_type: "real_estate_agent", email: "uma@x.test", active: true, user_id: "u-uma" },
        { id: P.insp, brokerage_id: A, agent_id: AGENT_A, partner_name: "Ike Inspector", partner_type: "home_inspector", email: "ike@x.test", active: true, user_id: null },
        { id: P.beta, brokerage_id: B, agent_id: AGENT_B, partner_name: "Bo Beta", partner_type: "real_estate_agent", email: "bo@beta.test", company_name: "Beta", active: true, user_id: null },
      ],
    })
    G.__SP.svc = svc; G.__SP.staff = STAFF_A
    const r1 = await quiet(() => actions.addPartnerToRecruiting({ partnerId: P.agent }))
    const rec = rows(svc, "recruits")[0], raw = rows(svc, "raw_recruit_prospects")[0]
    check("DRIVEN POSITIVE: an agent partner is added to recruiting THROUGH THE INTAKE DOOR — one recruits row in THIS tenant (prospect), from one raw intake row it promoted",
      r1.success && rows(svc, "recruits").length === 1 && rec?.brokerage_id === A && rec?.status === "prospect" && rec?.first_name === "Rhea" && rec?.last_name === "Realtor" && rec?.email === "rhea@other.test"
      && raw?.brokerage_id === A && raw?.processing_status === "promoted" && raw?.recruit_id === rec?.id && r1.recruitId === rec?.id, { r1, rec, raw })
    check("…LINKED BACK to the partner: raw_recruit_prospects.source 'referral_partner' + source_record_id = the partner, recruits.referral_source 'referral_partner', recruits.notes names the partner (no link column exists)",
      raw?.source === "referral_partner" && raw?.source_record_id === P.agent && rec?.referral_source === "referral_partner" && String(rec?.notes ?? "").includes(P.agent), { raw, rec })
    check("…ledgered (referral.partner.add_to_recruiting, executed) and the intake row was written CLAIMED, never 'pending' (the cron promotes pending rows without a tenant)",
      ledgerRows(svc, "referral.partner.add_to_recruiting").length === 1 && ledgerRows(svc, "referral.partner.add_to_recruiting")[0].status === "executed"
      && /processing_status: "processing"/.test(code("app/actions/referrals/referral-actions.ts")) && !/processing_status: "pending"/.test(code("app/actions/referrals/referral-actions.ts")))
    const r2 = await quiet(() => actions.addPartnerToRecruiting({ partnerId: P.agent }))
    check("DRIVEN, ONCE: the same partner again is 'already in recruiting' — still one recruit and one intake row", r2.success && r2.recruitId === rec?.id && /Already in recruiting/.test(String(r2.warning)) && rows(svc, "recruits").length === 1 && rows(svc, "raw_recruit_prospects").length === 1, r2)
    const r3 = await quiet(() => actions.addPartnerToRecruiting({ partnerId: P.member }))
    check("DRIVEN, THE DOOR'S OWN VERDICT: a partner who is already a MEMBER of this brokerage is not filed (processRawRecruit's member gate) — said in words",
      !r3.success && /Already a member/.test(String(r3.error)) && rows(svc, "recruits").length === 1, r3)
    const r4 = await quiet(() => actions.addPartnerToRecruiting({ partnerId: P.user }))
    const r5 = await quiet(() => actions.addPartnerToRecruiting({ partnerId: P.insp }))
    const r6 = await quiet(() => actions.addPartnerToRecruiting({ partnerId: P.beta }))
    check("DRIVEN NEGATIVE: a partner who already is a platform user, a non-agent partner, and ANOTHER TENANT's partner are each refused — no intake row, no recruit",
      !r4.success && /already a user of the platform/.test(String(r4.error)) && !r5.success && /Only a real estate agent/.test(String(r5.error)) && !r6.success && /not in your brokerage/.test(String(r6.error))
      && rows(svc, "raw_recruit_prospects").filter((r) => r.source === "referral_partner").length === 2 && rows(svc, "recruits").length === 1, { r4, r5, r6 })
    // ── P3-3 (lane FX-B, §6: a name alone never links two people) — a partner with NO email reached the intake's name-only dedupe
    // and was linked to a same-named recruit (even a DECLINED one) and reported success.
    {
      const N = { nameOnly: "00000000-0000-4000-8000-0000000df011", phoneMatch: "00000000-0000-4000-8000-0000000df012", fresh: "00000000-0000-4000-8000-0000000df013" }
      const svc3 = sp2World({
        users: [{ id: "u-a1", first_name: "Ann", last_name: "Agent" }],
        recruits: [
          { id: "rec-declined", brokerage_id: A, first_name: "Dee", last_name: "Clined", email: "dee.other@else.test", phone: "5125550999", status: "declined" },
          { id: "rec-phone", brokerage_id: A, first_name: "Phil", last_name: "Phone", email: null, phone: "(512) 555-0123", status: "prospect" },
        ],
        referral_partners: [
          { id: N.nameOnly, brokerage_id: A, agent_id: AGENT_A, partner_name: "Dee Clined", company_name: "Some Realty", partner_type: "real_estate_agent", email: null, phone: "5125550111", active: true, user_id: null },
          { id: N.phoneMatch, brokerage_id: A, agent_id: AGENT_A, partner_name: "Phil Phone", company_name: "Phone Realty", partner_type: "real_estate_agent", email: null, phone: "512-555-0123", active: true, user_id: null },
          { id: N.fresh, brokerage_id: A, agent_id: AGENT_A, partner_name: "Nell Newname", company_name: "New Realty", partner_type: "real_estate_agent", email: null, phone: null, active: true, user_id: null },
        ],
      })
      G.__SP.svc = svc3; G.__SP.staff = STAFF_A
      const recBefore = JSON.stringify(rows(svc3, "recruits"))
      const n1 = await quiet(() => actions.addPartnerToRecruiting({ partnerId: N.nameOnly }))
      check("P3-3 NEGATIVE: a partner with no email whose NAME alone matches a recruit (a DECLINED one) is NOT linked and NOT reported success — offered as a candidate for staff to confirm; no intake row, recruits untouched",
        !n1.success && /name alone/.test(String(n1.error)) && (n1.recruitCandidates ?? []).includes("rec-declined") && rows(svc3, "raw_recruit_prospects").length === 0 && JSON.stringify(rows(svc3, "recruits")) === recBefore, n1)
      const n2 = await quiet(() => actions.addPartnerToRecruiting({ partnerId: N.phoneMatch }))
      check("P3-3 POSITIVE: a partner with no email whose PHONE matches the same-named recruit IS linked (an email or a phone match is evidence)",
        n2.success && n2.recruitId === "rec-phone" && rows(svc3, "recruits").length === 2, n2)
      const n3 = await quiet(() => actions.addPartnerToRecruiting({ partnerId: N.fresh }))
      check("P3-3 POSITIVE CONTROL: a partner with no email and NO same-named recruit is filed as a new recruit through the door (company as its anchor)",
        n3.success && !!n3.recruitId && rows(svc3, "recruits").some((r) => r.id === n3.recruitId && r.first_name === "Nell"), n3)
      G.__SP.svc = svc
    }
    const RECRUIT_INSERT = /\.from\(\s*["']recruits["']\s*\)\s*\.(insert|upsert)\(/
    check("CENSUS: the partner action never writes recruits itself (no raw insert) — it calls processRawRecruit", !RECRUIT_INSERT.test(code("app/actions/referrals/referral-actions.ts")) && /processRawRecruit\(rawId, seat\.brokerageId\)/.test(code("app/actions/referrals/referral-actions.ts")))
    check("POSITIVE CONTROL: the recruits-insert finder sees the door's own insert", RECRUIT_INSERT.test(code("lib/recruit-pipeline/recruit-processor.ts")))
  }

  console.log("\n[I · lane SP's open items — the post-scan sheet edits the FILED partner; the referrer picker offers active partners only]")
  {
    const cards = code("app/dashboard/agent/business-cards/page.tsx")
    const UPDATE_FILED = /if \(postScanContact\.partnerId\) \{\s*await updatePartner\(\{\s*partnerId: postScanContact\.partnerId,/
    check("CENSUS: the sheet opens on the partner the scan FILED (entity kind 'partner') and its form UPDATES that partner before any createPartner — never a second one",
      UPDATE_FILED.test(cards) && cards.search(UPDATE_FILED) < cards.indexOf("await createPartner(") && /res\.entity\?\.kind === "partner"/.test(cards) && /summary\.entity\?\.kind === "partner"/.test(cards))
    check("POSITIVE CONTROL: the finder rejects the old sheet (a createPartner with no filed-partner branch)", !UPDATE_FILED.test("const handleCreatePartner = async () => {\n  await createPartner({ partnerName: postScanContact.name })"))
    const PID = "00000000-0000-4000-8000-0000000d9001", OTHER = "00000000-0000-4000-8000-0000000d9002", BETA = "00000000-0000-4000-8000-0000000d9003"
    const svc = sp2World({ referral_partners: [
      { id: PID, brokerage_id: A, agent_id: AGENT_A, partner_name: "Sue Scan", partner_type: "other", agreement_type: null, email: "sue@x.test", active: true, notes: "Scanned from a business card (vendor)." },
      { id: OTHER, brokerage_id: A, agent_id: AGENT_A2, partner_name: "Ola Other", partner_type: "other", agreement_type: null, active: true, notes: null },
      { id: BETA, brokerage_id: B, agent_id: AGENT_B, partner_name: "Bo Beta", partner_type: "other", active: true, notes: null },
      { id: "rp-retired", brokerage_id: A, agent_id: AGENT_A, partner_name: "Rory Retired", partner_type: "other", agreement_type: "informal", active: false, notes: "now contact c-1" },
    ] })
    G.__SP.svc = svc; G.__SP.staff = STAFF_A
    const u1 = await quiet(() => caught(actions.updatePartner({ partnerId: PID, partnerType: "contractor", notes: "Met at the expo" })))
    const sue = rows(svc, "referral_partners").find((p) => p.id === PID)!
    check("DRIVEN POSITIVE: updatePartner edits the filed partner — type set, the note APPENDED (the scan's note kept), one row, ledgered",
      u1.ok && sue.partner_type === "contractor" && /Scanned from a business card/.test(String(sue.notes)) && /Met at the expo/.test(String(sue.notes)) && rows(svc, "referral_partners").length === 4
      && ledgerRows(svc, "referral.partner.update").length === 1, { e: u1.e?.message, sue })
    const u2 = await quiet(() => caught(actions.updatePartner({ partnerId: OTHER, notes: "x" })))
    const u3 = await quiet(() => caught(actions.updatePartner({ partnerId: BETA, notes: "x" })))
    const u4 = await quiet(() => caught(actions.updatePartner({ partnerId: PID, partnerType: "friend" })))
    check("DRIVEN NEGATIVE: another agent's partner, another tenant's partner, and a type the CHECK refuses are each refused — nothing changed",
      !u2.ok && !u3.ok && !u4.ok && /not a storable partner type/.test(String(u4.e?.message)) && rows(svc, "referral_partners").find((p) => p.id === OTHER)!.notes === null
      && rows(svc, "referral_partners").find((p) => p.id === BETA)!.notes === null && sue.partner_type === "contractor", { u2: u2.e?.message, u3: u3.e?.message, u4: u4.e?.message })
    ;(svc as any).auth = { getUser: async () => ({ data: { user: { id: "u-a1" } }, error: null }) }
    const choices = await quiet(() => actions.listReferrerChoices())
    check("DRIVEN NEGATIVE: an INACTIVE partner is absent from the referrer choices (and another tenant's never appears)",
      !choices.partners.some((p) => p.id === "rp-retired") && !choices.partners.some((p) => p.id === BETA), choices.partners)
    check("POSITIVE CONTROL: the active partners of this tenant ARE offered", [PID, OTHER].every((id) => choices.partners.some((p) => p.id === id)), choices.partners)
    const listed = await quiet(() => actions.listPartnersWithReferrals())
    check("…while the PARTNER LIST keeps the inactive one, marked (active false), behind the active ones",
      listed.partners.some((p) => p.id === "rp-retired" && p.active === false) && listed.partners[listed.partners.length - 1]?.id === "rp-retired", listed.partners.map((p) => [p.id, p.active]))
    const refPage = code("app/dashboard/agent/referrals/page.tsx"), credit = code("app/credit-pipeline/page.tsx")
    check("CENSUS: every partner PICKER filters to active partners (the referral form, the calculator, the credit pipeline); the list marks 'Inactive'",
      (refPage.match(/\{activePartners\.map\(\(p\) =>/g) ?? []).length === 2 && /activePartners\.find\(/.test(refPage) && !/\{partners\.map\(\(p\) => \(\s*<option/.test(refPage)
      && /\.filter\(\(p\) => p\.active !== false\)/.test(credit) && />Inactive</.test(refPage))
  }

  console.log("\n[J · vendor ratings — the review rollup, never vendors.rating]")
  {
    const { resolveContactVendors } = await import("../lib/vendor-marketplace/resolve-contact-vendors")
    const V = { rated: "00000000-0000-4000-8000-0000000d7001", none: "00000000-0000-4000-8000-0000000d7002", zero: "00000000-0000-4000-8000-0000000d7003", planted: "00000000-0000-4000-8000-0000000d7004" }
    const vend = (id: string, name: string, extra: Row = {}) => ({ id, brokerage_id: A, name, category: "inspector", status: "active", visible_in_portal: true, preferred: false, display_priority: 0, audience_tags: [], stage_tags: [], platform_vendor_id: null, ...extra })
    const mk = (opts: Record<string, unknown> = {}) => sp2World({
      vendors: [vend(V.rated, "Rated Co"), vend(V.none, "None Co"), vend(V.zero, "Zero Co"), vend(V.planted, "Planted Co", { rating: 5 })],
      vendor_ratings: [
        { id: "vr-1", brokerage_id: A, vendor_id: V.rated, review_avg: 4.5, review_count: 3 },
        { id: "vr-2", brokerage_id: A, vendor_id: V.zero, review_avg: 0, review_count: 0 },
        { id: "vr-3", brokerage_id: B, vendor_id: V.none, review_avg: 4.9, review_count: 12 },
      ],
    }, opts)
    const ctx = { contactId: "c-1", brokerageId: A, teamId: null, stage: "forever", audienceTags: ["lifetime_customer"] }
    const svc = mk()
    const got = await resolveContactVendors(svc as never, ctx)
    const by = (id: string) => got.find((v) => v.id === id)
    check("DRIVEN POSITIVE: a vendor with recorded reviews shows THEIR average and count (vendor_ratings, this brokerage)", by(V.rated)?.rating === 4.5 && by(V.rated)?.review_count === 3, by(V.rated))
    check("DRIVEN NEGATIVE: a vendor with NO rollup shows no rating — nor one whose rollup row is another tenant's, nor a zero-count row, nor a planted vendors.rating of 5",
      by(V.none)?.rating === null && by(V.none)?.review_count === 0 && by(V.zero)?.rating === null && by(V.planted)?.rating === null, got.map((v) => [v.name, v.rating, v.review_count]))
    const refused = await resolveContactVendors(mk({ refuse: { vendor_ratings: "permission denied for table vendor_ratings" } }) as never, ctx)
    check("FAIL SAFE: a REFUSED rollup read shows no rating on any vendor (never an invented one) and the directory still renders",
      refused.length === 4 && refused.every((v) => v.rating === null && v.review_count === 0))

    // The planted-read finder: a vendors read that selects or orders on `rating` (client_rating / review_avg are other columns).
    const VENDORS_RATING_READ = /\.from\(\s*["']vendors["']\s*\)(?:(?!\.from\()[\s\S]){0,800}?(?:\.select\(\s*["'][^"']*(?<![\w_])rating(?![\w_])[^"']*["']|\.order\(\s*["']rating["'])/
    const READERS = ["app/dashboard/vendors/page.tsx", "lib/vendor-marketplace/resolve-contact-vendors.ts"]
    const hits = READERS.filter((f) => VENDORS_RATING_READ.test(code(f)))
    check("POSITIVE CONTROL: the finder CATCHES a planted vendors.rating read (select and order), and not the rollup read nor a client_rating column",
      VENDORS_RATING_READ.test('supabase.from("vendors").select("id, name, rating, brokerage_id").eq("brokerage_id", b)')
      && VENDORS_RATING_READ.test('supabase.from("vendors").select("id, name").order("rating", { ascending: false })')
      && !VENDORS_RATING_READ.test('supabase.from("vendor_ratings").select("vendor_id, review_avg, review_count")')
      && !VENDORS_RATING_READ.test('supabase.from("vendors").select("id, client_rating_count")'))
    check(`the two readers named in the brief read NO vendors.rating (${READERS.length} files, comment-stripped)`, hits.length === 0, hits)
    const vp = code("app/dashboard/vendors/page.tsx")
    check("the vendors page reads the rollup (vendor_ratings review_avg / review_count, this brokerage), orders from it in memory, and shows a star only beside a count",
      /from\("vendor_ratings"\)\s*\.select\("vendor_id, review_avg, review_count"\)\s*\.eq\("brokerage_id", profile\.brokerage_id\)/.test(vp)
      && /\.sort\(\(a: any, b: any\) => \(Number\(b\.display_priority \?\? 0\) - Number\(a\.display_priority \?\? 0\)\) \|\| \(\(b\.review_avg \?\? -1\) - \(a\.review_avg \?\? -1\)\)\)/.test(vp)
      && /v\.review_avg != null && v\.review_count > 0/.test(vp) && !/v\.rating/.test(vp))
    const lh = code("app/portal/[contactId]/lifetime-home.tsx")
    check("the lifetime home (reader 2's surface) shows the rollup average only with a count", /v\.rating != null && v\.review_count > 0/.test(lh) && !/\{v\.rating && \(/.test(lh))
  }

  console.log("\n[K · a SPHERE partner says they want to buy / sell — their keeping agent's assigned contact, the direct-book workflow]")
  {
    const rr = await import("../lib/referrals/referral-record")
    const RP = (id: string, name: string, email: string, extra: Row = {}) => ({ id, brokerage_id: A, agent_id: AGENT_A, partner_name: name, partner_type: "sphere", agreement_type: "informal", email, phone: null, active: true, notes: "Filed by business card", ...extra })
    const C_FAY = "00000000-0000-4000-8000-0000000d8001", C_HAL = "00000000-0000-4000-8000-0000000d8002"
    const svc = sp2World({
      referral_partners: [
        RP("rp-fay", "Fay Friend", "fay@example.test"), RP("rp-gus", "Gus Green", "gus@example.test"), RP("rp-hal", "Hal Held", "hal@example.test"),
        RP("rp-ivy", "Ivy Inbound", "ivy@example.test"), RP("rp-jo", "Jo Orphan", "jo@example.test", { agent_id: AGENT_AX }),
        RP("rp-pro", "Pat Pro", "pat@lend.test", { partner_type: "mortgage_broker", agreement_type: "reciprocal" }),
        // Lane FX-B — THE DEFECT: a professional with no standing arrangement ('informal') was promoted as if sphere.
        RP("rp-pro-informal", "Iris Informal", "iris@inspect.test", { partner_type: "home_inspector", agreement_type: "informal" }),
        RP("rp-kim", "Kim Quiet", "kim@example.test"), RP("rp-lou", "Lou Twin", "lou@example.test"),
        { ...RP("rp-beta", "Bea Beta", "bea@example.test"), brokerage_id: B, agent_id: AGENT_B },
        { ...RP("rp-beta2", "Ben Beta", "ben@example.test"), brokerage_id: B, agent_id: AGENT_B },
      ],
      contacts: [
        { id: C_FAY, contact_id: "00000000-0000-4000-8000-0000000d80c1", brokerage_id: A, agent_id: AGENT_A, contact_type: null, lifecycle_state: "new", tags: ["vip"], deleted_at: null, first_name: "Fay", last_name: "Friend", email: "fay@example.test", tcpa_consent: false },
        { id: C_HAL, contact_id: "00000000-0000-4000-8000-0000000d80c2", brokerage_id: A, agent_id: AGENT_A2, contact_type: "buyer", lifecycle_state: "new", tags: [], deleted_at: null, first_name: "Hal", last_name: "Held", email: "hal@example.test", tcpa_consent: false },
        // Two existing rows THE verdict cannot choose between (same email, the same name) — the ambiguous case.
        { id: "00000000-0000-4000-8000-0000000d8003", contact_id: "00000000-0000-4000-8000-0000000d80c3", brokerage_id: A, agent_id: AGENT_A, contact_type: null, lifecycle_state: "new", tags: [], deleted_at: null, first_name: "Lou", last_name: "Twin", email: "lou@example.test", tcpa_consent: false },
        { id: "00000000-0000-4000-8000-0000000d8004", contact_id: "00000000-0000-4000-8000-0000000d80c4", brokerage_id: A, agent_id: AGENT_A, contact_type: null, lifecycle_state: "new", tags: [], deleted_at: null, first_name: "Lou", last_name: "Twin", email: "lou@example.test", tcpa_consent: false },
      ],
      leads: [{ id: "00000000-0000-4000-8000-0000000d8101", brokerage_id: A, contact_id: null, first_name: "Ivy", last_name: "Inbound", email: "ivy@example.test", phone: null, status: "new", source: "website" }],
    })
    G.__SP.svc = svc
    const say = (partnerId: string, intent: string, inquiryChannel: "sms" | "voice" | "email" | null = null, brokerageId = A) =>
      quiet(() => rr.recordSpherePartnerIntent(svc as never, { brokerageId, partnerId, intent, enteredByUserId: "u-a1", inquiryChannel }, { captureEffects: { notify: (async () => {}) as never, enrich: async () => {} } } as never))
    const contacts = () => rows(svc, "contacts"), partnerRow = (id: string) => rows(svc, "referral_partners").find((p) => p.id === id)!
    const signals = () => rows(svc, "manager_signals").filter((s) => s.signal_type === "referral_exception_escalated")

    const nC = contacts().length
    const gus = await say("rp-gus", "seller", "sms")
    const gusC = contacts().find((c) => c.id === gus.contactId)
    check("DRIVEN POSITIVE: a sphere partner who wants to SELL becomes their keeping agent's ASSIGNED contact at once — owner agent_id, type seller (never lifetime_customer), no Lead Desk row",
      gus.ok && !!gusC && gusC.agent_id === AGENT_A && gusC.contact_type === "seller" && contacts().length === nC + 1 && rows(svc, "leads").length === 1 && gusC.source === "sphere_partner", { gus, gusC })
    check("…the partner is CLOSED OUT exactly as the close carry closes it (inactive, a note naming the contact, the old note kept) and 'sphere' rides onto the contact through the verdict",
      gus.partnerRetired && partnerRow("rp-gus").active === false && String(partnerRow("rp-gus").notes).includes(String(gus.contactId)) && /Filed by business card/.test(String(partnerRow("rp-gus").notes))
      && (gusC?.tags ?? []).includes("sphere"), { p: partnerRow("rp-gus"), tags: gusC?.tags })
    const consents = rows(svc, "contact_consent_events").filter((e) => e.contact_id === gus.contactId)
    check("NO CONSENT WIDENED: tcpa_consent stays false; the ONE consent row is the inquiry's own scope on the channel they used (requested_information, marketing false)",
      gusC?.tcpa_consent === false && consents.length === 1 && JSON.stringify(consents[0]).includes("requested_information") && (consents[0].evidence as any)?.marketing === false && !JSON.stringify(consents[0]).includes("\"marketing\":true"), consents)
    check("…ledgered like the referral door: referral.sphere_intent.record, executed, the contact as provider_ref",
      ledgerRows(svc, "referral.sphere_intent.record").some((r) => r.status === "executed" && r.provider_ref === gus.contactId), ledgerRows(svc, "referral.sphere_intent.record"))
    const kim = await say("rp-kim", "buyer")
    check("NO CONSENT WIDENED (no channel said): a buyer from an in-person mention gets NO consent row at all", kim.ok && rows(svc, "contact_consent_events").filter((e) => e.contact_id === kim.contactId).length === 0 && contacts().find((c) => c.id === kim.contactId)?.tcpa_consent === false, kim)

    const nC2 = contacts().length
    const fay = await say("rp-fay", "buyer")
    const fayC = contacts().find((c) => c.id === C_FAY)!
    check("SAME-AGENT DEDUPE: a friend already this agent's contact lands on THAT contact — no duplicate; the stated type fills the empty slot; stored tags kept",
      fay.ok && fay.contactId === C_FAY && contacts().length === nC2 && contacts().filter((c) => c.email === "fay@example.test").length === 1 && fayC.contact_type === "buyer" && (fayC.tags ?? []).includes("vip") && (fayC.tags ?? []).includes("sphere"), { fay, fayC })

    const hal = await say("rp-hal", "buyer")
    check("OTHER AGENT'S CONTACT → EXCEPTION: never duplicated, never transferred (A2 keeps them), the partner stays active, the Data Steward signal raised",
      !hal.ok && hal.refused === "ownership_conflict" && contacts().filter((c) => c.email === "hal@example.test").length === 1 && contacts().find((c) => c.id === C_HAL)!.agent_id === AGENT_A2
      && partnerRow("rp-hal").active === true && signals().some((s) => (s.payload as any)?.path === "sphere_intent" && (s.payload as any)?.reason === "ownership_conflict"), { hal, sig: signals() })

    const ivy = await say("rp-ivy", "both")
    const lead = rows(svc, "leads")[0]
    const ivyAgain = await say("rp-ivy", "both")
    check("AN OPEN BROKERAGE LEAD IS PROMOTED ONCE: the matching lead is closed onto the new contact; the same statement again is a replay (no second contact, no second close)",
      ivy.ok && ivy.leadsClosed.length === 1 && lead.contact_id === ivy.contactId && ivyAgain.ok && ivyAgain.replay === true && ivyAgain.contactId === ivy.contactId
      && contacts().filter((c) => c.email === "ivy@example.test").length === 1, { ivy, ivyAgain, lead })

    const jo = await say("rp-jo", "buyer")
    check("INACTIVE KEEPING AGENT → EXCEPTION: no contact, nobody reassigned (the partner keeps its agent), the signal names the partner",
      !jo.ok && jo.refused === "inactive_seat" && !contacts().some((c) => c.email === "jo@example.test") && partnerRow("rp-jo").agent_id === AGENT_AX && partnerRow("rp-jo").active === true
      && signals().some((s) => s.entity_type === "referral_partner" && s.entity_id === "rp-jo" && (s.payload as any)?.reason === "inactive_seat"), { jo })
    // Lane FX-C (aligned with lane RF's direct-referral path): the exception is recorded AND the person lands as a BROKERAGE lead
    // through the existing lead door — never dropped, never handed to anyone. Regression control: the old result had no lead.
    const joLead = rows(svc, "leads").find((l) => l.id === jo.brokerageLeadId)
    check("FX-C — …AND the person lands as a BROKERAGE lead (agent_id null, the Lead Desk's) through the existing lead door; the result names it",
      !!jo.brokerageLeadId && (jo.how === "lead" || jo.how === "existing_lead") && !!joLead && joLead.email === "jo@example.test" && (joLead.agent_id ?? null) === null && joLead.brokerage_id === A
      && /landed as a brokerage lead/.test(String(jo.reason)), { jo, joLead })


    const lou = await say("rp-lou", "buyer")
    check("AMBIGUOUS: when THE verdict cannot choose, nothing is merged on a guess — the result carries the identity_ambiguous exception for a person to resolve, and neither existing row is changed or transferred",
      // Lane FX-B (review P3-5): EXACT — `>= 2` passed whether or not a THIRD Lou was created. Measured: the workflow lands the
      // person as ONE new contact beside the two it could not choose between (lane RF's policy; the reviewer dropped it as
      // unconfirmed, "do not act"), flagged identity_ambiguous. So: exactly three Lou rows — the two originals by id plus exactly
      // the contact the result names — and a re-run replays, never a fourth.
      lou.exceptions.includes("identity_ambiguous") && !!lou.contactId && contacts().filter((c) => c.email === "lou@example.test").length === 3
      && contacts().filter((c) => c.email === "lou@example.test").map((c) => String(c.id)).sort().join() === ["00000000-0000-4000-8000-0000000d8003", "00000000-0000-4000-8000-0000000d8004", String(lou.contactId)].sort().join()
      && contacts().filter((c) => ["00000000-0000-4000-8000-0000000d8003", "00000000-0000-4000-8000-0000000d8004"].includes(String(c.id))).every((c) => (c.contact_type ?? null) === null && c.agent_id === AGENT_A), { lou, rows: contacts().filter((c) => c.email === "lou@example.test") })
    const louAgain = await say("rp-lou", "buyer")
    check("AMBIGUOUS, EXACT (P3-5): the same partner said again REPLAYS the first landing — still exactly three Lou rows, the same contact",
      louAgain.ok && louAgain.contactId === lou.contactId && contacts().filter((c) => c.email === "lou@example.test").length === 3, { louAgain })
    check("POSITIVE CONTROL (P3-5): the exact count catches a planted fourth Lou that `>= 2` would have waved through",
      [...contacts(), { email: "lou@example.test" }].filter((c) => c.email === "lou@example.test").length !== 3 && [...contacts(), { email: "lou@example.test" }].filter((c) => c.email === "lou@example.test").length >= 2)
    const pro = await say("rp-pro", "buyer")
    check("A PROFESSIONAL partner (reciprocal mortgage broker) is NOT promoted by this path — refused, no contact, still active",
      !pro.ok && pro.refused === "not_sphere" && !contacts().some((c) => c.email === "pat@lend.test") && partnerRow("rp-pro").active === true, pro)
    const proInf = await say("rp-pro-informal", "buyer")
    check("DEFECT CLOSED (lane FX-B): a professional with agreement 'informal' (no standing arrangement) is NOT sphere — refused not_sphere, no contact, still active",
      !proInf.ok && proInf.refused === "not_sphere" && !contacts().some((c) => c.email === "iris@inspect.test") && partnerRow("rp-pro-informal").active === true && /sphere-of-influence/.test(String(proInf.reason)), proInf)
    const bad = await say("rp-kim", "lifetime_customer"), cross = await say("rp-beta", "buyer")
    check("NEGATIVE: a stated type that is not buy / sell / both (lifetime_customer) is refused; another tenant's partner is 'not found' (nothing of it echoed)",
      !bad.ok && bad.refused === "bad_intent" && !cross.ok && cross.refused === "partner_not_found" && partnerRow("rp-beta").active === true, { bad, cross })
    G.__SP.staff = STAFF_A
    const act = await quiet(() => actions.recordSpherePartnerIntentAction({ partnerId: "rp-beta2", intent: "buyer" }))
    check("the staff action takes the tenant from the SESSION: tenant A's seat naming tenant B's partner is refused, B's partner untouched", !act.success && /not in this brokerage/.test(String(act.error)) && partnerRow("rp-beta2").active === true, act)
    check("POSITIVE CONTROL: the dedupe check would see a duplicate (a planted second Fay row is counted)", (() => { const n = [...contacts(), { email: "fay@example.test" }].filter((c) => c.email === "fay@example.test").length; return n === 2 })())
  }

  console.log("\n[L · whose partners — a sphere partner within its keeping agent; a professional one per brokerage (finding B)]")
  {
    const rr = await import("../lib/referrals/referral-record")
    const svc = sp2World()
    const file = (agentId: string, agreementType: string | null, partnerType = "other", who = { f: "Dee", l: "Dual", e: "dee@example.test" }) =>
      rr.fileRelationshipPartner(svc as never, { brokerageId: A, agentId, firstName: who.f, lastName: who.l, email: who.e, phone: null, partnerType, agreementType, notes: null })
    // Lane FX-B: the sphere is the KIND (partner_type 'sphere'), so a sphere filing names it.
    const a1 = await file(AGENT_A, "informal", "sphere"), b1 = await file(AGENT_A2, "informal", "sphere")
    check("DRIVEN: A's friend and B's SAME friend are TWO partner rows (a sphere is personal), each kept by its own agent",
      a1.action === "filed" && b1.action === "filed" && a1.partnerId !== b1.partnerId && rows(svc, "referral_partners").filter((p) => p.email === "dee@example.test").length === 2, { a1, b1 })
    const a2 = await file(AGENT_A, "informal", "sphere")
    check("POSITIVE CONTROL: the SAME agent filing the same friend again finds their own row (existing) — the finder still matches within the agent", a2.action === "existing" && a2.partnerId === a1.partnerId, a2)
    const insp = { f: "Ian", l: "Inspect", e: "ian@inspect.test" }
    const i1 = await file(AGENT_A, null, "home_inspector", insp), i2 = await file(AGENT_A2, null, "home_inspector", insp)
    check("DRIVEN: the same inspector scanned by A and by B is ONE row (the brokerage's bench) — B's filing finds A's",
      i1.action === "filed" && i2.action === "existing" && i2.partnerId === i1.partnerId && rows(svc, "referral_partners").filter((p) => p.email === "ian@inspect.test").length === 1, { i1, i2 })
    const x = await file(AGENT_A, null, "contractor")
    check("a professional filing never matches anyone's SPHERE row (A's friend filed as a contractor is a bench row of its own)", x.action === "filed" && x.partnerId !== a1.partnerId, x)
    const inf = { f: "Ina", l: "Informal", e: "ina@inspect.test" }
    const n1 = await file(AGENT_A, "informal", "home_inspector", inf), n2 = await file(AGENT_A2, "informal", "home_inspector", inf)
    check("DEFECT CLOSED (lane FX-B): an inspector with agreement 'informal' filed by A and by B is ONE bench row (the agreement is not the kind) — never two per-agent 'sphere' rows",
      n1.action === "filed" && n2.action === "existing" && n2.partnerId === n1.partnerId && rows(svc, "referral_partners").filter((p) => p.email === "ina@inspect.test").length === 1, { n1, n2 })
  }

  console.log("\n[M · THE SPHERE KIND SWITCH (lane FX-B — owner: \"Add sphere type\", m1591 applied live): partner_type 'sphere' is the kind; 'informal' means only \"no standing arrangement\"]")
  console.log("  · denominator: live referral_partners rows to move = 0 (read-only SELECT on hrvaqgvukzxfskkcrwbt, 2026-12-22: 0 partners, 0 'sphere', 0 'informal') — no backfill")
  {
    check("PURE: isSpherePartner admits exactly partner_type 'sphere' (SPHERE_PARTNER_TYPE)", ct.SPHERE_PARTNER_TYPE === "sphere" && ct.isSpherePartner({ partner_type: "sphere" }) && ct.isSpherePartner({ partner_type: " sphere " }))
    check("PURE NEGATIVE: the OLD marker is not the kind — 'other' / 'real_estate_agent' / 'home_inspector' with agreement 'informal' are NOT sphere; a missing row or type fails closed",
      [{ partner_type: "other", agreement_type: "informal" }, { partner_type: "real_estate_agent", agreement_type: "informal" }, { partner_type: "home_inspector", agreement_type: "informal" }, { partner_type: null }, {}].every((r) => !ct.isSpherePartner(r as never))
      && !ct.isSpherePartner(null) && !ct.isSpherePartner(undefined))
    const vocabM = await import("../lib/referrals/partner-vocabulary")
    const { VENDOR_CATEGORIES: VC } = await import("../lib/kernel/vendor-categories")
    check("VOCABULARY: the partner picker offers { sphere: 'Sphere of influence — friend, family or neighbor' } and it is storable",
      vocabM.REFERRAL_PARTNER_TYPES.some((t) => t.value === "sphere" && t.label === "Sphere of influence — friend, family or neighbor") && vocabM.isReferralPartnerType("sphere"))
    const cardTypes = [...VC.map((c) => vocabM.partnerTypeForCardProfession({ vendorCategory: c })), vocabM.partnerTypeForCardProfession({ realEstateAgent: true }), vocabM.partnerTypeForCardProfession({}), vocabM.partnerTypeForCardProfession({ vendorCategory: "sphere" })]
    check(`partnerTypeForCardProfession NEVER returns the sphere kind (a card's profession is professional) — over ${VC.length} vendor categories + agent + none + the literal 'sphere'`,
      cardTypes.length === VC.length + 3 && !cardTypes.some((t) => ct.isSpherePartner({ partner_type: t })))
    check("POSITIVE CONTROL: the same predicate catches a planted map that returns 'sphere'", [() => "sphere"].some((f) => ct.isSpherePartner({ partner_type: f() })))
    check("a sphere partner is offered ONLY 'informal' (no standing arrangement); a professional the whole agreement vocabulary; no vendor category for a sphere partner",
      vocabM.agreementTypesForPartnerType("sphere").map((a) => a.value).join() === "informal" && vocabM.agreementTypesForPartnerType("attorney").length === vocabM.REFERRAL_AGREEMENT_TYPES.length
      && vocabM.vendorCategoriesForPartnerType("sphere").length === 0)
    const refuse = vocabM.spherePartnerMoneyRefusal
    check("PURE: a sphere partner carrying a flat fee, ANY split (even 0), or a 'paid' / 'reciprocal' / 'one_way' agreement is refused IN WORDS",
      [{ referralFeeFlat: 250 }, { commissionSplitPercentage: 0 }, { commissionSplitPercentage: 25 }, { agreementType: "paid" }, { agreementType: "reciprocal" }, { agreementType: "one_way" }]
        .every((x) => /sphere-of-influence partner/.test(String(refuse({ partnerType: "sphere", ...x })))))
    check("PURE NEGATIVE: a sphere partner with no money and agreement 'informal' or none passes; a PROFESSIONAL with a fee is not this rule's (RESPA's gate decides it)",
      refuse({ partnerType: "sphere", agreementType: "informal" }) === null && refuse({ partnerType: "sphere", agreementType: null, referralFeeFlat: null }) === null
      && refuse({ partnerType: "real_estate_agent", agreementType: "paid", referralFeeFlat: 500 }) === null)

    const PF = { feeOther: "00000000-0000-4000-8000-0000000da001", plain: "00000000-0000-4000-8000-0000000da002", sph: "00000000-0000-4000-8000-0000000da003" }
    const svc = sp2World({ referral_partners: [
      { id: PF.feeOther, brokerage_id: A, agent_id: AGENT_A, partner_name: "Fee Other", partner_type: "other", agreement_type: "one_way", referral_fee_flat: 300, commission_split_percentage: null, active: true, notes: null },
      { id: PF.plain, brokerage_id: A, agent_id: AGENT_A, partner_name: "Plain Pal", partner_type: "other", agreement_type: null, referral_fee_flat: null, commission_split_percentage: null, active: true, notes: null },
      { id: PF.sph, brokerage_id: A, agent_id: AGENT_A, partner_name: "Sia Sphere", partner_type: "sphere", agreement_type: "informal", referral_fee_flat: null, commission_split_percentage: null, active: true, notes: null },
    ] })
    ;(svc as any).auth = { getUser: async () => ({ data: { user: { id: "u-a1" } }, error: null }) }
    G.__SP.svc = svc; G.__SP.staff = { ...STAFF_A, userType: "agent" }
    const n0 = rows(svc, "referral_partners").length
    const c1 = await quiet(() => caught(actions.createPartner({ partnerName: "Fee Friend", partnerType: "sphere", agreementType: "informal", referralFeeFlat: 250 })))
    const c2 = await quiet(() => caught(actions.createPartner({ partnerName: "Paid Friend", partnerType: "sphere", agreementType: "paid" })))
    const c3 = await quiet(() => caught(actions.createPartner({ partnerName: "Split Friend", partnerType: "sphere", agreementType: "informal", commissionSplitPercentage: 10 })))
    check("DRIVEN NEGATIVE (createPartner): a sphere partner with a fee, a 'paid' agreement, or a split is refused IN WORDS before any write — nothing inserted",
      !c1.ok && !c2.ok && !c3.ok && [c1, c2, c3].every((c) => /sphere-of-influence partner/.test(String(c.e?.message))) && rows(svc, "referral_partners").length === n0, { c1: c1.e?.message, c2: c2.e?.message, c3: c3.e?.message })
    const c4 = await quiet(() => caught(actions.createPartner({ partnerName: "Good Friend", partnerType: "sphere", agreementType: "informal" })))
    const good = rows(svc, "referral_partners").find((p) => p.partner_name === "Good Friend")
    check("DRIVEN POSITIVE (createPartner): a sphere partner with no money is filed — partner_type 'sphere', agreement 'informal', no split, no fee",
      c4.ok && ct.isSpherePartner(good) && good?.agreement_type === "informal" && (good?.referral_fee_flat ?? null) === null && (good?.commission_split_percentage ?? null) === null, { e: c4.e?.message, good })
    const u1 = await quiet(() => caught(actions.updatePartner({ partnerId: PF.feeOther, partnerType: "sphere" })))
    const u2 = await quiet(() => caught(actions.updatePartner({ partnerId: PF.sph, agreementType: "reciprocal" })))
    check("DRIVEN NEGATIVE (updatePartner): retyping a partner that carries a fee INTO the sphere, and giving a sphere partner a standing agreement, are refused in words — rows unchanged",
      !u1.ok && !u2.ok && /sphere-of-influence partner/.test(String(u1.e?.message)) && /sphere-of-influence partner/.test(String(u2.e?.message))
      && rows(svc, "referral_partners").find((p) => p.id === PF.feeOther)!.partner_type === "other" && rows(svc, "referral_partners").find((p) => p.id === PF.sph)!.agreement_type === "informal", { u1: u1.e?.message, u2: u2.e?.message })
    const u3 = await quiet(() => caught(actions.updatePartner({ partnerId: PF.plain, partnerType: "sphere" })))
    check("POSITIVE CONTROL (updatePartner): a fee-free partner retyped into the sphere IS updated (the gate refuses money, not the kind)",
      u3.ok && ct.isSpherePartner(rows(svc, "referral_partners").find((p) => p.id === PF.plain)), u3.e?.message)
    const rr = await import("../lib/referrals/referral-record")
    const nIns = rows(svc, "referral_partners").length
    const back = await caught(rr.insertReferralPartner(svc as never, { brokerageId: A, agentId: AGENT_A, partnerName: "Backstop Friend", partnerType: "sphere", agreementType: "informal", referralFeeFlat: 100 }))
    check("BACKSTOP: THE ONE partner insert (insertReferralPartner) refuses a sphere row with a fee in words — the capture / card / dialog all pass through it",
      !back.ok && /sphere-of-influence partner/.test(String(back.e?.message)) && rows(svc, "referral_partners").length === nIns, back.e?.message)
    const pv = await quiet(() => actions.promotePartnerToVendor({ partnerId: PF.sph }))
    check("a sphere partner is never promoted to a vendor (not a business) — refused in words, no vendors row", !pv.success && /not a business/.test(String(pv.error)) && rows(svc, "vendors").length === 0, pv)
    G.__SP.staff = STAFF_A

    // CENSUS: no product file reads agreement 'informal' as the sphere marker; the deleted constant has no code reference.
    const MARKER_READS = [
      /["']agreement_type["']\s*,\s*["']informal["']/,
      /agreement_type\s*[!=]==?\s*["']informal["']/,
      /agreement_type\.(?:eq|neq)\.informal\b/,
      /\bSPHERE_PARTNER_AGREEMENT_TYPE\b/,
    ]
    const fx = [...walk("lib"), ...walk("app")]
    const markerHits = fx.filter((f) => { const c = code(f); return MARKER_READS.some((re) => re.test(c)) })
    check("POSITIVE CONTROL: the marker-read finder catches each planted shape (.eq, ===, an .or() string, the old constant)",
      MARKER_READS.every((re, i) => re.test(['q.eq("agreement_type", "informal")', 'if (p.agreement_type === "informal")', 'q.or(`agreement_type.is.null,agreement_type.neq.informal`)', "x === SPHERE_PARTNER_AGREEMENT_TYPE"][i])))
    check("POSITIVE CONTROL: the tombstone naming the deleted constant is in the RAW source and NOT in the stripped source (a tombstone is not a call site)",
      read("lib/contact-types.ts").includes("SPHERE_PARTNER_AGREEMENT_TYPE") && !/\bSPHERE_PARTNER_AGREEMENT_TYPE\b/.test(code("lib/contact-types.ts")))
    check(`no product file reads agreement 'informal' as the sphere marker, and none names the deleted constant (of ${fx.length} lib/ + app/ files, comment-stripped)`, markerHits.length === 0, markerHits)
    const KIND_READERS: Array<[string, RegExp]> = [
      // Pin MOVED (lane FX-C): the inbound recogniser's branch (opts.anySphere — the tenant's sphere partners, still THE kind) now
      // sits between the per-agent read and the bench read; the rule is unchanged — every branch asks partner_type.
      ["lib/referrals/referral-record.ts", /\.eq\("partner_type", SPHERE_PARTNER_TYPE\)\.eq\("agent_id", opts\.sphereOf\)\s*:\s*opts\.anySphere\s*\?\s*q\.eq\("partner_type", SPHERE_PARTNER_TYPE\)[\s\S]{0,80}?:\s*q\.neq\("partner_type", SPHERE_PARTNER_TYPE\)/],
      ["lib/referrals/referral-record.ts", /sphereOf: isSpherePartner\(\{ partner_type: p\.partnerType \}\)/],
      ["lib/referrals/referral-record.ts", /if \(!isSpherePartner\(partner\)\) \{\s*return \{ \.\.\.out, refused: "not_sphere"/],
      ["lib/sphere/next-best-actions.ts", /\.eq\("active", true\)\.eq\("partner_type", SPHERE_PARTNER_TYPE\)/],
      ["app/dashboard/agent/referrals/page.tsx", /\{isSpherePartner\(activePartner\) && \(/],
      ["app/actions/business-card/business-card-actions.ts", /partnerType: sphereCard \? SPHERE_PARTNER_TYPE : partnerTypeForCardProfession\(/],
      ["lib/contact-pipeline/contact-capture.ts", /partnerType: sphereRule\.partner\.partnerType \?\? 'other'/],
    ]
    const missing = KIND_READERS.filter(([f, re]) => !re.test(code(f))).map(([f]) => f)
    check(`CENSUS: every sphere reader / writer the spec names asks THE kind (${KIND_READERS.length} sites: per-agent dedupe, filing, stated intent, the Sphere Manager list, the partner card, the business card, the capture)`, missing.length === 0, missing)
    const refPg = code("app/dashboard/agent/referrals/page.tsx")
    check("CENSUS: the Add Partner form offers NO agreement, date, split or fee for a sphere partner and sends none",
      /const pSphere = isSpherePartner\(\{ partner_type: pType \}\)/.test(refPg) && /agreementType: pSphere \? SPHERE_PARTNER_WRITTEN_AGREEMENT : pAgreement/.test(refPg)
      && /commissionSplitPercentage: !pSphere && pSplit/.test(refPg) && /referralFeeFlat: !pSphere && pFlat/.test(refPg) && /\{!pSphere && \(<>/.test(refPg) && /agreementTypesForPartnerType\(pType\)\.map/.test(refPg))
  }

  console.log("\n[N · INDEPENDENT REVIEW P2-1..P2-3 (lane FX-B) — each case written failing first, then fixed]")
  {
    const rr = await import("../lib/referrals/referral-record")
    const PN = { fee: "00000000-0000-4000-8000-0000000db001", feeB: "00000000-0000-4000-8000-0000000db002", clean: "00000000-0000-4000-8000-0000000db003", cleanB: "00000000-0000-4000-8000-0000000db004",
      sph: "00000000-0000-4000-8000-0000000db005", insp: "00000000-0000-4000-8000-0000000db006", agentP: "00000000-0000-4000-8000-0000000db007", feeC: "00000000-0000-4000-8000-0000000db008", orphan: "00000000-0000-4000-8000-0000000db009" }
    const mk = () => sp2World({
      user_role_assignments: [],
      referral_partners: [
        { id: PN.fee, brokerage_id: A, agent_id: AGENT_A, partner_name: "Fee Other", partner_type: "other", agreement_type: "one_way", referral_fee_flat: 300, commission_split_percentage: null, email: "fee@x.test", active: true, vendor_id: null, notes: null },
        { id: PN.feeB, brokerage_id: A, agent_id: AGENT_A, partner_name: "Fee Other Two", partner_type: "other", agreement_type: "one_way", referral_fee_flat: null, commission_split_percentage: 20, email: "fee2@x.test", active: true, vendor_id: null, notes: null },
        { id: PN.feeC, brokerage_id: A, agent_id: AGENT_A, partner_name: "Fee Other Three", partner_type: "other", agreement_type: "one_way", referral_fee_flat: 150, commission_split_percentage: null, email: "fee3@x.test", active: true, vendor_id: null, notes: null },
        { id: PN.clean, brokerage_id: A, agent_id: AGENT_A, partner_name: "Clean Other", partner_type: "other", agreement_type: null, referral_fee_flat: null, commission_split_percentage: null, email: "clean@x.test", active: true, vendor_id: null, notes: null },
        { id: PN.cleanB, brokerage_id: A, agent_id: AGENT_A, partner_name: "Clean Other Two", partner_type: "other", agreement_type: null, referral_fee_flat: null, commission_split_percentage: null, email: "clean2@x.test", active: true, vendor_id: null, notes: null },
        { id: PN.sph, brokerage_id: A, agent_id: AGENT_A, partner_name: "Sal Sphere", partner_type: "sphere", agreement_type: "informal", email: "sal@example.test", phone: null, active: true, vendor_id: null, notes: null },
        { id: PN.insp, brokerage_id: A, agent_id: AGENT_A, partner_name: "Ike Inspect", company_name: "Ike Inspections", partner_type: "home_inspector", agreement_type: null, email: "ike@inspect.test", active: true, vendor_id: null, notes: null },
        { id: PN.agentP, brokerage_id: A, agent_id: AGENT_A, partner_name: "Ada Agent", company_name: "Other Realty", partner_type: "real_estate_agent", agreement_type: null, email: "ada@other.test", active: true, vendor_id: null, user_id: null, notes: null },
        { id: PN.orphan, brokerage_id: A, agent_id: AGENT_AX, partner_name: "Orla Orphan", partner_type: "sphere", agreement_type: "informal", email: "orla@example.test", phone: null, active: true, vendor_id: null, notes: null },
      ],
    })
    // ── P2-1 — the RESPA fee check on the retype and on the promotion ────────────────────────────────────────────────────
    {
      const svc = mk()
      G.__SP.svc = svc; G.__SP.staff = { ...STAFF_A, userType: "agent" }
      const before = JSON.stringify(rows(svc, "referral_partners").find((p) => p.id === PN.fee))
      const u = await quiet(() => caught(actions.updatePartner({ partnerId: PN.fee, partnerType: "title_company" })))
      const blocks = () => rows(svc, "compliance_events").filter((e) => JSON.stringify(e).includes("RESPA_VIOLATION_SETTLEMENT_REFERRAL"))
      check("P2-1 NEGATIVE (updatePartner): retyping an 'other' partner that CARRIES a flat referral fee into a title company is REFUSED with the RESPA notice — the row unchanged, the block on the compliance ledger",
        !u.ok && /RESPA/.test(String(u.e?.message)) && JSON.stringify(rows(svc, "referral_partners").find((p) => p.id === PN.fee)) === before && blocks().length >= 1, { e: u.e?.message, blocks: blocks().length })
      const nV = rows(svc, "vendors").length
      const pr = await quiet(() => actions.promotePartnerToVendor({ partnerId: PN.feeB, category: "appraiser" }))
      check("P2-1 NEGATIVE (promotePartnerToVendor): promoting a partner that carries a commission split onto an APPRAISER vendor is REFUSED with the RESPA notice — no vendors row, no link",
        !pr.success && /RESPA/.test(String(pr.error)) && rows(svc, "vendors").length === nV && rows(svc, "referral_partners").find((p) => p.id === PN.feeB)!.vendor_id === null, pr)
      const pr2 = await quiet(() => actions.promotePartnerToVendor({ partnerId: PN.feeC, category: "surveyor" }))
      check("P2-1 NEGATIVE: …and a flat fee onto a SURVEYOR vendor, the same", !pr2.success && /RESPA/.test(String(pr2.error)) && rows(svc, "vendors").length === nV, pr2)
      const u2 = await quiet(() => caught(actions.updatePartner({ partnerId: PN.clean, partnerType: "title_company" })))
      const pr3 = await quiet(() => actions.promotePartnerToVendor({ partnerId: PN.cleanB, category: "appraiser" }))
      check("P2-1 POSITIVE CONTROL: the SAME retype and the SAME promotion of a partner carrying NO fee go through (the gate refuses the fee, not the type)",
        u2.ok && rows(svc, "referral_partners").find((p) => p.id === PN.clean)!.partner_type === "title_company" && pr3.success && rows(svc, "vendors").some((v) => v.id === pr3.vendorId && v.category === "appraiser"), { u2: u2.e?.message, pr3 })
      const u3 = await quiet(() => caught(actions.updatePartner({ partnerId: PN.feeC, partnerType: "contractor" })))
      check("P2-1 CONTROL: a fee-carrying partner retyped to a NON-settlement type (contractor) is allowed — RESPA §8 is the settlement-service rule", u3.ok && rows(svc, "referral_partners").find((p) => p.id === PN.feeC)!.partner_type === "contractor", u3.e?.message)
    }
    // ── P2-2 — business-outcome refusals do not burn the ledger's failure cap ───────────────────────────────────────────
    {
      const svc = mk()
      // The live column DEFAULT (read 2026-12-22: agent_action_ledger.attempts default 1, NOT NULL) — memSupabase applies no
      // defaults, so the ledger's re-claim (`.eq("attempts", n)`) is driven against the value the database would hold.
      const from0 = svc.from.bind(svc)
      ;(svc as any).from = (t: string) => { const b: any = from0(t); if (t === "agent_action_ledger") { const ins = b.insert.bind(b); b.insert = (p: any, o?: any) => ins(Array.isArray(p) ? p.map((r: any) => ({ attempts: 1, ...r })) : { attempts: 1, ...p }, o) } return b }
      G.__SP.svc = svc
      const say = () => quiet(() => rr.recordSpherePartnerIntent(svc as never, { brokerageId: A, partnerId: PN.orphan, intent: "buyer", enteredByUserId: "u-a1", inquiryChannel: null }, { captureEffects: { notify: (async () => {}) as never, enrich: async () => {} } } as never))
      const tries = [] as Array<Awaited<ReturnType<typeof say>>>
      for (let i = 0; i < 4; i++) tries.push(await say())
      const led = rows(svc, "agent_action_ledger").filter((r) => r.action === "referral.sphere_intent.record")
      check("P2-2: FOUR attempts with the keeping agent's seat inactive are each the inactive_seat exception (never loop_stopped) — the ledger row settles 'skipped' (a business outcome, not a failure)",
        tries.every((t) => !t.ok && t.refused === "inactive_seat") && led.length === 1 && led[0].status === "skipped" && led[0].outcome !== "loop_stopped", { refused: tries.map((t) => t.refused), led: led.map((r) => [r.status, r.outcome, r.attempts]) })
      // Lane FX-C: each of the four landed the person as a BROKERAGE lead — the SAME lead every time (THE verdict reuses it).
      const orlaLeads = rows(svc, "leads").filter((l) => l.email === "orla@example.test")
      check("FX-C — the four inactive-seat attempts land ONE brokerage lead (agent_id null), reused every time — no second lead for one person",
        orlaLeads.length === 1 && (orlaLeads[0].agent_id ?? null) === null && tries.every((t) => t.brokerageLeadId === orlaLeads[0].id), { leads: orlaLeads, ids: tries.map((t) => t.brokerageLeadId) })
      const seat = rows(svc, "agents").find((a) => a.id === AGENT_AX)!
      seat.is_active = true; seat.status = "active"
      const after = await say()
      check("P2-2 POSITIVE: the SAME partner after the seat is reactivated SUCCEEDS — a contact of the keeping agent, the partner closed out, the ledger executed",
        after.ok && !!after.contactId && rows(svc, "contacts").find((c) => c.id === after.contactId)?.agent_id === AGENT_AX && rows(svc, "referral_partners").find((p) => p.id === PN.orphan)!.active === false
        && rows(svc, "agent_action_ledger").filter((r) => r.action === "referral.sphere_intent.record")[0]?.status === "executed", { after, led: rows(svc, "agent_action_ledger").filter((r) => r.action === "referral.sphere_intent.record") })
      check("FX-C — …and the brokerage lead the inactive seat produced is promoted onto that contact exactly once (the open-lead close)",
        after.leadsClosed.length === 1 && after.leadsClosed[0] === orlaLeads[0]?.id && rows(svc, "leads").find((l) => l.id === orlaLeads[0]?.id)?.contact_id === after.contactId, { closed: after.leadsClosed })
      check("P2-2 POSITIVE CONTROL: a real FAILURE still counts toward the cap — the ledger's own rule is unchanged (a 'failed' row at the cap is refused loop_stopped)",
        /LEDGER_FAILURE_LOOP_CAP = 3/.test(code("lib/kernel/action-ledger.ts")) && /entry\.status === "failed" && \(entry\.attempts \?\? 1\) >= LEDGER_FAILURE_LOOP_CAP/.test(code("lib/kernel/action-ledger.ts")))
    }
    // ── P2-3 — the keeping agent or a tenant admin, before the service client acts ──────────────────────────────────────
    {
      const svc = mk()
      G.__SP.svc = svc
      const STAFF_A2 = { isAuthenticated: true, userId: "u-a2", agentId: AGENT_A2, brokerageId: A, userType: "agent" }
      G.__SP.staff = STAFF_A2
      const snap = () => JSON.stringify({ c: rows(svc, "contacts").length, v: rows(svc, "vendors").length, rr: rows(svc, "raw_recruit_prospects").length, r: rows(svc, "recruits").length, l: rows(svc, "agent_action_ledger").length, p: rows(svc, "referral_partners").map((p) => [p.id, p.active, p.vendor_id]) })
      const s0 = snap()
      const i1 = await quiet(() => actions.recordSpherePartnerIntentAction({ partnerId: PN.sph, intent: "buyer" }))
      const i2 = await quiet(() => actions.promotePartnerToVendor({ partnerId: PN.insp }))
      const i3 = await quiet(() => actions.addPartnerToRecruiting({ partnerId: PN.agentP }))
      check("P2-3 NEGATIVE: agent B (a staff seat in the SAME tenant, not an admin) acting on agent A's sphere partner / bench inspector / agent partner is REFUSED in words — nothing written (no contact, vendor, intake, recruit, ledger row)",
        !i1.success && !i2.success && !i3.success && [i1, i2, i3].every((r) => /keeps this partner|brokerage admin/.test(String(r.error))) && snap() === s0, { i1, i2, i3 })
      G.__SP.staff = { ...STAFF_A2, userType: "broker" }
      const i4 = await quiet(() => actions.promotePartnerToVendor({ partnerId: PN.insp }))
      check("P2-3 POSITIVE: the same seat as a TENANT ADMIN (user_type broker — TENANT_ADMIN_USER_TYPES) may act", i4.success && rows(svc, "vendors").some((v) => v.id === i4.vendorId), i4)
      G.__SP.staff = STAFF_A2
      ;(svc.tables.user_role_assignments as Row[]).push({ id: "ura-1", user_id: "u-a2", role: "admin", brokerage_id: A } as Row)
      const i5 = await quiet(() => actions.addPartnerToRecruiting({ partnerId: PN.agentP }))
      check("P2-3 POSITIVE: …and so may an agent holding an admin GRANT on this tenant (the grant half of the tenant-admin rule)", i5.success && !!i5.recruitId, i5)
      ;(svc.tables.user_role_assignments as Row[]).length = 0
      G.__SP.staff = { ...STAFF_A, userType: "agent" }
      const i6 = await quiet(() => actions.recordSpherePartnerIntentAction({ partnerId: PN.sph, intent: "buyer" }))
      check("P2-3 POSITIVE CONTROL: the KEEPING agent records their own sphere partner's intent", i6.success && !!i6.contactId, i6)
      G.__SP.staff = STAFF_A
    }
  }

  console.log("\n[O · P3-4 (lane FX-B) — the Jobs page reads sphere partners / actions on the service client only behind a staff seat]")
  {
    // The page is a server component (redirect, JSX) — held by its stripped source: the SESSION's staff seat (getStaffAgentContext)
    // decides the tenant and the agent BEFORE either service-client read, an agent-less seat is admitted only as a tenant admin
    // (resolveTenantAdmin), and no tenant or agent is read from a users / agents row the page fetched itself.
    const jobsRule = (src: string): boolean => {
      const gate = src.indexOf("await getStaffAgentContext()")
      const reads = [src.indexOf("rankSphereActions(createServiceClient()"), src.indexOf("listSpherePartners(createServiceClient()")]
      return gate >= 0 && reads.every((i) => i > gate) && /resolveTenantAdmin\(/.test(src)
        && /brokerageId: sphereScope\.brokerageId/.test(src) && !/profile\?\.brokerage_id/.test(src) && !/from\("agents"\)\.select\("id"\)\.eq\("user_id", user\.id\)/.test(src)
    }
    const jobs = code("app/dashboard/jobs/page.tsx")
    check("P3-4: the Jobs page's two sphere reads run behind the session's staff seat (getStaffAgentContext), an agent-less seat only as a tenant admin — never on a tenant / agent the page read for itself", jobsRule(jobs))
    check("P3-4 POSITIVE CONTROL: the rule rejects the old page (tenant from users.brokerage_id, agent from an agents read, no seat gate)",
      !jobsRule('const { data: profile } = await supabase.from("users").select("brokerage_id")\nconst { data: agentRow } = await supabase.from("agents").select("id").eq("user_id", user.id).maybeSingle()\nawait rankSphereActions(createServiceClient(), { brokerageId: profile?.brokerage_id })\nawait listSpherePartners(createServiceClient(), {})'))
  }

  console.log("\n[P · lane FX-C — owner ruling 4, \"Link and flag owner\": a card scan of an OPEN brokerage lead (driven through the card door)]")
  {
    const L = { handed: "00000000-0000-4000-8000-0000000de001", desk: "00000000-0000-4000-8000-0000000de002", amb: "00000000-0000-4000-8000-0000000de003", closed: "00000000-0000-4000-8000-0000000de004" }
    const AGENT_OWN = "00000000-0000-4000-8000-0000000d0a02", AGENT_CAL = "00000000-0000-4000-8000-0000000d0a03"
    const SC = { s1: "00000000-0000-4000-8000-0000000dce01", s2: "00000000-0000-4000-8000-0000000dce02", s3: "00000000-0000-4000-8000-0000000dce03", s4: "00000000-0000-4000-8000-0000000dce04", s5: "00000000-0000-4000-8000-0000000dce05", s6: "00000000-0000-4000-8000-0000000dce06", s7: "00000000-0000-4000-8000-0000000dce07" }
    const scanRow = (id: string, agent: string) => ({ id, brokerage_id: A, agent_id: agent, contact_id: null, review_status: "pending", extracted_data: {}, subject_notes: null, card_subject_type: "sphere", classified_by: "picker", routed_entity_type: null })
    const lead = (id: string, o: Record<string, unknown>) => ({ id, brokerage_id: A, contact_id: null, is_active: true, status: "new", agent_id: null, handed_to_agent_at: null, tags: [], ...o })
    const svc = world({
      agents: [
        { id: AGENT_A, brokerage_id: A, user_id: "u-a1", is_active: true, status: "active", created_at: "2026-01-01T00:00:00Z" },
        { id: AGENT_OWN, brokerage_id: A, user_id: "u-own", is_active: true, status: "active", created_at: "2026-01-01T00:00:00Z" },
        { id: AGENT_CAL, brokerage_id: A, user_id: "u-cal", is_active: true, status: "active", created_at: "2026-01-01T00:00:00Z" },
        { id: AGENT_B, brokerage_id: B, user_id: "u-b1", is_active: true, status: "active", created_at: "2026-01-01T00:00:00Z" },
      ],
      users: [
        { id: "u-a1", brokerage_id: A, user_type: "agent", first_name: "Ann", last_name: "Agent", created_at: "2026-01-01T00:00:00Z" },
        { id: "u-own", brokerage_id: A, user_type: "agent", first_name: "Owen", last_name: "Owner", created_at: "2026-01-01T00:00:00Z" },
        { id: "u-cal", brokerage_id: A, user_type: "agent", first_name: "Cal", last_name: "Colleague", created_at: "2026-01-01T00:00:00Z" },
        { id: "u-desk", brokerage_id: A, user_type: "broker", first_name: "Dee", last_name: "Desk", created_at: "2025-01-01T00:00:00Z" },
        { id: "u-b1", brokerage_id: B, user_type: "agent", first_name: "Bea", last_name: "Broker", created_at: "2026-01-01T00:00:00Z" },
      ],
      leads: [
        lead(L.handed, { first_name: "Lena", last_name: "Lead", email: "lena.lead@example.test", agent_id: AGENT_OWN, handed_to_agent_at: "2026-12-01T00:00:00Z", lead_type: "buyer", motivation_type: "buyer" }),
        lead(L.desk, { first_name: "Otto", last_name: "Open", email: "otto.open@example.test", agent_id: AGENT_A }),
        lead(L.amb, { first_name: "Sam", last_name: "Smith", email: "shared.box@example.test" }),
        lead(L.closed, { first_name: "Ida", last_name: "Inactive", email: "ida.inactive@example.test", is_active: false }),
      ],
      business_card_scans: [scanRow(SC.s1, AGENT_A), scanRow(SC.s2, AGENT_A), scanRow(SC.s3, AGENT_CAL), scanRow(SC.s4, AGENT_A), scanRow(SC.s5, AGENT_A), scanRow(SC.s6, AGENT_A), scanRow(SC.s7, AGENT_A)],
      sequence_enrollments: [{ id: "00000000-0000-4000-8000-0000000de0e1", brokerage_id: A, lead_id: L.handed, status: "active", current_step: 2, next_send_at: "2026-12-30T15:00:00Z" }],
      vendors: [], recruits: [], referrals: [],
    })
    G.__SP.svc = svc
    const asScanner = (userId: string, agentId: string) => { G.__SP.auth = { ok: true, userId, brokerageId: A, agentId } }
    const { confirmBusinessCardScan } = await import("../app/actions/business-card/business-card-actions")
    const scanCard = (scanId: string, fields: Record<string, string>, notes: string | null = null) => quiet(() => caught(confirmBusinessCardScan({ scanId, subjectType: "sphere" as never, fields, notes })))
    const leadsBefore = JSON.stringify(rows(svc, "leads")), enrollBefore = JSON.stringify(rows(svc, "sequence_enrollments"))
    const met = (leadId: string) => rows(svc, "activities").filter((a) => a.entity_type === "lead" && a.entity_id === leadId && a.activity_type === ct.MET_IN_PERSON_ACTIVITY_TYPE)
    const bells = (leadId: string) => rows(svc, "notifications").filter((n) => n.entity_type === "lead" && n.entity_id === leadId)
    const today = new Date().toISOString().slice(0, 10)

    asScanner("u-a1", AGENT_A)
    const r1 = await scanCard(SC.s1, { first_name: "Lena", last_name: "Lead", email: "lena.lead@example.test" }, "PRIVATE: met at golf, going through a divorce")
    const lena = rows(svc, "referral_partners").find((p) => p.email === "lena.lead@example.test")
    const res1 = (r1.v as any)?.result
    check("POSITIVE — a confident match: the partner is filed (the sphere kind, the scanner its keeper) and LINKED to the open lead by the timeline fact \"Met in person by <agent> on <date> (business card scan)\" naming the partner and the scan",
      r1.ok && !!lena && ct.isSpherePartner(lena) && met(L.handed).length === 1 && met(L.handed)[0].title === `Met in person by Ann Agent on ${today} (business card scan)`
      && (met(L.handed)[0].metadata as any)?.partner_id === lena?.id && (met(L.handed)[0].metadata as any)?.scan_id === SC.s1 && met(L.handed)[0].brokerage_id === A && met(L.handed)[0].contact_id === null, { e: r1.e?.message, met: met(L.handed), lena })
    check("…the scan and the result name the linked lead; the partner's notes name it too (no column, no migration)",
      JSON.stringify(res1?.linkedLeadIds) === JSON.stringify([L.handed]) && JSON.stringify((rows(svc, "business_card_scans").find((s) => s.id === SC.s1)?.extracted_data as any)?.linked_lead_ids) === JSON.stringify([L.handed])
      && String(lena?.notes ?? "").includes(`open lead ${L.handed}`), res1)
    const b1 = bells(L.handed)
    check("FLAG — the owner the lead was HANDED to (Owen) is flagged once, as a FACT: never the scanner's private notes, never an assignment or intent",
      b1.length === 1 && b1[0].user_id === "u-own" && b1[0].brokerage_id === A && !/golf|divorce|PRIVATE/i.test(`${b1[0].title} ${b1[0].body}`) && !/assigned to you|interested|positive intent|ready to/i.test(String(b1[0].body)), b1)
    check("NO HOLD / NO TRANSFER — the scan wrote NOTHING to the lead (not closed, converted, reassigned) and nothing to its sequence enrollment (no send schedule changed)",
      JSON.stringify(rows(svc, "leads")) === leadsBefore && JSON.stringify(rows(svc, "sequence_enrollments")) === enrollBefore && rows(svc, "contacts").length === 0)
    const rr = code("lib/referrals/referral-record.ts")
    const linkFn = rr.slice(rr.indexOf("export async function linkScannedCardToOpenLeads("), rr.indexOf("export type SphereIntentRefusal"))
    const HOLD_WRITE = /\.from\("(leads|sequence_enrollments|sequence_step_executions|campaign_sequences|drip_campaigns|campaign_enrollments)"\)\s*\.(update|insert|upsert|delete)\(/
    check("NO HOLD (census, stripped source) — the link writer never writes leads or any sequence / nurture / drip table; POSITIVE CONTROL: the finder flags such a write",
      linkFn.length > 500 && !HOLD_WRITE.test(linkFn) && HOLD_WRITE.test('.from("sequence_enrollments").update({ status: "paused" })') && HOLD_WRITE.test('.from("leads").update({ agent_id: x })'), linkFn.length)

    const r2 = await scanCard(SC.s2, { first_name: "Lena", last_name: "Lead", email: "lena.lead@example.test" })
    check("ONCE PER (lead, scanner) — the same agent scanning the same person again: the partner is found (one row), the fact recorded for the new scan, the owner NOT flagged again",
      r2.ok && rows(svc, "referral_partners").filter((p) => p.email === "lena.lead@example.test").length === 1 && met(L.handed).length === 2 && bells(L.handed).length === 1, { met: met(L.handed).length, bells: bells(L.handed).length })
    asScanner("u-cal", AGENT_CAL)
    const r3 = await scanCard(SC.s3, { first_name: "Lena", last_name: "Lead", email: "lena.lead@example.test" })
    check("POSITIVE CONTROL for the once-key — a DIFFERENT scanner (Cal) meeting the same lead flags the owner again (the key is lead + scanner, not lead alone)",
      r3.ok && bells(L.handed).length === 2 && met(L.handed).some((a) => String(a.title).startsWith("Met in person by Cal Colleague")), bells(L.handed).length)
    const again = await (await import("../lib/referrals/referral-record")).linkScannedCardToOpenLeads(svc as never, { brokerageId: A, scanId: SC.s3, scannerAgentId: AGENT_CAL, partnerId: String(rows(svc, "referral_partners").find((p) => p.agent_id === AGENT_CAL)?.id), person: { first_name: "Lena", last_name: "Lead", email: "lena.lead@example.test" } })
    check("IDEMPOTENT — the same scan re-run writes nothing new (no second fact, no second flag)", JSON.stringify(again.linked) === JSON.stringify([L.handed]) && met(L.handed).length === 3 && bells(L.handed).length === 2, again)

    asScanner("u-a1", AGENT_A)
    const r4 = await scanCard(SC.s4, { first_name: "Otto", last_name: "Open", email: "otto.open@example.test" })
    const b4 = bells(L.desk)
    check("FLAG — a lead NOT handed to an agent flags the LEAD DESK (the ONE recipient rule) — never the producing agent the lead row names, never the scanner",
      r4.ok && met(L.desk).length === 1 && b4.length >= 1 && b4.every((n) => n.user_id !== "u-a1") && b4.some((n) => n.user_id === "u-desk"), b4)

    const r5 = await scanCard(SC.s5, { first_name: "Alex", last_name: "Other", email: "shared.box@example.test" })
    const res5 = (r5.v as any)?.result
    const alex = rows(svc, "referral_partners").find((p) => p.partner_name === "Alex Other")
    check("AMBIGUOUS — a shared email under a conflicting name links NOTHING, flags nobody, and the scan result NAMES the candidate lead (ids only)",
      r5.ok && met(L.amb).length === 0 && bells(L.amb).length === 0 && JSON.stringify(res5?.openLeadCandidates) === JSON.stringify([L.amb]) && /Possibly the same person as open lead/.test(String(res5?.openLeadNote))
      && String(alex?.notes ?? "").includes(L.amb), { res5, notes: alex?.notes })
    const r6 = await scanCard(SC.s6, { first_name: "Ida", last_name: "Inactive", email: "ida.inactive@example.test" })
    const r7 = await scanCard(SC.s7, { first_name: "Stu", last_name: "Stranger", email: "stu.stranger@example.test" })
    check("NEGATIVE — a DEACTIVATED lead and a stranger: no link, no flag (the finder is not linking everyone)",
      r6.ok && r7.ok && met(L.closed).length === 0 && bells(L.closed).length === 0 && !(r7.v as any)?.result?.linkedLeadIds, { r6: (r6.v as any)?.result, r7: (r7.v as any)?.result })

    // THE AI ISA reads the lead's timeline — tenant-scoped (census over stripped source: the tool builds its model surface).
    const ctxSrc = blankStrings(stripComments(read("lib/ai-isa/customer-context-tools.ts")))
    const ctxRaw = stripComments(read("lib/ai-isa/customer-context-tools.ts"))
    const leadBranch = ctxRaw.slice(ctxRaw.indexOf("if (ctx.leadId) {"), ctxRaw.indexOf("No contact or lead is linked to this conversation yet"))
    check("AI ISA CONTEXT — the get_my_context lead branch reads the lead's recent timeline from activities pinned to brokerage_id + entity 'lead' + ctx.leadId, titles only (no metadata), and returns it",
      /\.from\("activities"\)[\s\S]{0,200}\.eq\("brokerage_id", ctx\.brokerageId\)\s*\.eq\("entity_type", "lead"\)\s*\.eq\("entity_id", ctx\.leadId\)/.test(leadBranch) && !/metadata/.test(leadBranch.slice(leadBranch.indexOf(".from(\"activities\")"))) && /recentActivity: \(leadActivities \?\? \[\]\)\.map/.test(leadBranch) && ctxSrc.length > 0)
    check("POSITIVE CONTROL — the old lead branch (recentActivity: []) is what the rule rejects", !/recentActivity: \(leadActivities \?\? \[\]\)\.map/.test("recentActivity: [],"))

    // AT CONVERSION — the linked SPHERE partner closes out onto the contact (the close carry); a PROFESSIONAL partner stays; no credit.
    const cc = await import("../lib/contact-promotion/contact-creator")
    const pro = { id: "00000000-0000-4000-8000-0000000de0f1", brokerage_id: A, agent_id: AGENT_A, partner_name: "Ivy Inspector", partner_type: "home_inspector", agreement_type: null, active: true, notes: null, email: "ivy.pro@example.test" }
    rows(svc, "referral_partners").push(pro as Row)
    rows(svc, "activities").push({ id: "00000000-0000-4000-8000-0000000de0f2", brokerage_id: A, entity_type: "lead", entity_id: L.handed, activity_type: ct.MET_IN_PERSON_ACTIVITY_TYPE, title: "Met in person by Ann Agent", status: "completed", metadata: { partner_id: pro.id, scan_id: "x", scanner_agent_id: AGENT_A } } as Row)
    const leadRow = rows(svc, "leads").find((l) => l.id === L.handed) as Row
    const conv = await quiet(() => caught(cc.createContactFromLead(svc as never, { leadId: L.handed, lead: leadRow as never, agentId: AGENT_OWN, brokerageId: A })))
    const cid = (conv.v as any)?.contactId
    const sphereLinked = rows(svc, "referral_partners").filter((p) => ct.isSpherePartner(p) && p.email === "lena.lead@example.test")
    const contact = rows(svc, "contacts").find((c) => c.id === cid)
    check("CONVERSION — the SPHERE partners linked to the lead close out onto the contact through THE close carry (inactive, a note naming the contact, the 'sphere' tag on the contact)",
      conv.ok && !!cid && sphereLinked.length === 2 && sphereLinked.every((p) => p.active === false && String(p.notes ?? "").includes(`now contact ${cid}`)) && (contact?.tags as string[] ?? []).includes("sphere"), { e: conv.e?.message, conv: conv.v, sphereLinked: sphereLinked.map((p) => [p.active, p.notes]), tags: contact?.tags })
    check("…a PROFESSIONAL partner linked to the same lead stays linked and active; NO assist credit (no referrals row, no fee, no production)",
      (rows(svc, "referral_partners").find((p) => p.id === pro.id) as Row)?.active === true && rows(svc, "referrals").length === 0 && rows(svc, "referral_partners").every((p) => (p.referral_fee_flat ?? null) === null && (p.total_value_generated ?? 0) === 0))
  }

  console.log("\n[Q · lane FX-C — the queued SP2 follow-ups and legal items 4–6: referral thanks (RESPA), suggested links, the link offer, the inbound partner, the buyer agreement, consent]")
  {
    const rr = await import("../lib/referrals/referral-record")
    const runner = await import("../lib/referrals/referral-reciprocity-runner")
    const pure = await import("../lib/referrals/referral-reciprocity-runner")
    const inbound = await import("../lib/communications/inbound-record")
    const consent = await import("../lib/kernel/compliance/require-contact-consent")
    const VQ = { lend: "00000000-0000-4000-8000-0000000dq001", twinA: "00000000-0000-4000-8000-0000000dq002", twinB: "00000000-0000-4000-8000-0000000dq003", beta: "00000000-0000-4000-8000-0000000dq004", sphereNamed: "00000000-0000-4000-8000-0000000dq005" }
    const PQ = (id: string, name: string, extra: Row = {}) => ({ id, brokerage_id: A, agent_id: AGENT_A, partner_name: name, company_name: null, partner_type: "mortgage_broker", agreement_type: null, referral_fee_flat: null, commission_split_percentage: null, email: `${id}@q.test`, phone: null, active: true, vendor_id: null, user_id: null, total_referrals_received: 0, notes: null, ...extra })
    const qWorld = () => sp2World({
      referral_partners: [
        PQ("rq-lend", "Lake Lending", { total_referrals_received: 4, user_id: "u-partner-own-seat" }), // the partner's OWN seat — never the nudge's addressee
        PQ("rq-twin", "Twin Title", { partner_type: "title_company" }),                                  // two vendors share the name → never suggested
        PQ("rq-fee", "Fee Lender", { agreement_type: "one_way", referral_fee_flat: 250 }),             // carries a referral fee (legal 4)
        PQ("rq-sph", "Sam Sphere", { partner_type: "sphere", agreement_type: "informal", total_referrals_received: 2, email: "sam@friend.test", phone: "5125550111" }),
        PQ("rq-sph-x", "Xia Left", { partner_type: "sphere", agreement_type: "informal", agent_id: AGENT_AX, email: "xia@friend.test" }),
        PQ("rq-buy", "Bo Buyer", { partner_type: "sphere", agreement_type: "informal", email: "bo@friend.test" }),
        PQ("rq-sell", "Sy Seller", { partner_type: "sphere", agreement_type: "informal", email: "sy@friend.test" }),
        PQ("rq-bba", "Ada Agreed", { partner_type: "sphere", agreement_type: "informal", email: "ada@friend.test" }),
        { ...PQ("rq-beta", "Beta Friend", { partner_type: "sphere", agreement_type: "informal", email: "beta@friend.test" }), brokerage_id: B, agent_id: AGENT_B },
      ],
      vendors: [
        { id: VQ.lend, brokerage_id: A, name: "Lake Lending", category: "lender", email: "desk@lake.test", status: "active" },
        { id: VQ.twinA, brokerage_id: A, name: "Twin Title", category: "title", status: "active" },
        { id: VQ.twinB, brokerage_id: A, name: "twin title", category: "title", status: "active" },
        { id: VQ.beta, brokerage_id: B, name: "Fee Lender", category: "lender", status: "active" },
        { id: VQ.sphereNamed, brokerage_id: A, name: "Sam Sphere", category: "inspector", status: "active" },
      ],
      vendor_bookings: [{ id: "vb-1", brokerage_id: A, vendor_id: VQ.lend, status: "completed" }, { id: "vb-2", brokerage_id: A, vendor_id: VQ.lend, status: "completed" }],
      tasks: [], buyer_broker_agreements: [], messages: [], user_role_assignments: [],
    })

    // ── Q1 · REFERRAL THANKS (RESPA §8): inbound only, never tied to business sent back ──
    const svc = qWorld()
    G.__SP.svc = svc; G.__SP.staff = { ...STAFF_A, userType: "agent" }
    const tablesRead: string[] = []
    const spy = { from: (t: string) => { tablesRead.push(t); return (svc as any).from(t) } }
    const run = await quiet(() => runner.runReferralReciprocity({ brokerageId: A }, spy as never))
    const bells = (type: string) => rows(svc, "notifications").filter((n) => n.type === type)
    const thanks = bells("referral_reciprocity")
    check("DRIVEN: the runner NEVER READS our outbound business (vendor_bookings) — a referral is never measured against business sent back",
      run.partnersScanned > 0 && tablesRead.length > 0 && !tablesRead.includes("vendor_bookings"), { tablesRead })
    check("…a partner who referred clients gets ONE thank-you nudge, addressed to the KEEPING agent (u-a1) — never to referral_partners.user_id (the partner's own seat)",
      thanks.some((n) => n.entity_id === "rq-lend" && n.user_id === "u-a1") && !rows(svc, "notifications").some((n) => n.user_id === "u-partner-own-seat"), thanks)
    const lendNudge = thanks.find((n) => n.entity_id === "rq-lend")
    check("…the nudge carries the RESPA line and NO reciprocity framing (no reciprocate / send business back / balance)",
      String(lendNudge?.body ?? "").includes(pure.REFERRAL_THANKS_RESPA_LINE) && !/reciproc|send (them )?business back|you've sent|two-way|imbalance/i.test(`${lendNudge?.title} ${String(lendNudge?.body ?? "").replace(pure.REFERRAL_THANKS_RESPA_LINE, "")}`), lendNudge)
    check("POSITIVE CONTROL: the framing finder catches the retired copy", /reciproc|send (them )?business back|you've sent|two-way|imbalance/i.test("Reciprocate a top referrer: you've sent them 0 bookings"))
    check("PURE: the verdict reads inbound only — the input has no outbound field, and 4 received → thank_referrer; 1 → insufficient",
      pure.classifyReciprocity({ partnerId: "x", partnerName: "X", partnerType: "mortgage_broker", received: 4 } as never).status === "thank_referrer"
      && pure.classifyReciprocity({ partnerId: "y", partnerName: "Y", partnerType: "mortgage_broker", received: 1 } as never).status === "insufficient"
      && !/\bsent\b|vendor_bookings/.test(blankStrings(code("lib/referrals/referral-reciprocity-runner.ts"))))

    // ── Q2 · the exact-name AUTO-LINK is a SUGGESTION staff confirm ──
    const sugg = bells(runner.PARTNER_VENDOR_LINK_SUGGESTION_TYPE)
    check("DRIVEN: an exact-name partner ↔ vendor match is SUGGESTED on the keeping agent's bell — and NOTHING is linked (referral_partners.vendor_id untouched for every partner)",
      run.linkSuggested === 1 && sugg.length === 1 && sugg[0].entity_id === "rq-lend" && sugg[0].user_id === "u-a1" && rows(svc, "referral_partners").every((p) => p.vendor_id === null), { run: run.linkSuggested, sugg })
    check("NEGATIVE: an ambiguous name (two vendors) and a SPHERE partner (a person, not a business) are never suggested",
      !sugg.some((n) => n.entity_id === "rq-twin" || n.entity_id === "rq-sph"), sugg)
    await quiet(() => runner.runReferralReciprocity({ brokerageId: A }, svc as never))
    check("…once per (partner, vendor): a second run suggests nothing new and nudges nothing new", bells(runner.PARTNER_VENDOR_LINK_SUGGESTION_TYPE).length === 1 && bells("referral_reciprocity").length === thanks.length,
      { sugg: bells(runner.PARTNER_VENDOR_LINK_SUGGESTION_TYPE).map((n) => n.body), thanks: bells("referral_reciprocity").map((n) => [n.entity_id, n.created_at]) })
    const runnerSrc = code("lib/referrals/referral-reciprocity-runner.ts")
    const AUTO_LINK = /from\(\s*["']referral_partners["']\s*\)\s*\.update\(|vendor_id\s*:\s*match/
    check("CENSUS: the runner writes NO referral_partners row (no update, no `vendor_id: match`)", !AUTO_LINK.test(runnerSrc))
    check("POSITIVE CONTROL: the auto-link finder catches the retired write", AUTO_LINK.test(`await svc.from("referral_partners").update({ vendor_id: match })`))

    // ── Q3 · the LINK OFFER at promotion: a same-named vendor is offered, staff confirm (legal 4 on the link) ──
    const nV = rows(svc, "vendors").length
    const off = await quiet(() => actions.promotePartnerToVendor({ partnerId: "rq-lend", category: "lender" }))
    check("DRIVEN: promoting a partner whose name is a vendor's is OFFERED the link — not refused, not created, not linked",
      !off.success && off.linkOffer?.vendorId === VQ.lend && /link the partner/.test(String(off.error)) && rows(svc, "vendors").length === nV
      && rows(svc, "referral_partners").find((p) => p.id === "rq-lend")!.vendor_id === null, off)
    const conf = await quiet(() => actions.promotePartnerToVendor({ partnerId: "rq-lend", linkVendorId: VQ.lend }))
    check("…staff CONFIRM → the partner is linked to that EXISTING vendor (vendor_id set, no second vendor), ledgered with the vendor named",
      conf.success && conf.linkedExisting === true && rows(svc, "referral_partners").find((p) => p.id === "rq-lend")!.vendor_id === VQ.lend && rows(svc, "vendors").length === nV
      && ledgerRows(svc, "referral.partner.promote_vendor").some((r) => JSON.stringify(r).includes(VQ.lend)), conf)
    const again = await quiet(() => actions.promotePartnerToVendor({ partnerId: "rq-lend", linkVendorId: VQ.lend }))
    check("…a second confirm links nothing more (already linked — said, the linked vendor named)", !again.success && again.alreadyLinked === true && again.vendorId === VQ.lend && rows(svc, "vendors").length === nV, again)
    const cross = await quiet(() => actions.promotePartnerToVendor({ partnerId: "rq-fee", linkVendorId: VQ.beta }))
    check("NEGATIVE: another tenant's vendor is refused in words — nothing linked", !cross.success && /not in your brokerage/.test(String(cross.error)) && rows(svc, "referral_partners").find((p) => p.id === "rq-fee")!.vendor_id === null, cross)
    const feeLink = await quiet(() => actions.promotePartnerToVendor({ partnerId: "rq-fee", linkVendorId: VQ.lend }))
    check("LEGAL 4 (driven): a partner CARRYING A REFERRAL FEE linked to a settlement-service vendor (lender) is REFUSED by the SAME vendor RESPA gate a new vendor passes — nothing linked",
      !feeLink.success && /RESPA/.test(String(feeLink.error)) && rows(svc, "referral_partners").find((p) => p.id === "rq-fee")!.vendor_id === null, feeLink)
    const promoteSrc = code("app/actions/referrals/referral-actions.ts")
    check("LEGAL 4 (census): BOTH promotion paths — a new vendor and the confirmed link — pass partnerFeeRespaRefusal (the new-vendor path is P2-1 above)",
      (promoteSrc.match(/partnerFeeRespaRefusal\(db, seat, partner, /g) ?? []).length >= 2 && /createVendorRecord\(/.test(promoteSrc) && /linkPartnerToVendor\(/.test(promoteSrc))
    const plain = await quiet(async () => { const { createVendorRecord } = await import("../lib/kernel/vendors"); return createVendorRecord({ brokerageId: A, agentUserId: "u-a1", name: "Lake Lending", category: "lender", email: "x@x.test" } as never) })
    check("CONTROL: a hand-added vendor with a duplicate name is still REFUSED (no offer — the offer is for a partner only)", !plain.success && !(plain.data as any)?.linkOffer && /already exists/.test(String(plain.error)), plain)

    // ── Q4 · THE INBOUND PARTNER: recognised by THE verdict, proposed to the keeping agent, never acted on ──
    const before = { contacts: rows(svc, "contacts").length, leads: rows(svc, "leads").length, consents: rows(svc, "contact_consent_events").length, messages: rows(svc, "messages").length }
    const propose = (email: string, ref: string | null, brokerageId: string = A) => quiet(() => inbound.proposeSpherePartnerIntentOnInbound(svc as never, { brokerageId, sender: { email, name: null }, channel: "email", providerRef: ref, subject: "Hi", body: "We are thinking about selling the house this spring." }))
    const sam = await propose("SAM@friend.test", "msg-1")
    const samBell = bells(inbound.SPHERE_PARTNER_INBOUND_TYPE)
    const samAct = rows(svc, "activities").filter((a) => a.entity_type === "referral_partner" && a.entity_id === "rq-sph")
    check("DRIVEN: a sender who IS a known sphere partner (THE verdict, tenant-scoped) is recognised and PROPOSED to the keeping agent — the message kept on the partner's timeline",
      sam.verdict === "match" && sam.recognized && sam.proposed && sam.partnerId === "rq-sph" && samBell.length === 1 && samBell[0].user_id === "u-a1" && samAct.length === 1 && /selling/.test(String(samAct[0].description)), { sam, samBell, samAct })
    check("…it PROPOSES only: no contact, no lead, no consent, no message sent — the partner is still an active partner",
      rows(svc, "contacts").length === before.contacts && rows(svc, "leads").length === before.leads && rows(svc, "contact_consent_events").length === before.consents && rows(svc, "messages").length === before.messages
      && rows(svc, "referral_partners").find((p) => p.id === "rq-sph")!.active === true && /Nothing was recorded for them, answered or sent automatically/.test(String(samBell[0]?.body)))
    const samAgain = await propose("sam@friend.test", "msg-1")
    check("…a provider RETRY of the same message proposes once (duplicate, no second bell)", samAgain.proposed && samAgain.duplicate && bells(inbound.SPHERE_PARTNER_INBOUND_TYPE).length === 1, samAgain)
    const stranger = await propose("nobody@else.test", "msg-2"), pro = await propose("rq-lend@q.test", "msg-3"), left = await propose("xia@friend.test", "msg-4"), foreign = await propose("beta@friend.test", "msg-5")
    check("NEGATIVE: a stranger, a PROFESSIONAL partner, a sphere partner whose keeper has NO active seat, and ANOTHER tenant's sphere partner propose NOTHING (the door proceeds as before)",
      !stranger.proposed && stranger.verdict === "new" && !pro.recognized && !pro.proposed && left.recognized && !left.proposed && /no active seat/.test(left.warnings.join(" ")) && !foreign.recognized && !foreign.proposed
      && bells(inbound.SPHERE_PARTNER_INBOUND_TYPE).length === 1, { stranger, pro, left, foreign })
    const refused = await quiet(() => inbound.proposeSpherePartnerIntentOnInbound({ from: () => { throw new Error("read refused") } } as never, { brokerageId: A, sender: { email: "sam@friend.test" }, channel: "email", providerRef: "msg-6", body: "x" }))
    check("FAIL CLOSED: a refused partner read proposes nothing and says so", refused.verdict === "unread" && !refused.proposed && refused.warnings.length === 1, refused)
    const mailDoor = code("app/api/webhooks/inbound-mail/route.ts"), routerDoor = code("app/api/providers/inbound/route.ts")
    const PROPOSE_BEFORE_UNKNOWN = /proposeSpherePartnerIntentOnInbound\([\s\S]{0,900}?if \(partnerProposal\.proposed\)[\s\S]{0,400}?identifyAndRouteUnknownSender/
    check("CENSUS: BOTH email doors ask THE verdict BEFORE the unknown-sender path, and a proposed partner is NOT landed as unknown (inbound-mail; providers/inbound)",
      PROPOSE_BEFORE_UNKNOWN.test(mailDoor) && PROPOSE_BEFORE_UNKNOWN.test(routerDoor) && /email\.senderAuth !== "fail"/.test(mailDoor))
    check("POSITIVE CONTROL: the finder rejects a door that lands the sender first", !PROPOSE_BEFORE_UNKNOWN.test(`identifyAndRouteUnknownSender({}); proposeSpherePartnerIntentOnInbound(svc, {}); if (partnerProposal.proposed) {}`))

    // ── Q5 · LEGAL 5: a sphere partner landing as a BUYER contact gets the buyer-agreement task (the existing task system) ──
    const say = (partnerId: string, intent: string) => quiet(() => rr.recordSpherePartnerIntent(svc as never, { brokerageId: A, partnerId, intent, enteredByUserId: "u-a1", inquiryChannel: null }, { captureEffects: { notify: (async () => {}) as never, enrich: async () => {} } } as never))
    const bo = await say("rq-buy", "buyer")
    const boTasks = rows(svc, "tasks").filter((t) => t.contact_id === bo.contactId)
    check("DRIVEN: a sphere partner who wants to BUY → ONE task for the keeping agent, \"Get a signed buyer agreement before the first tour\" (tasks, pending, on the contact)",
      bo.ok && !!bo.contactId && boTasks.length === 1 && boTasks[0].title === "Get a signed buyer agreement before the first tour" && boTasks[0].assigned_to_agent_id === AGENT_A
      && boTasks[0].status === "pending" && boTasks[0].brokerage_id === A && bo.buyerAgreementTaskId === boTasks[0].id, { bo, boTasks })
    const sy = await say("rq-sell", "seller")
    check("NEGATIVE: a SELLER gets no buyer-agreement task", sy.ok && rows(svc, "tasks").filter((t) => t.contact_id === sy.contactId).length === 0 && !sy.buyerAgreementTaskId, sy)
    // An ACTIVE, SIGNED agreement already on file with the keeping agent → no task (the gate already passes).
    const adaPartner = rows(svc, "referral_partners").find((p) => p.id === "rq-bba")!
    const preContact = { id: "00000000-0000-4000-8000-0000000dq0c1", contact_id: "00000000-0000-4000-8000-0000000dq0c2", brokerage_id: A, agent_id: AGENT_A, contact_type: null, lifecycle_state: "new", tags: [], deleted_at: null, first_name: "Ada", last_name: "Agreed", email: adaPartner.email, tcpa_consent: false }
    ;(svc.tables.contacts as Row[]).push(preContact)
    ;(svc.tables.buyer_broker_agreements as Row[]).push({ id: "bba-1", brokerage_id: A, buyer_contact_id: preContact.id, agent_id: AGENT_A, status: "active", signed_at: "2026-12-01T00:00:00Z", agreement_type: "exclusive", expiration_date: "2027-12-01" })
    const ada = await say("rq-bba", "buyer")
    check("CONTROL: a buyer who ALREADY has an active signed agreement with the keeping agent gets NO task", ada.ok && ada.contactId === preContact.id && rows(svc, "tasks").filter((t) => t.contact_id === preContact.id).length === 0, ada)
    check("CENSUS: the tour itself stays refused without the agreement — the ONE gate (requireActiveBBA) is what the task's check reads, and no second gate was written",
      /requireActiveBBA\(/.test(code("lib/referrals/referral-record.ts")) && /export async function requireActiveBBA/.test(code("lib/buyer-broker/gate.ts")) && !/from\(\s*["']buyer_broker_agreements["']\s*\)/.test(code("lib/referrals/referral-record.ts")))

    // ── Q6 · LEGAL 6: a business card is never consent; automated SMS / calls only on the partner's own recorded consent ──
    const boScope = await consent.consentScopeFor(svc as never, { brokerageId: A, contactId: String(bo.contactId) })
    const ask = (channel: "sms" | "voice" | "email", purpose: string) => consent.answerConsentQuestion(boScope, { channel, purpose: purpose as never })
    check("LEGAL 6 (driven, THE consent door): a sphere partner landed from an in-person mention has NO consent — an automated text or call is refused (no_record), for marketing and for service alike",
      !ask("sms", "market_updates").allowed && !ask("voice", "real_estate_services").allowed && ask("sms", "market_updates").basis === "no_record" && rows(svc, "contact_consent_events").filter((e) => e.contact_id === bo.contactId).length === 0, { sms: ask("sms", "market_updates"), voice: ask("voice", "real_estate_services") })
    const cardSrc = code("app/actions/business-card/business-card-actions.ts")
    const CONSENT_WRITE = /persistContactConsent\(|captureConsentedContact\(|from\(\s*["']contact_consent_events["']\s*\)|tcpa_consent\s*:\s*true/
    check("LEGAL 6 (census): the business-card door writes NO consent — no consent row, no tcpa_consent:true, no consented capture (a card is not consent)", !CONSENT_WRITE.test(cardSrc))
    check("POSITIVE CONTROL: the consent-write finder catches a planted write", CONSENT_WRITE.test(`await svc.from("contact_consent_events").insert({})`) && CONSENT_WRITE.test("{ tcpa_consent: true }"))
    const partnerReaders = [...walk("lib"), ...walk("app")].filter((f) => /from\(\s*["']referral_partners["']\s*\)/.test(code(f)))
    const RAW_SEND = /\bsendSms\(|\bsendSMS\(|\btwilioClient\b|\.messages\.create\(|\bplaceCall\(|from ["']@\/lib\/messaging["']|\bresend\.emails\.send\(|\bsgMail\.send\(/
    const rawSenders = partnerReaders.filter((f) => RAW_SEND.test(code(f)))
    check(`LEGAL 6 (census): of the ${partnerReaders.length} files that read referral_partners, NONE sends around the governed dispatcher (no raw SMS / call / email provider) — partner email leaves only through lib/providers/dispatch.ts, whose marketing footer carries the unsubscribe (one-door-consent §E)`,
      partnerReaders.length > 5 && rawSenders.length === 0, rawSenders)
    check("POSITIVE CONTROL: the raw-sender finder catches a planted Twilio send and a raw messaging import", RAW_SEND.test(`await twilioClient.messages.create({ to })`) && RAW_SEND.test(`import { sendEmail } from "@/lib/messaging"`))
    const { classifyEmailPrimaryPurpose } = await import("../lib/providers/campaign-purpose")
    check("LEGAL 6 (pure): partner outreach with promotional content is COMMERCIAL to the one dispatcher — it must carry the full marketing footer (the unsubscribe) and honour every opt-out",
      classifyEmailPrimaryPurpose({ systemSource: "referral_partner_outreach", promotionalContent: true }).commercial === true)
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
  // PIN MOVED (lane FX-C, owner ruling 1/8): the row's evidence is read by THE import's pure core, importRowPriorCloseVerdict (the
  // evidence string its `.evidence` carries), for every row — no longer the retired importRowCloseEvidence(r) on sphere rows only.
  check("the import passes the row's own close evidence and COUNTS a routed row (partnersFiled), never as a failure",
    /businessEvidence:\s*rowCloseEvidence/.test(imp) && /importRowPriorCloseVerdict\(r,/.test(imp) && /rowCloseEvidence = prior\.kind === 'evidence' \? prior\.evidence : null/.test(imp) && /code === CAPTURE_ROUTED_TO_PARTNER\)\s*\{\s*partnersFiled\+\+/.test(imp) && /partners_filed:\s*partnersFiled/.test(imp))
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
