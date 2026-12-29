#!/usr/bin/env tsx
/**
 * scripts/wave159-fq4-guard.ts (npm run test:wave159-fq4) — WAVE 159 · ROUND QZ · LANE FQ4.
 * Newsletters (the subscriber picker, the subscriber batch, the open-rate tile), Listings and Transactions (one deal, one
 * stage; At Risk; days to close), the Lead Desk (the Unassigned chip, the tiles), and the buyer offers queue.
 *
 * WHAT IT PROVES, by DRIVING the product's own modules (the awaited server pages rendered with react-dom/server, the server
 * actions called, the client components rendered) on the in-memory supabase client (scripts/in-memory-supabase.ts — it
 * RESOLVES a refusal as { data: null, error } exactly as supabase-js does):
 *
 *   N1 the newsletter screen's "From your contacts" picker lists the people on MY CONTACTS — the answer of getContacts
 *      (app/actions/contacts.ts, the one contact list reader) — not every contacts row of the brokerage that row security
 *      lets through (the capture: 21+ in the picker beside 9 on My Contacts). A refused list is SAID (contactsUnavailable),
 *      never drawn as "no contacts". Each row carries its list status (subscribed / unsubscribed / not on the list).
 *   N2 manageSubscriberBatch (a "use server" export — a public door) asks the ONE per-contact gate
 *      (lib/auth/contact-access.ts assertCanActOnContact, intent "write") for every contact and SKIPS one it refuses —
 *      the subscription of a contact outside the caller's reach is never written.
 *   N3 the batch buttons count what each would change (subscriberBatchCounts), not the whole selection.
 *   N4 the open-rate tile averages only MEASURED sent issues — a sent issue with no open rate is unknown, never a 0%.
 *   L1 a listing whose deal is IN ESCROW shows the deal's stage, contract price and closing day, counts under
 *      Pending/Contract and leaves Active Listings (157 Tidewater: "Active · $450,500" on My Listings beside "Under Contract ·
 *      $446,000 · closing 12/28" on Transactions). A refused deals read is a PARTIAL failure, said on the board.
 *   L2 a listing with no photo shows its TITLED cover (street number and street over the brand color), not a house glyph.
 *   T1 At Risk with open deals and NO health score reads "Not scored" (never "0", which reads as checked-and-fine).
 *   T2 days to close are whole calendar days (12/16 → 12/28 is 12, the war room's daysToClose) — the page said 13.
 *   D1 every UNASSIGNED lead's stage chip says "Unassigned" first (the tile counted 24 while 4 of 10 rows said it).
 *   D2 the tiles say they overlap, and "Assigned" no longer sits over "Active leads".
 *   S1 the buyer offer queue reads the contact-names error: a refused read says "Name unavailable", never "Buyer".
 * Every NEGATIVE is red on the round-QZ base tree; every one has a POSITIVE CONTROL that is green on both.
 *
 * Red at base:  W159FQ4_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-fq4-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-fq4-guard.ts
 * Last lines:   N passed, M failed · WAVE159_FQ4_PASS | WAVE159_FQ4_FAIL · BLIND SPOTS
 *
 * SIMULATED: no live database, no row security, no browser. Stubbed with registerHooks (counted, never a product edit):
 * server-only, next/cache, next/headers, next/link, next/navigation; SEAMS (every export answers through G.__Q.over) for the
 * session and service clients, getAgentContext, the contact gate, the action ledger, resolveAgentId, resolveUserTeam and the
 * newsletter action's model / billing / compliance / writer modules; every app/actions module a PAGE imports is a stub that
 * answers G.__Q.act (getContacts, getTransactions …) — the two actions under test are imported REAL by this guard; heavy client
 * children of the pages are MARKERS. Writes nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159FQ4_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)

// ── seams ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__Q = { React: null as any, act: {} as Record<string, (...a: any[]) => any>, over: {} as Record<string, (...a: any[]) => any> }
G.__Q.seam = (file: string, name: string) => {
  const f = (...a: any[]) => { const o = G.__Q.over[`${file}#${name}`]; return o ? o(...a) : undefined }
  return new Proxy(f, { get: (t: any, k: any) => (typeof k === "symbol" || k in t ? Reflect.get(t, k) : String(k)) })
}
const S = "globalThis.__Q"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u){ throw new Error('redirect ' + u) }; export function notFound(){ throw new Error('notFound') }",
}
function exportNames(file: string | URL): string[] {
  const src = stripComments(readFileSync(file, "utf8"))
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(",")) {
      const p = part.trim()
      if (!p || /^type\s/.test(p)) continue
      names.add((p.split(/\s+as\s+/)[1] ?? p).trim())
    }
  }
  return [...names].filter((n) => n && n !== "default")
}
const actionStub = (file: string | URL) => exportNames(file).map((n) => `export const ${n} = async (...a) => { const f = ${S}.act[${JSON.stringify(n)}]; return f ? f(...a) : ({ ok: false, success: false, error: "guard stub" }) }`).join("\n") || "export {}"
const SEAMS = [
  "lib/supabase/server.ts", "lib/supabase/service.ts", "lib/identity/get-agent-context.ts", "lib/auth/contact-access.ts",
  "lib/kernel/action-ledger.ts", "lib/kernel/agent-identity.ts", "lib/kernel/resolve-user-team.ts",
  "lib/ai/generate.ts", "lib/ai/resolve-model.ts", "lib/billing/billing-access.ts", "lib/auth/require-caller.ts",
  "lib/kernel/brand-compliance.ts", "lib/kernel/notification-engine.ts", "lib/kernel/content-creators.ts", "lib/outcomes/reconciliation.ts",
]
const seamStub = (rel: string, file: string | URL) => exportNames(file).map((n) => `export const ${n} = ${S}.seam(${JSON.stringify(rel)}, ${JSON.stringify(n)})`).join("\n") || "export {}"
const marker = (name: string) => `export function ${name}(p) { const R = ${S}.React; return R.createElement('div', { 'data-stub': '${name}' }) }`
/** Heavy children of the pages → markers (the decision under test is the PAGE's). The newsletter client is a marker so its
 *  props — the stats and the panels it is handed — can be read off the page's element tree. */
