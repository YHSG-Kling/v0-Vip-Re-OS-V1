#!/usr/bin/env tsx
/**
 * scripts/wave159-yj-guard.ts (npm run test:wave159-yj) — WAVE 159 · ROUND QZ · PASS 11 · FIX LANE YJ.
 *
 *   D  NO ASSIGNED AGENT  a portal message from a contact with no agent reaches the lead desk of that contact's own tenant, the
 *                         client is told so in the brokerage's name, and with no desk seat it is never reported as sent.
 *   N  AGENT NOTES        a proposal written for the agent never reaches the client on approval; a draft written for the client
 *                         still does. The producers say which theirs is.
 *   R  REGISTRATION       the guard chain runs this guard exactly once.
 *
 * Red at base:  W159YJ_ROOT=<an export of 4f3d663a6> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-yj-guard.ts
 * Harness: scripts/wave159-yh-guard.ts's (a fake database that honours filters; here also inserts and updates). Writes nothing real.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159YJ_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

type Row = Record<string, any>
function fakeDb(tables: Record<string, Row[]>) {
  let n = 0
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = []
    let single = false, op: "read" | "insert" | "update" = "read", payload: any = null
    const run = () => {
      const t = (tables[table] ??= [])
      let rows: Row[]
      if (op === "insert") { rows = (Array.isArray(payload) ? payload : [payload]).map((r) => ({ id: `${table}-${++n}`, ...r })); t.push(...rows) }
      else { rows = t.filter((r) => filters.every((f) => f(r))); if (op === "update") rows.forEach((r) => Object.assign(r, payload)) }
      return { data: single ? rows[0] ?? null : rows, error: null, count: rows.length }
    }
    const b: any = new Proxy({}, {
      get: (_t, k: string) => {
        if (k === "then") return (res: any, rej: any) => Promise.resolve(run()).then(res, rej)
        if (k === "insert") return (p: any) => { op = "insert"; payload = p; return b }
        if (k === "update") return (p: any) => { op = "update"; payload = p; return b }
        if (k === "eq") return (c: string, v: unknown) => { filters.push((r) => r[c] === v); return b }
        if (k === "in") return (c: string, v: unknown[]) => { filters.push((r) => v.includes(r[c])); return b }
        if (k === "is") return (c: string, v: unknown) => { filters.push((r) => (r[c] ?? null) === v); return b }
        if (k === "maybeSingle" || k === "single") return () => { single = true; return Promise.resolve(run()) }
        return () => b
      },
    })
    return b
  }
  return { from, tables, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: { id: "client-user" } }, error: null }) } }
}

const G = globalThis as any
G.__YJ = { db: fakeDb({}), act: {} as Record<string, any>, sms: [] as any[] }
const S = "globalThis.__YJ"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db }`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/kernel/agent-identity": "export async function resolveAgentId(){ return null }",
  "@/lib/portal/require-contact-access": "export async function requireContactAccess(){ return { ok: true, isContactSelf: true, brokerageId: 'b1', userId: 'client-user' } }; export const CONTACT_SCOPE_STAFF_USER_TYPES = new Set()",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/kernel/emit": "export async function emitKernelEvent(){}",
  "@/lib/kernel/events": "export const KernelEvent = new Proxy({}, { get: (_t, k) => k })",
  "@/lib/kernel/action-ledger": "export async function ledgerSessionAction(_c, run){ return run() }; export function resultFamily(r){ return r }; export async function withActionLedger(_c, run){ return run() }",
  "@/lib/kernel/ai-copy": "export async function loadContactPersona(){ return { audience: 'seller' } }; export async function generatePersonaCopy(_a, f){ return { subject: null, body: f.body } }",
  "@/lib/intelligence/mobile-approval-queue": `export async function resolveResponsibleAgentUserId(_c, m){ return m.recipient_contact_id === "c-agented" ? "agent-user" : null }`,
  "@/lib/providers/dispatch": `export async function dispatchSms(a){ ${S}.sms.push(a); return { success: true } }; export async function dispatchEmail(){ return { success: true } }`,
  "@/lib/compliance/contact-channel-gate": "export function canDispatchToContact(){ return { allowed: true } }; export function honorsChannelPreference(){ return { allowed: true } }; export const CONTACT_CONSENT_COLUMNS = 'x'; export const CONTACT_PREFERENCE_COLUMN = 'preferred_channel'",
  "@/lib/kernel/compliance/require-contact-consent": "export async function phoneConsentEvidenceFor(){ return null }",
}
const actionStub = (file: URL): string => {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async (...a) => { const f = ${S}.act[${JSON.stringify(n)}]; return f ? f(...a) : { success: false, error: "guard stub" } }`).join("\n") || "export {}"
}
const aliasPath = (rel: string): string | null => {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const parent = String(ctx?.parentURL ?? "")
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? pathToFileURL(aliasPath(spec.slice(2)) ?? join(ROOT, spec.slice(2))).href : spec, ctx)
    const url = String(r.url ?? "")
    if (!parent.startsWith("data:") && url.startsWith(realUrl("app/actions/")) && !url.includes("?drive")) return { url: dataUrl(actionStub(new URL(url))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string, q = ""): Promise<any> => { try { return await import(realUrl(p) + q) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const quiet = async <T>(f: () => Promise<T>): Promise<any> => {
  const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}
  try { return await f() } catch (err) { return { threw: String((err as Error)?.message ?? err).slice(0, 300) } } finally { console.error = e; console.warn = w }
}

const seat = (id: string, brokerage_id: string, user_type: string) => ({ id, brokerage_id, user_type, created_at: "2026-01-01" })
const world = (users: Row[], extra: Record<string, Row[]> = {}) => fakeDb({
  brokerages: [{ id: "b1", name: "Harbor Realty", plan_tier: "brokerage" }, { id: "b2", name: "Other Co" }],
  contacts: [{ id: "c-free", brokerage_id: "b1", agent_id: null, team_id: null }, { id: "c-agented", brokerage_id: "b1", agent_id: "a1", team_id: null, phone: "+15555550100" }],
  users, agents: [{ id: "a1", brokerage_id: "b1", user_id: "agent-user" }], teams: [], team_members: [], notifications: [], client_portal_messages: [], transparency_updates: [], agent_client_messages: [], ...extra,
})
const roster = [seat("u-broker", "b1", "broker"), seat("u-admin", "b1", "admin"), seat("u-co", "b1", "compliance_officer"), seat("u-agent", "b1", "agent"), seat("u-isa", "b1", "isa"), seat("u-other", "b2", "broker")]

async function main() {
  const acts = await load("app/actions/portal-messages.ts", "?drive")
  const send = async (db: any, contactId = "c-free") => { G.__YJ.db = db; return acts.sendPortalMessage ? quiet(() => acts.sendPortalMessage({ contactId, messageBody: "Can you call me about the offer?", direction: "client_to_agent" })) : { threw: acts.__err } }
  const told = (db: any) => (db.tables.notifications as Row[]).map((n) => n.user_id).sort()

  console.log("\n═══ D  A CLIENT WITH NO ASSIGNED AGENT ═══")
  let db = world(roster)
  const ok = await send(db)
  check("D1 the message reaches the desk seats of the contact's own tenant only (no other tenant, compliance officer, agent or AI ISA seat), in the client's words",
    JSON.stringify(told(db)) === JSON.stringify(["u-admin", "u-broker"]) && db.tables.notifications.every((n: Row) => n.brokerage_id === "b1" && n.body === "Can you call me about the offer?" && !n.contact_id), [ok, told(db)])
  check("D2 the client is told it went to the brokerage's team, by name, and no thread row is written in any agent's name",
    ok.success === true && ok.deskDelivered === true && /Harbor Realty team\. Someone will reply/.test(ok.notice ?? "") && db.tables.client_portal_messages.length === 0, ok)
  const none = world([seat("u-co", "b1", "compliance_officer"), seat("u-agent", "b1", "agent"), seat("u-other", "b2", "broker")])
  const nobody = await send(none)
  check("D3 with no desk seat it is not sent: the client is told to call the office, and no one is belled (control: D1 delivered)",
    nobody.success === false && /could not be delivered\. Please call the Harbor Realty office/.test(nobody.error ?? "") && none.tables.notifications.length === 0 && ok.success === true, nobody)
  const teamOnly = world([seat("u-lead", "b1", "team_lead")], { teams: [{ id: "t1", brokerage_id: "b1", team_lead_id: "u-lead", deleted_at: null }] })
  const solo = await send(teamOnly)
  const two = world([seat("u-lead", "b1", "team_lead")], { teams: [{ id: "t1", brokerage_id: "b1", team_lead_id: "u-lead", deleted_at: null }, { id: "t2", brokerage_id: "b1", team_lead_id: "u-else", deleted_at: null }] })
  const other = await send(two)
  check("D4 a team lead is the desk where the team is the tenant, not for an unassigned contact outside their team",
    JSON.stringify(told(teamOnly)) === JSON.stringify(["u-lead"]) && solo.success === true && two.tables.notifications.length === 0 && other.success === false, [solo, other])
  db = world(roster, { client_portal_messages: [] })
  await send(db, "c-agented")
  check("D5 control: a contact WITH an agent still gets a thread row, and the desk is not belled",
    db.tables.client_portal_messages.length === 1 && !db.tables.notifications.some((n: Row) => ["u-broker", "u-admin"].includes(n.user_id)), db.tables.client_portal_messages.length)

  const D = await load("lib/portal/client-action-dispatch.ts")
  const act = async (contactId: string, message: string, type: string, extra: Row = {}) => {
    const sent: any[] = [], proposed: any[] = []
    const w = world(roster)
    G.__YJ.db = w
    G.__YJ.act = { sendPortalMessage: (p: any) => { sent.push(p); return acts.sendPortalMessage(p) }, requestShowing: async () => ({ success: false, errorCode: "bba_required", error: "agreement" }) }
    const r = await quiet(() => D.dispatchClientAction({ brokerageId: "b1", contactId, contactType: type, message, ...extra }, w))
    return { r, sent, rows: w.tables.agent_client_messages as Row[] }
  }
  const freeSeller = await act("c-free", "Please lower my price", "seller")
  const freeBuyer = await act("c-free", "Can I see 44 Birch Lane?", "buyer", { propertyAddress: "44 Birch Lane" })
  check("D6 an unassigned client's request files no proposal to \"your agent\": it reaches the desk and says so",
    [freeSeller, freeBuyer].every((x) => x.rows.length === 0 && x.sent.length === 1 && x.r?.delivered === true && x.r.desk === true && /Harbor Realty team/.test(x.r.spoken)), [freeSeller.r, freeBuyer.r])

  console.log("\n═══ N  AGENT NOTES NEVER REACH THE CLIENT ═══")
  const bba = await act("c-agented", "Can I see 44 Birch Lane?", "buyer", { propertyAddress: "44 Birch Lane" })
  const ask = await act("c-agented", "Please lower my price", "seller")
  check("N1 both client-action notes are written for the agent and filed for the agent (audience \"agent\")",
    bba.rows.length === 1 && ask.rows.length === 1 && bba.rows[0].audience === "agent" && ask.rows[0].audience === "agent", [bba.rows[0]?.audience, ask.rows[0]?.audience])

  const M = await load("lib/agents/agent-client-messages.ts")
  const approve = async (input: Row) => {
    const w = world(roster)
    G.__YJ.db = w; G.__YJ.sms = []; G.__YJ.act = {}
    const p = await quiet(() => M.proposeClientMessage({ brokerageId: "b1", agentKind: "sphere_of_influence", entityType: "contact", entityId: "c-agented", recipientContactId: "c-agented", subject: "s", body: "BODY", channel: "portal", ...input }, w))
    const r = await quiet(() => M.approveClientMessage(p.id, "broker-user", undefined, w))
    return { p, r, portal: w.tables.transparency_updates as Row[], bells: (w.tables.notifications as Row[]).filter((n) => n.type === "approved_draft"), sms: G.__YJ.sms as any[] }
  }
  const note = await approve({ audience: "agent", rationale: "Client portal request: \"x\" — awaiting agent approval" })
  check("N2 approving an agent note writes nothing to the client's portal; the responsible agent gets the note",
    note.r?.status === "sent" && note.portal.length === 0 && note.bells.length === 1 && note.bells[0].user_id === "agent-user", [note.r, note.portal.length, note.bells.map((b: Row) => b.user_id)])
  const smsNote = await approve({ audience: "agent", channel: "sms", rationale: "A risk brief" })
  check("N3 nor by text: an agent note on the sms channel is not sent to the client",
    smsNote.sms.length === 0 && smsNote.bells.length === 1, [smsNote.r, smsNote.sms.length])
  const ready = await approve({ audience: "agent", bodyIsForClient: true, rationale: "ANNIVERSARY EQUITY [2] — brief" })
  const seller = await approve({ audience: "seller", rationale: "update" })
  check("N4 control: the client-facing outcome still reaches the portal (a draft written for the client, and a seller update)",
    ready.r?.status === "sent" && ready.portal.length === 1 && ready.portal[0].contact_id === "c-agented" && seller.portal.length === 1 && ready.bells.length === 0, [ready.r, seller.r])
  const forged = await approve({ audience: "agent", rationale: `model briefing ${M.CLIENT_READY_NOTE ?? ""}` })
  check("N5 the client-ready marker cannot be smuggled in through a rationale", forged.portal.length === 0 && forged.bells.length === 1, forged.r)

  const oldNote = await approve({ audience: "buyer", rationale: "Client portal request: \"x\" — showing blocked, BBA not on file (NAR 2024)" })
  check("N8 an \"agreement needed\" note still waiting from before (filed audience buyer) goes to the agent, not the buyer",
    oldNote.portal.length === 0 && oldNote.bells.length === 1, oldNote.r)
  const declares = (f: string) => /bodyIsForClient:\s*true/.test(code(f))
  check("N6 the producers whose body is written to the client declare it (control: the deal-killer radar's agent heads-up does not)",
    ["lib/kernel/anniversary-equity.ts", "lib/kernel/equity-trigger.ts", "lib/video/memory-video.ts"].every(declares)
    && /milestone update \(no deal details\)\. \$\{[^}]*CLIENT_READY_NOTE\}/.test(code("lib/kernel/referral-appreciation.ts")) && !declares("lib/property-risk/deal-killer-runner.ts") && !declares("lib/kernel/deal-autopsy.ts"))
  check("N7 a team play never folds an agent note into the client's one message", /if \(isNoteForAgent\(p\)\) continue/.test(code("lib/kernel/team-plays.ts")))

  console.log("\n═══ R  REGISTRATION ═══")
  const pkg = JSON.parse(raw("package.json") || "{}")
  const steps = (s: string) => String(pkg.scripts?.guard ?? "").split("&&").filter((x) => x.trim() === `npm run ${s}`).length
  check("R1 the chain runs test:wave159-yj exactly once (control: it sees test:wave159-yh once)",
    pkg.scripts?.["test:wave159-yj"] === "tsx scripts/wave159-yj-guard.ts" && steps("test:wave159-yj") === 1 && steps("test:wave159-yh") === 1)

  console.log(`\n${passed} passed, ${failed} failed · ${failed ? "WAVE159_YJ_FAIL" : "WAVE159_YJ_PASS"}`)
  console.log("BLIND SPOTS: no browser (the portal screens are not rendered); the database, gates, ledger and providers are fakes; N6/N7 read stripped source.")
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
