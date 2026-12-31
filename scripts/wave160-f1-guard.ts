/**
 * WAVE 160 F1 — consent and opt-out. SIMULATED: in-memory database, counted stubs; nothing is sent, dialled or billed.
 *   a. A STOP survives a registry re-scrub and is written by the one opt-out writer.
 *   b. A spoken "stop calling" whose write is refused is never closed or counted as honoured.
 *   c. The legacy home-value box grants phone consent only when its wording matched.
 *   d. An AI voicemail waits for the greeting to end.
 * Every item has a negative control that puts the defect back (a mutated sibling copy, removed in `finally`).
 * W160_ROOT points the same checks at another tree (used to show them red at base).
 */
import { registerHooks } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs"
import { join, resolve, dirname, basename } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = resolve(process.env.W160_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), ".."))
process.env.NEXT_PUBLIC_APP_URL = "https://app.test"
process.env.RELAY_SHARED_SECRET = "w160-proof-only"

type Row = Record<string, any>
const G = globalThis as any
let tables: Record<string, Row[]> = {}
let updates: Array<{ table: string; patch: Row }> = []
let inserts: Array<{ table: string; row: Row }> = []
let refuse: (table: string, op: string, patch: Row) => boolean = () => false

function from(table: string) {
  const filters: Array<(r: Row) => boolean> = []
  let op = "select"
  let payload: any = null
  const run = () => {
    if (refuse(table, op, payload ?? {})) return { data: null, error: { message: `refused ${op} on ${table}` }, count: null }
    const rows = (tables[table] ??= []).filter((r) => filters.every((f) => f(r)))
    if (op === "update") { updates.push({ table, patch: payload }); rows.forEach((r) => Object.assign(r, payload)); return { data: rows, error: null, count: rows.length } }
    if (op === "insert" || op === "upsert") {
      const added = (Array.isArray(payload) ? payload : [payload]).map((r: Row, i: number) => ({ id: `${table}-${tables[table].length + i + 1}`, ...r }))
      for (const row of added) { inserts.push({ table, row }); tables[table].push(row) }
      return { data: added, error: null, count: added.length }
    }
    return { data: rows, error: null, count: rows.length }
  }
  const q: any = new Proxy({}, {
    get(_t, k: string) {
      if (k === "then") return (ok: any, no: any) => Promise.resolve(run()).then(ok, no)
      if (k === "maybeSingle" || k === "single") return async () => { const r = run(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data } }
      if (k === "update" || k === "insert" || k === "upsert" || k === "delete") return (p: any) => { op = k; payload = p; return q }
      if (k === "eq") return (c: string, v: unknown) => { filters.push((r) => r[c] === v); return q }
      return () => q
    },
  })
  return q
}
G.__W160 = { db: { from, rpc: async () => ({ data: null, error: null }) }, emitted: [] as unknown[] }

