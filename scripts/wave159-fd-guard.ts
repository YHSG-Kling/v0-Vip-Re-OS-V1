#!/usr/bin/env tsx
/**
 * scripts/wave159-fd-guard.ts (npm run test:wave159-fd) — WAVE 159 · ROUND QZ · FIX LANE FD · the Marketing Studio and the
 * Design Studio, repaired against reviewer B's captures (score-B: studio, studio--empty, studio-gallery, studio-editor,
 * studio-editor-conflict, studio-editor-restore, studio-create-choice).
 *
 * WHAT IT PROVES, by driving the product's own modules (never a copy of them) wherever the defect lives in code that runs:
 *   A. ONE COUNT SOURCE — the decisions card's empty line is derived from the SAME rows as step 04 and the stage strip
 *      (contentCommandCenterProofSeam.decisionsEmptyLine), and the legacy KPI tiles / "ready for launch" block that counted a
 *      different source are gone from the page (stripped source; control: the finder sees them in a specimen; the survivors the
 *      tombstone names exist).
 *   B. ONE EMPTY STATE — studioIsEmpty is true only for a read that succeeded with nothing and no search; the page renders ONE
 *      empty block with one primary and one secondary action, the zero-only grids and the empty decisions card wait for content.
 *   C. LAYOUT at 390 / the title said twice / the date input's visible label (stripped source, listed with file:line in the report).
 *   D. THE EXPORT GATE — designStudioEditorProofSeam.ExportControls rendered with and without blockers: "Fix N issues" is the
 *      primary while blockers exist, Export is DISABLED and described by the reason; the review view lists the blockers
 *      (printQaBlockerList, one source with printQaBlockerCount) under the width rule, which comes FIRST.
 *   E. THE FOCUS TRAP — inertOutside driven on a plain object tree (there is no DOM here): everything outside the dialog becomes
 *      inert, its ancestors do not, the undo clears only what it set; a tab walker over the same tree is the positive control.
 *   F. THE LISTING BINDING — loadDesignStudio on scripts/in-memory-supabase.ts suggests the seat's newest ACTIVE listing inside
 *      its listing scope (its own first); a newer sold one, an out-of-scope one and another tenant's are never suggested; a
 *      refused read is STATED (listingsError), never shown as "no listings".
 *   G. THE GALLERY — "Which listing?", sample photos claimed only where drawn (data URIs from the browser over http), no empty
 *      logo plate, chips in one scroller.
 *   H. THE EDITOR — the diff line names from → to; the Unfolded preview scales to its column; layer names wrap.
 *   I. THE CONFLICT AND RESTORE DIALOGS — the restore carries when the version was saved and shows its thumbnail; one word per
 *      thing (the version by its name, "revision" only for saves); the backdrop keeps focus in the dialog.
 *   J. CREATE-CHOICE — the two copies named in plain words; no "Nothing created yet" under a stored presentation.
 *
 * Red at base:  W159FD_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fd-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fd-guard.ts
 * Last lines:   N passed, M failed · WAVE159_FD_PASS | WAVE159_FD_FAIL · BLIND SPOTS
 * SIMULATED: in-memory database; every network request is refused and counted; brands, people and listings are invented here.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase } from "./in-memory-supabase"
// PROOF REACH: the modules below load at runtime from W159FD_ROOT (load()); these erased type-only imports state the dependency.
import type {} from "../lib/design-studio/design-document"
import type {} from "../lib/design-studio/design-store"

const ROOT = process.env.W159FD_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
async function t(name: string, body: () => Promise<boolean | [boolean, unknown]> | boolean | [boolean, unknown]) {
  try { const r = await body(); if (Array.isArray(r)) check(name, r[0], r[1]); else check(name, r) } catch (e) { check(name, false, `could not run: ${String((e as Error)?.message ?? e).slice(0, 300)}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()

const CLIENT = "app/dashboard/marketing/studio/marketing-studio-client.tsx"
const CCC = "app/dashboard/marketing/studio/components/content-command-center.tsx"
const EDITOR = "app/dashboard/marketing/studio/components/design-studio-editor.tsx"
const DELEGATION = "app/dashboard/marketing/studio/components/agent-delegation-panel.tsx"
const PDF_STUDIO = "app/dashboard/marketing/studio/components/artifact-pdf-studio.tsx"
const OPS = "app/dashboard/marketing/studio/components/marketing-ops-panel.tsx"

// ── seams (installed BEFORE any app module loads): Next-only specifiers, the studio's server actions and the campaign registry
// (a server module) are inert stubs — nothing in them is called; the pure functions and components below are the real ones ─────
const NET: string[] = []
globalThis.fetch = (async (url: unknown) => { NET.push(String(url).slice(0, 80)); throw new Error("network refused by the proof") }) as typeof fetch
const G = globalThis as any
G.__FD = { React: null as any }
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": "export default function Link(p) { const R = globalThis.__FD.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }",
  "next/navigation": "export const usePathname = () => '/dashboard/marketing/studio'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
  "next/dynamic": "export default function dynamic() { return function Dynamic() { return null } }",
}
function actionStub(file: string): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "proof stub" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string | null => spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const fromStudio = String(ctx?.parentURL ?? "").includes("/app/dashboard/marketing/studio/")
    if (spec.startsWith("@/") && ((spec.startsWith("@/app/actions/") && fromStudio) || spec === "@/lib/marketing/campaign-registry")) {
      const a = alias(spec); if (a) return { url: dataUrl(actionStub(a)), shortCircuit: true }
    }
    // a real file goes back through the chain (tsx compiles .ts / .tsx only for what its own resolver hands on)
    const aliased = spec.startsWith("@/") ? alias(spec) : null
    return next(aliased ? pathToFileURL(aliased).href : spec, ctx)
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const quiet = async <T = any,>(f: () => Promise<T>): Promise<T> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await f() } finally { console.warn = w; console.error = e; console.log = l }
}
const need = (o: any, name: string, where: string) => { if (typeof o?.[name] !== "function") throw new Error(AT_BASE ? `ABSENT AT BASE (${where}.${name})` : `${where}.${name} did not load${o?.__err ? `: ${o.__err}` : ""}`); return o[name] }
/** Every <button> in a static render: its attributes, class, visible text, disabled and described-by. */
const buttons = (html: string) => [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({
  text: visible(m[2]), cls: /class="([^"]*)"/.exec(m[1])?.[1] ?? "", disabled: /\sdisabled=""/.test(m[1]), describedBy: /aria-describedby="([^"]*)"/.exec(m[1])?.[1] ?? null,
}))
const byId = (html: string, id: string) => { const m = new RegExp(`id="${id}"[^>]*>([\\s\\S]*?)</`).exec(html); return m ? visible(m[1]) : null }

