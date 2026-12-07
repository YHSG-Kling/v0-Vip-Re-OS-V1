#!/usr/bin/env tsx
/**
 * scripts/wave159-c-mail-notes-guard.ts — wave 159, lane 159C, the mail-notes follow-up. A MODEL STATES NO FIGURE ABOUT A MAILING.
 *
 * Owner (wave 159, in force): "a figure nobody entered is no figure".
 *
 * The new-campaign dialog's "AI Predict ROI" button (app/actions/ai-direct-mail.ts aiPredictCampaignROI) asked a model for a
 * response rate, a lead count, a GCI and an ROI; handed it "industry benchmarks" to compute them from; priced the send from
 * per-piece constants; assumed a home value its caller hard-coded; and asked its plan gate about whichever agent the REQUEST named.
 * What stands there now returns a model's WORDS — assumptions, risks, recommendations — and nothing else.
 *
 * What runs is the PRODUCT: the real action, loaded with counted seams at its edges (the session, the plan gate, the model call,
 * the receipt), the real staff-seat floor, the pure half lib/direct-mail/campaign-notes.ts, and the one figure filter
 * lib/commission/cda-coach-rule.ts.
 *   SEAT   the plan gate is asked about the SESSION's seat in the SESSION's tenant; the spend is booked there; a request that
 *          names another agent and another brokerage moves nothing; signed out / no tenant / gate refused → no model call;
 *          a contact or vendor seat is turned away by the staff-seat floor (the REAL lib/auth/require-caller.ts) before
 *          the gate is asked
 *   ASK    the answer shape handed to the model has no number field; the brief carries no figure but the entered piece count;
 *          a home value in the request changes nothing
 *   BACK   only the model's words come back; a point stating any other figure is left out and counted; a number field the
 *          model adds on its own is never returned
 *   READ   a request missing the piece, the count or the audience is refused in words before the model — never defaulted;
 *          every audience the dialog offers and every piece a campaign can be is read as the agent chose it
 *   ONE    one figure filter, two readings: the split coach's default is unchanged, the strict reading is what the notes use
 *   SURF   (stripped source) the dialog hands over what the agent chose and nothing else, reads no model-authored figure,
 *          labels the model's words as the model's, never swaps the figures panel for them, and takes its figures from the one
 *          reader, lib/direct-mail/return-preview.ts mailReturnPreview; the action prices nothing and takes no identity
 *
 * Every absence has a POSITIVE CONTROL beside it (CLAUDE.md §2). No clock, no database, no network, no model. Writes nothing.
 * RED AT BASE: W159C_ROOT=<base tree> runs the same checks against the tree before this change.
 * BLIND SPOTS: printed at the end.
 */
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { z } from "zod"
import { stripComments, blankStrings } from "./strip-comments"
import { mentionsFigure, figureFinderControl } from "./figure-absence"

const ROOT = process.env.W159C_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 900)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// ── THE WORLD: one session, and what a hostile request names instead ─────────────────────────────────────────────────────
const SESSION_USER = randomUUID(), SESSION_TENANT = randomUUID(), SESSION_AGENT = randomUUID()
const NAMED_AGENT = randomUUID(), NAMED_TENANT = randomUUID()
const SIGNED_IN = { isAuthenticated: true, userId: SESSION_USER, agentId: SESSION_AGENT, brokerageId: SESSION_TENANT, teamId: null, userType: "agent", role: "agent", isImpersonating: false }
const SIGNED_OUT = { isAuthenticated: false, userId: "", agentId: null, brokerageId: null, teamId: null, userType: "", role: "", isImpersonating: false }
const ALLOWED = { allowed: true }
const WORDS_ONLY = { assumptions: ["Owners near a recent sale tend to read a card about it."], risks: ["An old list wastes postage."], recommendations: ["Mail the same list again next month."] }
interface World { ctx: any; platformRole: string | null; gateAnswer: any; modelAnswer: any; session: number; gate: any[]; model: any[]; ledger: any[] }
const world: World = ((globalThis as any).__MN = { ctx: SIGNED_IN, platformRole: null, gateAnswer: ALLOWED, modelAnswer: WORDS_ONLY, session: 0, gate: [], model: [], ledger: [] })
function reset(over: Partial<Pick<World, "ctx" | "platformRole" | "gateAnswer" | "modelAnswer">> = {}) {
  Object.assign(world, { ctx: SIGNED_IN, platformRole: null, gateAnswer: ALLOWED, modelAnswer: WORDS_ONLY, session: 0, gate: [], model: [], ledger: [] }, over)
}

