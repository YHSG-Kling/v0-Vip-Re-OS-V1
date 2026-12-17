#!/usr/bin/env tsx
/**
 * scripts/wave159-a0-render.ts — WAVE 159 · LANE 159A0 (coordinator follow-up, item 2): the compliance officer's CORRECTION, RENDERED.
 * COMPONENT RENDER, NOT A LIVE APP — every screenshot carries that banner, and every record on it is SIMULATED (fake).
 *
 * WHAT IS RENDERED (said plainly):
 *   The REAL component app/crm/components/contact-header-card.tsx of the tree being judged (its local ComplianceCorrectionDialog
 *   included), bundled for the browser with esbuild and run by React in Chromium (client hydration, effects, menus and clicks are
 *   REAL), styled by the tree's REAL app/globals.css compiled with the installed Tailwind v4. What the screen is told comes from the
 *   tree's REAL server doors, run here first over an in-memory FAKE tenant with a stubbed session:
 *     · app/actions/contacts.ts getContactEditAccess — which control each seat gets (officer: "correct", with the version and values);
 *     · app/actions/contacts.ts updateContact with a STALE version — the refusal the stale scenario shows;
 *     · app/actions/contacts.ts updateContact with the CURRENT version and a reason — the receipt the saved scenario shows.
 *   The browser bundle then receives those answers through a stub of the server-action module. NOT RUN: Next.js, the CRM page around
 *   the card, the AI Pilot / Reassign / Coordinator / Merge dialogs (stubbed to nothing — they gate themselves and are not this
 *   lane's), a real session, the live database.
 *
 * SCENARIOS: officer-dialog (the correction open, a legal name changed, a reason written) · officer-stale (Save → "This record
 *   changed — reload") · officer-receipt (Save → who / why / what changed / which rule) at 1440 and 390 px; and two CONTROLS at 1440
 *   (no inert control): the agent's menu (no Correct record; Mark dormant and the language row present) and the assigned
 *   coordinator's (neither Correct record nor Mark dormant).
 * CHECKS: no sideways scroll; no snake_case key or uuid in the visible text (POSITIVE CONTROL: the detector flags both); Save stays
 *   disabled until a reason is written; the version the officer read is said on the dialog; the stale words; the receipt's four parts
 *   and its link to the contact's audit trail; the controls each seat sees.
 *
 * Writes ONLY under W159A0R_ARTIFACTS (default: os.tmpdir()/wave159-a0-ux) — never inside the repository.
 * Run:  PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-a0-render.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath, pathToFileURL } from "node:url"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const HERE = join(dirname(fileURLToPath(import.meta.url)), "..")
const ROOT = process.env.W159A0R_ROOT || HERE
const OUT = process.env.W159A0R_ARTIFACTS || join(tmpdir(), "wave159-a0-ux")
const WORK = join(OUT, ".work")
mkdirSync(WORK, { recursive: true })
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail).slice(0, 400)}`}`) }
}

// ── server seams (as scripts/wave159-a0-guard.ts): `@/` resolves inside ROOT; the session and the clients are fakes ──
const G = globalThis as any
G.__A0R = { db: null as MemClient | null, session: null as unknown, authUser: null as unknown }
const S = "globalThis.__A0R"
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/supabase/server": `export async function createClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.authUser }, error: null }) }, from: (t) => ${S}.db.from(t) } }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-a0-render"]]) }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){}",
  "@/lib/identity/get-agent-context": `export async function getAgentContext(){ return ${S}.session ?? { userId: "", agentId: null, brokerageId: null, teamId: null, userType: "", role: "", isAuthenticated: false } }`,
  // teams.team_lead_id → the led team (the real one asks a database function), as the a0 guard does.
  "@/lib/teams/team-scope": `export async function leadsAgentsTeam(svc, userId, agentId){ const t = ${S}.db.tables; const led = (t.teams ?? []).find((x) => x.team_lead_id === userId && !x.deleted_at) ?? null; if (!led) return { ok: true, leads: false, ledTeamId: null }; const a = (t.agents ?? []).find((x) => x.id === agentId); return { ok: true, leads: !!a && a.team_id === led.id, ledTeamId: led.id } }`,
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const resolveAlias = (spec: string): string | null =>
  spec.startsWith("@/components/") ? aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)
  : spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? { url: pathToFileURL(a).href, shortCircuit: true } : next(spec, ctx)
  },
})

// ── FIXTURES — all SIMULATED; names and places are fake ──
const U = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = U("1", 1), LA1 = U("2", 1), LA2 = U("2", 2), TA1 = U("3", 1)
const U_OWN = U("a", 1), U_AG = U("a", 2), U_CO = U("a", 3), U_TC = U("a", 4)
const AG = U("c", 1), C = U("e", 1)
const V0 = "2026-12-01T15:30:00.000Z", VSTALE = "2026-11-30T09:00:00.000Z"
const WHY = "The legal first name on the signed buyer agreement is Averie, not Avery."
function world(): MemClient {
  return memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location", billing_metadata: { provisioning: { owner_user_id: U_OWN } } }],
    locations: [{ id: LA1, brokerage_id: BA, status: "active", managing_broker_user_id: null }, { id: LA2, brokerage_id: BA, status: "active", managing_broker_user_id: null }],
    teams: [{ id: TA1, brokerage_id: BA, location_id: LA1, team_lead_id: null, deleted_at: null }],
    users: [
      { id: U_OWN, brokerage_id: BA, user_type: "broker_owner", platform_role: null, location_id: null, team_id: null },
      { id: U_AG, brokerage_id: BA, user_type: "agent", platform_role: null, location_id: LA1, team_id: TA1 },
      { id: U_CO, brokerage_id: BA, user_type: "compliance_officer", platform_role: null, location_id: null, team_id: null },
      { id: U_TC, brokerage_id: BA, user_type: "tc", platform_role: null, location_id: null, team_id: null },
    ],
    organization_members: [
      { id: U("9", 1), brokerage_id: BA, user_id: U_OWN, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: U("9", 2), brokerage_id: BA, user_id: U_CO, scope_kind: "location", location_id: LA1, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [{ id: AG, user_id: U_AG, brokerage_id: BA, team_id: TA1, location_id: LA1, is_active: true }],
    team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [],
    contacts: [{
      id: C, brokerage_id: BA, agent_id: AG, tc_user_id: U_TC, isa_user_id: null, team_id: null, location_id: null, deleted_at: null, updated_at: V0,
      first_name: "Avery", last_name: "Sample", preferred_name: "Avery", legal_first_name: "Avery", legal_middle_name: null, legal_last_name: "Sample",
      email: "avery.sample@example.test", phone: "+1 850 555 0100", phone_secondary: null, mailing_address: "100 Example Way", mailing_city: "Pace",
      mailing_state: "FL", mailing_zip: "32571", preferred_language: "en", status: "active", contact_type: "buyer", buyer_stage: "BUYER_SEARCHING",
      tcpa_consent: true, email_opt_out: false, sms_opt_out: false, phone_opt_out: false, direct_mail_opt_out: false, dnc_status: false,
    }],
    agent_action_ledger: [], lifecycle_events: [],
  }, { uuidIds: true })
}
const SEATS: Record<string, { userId: string; userType: string; agentId: string | null }> = {
  officer: { userId: U_CO, userType: "compliance_officer", agentId: null },
  agent: { userId: U_AG, userType: "agent", agentId: AG },
  coordinator: { userId: U_TC, userType: "tc", agentId: null },
}
// Type-level only: a callback that returns `any` (a dynamically imported module) inferred R as unknown through `() => Promise<R>`.
async function asSeat<R>(db: MemClient, seat: keyof typeof SEATS, f: () => Promise<R> | R): Promise<Awaited<R>> {
  const s = SEATS[seat]
  G.__A0R.db = db
  G.__A0R.session = { userId: s.userId, agentId: s.agentId, brokerageId: BA, teamId: null, userType: s.userType, role: s.userType, isAuthenticated: true }
  G.__A0R.authUser = { id: s.userId, email: null }
  const e = console.error, w = console.warn
  console.error = () => {}; console.warn = () => {}
  try { return await f() } finally { console.error = e; console.warn = w; G.__A0R.session = null; G.__A0R.authUser = null }
}

type ServerAnswers = { access: Record<string, unknown>; updateAnswer: Record<string, unknown> | null }
async function serverAnswers(): Promise<Record<string, ServerAnswers>> {
  const CT = await import(pathToFileURL(join(ROOT, "app/actions/contacts.ts")).href)
  const fix = { legal_first_name: "Averie" }
  const officerAccess = await asSeat(world(), "officer", () => CT.getContactEditAccess(C))
  const stale = await asSeat(world(), "officer", () => CT.updateContact(C, fix, { expectedVersion: VSTALE, reason: WHY }))
  const saved = await asSeat(world(), "officer", () => CT.updateContact(C, fix, { expectedVersion: V0, reason: WHY }))
  const agentAccess = await asSeat(world(), "agent", () => CT.getContactEditAccess(C))
  const tcAccess = await asSeat(world(), "coordinator", () => CT.getContactEditAccess(C))
  check("the REAL door gives the officer the correction (mode correct, the version on record, the values to edit)", officerAccess?.mode === "correct" && officerAccess.version === V0 && officerAccess.values?.legal_first_name === "Avery", officerAccess)
  check("the REAL door refuses the STALE version in words that say the record changed and to reload", stale?.success === false && /changed/.test(String(stale.error)) && /reload/i.test(String(stale.error)), stale)
  check("the REAL door writes the CURRENT version with a reason and returns the receipt (the rule and the grant)", saved?.success === true && /Compliance correction of a contact record/.test(String(saved.receipt?.policy)), saved?.receipt ?? saved)
  check("the REAL door gives the agent the ordinary edit (status and language among the fields) and the assigned coordinator the edit WITHOUT status",
    agentAccess?.mode === "edit" && agentAccess.fields.includes("status") && agentAccess.fields.includes("preferred_language") && tcAccess?.mode === "edit" && !tcAccess.fields.includes("status"), { agentAccess, tcAccess })
  return {
    "officer-dialog": { access: officerAccess, updateAnswer: saved }, "officer-stale": { access: officerAccess, updateAnswer: stale },
    "officer-receipt": { access: officerAccess, updateAnswer: saved }, "agent-menu": { access: agentAccess, updateAnswer: null },
    "coordinator-menu": { access: tcAccess, updateAnswer: null },
  }
}

const SNAKE = /\b[a-z]+(?:_[a-z0-9]+)+\b/
const UUIDISH = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const BANNER = "Component render, not a live app — SIMULATED (fake) data"
const NOTHING = "export function {N}() { return null }"
const BROWSER_STUBS: Record<string, string> = {
  "@/app/actions/contacts": `
    const a0 = () => window.__A0
    const later = (v) => new Promise((r) => setTimeout(() => r(v), 20))
    export const getContactEditAccess = async () => later(a0().access)
    export const updateContact = async () => later(a0().updateAnswer ?? { success: false, error: "Component render — nothing is saved." })
    export const setContactDormancy = async () => ({ success: false, error: "Component render — nothing is saved." })`,
  "@/app/actions/activities": `export const logActivity = async () => ({ success: true })`,
  "@/app/crm/components/ai-pilot-control": NOTHING.replace("{N}", "AIPilotControl"),
  "@/app/crm/components/reassign-contact-dialog": `${NOTHING.replace("{N}", "ReassignContactDialog")}\n${NOTHING.replace("{N}", "ContactHelpersDialog")}`,
  "@/app/crm/components/merge-contacts-dialog": NOTHING.replace("{N}", "MergeContactsDialog"),
  "next/link": `import { createElement } from "react"; export default function Link({ href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest }) { return createElement("a", { ...rest, href: typeof href === "string" ? href : String(href?.pathname ?? "") }, children) }`,
  "next/navigation": `export const usePathname = () => "/crm"; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }); export const useSearchParams = () => new URLSearchParams("")`,
}

async function bundle(): Promise<string> {
  const esbuild = await import("esbuild")
  const entry = join(WORK, "entry.tsx")
  const comp = join(ROOT, "app/crm/components/contact-header-card.tsx")
  writeFileSync(entry, `import { createRoot } from "react-dom/client"
import { ContactHeaderCard } from ${JSON.stringify(comp)}
const c = window.__A0.contact
createRoot(document.getElementById("a0-root")).render(
  <div className="min-h-screen bg-background"><div className="max-w-[1100px] mx-auto p-4 sm:p-6">
    <ContactHeaderCard contact={c} agentId="sample-agent" brokerageId="sample-brokerage" daysSinceContact={3} churnRisk={null} aiPilotLevel={null}
      onAIPilotChange={() => {}} onAddNote={() => {}} onSendSMS={() => {}} onSendEmail={() => {}} onChannelToggle={async () => {}} onStatusChanged={() => {}} />
  </div></div>)
`)
  const out = join(WORK, "bundle.js")
  await esbuild.build({
    entryPoints: [entry], bundle: true, outfile: out, format: "iife", platform: "browser", jsx: "automatic", logLevel: "error",
    nodePaths: [join(ROOT, "node_modules"), join(HERE, "node_modules")], define: { "process.env.NODE_ENV": '"production"' }, minify: false,
    plugins: [{
      name: "a0-alias",
      setup(b: any) {
        b.onResolve({ filter: /.*/ }, (a: any) => {
          if (BROWSER_STUBS[a.path] !== undefined) return { path: a.path, namespace: "a0-stub" }
          const p = resolveAlias(a.path)
          return p ? { path: p } : undefined
        })
        b.onLoad({ filter: /.*/, namespace: "a0-stub" }, (a: any) => ({ contents: BROWSER_STUBS[a.path], loader: "js", resolveDir: ROOT }))
      },
    }],
  })
  return out
}