// ── fixtures (invented) ──────────────────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-00000000159f`
const BA = id("a", 1), BB = id("b", 1), UA = id("1", 1), UB = id("1", 2), AGA = id("2", 1), AGX = id("2", 3), AGB = id("2", 2)
const L_OWN_ACTIVE = id("4", 1), L_OTHER_ACTIVE_NEWER = id("4", 2), L_OWN_SOLD_NEWEST = id("4", 3), L_OUT_OF_SCOPE = id("4", 4), L_TENANT_B = id("4", 5), L_OWN_DRAFT = id("4", 6)
const STORE = "https://store.fixture.test"
const BRANDS: Record<string, any> = {
  A: { brokerageName: "Tidewater Lane Realty LLC", displayName: "Tidewater Lane Homes", agentName: "Rowan Pike", phone: "(555) 013-4400", website: "tidewater.example", tagline: "Shoreline homes, plainly shown", licenseLine: "License # SA-0077112 (FL)", brokerageLicenseLine: "Brokerage License # BK-5566778 (FL)", primary: "#123d5a", secondary: "#d8c08a", accent: "#2e8a7a", logoUrl: `${STORE}/a/logo.png`, fairHousing: "Equal Housing Opportunity.", fontFamily: null },
  C: { brokerageName: "Northlight Brokers LLC", displayName: "Northlight", agentName: "Sam Ortega", phone: "(555) 015-0001", website: "northlight.example", tagline: "Homes, honestly", licenseLine: "License # 01234567 (CA)", brokerageLicenseLine: null, primary: "#3a2a5e", secondary: "#f2d36b", accent: "#7a5cc4", logoUrl: null, fairHousing: "Equal Housing Opportunity.", fontFamily: null },
}
// a tiny well-formed base64 body: SAFE_HREF admits data:image/jpeg;base64 and https only
const DATA = (n: number) => `data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ${"A".repeat(n)}=`
const SAMPLE = { photos: [DATA(1), DATA(2), DATA(3)], portrait: DATA(4) }

function world(o: { scopeIds?: string[] | null; refuse?: Record<string, string>; missingColumns?: Record<string, string[]> } = {}) {
  const usr = (uid: string, b: string) => ({ id: uid, brokerage_id: b, user_type: "agent", platform_role: null, location_id: null, team_id: null, email: `seat-${uid.slice(-2)}@example.test`, first_name: "Seat", last_name: uid.slice(-2), deleted_at: null })
  const lst = (lid: string, b: string, address: string, status: string, created: string, agent: string) => ({ id: lid, brokerage_id: b, agent_id: agent, status, created_at: created, address, city: "Seaview", state: "FL", zip: "32000", list_price: 615000, bedrooms: 3, bathrooms: 2, sqft: 1840, public_remarks: "Light through every room.", open_house_event_date: null, deleted_at: null })
  const db = memSupabase({
    brokerages: [{ id: BA, name: "Tidewater" }, { id: BB, name: "Elsewhere" }],
    users: [usr(UA, BA), usr(UB, BB)],
    agents: [{ id: AGA, user_id: UA, brokerage_id: BA, bio: null, is_active: true }, { id: AGX, user_id: id("1", 3), brokerage_id: BA, bio: null, is_active: true }, { id: AGB, user_id: UB, brokerage_id: BB, bio: null, is_active: true }],
    organization_members: [], team_members: [], user_role_assignments: [], contacts: [], brokerage_settings: [], locations: [], teams: [],
    marketing_assets: [], listing_media: [], qr_codes: [], agent_action_ledger: [],
    listings: [
      lst(L_OWN_ACTIVE, BA, "12 Pier Road", "active", "2026-10-01T12:00:00Z", AGA),
      lst(L_OTHER_ACTIVE_NEWER, BA, "3 Harbor Lane", "active", "2026-11-01T12:00:00Z", AGX),
      lst(L_OWN_SOLD_NEWEST, BA, "88 Sold Street", "sold", "2026-12-01T12:00:00Z", AGA),
      lst(L_OWN_DRAFT, BA, "5 Draft Court", "draft", "2026-12-05T12:00:00Z", AGA),
      lst(L_OUT_OF_SCOPE, BA, "40 Dune Walk", "active", "2026-12-10T12:00:00Z", AGA),
      lst(L_TENANT_B, BB, "7 Other Tenant Way", "active", "2026-12-12T12:00:00Z", AGB),
    ],
  }, { uuidIds: true, refuse: o.refuse, missingColumns: o.missingColumns })
  const scopeIds = o.scopeIds === undefined ? [L_OWN_ACTIVE, L_OTHER_ACTIVE_NEWER, L_OWN_SOLD_NEWEST, L_OWN_DRAFT] : o.scopeIds
  const deps = {
    client: db as any, now: new Date("2026-12-16T15:00:00Z"), brand: async () => ({ ...BRANDS.A }),
    fetchImage: async () => null, host: async (_s: unknown, path: string) => `docref://documents/${path}`,
    // the actor's listing scope: tenant-pinned, and (when given) narrowed to the listings this seat may design for
    listingScope: async (_svc: unknown, a: any) => ({ ok: true, apply: (q: any) => (scopeIds ? q.eq("brokerage_id", a.brokerageId).in("id", scopeIds) : q.eq("brokerage_id", a.brokerageId)) }),
  }
  return { db, deps }
}

/** The legacy KPI-tile shapes: a second counter of campaigns / assets beside the Command Center's own counts. */
function legacyCounters(src: string): string[] {
  const hits: string[] = []
  // (a tile is a LABEL paragraph over its number; a status filter's <SelectItem>Pending Approval</SelectItem> is not a counter)
  for (const re of [/\bdashboard(?:\?)?\.assetsByApproval\b/, /\bdashboard(?:\?)?\.totalAssets\b/, /\bdashboard(?:\?)?\.campaignsByStatus\b/, /\bdashboard(?:\?)?\.totalCampaigns\b/, /ready for launch/i, /Create First Campaign/, /<p\b[^>]*>\s*(?:Pending Approval|Total Assets|Active Campaigns|Upcoming Events)\s*<\/p>/]) {
    const m = re.exec(src); if (m) hits.push(m[0])
  }
  return hits
}
/** The fake DOM node inertOutside touches, with a tab walker over it (the positive control's eyes). */
class FakeNode {
  parentElement: FakeNode | null = null
  children: FakeNode[] = []
  attrs = new Map<string, string>()
  constructor(public tagName: string, public name: string, public focusable = false) {}
  add(...c: FakeNode[]) { for (const x of c) { x.parentElement = this; this.children.push(x) } return this }
  hasAttribute(n: string) { return this.attrs.has(n) }
  setAttribute(n: string, v: string) { this.attrs.set(n, v) }
  removeAttribute(n: string) { this.attrs.delete(n) }
}
const tabWalk = (n: FakeNode): string[] => n.hasAttribute("inert") ? [] : [...(n.focusable ? [n.name] : []), ...n.children.flatMap(tabWalk)]