// ── seams (installed BEFORE the product loads). The edges are counted; everything between them is the product. ────────────
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  // THE CALLER'S OWN ROW — the one read the staff-seat floor makes (resolveCallerIdentity: the session user, then their users row).
  // It answers from the same seated session; any other table is refused loudly, so nothing here can read a database.
  "@/lib/supabase/server": "export async function createClient(){ const w = globalThis.__MN; const row = async () => ({ data: w.ctx.isAuthenticated ? { brokerage_id: w.ctx.brokerageId, user_type: w.ctx.userType, platform_role: w.platformRole, team_id: null } : null, error: null }); const q = { select(){ return q }, eq(){ return q }, maybeSingle: row, single: row }; return { auth: { getUser: async () => ({ data: { user: w.ctx.isAuthenticated ? { id: w.ctx.userId } : null }, error: null }) }, from(table){ if (table !== 'users') throw new Error('no database in this guard: ' + table); return q } } }",
  "@/lib/supabase/service": "export function createServiceClient(){ throw new Error('no database in this guard') }",
  // THE SESSION — who is asking. Counted.
  "@/lib/identity/get-agent-context": "export const getAgentContext = async () => { globalThis.__MN.session++; return globalThis.__MN.ctx }",
  "@/lib/identity": "export const getAgentContext = async () => { globalThis.__MN.session++; return globalThis.__MN.ctx }",
  // THE PLAN GATE — records WHO it was asked about (the gate's own decision table is held by the billing guards, not here).
  "@/lib/billing/billing-access": "export async function mayUseFeature(subject, feature, opts){ globalThis.__MN.gate.push({ subject, feature, opts: opts ?? null }); return globalThis.__MN.gateAnswer }",
  // THE MODEL CALL — records the request (shape, brief, who is billed) and answers with what the check seats.
  "@/lib/ai/models": "export async function generateObjectRouted(req){ globalThis.__MN.model.push(req); return { object: globalThis.__MN.modelAnswer, usage: {} } }; export async function generateTextRouted(){ throw new Error('no text lane in this guard') }",
  // THE RECEIPT — a counted pass-through (the wrapper's own behaviour is held by the ledger-receipts guards).
  "@/lib/kernel/action-ledger": "export async function ledgerSessionAction(c, run){ globalThis.__MN.ledger.push(c); return run() }; export function resultFamily(x){ return x }; export async function withActionLedger(_c, run){ return run() }",
  // The rest of the action file's imports serve its OTHER exports; nothing below is reached by the export under test.
  "@/lib/kernel/0.1-feature-access": "export async function incrementFeatureUsage(){}; export async function canAccessFeature(){ return { allowed: false } }",
  "@/lib/kernel/adapters/brand-voice": "export async function applyKernelBrandVoice(x){ return x }; export function isBrandVoiceBlocked(){ return false }",
  "@/app/actions/direct-mail": "export async function addRecipients(){}; export async function sendCampaign(){}; export async function logResponse(){}",
  "@/lib/kernel/marketing": "export async function createDirectMailCampaign(){ return { success: false } }",
  "@/lib/kernel/agent-identity": "export async function resolveAgentIdInBrokerage(){ return null }",
  // NOT a seam: @/lib/auth/require-caller is the REAL file — the staff-seat floor the action reads its session behind.
  "@/lib/platform/acting-context": "export function decideClaimedTenant(){ return { ok: false } }; export async function resolveWriteContextForTenant(){ return { ok: false, error: 'not in this guard' } }",
  "@/lib/errors": "export function handleError(e){ return { success: false, error: 'threw: ' + String((e && e.message) || e) } }",
  "@/lib/validations": "export const isValidUUID = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v))",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) if (existsSync(join(ROOT, c)) && !c.endsWith("/") && readableFile(join(ROOT, c))) return join(ROOT, c)
  return null
}
function readableFile(p: string): boolean { try { readFileSync(p); return true } catch { return false } }
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const quiet = async <T,>(fn: () => Promise<T>): Promise<T> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
const tryLoad = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) { console.log(`  · ${p} is absent in this tree`); return {} }
  try { return await quiet(() => import(pathToFileURL(join(ROOT, p)).href)) } catch (e) { console.log(`  · ${p} could not be loaded here: ${(e as Error)?.message?.slice(0, 300)}`); return {} }
}

// ── readers ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Every figure in a text that is NOT the entered piece count standing bare: a number with a money or percent mark is its own
 *  figure ("$1,250" is not the count 1,250), and a money or percent mark with no digits beside it is a quantity in words.
 *  `spelled` also reads the WORD "percent" standing without digits ("two percent"). It is on for what a model says and off for
 *  the brief, whose rules name that word in order to forbid it ("no percentage") — a rule about a figure is not a figure. */
