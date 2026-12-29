/**
 * wave159-xc — the Lead Desk and the field contact list (round QZ, lane XC).
 *
 *   R · readiness: "Ready to assign" only where the assignment gate would take the lead; a lead's activity is read where
 *       lead activity is filed (entity_type 'lead' / entity_id). DRIVEN against a recording PostgREST stand-in.
 *   D · the desk: the Marked stale / Ghost Recovery tiles filter the columns they count; action words at every width;
 *       phone email wraps; filters behind one button on phones; zero tiles say there is nothing to review.
 *   C · the field list: a "Last contact" line from contacts.last_contacted_at (the loader's own column); columns from md.
 *
 * BLIND SPOTS: no browser (layout is judged from class names; the integrator re-captures), no live database — the
 * stand-in answers eq / neq filters only, and the service's lead_stage / reengagement_status filters are read from source.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import ts from "typescript"
import { stripComments } from "./strip-comments"
import { lastContactLine as sharedLastContactLine } from "../lib/format/dates"

let passed = 0, failed = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (ok) passed++
  else failed++
  console.log(`  ${ok ? "✓" : "✗"} ${name}${ok || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`)
}
const code = (p: string) => stripComments(readFileSync(join(process.cwd(), p), "utf8"))

type Row = Record<string, unknown>
const world: { leads: Row[]; activities: Row[]; refuse: string | null } = { leads: [], activities: [], refuse: null }

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://fixture.invalid"
process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-key"
globalThis.fetch = (async (input: any) => {
  const url = new URL(typeof input === "string" ? input : (input.url ?? String(input)))
  const table = url.pathname.split("/").pop() as "leads" | "activities"
  if (world.refuse === table) return new Response(JSON.stringify({ message: "permission denied", code: "42501" }), { status: 403, headers: { "content-type": "application/json" } })
  let rows = [...(world[table] ?? [])]
  for (const [key, raw] of url.searchParams) {
    const m = /^(eq|neq)\.(.*)$/.exec(raw)
    if (m) rows = rows.filter((r) => (String(r[key] ?? "null") === m[2]) === (m[1] === "eq"))
  }
  const one = String(new Headers((input as any)?.headers ?? {}).get("accept") ?? "").includes("vnd.pgrst.object")
  const single = one || (table === "leads" && url.searchParams.has("id"))
  return new Response(JSON.stringify(single ? (rows[0] ?? null) : rows), { status: 200, headers: { "content-type": "application/json" } })
}) as typeof fetch

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
const lead = (extra: Row): Row => ({ id: "L1", agent_id: null, lead_score: 80, lead_stage: "new", lifecycle_state: "consented", enrichment_status: "completed", created_at: daysAgo(2), ...extra })

async function main() {
  console.log("\nR · readiness follows the assignment gate and reads lead activity")
  const { evaluateLeadReadiness } = await import("../lib/lead-readiness/readiness-evaluator")
  const { readinessLabel } = await import("../lib/lead-readiness/readiness-labels")
  const run = async (l: Row, activities: Row[] = [], refuse: string | null = null) => {
    Object.assign(world, { leads: [l], activities, refuse })
    const log = console.error
    console.error = () => {}
    try { return await evaluateLeadReadiness("L1") } finally { console.error = log }
  }
  const isa = await run(lead({ lifecycle_state: "isa_qualifying" }))
  check("an ISA-qualifying lead with a high score is NOT \"Ready to assign\" (manualAssignLead refuses it)", !!isa && readinessLabel(isa.state) !== "Ready to assign", isa?.state)
  const cold = await run(lead({ lifecycle_state: "unconsented" }))
  check("an unconsented, unqualified lead is not ready either, and is not called ISA work", !!cold && cold.state !== "ready_for_assignment" && cold.state !== "ai_qualifying" && readinessLabel(cold.state).length > 0, cold?.state)
  const yes = await run(lead({ lifecycle_state: "consented" }))
  check("POSITIVE CONTROL — a lead with a positive reply is \"Ready to assign\"", yes?.state === "ready_for_assignment", yes?.state)
  const qualified = await run(lead({ lifecycle_state: "isa_qualifying", lead_stage: "qualified" }))
  check("POSITIVE CONTROL — a qualified lead is \"Ready to assign\" whatever its lifecycle (the gate's OR)", qualified?.state === "ready_for_assignment", qualified?.state)
  // INTEGRATOR (pass 10): RULE 1 ("AI ISA is still qualifying — wait") ran BEFORE the gate, so a lead that had replied
  // positively but whose enrichment was still pending read "wait" while the assign button (the same gate) took it.
  const pendingYes = await run(lead({ lifecycle_state: "consented", enrichment_status: "pending", lead_score: 20 }))
  check("a positive reply is \"Ready to assign\" even while enrichment is still pending (the gate takes it, so nothing says wait)", pendingYes?.state === "ready_for_assignment", pendingYes?.state)
  const pendingIsa = await run(lead({ lifecycle_state: "isa_qualifying", enrichment_status: "pending", lead_score: 20 }))
  check("POSITIVE CONTROL — an ISA-qualifying lead with enrichment pending still reads AI qualifying", pendingIsa?.state === "ai_qualifying", pendingIsa?.state)
  // PIN MOVED (wave 159 round QZ pass 11, lane YC — OI-P10-3): a lead with NO agent is never "No activity 7+ days" now (its
  // readiness is what a desk seat can do with it: lib/lead-readiness/readiness-labels.ts unassignedReadinessState; its age is
  // a warning). The activity-read rule these two checks prove is unchanged, so they now read it on an ASSIGNED lead, where
  // quiet is still a state. test:wave159-yc holds the no-agent rule.
  const old = lead({ created_at: daysAgo(30), agent_id: "A1" })
  const act = (extra: Row): Row => ({ entity_type: "lead", entity_id: "L1", contact_id: null, activity_type: "call", created_at: daysAgo(1), ...extra })
  const touched = await run(old, [act({})])
  check("activity filed on the lead yesterday (entity_type 'lead') is not \"No activity 7+ days\"", !!touched && touched.state === "assigned_active", touched?.state)
  const audit = await run(old, [act({ activity_type: "readiness_evaluation" })])
  check("this evaluator's own audit row is not activity on the lead", audit?.state === "stalled_no_response", audit?.state)
  check("a refused activity read gives no verdict (never \"nothing logged\")", (await run(old, [], "activities")) === null)

  console.log("\nD · the Lead Desk")
  const page = code("app/leads/page.tsx"), svc = code("lib/application/lead-application-service.ts")
  const DEAD = /setStatusFilter\(\s*"(stale|ghost|ghost_recovery)"/
  check("no tile or strip sets `status` to a value leads.status never holds", !DEAD.test(page))
  check("POSITIVE CONTROL — the finder sees the dead filter", DEAD.test(`onClick={() => setStatusFilter("stale" as any)}`))
  check("the stale and ghost views filter lead_stage and reengagement_status, end to end",
    /leadStage:\s*pipelineFilter === "stale"/.test(page) && /reengagementStatus:\s*pipelineFilter === "ghost"/.test(page) &&
    /eq\("lead_stage", params\.leadStage\)/.test(svc) && /eq\("reengagement_status", params\.reengagementStatus\)/.test(svc))
  const HIDDEN_WORDS = /<span className="[^"]*min-\[\d+px\]:inline[^"]*">\s*(Enrich|Convert|Reject)/
  check("Enrich / Convert / Reject keep their words at every width", !HIDDEN_WORDS.test(page) && /<span>Reject<\/span>/.test(page))
  check("POSITIVE CONTROL — the finder sees a breakpoint-hidden action word", HIDDEN_WORDS.test(`<span className="md:hidden min-[1400px]:inline">Reject</span>`))
  const cards = page.slice(page.indexOf("data-lead-cards"), page.indexOf("data-lead-actions"))
  check("the phone card wraps the email instead of cutting it", /break-all[^>]*>\{lead\.email/.test(cards))
  check("on phones the filter selects sit behind one button that says whether they are open",
    /aria-expanded=\{filtersOpen\}/.test(page) && /aria-controls="lead-desk-filters"/.test(page) && /md:contents/.test(page))
  check("a stale / ghost tile at zero offers nothing to review", (page.match(/"Nothing to review"/g) ?? []).length === 2)

  console.log("\nC · the field contact list")
  const mob = code("app/mobile/contacts/page.tsx"), actions = code("app/actions/contacts.ts")
  check("the loader reads contacts.last_contacted_at", /export async function getContacts\b[\s\S]{0,1500}?last_contacted_at/.test(actions))
  // MOVED (pass 12 rescore, 2026-12-28): the phone list's private lastContactLine became the shared one in lib/format/dates.ts,
  // which the CRM list rows print too (they ROUNDED with formatDistanceToNow and read a day older). The rule held is unchanged —
  // whole days since the stored stamp, none invented — and now it is judged on the survivor both lists import.
  const line = (a: string | null, n: number) => sharedLastContactLine(a, new Date(n))
  check("the phone list and the CRM rows both print the one shared line (lib/format/dates.ts lastContactLine); neither keeps a private copy",
    /import \{ lastContactLine \} from "@\/lib\/format\/dates"/.test(mob) && !/function lastContactLine/.test(mob)
      && /lastContactLine\(contact\.last_contacted_at, new Date\(\)\)/.test(code("app/crm/page.tsx")) && !/"Last contact: " \+ formatDistanceToNow/.test(code("app/crm/page.tsx")))
  const now = Date.parse("2026-12-24T12:00:00Z")
  check("the line says the days since the stored stamp", !!line && line("2026-12-21T12:00:00Z", now) === "Last contact: 3 days ago", line?.("2026-12-21T12:00:00Z", now))
  check("with no stamp it says none is logged, and no date is invented", !!line && /No contact logged/.test(line(null, now)) && !/\d/.test(line(null, now)))
  check("each card renders it from the loader's column", /lastContactedAt:\s*c\.last_contacted_at/.test(mob) && /lastContactLine\(c\.lastContactedAt/.test(mob))
  check("from md the list is columns, not one stretched phone row", /data-mobile-contact-grid/.test(mob) && /md:grid-cols-2/.test(mob))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_XC_PASS" : "WAVE159_XC_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_XC_FAIL"); process.exit(1) })
