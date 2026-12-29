/**
 * wave 160 F3 — security and scope. SIMULATED (in-memory store, stubbed planner/session, a real local WebSocket).
 *   a. a tenant vendor's secret half is SEALED and the stored config is MERGED.
 *   b. the ConversationRelay companion holds no token; the app verifies the Twilio signature for the call's own account
 *      before any turn; the companion forwards no numbers; the plan door reads identity
 *      from the call ledger by CallSid.
 *   c. the lead-intake hot-intent cards follow lead visibility (compliance officer: none; team lead: own teams).
 * Each item: positive, adverse, and a NEGATIVE CONTROL that puts the defect back into the source (restored in `finally`).
 * BLIND SPOTS: no live database, no Twilio call, no deployed companion; the signature is computed here with Twilio's
 * documented algorithm, not captured from Twilio.
 *
 * Run: npm run test:wave160-f3
 */
import { registerHooks } from "node:module"
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL, fileURLToPath } from "node:url"
import { createServer, type Server } from "node:http"
import { spawn } from "node:child_process"
import { createHmac } from "node:crypto"
import { memSupabase, type Row, type MemClient } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..")
const G = ((globalThis as any).__F3 = { db: null as any, session: null as any, user: null as any, planned: [] as any[], prospects: [] as any[] })
process.env.SECRETS_ENCRYPTION_KEY = "a".repeat(64)

const S = "globalThis.__F3"
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/supabase/server": `export async function createClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.user }, error: null }) }, from: (t) => ${S}.db.from(t) } }`,
  "next/navigation": `export function redirect(u){ throw new Error("redirect:" + u) }`,
  "@/lib/platform/acting-context": `export async function resolveActingContext(){ return ${S}.session } export async function resolveWriteContext(){ return ${S}.session }`,
  "@/lib/kernel/immediate-operations": `export async function verifyCredentialRow(){ return { ok: true, evidence: {} } } export async function reportOperationOutcome(){}`,
  "@/app/actions/lead-promotion/promote-lead": `export async function listRawLeadsForReview(){ return { ok: true, rows: [] } }`,
  "./pipeline-stats": `export async function loadRawPipelineStats(){ return null }`,
  "./raw-leads-review": `export function RawLeadsReviewPanel(){ return null }`,
  "./pipeline-stats-panel": `export function PipelineStatsPanel(){ return null }`,
  "./social-scrape-trigger": `export function SocialScrapeTrigger(){ return null }`,
  "@/lib/kernel/write-sentinel": `export async function sentinelWrite(_s, p){ return await p }`,
  "@/lib/voice/twilio-voice": `
    export async function resolveInboundContext(_s, n){ const b = { "+15550000001": "brk-a", "+15550000002": "brk-b" }[n]; return b ? { brokerageId: b, authToken: "t", identity: { brokerageName: b }, forwardNumber: null, agentUserId: null } : null }
    export { validateTwilioSignature } from "__REAL_TWILIO_VOICE__"
    export async function planReceptionTurn(a){ ${S}.planned.push(a); return { say: "ok", action: { kind: "continue" } } }
    export async function planTurnWithPrompt(){ ${S}.planned.push({ outbound: true }); return { say: "ok", action: { kind: "continue" } } }
    export async function bookShowingFromCall(){} export async function rsvpOpenHouseFromCall(){}
    export async function proposeSellerLeadFromCall(){} export async function createCallbackTaskFromCall(){}`,
  "@/lib/voice/twilio-tenancy": `export async function resolveTenantTwilioCreds(_s, b){ return ({ "brk-a": { accountSid: "AC-a", authToken: "tok-a" }, "brk-b": { accountSid: "AC-b", authToken: "tok-b" } })[b] ?? null }`,
  "@/lib/voice/platform-reception": `
    export function isPlatformNumber(n){ return n === "+15559999999" }
    export async function resolvePlatformReceptionContext(){ return { authToken: "t", forwardNumber: null } }
    export async function capturePhoneProspect(_s, a){ ${S}.prospects.push(a); return null }
    export function buildPlatformReceptionPrompt(){ return { firstMessage: "hi" } }`,
  "@/lib/voice/twilio-outbound": `export function decodeOutboundBrief(){ return null }`,
  "@/lib/contact-pipeline/contact-capture": `export async function resolveSenderIdentity(){ return { kind: "none" } } export async function captureContact(){ return { contactId: null } } export async function recordIdentityReview(){ return { warnings: [] } }`,
  "@/lib/voice/call-recording": `export async function resolveCallRecordingPolicy(){ return { enabled: false } } export async function startCallRecording(){ return { ok: true } }`,
}
STUBS["@/lib/voice/twilio-voice"] = STUBS["@/lib/voice/twilio-voice"]!.replace("__REAL_TWILIO_VOICE__", pathToFileURL(join(ROOT, "lib/voice/twilio-voice.ts")).href)
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: `data:text/javascript,${encodeURIComponent(STUBS[spec])}`, shortCircuit: true }
    if (spec === "next/server") return next("next/server.js", ctx)
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return next(a ? pathToFileURL(a).href : spec, ctx)
  },
})