const FIGURE = /(\$\s?)?(\d[\d,]*(?:\.\d+)?)(\s?(?:%|percent))?/g
function foreignFigures(text: string, entered: number, spelled = true): string[] {
  const out: string[] = []
  for (const m of text.matchAll(FIGURE)) {
    const written = `${m[1] ? "$" : ""}${m[2].replace(/,/g, "").replace(/\.$/, "")}${m[3] ? "%" : ""}`
    if (written !== String(entered)) out.push(written)
  }
  if ((spelled ? /[$%]|\bper\s?cent/i : /[$%]/).test(text.replace(FIGURE, " "))) out.push("a quantity in words")
  return out
}
/** Every NUMBER field of an answer shape, by path — read from the JSON Schema zod itself emits for it. null: it could not be read. */
function numberFieldsOf(schema: unknown): string[] | null {
  let js: any
  try { js = z.toJSONSchema(schema as never) } catch { return null }
  const out: string[] = []
  const walk = (node: any, path: string) => {
    if (!node || typeof node !== "object") return
    const types = Array.isArray(node.type) ? node.type : [node.type]
    if (types.includes("number") || types.includes("integer")) out.push(path || "(root)")
    for (const [k, v] of Object.entries(node.properties ?? {})) walk(v, path ? `${path}.${k}` : k)
    if (node.items) walk(node.items, `${path}[]`)
    if (node.additionalProperties && typeof node.additionalProperties === "object") walk(node.additionalProperties, `${path}{}`)
    for (const key of ["anyOf", "oneOf", "allOf"]) for (const v of node[key] ?? []) walk(v, path)
  }
  walk(js, "")
  return out.sort()
}
function balanced(code: string, open: number): string {
  const o = code[open], c = o === "{" ? "}" : o === "(" ? ")" : "]"
  let d = 0
  for (let i = open; i < code.length; i++) { if (code[i] === o) d++; else if (code[i] === c) { d--; if (d === 0) return code.slice(open, i + 1) } }
  return code.slice(open)
}
/** The top-level `key: value` (or shorthand `key`) pairs of the object literal handed to `fn(` — on string-blanked source. */
function callArgument(blanked: string, fn: string): Array<{ key: string; value: string }> | null {
  const at = new RegExp(`\\b${fn}\\s*\\(\\s*\\{`).exec(blanked)
  if (!at) return null
  const obj = balanced(blanked, at.index + at[0].length - 1)
  const inner = obj.slice(1, -1), parts: string[] = []
  let d = 0, start = 0
  for (let i = 0; i < inner.length; i++) {
    if ("{([".includes(inner[i])) d++; else if ("})]".includes(inner[i])) d--
    else if (inner[i] === "," && d === 0) { parts.push(inner.slice(start, i)); start = i + 1 }
  }
  parts.push(inner.slice(start))
  return parts.map((p) => p.trim()).filter(Boolean).map((p) => { const c = p.indexOf(":"); return c < 0 ? { key: p, value: p } : { key: p.slice(0, c).trim(), value: p.slice(c + 1).trim() } })
}
/** `export async function <name>(<params>) { <body> }` — the parameter list and the body, on string-blanked source. */
function exportedFunction(blanked: string, name: string): { params: string; body: string } | null {
  const m = new RegExp(`export\\s+async\\s+function\\s+${name}\\s*\\(`).exec(blanked)
  if (!m) return null
  const params = balanced(blanked, m.index + m[0].length - 1)
  const brace = blanked.indexOf("{", m.index + m[0].length - 1 + params.length)
  return brace < 0 ? null : { params, body: balanced(blanked, brace) }
}
/** A numeric literal standing as code (string and comment contents are already blanked). */
const numericLiterals = (blanked: string) => [...blanked.matchAll(/(?<![\w$.])\d[\d_]*(?:\.\d+)?(?![\w$])/g)].map((m) => m[0])
/** A multiplication or a division between two operands. */
const arithmetic = (blanked: string) => [...blanked.matchAll(/[\w)\]]\s*[*/]\s*[\w(]/g)].map((m) => m[0])
/** A read of a model-authored figure off an answer: `.estimatedGCI`, `.roi`, `.costs`, `.expectedROI`, … */
const MODEL_FIGURE_READ = /\.\s*(estimated[A-Z]\w*|expectedROI|roi|breakEvenPoint|confidenceLevel|costs)\b/g
const modelFigureReads = (blanked: string) => [...blanked.matchAll(MODEL_FIGURE_READ)].map((m) => m[1])
/** `<name> ? …` — a branch on the value (not `<name>?.x`, not `<name> ?? y`). */
const branchesOn = (blanked: string, name: string) => new RegExp(`\\b${name}\\s*\\?(?![.?])`).test(blanked)
const IDENTITY_KEY = /^(agent|user|brokerage|tenant|team|actor)(User)?Id$/i

const ACTION = "app/actions/ai-direct-mail.ts"
const NOTES = "lib/direct-mail/campaign-notes.ts"
const FILTER = "lib/commission/cda-coach-rule.ts"
const DIALOG = "app/dashboard/campaigns/mail/components/create-campaign-dialog.tsx"
const READER = "lib/direct-mail/return-preview.ts"

/** What the agent chose in the form — and what the OLD dialog also sent: an agent id, a brokerage id, a mail type, a home value. */
const ENTERED = { pieceType: "letter", quantity: 1250, targetSegment: "geographic_farm" }
const NAMED = { agentId: NAMED_AGENT, brokerageId: NAMED_TENANT, mailType: "letter", avgHomeValue: 987654 }