const MARKER_FILES: Record<string, string> = {
  "app/newsletters/newsletters-client.tsx": "NewslettersClient",
  "app/newsletters/personalize-preview-panel.tsx": "PersonalizePreviewPanel",
  "app/dashboard/listings/listings-new-button.tsx": "ListingsNewButton",
  "app/components/dashboard/listings/market-intelligence-panel.tsx": "MarketIntelligencePanel",
  "app/components/dashboard/listings/cma-history-sheet.tsx": "CmaHistorySheet",
  "app/components/dashboard/listings/listing-status-select.tsx": "ListingStatusSelect",
  "app/components/dashboard/listings/mass-cma-button.tsx": "MassCMAButton",
  "app/dashboard/transactions/components/transaction-command-strip.tsx": "TransactionCommandStrip",
  "app/dashboard/transactions/deals-lost-board.tsx": "DealsLostBoard",
  "app/dashboard/transactions/portfolio-risk-scan.tsx": "PortfolioRiskScan",
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
const SELF = /\/scripts\/wave159-fq4-guard\.ts$/
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    const parent = String(ctx?.parentURL ?? "")
    if (parent.startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    for (const rel of SEAMS) if (path === realUrl(rel)) return { url: dataUrl(seamStub(rel, new URL(path))), shortCircuit: true }
    for (const [f, name] of Object.entries(MARKER_FILES)) if (path === realUrl(f)) return { url: dataUrl(marker(name)), shortCircuit: true }
    // A server action is a stub for every importer EXCEPT this guard, which drives the two actions under test for real.
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path) && !SELF.test(parent.split("?")[0])) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()
async function quiet<T>(f: () => Promise<T>): Promise<T | { __threw: string }> {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w; console.log = l }
}
/** Every element of a React tree (walked through props, never rendered) whose component is named `name`. */
function elementsNamed(node: any, name: string, out: any[] = []): any[] {
  if (!node || typeof node !== "object") return out
  if (Array.isArray(node)) { for (const n of node) elementsNamed(n, name, out); return out }
  if (node.$$typeof && "type" in node) {
    const t = node.type
    if (typeof t === "function" && (t.displayName ?? t.name) === name) out.push(node)
    for (const v of Object.values(node.props ?? {})) elementsNamed(v, name, out)
  }
  return out
}

