#!/usr/bin/env tsx
/**
 * scripts/wave159-r4-guard.ts (npm run test:wave159-r4) — WAVE 159 · ROUND QZ · SCREEN-FIX LANE R4.
 *
 * The six screens this lane owns (Ads, Create a video, Twin Studio, Website & branding, Telephone settings, the admin Phone
 * & ISA Voice page). Every CORRECTNESS fix the lane made has a check here; each NEGATIVE is red on the round-QZ base tree and
 * green on the branch, and every absence check carries a POSITIVE CONTROL proving its finder still sees the defect.
 *
 * WHAT IT PROVES, by driving the product's own modules wherever a pure function or a component carries the decision:
 *   A. ADS — the result tiles are worded by lib/kernel/ads.ts presentAdsKpis from the kernel's one summary (on the server
 *      page; the client prints them): with no ad results every tile says "—" (never "0.00%" / "$0.00" read as a
 *      measurement); a ratio with a zero base is "—". The Connect control is ONE link (Button asChild), never a button
 *      nested in an anchor.
 *   B. CREATE A VIDEO — a twin may front a video only when it is finished, approved and holds a LIVE recorded consent
 *      (twinPresenterReadiness; owner: "a twin needs the provider's spoken consent first"). Both server doors that put the
 *      agent's likeness on camera (custom-video avatar host, the teammate explainer) refuse through it. No raw listing id.
 *   C. TWIN STUDIO — the "Now:" sentence (twinVoiceNow) reads the same facts as the voice rows; a refused twin read is said
 *      as such (rendered), never as "No twins yet"; the first-twin steps name the recorded consent.
 *   D. TELEPHONE — a step whose role nobody holds names who does it (the owner on record), never a bare role; the board
 *      counts optional domain gaps apart from required ones; texting registration names its blockers, including the number.
 *   E. PHONE & ISA VOICE — Preview plays THE voice it sits on (the canonical preview door); recording a clone is offered
 *      only while consent can be recorded; no call id, held reason or database column on screen; months are words; the
 *      halted-registration notification points at a screen title that exists.
 *   F. WEBSITE & BRANDING — the logo field is the column the writer admits (app_logo_url) and the form shows the saved logo
 *      (rendered); the routing note before a domain is entered does not speak of records "below"; option codes are words.
 *
 * Red at base:  W159R4_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-r4-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-r4-guard.ts
 * Last lines:   N passed, M failed · WAVE159_R4_PASS | WAVE159_R4_FAIL · BLIND SPOTS
 * Writes nothing. Calls no provider, no database, no network.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159R4_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments stripped, string contents kept — for scans of literals and JSX text. */
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for scans that look for code tokens only. */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams: modules load from ROOT; Next-only specifiers and server actions are stubbed (nothing is called) ─────────────────
const G = globalThis as any
G.__R4 = { React: null as any }
const S = "globalThis.__R4"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/settings/twin-studio'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
}
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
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
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()