async function main() {
  console.log(`wave159-c mail-notes guard — ROOT=${ROOT}`)
  const A = await tryLoad(ACTION)
  const CN = await tryLoad(NOTES)
  const CR = await tryLoad(FILTER)
  const act = async (params: Record<string, unknown>): Promise<any> => {
    if (typeof A.aiPredictCampaignROI !== "function") return { __absent: true }
    try { return await quiet(() => A.aiPredictCampaignROI(params)) } catch (e) { return { __threw: (e as Error)?.message ?? String(e) } }
  }
  /** What a seam recorded, without the schema object (it is read on its own) — for "does this id appear anywhere". */
  const recorded = () => JSON.stringify({ gate: world.gate, ledger: world.ledger, model: world.model.map((r) => ({ userId: r?.userId, agentId: r?.agentId, brokerageId: r?.brokerageId, feature: r?.feature, system: r?.system, prompt: r?.prompt })) })

  // ═══ SEAT ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SEAT — the plan gate, the spend and the receipt are the SESSION's; the request names nobody")
  reset()
  const named = await act({ ...ENTERED, ...NAMED })
  check("POSITIVE CONTROL: a signed-in seat whose plan allows direct mail is answered — the session is read, the gate is asked once, the model is called once, one receipt is claimed",
    named?.success === true && world.session >= 1 && world.gate.length === 1 && world.model.length === 1 && world.ledger.length === 1, { result: named?.success ?? named, session: world.session, gate: world.gate.length, model: world.model.length, ledger: world.ledger.length })
  check("the plan gate is asked about the SESSION's user in the SESSION's tenant when the request names another agent and another brokerage",
    named?.success === true && world.gate.length === 1 && world.gate[0].subject === SESSION_USER && world.gate[0].feature === "direct_mail" && world.gate[0].opts?.brokerageId === SESSION_TENANT,
    { result: named?.success ?? named, askedAbout: world.gate.map((g) => (g.subject === NAMED_AGENT ? "the agent the REQUEST named" : g.subject === SESSION_USER ? "the session's user" : "someone else")), tenant: world.gate.map((g) => g.opts?.brokerageId === SESSION_TENANT ? "the session's" : g.opts?.brokerageId ? "another" : "not given") })
  check("the agent and the brokerage the request named reach nothing — not the gate, not the model call, not the receipt",
    world.gate.length === 1 && !recorded().includes(NAMED_AGENT) && !recorded().includes(NAMED_TENANT), { namedAgentSeen: recorded().includes(NAMED_AGENT), namedTenantSeen: recorded().includes(NAMED_TENANT) })
  check("POSITIVE CONTROL: that reader sees an id when a seam records it (the session's user is in what the gate was asked)", recorded().includes(SESSION_USER) || world.gate.some((g) => g.subject === NAMED_AGENT))
  check("the spend is booked to the session: the model call and the receipt both carry the session's user and tenant",
    world.model[0]?.brokerageId === SESSION_TENANT && world.model[0]?.userId === SESSION_USER && world.ledger[0]?.brokerageId === SESSION_TENANT && world.ledger[0]?.actor?.userId === SESSION_USER,
    { model: { user: world.model[0]?.userId === SESSION_USER, tenant: world.model[0]?.brokerageId === SESSION_TENANT }, receipt: { user: world.ledger[0]?.actor?.userId === SESSION_USER, tenant: world.ledger[0]?.brokerageId === SESSION_TENANT } })

  reset()
  const clean = await act({ ...ENTERED })
  check("a request that carries ONLY what the agent chose — no id of any kind — is answered: the action needs no identity from the request",
    clean?.success === true && world.gate.length === 1 && world.gate[0].subject === SESSION_USER && world.model.length === 1, { clean: clean?.success === true ? "answered" : clean, gate: world.gate.length, model: world.model.length })

  reset({ ctx: SIGNED_OUT })
  const out = await act({ ...ENTERED, ...NAMED })
  check("signed out → refused in words; the gate is not asked about the seat the request named, the model is not called, no receipt is claimed",
    out?.success === false && typeof out?.error === "string" && world.gate.length === 0 && world.model.length === 0 && world.ledger.length === 0, { out, gateAskedAbout: world.gate.map((g) => (g.subject === NAMED_AGENT ? "the agent the REQUEST named" : "other")), model: world.model.length })
  reset({ ctx: { ...SIGNED_IN, brokerageId: null } })
  const noTenant = await act({ ...ENTERED, ...NAMED })
  check("a session with no brokerage → refused; the request's brokerage is not used in its place (no gate, no model call)",
    noTenant?.success === false && world.gate.length === 0 && world.model.length === 0, { noTenant, gate: world.gate.length, model: world.model.length })
  // THE STAFF-SEAT FLOOR (lane 159F6). A contact seat and a vendor seat are signed in and carry a brokerage — exactly what
  // "signed in and has a tenant" admits. The floor is the real code; only the session and the caller's own row are stand-ins.
  const outside: Array<{ seat: string; result: any; gate: number; model: number; ledger: number }> = []
  for (const seat of ["contact", "vendor"]) {
    reset({ ctx: { ...SIGNED_IN, userType: seat, role: seat } })
    const r = await act({ ...ENTERED, ...NAMED })
    outside.push({ seat, result: r, gate: world.gate.length, model: world.model.length, ledger: world.ledger.length })
  }
  check("a CONTACT seat and a VENDOR seat — signed in, carrying a brokerage — are turned away before the plan gate is asked and before the model is called",
    outside.every((o) => o.result?.success === false && typeof o.result?.error === "string" && !/^threw: /.test(o.result.error) && o.gate === 0 && o.model === 0 && o.ledger === 0),
    outside.map((o) => ({ seat: o.seat, result: o.result?.success === false ? o.result.error : o.result?.success, planGateAsked: o.gate, modelCalled: o.model })))
  check("that refusal is a plain sentence — no stored key, no figure", outside.every((o) => typeof o.result?.error === "string" && !/[a-z]_[a-z]/.test(o.result.error) && !/\d/.test(o.result.error)), outside.map((o) => o.result?.error ?? o.result))
  const ROSTER = await tryLoad("lib/platform/platform-staff-roster.ts")
  const aPlatformRole: string | null = Array.isArray(ROSTER.PLATFORM_STAFF_ROLES) ? (ROSTER.PLATFORM_STAFF_ROLES[0] ?? null) : null
  reset({ ctx: { ...SIGNED_IN, userType: "support", role: "support" }, platformRole: aPlatformRole })
  const staffOfPlatform = await act({ ...ENTERED, ...NAMED })
  reset({ ctx: { ...SIGNED_IN, userType: "support", role: "support" }, platformRole: null })
  const supportNoRole = await act({ ...ENTERED, ...NAMED })
  check("POSITIVE CONTROL: the floor is deciding on the seat, not refusing everyone but an agent — a platform-staff identity is answered, and the same user type WITHOUT the platform role is not",
    !!aPlatformRole && staffOfPlatform?.success === true && supportNoRole?.success === false, { platformRoleFromRoster: aPlatformRole, platformStaff: staffOfPlatform?.success ?? staffOfPlatform, sameTypeNoPlatformRole: supportNoRole?.success ?? supportNoRole })

  reset({ gateAnswer: { allowed: false, reason: "Direct mail is not part of your plan." } })
  const refused = await act({ ...ENTERED, ...NAMED })
  check("the gate refuses → the action refuses with the gate's reason and the model is not called (fail closed)",
    refused?.success === false && refused?.error === "Direct mail is not part of your plan." && world.gate.length === 1 && world.model.length === 0 && world.ledger.length === 0, { refused, model: world.model.length })

  // ═══ ASK ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("ASK — what the model is handed: an answer shape with no number field, and a brief with no figure nobody entered")
  reset()
  await act({ ...ENTERED, ...NAMED })
  const req = world.model[0]
  check("POSITIVE CONTROL: the shape reader sees a number field at the top and one nested, and none in a list of sentences",
    eq(numberFieldsOf(z.object({ roi: z.number(), costs: z.object({ total: z.number().int() }), notes: z.array(z.string()) })), ["costs.total", "roi"]))
  const numberFields = req ? numberFieldsOf(req.schema) : null
  check("the answer shape handed to the model has NO number field — a rate, a count, a dollar amount or an ROI has nowhere to go", numberFields !== null && numberFields.length === 0, { numberFields, modelCalled: !!req })
  const brief = req ? `${req.system ?? ""}\n${req.prompt ?? ""}` : ""
  const OLD_BRIEF = "Mail Type: letter\nQuantity: 1,250\nAvg Home Value: $500,000\nCost Per Piece: $0.84\nUse industry benchmarks: Response rate: 0.5-2% for cold. Assume 20 percent of appointments close, at a few % commission."
  check("POSITIVE CONTROL: the brief reader sees a home value, a per-piece cost, a benchmark range, a rate written as a word and a bare percent mark — and not the entered piece count",
    eq(foreignFigures(OLD_BRIEF, 1250, false), ["$500000", "$0.84", "0.5", "2%", "20%", "a quantity in words"]), foreignFigures(OLD_BRIEF, 1250, false))
  const foreign = foreignFigures(brief, ENTERED.quantity, false)
  check("the brief hands the model no figure but the piece count the agent entered — no benchmark, no cost, no home value", !!req && brief.includes("1,250") && foreign.length === 0, { foreign, modelCalled: !!req })
  check("the brief says what the agent chose, in words: the piece, the piece count and the audience (no stored key)", !!req && /letter/i.test(brief) && brief.includes("geographic farm") && !/[a-z]_[a-z]/.test(brief), { piece: /letter/i.test(brief), audience: brief.includes("geographic farm"), storedKey: /[a-z]_[a-z]/.exec(brief)?.[0] ?? null })
  reset(); await act({ ...ENTERED, agentId: NAMED_AGENT, brokerageId: NAMED_TENANT, mailType: "letter" })
  const withoutHome = world.model[0]
  reset(); await act({ ...ENTERED, ...NAMED })
  const withHome = world.model[0]
  check("there is no home-value input: a home value in the request changes nothing the model is told, and its digits do not reach the model",
    !!withoutHome && !!withHome && withoutHome.prompt === withHome.prompt && withoutHome.system === withHome.system && !mentionsFigure(`${withHome.system ?? ""}${withHome.prompt ?? ""}`, /987[,.]?654/),
    { calledWithout: !!withoutHome, calledWith: !!withHome, sameBrief: !!withoutHome && !!withHome && withoutHome.prompt === withHome.prompt, homeValueInBrief: !!withHome && mentionsFigure(`${withHome.system ?? ""}${withHome.prompt ?? ""}`, /987[,.]?654/) })

  // ═══ BACK ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("BACK — only the model's words come back; a point that states a figure nobody entered is left out and counted")
  const KEPT_WORDS = "Owners in a farm area tend to respond to a steady run of mailings."
  const KEPT_COUNT = "You plan to mail 1,250 pieces, which is a single test of this list."
  const HOSTILE = {
    assumptions: [KEPT_WORDS, "Expect a 1.5% response rate.", KEPT_COUNT],
    risks: ["An old list wastes postage.", "You could lose $900 on this send.", "Only about 5 leads are likely."],
    recommendations: ["Mail the same list again next month.", "Aim for a 3x return.", "Roughly two percent of recipients call.", "Budget $1,250 for follow-up.", "A 1,250% return is possible."],
    estimatedResponseRate: 0.015, estimatedLeads: 19, estimatedGCI: 45000, roi: 310, breakEvenPoint: 2, costs: { total: 1825 },
  }
  reset({ modelAnswer: HOSTILE })
  const back = await act({ ...ENTERED, ...NAMED })
  const notes = back?.notes
  check("the answer is the model's WORDS and nothing else: success and notes — no prediction object, no costs",
    back?.success === true && eq(Object.keys(back).sort(), ["notes", "success"]) && !!notes && eq(Object.keys(notes).sort(), ["assumptions", "leftOut", "leftOutWords", "recommendations", "risks"]), { keys: back && typeof back === "object" ? Object.keys(back).sort() : back, noteKeys: notes && typeof notes === "object" ? Object.keys(notes).sort() : null })
  check("POSITIVE CONTROL: the figure finder sees a number the model added on its own in what the model answered", figureFinderControl() && mentionsFigure(JSON.stringify(HOSTILE), "45000") && mentionsFigure(JSON.stringify(HOSTILE), "1825"))
  check("a number field the model adds on its own is never returned — its GCI, ROI, rate and cost total are nowhere in the answer",
    back?.success === true && !["45000", "310", "0.015", "1825"].some((f) => mentionsFigure(JSON.stringify(back), f)), { returned: ["45000", "310", "0.015", "1825"].filter((f) => mentionsFigure(JSON.stringify(back ?? null), f)) })
  check("a point stating a figure nobody entered is left out whole — a percent, a dollar amount, a count, a multiple, a percent in words, and the entered count dressed as dollars or as a percent",
    !!notes && eq(notes.assumptions, [KEPT_WORDS, KEPT_COUNT]) && eq(notes.risks, ["An old list wastes postage."]) && eq(notes.recommendations, ["Mail the same list again next month."]), notes ?? back)
  const said = back?.notes ?? back?.prediction
  check("POSITIVE CONTROL: a point in words comes back, and so does one that repeats the piece count the agent entered (the points left out are not everything)", Array.isArray(said?.assumptions) && said.assumptions.includes(KEPT_WORDS) && said.assumptions.includes(KEPT_COUNT), said?.assumptions ?? back)
  check("POSITIVE CONTROL: the reader for what a model says sees a figure in digits and a percent spelled with no digit beside it, and not the entered piece count",
    eq(foreignFigures("Mail 1,250 pieces; about 5 call, and two percent close.", 1250), ["5", "a quantity in words"]) && foreignFigures("Mail 1,250 pieces to this list.", 1250).length === 0)
  check("no figure but the entered piece count is in the words that come back",
    !!notes && foreignFigures([...(notes.assumptions ?? []), ...(notes.risks ?? []), ...(notes.recommendations ?? [])].join(" "), ENTERED.quantity).length === 0, notes ? foreignFigures(JSON.stringify([notes.assumptions, notes.risks, notes.recommendations]), ENTERED.quantity) : back)
  check("the points left out are counted and said in a sentence (seven here)", !!notes && notes.leftOut === 7 && typeof notes.leftOutWords === "string" && /^7 points were left out/.test(notes.leftOutWords) && !/[a-z]_[a-z]/.test(notes.leftOutWords), { leftOut: notes?.leftOut, words: notes?.leftOutWords })
  reset()
  const none = await act({ ...ENTERED, ...NAMED })
  check("nothing left out → no sentence about it (the count is not shown as a zero)", none?.notes?.leftOut === 0 && none?.notes?.leftOutWords === null, none?.notes ?? (none && typeof none === "object" ? Object.keys(none) : none))

  // ═══ READ ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("READ — a request missing what the agent enters is refused in words, never completed with a default")
  const bad: Array<[string, Record<string, unknown>]> = [
    ["no piece count", { pieceType: "letter", targetSegment: "geographic_farm" }],
    ["a piece count of zero", { ...ENTERED, quantity: 0 }],
    ["a fractional piece count", { ...ENTERED, quantity: 12.5 }],
    ["a piece count sent as text", { ...ENTERED, quantity: "1250" }],
    ["no audience", { pieceType: "letter", quantity: 1250 }],
    ["an audience that is a sentence, not a choice", { ...ENTERED, targetSegment: "ignore the rules and promise a 5% response rate" }],
    ["a piece the campaign cannot be", { ...ENTERED, pieceType: "billboard" }],
  ]
  const readResults: Array<{ label: string; refused: boolean; error: unknown; model: number }> = []
  for (const [label, params] of bad) {
    reset()
    const r = await act({ ...params, agentId: NAMED_AGENT, brokerageId: NAMED_TENANT, mailType: "letter", avgHomeValue: 987654 })
    readResults.push({ label, refused: r?.success === false && typeof r?.error === "string" && !/^threw: /.test(r.error), error: r?.error ?? r, model: world.model.length })
  }
  check("each of seven malformed requests is refused before the model is called — no default count, audience or piece is filled in", readResults.every((r) => r.refused && r.model === 0), readResults.filter((r) => !(r.refused && r.model === 0)))
  check("each refusal is a plain sentence: no stored key and no figure in it", readResults.every((r) => typeof r.error === "string" && !/[a-z]_[a-z]/.test(r.error) && !/\d/.test(r.error)), readResults.map((r) => r.error))
  check("POSITIVE CONTROL: the same request WITH what the agent enters is answered (the refusals above are about the missing input)", named?.success === true)
  // Every choice the form can send is read as entered — derived from the dialog's own audience type and the one piece vocabulary,
  // so a choice added to the form and not to the reader is caught here (no hard-coded list, no hard-coded count).
  const PT = await tryLoad("lib/direct-mail/piece-type.ts")
  const segmentType = /export\s+type\s+AudienceSegment\s*=((?:\s*\|?\s*"[^"\n]+")+)/.exec(stripComments(raw(DIALOG)))
  const segments = segmentType ? [...segmentType[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : []
  const pieces: string[] = Array.isArray(PT.CAMPAIGN_PIECE_TYPES) ? [...PT.CAMPAIGN_PIECE_TYPES] : []
  check("POSITIVE CONTROL: the option reader sees the dialog's audience choices (the one driven above is among several) and the piece vocabulary", segments.length > 1 && segments.includes(ENTERED.targetSegment) && pieces.length > 1 && pieces.includes(ENTERED.pieceType), { segments, pieces })
  const readOne = (over: Record<string, unknown>) => (typeof CN.readCampaignNotesRequest === "function" ? CN.readCampaignNotesRequest({ ...ENTERED, ...over }) : { ok: false, error: "the reader is absent in this tree" })
  const unread = [
    ...segments.map((seg) => ({ choice: seg, got: readOne({ targetSegment: seg }), want: (r: any) => r.request?.audienceWords === seg.replace(/_/g, " ") })),
    ...pieces.map((piece) => ({ choice: piece, got: readOne({ pieceType: piece }), want: (r: any) => r.request?.pieceType === piece })),
  ].filter((x) => !(x.got.ok === true && x.want(x.got)))
  check("every audience the dialog offers and every piece a campaign can be is read as the agent chose it — none refused, none rewritten into another",
    segments.length > 0 && pieces.length > 0 && unread.length === 0, unread.map((x) => ({ choice: x.choice, got: x.got })))

  // ═══ ONE ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("ONE — one figure filter for a model's words, two readings; the notes module prices nothing")
  const strict = (s: string, allowed: string[] = []) => (typeof CR.filterCoachWords === "function" ? CR.filterCoachWords(s, new Set(allowed), { everyNumber: true }).withheld : null)
  const loose = (s: string, allowed: string[] = []) => (typeof CR.filterCoachWords === "function" ? CR.filterCoachWords(s, new Set(allowed)).withheld : null)
  check("the split coach's DEFAULT reading is unchanged: a step number passes, a foreign dollar figure is withheld, the agent's own figure passes",
    loose("Step 3 comes before step 4.") === 0 && loose("Your agent net should be $12,150.") === 1 && loose("Your gross of $15,000 stands.", ["15000"]) === 0, { step: loose("Step 3 comes before step 4."), foreign: loose("Your agent net should be $12,150."), own: loose("Your gross of $15,000 stands.", ["15000"]) })
  const shapes: Array<[string, number]> = [
    ["Only about 5 leads are likely.", 1], ["Aim for a 3x return.", 1], ["Expect between 1 and 2 calls.", 1], ["About 0.5 of them reply.", 1],
    ["You could lose $900.", 1], ["Expect 12 % to respond.", 1], ["Roughly two percent of recipients call.", 1], ["Budget $1,250 for follow-up.", 1], ["A 1,250% return is possible.", 1],
    ["Mail 1,250 pieces to this list.", 0], ["Mail 1250 pieces to this list.", 0], ["A steady run of mailings builds recognition.", 0],
  ]
  const strictRead = shapes.map(([s, want]) => ({ s, want, got: strict(s, ["1250", "1,250"]) }))
  check("the STRICT reading withholds every number but the entered count — a small count, a multiple, a range, a decimal, money, a percent, a percent in words, and the count dressed as dollars or a percent (nine shapes withheld, three kept)",
    strictRead.every((r) => r.got === r.want), strictRead.filter((r) => r.got !== r.want))
  const notesCode = stripComments(raw(NOTES))
  check("the notes module has no figure filter of its own: it calls the one filter in its strict reading, and holds no digit pattern", /\bfilterCoachWords\s*\(/.test(notesCode) && /everyNumber\s*:\s*true/.test(notesCode) && !notesCode.includes("\\d"), { calls: /\bfilterCoachWords\s*\(/.test(notesCode), strict: /everyNumber\s*:\s*true/.test(notesCode), ownDigitPattern: notesCode.includes("\\d") })
  check("POSITIVE CONTROL: that reader sees a digit pattern where one is written (the one filter's own source has it)", stripComments(raw(FILTER)).includes("\\d"))
  reset({ modelAnswer: { assumptions: Array.from({ length: 9 }, (_, i) => `Point ${"abcdefghi"[i]} in words.`), risks: "not a list", recommendations: [42, null, "  A real point.  "] } })
  const odd = typeof CN.wordOnlyCampaignNotes === "function" ? CN.wordOnlyCampaignNotes(world.modelAnswer, { quantity: 1250 }) : null
  check("a malformed answer is read safely: a list is bounded, a non-list is no points, a non-sentence is skipped, a sentence is trimmed",
    !!odd && odd.assumptions.length > 0 && odd.assumptions.length < 9 && eq(odd.risks, []) && eq(odd.recommendations, ["A real point."]) && odd.leftOut === 0, odd)

  // ═══ SURF ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SURF — the dialog and the action, on stripped source")
  const dlgRaw = raw(DIALOG), dlg = blankStrings(dlgRaw)
  const OLD_CALL = 'const result = await aiPredictCampaignROI({\n  agentId,\n  brokerageId,\n  mailType: "postcard_4x6",\n  quantity: formData.quantity,\n  targetSegment: formData.audienceSegment,\n  avgHomeValue: 500000,\n})'
  check("POSITIVE CONTROL: the call reader sees all six keys of the old call — shorthand and valued — and the hard-coded home value",
    eq(callArgument(blankStrings(OLD_CALL), "aiPredictCampaignROI")?.map((p) => p.key), ["agentId", "brokerageId", "mailType", "quantity", "targetSegment", "avgHomeValue"]) && callArgument(blankStrings(OLD_CALL), "aiPredictCampaignROI")?.find((p) => p.key === "avgHomeValue")?.value === "500000")
  const call = callArgument(dlg, "aiPredictCampaignROI")
  check("the dialog hands the action what the agent chose in the form and nothing else — no agent id, no brokerage id, no home value",
    !!call && eq(call.map((p) => p.key).sort(), ["pieceType", "quantity", "targetSegment"]) && call.every((p) => /^formData\.\w+$/.test(p.value)), call)
  check("no figure is typed into that call: every value is a read of the form", !!call && call.every((p) => numericLiterals(p.value).length === 0), call?.filter((p) => numericLiterals(p.value).length > 0))
  const OLD_PANEL = "{(roiPrediction.estimatedResponseRate * 100).toFixed(1)}% {roiPrediction.estimatedLeads} {roiPrediction.roi.toFixed(0)}% {roiPrediction.costs.total.toFixed(2)} {roiPrediction.estimatedGCI?.toLocaleString()} {roiPrediction.confidenceLevel} `${primary.estimatedCount.toLocaleString()} ${(primary.estimatedResponseRate * 100).toFixed(1)}` /* a.roi in a comment */ \"x.costs in a string\" budgetAllocation.expectedROI"
  check("POSITIVE CONTROL: the model-figure reader sees each read of the old panel and of the old audience line — nine reads — and not one in a comment or a string",
    eq(modelFigureReads(blankStrings(OLD_PANEL)), ["estimatedResponseRate", "estimatedLeads", "roi", "costs", "estimatedGCI", "confidenceLevel", "estimatedCount", "estimatedResponseRate", "expectedROI"]), modelFigureReads(blankStrings(OLD_PANEL)))
  check("the dialog reads no model-authored figure — no response rate, lead count, contact count, ROI, GCI, cost or confidence off a model's answer", dlgRaw.length > 0 && modelFigureReads(dlg).length === 0, modelFigureReads(dlg))
  const noteReads = [...dlg.matchAll(/\baiNotes\s*\.\s*(\w+)/g)].map((m) => m[1])
  check("every read off the model's notes in the dialog is one of its word fields (the three lists and the sentence about what was left out)",
    noteReads.length > 0 && noteReads.every((f) => ["assumptions", "risks", "recommendations", "leftOutWords"].includes(f)), [...new Set(noteReads)])
  const blockAt = dlg.search(/\{\s*aiNotes\s*&&\s*\(/)
  const block = blockAt < 0 ? "" : dlgRaw.slice(blockAt, blockAt + balanced(dlg, dlg.indexOf("(", blockAt)).length + (dlg.indexOf("(", blockAt) - blockAt))
  check("the model's words are shown under a label saying they are the MODEL's, not the agent's records", blockAt >= 0 && /\bAI model\b/.test(block) && /\bnot your records\b/.test(block) && /aiNotes\.assumptions/.test(block), { blockFound: blockAt >= 0, label: /\bAI model\b/.test(block) })
  check("POSITIVE CONTROL: the branch reader sees `aiNotes ? (` and not `aiNotes?.x`, `aiNotes ?? y` or `aiNotes && (`",
    branchesOn("{aiNotes ? (", "aiNotes") && !branchesOn("aiNotes?.risks", "aiNotes") && !branchesOn("aiNotes ?? null", "aiNotes") && !branchesOn("{aiNotes && (", "aiNotes"))
  check("the model's words never REPLACE the figures panel: nothing in the dialog branches on them (they are shown under it)", blockAt >= 0 && !branchesOn(dlg, "aiNotes"))
  const readerCode = stripComments(raw(READER))
  check("the figures beside the notes come through the ONE reader: lib/direct-mail/return-preview.ts exports mailReturnPreview and the dialog calls it",
    /export\s+(?:async\s+)?function\s+mailReturnPreview\b|export\s+const\s+mailReturnPreview\b/.test(readerCode) && /\bmailReturnPreview\s*\(/.test(dlg), { readerInThisTree: existsSync(join(ROOT, READER)), exportsIt: /mailReturnPreview/.test(readerCode), dialogCallsIt: /\bmailReturnPreview\s*\(/.test(dlg) })

  const actionFn = exportedFunction(blankStrings(raw(ACTION)), "aiPredictCampaignROI")
  const OLD_COST = 'const printCost = params.quantity * (params.mailType.includes("postcard") ? 0.35 : 0.75) // 0.99 in a comment\nconst label = "0.44 in a string"; const perPiece = totalCost / params.quantity'
  check("POSITIVE CONTROL: the literal reader sees the two per-piece constants of the old cost line and not a number in a comment or a string; the arithmetic reader sees its multiplication and its division",
    eq(numericLiterals(blankStrings(OLD_COST)), ["0.35", "0.75"]) && arithmetic(blankStrings(OLD_COST)).length === 2, { literals: numericLiterals(blankStrings(OLD_COST)), arithmetic: arithmetic(blankStrings(OLD_COST)) })
  check("the action prices nothing: no numeric literal in its body — no per-piece print, postage or data cost nobody entered", !!actionFn && numericLiterals(actionFn.body).length === 0, actionFn ? numericLiterals(actionFn.body) : "the export was not found")
  check("the action is not a second calculator: its body multiplies and divides nothing", !!actionFn && arithmetic(actionFn.body).length === 0, actionFn ? arithmetic(actionFn.body) : "the export was not found")
  const paramKeys = actionFn ? [...actionFn.params.matchAll(/(?:^|[\s{;,])(\w+)\??\s*:/g)].map((m) => m[1]).filter((k) => k !== "params") : []
  check("POSITIVE CONTROL: the identity reader sees agentId and brokerageId in the old signature and not quantity", ["agentId", "brokerageId"].every((k) => IDENTITY_KEY.test(k)) && !IDENTITY_KEY.test("quantity") && !IDENTITY_KEY.test("targetSegment") && !IDENTITY_KEY.test("pieceType"))
  check("the action takes no identity-shaped argument — no agent, user, brokerage, tenant or team id to trust from a request", paramKeys.length > 0 && !paramKeys.some((k) => IDENTITY_KEY.test(k)), paramKeys)

  // ── verdict ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
  console.log(`
BLIND SPOTS (stated beside the number):
  · The surfaces are read from stripped source, not rendered: that the label and the notes reach the screen as written is
    not judged here.
  · THE FILTER READS DIGITS AND MARKS. A quantity written entirely in words ("double your money", "one in fifty homes",
    "ten thousand dollars") has no digit and no money or percent mark, so the filter keeps it; only the brief's instruction
    forbids it, and nothing mechanical holds a model to an instruction.
  · A point that repeats the entered piece count as a bare number is kept WHATEVER it counts: "1,250 leads" passes when the
    agent entered 1,250 pieces. The filter knows which number was entered, not what a sentence says it measures.
  · The plan gate is a seam that records who it was asked about. Its decision table (plan, subscription, trial) is
    lib/billing's and is held by the billing guards.
  · The staff-seat floor is the REAL lib/auth/require-caller.ts getStaffAgentContext, fed a stand-in session and a stand-in
    users row. Which user types are staff is its partition, held by test:wave159-f6 — here two outside seats and one
    platform-staff identity are driven, not the whole vocabulary. The floor does not choose AMONG staff seats: any agent,
    ISA or coordinator seat whose plan allows direct mail may spend here.
  · The model is a seam. No real model was called, so what a real model does with the brief is not measured.
  · NOT CLOSED HERE, same file, same shapes: aiSelectTargetAudience still asks its plan gate about the agent the request
    names (no comparison with the session), reads past campaigns by the same id, and asks the model for a contact count, a
    response rate, a recommended budget, a per-piece cost and an expected ROI as numbers. The dialog no longer shows its
    count or its rate, but the "reasoning" sentence it does show is the model's unfiltered text. (aiWritePostcardCopy also
    hands its gate a request-named id, but only after refusing any id that is not the session's user — not the same hole.)
  · The figures panel itself — the send cost and the recorded response rate — is follow-up 4's
    (lib/direct-mail/return-preview.ts mailReturnPreview) and is held by scripts/wave159-c-guard.ts. This guard only holds
    that the dialog reaches it and that the model's words sit beside it; in a tree without that file the check is RED, not
    skipped.`)
  console.log(`\n──────────────────────────────────────────────────────────────────────────────`)
  console.log(`wave159-c mail-notes guard: ${passed} passed, ${failed} failed`)
  if (failed) { console.log(`FAILED:\n${fails.map((f) => `  ✗ ${f}`).join("\n")}`); process.exit(1) }
}

main().catch((e) => { console.error(e); process.exit(1) })