// ── the world ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const USER = uuid(0xa1), AGENT = uuid(0xb1), OTHER_AGENT = uuid(0xb2), TENANT = uuid(0xc1), LISTING = uuid(0xd1)
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
const dayAhead = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
function client(tables: Record<string, Row[]>, refuse: Record<string, string> = {}) {
  const c: any = memSupabase({
    users: [{ id: USER, first_name: "Jordan", last_name: "Reyes", brokerage_id: TENANT, user_type: "agent" }],
    agents: [{ id: AGENT, user_id: USER, brokerage_id: TENANT }],
    brokerages: [{ id: TENANT, name: "Larkhaven Realty Group", logo_url: null }],
    ...tables,
  }, { refuse })
  c.auth = { getUser: async () => ({ data: { user: { id: USER } }, error: null }) }
  return c
}
const DENIED = "permission denied for table"

async function main() {
  console.log(`wave159-fq4-guard — ROOT=${ROOT}${AT_BASE ? "  (RED-AT-BASE RUN)" : ""}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__Q.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any) => { const e = console.error; console.error = () => {}; try { return renderToStaticMarkup(el) } catch (x) { return `THREW ${String((x as Error)?.message ?? x).slice(0, 300)}` } finally { console.error = e } }
  const useSession = (c: any) => { G.__Q.over["lib/supabase/server.ts#createClient"] = async () => c; G.__Q.over["lib/supabase/server.ts#createServerClient"] = async () => c }
  G.__Q.over["lib/kernel/resolve-user-team.ts#resolveUserTeam"] = async () => ({ teamId: null })

  // ═══ N · NEWSLETTERS ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("N · /newsletters — the picker is My Contacts; the batch asks the contact gate; counts and open rate tell the truth")
  const NP = await load("app/newsletters/page.tsx")
  check("[load] the newsletters page loads from ROOT", typeof NP.default === "function", NP.__err)
  // The brokerage holds 21 contacts with an email; the session's My Contacts (getContacts) is 9 of them.
  const mine = Array.from({ length: 9 }, (_, i) => ({ id: uuid(0x1000 + i), first_name: `Mine${i}`, last_name: "Contact", email: `mine${i}@example.test`, email_opt_out: false, brokerage_id: TENANT, agent_id: AGENT, deleted_at: null, created_at: daysAgo(i) }))
  const others = Array.from({ length: 12 }, (_, i) => ({ id: uuid(0x2000 + i), first_name: `Other${i}`, last_name: "Person", email: `other${i}@example.test`, email_opt_out: false, brokerage_id: TENANT, agent_id: OTHER_AGENT, deleted_at: null, created_at: daysAgo(30 + i) }))
  const nlWorld = (subs: Row[] = [], refuse: Record<string, string> = {}) => client({
    contacts: [...mine, ...others],
    newsletter_campaigns: [
      { id: uuid(0x3001), brokerage_id: TENANT, status: "sent", open_rate: 40, campaign_name: "November note", subject_line: "November note", created_at: daysAgo(20), send_date: daysAgo(18), defer_reason: null, approval_status: null },
      { id: uuid(0x3002), brokerage_id: TENANT, status: "sent", open_rate: null, campaign_name: "December note", subject_line: "December note", created_at: daysAgo(5), send_date: daysAgo(3), defer_reason: null, approval_status: null },
    ],
    newsletter_subscribers: subs,
  }, refuse)
  if (typeof NP.default === "function") {
    const subs = [
      { id: uuid(0x4001), brokerage_id: TENANT, email: "mine0@example.test", status: "subscribed", contact_id: mine[0].id },
      { id: uuid(0x4002), brokerage_id: TENANT, email: "mine1@example.test", status: "unsubscribed", contact_id: mine[1].id },
    ]
    const c = nlWorld(subs)
    useSession(c)
    let getContactsAsked: any[] = []
    G.__Q.act.getContacts = async (...a: any[]) => { getContactsAsked.push(a[0]); return { success: true, contacts: mine } }
    const el = await quiet(() => NP.default())
    const panel = elementsNamed(el, "SubscribersPanel")[0]
    const listed: any[] = panel?.props?.contacts ?? []
    const otherIds = new Set(others.map((o) => o.id))
    check("N1 NEGATIVE — the picker lists the session's My Contacts (getContacts: 9), not every brokerage contact row with an email (21)",
      !!panel && listed.length === 9 && !listed.some((x) => otherIds.has(x.id)) && getContactsAsked.length === 1, panel ? { listed: listed.length, strangers: listed.filter((x) => otherIds.has(x.id)).length, getContactsCalls: getContactsAsked.length } : ("__threw" in (el as any) ? (el as any).__threw : "no SubscribersPanel on the page"))
    const rlsOnly = await c.from("contacts").select("id, email").eq("brokerage_id", TENANT).not("email", "is", null)
    check("N1 POSITIVE CONTROL — the world holds the defect: a brokerage-wide, row-security-only read returns all 21 (the picker the capture showed)", (rlsOnly.data ?? []).length === 21, (rlsOnly.data ?? []).length)
    const byId = new Map(listed.map((x) => [x.id, x]))
    check("N1 NEGATIVE — each row carries its list status: subscribed, unsubscribed, or not on the list (read for exactly these addresses)",
      byId.get(mine[0].id)?.subscription === "subscribed" && byId.get(mine[1].id)?.subscription === "unsubscribed" && byId.get(mine[2].id)?.subscription === "not_on_list",
      [mine[0], mine[1], mine[2]].map((m) => byId.get(m.id)?.subscription ?? "absent"))
    // A refused list is said.
    G.__Q.act.getContacts = async () => ({ success: false, error: "permission denied for table contacts", contacts: [] })
    useSession(nlWorld(subs))
    const elR = await quiet(() => NP.default())
    const pR = elementsNamed(elR, "SubscribersPanel")[0]
    check("N1 NEGATIVE — a REFUSED contact list is said on the panel (contactsUnavailable), never drawn as \"no contacts\"",
      !!pR && pR.props.contactsUnavailable === true && (pR.props.contacts ?? []).length === 0, pR ? { contactsUnavailable: pR.props.contactsUnavailable, n: (pR.props.contacts ?? []).length } : "no SubscribersPanel")
    // A refused status read leaves the status UNKNOWN (null), never "not subscribed".
    G.__Q.act.getContacts = async () => ({ success: true, contacts: mine })
    useSession(nlWorld(subs, { newsletter_subscribers: `${DENIED} newsletter_subscribers` }))
    const elS = await quiet(() => NP.default())
    const pS = elementsNamed(elS, "SubscribersPanel")[0]
    check("N1 FAIL CLOSED — a refused subscriber-status read leaves every row's status unknown (null), never \"not on the list\"",
      !!pS && (pS.props.contacts ?? []).length === 9 && (pS.props.contacts ?? []).every((x: any) => x.subscription === null), pS ? (pS.props.contacts ?? []).map((x: any) => x.subscription).slice(0, 3) : "no SubscribersPanel")
    // N4 — the open-rate tile.
    G.__Q.act.getContacts = async () => ({ success: true, contacts: mine })
    useSession(nlWorld(subs))
    const elO = await quiet(() => NP.default())
    const nc = elementsNamed(elO, "NewslettersClient")[0]
    check("N4 NEGATIVE — Avg. Open Rate averages the MEASURED sent issues (40%), never counting an unmeasured one as 0% (20%)",
      nc?.props?.stats?.avgOpenRate === 40, nc?.props?.stats ?? "no NewslettersClient")
    check("N4 POSITIVE CONTROL — the finder reads the stats the page hands the screen (two sent issues on file)", !!nc && nc.props.stats.totalCampaigns === 2, nc?.props?.stats)
  }

  // N2 — the batch asks the gate.
  const ACT = await load("app/actions/ai-newsletter.ts")
  if (typeof ACT.manageSubscriberBatch === "function") {
    const IN = mine[3].id, OUTSIDE = others[0].id
    const gateAsked: Array<{ id: string; intent: string | undefined }> = []
    G.__Q.over["lib/identity/get-agent-context.ts#getAgentContext"] = async () => ({ isAuthenticated: true, userId: USER, brokerageId: TENANT, agentId: AGENT, userType: "agent" })
    G.__Q.over["lib/kernel/action-ledger.ts#ledgerSessionAction"] = async (_meta: unknown, f: () => unknown) => f()
    G.__Q.over["lib/kernel/action-ledger.ts#resultFamily"] = (r: unknown) => r
    const runBatch = async (admit: (id: string) => boolean) => {
      const c = client({ contacts: [...mine, ...others], newsletter_subscribers: [] })
      useSession(c)
      G.__Q.over["lib/auth/contact-access.ts#assertCanActOnContact"] = async (id: string, opts?: { intent?: string }) => {
        gateAsked.push({ id, intent: opts?.intent })
        return admit(id) ? { ok: true, userId: USER, actorUserId: USER, contact: { id, brokerage_id: TENANT } } : { ok: false, error: "That contact is outside the contacts you work." }
      }
      const res: any = await quiet(() => ACT.manageSubscriberBatch({ action: "add", contactIds: [IN, OUTSIDE] }))
      const written = (c.tables.newsletter_subscribers ?? []).map((r: Row) => r.contact_id)
      return { res, written }
    }
    gateAsked.length = 0
    const refused = await runBatch((id) => id !== OUTSIDE)
    check("N2 NEGATIVE — a contact the gate REFUSES is skipped with a reason and its subscription is never written (row security alone admitted it)",
      refused.res?.success === true && !refused.written.includes(OUTSIDE) && refused.written.includes(IN) && (refused.res?.skipped ?? []).some((s: any) => s.contactId === OUTSIDE),
      { written: refused.written.length, outsideWritten: refused.written.includes(OUTSIDE), skipped: refused.res?.skipped, threw: refused.res?.__threw })
    check("N2 NEGATIVE — the gate is asked once per contact, as a WRITE", gateAsked.length === 2 && gateAsked.every((g) => g.intent === "write"), gateAsked)
    gateAsked.length = 0
    const admitted = await runBatch(() => true)
    check("N2 POSITIVE CONTROL — with the gate admitting both, both are written (the batch still works; the finder sees writes)",
      admitted.res?.success === true && admitted.written.includes(IN) && admitted.written.includes(OUTSIDE) && admitted.res?.affected === 2, { written: admitted.written.length, res: admitted.res })
  } else check("[load] the newsletter actions load", false, ACT.__err)

  // N3 — the batch buttons' counts.
  const SP = await load("app/newsletters/subscribers-panel.tsx")
  const counts = SP.subscriberBatchCounts
  const sel = new Set([mine[0].id, mine[2].id, mine[3].id])
  const rows = [
    { id: mine[0].id, name: "A", email: "a@x.test", optedOut: false, subscription: "subscribed" },
    { id: mine[2].id, name: "C", email: "c@x.test", optedOut: false, subscription: "not_on_list" },
    { id: mine[3].id, name: "D", email: "d@x.test", optedOut: false, subscription: "not_on_list" },
  ]
  const got = typeof counts === "function" ? counts(rows, sel) : null
  check("N3 NEGATIVE — with one subscribed and two not on the list selected, \"Subscribe\" counts 2 and \"Unsubscribe\" counts 1 (both used to say 3)",
    got?.subscribe === 2 && got?.unsubscribe === 1, got ?? absent("subscriberBatchCounts"))
  check("N3 POSITIVE CONTROL — an unknown status (a refused read) counts for both; nothing selected counts nothing",
    typeof counts === "function" && counts([{ ...rows[0], subscription: null }], new Set([mine[0].id])).subscribe === 1 && counts([{ ...rows[0], subscription: null }], new Set([mine[0].id])).unsubscribe === 1 && counts(rows, new Set()).subscribe === 0,
    typeof counts === "function" ? "" : absent("subscriberBatchCounts"))

  // ═══ L · LISTINGS ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("L · /dashboard/listings — the listing says what its deal says; a listing without a photo has a titled cover")
  const LP = await load("app/dashboard/listings/page.tsx")
  check("[load] the listings page loads from ROOT", typeof LP.default === "function", LP.__err)
  const listing = (over: Row = {}): Row => ({ id: LISTING, agent_id: AGENT, address: "157 Tidewater Drive", city: "Port Wren", state: "FL", list_price: 450500, status: "active", lifecycle_stage: "ACTIVE", bedrooms: 4, bathrooms: 2.5, sqft: 1890, created_at: daysAgo(20), stage_updated_at: daysAgo(10), showing_count: 0, deleted_at: null, primary_photo_url: null, ...over })
  const deal = (status: string, over: Row = {}): Row => ({ id: uuid(0x5001), listing_id: LISTING, agent_id: AGENT, brokerage_id: TENANT, status, purchase_price: 446000, estimated_close_date: dayAhead(12), close_date: null, actual_close_date: null, contract_closing_date: null, deleted_at: null, created_at: daysAgo(4), ...over })
  const tile = (html: string, label: string) => { const m = new RegExp(`${label}</p><p[^>]*>([^<]*)<`).exec(html); return m ? m[1].trim() : null }
  const chips = (html: string) => [...html.matchAll(/data-slot="badge"[^>]*>(?:<span[\s\S]*?<\/span>)?([^<]*)</g)].map((m) => m[1].trim()).filter(Boolean)
  const drivePage = async (Page: any, c: any) => {
    useSession(c)
    const el = await quiet(() => Promise.resolve(Page()))
    if (el && typeof el === "object" && "__threw" in (el as any)) return { html: `THREW ${(el as any).__threw}`, text: `THREW ${(el as any).__threw}` }
    const html = render(el)
    return { html, text: visible(html) }
  }
  if (typeof LP.default === "function") {
    const l1 = await drivePage(LP.default, client({ listings: [listing()], transactions: [deal("under_contract")] }))
    check("L1 NEGATIVE — 157 Tidewater with a deal UNDER CONTRACT reads \"Under Contract\" at the contract price ($446,000), not \"Active · $450,500\"",
      chips(l1.html).includes("Under Contract") && !chips(l1.html).includes("Active") && /\$446,000/.test(l1.text), { chips: chips(l1.html), text: l1.text.slice(0, 500) })
    check("L1 NEGATIVE — …and the tiles agree: Active Listings 0, Pending/Contract 1 (it counted the house as active)",
      tile(l1.html, "Active Listings") === "0" && tile(l1.html, "Pending/Contract") === "1", { active: tile(l1.html, "Active Listings"), pending: tile(l1.html, "Pending/Contract") })
    const l1b = await drivePage(LP.default, client({ listings: [listing()], transactions: [deal("lost")] }))
    check("L1 POSITIVE CONTROL — a deal that is NOT in escrow (lost) leaves the listing Active at its list price, counted Active",
      chips(l1b.html).includes("Active") && /\$450,500/.test(l1b.text) && tile(l1b.html, "Active Listings") === "1", { chips: chips(l1b.html), active: tile(l1b.html, "Active Listings") })
    const l1c = await drivePage(LP.default, client({ listings: [listing()], transactions: [deal("under_contract")] }, { transactions: `${DENIED} transactions` }))
    check("L1 NEGATIVE — a REFUSED deals read is PARTIAL: the listing renders and the board says contract status is unavailable",
      /157 Tidewater Drive/.test(l1c.text) && /Contract status unavailable/.test(l1c.text) && !/couldn.t load your listings/.test(l1c.text), l1c.text.slice(0, 400))
    const l2 = await drivePage(LP.default, client({ listings: [listing()] }))
    const cover = /<div[^>]*data-listing-cover[^>]*>([\s\S]*?)<\/div>/.exec(l2.html)?.[1] ?? ""
    // Wave 159 round QZ (lane FR-C): the cover no longer repeats the street name — a 48 px tile could only print it cut
    // ("Marsh Hawk…"), and the full address is the row's heading beside it. The rule is unchanged: a listing with no photo is
    // identified by its own street number, never a bare glyph; the pin moved from "157 over Tidewater Drive" to "157".
    check("L2 NEGATIVE — a listing with no photo shows its own cover with its street number (\"157\"), not a bare glyph, and no street name cut to fit",
      /\b157\b/.test(visible(cover)) && !/Tidewater/.test(visible(cover)) && !/<img\b/.test(cover), cover.slice(0, 200) || "no data-listing-cover on the row")
    const PHOTO = "https://photos.example.test/157.jpg"
    const l2b = await drivePage(LP.default, client({ listings: [listing({ primary_photo_url: PHOTO })] }))
    check("L2 POSITIVE CONTROL — a listing WITH a photo shows that photo and no cover", l2b.html.includes(`src="${PHOTO}"`) && !/data-listing-cover/.test(l2b.html), l2b.html.match(/<img[^>]*>/g) ?? "no <img>")
  }

  // ═══ T · TRANSACTIONS ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("T · /dashboard/transactions — \"not scored\" is not \"0 at risk\"; days to close are calendar days")
  const TP = await load("app/dashboard/transactions/page.tsx")
  check("[load] the transactions page loads from ROOT", typeof TP.default === "function", TP.__err)
  const tx = (id: number, status: string, over: Row = {}): Row => ({ id: uuid(id), agent_id: AGENT, brokerage_id: TENANT, property_address: "157 Tidewater Drive, Port Wren, FL", deal_type: "seller", status, purchase_price: 446000, close_date: null, estimated_close_date: dayAhead(12), ...over })
  if (typeof TP.default === "function") {
    G.__Q.act.getTransactions = async () => ({ success: true, data: [tx(0x6001, "under_contract")], scopeKind: "own" })
    G.__Q.act.getDealAutopsiesAction = async () => ({ success: true, observations: [] })
    const t1 = await drivePage(TP.default, client({ deal_health_scores: [] }))
    check("T1 NEGATIVE — one open deal and NO health score: At Risk reads \"Not scored\" (it read 0 beside a row saying \"Not scored yet\")",
      tile(t1.html, "At Risk") === "Not scored" && /1 open deal not scored yet/.test(t1.text), { atRisk: tile(t1.html, "At Risk"), text: t1.text.slice(0, 300) })
    const t1b = await drivePage(TP.default, client({ deal_health_scores: [{ transaction_id: uuid(0x6001), overall_score: 40, risk_level: "high", scored_at: daysAgo(1) }] }))
    check("T1 POSITIVE CONTROL — the same deal SCORED high-risk is counted (At Risk 1)", tile(t1b.html, "At Risk") === "1", { atRisk: tile(t1b.html, "At Risk") })
    check("T2 NEGATIVE — a closing 12 calendar days out reads \"in 12 days\" (the page said 13d: it rounded the hours up to 23:59:59 on closing day)",
      /157 Tidewater Drive in 12 days/.test(t1.text) && !/\b13d\b/.test(t1.text), (/Next closing[^.]{0,80}/.exec(t1.text)?.[0]) ?? (/Upcoming Closings[\s\S]{0,80}/.exec(t1.text)?.[0]) ?? t1.text.slice(0, 300))
    const WR = await load("lib/kernel/closing-war-room.ts")
    check("T2 POSITIVE CONTROL — the war room's day count is the rule the page now reads: daysToClose(today + 12) is 12",
      typeof WR.daysToClose === "function" && WR.daysToClose(dayAhead(12), new Date()) === 12, typeof WR.daysToClose === "function" ? WR.daysToClose(dayAhead(12), new Date()) : WR.__err)
  }

  // ═══ D · THE LEAD DESK ════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · /leads — every unassigned lead says so; the tiles say they overlap")
  const LSB = await load("app/components/leads/LeadStatusBadge.tsx")
  if (typeof LSB.LeadStatusBadge === "function") {
    const say = (lead: Row) => visible(render(h(LSB.LeadStatusBadge, { lead })))
    const ghost = say({ agent_id: null, is_active: true, reengagement_status: "active", lead_stage: "new" })
    const isa = say({ agent_id: null, is_active: true, lifecycle_state: "isa_qualifying", lead_stage: "new" })
    const stale = say({ agent_id: null, is_active: true, lead_stage: "stale" })
    check("D1 NEGATIVE — an UNASSIGNED lead the AI-ISA is working, qualifying, or that went stale says \"Unassigned\" (and what else is true of it)",
      /^Unassigned\b/.test(ghost) && /AI-ISA Active/.test(ghost) && /^Unassigned\b/.test(isa) && /ISA Qualifying/.test(isa) && /^Unassigned\b/.test(stale) && /Stale/.test(stale), { ghost, isa, stale })
    const assigned = say({ agent_id: AGENT, is_active: true, reengagement_status: "active" })
    const converted = say({ agent_id: null, is_active: false })
    const plain = say({ agent_id: null, is_active: true, lead_stage: "new" })
    check("D1 POSITIVE CONTROL — an ASSIGNED lead never says Unassigned; a converted lead says Converted only; a plain unassigned lead says Unassigned",
      /AI-ISA Active/.test(assigned) && !/Unassigned/.test(assigned) && converted === "Converted" && plain === "Unassigned", { assigned, converted, plain })
  } else check("[load] the lead stage chip loads", false, LSB.__err)
  const leads = code("app/leads/page.tsx")
  const activeLeadsUnderAssigned = (src: string) => /Assigned<\/span>[\s\S]{0,200}?>Active leads</.test(src)
  check("D2 NEGATIVE — the Assigned tile no longer sits over \"Active leads\" (beside rows whose Status reads Active), and the tiles say they overlap (stripped)",
    !activeLeadsUnderAssigned(leads) && /data-lead-tiles-overlap/.test(leads) && /so one lead can be on two tiles/.test(leads))
  check("D2 POSITIVE CONTROL — the finder recognizes the base tile", activeLeadsUnderAssigned(`<span className="text-xs text-blue-700 font-medium">Assigned</span>\n<span className="text-2xl">{pipelineStats.assigned}</span>\n<span className="text-xs text-blue-600">Active leads</span>`))

  // ═══ S · THE BUYER OFFER QUEUE ════════════════════════════════════════════════════════════════════════════════════════
  section("S · /dashboard/offers — a refused names read is said, never \"Buyer\" on every row")
  const OI = await load("app/actions/offer-intents.ts")
  if (typeof OI.listPendingOfferIntentsForAgent === "function") {
    const BUYER = uuid(0x7001)
    const svcWorld = (refuse: Record<string, string>) => client({
      offer_intents: [{ id: uuid(0x7101), brokerage_id: TENANT, agent_id: AGENT, contact_id: BUYER, listing_id: null, property_address: "88 Gull Point Road", status: "requested", source: "buyer_portal", offer_id: null, created_at: daysAgo(1), acknowledged_at: null }],
      contacts: [{ id: BUYER, brokerage_id: TENANT, first_name: "Aisha", last_name: "Morgan" }],
    }, refuse)
    useSession(client({}))
    G.__Q.over["lib/kernel/agent-identity.ts#resolveAgentId"] = async () => AGENT
    G.__Q.over["lib/supabase/service.ts#createServiceClient"] = () => svcWorld({ contacts: `${DENIED} contacts` })
    const refused: any = await quiet(() => OI.listPendingOfferIntentsForAgent())
    check("S1 NEGATIVE — a REFUSED contact-names read lists the request with \"Name unavailable\", never the made-up \"Buyer\"",
      refused?.success === true && refused.intents?.[0]?.contact_name === "Name unavailable", refused)
    G.__Q.over["lib/supabase/service.ts#createServiceClient"] = () => svcWorld({})
    const ok: any = await quiet(() => OI.listPendingOfferIntentsForAgent())
    check("S1 POSITIVE CONTROL — an answered read names the buyer (Aisha Morgan)", ok?.success === true && ok.intents?.[0]?.contact_name === "Aisha Morgan", ok)
  } else check("[load] the offer-intent actions load", false, OI.__err)

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_FQ4_PASS" : "WAVE159_FQ4_FAIL")
  console.log(`BLIND SPOTS: no live database and no row security — N1 proves the page asks the one contact-list reader (getContacts,
  stubbed with the 9 rows My Contacts would show) instead of a brokerage-wide read; getContacts' own scope is proven by its lanes'
  guards. N2 stubs the contact gate (lib/auth/contact-access.ts) — it proves the batch ASKS it and obeys a refusal, not the gate's
  rule. No browser: layout at 360–1440 (the leads table's columns, the contacts row, the wizard's blank tail, the chips at 390) is
  not measured here — the integrator re-captures the running app. The newsletter wizard's header (issue name, sections) is client
  state behind a button and is not rendered here. The Lead Desk tiles are read from stripped source (D2), not mounted.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
