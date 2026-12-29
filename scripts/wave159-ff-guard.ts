#!/usr/bin/env tsx
/**
 * scripts/wave159-ff-guard.ts (npm run test:wave159-ff) — WAVE 159 · ROUND QZ · LANE FF.
 *
 * WHAT IT PROVES, by driving the product's own modules (never a copy of them), for the five screens reviewer C failed:
 *   L. THE LEAD DESK (app/leads/page.tsx + app/leads/lead-desk-view.tsx)
 *      L1 the unassigned badge and the "awaiting assignment" line come from ONE tenant-wide pipeline stat
 *         (readLeadDeskStats — exact head counts over the tenant, from the session's brokerage), never from the 10 rows
 *         on the current page nor a limit:1 probe; a refused count fails CLOSED (no number at all);
 *      L2 a lead with no AI score reads "Not scored", never a bare "/5";
 *      L3 an empty tenant gets the intentional empty state (import a CSV or connect a lead source) — "No leads match your
 *         filters" only for a filtered view — and the "Page 1 of 0" clause is gone at total 0;
 *      L4 one primary action "Assign leads (N)", disabled when nothing waits; one name, "Lead Desk", in the H1 and the nav;
 *         "Total Profiles" only on its own (Intelligence) tab.
 *   N. NEWSLETTERS (app/newsletters/*, app/actions/ai-newsletter.ts, lib/kernel/newsletter/section-types.ts)
 *      N1 a sent issue says "Sent <date>" (never "Sends"); N2 a held issue offers "Open issue to fix"; N3 the held reason
 *         with no figure recorded has no hole where the figure goes; N4 the H1 and the nav say "Newsletters";
 *      N5 Generate with no AI gateway: the write action returns a TYPED unavailable result (fail closed — no content), the
 *         wizard says so inline with the way forward; any other failure is unchanged (control).
 *   O. SHOPPING (app/dashboard/offers/*): a real H1 with a primary "Start an offer" (a picker in front of the ONE offer flow),
 *      the outside-offers empty line names its next step, and a refused read never renders as "none".
 *   P. THE PRESENTATION VIEWER: at phone width the header stacks (address kept, actions wrap) and the slide is short enough
 *      that Back / Next land on the first screen.
 *
 * Red at base:  W159FF_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-ff-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-ff-guard.ts
 * Labels:       a check named "CONTROL — …" is expected to hold at base too (or to prove a finder still finds); every other
 *               check is a NEGATIVE that must be red at base.
 * Last lines:   N passed, M failed · WAVE159_FF_PASS | WAVE159_FF_FAIL · BLIND SPOTS
 * Writes nothing anywhere.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159FF_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for scans that look for code tokens only. */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Modules load from ROOT. Next-only specifiers are stubbed; every server action a RENDERED component imports is a stub whose
