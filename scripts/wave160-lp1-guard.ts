/**
 * WAVE 160 LP1 — call compliance. SIMULATED: in-memory database, counted stubs; nothing is sent, dialled, synthesized or billed.
 *   A. one spoken stop on both transports: detector, key 9, model signal, nothing claimed unsaved, refused write, recording.
 *   B. the call notice, the fixed voicemail words and the campaign-drop hold.
 *   C. the open-deal hand dial behind a warning (owner, 2026-12-30).
 *   D. state calling rows, per-county zones, the tenant's strictest states, the daily cap.
 *   E. the held-campaign loop.
 * Controls put a defect back into a sibling copy (removed in `finally`) and require the probe to fail.
 * W160_ROOT points the same checks at another tree (used to show them red at base).
 */
import { createHash, createHmac } from "node:crypto"
import { registerHooks } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs"
import { join, resolve, dirname, basename } from "node:path"
import { blankComments, stripComments } from "./strip-comments"

const ROOT = resolve(process.env.W160_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), ".."))
process.env.NEXT_PUBLIC_APP_URL = "https://app.test"
process.env.RELAY_SHARED_SECRET = "w160-proof-only"
process.env.SECRETS_ENCRYPTION_KEY = "0".repeat(64) // a dummy signing key for the simulated bridge token

type Row = Record<string, any>
const G = globalThis as any
const RealDate = Date
/** Wednesday 2026-12-30, 13:00 New York / 12:00 Chicago. */
let NOW = RealDate.parse("2026-12-30T18:00:00.000Z")
class PinnedDate extends RealDate {
  constructor(...args: unknown[]) { if (args.length === 0) super(NOW); else super(...(args as [number])) }
  static now(): number { return NOW }
}
G.Date = PinnedDate

let tables: Record<string, Row[]> = {}
let refuse: (table: string, op: string) => boolean = () => false
let seq = 0

function from(table: string) {
  const filters: Array<(r: Row) => boolean> = []
  let op = "select"
  let payload: any = null
  const like = (v: unknown, p: string) => new RegExp(`^${p.split("%").map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`, "i").test(String(v ?? ""))
  const run = () => {
    if (refuse(table, op)) return { data: null, error: { message: `refused ${op} on ${table}` }, count: null }
    const all = (tables[table] ??= [])
    if (op === "insert" || op === "upsert") {
      const added = (Array.isArray(payload) ? payload : [payload]).map((r: Row) => ({ id: `${table}-${++seq}`, created_at: new Date().toISOString(), ...r }))
      for (const row of added) {
        if (table === "agent_action_ledger" && row.idempotency_key && all.some((r) => r.idempotency_key === row.idempotency_key)) return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" }, count: null }
        // Mirrors the LIVE uq_suppression_phone index.
        if (table === "platform_suppression_list" && row.phone_digits && all.some((r) => r.phone_digits === row.phone_digits)) return { data: null, error: { code: "23505", message: "uq_suppression_phone" }, count: null }
        all.push(row)
      }
      return { data: added, error: null, count: added.length }
    }
    const rows = all.filter((r) => filters.every((f) => f(r)))
    // Mirrors the LIVE m1347 trigger: a suppression row's reason is never changed.
    if (op === "update" && table === "platform_suppression_list" && rows.some((r) => "reason" in payload && payload.reason !== r.reason)) return { data: null, error: { code: "23514", message: "m1347: reason is immutable" }, count: null }
    if (op === "update") rows.forEach((r) => Object.assign(r, payload))
    return { data: rows, error: null, count: rows.length }
  }
  const q: any = new Proxy({}, {
    get(_t, k: string) {
      if (k === "then") return (ok: any, no: any) => Promise.resolve(run()).then(ok, no)
      if (k === "maybeSingle" || k === "single") return async () => { const r = run(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data } }
      if (k === "update" || k === "insert" || k === "upsert" || k === "delete") return (p: any) => { op = k; payload = p; return q }
      if (k === "eq") return (c: string, v: unknown) => { filters.push((r) => r[c] === v); return q }
      if (k === "in") return (c: string, v: unknown[]) => { filters.push((r) => v.includes(r[c])); return q }
      if (k === "is") return (c: string, v: unknown) => { filters.push((r) => (r[c] ?? null) === v); return q }
      if (k === "gte") return (c: string, v: string) => { filters.push((r) => String(r[c] ?? "") >= v); return q }
      if (k === "ilike") return (c: string, p: string) => { filters.push((r) => like(r[c], p)); return q }
      if (k === "or") return (expr: string) => { const parts = expr.split(",").map((e) => e.split(".")); filters.push((r) => parts.some(([c, o, ...v]) => o === "eq" && String(r[c]) === v.join("."))); return q }
      return () => q
    },
  })
  return q
}
G.__W160 = { db: { from, rpc: async () => ({ data: null, error: null }) }, ctx: null, plan: null, legs: 0, synth: [] as string[], autonomy: 0, recordingStop: { ok: true } as Row }

const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__W160.db }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__W160.db }",
  "@/lib/kernel/emit": "export const emitKernelEvent = async () => ({ error: null }); export const asWriteResult = () => ({ error: null })",
  "@/lib/kernel/notification-engine": "export const processKernelEvent = async () => {}",
  "@/lib/external/batchdata-mcp": "export const checkDncStatus = async () => ({ ok: true, dnc: false, unconfigured: false }); export const checkTcpaStatus = async () => ({ ok: true, tcpaLitigator: false, unconfigured: false })",
  "@/lib/ai-isa/property-lookup-rail": "export const resolveBatchDataAccess = async () => ({ allowed: true })",
  "@/lib/voice/twilio-voice": "export const resolveInboundContext = async () => globalThis.__W160.ctx; export const validateTwilioSignature = () => true; export const planReceptionTurn = async () => globalThis.__W160.plan, planTurnWithPrompt = async () => globalThis.__W160.plan; const no = async () => ({ ok: false }); export const bookShowingFromCall = no, rsvpOpenHouseFromCall = no, proposeSellerLeadFromCall = no, createCallbackTaskFromCall = no",
  "@/lib/voice/platform-reception": "export const isPlatformNumber = () => !!globalThis.__W160.platform; export const resolvePlatformReceptionContext = async () => ({}); export const capturePhoneProspect = async () => null",
  "@/lib/voice/twilio-tenancy": "export const resolveTenantTwilioCreds = async () => ({ accountSid: 'AC-simulated', authToken: 't' }); export const resolveTelephoneSender = async () => ({ ok: true, creds: {}, fromNumber: globalThis.__W160.from ?? '+13055550100' })",
  "@/lib/providers/twilio/client": "export const placeCall = async () => { globalThis.__W160.legs++; globalThis.__W160.onDial?.(); return { ok: true, status: 201, data: { sid: 'CA-sim' } } }; export const stopCallRecording = async () => globalThis.__W160.recordingStop; export const hangupCall = async () => ({ ok: true })",
  "@/lib/auth/agent-work-oversight": "export const assertWorksAgentRecord = async () => ({ ok: true })",
  // The drop rail's gates are stand-ins: this guard judges only the hold that follows them.
  "@/lib/communication/tcpa-gate:drop": "export const enforceTCPACompliance = async () => ({ allowed: true }); export const leadStageRefusal = async () => null",
}
const DROP_STUBS: Record<string, string> = {
  "@/lib/communication/tcpa-gate": STUBS["@/lib/communication/tcpa-gate:drop"],
  "@/lib/kernel/compliance": "export const evaluateOutbound = async () => ({ allowed: true, violations: [] })",
  "@/lib/kernel/seat-usage": "export const sendingSeatRefusal = async () => null",
  "@/lib/providers/dispatch": "export const autonomyHoldFor = async () => { globalThis.__W160.autonomy++; return null }; export const vendorBudgetPreflight = async () => ({ refusal: null })",
  "@/lib/branding/resolve-brand-context": "export const resolveBrandContext = async () => ({ brokerageName: 'Sunrise Realty', display: { phone: '+13055550100' } })",
  "@/lib/agentic-os/connector-gateway": "export const callConnector = async () => ({ success: true, data: {} })",
  "@/lib/voice/render-voice-drop": "export const renderVoiceDrop = async (a) => { globalThis.__W160.synth.push(a.script); return { ok: true, url: 'https://media.test/x.mp3' } }",
}
const file = (base: string) => [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((p) => existsSync(p) && !statSync(p).isDirectory())
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const from = String(ctx.parentURL ?? "")
    if (spec === "ws" && from.includes("relay-companion")) return { url: `data:text/javascript,${encodeURIComponent("export class WebSocketServer { on(_, f) { globalThis.__W160.wss = f } }")}`, shortCircuit: true }
    if (spec === "node:http" && from.includes("relay-companion")) return { url: `data:text/javascript,${encodeURIComponent("export const createServer = () => ({ listen() {} })")}`, shortCircuit: true }
    if (from.includes("app/actions/voice-call-bridge")) {
      const fake: Record<string, string> = { "@/lib/voice/twilio-outbound": "export const placeWhisperBridgeCall = async (_, input) => { globalThis.__W160.bridged = input; return { ok: false, error: 'warn', blocked: true, blockReason: 'stop_warning_required' } }", "@/lib/identity/get-agent-context": "export const getAgentContext = async () => ({ isAuthenticated: true, brokerageId: 'b1', userId: 'u1', userType: 'broker' })", "@/lib/auth/require-caller": "export const getStaffAgentContext = async () => ({})" }
      if (fake[spec]) return { url: `data:text/javascript,${encodeURIComponent(fake[spec])}`, shortCircuit: true }
    }
    const dropCaller = from.includes("orchestrate-voicedrop-send")
    const stub = (dropCaller ? DROP_STUBS[spec] : undefined) ?? STUBS[spec]
    if (stub !== undefined) return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    if (spec.startsWith("@/")) { const p = file(join(ROOT, spec.slice(2))); if (p) return { url: pathToFileURL(p).href, shortCircuit: true } }
    return next(spec, ctx)
  },
})

let passed = 0
let failed = 0
async function check(name: string, fn: () => unknown | Promise<unknown>) {
  let ok = false
  let why = ""
  try { const r = await fn(); ok = r === true; if (!ok && r !== false) why = JSON.stringify(r)?.slice(0, 240) ?? "" } catch (e) { why = (e instanceof Error ? e.message : String(e)).slice(0, 200) }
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
    const path = join(ROOT, dirname(rel), `__w160_mutant${++mutants}_${basename(rel)}`)
    writeFileSync(path, bad)
    try { return (await probe(await import(pathToFileURL(path).href))) !== true } finally { unlinkSync(path) }
  })
}

