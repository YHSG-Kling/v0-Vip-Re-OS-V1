/**
 * WAVE 160 TZC — the calling window at the called person's local time, narrowed by COUNTY in a split state (owner, 2026-12-30).
 * SIMULATED: pure readers and an in-memory database; nothing is sent or dialled. Expected zones are 49 CFR Part 71's.
 * Controls put a defect into a sibling or temporary copy (removed in `finally`) and require the probe to fail.
 * W160_ROOT points the same checks at another tree (used to show them red at base).
 */
import { spawnSync } from "node:child_process"
import { registerHooks } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { blankComments } from "./strip-comments"

const ROOT = resolve(process.env.W160_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), ".."))
type Row = Record<string, any>
const G = globalThis as any

let tables: Record<string, Row[]> = {}
function from(table: string) {
  const filters: Array<(r: Row) => boolean> = []
  let payload: Row[] | null = null
  let patch: Row | null = null
  const run = () => {
    const all = (tables[table] ??= [])
    if (patch) { const hit = all.filter((r) => filters.every((f) => f(r))); hit.forEach((r) => Object.assign(r, patch)); return { data: hit, error: null } }
    if (payload) { all.push(...payload); return { data: payload, error: null } }
    return { data: all.filter((r) => filters.every((f) => f(r))), error: null }
  }
  const q: any = new Proxy({}, {
    get(_t, k: string) {
      if (k === "then") return (ok: any, no: any) => Promise.resolve(run()).then(ok, no)
      if (k === "maybeSingle" || k === "single") return async () => { const r = run(); return { ...r, data: r.data[0] ?? null } }
      if (k === "insert" || k === "upsert") return (p: any) => { payload = (Array.isArray(p) ? p : [p]).map((r: Row, i: number) => ({ id: `${table}-${i}`, ...r })); return q }
      if (k === "update") return (p: any) => { patch = p; return q }
      if (k === "eq") return (c: string, v: unknown) => { filters.push((r) => r[c] === v); return q }
      if (k === "in") return (c: string, v: unknown[]) => { filters.push((r) => v.includes(r[c])); return q }
      return () => q
    },
  })
  return q
}
G.__LOB = { asked: [] as string[], verdict: null as Row | null }
G.__TZC = { from, rpc: async () => ({ data: null, error: null }) }

const STUBS: Record<string, string> = {
  // Simulated Lob: the verdict is set by the case; no call leaves the process, nothing is billed.
  "@/lib/external/lob-address-verify": "export const verifyAddressViaLob = async (a) => { globalThis.__LOB.asked.push(a.zip_code); return { data: globalThis.__LOB.verdict, cost: 0 } }",
  "server-only": "export {}",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__TZC }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__TZC }",
  "@/lib/kernel/emit": "export const emitKernelEvent = async () => ({ error: null }); export const asWriteResult = () => ({ error: null })",
  "@/lib/external/batchdata-mcp": "export const checkDncStatus = async () => ({ ok: true, dnc: false }); export const checkTcpaStatus = async () => ({ ok: true, tcpaLitigator: false })",
}
const file = (base: string) => [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((p) => existsSync(p) && !statSync(p).isDirectory())
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: `data:text/javascript,${encodeURIComponent(STUBS[spec])}`, shortCircuit: true }
    if (spec.startsWith("@/")) { const p = file(join(ROOT, spec.slice(2))); if (p) return { url: pathToFileURL(p).href, shortCircuit: true } }
    return next(spec, ctx)
  },
})

