/**
 * scripts/wave160-showing-hold-guard.ts — WAVE 160, PILOT A: NO SHOWINGS ON A HOME UNDER CONTRACT.
 *
 * Owner, 2026-12-29, typed into the Pilot A lane, verbatim "active under contract does not mean that the property is still
 * being shown or accepting back up offers. it means that there are contigecies that need to be cleared first".
 *
 * RULE: no door offers or books a showing on a home under contract. Showings come back only when the home returns to Active, or
 * when the seller accepts backup offers AND the agent has opened showings for them. A read that fails refuses.
 *
 * Run:  npx tsx --conditions=react-server scripts/wave160-showing-hold-guard.ts
 * Evidence label: SIMULATED — database and calendar are in memory; nothing is sent.
 * BLIND SPOTS: the live-call booking (lib/voice/twilio-voice.ts) records a time with no listing on it, so no listing can be
 * judged there; a ShowingTime ingest or sync records a request made elsewhere. Both are named in EXEMPT below. The showing
 * doors behind a session are held by the wiring rule (part 3), not driven.
 */
import { registerHooks } from "node:module"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase } from "./in-memory-supabase"

const ROOT = process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 400)}`}`) }
}
const G = globalThis as any
const F = (G.__SH = { db: null as any })
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__SH.db }",
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__SH.db }",
  "lib/providers/calendar/personal-calendar.ts": "export async function getAvailabilityViaPersonal(){ const t = Date.now(); return { slots: [3,4].map((d) => { const s = new Date(t + d*86400000); s.setUTCHours(17,0,0,0); return { startTime: s.toISOString(), endTime: new Date(+s + 1800000).toISOString() } }) } }; export async function getBusyViaPersonal(){ return { success: true, busy: [] } }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
}
process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://in-memory.invalid"
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "in-memory-not-a-key"
const real = (p: string) => pathToFileURL(join(ROOT, p)).href
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const rel = spec.startsWith("@/") ? spec.slice(2) : null
    const hit = rel ? [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`].map((c) => join(ROOT, c)).find((p) => existsSync(p) && !statSync(p).isDirectory()) : null
    const r = hit ? { url: pathToFileURL(hit).href, shortCircuit: true } : next(spec, ctx)
    const rep = Object.keys(REPLACE).find((k) => String(r.url ?? "").split("?")[0] === real(k))
    return rep ? { url: dataUrl(REPLACE[rep]), shortCircuit: true } : r
  },
})

const B = "0b000000-0000-4000-8000-000000000001", L = "0b000000-0000-4000-8000-000000000002", AG = "0b000000-0000-4000-8000-000000000003", U = "0b000000-0000-4000-8000-000000000004"
function world(o: { status?: string; flag?: Record<string, unknown> | null; deal?: "open" | "cleared" | null; refuseDeals?: boolean }) {
  const deal = o.deal === undefined ? "open" : o.deal
  F.db = memSupabase({
    listings: [{ id: L, brokerage_id: B, agent_id: AG, status: o.status ?? "pending", deleted_at: null, address: "14 Cedar Run", city: "Austin", state: "TX", metadata: o.flag ? { backup_offers: o.flag } : {} }],
    transactions: deal ? [{ id: "t1", brokerage_id: B, listing_id: L, status: "under_contract", deleted_at: null, created_at: "2026-12-01", inspection_period_days: 10, inspection_deadline: "2027-01-10", inspection_contingency_removed_at: deal === "cleared" ? "2026-12-20" : null }] : [],
    brokerage_settings: [{ brokerage_id: B, settings: { self_booking: { enabled: true } } }],
    agents: [{ id: AG, user_id: U, brokerage_id: B }],
    showings: [], showing_requests: [], contacts: [],
  })
  if (o.refuseDeals) {
    const from = F.db.from.bind(F.db)
    F.db.from = (t: string) => { if (t !== "transactions") return from(t); const q: any = new Proxy({}, { get: (_x, k) => (k === "then" ? (res: any) => res({ data: null, error: { message: "refused" } }) : () => q) }); return q }
  }
  return F.db
}

/** Every top-level function that writes a showing, and whether it asks the hold. */
export function showingWriters(file: string, source: string): Array<{ id: string; asks: boolean }> {
  const src = stripComments(source)
  const heads = [...src.matchAll(/^(?:export )?(?:async )?function (\w+)|^export const (\w+)/gm)].map((m) => ({ at: m.index!, name: m[1] ?? m[2] }))
  const out = new Map<string, boolean>()
  for (const m of src.matchAll(/from\(\s*["'](?:showings|showing_requests)["'](?:\s+as\s+\w+)?\s*\)\s*\.\s*(?:insert|upsert)\b/g)) {
    const i = heads.filter((h) => h.at < m.index!).length - 1
    const body = src.slice(heads[i]?.at ?? 0, heads[i + 1]?.at ?? src.length)
    out.set(`${file}#${heads[i]?.name ?? "module"}`, /\b(?:readShowingHold|loadBookableSlots)\s*\(/.test(body))
  }
  return [...out].map(([id, asks]) => ({ id, asks }))
}
/** Not a new showing on a listing we can name. Each carries its reason. */
const EXEMPT: Record<string, string> = {
  "lib/voice/twilio-voice.ts#bookShowingFromCall": "the call records a time with no listing",
  "lib/showings/showingtime-ingest.ts#ingestShowingTimeRequest": "records a request made in ShowingTime; approving it asks the hold",
  "app/actions/seller-showings.ts#syncShowingTimeShowings": "mirrors showings that already exist in ShowingTime",
}
const walk = (d: string): string[] => readdirSync(join(ROOT, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : [])

async function main() {
  const C: any = await import(real("lib/transactions/contingency-deadlines.ts"))
  const hold = async (o: Parameters<typeof world>[0]) => (C.readShowingHold ? C.readShowingHold(world(o), L, B) : null)
  const YES = { accepting: true, showings: true }

  console.log("\n1  the one rule")
  check("Active Under Contract → held, with the line", String(await hold({})).startsWith("Under contract — contingencies being cleared"), await hold({}))
  check("seller accepts backups but showings not opened → still held", !!(await hold({ flag: { accepting: true } })))
  check("showings flag without the seller's yes → held", !!(await hold({ flag: { accepting: false, showings: true } })))
  check("seller yes AND showings opened → open", (await hold({ flag: YES })) === null)
  check("every contingency cleared (Pending) → held even with both flags", /^Pending/.test(String(await hold({ flag: YES, deal: "cleared" }))))
  check("no deal on file, listing pending → held", !!(await hold({ deal: null, flag: YES })))
  check("row still reads active while a deal is in escrow → held", !!(await hold({ status: "active" })))
  check("[control] back to Active with no deal → open", (await hold({ status: "active", deal: null })) === null && !!C.readShowingHold)
  check("[adverse] the deal cannot be read → held", /could not be checked/.test(String(await hold({ refuseDeals: true }))))

  console.log("\n2  the slot list the portal and the AI receptionist offer")
  const SB: any = await import(real("lib/kernel/self-book.ts"))
  const held = await SB.loadBookableSlots(world({}), L, B)
  check("under contract → no slot offered, the honest line returned", held.slots.length === 0 && /contingencies being cleared/.test(held.reason ?? ""), held)
  const open = await SB.loadBookableSlots(world({ status: "active", deal: null }), L, B)
  check("[control] the same listing back on Active → slots offered", open.enabled === true && open.slots.length > 0, open)
  const backups = await SB.loadBookableSlots(world({ flag: YES }), L, B)
  check("[control] showings opened for backups → slots offered", backups.slots.length > 0, backups)

  console.log("\n3  every door that writes a showing asks")
  const writers = ["app", "lib"].flatMap(walk).flatMap((f) => showingWriters(f, readFileSync(join(ROOT, f), "utf8")))
  const silent = writers.filter((w) => !w.asks && !EXEMPT[w.id]).map((w) => w.id)
  check(`no showing writer skips the hold (${writers.length} writers, ${Object.keys(EXEMPT).length} named exemptions)`, writers.length >= 10 && silent.length === 0, silent)
  check("no exemption names a writer that is gone", Object.keys(EXEMPT).every((k) => writers.some((w) => w.id === k)), Object.keys(EXEMPT).filter((k) => !writers.some((w) => w.id === k)))
  const bad = showingWriters("x.ts", 'export async function f(db) {\n  // readShowingHold(db)\n  await db.from("showings").insert({})\n}\n')
  check("[positive control] the finder reports a writer whose only mention of the hold is a comment", bad.length === 1 && bad[0].asks === false, bad)
  for (const f of ["app/actions/listing-landing.ts", "app/actions/outside-agent-showing.ts", "app/actions/smart-insights.ts", "lib/ai-isa/customer-context-tools.ts", "app/listings/[listingId]/page.tsx", "app/portal/[contactId]/properties/[propertyId]/page.tsx", "app/portal/[contactId]/properties/page.tsx"])
    check(`surface asks the rule: ${f}`, /\b(?:readShowingHold|underContractShowingHold)\s*\(/.test(stripComments(readFileSync(join(ROOT, f), "utf8"))))

  console.log(`\n${failed === 0 ? "WAVE160_SHOWING_HOLD_PASS" : "WAVE160_SHOWING_HOLD_FAIL"} — ${passed} passed, ${failed} failed`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE160_SHOWING_HOLD_FAIL — threw"); process.exit(1) })
