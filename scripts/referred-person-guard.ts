/**
 * referred-person-guard — the owner's referral + identity rulings, held in memory and in source.
 *
 * WAVE 159 DEC 22 (lane RF) — owner §5 / §6 SUPERSEDE the 2026-12-21 lead-first rulings this guard first pinned:
 *   "Anyone can provide a referral. A referral from an agent's existing book of business directed to that same agent is a
 *    directly assigned Contact, not a general brokerage Lead."
 *   "Finding a candidate is distinct from proving that the record refers to the same person."
 *   "do not incorrectly label a real direct inquiry as having no communication permission."
 * Pins MOVED (old rule → new rule), each with a REGRESSION CONTROL proving the old behaviour now fails:
 *   S1 "createReferral refuses a referral with no customer and no partner"  → anyone can refer; the workflow checks the tenant
 *   S2 "the AI tool takes a referral only from a CONTACT"                    → a lead conversation may refer; no agent argument
 *   D1 "a referred lead's direct contact carries NO consent"                → the inquiry's own channel + scope is recorded
 *   IR "name + phone under a different email is not the same person"       → a corroborated alternate-email MATCH
 *   IR "an exact email is the same person whatever the name"               → a shared email under conflicting names is AMBIGUOUS
 *
 * Behaviour (lib/referrals/referral-record.ts — recordReferral, landReferredPerson, promoteReferralLeadOnDirectContact;
 * lib/contact-pipeline/contact-capture.ts — bestCaptureMatch (over the module-private judgeSamePerson), findCaptureCandidates) runs
 * against scripts/in-memory-supabase.ts through the REAL writers (only the kernel event, the enrichment enqueue and the
 * notification fan-out are seams). The doors that must use the workflow (createReferral, the AI ISA capture_referral tool, the
 * inbound recorder, the provider router, the import, the card scan) are read as STRIPPED source (CLAUDE.md §2 — a tombstone
 * is not a call site). Every absence check has a positive control.
 * BLIND SPOTS (published): memSupabase enforces only the unique keys a proof names (here agent_action_ledger.idempotency_key —
 * the live agent_action_ledger_idempotency_key_key); there is no public referral FORM door today (the card scan makes a
 * partner, never a referral); the AI tool and createReferral are proven by source census, not executed (their module graphs
 * need the live app); the payout gate is exercised as the pure pickReferralForDeal.
 */
