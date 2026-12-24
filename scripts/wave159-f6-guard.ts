#!/usr/bin/env tsx
/**
 * scripts/wave159-f6-guard.ts   (test:wave159-f6)   — wave 159, lane 159F6
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * THE STAFF-SEAT FLOOR. One floor in the existing auth module (lib/auth/require-caller.ts, foot section): requireStaffCaller,
 * requireStaffCallerTenant, requireStaffCallerWithAgent, getStaffAgentContext, requireStaffWriteContextForTenant — each the
 * wrapped helper's own result type, refusing every seat that is not brokerage staff (CRM_CONTACT_STAFF_USER_TYPES,
 * lib/auth/crm-contact-staff.ts) or platform staff (isPlatformStaffIdentity — platform_role). Doors swapped ONE TOKEN onto it
 * where the reverse-import closure (scripts/seat-floor-reach.ts) proves no outside seat — persona portal, public route, root
 * layout, or an API route fetched from one — legitimately uses the door.
 *
 * WHAT THIS PROVES (DRIVEN, over scripts/in-memory-supabase.ts; SIMULATED — stubbed only: the session client (which user is
 * signed in), the model routers, the provider dispatcher, global fetch (all COUNTED; nothing leaves the process), Next shims):
 *   1. THE FLOOR PER SEAT — every staff user type is admitted by all five helpers; contact, vendor, support (no platform
 *      role), system, "", null and the retired "lender" are refused (`forbidden_seat` / refusedSeat / the plain sentence);
 *      platform staff are admitted exactly as far as the wrapped helper admitted them; an unreadable users row refuses (§4).
 *   2. THE PARTITION — every value of the live users.user_type CHECK (scripts/check-vocabularies.ts, generated) is EITHER a
 *      staff seat OR one of the published outside seats, never both, never neither. Positive controls: a planted CHECK value
 *      nobody classified, and a planted overlap, are both caught.
 *   3. THE REVERSE-IMPORT CLOSURE — synthetic controls (a planted portal page is caught at EXPORT precision; a commented
 *      import, a URL literal in a file that never fetches, are ignored; a named dynamic import and a re-export are followed),
 *      a real-tree positive control (vendor-payments is reached from /portal), and the rule itself: NO export in the tree
 *      that calls a floor token directly is reached from an outside surface.
 *   4. SWAPPED DOORS, CHOSEN BY A PUBLISHED SEED (mulberry32(0x159F6), one draw per fixed key in sorted order, ranks c/d/e,
 *      the first four of each the fixture can drive — skips are printed with their reason): a contact seat and a vendor seat
 *      are refused with 0 writes and 0 model / mailer / network calls, and the floor is what refused them (the same seat with
 *      the floor switched OFF gets a different outcome); an agent seat behaves EXACTLY as before (floor ON and floor OFF give
 *      the same writes, the same seam counts and the same result).
 *
 * RED ON THE UNFIXED TREE: `W159F6_ROOT=<a checkout of def84159d> npx tsx scripts/wave159-f6-guard.ts` — the helpers do not
 * exist there (section 1 refuses nobody) and the doors still call the unfloored token (section 4: the contact seat is not
 * refused by the floor). Measured, lane report 159F6.
 *
 * BLIND SPOTS: RLS is not modelled (the in-memory client admits every row); the impersonation branch is exercised only as
 * "platform staff not acting as anyone"; section 3's rule sees an export that calls a floor token in its OWN body (an export
 * reaching the floor through an in-file funnel is covered by the census, not here); the floor does NOT confine one agent to
 * their own records — that is per-door reach repair (159F1–F5), and nothing here claims it.
 */
