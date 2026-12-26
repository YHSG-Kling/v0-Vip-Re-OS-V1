#!/usr/bin/env tsx
/**
 * scripts/wave159-yh-guard.ts (npm run test:wave159-yh) — WAVE 159 · ROUND QZ · PASS 11 · FIX LANE YH.
 *
 *   T  TITLE ISSUES  the deal page records title issues as a checked list (kind and party from ONE vocabulary, a short note,
 *                    open/resolved) through the existing update door; the seller sees the seller/property ones; a legacy
 *                    plain-text value is never lost; every reader goes through the one parser; the model sees no note.
 *   C  CLIENT CARD   a client's message from the portal always reaches their agent (the Messages door), or the words say not.
 *   R  REGISTRATION  the guard chain runs this guard exactly once.
 *
 * Red at base:  W159YH_ROOT=<an export of 426f54ad1> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-yh-guard.ts
 * Harness: scripts/wave159-ya-guard.ts's (a fake database that honours filters and the select list). Writes nothing real.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159YH_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

type Row = Record<string, any>
function fakeDb(tables: Record<string, Row[]>, refuse: ReadonlySet<string> = new Set()) {
  const from = (table: string) => {
    const filters: Array<[string, unknown]> = []
    let single = false, sel = ""
    const run = () => {
      if (refuse.has(table) || refuse.has(`${table}.${sel}`)) return { data: null, error: { message: `permission denied for table ${table}`, code: "42501" } }
      const rows = (tables[table] ?? []).filter((r) => filters.every(([c, v]) => (Array.isArray(v) ? v.includes(r[c]) : r[c] === v)))
      return { data: single ? rows[0] ?? null : rows, error: null }
    }
    const b: any = new Proxy({}, {
      get: (_t, k: string) => {
        if (k === "then") return (res: any, rej: any) => Promise.resolve(run()).then(res, rej)
        if (k === "select") return (s?: string) => { sel = s ?? "*"; return b }
        if (k === "eq") return (c: string, v: unknown) => { filters.push([c, v]); return b }
        if (k === "in") return (c: string, v: unknown[]) => { filters.push([c, v]); return b }
        if (k === "maybeSingle" || k === "single") return () => { single = true; return Promise.resolve(run()) }
        return () => b
      },
    })
    return b
  }
  return { from, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: null }, error: null }) } }
}

const G = globalThis as any
G.__YH = { db: fakeDb({}), act: {} as Record<string, any>, written: [] as any[], intent: null }
const S = "globalThis.__YH"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db }`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/identity/get-agent-context": `export async function getAgentContext(){ return { isAuthenticated: true, userId: "u1", brokerageId: "b1", userType: "agent" } }`,
  "@/lib/transactions/role-guard": "export async function decideDealDesk(){ return { allowed: true } }",
  "@/lib/kernel/action-ledger": "export async function ledgerSessionAction(_c, run){ return run() }; export function resultFamily(r){ return r }; export async function withActionLedger(_c, run){ return run() }",
  "@/lib/kernel/ai-copy": "export async function loadContactPersona(){ return { audience: 'seller' } }; export async function generatePersonaCopy(_a, f){ return { subject: null, body: f.body } }",
  "@/lib/agents/agent-client-messages": `export async function proposeClientMessage(i){ return ${S}.act.proposeClientMessage(i) }`,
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
    // the DRIVEN deal door: its service writer records the patch instead of touching a database
    if (spec === "@/lib/application/transactions" && parent.startsWith(realUrl("app/actions/transactions.ts"))) {
      return { url: dataUrl(`export async function updateTitleEscrow(id, u){ ${S}.written.push(u); return { success: true } }; export async function addTitleEscrow(d){ ${S}.written.push(d); return { success: true } }`), shortCircuit: true }
    }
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

const ID = "a0000000-0000-4000-8000-000000000001"
const escrow = (title_issues: string | null) => ({ transaction_title_escrow: [{ id: ID, transaction_id: ID, brokerage_id: "b1", title_issues }] })

async function main() {
  const T = await load("lib/title-portal/constants.ts")
  const acts = await load("app/actions/transactions.ts", "?drive")
  const write = async (stored: string | null, incoming: unknown) => {
    G.__YH.db = fakeDb(escrow(stored)); G.__YH.written = []
    const r = acts.updateTitleEscrow ? await quiet(() => acts.updateTitleEscrow(ID, { title_issues: incoming })) : { threw: acts.__err }
    return { r, value: G.__YH.written[0]?.title_issues as string | undefined, writes: G.__YH.written.length }
  }
  const seller = (v: string | undefined) => T.sellerTitleIssueLabels?.(T.parseTitleIssues(v)).labels as string[] | undefined

  console.log("\n═══ T  TITLE ISSUES ═══")
  const item = { type: "lien", party: "seller", text: "Old contractor lien", status: "open" }
  const ok = await write(null, JSON.stringify([{ ...item, brokerage_id: "other-tenant" }]))
  check("T1 a valid item is stored as JSON and read back through the one parser; a body-supplied tenant is dropped",
    ok.writes === 1 && JSON.stringify(T.parseTitleIssues(ok.value)) === JSON.stringify([item]), ok)
  const sides = await write(null, JSON.stringify([item, { type: "vesting", party: "buyer", status: "open" }, { type: "lender_requirement", party: "lender", status: "open" }, { type: "lien", party: "buyer", status: "open" }, { type: "survey", party: "property", status: "open" }, { type: "other", party: "seller", status: "open" }]))
  check("T2 a seller or property item reaches the seller; a buyer or lender item does not",
    JSON.stringify(seller(sides.value)) === JSON.stringify(["a lien recorded on the home", "the survey", "another title question"]), seller(sides.value) ?? sides)
  const bad = [
    await write(null, JSON.stringify([{ ...item, type: "Liens?" }])), await write(null, JSON.stringify([{ ...item, party: "agent" }])),
    await write(null, JSON.stringify([{ ...item, status: "done" }])), await write(null, JSON.stringify([{ ...item, text: "x".repeat(501) }])),
    await write(null, "Payoff letter outstanding"), await write(JSON.stringify([item]), JSON.stringify([])),
  ]
  check("T3 a bad kind, party, status or long note, free text, or removing a recorded item is refused with a reason and nothing is written (control: T1 wrote)",
    bad.every((b) => b.writes === 0 && b.r?.success === false && typeof b.r.error === "string" && b.r.error.length > 10) && ok.writes === 1, bad.map((b) => [b.writes, b.r?.error]))
  G.__YH.db = fakeDb(escrow(null), new Set(["transaction_title_escrow.title_issues"])); G.__YH.written = []
  const refused = acts.updateTitleEscrow ? await quiet(() => acts.updateTitleEscrow(ID, { title_issues: JSON.stringify([item]) })) : null
  check("T4 a refused read of the record refuses the write", refused?.success === false && G.__YH.written.length === 0, refused)
  const legacy = "Payoff letter outstanding from the seller's lender"
  const parsedLegacy = T.parseTitleIssues(legacy)
  const kept = await write(legacy, JSON.stringify([...parsedLegacy, item]))
  const classified = await write(legacy, JSON.stringify([{ type: "payoff", party: "seller", text: legacy, status: "open" }]))
  const dropped = await write(legacy, "[]")
  check("T5 an old plain-text value survives as an unclassified item, withheld from the seller until classified, and cannot be dropped",
    dropped.writes === 0 && T.parseTitleIssues(kept.value)[0]?.text === legacy && !("type" in T.parseTitleIssues(kept.value)[0]) && JSON.stringify(seller(kept.value)) === JSON.stringify(["a lien recorded on the home"])
    && JSON.stringify(seller(classified.value)) === JSON.stringify(["the payoff of your loan"]), [kept, classified])

  const health = await load("lib/deal-health/health-scorer.ts")
  const titleScore = async (stored: string) => {
    G.__YH.db = fakeDb(escrow(stored))
    const r = await quiet(() => health.calculateDealHealth({ transactionId: ID, brokerageId: "b1" }))
    const flat = JSON.stringify(r)
    return /Title issues[^"]*/.exec(flat)?.[0] ?? (flat.includes("Escrow number not assigned") ? "none" : `no title component: ${flat.slice(0, 300)}`)
  }
  const empty = await titleScore("[]"), resolved = await titleScore(JSON.stringify([{ ...item, status: "resolved" }])), one = await titleScore(JSON.stringify([item]))
  check("T6 the health scorer counts \"[]\" (and an all-resolved list) as 0 and one open item as 1, without its note",
    empty === "none" && resolved === "none" && /open: 1\b/.test(one) && !one.includes("contractor"), [empty, resolved, one])

  const forModel = T.titleIssuesForModel?.(JSON.stringify([{ ...item, text: "Owes $12,000 to Acme" }, { ...item, status: "resolved" }]))
  const route = code("app/api/internal/ai-chat/route.ts"), seat = code("lib/ai-isa/user-type-tools.ts")
  check("T7 the model's context carries each open item's kind and status only — no note, no amount — in both title reads",
    JSON.stringify(forModel) === JSON.stringify([{ kind: "lien", status: "open" }]) && /title_issues: titleIssuesForModel\(/.test(route) && /title_issues: titleIssuesForModel\(/.test(seat), forModel ?? T.__err)

  const client = code("app/dashboard/transactions/[id]/transaction-detail-client.tsx")
  check("T8 the deal page has the writer: a list editor over the one vocabulary that saves through updateTitleEscrow, and no raw-column badge",
    /<TitleIssuesEditor /.test(client) && /Object\.entries\(TITLE_ISSUE_KINDS\)/.test(client) && /updateTitleEscrow\(titleEscrow\.id, \{ title_issues: JSON\.stringify/.test(client) && !/\{titleEscrow\.title_issues\}/.test(client))

  console.log("\n═══ C  THE CLIENT'S MESSAGE ═══")
  const D = await load("lib/portal/client-action-dispatch.ts")
  const run = async (message: string, type: string, extra: Row = {}, send: any = { success: true }, propose: any = { ok: true, id: "p1" }) => {
    const sent: any[] = []
    G.__YH.act = { sendPortalMessage: async (p: any) => { sent.push(p); return send }, proposeClientMessage: async () => propose, requestShowing: async () => ({ success: false, error: "refused" }) }
    G.__YH.db = fakeDb({})
    const r = await quiet(() => D.dispatchClientAction({ brokerageId: "b1", contactId: ID, contactType: type, message, ...extra }, G.__YH.db))
    return { r, sent }
  }
  const q = "What happens at closing?"
  const adv = await run(q, "seller")
  check("C1 an advisory message reaches the agent's Messages, in the client's words, and the client is told so",
    adv.r?.outcome === "advisory" && adv.sent.length === 1 && adv.sent[0].messageBody === q && adv.sent[0].direction === "client_to_agent" && adv.r.delivered === true && /sent your message to your agent/i.test(adv.r.spoken), adv)
  const others = [await run("Find homes near the park", "buyer"), await run("Can I see 44 Birch Lane?", "buyer"), await run("Can I see 44 Birch Lane?", "buyer", { propertyAddress: "44 Birch Lane" }), await run("Please lower my price", "seller", {}, { success: true }, { ok: false })]
  check("C2 a search, a showing with no address, a showing that could not be booked and a proposal that could not be filed reach the agent too; a filed proposal sends no second message",
    others.every((o) => o.sent.length === 1 && o.r?.delivered === true) && (await run("Please lower my price", "seller")).sent.length === 0, others.map((o) => [o.r?.outcome, o.sent.length]))
  const fail = await run(q, "seller", {}, { success: false, error: "No agent is assigned to this account yet" })
  const staff = await run(q, "seller", { clientIsSender: false })
  check("C3 a message that did not reach the agent is said (never \"sent\"), and a staff caller writes nothing in the client's name",
    fail.r?.ok === false && /didn't reach your agent/.test(fail.r.spoken) && !fail.r.delivered && staff.sent.length === 0 && /Nothing was sent/.test(staff.r?.spoken ?? ""), [fail.r, staff.r])
  const route2 = code("app/api/portal/client-action/route.ts"), card = code("app/portal/[contactId]/components/ClientActionCard.tsx")
  check("C4 the route tells the dispatcher who is sending; the card prints what happened",
    /clientIsSender: access\.isContactSelf/.test(route2) && /result\.delivered/.test(card) && !/That reads like a question/.test(card))

  console.log("\n═══ R  REGISTRATION ═══")
  const pkg = JSON.parse(raw("package.json") || "{}")
  const steps = (n: string) => String(pkg.scripts?.guard ?? "").split("&&").filter((s) => s.trim() === `npm run ${n}`).length
  check("R1 the chain runs test:wave159-yh exactly once (control: it sees test:wave159-ya once)",
    pkg.scripts?.["test:wave159-yh"] === "tsx scripts/wave159-yh-guard.ts" && steps("test:wave159-yh") === 1 && steps("test:wave159-ya") === 1)

  console.log(`\n${passed} passed, ${failed} failed · ${failed ? "WAVE159_YH_FAIL" : "WAVE159_YH_PASS"}`)
  console.log("BLIND SPOTS: no browser (the editor and card are read from stripped source); the database, gates and AI copy are fakes.")
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