// answer the guard sets per check (G.__FF.act); the few lib modules the newsletter write action reaches for are SEAMS whose
// exports are read from the real file and answer through G.__FF.over. The write action itself is loaded REAL when the
// guard imports it directly.
const G = globalThis as any
G.__FF = { React: null as any, act: {} as Record<string, (...a: any[]) => any>, over: {} as Record<string, (...a: any[]) => any> }
G.__FF.seam = (file: string, name: string) => {
  const f = (...a: any[]) => { const o = G.__FF.over[`${file}#${name}`]; return o ? o(...a) : undefined }
  return new Proxy(f, { get: (t: any, k: any) => (typeof k === "symbol" || k in t ? Reflect.get(t, k) : String(k)) })
}
const S = "globalThis.__FF"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/leads'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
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
function actionStub(file: string | URL): string {
  return exportNames(file).map((n) => `export const ${n} = async (...a) => { const f = ${S}.act[${JSON.stringify(n)}]; return f ? f(...a) : ({ ok: false, success: false, error: "guard stub" }) }`).join("\n") || "export {}"
}
/** The lib modules the newsletter write action reaches for (session, model, billing, compliance, the writer): seams. */
const SEAMS = [
  "lib/supabase/server.ts", "lib/ai/generate.ts", "lib/ai/resolve-model.ts", "lib/billing/billing-access.ts",
  "lib/identity/get-agent-context.ts", "lib/auth/require-caller.ts", "lib/kernel/brand-compliance.ts",
  "lib/kernel/notification-engine.ts", "lib/kernel/content-creators.ts", "lib/outcomes/reconciliation.ts",
]
function seamStub(rel: string, file: string | URL): string {
  return exportNames(file).map((n) => `export const ${n} = ${S}.seam(${JSON.stringify(rel)}, ${JSON.stringify(n)})`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    const parent = String(ctx?.parentURL ?? "")
    if (parent.startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    for (const rel of SEAMS) if (path === realUrl(rel)) return { url: dataUrl(seamStub(rel, new URL(path))), shortCircuit: true }
    // A server action is stubbed for every importer EXCEPT this guard, which drives the newsletter write action for real.
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path) && !/\/scripts\/wave159-ff-guard\.ts$/.test(parent.split("?")[0])) {
      return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim()
async function quiet(f: () => Promise<any>): Promise<any> {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}
  try { return await f() } finally { console.error = e; console.warn = w; console.log = l }
}

// ── a tiny in-memory `leads` table that answers the supabase head-count shape (and records what it was asked) ─────────
type LeadRow = { brokerage_id: string; is_active: boolean; agent_id: string | null; lifecycle_state?: string; lead_stage?: string; reengagement_status?: string }
function fakeLeadsClient(rows: LeadRow[], opts: { refuseColumn?: string } = {}) {
  const asked: Array<{ table: string; head: boolean; count: string | null; columns: string[] }> = []
  return {
    asked,
    from(table: string) {
      const filters: Array<(r: any) => boolean> = []
      const columns: string[] = []
      let head = false, count: string | null = null
      const q: any = {
        select(_c: string, o?: { count?: string; head?: boolean }) { head = !!o?.head; count = o?.count ?? null; return q },
        eq(c: string, v: unknown) { columns.push(c); filters.push((r) => r[c] === v); return q },
        is(c: string, v: unknown) { columns.push(c); filters.push((r) => (r[c] ?? null) === v); return q },
        not(c: string, op: string, v: unknown) { columns.push(c); filters.push((r) => (op === "is" ? (r[c] ?? null) !== v : r[c] !== v)); return q },
        in(c: string, vs: unknown[]) { columns.push(c); filters.push((r) => vs.includes(r[c])); return q },
        // PIN MOVED (wave 159 round QZ pass 11, lane YC): readLeadDeskStats splits the unassigned count with PostgREST `or`
        // filters (READY_TO_ASSIGN_FILTER, NOT_QUALIFIED_STAGE_FILTER), so the fake answers `or` too — SQL's NULL rules:
        // eq / neq / in never match a NULL, `is.null` does.
        or(expr: string) {
          const terms: string[] = []
          let depth = 0, cur = ""
          for (const ch of expr) { if (ch === "(") depth++; if (ch === ")") depth--; if (ch === "," && depth === 0) { terms.push(cur); cur = "" } else cur += ch }
          if (cur) terms.push(cur)
          const leaf = (r: any, t: string) => {
            const [c, op, ...rest] = t.split("."); const v = rest.join("."); const x = r[c] ?? null
            if (op === "is") return v === "null" ? x === null : String(x) === v
            if (x === null) return false
            if (op === "eq") return String(x) === v
            if (op === "neq") return String(x) !== v
            if (op === "in") return v.replace(/^\(|\)$/g, "").split(",").includes(String(x))
            throw new Error(`fake or(): operator ${op} not modelled`)
          }
          for (const t of terms) columns.push(t.split(".")[0])
          filters.push((r) => terms.some((t) => leaf(r, t)))
          return q
        },
        then(res: (v: any) => any, rej?: (e: any) => any) {
          asked.push({ table, head, count, columns: [...columns] })
          const refused = opts.refuseColumn && columns.includes(opts.refuseColumn)
          const out = refused
            ? { data: null, count: null, error: { message: "permission denied for table leads", code: "42501" } }
            : { data: head ? null : rows.filter((r) => filters.every((f) => f(r))), count: count === "exact" ? rows.filter((r) => filters.every((f) => f(r))).length : null, error: null }
          return Promise.resolve(out).then(res, rej)
        },
      }
      return q
    },
  }
}

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__FF.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`wave159-ff guard · root ${AT_BASE ? `${ROOT} (BASE)` : "HEAD"}`)

  // ═══ L. THE LEAD DESK ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("L1 · the unassigned badge and the awaiting line come from ONE tenant-wide stat — never the page's rows or a limit:1 probe")
  const LD = await load("app/leads/lead-desk-view.tsx")
  if (LD.__err) console.log(`  (${absent("app/leads/lead-desk-view.tsx")}: ${LD.__err})`)
  const T1 = "11111111-1111-4111-8111-111111111111", T2 = "22222222-2222-4222-8222-222222222222", AG1 = "a1a1a1a1-0000-4000-8000-000000000001"
  const rows: LeadRow[] = []
  for (let i = 0; i < 24; i++) rows.push({ brokerage_id: T1, is_active: true, agent_id: null, lifecycle_state: i < 3 ? "isa_qualifying" : "new", lead_stage: i < 2 ? "stale" : "new", reengagement_status: i < 1 ? "active" : "none" })
  for (let i = 0; i < 6; i++) rows.push({ brokerage_id: T1, is_active: true, agent_id: AG1, lead_stage: "working" })
  for (let i = 0; i < 2; i++) rows.push({ brokerage_id: T1, is_active: false, agent_id: null })   // retired — never counted
  for (let i = 0; i < 7; i++) rows.push({ brokerage_id: T2, is_active: true, agent_id: null })    // another tenant — never counted
  const readStats = fn(LD, "readLeadDeskStats")
  const db = fakeLeadsClient(rows)
  const got = readStats ? await readStats(db, { brokerageId: T1, scope: { kind: "brokerage" } }) : null
  check("L1 the tenant-wide stat counts EVERY unassigned active lead of the session's tenant (24 — not the 10 rows a page shows, not the other tenant's 7, not the 2 retired)",
    got?.ok === true && got.stats.unassigned === 24 && got.stats.assigned === 6 && got.stats.isa_working === 3 && got.stats.stale === 2 && got.stats.ghost_recovery === 1, got ?? absent("readLeadDeskStats"))
  check("L1 …as exact HEAD counts, every one pinned to the tenant and to active leads (no row download capped at 1000)",
    // PIN MOVED (wave 159 round QZ pass 11, lane YC): the number of reads is not the rule (lane YC added the ready / AI-qualifying
    // split); that EVERY read is an exact head count pinned to the tenant and to active leads is.
    db.asked.length > 0 && db.asked.every((a) => a.table === "leads" && a.head && a.count === "exact" && a.columns.includes("brokerage_id") && a.columns.includes("is_active")), db.asked)
  const team = readStats ? await readStats(fakeLeadsClient(rows), { brokerageId: T1, scope: { kind: "team", agentIds: [AG1] } }) : null
  check("L1 a TEAM scope counts only its agents' rows (the unassigned pool is the brokerage's, so a team sees 0 of it — the rule the page always had)",
    team?.ok === true && team.stats.assigned === 6 && team.stats.unassigned === 0, team ?? absent("readLeadDeskStats"))
  const refused = readStats ? await readStats(fakeLeadsClient(rows, { refuseColumn: "lead_stage" }), { brokerageId: T1, scope: { kind: "brokerage" } }) : null
  check("L1 FAIL CLOSED — one refused count refuses the whole stat (no badge number at all, never a partial or a 0)", refused?.ok === false && typeof refused.error === "string" && !("stats" in (refused ?? {})), refused ?? absent("readLeadDeskStats"))
  const noTenant = readStats ? await readStats(fakeLeadsClient(rows), { brokerageId: "", scope: null }) : null
  check("L1 FAIL CLOSED — no brokerage on the session reads nothing", noTenant?.ok === false, noTenant ?? absent("readLeadDeskStats"))
  check("CONTROL — the fake table honours its filters (asked for the OTHER tenant it answers that tenant's 7)",
    !readStats || ((await readStats(fakeLeadsClient(rows), { brokerageId: T2, scope: { kind: "brokerage" } })) as any)?.stats?.unassigned === 7)

  // the page: no limit:1 probe, no page-row awaiting count; both read the one stat
  const leadsPage = tokens("app/leads/page.tsx"), leadsPageCode = code("app/leads/page.tsx")
  const PROBE = /\blistUnassignedLeads\s*\(\s*\{[^}]*\blimit\s*:\s*1\b/
  const PAGE_ROW_AWAITING = /\bleads\.filter\(\s*\(?\s*(\w+)(?:\s*:\s*any)?\s*\)?\s*=>\s*!\s*\(?\s*\1\.(?:agent_id|assigned_agent_id)\b/
  const BASE_SHAPE = stripComments(`
        listUnassignedLeads({ brokerageId: userRow.brokerage_id, limit: 1 })
          .then((r) => setUnassignedCount(r.total ?? (r.leads?.length ?? 0)))
                    {leads.filter((l: any) => !(l.agent_id || l.assigned_agent_id)).length} awaiting assignment`)
  check("CONTROL — the finders still find the defect: the limit:1 badge probe and the page-row awaiting count (the base page's own shape)", PROBE.test(BASE_SHAPE) && PAGE_ROW_AWAITING.test(BASE_SHAPE))
  check("L1 the Lead Desk page has NO limit:1 badge probe and NO awaiting count computed from the current page's rows (stripped, strings blanked)",
    !!leadsPage && !PROBE.test(leadsPage) && !PAGE_ROW_AWAITING.test(leadsPage), leadsPage ? "a page-scoped count is still there" : absent("app/leads/page.tsx"))
  // PIN MOVED (wave 159 round QZ pass 11, lane YC — OI-P10-3): the header also takes the stat's ready-to-assign split
  // (assignable=), and the awaiting line takes the whole stat to print its split. Still the one stat, never the page's rows.
  check("L1 …the badge, the awaiting line and the queues all read the one stat (readLeadDeskStats → LeadDeskHeader unassigned= / assignable= · awaitingAssignmentLine)",
    /readLeadDeskStats\(/.test(leadsPage) && /<LeadDeskHeader\b[\s\S]{0,400}?unassigned=\{pipelineStats\s*\?\s*pipelineStats\.unassigned\s*:\s*null\}/.test(leadsPageCode) &&
    /<LeadDeskHeader\b[\s\S]{0,500}?assignable=\{pipelineStats\s*\?\s*pipelineStats\.ready_to_assign\s*:\s*null\}/.test(leadsPageCode) && /awaitingAssignmentLine\(pipelineStats\)/.test(leadsPageCode))

  section("L2–L4 · the score, the empty tenant, the one action, the one name")
  const fmt = fn(LD, "formatAiScore")
  check("L2 a lead with NO AI score reads \"Not scored\" — never a bare \"/5\"", fmt?.(null)?.text === "Not scored" && fmt?.(undefined)?.scored === false && !/\/5/.test(fmt?.(null)?.text ?? "/5"), fmt ? fmt(null) : absent("formatAiScore"))
  check("CONTROL — a scored lead still reads \"N/5\"", !fmt || (fmt(4).text === "4/5" && fmt(0).text === "0/5"))
  check("L2 the table and the phone cards print the score through formatAiScore (no `{lead.ai_score}/5` left)", /formatAiScore\(lead\.ai_score\)/.test(leadsPageCode) && !/\{\s*lead\.ai_score\s*\}\s*\/5/.test(leadsPageCode))
  const emptyKind = fn(LD, "leadDeskEmptyKind")
  check("L3 an empty tenant with no filter set is \"no-leads\" — not \"No leads match your filters\"", emptyKind?.({ total: 0, filtersActive: false, error: null }) === "no-leads", absent("leadDeskEmptyKind"))
  check("CONTROL — a filtered empty view is \"no-match\", a refused list is neither, a list with rows has no empty state",
    !emptyKind || (emptyKind({ total: 0, filtersActive: true, error: null }) === "no-match" && emptyKind({ total: 0, filtersActive: false, error: "refused" }) === null && emptyKind({ total: 3, filtersActive: false, error: null }) === null))
  const Empty = LD.LeadDeskEmptyState
  const emptyHtml = Empty ? render(h(Empty, { kind: "no-leads", onClearFilters: () => {}, importControl: h("button", null, "Import CSV") })) : ""
  check("L3 the empty state says \"No leads yet — import a CSV or connect a lead source\" and offers both (import, and a link to the lead sources)",
    /No leads yet — import a CSV or connect a lead source/.test(visible(emptyHtml)) && /Import CSV/.test(emptyHtml) && /href="\/dashboard\/settings\/integrations\/lead-sources"/.test(emptyHtml) && existsSync(join(ROOT, "app/dashboard/settings/integrations/lead-sources/page.tsx")), visible(emptyHtml).slice(0, 200) || absent("LeadDeskEmptyState"))
  check("L3 the page mounts that empty state in the table and the phone list (stripped)", (leadsPageCode.match(/<LeadDeskEmptyState\b/g) ?? []).length >= 2 && /leadDeskEmptyKind\(/.test(leadsPageCode))
  const clause = fn(LD, "leadPageClause")
  check("L3 at total 0 the page clause is gone (never \"Page 1 of 0\")", clause?.({ total: 0, page: 1, totalPages: 0 }) === "", clause ? clause({ total: 0, page: 1, totalPages: 0 }) : absent("leadPageClause"))
  check("CONTROL — with leads the clause still reads \"Page 2 of 3\"", !clause || clause({ total: 25, page: 2, totalPages: 3 }) === "Page 2 of 3")

  const Header = LD.LeadDeskHeader
  // PIN MOVED (wave 159 round QZ pass 11, lane YC — OI-P10-3, "the Lead Desk counts what a desk seat can act on now"): the
  // Assign button counts the unassigned leads the assignment gate takes now (`assignable`), not every unassigned lead. Still
  // the tenant-wide stat; test:wave159-yc holds the count rule against the row labels.
  const hdr = (unassigned: number | null, total = 24, assignable: number | null = unassigned) => Header ? render(h(Header, { total, page: 1, totalPages: Math.ceil(total / 10), unassigned, assignable, onAssign: () => {}, renderImport: (p: boolean) => h("button", { "data-import": p ? "primary" : "secondary" }, "Import CSV") })) : ""
  const waiting = hdr(24, 24, 6), none = hdr(0), empty = hdr(0, 0)
  const assignBtn = (html: string) => /<button[^>]*data-assign-leads[^>]*>[\s\S]*?<\/button>/.exec(html)?.[0] ?? ""
  check("L4 ONE primary action while leads are ready: \"Assign leads (6)\" (the tenant-wide ready count), Import secondary",
    /Assign leads \(6\)/.test(visible(assignBtn(waiting))) && /data-import="secondary"/.test(waiting), visible(waiting).slice(0, 200) || absent("LeadDeskHeader"))
  check("L4 with nothing to assign, Assign is DISABLED (no count) and Import is the primary",
    /\bdisabled\b/.test(assignBtn(none)) && !/\(\d+\)/.test(visible(assignBtn(none))) && /data-import="primary"/.test(none), assignBtn(none) || absent("LeadDeskHeader"))
  check("L4 the H1 is \"Lead Desk\"; at total 0 the header reads \"0 total leads\" with no page clause", /<h1[^>]*>Lead Desk<\/h1>/.test(waiting) && /0 total leads/.test(visible(empty)) && !/Page \d/.test(visible(empty)), visible(empty).slice(0, 160) || absent("LeadDeskHeader"))
  check("L4 the header STACKS below sm (flex-col, sm:flex-row) so the actions never run off a 390px screen", /data-lead-desk-header/.test(waiting) && /class="[^"]*\bflex-col\b[^"]*\bsm:flex-row\b[^"]*"[^>]*data-lead-desk-header/.test(waiting))
  check("L4 the page mounts that header (stripped) and its own H1 is gone (one name)", /<LeadDeskHeader\b/.test(leadsPageCode) && !/Lead Management/.test(leadsPageCode))
  // "Total Profiles" lives on the Intelligence tab only — the Leads tab no longer repeats it beside "24 total leads".
  const leadsTabAt = leadsPageCode.search(/<TabsContent\s+value="leads"/)
  const nextTabAt = leadsTabAt < 0 ? -1 : leadsPageCode.slice(leadsTabAt + 10).search(/<TabsContent\s/) + leadsTabAt + 10
  const leadsTab = leadsTabAt >= 0 && nextTabAt > leadsTabAt ? leadsPageCode.slice(leadsTabAt, nextTabAt) : ""
  check("L4 \"Total Profiles\" is on its own (Intelligence) tab only — the Leads tab does not repeat it (stripped: the tombstone naming the survivor is not UI)",
    !!leadsTab && !/Total Profiles/.test(leadsTab) && /Total Profiles/.test(leadsPageCode.slice(nextTabAt)), leadsTab ? "the Leads tab still renders Total Profiles" : "the Leads tab was not found")
  const awaitLine = fn(LD, "awaitingAssignmentLine")
  // PIN MOVED (wave 159 round QZ pass 11, lane YC — OI-P10-3): the line takes the stat and splits it; the rule held here is
  // still "the stat's own number, and nothing at 0 or unread". test:wave159-yc holds the split's words against the row labels.
  const split = { unassigned: 24, ready_to_assign: 6, ai_qualifying: 13, not_qualified: 5 }
  const awaited = String(awaitLine?.(split) ?? "")
  check("L1 the awaiting line is the stat's number (24 unassigned, split 6 / 13 / 5), and nothing at 0 or unread",
    /^24 unassigned\b/.test(awaited) && /\b6 ready to assign\b/.test(awaited) && /\b13 AI qualifying\b/.test(awaited) && /\b5 not qualified yet\b/.test(awaited) &&
    awaitLine?.({ unassigned: 0, ready_to_assign: 0, ai_qualifying: 0, not_qualified: 0 }) === null && awaitLine?.(null) === null, awaited || absent("awaitingAssignmentLine"))

  // nav: one name per screen
  const NAV = await load("app/config/navigation-config.ts")
  const items: Array<{ href: string; label: string }> = []
  const walk = (v: any, seen = new Set<any>()) => { if (!v || typeof v !== "object" || seen.has(v)) return; seen.add(v); if (typeof v.href === "string" && typeof v.label === "string") items.push({ href: v.href, label: v.label }); for (const k of Object.keys(v)) walk(v[k], seen) }
  walk(NAV.NAVIGATION_BY_ROLE)
  const leadsNav = items.filter((i) => i.href === "/leads"), nlNav = items.filter((i) => i.href === "/newsletters")
  check(`L4 every nav entry for /leads is labelled "Lead Desk" (${leadsNav.length} entries across the role navs)`, leadsNav.length > 0 && leadsNav.every((i) => i.label === "Lead Desk"), [...new Set(leadsNav.map((i) => i.label))])
  check(`N4 every nav entry for /newsletters is labelled "Newsletters" (${nlNav.length} entries)`, nlNav.length > 0 && nlNav.every((i) => i.label === "Newsletters"), [...new Set(nlNav.map((i) => i.label))])
  const NAV_LINE = /\{[^{}]*label:\s*'([^']*)'[^{}]*href:\s*'\/(leads|newsletters)'[^{}]*\}/g
  const navLabels = [...code("app/config/navigation-config.ts").matchAll(NAV_LINE)].map((m) => `${m[2]}=${m[1]}`)
  check("L4/N4 …including entries in lists that are not exported (stripped source: every literal for /leads and /newsletters)",
    navLabels.length > 0 && navLabels.every((l) => l === "leads=Lead Desk" || l === "newsletters=Newsletters"), navLabels)
  check("CONTROL — the nav-literal finder still reads a label (the base spelling is found)", [..."{ id: 'leads', label: 'Lead Intelligence', href: '/leads', icon: 'Brain' }".matchAll(NAV_LINE)].length === 1)

  // ═══ N. NEWSLETTERS ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("N1–N4 · the newsletter list: the tense, the held issue's way out, the hold without its figure, the one name")
  const ST = await load("lib/kernel/newsletter/section-types.ts")
  const hold = fn(ST, "newsletterHoldInWords")
  const bare = hold ? String(hold("editorial_review:figure_not_in_reading")) : ""
  check("N3 a held reason recorded WITHOUT its figure has no hole (no \"states , which\") and says \"a figure\"",
    !!bare && !/states\s*,/.test(bare) && !/\(\s*\)/.test(bare) && /The market section states a figure that is not in this month's market reading\. Use the reading's figure or remove it\./.test(bare), bare || absent("newsletterHoldInWords"))
  const bareListing = hold ? String(hold("editorial_review:figure_not_on_listing")) : ""
  check("N3 …the same for the listing spotlight's price and an unsourced figure with no module or figure", !/states\s*,/.test(bareListing) && /states a price that is not the listing's current price/.test(bareListing) && !/\(\s*\)|The\s+states/.test(String(hold?.("editorial_review:unsourced_figure") ?? "The  states ()")), bareListing)
  const withFig = hold ? String(hold("editorial_review:source_fidelity:figure_not_in_reading:$699,000")) : ""
  check("CONTROL — with its figure recorded the sentence still quotes it (\"states $699,000, which is not in …\")", !hold || /states \$699,000, which is not in this month's market reading/.test(withFig), withFig)

  const NV = await load("lib/kernel/newsletter/section-types.ts") // the newsletter screen's words MOVED here from app/newsletters/newsletter-view.ts (wave 159 QZ lane FK, import budget)
  const timing = fn(NV, "campaignTimingLine")
  const NOW = new Date("2026-12-16T12:00:00Z")
  check("N1 a SENT issue's line is \"Sent <date>\" — never \"Sends\"", /^Sent [A-Z][a-z]{2} \d{1,2}, 2026 at /.test(String(timing?.({ status: "sent", send_date: "2026-11-20T15:00:00Z" }, NOW))), timing ? timing({ status: "sent", send_date: "2026-11-20T15:00:00Z" }, NOW) : absent("campaignTimingLine"))
  check("CONTROL — a scheduled issue still \"Sends <date>\"; a past-due unsent one \"Was due\"; no date → nothing",
    !timing || (/^Sends /.test(timing({ status: "scheduled", send_date: "2026-12-20T15:00:00Z" }, NOW)) && /^Was due /.test(timing({ status: "scheduled", send_date: "2026-12-01T15:00:00Z" }, NOW)) && timing({ status: "draft", send_date: null }, NOW) === null))

  const UI = await load("app/newsletters/newsletters-client.tsx")
  if (UI.__err) console.log(`  (newsletter screen did not load: ${UI.__err})`)
  const Page = UI.NewslettersClient
  const campaigns = [
    { id: "c-sent", status: "sent", open_rate: 0.41, campaign_name: "November market note", subject_line: "November market note", created_at: "2026-11-18T10:00:00Z", send_date: "2026-11-20T15:00:00Z" },
    { id: "c-held", status: "deferred", approval_status: "pending_review", defer_reason: "editorial_review:figure_not_in_reading", open_rate: null, campaign_name: "December in the Harbor", subject_line: "December in the Harbor", created_at: "2026-12-10T10:00:00Z", send_date: null },
  ]
  const nlHtml = Page ? render(h(Page, { userId: "u-1", agentId: "a-1", brokerageId: T1, stats: { activeCampaigns: 0, totalSubscribers: 5, avgOpenRate: null, totalCampaigns: 2 }, campaigns })) : ""
  const nlText = visible(nlHtml)
  check("N4 the screen's H1 is \"Newsletters\" (the nav's name for it)", /<h1[^>]*>Newsletters<\/h1>/.test(nlHtml), (/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(nlHtml)?.[1] ?? nlText.slice(0, 120)) || absent("NewslettersClient"))
  check("N1 the sent issue's row says \"Sent Nov …\" and no row says \"Sends\"", /Sent Nov \d{1,2}, 2026/.test(nlText) && !/\bSends\b/.test(nlText), nlText.slice(0, 300))
  const fixBtn = /<[^>]*data-open-issue-to-fix[^>]*>[\s\S]*?<\/div>/.exec(nlHtml)?.[0] ?? ""
  check("N2 the HELD issue offers \"Open issue to fix\" — not only a trash can", /Open issue to fix/.test(visible(fixBtn)), fixBtn || nlText.slice(0, 300))
  check("N3 …and its hold line on the list has no hole where the figure goes", /states a figure that is not in this month's market reading/.test(nlText) && !/states\s*,/.test(nlText))
  check("N2 the fix path re-opens the ONE wizard over the issue's own stored sections and saves through the same upsert (campaignId) — never a second editor (stripped)",
    /handleOpenIssueToFix\b[\s\S]{0,900}?getNewsletters\(\)[\s\S]{0,900}?storedIssueSections\(/.test(code("app/newsletters/newsletters-client.tsx")) && /campaignId:\s*wizard\.fixingCampaignId/.test(code("app/newsletters/newsletters-client.tsx")))
  const sp = code("app/newsletters/subscribers-panel.tsx")
  check("N the empty subscribers line links to adding a contact (/crm/contacts/new) — a next step, not a dead end",
    /No contacts with an email address are available to add\.[\s\S]{0,300}?href="\/crm\/contacts\/new"[\s\S]{0,200}?Add a contact/.test(sp) && existsSync(join(ROOT, "app/crm/contacts/new/page.tsx")))

  section("N5 · Generate with no AI gateway: a TYPED unavailable result, said inline, fail closed")
  const ACT = await load("app/actions/ai-newsletter.ts")
  if (ACT.__err) console.log(`  (write action did not load: ${ACT.__err})`)
  const write = fn(ACT, "aiWriteNewsletterContent")
  G.__FF.over["lib/auth/require-caller.ts#getStaffAgentContext"] = async () => ({ isAuthenticated: true, userId: "u-1", brokerageId: T1, agentId: "a-1" })
  let writerThrows: unknown = null
  let writerCalls = 0
  G.__FF.over["lib/kernel/content-creators.ts#authorNewsletterContent"] = async () => { writerCalls++; if (writerThrows) throw writerThrows; return { success: true, sections: [{ type: "lead", title: "x", content: "y" }] } }
  const drive = async (err: unknown) => { writerThrows = err; try { return write ? await quiet(() => write({ topic: "December in the Harbor" })) : null } catch (e) { return { THREW: String((e as Error)?.message ?? e) } } }
  const noKey = await drive(new Error("AI_GATEWAY_API_KEY is not configured. Cannot call model: fixture/model"))
  check("N5 a missing gateway key returns { success:false, unavailable:true } with plain words that name the way forward — no content, no raw key name",
    noKey?.success === false && noKey?.unavailable === true && /isn't available/.test(noKey?.error ?? "") && /Write the sections yourself/.test(noKey?.error ?? "") && !/AI_GATEWAY_API_KEY/.test(noKey?.error ?? "") && !noKey?.sections && !noKey?.content, noKey ?? absent("aiWriteNewsletterContent"))
  const gwAuth = Object.assign(new Error("Invalid API key"), { name: "GatewayAuthenticationError", type: "authentication_error", statusCode: 401 })
  const refusedKey = await drive(new Error("generation failed", { cause: gwAuth }))
  check("N5 …and so does the gateway REFUSING the workspace's credentials (an authentication error anywhere on the cause chain)", refusedKey?.success === false && refusedKey?.unavailable === true, refusedKey)
  const other = await drive(new Error("connection reset by peer"))
  check("CONTROL — any other failure is NOT \"unavailable\": it still goes to the generic handled error", other?.success === false && other?.unavailable === undefined && typeof other?.error === "string", other)
  G.__FF.over["lib/auth/require-caller.ts#getStaffAgentContext"] = async () => ({ isAuthenticated: false })
  const before = writerCalls
  const anon = await drive(new Error("AI_GATEWAY_API_KEY is not configured"))
  check("CONTROL — no session is still \"Unauthorized\" and the writer is never reached", anon?.success === false && anon?.error === "Unauthorized" && anon?.unavailable === undefined && writerCalls === before, anon)
  const words = fn(NV, "aiWritingUnavailableWords")
  check("N5 the wizard reads the typed result (and only it) into its words", words?.(noKey ?? { success: false, unavailable: true, error: "x" }) === (noKey?.error ?? "x") && words?.(other ?? { success: false, error: "y" }) === null && words?.({ success: true }) === null, absent("aiWritingUnavailableWords"))
  const Intro = UI.ContentStepIntro
  const introOff = Intro ? render(h(Intro, { sectionCount: 3, generating: false, unavailable: noKey?.error ?? "AI writing isn't available.", onGenerate: () => {}, onWriteByHand: () => {} })) : ""
  check("N5 the wizard SAYS it inline, persistently (role=status): AI writing didn't run, nothing was written, and offers \"Write the sections myself\" and a retry — no spinner",
    /role="status"/.test(introOff) && /AI writing didn't run, so no content was written\./.test(visible(introOff)) && /Write the sections myself/.test(introOff) && /Try AI writing again/.test(introOff) && !/animate-spin/.test(introOff) && !/Generating/.test(introOff), visible(introOff).slice(0, 240) || absent("ContentStepIntro"))
  const introOn = Intro ? render(h(Intro, { sectionCount: 3, generating: false, unavailable: null, onGenerate: () => {}, onWriteByHand: () => {} })) : ""
  check("CONTROL — with AI available the step still offers Generate Content (and writing by hand)", !Intro || (/Generate Content/.test(introOn) && /Write them myself/.test(introOn)))
  const cli = code("app/newsletters/newsletters-client.tsx")
  check("N5 the generate handler checks the typed result FIRST and keeps it on the card (no toast, no pretend content), and the step mounts the intro with it (stripped)",
    /const\s+unavailableWords\s*=\s*aiWritingUnavailableWords\(result\)\s*if\s*\(unavailableWords\)\s*\{\s*setAiUnavailable\(unavailableWords\)\s*\}\s*else\s+if\s*\(result\.success\b/.test(cli),
    "the handler does not branch on the typed result before success")
  check("N5 …and the step's intro is given it (unavailable={aiUnavailable})", /<ContentStepIntro\b[\s\S]{0,300}?unavailable=\{aiUnavailable\}/.test(cli))
  const complete = fn(NV, "contentStepComplete")
  check("N5 FAIL CLOSED — the content step cannot advance on no sections or a blank one (a hand-written issue must be written)",
    complete?.([], "Subject") === false && complete?.([{ type: "a", title: "a", content: "  " }], "Subject") === false && complete?.([{ type: "a", title: "a", content: "Written." }], "Subject") === true, absent("contentStepComplete"))

  // ═══ O. SHOPPING ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("O · the buyer offers desk: a real heading, one primary \"Start an offer\", next steps, refusals never read as none")
  G.__FF.over["lib/supabase/server.ts#createClient"] = async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u-1" } }, error: null }) } })
  const OP = await load("app/dashboard/offers/page.tsx")
  if (OP.__err) console.log(`  (offers page did not load: ${OP.__err})`)
  const offersPage = async () => { try { return OP.default ? render(await OP.default()) : "" } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 200)}` } }
  G.__FF.act.listPendingOfferIntentsForAgent = async () => ({ success: true, intents: [] })
  G.__FF.act.listOutsideOffers = async () => ({ success: true, threads: [] })
  const okHtml = await offersPage()
  const okText = visible(okHtml)
  check("O the page has a REAL H1 (text-2xl, bold) and its two sections are H2s", /<h1 class="[^"]*\btext-2xl\b[^"]*\bfont-bold\b[^"]*">Buyer Offer Requests<\/h1>/.test(okHtml) && (okHtml.match(/<h2\b/g) ?? []).length >= 2, (/<h1[^>]*>[\s\S]*?<\/h1>/.exec(okHtml)?.[0] ?? okText.slice(0, 160)) || absent("offers page"))
  const startBtns = okHtml.match(/<button[^>]*data-start-offer[^>]*>[\s\S]*?<\/button>/g) ?? []
  check("O the header carries ONE primary \"Start an offer\" (the subtitle's \"start the offer yourself\" is now a button)", startBtns.length >= 1 && visible(startBtns[0] ?? "") === "Start an offer" && /\bbg-primary\b/.test(startBtns[0] ?? ""), startBtns[0] ?? okText.slice(0, 200))
  check("O the header stacks below sm (flex-col, sm:flex-row) so the H1 is never squeezed beside the button at 390", /<div class="[^"]*\bflex-col\b[^"]*\bsm:flex-row\b[^"]*"><div class="min-w-0"><h1/.test(okHtml))
  // Wave 159 round QZ (lane FR-C): the pin moved from "…on an outside listing" to the label that names how this button differs
  // from the header's one start action. The rule is unchanged: the empty line names its next step and offers the same picker.
  check("O the outside-offers empty line NAMES its next step and offers the same picker", /Next step: start an offer for a buyer, then enter the address of the property listed elsewhere/.test(okText) && startBtns.length >= 2 && /Start an offer on a home listed by another brokerage/.test(okText), okText.slice(-400))
  check("O the buyer-requests empty line says how a request arrives (the buyer's portal) and the way to start one", /A request lands here when one of your buyers presses .submit an offer. in their buyer portal/.test(okText))
  // StartOfferButton MOVED into outside-offer-threads.tsx (wave 159 QZ lane FK, import budget): the picker is the file's
  // tail from its own first helper, newOfferHref, on. Fail closed — no helper, nothing to judge, every check below is red.
  const oot = code("app/dashboard/offers/outside-offer-threads.tsx")
  const sobAt = oot.indexOf("function newOfferHref(")
  const sob = sobAt < 0 ? "" : oot.slice(sobAt)
  check("O POSITIVE CONTROL: the picker slice is the picker — it holds StartOfferButton and none of the outside-offer cards before it",
    /export function StartOfferButton\(/.test(sob) && !/listOutsideOffers|AddendumSignaturePanel/.test(sob), sob.slice(0, 120) || absent("newOfferHref in outside-offer-threads.tsx"))
  check("O \"Start an offer\" is only a PICKER in front of the ONE offer flow: it lists the session's buyers (getContacts) and links to /crm/contacts/[id]/offers/new — it writes no offer",
    /getContacts\(\{\s*limit:\s*500\s*\}\)/.test(sob) && /`\/crm\/contacts\/\$\{encodeURIComponent\(contactId\)\}\/offers\/new`/.test(sob) && existsSync(join(ROOT, "app/crm/contacts/[contactId]/offers/new/page.tsx")) && !/\.from\(|\.insert\(|createOffer|submitOffer/.test(blankStrings(sob)) && /isBuyer\(c\.contact_type\)/.test(sob))
  check("O …and a refused contacts read is shown as the refusal, never as \"no buyers\" (stripped)", /if\s*\(!res\.success\)\s*\{\s*setError\(/.test(sob) && /error\s*\?\s*"No buyers can be shown until your contacts load\."/.test(sob))
  G.__FF.act.listPendingOfferIntentsForAgent = async () => ({ success: false, error: "Your buyers' requests could not be read.", intents: [] })
  const refusedHtml = visible(await offersPage())
  check("O a REFUSED requests read shows the refusal and NOT \"No pending buyer offer requests\" under it", /Your buyers' requests could not be read\./.test(refusedHtml) && !/No pending buyer offer requests/.test(refusedHtml), refusedHtml.slice(0, 300))
  G.__FF.act.listPendingOfferIntentsForAgent = async () => ({ success: true, intents: [] })
  G.__FF.act.listOutsideOffers = async () => ({ success: false, error: "Your outside offers could not be read.", threads: [] })
  const refusedOut = visible(await offersPage())
  check("O …and the same for the outside offers (the refusal, not \"No offers on outside listings yet\")", /Your outside offers could not be read\./.test(refusedOut) && !/No offers on outside listings yet/.test(refusedOut), refusedOut.slice(-300))
  check("CONTROL — the empty lines still render when the reads succeed and are empty", /No pending buyer offer requests/.test(okText) && /No offers on outside listings yet/.test(okText))

  // ═══ P. THE PRESENTATION VIEWER ═══════════════════════════════════════════════════════════════════════════════════════
  section("P · the presentation viewer at 390: the header stacks, the address stays, Back / Next on the first screen")
  const PV = await load("app/dashboard/listings/presentations/[id]/presentation-viewer.tsx")
  if (PV.__err) console.log(`  (viewer did not load: ${PV.__err})`)
  const pres = {
    id: "p-1", propertyAddress: "120 Marsh Hawk Lane, Port Wren, FL", state: "FL", appointmentAt: null, builtAt: "2026-12-01T10:00:00Z",
    cmaSnapshot: { low: 600000, mid: 650000, high: 700000, confidence: 0.7, narrative: "" }, netSheet: [], marketingPlan: null,
    slideDeck: [{ title: "Pricing Your Home", layout: "title", content: { propertyAddress: "120 Marsh Hawk Lane, Port Wren, FL", subtitle: "Strategy + marketing + net to you" } }, { title: "Next steps", layout: "next-steps", content: { steps: [] } }],
    packetDocumentId: null, status: "built", agentName: "Jordan Reyes", brokerageName: "Larkhaven Realty Group", presentationType: "listing", sellerShareUrl: null, sellerShareNote: "No seller on record — no private link.",
  }
  const pvHtml = PV.default ? render(h(PV.default, { presentation: pres })) : ""
  const headerRow = /<div class="mx-auto max-w-5xl px-4 py-3 ([^"]*)"/.exec(pvHtml)?.[1] ?? ""
  // Round QZ (lane FR-B): the rule this check holds — the address keeps its own full-width row, never squeezed by the actions — now
  // holds at EVERY width. From sm up the header went back to one row, and at 1440 the seller note (a full sentence that could not
  // shrink) pushed the address off the left edge and Present off the right, with the page scrolling sideways (reviewer S3). The pin
  // moves from "stacks below sm" to "stacks at every width": flex-col, and no breakpoint turns it back into one row.
  check("P the header STACKS at every width (flex-col, no sm/md/lg flex-row) — the address keeps its own full-width row, the actions wrap beneath it", /\bflex-col\b/.test(headerRow) && !/\b(?:sm|md|lg|xl):flex-row\b/.test(headerRow), headerRow || (pvHtml.slice(0, 200) || absent("PresentationViewer")))
  check("P the slide count and Present stay together at the end of the actions row and never shrink (the seller note beside them wraps)", /data-presentation-actions[^>]*>[\s\S]*?<div class="[^"]*\bshrink-0\b[^"]*">[\s\S]*?\d+ \/ \d+[\s\S]*?Present/.test(pvHtml), pvHtml.slice(pvHtml.indexOf("data-presentation-actions"), pvHtml.indexOf("data-presentation-actions") + 600))
  const actionsRow = /<div class="([^"]*)"[^>]*data-presentation-actions/.exec(pvHtml)?.[1] ?? /<div class="(flex items-center gap-2 shrink-0)">/.exec(pvHtml)?.[1] ?? ""
  check("P the actions (the seller note, the slide count, Present) WRAP under the address instead of running off the right edge", /\bflex-wrap\b/.test(actionsRow) && !/(^|\s)shrink-0(\s|$)/.test(actionsRow), actionsRow)
  check("P the agent line truncates on one line (it wrapped one word per line)", /<p class="text-xs text-muted-foreground truncate">Jordan Reyes · Larkhaven Realty Group<\/p>/.test(pvHtml))
  // Round QZ pass 2 (lane FQ2): the frame is a SLIDE's shape now — 16:9, growing only for content — not a viewport-height box
  // (min-h 60vh drew a ~1,570 px cover, 80% blank, in a tall window; reviewer S3). The rule this check holds is unchanged — the
  // slide is short and less padded on a phone so Back / Next land on the first screen — and a 16:9 frame at 390 is ~200 px; the
  // pin moves from the vh classes to the frame's shape, and refuses any viewport-height minimum coming back.
  const card = /<div[^>]*\bclass="([^"]*)"[^>]*data-slide-card/.exec(pvHtml)?.[1] ?? ""
  check("P the slide keeps a slide's shape (16:9, aspect-video — no viewport-height minimum) and is less padded on a phone (p-5; p-12 from sm) so Back / Next land on the first screen", /\baspect-video\b/.test(card) && !/\bmin-h-\[\d+vh\]/.test(card) && /\bp-5\b/.test(card) && /\bsm:p-12\b/.test(card), card)
  check("P the back control has an accessible name", /<a[^>]*href="\/dashboard\/listings"[^>]*aria-label="Back to listings"|<a[^>]*aria-label="Back to listings"[^>]*href="\/dashboard\/listings"/.test(pvHtml))
  check("CONTROL — the 159K3 handoff on this screen is intact (the buyer's pack door and its label)", /createBuyerConsultationPackAction\(\{ presentationId: presentation\.id \}\)/.test(code("app/dashboard/listings/presentations/[id]/presentation-viewer.tsx")) && /Prepare the buyer's pack/.test(code("app/dashboard/listings/presentations/[id]/presentation-viewer.tsx")))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_FF_PASS" : "WAVE159_FF_FAIL")
  console.log([
    "BLIND SPOTS: screens are server-rendered with react-dom/server — no click is driven, so the wizard's Generate → inline notice",
    "and Open issue to fix → wizard paths are proven by their parts (the real action's typed result, the real component, and the",
    "stripped wiring), not by an end-to-end click; layout fixes are judged by their classes, not by a browser at 390px; the",
    "pipeline stat runs over an in-memory head-count stand-in (no PostgREST, no row security); the launchers' own positions and",
    "the shell's top bar are lane FC's and are not judged here; the buyer picker's dialog is closed in a server render, so its",
    "list is judged by its stripped source.",
  ].join(" "))
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("WAVE159_FF_FAIL"); process.exit(1) })