let passed = 0
let failed = 0
async function check(name: string, fn: () => unknown | Promise<unknown>) {
  let ok = false
  let why = ""
  try { const r = await fn(); ok = r === true; if (!ok && r !== false) why = JSON.stringify(r)?.slice(0, 300) ?? "" } catch (e) { why = (e instanceof Error ? e.message : String(e)).slice(0, 200) }
  if (ok) passed++; else failed++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${why ? ` — ${why}` : ""}`)
}
const load = (rel: string) => import(pathToFileURL(join(ROOT, rel)).href)
let mutants = 0
async function control(name: string, rel: string, fixed: string, defect: string, probe: (mod: any) => unknown | Promise<unknown>) {
  await check(`CONTROL ${name}`, async () => {
    const src = readFileSync(join(ROOT, rel), "utf8")
    const bad = src.replace(fixed, () => defect)
    if (bad === src) throw new Error("mutation anchor not found")
    const path = join(ROOT, dirname(rel), `__tzc_mutant${++mutants}_${basename(rel)}`)
    writeFileSync(path, bad)
    try { return (await probe(await import(pathToFileURL(path).href))) !== true } finally { unlinkSync(path) }
  })
}

const REG = "lib/compliance-rules/law-rule-registry.ts"
const CC = "lib/communication/call-compliance.ts"
const ZIPS = "lib/compliance-rules/split-state-zip-zones.json"
const COUNTIES = "lib/compliance-rules/split-state-county-zones.json"
const GEN = "scripts/generate-split-state-zip-zones.ts"
const NY = "America/New_York", CH = "America/Chicago", DE = "America/Denver", LA = "America/Los_Angeles", BO = "America/Boise", PH = "America/Phoenix"
const IND = "America/Indiana/Indianapolis", LOU = "America/Kentucky/Louisville"

async function main() {
  const reg = await load(REG)
  const cc = await load(CC)
  const primary = (s: string): string => cc.STATE_TO_IANA_TIMEZONE[s]
  const zones = (m: any, s: string, zip?: string, county?: string): string => m.zonesForState(s, primary(s), zip, county).join()
  const all = (s: string): string => [primary(s), ...JSON.parse(readFileSync(join(ROOT, "lib/compliance-rules/state-zones.json"), "utf8"))[s].also].join()

  console.log("\nA. one county, one zone (49 CFR Part 71)")
  const CASES: Array<[string, string, string, string]> = [
    ["Pensacola", "FL", "32501", CH], ["Tallahassee", "FL", "32301", NY], ["Panama City", "FL", "32401", CH], ["El Paso", "TX", "79901", DE], ["Austin", "TX", "78701", CH],
    ["Louisville", "KY", "40202", LOU], ["Paducah", "KY", "42001", CH], ["Knoxville", "TN", "37902", NY], ["Nashville", "TN", "37203", CH],
    ["Boise", "ID", "83702", BO], ["Coeur d'Alene", "ID", "83814", LA], ["Indianapolis", "IN", "46204", IND], ["Gary", "IN", "46402", CH],
    ["Garden City", "KS", "67846", CH], ["Sharon Springs (Wallace County)", "KS", "67758", DE], ["Scottsbluff", "NE", "69361", DE], ["Portland", "OR", "97205", LA], ["Phoenix", "AZ", "85003", PH],
  ]
  for (const [town, st, zip, zone] of CASES) await check(`${town} ${zip} is ${zone}`, () => zones(reg, st, zip) === zone || zones(reg, st, zip))
  await control("the ZIP map is not read: a split state answers all its zones", REG, "const found = bucket ?", "const found = null && bucket ?", (m) => CASES.every(([, st, zip, zone]) => zones(m, st, zip) === zone))

  console.log("\nB. not knowable from the ZIP: every zone of the state (strictest)")
  // 67735 (Goodland) reaches Cheyenne County (Central) and Sherman (Mountain); 97914 (Ontario) is in Malheur, which § 71.9(a) splits.
  const STRICT: Array<[string, string, string]> = [["Port St. Joe", "FL", "32456"], ["Port St. Joe PO box, no ZCTA", "FL", "32457"], ["Goodland (Cheyenne + Sherman)", "KS", "67735"], ["Ontario (split Malheur)", "OR", "97914"], ["Flagstaff (Coconino)", "AZ", "86001"], ["no ZIP", "KY", ""], ["unreadable ZIP", "TN", "abc"], ["another state's ZIP", "KY", "32501"]]
  for (const [label, st, zip] of STRICT) await check(`${label} "${zip}": all ${st} zones`, () => zones(reg, st, zip) === all(st) || zones(reg, st, zip))
  await control("a straddling ZIP takes the first zone", REG, 'return answer(all, "straddling_zip")', 'return answer([primary], "straddling_zip")', (m) => zones(m, "KS", "67735") === all("KS"))
  await check("a named county decides (name or FIPS); a split county does not", () => zones(reg, "FL", undefined, "Escambia") === CH && zones(reg, "FL", undefined, "12073") === NY && zones(reg, "FL", "32501", "Gulf County") === all("FL"))
  await check("a one-zone state is unchanged, ZIP or not", () => zones(reg, "NY", "10001") === NY && zones(reg, "OH") === NY && zones(reg, "CA", "90001") === LA)

  console.log("\nC. the county table against § 71.5 / § 71.7 / § 71.9")
  const counties: Row[] = existsSync(join(ROOT, COUNTIES)) ? JSON.parse(readFileSync(join(ROOT, COUNTIES), "utf8")) : []
  const named = (s: string, zone: string) => counties.filter((c) => c.state === s && c.zone === zone && !c.split).map((c) => c.county.replace(/ County$/, "")).sort().join()
  await check("Kansas Mountain is exactly Greeley, Hamilton, Sherman, Wallace (§ 71.7(d))", () => named("KS", DE) === "Greeley,Hamilton,Sherman,Wallace" || named("KS", DE))
  await check("Texas Mountain is El Paso and Hudspeth; Culberson is Central (§ 71.7(e))", () => named("TX", DE) === "El Paso,Hudspeth" && counties.some((c) => c.county === "Culberson County" && c.zone === CH && !c.split))
  await check("Michigan Central is Dickinson, Gogebic, Iron, Menominee (§ 71.5(a))", () => named("MI", "America/Menominee") === "Dickinson,Gogebic,Iron,Menominee")
  await check("15 states; 41 Kentucky Central and 30 Tennessee Eastern counties", () => new Set(counties.map((c) => c.state)).size === 15 && counties.filter((c) => c.state === "KY" && c.zone === CH).length === 41 && counties.filter((c) => c.state === "TN" && c.zone === NY).length === 30)
  const splitList = counties.filter((c) => c.split).map((c) => `${c.state}:${c.county}`).sort().join("; ")
  await check("the split counties are the listed ones", () => splitList === "AK:Aleutians West Census Area; AZ:Apache County; AZ:Coconino County; AZ:Navajo County; FL:Gulf County; ID:Idaho County; ND:Dunn County; ND:McKenzie County; ND:Sioux County; NE:Cherry County; NV:Elko County; OR:Malheur County; SD:Stanley County" || splitList)

  console.log("\nD. the window at that clock (Wed 2026-12-30), and the words a person sees")
  const at = (m: any, iso: string, st: string | null, zip?: string, extra: Row = {}, channel = "call") => m.checkQuietHours("+18505550100", new Date(iso), { verifiedState: st, verifiedZip: zip ?? null, ...extra }, channel)
  await check("Pensacola 07:30 Central refused, 08:05 allowed", () => at(cc, "2026-12-30T13:30:00Z", "FL", "32501").allowed === false && at(cc, "2026-12-30T14:05:00Z", "FL", "32501").allowed === true)
  await check("Pensacola 19:55 Central allowed, 20:05 refused (Florida's 8 p.m. end)", () => at(cc, "2026-12-31T01:55:00Z", "FL", "32501").allowed === true && at(cc, "2026-12-31T02:05:00Z", "FL", "32501").allowed === false)
  await control("Pensacola judged on Eastern", REG, 'return found ? answer([found.zone],', 'return found ? answer([primary],', (m) => m.zonesForState("FL", NY, "32501").join() === CH)
  await check("Arizona keeps standard time: Phoenix 08:05 MST in July is allowed, 07:55 refused", () => at(cc, "2027-07-14T15:05:00Z", "AZ", "85003").allowed === true && at(cc, "2027-07-14T14:55:00Z", "AZ", "85003").allowed === false)
  const says = (r: Row, words: string) => r.reason?.startsWith(words) || r.reason || false
  await check("held words name the county", () => says(at(cc, "2026-12-30T13:30:00Z", "FL", "32501"), "Held until 8:00 a.m. Central: Escambia County, FL is on Central time (it is 7:30 a.m. Central now; calling window 8am-8pm Central)"))
  await check("held words say the county isn't verified", () => says(at(cc, "2026-12-30T13:30:00Z", "KY"), "Held until 8:00 a.m. Central: the county isn't verified, so the latest-opening zone in Kentucky applies"))
  // Stricter assertion (review P1): an evening hold names the zone that CLOSED, never one still open.
  const kyEvening = (m: any) => says(at(m, "2026-12-31T02:30:00Z", "KY", undefined, {}, "sms"), "Held until 9:00 a.m. Eastern: the county isn't verified, so the earliest-closing zone in Kentucky applies (it is 9:30 p.m. Eastern now; texting window 8am-9pm Eastern)")
  await check("Kentucky, no county, 8:30 p.m. Central: Eastern is named as closed", () => kyEvening(cc))
  await control("the hold speaks in the zone that opens last", CC, "const zone = ended ?? [...closed]", "const zone = [...zones]", kyEvening)
  await check("Pensacola with a stale Eastern zone on the record: Central decides and is named", () => says(at(cc, "2026-12-31T02:30:00Z", "FL", "32501", { explicitTimeZone: NY }), "Held until 8:00 a.m. Central: Escambia County, FL is on Central time (it is 8:30 p.m. Central now; calling window 8am-8pm Central)"))
  await check("a Florida PO box at 7:30 p.m. Central: closed in Eastern", () => says(at(cc, "2026-12-31T01:30:00Z", "FL", "32591"), "Held until 9:00 a.m. Eastern: the county isn't verified, so the earliest-closing zone in Florida applies (it is 8:30 p.m. Eastern now; calling window 8am-8pm Eastern)"))
  await check("every hold, every half hour of two days: the named zone is shut and its clock and window agree", () => {
    const people: Array<[string | null, string, Row]> = [["KY", "", {}], ["FL", "32501", { explicitTimeZone: NY }], ["FL", "32591", {}], ["AZ", "86001", {}], [null, "", {}]]
    const bad: string[] = []
    for (const [st, zip, extra] of people) for (const channel of ["call", "sms"]) for (let i = 0; i < 96; i++) {
      const iso = new Date(Date.parse("2026-12-30T00:00:00Z") + i * 30 * 60_000).toISOString()
      const r = at(cc, iso, st, zip, extra, channel)
      if (r.allowed) continue
      const m = /\(it is (\d+):(\d\d) (a|p)\.m\. (\w+) now; \w+ window (\d+)(am|pm)-(\d+)(am|pm) (\w+)\)$/.exec(r.reason ?? "")
      const h24 = (h: string, half: string) => (Number(h) % 12) + (half.startsWith("p") ? 12 : 0)
      const now = m ? h24(m[1], m[3]) : NaN
      if (!m || m[4] !== m[9] || (now >= h24(m[5], m[6]) && now < h24(m[7], m[8]))) bad.push(`${st} ${zip} ${channel} ${iso} ${r.reason}`)
    }
    return bad.length === 0 || bad.slice(0, 2)
  })
  await check("Adak's county has two zones; its ZIP is not called split", () => says(at(cc, "2026-12-30T16:00:00Z", "AK", "99546"), "Held until 8:00 a.m. Hawaii-Aleutian: Aleutians West Census Area, AK has two time zones and which one this address keeps isn't verified, so the latest-opening zone in Alaska applies"))
  await check("Arizona's second clock is named as Navajo Nation daylight time", () => says(at(cc, "2027-07-14T14:30:00Z", "AZ", "86001"), "Held until 8:00 a.m. Arizona: parts of Coconino County, AZ may observe daylight time (Navajo Nation), so the latest-opening zone in Arizona applies"))
  // Stricter assertion (review P1): the whole sentence, with the person's time and the window in the one zone named.
  await check("a straddling ZIP is named", () => says(at(cc, "2026-12-30T14:30:00Z", "KS", "67735", {}, "sms"), "Held until 8:00 a.m. Mountain: ZIP 67735 reaches two time zones, so the latest-opening zone in Kansas applies (it is 7:30 a.m. Mountain now; texting window 8am-9pm Mountain)"))
  // With no tenant state known every state row applies (9 a.m. start), so the hold lifts at 9.
  await check("no verified address: said so", () => says(at(cc, "2026-12-30T13:30:00Z", null), "Held until 9:00 a.m. Pacific: this person's address isn't verified, so the latest-opening zone they could be in applies (it is 5:30 a.m. Pacific now"))
  await check("a time zone on the record: said so", () => says(at(cc, "2026-12-30T13:30:00Z", null, undefined, { explicitTimeZone: LA }), "Held until 9:00 a.m. Pacific: the time zone on their record is Pacific time"))
  await control("the hold names no zone", CC, "return `Held until ${clockIn(at)} ${zoneName(zone)}: ${why}", "return `outside the window: ${why}", (m) => says(at(m, "2026-12-30T13:30:00Z", "FL", "32501"), "Held until 8:00 a.m. Central"))
  const approval = blankComments(readFileSync(join(ROOT, "lib/kernel/approval-authority.ts"), "utf8"))
  await check("the routine-release hold reads the ZIP and repeats the words", () => /time_zone, mailing_state, mailing_zip, mailing_address_verified/.test(approval) && /quiet hours\. \$\{q\.reason\}/.test(approval))

  for (const bad of ["42001xyz", "4200", "42001-12", "x42001"]) await check(`"${bad}" is unreadable, not 42001: all KY zones`, () => zones(reg, "KY", bad) === all("KY"))
  await check("CONTROL a whole ZIP and a ZIP+4 are read", () => zones(reg, "KY", " 42001 ") === CH && zones(reg, "KY", "42001-1234") === CH && zones(reg, "KY", "420011234") === CH)
  await control("the ZIP is cut to five characters again", REG, "/^\\d{5}(-?\\d{4})?$/.test(written) ?", "written.length >= 5 ?", (m) => zones(m, "KY", "42001xyz") === all("KY"))

  console.log("\nD2. a changed address is no longer the verified one")
  const person = (): Row => ({ id: "c1", brokerage_id: "b1", deleted_at: null, mailing_address: "1 River St", mailing_city: "Paducah", mailing_state: "KY", mailing_zip: "42001", mailing_address_verified: true })
  const corrected = async (m: any, updates: Row) => {
    tables = { contacts: [person()] }
    const r = await m.updateContactRecord({ contactId: "c1", brokerageId: "b1", updates })
    return { r, row: tables.contacts[0] }
  }
  const KC = "lib/kernel/crm.ts"
  const moved = async (m: any) => {
    const { r, row } = await corrected(m, { mailing_zip: "40202", mailing_city: "Louisville" })
    const q = cc.checkQuietHours("+12705550100", new Date("2026-12-30T13:30:00Z"), cc.recipientLocationEvidence(row))
    return (r.success && row.mailing_address_verified === false && q.basis === "conservative" && q.allowed === false) || { r, verified: row.mailing_address_verified, basis: q.basis }
  }
  const kernel = await load(KC)
  await check("a verified 42001 contact corrected to 40202 is unverified and takes the strictest window", () => moved(kernel))
  await control("the edit keeps the flag", KC, "Object.assign(updatePayload, unverifyChangedMailing(", "void (unverifyChangedMailing(", moved)
  await check("CONTROL the same address written again, and a phone edit, stay verified", async () =>
    (await corrected(kernel, { mailing_zip: "42001" })).row.mailing_address_verified === true && (await corrected(kernel, { phone: "+12705550101" })).row.mailing_address_verified === true)
  const gate = await load("lib/providers/mailing-cass-gate.ts")
  await check("an address written together with a verdict keeps it, Lob's or a provider's", () => ["lob_cass", "enrichment"].every((s) => gate.unverifyChangedMailing(person(), { mailing_zip: "40202", mailing_address_verified: true, mailing_address_source: s }).mailing_address_verified === true))
  await check("an unchanged address with a provider verdict: kept", () => gate.unverifyChangedMailing(person(), { mailing_zip: "42001", mailing_address_verified: true, mailing_address_source: "enrichment" }).mailing_address_verified === true)
  const { resolveMailingAddressForContact: resolveMailingAddress } = await load("lib/contacts/resolve-mailing-address.ts")
  const RA = "lib/contacts/resolve-mailing-address.ts"
  const resolver = await load(RA)
  const oldLead = (): Row => ({ id: "l1", brokerage_id: "b1", contact_id: "c1", mailing_address: "1 River St", mailing_city: "Paducah", mailing_state: "KY", mailing_zip: "42001", mailing_address_verified: true })
  const DELIVERABLE = { verified: true, deliverability: "deliverable", standardized: {} }
  const mail = async (m: any, verdict: Row | null) => {
    G.__LOB = { asked: [], verdict }
    const a = await m.resolveMailingAddressForContact({ contactId: "c1", brokerageId: "b1" })
    return { a, asked: G.__LOB.asked.join() }
  }
  const edited = async () => {
    tables = { contacts: [{ ...person(), mailing_address_source: "lob_cass" }], leads: [oldLead()] }
    await kernel.updateContactRecord({ contactId: "c1", brokerageId: "b1", updates: { mailing_address: "9 Main St", mailing_city: "Louisville", mailing_zip: "40202" } })
    return tables.contacts[0]
  }
  await check("a ZIP edited with no verdict: unverified and in the strictest window", async () => {
    const row = await edited()
    return (row.mailing_address_verified === false && row.mailing_address_source === null && cc.checkQuietHours("+12705550100", new Date("2026-12-30T13:30:00Z"), cc.recipientLocationEvidence(row)).basis === "conservative") || row
  })
  // DESIGN CHANGE (coordinator, after c4fcdc173): the resolver never pays. It answers the candidate and its state; the paid
  // check, its verdicts and "no verdict" are proved through real sends in scripts/wave160-tzc-mail-guard.ts.
  const toB = async (m: any) => {
    await edited()
    const r = await mail(m, DELIVERABLE)
    return (r.asked === "" && r.a?.zip === "40202" && r.a.street === "9 Main St" && r.a.source === "contact_direct" && r.a.verification === "needs_check") || r
  }
  await check("edited from A to B with the lead's verified A on file: answers B, to be checked, and buys nothing", () => toB(resolver))
  await control("an unverified contact address falls through to the lead's", RA, "if (c.mailing_address?.trim()) {", "if (c.mailing_address?.trim() && c.mailing_address_verified === true) {", toB)
  await check("only a Lob-ruled address reads as verified", async () => {
    tables = { contacts: [{ ...person(), mailing_address_source: "lob_cass" }], leads: [] }
    const ruled = (await mail(resolver, null)).a?.verification
    tables = { contacts: [{ ...person(), mailing_address_source: "enrichment" }], leads: [] }
    const flagged = (await mail(resolver, null)).a?.verification
    return `${ruled} ${flagged}` === "verified needs_check" || `${ruled} ${flagged}`
  })
  await check("a ruled or returned address is held", async () => {
    const out: string[] = []
    for (const source of ["lob_cass", "lob_returned_to_sender"]) {
      tables = { contacts: [{ ...person(), mailing_address_verified: false, mailing_address_source: (await load("lib/providers/mailing-cass-gate.ts"))[source === "lob_cass" ? "CASS_SOURCE" : "RETURNED_MAIL_SOURCE"] }], leads: [oldLead()] }
      const r = await mail(resolver, DELIVERABLE)
      out.push(`${r.a}:${r.asked}`)
    }
    return out.join(" ") === "null: null:" || out
  })
  await check("a contact with no address takes the lead's verified A, labelled as the lead's", async () => {
    tables = { contacts: [{ id: "c1", brokerage_id: "b1", mailing_address: null }], leads: [oldLead()] }
    const r = await mail(resolver, null)
    return (r.a?.zip === "42001" && r.a.source === "linked_lead" && r.a.leadId === "l1" && r.asked === "") || r
  })
  for (const [label, rel, call] of [["capture merge", "lib/contact-pipeline/contact-capture.ts", "update(unverifyChangedMailing(existing, {"], ["lead-to-contact link", "lib/contact-promotion/contact-creator.ts", "unverifyChangedMailing(c, patch)"], ["contact enrichment", "lib/lead-pipeline/enrichment-orchestrator.ts", "unverifyChangedMailing(entity, guardedContact.patch)"]]) {
    await check(`the ${label} writer goes through the same rule`, () => blankComments(readFileSync(join(ROOT, rel), "utf8")).includes(call))
  }

  const { createContactFromLead } = await load("lib/contact-promotion/contact-creator.ts")
  const converted = async (source: string) => {
    tables = { leads: [{ id: "l1", brokerage_id: "b1", contact_id: null }] }
    const lead = { id: "l1", brokerage_id: "b1", first_name: "Ana", last_name: "Ray", phone: "+18505550111", mailing_address: "1 Palafox St", mailing_city: "Pensacola", mailing_state: "FL", mailing_zip: "32501", mailing_address_source: source, mailing_address_verified: true, mailing_address_verified_at: "2026-12-01T00:00:00Z" }
    const r = await createContactFromLead(G.__TZC, { leadId: "l1", lead, agentId: "a1", brokerageId: "b1" })
    const row = tables.contacts?.[0]
    return row ? `${row.mailing_address_verified} ${cc.recipientLocationEvidence(row).verifiedState}` : `no contact: ${r.error}`
  }
  await check("a converted provider-verified contact is verified for calling and Lob-verified at its first send", async () => {
    const v = await converted("enrichment")
    return (v === "true FL" && gate.needsCassCheck(tables.contacts[0]) === true) || v
  })
  await check("CONTROL a Lob-verified one carries and is not re-bought", async () => (await converted("lob_cass")) === "true FL" && gate.needsCassCheck(tables.contacts[0]) === false)

  console.log("\nD3. an allowed send keeps where its zone came from")
  await check("the compliance log row of an allowed text names state, ZIP, county, zone and map digest", async () => {
    const tcpa = await load("lib/communication/tcpa-gate.ts")
    const Real = Date
    const now = Real.parse("2026-12-30T18:00:00Z")
    G.Date = class extends Real { constructor(...a: any[]) { if (a.length) super(a[0]); else super(now) } static now() { return now } }
    try {
      tables = { contacts: [{ ...person(), id: "c9", mailing_state: "FL", mailing_zip: "32501", tcpa_consent: true, tcpa_consent_date: "2026-12-01T00:00:00Z", dnc_status: false, dnc_verified_at: "2026-12-29T00:00:00Z", phone_status: "valid", sms_opt_out: false, contact_type: "buyer" }], brokerages: [{ id: "b1", state: "FL" }] }
      const r = await tcpa.enforceTCPACompliance({ channel: "sms", phone: "+18505550100", contactId: "c9", brokerageId: "b1", transactional: true })
      const place = tables.outbound_message_compliance_log?.[0]?.details?.quiet_hours_place
      const digest = JSON.parse(readFileSync(join(ROOT, ZIPS), "utf8")).digest
      return (r.allowed === true && JSON.stringify(place) === JSON.stringify({ state: "FL", zip: "32501", county: "Escambia County", zone: CH, zone_map_digest: digest })) || { r, place }
    } finally { G.Date = Real }
  })

  console.log("\nD4. marketing texts use the state rows that name texts (owner, 2026-12-31); transaction texts do not move")
  const text = (m: any, st: string, iso: string, opts: Row = {}) => m.checkQuietHours("+13055550123", new Date(iso), { verifiedState: st, verifiedZip: st === "FL" ? "33101" : null }, "sms", opts).allowed
  const lateEastern = "2026-12-31T01:30:00Z" // 20:30 in Florida and Maryland
  await check("FL, MD, OK: a marketing text at 20:30 local is refused", () => [text(cc, "FL", lateEastern), text(cc, "MD", lateEastern), text(cc, "OK", "2026-12-31T02:30:00Z")].join() === "false,false,false")
  await check("CONTROL the same Florida transaction text keeps the federal window", () => text(cc, "FL", lateEastern, { marketing: false }) === true)
  // RULE MOVED (integrator ruling, INT r4 item 3): Texas hours apply to marketing texts, a CONSERVATIVE APPLICATION (the row's note).
  await check("TX: a marketing text Sunday 10:00 or a weekday 8:30 is refused; Sunday 13:30 is open", () => [text(cc, "TX", "2027-01-03T16:00:00Z"), text(cc, "TX", "2026-12-30T14:30:00Z"), text(cc, "TX", "2027-01-03T19:30:00Z")].join() === "false,false,true")
  await check("CONTROL the same Texas transaction text keeps the federal window", () => text(cc, "TX", "2027-01-03T16:00:00Z", { marketing: false }) === true)
  await check("Texas's note says the application to texts is conservative and unverified", async () => { const reg = await load(REG); return /CONSERVATIVE APPLICATION to texts.*not verified/.test(JSON.stringify(reg.STATE_CALLING_RULES.find((r: Row) => r.jurisdiction === "TX").citations)) })
  await check("every seeded calling row states the channels it is applied to", async () => { const reg = await load(REG); return reg.STATE_CALLING_RULES.map((r: Row) => `${r.jurisdiction}:${r.callingRule.channels?.join("+")}`).join() === "FL:call+sms,MD:call+sms,OK:call+sms,TX:call+sms" || reg.STATE_CALLING_RULES.map((r: Row) => r.callingRule.channels) })
  await control("a row that names calls only leaves texts on the federal window", REG, "...r, key:", "...r, callingRule: { ...r.callingRule, channels: [\"call\"] }, key:", (m) => m.callingLimitsFor(["TX"], "sms").startHour === 9)
  await check("a row that states no channels covers texts too (fail closed)", async () => { const reg = await load(REG); const src = readFileSync(join(ROOT, REG), "utf8"); const bad = src.replace("...r, key:", () => "...r, callingRule: { ...r.callingRule, channels: undefined }, key:"); if (bad === src) return "mutation anchor not found"; const path = join(ROOT, dirname(REG), `__tzc_mutant${++mutants}_${basename(REG)}`); writeFileSync(path, bad); try { return (await import(pathToFileURL(path).href)).callingLimitsFor(["TX"], "sms").startHour === 9 && reg.callingLimitsFor(["TX"], "sms").startHour === 9 } finally { unlinkSync(path) } })
  await check("the gate: a Florida marketing text at 20:30 is held, the transaction text goes", async () => {
    const tcpa = await load("lib/communication/tcpa-gate.ts")
    const Real = Date
    const now = Real.parse(lateEastern)
    G.Date = class extends Real { constructor(...a: any[]) { if (a.length) super(a[0]); else super(now) } static now() { return now } }
    try {
      const run = async (transactional: boolean, extra: Row = {}, deals: Row[] = []) => {
        tables = { contacts: [{ ...person(), id: "c9", mailing_state: "FL", mailing_zip: "33101", tcpa_consent: true, tcpa_consent_date: "2026-12-01T00:00:00Z", dnc_status: false, dnc_verified_at: "2026-12-29T00:00:00Z", phone_status: "valid", sms_opt_out: false, contact_type: "buyer" }], brokerages: [{ id: "b1", state: "FL" }], contact_consent_events: [{ id: "e1", brokerage_id: "b1", contact_id: "c9", consent_type: "tcpa", consented: true, channels: ["sms", "voice"], purposes: ["marketing", "transactional"], created_at: "2026-12-01T00:00:00Z", consented_at: "2026-12-01T00:00:00Z" }], transactions: deals }
        const r = await tcpa.enforceTCPACompliance({ channel: "sms", phone: "+13055550123", contactId: "c9", brokerageId: "b1", transactional, ...extra })
        return r.allowed ? "sent" : r.blockReason
      }
      const got = [await run(false), await run(true)].join()
      if (got !== "quiet_hours,sent") return got
      const deal = [{ id: "t9", brokerage_id: "b1", contact_id: "c9", status: "under_contract", property_address: "1 River St", deleted_at: null }]
      const more = [await run(false, { channelPurpose: "update" }, deal), await run(false, { channelPurpose: "update" }), await run(false, { channelPurpose: "campaign" }, deal), await run(false, { channelPurpose: "conversation" })].join()
      return more === "sent,quiet_hours,no_consent,sent" || more // an open deal never releases a campaign text
    } finally { G.Date = Real }
  })

  console.log("\nE. one table: transaction deadlines use the same reader")
  const MS = "lib/transactions/milestone-service.ts"
  const { deadlineBearingMilestones } = await load("lib/transactions/milestone-catalog.ts")
  const deadline = async (m: any, state: string, zip: string | null) => {
    tables = { transactions: [{ id: "t1", brokerage_id: "b1", property_state: state, property_zip: zip }] }
    await m.ensureRequiredMilestones("t1", "b1", Object.fromEntries(deadlineBearingMilestones().map((e: any) => [e.deadline.termKey, "2027-01-15"])))
    const r = tables.calendar_events?.[0]
    return `${r?.start_at} ${r?.metadata?.time_zone_basis ?? "-"}`
  }
  const ms = await load(MS)
  await check("a Pensacola property's 5pm is Central, unlabelled", async () => { const d = await deadline(ms, "FL", "32501"); return d === "2027-01-15T23:00:00.000Z -" || d })
  await check("CONTROL with no ZIP it takes the earliest zone and says why", async () => { const d = await deadline(ms, "FL", null); return d === "2027-01-15T22:00:00.000Z earliest zone in FL; county not on file" || d })
  await check("the second table is gone and unimported", () => !existsSync(join(ROOT, "lib/transactions/split-state-zones.ts")) && !/SPLIT_STATE_ZONES|split-state-zones/.test(blankComments(readFileSync(join(ROOT, MS), "utf8"))))

  const AH = "lib/fatigue/after-hours.ts"
  const ah = await load(AH)
  const cda = await load("lib/transactions/cda-closing-policy.ts")
  const { US_STATES } = await load("lib/constants/us-states.ts")
  await check("after-hours and the CDA tenant zone answer the calling table's zone for every state; PR keeps its own", () => {
    const off = US_STATES.map((s: Row) => s.code).filter((c: string) => ah.timeZoneForState(c) !== (cc.STATE_TO_IANA_TIMEZONE[c] ?? (c === "PR" ? "America/Puerto_Rico" : null)) || (cc.STATE_TO_IANA_TIMEZONE[c] && cda.resolveTenantTimeZone({ state: c }).zone !== cc.STATE_TO_IANA_TIMEZONE[c]))
    return (off.length === 0 && ah.timeZoneForState("PR") === "America/Puerto_Rico" && ah.timeZoneForState("ZZ") === null && cda.resolveTenantTimeZone({ state: "KY" }).zone === NY) || off
  })
  const literalZones = (src: string) => (blankComments(src).match(/\b[A-Z]{2}: "(America|Pacific)\//g) ?? []).length
  await check("after-hours keeps no table of its own (PR only)", () => literalZones(readFileSync(join(ROOT, AH), "utf8")) === 1 || literalZones(readFileSync(join(ROOT, AH), "utf8")))
  await check("CONTROL the table finder sees a table", () => literalZones('const T = { AL: "America/Chicago", AK: "America/Anchorage" }') === 2)

  console.log("\nF. the generated map refuses a hand edit")
  const gen = (path: string) => spawnSync(process.execPath, ["--import", "tsx", join(ROOT, GEN), "--check", "--file", path], { cwd: ROOT, encoding: "utf8" })
  await check("--check passes on the committed file", () => { const r = gen(join(ROOT, ZIPS)); return r.status === 0 || `${r.status} ${r.stderr}` })
  await check("CONTROL --check fails when a mapped ZIP is edited by hand", () => {
    const dir = mkdtempSync(join(tmpdir(), "tzc-"))
    try {
      const text = readFileSync(join(ROOT, ZIPS), "utf8")
      const bad = text.replace('"straddling":"', '"straddling":"32501,')
      writeFileSync(join(dir, "z.json"), bad)
      const r = gen(join(dir, "z.json"))
      return (bad !== text && r.status === 1 && /STALE/.test(r.stderr)) || `${r.status} ${r.stderr}`
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  console.log(`\nWAVE160 TZC: ${passed} passed, ${failed} failed`)
  console.log("BLIND SPOTS: --check without --source proves only that the map and county table are unchanged since the digest was written (a recomputed digest passes), not that they came from the Census file; the zone data is Census 2020 ZCTAs (PO-box and newer ZIPs are unknown, so strictest) and Part 71's text read by county; split counties are not narrowed; no live record carries a county.")
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