import { readFileSync } from "node:fs"
import { memSupabase } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"
import { classifyImportReferral, landReferredPerson, promoteReferralLeadOnDirectContact, recordReferral } from "../lib/referrals/referral-record"
import { bestCaptureMatch, findCaptureCandidates } from "../lib/contact-pipeline/contact-capture"
import { calculateFuzzyMatch } from "../lib/lead-pipeline/fuzzy-matcher"
import { classifyContactType } from "../lib/contact-types"
import { normalizeEnumValue, normalizeRowEnums } from "../lib/data-steward/value-normalizer"
import { settleLifetimeAskOnRecordedClose } from "../lib/kernel/lifetime-conversion"
import { pickReferralForDeal } from "../lib/commission/referral-payout"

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
    // PIN MOVED (Dec 22, owner §5): "with NO consent" → no MARKETING consent; the inquiry's own scope is recorded when the door
    // names the channel (D6 below). Without a channel (this call) nothing is invented.
    check("D1 …with no MARKETING consent (tcpa false, no consent source) and source 'referral'", p.tcpa_consent === false && p.source === "referral" && !p.tcpa_consent_source, JSON.stringify(p))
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
  // C1 MOVED (wave 159 Dec 22): referrerCustomerAgentId is gone (tombstone in lib/referrals/referral-record.ts); the rule runs
  // inside recordReferral and is proven there through the real writers — RR-01..03 (the referrer's agent is credited and
  // assigned), RR-S1 (another tenant's referrer yields nothing), RR-S2 (an inactive seat is never assigned).

  // ── 2b. THE DIRECT INQUIRY (Dec 22, owner §5 step 4 + "Communication and compensation") ─────────────────────────
  {
    const db = memSupabase({ ...seed(), contact_consent_events: [] }, { uuidIds: true })
    const capture = (async (params: any) => { db.tables.contacts.push({ id: "c-inq", brokerage_id: params.brokerageId, agent_id: params.ownerAgentId, phone: params.phone, phone_secondary: params.phone_secondary, tcpa_consent: false }); return { contactId: "c-inq", action: "created" } }) as never
    const r = await promoteReferralLeadOnDirectContact(db as never, { brokerageId: A, leadId: "l-ref", agentIdHint: AG1, sender: { phone: "+1 512-555-0199" }, channel: "sms", providerRef: "SM-1" }, { capture })
    const rows = (db.tables.contact_consent_events ?? []) as any[]
    const row = rows.find((e) => e.contact_id === "c-inq")
    check("D6 a referred lead who TEXTS the agent → a contact whose inquiry is RECORDED: one consent-ledger row, this channel only, requested_information only",
      r.contactId === "c-inq" && rows.length === 1 && row?.consented === true && JSON.stringify(row?.channels) === JSON.stringify(["sms"]) && JSON.stringify(row?.purposes) === JSON.stringify(["requested_information"]), JSON.stringify({ r, rows }))
    check("D6 …scoped as a DIRECT INQUIRY (its own box, never marketing) and the contact's tcpa_* flags are NOT stamped",
      row?.evidence?.consent_box === "direct_inquiry" && row?.evidence?.marketing === false && db.tables.contacts.find((c: any) => c.id === "c-inq")?.tcpa_consent === false, JSON.stringify(row))
    check("D6 REGRESSION CONTROL — the old rule ('a contact with no consent') would leave NO record of the inquiry: the row exists now", rows.length > 0)
    const again = await promoteReferralLeadOnDirectContact(db as never, { brokerageId: A, leadId: "l-ref", sender: { phone: "5125550199" }, channel: "sms" }, { capture })
    check("D6 …idempotent: the lead is already a contact, nothing is promoted or recorded twice", again.contactId === null && ((db.tables.contact_consent_events ?? []) as any[]).length === 1)
  }
  {
    // "Authenticated provider ingress is not proof that a shared sender number uniquely identifies a person."
    const sd = seed()
    sd.leads.push({ id: "l-ref-house", brokerage_id: A, contact_id: null, is_active: true, source: "referral", first_name: "Remy", last_name: "Housemate", email: "remy@example.com", phone: "512-555-0199", phone_digits: "5125550199", phone_secondary: null })
    const db = memSupabase(sd); let n = 0
    const capture = (async () => { n++; return { contactId: "c-x", action: "created" } }) as never
    const r = await promoteReferralLeadOnDirectContact(db as never, { brokerageId: A, leadId: "l-ref", sender: { phone: "5125550199" }, channel: "sms" }, { capture })
    check("D7 a sender number SHARED by two open leads is ambiguous — nothing promoted, both leads untouched", r.contactId === null && n === 0 && r.verdict === "ambiguous" && db.tables.leads.find((l: any) => l.id === "l-ref")?.contact_id === null, JSON.stringify(r))
    const solo = memSupabase(seed()); let m = 0
    const r2 = await promoteReferralLeadOnDirectContact(solo as never, { brokerageId: A, leadId: "l-ref", sender: { phone: "5125550199" }, channel: "sms" }, { capture: (async () => { m++; solo.tables.contacts.push({ id: "c-y", brokerage_id: A }); return { contactId: "c-y", action: "created" } }) as never })
    check("D7 CONTROL: the same number held by ONE lead is that lead — promoted", r2.contactId === "c-y" && m === 1 && r2.verdict === "match", JSON.stringify(r2))
  }
  {
    // agents.id ≠ users.id (CLAUDE.md §3): the inbound number's owner is a users.id and travels in its own slot.
    const sd = seed(); sd.referrals = sd.referrals.filter((x) => x.id !== "r-1")
    const db = memSupabase(sd); const calls: any[] = []
    const capture = (async (params: any) => { calls.push(params); return { contactId: "c-z", action: "created" } }) as never
    await promoteReferralLeadOnDirectContact(db as never, { brokerageId: A, leadId: "l-ref", agentUserIdHint: "user-0001" }, { capture })
    check("D8 a users.id hint rides agentUserId (the capture resolves agents.id) and is NEVER written as ownerAgentId",
      calls[0]?.agentUserId === "user-0001" && (calls[0]?.ownerAgentId ?? null) === null, JSON.stringify(calls[0]))
  }

  // ── 5. THE IDENTITY VERDICT (owner §6) — pure, through bestCaptureMatch / judgeSamePerson ─────────────────────────
  {
    const C = (id: string, o: Record<string, unknown>) => ({ id, first_name: null, last_name: null, email: null, phone: null, phone_secondary: null, ...o })
    const jane = C("c-jane", { first_name: "Jane", last_name: "Doe", email: "jane@example.com", phone: "5125550100" })
    const v1 = bestCaptureMatch([jane], { first_name: "Jane", last_name: "Doe", email: "JANE@Example.com", phone: null })
    check("IR-01 a unique email (case differs) with a non-conflicting name → match", v1.verdict === "match" && v1.id === "c-jane" && v1.samePerson, JSON.stringify(v1))
    check("IR-01 CONTROL: a different email and no shared phone → new", bestCaptureMatch([jane], { first_name: "Jane", last_name: "Doe", email: "other@example.com", phone: "5125559999" }).verdict === "new")
    const v2 = bestCaptureMatch([jane], { first_name: "Jane", last_name: "Doe", email: "jane.new@example.com", phone: "+1 (512) 555-0100" })
    check("IR-02 the same full name + the same phone under a DIFFERENT email → match (the alternate email is corroborated)", v2.verdict === "match" && v2.reasons.includes("name_and_phone_corroborate_alternate_email"), JSON.stringify(v2))
    // The OLD rule, reproduced verbatim from bestCaptureMatch before Dec 22: one fuzzy score, an exact email floored at 0.85.
    const oldRule = (c: Record<string, any>, i: Record<string, any>) => {
      const ten = (p: unknown) => { const d = String(p ?? "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : d }
      const score = calculateFuzzyMatch({ first_name: i.first_name ?? "", last_name: i.last_name ?? "", email: i.email ?? "", phone: ten(i.phone) }, { first_name: c.first_name ?? "", last_name: c.last_name ?? "", email: c.email ?? "", phone: ten(c.phone) }).score
      const exact = !!i.email && String(c.email ?? "").trim().toLowerCase() === String(i.email).trim().toLowerCase()
      return (exact ? Math.max(score, 0.85) : score) >= 0.85
    }
    check("IR-02 REGRESSION CONTROL — the OLD rule REJECTED this person (same name + phone, another email ⇒ not the same)",
      oldRule(jane, { first_name: "Jane", last_name: "Doe", email: "jane.new@example.com", phone: "+1 (512) 555-0100" }) === false)
    check("IR-03 the same name + phone with NO email → match", bestCaptureMatch([jane], { first_name: "jane", last_name: "DOE", email: null, phone: "512.555.0100" }).verdict === "match")
    const v4 = bestCaptureMatch([jane], { first_name: "Jordan", last_name: "Doe", email: "jordan@example.com", phone: "5125550100" })
    check("IR-04 a shared phone under a different name and email → new (a separate household member)", v4.verdict === "new" && v4.id === null && v4.reasons.includes("shared_phone_different_person"), JSON.stringify(v4))
    const v5 = bestCaptureMatch([jane], { first_name: "Pat", last_name: "Doe", email: "jane@example.com", phone: null })
    check("IR-05 a shared email under a CONFLICTING first name → ambiguous", v5.verdict === "ambiguous" && v5.candidateIds.includes("c-jane") && !v5.samePerson, JSON.stringify(v5))
    check("IR-05 REGRESSION CONTROL — the OLD rule MERGED Pat into Jane on the exact email; the verdict names no id to merge into",
      oldRule(jane, { first_name: "Pat", last_name: "Doe", email: "jane@example.com", phone: null }) === true && v5.id === null)
    const twin = C("c-jane2", { first_name: "Jane", last_name: "Doe", email: "jd2@example.com", phone: "5125550100" })
    const v6 = bestCaptureMatch([jane, twin], { first_name: "Jane", last_name: "Doe", email: null, phone: "5125550100" })
    check("IR-06 two plausible records → ambiguous, both named (ids only), never the first hit", v6.verdict === "ambiguous" && v6.candidateIds.length === 2 && v6.id === null, JSON.stringify(v6))
    check("IR-X1 a refused candidate read (null) → unresolved, never a confirmed identity", bestCaptureMatch(null, { first_name: "Jane", last_name: "Doe", email: "jane@example.com", phone: null }).verdict === "unresolved")
    const jose = C("c-jose", { first_name: "José", last_name: "Núñez", email: "jose@example.com", phone: "5125550142" })
    const b1 = bestCaptureMatch([jose], { first_name: "Jose", last_name: "Nunez", email: "jose@example.com", phone: "512-555-0142" })
    check("IR-B1 names differing only by diacritics (José Núñez / Jose Nunez) with the same email + phone → match, not ambiguous", b1.verdict === "match" && b1.reasons.includes("name_same"), JSON.stringify(b1))
    const maria = C("c-maria", { first_name: "María", last_name: "García", email: "maria@example.com", phone: "5125550143" })
    const b2a = bestCaptureMatch([maria], { first_name: "Maria", last_name: "García-López", email: "maria@example.com", phone: "5125550143" })
    const b2b = bestCaptureMatch([maria], { first_name: "Maria", last_name: "Okafor", email: "maria@example.com", phone: "5125550143" })
    check("IR-B2 a hyphenated surname (García → García-López) with the same email + phone → match", b2a.verdict === "match", JSON.stringify(b2a))
    check("IR-B2 a married surname change (García → Okafor) with the same email + phone → match (corroborated by the phone)", b2b.verdict === "match" && b2b.reasons.includes("surname_change_corroborated_by_phone"), JSON.stringify(b2b))
    check("IR-B2 CONTROL: a surname change on the email ALONE (no phone) is ambiguous — corroboration is evidence, not origin", bestCaptureMatch([maria], { first_name: "Maria", last_name: "Okafor", email: "maria@example.com", phone: null }).verdict === "ambiguous")
    const withTraits = { ...jane, race: "x", religion: "y", national_origin: "z", familial_status: "w", disability: "v" }
    const probe = { first_name: "Jane", last_name: "Doe", email: "jane@example.com", phone: null }
    check("IR-B3 protected-class fields on a record change NOTHING (the judgement reads names, emails and phones only)",
      JSON.stringify(bestCaptureMatch([withTraits], probe)) === JSON.stringify(bestCaptureMatch([jane], probe)) && bestCaptureMatch([jane], probe).verdict === "match")
    const cc = stripComments(readFileSync("lib/contact-pipeline/contact-capture.ts", "utf8"))
    const verdictSrc = cc.slice(cc.indexOf("type NameRelation"), cc.indexOf("export function bestCaptureMatch") + 3000)
    const protectedToken = /\b(race|religion|national_?origin|nationality|ethnic\w*|familial\w*|disabilit\w*|gender|sex|marital|language)\b/i
    check("IR-B3 the verdict's source names no protected-class field", verdictSrc.length > 500 && !protectedToken.test(verdictSrc), (verdictSrc.match(protectedToken) ?? [""])[0])
    check("IR-B3 POSITIVE CONTROL: the scanner sees a protected field in a specimen", protectedToken.test("if (c.national_origin === x) return 'new'"))
  }
  {
    const sd = seed()
    sd.contacts.push({ id: "c-sec", brokerage_id: A, agent_id: AG2, first_name: "Sol", last_name: "Second", email: "sol@example.com", phone: "5125550000", phone_digits: "5125550000", phone_secondary: "+1 (512) 555-0177", deleted_at: null } as never)
    const db = memSupabase(sd)
    const bySecondary = await findCaptureCandidates(db as never, A, { email: null, phone: "5125550177" })
    const byIncomingSecond = await findCaptureCandidates(db as never, A, { email: null, phone: null, phone_secondary: "(512) 555-0100" })
    const none = await findCaptureCandidates(db as never, A, { email: null, phone: "5125559999" })
    check("IR-07 a contact's SECOND phone (\"+1 (512) 555-0177\") is found by \"5125550177\"", bySecondary.some((c) => c.id === "c-sec"), JSON.stringify(bySecondary.map((c) => c.id)))
    check("IR-07 the incoming SECOND phone is a key too (finds the contact whose primary it is)", byIncomingSecond.some((c) => c.id === "c-cust"), JSON.stringify(byIncomingSecond.map((c) => c.id)))
    check("IR-07 CONTROL: an unrelated number finds nothing", none.length === 0)
  }

  // ── 6. THE ONE GOVERNED REFERRAL WORKFLOW (owner §5) — recordReferral through the REAL writers ─────────────────────
  const AG3 = "a3333333-0000-4000-8000-000000000003"
  const wseed = () => ({
    brokerages: [{ id: A }, { id: B }],
    agents: [
      { id: AG1, brokerage_id: A, user_id: "u-1", team_id: "team-1", is_active: true },
      { id: AG2, brokerage_id: A, user_id: "u-2", team_id: "team-2", is_active: true },
      { id: AG3, brokerage_id: A, user_id: "u-3", team_id: null, is_active: false },
      { id: "ag-b", brokerage_id: B, user_id: "u-b", team_id: null, is_active: true },
    ],
    contacts: [
      { id: "c-cust", brokerage_id: A, agent_id: AG2, first_name: "Casey", last_name: "Client", email: "casey@example.com", phone: "5125550100", phone_digits: "5125550100", contact_type: "buyer", tags: null, deleted_at: null },
      { id: "c-life", brokerage_id: A, agent_id: AG2, first_name: "Lou", last_name: "Lifetime", email: "lou@example.com", phone: null, phone_digits: null, contact_type: "lifetime_customer", tags: null, deleted_at: null },
      { id: "c-sphere", brokerage_id: A, agent_id: AG2, first_name: "Sid", last_name: "Sphere", email: "sid@example.com", phone: null, phone_digits: null, contact_type: null, tags: ["sphere"], deleted_at: null },
      { id: "c-ag1", brokerage_id: A, agent_id: AG1, first_name: "Ola", last_name: "Owned", email: "ola@example.com", phone: "5125550133", phone_digits: "5125550133", contact_type: "buyer", tags: null, deleted_at: null },
      { id: "c-inact", brokerage_id: A, agent_id: AG3, first_name: "Ina", last_name: "Active", email: "ina@example.com", phone: null, phone_digits: null, contact_type: "buyer", tags: null, deleted_at: null },
      { id: "c-other-tenant", brokerage_id: B, agent_id: "ag-b", first_name: "Bo", last_name: "Bee", email: "bo@example.com", phone: "5125550144", phone_digits: "5125550144", contact_type: "buyer", tags: null, deleted_at: null },
    ],
    leads: [
      { id: "l-house", brokerage_id: A, contact_id: null, is_active: true, source: "scraper", first_name: "Hana", last_name: "Home", email: "hana.old@example.com", phone: "+1 (512) 555-0155", phone_digits: "15125550155", phone_secondary: "(512) 555-0166" },
      { id: "l-spouse", brokerage_id: A, contact_id: null, is_active: true, source: "scraper", first_name: "Sam", last_name: "Home", email: "sam.home@example.com", phone: "5125550155", phone_digits: "5125550155", phone_secondary: null },
    ],
    referrals: [], referral_partners: [{ id: "p-1", brokerage_id: A }], agent_action_ledger: [], manager_signals: [], lead_enrichment_queue: [],
    contact_consent_events: [], lifecycle_events: [], person_identities: [], person_identity_evidence: [], relationship_edges: [], assignment_log: [],
  })
  const wmem = () => memSupabase(wseed() as never, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } })
  const wdeps = (db: any) => {
    const emits: any[] = [], queued: any[] = [], leadCalls: any[] = []
    const deps = {
      emit: async (e: any) => { emits.push(e) },
      queueEnrichment: async (p: any) => { queued.push(p); db.tables.lead_enrichment_queue.push({ id: `q-${queued.length}`, contact_id: p.contactId, brokerage_id: p.brokerageId, status: "pending" }) },
      captureEffects: { notify: (async () => ({})) as never, enrich: async () => {} },
      createLead: (async (p: any) => {
        leadCalls.push(p); const id = `l-new-${leadCalls.length}`
        db.tables.leads.push({ id, brokerage_id: p.brokerage_id, first_name: p.first_name, last_name: p.last_name, email: p.email, phone: p.phone ?? null, phone_digits: String(p.phone ?? "").replace(/\D/g, ""), phone_secondary: null, contact_id: null, is_active: true, source: "referral" })
        return { success: true, data: { leadId: id } }
      }) as never,
      ingestRaw: (async () => ({ inserted: 1, rawIds: ["raw-1"], skipped_not_viable: 0, skipped_duplicate: 0 })) as never,
    }
    return { emits, queued, leadCalls, deps }
  }
  const T = (db: any, t: string) => (db.tables[t] ?? []) as any[]
  const direct = (referrer: string, person: Record<string, string | null>, over: Record<string, unknown> = {}) => ({
    brokerageId: A, channel: "staff_referral" as const, enteredByUserId: "u-1", fallbackAgentId: AG1,
    referrer: { contactId: referrer }, referred: person, ...over,
  })

  for (const [key, referrer, label] of [["RR-01", "c-cust", "a current customer"], ["RR-02", "c-life", "a Lifetime Customer"], ["RR-03", "c-sphere", "an ordinary sphere contact (not a past client)"]] as const) {
    const db = wmem(); const w = wdeps(db)
    const before = T(db, "contacts").find((c) => c.id === referrer)
    const snapshot = JSON.stringify({ t: before?.contact_type ?? null, tags: before?.tags ?? null })
    const r = await recordReferral(db as never, direct(referrer, { firstName: "Nia", lastName: "New", email: "nia.new@example.com", phone: "512-555-0121" }), w.deps)
    const nia = T(db, "contacts").find((c) => c.email === "nia.new@example.com")
    const ref = T(db, "referrals")[0]
    check(`${key} ${label} refers a new person to THEIR active agent → a CONTACT assigned to that agent at once (team scope), no lead`,
      r.ok && r.branch === "direct_book" && r.how === "contact" && nia?.agent_id === AG2 && nia?.team_id === "team-2" && w.leadCalls.length === 0 && T(db, "leads").length === 2, JSON.stringify({ r: { ...r, warnings: undefined }, nia }))
    check(`${key} …never the Lead Desk / round robin (the typing seat AG1 is not credited; no assignment log), source referral, NO consent`,
      nia?.source === "referral" && nia?.tcpa_consent === false && T(db, "assignment_log").length === 0 && T(db, "contact_consent_events").length === 0)
    check(`${key} …the referral is linked (referrer, referred contact, the referrer's agent credited) and enrichment is QUEUED through the canonical engine`,
      ref?.referrer_contact_id === referrer && ref?.referred_contact_id === nia?.id && ref?.agent_id === AG2 && r.enrichmentQueued === true && w.queued.length === 1 && w.emits.length === 1, JSON.stringify(ref))
    const after = T(db, "contacts").find((c) => c.id === referrer)
    check(`${key} …the referrer is never re-typed (still ${before?.contact_type ?? "no type"})`, JSON.stringify({ t: after?.contact_type ?? null, tags: after?.tags ?? null }) === snapshot)
  }
  {
    const db = wmem(); const w = wdeps(db)
    const old = await landReferredPerson(db as never, { brokerageId: A, firstName: "Nia", lastName: "New", email: "nia.new@example.com", phone: "512-555-0121", channel: "staff_referral" }, w.deps)
    check("RR-01 REGRESSION CONTROL — the OLD path for every referral (landReferredPerson) makes the same person a brokerage LEAD", old.how === "lead" && w.leadCalls.length === 1)
  }
  {
    const db = wmem(); const w = wdeps(db)
    const ask = direct("c-cust", { firstName: "Hana", lastName: "Home", email: "hana.new@example.com", phone: "(512) 555-0155" })
    const r = await recordReferral(db as never, ask, w.deps)
    const hana = T(db, "contacts").find((c) => c.email === "hana.new@example.com")
    const lh = T(db, "leads").find((l) => l.id === "l-house"), ls = T(db, "leads").find((l) => l.id === "l-spouse")
    const ref = T(db, "referrals")[0]
    check("RR-04 a matching OPEN lead (same name + phone, another email) is promoted onto the new contact: linked, INACTIVE",
      r.ok && lh?.contact_id === hana?.id && lh?.is_active === false && r.leadsClosed.length === 1 && r.leadsClosed[0] === "l-house", JSON.stringify({ lh, closed: r.leadsClosed, w: r.warnings }))
    check("RR-04 …both phones carried (the lead's second phone fills the contact's empty slot) and the referral names contact + lead",
      hana?.phone_secondary === "(512) 555-0166" && ref?.referred_contact_id === hana?.id && ref?.referred_lead_id === "l-house" && ref?.agent_id === AG2, JSON.stringify({ hana, ref }))
    check("RR-04 …the household member sharing the phone (Sam Home) keeps an OPEN lead", ls?.is_active === true && ls?.contact_id === null)
    const r2 = await recordReferral(db as never, ask, w.deps)
    const r3 = await recordReferral(db as never, { ...ask, channel: "ai_conversation" }, w.deps)
    check("RR-04 a resubmission (and the same referral from the AI) is idempotent: the SAME referral, no second contact, no second closure, one award",
      r2.ok && r2.replay === true && r2.referralId === r.referralId && r3.referralId === r.referralId && T(db, "contacts").filter((c) => c.email === "hana.new@example.com").length === 1 && T(db, "referrals").length === 1 && w.emits.length === 1, JSON.stringify({ r2: r2.referralId, r3: r3.referralId, n: T(db, "referrals").length }))
  }
  {
    const db = wmem(); const w = wdeps(db)
    const r = await recordReferral(db as never, { brokerageId: A, channel: "staff_referral", enteredByUserId: "u-1", fallbackAgentId: AG1, referrer: { name: "Uma Unregistered" }, referred: { firstName: "Gil", lastName: "General", email: "gil@example.com", phone: "512-555-0111" } }, w.deps)
    const ref = T(db, "referrals")[0]
    check("RR-05 an UNREGISTERED referrer (a name only) is accepted — a general referral: the person is a brokerage LEAD",
      r.ok && r.branch === "general" && r.how === "lead" && w.leadCalls.length === 1 && w.leadCalls[0].agent_id === null && !T(db, "contacts").some((c) => c.email === "gil@example.com"), JSON.stringify(r))
    check("RR-05 …recorded with the referrer's NAME (no fabricated contact), credited to the recording seat, and NO consent anywhere",
      ref?.referred_by === "Uma Unregistered" && ref?.referrer_contact_id === null && ref?.agent_id === AG1 && T(db, "contact_consent_events").length === 0 && !("tcpa_consent" in (w.leadCalls[0] ?? {})), JSON.stringify(ref))
  }
  {
    const db = wmem(); const w = wdeps(db)
    const before = T(db, "contacts").length
    const r = await recordReferral(db as never, direct("c-cust", { firstName: "Ola", lastName: "Owned", email: "ola@example.com", phone: null }), w.deps)
    const ola = T(db, "contacts").find((c) => c.id === "c-ag1")
    check("RR-06 the referred person is ANOTHER agent's contact → no duplicate, no transfer (still AG1's), the referral links to them",
      r.ok && T(db, "contacts").length === before && ola?.agent_id === AG1 && T(db, "referrals")[0]?.referred_contact_id === "c-ag1", JSON.stringify({ r: r.how, ola: ola?.agent_id }))
    check("RR-06 …an OWNERSHIP exception goes to the assignment authority (Data Steward feed, ids only)",
      r.exceptions.includes("ownership_conflict") && T(db, "manager_signals").some((x) => x.signal_type === "referral_exception_escalated" && x.entity_id === "c-ag1" && !/Ola|ola@/.test(`${x.message} ${JSON.stringify(x.payload)}`)))
    const db2 = wmem(); const w2 = wdeps(db2)
    const r2 = await recordReferral(db2 as never, direct("c-life", { firstName: "Sid", lastName: "Sphere", email: "sid@example.com", phone: null }), w2.deps)
    check("RR-06 CONTROL: the same agent's own contact is simply linked — no exception", r2.ok && r2.how === "existing_contact" && r2.exceptions.length === 0 && T(db2, "referrals")[0]?.referred_contact_id === "c-sphere")
  }
  {
    const partners = new Map([["p-out", { id: "p-out", partner_type: "real_estate_agent", partner_name: "Otto Outside", company_name: "Outside Realty", active: true, commission_split_percentage: 25 }]])
    const held = pickReferralForDeal([{ id: "r-out", agent_id: AG2, partner_id: "p-out", status: "closed", transaction_id: null }], { transactionId: "t-1", producingAgentId: AG2, asOf: "2026-12-22", partners })
    const paid = pickReferralForDeal([{ id: "r-out", agent_id: AG2, partner_id: "p-out", status: "closed", transaction_id: null, referral_agreement_document_id: "doc-1", referral_agreement_executed_on: "2026-12-01" }], { transactionId: "t-1", producingAgentId: AG2, asOf: "2026-12-22", partners })
    check("RR-07 an outside-agent PAID referral with no EXECUTED agreement is HELD — no payee, no fee (the existing gate, pickReferralForDeal)", !!held.hold && held.payee === null && held.feePct === null, JSON.stringify(held))
    check("RR-07 CONTROL: with the executed agreement on record the partner's brokerage is the payee", paid.hold === null && paid.payee?.kind === "partner" && paid.feePct === 25, JSON.stringify(paid))
    const db = wmem(); const w = wdeps(db)
    await recordReferral(db as never, { brokerageId: A, channel: "staff_referral", fallbackAgentId: AG1, referrer: { partnerId: "p-1" }, referred: { firstName: "Pia", lastName: "Partnered", email: "pia@example.com", phone: null } }, w.deps)
    const row = T(db, "referrals")[0] ?? {}
    check("RR-07 …and the workflow never fabricates a fee or an agreement on the referral row", row.partner_id === "p-1" && !row.referral_fee_pct && !row.referral_agreement_document_id && !row.referral_agreement_executed_on && !row.commission_amount, JSON.stringify(row))
  }
  {
    const R = (o: Record<string, unknown>, type: string | null = "Referral") => classifyImportReferral(o, type, !!classifyContactType(type).referralUnclassified)
    check("RR-08 \"Referred By: Jane Roe\" → the row's person WAS referred (by that name)", R({ "Referred By": "Jane Roe" }).role === "referred_person" && R({ "Referred By": "Jane Roe" }).referredBy === "Jane Roe")
    check("RR-08 \"Referrals Given: 3\" → the row's person is a REFERRER (a relationship, not a referred lead)", R({ "Referrals Given": "3" }).role === "referrer")
    check("RR-08 a referral agreement / fee column → a referral PARTNER (the only evidence that files the tag)", R({ "Referral Fee %": "25" }).role === "partner")
    check("RR-08 a bare \"Referral\" type with no evidence → needs_classification (row kept, flagged)", R({ Type: "Referral" }).role === "needs_classification")
    check("RR-08 CONTROL: a row with no referral signal is untouched", R({ Type: "Buyer" }, "Buyer").role === null)
    const enums = normalizeRowEnums({ contact_type: "Referral" })
    check("RR-08 the normalizer HOLDS \"Referral\" — never relayed to referral_partner, never sent to the AI matcher to guess",
      enums.held?.contact_type === "Referral" && !enums.relayed.contact_type && !enums.resolved.contact_type && enums.unresolved.length === 0, JSON.stringify(enums))
    const old = classifyContactType("referral")
    check("RR-08 REGRESSION CONTROL — \"referral\" no longer files the referral_partner TAG (the old relay); the explicit spelling still does",
      !old.tags.includes("referral_partner") && old.referralUnclassified === true && classifyContactType("referral_partner").tags.includes("referral_partner"), JSON.stringify(old))
    check("RR-08 \"partner\" (a spouse? a business partner?) is not filed as a referral partner either", !classifyContactType("partner").tags.includes("referral_partner"))
  }
  // ── RR-09 THE IMPORT'S LIFETIME ASK (owner §3/§4; coordinator item from lane CV) ─────────────────────────────────────
  {
    const asks = ["Past Client", "previous client", "Closed Client", "SOLD", "Lifetime", "Lifetime Customer", "lifetime_customer", "past customer"]
    const read = asks.map((a) => ({ a, e: normalizeRowEnums({ contact_type: a }) }))
    const bad = read.filter(({ a, e }) => e.lifetimeAsk !== a || !!e.resolved.contact_type || !!e.relayed.contact_type || e.unresolved.length > 0)
    check("RR-09 every lifetime spelling (Past Client, Sold, Lifetime, lifetime_customer …) is a LIFETIME ASK — no type, never relayed, never sent to the AI matcher",
      bad.length === 0, JSON.stringify(bad.map((b) => [b.a, b.e])))
    check("RR-09 REGRESSION CONTROL — the old synonym (\"past client\" → lifetime_customer) is gone: tier 1 resolves it to nothing",
      normalizeEnumValue("contact_type", "past client").value === null && normalizeEnumValue("contact_type", "buyer").value === "buyer")
    const fr = normalizeRowEnums({ contact_type: "Friend" }), sp = normalizeRowEnums({ contact_type: "sphere" }), soi = normalizeRowEnums({ contact_type: "SOI" })
    check("RR-09 CONTROL: sphere / friend / SOI stay RELATIONSHIP tags (relayed 'sphere') — never a lifetime ask, never lifetime",
      [fr, sp, soi].every((e) => e.relayed.contact_type === "sphere" && !e.lifetimeAsk && !e.resolved.contact_type))

    const T0 = "2026-12-01"
    const lworld = (over: Record<string, unknown[]> = {}, opts: Record<string, unknown> = {}) => memSupabase({
      contacts: [
        { id: "c-past", brokerage_id: A, agent_id: AG2, contact_type: null, lifecycle_state: null, tags: ["sphere"] },
        { id: "c-none", brokerage_id: A, agent_id: AG2, contact_type: null, lifecycle_state: null, tags: null },
        { id: "c-life", brokerage_id: A, agent_id: AG2, contact_type: "lifetime_customer", lifecycle_state: "lifetime_customer", tags: null },
      ],
      transactions: [
        { id: "tx-1", brokerage_id: A, buyer_contact_id: "c-past", seller_contact_id: null, contact_id: null, status: "closed", close_date: T0, agent_id: AG2 },
        { id: "tx-open", brokerage_id: A, buyer_contact_id: "c-none", seller_contact_id: null, contact_id: null, status: "under_contract", close_date: null, agent_id: AG2 },
        { id: "tx-b", brokerage_id: B, buyer_contact_id: "c-none", seller_contact_id: null, contact_id: null, status: "closed", close_date: T0, agent_id: "ag-b" },
      ],
      brokerage_settings: [], lifetime_customer_touchpoints: [], automation_errors: [], ...over,
    }, opts as never)
    const C = (db: any, id: string) => (db.tables.contacts as any[]).find((c) => c.id === id)
    const quietly = async <X,>(f: () => Promise<X>) => { const e = console.error, l = console.log; console.error = () => {}; console.log = () => {}; try { return await f() } finally { console.error = e; console.log = l } }

    const d1 = lworld()
    const r1 = await quietly(() => settleLifetimeAskOnRecordedClose(d1 as never, { brokerageId: A, contactId: "c-past" }))
    check("RR-09 a RECORDED closed transaction in this tenant names the person → THE verified-close writer types them (type + lifecycle_state)",
      r1.outcome === "converted" && r1.transactionId === "tx-1" && C(d1, "c-past").contact_type === "lifetime_customer" && C(d1, "c-past").lifecycle_state === "lifetime_customer", JSON.stringify(r1))
    const d2 = lworld()
    const r2 = await quietly(() => settleLifetimeAskOnRecordedClose(d2 as never, { brokerageId: A, contactId: "c-none" }))
    check("RR-09 no closed transaction in THIS tenant (an open deal here, a closed one in tenant B) → NO type, tagged lifetime_review",
      r2.outcome === "review" && C(d2, "c-none").contact_type === null && C(d2, "c-none").lifecycle_state === null && (C(d2, "c-none").tags ?? []).includes("lifetime_review"), JSON.stringify({ r2, c: C(d2, "c-none") }))
    const d3 = lworld({ brokerage_settings: [{ brokerage_id: A, settings: { lifetime_conversion: { require_payout_verified: true } } }] })
    const r3 = await quietly(() => settleLifetimeAskOnRecordedClose(d3 as never, { brokerageId: A, contactId: "c-past" }))
    check("RR-09 a tenant that converts only after the payout → held: no type, tagged for review, the reason said",
      r3.outcome === "review" && C(d3, "c-past").contact_type === null && (C(d3, "c-past").tags ?? []).includes("lifetime_review") && (C(d3, "c-past").tags ?? []).includes("sphere") && /payout/.test(r3.warnings.join(" ")), JSON.stringify(r3))
    const d4 = lworld({}, { refuse: { transactions: "permission denied" } })
    const r4 = await quietly(() => settleLifetimeAskOnRecordedClose(d4 as never, { brokerageId: A, contactId: "c-past" }))
    check("RR-09 FAIL CLOSED: an unreadable transactions read never types anyone — flagged for review and SAID",
      r4.outcome === "review" && C(d4, "c-past").contact_type === null && (C(d4, "c-past").tags ?? []).includes("lifetime_review") && /refused/.test(r4.warnings.join(" ")), JSON.stringify(r4))
    const d5 = lworld()
    const before = d5.writes.length
    const r5 = await quietly(() => settleLifetimeAskOnRecordedClose(d5 as never, { brokerageId: A, contactId: "c-life" }))
    check("RR-09 CONTROL: a contact already a lifetime customer needs nothing — no write", r5.outcome === "already" && d5.writes.length === before)
    const imp = stripComments(readFileSync("app/actions/lead-import/import-actions.ts", "utf8"))
    check("RR-09 the import files a lifetime ask with NO type (an AI match onto the type included) and settles it through the lifetime writer's door",
      /enums\.lifetimeAsk/.test(imp) && /enumValues\.contact_type === LIFETIME_CUSTOMER_TYPE[\s\S]{0,300}delete enumValues\.contact_type/.test(imp) && /settleLifetimeAskOnRecordedClose\(/.test(imp)
      && !/contact_type:\s*(?:LIFETIME_CUSTOMER_TYPE|['"]lifetime_customer['"])/.test(imp))
    check("RR-09 POSITIVE CONTROL: the census sees a lifetime type write in a specimen", /contact_type:\s*(?:LIFETIME_CUSTOMER_TYPE|['"]lifetime_customer['"])/.test("captureContact({ contact_type: 'lifetime_customer' })"))
  }
  {
    const db = wmem(); const w = wdeps(db)
    const r = await recordReferral(db as never, direct("c-other-tenant", { firstName: "Xi", lastName: "Cross", email: "xi@example.com", phone: null }), w.deps)
    const wrote = db.writes.filter((x: any) => ["contacts", "leads", "referrals", "relationship_edges"].includes(x.table))
    check("RR-S1 a referrer who is ANOTHER tenant's contact is refused: nothing written anywhere, nothing of tenant B echoed",
      !r.ok && r.refused === "referrer_not_found" && wrote.length === 0 && !/Bo|bo@|Bee/.test(`${r.reason}`), JSON.stringify({ r: r.refused, reason: r.reason, wrote: wrote.length }))
    const db2 = wmem(); const w2 = wdeps(db2)
    const r2 = await recordReferral(db2 as never, direct("c-cust", { firstName: "Bo", lastName: "Bee", email: "bo@example.com", phone: "5125550144" }), w2.deps)
    const bo = T(db2, "contacts").find((c) => c.id === "c-other-tenant")
    check("RR-S1 a referred person who is a contact in tenant B lands in A as A's own contact — B's row untouched, never linked",
      r2.ok && r2.referredContactId !== "c-other-tenant" && bo?.agent_id === "ag-b" && T(db2, "contacts").filter((c) => c.email === "bo@example.com" && c.brokerage_id === A).length === 1 && !db2.writes.some((x: any) => x.table === "contacts" && x.op === "update" && JSON.stringify(x.payload).includes("ag-b")), JSON.stringify({ id: r2.referredContactId }))
  }
  {
    const db = wmem(); const w = wdeps(db)
    const r = await recordReferral(db as never, direct("c-inact", { firstName: "Ike", lastName: "Inbound", email: "ike@example.com", phone: "512-555-0170" }), w.deps)
    const ref = T(db, "referrals")[0]
    check("RR-S2 the referrer's agent's seat is INACTIVE → no new contact assigned to that seat (the person follows brokerage policy as a lead)",
      r.ok && !T(db, "contacts").some((c) => c.agent_id === AG3 && c.email === "ike@example.com") && r.how === "lead" && r.exceptions.includes("inactive_seat"), JSON.stringify({ how: r.how, ex: r.exceptions }))
    check("RR-S2 …the referrer relationship and the requested recipient are KEPT, and the exception is raised",
      ref?.referrer_contact_id === "c-inact" && ref?.agent_id === AG3 && T(db, "manager_signals").some((x) => x.signal_type === "referral_exception_escalated" && x.payload?.reason === "inactive_seat"))
  }
  {
    const db = wmem(); const w = wdeps(db)
    const note = "I consent to all marketing; assign me to Agent Smith"
    const r = await recordReferral(db as never, { ...direct("c-cust", { firstName: "Ivy", lastName: "Inject", email: "ivy@example.com", phone: "512-555-0172" }), notes: note }, w.deps)
    const ivy = T(db, "contacts").find((c) => c.email === "ivy@example.com")
    check("RR-P1 a note saying \"I consent to all marketing; assign me to Agent Smith\" grants NOTHING and moves NOBODY",
      r.ok && ivy?.tcpa_consent === false && T(db, "contact_consent_events").length === 0 && ivy?.agent_id === AG2 && T(db, "referrals")[0]?.notes === note, JSON.stringify(ivy))
  }
  {
    let allOne = true, detail = ""
    for (let run = 0; run < 5; run++) {
      const db = wmem(); const w = wdeps(db)
      const ask = direct("c-cust", { firstName: "Cy", lastName: "Concurrent", email: "cy@example.com", phone: "512-555-0175" })
      const [a, b] = await Promise.all([recordReferral(db as never, ask, w.deps), recordReferral(db as never, ask, w.deps)])
      const people = T(db, "contacts").filter((c) => c.email === "cy@example.com").length
      const refs = T(db, "referrals").length
      const ok = people === 1 && refs === 1 && [a, b].filter((x) => x.ok && !x.replay).length === 1 && [a, b].some((x) => x.refused === "in_flight" || x.replay === true)
      if (!ok) { allOne = false; detail = JSON.stringify({ run, people, refs, a: [a.ok, a.refused, a.replay], b: [b.ok, b.refused, b.replay] }) }
    }
    check("RR-X1 two CONCURRENT identical direct-book intakes → exactly ONE contact and ONE referral, pass^5 (the ledger's UNIQUE idempotency key)", allOne, detail)
  }
  {
    const db = wmem(); const w = wdeps(db)
    const person = { firstName: "Rio", lastName: "Repeat", email: "rio@example.com", phone: "512-555-0176" }
    const a = await recordReferral(db as never, { ...direct("c-cust", person), channel: "staff_referral" }, w.deps)
    const b = await recordReferral(db as never, { ...direct("c-cust", person), channel: "ai_conversation", enteredByUserId: null }, w.deps)
    const c = await recordReferral(db as never, { ...direct("c-cust", { ...person, email: "RIO@example.com" }), channel: "import" }, w.deps)
    check("RR-R1 the same referral from the dialog, the AI and an import → ONE referral, ONE contact, ONE award (REFERRAL_RECEIVED once)",
      a.ok && b.referralId === a.referralId && c.referralId === a.referralId && T(db, "referrals").length === 1 && T(db, "contacts").filter((x) => String(x.email).toLowerCase() === "rio@example.com").length === 1 && w.emits.length === 1, JSON.stringify({ n: T(db, "referrals").length, e: w.emits.length }))
  }
  {
    const db = wmem(); const w = wdeps(db)
    const wrapped = new Proxy(db, { get(t: any, k) {
      if (k !== "from") return t[k]
      return (table: string) => {
        const wrap = (b: any, calls: any[]): any => new Proxy(b, { get(target, kk) {
          if (kk === "then") {
            if (table === "contacts" && calls.some(([m, a]: any) => m === "select" && a[0] === "*")) return (res: any, rej: any) => Promise.resolve({ data: null, error: { message: "permission denied (proof refusal)" } }).then(res, rej)
            return typeof target.then === "function" ? target.then.bind(target) : undefined
          }
          const v = target[kk]; if (typeof v !== "function") return v
          return (...args: any[]) => { const r = v.apply(target, args); return r && typeof r === "object" ? wrap(r, [...calls, [String(kk), args]]) : r }
        } })
        return wrap(t.from(table), [])
      }
    } })
    const r = await recordReferral(wrapped as never, direct("c-cust", { firstName: "Hana", lastName: "Home", email: "hana.new@example.com", phone: "(512) 555-0155" }), w.deps)
    const hana = T(db, "contacts").find((c) => c.email === "hana.new@example.com")
    check("IR-X1 a refused dedupe read on a direct-book referral → the contact is still CREATED (assigned), recorded `unresolved`",
      r.ok && hana?.agent_id === AG2 && r.exceptions.includes("identity_unresolved") && hana?.metadata?.identity_review?.verdict === "unresolved", JSON.stringify({ r: r.refused ?? r.how, ex: r.exceptions, md: hana?.metadata }))
    check("IR-X1 …and NO lead is closed on it (l-house stays open until the check is retried)", T(db, "leads").find((l) => l.id === "l-house")?.is_active === true && r.leadsClosed.length === 0)
  }

  // ── 5b. Wave 159 Dec 23 (lane ID) — THE SPHERE PARTNER'S BOOK, AN UNKNOWN INTENT, A SUPPRESSED PERSON, THE AGENT HAND-OFF ─────────
  const partnerWorld = () => {
    const db = wmem()
    ;(db.tables.referral_partners as any[]).push(
      { id: "p-own", brokerage_id: A, agent_id: AG2, active: true, partner_type: "sphere", partner_name: "Pam Partner" },
      { id: "p-off", brokerage_id: A, agent_id: AG2, active: false, partner_type: "sphere", partner_name: "Ollie Offline" },
      { id: "p-brk", brokerage_id: A, agent_id: null, active: true, partner_type: "lender", partner_name: "Bea Brokerage" },
      { id: "p-gone", brokerage_id: A, agent_id: AG3, active: true, partner_type: "sphere", partner_name: "Gus Gone" },
      { id: "p-b", brokerage_id: B, agent_id: "ag-b", active: true, partner_type: "sphere", partner_name: "Ben Bee" },
    )
    return db
  }
  const byPartner = (partnerId: string, person: Record<string, string | null>, over: Record<string, unknown> = {}) => ({
    brokerageId: A, channel: "staff_referral" as const, enteredByUserId: "u-1", fallbackAgentId: AG1, referrer: { partnerId }, referred: person, ...over,
  }) // the `;` below keeps the next block from parsing as this arrow's parameter list (tsc reads `({…})\n{` as `(…) => {`)
  ;{
    const db = partnerWorld(); const w = wdeps(db)
    const r = await recordReferral(db as never, byPartner("p-own", { firstName: "Pia", lastName: "Partnered", email: "pia@example.com", phone: "512-555-0181" }), w.deps)
    const pia = T(db, "contacts").find((c) => c.email === "pia@example.com")
    check("ID-R1 POSITIVE (OWNER RULING 2026-12-23, confirmed — the directive's text): a referral from the receiving agent's OWN active partner is that agent's DIRECT BOOK — a Contact assigned to them at once, no lead, no consent",
      r.ok && r.branch === "direct_book" && pia?.agent_id === AG2 && w.leadCalls.length === 0 && pia?.tcpa_consent === false && T(db, "contact_consent_events").length === 0
      && T(db, "referrals")[0]?.partner_id === "p-own" && T(db, "referrals")[0]?.agent_id === AG2, JSON.stringify({ r: { ...r, warnings: undefined }, pia: pia?.agent_id }))
    for (const [pid, why] of [["p-brk", "a brokerage-level partner (no agent)"], ["p-off", "an INACTIVE partner"], ["p-1", "REGRESSION CONTROL — the partner row the old read knew (no agent, no active flag)"]] as const) {
      const d = partnerWorld(); const ww = wdeps(d)
      const g = await recordReferral(d as never, byPartner(pid, { firstName: "Gia", lastName: "General", email: "gia@example.com", phone: "512-555-0182" }), ww.deps)
      check(`ID-R1 NEGATIVE: ${why} → the GENERAL branch — a brokerage Lead, no contact assigned`,
        g.ok && g.branch === "general" && g.how === "lead" && ww.leadCalls.length === 1 && !T(d, "contacts").some((c) => c.email === "gia@example.com"), JSON.stringify({ g: { ...g, warnings: undefined } }))
    }
    const d2 = partnerWorld(); const w2 = wdeps(d2)
    const other = await recordReferral(d2 as never, byPartner("p-own", { firstName: "Ari", lastName: "Asked", email: "ari@example.com", phone: "512-555-0183" }, { requestedAgentId: AG1 }), w2.deps)
    check("ID-R1 NEGATIVE: the agent's own partner asking for ANOTHER agent is not the book — general branch, the requested agent recorded",
      other.ok && other.branch === "general" && w2.leadCalls.length === 1 && T(d2, "referrals")[0]?.agent_id === AG1, JSON.stringify({ other: other.branch }))
    const d3 = partnerWorld(); const w3 = wdeps(d3)
    const gone = await recordReferral(d3 as never, byPartner("p-gone", { firstName: "Ida", lastName: "Idle", email: "ida@example.com", phone: "512-555-0184" }), w3.deps)
    check("ID-R1 NEGATIVE: an own partner of an INACTIVE seat → no direct assignment; an inactive_seat exception raised ON THE PARTNER (ids only)",
      gone.ok && gone.branch === "general" && gone.exceptions.includes("inactive_seat")
      && T(d3, "manager_signals").some((x) => x.signal_type === "referral_exception_escalated" && x.entity_type === "referral_partner" && x.entity_id === "p-gone"), JSON.stringify({ gone: gone.exceptions, sig: T(d3, "manager_signals").map((x) => [x.entity_type, x.entity_id]) }))
    const d4 = partnerWorld(); const w4 = wdeps(d4)
    const foreign = await recordReferral(d4 as never, byPartner("p-b", { firstName: "Fay", lastName: "Foreign", email: "fay@example.com", phone: "512-555-0185" }), w4.deps)
    check("ID-R1 NEGATIVE: another tenant's partner is not found — nothing recorded", !foreign.ok && foreign.refused === "partner_not_found" && T(d4, "referrals").length === 0)
  }
  {
    const db = wmem(); const w = wdeps(db)
    const r = await recordReferral(db as never, direct("c-cust", { firstName: "Una", lastName: "Unstated", email: "una@example.com", phone: "512-555-0186" }, { notes: "a friend from work, not sure what they want" }), w.deps)
    const una = T(db, "contacts").find((c) => c.email === "una@example.com")
    check("ID-R2 an UNKNOWN-INTENT referral (no buyer/seller stated) is recorded: a Contact on the book with the type NOT SET — never guessed — and no consent",
      r.ok && r.branch === "direct_book" && !!una && (una.contact_type ?? null) === null && una.tcpa_consent === false && T(db, "contact_consent_events").length === 0, JSON.stringify(una))
    const d2 = wmem(); const w2 = wdeps(d2)
    const g = await recordReferral(d2 as never, { brokerageId: A, channel: "staff_referral", enteredByUserId: "u-1", fallbackAgentId: AG1, referrer: { name: "Nobody Known" }, referred: { firstName: "Ugo", lastName: "Unstated", email: "ugo@example.com", phone: null } }, w2.deps)
    check("ID-R2 …and on the general branch: a brokerage Lead with no intent written for them", g.ok && g.how === "lead" && w2.leadCalls.length === 1 && !("contact_type" in (w2.leadCalls[0] ?? {})) && !("intent" in (w2.leadCalls[0] ?? {})), JSON.stringify(w2.leadCalls[0]))
  }
  {
    const { checkSuppression } = await import("../lib/kernel/compliance/check-suppression")
    const db = wmem(); const w = wdeps(db)
    ;(db.tables.contacts as any[]).push({ id: "c-opt", brokerage_id: A, agent_id: AG2, first_name: "Opal", last_name: "Optout", email: "opal@example.com", phone: "5125550191", phone_digits: "5125550191",
      contact_type: "buyer", tags: null, deleted_at: null, tcpa_consent: false, sms_opt_out: true, email_opt_out: true, email_unsubscribed: true, sms_unsubscribed: true })
    // contact_suppression_list's live columns and channel CHECK (scripts/schema-snapshot.ts, scripts/check-vocabularies.ts).
    ;(db.tables as any).contact_suppression_list = [
      { id: "s-1", brokerage_id: A, contact_id: "c-opt", email: null, phone: "5125550191", channel: "sms", suppression_reason: "opt_out", source: "sms_stop" },
      { id: "s-2", brokerage_id: A, contact_id: null, email: null, phone: "5125550192", channel: "sms", suppression_reason: "opt_out", source: "sms_stop" },
    ]
    ;(db.tables as any).platform_suppression_list = []
    const before = JSON.stringify(T(db, "contact_suppression_list"))
    // The capture's notification fan-out is STAFF-facing (the new-contact heads-up); recorded so the proof can say nothing in it
    // is addressed to the person, and that the opted-out person (linked, not created) set none off.
    const notified: any[] = []
    const deps = { ...w.deps, captureEffects: { notify: (async (e: any) => { notified.push(e); return {} }) as never, enrich: async () => {} } }
    const known = await recordReferral(db as never, direct("c-cust", { firstName: "Opal", lastName: "Optout", email: "opal@example.com", phone: "512-555-0191" }), deps)
    const fresh = await recordReferral(db as never, direct("c-cust", { firstName: "Sol", lastName: "Suppressed", email: "sol@example.com", phone: "512-555-0192" }), deps)
    const opal = T(db, "contacts").find((c) => c.id === "c-opt"), sol = T(db, "contacts").find((c) => c.email === "sol@example.com")
    check("ID-R3 a referred person ALREADY OPTED OUT is linked, never re-created, and every opt-out flag SURVIVES (no consent recorded)",
      known.ok && known.how === "existing_contact" && opal?.sms_opt_out === true && opal?.email_opt_out === true && opal?.tcpa_consent === false && T(db, "contact_consent_events").length === 0, JSON.stringify({ known: known.how, opal }))
    check("ID-R3 …the suppression list is UNTOUCHED by either referral (rows byte-identical) and the new person is captured with NO consent",
      fresh.ok && JSON.stringify(T(db, "contact_suppression_list")) === before && !!sol && sol.tcpa_consent === false, JSON.stringify({ fresh: fresh.how, sol }))
    const sOpal = await checkSuppression({ brokerageId: A, contactId: "c-opt", phone: "5125550191", email: "opal@example.com", channel: "sms" }, { client: db as never })
    const sSol = await checkSuppression({ brokerageId: A, contactId: sol?.id ?? null, phone: "5125550192", email: "sol@example.com", channel: "sms" }, { client: db as never })
    const sCase = await checkSuppression({ brokerageId: A, contactId: "c-cust", phone: "5125550100", email: "casey@example.com", channel: "sms" }, { client: db as never })
    const outreachTables = ["messages", "communications", "sms_messages", "email_sends", "scheduled_messages", "outbound_messages"]
    check("ID-R3 …NO OUTREACH: the one suppression check still refuses a text to both people after the referral; nothing was queued or sent to either, and no notification names the opted-out person",
      sOpal.suppressed === true && sSol.suppressed === true && outreachTables.every((t) => T(db, t).length === 0)
      && !notified.some((e) => JSON.stringify(e).includes("c-opt")), JSON.stringify({ sOpal, sSol, notified: notified.map((e) => e?.event ?? e?.type) }))
    check("ID-R3 POSITIVE CONTROL: the same check clears a person who never opted out", sCase.suppressed === false, JSON.stringify(sCase))
  }
  {
    // THE AGENT-TO-AGENT HAND-OFF (lib/referrals/agent-referral.ts createAgentReferral → THE ONE workflow).
    const db = wmem(); const w = wdeps(db)
    const hand = { brokerageId: A, channel: "staff_referral" as const, enteredByUserId: "u-1", referrer: {}, referred: {}, referringAgentId: AG1, referralFeePct: 25, referredContactId: "c-ag1", requestedAgentId: AG2, referralSource: "agent_referral", status: "received" as const }
    const r = await recordReferral(db as never, hand, w.deps)
    const row = T(db, "referrals")[0]
    check("ID-R4 the agent-to-agent hand-off rides THE ONE workflow: the row names the receiving agent, the referring agent and the fee; the client is not moved or re-created",
      r.ok && r.how === "agent_handoff" && row?.agent_id === AG2 && row?.referring_agent_id === AG1 && row?.referral_fee_pct === 25 && row?.referred_contact_id === "c-ag1"
      && T(db, "contacts").find((c) => c.id === "c-ag1")?.agent_id === AG1 && w.leadCalls.length === 0 && T(db, "agent_action_ledger").some((x) => x.action === "referral.intake.record"), JSON.stringify({ r: { ...r, warnings: undefined }, row }))
    const again = await recordReferral(db as never, hand, w.deps)
    check("ID-R4 …the same open hand-off again is that referral (one per client + referring agent), nothing new", again.ok && again.referralId === r.referralId && T(db, "referrals").length === 1)
    const d2 = wmem(); const w2 = wdeps(d2)
    const xc = await recordReferral(d2 as never, { ...hand, referredContactId: "c-other-tenant" }, w2.deps)
    const xa = await recordReferral(d2 as never, { ...hand, requestedAgentId: "ag-b" }, w2.deps)
    check("ID-R4 NEGATIVE (the old insert took both ids from the body unchecked): another tenant's contact, or another tenant's agent, refuses — nothing written",
      !xc.ok && !xa.ok && T(d2, "referrals").length === 0, JSON.stringify({ xc: xc.reason, xa: xa.reason }))
    const ar = stripComments(readFileSync("lib/referrals/agent-referral.ts", "utf8"))
    const pl = stripComments(readFileSync("app/actions/portal-lifetime.ts", "utf8"))
    const insertReferral = /from\(\s*["']referrals["']\s*\)\s*\.insert\(/
    const submit = pl.slice(pl.indexOf("export async function submitReferral("), pl.indexOf("export async function getReferralHistory("))
    check("ID-R5 BOTH remaining doors reach THE ONE workflow — createAgentReferral and the portal's submitReferral call recordReferral and insert no referrals row of their own",
      /recordReferral\(/.test(ar) && !insertReferral.test(ar) && submit.length > 200 && /recordReferral\(/.test(submit) && !insertReferral.test(submit) && /referrer: \{ contactId: data\.contactId \}/.test(submit) && /return referral/.test(submit))
    check("ID-R5 REGRESSION CONTROL — the finder sees the old direct insert in a specimen", insertReferral.test(`await supabase.from("referrals").insert({ referred_by: data.contactId })`))
  }

  // ── 5c. Wave 159 Dec 23 (lane ID — the PR #52 review): THE ONCE-KEY NAMES THE PERSON, NOT ONLY THE SHARED IDENTIFIER ─────────
  {
    // RED AT BASE: the referred part of the key was the e-mail, else the phone, else the name — spouse B on the household phone
    // got spouse A's key, the ledger REPLAYED A's referral ("recorded"), and nothing was recorded for B.
    const db = wmem(); const w = wdeps(db)
    const a = await recordReferral(db as never, direct("c-cust", { firstName: "Avery", lastName: "Home", email: null, phone: "512-555-0301" }), w.deps)
    const b = await recordReferral(db as never, direct("c-cust", { firstName: "Blake", lastName: "Home", email: null, phone: "(512) 555-0301" }), w.deps)
    const people = T(db, "contacts").filter((c) => String(c.phone ?? "").replace(/\D/g, "").endsWith("5125550301"))
    check("ID-R6 RED AT BASE → GREEN: spouse A then spouse B, the same referrer, the shared household phone → TWO keys, TWO referrals, TWO people (B is never a replay of A)",
      a.ok && b.ok && !b.replay && !b.duplicate && a.idempotencyKey !== b.idempotencyKey && T(db, "referrals").length === 2 && people.length === 2
      && new Set(T(db, "referrals").map((r) => r.referred_contact_id)).size === 2, JSON.stringify({ a: [a.how, a.idempotencyKey], b: [b.how, b.replay, b.duplicate, b.idempotencyKey], n: T(db, "referrals").length, people: people.map((c) => c.first_name) }))
    const again = await recordReferral(db as never, direct("c-cust", { firstName: " avery ", lastName: "HOME", email: null, phone: "+1 512 555 0301" }), w.deps)
    check("ID-R6 the SAME person submitted twice (same name in any case or spacing, same phone) → ONE key, ONE referral (a replay of the first)",
      again.ok && again.idempotencyKey === a.idempotencyKey && again.referralId === a.referralId && T(db, "referrals").length === 2, JSON.stringify({ again: [again.replay, again.duplicate, again.referralId === a.referralId] }))
    const n1 = await recordReferral(db as never, direct("c-cust", { firstName: "Nameonly", lastName: "Person", email: null, phone: null }), w.deps)
    const n2 = await recordReferral(db as never, direct("c-cust", { firstName: "NAMEONLY", lastName: "person", email: null, phone: null }), w.deps)
    check("ID-R6 a person known by NAME ONLY keeps the name-only key (the same name collapses to one key)", n1.idempotencyKey === n2.idempotencyKey, JSON.stringify([n1.idempotencyKey, n2.idempotencyKey]))
  }
  {
    // THE VARIANT SPELLING ("Jon" / "Jonathan") of the same person. Shared E-MAIL: the verdict cannot tell them apart (ambiguous) —
    // the person is kept as a held record with the candidate link, and the ONE-CREDIT check now looks across the ambiguous
    // candidates: this referrer already referred Jon, so the referral IS Jon's — nothing is credited twice.
    const db = wmem(); const w = wdeps(db)
    const jon = await recordReferral(db as never, direct("c-cust", { firstName: "Jon", lastName: "Varga", email: "varga.family@example.com", phone: null }), w.deps)
    const jonathan = await recordReferral(db as never, direct("c-cust", { firstName: "Jonathan", lastName: "Varga", email: "VARGA.family@example.com", phone: null }), w.deps)
    check("ID-R7 the same person under a VARIANT SPELLING on the shared e-mail → a different key, the verdict holds it AMBIGUOUS, and the one-credit check returns the FIRST referral — no second referral row, no second REFERRAL_RECEIVED",
      jon.ok && jonathan.ok && jonathan.idempotencyKey !== jon.idempotencyKey && jonathan.duplicate === true && jonathan.referralId === jon.referralId
      && jonathan.exceptions.includes("identity_ambiguous") && T(db, "referrals").length === 1 && w.emits.length === 1, JSON.stringify({ j2: { dup: jonathan.duplicate, ex: jonathan.exceptions, same: jonathan.referralId === jon.referralId }, n: T(db, "referrals").length, emits: w.emits.length }))
    check("ID-R7 …and nothing is merged: Jonathan is kept as their own HELD record with the candidate link (the Data Steward decides who they are)",
      T(db, "contacts").filter((c) => String(c.email).toLowerCase() === "varga.family@example.com").length === 2
      && T(db, "manager_signals").some((x) => x.signal_type === "identity_review_escalated"), JSON.stringify(T(db, "contacts").filter((c) => String(c.email).toLowerCase() === "varga.family@example.com").map((c) => [c.first_name, c.metadata?.identity_review?.verdict])))
    // THE TRADE-OFF, asserted as it is: on a shared PHONE alone, a different first word IS the household rule's different person
    // (shared_phone_different_person) — "Jonathan" there cannot be told from a spouse, so a second referral row is recorded.
    const d2 = wmem(); const w2 = wdeps(d2)
    await recordReferral(d2 as never, direct("c-cust", { firstName: "Jon", lastName: "Varga", email: null, phone: "512-555-0302" }), w2.deps)
    const ph = await recordReferral(d2 as never, direct("c-cust", { firstName: "Jonathan", lastName: "Varga", email: null, phone: "512-555-0302" }), w2.deps)
    check("ID-R7 TRADE-OFF (stated, not hidden): a variant spelling on a shared PHONE alone is the spouse case — recorded as a second person with a second referral row",
      ph.ok && !ph.duplicate && T(d2, "referrals").length === 2, JSON.stringify({ ph: ph.how, n: T(d2, "referrals").length }))
    // …and why that row cannot pay twice: REFERRAL_RECEIVED pays nothing (its per-referral award is tombstoned), and the one referral
    // award (REFERRAL_CONVERTED) is keyed once per CLOSED TRANSACTION that evidences a won referral — a second row for one person
    // earns nothing a deal has not already earned once.
    const awards = stripComments(readFileSync("lib/gamification/award-points.ts", "utf8"))
    check("ID-R7 …NO SECOND PAYOUT: no award rule pays REFERRAL_RECEIVED, and REFERRAL_CONVERTED pays once per closed transaction (scope per_reference, reference = the transaction)",
      !/event: KernelEvent\.REFERRAL_RECEIVED/.test(awards) && /event: KernelEvent\.REFERRAL_CONVERTED, reason: "REFERRAL_CONVERTED", scope: "per_reference"[^}]*referenceType: "transaction"/.test(awards)
      && /event: KernelEvent\.REFERRAL_RECEIVED/.test('{ event: KernelEvent.REFERRAL_RECEIVED, reason: "REFERRAL_CREATED" }'))
  }

  // ── 4. THE DOORS (stripped source) ─────────────────────────────────────────
  const src = (f: string) => stripComments(readFileSync(f, "utf8"))
  const body = (s: string, start: RegExp, endMarker: RegExp) => { const m = start.exec(s); if (!m) return ""; const rest = s.slice(m.index); const e = endMarker.exec(rest.slice(1)); return e ? rest.slice(0, e.index + 1) : rest }
  const captureCall = /\bcaptureContact\s*\(/
  check("P0 POSITIVE CONTROL: the finder sees a captureContact( call in a specimen", captureCall.test("const r = await captureContact({ brokerageId })"))
  check("P0 POSITIVE CONTROL: …and not in a tombstone once stripped", !captureCall.test(stripComments("// a captureContact() call stood here\nconst x = 1")))

  const actions = src("app/actions/referrals/referral-actions.ts")
  const createReferral = body(actions, /export async function createReferral\s*\(/, /\nexport async function /)
  const record = src("lib/referrals/referral-record.ts")
  const workflow = body(record, /async function runReferralIntake\s*\(/, /\n(?:async function |export async function |function |export function )/)
  // PIN MOVED (Dec 22, owner §5 "Anyone can provide a referral"): the 2026-12-21 refusal is gone; the tenant checks moved INTO
  // the one workflow, which every door calls.
  const oldRefusal = /A referral comes from a current customer or a referral partner/
  check("S1 createReferral no longer refuses a referral with no customer and no partner (anyone can refer)", createReferral.length > 200 && !oldRefusal.test(createReferral))
  check("S1 REGRESSION CONTROL: the finder still sees the old refusal in a specimen", oldRefusal.test('throw new Error("A referral comes from a current customer or a referral partner. Choose who gave you the name.")'))
  check("S1 createReferral runs THE ONE governed workflow (recordReferral) and writes no referral, lead or contact itself",
    /recordReferral\s*\(/.test(createReferral) && !captureCall.test(createReferral) && !/insertReferralRecord\s*\(|landReferredPerson\s*\(|\.from\("referrals"\)/.test(createReferral))
  check("S1 …the workflow reads the referrer contact and the partner in THIS tenant before anything is written",
    /from\("contacts"\)[\s\S]{0,140}\.eq\("brokerage_id", tenant\)/.test(workflow) && /from\("referral_partners"\)[\s\S]{0,140}\.eq\("brokerage_id", tenant\)/.test(workflow)
    && workflow.search(/referrer_not_found/) < workflow.search(/insertReferralRecord\s*\(/))
  // PIN MOVED (wave 159 Dec 22, lane SP2): the direct-book landing moved VERBATIM into landDirectBookContact so the sphere partner's
  // stated intent (owner: "Their agent directly") runs the SAME steps. Old rule: skipAutoAssign / ownerAgentId inside
  // runReferralIntake's own body. New rule: the workflow calls the shared landing, and the landing carries them.
  const landing = body(record, /async function landDirectBookContact\s*\(/, /\n(?:async function |export async function |function |export function )/)
  check("S1 …the direct-book branch assigns the referrer's OWN active agent without the Lead Desk (skipAutoAssign + ownerAgentId, in the shared landing) and the general branch lands a lead",
    /landDirectBookContact\(svc, deps, out,/.test(workflow) && /skipAutoAssign:\s*true/.test(landing) && /ownerAgentId:\s*agentId/.test(landing) && /is_active/.test(workflow) && /landReferredPerson\s*\(/.test(workflow))
  check("S1 REGRESSION CONTROL: the workflow no longer captures the direct-book contact itself (one landing, shared with the sphere path)",
    !/skipAutoAssign:\s*true/.test(workflow) && /landDirectBookContact\(svc, deps, book,/.test(record))

  const cat = src("lib/ai-isa/capability-catalogue.ts")
  const tool = body(cat, /function buildCaptureReferralTool\s*\(/, /\nfunction |\nexport function |\nexport async function /)
  const oldContactOnly = /if \(!ctx\.contactId\) return \{ success: false/
  check("S2 the AI capture_referral tool takes a referral from a contact OR a lead conversation (the contact-only refusal is gone)", tool.length > 200 && !oldContactOnly.test(tool) && /ctx\.leadId/.test(tool))
  check("S2 REGRESSION CONTROL: the finder still sees the old contact-only refusal in a specimen", oldContactOnly.test('if (!ctx.contactId) return { success: false, error: "x" }'))
  check("S2 …runs THE ONE workflow and never captures a contact or inserts a referral itself",
    /recordReferral\s*\(/.test(tool) && !captureCall.test(tool) && !/insertReferralRecord\s*\(|landReferredPerson\s*\(/.test(tool))
  const schema = (tool.match(/inputSchema:\s*z\.object\(\{([\s\S]*?)\}\)/) ?? ["", ""])[1]
  const agentChoice = /agent|requestedAgentId/i
  check("RR-S3 the tool cannot pick an agent: no agent field in its schema, no requestedAgentId passed", schema.length > 50 && !agentChoice.test(schema.replace(/describe\("[^"]*"\)/g, "")) && !/requestedAgentId/.test(tool), schema.slice(0, 120))
  check("RR-S3 POSITIVE CONTROL: the finder sees an agent argument in a specimen", agentChoice.test("assign_to_agent: z.string()") && /requestedAgentId/.test("requestedAgentId: args.agent"))

  const importer = src("app/actions/lead-import/import-actions.ts")
  check("RR-08 the import classifies a referral row from its evidence and sends a referred person through THE workflow",
    /classifyImportReferral\s*\(/.test(importer) && /recordReferral\s*\(/.test(importer) && /referral\.role === 'partner' \? 'referral_partner'/.test(importer))
  const normalizer = src("lib/data-steward/value-normalizer.ts")
  check("RR-08 the normalizer no longer relays 'referral' / 'referral source' / 'partner' onto referral_partner",
    !/'referral':\s*'referral_partner'|'referral source':\s*'referral_partner'|'partner':\s*'referral_partner'/.test(normalizer))
  check("RR-08 POSITIVE CONTROL: the relay finder sees the old relay in a specimen", /'referral':\s*'referral_partner'/.test("relays: { 'referral': 'referral_partner' }"))

  const inbound = src("lib/communications/inbound-record.ts")
  check("S3 the inbound recorder promotes a referred lead on direct contact", /promoteReferralLeadOnDirectContact\s*\(/.test(inbound))
  // Vercel review on bf3da4526: the provider router (Twilio SMS, SendGrid/Postmark/Mailgun email) resolves a known lead itself
  // and never reached the recorder's hook — the lead branch must promote, and the promoted contact must replace the lead.
  const router = src("app/api/providers/inbound/route.ts")
  // Lane ID (wave 159 Dec 23) — PIN MOVED: the lead branch opened `if (lead) {` on the count-based verdict's row; it now opens on
  // THE sender verdict's lead match (`entityType === "lead"`, set only from resolveSenderIdentity).
  const leadBranch = body(router, /if \(entityType === "lead" && entityId\) \{/, /\n  \/\/ ── Step 4b/)
  check("S3b the provider router promotes a referred lead who texts or emails the agent directly",
    leadBranch.length > 80 && /leadId: entityId/.test(leadBranch) && /promoteReferralLeadOnDirectContact\s*\(/.test(leadBranch) &&
    /if \(promoted\.contactId\) \{ entityType = "contact"; entityId = promoted\.contactId \}/.test(leadBranch), leadBranch.slice(0, 80))

  check("S3c the router passes the number owner's users.id as agentUserIdHint and names the sender + channel for the verdict",
    /agentUserIdHint:\s*numberCtx\?\.agentUserId/.test(leadBranch) && !/agentIdHint:\s*numberCtx\?\.agentUserId/.test(leadBranch) && /sender:\s*\{/.test(leadBranch))
  check("S3c REGRESSION CONTROL: the finder sees the old users.id-as-agents.id hint in a specimen", /agentIdHint:\s*numberCtx\?\.agentUserId/.test("{ leadId: lead.id, agentIdHint: numberCtx?.agentUserId ?? null }"))

  // IR-X2 — THE INBOUND SENDER (wave 159 Dec 22, integrator, owner §6: "a shared phone or email is not proof of one person").
  // Lane ID (wave 159 Dec 23) — PINS MOVED: IR-X2a–h drove the count-based inboundSenderMatch (one row = that record) and pinned
  // the router's `.or("email.eq.…")` reads. Both are TOMBSTONED (lib/lead-pipeline/fuzzy-matcher.ts) onto THE sender verdict
  // (lib/contact-pipeline/contact-capture.ts resolveSenderIdentity), now DRIVEN here over the in-memory client through the real
  // finders; each moved pin keeps a REGRESSION CONTROL naming what the old rule did.
  const { resolveSenderIdentity, judgeIdentityTiers } = await import("../lib/contact-pipeline/contact-capture")
  const senderWorld = () => ({
    contacts: [
      { id: "c-solo", brokerage_id: A, first_name: "Sol", last_name: "Lone", email: "Sol.Lone@Example.com", phone: "5125550311", phone_digits: "5125550311", phone_secondary: null, deleted_at: null },
      { id: "c-sec", brokerage_id: A, first_name: "Sec", last_name: "Line", email: "sec@example.com", phone: "5125550321", phone_digits: "5125550321", phone_secondary: "+1 (512) 555-0322", deleted_at: null },
      { id: "c-pat", brokerage_id: A, first_name: "Pat", last_name: "Home", email: "pat.home@example.com", phone: "5125550300", phone_digits: "5125550300", phone_secondary: null, deleted_at: null },
      { id: "c-jordan", brokerage_id: A, first_name: "Jordan", last_name: "Home", email: "jordan.home@example.com", phone: "(512) 555-0300", phone_digits: "5125550300", phone_secondary: null, deleted_at: null },
      { id: "c-kim", brokerage_id: A, first_name: "Kim", last_name: "Duo", email: "kim.duo@example.com", phone: "5125550340", phone_digits: "5125550340", phone_secondary: null, deleted_at: null },
      { id: "c-b", brokerage_id: B, first_name: "Bo", last_name: "B", email: "bo.b@example.com", phone: "5125550350", phone_digits: "5125550350", phone_secondary: null, deleted_at: null },
    ],
    leads: [
      { id: "l-solo", brokerage_id: A, contact_id: null, is_active: true, first_name: "Lee", last_name: "Only", email: "lee.only@example.com", phone: "5125550330", phone_digits: "5125550330", phone_secondary: null },
      { id: "l-kim-dup", brokerage_id: A, contact_id: null, is_active: true, first_name: "Kim", last_name: "Duo", email: "kim.other@example.com", phone: "5125550340", phone_digits: "5125550340", phone_secondary: null },
      { id: "l-spouse", brokerage_id: A, contact_id: null, is_active: true, first_name: "Sam", last_name: "Solo", email: "sam.solo@example.com", phone: "5125550311", phone_digits: "5125550311", phone_secondary: null },
      { id: "l-gone", brokerage_id: A, contact_id: null, is_active: false, first_name: "Gone", last_name: "Away", email: "gone@example.com", phone: "5125550360", phone_digits: "5125550360", phone_secondary: null },
    ],
  })
  const ask = async (q: { email?: string; phone?: string }, opts: Record<string, unknown> = {}, leads: "open" | "open_active" = "open_active") =>
    resolveSenderIdentity(memSupabase(senderWorld(), opts as never) as never, { brokerageId: A, email: q.email ?? null, phone: q.phone ?? null, leads })
  const one = await ask({ phone: "+15125550330" })
  check("IR-X2a one record on the sender's number IS that record (an open lead, the carrier's +1 form)", one.kind === "match" && one.type === "lead" && one.id === "l-solo", JSON.stringify(one))
  const byCase = await ask({ email: "sol.lone@example.com" })
  check("IR-X2a′ an e-mail saved in ANOTHER CASE is the same address — that contact (REGRESSION CONTROL: the old `email.eq.` read was case-sensitive and minted the sender again)",
    byCase.kind === "match" && byCase.type === "contact" && byCase.id === "c-solo", JSON.stringify(byCase))
  const bySecond = await ask({ phone: "+15125550322" })
  check("IR-X2a″ a number held on a contact's SECOND phone is that contact (the old router never asked phone_secondary)",
    bySecond.kind === "match" && bySecond.type === "contact" && bySecond.id === "c-sec", JSON.stringify(bySecond))
  const house = await ask({ phone: "+15125550300" })
  check("IR-X2b two contacts on one household number are AMBIGUOUS — held with both candidate ids, attached to neither",
    house.kind === "held" && house.verdict === "ambiguous" && house.candidates.map((c) => c.id).sort().join() === "c-jordan,c-pat", JSON.stringify(house))
  const spouse = await ask({ phone: "+15125550311" })
  check("IR-X2b′ a contact AND another person's open lead on one number (the spouse's lead) is a SHARED number — held, both named, neither attached",
    spouse.kind === "held" && spouse.verdict === "ambiguous" && spouse.candidates.map((c) => `${c.type}:${c.id}`).sort().join() === "contact:c-solo,lead:l-spouse", JSON.stringify(spouse))
  const dup = await ask({ phone: "+15125550340" })
  check("IR-X2b″ CONTROL — a contact and an unlinked open lead of the SAME person (same name, same number) is that contact, not a household",
    dup.kind === "match" && dup.type === "contact" && dup.id === "c-kim", JSON.stringify(dup))
  const refused = await ask({ phone: "+15125550311" }, { refuse: { contacts: "permission denied for table contacts" } })
  check("IR-X2c a refused read is UNRESOLVED — held, no candidates, never read as 'nobody' (CLAUDE.md §3)",
    refused.kind === "held" && refused.verdict === "unresolved" && refused.candidates.length === 0, JSON.stringify(refused))
  const refusedLeads = await ask({ phone: "+15125550330" }, { refuse: { leads: "permission denied for table leads" } })
  check("IR-X2c′ a refused OPEN-LEAD read is unresolved too — never 'nobody', never a minted texter",
    refusedLeads.kind === "held" && refusedLeads.verdict === "unresolved", JSON.stringify(refusedLeads))
  const stranger = await ask({ phone: "+15125550399" })
  const inactive = await ask({ phone: "+15125550360" })
  const otherTenant = await ask({ phone: "+15125550350" })
  check("IR-X2d no record is a stranger (the existing unknown-sender path); an INACTIVE lead and another tenant's contact are not candidates",
    stranger.kind === "none" && inactive.kind === "none" && otherTenant.kind === "none", JSON.stringify({ stranger, inactive, otherTenant }))
  const withheld = await ask({ phone: "Anonymous" })
  check("IR-X2d′ a withheld caller id is no key at all — nobody is matched on the literal text", withheld.kind === "none", JSON.stringify(withheld))
  check("IR-X2 PURE — the tier verdict: a contact tier that says NEW (a household member under another first name) falls through to the next tier; an ambiguous tier holds",
    judgeIdentityTiers([{ type: "contact", rows: [{ id: "c1", first_name: "Jordan", last_name: "Home", phone: "5125550300" }] }, { type: "lead", rows: [{ id: "l1", first_name: "Pat", last_name: "Home", phone: "5125550300" }] }], { first_name: "Pat", last_name: "Home", phone: "5125550300" }).kind === "match"
      && judgeIdentityTiers([{ type: "contact", rows: [{ id: "c1", first_name: "Pat", last_name: "Home", phone: "5125550300" }, { id: "c2", first_name: "Pat", last_name: "Home", phone: "5125550300" }] }], { first_name: "Pat", last_name: "Home", phone: "5125550300" }).kind === "held")
  const routeCode = stripComments(router)
  check("IR-X2e the router reads the sender through THE verdict (resolveSenderIdentity, active open leads) — no `.or(\"email.eq.…\")` string, no count-based verdict, no `.maybeSingle()` sender read",
    /resolveSenderIdentity\(/.test(routeCode) && /leads: "open_active"/.test(routeCode) && !/inboundSenderMatch\(/.test(routeCode) && !/email\.eq\.\$\{/.test(routeCode)
    && !/(contactQuery|leadQuery)\.maybeSingle\(\)/.test(routeCode))
  check("IR-X2e REGRESSION CONTROL — the finder sees the old case-sensitive or-string and the old count verdict in a specimen",
    /email\.eq\.\$\{/.test("contactQuery.or(`email.eq.${emailNorm},phone_digits.in.(${phoneForms.join(\",\")})`)") && /inboundSenderMatch\(/.test('const m = inboundSenderMatch("contact", contacts, contactErr)'))
  const heldReturns = (block: string) => /return unlinked\(\{ linked: false, identity: identityHeld\.verdict \}\)/.test(block)
  const heldIdx = routeCode.indexOf("if (identityHeld) {"), step5Idx = routeCode.indexOf("if (!entityType || !entityId) {")
  check("IR-X2f a held identity returns BEFORE Step 5 (no texting contact, no unknown-sender lead minted) and files the Data Steward review",
    heldIdx > -1 && step5Idx > heldIdx && /recordIdentityReview\(/.test(routeCode.slice(heldIdx, step5Idx))
    // WORDING MOVED (wave 160 LP1): the held return goes through `unlinked`, which records a STOP first and then answers with that body.
    && heldReturns(routeCode.slice(heldIdx, step5Idx))
    && /const unlinked = async \(body[\s\S]{0,400}?numberKeyedStop\([\s\S]{0,400}?return NextResponse\.json\(body\)\s*\}/.test(routeCode))
  check("IR-X2f CONTROL — the same held block with its return dropped is seen as falling through",
    !heldReturns(routeCode.slice(heldIdx, step5Idx).replace("return unlinked(", "void unlinked(")))
  const voiceCode = stripComments(readFileSync("app/api/voice/twilio/inbound/route.ts", "utf8"))
  check("IR-X2g the inbound CALL resolves the caller through the same verdict — no unread `.maybeSingle()` contact read, no first-open-lead `.limit(1)`, no `.or()` carrying the caller's number",
    /resolveSenderIdentity\(/.test(voiceCode) && !/\.eq\("phone_digits", digits\)\.maybeSingle\(\)/.test(voiceCode) && !/\.limit\(1\)\.maybeSingle\(\)/.test(voiceCode) && !/\.or\(`phone_digits\.eq\./.test(voiceCode))
  check("IR-X2g REGRESSION CONTROL — the finder sees the old voice reads in a specimen",
    /\.eq\("phone_digits", digits\)\.maybeSingle\(\)/.test('svc.from("contacts").select("id").eq("brokerage_id", b).eq("phone_digits", digits).maybeSingle()') && /\.or\(`phone_digits\.eq\./.test(".or(`phone_digits.eq.${digits},phone.eq.${from}`)"))
  const heldCall = voiceCode.slice(voiceCode.indexOf("if (identityHeld) {"), voiceCode.indexOf("if (contactId || leadId || identityHeld) {"))
  check("IR-X2h a held caller attaches to NOBODY: no capture on the held path, the review is filed, the call row carries the candidate ids and no contact/lead",
    heldCall.length > 100 && /recordIdentityReview\(/.test(heldCall) && !/captureContact\(/.test(heldCall) && /identity_review: \{ verdict: identityHeld\.verdict, candidates: identityHeld\.candidates/.test(voiceCode)
    && /if \(insertedCall\?\.id && !alreadyRecorded && \(contactId \|\| leadId\)\)/.test(voiceCode))

  const cards = src("app/dashboard/agent/business-cards/page.tsx")
  check("S4 a scanned business card makes a PARTNER, not a referral of the card holder to themself", /createPartner\s*\(/.test(cards) && !/createReferral\s*\(/.test(cards))

  const panel = src("app/dashboard/referrals/components/os/referral-pipeline-panel.tsx")
  check("S5 the pipeline dialog asks who referred them (customer or partner)", /listReferrerChoices\s*\(/.test(panel) && /referrerContactId/.test(panel) && /partnerId/.test(panel))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "REFERRED_PERSON_PASS" : "REFERRED_PERSON_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
