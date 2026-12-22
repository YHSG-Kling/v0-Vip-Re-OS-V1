/**
 * referred-person-guard — the owner's 2026-12-21 referral rulings, held in memory and in source.
 *
 *   "a referral would be a lead because they havent been qualified yet"
 *   "they are only a contact with no consent if the referral contacts the agent directly"
 *   "they are only referrals if the current customer gives the business their name"
 *   "or some other agent provides us the referrals info so that they can get a cut of the commission"
 *   "if they are customers of an agent then they can refer them to the agent"
 *
 * Behaviour (lib/referrals/referral-record.ts — folded there from lib/referrals/referred-person.ts, wave 159 round QZ) runs against scripts/in-memory-supabase.ts; the doors that must use it
 * (createReferral, the AI ISA capture_referral tool, the inbound recorder, the card scan) are read as STRIPPED source
 * (CLAUDE.md §2 — a tombstone is not a call site). Every absence check has a positive control.
 */
import { readFileSync } from "node:fs"
import { memSupabase } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"
import { landReferredPerson, promoteReferralLeadOnDirectContact, referrerCustomerAgentId } from "../lib/referrals/referral-record"

let passed = 0, failed = 0
function check(name: string, ok: boolean, detail = "") {
  if (ok) { passed++; console.log(`  PASS  ${name}`) } else { failed++; console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`) }
}

const A = "a0000000-0000-4000-8000-00000000000a", B = "b0000000-0000-4000-8000-00000000000b"
const AG1 = "a1111111-0000-4000-8000-000000000001", AG2 = "a2222222-0000-4000-8000-000000000002"

function seed() {
  return {
    contacts: [
      { id: "c-cust", brokerage_id: A, agent_id: AG2, first_name: "Casey", last_name: "Client", email: "casey@example.com", phone: "5125550100", phone_digits: "5125550100", deleted_at: null },
      { id: "c-other-tenant", brokerage_id: B, agent_id: AG1, first_name: "Bo", last_name: "B", email: "bo@example.com", phone: null, phone_digits: null, deleted_at: null },
    ],
    leads: [
      { id: "l-open", brokerage_id: A, contact_id: null, is_active: true, source: "scraper", first_name: "Olive", last_name: "Open", email: "olive@example.com", phone: "+1 (512) 555-0177", phone_digits: "15125550177", phone_secondary: null },
      { id: "l-ref", brokerage_id: A, contact_id: null, is_active: true, source: "referral", first_name: "Rae", last_name: "Ferred", email: "rae@example.com", phone: "5125550199", phone_digits: "5125550199", phone_secondary: null },
      { id: "l-ref-row", brokerage_id: A, contact_id: null, is_active: true, source: "web", first_name: "Rowan", last_name: "Linked", email: "rowan@example.com", phone: null, phone_digits: "", phone_secondary: null },
      { id: "l-scraped", brokerage_id: A, contact_id: null, is_active: true, source: "scraper", first_name: "Sam", last_name: "Scraped", email: "sam@example.com", phone: null, phone_digits: "", phone_secondary: null },
      { id: "l-done", brokerage_id: A, contact_id: "c-cust", is_active: false, source: "referral", first_name: "Done", last_name: "Already", email: "done@example.com", phone: null, phone_digits: "", phone_secondary: null },
      { id: "l-b", brokerage_id: B, contact_id: null, is_active: true, source: "referral", first_name: "Bea", last_name: "Bee", email: "bea@example.com", phone: null, phone_digits: "", phone_secondary: null },
    ],
    referrals: [
      { id: "r-1", brokerage_id: A, agent_id: AG2, referred_lead_id: "l-ref", referred_contact_id: null },
      { id: "r-2", brokerage_id: A, agent_id: AG1, referred_lead_id: "l-ref-row", referred_contact_id: null },
    ],
  }
}

type LeadCall = Record<string, unknown>
function stubs() {
  const leadCalls: LeadCall[] = []
  const rawCalls: Array<Record<string, any>> = []
  const deps = {
    createLead: (async (p: LeadCall) => { leadCalls.push(p); return { success: true, data: { leadId: "l-new" } } }) as never,
    ingestRaw: (async (p: Record<string, any>) => { rawCalls.push(p); return { inserted: 1, rawIds: ["raw-1"], skipped_not_viable: 0, skipped_duplicate: 0 } }) as never,
  }
  return { leadCalls, rawCalls, deps }
}

async function main() {
  console.log("referred-person-guard — owner 2026-12-21 referral rulings")

  // ── 1. LANDING: a referral is RECORDED ─────────────────────────────────────
  {
    const db = memSupabase(seed()); const s = stubs()
    const r = await landReferredPerson(db as never, { brokerageId: A, firstName: "New", lastName: "Person", email: "new.person@example.com", phone: "512-555-0123", channel: "staff_referral" }, s.deps)
    check("L1 a new referred person lands as a brokerage LEAD (never a contact)", r.how === "lead" && r.leadId === "l-new" && r.contactId === null, JSON.stringify(r))
    const c = s.leadCalls[0] ?? {}
    check("L1 …through the lead door with source 'referral', family 'lead', no agent (§5), the recording channel",
      c.source === "referral" && c.source_family === "lead" && c.agent_id === null && c.source_channel === "staff_referral", JSON.stringify(c))
    check("L1 …and no contacts row was written", !db.writes.some((w) => w.table === "contacts"))
  }
  {
    const db = memSupabase(seed()); const s = stubs()
    const r = await landReferredPerson(db as never, { brokerageId: A, firstName: "Casey", lastName: "Client", email: "CASEY@example.com", phone: null, channel: "ai_conversation" }, s.deps)
    check("L2 a person already on the contact roster stays that contact (no lead)", r.how === "existing_contact" && r.contactId === "c-cust" && s.leadCalls.length === 0, JSON.stringify(r))
  }
  {
    const db = memSupabase(seed()); const s = stubs()
    const r = await landReferredPerson(db as never, { brokerageId: A, firstName: "Olive", lastName: "Open", email: null, phone: "(512) 555-0177", channel: "staff_referral" }, s.deps)
    check("L3 a same-person open lead is reused, not duplicated", r.how === "existing_lead" && r.leadId === "l-open" && s.leadCalls.length === 0, JSON.stringify(r))
  }
  {
    const db = memSupabase(seed()); const s = stubs()
    const r = await landReferredPerson(db as never, { brokerageId: A, firstName: "Pat", lastName: null, email: null, phone: "512-555-0144", channel: "ai_conversation", note: "wants to sell" }, s.deps)
    const raw = s.rawCalls[0] ?? {}
    check("L4 a referral the lead gate cannot take yet (no last name, no email) lands RAW for enrichment",
      r.how === "raw" && r.rawId === "raw-1" && s.leadCalls.length === 0 && raw.source === "referral" && raw.brokerageId === A, JSON.stringify(r))
  }
  {
    const db = memSupabase(seed()); const s = stubs()
    const r = await landReferredPerson(db as never, { brokerageId: B, firstName: "Casey", lastName: "Client", email: "casey@example.com", phone: null, channel: "staff_referral" }, s.deps)
    check("L5 another tenant's contact is never matched (lands as a lead in B)", r.how === "lead" && r.contactId === null, JSON.stringify(r))
  }
  {
    const db = memSupabase(seed()); const s = stubs()
    const r = await landReferredPerson(db as never, { brokerageId: A, firstName: "No", lastName: "Reach", email: null, phone: null, channel: "staff_referral" }, s.deps)
    check("L6 no email and no phone → nothing landed, said so", r.how === "not_landed" && r.warnings.length > 0 && s.leadCalls.length + s.rawCalls.length === 0)
  }
  {
    const db = memSupabase(seed(), { refuse: { contacts: "permission denied" } } as never); const s = stubs()
    const r = await landReferredPerson(db as never, { brokerageId: A, firstName: "Casey", lastName: "Client", email: "casey@example.com", phone: null, channel: "staff_referral" }, s.deps)
    check("L7 FAIL CLOSED: a refused roster read never claims the person is a contact — it warns and lands a lead",
      r.contactId === null && r.how === "lead" && r.warnings.some((w) => /contact lookup refused/.test(w)), JSON.stringify(r))
  }
  // Vercel review on bf3da4526: a household phone shared with an existing contact pointed the referral at that other person.
  {
    const db = memSupabase(seed()); const s = stubs()
    const r = await landReferredPerson(db as never, { brokerageId: A, firstName: "Jordan", lastName: "Spouse", email: "jordan.spouse@example.com", phone: "(512) 555-0100", channel: "staff_referral" }, s.deps)
    check("L8 a referral sharing only a household phone with a contact (another name, another email) is someone else — a new LEAD",
      r.how === "lead" && r.contactId === null && r.leadId === "l-new" && s.leadCalls.length === 1, JSON.stringify(r))
  }
  {
    const db = memSupabase(seed()); const s = stubs()
    const r = await landReferredPerson(db as never, { brokerageId: A, firstName: "Casey", lastName: "Client", email: "casey@example.com", phone: "512-555-0999", channel: "staff_referral" }, s.deps)
    check("L8 CONTROL: the same email under a different phone IS that contact (the capture's exact-email rule)",
      r.how === "existing_contact" && r.contactId === "c-cust" && s.leadCalls.length === 0, JSON.stringify(r))
  }
  // Vercel review on fe1c378a1: the same flaw one step later — a household phone shared with an OPEN LEAD reused that lead.
  {
    const db = memSupabase(seed()); const s = stubs()
    const r = await landReferredPerson(db as never, { brokerageId: A, firstName: "Quinn", lastName: "Housemate", email: "quinn.h@example.com", phone: "(512) 555-0177", channel: "staff_referral" }, s.deps)
    check("L9 a referral sharing only a household phone with an open lead (another name, another email) is someone else — a new LEAD, never l-open",
      r.how === "lead" && r.leadId === "l-new" && s.leadCalls.length === 1, JSON.stringify(r))
  }
  {
    const db = memSupabase(seed()); const s = stubs()
    const r = await landReferredPerson(db as never, { brokerageId: A, firstName: "Olive", lastName: "Open", email: "OLIVE@example.com", phone: "512-555-0999", channel: "staff_referral" }, s.deps)
    check("L9 CONTROL: the open lead's own email under another phone IS that lead (reused, not duplicated)",
      r.how === "existing_lead" && r.leadId === "l-open" && s.leadCalls.length === 0, JSON.stringify(r))
  }
  {
    const db = memSupabase(seed(), { refuse: { leads: "permission denied" } } as never); const s = stubs()
    const r = await landReferredPerson(db as never, { brokerageId: A, firstName: "Olive", lastName: "Open", email: "olive@example.com", phone: null, channel: "staff_referral" }, s.deps)
    check("L9 FAIL SAFE: a refused open-lead read reuses no lead and says so",
      r.how !== "existing_lead" && r.leadId !== "l-open" && r.warnings.some((w) => /refused/.test(w)), JSON.stringify(r))
  }

  // ── 2. THE DIRECT CONTACT: a referred lead reaches out ─────────────────────
  {
    const db = memSupabase(seed())
    const calls: any[] = []
    const capture = (async (params: any) => {
      calls.push(params)
      db.tables.contacts.push({ id: "c-new", brokerage_id: params.brokerageId, agent_id: params.ownerAgentId, email: params.email, tcpa_consent: params.tcpa_consent })
      return { contactId: "c-new", action: "created" }
    }) as never
    const r = await promoteReferralLeadOnDirectContact(db as never, { brokerageId: A, leadId: "l-ref", agentIdHint: AG1 }, { capture })
    const p = calls[0] ?? {}
    check("D1 a referred lead who contacts the agent directly becomes a contact", r.contactId === "c-new" && calls.length === 1, JSON.stringify(r))
    check("D1 …with NO consent and source 'referral'", p.tcpa_consent === false && p.source === "referral" && !p.tcpa_consent_source, JSON.stringify(p))
    check("D1 …owned by the referral's agent (the customer's agent), not the line that rang", p.ownerAgentId === AG2, String(p.ownerAgentId))
    const lead = db.tables.leads.find((l) => l.id === "l-ref")!
    check("D1 …the lead is closed onto the contact and marked inactive", lead.contact_id === "c-new" && lead.is_active === false, JSON.stringify(lead))
    const ref = db.tables.referrals.find((x) => x.id === "r-1")!
    check("D1 …and the referral now names the contact too", ref.referred_contact_id === "c-new", JSON.stringify(ref))
  }
  {
    const db = memSupabase(seed()); let n = 0
    const capture = (async () => { n++; return { contactId: "c-x", action: "created" } }) as never
    const r = await promoteReferralLeadOnDirectContact(db as never, { brokerageId: A, leadId: "l-ref-row" }, { capture })
    check("D2 a lead named by a referrals row (any source) is a referral too", r.contactId === "c-x" && n === 1)
  }
  {
    const db = memSupabase(seed()); let n = 0
    const capture = (async () => { n++; return { contactId: "c-x", action: "created" } }) as never
    const r = await promoteReferralLeadOnDirectContact(db as never, { brokerageId: A, leadId: "l-scraped" }, { capture })
    const lead = db.tables.leads.find((l) => l.id === "l-scraped")!
    check("D3 CONTROL: a lead that is NOT a referral stays a lead (no capture, untouched)", r.contactId === null && n === 0 && lead.is_active === true && lead.contact_id === null)
  }
  {
    const db = memSupabase(seed()); let n = 0
    const capture = (async () => { n++; return { contactId: "c-x", action: "created" } }) as never
    const r1 = await promoteReferralLeadOnDirectContact(db as never, { brokerageId: A, leadId: "l-done" }, { capture })
    const r2 = await promoteReferralLeadOnDirectContact(db as never, { brokerageId: A, leadId: "l-b" }, { capture })
    check("D4 an already-converted lead, and another tenant's lead, are never promoted", r1.contactId === null && r2.contactId === null && n === 0)
  }
  {
    const db = memSupabase(seed())
    const capture = (async () => { throw new Error("capture refused") }) as never
    const r = await promoteReferralLeadOnDirectContact(db as never, { brokerageId: A, leadId: "l-ref" }, { capture })
    const lead = db.tables.leads.find((l) => l.id === "l-ref")!
    check("D5 FAIL SAFE: a refused capture leaves the lead as it was and says so", r.contactId === null && lead.is_active === true && lead.contact_id === null && r.warnings.some((w) => /not promoted/.test(w)))
  }

  // ── 3. A CUSTOMER REFERS TO THEIR AGENT ────────────────────────────────────
  {
    const db = memSupabase(seed())
    check("C1 the referring customer's agent is the referral's agent", (await referrerCustomerAgentId(db as never, { brokerageId: A, contactId: "c-cust" })) === AG2)
    check("C1 CONTROL: another tenant's contact yields no agent", (await referrerCustomerAgentId(db as never, { brokerageId: A, contactId: "c-other-tenant" })) === null)
  }

  // ── 4. THE DOORS (stripped source) ─────────────────────────────────────────
  const src = (f: string) => stripComments(readFileSync(f, "utf8"))
  const body = (s: string, start: RegExp, endMarker: RegExp) => { const m = start.exec(s); if (!m) return ""; const rest = s.slice(m.index); const e = endMarker.exec(rest.slice(1)); return e ? rest.slice(0, e.index + 1) : rest }
  const captureCall = /\bcaptureContact\s*\(/
  check("P0 POSITIVE CONTROL: the finder sees a captureContact( call in a specimen", captureCall.test("const r = await captureContact({ brokerageId })"))
  check("P0 POSITIVE CONTROL: …and not in a tombstone once stripped", !captureCall.test(stripComments("// a captureContact() call stood here\nconst x = 1")))

  const actions = src("app/actions/referrals/referral-actions.ts")
  const createReferral = body(actions, /export async function createReferral\s*\(/, /\nexport async function /)
  const refuse = createReferral.search(/A referral comes from a current customer or a referral partner/)
  const firstWrite = Math.min(...[createReferral.search(/landReferredPerson\s*\(/), createReferral.search(/insertReferralRecord\s*\(/)].filter((i) => i >= 0))
  check("S1 createReferral refuses a referral with no current customer and no partner — before anything is written", refuse > 0 && refuse < firstWrite)
  check("S1 …reads the referring customer and the partner in THIS tenant", /from\("contacts"\)[\s\S]{0,120}\.eq\("brokerage_id", brokerageId\)/.test(createReferral) && /from\("referral_partners"\)[\s\S]{0,120}\.eq\("brokerage_id", brokerageId\)/.test(createReferral))
  check("S1 …lands the referred person through landReferredPerson and never captures a contact", /landReferredPerson\s*\(/.test(createReferral) && !captureCall.test(createReferral))
  check("S1 …credits the customer's referral to the customer's agent", /referrerCustomerAgentId\s*\(/.test(createReferral) && /agentId:\s*referralAgentId/.test(createReferral))

  const cat = src("lib/ai-isa/capability-catalogue.ts")
  const tool = body(cat, /function buildCaptureReferralTool\s*\(/, /\nfunction |\nexport function |\nexport async function /)
  check("S2 the AI capture_referral tool takes a referral only from a CONTACT (a lead is not a current customer)", /if \(!ctx\.contactId\) return \{ success: false/.test(tool), tool.slice(0, 80))
  check("S2 …lands the referred person as a lead, credits the customer's agent, never captures a contact",
    /landReferredPerson\s*\(/.test(tool) && /referrerCustomerAgentId\s*\(/.test(tool) && !captureCall.test(tool))

  const inbound = src("lib/communications/inbound-record.ts")
  check("S3 the inbound recorder promotes a referred lead on direct contact", /promoteReferralLeadOnDirectContact\s*\(/.test(inbound))
  // Vercel review on bf3da4526: the provider router (Twilio SMS, SendGrid/Postmark/Mailgun email) resolves a known lead itself
  // and never reached the recorder's hook — the lead branch must promote, and the promoted contact must replace the lead.
  const router = src("app/api/providers/inbound/route.ts")
  const leadBranch = body(router, /if \(lead\) \{/, /\n  \/\/ ── Step 5/)
  check("S3b the provider router promotes a referred lead who texts or emails the agent directly",
    /entityType = "lead"/.test(leadBranch) && /promoteReferralLeadOnDirectContact\s*\(/.test(leadBranch) &&
    /if \(promoted\.contactId\) \{ entityType = "contact"; entityId = promoted\.contactId \}/.test(leadBranch), leadBranch.slice(0, 80))

  const cards = src("app/dashboard/agent/business-cards/page.tsx")
  check("S4 a scanned business card makes a PARTNER, not a referral of the card holder to themself", /createPartner\s*\(/.test(cards) && !/createReferral\s*\(/.test(cards))

  const panel = src("app/dashboard/referrals/components/os/referral-pipeline-panel.tsx")
  check("S5 the pipeline dialog asks who referred them (customer or partner)", /listReferrerChoices\s*\(/.test(panel) && /referrerContactId/.test(panel) && /partnerId/.test(panel))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "REFERRED_PERSON_PASS" : "REFERRED_PERSON_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