const B = "b1"
const rows = (t: string) => tables[t] ?? []
const reset = (seed: Record<string, Row[]> = {}) => { tables = structuredClone(seed); refuse = () => false; G.__W160.legs = 0; G.__W160.synth = [] }

async function main() {
  const U = "lib/ai-isa/opt-out-utils.ts"
  const utils = await load(U)
  console.log("\nA. one spoken stop")
  const STOPS = ["stop calling", "please stop calling me", "don't call me again", "please don't call back", "do not call this number", "I want to be removed from your list", "can you remove me", "take me off your list", "remove me from your calls", "I revoke my consent", "I said stop", "I told you to stop calling", "stop texting me", "quit calling", "lose my number", "unsubscribe", "stop", "put me on your do not call list", "remove me please"]
  const EVERYDAY = ["I'll stop by on Saturday", "can you stop the showing", "I need to cancel my appointment", "we want to sell at the end of the month", "don't call my husband, call me", "can you remove the lockbox", "take me through the list of homes", "the bus stop is close", "I can't stop thinking about that kitchen", "stop calling the seller and call me", "quit my job last week", "remove the old carpet", "is the price firm or will it end soon", "what's the opt out period on the contract", "I want to be added to your list", "we never call the HOA", "no more stairs for us", "please call me back"]
  const spoken = (m: any, t: string) => m.detectOptOutIntent(t, { spoken: true })
  await check("every stop phrasing is heard as a telephone stop (19)", () => { const miss = STOPS.filter((t) => { const r = spoken(utils, t); return !(r.isOptOut && r.channel === "telephone") }); return miss.length === 0 || miss }) // WORDING MOVED: "phone" is now "telephone" (calls and texts)
  await check("no everyday phrase is read as a stop (18)", () => { const hit = EVERYDAY.filter((t) => spoken(utils, t).isOptOut); return hit.length === 0 || hit })
  await check("e-mail only when named; 'do not contact me' is everything", () => spoken(utils, "stop emailing me").channel === "email" && spoken(utils, "please do not contact me").channel === "all")
  // FIXTURE MOVED: the list phrasings are one rule of the one detector.
  await control("the list phrasings are dropped", U, "  { re: /\\b(?:take|remove) (?:me|us) (?:off of|off|from)", "  { re: /(?!)", (m) => STOPS.every((t) => spoken(m, t).isOptOut))
  await check("a reply claiming removal is recognised; an ordinary reply is not", () => ["I've removed you from our list.", "We won't call you again.", "You're off our list now.", "You won't hear from us."].every((t) => utils.claimsRemoval(t)) && !["I can help with that.", "I'll have the agent call you."].some((t) => utils.claimsRemoval(t)))


  // The independent review's own corpora (lp1r p1): kept here so both directions stay proven.
  const REVIEW_STOPS = ["I want to be removed from your list", "please don't call back", "I revoke my consent", "I don't want any more calls", "please put me on your no-call list", "stop bothering me", "take my number off your list", "I want off your list", "never contact me again", "delete my number", "opt me out", "please stop calling me and texting me", "don't call me anymore", "I'm not interested, please don't call me", "no more phone calls please", "stop it", "I withdraw my consent to be called", "I am on the do not call list"]
  const REVIEW_EVERYDAY = ["can we stop by Tuesday", "can you stop at the house on the way", "don't text me the address, email it", "don't call me before 10", "don't call me at work, call my cell", "don't text me, call me instead", "never call me on my work phone", "don't call back until after five", "stop calling it a fixer-upper", "do not reach out to the seller yet", "don't contact me until after the closing", "I want to be removed from the title", "I'd like to be taken off the loan", "can you remove me from the group text and add my wife", "I'll lose my number next week, I'm switching carriers", "no more calls after 8 please", "I do not want to be contacted by the lender", "take me off the list for the Oak Street showing", "I said stop at the gas station", "leave me alone with the kitchen for a minute", "stop texting at night"]
  const REVIEW_CLAIMS = ["We'll take you off our list.", "I'll remove you from our list.", "You'll be removed from our list.", "We'll stop calling you.", "I've added you to our do-not-call list.", "Your request is recorded.", "Got it, I've recorded that.", "You have been opted out.", "No more calls from us.", "We won't reach out again.", "Consider it done.", "I've taken you off the list.", "You're unsubscribed.", "Understood, you will not be called again.", "I've noted that you don't want calls, so we'll stop."]
  const FCC_WORDS = ["stop", "quit", "end", "revoke", "opt out", "cancel", "unsubscribe", "remove me", "no more calls", "don't contact me"]
  const doors = (m: any, t: string) => [m.detectOptOutIntent(t), spoken(m, t)]
  const heard = (m: any, list: string[]) => { const miss = list.filter((t) => !doors(m, t).every((r) => r.isOptOut && r.confidence === "high" && r.channel !== "sms" && r.channel !== "phone")); return miss.length === 0 || miss }
  const quiet = (m: any) => { const hit = REVIEW_EVERYDAY.filter((t) => doors(m, t).some((r) => r.isOptOut)); return hit.length === 0 || hit }
  await check(`the review's ${REVIEW_STOPS.length} revocations stop calls AND texts at the text door and the voice door`, () => heard(utils, REVIEW_STOPS))
  await check("the FCC 'any reasonable means' words stop at both doors", () => heard(utils, FCC_WORDS))
  await check(`none of the review's ${REVIEW_EVERYDAY.length} everyday phrases stops at either door`, () => quiet(utils))
  await control("a third party is read as the caller", U, "if (OTHER_OBJECT.test(tail) &&", "if (false &&", quiet)
  await control("a time limit is read as a stop", U, "if (TIME_LIMIT.test(tail)) {", "if (false) {", quiet)
  await control("a channel swap is read as a stop", U, "const swap = rule.soft ?", "const swap = false ?", quiet)
  await check("a time limit is a preference, not a stop", () => { const r = spoken(utils, "don't call me before 10"); return (r.isOptOut === false && r.preference?.key === "preferred_contact_time" && r.preference.value === "not before 10") || r })
  await check("…and the one preference reader keeps it", async () => { const m = await load("lib/kernel/conversation-memory.ts"); const p = m.preferencesFromOwnWords("please don't call me before 10"); return p.some((x: Row) => x.key === "preferred_contact_time" && x.value === "not before 10") || p })
  await check("an unclear request stops calls and texts and is marked for a person", () => ["these calls are too much", "don't call me, email me"].every((t) => doors(utils, t).every((r) => r.isOptOut && r.channel === "telephone" && r.ambiguous === true)))
  await check("a texted 'stop texting me' stops calls too; bare STOP stays every channel; e-mail only when named", () => utils.detectOptOutIntent("stop texting me").channel === "telephone" && utils.detectOptOutIntent("STOP").channel === "all" && utils.detectOptOutIntent("please stop emailing me").channel === "email")
  const claimsAll = (m: any) => { const miss = REVIEW_CLAIMS.filter((t) => !m.claimsRemoval(t)); return miss.length === 0 || miss }
  await check(`the review's ${REVIEW_CLAIMS.length} removal claims are recognised`, () => claimsAll(utils))
  await control("the recorded-request claim is dropped", U, "  /\\b(?:your|the) request (?:is|has been|was)", "  /(?!)", claimsAll)
  await check("ordinary replies claim nothing", () => ["I've noted that you prefer Tuesday.", "I won't call before 10.", "Consider it done, you're booked for 3.", "We'll take you through the listing."].every((t) => !utils.claimsRemoval(t)) || ["I've noted that you prefer Tuesday.", "I won't call before 10.", "Consider it done, you're booked for 3.", "We'll take you through the listing."].filter((t) => utils.claimsRemoval(t)))
  const BR = "lib/voice/reception-brain.ts"
  const bare = (m: any) => m.parseTurnPlan('{"say":"","action":"opt_out"}').action.kind === "opt_out"
  await check("an empty say beside opt_out is honoured", async () => bare(await load(BR)))
  await control("the empty-say refusal runs first", BR, 'if (a === "opt_out") return { say, action: { kind: "opt_out" } }', "if (!say) throw new Error('empty say')", bare)

  const relayRoute = "app/api/voice/relay/plan/route.ts"
  const turnRoute = "app/api/voice/twilio/turn/route.ts"
  const person = (extra: Row = {}): Row => ({ id: "c1", brokerage_id: B, first_name: "Ann", last_name: "Vale", phone: "+13055550123", opt_out_channels: [], ...extra })
  const seed = (o: { contact?: boolean; deal?: boolean } = {}): Record<string, Row[]> => ({
    contacts: o.contact === false ? [] : [person()],
    voice_calls: [{ id: "v1", vendor_call_id: "CA1", brokerage_id: B, phone_from: "+13055550100", phone_to: "+13055550123", ended_at: null, contact_id: o.contact === false ? null : "c1", lead_id: null, direction: "outbound", ai_notes: null, transcription: null }],
    transactions: o.deal ? [{ id: "t1", brokerage_id: B, contact_id: "c1", status: "under_contract", property_address: "12 Oak St", deleted_at: null }] : [],
  })
  const ctx = () => ({ brokerageId: B, authToken: "t", forwardNumber: null, agentUserId: "u1", identity: { brokerageName: "Sunrise Realty" } })
  const relay = async (mod: any, body: Row) => {
    G.__W160.ctx = ctx()
    const res = await mod.POST(new Request("https://app.test/api/voice/relay/plan", { method: "POST", headers: { "x-relay-secret": "w160-proof-only", "content-type": "application/json" }, body: JSON.stringify({ callSid: "CA1", to: "+13055550100", from: "+13055550123", ...body }) }))
    return res.json()
  }
  const turn = async (mod: any, fields: Row) => {
    G.__W160.ctx = ctx()
    const res = await mod.POST(new Request("https://app.test/api/voice/twilio/turn", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ To: "+13055550100", From: "+13055550100", CallSid: "CA1", ...fields } as Record<string, string>) }))
    return res.text()
  }
  const listed = () => rows("contact_suppression_list").map((r) => r.channel).sort().join(",")
  const R = await load(relayRoute)
  const T = await load(turnRoute)

  await check("relay: 'stop calling' blocks calls and texts, not e-mail, then says so", async () => {
    reset(seed()); const r = await relay(R, { utterance: "stop calling me" }); const c = rows("contacts")[0]
    return c.phone_opt_out === true && c.sms_opt_out === true && c.call_stop_flag === true && !c.email_opt_out && !c.dnc_status && /won't call or text you again/.test(r.say) && r.endSession === true
  })
  await check("turn: key 9 is a stop", async () => { reset(seed()); const x = await turn(T, { Digits: "9" }); return rows("contacts")[0].call_stop_flag === true && /call or text you again/.test(x.replace(/&apos;/g, "'")) })
  const otherKey = async (m: any) => { reset(seed()); const x = await turn(m, { Digits: "5" }); return (x.includes("<Gather") && !x.startsWith("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response><Say") && rows("voice_calls")[0].ended_at === null && rows("voice_calls")[0].status === undefined && !rows("contacts")[0].call_stop_flag) || x.slice(0, 200) }
  await check("turn: any other key repeats the prompt and never hangs up the call", () => otherKey(T))
  await control("another key is treated as silence", turnRoute, "  if (!speech && params.Digits) return xml(twimlGatherTurn(OTHER_KEY_LINE, url))\n  // Silence", "  // Silence", otherKey)
  await check("relay: key 9 is a stop", async () => { reset(seed()); await relay(R, { digit: "9" }); return rows("contacts")[0].call_stop_flag === true })
  const pressKey = async (file: string) => {
    process.env.APP_URL = "https://app.test"; process.env.RELAY_SHARED_SECRET = "w160-proof-only"; process.env.RELAY_PUBLIC_URL = "wss://relay.test/relay"
    const sent: Row[] = []; const was = globalThis.fetch
    globalThis.fetch = (async (_u: unknown, init: any) => { const body = JSON.parse(init.body); sent.push(body); return new Response(JSON.stringify(body.verify ? { verified: true } : {})) }) as typeof fetch
    try {
      await import(pathToFileURL(file).href)
      const on: Record<string, (raw: string) => Promise<void>> = {}
      G.__W160.wss({ on: (k: string, f: any) => { on[k] = f }, send: () => {}, close: () => {} }, { headers: { "x-twilio-signature": "sig" }, url: "/relay" })
      await on.message(JSON.stringify({ type: "setup", accountSid: "AC-simulated", callSid: "CA1" })); await on.message(JSON.stringify({ type: "dtmf", digit: "9" }))
      return sent.some((b) => b.digit === "9" && b.callSid === "CA1") || sent
    } finally { globalThis.fetch = was }
  }
  await check("the relay companion forwards a key press to the app (driven)", () => pressKey(join(ROOT, "tools/relay-companion/server.mjs")))
  await check("CONTROL a companion that drops key presses is caught", async () => {
    const rel = join(ROOT, "tools/relay-companion"); const src = readFileSync(join(rel, "server.mjs"), "utf8"); const bad = src.replace('frame?.type === "dtmf"', "false")
    if (bad === src) throw new Error("mutation anchor not found")
    const path = join(rel, "__w160_mutant_server.mjs"); writeFileSync(path, bad)
    try { return (await pressKey(path)) !== true } finally { unlinkSync(path) }
  })
  await check("the outbound leg's caller with no record is stopped by number (calls and texts)", async () => { reset(seed({ contact: false })); await relay(R, { utterance: "stop calling me" }); return listed() === "phone,sms" || listed() })
  const emailNoRecord = async (m: any) => { reset(seed({ contact: false })); const r = await relay(m, { utterance: "stop emailing me" }); return (listed() === "" && /remove your email/.test(r.say) && r.endSession === false) || { listed: listed(), r } }
  await check("an e-mail ask from a caller with no record writes nothing to phone or text and keeps the call open", () => emailNoRecord(R))
  await control("the number stop is not channel-gated", "lib/ai-isa/opt-out-writer.ts", 'targets.length === 0 && p.channel !== "email" && !!p.callerPhone', "targets.length === 0 && !!p.callerPhone", async (m) => {
    reset(); const r = await m.honorSpokenStop(G.__W160.db, { channel: "email", brokerageId: B, contactId: null, leadId: null, callerPhone: "+13055550123", callId: "v1", words: "stop emailing me" })
    return r.outcome === "email_handoff" && listed() === ""
  })
  const refusedSay = async (m: any, run: (m: any) => Promise<string>) => {
    reset(seed()); refuse = (t, op) => t === "contacts" && op === "update"
    const said = (await run(m)).replace(/&apos;/g, "'")
    return (/team member will confirm it/.test(said) && !/recorded that|won't call|removed/.test(said) && rows("self_heal_events").length > 0 && rows("voice_calls")[0].outcome !== "opt_out") || { said: said.slice(0, 200), heal: rows("self_heal_events").length }
  }
  await check("relay: a refused write promises nothing and files the exception", () => refusedSay(R, async (m) => (await relay(m, { utterance: "stop calling me" })).say))
  await check("turn: a refused write promises nothing and files the exception", () => refusedSay(T, (m) => turn(m, { SpeechResult: "stop calling me" })))
  await control("the refusal is dropped", "lib/ai-isa/opt-out-writer.ts", "if (refusal) {\n    await raiseSpoken", "if (false) {\n    await raiseSpoken", async (m) => {
    reset(seed()); refuse = (t, op) => t === "contacts" && op === "update"
    const r = await m.honorSpokenStop(G.__W160.db, { channel: "telephone", brokerageId: B, contactId: "c1", leadId: null, callerPhone: "+13055550123", callId: "v1", words: "stop calling" })
    return r.outcome === "refused"
  })
  for (const [label, plan] of [["the model's opt_out action", { say: "", action: { kind: "opt_out" } }], ["a model reply that claims removal", { say: "I've removed you from our list.", action: { kind: "say" } }]] as const) {
    await check(`${label} is written first and the model's words are not spoken for it`, async () => {
      reset(seed()); G.__W160.plan = plan; const r = await relay(R, { utterance: "I would rather you did not" })
      return (rows("contacts")[0].call_stop_flag === true && /I've recorded that/.test(r.say)) || r
    })
  }
  const claimRefused = async (m: any) => { reset(seed()); refuse = (t, op) => t === "contacts" && op === "update"; G.__W160.plan = { say: "I've removed you from our list.", action: { kind: "say" } }; const r = await relay(m, { utterance: "I would rather you did not" }); return !/removed you/.test(r.say) || r.say }
  await check("a claim of removal is never spoken when the write is refused", () => claimRefused(R))
  await control("the claim check is removed", relayRoute, 'if (plan.action.kind === "opt_out" || claimed) return', "if (false) return", claimRefused)
  await check("an open deal changes the promise: automated only, the agent may still call", async () => { reset(seed({ deal: true })); const r = await relay(R, { utterance: "stop calling me" }); return (/automated calls or texts/.test(r.say) && /agent may still call/.test(r.say)) || r.say })
  await check("a recording objection stops the recording and keeps the call", async () => { reset(seed()); G.__W160.recordingStop = { ok: true }; const r = await relay(R, { utterance: "please don't record me" }); return (/stopped the recording/.test(r.say) && r.endSession === false) || r })
  await check("a recording that cannot be stopped is not reported as stopped", async () => { reset(seed()); G.__W160.recordingStop = { ok: false, status: 404, error: "not found" }; const r = await relay(R, { utterance: "stop recording" }); G.__W160.recordingStop = { ok: true }; return (/couldn't stop/.test(r.say) && rows("self_heal_events").length > 0) || r })
  await check("a retried webhook for a closed call writes nothing", async () => { reset(seed()); rows("voice_calls")[0].ended_at = "2026-12-30T17:00:00Z"; const x = await turn(T, { SpeechResult: "stop calling me" }); return x.includes("Goodbye") && !rows("contacts")[0].call_stop_flag })

  const items = () => rows("self_heal_events").filter((e) => e.action === "stop_request_confirm")
  const unclear = async (m: any) => { reset(seed()); const r = await relay(m, { utterance: "these calls are too much" }); return (rows("contacts")[0].call_stop_flag === true && items().length === 1) || { r, items: items() } }
  await check("relay: an unclear request stops calls and texts and files one item for a person", () => unclear(R))
  await control("nothing is filed", "lib/ai-isa/opt-out-writer.ts", "if (p.confirm) await raiseStopToConfirm", "if (false) await raiseStopToConfirm", async (m) => {
    reset(seed()); await m.honorSpokenStop(G.__W160.db, { channel: "telephone", confirm: true, brokerageId: B, contactId: "c1", leadId: null, callerPhone: "+13055550123", callId: "v1", words: "these calls are too much" }); return items().length === 1
  })
  await check("relay and turn: a time limit writes no stop", async () => { reset(seed()); G.__W160.plan = { say: "Sure.", action: { kind: "say" } }; await relay(R, { utterance: "don't call me before 10" }); await turn(T, { SpeechResult: "don't call me before 10" }); return !rows("contacts")[0].call_stop_flag && listed() === "" })
  const texted = async (m: any) => { reset(seed()); const r = await m.processOptOutFromVerifiedInbound({ entityType: "contact", entityId: "c1", brokerageId: B, channel: utils.detectOptOutIntent("stop texting me").channel, source: "inbound_sms", rawMessage: "stop texting me" }, { client: G.__W160.db, emit: async () => {} }); const c = rows("contacts")[0]; return (r.success && c.call_stop_flag === true && c.sms_opt_out === true && !c.email_opt_out && !c.direct_mail_opt_out && listed() === "phone,sms") || { r, c, l: listed() } }
  await check("the text door's 'stop texting me' is written for calls and texts, not e-mail or mail", async () => texted(await load("lib/ai-isa/opt-out-writer.ts")))
  // OI-W160-10 evidence: the record names the written channels the words named; suppression is the one stop rule's.
  const recorded = async (m: any, rawMessage: string) => { reset(seed()); await m.processOptOutFromVerifiedInbound({ entityType: "contact", entityId: "c1", brokerageId: B, channel: "sms", source: "inbound_sms", rawMessage }, { client: G.__W160.db, emit: async () => {} }); const v = JSON.stringify(rows("compliance_events").map((e) => e.violations)); return { v, c: rows("contacts")[0] } }
  await check("the opt-out record names the e-mail the words named", async () => { const r = await recorded(await load("lib/ai-isa/opt-out-writer.ts"), "stop texting and emailing me"); return (r.v.includes("Channels the person named: email") && r.c.email_opt_out === true && r.c.call_stop_flag === true) || r })
  await check("words naming no written channel record none (control)", async () => { const r = await recorded(await load("lib/ai-isa/opt-out-writer.ts"), "stop texting me"); return (r.v.includes("Opt-out received") && !r.v.includes("the person named") && !r.c.email_opt_out) || r })
  await control("the named channels are dropped from the record", "lib/ai-isa/opt-out-writer.ts", "const channelsNamed = namedChannels(words)", "const channelsNamed: string[] = []", async (m) => (await recorded(m, "stop texting and emailing me")).v.includes("the person named: email"))
  const platform = async (m: any, say: string, utterance: string) => {
    reset({ platform_reception_calls: [{ id: "pc1", call_sid: "CAP", phone_from: "+13055550123", phone_to: "+13055550999", transcript: null, prospect_id: null, ended_at: null }] })
    G.__W160.plan = { say, action: { kind: "say" } }; G.__W160.platform = true
    try { const r = await relay(m, { callSid: "CAP", utterance }); return (/team member will confirm it/.test(r.say) && items().length === 1) || { r, items: items() } } finally { G.__W160.platform = false }
  }
  await check("platform line: a stop hears the fixed line and it is filed for a person", async () => platform(R, "No problem, you are all set.", "stop calling me"))
  await check("platform line: a model claim is replaced and filed", async () => platform(R, "We'll take you off our list.", "I would rather you did not"))
  await control("the platform line files nothing", relayRoute, 'await raiseStopToConfirm(svc, { brokerageId: null', 'void ({ brokerageId: null', (m) => platform(m, "ok", "stop calling me"))
  console.log("\nB. notice, voicemail words, campaign hold")
  const identity = { aiName: "Riley", brokerageName: "Sunrise Realty", callbackNumber: "+13055550111", answerMode: "always", businessHours: null, prohibitedLanguage: [] }
  // WORDING MOVED (recovered checklist LP1.1): business, AI voice, number, how to stop, recording.
  const ordered = (msg: string) => { const at = ["Sunrise Realty", "AI-generated voice", "305-555-0111", 'say "stop calling" or press 9', "recorded"].map((s) => msg.indexOf(s)); return (at.every((i) => i >= 0) && at.join() === [...at].sort((a, b) => a - b).join()) || msg }
  await check("the opener names the business, the AI voice, our number, how to stop, then the recording notice", async () => ordered((await load(BR)).buildReceptionPrompt(identity, {}).firstMessage))
  await check("the platform line opens with the same notice", async () => { const was = process.env.TWILIO_PHONE_NUMBER; process.env.TWILIO_PHONE_NUMBER = "+13055550111"; try { const m = await load("lib/voice/platform-reception.ts"); return ordered(m.buildPlatformReceptionPrompt({ brandName: "Sunrise Realty", tagline: "t", tierLines: [], hasTransfer: false }).firstMessage) } finally { process.env.TWILIO_PHONE_NUMBER = was } })
  await check("'I'm not comfortable being recorded' and 'I object to being recorded' object; an ordinary sentence does not", async () => { const m = await load("lib/communication/call-disclosures.ts"); return ["I'm not comfortable being recorded", "I object to being recorded", "I'd rather not be recorded"].every((t) => m.objectsToRecording(t)) && !m.objectsToRecording("I'm not comfortable with that price") })
  await check("relay: a model saying recording stopped is replaced by what really happened", async () => { reset(seed()); G.__W160.recordingStop = { ok: false, status: 404, error: "not found" }; G.__W160.plan = { say: "I've stopped recording.", action: { kind: "say" } }; const r = await relay(R, { utterance: "are you a person" }); G.__W160.recordingStop = { ok: true }; return /couldn't stop/.test(r.say) || r })
  await check("'I've removed your email' from the model is a claim", () => utils.claimsRemoval("Sure, I've removed your email."))
  const VM = "lib/voice/twilio-outbound.ts"
  const brief = { engine: "twilio", objective: "Discuss your home on 12 Oak St", contactName: "Ann" }
  const vmFixed = (m: any) => { const v = m.composeVoicemailMessage(brief, "Sunrise Realty", { recorded: false, callbackNumber: "+13055550111" }); return (!v.includes("Ann") && !v.includes("12 Oak") && v.includes("AI") && v.includes("Sunrise Realty") && v.includes("stop calling") && v.includes("305-555-0111")) || v }
  await check("the voicemail is fixed words: no name, no subject, how to stop, the number", async () => vmFixed(await load(VM)))
  const OUT = "app/api/voice/twilio/outbound/route.ts"
  const outSeed = (nonTelemarketing: boolean, approved = false): Record<string, Row[]> => ({
    voice_calls: [{ id: "v1", vendor_call_id: "CA1", brokerage_id: B, ai_notes: JSON.stringify({ engine: "twilio", objective: "Deal update", nonTelemarketing }), transcription: null }],
    platform_contract_templates: approved ? [approvalRow()] : [],
  })
  const approvalRow = (): Row => { const e = consent.consentWordingEntry("ai_voice_call_disclosure"); return { contract_type: "consent_wording", name: e.key, version_label: e.version, content_sha256: createHash("sha256").update(`${e.template}\n${e.voicemailTemplate}`).digest("hex"), approval_status: "approved", is_active: true, approved_by: "owner-record" } }
  const consent = await load("lib/kernel/compliance/consent-component.ts")
  const answer = async (m: any, answeredBy: string, nonTelemarketing: boolean, approved = false) => {
    reset(outSeed(nonTelemarketing, approved)); G.__W160.ctx = { ...ctx(), identity }
    const res = await m.POST(Object.assign(new Request("https://app.test/api/voice/twilio/outbound", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ From: "+13055550100", CallSid: "CA1", AnsweredBy: answeredBy }) })))
    return (await res.text()).replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  }
  const liveUnknown = async (m: any) => { const x = await answer(m, "unknown", false); const c = rows("voice_calls")[0]; return (x.includes("<Gather") && x.includes("Sunrise Realty") && x.includes("press 9") && c.outcome !== "voicemail" && c.status === "in_progress") || { x: x.slice(0, 200), c: c.outcome } }
  await check("a telemarketing call answered 'unknown' hears who is calling and how to stop, and is not a voicemail", async () => liveUnknown(await load(OUT)))
  await control("unknown is held like a machine", OUT, 'answeredBy === "fax"', 'answeredBy === "fax" || answeredBy === "unknown"', liveUnknown)
  await check("a fax on a transactional call gets no greeting", async () => { const x = await answer(await load(OUT), "fax", true, true); return (!x.includes("<Say") && !x.includes("<Gather") && /fax/.test(rows("voice_calls")[0].transcription)) || x.slice(0, 200) })
  await check("CONTROL a machine or fax on a campaign call is still held, and it says why", async () => { const m = await load(OUT); for (const by of ["machine_end_beep", "fax"]) { const x = await answer(m, by, false); if (x.includes("<Say") || !/no message left/.test(rows("voice_calls")[0].transcription)) return { by, x } } return true })
  const draftHeld = async (m: any) => { const x = await answer(m, "machine_end_beep", true); await m.POST(new Request("https://app.test/api/voice/twilio/outbound", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ From: "+13055550100", CallSid: "CA1", AnsweredBy: "machine_end_beep" }) })); const items = rows("self_heal_events").filter((e) => e.action === "voicemail_held_wording"); return (!x.includes("<Say") && !x.includes("<Play") && /awaits approval/.test(rows("voice_calls")[0].transcription) && items.length === 1) || { x: x.slice(0, 200), n: items.length } }
  await check("draft wording is never spoken in a voicemail: none is left, one item is filed", async () => draftHeld(await load(OUT)))
  await control("the approval is not asked", OUT, 'if (wording.state !== "active")', "if (false)", draftHeld)
  await check("CONTROL once that exact version AND its voicemail words are approved, the voicemail is left", async () => { const x = await answer(await load(OUT), "machine_end_beep", true, true); return (x.includes("<Say") && x.includes("stop calling")) || x.slice(0, 200) })
  await check("an approval of the opener alone does not approve the voicemail words", () => { const e = consent.consentWordingEntry("ai_voice_call_disclosure"); const sha = (t: string) => createHash("sha256").update(t).digest("hex"); const r = consent.consentWordingActivation(e, [{ ...approvalRow(), content_sha256: sha(e.template) }], sha); return r.state === "held" })
  await check("CONTROL the call is on the action ledger before the dial leaves", async () => {
    reset(seed()); let seen = -1; G.__W160.onDial = () => { seen = rows("agent_action_ledger").filter((r) => r.action === "comms.voice.call").length }
    try { const m = await load(VM); await m.ledgerVoiceDial({ toNumber: "+13055550123", contactId: "c1", brokerageId: B, objective: "o" }, async () => { G.__W160.onDial(); return { ok: true, callSid: "CA-l", voiceCallId: null, fromNumber: "" } }, { client: G.__W160.db }); return seen === 1 || seen } finally { G.__W160.onDial = null }
  })
  await check("CONTROL after a spoken stop no refusal says the contact texted", async () => {
    reset(seed()); await relay(R, { utterance: "stop calling me" }); const tg = await load("lib/communication/tcpa-gate.ts")
    const r = await tg.enforceTCPACompliance({ channel: "sms", phone: "+13055550123", contactId: "c1", brokerageId: B }); return (r.allowed === false && !/texted STOP/i.test(r.message ?? "")) || r
  })
  const orch = "lib/voicedrop/orchestrate-voicedrop-send.ts"
  const dropSeed = (): Record<string, Row[]> => ({ voicedrop_presets: [{ id: "p1", brokerage_id: B, name: "Spring", tts_script: "Hi {first_name}", audio_url: null, voice_id_override: null, is_active: true, created_by: "u1" }], contacts: [person({ tcpa_consent: true })], users: [{ id: "u1", brokerage_id: B, user_type: "agent" }] })  // FIXTURE MOVED: the releaser is a seat of this brokerage
  const held = async (m: any) => {
    reset(dropSeed()); process.env.VOICEDROP_API_KEY ||= "simulated"
    const r = await m.orchestrateVoicedropSend({ brokerageId: B, presetId: "p1", contactId: "c1", toPhone: "+13055550123", agentUserId: "u1" })
    return (r.success === false && /toll-free/.test(r.error) && G.__W160.synth.length === 0) || r
  }
  await check("a call with no callback number to say is refused before anything is dialled", async () => {
    reset(seed()); G.__W160.from = "12345"
    try { const m = await load(VM); const r = await m.placeOutboundAiCall(G.__W160.db, { toNumber: "+13055550123", contactId: null, brokerageId: B, objective: "o" }); return (r.ok === false && /callback number/.test(r.error) && G.__W160.legs === 0) || r } finally { G.__W160.from = null }
  })
  await check("a bare number gets no campaign drop even with the opt-out line live", async () => { reset(dropSeed()); const r = await (await load(orch)).orchestrateVoicedropSend({ brokerageId: B, presetId: "p1", toPhone: "+13055550123", agentUserId: "u1" }, { tollFreeOptOut: "+18005550100" }); return (r.success === false && /written_consent/.test(r.error) && G.__W160.synth.length === 0) || r })
  await check("a campaign drop is held before anything is synthesized", async () => held(await load(orch)))
  // WORDING MOVED (integrator, 2026-12-31): the held sentence says the rule and what it does not touch.
  const saysTheRule = (text: unknown) => /^Off: federal rules require a toll-free opt-out number on prerecorded marketing voicemail messages \(47 CFR 64\.1200\(b\)\(3\)\)\. Calls and messages to clients about an open deal are not affected\.$/.test(String(text))
  await check("the held drop answers with the rule in plain words", async () => { reset(dropSeed()); const r = await (await load(orch)).orchestrateVoicedropSend({ brokerageId: B, presetId: "p1", contactId: "c1", agentUserId: "u1" }); return saysTheRule(r.error) || r })
  await check("CONTROL the earlier sentence is not accepted", async () => !saysTheRule("held: needs a toll-free opt-out line or counsel's answer"))
  await check("the held drop opens one item and tells the releaser why", async () => { await held(await load(orch)); return (rows("self_heal_events").length === 1 && rows("notifications").some((n) => n.user_id === "u1" && n.type === "voice_drop_held")) || { e: rows("self_heal_events"), n: rows("notifications") } })
  await control("the hold is removed", orch, "if (CAMPAIGN_DROP_HOLD_IN_FORCE && !deps.tollFreeOptOut)", "if (false)", held)

  console.log("\nC. open-deal hand dial (RULE MOVED BY THE OWNER, 2026-12-30: \"yes an agent may still hand dial a client about an open deal since those are transaction related calls\")")
  const AR = await load("lib/kernel/compliance/active-representation.ts")
  const stopped = (over: Row = {}, deal = true): Record<string, Row[]> => ({
    ...seed({ deal }), voice_calls: [],
    contacts: [person({ call_stop_flag: true, phone_opt_out: true, sms_opt_out: true, opt_out_source: "inbound_call", dnc_status: false, mailing_state: "FL", mailing_address_verified: true, mailing_zip: "33101", ...over })],
    contact_suppression_list: ["phone", "sms"].map((channel) => ({ id: `s-${channel}`, brokerage_id: B, contact_id: "c1", phone: "+13055550123", channel, source: "inbound_call", created_at: "2026-12-20T15:00:00Z", suppression_reason: "asked on a call" })),
  })
  const gates = await load("lib/voice/outbound-call-gates.ts")
  const gate = async (key: string, live: boolean, m: any = gates) => m.OUTBOUND_CALL_GATES.find((g: any) => g.key === key).run({ brokerageId: B, toNumber: "+13055550123", contactId: "c1", ...(live ? { liveHumanCall: true } : {}) })
  for (const key of ["suppression", "tcpa"]) {
    await check(`${key}: a person may hand dial the open-deal client`, async () => { reset(stopped()); const r = await gate(key, true); return r === null || r })
    await check(`${key}: CONTROL a client with no open deal is still refused`, async () => { reset(stopped({}, false)); return (await gate(key, true)) !== null })
    await check(`${key}: CONTROL an AI call to the same open-deal client is still refused`, async () => { reset(stopped()); return (await gate(key, false)) !== null })
  }
  await check("do-not-call still refuses the open-deal hand dial", async () => { reset(stopped({ dnc_status: true })); return (await gate("suppression", true)) !== null })
  await check("the warning names the request date and the deal", async () => { reset(stopped()); const s = await AR.readSpokenStop(G.__W160.db, { brokerageId: B, contactId: "c1" }); const d = await AR.openDealFor(G.__W160.db, { brokerageId: B, contactId: "c1" }); const w = AR.spokenStopWarning(s, d.deal); return (w.includes("2026-12-20") && w.includes("12 Oak St")) || w })
  const bridgeRel = "lib/voice/twilio-outbound.ts"
  const bridge = async (m: any, ack: boolean) => m.placeWhisperBridgeCall(G.__W160.db, { viewer: { userId: "u1", brokerageId: B, userType: "broker", agentId: null }, targetId: "c1", context: "closing date", ...(ack ? { acknowledgedStop: true } : {}) }, { verifiedAgentLine: async () => ({ ok: true, number: "+13055550188" }) })
  const warned = async (m: any) => { reset(stopped()); process.env.CRON_SECRET ||= "cron-simulated"; const r = await bridge(m, false); return (r.ok === false && r.blockReason === "stop_warning_required" && G.__W160.legs === 0) || r }
  await check("the hand dial is not placed until the agent has read the warning", async () => warned(await load(bridgeRel)))
  await check("once acknowledged, one leg is placed and the warning is whispered", async () => { reset(stopped()); const r = await bridge(await load(bridgeRel), true); return (r.ok === true && G.__W160.legs === 1 && /asked not to be called/.test(rows("call_whisper_logs")[0]?.whisper_text ?? "")) || r })
  await control("the warning is skipped", bridgeRel, 'if (input.acknowledgedStop !== true) return refuse', "if (false) return refuse", warned)

  console.log("\nD. state rows and zones")
  const REG = "lib/compliance-rules/law-rule-registry.ts"
  const reg = await load(REG)
  const CC = "lib/communication/call-compliance.ts"
  const cc = await load(CC)
  const at = (m: any, iso: string, ev: Row, ch = "call", phone = "+13055550123") => m.checkQuietHours(phone, new RealDate(iso), ev, ch)
  await check("every state row carries a citation, an effective date and a last-verified date (FL, OK, MD, TX)", () => ["FL", "OK", "MD", "TX"].every((s) => reg.STATE_CALLING_RULES.some((r: Row) => r.jurisdiction === s)) && reg.STATE_CALLING_RULES.every((r: Row) => r.citations[0].url.startsWith("https://") && r.effectiveDate && r.lastVerifiedAt && reg.buildLawRuleRegistry([]).some((x: Row) => x.key === r.key)))
  // 20:30 and 07:30 local on Wednesday 2026-12-30.
  const CASES: Array<[string, string, string, string]> = [["FL", "33101", "2026-12-31T01:30:00Z", "2026-12-30T12:30:00Z"], ["OK", "", "2026-12-31T02:30:00Z", "2026-12-30T13:30:00Z"], ["MD", "", "2026-12-31T01:30:00Z", "2026-12-30T12:30:00Z"]]
  for (const [st, zip, late, early] of CASES) {
    const ev = { verifiedState: st, verifiedZip: zip || null }
    await check(`${st}: refused at 20:30 and 07:30 local; open at 13:00`, () => at(cc, late, ev).allowed === false && at(cc, early, ev).allowed === false && at(cc, "2026-12-30T18:00:00Z", ev).allowed === true)
    // RULE MOVED BY THE OWNER (text-hours, 2026-12-31): a marketing text follows the row too; the federal floor is the transaction text's.
    await check(`${st}: a marketing text at 20:30 is held by the same row`, () => at(cc, late, ev, "sms").allowed === false)
    await check(`${st}: CONTROL without its row the 20:30 text would pass the federal floor`, () => cc.checkQuietHours("+13055550123", new RealDate(late), ev, "sms", { marketing: false }).allowed === true)
    await control(`${st}'s row is dropped`, REG, "r.active && (", `r.active && r.jurisdiction !== "${st}" && (`, (m) => m.callingLimitsFor([st]).endHour === 20)
  }
  await check("TX: Sunday 10:00 refused and 13:30 open; a weekday 10:00 is open", () => at(cc, "2027-01-03T16:00:00Z", { verifiedState: "TX" }).allowed === false && at(cc, "2027-01-03T19:30:00Z", { verifiedState: "TX" }).allowed === true && at(cc, "2026-12-30T16:00:00Z", { verifiedState: "TX" }).allowed === true)
  await check("TX: a Sunday 10:00 marketing text is refused too (integrator ruling r4: conservative application)", () => at(cc, "2027-01-03T16:00:00Z", { verifiedState: "TX" }, "sms").allowed === false)
  await check("a state with no row gets the federal floor and is named 'no rule on file'", () => { const l = reg.callingLimitsFor(["NY"]); return l.startHour === 8 && l.endHour === 21 && l.noStateRuleOnFile.join() === "NY" })
  await check("unverified, tenant in FL and TX: the strictest of both (9am, 8pm, Sunday noon, 3 a day)", () => { const l = reg.callingLimitsFor(["FL", "TX"]); return l.startHour === 9 && l.endHour === 20 && l.sunday.startHour === 12 && l.maxCallsPer24h === 3 })
  await check("tenant states unknown: every row on file applies", () => reg.callingLimitsFor([]).ruleKeys.length === reg.STATE_CALLING_RULES.filter((r: Row) => r.active).length)
  await check("the area code does not pick the rule: a 512 number verified in Florida is judged on Florida", () => at(cc, "2026-12-31T01:30:00Z", { verifiedState: "FL", verifiedZip: "33101" }, "call", "+15125550123").allowed === false)
  await check("Panhandle 07:30 Central is refused; Miami at the same instant is open", () => at(cc, "2026-12-30T13:30:00Z", { verifiedState: "FL", verifiedZip: "32501" }).allowed === false && at(cc, "2026-12-30T13:30:00Z", { verifiedState: "FL", verifiedZip: "33101" }).allowed === true)
  await check("El Paso 07:30 Mountain is refused", () => at(cc, "2026-12-30T14:30:00Z", { verifiedState: "TX" }).allowed === false)
  // 09:30 Central / 08:30 Mountain: only the second Texas zone refuses it (the 9am row alone would not).
  await check("El Paso 08:30 Mountain (09:30 Central) is refused under Texas' 9am", () => at(cc, "2026-12-30T15:30:00Z", { verifiedState: "TX" }).allowed === false)
  await control("one zone per state again", CC, "zonesForState(s, STATE_TO_IANA_TIMEZONE[s], zip)", "[STATE_TO_IANA_TIMEZONE[s]]", // FIXTURE MOVED: the zones are registry data
    (m) => at(m, "2026-12-30T15:30:00Z", { verifiedState: "TX" }).allowed === false)
  // The review's case (every state, not one): a verified address AND an explicit time zone must both hold. 20:30 Central.
  const pacific = (m: any) => { const r = at(m, "2026-12-31T02:30:00Z", { verifiedState: "OK", explicitTimeZone: "America/Los_Angeles" }); return r.allowed === false || r }
  await check("a verified Oklahoma address with a Pacific zone on file is refused at 20:30 Central", () => pacific(cc))
  await control("an explicit zone overrides the address again", CC, "if (known) return judge(", "if (known && !explicit) return judge(", pacific)
  await check("no single-state branch: the quiet-hours code compares no state code", () => { const src = blankComments(readFileSync(join(ROOT, CC), "utf8")); return !/(?:===|!==|case)\s*"[A-Z]{2}"/.test(src) })
  await check("CONTROL the single-state finder sees a branch", () => /(?:===|!==|case)\s*"[A-Z]{2}"/.test(blankComments('if (verified === "FL") return judge()')) && !/(?:===|!==|case)\s*"[A-Z]{2}"/.test(blankComments('// was: verified === "FL"')))
  const TG = "lib/communication/tcpa-gate.ts"
  const gateCall = async (m: any, extra: Row = {}) => m.enforceTCPACompliance({ channel: "call", phone: "+13055550123", contactId: "c1", brokerageId: B, liveHumanCall: true, ...extra })
  const open = (extra: Row = {}): Row => person({ dnc_status: false, dnc_verified_at: "2026-12-29T00:00:00Z", phone_status: "valid", ...extra })
  const licence = async (m: any) => {
    NOW = RealDate.parse("2026-12-31T01:30:00Z")
    reset({ contacts: [open()], brokerages: [{ id: B, state: "NY" }], agent_licenses: [{ brokerage_id: B, license_state: "FL" }] })
    const r = await gateCall(m); NOW = RealDate.parse("2026-12-30T18:00:00Z")
    return r.blockReason === "quiet_hours" || r
  }
  await check("a state the tenant only holds a licence in still counts for an unverified address", async () => licence(await load(TG)))
  // FIXTURE MOVED: the gate reads the registry's one tenant loader, so the defect goes into the loader.
  await control("licences are not read", "lib/kernel/law-rule-healing.ts", "...((l.data ?? []) as Array<{ license_state: string | null }>).map((r) => r.license_state), ", "", async (m) => {
    reset({ brokerages: [{ id: B, state: "NY" }], agent_licenses: [{ brokerage_id: B, license_state: "FL" }] })
    return (await m.loadTenantJurisdictions(G.__W160.db, B)).jurisdictions.includes("FL")
  })
  await check("a verified no-row state is logged 'no state rule on file', never 'allowed by state law'", async () => {
    reset({ contacts: [open({ mailing_state: "NY", mailing_address_verified: true })], brokerages: [{ id: B, state: "NY" }] })
    await gateCall(await load(TG)); const d = rows("outbound_message_compliance_log")[0]?.details
    return /no state rule on file: NY/.test(d?.state_rule ?? "") || d
  })
  const called = (n: number): Record<string, Row[]> => ({
    contacts: [open({ mailing_state: "FL", mailing_address_verified: true, mailing_zip: "33101" })],
    voice_calls: Array.from({ length: n }, (_, i) => ({ id: `v${i}`, vendor_call_id: `CA${i}`, brokerage_id: B, contact_id: "c1", direction: "outbound", phone_to: "+13055550123", status: "completed", created_at: "2026-12-30T15:00:00.000Z" })),
  })
  const capped = async (m: any) => { reset(called(3)); const r = await gateCall(m); return r.blockReason === "frequency_cap" || r }
  await check("Florida: the fourth call in 24 hours is not placed", async () => capped(await load(TG)))
  await check("CONTROL the third is placed, and a call is not counted against itself", async () => { const m = await load(TG); reset(called(2)); const a = await gateCall(m); reset(called(2)); tables.agent_action_ledger = [{ id: "l1", brokerage_id: B, action: "comms.voice.call", status: "proposed", subject_id: "c1", created_at: "2026-12-30T17:59:00.000Z" }]; const b = await gateCall(m, { selfClaimed: true }); return (a.allowed === true && b.allowed === true) || { a, b } })
  await check("an unreadable call history refuses", async () => { reset(called(0)); refuse = (t) => t === "voice_calls"; return (await gateCall(await load(TG))).blockReason === "frequency_cap" })
  await control("the cap is removed", TG, "placed === null || placed >= cap", "placed === null", capped)

  console.log("\nF. the STOP vocabulary (LVC review)")
  const W = "lib/ai-isa/opt-out-writer.ts"
  const write = async (m: any, extra: Row) => m.processOptOutFromVerifiedInbound({ entityType: "contact", entityId: "c1", brokerageId: B, channel: "all", source: "inbound_sms", rawMessage: "STOP", ...extra }, { client: G.__W160.db })
  const onFile = () => ({ list: listed(), consent: rows("contact_consent_events").length, email: !!rows("contacts")[0].email_opt_out, dnc: !!rows("contacts")[0].dnc_status })
  const whatsapp = async (m: any) => { reset(seed()); await write(m, { source: "inbound_social", texting: true }); const f = onFile(); return (f.list === "phone,sms" && !f.email && !f.dnc) || f }
  await check("a WhatsApp STOP stops texts and calls only", async () => whatsapp(await load(W)))
  await control("WhatsApp is not a texting channel", W, "|| params.texting)", ")", whatsapp)
  await check("the inbound record marks a WhatsApp message as texting, and a social DM not", async () => {
    const rec = await load("lib/communications/inbound-record.ts"); const seen: Row[] = []
    for (const [channel, ref] of [["whatsapp", "wa-1"], ["social_dm", "dm-1"]] as const) { reset({ ...seed(), conversations: [{ id: "conv1", brokerage_id: B, contact_id: "c1", channel }] }); const out = await rec.processInboundCommunication({ brokerageId: B, conversationId: "conv1", channel, provider: channel === "whatsapp" ? "twilio" : "meta", providerRef: ref, party: { kind: "contact", id: "c1" }, body: "STOP" }, { client: G.__W160.db, completions: false, optOut: async (p: Row) => { seen.push(p); return { success: true } }, stopSequences: async () => ({ unenrolled: 0 }), emit: async () => {}, classify: async () => null, respond: async () => ({ action: "no_response", reason: "" }) }); if (!seen.length) return { out } }
    return (seen.length === 2 && seen[0].texting === true && seen[1].texting === false) || seen.map((p) => [p.source, p.texting])
  })
  const twice = async (m: any) => { reset(seed()); await write(m, { messageRef: "SM1" }); const a = onFile(); await write(m, { messageRef: "SM2" }); const b = onFile(); return (a.consent === 2 && b.consent === 2 && b.list === "phone,sms") || { a, b } }
  await check("a second STOP from someone already stopped adds no list or consent row", async () => twice(await load(W)))
  await control("the writer stops asking what is on file", W, "if (await listed_(listChannel, phone, email)) continue", "", twice)
  const NAMED: Array<[string, string]> = [["Mailers are fine. Stop texting me", "sms,phone"], ["Letters are fine but stop texting", "sms,phone"], ["stop texting me, mailers are fine", "sms,phone"], ["stop texting me just email me", "sms,phone"], ["stop texting and mailing me", "sms,phone,direct_mail"], ["stop calling, texting, and emailing me", "sms,phone,email"], ["do not email me", "sms,phone,email"], ["stop sending me letters", "sms,phone,direct_mail"]]
  const named = (m: any) => { const bad = NAMED.map(([w, want]) => [w, m.stopRequestChannels(w).join(","), want]).filter(([, got, want]) => got !== want); return bad.length === 0 || bad }
  await check("only the channels the person names are stopped", () => named(utils))
  await control("a mention counts as a name", U, "EMAIL_STOPS.test(s)", "/e-?mail/.test(s)", named)
  await check("the text door's own label is not read as words", async () => { reset(seed()); await write(await load(W), { rawMessage: 'STOP keyword received: "Mailers are fine. Stop texting me"' }); return !rows("contacts")[0].direct_mail_opt_out && listed() === "phone,sms" || listed() })
  const CS = "lib/kernel/compliance/check-suppression.ts"
  const platformReason = async (m: any) => {
    const ask = async (channel: string) => { reset({ platform_suppression_list: [{ id: "p1", phone_digits: "3055550123", email: "ann@example.test", reason: "sms_stop" }] }); return (await m.checkSuppression({ brokerageId: B, channel, phone: "+13055550123", email: "ann@example.test" }, { client: G.__W160.db })).suppressed }
    const got = [await ask("sms"), await ask("phone"), await ask("email")]
    return got.join() === "true,true,false" || got
  }
  await check("`sms_stop` on the platform list binds texts and calls, not e-mail", async () => platformReason(await load(CS)))
  // FIXTURE MOVED (wave 160 integration): the rule is now read from the ONE reason-to-channels map, so the mutant moved with it.
  await control("`sms_stop` binds everything", CS, "return blockedChannels(reason).includes(channel)", 'return reason === "sms_stop" || blockedChannels(reason).includes(channel)', platformReason)
  await check("until m1602 is applied a refused `sms_stop` is recorded under the broader reason, never lost", async () => {
    const was = G.__W160.db; const got: string[] = []
    G.__W160.db = { from: () => ({ insert: (row: Row) => ({ select: () => ({ single: async () => { got.push(row.reason); return { error: row.reason === "sms_stop" ? { code: "23514", message: "check" } : null } } }) }) }) }
    try { const r = await (await load("lib/platform/suppression-list.ts")).addToSuppressionList({ phone: "+13055550123", reason: "sms_stop" }); return (r.added === true && got.join() === "sms_stop,explicit_opt_out") || { r, got } } finally { G.__W160.db = was }
  })
  const SL = "lib/platform/suppression-list.ts"
  // stricter assertion (wave 160 integration, canary C4 / m1608): a full opt-out after a texted STOP widens the row. Where the
  // live trigger still refuses (m1347, m1608 unapplied) the refusal is SAID, never reported as suppressed; still one row.
  const broader = async (m: any) => { reset({ platform_suppression_list: [{ id: "p1", phone_digits: "3055550123", reason: "sms_stop" }] }); const r = await m.addToSuppressionList({ phone: "+13055550123", reason: "explicit_opt_out" }); return (r.added === false && /could not be widened/.test(r.reason) && rows("platform_suppression_list").length === 1 && rows("platform_suppression_list")[0].reason === "sms_stop") || { r, rows: rows("platform_suppression_list") } }
  await check("a broader request the trigger refuses to widen is said as refused and adds no second row (m1347)", async () => broader(await load(SL)))
  await control("the refused widening is swallowed", SL, "if (why) failures.push(why)", "void why", broader)
  const doubled = (src: string) => /^([ \t]*return [^\n]+)\n\1$/m.test(src)
  await check("the text-door route has no unreachable second return (finder proven on a specimen)", () => !doubled(stripComments(readFileSync(join(ROOT, "app/api/sms/inbound-optout/route.ts"), "utf8"))) && doubled("  return a\n  return a\n"))

  console.log("\nE. the held-campaign loop")
  const HD = "lib/voicedrop/held-drop-exceptions.ts"
  const openItem = async (m: any) => { reset({ ...dropSeed(), users: [{ id: "staff1", platform_role: "superadmin" }] }); const p = { brokerageId: B, presetId: "p1", presetName: "Spring", releaserUserId: "u1" }; await m.openHeldDropItem(G.__W160.db, p); await m.openHeldDropItem(G.__W160.db, p) }
  const later = new RealDate("2027-01-03T19:00:00Z")
  const events = (o: string) => rows("self_heal_events").filter((e) => e.outcome === o).length
  const once = async (m: any) => {
    await openItem(m); const a = await m.tickHeldDrops(G.__W160.db, { now: later }); const b = await m.tickHeldDrops(G.__W160.db, { now: later })
    const told = rows("notifications").filter((n) => n.type === "voice_drop_hold_escalated").length
    return (events("escalated") === 1 && a.escalated === 1 && b.escalated === 0 && told === 1 && b.open === 1) || { a, b, told }
  }
  await check("one item per campaign, escalated once across two ticks, still held", async () => once(await load(HD)))
  await control("escalation is not claimed", HD, "idempotencyKey: `${brokerageId}:held_drop_${name}:${key}`,", "idempotencyKey: `${brokerageId}:held_drop_${name}:${key}:${Math.random()}`,", once)
  await check("a cancelled campaign closes its item; a lifted hold closes it; nothing is sent", async () => {
    const m = await load(HD); await openItem(m); rows("voicedrop_presets")[0].is_active = false
    const a = await m.tickHeldDrops(G.__W160.db, {}); await openItem(m); const b = await m.tickHeldDrops(G.__W160.db, { holdInForce: false }); const c = await m.tickHeldDrops(G.__W160.db, {})
    return (a.closed === 1 && b.closed === 1 && c.open === 0 && G.__W160.synth.length === 0) || { a, b, c }
  })
  await check("an unreadable exception list is an error, not 'nothing held'", async () => { const m = await load(HD); await openItem(m); refuse = (t) => t === "self_heal_events"; return (await m.tickHeldDrops(G.__W160.db, {})).errors.length === 1 })
  await check("the approval-push cron ticks the loop", () => blankComments(readFileSync(join(ROOT, "app/api/cron/approval-push/route.ts"), "utf8")).includes("await tickHeldDrops(supabase)"))

  console.log("\nG. restored coverage, loop edges and the P2 items")
  const planned = async (plan: Row, refuseWrite: boolean) => { reset(seed()); if (refuseWrite) refuse = (t, op) => t === "contacts" && op === "update"; G.__W160.plan = plan; return (await turn(await load(turnRoute), { SpeechResult: "I would rather you did not" })).replace(/&apos;/g, "'") }
  const CLAIM = { say: "I've removed you from our list.", action: { kind: "say" } }
  await check("turn: a claim of removal is written first and the model's words are not spoken", async () => { const x = await planned(CLAIM, false); return (rows("contacts")[0].call_stop_flag === true && /I've recorded that/.test(x) && !/removed you from our list/.test(x)) || x.slice(0, 300) })
  await check("turn: a claim of removal is never spoken when the write is refused", async () => { const x = await planned(CLAIM, true); return (/team member will confirm it/.test(x) && !/removed you/.test(x)) || x.slice(0, 300) })
  const noRow = async (m: any) => { reset({ contacts: [open({ mailing_state: "NY", mailing_address_verified: true })], brokerages: [{ id: B, state: "NY" }] }); NOW = RealDate.parse("2026-12-31T02:30:00Z"); const r = await gateCall(m); NOW = RealDate.parse("2026-12-30T18:00:00Z"); const d = rows("outbound_message_compliance_log")[0]?.details; return (r.blockReason === "quiet_hours" && /no state rule on file: NY/.test(d?.state_rule ?? "")) || { r, d } }
  await check("a state with no row is refused at 21:30 and the log says no rule is on file", async () => noRow(await load(TG)))
  await control("the missing row is passed over in silence", TG, "state_rule: `no state rule on file:", "state_rule_none: `", noRow)
  const areaCode = (m: any) => { const r = m.checkQuietHours("+13055550123", new RealDate("2026-12-30T14:30:00Z"), {}, "call"); return (r.allowed === false && r.recipientState === null) || r }
  await check("an area code never establishes the state of an unverified person", () => areaCode(cc))
  await control("the area code is taken for the state", CC, "const zones = new Set<string>()", 'if (phone.startsWith("+1305")) return judge(["America/New_York"], "conservative", "FL")\n  const zones = new Set<string>()', areaCode)
  const tenantRows = (m: any) => m.checkQuietHours("+13055550123", new RealDate("2026-12-31T01:30:00Z"), { territoryStates: ["FL"] }, "call").allowed === false
  await check("an unverified person of a Florida tenant is refused at 20:30 Eastern", () => tenantRows(cc))
  // FIXTURE MOVED (wave 160 text-hours): the rows are asked per channel, so the anchor carries the channel argument.
  await control("the tenant's rows are ignored", CC, "[...(evidence.territoryStates ?? [])], channel)", '["NY"], channel)', tenantRows)
  await control("no state rows are applied", REG, "r.active && (", "false && (", (m) => m.callingLimitsFor(["FL"]).endHour === 20)
  await check("a spoken unsubscribe stops calls and texts, not e-mail", async () => { reset(seed()); await relay(R, { utterance: "unsubscribe" }); return (listed() === "phone,sms" && !rows("contacts")[0].email_opt_out) || listed() })
  await check("the stop has its own row on the action ledger", async () => { reset(seed()); await relay(R, { utterance: "stop calling me" }); return rows("agent_action_ledger").some((r) => r.action === "comms.opt_out.record" && r.brokerage_id === B) || rows("agent_action_ledger") })
  const hd = { brokerageId: B, presetId: "p1", presetName: "Spring", releaserUserId: "u1" }
  const seats = (releaserTenant: string): Record<string, Row[]> => ({ ...dropSeed(), users: [{ id: "u1", brokerage_id: releaserTenant, user_type: "agent" }, { id: "a1", brokerage_id: B, user_type: "broker" }] })
  const owned = async (m: any, releaser: string | null, tenant: string) => { reset(seats(tenant)); await m.openHeldDropItem(G.__W160.db, { ...hd, releaserUserId: releaser }); const told = rows("notifications").map((n) => n.user_id).join(); return (told === "a1" && rows("self_heal_events")[0]?.detail?.releaser_user_id === "a1") || { told } }
  await check("a releaser from another brokerage is never told: the admin owns the item", async () => owned(await load(HD), "u1", "b2"))
  await control("the releaser's tenant is not checked", HD, "if (releaserUserId && seats.some((u) => u.id === releaserUserId))", "if (releaserUserId)", (m) => owned(m, "u1", "b2"))
  await check("no releaser: the admin owns the item and the step is on the ledger", async () => (await owned(await load(HD), null, B)) === true && rows("agent_action_ledger").some((r) => r.action === "comms.voice_drop.held_opened"))
  const deduped = async (m: any) => { reset(seats(B)); await m.openHeldDropItem(G.__W160.db, hd); await m.openHeldDropItem(G.__W160.db, hd); return events("escalated") === 1 || events("escalated") }
  await check("the same held campaign opens one item", async () => deduped(await load(HD)))
  await control("no dedupe", HD, "if (!existing.error && existing.items.length) return", "", deduped)
  await check("an unreadable list opens no duplicate", async () => { const m = await load(HD); reset(seats(B)); refuse = (t, op) => t === "self_heal_events" && op === "select"; await m.openHeldDropItem(G.__W160.db, hd); await m.openHeldDropItem(G.__W160.db, hd); return events("escalated") === 1 || events("escalated") })
  await control("never escalates", HD, "< HELD_DROP_ESCALATE_HOURS * 3600_000) continue", ">= 0) continue", once)
  const cancelled = async (m: any) => { await openItem(m); rows("voicedrop_presets")[0].is_active = false; return (await m.tickHeldDrops(G.__W160.db, {})).closed === 1 }
  await control("nothing closes", HD, "if (why) {", "if (false) {", cancelled)
  const unreadCampaign = async (m: any) => { await openItem(m); refuse = (t) => t === "voicedrop_presets"; const r = await m.tickHeldDrops(G.__W160.db, {}); return (r.closed === 0 && r.errors.length === 1) || r }
  await check("a campaign that cannot be read is an error, not a cancellation", async () => unreadCampaign(await load(HD)))
  await control("a refused campaign read reads as cancelled", HD, "!error && (!preset", "(!preset", unreadCampaign)
  const expired = async (m: any) => { await openItem(m); const r = await m.tickHeldDrops(G.__W160.db, { now: new RealDate("2027-02-05T19:00:00Z") }); return (r.closed === 1 && rows("self_heal_events").some((e) => /nobody released it/.test(e.detail?.reason ?? "")) && G.__W160.synth.length === 0) || r }
  await check("a hold nobody releases closes with its reason and sends nothing", async () => expired(await load(HD)))
  await control("a hold never expires", HD, ": expired ? `", ": false ? `", expired)
  await check("CONTROL with the tenant's AI turned off the hold stays and nothing is sent", async () => { const m = await load(HD); await openItem(m); tables.brokerage_settings = [{ brokerage_id: B, ai_enabled: false }]; const r = await m.tickHeldDrops(G.__W160.db, {}); return r.open === 1 && G.__W160.synth.length === 0 })
  const orchestrate = await load(orch)
  const drop = async (deps: Row) => { reset(dropSeed()); process.env.VOICEDROP_API_KEY ||= "simulated"; process.env.ELEVENLABS_API_KEY ||= "simulated"; G.__W160.autonomy = 0; rows("voicedrop_presets")[0].voice_id_override = "voice-simulated"; return orchestrate.orchestrateVoicedropSend({ brokerageId: B, presetId: "p1", contactId: "c1", toPhone: "+13055550123", agentUserId: "u1" }, deps) }
  await check("a held drop asks for no autonomy release, so it spends none of the cap", async () => { await drop({}); return G.__W160.autonomy === 0 || G.__W160.autonomy })
  await check("CONTROL a drop that is not held reaches the autonomy gate", async () => { await drop({ tollFreeOptOut: "+18005550100" }); return G.__W160.autonomy === 1 || G.__W160.autonomy })
  const ledgered = async (m: any) => { reset(stopped()); await bridge(m, true); const x = JSON.stringify(rows("agent_action_ledger")); return (/open_deal_hand_dial/.test(x) && /"deal_id":"t1"/.test(x) && /acknowledged_by/.test(x) && /2026-12-20/.test(x)) || x.slice(0, 300) }
  await check("the hand-dial ledger row records the acknowledgement, the stop date and the deal", async () => ledgered(await load(bridgeRel)))
  await control("the facts are not passed to the ledger", bridgeRel, "facts: () => handDial", "facts: () => null", ledgered)
  const noRecord = async (words: string) => { reset(seed({ contact: false })); return (await relay(R, { utterance: words })).say as string }
  await check("a caller with no record hears only what was saved", async () => { const a = await noRecord("do not contact me"); const b = await noRecord("please do not contact me. ann@example.test is the address to remove"); return (/won't call or text you\./.test(a) && /won't call, text or e-mail you\./.test(b) && rows("contact_suppression_list").some((r) => r.email === "ann@example.test")) || { a, b } })
  await check("the copilot refusal says nothing was dialed", () => blankComments(readFileSync(join(ROOT, "app/actions/copilot.ts"), "utf8")).includes("`Not dialed — ${bridge.error"))
  await check("the server action passes the agent's acknowledgement through and returns the warning", async () => {
    const m = await load("app/actions/voice-call-bridge.ts"); const id = "11111111-1111-4111-8111-111111111111"
    const a = await m.initiateWhisperBridge({ contactId: id, context: "x" }); const first = G.__W160.bridged?.acknowledgedStop
    await m.initiateWhisperBridge({ contactId: id, context: "x", acknowledgedStop: true })
    return (a.blockReason === "stop_warning_required" && first === false && G.__W160.bridged.acknowledgedStop === true) || { a, first }
  })
  const DIALOG = /blockReason === "stop_warning_required" && window\.confirm\(res\.error\)\) res = await initiateWhisperBridge\(\{[^}]*acknowledgedStop: true/
  await check("each dial screen shows the warning and re-asks only on the agent's yes", () => ["app/leads/page.tsx", "app/dashboard/voice/isa/contact-history-sheet.tsx", "app/dashboard/agent/page.tsx"].every((f) => DIALOG.test(blankComments(readFileSync(join(ROOT, f), "utf8")))))
  await check("CONTROL the dialog finder rejects a screen that dials without asking", () => !DIALOG.test('if (res.blockReason === "stop_warning_required") res = await initiateWhisperBridge({ acknowledgedStop: true })'))
  await control("any utterance is read as a stop", U, "export function detectOptOutIntent", "export function detectOptOutIntent(): any { return { isOptOut: true, confidence: \"high\", channel: \"telephone\" } }\nfunction unused", quiet)
  const closedCall = async (m: any) => { reset(seed()); rows("voice_calls")[0].ended_at = "2026-12-30T17:00:00Z"; await turn(m, { SpeechResult: "stop calling me" }); return !rows("contacts")[0].call_stop_flag }
  await control("a closed call is written again", turnRoute, "ended_at) return xml(twimlHangup", "never_set) return xml(twimlHangup", closedCall)
  await check("CONTROL the synthesis counter counts a drop that is not held", async () => { await drop({ tollFreeOptOut: "+18005550100" }); return G.__W160.synth.length === 1 || G.__W160.synth })

  console.log("\nH. round 6")
  const EMAILS = ["unsubscribe me from your emails", "please unsubscribe me from your email list", "opt me out of your emails", "take me off your email list", "stop sending me emails", "do not email me", "do not contact me by email"]
  const emailOnly = (m: any) => { const bad = EMAILS.flatMap((w) => [false, true].map((spoken) => [w, spoken, m.detectOptOutIntent(w, { spoken }).channel])).filter(([, , c]) => c !== "email"); return bad.length === 0 || bad }
  await check("a request that names e-mail is an e-mail stop at both doors", () => emailOnly(utils))
  await check("a request that names mail is a mail stop", () => ["unsubscribe me from your mailing list", "take me off your mailing list", "stop sending me letters"].every((w) => utils.detectOptOutIntent(w).channel === "direct_mail"))
  await control("an e-mail sentence reaches the telephone rules", U, "if (namedChannels(sentence).length &&", "if (false &&", emailOnly)
  const emailWrite = async (m: any) => { reset(seed()); await write(m, { channel: "email", rawMessage: "unsubscribe me from your emails" }); const c = rows("contacts")[0]; return (c.email_opt_out === true && !c.phone_opt_out && !c.sms_opt_out && !c.opted_out_at && listed() === "email") || { c, list: listed() } }
  await check("a texted e-mail stop writes e-mail only and no opted_out_at", async () => emailWrite(await load(W)))
  await control("opted_out_at is stamped on an e-mail stop", W, 'if (channel === "email" || channel === "direct_mail") delete updates.opted_out_at', "", emailWrite)
  await check("relay: a spoken e-mail unsubscribe leaves calls and texts alone", async () => { reset(seed()); await relay(R, { utterance: "unsubscribe me from your emails" }); const c = rows("contacts")[0]; return (c.email_opt_out === true && !c.phone_opt_out && !c.call_stop_flag && !c.opted_out_at) || c })

  const PLATFORM = "+13055550999"
  const form = (url: string, body: Row) => Object.assign(new Request(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": createHmac("sha1", "simulated").update(url + Object.keys(body).sort().map((k) => k + body[k]).join("")).digest("base64") }, body: new URLSearchParams(body as Record<string, string>) }), { nextUrl: new URL(url) })
  const atPlatform = async (run: () => Promise<Response>) => {
    const was = [process.env.TWILIO_PHONE_NUMBER, process.env.TWILIO_AUTH_TOKEN]; process.env.TWILIO_PHONE_NUMBER = PLATFORM; process.env.TWILIO_AUTH_TOKEN = "simulated"
    try { reset(); const res = await run(); return { text: await res.text(), status: res.status } } finally { process.env.TWILIO_PHONE_NUMBER = was[0]; process.env.TWILIO_AUTH_TOKEN = was[1] }
  }
  const smsDoor = async (body: string) => atPlatform(async () => (await load("app/api/sms/inbound-optout/route.ts")).POST(form("https://app.test/api/sms/inbound-optout", { From: "+13055550123", To: PLATFORM, Body: body, MessageSid: "SM1" })))
  const providerDoor = async (body: string) => atPlatform(async () => (await load("app/api/providers/inbound/route.ts")).POST(form("https://app.test/api/providers/inbound", { From: "+13055550123", To: PLATFORM, Body: body, MessageSid: "SM2", AccountSid: "AC-simulated" })))
  for (const [door, run] of [["compat text door", smsDoor], ["provider door", providerDoor]] as const) {
    await check(`${door}: an e-mail ask to the platform number writes no phone row, files an item and claims no removal`, async () => { const r = await run("unsubscribe me from your emails"); return (r.status === 200 && rows("platform_suppression_list").length === 0 && items().length === 1 && !/no more messages/.test(r.text)) || { r, list: rows("platform_suppression_list"), items: items().length } })
    await check(`${door}: CONTROL a STOP to the platform number is still recorded`, async () => { const r = await run("STOP"); return rows("platform_suppression_list").length === 1 || r })
  }
  const platformEmail = async (m: any) => { const was = process.env.TWILIO_PHONE_NUMBER; process.env.TWILIO_PHONE_NUMBER = PLATFORM; try { reset(); await m.recordPlatformStop(PLATFORM, "+13055550123", "stop sending me emails"); return rows("platform_suppression_list").length === 0 } finally { process.env.TWILIO_PHONE_NUMBER = was } }
  await control("the platform stop does not read the words", "lib/voice/sms-inbound.ts", 'if (read.channel === "email" || read.channel === "direct_mail") {', "if (false) {", platformEmail)

  const everything = (m: any) => (["DNC", "stop texting me. DNC", "unsubscribe from everything"].every((w) => m.stopRequestChannels(w).length === 4) && m.detectOptOutIntent("DNC").channel === "all" && !m.namesEverything("do not contact me by email")) || m.stopRequestChannels("stop texting me. DNC")
  await check("one list of words for 'everything', read by the detector and the channel rule", () => everything(utils))
  await control("the list is emptied", U, "const UNMISTAKABLE = /", "const UNMISTAKABLE = /(?!)", everything)
  const tombstoned = () => { const src = readFileSync(join(ROOT, U), "utf8").split("\n"); return ([["lib/communication-spine/ingest-message-service.ts", "REVOCATION_KEYWORDS"], ["lib/kernel/ai-isa.ts", "REVOCATION_KEYWORDS"], ["app/api/webhooks/inbound-suppression/route.ts", "detectOptOutIntent"]] as const).every(([f, sym]) => { const n = /opt-out-utils\.ts:(\d+)/.exec(readFileSync(join(ROOT, f), "utf8"))?.[1]; return !!n && src[Number(n) - 1].includes(sym) }) }
  await check("the three tombstones name the survivor's line", tombstoned)

  const socialStop = (): Record<string, Row[]> => { const s = stopped({ opt_out_source: "inbound_social" }); s.contact_suppression_list.forEach((r) => { r.source = "inbound_social" }); return s }
  const dialsAfterWhatsapp = async (m: any) => { reset(socialStop()); const r = await m.readSpokenStop(G.__W160.db, { brokerageId: B, contactId: "c1" }); return !!r && !r.error }
  await check("after a WhatsApp STOP the open-deal hand dial still works", async () => { reset(socialStop()); const a = await gate("suppression", true); const b = await gate("tcpa", true); return (a === null && b === null) || { a, b } })
  await control("WhatsApp is not a stop-request source", "lib/kernel/compliance/active-representation.ts", ', "inbound_social"])', "])", dialsAfterWhatsapp)

  const heldOutcome = async (m: any) => { await answer(m, "machine_end_beep", false); const a = rows("voice_calls")[0].outcome; await answer(m, "machine_end_beep", true); const b = rows("voice_calls")[0].outcome; return (a === "authority_blocked" && b === "authority_blocked") || { a, b } }
  await check("a held voicemail is not recorded as a voicemail", async () => heldOutcome(await load(OUT)))
  await control("a held one reads as left", OUT, 'held ? "authority_blocked" : "no_answer"', '"voicemail"', heldOutcome)

  const nameless = async (m: any) => { reset({ ...seed(), brokerages: [{ id: B, name: " " }] }); const r = await m.placeOutboundAiCall(G.__W160.db, { toNumber: "+13055550123", contactId: null, brokerageId: B, objective: "o" }); return (r.ok === false && /who is calling/.test(r.error) && G.__W160.legs === 0) || r }
  await check("a call that cannot say who is calling is refused before dialling", async () => nameless(await load(VM)))
  await control("the name is not asked for", VM, "if (callerError || !String(", "if (false && !String(", nameless)

  console.log(`\nwave160-lp1: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.log(`  FAIL  the guard crashed — ${e instanceof Error ? e.message : String(e)}`); console.log(`\nwave160-lp1: ${passed} passed, ${failed + 1} failed`); process.exit(1) })