let pass = 0
let fail = 0
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) pass++
  else fail++
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` — ${detail}` : ""}`)
}
let version = 0
const load = async (rel: string): Promise<any> => import(`${pathToFileURL(join(ROOT, rel)).href}?v=${++version}`)
/** Run `fn` with the source mutated; a mutation that matches nothing is itself a failure. */
async function mutated(rel: string, from: string, to: string, fn: () => Promise<void>) {
  const p = join(ROOT, rel)
  const src = readFileSync(p, "utf8")
  check(`control · the mutation target exists in ${rel}`, src.includes(from))
  try { writeFileSync(p, src.replace(from, to)); await fn() } finally { writeFileSync(p, src) }
}
async function section(name: string, fn: () => Promise<void>) {
  console.log(`\n── ${name} ──`)
  try { await fn() } catch (e) { check(`${name} ran`, false, String((e as Error)?.stack ?? e).slice(0, 600)) }
}

// ── a ────────────────────────────────────────────────────────────────────────
async function itemA() {
  const { decryptSecret, isEncrypted } = await load("lib/security/secret-crypto.ts")
  const { openConfigSecrets, secretFromConfig } = await load("lib/connections/credential-secret.ts")
  G.session = { ok: true, brokerageId: "brk-a", userId: "u1", userType: "broker" }
  const save = async (seed: Row[], opts: any = {}) => {
    const db = (G.db = memSupabase({ platform_credentials: seed }, opts))
    const { saveTenantConnectionAction } = await load("app/actions/tenant-connections.ts")
    const res = await saveTenantConnectionAction({ platform: "vibe", apiKey: "client-id-123", apiSecret: "shh-secret-456", accountId: "adv" })
    return { res, db: db as MemClient }
  }
  const old: Row = { id: "c1", brokerage_id: "brk-a", platform: "vibe", config: { webhook_note: "keep me", auth_token: "legacy-plain" } }
  const sealedOk = (row: Row) => isEncrypted(row.config?.auth_token) && secretFromConfig(openConfigSecrets(row.config, decryptSecret)) === "shh-secret-456"
  const { res, db } = await save([old])
  const row = db.tables.platform_credentials[0]
  check("save succeeds and the secret half is sealed, and the shared reader opens it", res.ok && sealedOk(row), JSON.stringify(res))
  check("the other stored config keys survive the save", row.config.webhook_note === "keep me")
  check("a legacy plaintext secret still reads through the same opener", secretFromConfig(openConfigSecrets(old.config, decryptSecret)) === "legacy-plain")
  const fresh = await save([])
  check("first save (no row) seals too", fresh.res.ok && sealedOk(fresh.db.tables.platform_credentials[0] ?? {}))
  const refused = await save([old], { refuse: { platform_credentials: "permission denied (fixture)" } })
  check("adverse · a refused read of the existing row refuses the save, 0 writes", !refused.res.ok && refused.db.writes.length === 0)
  await mutated("app/actions/tenant-connections.ts", "[CONFIG_SECRET_KEYS[0]]: encryptSecret(apiSecret)", "[CONFIG_SECRET_KEYS[0]]: apiSecret", async () => {
    const bad = await save([old])
    check("NEGATIVE CONTROL · plaintext put back → the sealed check is red", !sealedOk(bad.db.tables.platform_credentials[0]))
  })
  await mutated("app/actions/tenant-connections.ts", "...((existing as { config?: Record<string, unknown> | null } | null)?.config ?? {}), ", "", async () => {
    const bad = await save([old])
    check("NEGATIVE CONTROL · replace put back → the merge check is red", bad.db.tables.platform_credentials[0].config.webhook_note !== "keep me")
  })
}

// ── b ────────────────────────────────────────────────────────────────────────
const PUBLIC_URL = "wss://relay.example.test/relay"
const callUrl = (callSid: string) => `${PUBLIC_URL}?call=${callSid}`
const sign = (token: string, url: string) => createHmac("sha1", token).update(url).digest("base64")
/** Two tenants' open calls plus the platform line's. */
const seed = () => ({
  voice_calls: [
    { id: "v1", vendor_call_id: "CA-1", brokerage_id: "brk-a", direction: "inbound", phone_from: "+15551110000", phone_to: "+15550000001", ended_at: null, transcription: null },
    { id: "v2", vendor_call_id: "CA-DONE", brokerage_id: "brk-a", direction: "inbound", phone_from: "+15551110000", phone_to: "+15550000001", ended_at: "2026-01-01", transcription: null },
    { id: "v3", vendor_call_id: "CA-OUT", brokerage_id: "brk-a", direction: "outbound", phone_from: "+15550000001", phone_to: "+15550000002", ended_at: null, transcription: null },
    { id: "v4", vendor_call_id: "CA-B", brokerage_id: "brk-b", direction: "inbound", phone_from: "+15551110000", phone_to: "+15550000002", ended_at: null, transcription: null },
  ] as Row[],
  platform_reception_calls: [{ id: "p1", call_sid: "CA-P", phone_from: "+15552220000", phone_to: "+15559999999", ended_at: null, transcript: null }] as Row[],
})
/** The REAL plan route (the app side), with the companion's own secret header. */
async function appDoor(body: any, secret = "s", opts: any = {}) {
  G.db = memSupabase(seed(), opts)
  G.planned = []
  const { POST } = await load("app/api/voice/relay/plan/route.ts")
  const res = await POST({ headers: new Headers({ "x-relay-secret": secret }), json: async () => body })
  return { status: res.status as number, json: await res.json().catch(() => null), planned: [...G.planned] }
}

async function relayRun(file: string, env: Record<string, string>, signature: string | null, setup = { accountSid: "AC-a", callSid: "CA-1" }, call = setup.callSid): Promise<{ opened: boolean; bodies: any[]; turns: any[]; closed: boolean; planned: number }> {
  const { WebSocket } = await import("ws")
  const bodies: any[] = []
  let planned = 0
  const app: Server = createServer((req, res) => {
    let b = ""
    req.on("data", (d) => (b += d))
    req.on("end", async () => {
      const body = JSON.parse(b || "{}")
      bodies.push(body)
      const r = await appDoor(body, String(req.headers["x-relay-secret"] ?? ""))
      planned += r.planned.length
      res.writeHead(r.status, { "content-type": "application/json" })
      res.end(JSON.stringify(r.json))
    })
  })
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r))
  const port = 20000 + Math.floor(Math.random() * 20000)
  // NODE_ENV is carried through as the parent has it (Next types it as required); spawn drops an undefined value, so the child's environment is unchanged.
  const child = spawn(process.execPath, [file], { env: { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH ?? "", APP_URL: `http://127.0.0.1:${(app.address() as any).port}`, RELAY_SHARED_SECRET: "s", PORT: String(port), ...env }, stdio: ["ignore", "pipe", "pipe"] })
  try {
    await new Promise<void>((r, j) => {
      child.stdout.on("data", (d) => String(d).includes("listening") && r())
      child.on("exit", (c) => j(new Error(`companion exited ${c}`)))
      setTimeout(() => j(new Error("companion did not start")), 15000)
    })
    const ws = new WebSocket(`ws://127.0.0.1:${port}/relay?call=${call}`, { headers: signature ? { "x-twilio-signature": signature } : {} })
    const opened = await new Promise<boolean>((r) => { ws.on("open", () => r(true)); ws.on("error", () => r(false)) })
    let closed = false
    if (opened) {
      const answered = new Promise<void>((r) => { ws.on("message", () => r()); ws.on("close", () => { closed = true; r() }); setTimeout(r, 8000) })
      ws.send(JSON.stringify({ type: "setup", ...setup, from: "+15551110000", to: "+15550000002" }))
      ws.send(JSON.stringify({ type: "setup", accountSid: "AC-b", callSid: "CA-B" }))
      ws.send(JSON.stringify({ type: "prompt", voicePrompt: "hello", last: true }))
      await answered
      await new Promise((r) => setTimeout(r, 100))
      ws.removeAllListeners("close")
      ws.close()
    }
    return { opened, bodies, turns: bodies.filter((x) => !x.verify), closed, planned }
  } finally {
    child.kill("SIGKILL")
    app.close()
  }
}

