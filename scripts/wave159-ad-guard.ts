import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * scripts/wave159-ad-guard.ts — wave 159 round QZ pass 12, lane AD: onboarding, a listing's showings page, and three small
 * public-page items (from scorers' readings of the capture at 8db4dd7a3).
 *
 *   A. ONBOARDING   one vocabulary for the curriculum unit (lesson, never a "day"); a new agent reads "started <date>"; every
 *                   roster row is one layout; "Setup help" joins the title row of the broker overview.
 *   B. SHOWINGS     ONE primary button, the one the state calls for; the location said once; the setup notes fold; the empty
 *                   requests card names the next step; 44 px targets on a phone.
 *   C. PUBLIC       the showing form's inputs use the input border; the kiosk's host block is evenly spaced; the lead form
 *                   carries the agent page's Equal Housing footer. No consent or disclosure word is touched.
 *
 * Red at base:  W159AD_ROOT=<export of 8db4dd7a3> npx tsx scripts/wave159-ad-guard.ts
 * Run:          npx tsx scripts/wave159-ad-guard.ts        Writes nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankComments } from "./strip-comments"

const ROOT = process.env.W159AD_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

type Row = Record<string, any>
const G = globalThis as any
G.__AD = { db: null, React: null }
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/link": `export default function Link(p) { const { href, children, prefetch, ...rest } = p; return globalThis.__AD.React.createElement('a', { ...rest, href: String(href) }, children) }`,
  "next/navigation": "export const usePathname = () => '/'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {} }); export const useSearchParams = () => new URLSearchParams(); export function notFound(){ throw new Error('notFound') }; export function redirect(){ throw new Error('redirect') }",
  "sonner": "export const toast = Object.assign(() => {}, { success() {}, error() {} })",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__AD.db }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__AD.db }",
  "@/lib/kernel/lead-magnets": "export async function leadMagnetConsentBrand(){ return 'Larkhaven Realty' }",
}
function actionStub(file: string): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ success: false, error: "guard stub" })`).join("\n") || "export {}"
}
function find(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec.startsWith("@/app/actions/")) { const p = find(spec.slice(2)); if (p) return { url: dataUrl(actionStub(p)), shortCircuit: true } }
    if (spec.startsWith("@/")) {
      const p = spec.startsWith("@/components/") ? (find(`app/components/${spec.slice(13)}`) ?? find(`components/${spec.slice(13)}`)) : find(spec.slice(2))
      if (p) return next(pathToFileURL(p).href, ctx)
    }
    return next(spec, ctx)
  },
})
const load = async (f: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, f)).href) } catch (e) { return { __err: (e as Error).message } } }

const fakeDb = (tables: Record<string, Row[]>) => ({
  from: (t: string) => {
    let one = false
    const b: any = { select: () => b, eq: () => b, order: () => b, limit: () => b, in: () => b,
      single: () => { one = true; return b }, maybeSingle: () => { one = true; return b },
      then: (res: any) => Promise.resolve({ data: one ? (tables[t]?.[0] ?? null) : tables[t] ?? [], error: null }).then(res) }
    return b
  },
})

/** Filled (primary) buttons: the default variant's background class. */
const primaries = (html: string) => [...html.matchAll(/<(button|a)\b[^>]*>[\s\S]*?<\/\1>/g)].map((m) => m[0]).filter((b) => /class="[^"]*(?<![\w-])bg-primary(?![\/\w-])/.test(b))
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, " ").trim()

async function main() {
  const React = await import("react")
  G.__AD.React = React
  G.React = React // an export outside the tsconfig compiles JSX with the classic runtime
  const { renderToStaticMarkup } = await import("react-dom/server")
  const h = React.createElement
  const render = (el: any) => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${(e as Error).message}` } }

  section("A · onboarding")
  const OR = await load("lib/onboarding/onboarding-roster.ts")
  const base = { status: "in_progress", percentComplete: 0, currentDay: 1, isStalled: false, daysSinceLastActivity: null, lastActivityAt: null, startedAt: "2026-12-24", finishedAt: null, daysSinceStart: 4, certified: false }
  const line = OR.onboardingRowDetail ? String(OR.onboardingRowDetail(base)) : ""
  const contradicts = (s: string) => /curriculum day|\bjust started .*\(\d+ days ago\)/.test(s)
  check("A0 POSITIVE CONTROL — the finder flags the captured row \"curriculum day 1 of 7 · just started … (4 days ago)\"", contradicts("0% complete · curriculum day 1 of 7 · just started Dec 24, 2026 (4 days ago)"))
  check("A1 NEGATIVE — the row counts a lesson and says when it started, no \"just\"", line === "0% complete · lesson 1 of 7 · started Dec 24, 2026 (4 days ago)" && !contradicts(line), line)
  const page = code("app/dashboard/onboarding/page.tsx")
  const dayCurriculum = (s: string) => /-day curriculum/.test(s)
  check("A2 POSITIVE CONTROL — the finder flags \"the {N}-day curriculum\"", dayCurriculum("is the {ONBOARDING_CURRICULUM_DAYS}-day curriculum your agents complete"))
  check("A2 NEGATIVE — the intro says lessons at the agent's own pace, with the number still derived", !dayCurriculum(page) && /\{ONBOARDING_CURRICULUM_DAYS\}-lesson curriculum each agent completes at their own pace/.test(page))
  const rowSpan = (s: string) => /data-onboarding-row=""[\s\S]{0,700}?<span className="([^"]*)">\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)?<span className="font-medium/.exec(s)?.[1] ?? ""
  const twoLayouts = (cls: string) => /\bflex-wrap\b/.test(cls) && !/\bflex-col\b/.test(cls)
  check("A3 POSITIVE CONTROL — the finder flags the wrapping row span", twoLayouts("flex min-w-0 flex-1 flex-wrap items-center justify-between"))
  check("A3 NEGATIVE — every roster row is one layout (a column)", !!rowSpan(raw("app/dashboard/onboarding/page.tsx")) && !twoLayouts(rowSpan(raw("app/dashboard/onboarding/page.tsx"))), rowSpan(raw("app/dashboard/onboarding/page.tsx")))
  const layout = code("app/dashboard/onboarding/layout.tsx")
  check("A4 NEGATIVE — the broker overview puts \"Setup help\" on the title row from sm, aligned to the cards (max-w-6xl)",
    /data-onboarding-overview=""/.test(page) && /sm:\[&:has\(\[data-onboarding-overview\]\)>\[data-setup-help\]\]:-mb-14/.test(layout) && /\[data-setup-help\]\]:max-w-6xl/.test(layout))
  check("A4 POSITIVE CONTROL — the layout still mounts the assistant before the page", layout.indexOf("<AISetupAssistant") >= 0 && layout.indexOf("<AISetupAssistant") < layout.indexOf("{children}"))
  const dayUnit = (s: string) => />\s*Day \{|Day \{(?:initialData|dashboard|agent|record|data|s\.)/.test(s)
  check("A5 POSITIVE CONTROL — the finder flags \"Day {…} of 7\"", dayUnit("<p>Day {initialData.onboarding.current_day} of 7</p>"))
  const unitFiles = ["app/dashboard/onboarding/OnboardingDashboardClient.tsx", "app/dashboard/onboarding/admin/agents/page.tsx", "app/dashboard/onboarding/admin/agents/[id]/page.tsx",
    "app/dashboard/admin/components/os/onboarding-operations-panel.tsx", "app/dashboard/admin/users/[userId]/agent-360-panels.tsx", "app/dashboard/admin/onboarding/onboarding-curriculum-editor.tsx"]
  const stillDay = unitFiles.filter((f) => !code(f) || dayUnit(code(f)))
  check("A5 NEGATIVE — every onboarding surface names the same unit (lesson)", stillDay.length === 0, stillDay)

  section("B · a listing's showings page")
  const CL = await load("app/dashboard/listings/[id]/showings/showings-client.tsx")
  const LIST = await load("app/components/dashboard/listings/showings/confirmed-showings-list.tsx")
  const listing = { id: "l1", address: "157 Tidewater Drive", city: "Port Wren", state: "FL", agent_id: "a1", lifecycle_stage: "active", showing_instructions: null }
  const done = { id: "s1", status: "completed", scheduled_at: "2026-12-21T12:00:00Z", buyer_agent_name: null }
  const view = (showings: Row[], requests: Row[] = []) => CL.default ? render(h(CL.default, { listing, brokerageId: "b1", agentUserId: "a1", mode: { mode: "manual" }, initialRequests: requests, initialShowings: showings, analytics: null, feedbackCards: [], setupNote: h("p", null, "SETUPNOTE") })) : `NOT LOADED ${CL.__err}`
  const owed = view([done]), quiet = view([{ ...done, showing_feedback: [{ id: "f" }] }]), two = view([done, { ...done, id: "s2" }])
  check("B0 POSITIVE CONTROL — the primary finder sees two filled buttons in a specimen", primaries(`<button class="bg-primary x">a</button><button class="bg-primary y">b</button><button class="border">c</button>`).length === 2)
  check("B1 NEGATIVE — with feedback owed, Collect Feedback is the ONE primary (Schedule Showing is outline)", primaries(owed).length === 1 && /Collect Feedback/.test(primaries(owed)[0] ?? ""), primaries(owed).map(text))
  check("B1 NEGATIVE — two showings owing feedback still make one primary", primaries(two).length === 1, primaries(two).map(text))
  check("B2 — with nothing owed, Schedule Showing is the one primary", primaries(quiet).length === 1 && /Schedule Showing/.test(primaries(quiet)[0] ?? ""), primaries(quiet).map(text))
  check("B2 — the pure rule skips a showing with feedback and one already requested", typeof LIST.firstShowingNeedingFeedback === "function"
    && LIST.firstShowingNeedingFeedback([{ ...done, showing_feedback: [{}] }, { ...done, id: "s2" }]) === "s2" && LIST.firstShowingNeedingFeedback([done], new Set(["s1"])) === null)
  const trail = /<nav aria-label="Breadcrumb"[\s\S]*?<\/nav>/.exec(owed)?.[0] ?? ""
  check("B3 NEGATIVE — the trail links the listing and does not repeat \"Showings\"", !!trail && /157 Tidewater Drive/.test(trail) && !/Showings/.test(text(trail)), text(trail))
  check("B3 POSITIVE CONTROL — the finder sees a repeated crumb", /Showings/.test(text("<li>My Listings</li><li>Showings</li>")))
  check("B4 NEGATIVE — the card is not titled \"Showings\" a third time", /Scheduled and past/.test(text(owed)) && !/Showings \(\s*1\s*\)/.test(text(owed)), text(owed).slice(0, 300))
  const details = /<details\b[^>]*data-showings-setup=""[\s\S]*?<\/details>/.exec(owed)?.[0] ?? ""
  check("B5 NEGATIVE — the manual-mode note and the AI-off line fold into one disclosure, closed by default, after the showings",
    /SETUPNOTE/.test(details) && /data-showings-note="manual-mode"/.test(details) && !/<details[^>]*\bopen\b/.test(details) && owed.indexOf("data-showings-setup") > owed.indexOf("showings-list"), details.slice(0, 200))
  const addBtn = /<button\b[^>]*data-add-buyer-agent=""[^>]*>/.exec(owed)?.[0] ?? ""
  check("B6 NEGATIVE — \"Add buyer's agent\" is a 44 px target on a phone", /min-h-11/.test(addBtn), addBtn)
  const RP = await load("app/components/dashboard/listings/showings/showing-requests-panel.tsx")
  const empty = RP.default ? text(render(h(RP.default, { requests: [], listing, brokerageId: "b1", agentUserId: "a1", onUpdate() {} } as any))) : ""
  check("B7 NEGATIVE — the empty requests card names the next step", /No pending showing requests\./.test(empty) && /use Schedule Showing/.test(empty), empty)
  check("B8 — the page still hands the listing agent the instructions it read (no data removed)", /showing_instructions: showingInstructions/.test(code("app/dashboard/listings/[id]/showings/page.tsx")))

  section("C · public pages")
  const PSF = code("app/listings/[listingId]/public-showing-form.tsx")
  const faint = (s: string) => /border-gray-300/.test(s)
  check("C0 POSITIVE CONTROL — the finder flags the faint override", faint('className="h-11 text-sm bg-white border-gray-300"'))
  check("C1 NEGATIVE — the showing form's inputs use the input border, as the calculator's do", !faint(PSF) && (PSF.match(/border-input/g) ?? []).length >= 6)
  const K = await load("app/open-house/[eventId]/signin/sign-in-kiosk.tsx")
  const kiosk = K.SignInKiosk ? render(h(K.SignInKiosk, { event: { eventId: "e1", eventDate: "2026-12-30", dateLabel: "Wednesday", timeLabel: "1 PM", ended: false, privateShowingHref: null, listing: { address: "342 Lantern Point Road", city: "Port Wren", state: "FL" }, brokerageName: "Larkhaven Realty", branding: null, agent: { displayName: "Darius Kemp", photoUrl: null, phone: "(555) 010-2200", phoneIsOffice: true } } })) : `NOT LOADED ${K.__err}`
  const tel = /<a\b[^>]*href="tel:[^"]*"[^>]*>/.exec(kiosk)?.[0] ?? ""
  const gappy = (s: string) => /class="[^"]*(?<![\w-:])min-h-11/.test(s)
  check("C2 POSITIVE CONTROL — the finder flags the 44 px box that left a blank line above the number", gappy('<a class="inline-flex min-h-11 items-center">'))
  check("C2 NEGATIVE — the host's number sits one even line under the name, its 44 px target an invisible overlay", !!tel && !gappy(tel) && /after:-inset-y-3/.test(tel), tel)
  const FP = await load("app/forms/[slug]/page.tsx")
  G.__AD.db = fakeDb({ lead_capture_forms: [{ id: "f1", name: "Ask us about a home", slug: "s", fields: [{ key: "email", label: "Email", type: "email", required: true }], brokerage_id: "b1", agent_id: null }], brokerages: [{ name: "Larkhaven Realty", phone: null, email: null, logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */ }] })
  let lead = ""
  try { lead = render(await FP.default({ params: Promise.resolve({ slug: "s" }) })) } catch (e) { lead = `THREW ${(e as Error).message} ${FP.__err ?? ""}` }
  G.__AD.db = fakeDb({ lead_capture_forms: [{ id: "f1", name: "Ask us about a home", slug: "s", fields: [], brokerage_id: "b1", agent_id: null }], brokerages: [{ name: "Larkhaven Realty", logo_url: null }] })
  const bareForm = render(await FP.default({ params: Promise.resolve({ slug: "s" }) }))
  check("OI-W160-13 control — the same form with no logo on file is held", /This page is on hold/.test(bareForm) && !bareForm.includes("Ask us about a home"))
  const footer = /<footer\b[\s\S]*?<\/footer>/.exec(lead)?.[0] ?? ""
  check("C3 POSITIVE CONTROL: the lead form renders its field", lead.includes('id="email"'), lead.slice(0, 200))
  check("C3 NEGATIVE — the lead form ends with the brokerage and Equal Housing line", /Equal Housing Opportunity\. Real estate services provided by Larkhaven Realty\./.test(text(footer)), text(footer))
  const agentPage = blankComments(raw("app/p/[agentSlug]/page.tsx"))
  check("C4 NEGATIVE — one footer, not two: the agent page renders the same component", /<EqualHousingFooter\b/.test(agentPage) && !/Real estate services provided by/.test(agentPage))

  section("Z · wiring")
  const pkg = JSON.parse(raw("package.json") || "{}") as { scripts?: Record<string, string> }
  check("Z1 — test:wave159-ad runs this file", /tsx scripts\/wave159-ad-guard\.ts/.test(pkg.scripts?.["test:wave159-ad"] ?? ""))

  console.log(`\nWAVE159-AD: ${passed} passed, ${failed} failed`)
  console.log("BLIND SPOTS: react-dom/server only (no browser: title-row alignment and 390/1440 layout judged from classes); the kiosk's")
  console.log("  overlay target is read from classes; the chain line is the integrator's.")
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); console.log(`\nWAVE159-AD: ${passed} passed, ${failed + 1} failed (threw)`); process.exit(1) })