async function main() {
  console.log(`WAVE 159 FD — the Marketing Studio and the Design Studio, repaired (root: ${AT_BASE ? ROOT : "worktree"})`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__FD.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const D = await load("lib/design-studio/design-document.ts")
  const S = await load("lib/design-studio/design-store.ts")
  const CC = await quiet(() => load(CCC))
  const ED = await quiet(() => load(EDITOR))
  const seamC = CC?.contentCommandCenterProofSeam ?? {}
  const seamE = ED?.designStudioEditorProofSeam ?? {}
  const T: any[] = Array.isArray(D.DESIGN_TEMPLATES) ? D.DESIGN_TEMPLATES : []

  // ═══ A. ONE COUNT SOURCE ═════════════════════════════════════════════════════════════════════════════════════════════
  section("A · one count source: the decisions card, step 04 and the stage strip read the same rows; the legacy tiles are gone")
  await t("A1 NEGATIVE (absent at base) · with 1 piece awaiting approval the decisions card no longer says 'Nothing here is waiting on a decision' — it says the piece is with its approver (decisionsEmptyLine, driven)", () => {
    const line = need(seamC, "decisionsEmptyLine", "contentCommandCenterProofSeam")
    const one = line(1), two = line(2), none = line(0)
    return [/1 piece is with its approver/.test(one) && !/Nothing here is waiting/.test(one) && /2 pieces are with their approver/.test(two) && none === "Nothing is waiting on your decision." && !/\d/.test(none), { one, two, none }]
  })
  await t("A2 POSITIVE · the card's number IS step 04's: the Command Center feeds decisionsEmptyLine from flow step '04' (the same filter the stage chip counts), and the old fixed sentence is gone (stripped source)", () => {
    const c = code(CCC)
    return [/const awaitingShown = flow\.find\(\(f\) => f\.n === "04"\)\?\.count \?\? 0/.test(c) && /\{decisionsEmptyLine\(awaitingShown(?:\)|, )/.test(c) /* PIN MOVED (wave 159 round QZ pass 6, lane TA): the card also hands in how many of those pieces are the viewer's own (its approval queue) — the count is still step 04's */ && /n: "04"[^\n]*lifecycle\.stage === "awaiting_approval"/.test(c) && !/Nothing here is waiting on a decision/.test(c), "wiring"]
  })
  check("[control] the legacy-counter finder sees the old tiles in a specimen (Pending Approval, Total Assets, the second source's fields, the launch block)",
    legacyCounters(`const p = dashboard.assetsByApproval.pending; const t = dashboard.totalAssets; <p className="text-sm text-muted-foreground">Pending Approval</p><h3>Your studio is ready for launch</h3>`).length >= 4
    && legacyCounters(`<SelectItem value="pending_approval">Pending Approval</SelectItem>`).length === 0)
  await t("A3 NEGATIVE · the page no longer counts a SECOND source beside the Command Center: no KPI tile, no 'ready for launch' / 'Create First Campaign' block (stripped client — the tombstone naming the survivors is a comment, not a call site)", () => {
    const hits = legacyCounters(code(CLIENT))
    return [code(CLIENT) !== "" && hits.length === 0, hits]
  })
  await t("A4 POSITIVE · every survivor the tombstone names exists: the Command Center's stageCount, the Ops tab's 'Active Campaigns', the Overview's upcoming events, the one empty state", () => {
    const c = code(CCC), cl = code(CLIENT)
    const s = { stageCount: /const stageCount = useMemo/.test(c), ops: /Active Campaigns/.test(code(OPS)), upcoming: /dashboard\?\.upcomingEvents/.test(cl), empty: /data-surface-state="empty"/.test(c), tombstone: /TOMBSTONE[\s\S]{0,1200}content-command-center\.tsx[\s\S]{0,400}marketing-ops-panel\.tsx:55/.test(raw(CLIENT)) }
    return [Object.values(s).every(Boolean), s]
  })

  // ═══ B. ONE EMPTY STATE ══════════════════════════════════════════════════════════════════════════════════════════════
  section("B · one empty state: one primary, one secondary; the zero-only grids and the empty decisions card wait for content")
  await t("B1 POSITIVE (absent at base) · studioIsEmpty is true ONLY for a read that succeeded, returned nothing, under no search — [controls] a failed read, a search with no match, a read not yet back and one piece are each NOT empty", () => {
    const e = need(seamC, "studioIsEmpty", "contentCommandCenterProofSeam")
    const base = { loaded: true, error: null, total: 0, query: "" }
    const r = { empty: e(base), failed: e({ ...base, error: "refused" }), searched: e({ ...base, query: "pier" }), pending: e({ ...base, loaded: false }), one: e({ ...base, total: 1 }), blank: e({ ...base, query: "   " }) }
    return [r.empty && !r.failed && !r.searched && !r.pending && !r.one && r.blank, r]
  })
  const emptyBlock = (c: string) => /data-surface-state="empty"[\s\S]*?<\/section>/.exec(c)?.[0] ?? ""
  const actions = (block: string) => {
    const btn = [...block.matchAll(/<Button\b([^>]*)>/g)].map((m) => m[1])
    return { primary: btn.filter((a) => !/variant=/.test(a)).length, secondary: btn.filter((a) => /variant="outline"/.test(a)).length + [...block.matchAll(/<a\b[^>]*href=/g)].length }
  }
  check("[control] the action counter sees TWO primaries in a specimen empty block (the old page's three calls to action shape)",
    actions(`<section data-surface-state="empty"><Button onClick={a}>One</Button><Button onClick={b}>Two</Button></section>`).primary === 2)
  await t("B2 POSITIVE · the Command Center renders ONE empty block with exactly one primary ('Open the Design Studio') and one secondary ('New campaign'), BEFORE the flow grid and the decisions card, which render only when it is not empty; the search and the stage strip step aside while empty", () => {
    const c = code(CCC), block = emptyBlock(c), a = actions(block)
    const order = c.indexOf('data-surface-state="empty"') > 0 && c.indexOf('data-surface-state="empty"') < c.indexOf('aria-labelledby="ccc-flow"') && /\) : empty \? \(/.test(c)
    const r = { a, opens: /Open the Design Studio/.test(block), campaign: /New campaign/.test(block), order, form: /\{empty \? null : <form/.test(c), nav: /\{empty \? null : <nav/.test(c), one: (c.match(/data-surface-state="empty"/g) ?? []).length === 1 }
    return [a.primary === 1 && a.secondary >= 1 && r.opens && r.campaign && order && r.form && r.nav && r.one, r]
  })
  await t("B3 POSITIVE · the page wires the Command Center's empty state: it passes onNewCampaign and onEmptyChange, and the hero's 'New Campaign' trigger steps aside while the Command tab is empty (the dialog stays mounted)", () => {
    const cl = code(CLIENT)
    // (round QZ pass 2, lane FQ2: the mount also hands the Create panel in — createPanel={<ArtifactPdfStudio />} — so it sits under
    // the Catalog heading; the pin allows that one trailing prop and holds the same empty-state wiring)
    return [/<ContentCommandCenter initialGallery=\{initialGallery\} onNewCampaign=\{openNewCampaign\} onEmptyChange=\{setCommandEmpty\}(?: createPanel=\{<ArtifactPdfStudio \/>\})? \/>/.test(cl) && /\{activeTab === "command" && commandEmpty \? null : \(\s*<DialogTrigger asChild>/.test(cl) && /<Dialog open=\{isCreateCampaignOpen\}/.test(cl), "wiring"]
  })

  // ═══ C. LAYOUT ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · layout at 390, the title said once, the date input's visible label (stripped source)")
  // Round QZ pass 2 (lane FQ2): the pin moved with the layout. Below md the strip is ONE row that scrolls sideways (five rows of three
  // took ~350 px of a 390 phone's first screen — reviewer S2), so the rule this check holds — no label runs onto its neighbor (four to
  // a row overflowed "Command Center" at 390), each label wraps inside its own cell, no tab wears violet — is read on that row: every
  // cell has a FIXED width that does not shrink (w-[…] shrink-0 min-w-0), its label span wraps (whitespace-normal), and the list
  // never lays four cells to a row on a phone (no bare grid-cols-4).
  await t("C1 NEGATIVE · no tab label runs onto its neighbor at 390 (four to a row overflowed 'Command Center'): below md one scrolling row of FIXED-width cells whose labels wrap in their cell, a grid from md, and no tab wears violet", () => {
    const cl = code(CLIENT)
    const list = /<TabsList className="([^"]*)"/.exec(cl)?.[1] ?? ""
    const triggers = [...cl.matchAll(/<TabsTrigger\b[\s\S]*?className="([^"]*)"/g)].map((m) => m[1])
    const labels = (cl.match(/<span className="text-xs whitespace-normal leading-tight text-center">/g) ?? []).length
    // Round QZ (lane FR-B): this check was BLIND to the shared TabsTrigger's own `flex-1` (flex-basis 0%), which voids a cell's width —
    // it passed while fifteen cells shared ~330 px at 390 and every label printed over its neighbor (reviewers S1, S2: 24 / 28 text
    // overlaps). A fixed width only holds when the cell's flex basis is auto: each cell must also say `flex-none` (or `basis-auto`)
    // whenever the shared trigger it extends is flex-1.
    const sharedFlex1 = /\bflex-1\b/.test(/function TabsTrigger[\s\S]*?className=\{cn\(\s*"([^"]*)"/.exec(code("app/components/ui/tabs.tsx"))?.[1] ?? "")
    const keepsWidth = (c: string) => !sharedFlex1 || /(^|\s)(flex-none|basis-auto)(\s|$)/.test(c)
    return [/\bflex\b/.test(list) && /\boverflow-x-auto\b/.test(list) && /\bmd:grid\b/.test(list) && !/(^|\s)grid-cols-4\b/.test(list) && triggers.length >= 7 && labels >= triggers.length
      && triggers.every((c) => /min-w-0/.test(c) && /\bw-\[[^\]]+\]/.test(c) && /\bshrink-0\b/.test(c) && keepsWidth(c) && !/violet/.test(c)), { list, labels, triggers: triggers.length, sharedFlex1, widthVoided: triggers.filter((c) => !keepsWidth(c)).length, violet: triggers.filter((c) => /violet/.test(c)).length }]
  })
  await t("C1 POSITIVE CONTROL · the width rule sees the trap it was written for: the shared trigger IS flex-1, and the pre-fix cell (w-[5.75rem] shrink-0 min-w-0, no flex-none) is caught", () => {
    const shared = /function TabsTrigger[\s\S]*?className=\{cn\(\s*"([^"]*)"/.exec(code("app/components/ui/tabs.tsx"))?.[1] ?? ""
    const prefix = "w-[5.75rem] shrink-0 min-w-0 flex-col gap-1 h-auto py-3 md:w-auto"
    return [/\bflex-1\b/.test(shared) && !/(^|\s)(flex-none|basis-auto)(\s|$)/.test(prefix) && /(^|\s)flex-none(\s|$)/.test(`w-[5.75rem] flex-none ${prefix}`), shared.slice(0, 120)]
  })
  await t("C2 NEGATIVE · the title is said once: the hero's h1 is for the outline only (sr-only), no visible 'Marketing Studio' heading repeats the header; the gallery's shell is titled 'Start a design' under its 'Design Studio' eyebrow", () => {
    const cl = code(CLIENT), ed = code(EDITOR)
    const h1s = [...cl.matchAll(/<h1\b([^>]*)>([^<]*)<\/h1>/g)].map((m) => ({ cls: m[1], text: m[2].trim() }))
    return [h1s.length === 1 && /sr-only/.test(h1s[0].cls) && h1s[0].text === "Marketing Studio" && /<Shell onClose=\{onClose\} title="Start a design">/.test(ed), h1s]
  })
  await t("C3 NEGATIVE · the delegation's date input has a VISIBLE label ('Access ends on'), not an aria-label only", () => {
    const c = code(DELEGATION)
    return [/<label[^>]*>Access ends on\s*<Input type="date"/.test(c) && !/aria-label="Expires"/.test(c), "label"]
  })
  await t("C4 POSITIVE · the search takes the whole first row below sm; the gallery's purpose chips are ONE horizontal scroller below sm", () => {
    const c = code(CCC), ed = code(EDITOR)
    return [/<div className="relative min-w-0 basis-full sm:basis-auto[^"]*">\s*<Search/.test(c) && /aria-label="Show templates for" className="[^"]*overflow-x-auto[^"]*sm:flex-wrap/.test(ed) && /shrink-0 whitespace-nowrap rounded-full/.test(ed), "classes"]
  })

  // ═══ D. THE EXPORT GATE ══════════════════════════════════════════════════════════════════════════════════════════════
  section("D · the export gate: 'Fix N issues' is the primary while blockers exist; Export is disabled and says why")
  {
    const EC = seamE.ExportControls
    const bar = (blockers: number, menuOpen = false) => renderToStaticMarkup(h(EC, { layout: "bar", blockers, busy: null, print: true, pageNumber: 1, onFix: () => {}, onExport: () => {}, menuOpen, onMenu: () => {}, last: null }))
    const review = (blockers: number) => renderToStaticMarkup(h(EC, { layout: "review", blockers, busy: null, print: true, pageNumber: 1, onExport: () => {} }))
    await t("[control] with NO blockers Export is the enabled primary, nothing says 'Fix', and nothing describes a refusal", () => {
      if (typeof EC !== "function") throw new Error(AT_BASE ? "ABSENT AT BASE (designStudioEditorProofSeam.ExportControls)" : `ExportControls did not load ${ED?.__err ?? ""}`)
      const b = buttons(bar(0))
      return [b.length === 1 && /Export/.test(b[0].text) && !b[0].disabled && b[0].describedBy === null && !/Fix/.test(visible(bar(0))), b]
    })
    await t("D1 NEGATIVE (absent at base) · with 6 blockers the bar shows 'Fix 6 issues' as the PRIMARY (the class the enabled Export wears), and Export is DISABLED, no longer primary, and described by 'Export is off until the 6 issues in the print check are fixed.'", () => {
      if (typeof EC !== "function") throw new Error("ExportControls absent")
      const primary = buttons(bar(0))[0].cls, html = bar(6), b = buttons(html)
      const fix = b.find((x) => /^Fix 6 issues$/.test(x.text)), ex = b.find((x) => /Export/.test(x.text))
      return [!!fix && fix.cls === primary && !!ex && ex.disabled && ex.cls !== primary && ex.describedBy === "ds-export-why-bar" && byId(html, "ds-export-why-bar") === "Export is off until the 6 issues in the print check are fixed." && b.indexOf(fix!) < b.indexOf(ex!), b]
    })
    await t("D2 NEGATIVE · a blocked export cannot open its menu (menuOpen while blocked renders no menu) — [control] unblocked, the same call renders the menu with 'Print PDF'", () => {
      if (typeof EC !== "function") throw new Error("ExportControls absent")
      return [!/role="menu"/.test(bar(2, true)) && /role="menu"/.test(bar(0, true)) && /Print PDF/.test(bar(0, true)), "menu"]
    })
    await t("D3 NEGATIVE · the review view (below 1024 px): with 2 blockers both export buttons are DISABLED and described by a visible reason; [control] with none both are enabled and nothing describes a refusal", () => {
      if (typeof EC !== "function") throw new Error("ExportControls absent")
      const on = review(2), off = review(0), b = buttons(on), c = buttons(off)
      return [b.length === 2 && b.every((x) => x.disabled && x.describedBy === "ds-export-why-review") && /Export is off until the 2 issues below are fixed/.test(byId(on, "ds-export-why-review") ?? "") && c.length === 2 && c.every((x) => !x.disabled && x.describedBy === null), { b, c }]
    })
    await t("D4 POSITIVE · ONE gate for both places: the top bar and the review view render ExportControls on the same number (exportBlockers), the bar's Fix opens the export list (#ds-export-check), and the old inline Export menu is gone", () => {
      const ed = code(EDITOR)
      const r = { bar: /<ExportControls layout="bar" blockers=\{exportBlockers\}[^>]*onFix=\{fixIssues\}/.test(ed), review: /<ExportControls layout="review" blockers=\{exportBlockers\}/.test(ed), one: (ed.match(/Export<ChevronDown/g) ?? []).length === 1, target: /id="ds-export-check"/.test(ed) && /getElementById\("ds-export-check"\)/.test(ed), number: /const exportBlockers = \(check\?\.errors\.length \?\? 0\) \|\| printBlockers/.test(ed) }
      return [Object.values(r).every(Boolean), r]
    })
    await t("D5 POSITIVE (absent at base) · the review view LISTS the blockers: printQaBlockerList returns the print check's blockers, one source with printQaBlockerCount (same length), each with its page and message", () => {
      const list = need(D, "printQaBlockerList", "design-document"), count = need(D, "printQaBlockerCount", "design-document")
      const doc = T.find((x) => x.id === "fp-flyer-feature")?.build()
      const l = list(doc, BRANDS.C, { listing: null }), n = count(doc, BRANDS.C, { listing: null })
      return [n > 0 && l.length === n && l.every((f: any) => Number.isInteger(f.page) && typeof f.message === "string" && f.message.length > 3), { n, first: l.slice(0, 2) }]
    })
    await t("D6 NEGATIVE · in the review view the width rule comes FIRST (it was the last line, below the fold) and is said once; the blocker list renders under the Review heading", () => {
      const ed = code(EDITOR)
      // Round QZ pass 2 (lane FQ2): the banner's second sentence now depends on the export state (it said "export it" while
      // export was refused — reviewer S2), so the width rule is ONE constant rendered once, FIRST in the banner, and what the
      // review can do follows it (reviewCanDo, driven in test:wave159-fq2). Same rule: first, said once, list under Review.
      const rule = "Editing needs a screen at least 1024 px wide."
      const banner = "<span>{REVIEW_WIDTH_RULE} {reviewCanDo(exportBlockers)}</span>"
      const at = ed.indexOf(banner), review = ed.indexOf('aria-labelledby="ds-read-review"')
      return [ed.includes(`const REVIEW_WIDTH_RULE = "${rule}"`) && ed.split(rule).length === 2 && ed.split("{REVIEW_WIDTH_RULE}").length === 2 && at > 0 && review > 0 && at < review && ed.indexOf("printBlockerList.map(", review) > review, { at, review }]
    })
  }

  // ═══ E. THE FOCUS TRAP ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("E · the conflict and restore dialogs keep focus: everything outside is inert while open (inertOutside, driven)")
  {
    const tree = () => {
      const N = (tag: string, name: string, f = false) => new FakeNode(tag, name, f)
      const html = N("HTML", "html"), body = N("BODY", "body"), head = N("HEAD", "head")
      const app = N("DIV", "app"), editorRoot = N("DIV", "editor-root"), header = N("HEADER", "editor-header"), overlay = N("DIV", "overlay"), dialog = N("DIV", "dialog")
      const toast = N("DIV", "toast")
      toast.setAttribute("inert", "")
      html.add(head, body)
      body.add(app.add(N("A", "sidebar-link", true), N("BUTTON", "page-button", true)), toast.add(N("BUTTON", "toast-button", true)), editorRoot.add(header.add(N("BUTTON", "export-button", true)), overlay.add(dialog.add(N("BUTTON", "load-latest", true), N("BUTTON", "keep-mine", true)))))
      return { html, body, head, app, editorRoot, header, overlay, dialog, toast }
    }
    await t("[control] the tab walker sees the defect: with no inert walk, Tab reaches the sidebar, the page and the editor's own Export behind the dialog", () => {
      const w = tree(), stops = tabWalk(w.html)
      return [["sidebar-link", "page-button", "export-button", "load-latest", "keep-mine"].every((s) => stops.includes(s)) && !stops.includes("toast-button"), stops]
    })
    await t("E1 NEGATIVE (absent at base) · inertOutside(overlay) leaves ONLY the dialog's controls reachable; the overlay's ancestors are not made inert; <head> (outside <body>) is untouched", () => {
      const f = need(seamE, "inertOutside", "designStudioEditorProofSeam")
      const w = tree(); f(w.overlay)
      const stops = tabWalk(w.html)
      return [JSON.stringify(stops) === JSON.stringify(["load-latest", "keep-mine"]) && w.app.hasAttribute("inert") && w.header.hasAttribute("inert") && !w.editorRoot.hasAttribute("inert") && !w.overlay.hasAttribute("inert") && !w.body.hasAttribute("inert") && !w.head.hasAttribute("inert"), stops]
    })
    await t("E2 POSITIVE · the undo clears ONLY what it set: the page is reachable again, and the toast that was inert before the dialog opened stays inert", () => {
      const f = need(seamE, "inertOutside", "designStudioEditorProofSeam")
      const w = tree(); const before = tabWalk(w.html); const undo = f(w.overlay); undo()
      return [JSON.stringify(tabWalk(w.html)) === JSON.stringify(before) && w.toast.hasAttribute("inert") && !w.app.hasAttribute("inert"), tabWalk(w.html)]
    })
    await t("E3 POSITIVE · the Modal runs the walk while open and undoes it before focus returns to the opener; a press on the backdrop keeps focus in the dialog (stripped source)", () => {
      const ed = code(EDITOR)
      const modal = /function Modal\([\s\S]*?\n}\n/.exec(ed)?.[0] ?? ""
      const r = { walk: /inertOutside\(overlayRef\.current/.test(modal), undo: /return \(\) => \{[^{}]*\brelease\(\);?\s*if \(opener\?\.isConnected\) opener\.focus\(\)\s*\}/.test(modal) /* (round QZ pass 2, lane FQ2: the cleanup also removes the dialog's Tab listener first; the undo still runs before focus returns) */, backdrop: /onMouseDown=\{\(e\) => \{ if \(e\.target === e\.currentTarget\) \{ e\.preventDefault\(\); ref\.current\?\.focus\(\) \} \}\}/.test(modal), overlay: /<div ref=\{overlayRef\}/.test(modal) }
      return [Object.values(r).every(Boolean), r]
    })
  }

  // ═══ F. THE LISTING BINDING ══════════════════════════════════════════════════════════════════════════════════════════
  section("F · 'Which listing?': the store suggests the seat's newest ACTIVE listing inside its scope (loadDesignStudio, in-memory database)")
  {
    const load0 = need(S, "loadDesignStudio", "design-store")
    const A = { userId: UA, brokerageId: BA, userType: "agent", agentId: AGA }
    await t("[control] with no listing named, context.listing stays NONE — the suggestion never pretends the link named one", async () => {
      const w = world(); const r = await quiet(() => load0(A, w.deps))
      return [r.ok === true && (r.context?.listing ?? null) === null, r.ok ? r.context : r.error]
    })
    await t("F1 POSITIVE (absent at base) · the agent's OWN newest active listing is suggested (12 Pier Road) — not a colleague's newer active one, not their newer SOLD or DRAFT one, not a newer active one outside their scope, not another tenant's; the choices come newest first", async () => {
      const w = world(); const r = await quiet(() => load0(A, w.deps))
      const ids = (r.listings ?? []).map((l: any) => l.id)
      return [r.ok === true && r.suggestedListingId === L_OWN_ACTIVE && JSON.stringify(ids) === JSON.stringify([L_OWN_DRAFT, L_OWN_SOLD_NEWEST, L_OTHER_ACTIVE_NEWER, L_OWN_ACTIVE]) && !ids.includes(L_OUT_OF_SCOPE) && !ids.includes(L_TENANT_B) && r.listingsError === null, { s: r.suggestedListingId, ids, e: r.listingsError }]
    })
    await t("F2 NEGATIVE · a seat with no agent row (a broker) is suggested the newest ACTIVE listing in scope (3 Harbor Lane) — never the newer sold one", async () => {
      const w = world(); const r = await quiet(() => load0({ ...A, agentId: null }, w.deps))
      return [r.ok === true && r.suggestedListingId === L_OTHER_ACTIVE_NEWER, r.suggestedListingId]
    })
    await t("F3 NEGATIVE · with the whole tenant in scope, the newest active listing is the tenant's own (40 Dune Walk) — another tenant's NEWER active listing is never read, never suggested", async () => {
      const w = world({ scopeIds: null }); const r = await quiet(() => load0({ ...A, agentId: null }, w.deps))
      return [r.ok === true && r.suggestedListingId === L_OUT_OF_SCOPE && !(r.listings ?? []).some((l: any) => l.id === L_TENANT_B), r.suggestedListingId]
    })
    await t("F4 NEGATIVE · no active listing in scope → no suggestion (the gallery previews the labeled sample)", async () => {
      const w = world({ scopeIds: [L_OWN_SOLD_NEWEST, L_OWN_DRAFT] }); const r = await quiet(() => load0(A, w.deps))
      return [r.ok === true && r.suggestedListingId === null && (r.listings ?? []).length === 2, r.suggestedListingId]
    })
    await t("F5 NEGATIVE (fail closed) · a REFUSED listings read (RLS) and a read naming a column the table lacks are both STATED (listingsError) with no suggestion — never shown as 'you have no listings'; the studio itself still opens", async () => {
      const a = await quiet(() => load0(A, world({ refuse: { listings: "permission denied for table listings" } }).deps))
      const b = await quiet(() => load0(A, world({ missingColumns: { listings: ["status"] } }).deps))
      const ok = (r: any) => r.ok === true && /could not be read/.test(r.listingsError ?? "") && r.suggestedListingId === null && (r.listings ?? []).length === 0
      return [ok(a) && ok(b), { a: a.listingsError, b: b.listingsError }]
    })
    await t("F6 POSITIVE · the editor previews and BINDS the chosen listing: the gallery's listing is the choice, else the link's, else the suggestion; a listing piece is created bound to it (stripped source)", () => {
      const ed = code(EDITOR)
      return [/listingChoice === undefined \? \(studio\.context\?\.listing\?\.id \?\? studio\.suggestedListingId \?\? null\) : listingChoice/.test(ed) && /const bindTo = galleryListing && type && DESIGN_ARTIFACT_TYPES\[[^\]]*\]\?\.listing \? galleryListing\.id : null/.test(ed) && /createDesignAction\(templateId, bindTo\)/.test(ed) && /<GalleryView brand=\{studio\.brand\} listing=\{galleryListing\}/.test(ed) && /onListing=\{\(id\) => setListingChoice\(id\)\}/.test(ed), "wiring"]
    })
  }

  // ═══ G. THE GALLERY ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("G · the gallery: 'Which listing?', sample photos claimed only where drawn, no empty logo plate")
  {
    const thumb = (doc: any, brand: any, o: any) => need(D, "designGalleryThumbnail", "design-document")(doc, brand, { pixelWidth: 240, ...o })
    const flyer = () => T.find((x) => x.id === "fp-flyer-feature")?.build()
    await t("[control] over an http origin with no sample photos handed in, a photo slot draws NO photograph and the result says so (samplePhotos false) — the capture's blank slots", () => {
      const r = thumb(flyer(), BRANDS.A, { listing: null, origin: "http://localhost:3000" })
      return [r.samplePhotos === false && !/data:image|localhost/.test(r.svg), r.samplePhotos]
    })
    await t("G1 POSITIVE (absent at base) · the browser's data-URI sample photos are DRAWN over http, and the result says a sample photo was drawn; an https origin still draws its own", () => {
      const r = thumb(flyer(), BRANDS.A, { listing: null, origin: "http://localhost:3000", samplePhotos: SAMPLE })
      const s = thumb(flyer(), BRANDS.A, { listing: null, origin: "https://app.example.test" })
      return [r.samplePhotos === true && r.svg.includes(SAMPLE.photos[0]) && s.samplePhotos === true && /app\.example\.test\//.test(s.svg), { http: r.samplePhotos, https: s.samplePhotos }]
    })
    await t("G2 NEGATIVE · a sample photo that is not a data:image or https URI is refused whole: nothing of it reaches the SVG, and no photo is claimed", () => {
      const r = thumb(flyer(), BRANDS.A, { listing: null, origin: "http://localhost:3000", samplePhotos: { photos: ["http://evil.example/x.jpg", "javascript:alert(1)", DATA(1)], portrait: null } })
      return [r.samplePhotos === false && !/evil\.example|javascript:/.test(r.svg), r.samplePhotos]
    })
    await t("G3 NEGATIVE · with no logo in the kit the preview draws NO empty white 'Logo plate' (identical to the page without it); [control] with a logo the plate is drawn behind it", () => {
      const tpl = T.find((x) => x.build().pages[0].layers.some((l: any) => l.kind === "shape" && /^logo plate$/i.test(l.name)))
      if (!tpl) return [false, "no template carries a Logo plate on its first page"]
      const doc = tpl.build(), bare = { ...doc, pages: doc.pages.map((p: any, i: number) => (i ? p : { ...p, layers: p.layers.filter((l: any) => !(l.kind === "shape" && /^logo plate$/i.test(l.name))) })) }
      const o = { listing: null, origin: "https://app.example.test" }
      const noLogo = thumb(doc, BRANDS.C, o).svg === thumb(bare, BRANDS.C, o).svg
      const withLogo = thumb(doc, BRANDS.A, o).svg !== thumb(bare, BRANDS.A, o).svg
      return [noLogo && withLogo, { template: tpl.id, noLogo, withLogo }]
    })
    const GV = seamE.GalleryView
    const listing = { id: L_OWN_ACTIVE, address: "12 Pier Road", city: "Seaview", state: "FL", price: 615000, beds: 3, baths: 2, sqft: 1840 }
    const view = (origin: string, props: Record<string, unknown>) => {
      ;(globalThis as any).window = { location: { origin } }
      try { return renderToStaticMarkup(h(GV, { brand: BRANDS.A, listing: null, purpose: "listing", onPurpose: () => {}, busy: false, onPick: () => {}, ...props })) as string } finally { delete (globalThis as any).window }
    }
    let httpPlain = "", httpPhotos = ""
    await t("G4 NEGATIVE · over http with no sample photos the gallery does NOT claim sample photos: its intro says photo spaces stay empty, and no card is tagged 'Sample photos'; 'Which listing?' offers the seat's listings with a no-listing choice", () => {
      if (typeof GV !== "function") throw new Error("designStudioEditorProofSeam.GalleryView is absent")
      httpPlain = view("http://localhost:3000", { listing, listings: [listing, { ...listing, id: L_OTHER_ACTIVE_NEWER, address: "3 Harbor Lane" }], onListing: () => {} })
      const txt = visible(httpPlain)
      const select = /<label[^>]*>Which listing\?\s*<select[^>]*>([\s\S]*?)<\/select>/.exec(httpPlain)?.[1] ?? ""
      return [!/with sample photos/.test(txt) && /photo spaces stay empty until you choose your photos/.test(txt) && !/>Sample[^<]*\bphotos</.test(httpPlain) && /No listing — preview a sample listing/.test(select) && /12 Pier Road, Seaview · \$615,000/.test(visible(select)) && /3 Harbor Lane/.test(select) && /<option value="[^"]*" selected="">12 Pier Road/.test(select), { select: visible(select).slice(0, 200) }]
    })
    await t("G5 POSITIVE · with the browser's sample photos the gallery claims them and draws them; [control] with no chooser handed in there is no 'Which listing?'", () => {
      if (typeof GV !== "function") throw new Error("GalleryView absent")
      httpPhotos = view("http://localhost:3000", { samplePhotos: SAMPLE })
      return [/with sample photos/.test(visible(httpPhotos)) && httpPhotos.includes(SAMPLE.photos[0]) && !/Which listing\?/.test(httpPhotos), "photos"]
    })
    await t("G6 NEGATIVE (fail closed) · a refused listings read is SAID in the gallery (role=alert), never 'You have no listings to design for yet'; [control] no listings and no error says exactly that", () => {
      if (typeof GV !== "function") throw new Error("GalleryView absent")
      const err = view("http://localhost:3000", { listings: [], onListing: () => {}, listingsError: "Your listings could not be read (permission denied)." })
      const none = view("http://localhost:3000", { listings: [], onListing: () => {} })
      return [/role="alert"[^>]*>Your listings could not be read/.test(err) && !/no listings to design for/.test(err) && /You have no listings to design for yet\./.test(none), "states"]
    })
  }

  // ═══ H. THE EDITOR ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("H · the editor: the diff names from → to, the Unfolded preview scales, layer names wrap")
  await t("H1 NEGATIVE · the conflict's diff line says the background changed FROM what TO what (a brand token by its label, a hex in capitals); [control] the same page twice has no background line", () => {
    const diff = need(D, "diffDesignDocuments", "design-document")
    const base = T[0].build()
    const withBg = (bg: string) => ({ ...base, pages: base.pages.map((p: any, i: number) => (i ? p : { ...p, background: bg })) })
    const a = diff(withBg("white"), withBg("#f4efe6")), b = diff(withBg("brand:primary"), withBg("paper")), same = diff(withBg("white"), withBg("white"))
    // Round QZ (lane FR-B): the page is named as the merge's choice rows and the review blockers name it — "Outside (page 1)", its name
    // and its place — not "Page 1" here and "Page "Outside"" one line below (reviewer S2). The rule held (from → to, in words) is
    // unchanged; the pin moves to the page's one name.
    const where = `${base.pages[0].name} (page 1)`
    return [a.includes(`${where}: the background color changed from White to #F4EFE6.`) && b.includes(`${where}: the background color changed from Brand primary to Paper.`) && !same.some((l: string) => /background/.test(l)), { a: a.filter((l: string) => /background/.test(l)), b: b.filter((l: string) => /background/.test(l)) }]
  })
  await t("H2 NEGATIVE · the Unfolded preview SCALES to its column (width 100%, height auto — it was a fixed 300 px in a 261 px column, the cover panel cut off); [control] the figure is there", () => {
    const panel = need(D, "printQaPanelHtml", "design-document")
    const tpl = T.find((x) => typeof D.designFolds === "function" && D.designFolds(x.size, 0).length >= 2)
    if (!tpl) return [false, "no folded template"]
    const html = panel(tpl.build(), BRANDS.A, { pageIndex: 0 })
    const fig = /aria-label="Unfolded preview"><div[^>]*>(<svg[^>]*>)/.exec(html)?.[1] ?? ""
    return [fig !== "" && /style="display:block;width:100%;max-width:100%;height:auto"/.test(fig) && /viewBox=/.test(fig), { template: tpl.id, svgTag: fig.slice(0, 160) }]
  })
  // round QZ (lane FR-B): the row prints the Layers list's told-apart name (layerListNames, K3), falling back to the stored name — the
  // rule held here (the name wraps, never truncates) is unchanged; the finder reads either spelling of the name span
  const nameSpan = (src: string) => /<span className="([^"]*)">\{(?:listName\.get\(l\.id\) \?\? )?l\.name\}<\/span>/.exec(src)?.[1] ?? null
  check("[control] the layer-name finder sees a truncating name in a specimen", /truncate/.test(nameSpan(`<span className="truncate">{l.name}</span>`) ?? ""))
  await t("H3 NEGATIVE · layer names WRAP instead of truncating (the row grows: min-h-8, the name breaks words); the imprint's lock says 'Required and locked' instead of a badge that squeezed the name", () => {
    const ed = code(EDITOR), cls = nameSpan(ed)
    return [cls !== null && !/truncate/.test(cls) && /break-words/.test(cls) && /group\/row flex min-h-8/.test(ed) && /aria-label="Required and locked"/.test(ed), cls]
  })

  // ═══ I. THE CONFLICT AND RESTORE DIALOGS ═════════════════════════════════════════════════════════════════════════════
  section("I · the restore dialog: when the version was saved, its thumbnail, one word per thing")
  await t("I1 POSITIVE (absent at base) · restoreConflict carries WHEN the version was saved (restoreConflict, driven); [control] without it the version's number and name still ride and the time is none", () => {
    const rc = need(seamE, "restoreConflict", "designStudioEditorProofSeam")
    const a = rc(3, "Spring copy", 4, null, "The design changed first.", "2026-12-01T10:00:00Z"), b = rc(3, "Spring copy", 4, null, "The design changed first.")
    return [a.restore?.at === "2026-12-01T10:00:00Z" && a.restore?.n === 3 && a.restore?.name === "Spring copy" && b.restore?.at === null && b.restore?.n === 3, { a: a.restore, b: b.restore }]
  })
  const mixed = (src: string) => [/Restoring version \$\{restoring\.n\}/, /Version \{restoring\.n\} \(/, /goes back on top as a new revision/, /after you opened revision \$\{conflict\.startedFrom\}\. Restoring/].filter((re) => re.test(src)).map(String)
  check("[control] the wording finder sees the round-Z restore sentence that put 'revision' and 'version' side by side",
    mixed("`… after you opened revision ${conflict.startedFrom}. Restoring version ${restoring.n} (“${restoring.name}”) now …` <li>Version {restoring.n} (“{restoring.name}”) then goes back on top as a new revision.</li>").length >= 3)
  await t("I2 NEGATIVE · the restore dialog names the version by its NAME and keeps 'revision' for saves; it shows the version's own thumbnail (read once, with a loading and a could-not-read state) beside the latest save", () => {
    const ed = code(EDITOR)
    const r = { mixed: mixed(ed), thumb: /svgOf\(restoring\.doc,/.test(ed), loading: /Reading its preview…/.test(ed), unread: /Its preview could not be read/.test(ed), caption: /What the restore brings back · “\{restoring\.name\}”/.test(ed), read: /setConflict\(restoreConflict\(n,[^\n]*\n\s*void readDesignVersionAction\(opened\.id, n\)\.then\(/.test(ed) }
    return [r.mixed.length === 0 && r.thumb && r.loading && r.unread && r.caption && r.read, r]
  })

  // ═══ J. CREATE-CHOICE ════════════════════════════════════════════════════════════════════════════════════════════════
  section("J · create-choice: the copies in plain words; no 'Nothing created yet' under a stored presentation")
  await t("J1 NEGATIVE · the two copies are named for what they ARE (a private meeting copy that includes the net sheet and value range; a shareable copy without them) — no 'Seller copy … None of the seller's figures' contradiction", () => {
    const c = code(PDF_STUDIO)
    return [/\["agent_meeting", "Meeting copy — private, includes the net sheet and value range"/.test(c) && /\["seller_distribution", "Shareable copy — no net sheet or value range", "Leaves out the net sheet and the value range\./.test(c) && !/Seller copy|seller copy|None of the seller's figures/.test(c), "labels"]
  })
  await t("J2 NEGATIVE · the made-PDF list's empty line says what it lists ('No PDFs made yet …'), not 'Nothing created yet.' under a stored presentation; the built date reads as a date in words", () => {
    const c = code(PDF_STUDIO)
    return [!/Nothing created yet/.test(c) && /No PDFs made yet — choose a copy and press Create\./.test(c) && /built \$\{new Date\(`[^`]*`\)\.toLocaleDateString\("en-US", \{ month: "short"/.test(c), "copy"]
  })

  // ═══ K. ROUND QZ, LANE FR-B — driven on the seams, each with its control ═══════════════════════════════════════════════
  section("K · round QZ (lane FR-B): grouping by stage, the card's second line, the Layers names, a merge row's two values, the restore dialog's times")
  await t("K1 NEGATIVE · 'By status' groups by the STAGE under the strip's own label — a draft that says 'Draft — not yet reviewed' and one that says 'Draft' are ONE group ('Draft (4)' sat beside a 'Draft 3' chip); [control] without a strip label the row's own label is used", () => {
    const gk = need(seamC, "groupKey", "contentCommandCenterProofSeam")
    const row = (stage: string, label: string) => ({ lifecycle: { stage, label } })
    const strip = new Map([["draft", "Draft"], ["awaiting_approval", "Awaiting approval"]])
    const a = gk(row("draft", "Draft — not yet reviewed"), "status", new Map(), strip), b = gk(row("draft", "Draft"), "status", new Map(), strip)
    const ctl = gk(row("draft", "Draft — not yet reviewed"), "status", new Map())
    return [a === "Draft" && b === "Draft" && ctl === "Draft — not yet reviewed", { a, b, ctl }]
  })
  await t("K2 NEGATIVE · the card's second line never repeats its title ('Variation 1 Draft / Variation 1') — it says what the title does not, or nothing; [control] a preview that adds words keeps them", () => {
    const pb = need(seamC, "previewBeyondTitle", "contentCommandCenterProofSeam")
    const same = pb("Variation 1", "Variation 1"), more = pb("Sunday open house", "Sunday open house — 2 to 4 pm, 120 Marsh Hawk Lane"), other = pb("Ad", "Bright kitchen, new roof")
    return [same === null && more === "2 to 4 pm, 120 Marsh Hawk Lane" && other === "Bright kitchen, new roof", { same, more, other }]
  })
  await t("K3 NEGATIVE · the Layers list tells repeated names apart ('Accent rule' twice, 'Section label' twice): a text layer by its words, any other by its place; the stored names are untouched; [control] a name used once is shown as it is", () => {
    const f = need(seamE, "layerListNames", "designStudioEditorProofSeam")
    const ls = [{ id: "a", name: "Accent rule", kind: "shape" }, { id: "b", name: "Section label", kind: "text", text: "AT A GLANCE" }, { id: "c", name: "Accent rule", kind: "shape" },
      { id: "d", name: "Section label", kind: "text", text: "PLAN YOUR VISIT" }, { id: "e", name: "City", kind: "field" }, { id: "f", name: "Ask", kind: "text", text: "Same" }, { id: "g", name: "Ask", kind: "text", text: "Same" }]
    const m = f(ls) as Map<string, string>
    const shown = ls.map((l) => m.get(l.id))
    return [new Set(shown).size === ls.length && m.get("a") === "Accent rule 1 of 2" && m.get("c") === "Accent rule 2 of 2" && m.get("b") === "Section label · “AT A GLANCE”" && m.get("e") === "City" && ls[0].name === "Accent rule", shown]
  })
  await t("K4 NEGATIVE · a merge row says BOTH values ('its background · Yours | Theirs' said neither): a brand color by its label, a hex in capitals, a number; [control] a value it cannot say is null, not a guess", () => {
    const w = need(seamE, "conflictSideWords", "designStudioEditorProofSeam")
    const r = { token: w("brand:primary"), hex: w("#f4efe6"), n: w(24), words: w("See it in person"), none: w({ x: 1 }) }
    return [r.token === "Brand primary" && r.hex === "#F4EFE6" && r.n === "24" && r.words === "“See it in person”" && r.none === null, r]
  })
  await t("K5 NEGATIVE · the restore dialog says HOW LONG AGO, to the second while recent (both saves read '8:54 AM'); [control] a day-old save falls back to its date", () => {
    const ago = need(seamE, "ago", "designStudioEditorProofSeam")
    const now = Date.parse("2026-12-01T12:00:00Z")
    const r = { s40: ago("2026-12-01T11:59:20Z", now), m2: ago("2026-12-01T11:58:00Z", now), h: ago("2026-12-01T09:30:00Z", now), old: ago("2026-11-28T12:00:00Z", now), none: ago(null, now) }
    return [r.s40 === "40 seconds ago" && r.m2 === "2 min ago" && r.h === "2 h 30 min ago" && !/ago/.test(r.old) && r.none === "at an unknown time", r]
  })
  await t("K6 POSITIVE · wiring (stripped source): the restore dialog offers Cancel and says how long ago; the merge row renders both sides; the Layers row prints the told-apart name; the newsletter list has its heading with the analytics control beside it", () => {
    const ed = code(EDITOR), nl = code("app/newsletters/newsletters-client.tsx")
    const s = {
      cancel: /\{restoring \? <button type="button" onClick=\{cancelRestore\}[^>]*>Cancel — keep editing<\/button> : null\}/.test(ed) && /onClose=\{restoring \? cancelRestore : \(\) => undefined\}/.test(ed),
      ago: /saved \{ago\(conflict\.current\.savedAt\)\}/.test(ed),
      sides: /data-conflict-sides>[^\n]*x\.mine, mineW[^\n]*x\.theirs, theirsW/.test(ed), // PIN MOVED (lane WD): both values, whatever the two sides are called
      layers: /\{listName\.get\(l\.id\) \?\? l\.name\}/.test(ed),
      heading: /<h2 className="text-lg font-semibold">Campaigns[\s\S]{0,200}\(\{campaigns\.length\}\)[\s\S]{0,600}Performance Analytics/.test(nl),
      wrap: /line-clamp-2 mt-0\.5">\{campaign\.subject_line\}/.test(nl) && !/truncate mt-0\.5">\{campaign\.subject_line\}/.test(nl),
    }
    return [Object.values(s).every(Boolean), s]
  })

  console.log(`\nnetwork requests attempted (all refused): ${NET.length}`)
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_FD_PASS" : "WAVE159_FD_FAIL")
  console.log("BLIND SPOTS: nothing here is laid out, scrolled or clicked in a browser (the lane's captures are the visual evidence); the focus trap runs on a plain object tree, not a DOM — the browser's own `inert` behavior is assumed; the in-browser sample photos (canvas → data URI) are not drawn here, only what the thumbnail does with them; the Command Center is judged through its pure seam and stripped source, never rendered after a read (its read is a server action); layout classes are read from stripped source.")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_FD_FAIL"); process.exit(1) })