async function itemB() {
  const file = join(ROOT, "tools/relay-companion/server.mjs")
  const env = { RELAY_PUBLIC_URL: PUBLIC_URL }
  process.env.RELAY_SHARED_SECRET = "s"
  process.env.CONVERSATION_RELAY_WSS_URL = PUBLIC_URL
  process.env.TWILIO_ACCOUNT_SID = "AC-master"
  process.env.TWILIO_AUTH_TOKEN = "tok-master"
  const good = sign("tok-a", callUrl("CA-1"))
  const ok = await relayRun(file, env, good)
  check("a handshake signed by the call's account is verified and then plans one turn", ok.opened && !ok.closed && ok.planned === 1 && ok.turns.length === 1 && ok.bodies[0]?.verify?.callSid === "CA-1", JSON.stringify(ok))
  const forwarded = (b: any) => b && ("from" in b || "to" in b)
  check("after verification only the first CallSid, the utterance and the interrupt count are forwarded", ok.turns[0]?.callSid === "CA-1" && !forwarded(ok.turns[0]), JSON.stringify(ok.turns[0]))
  const plat = await relayRun(file, env, sign("tok-master", callUrl("CA-P")), { accountSid: "AC-master", callSid: "CA-P" })
  check("the platform line verifies with the master account", plat.planned === 1, JSON.stringify(plat))
  for (const [name, sig, e] of [["unsigned", null, env], ["public URL absent", good, {}]] as Array<[string, string | null, Record<string, string>]>) {
    const r = await relayRun(file, e, sig)
    check(`adverse · ${name} → handshake refused, the app is never called`, !r.opened && r.bodies.length === 0)
  }
  for (const [name, sig, setup, e, urlCall] of [
    ["wrong signature", sign("nope", callUrl("CA-1")), undefined, env],
    ["wrong URL", good, undefined, { RELAY_PUBLIC_URL: PUBLIC_URL + "x" }],
    ["wrong account", sign("tok-b", callUrl("CA-1")), { accountSid: "AC-b", callSid: "CA-1" }, env],
    ["another account's call", sign("tok-a", callUrl("CA-B")), { accountSid: "AC-a", callSid: "CA-B" }, env],
    ["call A's URL and signature replayed with B's setup (same account)", good, { accountSid: "AC-a", callSid: "CA-OUT" }, env, "CA-1"],
    ["call A's signature on a URL rewritten to B", good, { accountSid: "AC-a", callSid: "CA-OUT" }, env],
    ["unknown call", sign("tok-a", callUrl("CA-NOPE")), { accountSid: "AC-a", callSid: "CA-NOPE" }, env],
    ["ended call", sign("tok-a", callUrl("CA-DONE")), { accountSid: "AC-a", callSid: "CA-DONE" }, env],
  ] as Array<[string, string, { accountSid: string; callSid: string } | undefined, Record<string, string>, string?]>) {
    const r = await relayRun(file, e, sig, setup, urlCall)
    check(`adverse · ${name} → socket closed, 0 turns`, r.closed && r.turns.length === 0 && r.planned === 0, JSON.stringify(r))
  }
  const v = { signature: good, url: callUrl("CA-1"), accountSid: "AC-a", callSid: "CA-1" }
  delete process.env.TWILIO_AUTH_TOKEN
  check("adverse · the app has no token for the account → refused", (await appDoor({ verify: { ...v, signature: sign("", callUrl("CA-P")), url: callUrl("CA-P"), accountSid: "AC-master", callSid: "CA-P" } })).status === 403)
  process.env.TWILIO_AUTH_TOKEN = "tok-master"
  check("adverse · an unreadable ledger → refused", (await appDoor({ verify: v }, "s", { refuse: { voice_calls: "denied" } })).status === 403)
  check("the companion source names no auth token", !stripComments(readFileSync(file, "utf8")).includes("TWILIO_AUTH_TOKEN"))

  // Mutated copies live beside the original so `ws` resolves; removed in finally.
  const copy = join(ROOT, "tools/relay-companion/.wave160-mutant.mjs")
  const src = readFileSync(file, "utf8")
  try {
    writeFileSync(copy, src.replace("!(await verified)) return", "false) return").replace("ws.close(1008)", "void 0"))
    check("NEGATIVE CONTROL · verification ignored → a wrong signature drives the planner", src.includes("!(await verified)) return") && (await relayRun(copy, env, sign("nope", callUrl("CA-1")))).planned === 1)
    writeFileSync(copy, src.replace("askApp({ ...session,", 'askApp({ ...session, to: "+15550000002",'))
    check("NEGATIVE CONTROL · a forwarded number is caught by the no-numbers check", forwarded((await relayRun(copy, env, good)).turns[0]))
  } finally {
    if (existsSync(copy)) unlinkSync(copy)
  }
  const route = "app/api/voice/relay/plan/route.ts"
  // The binding is held twice (URL equality, and the signature checked over THIS call's URL), so the control removes both.
  await mutated(route, "|| v.url !== relayCallUrl(url, callSid)) return", "|| !String(v.url).startsWith(url)) return", async () => {
    await mutated(route, "validateTwilioSignature(owner.authToken, relayCallUrl(url, callSid), {}", "validateTwilioSignature(owner.authToken, String(v.url), {}", async () => {
      check("NEGATIVE CONTROL · URL not bound to the call → A's signature verifies for B", (await appDoor({ verify: { ...v, callSid: "CA-OUT" } })).status === 200)
    })
  })
  await mutated(route, "if (!validateTwilioSignature(owner.authToken, relayCallUrl(url, callSid), {}, signature)) return", "if (false) return", async () => {
    check("NEGATIVE CONTROL · signature check removed → a wrong signature verifies", (await appDoor({ verify: { ...v, signature: "junk" } })).status === 200)
  })
  await mutated(route, "|| owner.accountSid !== accountSid) return", ") return", async () => {
    check("NEGATIVE CONTROL · account binding removed → a claimed foreign account verifies", (await appDoor({ verify: { ...v, accountSid: "AC-b" } })).status === 200)
  })

  // The plan door.
  const plan = (body: any, opts: any = {}, secret = "s") => appDoor(body, secret, opts)
  const spoof = { utterance: "hi", to: "+15550000002", from: "+15553330000" }
  const a = await plan({ callSid: "CA-1", ...spoof })
  check("the tenant comes from the ledger row, not the body's numbers", a.planned.length === 1 && a.planned[0].ctx.brokerageId === "brk-a", JSON.stringify(a))
  check("an outbound leg resolves by OUR number (phone_from)", (await plan({ callSid: "CA-OUT", utterance: "hi" })).planned[0]?.ctx.brokerageId === "brk-a")
  const p = await plan({ callSid: "CA-P", ...spoof })
  check("a platform call takes the caller's number from the ledger", p.planned[0]?.prospect?.phone === "+15552220000", JSON.stringify(p))
  check("adverse · unknown CallSid plans nothing", (await plan({ callSid: "CA-NOPE", ...spoof })).planned.length === 0)
  check("adverse · an ended call plans nothing", (await plan({ callSid: "CA-DONE", ...spoof })).planned.length === 0)
  check("adverse · an unreadable ledger plans nothing", (await plan({ callSid: "CA-1", ...spoof }, { refuse: { voice_calls: "denied" } })).planned.length === 0)
  check("adverse · wrong shared secret is 401", (await plan({ callSid: "CA-1", ...spoof }, {}, "x")).status === 401)
  await mutated("app/api/voice/relay/plan/route.ts", "|| !ledger || ledger.ended_at) return refuse()", "|| !ledger) return refuse()", async () => {
    check("NEGATIVE CONTROL · ended-call check removed → a finished call drives the planner", (await plan({ callSid: "CA-DONE", ...spoof })).planned.length === 1)
  })

  // Every relay-answered inbound call must therefore have a ledger row, including one that matched nobody.
  const inbound = async () => {
    const db = (G.db = memSupabase({ voice_calls: [], agents: [] }))
    const { POST } = await load("app/api/voice/twilio/inbound/route.ts")
    const form = new Map([["To", "+15550000001"], ["From", "anonymous"], ["CallSid", "CA-ANON"]])
    // The webhook signature covers the sorted form params.
    const signed = createHmac("sha1", "t").update(`${(process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")}/api/voice/twilio/inbound` + [...form.keys()].sort().map((k) => k + form.get(k)).join("")).digest("base64")
    const res = await POST({ formData: async () => form, headers: new Headers({ "x-twilio-signature": signed }) })
    check("the inbound TwiML puts this call's CallSid in the relay URL", (await res.text()).includes(`url="${callUrl("CA-ANON")}"`))
    return db.tables.voice_calls as Row[]
  }
  const rows = await inbound()
  check("a withheld-number caller on the relay gets an unattached ledger row", rows.length === 1 && rows[0].vendor_call_id === "CA-ANON" && !rows[0].contact_id, JSON.stringify(rows))
  await mutated("app/api/voice/twilio/inbound/route.ts", "identityHeld) && relayConfigured()) {", "identityHeld) && false) {", async () => {
    check("NEGATIVE CONTROL · without it there is no row (the plan door would hang up on them)", (await inbound()).length === 0)
  })
}