type Facts = { text: string; sw: number; iw: number; dialog: string | null; menu: string | null; saveDisabled: boolean | null; channels: string | null; auditHref: string | null }
async function main() {
  console.log(`WAVE 159 · 159A0 render — the compliance officer's correction, from ${ROOT === HERE ? "this tree" : ROOT}\n  output: ${OUT}`)
  check("POSITIVE CONTROL: the visible-text detector flags a snake_case key and a uuid, and passes a sentence", SNAKE.test("legal_first_name") && UUIDISH.test(C) && !SNAKE.test("Legal first name") && !UUIDISH.test("Correct record"))
  const answers = await serverAnswers()
  const js = await bundle()
  const jsText = readFileSync(js, "utf8")
  console.log(`  · bundled the real component: ${(jsText.length / 1024).toFixed(0)} KB`)
  const tw = await import("@tailwindcss/node")
  const cssPath = join(ROOT, "app/globals.css")
  const compiler = await (tw as any).compile(readFileSync(cssPath, "utf8"), { base: dirname(cssPath), onDependency: () => {} })
  const css = compiler.build([...new Set<string>(jsText.match(/[^\s"'`{}();,<>\\]+/g) ?? [])])
  check("the tree's real stylesheet compiled", css.length > 10000, css.length)

  const contact = (world().tables.contacts[0]) as Row
  const pages: Record<string, string> = {}
  const WHO: Record<string, string> = {
    "officer-dialog": "the compliance officer opens Correct record", "officer-stale": "the officer saves after someone else saved the contact",
    "officer-receipt": "the officer saves the correction", "agent-menu": "the contact's own agent (control: no Correct record)",
    "coordinator-menu": "the assigned coordinator (control: no status change, no Correct record)",
  }
  for (const [key, a] of Object.entries(answers)) {
    const json = JSON.stringify({ contact, access: a.access, updateAnswer: a.updateAnswer }).replace(/</g, "\\u003c")
    pages[key] = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${key} — component render</title><link rel="stylesheet" href="/__k/a0.css">`
      + `<style>@font-face{font-family:"Geist Fallback";src:local("Arial"),local("Liberation Sans"),local("DejaVu Sans")}</style></head>`
      + `<body class="bg-background text-foreground"><p id="a0-banner" role="note" style="margin:0;padding:8px 16px;background:#4b1d6b;color:#fff;font:600 12px/1.4 system-ui,sans-serif;text-align:center">${BANNER} · ${WHO[key]}</p>`
      + `<div id="a0-root"></div><script>window.__A0 = ${json}</script><script src="/__k/bundle.js"></script></body></html>`
  }
  const serve = (r: any) => {
    const u = new URL(r.request().url())
    if (u.pathname === "/__k/a0.css") return r.fulfill({ status: 200, contentType: "text/css", body: css })
    if (u.pathname === "/__k/bundle.js") return r.fulfill({ status: 200, contentType: "text/javascript", body: jsText })
    if (u.pathname.startsWith("/__k/page/")) return r.fulfill({ status: 200, contentType: "text/html", body: pages[u.pathname.slice(10)] ?? "<p>missing</p>" })
    return r.fulfill({ status: 200, contentType: "text/html", body: `<p>${u.pathname}</p>` })
  }

  const { chromium } = await import("playwright")
  const browser = await chromium.launch({ headless: true })
  const index: string[] = []
  try {
    const plan: Array<[string, Array<[number, number]>]> = [
      ["officer-dialog", [[1440, 900], [390, 844]]], ["officer-stale", [[1440, 900], [390, 844]]], ["officer-receipt", [[1440, 900], [390, 844]]],
      ["agent-menu", [[1440, 900]]], ["coordinator-menu", [[1440, 900]]],
    ]
    for (const [key, widths] of plan) {
      console.log(`\n── ${key} (${WHO[key]}) ──`)
      for (const [w, h] of widths) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: "reduce" })
        const page = await ctx.newPage()
        const errors: string[] = []
        page.on("pageerror", (e: Error) => errors.push(e.message))
        await page.route("**/*", serve)
        await page.goto(`http://ux.wave159a0.test/__k/page/${key}`)
        await page.waitForFunction(() => (document.getElementById("a0-root")?.childElementCount ?? 0) > 0, null, { timeout: 15000 }).catch(() => errors.push("the card did not mount"))
        await page.waitForTimeout(300)
        const tag = `${key} @${w}`
        let saveBeforeReason: boolean | null = null
        await page.getByRole("button", { name: /More/ }).first().click()
        await page.waitForTimeout(200)
        const menu = await page.locator('[role="menu"]').first().innerText().catch(() => null)
        if (key.startsWith("officer")) {
          await page.getByRole("menuitem", { name: "Correct record" }).click()
          await page.waitForTimeout(250)
          await page.locator("#cc-legal_first_name").fill("Averie")
          saveBeforeReason = await page.getByRole("button", { name: /Save correction/ }).isDisabled()
          await page.locator("#cc-reason").fill(WHY)
          if (key !== "officer-dialog") { await page.getByRole("button", { name: /Save correction/ }).click(); await page.waitForTimeout(300) }
        } else {
          await page.screenshot({ path: join(OUT, `${key}-${w}-menu.png`), fullPage: false })
          index.push(`${key}-${w}-menu.png — ${WHO[key]}: the More menu open, ${w} px wide.`)
          await page.keyboard.press("Escape")
          await page.getByRole("button", { name: "Channels" }).click()
          await page.waitForTimeout(200)
        }
        const facts: Facts = await page.evaluate(() => {
          const se = document.scrollingElement as HTMLElement
          const dlg = document.querySelector('[data-testid="compliance-correction-dialog"]') as HTMLElement | null
          const save = [...document.querySelectorAll("button")].find((b) => /Save correction/.test(b.textContent ?? "")) as HTMLButtonElement | undefined
          const audit = [...document.querySelectorAll("a")].find((a) => /audit trail/.test(a.textContent ?? "")) as HTMLAnchorElement | undefined
          const root = document.getElementById("a0-root") as HTMLElement
          return { text: `${root.innerText}\n${dlg?.innerText ?? ""}`, sw: se.scrollWidth, iw: window.innerWidth, dialog: dlg ? dlg.innerText : null, menu: null,
            saveDisabled: save ? save.disabled : null, channels: /Communication channels/i.test(root.innerText) ? root.innerText : null, /* innerText applies the heading's uppercase */ auditHref: audit?.getAttribute("href") ?? null }
        })
        facts.menu = menu
        // The first shot shows the dialog from its top (title, the version it read); filling the reason scrolled it down.
        await page.locator('[data-testid="compliance-correction-dialog"]').evaluate((el: HTMLElement) => { el.scrollTop = 0 }).catch(() => {})
        await page.waitForTimeout(100)
        const file = join(OUT, `${key}-${w}.png`)
        await page.screenshot({ path: file, fullPage: false })
        index.push(`${key}-${w}.png — ${WHO[key]}, ${w} px wide (viewport ${w}×${h}).`)
        if (w === 390 && facts.dialog) {
          await page.locator('[data-testid="compliance-correction-dialog"]').evaluate((el: HTMLElement) => { el.scrollTop = el.scrollHeight })
          await page.waitForTimeout(150)
          const f2 = join(OUT, `${key}-${w}-scrolled.png`)
          await page.screenshot({ path: f2, fullPage: false })
          index.push(`${key}-${w}-scrolled.png — the same dialog scrolled to its end${key === "officer-receipt" ? " (the receipt, Done)" : " (reason, buttons)"}, 390 px.`)
        }
        check(`${tag} — rendered with no page error`, errors.length === 0, errors)
        check(`${tag} — no sideways scroll (scrollWidth ${facts.sw} ≤ ${facts.iw})`, facts.sw <= facts.iw, facts.sw)
        const leaks = facts.text.split("\n").filter((l) => SNAKE.test(l) || UUIDISH.test(l))
        check(`${tag} — no snake_case key or uuid in the visible text`, leaks.length === 0, leaks.slice(0, 4))
        if (key === "officer-dialog") {
          check(`${tag} — Save stays disabled until the officer writes a reason, and is enabled once they do`, saveBeforeReason === true && facts.saveDisabled === false, { saveBeforeReason, after: facts.saveDisabled })
          check(`${tag} — the dialog says it is a compliance correction kept on the audit trail, names the version it read, and asks for the reason in the officer's own words`,
            /compliance correction/i.test(String(facts.dialog)) && /as it was saved on/.test(String(facts.dialog)) && /required — in your own words/.test(String(facts.dialog)) && /Legal first name · changed/.test(String(facts.dialog)), facts.dialog)
          check(`${tag} — the officer's menu offers Correct record and NOT the plain status change`, /Correct record/.test(String(facts.menu)) && !/Mark dormant/.test(String(facts.menu)), facts.menu)
        }
        if (key === "officer-stale") check(`${tag} — the server's stale refusal reads "This record changed — reload", with a Reload button; nothing was saved`, /This record changed — reload/.test(String(facts.dialog)) && /Reload/.test(String(facts.dialog)) && !/Correction saved/.test(String(facts.dialog)), facts.dialog)
        if (key === "officer-receipt") check(`${tag} — the receipt shows who, why (the officer's words), what changed (from → to) and which rule permitted it, with a link to the contact's audit trail`,
          /Correction saved/.test(String(facts.dialog)) && /Who\s*You/.test(String(facts.dialog)) && /Why\s*“The legal first name/.test(String(facts.dialog)) && /Legal first name: Avery → Averie/.test(String(facts.dialog))
          && /Permitted by\s*Compliance correction of a contact record/.test(String(facts.dialog)) && String(facts.auditHref).startsWith("/dashboard/admin/ai-audit?entityType=contact&entityId="), { dialog: facts.dialog, href: facts.auditHref })
        if (key === "agent-menu") check(`${tag} — CONTROL: the agent sees no Correct record, does see Mark dormant, and the language row`, !/Correct record/.test(String(facts.menu)) && /Mark dormant/.test(String(facts.menu)) && /Preferred language/.test(String(facts.channels)), { menu: facts.menu })
        if (key === "coordinator-menu") check(`${tag} — CONTROL: the assigned coordinator sees neither Correct record nor Mark dormant (status is not their seat's), and does see the language row`, !/Correct record/.test(String(facts.menu)) && !/Mark dormant/.test(String(facts.menu)) && /Preferred language/.test(String(facts.channels)), { menu: facts.menu })
        await ctx.close()
      }
    }
  } finally { await browser.close() }

  writeFileSync(join(OUT, "INDEX.txt"), [
    "ALL IMAGES ARE COMPONENT RENDERS, NOT A RUNNING APP — the REAL app/crm/components/contact-header-card.tsx (with its ComplianceCorrectionDialog) of lane 159A0's worktree, bundled with esbuild and run by React in headless Chromium, styled with the tree's app/globals.css (Tailwind v4). Every record is SIMULATED (fake). What the card is told came from the REAL server doors (getContactEditAccess; updateContact with a stale version; updateContact with the current version and a reason) run first over an in-memory fake tenant. NOT RUN: Next.js, the CRM page around the card, the AI Pilot / Reassign / Coordinator / Merge dialogs (stubbed to nothing), a real session, the database. Each image was looked at.",
    ...index,
  ].join("\n") + "\n")
  console.log(`\n  · ${index.length} screenshots → ${OUT} (INDEX.txt)`)
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) console.log("FAILED:\n  - " + fails.join("\n  - "))
  console.log(failed === 0 ? "WAVE159_A0_RENDER_PASS" : "WAVE159_A0_RENDER_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_A0_RENDER_FAIL`); process.exit(1) })