import { registerHooks } from "node:module"
import { readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, normalize, resolve } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { buildReach, exportClosureText, reachedExport, reachedFile } from "./seat-floor-reach"
import { walkTs } from "./runtime-roots"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159F6_ROOT ? resolve(process.env.W159F6_ROOT) : process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 300)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const quiet = async <T,>(fn: () => Promise<T>): Promise<T> => {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
async function drive<T>(fn: () => Promise<T>): Promise<{ r: T | undefined; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}

// ── the seats ───────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000159f60`.slice(0, 36)
const B1 = u("b", 1), B2 = u("b", 2)
/** The seats OUTSIDE the staff set — the published complement of CRM_CONTACT_STAFF_USER_TYPES in the live CHECK. */
const DECLARED_OUTSIDE = ["contact", "vendor", "support", "system"] as const
const SEAT_TYPES: Array<string | null> = ["agent", "team_lead", "tc", "admin", "broker", "broker_owner", "broker_admin", "isa", "compliance_officer", "contact", "vendor", "support", "system", "", null, "lender"]
const seatId = (t: string | null) => u("a", 10 + SEAT_TYPES.indexOf(t))
const U_PLATFORM = u("a", 90), U_UNREADABLE = u("a", 91)
const AG_AGENT = u("e", 1), C1 = u("c", 1), C2 = u("c", 2), V1 = u("f", 1), EV1 = u("d", 1), L1 = u("1", 1), SVC1 = u("2", 1), CA1 = u("3", 1), DOC1 = u("4", 1)

function world(): MemClient {
  const now = new Date().toISOString()
  return memSupabase({
    brokerages: [{ id: B1, name: "Fixture Realty", plan_tier: "brokerage" }, { id: B2, name: "Other", plan_tier: "brokerage" }],
    users: [
      ...SEAT_TYPES.map((t) => ({ id: seatId(t), brokerage_id: B1, user_type: t, platform_role: null, team_id: null, email: `${t ?? "null"}@example.test`, first_name: "Seat", last_name: String(t) })),
      // platform staff: a storable user_type that is NOT a tenant staff seat, admitted by platform_role alone (§4)
      { id: U_PLATFORM, brokerage_id: B1, user_type: "support", platform_role: "support", team_id: null, email: "platform@example.test" },
    ],
    agents: [{ id: AG_AGENT, user_id: seatId("agent"), brokerage_id: B1, first_name: "Ann", last_name: "Agent", email: "ann@example.test" }],
    role_assignments: [],
    contacts: [
      { id: C1, contact_id: u("c", 11), brokerage_id: B1, agent_id: AG_AGENT, first_name: "Sam", last_name: "Client", email: "sam@example.test", phone: "+15555550101", birthday: "1980-01-01", deleted_at: null },
      { id: C2, contact_id: u("c", 12), brokerage_id: B1, agent_id: AG_AGENT, first_name: "Pat", last_name: "Lead", email: "pat@example.test", last_contacted_at: "2025-01-01", deleted_at: null, contact_type: "lead", status: "active" },
    ],
    vendors: [{ id: V1, brokerage_id: B1, company_name: "Fixture Photo", email: "photo@example.test", category: "photography" }],
    listings: [{ id: L1, brokerage_id: B1, agent_id: AG_AGENT, address: "1 Fixture Way", city: "Destin", state: "FL", zip: "32541" }],
    listing_marketing_services: [{ id: SVC1, brokerage_id: B1, vendor_id: V1, listing_id: L1, service_type: "photography", scheduled_date: "2026-12-20", status: "scheduled" }],
    open_house_events: [{ id: EV1, brokerage_id: B1, listing_id: L1, agent_id: AG_AGENT, event_date: "2026-12-20", start_time: "13:00", end_time: "15:00", property: { address: "1 Fixture Way", city: "Destin", state: "FL", zip: "32541" } }],
    credit_accounts: [{ id: CA1, brokerage_id: B1, agent_id: AG_AGENT, contact_id: C1, current_stage: "intake", stage_history: [] }],
    documents: [{ id: DOC1, brokerage_id: B1, agent_id: AG_AGENT, name: "Contract.pdf" }],
    video_queue: [], repurpose_pipelines: [], workflow_chain_runs: [], support_tickets: [], help_topics: [], knowledge_articles: [],
    agent_action_ledger: [], activities: [], notifications: [], email_queue: [], ai_tool_usage: [], feature_usage: [],
    lifetime_customer_touchpoints: [], communications: [], messages: [],
  }, { uuidIds: true, refuse: {} })
}

// ── the seams (installed BEFORE any app module loads) ───────────────────────────────────────────────────────────────
const G = globalThis as any
G.__F6 = {
  mem: world() as MemClient,
  seat: null as string | null,
  floorOff: false,
  model: 0, mail: 0, net: 0,
  unreadable: false,
  sess: () => {
    const m = G.__F6.mem
    const from = m.__realFrom ?? (m.__realFrom = m.from.bind(m))
    // an unreadable users row: the read RESOLVES with an error (supabase-js resolves refusals, §3)
    m.from = (t: string) => (G.__F6.unreadable && t === "users") ? from("__refused_users") : from(t)
    return Object.assign(m, { auth: { getUser: async () => ({ data: { user: G.__F6.seat ? { id: G.__F6.seat, email: "seat@example.test", user_metadata: {} } : null }, error: null }) } })
  },
}
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const MODEL = "globalThis.__F6.model++"
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__F6.sess() }; export async function createServerClient(){ return globalThis.__F6.sess() }",
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__F6.sess() }",
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${MODEL}; return { text: "{}" } }; export async function generateObjectRouted(){ ${MODEL}; return { object: {} } }; export async function streamTextRouted(){ ${MODEL}; return { textStream: (async function*(){ yield 'x' })() } }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${MODEL}; return { data: null } }; export async function generateAIText(){ ${MODEL}; return { text: 'stub' } }; export async function generateChatResponse(){ ${MODEL}; return { text: 'stub' } }; export async function generateAIObject(){ ${MODEL}; return { success: true, object: {} } }`,
  "lib/providers/dispatch.ts": "export async function dispatchEmail(){ globalThis.__F6.mail++; return { ok: true, sent: true, success: true } }; export async function dispatchSms(){ globalThis.__F6.mail++; return { ok: true, sent: true, success: true } }",
  // THE FLOOR SWITCH — floorOff maps each floor helper to the helper it wraps, so "an agent behaves exactly as before" is
  // the same door driven with and without the floor. On the unfixed tree the real file has no floor helpers (R.x undefined).
  "lib/auth/require-caller.ts": `import * as R from ${JSON.stringify(realUrl("lib/auth/require-caller.ts"))}; import * as I from ${JSON.stringify(realUrl("lib/identity/get-agent-context.ts"))}; import * as A from ${JSON.stringify(realUrl("lib/platform/acting-context.ts"))};
    const off = () => globalThis.__F6.floorOff;
    export async function requireStaffCaller(...a){ return off() ? R.requireCaller(...a) : R.requireStaffCaller(...a) }
    export async function requireStaffCallerTenant(...a){ return off() ? R.requireCallerTenant(...a) : R.requireStaffCallerTenant(...a) }
    export async function requireStaffCallerWithAgent(...a){ return off() ? R.requireCallerWithAgent(...a) : R.requireStaffCallerWithAgent(...a) }
    export async function getStaffAgentContext(...a){ return off() ? I.getAgentContext(...a) : R.getStaffAgentContext(...a) }
    export async function requireStaffWriteContextForTenant(...a){ return off() ? A.resolveWriteContextForTenant(...a) : R.requireStaffWriteContextForTenant(...a) }`,
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: `data:text/javascript,${encodeURIComponent(BY_SPEC[spec])}`, shortCircuit: true }
    const r = next(spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    const body = BY_URL[key].includes("import * as R") ? BY_URL[key] + `; export * from ${JSON.stringify(realUrl(key))}` : `export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`
    return { url: `data:text/javascript,${encodeURIComponent(body)}`, shortCircuit: true }
  },
})
for (const k of Object.keys(process.env)) if (/API_KEY|_TOKEN|_SECRET|SUPABASE/.test(k)) delete process.env[k]
// NETWORK: nothing leaves the process — every fetch is counted and refused.
;(globalThis as any).fetch = async () => { G.__F6.net++; throw new Error("network disabled in the 159F6 proof") }

const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href)
function as(seat: string | null, opts: { floorOff?: boolean; unreadable?: boolean } = {}): MemClient {
  G.__F6.mem = world(); G.__F6.seat = seat; G.__F6.floorOff = !!opts.floorOff; G.__F6.unreadable = !!opts.unreadable
  G.__F6.model = 0; G.__F6.mail = 0; G.__F6.net = 0
  return G.__F6.mem as MemClient
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function floorPerSeat() {
  section("1 · THE FLOOR PER SEAT (lib/auth/require-caller.ts, foot section) — all five helpers, every seat")
  const RC = await load("lib/auth/require-caller.ts")
  const { CRM_CONTACT_STAFF_USER_TYPES } = await load("lib/auth/crm-contact-staff.ts")
  const helpers = ["requireStaffCaller", "requireStaffCallerTenant", "requireStaffCallerWithAgent", "getStaffAgentContext", "requireStaffWriteContextForTenant"]
  // read the SOURCE (stripped, §2): importing the module here would load the floor switch above, which defines all five
  const authSrc = stripComments(readFileSync(join(ROOT, "lib/auth/require-caller.ts"), "utf8"))
  for (const h of helpers) check(`${h} is an export of the auth module (lib/auth/require-caller.ts — no new module)`, new RegExp(`^export async function ${h}\\b`, "m").test(authSrc))
  const call = async (h: string) => drive(() => (h === "requireStaffCallerTenant" || h === "requireStaffWriteContextForTenant") ? RC[h](B1) : RC[h]())
  const admitted = (h: string, r: any) => h === "getStaffAgentContext" ? r?.isAuthenticated === true && r?.brokerageId === B1 : r?.ok === true
  const refusedSeat = (h: string, r: any) => h === "getStaffAgentContext"
    ? r?.isAuthenticated === false && r?.refusedSeat === true && !r?.brokerageId && !r?.userId
    : r?.ok === false && (h === "requireStaffWriteContextForTenant" ? /staff action/.test(r?.error ?? "") : r?.reason === "forbidden_seat")
  for (const t of SEAT_TYPES) {
    const staff = CRM_CONTACT_STAFF_USER_TYPES.has(String(t ?? ""))
    const bad: string[] = []
    for (const h of helpers) {
      as(seatId(t)); const x = await call(h)
      if (staff ? !admitted(h, x.r) : !refusedSeat(h, x.r)) bad.push(`${h}:${x.threw ?? JSON.stringify(x.r)?.slice(0, 80)}`)
    }
    check(`${staff ? "POS" : "NEG"} seat ${JSON.stringify(t)} — ${staff ? "admitted" : "refused as forbidden_seat"} by all ${helpers.length}`, bad.length === 0, bad)
  }
  {
    const bad: string[] = []
    for (const h of helpers) { as(U_PLATFORM); const x = await call(h); if (!admitted(h, x.r)) bad.push(`${h}:${x.threw ?? JSON.stringify(x.r)?.slice(0, 80)}`) }
    check("POS platform staff (user_type support + platform_role support) admitted by platform_role — as far as the wrapped helper admits", bad.length === 0, bad)
  }
  {
    const bad: string[] = []
    for (const h of helpers) { as(seatId("agent"), { unreadable: true }); const x = await call(h); const r: any = x.r; if (!(x.threw || r?.ok === false || r?.isAuthenticated === false)) bad.push(`${h}:${JSON.stringify(r)?.slice(0, 80)}`) }
    check("NEG an UNREADABLE users row refuses at every helper — a gate that cannot run must refuse (§4)", bad.length === 0, bad)
  }
  {
    as(seatId("agent")); const x = await drive(() => RC.requireStaffCallerTenant(B2))
    check("NEG a staff seat claiming ANOTHER tenant: tenant_mismatch (the floor does not replace the claimed-tenant rule)", (x.r as any)?.ok === false && (x.r as any)?.reason === "tenant_mismatch", x)
    as(null); const y = await drive(() => RC.requireStaffCaller())
    check("NEG no session: unauthenticated (never forbidden_seat — a page must still send it to /login)", (y.r as any)?.reason === "unauthenticated", y)
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
function partitionOf(check_: string[], staff: ReadonlySet<string>, outside: readonly string[]) {
  return {
    unclassified: check_.filter((v) => !staff.has(v) && !outside.includes(v)),
    both: check_.filter((v) => staff.has(v) && outside.includes(v)),
    staffNotStorable: [...staff].filter((v) => !check_.includes(v)),
  }
}
async function partition() {
  section("2 · THE PARTITION — live users.user_type CHECK = staff ⊔ declared outside (with positive controls)")
  const { CRM_CONTACT_STAFF_USER_TYPES } = await load("lib/auth/crm-contact-staff.ts")
  const { CHECK_VOCABULARIES } = await import(pathToFileURL(join(ROOT, "scripts/check-vocabularies.ts")).href)
  const live: string[] = CHECK_VOCABULARIES.users.user_type
  const p = partitionOf(live, CRM_CONTACT_STAFF_USER_TYPES, DECLARED_OUTSIDE)
  console.log(`  · live CHECK ${live.length} values · staff ${CRM_CONTACT_STAFF_USER_TYPES.size} · outside ${DECLARED_OUTSIDE.length}`)
  check("every storable user_type is classified (staff or outside)", p.unclassified.length === 0, p.unclassified)
  check("no user_type is both staff and outside", p.both.length === 0, p.both)
  check("every staff type is storable (no staff literal the CHECK refuses)", p.staffNotStorable.length === 0, p.staffNotStorable)
  check("staff + outside = the whole CHECK (derived, not counted by hand)", CRM_CONTACT_STAFF_USER_TYPES.size + DECLARED_OUTSIDE.length === live.length, { staff: CRM_CONTACT_STAFF_USER_TYPES.size, outside: DECLARED_OUTSIDE.length, live: live.length })
  // positive controls — the finder still sees the defects it was written for
  const pc1 = partitionOf([...live, "planted_seat"], CRM_CONTACT_STAFF_USER_TYPES, DECLARED_OUTSIDE)
  check("CONTROL a planted CHECK value nobody classified IS caught", pc1.unclassified.includes("planted_seat"), pc1)
  const pc2 = partitionOf(live, new Set([...CRM_CONTACT_STAFF_USER_TYPES, "contact"]), DECLARED_OUTSIDE)
  check("CONTROL a planted overlap (contact in the staff set) IS caught", pc2.both.includes("contact"), pc2)
  const pc3 = partitionOf(live, new Set([...CRM_CONTACT_STAFF_USER_TYPES, "lender"]), DECLARED_OUTSIDE)
  check("CONTROL a retired literal (lender) in the staff set IS caught as unstorable", pc3.staffNotStorable.includes("lender"), pc3)
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const FLOOR_TOKEN = /\b(requireStaffCaller\w*|getStaffAgentContext|requireStaffWriteContextForTenant)\s*\(/
function exportBodies(src: string): Array<{ name: string; body: string }> {
  const out: Array<{ name: string; body: string }> = []
  const re = /^export\s+(?:default\s+)?(?:async\s+)?function\s+(\w+)|^export\s+const\s+(\w+)\s*=/gm
  const starts: Array<{ name: string; at: number }> = []
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) starts.push({ name: m[1] ?? m[2], at: m.index })
  for (let i = 0; i < starts.length; i++) out.push({ name: starts[i].name, body: src.slice(starts[i].at, i + 1 < starts.length ? starts[i + 1].at : src.length) })
  return out
}
async function closure() {
  section("3 · THE REVERSE-IMPORT CLOSURE (scripts/seat-floor-reach.ts) — controls, and the rule on the real tree")
  const SYN: Record<string, string> = {
    "app/portal/[contactId]/x/page.tsx": `import { reachedA } from "@/app/actions/syn-a"\n// import { commentedB } from "@/app/actions/syn-a"\nexport default function P(){ return reachedA }`,
    "app/actions/syn-a.ts": `"use server"\nexport async function reachedA(){}\nexport async function commentedB(){}\nexport async function neverC(){}`,
    "app/vendor/y/page.tsx": `export default async function P(){ const { dynD } = await import("@/app/actions/syn-d"); return dynD }`,
    "app/actions/syn-d.ts": `"use server"\nexport async function dynD(){}\nexport async function otherD(){}`,
    "app/lender/z/page.tsx": `import { reE } from "@/lib/syn-barrel"\nexport default function P(){ return reE }`,
    "lib/syn-barrel.ts": `export { reE } from "@/app/actions/syn-e"`,
    "app/actions/syn-e.ts": `"use server"\nexport async function reE(){}`,
    "app/title/w/client.tsx": `"use client"\nexport function C(){ return fetch("/api/syn/fetched") }`,
    "app/title/w/page.tsx": `import { C } from "./client"\nexport default function P(){ return C }`,
    "app/api/syn/fetched/route.ts": `export async function POST(){}`,
    "app/portal/[contactId]/v/page.tsx": `const NOTE = "/api/syn/listed"\nexport default function P(){ return NOTE }`,
    "app/api/syn/listed/route.ts": `export async function POST(){}`,
    "app/portal/[contactId]/s/page.tsx": `import { outerG } from "@/app/actions/syn-g"\nexport default function P(){ return outerG }`,
    "app/actions/syn-g.ts": `"use server"\nexport async function outerG(){ return innerG() }\nexport async function innerG(){}\nexport async function lonelyG(){}`,
    "app/dashboard/staff/page.tsx": `import { staffOnly } from "@/app/actions/syn-f"\nexport default function P(){ return staffOnly }`,
    "app/actions/syn-f.ts": `"use server"\nexport async function staffOnly(){}`,
  }
  const syn = buildReach({ files: Object.keys(SYN), read: (f) => SYN[f] })
  check("CONTROL a planted portal page reaches the export it imports", !!reachedExport(syn, "app/actions/syn-a.ts", "reachedA"))
  check("CONTROL a COMMENTED import reaches nothing (a tombstone is not a call site, §2)", !reachedExport(syn, "app/actions/syn-a.ts", "commentedB"))
  check("CONTROL export precision: a sibling export of a reached file is NOT reached", !reachedExport(syn, "app/actions/syn-a.ts", "neverC"))
  check("CONTROL a named dynamic import is followed (and only the name it takes)", !!reachedExport(syn, "app/actions/syn-d.ts", "dynD") && !reachedExport(syn, "app/actions/syn-d.ts", "otherD"))
  check("CONTROL a re-export through a barrel is followed", !!reachedExport(syn, "app/actions/syn-e.ts", "reE"))
  check("CONTROL an API route fetched by literal from a reached client file IS reached", !!reachedFile(syn, "app/api/syn/fetched/route.ts"))
  check("CONTROL a URL literal in a file that never fetches reaches nothing", !reachedFile(syn, "app/api/syn/listed/route.ts"))
  check("CONTROL a SIBLING export called in-file by a reached export is reached (no importer names it)", !!reachedExport(syn, "app/actions/syn-g.ts", "innerG") && !reachedExport(syn, "app/actions/syn-g.ts", "lonelyG"))
  check("CONTROL a staff dashboard page is not an outside surface", !reachedExport(syn, "app/actions/syn-f.ts", "staffOnly"))
  const HELPER_SRC = `"use server"\nasync function gate(){ return requireStaffCaller() }\nexport async function viaHelper(){ return gate() }\nexport async function clean(){ // requireStaffCaller()\n return "requireStaffCaller()" }`
  check("CONTROL the closure of an export includes the in-file helper that calls the floor", FLOOR_TOKEN.test(exportClosureText(HELPER_SRC, "viaHelper") ?? ""))
  check("CONTROL a floor token in a comment or a string is not a call (closure is blanked)", !FLOOR_TOKEN.test(exportClosureText(HELPER_SRC, "clean") ?? "x requireStaffCaller("))

  const files = ["app", "lib", "hooks", "stores", "types"].flatMap((d) => walkTs(join(ROOT, d)).map((f) => normalize(f).slice(normalize(ROOT).length + 1))).filter((f) => !f.endsWith(".d.ts"))
  const real = buildReach({ files, read: (f) => readFileSync(join(ROOT, f), "utf8") })
  console.log(`  · real tree: ${files.length} files, ${real.roots.length} outside roots, ${real.reached.size} files reached`)
  check("CONTROL real tree: vendor-payments IS reached from the /portal invoices page (a known persona use)", !!reachedFile(real, "app/actions/vendor-payments.ts"))
  const floored: string[] = [], reached: string[] = []
  for (const f of files) {
    if (!/^(app|lib)\//.test(f)) continue
    const raw = readFileSync(join(ROOT, f), "utf8")
    const src = stripComments(raw)
    if (!FLOOR_TOKEN.test(src) || f === "lib/auth/require-caller.ts") continue
    for (const e of exportBodies(src)) {
      // The export's own body OR its same-file closure: an in-file helper that floors is the export's floor too.
      if (!FLOOR_TOKEN.test(e.body) && !FLOOR_TOKEN.test(exportClosureText(raw, e.name) ?? "")) continue
      floored.push(`${f}::${e.name}`)
      const via = reachedExport(real, f, e.name)
      if (via) reached.push(`${f}::${e.name} ← ${via}`)
    }
  }
  console.log(`  · exports that call a floor token in their body or same-file closure: ${floored.length}`)
  check("there ARE floored exports to judge (an empty set would pass vacuously)", floored.length > 0, floored.length)
  check("RULE no export that calls the staff floor is reached from an outside surface (portal / public / root / fetched API)", reached.length === 0, reached.slice(0, 8))
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
type Door = { key: string; rank: "c" | "d" | "e"; file: string; name: string; args: () => unknown[] }
/** The seeded draw (tools in the lane report): ranks c/d/e, mulberry32(0x159F6), first four the fixture drives. */
const DOORS: Door[] = [
  { key: "app/actions/link-to-video.ts::startVideoGeneration", rank: "c", file: "app/actions/link-to-video.ts", name: "startVideoGeneration", args: () => [u("9", 1)] },
  { key: "app/actions/knowledge/search.ts::buildRAGContext", rank: "c", file: "app/actions/knowledge/search.ts", name: "buildRAGContext", args: () => ["how do I list a home"] },
  { key: "app/actions/workflow-orchestrator.ts::approveChainStep", rank: "c", file: "app/actions/workflow-orchestrator.ts", name: "approveChainStep", args: () => [{ runId: u("9", 2), stepKey: "s1" }] },
  { key: "app/actions/support.ts::rateMyTicket", rank: "c", file: "app/actions/support.ts", name: "rateMyTicket", args: () => [{ ticketId: u("9", 3), rating: 5 }] },
  { key: "app/actions/marketing-package-automation.ts::sendServiceReminderToVendor", rank: "d", file: "app/actions/marketing-package-automation.ts", name: "sendServiceReminderToVendor", args: () => [{ serviceId: SVC1 }] },
  { key: "app/actions/credit-copilot.ts::advanceCreditFlow", rank: "d", file: "app/actions/credit-copilot.ts", name: "advanceCreditFlow", args: () => [CA1, "dispute"] },
  { key: "app/actions/lifetime-customer-touchpoints.ts::sendBirthdayMessage", rank: "d", file: "app/actions/lifetime-customer-touchpoints.ts", name: "sendBirthdayMessage", args: () => [C1] },
  { key: "app/actions/open-house-automation.ts::fetchWeatherForEvent", rank: "d", file: "app/actions/open-house-automation.ts", name: "fetchWeatherForEvent", args: () => [EV1] },
  { key: "app/actions/standup-audio.ts::generateStandupAudio", rank: "e", file: "app/actions/standup-audio.ts", name: "generateStandupAudio", args: () => [{}] },
  { key: "app/actions/sequence-step-ai.ts::composeSequenceStepCopy", rank: "e", file: "app/actions/sequence-step-ai.ts", name: "composeSequenceStepCopy", args: () => [{ stepType: "email", goal: "book a showing" }] },
  { key: "app/actions/ai-document-intelligence.ts::aiAnalyzeContract", rank: "e", file: "app/actions/ai-document-intelligence.ts", name: "aiAnalyzeContract", args: () => [{ documentId: DOC1, agentId: AG_AGENT, contractText: "Purchase price $500,000. Closing 2026-12-30.", contractType: "purchase" }] },
  { key: "app/actions/ai-lead-nurturing.ts::aiBatchReengagement", rank: "e", file: "app/actions/ai-lead-nurturing.ts", name: "aiBatchReengagement", args: () => [{ agentId: AG_AGENT, daysInactive: 30 }] },
]
/** Drawn but not driven — the reason is printed, so the sample is the seed's and not a choice. */
const SKIPPED: Array<{ key: string; why: string }> = [
  { key: "lib/repurpose/actions.ts::executePipeline", why: "its entitlement gate (canAccessFeature) runs before the tenant refusal and the fixture models no subscription, so floor ON and OFF both stop there — the proof cannot tell the floor apart (the door does refuse: the floor blanks the userId that gate reads)" },
]
type Print = { refused: boolean; writes: string[]; model: number; mail: number; net: number; out: string }
const VOLATILE = /"(?:id|created_at|updated_at|at|timestamp|generatedAt|ledgerId|receiptId)":"[^"]*"|\d{4}-\d\d-\d\dT[\d:.]+Z|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}/g
function isRefused(x: { r: any; threw: string | null }): boolean {
  const r = x.r
  return !!x.threw || r == null || r === "" || (Array.isArray(r) && r.length === 0) || r?.success === false || r?.ok === false || (typeof r === "object" && "error" in r && !!r.error) || (r instanceof Response && r.status >= 400)
}
async function fingerprint(d: Door, seat: string, floorOff: boolean): Promise<Print> {
  const mod = await load(d.file)
  const m = as(seat, { floorOff })
  const x = await drive(() => mod[d.name](...d.args()))
  const r: any = x.r
  const out = (x.threw ? `threw:${x.threw}` : r instanceof Response ? `response:${r.status}` : JSON.stringify(r) ?? "undefined").replace(VOLATILE, "~").slice(0, 400)
  return { refused: isRefused(x), writes: m.writes.map((w) => `${w.op}:${w.table}`), model: G.__F6.model, mail: G.__F6.mail, net: G.__F6.net, out }
}
const same = (a: Print, b: Print) => JSON.stringify(a) === JSON.stringify(b)
async function doors() {
  section("4 · SWAPPED DOORS (seed 0x159F6, mulberry32, ranks c/d/e) — contact & vendor refused by the floor; agent exactly as before")
  for (const s of SKIPPED) console.log(`  · skipped (drawn, not drivable): ${s.key} — ${s.why}`)
  const byRank = { c: 0, d: 0, e: 0 }
  let agentSinks = 0
  for (const d of DOORS) {
    byRank[d.rank]++
    const agentOn = await fingerprint(d, seatId("agent"), false)
    const agentOff = await fingerprint(d, seatId("agent"), true)
    if (agentOn.writes.length + agentOn.model + agentOn.mail > 0) agentSinks++
    console.log(`    agent → ${agentOn.out.slice(0, 150)}`)
    check(`(${d.rank}) ${d.key} — POS agent is not refused BY THE FLOOR`, !/brokerage staff|client or vendor account/i.test(agentOn.out), agentOn.out)
    check(`(${d.rank}) ${d.key} — POS agent: floor ON ≡ floor OFF (writes ${agentOn.writes.length}, model ${agentOn.model}, mail ${agentOn.mail}, net ${agentOn.net})`, same(agentOn, agentOff), { on: agentOn, off: agentOff })
    for (const seat of ["contact", "vendor"] as const) {
      const on = await fingerprint(d, seatId(seat), false)
      const off = await fingerprint(d, seatId(seat), true)
      const clean = on.refused && on.writes.length === 0 && on.model === 0 && on.mail === 0 && on.net === 0
      check(`(${d.rank}) ${d.key} — NEG ${seat}: refused, 0 writes / 0 model / 0 mailer / 0 network, and the FLOOR is what refused (floor-off differs)`, clean && !same(on, off), { on, off })
    }
  }
  check(`the agent comparison is not vacuous: the agent reaches a write / model / mailer at ${agentSinks} of ${DOORS.length} doors (≥ 3)`, agentSinks >= 3, agentSinks)
  check("at least 12 doors, at least one in each of ranks c, d, e", DOORS.length >= 12 && byRank.c > 0 && byRank.d > 0 && byRank.e > 0, byRank)
}

async function main() {
  console.log(`ROOT ${ROOT}`)
  await floorPerSeat()
  await partition()
  await closure()
  await doors()
  console.log(`\nRESULT: ${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "✅ WAVE159_F6_PASS — the staff-seat floor holds per seat, partitions the CHECK, and refuses contact/vendor at the seeded doors" : "❌ WAVE159_F6_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("❌ WAVE159_F6_FAIL (crashed)"); process.exit(1) })
