#!/usr/bin/env tsx
/**
 * scripts/wave159-ve-guard.ts — test:wave159-ve · wave 159 round QZ (screen pass 8), fix lane VE: the AI Command Center
 * (/dashboard/admin/command-center) as the brokerage OWNER, an OFFICE broker and a TEAM LEAD, judged on the defects the
 * independent review named (scores-p7, score-T1 — "command-center-owner", "command-center-office", "command-center-teamlead").
 *
 *   VE1 NEVER APPROVE UNSEEN CONTENT — the newsletter card asked the approver to "review the subject + body" and showed only the
 *       subject beside a live Approve. The card now carries the issue as a person reads it (lib/kernel/newsletter/section-types.ts
 *       newsletterReadingText over the content the page already loads — lib/kernel/approval-sources.ts `body_text`), an excerpt
 *       with "Read the whole newsletter", and holds Approve (Reject stays) when the body is missing or cut.
 *   VE2 TWO FIGURES THAT DISAGREED — "Money at risk is not shown: no ranked item carries a dollar figure" a screen above the AI
 *       Executive Standup's "~$17,130 in play". The footnote reads only the items that need a person; it now says so.
 *   VE3 ONE ROW THAT ONLY REPEATS THE HERO — "Everything that needs a person" drew one row restating the next best action.
 *   VE4 PLURAL — "The managers drafted it" over two approvals.
 *   VE5 THE NINE-LINE PARAGRAPH — "No order is set between approvers…" above the first card: folded under "Who else can decide
 *       these", its words unchanged (owner question OI-P7-3 is open, so the sentence keeps exactly what the code enforces).
 *   VE6 THE TEAM LEAD'S APPROVALS-PAGE DECISION — "Decisions for you 0" and "Follow only" for a newsletter the Approvals page lets
 *       the lead decide. What that page's OWN checks admit (lib/kernel/approval-queue-aggregator.ts approvalsPageDecidableIds —
 *       viewerMayDecide and an ad's requirePublishApprover, asked and never run) is counted as the lead's, with that page as the
 *       door. The Command Center door is untouched: it still refuses the lead, and no card is handed to them.
 *   VE7 "WHO MAY DECIDE" GAVE TWO REASONS — "no client is named here" beside "the lightest recent load". "It would go to" is the
 *       person (plus, since lane WH, one scope clause when the viewer decides only inside their own scope — never a ranking
 *       reason); "Why" is the ONE reason the selection used (approval-authority.ts pickWhy — the first ranking key on which the
 *       person beat the runner-up, never a key on which the two were tied).
 *   VE8 THE "SHOWING:" BOX — "office leadership of this office; managing broker of this office" → "you are its managing broker";
 *       a team lead's "leads this team; team leadership of this team" → "you lead it".
 *   VE9 NOT A DEFECT, PROVED — "Offices and access" stays for a team lead (Settings → Offices admits any signed-in member and serves a
 *       "teams you lead" view); the sidebar's tenant name and the header's scope chip carry no breakpoint that hides them at 1280
 *       (both wait for the badge route, which had not answered when the 1280 frame was taken — report 159VE).
 *
 * Every check names what it proves; every absence claim has a POSITIVE CONTROL (the finder recognises the defect in a specimen of
 * the old markup, the base behaviour, or a mutated copy of the source).
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-ve-guard.ts
 * Red at base:  the lane's OWN tree with its edits stashed and this file kept (W159VE_BASE=1 labels the run), as lane UH proved it.
 * Harness: scripts/wave159-uh-guard.ts's — client components render through react-dom/server, every server action stubbed, the
 * Supabase clients inert (nothing is called, nothing reaches a database).
 *
 * BLIND SPOTS (published beside the numbers): no browser runs here — the excerpt's clamp and the disclosure's closed state are judged
 * on the markup and class tokens, not on measured pixels; page.tsx is too large to render in this harness, so its wiring (which
 * seats are asked about the Approvals page, the props it hands the rail, the verdict and the panel) is read from stripped source;
 * approvalsPageDecidableIds reads the database, so its read-only shape and the checks it calls are read from stripped source, not
 * run; the fixture backend's capture of the three screens is not re-shot here (the integrator's).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159VE_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd() || process.env.W159VE_BASE === "1"
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for scans that look for code tokens only. */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams: the modules load from ROOT; Next-only specifiers, server actions and the Supabase clients are inert ─────────────
const G = globalThis as any
G.__VE = { React: null as any }
const S = "globalThis.__VE"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const INERT_CLIENT = `(() => { const refuse = () => { throw new Error("the guard reaches no database") }; return new Proxy({}, { get: () => refuse }) })()`
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": `export async function createClient(){ return ${INERT_CLIENT} }; export async function createServerClient(){ return ${INERT_CLIENT} }`,
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${INERT_CLIENT} }`,
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/admin/command-center'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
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
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (key) return { url: dataUrl(BY_URL[key]), shortCircuit: true }
    return r
  },
})
G.fetch = async () => { throw new Error("network blocked by the guard") }
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => `${what} absent`

const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&ldquo;|&rdquo;/g, '"').replace(/\s+/g, " ").trim()
/** The <button …>…</button> elements whose text matches `label`. */
const buttons = (html: string, label: RegExp) => [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0]).filter((b) => label.test(visible(b)))
const disabled = (b: string) => /<button\b[^>]*\sdisabled=""/.test(b)

const P = {
  EF: "app/dashboard/admin/command-center/exceptions-first-panel.tsx",
  CC: "app/dashboard/admin/command-center/command-center-client.tsx",
  PAGE: "app/dashboard/admin/command-center/page.tsx",
  EXC: "lib/kernel/exceptions-first.ts",
  ST: "lib/kernel/newsletter/section-types.ts",
  SRC: "lib/kernel/approval-sources.ts",
  AGG: "lib/kernel/approval-queue-aggregator.ts",
  AUTH: "lib/kernel/approval-authority.ts",
  PL: "app/components/layout/plain-label.ts",
  FX: "scripts/preview/fixtures.ts",
  OFFICES: "app/dashboard/settings/offices/page.tsx",
  OFFICES_ACT: "app/dashboard/settings/offices/actions.ts",
  SIDEBAR: "app/components/layout/sidebar.tsx",
  HEADER: "app/components/layout/header.tsx",
}

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__VE.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`wave159-ve-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)

  const [EF, CC, EXC, ST, SRC, PL, FX] = await Promise.all([P.EF, P.CC, P.EXC, P.ST, P.SRC, P.PL, P.FX].map(load))
  for (const [n, m] of Object.entries({ EF, CC, EXC, ST, SRC, PL, FX })) if (m.__err) console.log(`  (load ${n}: ${m.__err})`)

  // ── fixtures ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const NOW = new Date("2026-03-04T12:00:00Z")
  const SECTIONS = [
    { type: "agent_intro", title: "A note from Jordan", content: "<p>Buying your first home comes down to three steps.</p>" },
    { type: "tips", title: "Step 1 — Know your monthly number", content: "<p>Start with the monthly payment you are comfortable with, not the price.</p><p>A pre-approval turns it into a range.</p>" },
    { type: "market_update", title: "Step 3 — Read the market", content: "<p>Homes sold in a median of 21 days last month.</p>" },
    { type: "cta", title: "Ready?", content: "<p>Reply and I will set up a call.</p>", ctaText: "Book a call", ctaUrl: "https://larkhaven.example/contact" },
  ]
  const STORED = JSON.stringify(SECTIONS)
  const act = (over: Record<string, unknown>) => ({ id: "x", brokerageId: "b-fake", status: "proposed", queue: "social", actionType: "publish_social_post", managerKey: "campaign_orchestrator", managerLabel: "Campaign Orchestrator", proposedAt: "2026-03-02T06:00:00Z", ageHours: 54, slaLevel: "breached", rationale: "Drafted newsletter — review the subject + body before it emails your subscribers.", actionInput: {}, compliance: { status: "clear", findings: [] }, managedAgentSessionId: null, ...over })
  const reading = fn(ST, "newsletterReadingText")
  const toAction = SRC?.CONTENT_SOURCES?.newsletter?.toAction as ((r: any, now: Date) => any) | undefined
  const row = (content: unknown) => ({ id: "nl-1", brokerage_id: "b-fake", campaign_name: "First-home path — January", subject_line: "Your first home in 2027", content, send_date: null, is_ai_generated: true, status: "deferred", created_at: "2026-03-02T06:00:00Z" })
  // The newsletter actions as the page builds them (toAction over a stored row) — the base tree builds them without a body field.
  const built = (content: unknown) => (toAction ? toAction(row(content), NOW) : null)
  const NL_FULL = act({ id: "a2", queue: "newsletter", actionType: "approve_newsletter", actionInput: built(STORED)?.actionInput ?? { subject_line: "Your first home in 2027", content_preview: STORED.slice(0, 1200) } })
  const NL_EMPTY = act({ id: "a4", queue: "newsletter", actionType: "approve_newsletter", actionInput: built(null)?.actionInput ?? { subject_line: "Your first home in 2027", content_preview: "" } })
  const NL_CUT = act({ id: "a5", queue: "newsletter", actionType: "approve_newsletter", actionInput: { subject_line: "Long issue", content_preview: "x".repeat(1200) + "…", body_text: "A long issue. ".repeat(40), body_truncated: true } })
  const AD = act({ id: "a1", queue: "ad_creative", actionType: "ad_creative", managerKey: "ads_manager", managerLabel: "Ads Manager", actionInput: { headline: "What is your home worth this winter?", primary_text: "Get a free estimate.", call_to_action: "SIGN_UP", destination_url: "https://larkhaven.example/home-value", media_asset_url: null } })
  const railFor = fn(EF, "decisionRailFor"), Rail = fn(CC, "DecisionRail"), Provider = fn(CC, "DecisionQueueProvider")
  const railHtml = (userType: string, actions: any[], extra: Record<string, unknown> = {}) => {
    if (!railFor || !Rail || !Provider) return ""
    const r = railFor({ actions, userType, isPlatform: false, ...extra })
    return render(h(Provider, { initial: r.actions, live: r.authority.mode === "decide" }, h(Rail, { authority: r.authority, heldSendTotals: null, autoHandled: null })))
  }
  const ORDER: string[] = EXC.EXCEPTION_CATEGORY_ORDER ?? []
  const activity = { status: "counted", total: 7, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "default_24h", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] }
  const exception = (over: Record<string, unknown> = {}) => ({ rank: 1, key: "human_intervention:sla_breached", category: "human_intervention", severity: "high", title: "2 approvals past the SLA", why: "The managers drafted them; nothing reaches a client until a human releases them.", count: 2, exposureCents: null, oldestAt: "2026-03-02T12:00:00Z", managers: ["campaign_orchestrator"], evidence: { table: "agent_actions", filter: "x", count: 2, via: "x", ids: ["a1", "a2"] }, door: { label: "Decide now", href: "/dashboard/admin/command-center#approval-queue" }, ...over })
  const second = exception({ rank: 2, key: "transaction_at_risk:x", category: "transaction_at_risk", severity: "medium", title: "1 deal showing risk", why: "A deal is slipping.", count: 1, managers: ["deal_coordinator"], evidence: { table: "transactions", filter: "x", count: 1, via: "x", ids: ["t1"] }, door: { label: "Review the deal", href: "/dashboard/transactions/t1" } })
  const categories = ORDER.map((k) => ({ key: k, label: EXC.EXCEPTION_CATEGORIES?.[k]?.label ?? k, reader: "", status: "published", count: 0, reason: null }))
  const view = (exceptions: any[]) => ({ headline: "", scope: "brokerage", activity, exceptions, categories, handledAutomatically: { total: 7, buckets: [], unbucketed: 0 } })
  const Panel = fn(EF, "ExceptionsFirstPanel")
  const panel = (p: Record<string, unknown>) => (Panel ? render(h(Panel, { view: view([exception()]), shape: "brokerage", scopeLabel: "Whole brokerage", now: NOW, ...p })) : "")
  const TABLE = /Everything that needs a person/

  // ═══ VE1 — the newsletter card shows the body; Approve never acts on content not on the card ═══════════════════════════
  section("VE1 · never approve unseen content: the newsletter card shows the body, and holds Approve without it")
  {
    const words = reading ? String(reading(STORED)) : ""
    check("VE1 POSITIVE CONTROL the base card's only body — content_preview, the stored text cut at 1,200 characters — is raw JSON for a stored issue (the defect a person could not read)",
      /^\[\{"type":"agent_intro"/.test(STORED.slice(0, 1200)))
    check("VE1 NEGATIVE (red at base) — a stored issue reads as a person reads it (newsletterReadingText): every section's title and words, its call to action and link; no markup, no JSON",
      !!reading && /A note from Jordan\nBuying your first home comes down to three steps\./.test(words) && /Step 1 — Know your monthly number\nStart with the monthly payment[^\n]*\n\nA pre-approval turns it into a range\./.test(words)
        && /Book a call — https:\/\/larkhaven\.example\/contact/.test(words) && !/[<>{}]|"type"/.test(words), words.slice(0, 400) || absent("newsletterReadingText"))
    check("VE1 POSITIVE prose stays prose (tags dropped, entities written out), and nothing readable reads as nothing",
      !!reading && reading("<p>Rates &amp; homes</p><p>Line two</p>") === "Rates & homes\n\nLine two" && reading(null) === "" && reading("   ") === "" && reading("[]") === "", reading ? [reading("<p>Rates &amp; homes</p><p>Line two</p>"), reading("[]")] : absent("newsletterReadingText"))
    const a = built(STORED)?.actionInput ?? {}, long = built("Hello ".repeat(400))?.actionInput ?? {}
    check("VE1 NEGATIVE (red at base) — the page's newsletter action carries the whole readable body (body_text) from the content the read already loads, and content_preview is unchanged (the Fair Housing pre-flight and the registry simulator read it)",
      typeof a.body_text === "string" && a.body_text === words && a.body_truncated === false && a.content_preview === STORED && String(long.content_preview ?? "").endsWith("…") && String(long.content_preview).length === 1201,
      { body: String(a.body_text ?? "").slice(0, 120), preview: String(a.content_preview ?? "").slice(0, 60), keys: Object.keys(a) })
    // PIN MOVED (integrator, 2026-12-25 — lane VE's O-VE-2 answered in code): the Fair Housing pre-flight used to read only
    // content_preview, the first 1,200 RAW characters of a stored issue (JSON), so a sentence past the cut was never scanned and the
    // issue read as clean. The rule now: where body_text is present the scan reads it IN PLACE OF the cut preview (one phrase is
    // never counted twice); a source without body_text is scanned exactly as before. Checked on extractProposalCopy itself.
    const KCC = await load("lib/kernel/command-center.ts")
    const copyOf = typeof KCC.extractProposalCopy === "function" ? (KCC.extractProposalCopy as (i: Record<string, unknown>) => string) : null
    const LATE = "Only families without children should apply."
    const lateStored = JSON.stringify([...SECTIONS, { type: "tips", title: "Late note", content: `<p>${"Filler sentence. ".repeat(90)}${LATE}</p>` }])
    const lateIn = built(lateStored)?.actionInput ?? {}
    check("VE1 POSITIVE CONTROL a sentence past the 1,200-character cut is NOT in content_preview (the defect the scan had)",
      String(lateStored).indexOf(LATE) > 1200 && !String(lateIn.content_preview ?? "").includes(LATE), { at: String(lateStored).indexOf(LATE) })
    check("VE1 NEGATIVE the Fair Housing pre-flight's copy reads the whole readable body: the late sentence is scanned, and the raw JSON preview is not scanned beside it",
      !!copyOf && copyOf(lateIn).includes(LATE) && !copyOf(lateIn).includes('"type"'), copyOf ? copyOf(lateIn).slice(-160) : absent("extractProposalCopy"))
    check("VE1 a source without body_text (blog, social, ads) is scanned exactly as before — content_preview still read",
      !!copyOf && copyOf({ title: "T", content_preview: "Blog body here." }) === "Blog body here.  T", copyOf ? copyOf({ title: "T", content_preview: "Blog body here." }) : absent("extractProposalCopy"))

    const full = railHtml("broker_owner", [NL_FULL]), empty = railHtml("broker_owner", [NL_EMPTY]), cut = railHtml("broker_owner", [NL_CUT]), ad = railHtml("broker_owner", [AD])
    const vf = visible(full)
    const toggle = buttons(full, /^Read the whole newsletter$/)[0] ?? ""
    const bodyId = /aria-controls="([^"]+)"/.exec(toggle)?.[1] ?? ""
    // PIN MOVED (wave 159 round QZ pass 9f, lane WH — test:wave159-wh H11; the review, owner at 768: a six-line CSS clamp cut the
    // preview mid-word, "pre-approv…"). The rule is unchanged — the collapsed card shows an EXCERPT of the issue's words (never
    // JSON) under "Read the whole newsletter" (aria-expanded, aria-controls naming the body) — and the excerpt is now cut by code
    // at a paragraph boundary (data-newsletter-excerpt), not by a CSS clamp that knows nothing of words.
    const bodyP = new RegExp(`<p id="${bodyId}"[^>]*>([\\s\\S]*?)</p>`).exec(full)
    check("VE1 NEGATIVE (red at base) — the card shows the body as an excerpt (clamped) with \"Read the whole newsletter\" (aria-expanded, aria-controls naming the body), and the body is the issue's words, not JSON",
      /A note from Jordan Buying your first home comes down to three steps\./.test(vf) && !/"type":"agent_intro"/.test(vf) && !!toggle && /aria-expanded="false"/.test(toggle) && !!bodyId
        && !!bodyP && /data-newsletter-excerpt=""/.test(bodyP[0]) && !/\bline-clamp-6\b/.test(bodyP[0]) && /\.$/.test(bodyP[1].trim()) && !/Book a call/.test(bodyP[1]), { toggle, text: vf.slice(0, 500) })
    const approve = (html: string) => buttons(html, /^Approve\b|^Send\b|^Release\b|^Approve and/)[0] ?? ""
    check("VE1 POSITIVE CONTROL the finder sees an ENABLED Approve: the ad card and the whole newsletter keep a live Approve", !!approve(ad) && !disabled(approve(ad)) && !!approve(full) && !disabled(approve(full)), [approve(ad), approve(full)])
    check("VE1 NEGATIVE (red at base) — a newsletter with NO stored body holds Approve (disabled) and says why, in words; Reject stays",
      !!approve(empty) && disabled(approve(empty)) && /Approve is held: no body is stored for this issue/.test(visible(empty)) && /No body is stored for this issue — only its subject\./.test(visible(empty)) && buttons(empty, /^Reject$/).length === 1 && !disabled(buttons(empty, /^Reject$/)[0]),
      { approve: approve(empty), text: visible(empty).slice(0, 500) })
    check("VE1 NEGATIVE (red at base) — a body longer than the card carries (body_truncated) holds Approve too, and says it is not the whole issue",
      !!approve(cut) && disabled(approve(cut)) && /longer than this card can show in full/.test(visible(cut)) && /This is not the whole issue/.test(visible(cut)), approve(cut))
    const db = FX.buildFixtures ? (() => { try { return FX.buildFixtures() } catch (e) { return { __err: String(e) } } })() : null
    const held = (db?.newsletter_campaigns ?? []).find((r: any) => r.id === FX.fx?.("fa", 2))
    const heldWords = held && reading ? String(reading(held.content)) : ""
    check("VE1 FIXTURE (red at base) — the preview's held issue stores a body, as every stored issue does, and it reads as words (its held figure — \"21 days\" — among them)",
      !!held && /21 days/.test(heldWords) && /Step 1 — Know your monthly number/.test(heldWords), held ? { content: String(held.content ?? null).slice(0, 80) } : absent("fixture newsletter fa-2"))
  }

  // ═══ VE2 — the money footnote says what it measured ════════════════════════════════════════════════════════════════════
  section("VE2 · the money footnote names the list it read, so it no longer contradicts the standup's planned impact")
  {
    const none = visible(panel({})), money = visible(panel({ view: view([exception({ exposureCents: 1_250_000 })]) }))
    check("VE2 POSITIVE CONTROL the finder recognises the base footnote in a specimen", /no ranked item carries a dollar figure/.test("Money at risk is not shown: no ranked item carries a dollar figure."))
    check("VE2 NEGATIVE (red at base) — the footnote reads \"no item that needs a person carries a dollar figure\" — never \"no ranked item\", the word the standup's \"~$X of ranked impact in play\" uses",
      /Money at risk is not shown: no item that needs a person carries a dollar figure\./.test(none) && !/no ranked item/.test(none), (none.match(/Money at risk is not shown[^.]*\./) ?? [none.slice(0, 300)])[0])
    check("VE2 POSITIVE a dollar figure is still shown where an item carries one (the tile, no footnote)", /Money at risk \$12,500/.test(money) && !/Money at risk is not shown/.test(money), money.slice(0, 400))
    const ef = code(P.EF), cc = code(P.CC)
    check("VE2 FACT the two are different measures: the footnote is drawn from the ranked exceptions' exposureCents, the standup's figure from the weekly plan's totalKnownImpactCents",
      /const money = exceptions\.filter\(\(x\) => x\.exposureCents !== null\)/.test(ef) && /totalKnownImpactCents/.test(cc) && !/totalKnownImpactCents/.test(ef))
  }

  // ═══ VE3 — one row that only repeats the hero ═════════════════════════════════════════════════════════════════════════
  section("VE3 · \"Everything that needs a person\" is not drawn when its one row is the hero above it")
  {
    const one = panel({ verdict: { mayDecide: true, mine: 2, of: 2, decidedBy: null } })
    const two = panel({ view: view([exception(), second]) })
    const theirsNoHint = panel({ verdict: { mayDecide: false, mine: 0, of: 2, decidedBy: "the owner" }, notYours: ["human_intervention:sla_breached"] })
    const theirsHint = panel({ verdict: { mayDecide: false, mine: 0, of: 2, decidedBy: "the owner" }, notYours: ["human_intervention:sla_breached"], suggestion: { title: "check in with Jordan Reyes", why: "No login in 9 days.", href: "/dashboard/team", label: "Open your team", action: null } })
    check("VE3 POSITIVE the one item still leads, whole, in the hero (title, reason, manager, door)",
      /2 approvals past the SLA/.test(visible(one)) && /Campaign Orchestrator/.test(visible(one)) && /Decide now/.test(visible(one)), visible(one).slice(0, 300))
    check("VE3 NEGATIVE (red at base) — one ranked item that is the viewer's own draws no \"Everything that needs a person\" table restating it", !TABLE.test(one), visible(one).slice(0, 200))
    check("VE3 POSITIVE CONTROL two ranked items still draw the table, both rows", TABLE.test(two) && /1 deal showing risk/.test(visible(two)) && (visible(two).match(/2 approvals past the SLA/g) ?? []).length >= 2)
    check("VE3 POSITIVE CONTROL a row waiting on someone else stays (the hero only points to it — lane TA's \"Follow it below\" and lane SA's \"Follow only\" row)",
      TABLE.test(theirsNoHint) && /Follow only — someone else decides/.test(visible(theirsNoHint)) && TABLE.test(theirsHint) && /href="#decisions-heading"/.test(theirsHint))
  }

  // ═══ VE4 — plural ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("VE4 · the overdue-approvals reason agrees in number with what it counts")
  {
    const items = fn(EXC, "humanInterventionItems")
    const a = (id: string, managerKey: string) => act({ id, managerKey, managerLabel: managerKey })
    const whyOf = (acts: any[]) => String(((items ? items([], acts, NOW) : []) as any[]).find((x) => x.key === "human_intervention:sla_breached")?.why ?? "")
    const two = whyOf([a("a1", "ads_manager"), a("a2", "campaign_orchestrator")]), oneMgr = whyOf([a("a1", "campaign_orchestrator"), a("a2", "campaign_orchestrator")]), one = whyOf([a("a1", "campaign_orchestrator")])
    check("VE4 POSITIVE CONTROL the finder recognises the base sentence's mismatch in a specimen (two approvals, \"drafted it\")", /drafted it;/.test("The managers drafted it; nothing reaches a client until a human releases it"))
    // PIN MOVED (wave 159 round QZ pass 9, lane WC — the review: "SLA" and "breached" are jargon): the sentence's last clause says
    // "they are already overdue", the rail's own word for the same level. The rule — number agreement — is unchanged, and the
    // sentence still ends on that clause, in the plural.
    check("VE4 NEGATIVE (red at base) — two approvals by two managers: \"The managers drafted them … releases them\"", /^The managers drafted them; nothing reaches a client until a human releases them, and they are already overdue\.$/.test(two), two)
    check("VE4 NEGATIVE (red at base) — two approvals by one manager: \"The manager drafted them\"; one approval: \"The manager drafted it … releases it\"",
      /^The manager drafted them;/.test(oneMgr) && /^The manager drafted it; nothing reaches a client until a human releases it, and it is already overdue\.$/.test(one), [oneMgr, one])
  }

  // ═══ VE5 — the approver-order paragraph, folded ════════════════════════════════════════════════════════════════════════
  section("VE5 · the \"No order is set\" paragraph opens under a disclosure; its words are unchanged (OI-P7-3)")
  {
    const SENTENCE = "No order is set between approvers: a newsletter, blog post, podcast episode or ad can also be decided on the Approvals page by those who oversee the agent's work — the agent, their team lead, an admin over their office or a compliance officer, as that page allows — and the first decision settles it."
    const owner = railHtml("broker_owner", [AD, NL_FULL]), lead = railHtml("team_lead", [AD, NL_FULL])
    const det = (html: string) => /<details\b[^>]*data-approval-order-disclosure=""[^>]*>([\s\S]*?)<\/details>/.exec(html)
    check("VE5 POSITIVE CONTROL the sentence is still in the page, word for word, on the owner's rail and the team lead's (the truth is kept — owner question OI-P7-3 is open)",
      visible(owner).includes(SENTENCE) && visible(lead).includes(SENTENCE), visible(owner).slice(0, 400))
    check("VE5 NEGATIVE (red at base) — on the owner's rail it sits inside a closed <details> summarised \"Who else can decide these\", not as a nine-line paragraph above the first card",
      !!det(owner) && !/<details\b[^>]*\bopen\b/.test(tagOf(owner, /data-approval-order-disclosure/)) && /<summary\b[^>]*>Who else can decide these<\/summary>/.test(det(owner)?.[1] ?? "") && visible(det(owner)?.[1] ?? "").includes(SENTENCE),
      tagOf(owner, /data-approval-order/))
  }

  // ═══ VE6 — the team lead's Approvals-page decision ════════════════════════════════════════════════════════════════════
  section("VE6 · team lead: what the Approvals page lets them decide is counted as theirs, said, and linked")
  {
    const yes = railHtml("team_lead", [NL_FULL], { approvalsPage: ["a2"] }), no = railHtml("team_lead", [NL_FULL])
    const vy = visible(yes), vn = visible(no)
    const r = railFor ? railFor({ actions: [NL_FULL], userType: "team_lead", isPlatform: false, approvalsPage: ["a2"] }) : null
    check("VE6 POSITIVE CONTROL with no Approvals-page answer the rail is unchanged: \"Decisions for you 0\" and the newsletter waits on someone else (fail closed — nothing is claimed unasked)",
      /Decisions for you 0/.test(vn) && /Waiting on someone else: 1/.test(vn) && !/Decide on the Approvals page/.test(vn), vn.slice(0, 400))
    check("VE6 NEGATIVE (red at base) — the Approvals page admits the lead for it: \"Decisions for you 1\", \"Waiting on you: 1 · 1 overdue\", no \"Waiting on someone else\", and the door named and linked (href=\"/approvals\")",
      // PIN MOVED (wave 159 round QZ pass 9, lane WC — the review, team lead: two identical "Decide on the Approvals page" buttons,
      // the hero's and this block's, and the explanation three times). The block is one line now: the door, named and linked; the
      // count stays the rail's figure and chip, the kinds the rail's line. The rule — counted as theirs, said, and linked — holds.
      /Decisions for you 1/.test(vy) && /Waiting on you: 1 · 1 overdue/.test(vy) && !/Waiting on someone else: \d/.test(vy) && /data-approvals-page-yours="1"/.test(yes)
        // PIN MOVED (wave 159 round QZ pass 9k, lane WK2 — test:wave159-wk K22; the review, team lead: "Approvals page" said five
        // times; fix: "one button and one link; delete … the subtitle sentence"). The rail's line no longer says "1 newsletter is
        // yours to decide on the Approvals page."; the rule held — counted as theirs, said, and linked — is said by the figure, the
        // chip and the item's own card ("Waiting on you" / "Overdue", "… drafted it; you decide") with its one link.
        && /<a href="\/approvals"[^>]*>Open the Approvals page/.test(yes) && (yes.match(/<a\b[^>]*href="\/approvals"/g) ?? []).length === 1 && /drafted it; you decide/.test(visible(/<div[^>]*data-approvals-page-yours="1"[^>]*>[\s\S]*$/.exec(yes)?.[0] ?? "")), vy.slice(0, 600))
    // PIN MOVED (wave 159 round QZ pass 9i, lane WK — test:wave159-wk K6; the review, team lead: "no newsletter preview in the row").
    // PIN MOVED AGAIN (wave 159 round QZ pass 9k, lane WK2 — test:wave159-wk K7 / K23; the review, team lead: "the decision item is a
    // flat grey text block … no 'Read the whole newsletter'"; fix: "render the same decision card in read-only form"). The pin read
    // the grey row's bounded opening (APPROVALS_PAGE_OPENING, tombstoned). The rule held: no card the seat may DECIDE in the Command
    // Center reaches it (review mode, no actions — the decision queue holds nothing), and nothing of the draft reaches it unless the
    // Approvals page admits it for that item; what an admitted seat gets is the item's read-only card, the issue as stored (the
    // card's preview opens on an excerpt; "Read the whole newsletter" shows the rest), because it decides that item there.
    const card = r?.authority.approvalsPage?.cards?.[0] ?? null
    check("VE6 NEGATIVE (red at base) — still no card the Command Center lets the lead decide (review mode, no actions); of the draft, only the read-only card of the item the Approvals page admits — opening on an excerpt — and nothing when it does not admit them",
      !!r && r.authority.mode === "review" && r.authority.canDecide === false && r.actions.length === 0 && r.authority.approvalsPage?.yours === 1 && r.authority.totals?.waiting === 0
        && card?.id === "a2" && /A note from Jordan/.test(vy) && /Read the whole newsletter/.test(vy) && !/A note from Jordan/.test(vn),
      r ? { mode: r.authority.mode, actions: r.actions.length, cards: r.authority.approvalsPage?.cards?.length ?? null, waiting: r.authority.totals?.waiting } : absent("decisionRailFor"))
    const owner = railFor ? railFor({ actions: [NL_FULL], userType: "broker_owner", isPlatform: false, approvalsPage: ["a2"] }) : null
    check("VE6 POSITIVE CONTROL an approver seat decides it HERE: the set is not read for it (one card, nothing double-counted)", !!owner && owner.actions.length === 1 && !owner.authority.approvalsPage, owner ? { n: owner.actions.length, ap: owner.authority.approvalsPage ?? null } : null)
    const verdictFor = fn(EF, "nextActionVerdictFor")
    const reviewRail = r ?? { authority: { mode: "review", canDecide: false, line: "", totals: null, actAsHref: null }, actions: [] }
    const v = verdictFor ? verdictFor({ item: exception({ evidence: { table: "x", filter: "x", count: 1, via: "x", ids: ["a2"] }, count: 1, title: "1 approval past the SLA" }), rail: reviewRail, approvalsPage: ["a2"] }) : null
    const vNo = verdictFor ? verdictFor({ item: exception({ evidence: { table: "x", filter: "x", count: 1, via: "x", ids: ["a2"] }, count: 1 }), rail: reviewRail }) : null
    check("VE6 NEGATIVE (red at base) — the next best action's verdict: theirs (mayDecide), decided at the Approvals page (door /approvals); without the answer it stays \"not yours\"",
      !!v && v.mayDecide === true && v.door?.href === "/approvals" && !!vNo && vNo.mayDecide === false && !vNo.door, { v, vNo })
    const one = exception({ evidence: { table: "x", filter: "x", count: 1, via: "x", ids: ["a2"] }, count: 1, title: "1 approval past the SLA" })
    const heroHtml = panel({ shape: "team", view: view([one]), verdict: v, elsewhere: [one.key] })
    const rowsHtml = panel({ shape: "team", view: view([one, second]), verdict: v, elsewhere: [one.key] })
    const hv = visible(heroHtml), rv = visible(rowsHtml)
    check("VE6 NEGATIVE (red at base) — the hero is \"Next best action\" and its door opens the Approvals page by name; no \"Follow only\", no \"Waiting on someone else\"",
      /Next best action/.test(hv) && /<a href="\/approvals"[^>]*data-verdict="decide-elsewhere"[^>]*>Decide on the Approvals page/.test(heroHtml) && /on the Approvals page/.test(hv) && !/Follow only|Waiting on someone else/.test(hv), hv.slice(0, 600))
    check("VE6 NEGATIVE (red at base) — its row is the lead's own (\"Approve or decline on the Approvals page\", opens /approvals) and counts in \"Needs you\"",
      /Approve or decline on the Approvals page/.test(rv) && /data-row-verdict="yours-elsewhere"/.test(rowsHtml) && /href="\/approvals"[^>]*>Decide on the Approvals page/.test(rowsHtml) && !/Follow only/.test(rv) && /Needs you 2/.test(rv), rv.slice(0, 700))

    // The answer is the Approvals page's OWN checks, asked and never run — read from stripped source (it reads the database).
    const agg = code(P.AGG)
    const body = (src: string) => /export async function approvalsPageDecidableIds\([\s\S]*?\n\}\n/.exec(src)?.[0] ?? ""
    // PIN MOVED (round QZ pass 11, lane YF — owner ruling OI-P7-3): the door's own checks for these four kinds are now THE ONE
    // function (viewerMayDecide → lib/kernel/approval-authority.ts decideContentPieceApproval: the reach rule, and for an approval
    // the ad's requirePublishApprover / a publication's policy), asked for the APPROVE outcome. The rule held is unchanged: the
    // answer runs the approve path's own check, writes nothing, and never answers for a compliance officer.
    const kernel = code("lib/kernel/approval-authority.ts")
    const oneFn = (src: string) => /export async function decideContentPieceApproval\([\s\S]*?\n\}\n/.exec(src)?.[0] ?? ""
    const mayFn = (src: string) => /async function viewerMayDecide\([\s\S]*?\n\}\n/.exec(src)?.[0] ?? ""
    const readOnly = (b: string, one = oneFn(kernel), may = mayFn(agg)) => b.length > 0 && /await viewerMayDecide\(svc, prefix, it\.id, ctx, "approved"\)/.test(b) && /if \(!may\.ok\) continue/.test(b)
      && /decideContentPieceApproval\(/.test(may) && /assertOverseesAgentWork\(/.test(one) && /requirePublishApprover\(/.test(one) && /isComplianceViewer\(seat\.userType\)/.test(b)
      && !/\.(update|insert|upsert|delete)\(|cascade\(|dispatch\(|marketingCascade\(|applyMarketingAsset|complianceQueueDecision\(|withActionLedger|emit/.test(b)
    check("VE6 POSITIVE CONTROL the read-only scan fails a copy that writes (an .update) and one that skips the ad's publish authority",
      readOnly(body(agg)) && !readOnly(body(agg).replace("continue\n", "continue\n      await svc.from(\"x\").update({})\n")) && !readOnly(body(agg), oneFn(kernel).replace(/requirePublishApprover\(/g, "noop(")))
    check("VE6 FACT the Approvals-page answer runs the door's own check (viewerMayDecide → THE ONE function: the reach rule; an ad's requirePublishApprover), writes nothing, and never answers for a compliance officer (whose decision there is a recorded compliance write)", readOnly(body(agg)))
    const page = tokens(P.PAGE), pageCode = code(P.PAGE)
    // PIN MOVED (round QZ pass 11, lane YL — the integrator's ruling "the Command Center rail agrees with its door"): the rail also
    // takes `pieces`, the card door's own answer per marketing piece for the SESSION seat (lib/kernel/approval-sources.ts
    // pieceDecisionsAtCard). The rule held is unchanged: the Approvals-page answer is asked for the seats outside the roster only,
    // with the session's user, and handed to the rail.
    const wired = (src: string) => /!AGENT_ACTION_APPROVER_USER_TYPES\.has\(userType\)/.test(src) && /approvalsPageDecidableIds\(\{ userId: user\.id, brokerageId, userType \}/.test(src)
      && /decisionRailFor\(\{ actions: data\.pendingActions, userType, isPlatform: isSuperadmin, delegated, approvalsPage(?:, pieces)? \}\)/.test(src)
      && /nextActionVerdictFor\(\{ item: topItem, rail, approvalsPage \}\)/.test(src) && /elsewhere=\{decidedElsewhere\}/.test(src)
    check("VE6 POSITIVE CONTROL the wiring scan fails a page that asks for every seat (the roster test dropped)", wired(pageCode) && !wired(pageCode.replace("!AGENT_ACTION_APPROVER_USER_TYPES.has(userType)", "true")))
    check("VE6 FACT the page asks only for seats outside the Command Center door's roster, with the SESSION's user, and hands the answer to the rail, the verdict and the rows", wired(pageCode) && /\bapprovalsPage\b/.test(page))
    const door = tokens("app/actions/command-center.ts")
    // PIN MOVED (round QZ pass 11, lane YF — owner ruling OI-P7-3): authority DID move, by ruling — the Command Center door decides a
    // marketing piece by THE ONE function (contentPieceDecision → approveContentSource → decideContentPieceApproval) and keeps its
    // roster for every other queue. The rule held is unchanged: the door never reads the Approvals-page ANSWER (it asks the rule).
    const sources = code("lib/kernel/approval-sources.ts")
    check("VE6 FACT the Command Center door keeps AGENT_ACTION_APPROVER_USER_TYPES for every queue but a marketing piece, decides a piece by the one function, and never reads the Approvals-page answer",
      /AGENT_ACTION_APPROVER_USER_TYPES/.test(door) && !/approvalsPageDecidableIds|approvalsPage/.test(door) && /CONTENT_PIECE_QUEUES\.has\(/.test(door) && /decideContentPieceApproval\(/.test(sources))
  }

  // ═══ VE7 — "Who may decide": one reason ═══════════════════════════════════════════════════════════════════════════════
  section("VE7 · office: \"It would go to\" is the person, \"Why\" is the one reason the selection used")
  {
    const Inspector = fn(EF, "AuthorityInspectorPanel")
    const general = { domain: "routine_message", label: "Routine client messages", who: "The client's assigned agent.", protectedRule: "", actWords: null, machine: "The AI ISA may release…", door: "Command Center decision cards", resourceLabel: "", ownerName: null,
      you: { may: false, why: "as a broker, this office is yours (not the whole brokerage)", within: "clients in your office" }, decidedBy: "Dana Whitfield (owner)", reason: "Dana Whitfield (owner) — tied with the other person who may decide it on assignment, skill and recent load, so the fixed tie-break order chose them",
      askWho: "Dana Whitfield (owner)", people: [], lens: { kind: "brokerage", words: "" }, machineGrants: [] }
    const html = Inspector ? render(h(Inspector, { view: { domains: [{ key: "routine_message", label: "Routine client messages" }], chosen: "routine_message", general, protectedAct: null, refusal: null } })) : ""
    const goes = visible(/<dt[^>]*>It would go to<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? "")
    const why = visible(/<dt[^>]*>Why<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? "")
    const you = visible(/<dt[^>]*>You<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? "")
    // PIN MOVED (wave 159 round QZ pass 9i, lane WK — test:wave159-wk K4; the review, office broker: two labelled cases). A seat that
    // decides only its office reads "You" (its office) and "Rest of the brokerage" (the pick, and whom to ask) — the pick's line is
    // read under either label, so the rule below (the person, no ranking reason) is judged on the same words.
    const rest = visible(/<dt[^>]*>Rest of the brokerage<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? "")
    check("VE7 POSITIVE CONTROL the finder recognises the base line's second reason in a specimen", /no client is named here/.test("Dana Whitfield (owner) — no client is named here, so it goes to the seat that covers the whole brokerage."))
    // PIN MOVED (wave 159 round QZ pass 9f, lane WH — test:wave159-wh H6; the review, office: "You may decide this …" and then
    // "It would go to Dana Whitfield (owner)" with nothing joining them). The rule is unchanged — "It would go to" names the person
    // the selection picks and carries NO ranking reason (that stays the one reason under "Why") — and it now says, in ONE clause,
    // why the pick is not this viewer when the viewer decides inside their own scope: the question covers the whole brokerage.
    const pick = rest.startsWith("It would go to ") ? rest.slice("It would go to ".length) : goes
    const goesTail = pick.startsWith("Dana Whitfield (owner)") ? pick.slice("Dana Whitfield (owner)".length) : null
    check("VE7 NEGATIVE (red at base) — the person the selection picks is named with no ranking reason; the one reason is under \"Why\"",
      goesTail !== null && (goesTail === "" || /^ — this question covers the whole brokerage, not only clients in your office$/.test(goesTail) || /^ — ask them about anything outside clients in your office\.$/.test(goesTail))
        && !/tied|tie-break|order|load|skill|assigned|only person/.test(goesTail) && /^Dana Whitfield \(owner\) — tied with/.test(why), { goes, rest, why })
    check("VE7 POSITIVE what lane FR-A's sentence told the broker is still said: \"You\" — they decide it for their office — and whom to ask about the rest of the brokerage",
      /^You may decide this for clients in your office — /.test(you) && (/Ask Dana Whitfield \(owner\) about the rest of the brokerage\.$/.test(you) || /^It would go to Dana Whitfield \(owner\) — ask them about anything outside clients in your office\.$/.test(rest)), { you, rest })
    // pickWhy is module-private: its text is lifted from stripped source and run on candidate rows (types dropped by a regex).
    const auth = code(P.AUTH)
    const src = /function pickWhy\(ranked: DecisionCandidate\[\]\): string \{[\s\S]*?\n\}\n/.exec(auth)?.[0] ?? ""
    let pickWhy: ((r: any[]) => string) | null = null
    try { pickWhy = src ? new Function(`return (${src.replace("(ranked: DecisionCandidate[]): string", "(ranked)")})`)() : null } catch { pickWhy = null }
    const c = (over: Record<string, unknown> = {}) => ({ assigned: false, standing: null, available: true, competent: false, workload: 0, ...over })
    const BASE_WHY = (r: any[]) => (r[0].assigned ? "assigned to this work" : r[0].competent ? "recorded as skilled in this kind of decision" : r.length > 1 ? "the eligible person with the lightest recent load" : "the only person who may decide it")
    check("VE7 POSITIVE CONTROL the base formula claims \"the lightest recent load\" for two people tied at zero (the defect)", BASE_WHY([c(), c()]) === "the eligible person with the lightest recent load")
    check("VE7 NEGATIVE (red at base) — the reason is the key the ranking actually used: a tie names the fixed order; a lighter load, skill, assignment and \"only person\" each only when they decided it",
      !!pickWhy && /^tied with the other person who may decide it on assignment, skill and recent load, so the fixed tie-break order chose them$/.test(pickWhy([c(), c()])) && /^tied with the 2 others/.test(pickWhy([c(), c(), c()]))
        && pickWhy([c({ workload: 1 }), c({ workload: 3 })]) === "the eligible person with the lightest recent load" && pickWhy([c({ competent: true }), c()]) === "recorded as skilled in this kind of decision"
        && pickWhy([c({ assigned: true, workload: 2 }), c({ workload: 0 })]) === "assigned to this work" && pickWhy([c({ assigned: true, workload: 0 }), c({ assigned: true, workload: 4 })]) === "the eligible person with the lightest recent load" && pickWhy([c()]) === "the only person who may decide it",
      pickWhy ? [pickWhy([c(), c()]), pickWhy([c({ assigned: true }), c({ assigned: true, workload: 4 })])] : absent("pickWhy"))
    check("VE7 FACT pickFrom says pickWhy's reason for the person it picks, and pickWhy reads rankCandidates' own keys in rankCandidates' order",
      /reason: `\$\{top\.name\} \(\$\{top\.seatWords\}\) — \$\{pickWhy\(ranked\)\}`/.test(auth) && /Number\(b\.assigned\) - Number\(a\.assigned\) \|\| STANDING_RANK[\s\S]{0,120}Number\(b\.available\) - Number\(a\.available\) \|\| Number\(b\.competent\) - Number\(a\.competent\) \|\|[\s\S]{0,40}a\.workload - b\.workload/.test(auth))
  }

  // ═══ VE8 — the "Showing:" box ═════════════════════════════════════════════════════════════════════════════════════════
  section("VE8 · the \"Showing:\" box says, in plain words, why this scope is the viewer's")
  {
    const once = fn(PL, "basisOnce")
    const office = once ? once(["office leadership of Harbor Office", "managing broker of Harbor Office"], ["Harbor Office"], "office") : null
    const team = once ? once(["leads Coastline Collective", "team leadership of Coastline Collective"], ["Coastline Collective"], "team") : null
    const two = once ? once(["managing broker of North Office", "office leadership of South Office"], ["North Office", "South Office"], "office") : null
    const owner = once ? once(["owner of the brokerage", "leadership of the whole brokerage"], [], "office") : null
    const odd = once ? once(["some future basis for Harbor Office"], ["Harbor Office"], "office") : null
    check("VE8 POSITIVE CONTROL the finder recognises the base wording in a specimen", /office leadership of this office; managing broker of this office/.test("office leadership of this office; managing broker of this office"))
    check("VE8 NEGATIVE (red at base) — office broker: \"Showing: Harbor Office — you are its managing broker\" (the strongest recorded reason, once)", JSON.stringify(office) === JSON.stringify(["you are its managing broker"]), office)
    check("VE8 NEGATIVE (red at base) — team lead: \"— you lead it\" (the duplicated \"leads this team; team leadership of this team\" is gone)", JSON.stringify(team) === JSON.stringify(["you lead it"]), team)
    check("VE8 POSITIVE several offices are each named (no ambiguous \"its\"); the owner reads \"you own the brokerage\"; a line the map has no words for is kept, the label's name said once",
      JSON.stringify(two) === JSON.stringify(["you are managing broker of North Office", "you hold office leadership of South Office"]) && JSON.stringify(owner) === JSON.stringify(["you own the brokerage"]) && JSON.stringify(odd) === JSON.stringify(["some future basis for this office"]), { two, owner, odd })
    const page = code(P.PAGE)
    // PIN MOVED (wave 159 round QZ pass 9, lane WC — the review, office broker: the scope stated four times): the box moved into the
    // masthead, under the scope pill that already names the label ("Showing: {scopeLabel}" was that label a second time). The rule
    // is the same — the basis is read from the SAME data, and is said beside the label it explains (the panel's scopeNote).
    check("VE8 FACT the box reads the SAME data: basisOnce over plainScopeBasis(baseScope?.basis, scopeNames) and the label's own names", /basisOnce\(plainScopeBasis\(baseScope\?\.basis, scopeNames\), labelNames,/.test(page) && /Yours because \{scopeBasisWords\.join\("; "\)\}/.test(page) && /scopeNote=\{scopeNote\}/.test(page))
  }

  // ═══ VE9 — not defects, proved ════════════════════════════════════════════════════════════════════════════════════════
  section("VE9 · NOT A DEFECT, proved from source: the team lead's \"Offices and access\", and the 1280 brand / scope chip")
  {
    const offices = tokens(P.OFFICES), officesCode = code(P.OFFICES)
    /** A gate on the VIEWER's seat: a roster test, a role comparison, or a role-gate helper (a person's type shown in a list is not one). */
    const roleGate = (src: string) => /\b(TENANT_ADMIN_USER_TYPES|AGENT_ACTION_APPROVER_USER_TYPES|isAdminOrBroker|RoleGateNotice|requireRole|requireAdmin|requireTenantAdmin)\b|\.has\(\s*(userType|user_type|role)\s*\)|\b(userType|user_type|role)\s*[!=]==/.test(src)
    check("VE9 POSITIVE CONTROL the gate finder sees a role gate in specimens (a roster test, a comparison) and not a type shown in a list",
      roleGate("if (!TENANT_ADMIN_USER_TYPES.has(userType)) redirect('/')") && roleGate("if (me.user_type !== 'broker') redirect('/')") && !roleGate("{p.name} ({p.userType.replace(/_/g, ' ')})"))
    check("VE9 FACT Settings → Offices admits any signed-in member (no role gate) and serves the lead's own view (\"The teams you lead\") — so the team lead CAN use \"Offices and access\"; it stays",
      officesCode.length > 0 && !roleGate(offices) && /if \(!user\) redirect\("\/login"\)/.test(officesCode) && /teams: "The teams you lead"/.test(officesCode))
    const side = code(P.SIDEBAR), head = code(P.HEADER)
    const tenantTag = /<p data-tenant-name="" className="([^"]*)"/.exec(side)?.[1] ?? ""
    const HIDES = (cls: string) => /(^|\s)(hidden|invisible|sr-only)(\s|$)|(^|\s)(max-)?(sm|md|lg|xl|2xl):(hidden|invisible|sr-only)(\s|$)/.test(cls)
    check("VE9 POSITIVE CONTROL the breakpoint finder flags a class that hides below xl", HIDES("hidden xl:block") && HIDES("text-sm max-xl:hidden"))
    check("VE9 FACT the sidebar's tenant name carries no class that hides it at any width; it waits only for the badge route's tenant name",
      !!tenantTag && !HIDES(tenantTag) && /\{tenantName \? \(/.test(side), tenantTag)
    const chipTag = /data-scope-chip=\{chip\.state\}[\s\S]{0,600}?className=\{([\s\S]*?)\}\s*>/.exec(head)?.[1] ?? /<span[^>]*\n?[^>]*data-scope-chip[\s\S]{0,400}/.exec(head)?.[0] ?? ""
    check("VE9 FACT the header's scope chip is drawn once the badge route answers (const chip = badgeCounts ? …), with no class that hides it at any width",
      /const chip = badgeCounts \? navScopeChip\(/.test(head) && chipTag.length > 0 && !HIDES(chipTag.replace(/['"`{}]/g, " ")), chipTag.slice(0, 300))
  }

  console.log(`\n${failed === 0 ? "WAVE159_VE_PASS" : "WAVE159_VE_FAIL"} — ${passed} passed, ${failed} failed${AT_BASE ? " (BASE tree)" : ""}`)
  process.exit(failed === 0 ? 0 : 1)
}

/** The opening tag of the first element carrying `attr`. */
function tagOf(html: string, attr: RegExp): string { return [...html.matchAll(/<[a-z0-9]+\b[^>]*>/g)].map((m) => m[0]).find((t) => attr.test(t)) ?? "" }

main().catch((e) => { console.error(e); process.exit(1) })