// ── c ────────────────────────────────────────────────────────────────────────
async function itemC() {
  const React = await import("react")
  ;(globalThis as any).React = React
  const { renderToStaticMarkup } = await import("react-dom/server")
  const B = "brk-a"
  const note = (addr: string) => `[Listing Inventory Radar] Seller-intent 90/100 for ${addr}. Why now: equity.`
  const lead = (id: string, agent: string | null, addr: string, b = B): Row => ({ id, brokerage_id: b, agent_id: agent, source: "s", contact_id: null, ai_isa_owner: true, lead_score: 90, notes: note(addr) })
  const user = (id: string, t: string): Row => ({ id, brokerage_id: B, user_type: t, platform_role: null })
  const world = () => memSupabase({
    users: [user("broker", "broker"), user("co", "compliance_officer"), user("tl", "team_lead"), user("tl-none", "team_lead"), user("u-mine", "agent"), user("u-theirs", "agent")],
    teams: [{ id: "t1", brokerage_id: B, team_lead_id: "tl", deleted_at: null }, { id: "t2", brokerage_id: B, team_lead_id: "other", deleted_at: null }],
    agents: [{ id: "a-mine", brokerage_id: B, user_id: "u-mine", team_id: "t1" }, { id: "a-theirs", brokerage_id: B, user_id: "u-theirs", team_id: "t2" }],
    team_members: [],
    role_grants: [], user_role_grants: [],
    leads: [lead("l1", "a-mine", "1 Mine St"), lead("l2", "a-theirs", "2 Theirs St"), lead("l3", null, "3 Unassigned St"), lead("lx", null, "9 Foreign St", "brk-b")],
    raw_scraped_leads: [],
  })
  const render = async (seat: string) => {
    G.db = world()
    G.user = { id: seat }
    const { default: Page } = await load("app/dashboard/admin/lead-intake/page.tsx")
    const html = renderToStaticMarkup(await Page())
    return { html, seen: ["1 Mine St", "2 Theirs St", "3 Unassigned St", "9 Foreign St"].filter((a) => html.includes(a)).map((a) => a[0]).join("") }
  }
  const broker = await render("broker")
  check("the broker sees every hot card of this brokerage and no other's", broker.seen === "123", broker.seen)
  const co = await render("co")
  check("adverse · the compliance officer gets the page but no lead cards", co.html.includes("Lead Intake Cockpit") && co.seen === "" && !co.html.includes("Hot seller-intent with AI ISA"), co.seen)
  const tl = await render("tl")
  check("a team lead sees only their team's cards", tl.seen === "1", tl.seen)
  check("adverse · a team lead with no anchored team sees none (fail closed)", (await render("tl-none")).seen === "")
  const { loadLeadIntakeCockpit } = await load("lib/kernel/lead-intake-cockpit.ts")
  check("adverse · the loader without a scope returns no lead cards", (await loadLeadIntakeCockpit(B, world())).hotIntent.length === 0)
  const page = "app/dashboard/admin/lead-intake/page.tsx"
  await mutated(page, "leadScope: vis.allowed ? vis.scope : null", 'leadScope: { kind: "brokerage", brokerageId }', async () => {
    await mutatedAgain(page, async () => {
      check("NEGATIVE CONTROL · scope dropped → the team lead sees other teams' cards", (await render("tl")).seen === "123")
      check("NEGATIVE CONTROL · scope dropped → the compliance officer sees lead cards", (await render("co")).seen === "123")
    })
  })
  check("the page resolves visibility through the one primitive", stripComments(readFileSync(join(ROOT, page), "utf8")).includes("resolveLeadVisibility("))
}
/** The page hides the section itself too; put that back to the old unconditional render for the officer's control. */
async function mutatedAgain(rel: string, fn: () => Promise<void>) {
  await mutated(rel, "{vis.allowed && <div", "{<div", fn)
}

async function main() {
  await section("a · vendor secret sealed and merged", itemA)
  await section("b · relay handshake and call identity", itemB)
  await section("c · hot-intent lead scope", itemC)
  console.log(`\nRESULT: ${fail === 0 ? "PASS" : "FAIL"} — ${pass} passed, ${fail} failed`)
  process.exit(fail === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