/** The keys of the object literal handed to the FIRST `useState({` in a source (comments stripped). */
function stateKeys(src: string): string[] {
  const at = src.indexOf("useState({")
  if (at < 0) return []
  const end = src.indexOf("})", at)
  const body = src.slice(at + "useState({".length, end < 0 ? undefined : end)
  return [...body.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/gm)].map((m) => m[1])
}
/** The quoted entries of `const ALLOWED_FIELDS = [ ... ]`. */
function allowedFields(src: string): string[] {
  const m = /const\s+ALLOWED_FIELDS\s*=\s*\[([\s\S]*?)\]/.exec(src)
  return m ? [...m[1].matchAll(/['"]([A-Za-z0-9_]+)['"]/g)].map((x) => x[1]) : []
}

async function main() {
  console.log(`wave159-r4-guard — root ${ROOT}${AT_BASE ? " (BASE)" : ""}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__R4.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  // ═══ A. ADS ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · Ads — the result tiles say \"—\" until an ad has a result; the Connect control is one link")
  {
    const K = await load("lib/kernel/ads.ts")
    const present = fn(K, "presentAdsKpis")
    const zero = { totalSpend: 0, totalImpressions: 0, totalClicks: 0, totalLeads: 0, avgCtr: 0, avgCpl: 0 }
    const empty = present ? present(zero, 0) : null
    check("A1 NEGATIVE (RED AT BASE) — with no ad results every tile prints \"—\" and none is marked measured (no \"0.00%\", no \"$0.00\"), and the row says why",
      !!empty && empty.tiles.length === 6 && empty.tiles.every((t: any) => t.value === K.ADS_KPI_NOT_MEASURED && t.measured === false)
        && !empty.tiles.some((t: any) => /0\.00|\$0/.test(t.value)) && /No ad results yet/.test(String(empty.note ?? "")),
      present ? empty : absent("presentAdsKpis"))
    const nullSummary = present ? present(null, 3) : null
    check("A1 NEGATIVE — a summary that could not be read is \"—\" too (fail closed: nobody measured is never a zero)",
      !!nullSummary && nullSummary.tiles.every((t: any) => t.measured === false), present ? nullSummary : absent("presentAdsKpis"))
    const full = present ? present({ totalSpend: 1234.5, totalImpressions: 40000, totalClicks: 1000, totalLeads: 5, avgCtr: 2.5, avgCpl: 246.9 }, 12) : null
    const val = (r: any, k: string) => r?.tiles.find((t: any) => t.key === k)?.value
    check("A1 POSITIVE CONTROL — with results the same tiles print the measured values ($1,234.50 · 40,000 · 1,000 · 2.50% · 5 · $246.90) and no note",
      !!full && val(full, "spend") === "$1,234.50" && val(full, "impressions") === "40,000" && val(full, "clicks") === "1,000" && val(full, "ctr") === "2.50%"
        && val(full, "leads") === "5" && val(full, "cpl") === "$246.90" && full.note === null && full.tiles.every((t: any) => t.measured),
      full)
    const noBase = present ? present({ totalSpend: 80, totalImpressions: 0, totalClicks: 0, totalLeads: 0, avgCtr: 0, avgCpl: 0 }, 2) : null
    check("A1 NEGATIVE — a ratio whose base is zero is \"—\": click-through with no impressions, cost per lead with no leads (spend is still measured)",
      !!noBase && val(noBase, "ctr") === "—" && val(noBase, "cpl") === "—" && val(noBase, "spend") === "$80.00", noBase)
    const client = code("app/dashboard/campaigns/ads/ads-dashboard-client.tsx")
    const page = code("app/dashboard/campaigns/ads/page.tsx")
    // WORDING MOVED (wave 160 LVL, ad spend is shown only to whoever paid): the second argument counts the rows whose amounts this viewer may read.
    check("A2 CONTROL — the page's kpi argument names the paid-by count, not every row on the board", /totalsReadingCount/.test(page) && !/presentAdsKpis\([^)]*workspace\.performance\.length/.test(page))
    check("A2 POSITIVE (RED AT BASE) — the workspace prints those tiles (the page words the kernel's performanceSummary with presentAdsKpis and hands them down) instead of recomputing ratios in the client",
      /kpis=\{presentAdsKpis\(\s*workspace\.performanceSummary\s*,\s*workspace\.paidBy\.totalsReadingCount\s*\)\}/.test(page) && /kpis\.tiles\.map\(/.test(client)
        && !/\{avgCtr\.toFixed\(2\)\}%/.test(client) && !/\$\{avgCpl\.toFixed\(2\)\}/.test(client),
      { page: /kpis=\{presentAdsKpis\(/.test(page), client: /kpis\.tiles\.map\(/.test(client) })
    const NESTED = /<a\b[^>]*>\s*<Button\b/
    check("A3 NEGATIVE (RED AT BASE) — no <Button> nested inside an <a> on the Ads workspace (one focus stop, one control: Button asChild)",
      !NESTED.test(client) && /<Button asChild[^>]*>\s*<a href=\{href\}/.test(client), client.match(NESTED)?.[0])
    check("A3 POSITIVE CONTROL — the nesting finder catches the base shape and passes the asChild shape",
      NESTED.test('<a href={`/api/integrations/oauth/${p}`}>\n  <Button size="sm">Connect</Button>') && !NESTED.test('<Button asChild size="sm"><a href={href}>Connect</a></Button>'))
    check("A4 POSITIVE — the empty campaign list says what to do next and that nothing spends or goes live without approval",
      /No ad campaigns yet\./.test(client) && /Nothing spends or goes live until you approve it\./.test(client))
  }

  // ═══ B. CREATE A VIDEO ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · Create a video — a twin fronts a video only with a live recorded consent; both doors refuse through one rule")
  {
    const MV = await load("lib/video/media-variant-contract.ts")
    const ready = fn(MV, "twinPresenterReadiness")
    // Wave 159 round QZ, lane VT — fixture updated to the extended rule: a finished twin is one whose FACE consent is on file too
    // (twinPresenterReadiness now also asks faceConsent; scripts/wave159-vt-guard.ts holds the face half). No assertion changed.
    const made = { status: "ready", approvalStatus: "approved", faceConsent: "verified" }
    const r = (t: any) => (ready ? ready(t) : null)
    check("B1 NEGATIVE (RED AT BASE) — a twin read that failed is NOT ready, and says it could not be checked (fail closed)",
      r(null)?.ready === false && /could not be checked/.test(r(null)?.reason ?? ""), ready ? r(null) : absent("twinPresenterReadiness"))
    check("B1 NEGATIVE — no twin, a twin still being made, and a finished twin WITHOUT a live consent (missing / revoked / expired / not needed) are all not ready, each with its next step",
      r([])?.ready === false && /no twin yet/i.test(r([])?.reason ?? "")
        && r([{ status: "processing", approvalStatus: "approved", voiceConsent: "live" }])?.ready === false
        && ["missing", "revoked", "expired", "not_needed", undefined].every((c) => r([{ ...made, voiceConsent: c }])?.ready === false && /consent/.test(r([{ ...made, voiceConsent: c }])?.reason ?? "")),
      ready ? ["missing", "revoked", "not_needed"].map((c) => r([{ ...made, voiceConsent: c }])) : absent("twinPresenterReadiness"))
    check("B1 NEGATIVE — a consent that could not be checked keeps the twin off (never read as given)",
      r([{ ...made, voiceConsent: "unknown" }])?.ready === false && /could not be checked/.test(r([{ ...made, voiceConsent: "unknown" }])?.reason ?? ""))
    check("B1 POSITIVE CONTROL — a finished, approved twin with a LIVE recorded consent is ready",
      r([{ status: "processing", approvalStatus: "pending" }, { ...made, voiceConsent: "live" }])?.ready === true)
    const cv = tokens("app/actions/custom-video.ts")
    const av = tokens("app/actions/avatar-video.ts")
    check("B2 POSITIVE (RED AT BASE) — the Describe-a-video door: the avatar host's readiness goes through twinPresenterReadiness over the session's twins (a refused read → null → not ready), not face-render alone",
      /twinPresenterReadiness\(\s*mine\.error\s*\?\s*null\s*:\s*mine\.twins\s*\)/.test(cv) && /async function avatarReadiness[\s\S]{0,200}twinReadiness\(/.test(cv),
      { readiness: /twinPresenterReadiness\(/.test(cv) })
    const teammate = av.slice(av.indexOf("export async function createTeammateExplainerVideo"))
    check("B3 NEGATIVE (RED AT BASE) — the teammate explainer (the agent's own likeness) refuses with the reason until the twin is ready — before anything is commissioned",
      /twinPresenterReadiness\(/.test(av) && /if\s*\(\s*!twin\.ready\s*\)\s*return\s*\{\s*success:\s*false,\s*error:\s*twin\.reason\s*\}/.test(teammate)
        && teammate.indexOf("!twin.ready") >= 0 && teammate.indexOf("!twin.ready") < teammate.indexOf("commissionAvatarExplainer("),
      { gate: teammate.indexOf("!twin.ready"), commission: teammate.indexOf("commissionAvatarExplainer(") })
    const card = code("app/dashboard/videos/create/describe-video-card.tsx")
    check("B4 NEGATIVE (RED AT BASE) — the describe card asks for no raw id: no \"uuid\" placeholder, no \"Listing id\" label; the listing is chosen from a list",
      !/placeholder="uuid"/.test(card) && !/Listing id/.test(card) && /<select id="dv-listing"/.test(card), { uuid: /uuid/.test(card), listingId: /Listing id/.test(card) })
    // Wave 159 round QZ, lane VT — pin updated to the new rule: the on-camera host now has TWO presenters (lane VT added the
    // AI stock presenter). The TWIN choice is still disabled until the twin is ready (unchanged); the STOCK choice until the
    // stock rule says ready. Was: /const off = o\.host === "avatar" && !twinReady/ (one presenter on camera).
    check("B4 POSITIVE — the twin can be chosen only while the twin is ready (the radio is disabled otherwise), the same verdict the server door applies",
      /const off = o\.presenter === "ai_stock" \? !stockReady : o\.host === "avatar" && !twinReady/.test(card) && /disabled=\{off\}/.test(card) && /twin\.ready === true/.test(card))
  }

  // ═══ C. TWIN STUDIO ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · Twin Studio — the \"Now:\" sentence, a refused read said as such, the first-twin steps name the consent")
  {
    const SR = await load("lib/did/speech-route.ts")
    const AO = await load("lib/video/assistant-options.ts")
    const now = fn(SR, "twinVoiceNow")
    const premade = AO.ASSISTANT_VOICE_OPTIONS?.[0]?.voiceId ?? "21m00Tcm4TlvDq8ikWAM"
    const say = (t: any) => (now ? now(t) : null)
    check("C1 NEGATIVE (RED AT BASE) — twins that could not be read are said as such (stock voice until they can be), never as \"no cloned voice\"",
      say(null)?.ownVoice === false && /could not be checked/.test(say(null)?.label ?? ""), now ? say(null) : absent("twinVoiceNow"))
    check("C1 NEGATIVE — a cloned voice WITHOUT a live recorded consent is not used: missing → \"until you record your spoken consent\"; unknown → \"could not be checked\"",
      say([{ voiceId: "clone-abc", voiceConsent: "missing" }])?.ownVoice === false && /until you record your spoken consent/.test(say([{ voiceId: "clone-abc", voiceConsent: "missing" }])?.label ?? "")
        && say([{ voiceId: "clone-abc", voiceConsent: "unknown" }])?.ownVoice === false && /could not be checked/.test(say([{ voiceId: "clone-abc", voiceConsent: "unknown" }])?.label ?? ""),
      now ? [say([{ voiceId: "clone-abc", voiceConsent: "missing" }]), say([{ voiceId: "clone-abc", voiceConsent: "unknown" }])] : absent("twinVoiceNow"))
    check("C1 NEGATIVE — a stock (premade) voice is never called \"your cloned voice\", even beside a live consent (one rule with liveAgentSpeaksThroughOurKey)",
      say([{ voiceId: premade, voiceConsent: "live" }])?.ownVoice === false && /no cloned voice yet/.test(say([{ voiceId: premade, voiceConsent: "live" }])?.label ?? ""))
    const live = say([{ voiceId: "clone-abc", voiceConsent: "live", voiceConsentRecord: { confirmedAt: "2026-11-02T15:00:00Z" } }])
    check("C1 POSITIVE CONTROL — a clone under a LIVE consent is the voice, and the sentence carries the recorded date in words (Nov 2, 2026)",
      live?.ownVoice === true && /Your cloned voice — your spoken consent was recorded Nov 2, 2026\./.test(live?.label ?? ""), live)
    const page = code("app/dashboard/settings/twin-studio/page.tsx")
    check("C2 POSITIVE (RED AT BASE) — the page reads listMyTwins' refusal (error: twinsError), hands it down, and prints the Now: sentence from the same twins (null when the read was refused)",
      /\{\s*twins,\s*error:\s*twinsError(?:,\s*onCamera)?\s*\}/.test(page) /* + onCamera: lane MD2d (P2-3), the same listMyTwins answer */ && /twinsError=\{data\.twinsError\}/.test(page) && /twinVoiceNow\(\s*data\.twinsError\s*\?\s*null\s*:\s*data\.twins\s*\)/.test(page))
    const C = await load("app/dashboard/settings/twin-studio/twin-studio-client.tsx")
    const CT = await load("lib/did/contract.ts")
    const Client = C.TwinStudioClient
    const base = { pending: [], canApprove: false, consentWording: CT.VOICE_CONSENT_WORDING ?? {}, grantVocabulary: {} }
    const refused = Client ? visible(render(h(Client, { ...base, twins: [], twinsError: "permission denied for table digital_twins" }))) : ""
    check("C3 NEGATIVE (RED AT BASE) — rendered: a refused twin read says \"could not be loaded\" and offers no \"No twins yet\" / \"Create your first twin\" (nobody checked never renders as empty), and prints no database wording",
      !!Client && /Your twins could not be loaded right now\./.test(refused) && !/No twins yet/.test(refused) && !/Create your first twin/.test(refused) && !/digital_twins|permission denied/.test(refused),
      Client ? refused.slice(0, 300) : absent(`TwinStudioClient: ${C.__err ?? "no export"}`))
    const fresh = Client ? visible(render(h(Client, { ...base, twins: [], twinsError: null }))) : ""
    check("C3 POSITIVE CONTROL — rendered: a read that worked and found none shows the first-twin steps, and the recorded spoken consent is one of them, before the voice is chosen",
      /No twins yet/.test(fresh) && /Create your first twin/.test(fresh) && /Record your spoken consent/.test(fresh)
        && fresh.indexOf("Record your spoken consent") < fresh.indexOf("Choose a voice"),
      fresh.slice(0, 400))
  }

  // ═══ D. TELEPHONE ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · Telephone — a vacant role still names who does the step; optional gaps apart; texting names its blockers")
  {
    const TC = await load("lib/kernel/tenant-creation.ts")
    const build = fn(TC, "buildPresenceBoard")
    const facts = (ownerUserId: string | null) => ({
      brokerage: { id: "brk-1", name: "Harbor Test Realty", slug: "harbor-test", status: "active", ownerUserId },
      offices: [
        { id: "off-1", name: "Downtown", officeCode: "DT", status: "active", headUserId: "u-head" },
        { id: "off-2", name: "Beaches", officeCode: "BCH", status: "active", headUserId: null },
      ],
      teams: [{ id: "team-1", name: "Bayside Team", publicSlug: null, locationId: "off-2", leadUserId: null }],
      agents: [
        { id: "ag-1", userId: "u-a1", name: "Ava Agent", publicSlug: null, locationId: "off-2", teamId: "team-1" },
        { id: "ag-2", userId: "u-a2", name: "Ben Agent", publicSlug: "ben", locationId: "off-1", teamId: null },
      ],
      names: { "u-own": "Dana Owner", "u-head": "Hal Head" },
      numbers: [], domains: [], requests: [], allowance: null, capCents: null, officeNumbersSwitchedOn: true,
    })
    const actor = { userId: "u-own", brokerageId: "brk-1", userType: "broker_owner", scope: { kind: "tenant", aggregate: true, locationIds: [], teamIds: [] }, tenantAdmin: true, finance: true }
    const b = build ? build(facts("u-own"), actor) : null
    const L = (owner: string, id: string, ch: string) => b?.lines?.find((l: any) => l.owner === owner && l.ownerId === id && l.channel === ch)
    // PIN MOVED (wave 159 round QZ, lane VB): the owner is the finance seat, so a NUMBER is now theirs to buy (its step owner is
    // the finance seat) and no longer a request that the office manager or team lead makes. The telephone half of this rule is
    // held for a viewer who still REQUESTS — the compliance officer, on the tenant roster with the same reach but not the finance
    // seat (BROKERAGE_FINANCE_ADMIN_USER_TYPES leaves compliance_officer out) — and the owner's own number step is pinned below.
    const asker = { ...actor, userId: "u-co", userType: "compliance_officer", finance: false }
    const ba = build ? build(facts("u-own"), asker) : null
    const LA = (owner: string, id: string, ch: string) => ba?.lines?.find((l: any) => l.owner === owner && l.ownerId === id && l.channel === ch)
    // PIN MOVED (wave 159 round QZ, lane WL): the owner viewing their own board reads "You" for their own name (by user id); the
    // named spelling is held by the LA lines, a viewer who is not the owner.
    check("D1 NEGATIVE (RED AT BASE) — a step whose role is vacant names the owner on record and says the role is vacant (office with no manager, team with no lead, an agent run by that team) — never a bare \"office manager\" / \"team lead\"",
      L("location", "off-2", "domain")?.stepOwner === "You; no office manager assigned"
        && LA("location", "off-2", "telephone")?.stepOwner === "Dana Owner (brokerage owner); no office manager assigned"
        && L("team", "team-1", "website")?.stepOwner === "You; no team lead assigned"
        && LA("agent", "ag-1", "telephone")?.stepOwner === "Dana Owner (brokerage owner); no team lead assigned"
        && L("agent", "ag-1", "telephone")?.stepOwner === "You or an admin",
      build ? ["off-2", "team-1", "ag-1"].map((id) => (b?.lines ?? []).filter((l: any) => l.ownerId === id).map((l: any) => `${l.channel}: ${l.stepOwner}`)) : absent("buildPresenceBoard"))
    const bare = (b?.lines ?? []).filter((l: any) => typeof l.stepOwner === "string" && /^(office manager|team lead)$/.test(l.stepOwner))
    check("D1 NEGATIVE — across every line of the board, no step owner is a bare role word", !!b && bare.length === 0, bare.map((l: any) => `${l.ownerName}/${l.channel}`))
    check("D1 POSITIVE CONTROL — a role somebody holds still names that person (Hal Head runs Downtown and its agent's steps)",
      L("location", "off-1", "domain")?.stepOwner === "Hal Head (office manager)" && LA("agent", "ag-2", "telephone")?.stepOwner === "Hal Head (office manager)")
    const nob = build ? build(facts(null), actor) : null
    check("D1 NEGATIVE — with no owner on record the vacant step still has a doer: \"Brokerage owner or admin; no office manager assigned\"",
      nob?.lines?.find((l: any) => l.ownerId === "off-2" && l.channel === "domain")?.stepOwner === "Brokerage owner or admin; no office manager assigned")
    const domainGaps = (b?.lines ?? []).filter((l: any) => l.channel === "domain" && l.state === "not_set_up").length
    check("D2 POSITIVE (RED AT BASE) — the board counts OPTIONAL gaps (a domain of its own) apart from the required ones: optionalNotSetUp equals the domain lines not set up, and is fewer than all not-set-up lines",
      !!b && typeof b.optionalNotSetUp === "number" && b.optionalNotSetUp === domainGaps && domainGaps > 0 && b.optionalNotSetUp < b.counts.not_set_up,
      { optional: b?.optionalNotSetUp, domainGaps, notSetUp: b?.counts?.not_set_up })
    const card = code("app/components/settings/YourWebsiteCard.tsx")
    check("D2 POSITIVE — the website/telephone card prints the required and optional counts from that field",
      /optionalNotSetUp/.test(card) && /Optional domains not added/.test(card))

    const BR = await load("lib/branding/business-registration.ts")
    const blockers = fn(BR, "registrationBlockers")
    const noNum = blockers ? blockers({ hasNumber: false, profileMissing: [] }) : null
    // PIN MOVED (wave 159 round QZ, lane WE): "port yours" became "move your existing one here" (plain words; the review named
    // "port yours" as jargon). Same rule — the ONE blocker names a number and BOTH ways to get one, picking a local number and
    // bringing the one already held — asserted on the two paths, not on the carriers' word for the second.
    // PIN MOVED (wave 159 round QZ, lane WI) — same rule: "move your number" is the one verb phrase everywhere.
    check("D3 NEGATIVE (RED AT BASE) — texting registration with no phone number names the number as a blocker, with both ways to get one (pick a local number, or move your existing one here)",
      Array.isArray(noNum) && noNum.length === 1 && noNum[0] === BR.REGISTRATION_NUMBER_BLOCKER && /pick a local number/.test(noNum[0]) && /\b(?:port yours|move your (?:existing )?(?:one|number))\b/.test(noNum[0]), blockers ? noNum : absent("registrationBlockers"))
    const unknown = blockers ? blockers({ hasNumber: null, profileMissing: null }) : null
    check("D3 NEGATIVE — what could not be checked is named as a blocker (never read as \"nothing missing\")",
      Array.isArray(unknown) && unknown.length === 2 && unknown.every((s: string) => /could not be checked/.test(s)), unknown)
    const ready = blockers ? blockers({ hasNumber: true, profileMissing: [] }) : null
    const some = blockers ? blockers({ hasNumber: true, profileMissing: ["EIN", "Website"] }) : null
    check("D3 POSITIVE CONTROL — with a number and a complete profile there are no blockers; missing profile fields are listed as they are",
      Array.isArray(ready) && ready.length === 0 && JSON.stringify(some) === JSON.stringify(["EIN", "Website"]), { ready, some })
    const a2p = tokens("app/actions/a2p-registration.ts")
    const a2pCode = code("app/actions/a2p-registration.ts")
    const psl = tokens("app/actions/settings/public-site-links.ts")
    const a2pCard = tokens("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
    check("D4 POSITIVE (RED AT BASE) — both screens that show texting registration take their blockers from that one rule (a2p-registration.ts and the website/telephone board), and the admin card will not run registration while any blocker stands",
      /registrationBlockers\(\s*\{\s*hasNumber:\s*sync\.phase\s*!==/.test(a2pCode) && /registrationBlockers\(/.test(psl)
        && /disabled=\{busy \|\| !profileSaved \|\| blockers\.length > 0\}/.test(a2pCard),
      { a2p: /registrationBlockers\(/.test(a2p), board: /registrationBlockers\(/.test(psl), card: /blockers\.length > 0/.test(a2pCard) })
    check("D4 NEGATIVE (RED AT BASE) — with no number the status line is the loop's own reason, not the profile state (which read as if filing could start)",
      /statusLine:\s*sync\.phase\s*===\s*"no_numbers"\s*\?\s*sync\.reason\s*:\s*describeA2pState\(state\)/.test(a2pCode))
    const phonePage = code("app/settings/phone/page.tsx")
    // PhoneConnectForm moved, unchanged, into the one phone-connection card module (wave 159 QZ lane TW).
    const form = code("app/dashboard/admin/phone-settings/twilio-byo-card.tsx")
    check("D5 NEGATIVE (RED AT BASE) — the Telephone page no longer calls the agent's optional connection \"the brokerage line\" or says it \"takes precedence\", and the success message prints no internal scope token",
      !/This is the brokerage line/.test(phonePage) && !/takes precedence/.test(form) && !/\(\$\{res\.scope\}\)/.test(form) && /<PhoneConnectForm connected=/.test(phonePage),
      { brokerageLine: /This is the brokerage line/.test(phonePage), precedence: /takes precedence/.test(form), scope: /res\.scope/.test(form) })
  }

  // ═══ E. PHONE & ISA VOICE ══════════════════════════════════════════════════════════════════════════════════════════════
  section("E · Phone & ISA Voice — Preview plays that voice; clones only with consent; no ids, columns or raw months")
  {
    const P = "app/dashboard/admin/phone-settings"
    const cl = code(`${P}/phone-settings-client.tsx`)
    const clTok = tokens(`${P}/phone-settings-client.tsx`)
    check("E1 NEGATIVE (RED AT BASE) — Preview goes through the canonical preview door WITH the voice it sits on (previewAssistantVoiceAction(voiceId)); the internal route that ignored the voice id is not called",
      /previewAssistantVoiceAction\(\s*voiceId\s*\)/.test(clTok) && !/\/api\/internal\/voice-tts/.test(cl), { preview: /previewAssistantVoiceAction\(/.test(clTok), internal: /\/api\/internal\/voice-tts/.test(cl) })
    check("E1 POSITIVE CONTROL — the internal-route finder sees the base call shape (a fetch of the literal), and a comment naming it is not a call",
      /\/api\/internal\/voice-tts/.test(stripComments('const res = await fetch("/api/internal/voice-tts", {')) && !/\/api\/internal\/voice-tts/.test(stripComments("// the old /api/internal/voice-tts call ignored the voice id\nconst x = 1")))
    check("E2 NEGATIVE (RED AT BASE) — \"Record a custom voice\" is offered only while spoken consent can be recorded (clonesAllowed = the consent provider is usable); otherwise the screen says when it opens",
      /const clonesAllowed = !!consentStatus && consentStatus\.provider\.usable/.test(cl) && /!clonesAllowed && !recording \?[\s\S]{0,300}Recording a custom voice opens once spoken consent can be recorded\.[\s\S]{0,400}Record a custom voice/.test(cl))
    check("E3 NEGATIVE (RED AT BASE) — no internal held-reason, provider name or database column on screen (consentStatus.provider.heldReason, call_stop_flag)",
      !/provider\.heldReason/.test(clTok) && !/call_stop_flag/.test(cl), { held: /heldReason/.test(clTok), column: /call_stop_flag/.test(cl) })
    const test = tokens(`${P}/phone-test-card.tsx`)
    check("E4 NEGATIVE (RED AT BASE) — the test-call note prints no provider call id", !/callSid/.test(test) && /Ringing \$\{toNumber\} from \$\{r\.fromNumber\}\./.test(code(`${P}/phone-test-card.tsx`)))
    const page = code(`${P}/page.tsx`)
    check("E5 NEGATIVE (RED AT BASE) — usage months are words (monthLabel), never the raw \"2026-12\" key",
      /monthLabel\(usageRes\.usage\.month\)/.test(page) && /monthLabel\(meterRes\.month\)/.test(page) && !/—\s*\{usageRes\.usage\.month\}/.test(page) && !/—\s*\{meterRes\.month\}/.test(page))
    // The halted-registration notification tells the admin where to go: its last segment must be the card's real title.
    const loop = code("lib/voice/carrier-registration-loop.ts")
    const pointer = /\(([^()→]+)→\s*([^()]+?)\)\.`\)/.exec(loop)
    // Pin updated (wave 159 round QZ, lane SD): the registration card no longer repeats its step's heading as a card title — the
    // section the notification names is the STEP heading on the page (phone-settings-client.tsx StepHeading n={2}). Same rule:
    // the pointer's section segment is a heading that exists on that page, word for word.
    const titleM = /<StepHeading n=\{2\} title="([^"]+)"/.exec(cl)
    const headM = /<h1[^>]*>[\s\S]*?\/>\s*([^<{]+?)\s*<\/h1>/.exec(page)
    const decode = (s: string | undefined) => (s ?? "").replace(/&amp;/g, "&").trim()
    check("E6 NEGATIVE (RED AT BASE) — the halted-registration notification points at screens that exist: its page segment is the page's heading and its section segment is the registration step's heading, word for word",
      !!pointer && !!titleM && !!headM && decode(pointer[2]) === decode(titleM[1]) && decode(pointer[1]) === decode(headM[1]),
      { pointer: pointer?.slice(1).map(decode), card: decode(titleM?.[1]), heading: decode(headM?.[1]) })
  }

  // ═══ F. WEBSITE & BRANDING ═════════════════════════════════════════════════════════════════════════════════════════════
  section("F · Website & branding — the logo is the column the writer admits; the before-domain note; option codes as words")
  {
    const formSrc = code("app/components/settings/BrandingForm.tsx")
    const keys = stateKeys(formSrc)
    const allowed = allowedFields(code("app/actions/settings/update-global-settings.ts"))
    const dropped = keys.filter((k) => !allowed.includes(k))
    check("F1 NEGATIVE (RED AT BASE) — every field the branding form submits is one the settings writer admits (ALLOWED_FIELDS); a field outside it is dropped silently on every save",
      keys.length >= 4 && allowed.length > 0 && dropped.length === 0 && keys.includes("app_logo_url"), { keys, dropped })
    check("F1 POSITIVE CONTROL — the field finder reports the base shape (`logo_url`, which the writer drops) and passes the allowed set",
      JSON.stringify(stateKeys("useState({\n  primary_color: a,\n  logo_url: b,\n})").filter((k) => !allowed.includes(k))) === '["logo_url"]' && allowed.includes("app_logo_url"))
    const BF = await load("app/components/settings/BrandingForm.tsx")
    const Form = BF.BrandingForm
    const html = Form ? render(h(Form, { initialData: { id: "gs-1", primary_color: "#112233", secondary_color: "#445566", font_family: "Inter", app_logo_url: "https://cdn.example.test/logo.png" } })) : ""
    check("F2 NEGATIVE (RED AT BASE) — rendered: the form shows the SAVED logo (global_settings.app_logo_url) instead of an empty field",
      /src="https:\/\/cdn\.example\.test\/logo\.png"/.test(html) && !/name="app_logo_url"|value="https:\/\/cdn\.example\.test\/logo\.png"/.test(html) /* RULE MOVED BY THE OWNER (OI-W160-13): logos are upload only, so the saved logo shows as the image and there is no typed field */,
      Form ? visible(html).slice(0, 300) : absent(`BrandingForm: ${BF.__err ?? "no export"}`))
    const CDL = await load("lib/platform/custom-domains.ts")
    const before = String(CDL.ROUTING_UNAVAILABLE_BEFORE_DOMAIN_NOTE ?? "")
    const wcard = code("app/components/settings/YourWebsiteCard.tsx")
    check("F3 NEGATIVE (RED AT BASE) — before any domain is entered the routing note does not speak of \"the DNS records below\" (there are none yet): the card shows the record note only with a domain and the before-domain note otherwise",
      before.length > 0 && !/records below/.test(before) && !/VERCEL_|registration/i.test(before)
        && /panel\.routingNote && panel\.domains\.length > 0/.test(wcard) && /panel\.routingNoteBeforeDomain && panel\.domains\.length === 0/.test(wcard)
        && /routingNoteBeforeDomain:\s*routing\s*\?\s*null\s*:\s*ROUTING_UNAVAILABLE_BEFORE_DOMAIN_NOTE/.test(code("app/actions/custom-domains.ts")),
      { before: before.slice(0, 120), gated: /panel\.domains\.length > 0/.test(wcard) })
    check("F3 POSITIVE CONTROL — the record note the card keeps for a listed domain does speak of the records below (the finder sees it)",
      /records below/.test(String(CDL.ROUTING_UNAVAILABLE_TENANT_NOTE ?? "")))
    const BR = await load("lib/branding/business-registration.ts")
    const label = fn(BR, "registrationOptionLabel")
    const L = (c: string) => (label ? label(c) : null)
    check("F4 NEGATIVE (RED AT BASE) — business-registration option codes are words: REAL_ESTATE → Real estate, USA_AND_CANADA → USA and Canada, non_profit → Non-profit, private → Private",
      L("REAL_ESTATE") === "Real estate" && L("USA_AND_CANADA") === "USA and Canada" && L("non_profit") === "Non-profit" && L("private") === "Private",
      label ? ["REAL_ESTATE", "USA_AND_CANADA", "non_profit", "private"].map(L) : absent("registrationOptionLabel"))
    check("F4 POSITIVE CONTROL — a word that is already a word is left alone (GM, Corporation), and the card prints labels through the rule (no ad-hoc underscore replace)",
      L("GM") === "GM" && L("Corporation") === "Corporation" && /registrationOptionLabel\(o\)/.test(code("app/components/settings/BusinessRegistrationCard.tsx")) && !/o\.replace\(\/_\/g/.test(code("app/components/settings/BusinessRegistrationCard.tsx")))
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_R4_PASS" : "WAVE159_R4_FAIL")
  console.log(`BLIND SPOTS:
  · No page here was rendered by a running Next server. A, B, D and F drive the pure rules (presentAdsKpis,
    twinPresenterReadiness, buildPresenceBoard, registrationBlockers, registrationOptionLabel) and render two client
    components (TwinStudioClient, BrandingForm) with react-dom/server; the server pages and server actions are judged by
    their source (comments stripped; code tokens with strings blanked).
  · B2/B3 prove the doors CALL the readiness rule before commissioning; they do not run a commission (that would reach a
    paid provider). listMyTwins' own consent resolution (voiceConsent) is the existing twin-studio action, unchanged.
  · D drives the board with hand-built facts; the live read that builds those facts (getWebsiteTelephoneBoardAction) is
    driven end-to-end by scripts/wave159-qc2-guard.ts.
  · E6 matches the notification's pointer against the card title and page heading as written in source; it does not
    follow the settings navigation to the page.
  · Layout-only changes (wrapping rows, stacked filters, numbered sections, labels) carry no check here; the report lists
    them by file:line for the capture pass.`)
  process.exit(failed === 0 ? 0 : 1)
}

void main().catch((e) => { console.log(`CRASH ${String((e as Error)?.stack ?? e).slice(0, 800)}`); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_R4_FAIL"); process.exit(1) })