const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__W160.db }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__W160.db }",
  "@/lib/kernel/emit": "export const emitKernelEvent = async () => ({ error: null }); export const asWriteResult = () => ({ error: null })",
  "@/lib/kernel/notification-engine": "export const processKernelEvent = async (e) => { globalThis.__W160.emitted.push(e) }",
  "@/lib/external/batchdata-mcp": "export const checkDncStatus = async () => ({ ok: true, dnc: false, unconfigured: false }); export const checkTcpaStatus = async () => ({ ok: true, tcpaLitigator: false, unconfigured: false })",
  "@/lib/ai-isa/property-lookup-rail": "export const resolveBatchDataAccess = async () => ({ allowed: true })",
  "@/lib/voice/twilio-voice": "export const resolveInboundContext = async () => globalThis.__W160.ctx; export const validateTwilioSignature = () => true; const no = async () => { throw new Error('the model must not be reached') }; export const planReceptionTurn = no, planTurnWithPrompt = no, bookShowingFromCall = no, rsvpOpenHouseFromCall = no, proposeSellerLeadFromCall = no, createCallbackTaskFromCall = no",
  "@/lib/voice/platform-reception": "export const isPlatformNumber = () => false; export const resolvePlatformReceptionContext = async () => null; export const capturePhoneProspect = async () => null",
  "@/lib/voice/twilio-tenancy": "export const resolveTenantTwilioCreds = async () => null",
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
  try { ok = (await fn()) === true } catch (e) { why = (e instanceof Error ? e.message : String(e)).slice(0, 160) }
  if (ok) passed++; else failed++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${why ? ` — ${why}` : ""}`)
}
const load = (rel: string) => import(pathToFileURL(join(ROOT, rel)).href)
const code = (rel: string) => stripComments(readFileSync(join(ROOT, rel), "utf8"))
let mutants = 0
/** NEGATIVE CONTROL: put the defect back into a sibling copy, run the same probe, require it to FAIL; remove the copy. */
async function control(name: string, rel: string, fixed: string | RegExp, defect: string, probe: (mod: any, src: string) => Promise<boolean> | boolean, run = true) {
  await check(`CONTROL ${name}`, async () => {
    const src = readFileSync(join(ROOT, rel), "utf8")
    const bad = src.replace(fixed, defect)
    if (bad === src) throw new Error("mutation anchor not found")
    const copy = join(ROOT, dirname(rel), `__w160_mutant${++mutants}_${basename(rel)}`)
    writeFileSync(copy, bad)
    try { return (await probe(run ? await import(pathToFileURL(copy).href) : null, stripComments(bad))) === false } finally { unlinkSync(copy) }
  })
}
function reset(seed: Record<string, Row[]> = {}) { tables = JSON.parse(JSON.stringify(seed)); updates = []; inserts = []; refuse = () => false; G.__W160.emitted.length = 0 }

async function main() {
  const B = "b1"
  const stopped = () => ({ contacts: [{ id: "c1", brokerage_id: B, dnc_status: true, dnc_verified_at: "2000-01-01T00:00:00Z", tcpa_consent: true, phone: "+13055550100" }] })
  const person = () => ({
    leads: [{ id: "l1", brokerage_id: B, contact_id: "c1", phone: "+13055550100", email: "a@b.test", agent_id: null }],
    contacts: [{ id: "c1", brokerage_id: B, phone: "+13055550100", email: "a@b.test", agent_id: null }],
  })

  console.log("\na — a stop survives the registry and goes through the one writer")
  const gateProbe = async (mod: any) => {
    reset(stopped())
    const r = await mod.enforceTCPACompliance({ contactId: "c1", brokerageId: B, phone: "+13055550100", channel: "sms", transactional: true })
    return r.allowed === false && r.blockReason === "dnc" && tables.contacts[0].dnc_status === true
  }
  const gate = "lib/communication/tcpa-gate.ts"
  await check("a stale-verdict do-not-contact still blocks and is not cleared by a clean registry", async () => gateProbe(await load(gate)))
  await check("positive: a clean number stamps the verdict without writing dnc_status", async () => {
    reset({ contacts: [{ ...stopped().contacts[0], dnc_status: false }] })
    const mod = await load(gate)
    await mod.enforceTCPACompliance({ contactId: "c1", brokerageId: B, phone: "+13055550100", channel: "sms", transactional: true })
    const stamp = updates.find((u) => u.table === "contacts" && "dnc_verified_at" in u.patch)
    return !!stamp && !("dnc_status" in stamp.patch)
  })
  await control("registry clears the stored stop", gate,
    /if \(contact\.dnc_status === true\) \{([\s\S]*?)if \(!isDncTcpaVerdictFresh/, "if (contact.dnc_status === true && isDncTcpaVerdictFresh(contact.dnc_verified_at as string | null)) {$1if (!isDncTcpaVerdictFresh", gateProbe)

  const runner = "lib/compliance/phone-scrub-runner.ts"
  const scrubProbe = async (mod: any) => { const r = await mod.scrubPhonesForPatch(["3055550100"]); return !("dnc_status" in r.patch) && !!r.patch.dnc_verified_at }
  await check("enrichment's clean scrub patch carries the stamp and never dnc_status:false", async () => scrubProbe(await load(runner)))
  await control("enrichment writes dnc_status:false", runner, "if (patch.dnc_status === false) delete patch.dnc_status", "", scrubProbe)

  const tool = "lib/ai-isa/batchdata-isa-tools.ts"
  const toolProbe = (src: string) => /seen\.r\.dnc \? \{ dnc_status: true \} : \{\}/.test(src) && !/dnc_status:\s*seen\.r\.dnc,/.test(src)
  await check("the ISA DNC tool only ever SETS the flag", () => toolProbe(code(tool)))
  await control("the ISA tool writes the registry verdict", tool, "...(seen.r.dnc ? { dnc_status: true } : {}),", "dnc_status: seen.r.dnc,", (_m, s) => toolProbe(s), false)

  const handler = "lib/ai-isa/conversation-handler.ts"
  const halt = (mod: any) => mod.haltEngagementForNegativeReply({ leadId: "l1", body: "please stop emailing me", brokerageId: B }, { client: G.__W160.db, emit: async () => {} })
  await check("an email stop writes the writer's flags on the lead AND its contact, with suppression rows", async () => {
    reset(person()); const r = await halt(await load(handler))
    const c = tables.contacts[0], l = tables.leads[0]
    return r.halted && !r.contactSuppressionError && c.sms_opt_out === true && c.phone_opt_out === true && c.dnc_status === true && !!c.opt_out_source
      && l.sms_opt_out === true && l.call_stop_flag === true && inserts.some((i) => i.table === "contact_suppression_list")
  })
  const refusedProbe = async (mod: any) => {
    reset(person()); refuse = (t, op) => t === "contacts" && op === "update"
    const r = await halt(mod); return !!r.contactSuppressionError
  }
  await check("adverse: a refused contact write is reported, never honoured", async () => refusedProbe(await load(handler)))
  await control("the refusal is dropped", handler, "[stop.error, flagError]", "[flagError]", refusedProbe)

  const kernel = "lib/kernel/ai-isa.ts"
  const route = (mod: any) => mod.routeHistoryToCanonicalEntity({ ctx: { brokerageId: B, userId: null }, inboundText: "STOP", entityType: "contact", entityId: "c1", channel: "sms" })
  await check("the kernel STOP writes sms_opt_out through the writer", async () => {
    reset(person()); const r = await route(await load(kernel))
    return r.success === true && tables.contacts[0].sms_opt_out === true && tables.contacts[0].opt_out_source === "inbound_sms"
  })
  // FIXTURE MOVED (wave 160 lane LV-COMMS): a plain STOP is texts and calls, so the write refused here is the texts flag.
  const kernelRefused = async (mod: any) => { reset(person()); refuse = (t, op, p) => t === "contacts" && op === "update" && "sms_opt_out" in p; return (await route(mod)).success === false }
  await check("adverse: a refused kernel STOP returns success:false", async () => kernelRefused(await load(kernel)))
  await control("the kernel ignores the refusal", kernel, "if (stop.error) {", "if (false) {", kernelRefused)

  // Wave 160 review: the flags land but the suppression-list row is refused (listSynced false) — a send keyed by the bare
  // number reads only the list, so the stop is NOT fully honoured and the helper must say so.
  const stopWriter = "lib/ai-isa/opt-out-writer.ts"
  const unlisted = async (mod: any) => {
    reset(person()); refuse = (t, op) => t === "contact_suppression_list" && (op === "insert" || op === "upsert")
    const r = await mod.recordStopEverywhere(G.__W160.db, B, { entityType: "contact", entityId: "c1", source: "inbound_sms", rawMessage: "STOP" }, { client: G.__W160.db, emit: async () => {} })
    return tables.contacts[0].sms_opt_out === true && /suppression-list row was not written/.test(String(r.error ?? ""))
  }
  await check("adverse: a stop whose suppression-list row was refused is reported, never honoured", async () => unlisted(await load(stopWriter)))
  await check("positive: with the list row written there is no error", async () => {
    reset(person())
    const r = await (await load(stopWriter)).recordStopEverywhere(G.__W160.db, B, { entityType: "contact", entityId: "c1", source: "inbound_sms", rawMessage: "STOP" }, { client: G.__W160.db, emit: async () => {} })
    return !r.error && inserts.some((i) => i.table === "contact_suppression_list")
  })
  await control("the unlisted stop is dropped", stopWriter, /\n  else if \(first\.listSynced === false\)[^\n]*/, "", unlisted)

  console.log("\nb — a spoken stop that could not be written is not honoured")
  const writer = "lib/ai-isa/opt-out-writer.ts"
  const raised = async (mod: any) => {
    reset(person())
    await mod.raiseSpokenOptOutNotRecorded(G.__W160.db, { brokerageId: B, entityType: "contact", entityId: "c1", callId: "v1", agentUserId: "u1", error: "refused" })
    return inserts.some((i) => i.table === "self_heal_events") && inserts.some((i) => i.table === "notifications" && i.row.priority === "high")
  }
  await check("a refused spoken stop raises an exception and tells the agent", async () => raised(await load(writer)))
  await control("no exception is raised", writer, "await recordBestEffortLoss(supabase,", "void (supabase,", raised)

  // FIXTURE MOVED (wave 160 integration): since F3 the relay plan door names its tenant from OUR ledger row (brokerage_id and our leg's number), never from the request, so the open call row carries them.
  const seed = () => ({ ...person(), voice_calls: [{ id: "v1", vendor_call_id: "CA1", brokerage_id: B, phone_from: "+1786", phone_to: "+1305", ended_at: null, contact_id: "c1", lead_id: null, direction: "outbound", ai_notes: notes, transcription: null }] })
  const { encodeOutboundBrief } = await load("lib/voice/twilio-outbound.ts")
  const notes = encodeOutboundBrief({ objective: "follow up", contactName: "Ann" })
  const relayRun = async (mod: any, refused: boolean, forward: string | null) => {
    reset(seed()); if (refused) refuse = (t, op) => t === "contacts" && op === "update"
    G.__W160.ctx = { brokerageId: B, authToken: "t", forwardNumber: forward, agentUserId: "u1", identity: {} }
    const res = await mod.POST(new Request("https://app.test/api/voice/relay/plan", { method: "POST", headers: { "x-relay-secret": "w160-proof-only", "content-type": "application/json" }, body: JSON.stringify({ callSid: "CA1", to: "+1305", from: "+1786", utterance: "stop calling me" }) }))
    return res.json()
  }
  const turnRun = async (mod: any, refused: boolean, forward: string | null) => {
    reset(seed()); if (refused) refuse = (t, op) => t === "contacts" && op === "update"
    G.__W160.ctx = { brokerageId: B, authToken: "t", forwardNumber: forward, agentUserId: "u1", identity: {} }
    const body = new URLSearchParams({ To: "+1786", From: "+1305", CallSid: "CA1", SpeechResult: "stop calling me" })
    const res = await mod.POST(new Request("https://app.test/api/voice/twilio/turn", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body }))
    return res.text()
  }
  const relay = "app/api/voice/relay/plan/route.ts"
  const turn = "app/api/voice/twilio/turn/route.ts"
  const relayProbe = async (mod: any) => {
    const r = await relayRun(mod, true, null)
    // WORDING MOVED (integrator ruling, wave 160 LP1): never promise a removal that was not saved.
    return r.endSession === true && r.say === "I've noted your request and a team member will confirm it." && !/I've recorded|won't call/.test(r.say) && tables.voice_calls[0].outcome !== "opt_out" && inserts.some((i) => i.table === "self_heal_events")
  }
  const turnProbe = async (mod: any) => {
    const x = await turnRun(mod, true, null)
    return x.includes("<Hangup/>") && !x.includes("<Gather") && /* WORDING MOVED (integrator ruling, wave 160 LP1) */ x.includes("team member will confirm it") && !/call you again|I(&apos;|')ve recorded/.test(x) && inserts.some((i) => i.table === "self_heal_events") && tables.voice_calls[0].outcome !== "opt_out"
  }
  await check("relay: a refused write with nobody to hand to says goodbye, hangs up, raises, is not counted", async () => relayProbe(await load(relay)))
  await check("turn: a refused write with nobody to hand to says goodbye, hangs up, raises, is not counted", async () => turnProbe(await load(turn)))
  await check("turn: with a forward number the caller is handed to a person", async () => {
    const x = await turnRun(await load(turn), true, "+13055550199")
    return x.includes("<Dial>+13055550199</Dial>") && tables.voice_calls[0].outcome === "transferred"
  })
  await check("positive: both transports close as opt_out when the write lands", async () => {
    const r = await relayRun(await load(relay), false, null)
    const relayOk = r.endSession === true && tables.voice_calls[0].outcome === "opt_out"
    const x = await turnRun(await load(turn), false, null)
    return relayOk && x.includes("<Hangup/>") && tables.voice_calls[0].outcome === "opt_out"
  })
  // FIXTURE MOVED (integrator ruling, wave 160 LP1): both transports read the result in ONE place now, honorSpokenStop.
  const sharedProbe = async (mod: any) => {
    reset(seed()); refuse = (t, op) => t === "contacts" && op === "update"
    const r = await mod.honorSpokenStop(G.__W160.db, { channel: "telephone", brokerageId: B, contactId: "c1", leadId: null, callerPhone: "+1305", callId: "v1", agentUserId: "u1", words: "stop calling me" })
    return r.outcome === "refused" && !/recorded|call you again/.test(r.say)
  }
  await control("the shared path ignores the result", writer, "if (!result.success) refusal", "if (false) refusal", sharedProbe)

  const gatherAgain = async (mod: any) => turnProbe(mod)
  /* FIXTURE MOVED (integrator ruling, wave 160 LP1) */ await control("the AI keeps talking", turn, "return xml(twimlHangup(res.say))", "return xml(twimlGatherTurn(res.say, url))", gatherAgain)

  console.log("\nc — the legacy box")
  const capture = "lib/contact-pipeline/contact-capture.ts"
  const boxProbe = (mod: any) => mod.legacyBoxPhoneConsent(true, "other words", "the words").given === false
  await check("ticked but the words did not match → not given", async () => boxProbe(await load(capture)))
  await check("positive: ticked with the matching words → given; unticked → not given", async () => {
    const m = await load(capture)
    return m.legacyBoxPhoneConsent(true, " the words ", "the words").given === true && m.legacyBoxPhoneConsent(false, "the words", "the words").given === false
  })
  await control("given = the tick alone", capture, "given: ticked === true && textMatched", "given: ticked === true", boxProbe)
  const home = "app/actions/home-value.ts"
  const homeProbe = (src: string) => /family: "phone", given: legacy\.given/.test(src) && !/given: tcpaConsent === true/.test(src)
  await check("the home-value door records that answer", () => homeProbe(code(home)))
  await control("the door records the tick alone", home, "given: legacy.given", "given: tcpaConsent === true", (_m, s) => homeProbe(s), false)

  // The other doors on the same root cause (source checks: each route needs a live session to drive).
  const doors: Array<[string, string, (s: string) => boolean, string, string]> = [
    ["open-house kiosk", "app/api/open-house/attend/route.ts", (s) => /given: legacyBoxPhoneConsent\(tcpaConsent, tcpaConsentText, doorText\)\.given/.test(s), "given: legacyBoxPhoneConsent(tcpaConsent, tcpaConsentText, doorText).given", "given: true"],
    ["widget callback", "app/api/widget/live-agent-request/route.ts", (s) => /given: legacyBoxPhoneConsent\(/.test(s) && !/given: tcpaConsent === true/.test(s), "given: legacyBoxPhoneConsent(tcpaConsent, (body as { tcpaConsentText?: unknown }).tcpaConsentText, CALLBACK_LEGACY_TEXT).given", "given: tcpaConsent === true"],
    ["home-value activity note", home, (s) => /phone: phoneConsented \? phone : null,\s*sell_timeline/.test(s), "phone: phoneConsented ? phone : null,\n            sell_timeline", "phone: tcpaConsent ? phone : null,\n            sell_timeline"],
    // FIXTURE MOVED (wave 160 ruling: one raise for a refused stop): the route calls the writer module's raise, which records.
    ["providers/inbound reads the writer's result", "app/api/providers/inbound/route.ts", (s) => /if \(!written\.success\)/.test(s) && /await raiseSpokenOptOutNotRecorded\(/.test(s) && /opt_out_recorded: false/.test(s), "if (!written.success) {", "if (false) {"],
  ]
  for (const [name, rel, probe, fixed, defect] of doors) {
    await check(`${name}`, () => probe(code(rel)))
    await control(name, rel, fixed, defect, (_m, s) => probe(s), false)
  }
  const post = "lib/ai-isa/post-call-outcome.ts"
  const postProbe = async (mod: any) => {
    reset({ ...person(), voice_calls: [{ id: "v1", brokerage_id: B, contact_id: "c1", lead_id: null, agent_id: null, transcription: "Caller: stop calling me", direction: "outbound" }], call_analyses: [{ voice_call_id: "v1", sentiment: "negative" }] })
    const r = await mod.routePostCallOutcome(G.__W160.db, "v1")
    const c = tables.contacts[0]
    const wrote = r.ok === true && c.sms_opt_out === true && c.phone_opt_out === true && c.call_stop_flag === true && c.opt_out_source === "inbound_call"
    reset({ ...person(), voice_calls: [{ id: "v1", brokerage_id: B, contact_id: "c1", lead_id: null, agent_id: null, transcription: "Caller: stop calling me", direction: "outbound" }], call_analyses: [{ voice_call_id: "v1", sentiment: "negative" }] })
    refuse = (t, op) => t === "contacts" && op === "update"
    return wrote && (await mod.routePostCallOutcome(G.__W160.db, "v1")).ok === false
  }
  await check("post-call opt-out goes through the writer; a refusal is not ok", async () => postProbe(await load(post)))
  await control("post-call writes a bare flag", post, 'const stop = await recordStopEverywhere(svc, call.brokerage_id, {', 'const stop: { error?: string } = {}; void ({', postProbe)

  console.log("\nd — the voicemail waits for the beep")
  const outbound = "lib/voice/twilio-outbound.ts"
  const amdProbe = (src: string) => /machineDetection:\s*"DetectMessageEnd"/.test(src)
  await check("the dial asks Twilio for DetectMessageEnd", () => amdProbe(code(outbound)))
  await check("positive: the answer route treats machine_end_* as a machine", () => code("app/api/voice/twilio/outbound/route.ts").includes('answeredBy.startsWith("machine")'))
  await control("speak at machine_start", outbound, 'machineDetection: "DetectMessageEnd"', 'machineDetection: "Enable"', (_m, s) => amdProbe(s), false)

  console.log(`\nwave160-f1: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
