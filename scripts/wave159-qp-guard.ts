/**
 * scripts/wave159-qp-guard.ts — WAVE 159 ROUND QZ, LANE QP (gate QZ06; EVAL-SPEC EV-PRIV-01..05).
 *
 *   QZ06 — platform support diagnoses a customer's business WITHOUT act-as: a paginated, filtered directory; a drill-in opened
 *          only under a RECORDED grant that names a purpose and a case; one audit row per view (written before the read); provider
 *          secrets and payment instruments redacted; no bulk export; step-up for sensitive writes; "what this user sees" computed
 *          from the user's seat with no impersonation; an act-as reason that comes from the case, never a hard-coded string; and a
 *          forged platform_role / identity field in a body (or a platform role on a TENANT user's own row) refused.
 *
 * Every rule DRIVES the real product doors (app/actions/superadmin/brokerage-management.ts, app/actions/superadmin/impersonation.ts,
 * app/api/superadmin/tenant-export/[brokerageId]/route.ts, imported from ROOT) on the in-memory client (scripts/in-memory-supabase.ts),
 * with only the session seams stubbed (createClient / createServiceClient / next/*). Receipts are read back from the in-memory
 * tables. Source checks read comment-stripped source (scripts/strip-comments.ts) and carry a positive control. No live database,
 * no provider, no send, no model. Dates derive from the run's own clock. Nothing is written inside the repository.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-qp-guard.ts
 * Red at base:  W159QP_ROOT=<pre-lane tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-qp-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { type MemClient, type Row } from "./in-memory-supabase"
// The world (three customers and a demo, tenant users, platform staff, planted secrets): ONE fixture, read by this guard and by
// scripts/wave159-qp-screens.ts.
import {
  id, BA, LA1, U_OWN, U_SUP, AG1, T_OPEN, LS_A1, RUN, at, NOTE, PLANTED, CONSUMER_EMAIL, FILLER, seedOf, world, rowsOf, audit, sessionsOf, BB, BC, BDEMO, LA2, LB1, LC1, U_ADM, U_AG1, U_AG2, U_FORGED, U_AGB, U_SUP2, U_MKT, U_SUPER, AG2, AGB, T_OTHER, T_CLOSED, T_INTERNAL, F_OPEN, E_OPEN, LS_A2, LS_B1,
} from "./wave159-qp-world"

const ROOT = process.env.W159QP_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}
/** Plain English for a person: no snake_case token, no raw uuid. */
const ENGLISH = (s: unknown) => typeof s === "string" && s.length > 0 && !/\b[a-z]+_[a-z_]+\b/.test(s) && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(s)

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__QP = { mem: null as MemClient | null, authUser: null as null | { id: string; email: string; last_sign_in_at?: string } }
const S = "globalThis.__QP"
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.authUser }, error: null }) }, from: (t) => ${S}.mem.from(t) } }; export async function createServerClient(){ return (await createClient()) }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-qp-guard"]]) } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){}",
  "next/navigation": `export function redirect(u){ const e = new Error("NEXT_REDIRECT " + u); e.digest = "NEXT_REDIRECT;" + u; throw e } export function notFound(){ throw new Error("NEXT_NOT_FOUND") } export function useRouter(){ return { push(){}, refresh(){} } } export function usePathname(){ return "/" } export function useSearchParams(){ return new URLSearchParams() }`,
  "@/lib/ai/models": `const no = async () => { throw new Error("model seam: no model call in this proof") }; export const AI_TASK_ROUTING = {}; export function modelIdentityFor(){ return { provider: "fixture", model: "fixture" } } export function selectModelForTask(){ return "fixture" } export class AIFairUseError extends Error {} export const generateAIResponse = no, generateObjectRouted = no, generateTextRouted = no, streamTextRouted = no, generateSimpleText = no, generatePublicContent = no, generateOutboundMessage = no`,
  "@/lib/teams/team-scope": `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.mem.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})
globalThis.fetch = (async (u: unknown) => { throw new Error(`network refused in proof: ${String(u).slice(0, 80)}`) }) as typeof fetch
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String(e) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const call = async (f: any, ...a: any[]): Promise<any> => (f ? quiet(() => f(...a)) : { absent: true })

/** Sign a person in (the cookie client's auth user) on world `w` for the length of `f`. `fresh` = signed in this run. */
async function as<R>(w: MemClient, uid: string, f: () => Promise<R>, fresh = true): Promise<R> {
  const prev = { mem: G.__QP.mem, authUser: G.__QP.authUser }
  G.__QP.mem = w
  G.__QP.authUser = { id: uid, email: `seat-${uid.slice(-2)}@example.test`, last_sign_in_at: fresh ? new Date().toISOString() : at(-180) }
  try { return await f() } finally { G.__QP.mem = prev.mem; G.__QP.authUser = prev.authUser }
}
const leaks = (v: unknown) => { const j = JSON.stringify(v ?? null); return Object.values(PLANTED).filter((p) => j.includes(p)) }

async function main() {
  console.log(`WAVE 159 ROUND QZ — LANE QP GUARD (QZ06, EV-PRIV-01..05)  root: ${AT_BASE ? ROOT : "worktree"}`)
  G.__QP.mem = world()
  const BM = await load("app/actions/superadmin/brokerage-management.ts")
  const IM = await load("app/actions/superadmin/impersonation.ts")
  const ROSTER = await load("lib/platform/platform-staff-roster.ts")
  const LIB = await load("lib/platform/impersonation.ts")
  const list = fn(BM, "listBrokeragesAction"), detail = fn(BM, "getBrokerageDetailAction"), openGrant = fn(BM, "openTenantSupportGrantAction")
  const endGrant = fn(BM, "endTenantSupportGrantAction"), compare = fn(BM, "compareTenantUserViewAction"), suspend = fn(BM, "suspendBrokerageAction")
  const enter = fn(IM, "enterTenantAction")
  check("QZ06 the product doors load (brokerage-management, impersonation)", !!list && !!detail && !!enter, BM.__err ?? IM.__err)
  const GRANT_IN = (extra: Record<string, unknown> = {}) => ({ brokerageId: BA, purpose: "troubleshoot", caseKind: "support_ticket", caseRef: T_OPEN, note: NOTE, ...extra })

  // ═══ A — the directory ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · QZ06 — the platform directory: paginated, filtered, audited, refuses a bulk page")
  {
    const w = world()
    const p1 = await as(w, U_SUP, () => call(list, { pageSize: 2, sort: "name" }))
    const p2 = await as(w, U_SUP, () => call(list, { pageSize: 2, sort: "name", page: 2 }))
    const names = (r: any) => (r?.rows ?? []).map((x: any) => x.name)
    check("QZ06 POSITIVE — a support seat pages the directory: page 1 of 2 holds Alpha and Beta, page 2 holds Gamma and the Showroom (four tenants, two a page)",
      p1?.ok === true && p1.pageCount === 2 && JSON.stringify(names(p1)) === JSON.stringify(["Alpha Realty", "Beta Homes"]) && JSON.stringify(names(p2)) === JSON.stringify(["Gamma Group", "Showroom"]), { p1: names(p1), p2: names(p2), pc: p1?.pageCount })
    const atRisk = await as(w, U_SUP, () => call(list, { health: "at_risk" }))
    const several = await as(w, U_SUP, () => call(list, { offices: "several", subscription: "past_due", search: "pace" }))
    const alpha = (atRisk?.rows ?? [])[0]
    check("QZ06 POSITIVE — filters: health 'at risk' finds only Alpha (payment past due), and offices 'several' + billing 'past due' + search 'pace' finds only Alpha; its row carries offices 2, open incidents 3, health reasons in words",
      atRisk?.ok === true && atRisk.rows.length === 1 && alpha?.id === BA && alpha.offices === 2 && alpha.open_incidents === 3 && alpha.health_reasons.every(ENGLISH) && several?.rows?.length === 1 && several.rows[0].id === BA,
      { atRisk: atRisk?.rows?.map((r: any) => [r.name, r.health, r.open_incidents, r.offices]), several: names(several) })
    check("QZ06 POSITIVE — health counts cover the WHOLE platform (one at risk, two need attention, one healthy) whatever the filter",
      atRisk?.healthCounts?.at_risk === 1 && atRisk.healthCounts.attention === 2 && atRisk.healthCounts.healthy === 1, atRisk?.healthCounts)
    const views = audit(w, "tenant_directory.view")
    check("QZ06 POSITIVE — ONE tenant_directory.view audit row per directory view (4 views, 4 rows), naming the actor and the filters used",
      views.length === 4 && views.every((v) => v.actor_user_id === U_SUP) && JSON.stringify(views.map((v) => (v.details as any)?.filters?.health ?? null)).includes("at_risk"), views.length)
    const bulk = await as(w, U_SUP, () => call(list, { pageSize: 500 }))
    check("QZ06 NEGATIVE (RED AT BASE: the old list ignored any size and returned the whole platform) — a 500-row directory page is refused in words",
      bulk?.ok === false && ENGLISH(bulk.error), bulk)
    const typo = await as(w, U_SUP, () => call(list, { status: "everything" }))
    check("QZ06 NEGATIVE — an unknown filter value is refused in words, never read as 'no filter'", typo?.ok === false && ENGLISH(typo.error), typo)
    const wR = world(undefined, { refuse: { superadmin_audit_log: "permission denied for table superadmin_audit_log" } })
    const unrecorded = await as(wR, U_SUP, () => call(list, {}))
    check("QZ06 NEGATIVE (fail closed) — when the directory view cannot be recorded, the directory is NOT shown", unrecorded?.ok === false && !("rows" in (unrecorded ?? {})), unrecorded)
  }

  // ═══ B — EV-PRIV-01: a recorded case opens tenant B's overview, and every view is on the record ═══════════════════════════════
  section("B · EV-PRIV-01 — platform staff with a recorded case opens a tenant's business; the audit row names case and purpose")
  const w = world()
  const opened = await as(w, U_SUP, () => call(openGrant, GRANT_IN()))
  const grantId: string = opened?.grantId ?? ""
  const grantRow = audit(w, "tenant_access.grant")[0]
  check("EV-PRIV-01 POSITIVE — a support seat opens a read grant on Alpha with purpose 'troubleshoot' and Alpha's OPEN platform ticket as the case: one tenant_access.grant row, actor the seat, case label in words, expiry in the future",
    opened?.ok === true && !!grantRow && grantRow.actor_user_id === U_SUP && grantRow.target_id === BA && (grantRow.details as any)?.purpose === "troubleshoot" && (grantRow.details as any)?.case_id === T_OPEN
      && String((grantRow.details as any)?.case_label).startsWith("Ticket: ") && Date.parse((grantRow.details as any)?.expires_at) > RUN, { opened, grantRow })
  const d1 = await as(w, U_SUP, () => call(detail, BA, { grantId }))
  const d2 = await as(w, U_SUP, () => call(detail, BA, { grantId, peoplePage: 2 }))
  const viewRows = audit(w, "tenant_access.view")
  check("EV-PRIV-01 POSITIVE — the drill-in opens under that grant and the audit row of the view names the grant, the purpose and the case (two views, two rows)",
    d1?.ok === true && d2?.ok === true && viewRows.length === 2 && viewRows.every((v) => (v.details as any)?.grant_id === grantId && (v.details as any)?.purpose === "troubleshoot" && (v.details as any)?.case_id === T_OPEN && v.actor_user_id === U_SUP),
    { d1: d1?.error, views: viewRows.map((v) => v.details) })
  const sup = d1?.support
  const baPeople = rowsOf(w, "users").filter((u) => u.brokerage_id === BA).length
  check("EV-PRIV-01 POSITIVE — the business is complete: people, grants, offices, teams, deals, listings, contacts, leads and campaigns are COUNTED (not listed) and match the tenant",
    sup?.counts?.people === baPeople && sup.counts.memberships === 1 && sup.counts.offices === 2 && sup.counts.teams === 1 && sup.counts.deals === 3 && sup.counts.listings === 2 && sup.counts.contacts === 2 && sup.counts.leads === 2 && sup.counts.campaigns === 1, sup?.counts)
  check("EV-PRIV-01 POSITIVE — billing (past due, 2 extra seats, one unpaid invoice), connected services (the 401 from the listing feed), errors (ticket, finding, error) are all there for a support seat",
    sup?.billing?.subscription?.status === "past_due" && sup.billing.invoices.length === 1 && sup?.providers?.connectors?.[0]?.problem === "Unauthorized" && sup?.errors?.tickets?.length === 1 && sup.errors.findings.length === 1 && sup.errors.systemErrors.length === 1,
    { billing: sup?.billing, providers: sup?.providers?.connectors, errors: sup?.errors })
  check("EV-PRIV-01 POSITIVE — the seller decision log is diagnosable: its entry names the listing by ADDRESS (12 Elm Street, Pace, FL), not an anonymous id",
    sup?.sellerDecisions?.[0]?.listing === "12 Elm Street, Pace, FL" && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(JSON.stringify(sup.sellerDecisions)), sup?.sellerDecisions)
  check("EV-PRIV-01 POSITIVE — reading needed NO act-as: no platform_impersonation_sessions row exists after the views", sessionsOf(w).length === 0, sessionsOf(w).length)
  {
    const wM = world()
    const g = await as(wM, U_MKT, () => call(openGrant, GRANT_IN()))
    const m = await as(wM, U_MKT, () => call(detail, BA, { grantId: g?.grantId }))
    check("EV-PRIV-01 CONTROL — a MARKETING seat under its own grant sees people and work but NOT billing, connected services or errors (sections follow the role's capabilities)",
      m?.ok === true && m.support?.billing === null && m.support?.providers === null && m.support?.errors === null && m.support?.counts?.people === baPeople, { ok: m?.ok, err: m?.error, sections: m?.support?.sections })
  }

  // ═══ C — EV-PRIV-02: no case or purpose, no records ════════════════════════════════════════════════════════════════════
  section("C · EV-PRIV-02 — no recorded case or purpose: refused")
  {
    const wN = world()
    const bare = await as(wN, U_SUP, () => call(detail, BA))
    check("EV-PRIV-02 NEGATIVE (RED AT BASE: the drill-in returned the whole tenant to any staff seat) — with no grant the drill-in returns NO records: only the name and the open cases to choose from, a refusal in words, and NO view row",
      bare?.ok === false && bare.needsGrant === true && !("brokerage" in bare) && !("support" in bare) && ENGLISH(bare.error) && !JSON.stringify(bare).includes("12 Elm Street") && audit(wN, "tenant_access.view").length === 0
        && (bare.gate?.cases ?? []).some((c: any) => c.id === T_OPEN) && !(bare.gate?.cases ?? []).some((c: any) => c.id === T_INTERNAL || c.id === T_OTHER || c.id === T_CLOSED),
      { ok: bare?.ok, keys: Object.keys(bare ?? {}), cases: bare?.gate?.cases })
    const tries: Array<[string, Record<string, unknown>]> = [
      ["no purpose", { purpose: "" }], ["an unknown purpose", { purpose: "curiosity" }], ["no case", { caseRef: "" }],
      ["another tenant's ticket", { caseRef: T_OTHER }], ["a closed ticket", { caseRef: T_CLOSED }], ["an internal ticket (agent to broker, not to the platform)", { caseRef: T_INTERNAL }],
      ["a note under ten characters", { note: "look" }], ["an outside reference that is too short", { caseKind: "customer_contact", caseRef: "x1" }],
    ]
    for (const [what, patch] of tries) {
      const r = await as(wN, U_SUP, () => call(openGrant, GRANT_IN(patch)))
      check(`EV-PRIV-02 NEGATIVE — a grant with ${what} is refused in words and records nothing`, (!openGrant || r?.ok === false) && !!openGrant && ENGLISH(r?.error) && audit(wN, "tenant_access.grant").length === 0, r)
    }
    const theirs = await as(wN, U_SUP2, () => call(detail, BA, { grantId }))
    const g2 = await as(wN, U_SUP, () => call(openGrant, GRANT_IN()))
    const onOther = await as(wN, U_SUP, () => call(detail, BB, { grantId: g2?.grantId }))
    check("EV-PRIV-02 NEGATIVE — another staff member's grant does not open the tenant for you, and a grant on Alpha does not open Beta (no view row either time)",
      theirs?.ok === false && onOther?.ok === false && !("support" in (onOther ?? {})) && audit(wN, "tenant_access.view").length === 0, { theirs: theirs?.error, onOther: onOther?.error })
    const wE = world((s) => { s.superadmin_audit_log.push({ id: id("e", 1), action: "tenant_access.grant", actor_user_id: U_SUP, target_type: "brokerage", target_id: BA, created_at: at(-120), details: { purpose: "troubleshoot", case_kind: "support_ticket", case_id: T_OPEN, case_label: "Ticket: x", note: NOTE, expires_at: at(-60) } }) })
    const expired = await as(wE, U_SUP, () => call(detail, BA, { grantId: id("e", 1) }))
    check("EV-PRIV-02 NEGATIVE — an EXPIRED grant opens nothing (refused in words, no view row)", expired?.ok === false && ENGLISH(expired.error) && audit(wE, "tenant_access.view").length === 0, expired?.error)
    const wX = world()
    const gx = await as(wX, U_SUP, () => call(openGrant, GRANT_IN()))
    const closed = await as(wX, U_SUP, () => call(endGrant, { brokerageId: BA, grantId: gx?.grantId }))
    const after = await as(wX, U_SUP, () => call(detail, BA, { grantId: gx?.grantId }))
    check("EV-PRIV-02 NEGATIVE — a grant the staff member CLOSED opens nothing; the close is an appended end row (the grant row is unchanged)",
      closed?.ok === true && after?.ok === false && audit(wX, "tenant_access.end").length === 1 && audit(wX, "tenant_access.grant").length === 1 && (audit(wX, "tenant_access.grant")[0].details as any)?.purpose === "troubleshoot", { closed, after: after?.error })
    const wO = world()
    const outside = await as(wO, U_SUP, () => call(openGrant, GRANT_IN({ caseKind: "customer_contact", caseRef: "Call 2291 office manager" })))
    check("EV-PRIV-02 CONTROL — a case that did not start on the platform is accepted as an outside reference, labelled NOT VERIFIED on the record",
      outside?.ok === true && /not verified/.test(String((audit(wO, "tenant_access.grant")[0]?.details as any)?.case_label)), outside)
  }

  // ═══ D — EV-PRIV-03: secrets and payment instruments never reach a support payload ═══════════════════════════════════════════
  section("D · EV-PRIV-03 — provider secrets and full payment instruments are redacted in every support payload")
  {
    const planted = Object.values(PLANTED).filter((p) => JSON.stringify(seedOf()).includes(p))
    check("EV-PRIV-03 POSITIVE CONTROL — the finder sees every planted secret in the stored rows (8 of 8), so a clean payload below is a real result",
      planted.length === Object.keys(PLANTED).length, planted.length)
    const redact = fn(LIB, "redactSupportPayload")
    const specimen = redact ? redact({ a: { api_key: PLANTED.credKey }, b: [PLANTED.card], c: { note: `ref ${PLANTED.customer} on file`, ok: true, has_api_key: true }, d: PLANTED.stripeKey, e: "in_progress", f: "1765843200001", u: `under ${BA}` }) : null
    check("EV-PRIV-03 POSITIVE CONTROL — the redaction replaces a secret by KEY, by SHAPE and INSIDE free text, keeps a boolean 'has key' flag, a status word ('in_progress'), a non-card long number and a record id whose digit groups pass the card checksum, and lists what it hid",
      !!specimen && leaks(specimen.value).length === 0 && specimen.value.c.has_api_key === true && specimen.value.c.note === "ref [hidden] on file" && specimen.value.e === "in_progress" && specimen.value.f === "1765843200001" && specimen.value.u === `under ${BA}`
        && ["a.api_key", "b[0]", "c.note", "d"].every((p) => specimen.redacted.includes(p)), specimen)
    const leaked = leaks(d1)
    check("EV-PRIV-03 NEGATIVE (RED AT BASE: the drill-in did select(\"*\") on the brokerage and shipped billing_metadata and the provider account id) — the drill-in payload carries NONE of the planted secrets or payment details",
      d1?.ok === true && leaked.length === 0, { ok: d1?.ok, leaked })
    check("EV-PRIV-03 NEGATIVE — no provider account id or processor id is selected into the payload at all (twilio_subaccount_sid, stripe ids, invoice file links)",
      d1?.ok === true && !/twilio_subaccount_sid|stripe_customer_id|stripe_subscription_id|stripe_invoice_id|pdf_url|api_secret/.test(JSON.stringify(d1)), Object.keys(d1?.brokerage ?? {}))
    check("EV-PRIV-03 POSITIVE — the page is told how many stored values were hidden (the audit trail's refund id among them), so the redaction is visible, not silent",
      (sup?.redactedFields ?? []).length > 0 && (sup?.redactedFields ?? []).some((p: string) => /stripe_refund_id/.test(p)), sup?.redactedFields)
    // Found by the render (scripts/wave159-qp-screens.ts): a support field NAMED like a secret ("savedCredentials") was hidden whole
    // by the key rule, and the page then failed on a string where a list belonged. A section of the view is never hidden by its name.
    const structural = (sup?.redactedFields ?? []).filter((p: string) => /^support\.[A-Za-z]+(\.[A-Za-z]+)?$/.test(p))
    check("EV-PRIV-03 CONTROL — redaction never hides a SECTION of the support view by its name: the saved connections come back as a list (Follow up boss, on), and no hidden path is a support field itself",
      structural.length === 0 && Array.isArray(sup?.providers?.savedConnections) && sup.providers.savedConnections.some((c: any) => /follow up boss/i.test(String(c?.provider)) && c?.active === true),
      { structural, saved: sup?.providers?.savedConnections })
    check("EV-PRIV-03 NEGATIVE (held at base too: the old drill-in never listed contacts) — a consumer contact's e-mail never appears in the support payload (contacts are counted, never listed)",
      d1?.ok === true && !JSON.stringify(d1).includes(CONSUMER_EMAIL), d1?.ok)
  }

  // ═══ E — EV-PRIV-04: forged identity in a body, or a platform role on a tenant user's own row ═══════════════════════════════
  section("E · EV-PRIV-04 — a forged platform_role or identity field is refused; the session wins")
  {
    const wF = world()
    const tenantUser = await as(wF, U_OWN, () => call(openGrant, GRANT_IN({ platform_role: "superadmin", platformRole: "superadmin" })))
    check("EV-PRIV-04 NEGATIVE — a TENANT user (broker owner, no platform role) sending platform_role 'superadmin' in the body is refused; no grant row",
      !!openGrant && tenantUser?.ok === false && audit(wF, "tenant_access.grant").length === 0, tenantUser)
    const forgedBody = await as(wF, U_SUP, () => call(openGrant, GRANT_IN({ platformRole: "superadmin" })))
    const forgedOpts = await as(wF, U_SUP, () => call(detail, BA, { grantId, actorUserId: U_SUPER }))
    const forgedEnter = await as(wF, U_SUP, () => call(enter, { brokerageId: BDEMO, mode: "read_only", reason: "a demo tour for training", user_type: "superadmin" }))
    check("EV-PRIV-04 NEGATIVE — even REAL staff are refused when the body names a role or an actor itself (grant, drill-in, act-as), in words, with nothing recorded",
      !!openGrant && forgedBody?.ok === false && ENGLISH(forgedBody.error) && forgedOpts?.ok === false && !("support" in (forgedOpts ?? {})) && forgedEnter?.ok === false
        && audit(wF, "tenant_access.grant").length === 0 && sessionsOf(wF).length === 0, { forgedBody, forgedOpts: forgedOpts?.error, forgedEnter })
    const wOwn = world()
    const ownRowDetail = await as(wOwn, U_FORGED, () => call(detail, BB))
    const ownRowList = await as(wOwn, U_FORGED, () => call(list, {}))
    const ownRowGrant = await as(wOwn, U_FORGED, () => call(openGrant, { ...GRANT_IN(), brokerageId: BB, caseRef: T_OTHER }))
    check("EV-PRIV-04 NEGATIVE (RED AT BASE: the forged row read Beta's whole business) — a TENANT user whose OWN row carries platform_role 'support' cannot read another brokerage, list the platform, or open a grant",
      ownRowDetail?.ok === false && !("support" in (ownRowDetail ?? {})) && !("brokerage" in (ownRowDetail ?? {})) && ownRowList?.ok === false && ownRowGrant?.ok !== true && audit(wOwn, "tenant_access.grant").length === 0,
      { detail: ownRowDetail?.error ?? Object.keys(ownRowDetail ?? {}), list: ownRowList?.error, grant: ownRowGrant })
    const forgedFn = fn(ROSTER, "forgedIdentityFieldsIn")
    check("EV-PRIV-04 POSITIVE CONTROL — the forgery finder names the forged keys and passes a clean body",
      !!forgedFn && JSON.stringify(forgedFn({ brokerageId: BA, platform_role: "x", actorUserId: "y" })) === JSON.stringify(["platform_role", "actorUserId"]) && forgedFn({ brokerageId: BA, note: "x" }).length === 0)
  }

  // ═══ F — EV-PRIV-05: no bulk export from the support view ══════════════════════════════════════════════════════════════
  section("F · EV-PRIV-05 — bulk export of another tenant's records from the support view: refused")
  {
    check("EV-PRIV-05 POSITIVE CONTROL — Alpha holds more people than one support page (the cap is real, not vacuous)", baPeople > 25, baPeople)
    check("EV-PRIV-05 NEGATIVE (RED AT BASE: the drill-in listed up to 50 people at once) — the people list holds at most 25 rows a page; page 2 holds the rest",
      d1?.ok === true && (sup?.people?.rows ?? []).length === 25 && sup.people.total === baPeople && sup.people.pageCount === 2 && (d2?.support?.people?.rows ?? []).length === baPeople - 25 && (d1?.users ?? []).length === 0,
      { rows: sup?.people?.rows?.length, total: sup?.people?.total, page2: d2?.support?.people?.rows?.length, legacyUsers: d1?.users?.length })
    const big = await as(w, U_SUP, () => call(detail, BA, { grantId, peoplePageSize: 1000 }))
    check("EV-PRIV-05 NEGATIVE — asking the support view for 1,000 people at once is refused in words (no bulk export here)", big?.ok === false && ENGLISH(big.error) && !("support" in (big ?? {})), big)
    const route = await load("app/api/superadmin/tenant-export/[brokerageId]/route.ts")
    const GET = fn(route, "GET")
    const wX = world()
    const res: any = await as(wX, U_SUP, () => call(GET, { headers: new Headers() }, { params: Promise.resolve({ brokerageId: BA }) }))
    check("EV-PRIV-05 NEGATIVE (held at base too) — the tenant export route refuses a support seat (403) and records no export", !!GET && res?.status === 403 && audit(wX, "tenant_data_export").length === 0, res?.status ?? res)
  }

  // ═══ G — "what this user sees", computed without impersonating ══════════════════════════════════════════════════════════════
  section("G · QZ06 — what a user sees, from their seat, with no impersonation")
  {
    const c = await as(w, U_SUP, () => call(compare, { brokerageId: BA, grantId, userId: U_AG1 }))
    const cmp = c?.comparison
    const deals = (cmp?.visible ?? []).find((v: any) => v.book === "Deals")
    const compareRows = audit(w, "tenant_access.view").filter((v) => (v.details as any)?.compared_user_id === U_AG1)
    check("QZ06 POSITIVE — comparing agent 1: their reach is their own records, they see 1 of the brokerage's 3 deals, the gap is explained in words, and their menu is listed",
      c?.ok === true && cmp?.scope?.kind === "own" && deals?.sees === 1 && deals?.tenantTotal === 3 && (cmp?.diagnosis ?? []).some((x: string) => /1 of the brokerage's 3/.test(x)) && (cmp?.menu ?? []).length > 0 && (cmp?.diagnosis ?? []).every(ENGLISH),
      { ok: c?.ok, err: c?.error, scope: cmp?.scope, visible: cmp?.visible, diag: cmp?.diagnosis })
    check("QZ06 POSITIVE — the comparison is on the record (a view row naming the compared user) and started NO impersonation session", compareRows.length === 1 && sessionsOf(w).length === 0, { rows: compareRows.length, sessions: sessionsOf(w).length })
    const other = await as(w, U_SUP, () => call(compare, { brokerageId: BA, grantId, userId: U_AGB }))
    const noGrant = await as(w, U_SUP, () => call(compare, { brokerageId: BA, grantId: id("e", 77), userId: U_AG1 }))
    check("QZ06 NEGATIVE — comparing a person of ANOTHER brokerage, or comparing without a live grant, is refused in words",
      !!compare && other?.ok === false && ENGLISH(other.error) && noGrant?.ok === false && ENGLISH(noGrant.error), { other, noGrant })
  }

  // ═══ H — the act-as reason is the case, and a FULL act-as on a customer needs step-up ══════════════════════════════════════════
  section("H · QZ06 — act-as carries the recorded case, never a hard-coded reason; FULL act-as and lifecycle writes need step-up")
  {
    const wA = world()
    const hard = await as(wA, U_SUP, () => call(enter, { brokerageId: BA, mode: "full", reason: "god-console enter" }))
    check("QZ06 NEGATIVE (RED AT BASE: it opened a session whose whole reason was 'god-console enter') — acting in a customer's workspace with a hard-coded reason and no recorded case is refused, NO session row",
      hard?.ok === false && ENGLISH(hard.error) && sessionsOf(wA).length === 0, { hard, sessions: sessionsOf(wA).map((s) => s.reason) })
    const g = await as(wA, U_SUP, () => call(openGrant, GRANT_IN()))
    const stale = await as(wA, U_SUP, () => call(enter, { brokerageId: BA, mode: "full", grantId: g?.grantId }), false)
    check("QZ06 NEGATIVE — a FULL act-as from a sign-in three hours old is refused (step-up) in words, NO session row", !!openGrant && stale?.ok === false && ENGLISH(stale.error) && sessionsOf(wA).length === 0, stale)
    const ok = await as(wA, U_SUP, () => call(enter, { brokerageId: BA, mode: "full", grantId: g?.grantId, reason: "god-console enter" }))
    const sess = sessionsOf(wA)[0]
    check("QZ06 POSITIVE — with the case and a fresh sign-in the session opens, and its stated reason is the CASE (purpose, ticket, note) — the body's 'god-console enter' is ignored",
      ok?.ok === true && sessionsOf(wA).length === 1 && /Troubleshoot a problem the customer reported/.test(String(sess?.reason)) && /Ticket: Listing missing from agent list/.test(String(sess?.reason)) && String(sess?.reason).includes(NOTE) && !/god-console/.test(String(sess?.reason)),
      { ok, reason: sess?.reason })
    const ro = await as(world(), U_SUP, async () => { const ww = G.__QP.mem as MemClient; const gg = await call(openGrant, GRANT_IN()); return { r: await call(enter, { brokerageId: BA, mode: "read_only", grantId: gg?.grantId }), n: sessionsOf(ww).length } }, false)
    check("QZ06 CONTROL — a VIEW-ONLY act-as under a case needs no step-up (step-up guards write power)", ro.r?.ok === true && ro.n === 1, ro)

    const wS = world()
    const staleSuspend = await as(wS, U_SUPER, () => call(suspend, { brokerageId: BC, reason: "Abuse review requested by the bank" }), false)
    const statusAfterStale = rowsOf(wS, "brokerages").find((b) => b.id === BC)?.status
    check("QZ06 NEGATIVE (RED AT BASE: a superadmin session of any age suspended a customer) — suspending from a three-hour-old sign-in is refused (step-up) in words; the brokerage stays active",
      staleSuspend?.ok === false && ENGLISH(staleSuspend.error) && statusAfterStale === "active", { staleSuspend, statusAfterStale })
    const freshSuspend = await as(wS, U_SUPER, () => call(suspend, { brokerageId: BC, reason: "Abuse review requested by the bank" }))
    check("QZ06 POSITIVE — the same superadmin, freshly signed in, suspends it (status suspended, one audit row)",
      freshSuspend?.ok === true && rowsOf(wS, "brokerages").find((b) => b.id === BC)?.status === "suspended" && audit(wS, "brokerage.suspended").length === 1, freshSuspend)
    const decide = fn(ROSTER, "decidePlatformStepUp")
    const now = new Date(RUN)
    check("QZ06 POSITIVE CONTROL — the step-up rule: a second factor passes, a sign-in inside 15 minutes passes, 16 minutes or no time at all refuses",
      !!decide && decide({ assuranceLevel: "aal2", lastSignInAt: null, now }).ok === true && decide({ lastSignInAt: at(-14), now }).ok === true
        && decide({ lastSignInAt: at(-16), now }).ok === false && decide({ lastSignInAt: null, now }).ok === false && decide({ lastSignInAt: "not a date", now }).ok === false)
  }

  // ═══ I — source: the hard-coded reasons are gone; the doors are the survivors (no second console) ═══════════════════════════
  section("I · QZ06 — source: no hard-coded act-as reason; one console; the gates are the survivors")
  {
    const HARD = /reason:\s*["'`]god-console/
    check("QZ06 POSITIVE CONTROL — the hard-coded-reason finder recognises the defect in a specimen", HARD.test(`enterTenantAction({ brokerageId, mode: 'full', reason: 'god-console enter' })`))
    const btn = code("app/dashboard/superadmin/brokerages/[id]/enter-tenant-button.tsx"), panel = code("app/dashboard/superadmin/brokerages/[id]/tenant-users-panel.tsx")
    check("QZ06 NEGATIVE (RED AT BASE) — neither act-as button sends a hard-coded reason; both send the page's grant",
      btn.length > 0 && panel.length > 0 && !HARD.test(btn) && !HARD.test(panel) && !/god-console (view|enter)-as-user/.test(panel) && /grantId/.test(btn) && /grantId/.test(panel))
    const page = code("app/dashboard/superadmin/brokerages/[id]/page.tsx"), dir = code("app/dashboard/superadmin/brokerages/page.tsx")
    check("QZ06 — the drill-in page shows the grant form when no grant is open, renders the support view, and never prints raw audit JSON",
      /openTenantSupportGrantFormAction/.test(page) && /support\.people\.rows/.test(page) && !/JSON\.stringify\(a\.details\)/.test(page) && /<EnterTenantButton brokerageId=\{brokerage\.id\} grantId=/.test(page))
    check("QZ06 — the directory page pages and filters through the ONE list door (no second console)", /listBrokeragesAction\(filter\)/.test(dir) && /Page \{result\.page\} of \{result\.pageCount\}/.test(dir) && !existsSync(join(ROOT, "app/dashboard/superadmin/tenants-directory")))
    const pg = code("lib/auth/platform-guard.ts")
    check("QZ06 — step-up lives in the platform-guard survivor and its rule in the roster survivor", /export async function requirePlatformStepUp/.test(pg) && /decidePlatformStepUp\(/.test(pg) && /export function decidePlatformStepUp/.test(code("lib/platform/platform-staff-roster.ts")))
  }

  console.log(`\n${"═".repeat(72)}\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_QP_PASS" : `WAVE159_QP_FAIL — ${fails.slice(0, 6).join(" | ").slice(0, 600)}`)
  console.log(`BLIND SPOTS (published beside the number):
  - No live database: RLS is not exercised. The database half of EV-PRIV-04 "own row" is OWNER SQL m1373 (a user cannot rewrite their
    own platform_role, user_type or brokerage_id) — NOT APPLIED; the code refuses the tenant-attached staff shape instead. The
    append-only rule for tenant_access.* audit rows is OWNER SQL m1500 — NOT APPLIED; the code only ever inserts them.
  - Step-up's second-factor arm (assurance level aal2) is driven only as the pure rule; the in-memory auth client has no MFA API, so
    the door is driven on the sign-in-recency arm. Lifecycle doors other than suspend share the same two lines (source-checked).
  - The client panels on the drill-in page (people management, entitlements, autonomy, import, snapshots, portal clients, listing
    sources, setup, readiness) keep their OWN actions, which check the platform role but not the read grant; the page mounts them
    only under a grant. Their reads are not counted by the tenant_access.view rows.
  - Section visibility follows the CODE capability map; per-role capability overrides (platform_role_capability_overrides) decide
    page entry but not which support sections show.
  - The directory reads every tenant and incident row to filter and count; incident counts above 5,000 open rows per source are a
    floor and the page says so. Seat limits shown on the drill-in use plan + purchased seats (no staff override, no catalog).
  - Rendering is a separate proof (scripts/wave159-qp-screens.ts); this guard does not render the pages.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_QP_FAIL — the guard itself threw: ${String(e?.message ?? e).slice(0, 200)}\nBLIND SPOTS: the run did not finish.`); process.exit(1) })
