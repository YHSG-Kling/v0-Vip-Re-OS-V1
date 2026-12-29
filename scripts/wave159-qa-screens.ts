/**
 * WAVE 159 · ROUND QZ · LANE QA — screenshots of the delegated-authority surfaces (the scripts/wave159-zc-screens.ts pattern).
 *
 * WHAT IS RENDERED (said plainly): a COMPONENT RENDER, NOT A LIVE APP. The REAL shell (layout/sidebar.tsx Sidebar,
 * layout/header.tsx Header inside ShellProvider, layout/mobile-bottom-nav.tsx MobileBottomNav) fed the REAL navigation per
 * persona, around the REAL Command Center top: exceptions-first-panel.tsx ExceptionsFirstPanel with the decision rail
 * (command-center-client.tsx DecisionRail inside DecisionQueueProvider, its cards from decisionRailFor with the `delegated`
 * cards — the same function page.tsx calls) and the read-only AuthorityInspectorPanel below it; and the REAL mobile approvals
 * client (app/mobile/approvals/mobile-approvals-client.tsx) inside the mobile layout's bottom bar. The card and inspector
 * words are written in the shapes lib/kernel/approval-authority.ts produces (listDecisionCardsForActor, inspectDecisionAuthority)
 * — they are fixed fixtures here, not that loader's output (test:wave159-qa drives the loader itself). Server-rendered with
 * react-dom/server and styled by this tree's app/globals.css compiled with the installed Tailwind v4. Server actions are stubbed
 * to inert functions (nothing is called). Every name, address and number is fake.
 *
 * Writes ONLY under W159QA_SHOTS (default os.tmpdir()/wave159-qa-ux) — never inside the repository.
 * Run: W159QA_SHOTS=<dir> W159QA_FONTS=<dir> PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers \
 *      NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qa-screens.ts [personaKey…]
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname } from "node:path"
import { tmpdir } from "node:os"

const ROOT = process.cwd()
const OUT = process.env.W159QA_SHOTS || join(tmpdir(), "wave159-qa-ux")
const FONTS = process.env.W159QA_FONTS || ""
const ONLY = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const LABEL = "Component render, not a live app"

const G = globalThis as any
G.__QAS = { React: null as any, pathname: "/dashboard/admin/command-center" }
const S = "globalThis.__QAS"
const STUBS: Record<string, string> = {
  "server-only": "export{}",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams()`,
  "./global-search": `export function GlobalSearch() { const R = ${S}.React; return R.createElement('div', { className: 'flex h-10 w-full items-center rounded-xl border border-border bg-card px-3 text-sm text-muted-foreground' }, 'Search… (placeholder)') }`,
  "./user-menu": `export function UserMenu() { const R = ${S}.React; return R.createElement('span', { className: 'inline-flex h-9 w-9 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground', 'aria-label': 'Account menu (placeholder)' }, 'FP') }`,
  "@/app/components/notifications/notification-bell": `export function NotificationBell() { const R = ${S}.React; return R.createElement('span', { className: 'inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground', 'aria-label': 'Notifications (placeholder)' }, '•') }`,
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
/** A server-action module, stubbed: every exported function becomes an inert async that refuses (nothing is called). */
function actionStub(file: string): string {
  const src = readFileSync(file, "utf8")
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "render stub" })`).join("\n") || "export {}"
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined && (!spec.startsWith("./") || /components\/layout\/header\.tsx$/.test(ctx.parentURL ?? ""))) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    if (spec.startsWith("@/app/actions/")) { const a = aliasPath(spec.slice(2)); if (a) return { url: dataUrl(actionStub(a)), shortCircuit: true } }
    if (spec.startsWith("@/components/")) { const a = aliasPath(`components/${spec.slice(13)}`) ?? aliasPath(`app/components/${spec.slice(13)}`); if (a) return next(pathToFileURL(a).href, ctx) }
    const a = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return a ? next(pathToFileURL(a).href, ctx) : next(spec, ctx)
  },
})

// ── Fake data (clearly fake; fixed instants, no wall clock) ───────────────────────────────────────────────────────────────
const NOW = new Date("2026-03-04T12:00:00Z")
const at = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString()
const VIEW = {
  headline: "", scope: "team",
  activity: { status: "counted", total: 21, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "last_visit", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] },
  exceptions: [
    { rank: 1, key: "h1", category: "human_intervention", severity: "high", title: "Fake Seller is waiting on an inspection update", why: "The response deadline is Friday and the seller has not heard from us in four days.", count: 1, exposureCents: null, oldestAt: at(30), evidence: { table: "x", filter: "x", count: 1, via: "x", ids: ["m-1"] }, managers: ["deal_coordinator"], door: { label: "Decide now", href: "/dashboard/admin/command-center" } },
  ],
  categories: [] as any[],
  handledAutomatically: { total: 21, buckets: [{ key: "f", label: "Follow-ups sent", count: 21, byStatus: { executed: 21 } }], unbucketed: 0 },
}
const ACTION = (o: Record<string, unknown>) => ({ brokerageId: "b-fake", status: "proposed", compliance: { status: "cleared", findings: [] }, managedAgentSessionId: null, ...o })
const MSG1 = ACTION({ id: "m-1", queue: "client_message", actionType: "client_message", managerKey: "deal_coordinator", managerLabel: "Deal Coordinator", proposedAt: at(30), ageHours: 30, slaLevel: "breached",
  rationale: "Why now: the inspection response is due Friday and the seller has not heard from us in four days.",
  actionInput: { audience: "seller", channel: "email", subject: "Your inspection response is due Friday (fake)", body: "Hi Fake Seller,\n\nThe buyer's inspection report arrived. Two items need your decision by Friday: the roof flashing and the water heater.\n\nTalk soon,\nFake Agent One", confidence: 0.82 } })
const MSG2 = ACTION({ id: "m-2", queue: "client_message", actionType: "client_message", managerKey: "listing_concierge", managerLabel: "Listing Concierge", proposedAt: at(5), ageHours: 5, slaLevel: "ok",
  rationale: "The buyer asked about Saturday showings; three homes on their list are open that morning.",
  actionInput: { audience: "buyer", channel: "sms", body: "Hi Fake Buyer, three of your saved homes are open Saturday 10-12. Want me to plan a route?", confidence: 0.77 } })
const MSG3 = ACTION({ id: "m-3", queue: "client_message", actionType: "client_message", managerKey: "deal_coordinator", managerLabel: "Deal Coordinator", proposedAt: at(2), ageHours: 2, slaLevel: "ok",
  rationale: "The lender confirmed the appraisal date; the buyer should hear it from us first.",
  actionInput: { audience: "buyer", channel: "email", subject: "Your appraisal is booked (fake)", body: "Hi Fake Buyer Two,\n\nThe appraiser visits Tuesday at 10.\n\nFake Agent Two" } })
const TASK = ACTION({ id: "t-1", queue: "transaction_task", actionType: "transaction_task", managerKey: "deal_coordinator", managerLabel: "Deal Coordinator", proposedAt: at(3), ageHours: 3, slaLevel: "ok",
  rationale: "The lender has not confirmed the appraisal-gap plan.", actionInput: { headline: "Financing contingency lapses in 5 days (fake)", detail: "Ask the lender for the plan in writing.", severity: "high" } })

const CARD = (o: { ownerName: string; whyYou: string; alternates: string[]; routedTo: string | null }) => ({ ...o, revision: "rev-fake" })
const LEAD_DELEGATED = {
  actionIds: ["m-1", "m-2"],
  cards: {
    "m-1": CARD({ ownerName: "Fake Agent One", whyYou: "You may decide this: as a team lead, this client's agent is on your team.", alternates: ["Fake Agent One (agent, away)", "Fake Coordinator (transaction coordinator)", "Fake Office Admin (broker admin)"], routedTo: "Fake Coordinator (transaction coordinator)" }),
    "m-2": CARD({ ownerName: "Fake Agent Three", whyYou: "You may decide this: as a team lead, this client's agent is on your team.", alternates: ["Fake Agent Three (agent)", "Fake Office Admin (broker admin)"], routedTo: "Fake Agent Three (agent)" }),
  },
}
const CO_DELEGATED = {
  actionIds: ["m-3"],
  cards: { "m-3": CARD({ ownerName: "Fake Agent Two", whyYou: "You may decide this: you are the compliance officer assigned to this client.", alternates: ["Fake Agent Two (agent)", "Fake Office Broker (broker)"], routedTo: "Fake Agent Two (agent)" }) },
}

const DOMAINS = [
  { key: "routine_message", label: "Routine client messages" }, { key: "campaign", label: "Tenant, team and office campaigns" },
  { key: "transaction_evidence", label: "Transaction evidence and checklists" }, { key: "finance", label: "Finance and reconciliation" },
  { key: "high_risk", label: "High-risk platform, security and legal" },
]
const person = (name: string, seatWords: string, may: boolean, why: string, away = false) => ({ name, seatWords, may, why, away, assigned: false })
const ROUTINE_INSPECTION = {
  ok: true, domain: "routine_message", label: "Routine client messages",
  who: "The client's assigned agent; a coordinator or inside sales associate assigned to that client; an admin, team lead or compliance officer whose office or team covers the client. Never an unrelated agent.",
  protectedRule: null, actWords: null,
  machine: "The AI ISA may release a low-risk routine message only under a standing grant a broker or admin recorded for that kind of message, channel and audience — and only when consent, quiet hours, the daily cap and the message format all pass. It never stamps a person's approval.",
  door: "Command Center decision cards and mobile approvals", resourceLabel: "A decision", ownerName: "",
  you: { may: true, why: "as an owner, this client's office is yours" },
  decidedBy: "Fake Office Broker (broker)", reason: "the first available person whose seat covers it, by assignment, then availability, then experience, then workload",
  people: [
    person("Fake Office Broker", "broker", true, "as a broker, this client's office is theirs"),
    person("Fake Office Admin", "broker admin", true, "as a broker admin, this client's office is theirs", true),
    person("Fake Compliance Officer", "compliance officer", true, "as a compliance officer, they review this office's work"),
    person("Fake Team Lead", "team lead", false, "as a team lead, their membership covers other offices or teams"),
    person("Fake Agent Four", "agent", false, "this client is not assigned to them"),
  ],
  machineGrants: [{ purposes: ["ai_isa"], channels: ["email", "portal"], audiences: ["buyer", "seller"], expiresAt: "2026-06-01T00:00:00Z", inForce: true }],
}
const CAMPAIGN_INSPECTION = {
  ...ROUTINE_INSPECTION, domain: "campaign", label: "Tenant, team and office campaigns",
  who: "An admin, compliance officer or team lead within their scope, or the owner; an agent within their own work.",
  protectedRule: "Paid spend obligates the brokerage, so only a seat that may commit the brokerage's money approves it.",
  machine: "A standing automation policy a broker or admin signed may send an exact template to an exact audience; it never covers free-written copy.",
  door: "Marketing approval and standing automation policies",
  you: { may: true, why: "as a team lead, this team is yours" },
  decidedBy: "Fake Team Lead (team lead)", machineGrants: [],
  people: [person("Fake Team Lead", "team lead", true, "as a team lead, this team is theirs"), person("Fake Office Broker", "broker", true, "as a broker, this office is theirs")],
}
const PAID_SPEND = {
  words: "approve paid spend",
  inspection: { ...CAMPAIGN_INSPECTION, actWords: "approve paid spend", people: [
    person("Fake Team Lead", "team lead", false, "Paid spend obligates the brokerage, so only a seat that may commit the brokerage's money approves it"),
    person("Fake Office Broker", "broker", true, "as a broker, this office is theirs"),
  ] },
}

/** Open escalations as listOpenEscalationsForActor shapes them (lib/kernel/approval-authority.ts) — fake people, fake clients. */
const ESCALATIONS = { refusal: null, items: [
  { label: "A text message to Fake Buyer One", ownerName: "Fake Agent Four", waitingOn: "you (broker owner), Fake Office Broker (broker), Fake Office Admin (broker admin, away until March 13, 2026)", why: "The assigned agent and the coordinator are both away, and no backup is recorded", since: "March 9, 2026 — 31 hours", sinceAt: "2026-03-09T08:00:00Z" },
  { label: "An email to Fake Seller Two", ownerName: "Fake Agent One", waitingOn: "you (broker owner), Fake Compliance Officer (compliance officer)", why: "Nobody who may decide it is available", since: "March 10, 2026 — 7 hours", sinceAt: "2026-03-10T08:00:00Z" },
] }

type Persona = { key: string; title: string; kind: "command" | "mobile"; userType: string; navRoles: string[]; shape: string; scopeLabel: string; actions: any[]; delegated: any; inspector: any | null; controls?: any; mobileItems?: any[]; widths: Array<{ w: number; h: number }> }
const BACKUPS = [
  { userId: "u-1", name: "Fake Agent One", seatWords: "agent" }, { userId: "u-2", name: "Fake Compliance Officer", seatWords: "compliance officer" },
  { userId: "u-3", name: "Fake Coordinator", seatWords: "transaction coordinator" }, { userId: "u-4", name: "Fake Office Broker", seatWords: "broker" },
]
const PURPOSES = [
  { key: "ai_isa", label: "The AI ISA's own messages to clients" }, { key: "deal_coordinator", label: "Deal updates" }, { key: "listing_concierge", label: "Listing updates" },
  { key: "shopping_agent", label: "Home-search updates" }, { key: "sphere_of_influence", label: "Past-client check-ins" },
]
const DESK = [{ w: 1440, h: 900 }, { w: 768, h: 1024 }, { w: 390, h: 844 }]
const PHONE = [{ w: 390, h: 844 }, { w: 360, h: 780 }]
const PERSONAS: Persona[] = [
  { key: "team-lead", title: "Team lead — delegated cards and the inspector (campaigns)", kind: "command", userType: "team_lead", navRoles: ["team_lead"], shape: "team", scopeLabel: "My team",
    actions: [MSG1, MSG2, MSG3, TASK], delegated: LEAD_DELEGATED,
    inspector: { domains: DOMAINS, chosen: "campaign", general: CAMPAIGN_INSPECTION, protectedAct: PAID_SPEND, refusal: null, escalations: { refusal: null, items: [] } },
    controls: { me: { awayFrom: "2026-03-09T08:00:00Z", awayUntil: "2026-03-13T23:59:59Z", backupUserIds: ["u-4"], competencies: [] }, backupChoices: BACKUPS, maySignGrants: false, grants: [], purposeChoices: PURPOSES }, widths: DESK },
  { key: "compliance", title: "Compliance officer — only the client assigned to them", kind: "command", userType: "compliance_officer", navRoles: ["compliance_officer"], shape: "brokerage", scopeLabel: "Brokerage — all locations",
    actions: [MSG1, MSG2, MSG3, TASK], delegated: CO_DELEGATED,
    inspector: { domains: DOMAINS, chosen: "routine_message", general: { ...ROUTINE_INSPECTION, you: { may: true, why: "you are the compliance officer assigned to this client" } }, protectedAct: null, refusal: null }, widths: DESK },
  { key: "owner-inspector", title: "Broker owner — who may decide routine client messages", kind: "command", userType: "broker_owner", navRoles: ["broker_owner"], shape: "multi_office_owner", scopeLabel: "Brokerage — all locations",
    actions: [], delegated: { actionIds: [], cards: {} },
    // No standing grant covers the AI ISA's own messages yet: the one-click offer shows, and two held drafts wait on people.
    inspector: { domains: DOMAINS, chosen: "routine_message", general: { ...ROUTINE_INSPECTION, machineGrants: [] }, protectedAct: null, refusal: null, escalations: ESCALATIONS },
    controls: { me: { awayFrom: null, awayUntil: null, backupUserIds: [], competencies: [] }, backupChoices: BACKUPS, maySignGrants: true, purposeChoices: PURPOSES,
      grants: [{ id: "g-1", purposes: ["deal_coordinator"], channels: ["email", "portal"], audiences: ["buyer", "seller"], maxPerDay: 20, expiresAt: "2026-06-01T00:00:00Z", inForce: true, revoked: false }],
      routineGrant: { purposes: ["ai_isa"], channels: ["email", "sms", "portal", "voice_drop"], audiences: ["buyer", "seller"], maxPerDay: 50, days: 90 }, routineCovered: false }, widths: DESK },
  { key: "mobile-coordinator", title: "Coordinator — mobile approvals, only their assigned clients", kind: "mobile", userType: "tc", navRoles: ["tc"], shape: "", scopeLabel: "", actions: [], delegated: null, inspector: null, widths: PHONE,
    mobileItems: [
      { id: "m-1", managerLabel: "Deal Coordinator", audience: "seller", channel: "email", subject: "Your inspection response is due Friday (fake)", preview: "Hi Fake Seller, the buyer's inspection report arrived. Two items need your decision by Friday…", ageHours: 30, slaLevel: "breached",
        ownerName: "Fake Agent One", whyYou: "You may decide this: it is assigned to you as a transaction coordinator.", alternates: ["Fake Agent One (agent, away)", "Fake Team Lead (team lead)"], routedTo: "You", revision: "rev-fake" },
      { id: "m-2", managerLabel: "Listing Concierge", audience: "buyer", channel: "sms", subject: null, preview: "Hi Fake Buyer, three of your saved homes are open Saturday 10-12. Want me to plan a route?", ageHours: 5, slaLevel: "ok",
        ownerName: "Fake Agent Three", whyYou: "You may decide this: it is assigned to you as a transaction coordinator.", alternates: [], routedTo: null, revision: "rev-fake" },
    ] },
]

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__QAS.React = React
  G.React = React
  const h = React.createElement
  const load = (p: string) => import(pathToFileURL(join(ROOT, p)).href)
  const nav = await load("app/config/navigation-config.ts")
  const { toCanonicalRoles } = await load("lib/security/types.ts")
  const { Sidebar } = await load("app/components/layout/sidebar.tsx")
  const { Header } = await load("app/components/layout/header.tsx")
  const { ShellProvider } = await load("app/components/layout/shell-context.tsx")
  const { MobileBottomNav } = await load("app/components/layout/mobile-bottom-nav.tsx")
  const EF = await load("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
  const CC = await load("app/dashboard/admin/command-center/command-center-client.tsx")
  const MA = await load("app/mobile/approvals/mobile-approvals-client.tsx")
  const AC = CC
  const MNav = await load("app/mobile/mobile-bottom-nav.tsx")

  const personas = PERSONAS.filter((p) => !ONLY.length || ONLY.includes(p.key))
  const pages: Record<string, string> = {}
  const classes = new Set<string>()
  const words: string[] = []
  for (const p of personas) {
    let body: any
    if (p.kind === "mobile") {
      G.__QAS.pathname = "/mobile/approvals"
      const items = p.mobileItems ?? []
      body = h("div", { className: "min-h-screen bg-background" }, h(MA.MobileApprovalsClient, { initialItems: items, counts: { total: items.length, breached: items.filter((i) => i.slaLevel === "breached").length, due: 0 } }), h(MNav.MobileBottomNav, null))
    } else {
      G.__QAS.pathname = "/dashboard/admin/command-center"
      const roles = toCanonicalRoles(p.navRoles)
      const navigation = nav.getNavigationForRole(roles)
      const rail = EF.decisionRailFor({ actions: p.actions, userType: p.userType, isPlatform: false, delegated: p.delegated })
      const links = nav.commandCenterWorkspaces(navigation, { leadDesk: p.userType === "broker_owner", platform: false })
      const signals = EF.workspaceSignals({ actions: p.actions, exceptions: VIEW.exceptions, setupPct: null })
      const workspaces = { tiles: links.offered.map((w: any) => ({ ...w, signal: signals[w.key] ?? null })), absent: links.absent, platform: false }
      const railNode = h(CC.DecisionRail, { authority: rail.authority, heldSendTotals: null, autoHandled: EF.handledAutomaticallyFor(VIEW) })
      const content = h("div", { className: "space-y-4" },
        h(CC.DecisionQueueProvider, { initial: rail.actions, live: true },
          // The next best action's verdict is the rail's (nextActionVerdictFor) — "Decide now" only when the rail holds its card.
          h(EF.ExceptionsFirstPanel, { view: p.actions.length ? VIEW : { ...VIEW, exceptions: [] }, shape: p.shape, scopeLabel: p.scopeLabel, now: NOW, workspaces, rail: railNode,
            verdict: EF.nextActionVerdictFor ? EF.nextActionVerdictFor({ item: VIEW.exceptions[0], rail, decidedBy: "Fake Agent One (agent)" }) : null })),
        p.inspector ? h(EF.AuthorityInspectorPanel, { view: p.inspector }) : null,
        p.controls ? h(AC.AuthorityControls, p.controls) : null)
      const userContext = { userId: "u", email: "fake.person@example.test", roles, brokerageId: "b", firstName: "Fake", lastName: "Person" }
      body = h(ShellProvider, null,
        h("div", { className: "flex h-screen bg-canvas" },
          h("div", { className: "hidden lg:flex w-64 border-r border-sidebar-border bg-sidebar" }, h(Sidebar, { navigation, userContext, badgeCounts: { pending_approvals: rail.actions.length } })),
          h("div", { className: "flex-1 flex flex-col overflow-hidden" },
            h(Header, { navigation, userContext, badgeCounts: { pending_approvals: rail.actions.length }, scope: null }),
            h("main", { className: "flex-1 overflow-auto pb-20 lg:pb-0 bg-canvas" }, h("div", { className: "mx-auto w-full max-w-[90rem] px-4 py-5 sm:px-6 lg:px-8 lg:py-8" }, content)),
            h("div", { className: "lg:hidden fixed bottom-0 left-0 right-0 border-t border-border bg-card" }, h(MobileBottomNav, { items: navigation.mobileBottomNav })))))
    }
    let markup = ""
    try { markup = renderToStaticMarkup(body) } catch (e) { markup = `<p style="padding:24px;font:16px sans-serif">Could not render ${p.key}: ${String((e as Error).stack).slice(0, 900)}</p>` }
    for (const m of markup.matchAll(/class="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) if (c) classes.add(c)
    pages[p.key] = markup
    // The words a person reads on the content (not the shell's menu): no stored key, enum or id may reach them.
    const main = markup.includes("<main") ? markup.slice(markup.indexOf("<main")) : markup
    const text = main.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ")
    const leaks = [...text.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)].map((m) => m[0])
    words.push(`${p.key}\tleaks=${leaks.length ? leaks.join(",") : "none"}`)
  }
  const tw = await import("@tailwindcss/node")
  const cssPath = join(ROOT, "app/globals.css")
  const compiler = await (tw as any).compile(readFileSync(cssPath, "utf8"), { base: dirname(cssPath), onDependency: () => {} })
  writeFileSync(join(OUT, "qa.css"), compiler.build([...classes]))
  const hasFonts = !!FONTS && ["geist.woff2", "newsreader-normal.woff2", "newsreader-italic.woff2"].every((f) => existsSync(join(FONTS, f)))
  const fontCss = hasFonts
    ? `<style>@font-face{font-family:"Geist";src:url(/__f/geist.woff2) format("woff2");font-weight:100 900}@font-face{font-family:"Newsreader";src:url(/__f/newsreader-normal.woff2) format("woff2");font-weight:200 800;font-style:normal}@font-face{font-family:"Newsreader";src:url(/__f/newsreader-italic.woff2) format("woff2");font-weight:200 800;font-style:italic}:root{--font-geist-sans:"Geist";--font-newsreader:"Newsreader"}</style>`
    : ""
  for (const p of personas) {
    const badge = `<div style="padding:2px 12px;background:#fff;border-bottom:1px dashed #999;font:600 11px/1.6 system-ui,sans-serif;color:#333">${LABEL} · ${p.title}</div>`
    writeFileSync(join(OUT, `${p.key}.html`), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${p.title} — ${LABEL}</title><link rel="stylesheet" href="qa.css">${fontCss}</head><body class="font-sans antialiased bg-background text-foreground">${badge}${pages[p.key]}</body></html>`)
  }
  console.log(`  · rendered ${personas.length} pages, ${classes.size} classes, fonts ${hasFonts ? "loaded" : "fallback"} → ${OUT}`)
  console.log(words.join("\n"))

  const ORIGIN = "http://ux.wave159qa.test"
  const serve = (r: any) => {
    const u = new URL(r.request().url())
    if (u.pathname.startsWith("/__f/") && hasFonts) { const f = join(FONTS, u.pathname.slice(5)); return existsSync(f) ? r.fulfill({ status: 200, contentType: "font/woff2", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" }) }
    if (u.pathname.startsWith("/__q/")) { const f = join(OUT, u.pathname.slice(5)); return existsSync(f) ? r.fulfill({ status: 200, contentType: f.endsWith(".css") ? "text/css" : "text/html", body: readFileSync(f) }) : r.fulfill({ status: 404, body: "" }) }
    return r.fulfill({ status: 404, body: "" })
  }
  const { chromium } = await import("playwright")
  const browser = await chromium.launch()
  const rows: string[] = []
  let overflow = 0
  try {
    for (const p of personas) for (const { w, h: vh } of p.widths) {
      const ctx = await browser.newContext({ viewport: { width: w, height: vh }, deviceScaleFactor: 1, isMobile: w < 500, hasTouch: w < 500 })
      const page = await ctx.newPage()
      await page.route("**/*", serve)
      await page.goto(`${ORIGIN}/__q/${p.key}.html`)
      await page.evaluate(() => (document as any).fonts?.ready)
      const sw = await page.evaluate(() => { const m = document.querySelector("main") as HTMLElement | null; return Math.max((document.scrollingElement as HTMLElement).scrollWidth, m ? m.scrollWidth - m.clientWidth + window.innerWidth : 0) })
      const clipped = await page.evaluate((vw: number) => [...document.querySelectorAll("body *")].filter((el) => { if (el.closest('[aria-hidden="true"]') || el.closest("div.w-64")) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.right > vw + 1 }).slice(0, 5).map((el) => `${el.tagName.toLowerCase()}.${String(el.getAttribute("class") ?? "").split(" ").slice(0, 3).join(".")}`), w)
      await page.addStyleTag({ content: ".h-screen{height:auto!important;min-height:100vh}.flex-col.overflow-hidden,main.overflow-auto{overflow:visible!important;min-width:0}div.w-64{align-self:flex-start;height:100vh;overflow:hidden}.lg\\:hidden.fixed{position:static!important;min-width:0;width:100%}" })
      const sh = await page.evaluate(() => (document.scrollingElement as HTMLElement).scrollHeight)
      const file = `${p.key}-${w}.png`
      await page.screenshot({ path: join(OUT, file), fullPage: sh <= 14000, ...(sh > 14000 ? { clip: { x: 0, y: 0, width: w, height: 14000 } } : {}) })
      if (sw > w || clipped.length) overflow++
      rows.push(`${p.key}\t${w}\t${file}\tscrollWidth=${sw}${sw > w ? " (SIDEWAYS SCROLL)" : ""}${clipped.length ? `\tpast-edge: ${clipped.join(", ")}` : ""}`)
      await ctx.close()
    }
  } finally { await browser.close() }
  writeFileSync(join(OUT, "INDEX.tsv"), rows.join("\n") + "\n")
  console.log(rows.join("\n"))
  console.log(`WAVE159_QA_SCREENS shots=${rows.length} overflow=${overflow} dir=${OUT}`)
}
main().catch((e) => { console.error(e); process.exit(1) })
