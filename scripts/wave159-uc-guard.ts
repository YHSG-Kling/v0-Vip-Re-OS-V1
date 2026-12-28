#!/usr/bin/env tsx
/**
 * scripts/wave159-uc-guard.ts — wave 159 round QZ (screen pass 7), fix lane UC: the Marketing Studio's Catalog ("studio",
 * scores-p6/score-S1.md) and its Create → presentation copy choice ("studio-create-choice", scores-p6/score-R1.md, plus that
 * file's "Unresolved" note on whose approval the studio's pieces wait for).
 *
 *   A  studio: one title (no eyebrow over "Catalog"); the story opens on the first piece awaiting approval (and waits for a tap
 *      below lg); the Approvals button and the next-draft link sit 16 px apart in one wrapping row; Design Studio is outlined, so
 *      Review is the tab's one filled call to action; the fixture deck carries the status the database would hold (FIXTURE)
 *   B  create-choice: the stored-presentation option fits at 390 ("street · N slides", the date only between two decks of one
 *      home); the shareable copy says WHO it goes to (the presentation's own seller, by name, read in the tenant) and that a send
 *      is a step of its own; focus lands on the panel's heading when it opens; an ad creative shows no internal variation label and
 *      names its maker (its campaign's maker, unless it was generated); step 07 says its results were reported without a delivery
 *      receipt, and the footer no longer claims results need one
 *   C  "Unresolved": the studio states the approval rule the doors enforce (the piece's own agent, or a team lead / broker over
 *      that agent; the first decision counts), and the story's blocked line no longer says only a broker may approve
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-uc-guard.ts
 * Red at base:  W159UC_ROOT=<the round-QZ pass-6 base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-uc-guard.ts
 * Harness: scripts/wave159-ta-guard.ts's (module seams; every app/actions/* module is stubbed, nothing is called); the catalog read
 * runs on scripts/in-memory-supabase.ts (no database, no network).
 *
 * BLIND SPOTS (published beside the numbers): nothing here runs a browser — the 16 px gap, the sticky story, the hidden-below-lg
 * story and the 390 select width rest on class tokens and label lengths, not measured pixels; the decisions card and the story are
 * not rendered (the Catalog loads its rows in an effect, which server rendering never runs), so their wiring is read from stripped
 * source and their words from the exported pure helpers; the live default of listing_presentations.status is cited, not re-read.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159UC_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams (wave159-ta-guard's): modules load from ROOT; Next-only specifiers and server actions are stubbed ─────────────────────
const G = globalThis as any
G.__UC = { React: null as any }
const S = "globalThis.__UC"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/marketing/studio'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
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
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)

const CCC = "app/dashboard/marketing/studio/components/content-command-center.tsx"
const PDF = "app/dashboard/marketing/studio/components/artifact-pdf-studio.tsx"
const PDF_ACTIONS = "app/actions/artifact-pdf-actions.ts"
const CATALOG = "lib/marketing/content-catalog.ts"
const FIXTURES = "scripts/preview/fixtures.ts"

/** The string literals a person would read in a stripped source (JSX text and quoted strings) — for "is this wording on screen". */
const says = (src: string, words: string) => src.includes(words)

async function main() {
  const React = await import("react")
  G.__UC.React = React
  ;(globalThis as any).React ??= React
  console.log(`wave159-uc-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)
  const ccc = code(CCC), pdf = code(PDF), pdfActions = code(PDF_ACTIONS), catalog = code(CATALOG)
  check("[control] the four files this guard judges are readable on this tree", ccc.length > 0 && pdf.length > 0 && pdfActions.length > 0 && catalog.length > 0)
  const C = await load(CCC)
  const seam = C?.contentCommandCenterProofSeam ?? {}
  const P = await load(PDF)
  const pseam = P?.artifactPdfStudioProofSeam ?? {}
  const CAT = await load(CATALOG)
  check("[control] the Catalog, the Create panel and the catalog reader load on this tree (each judged module is the real one)", !C?.__err && !P?.__err && !CAT?.__err, [C?.__err, P?.__err, CAT?.__err].filter(Boolean).join(" | "))

  // ═══ A. STUDIO ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · studio: one title, a story beside the list, one filled call to action, two targets apart")
  {
    const eyebrow = "Every format and delivery path"
    check("A1 POSITIVE CONTROL the finder sees the eyebrow it was written for (a specimen of the pass-6 heading block)", says(stripComments(`<p className="text-xs">${eyebrow}</p><h2>Catalog</h2>`), eyebrow))
    check("A1 NEGATIVE (red at base) — the Catalog heading carries no eyebrow: \"Catalog\" is the tab's one title under the studio card", !says(ccc, eyebrow) && /<h2 id="ccc-title"[^>]*>Catalog<\/h2>/.test(ccc), says(ccc, eyebrow) ? "eyebrow still rendered" : "no Catalog h2")

    const open = typeof seam.openingPiece === "function" ? seam.openingPiece : null
    const row = (key: string, stage: string, secured = false) => ({ key, secured, lifecycle: { stage, label: stage, evidence: "" } })
    const list = [row("d1", "draft"), row("s1", "awaiting_approval", true), row("a1", "awaiting_approval"), row("a2", "awaiting_approval")]
    check("A2 NEGATIVE (absent at base) — the story opens on the FIRST piece awaiting approval in list order, never a secured one; else the first piece; nothing to open → null",
      !!open && open(list)?.key === "a1" && open([row("d1", "draft"), row("p1", "sent")])?.key === "d1" && open([row("s1", "draft", true)]) === null && open([]) === null, absent("openingPiece"))
    const detail = /<section aria-labelledby="ccc-detail" className="([^"]*)"([^>]*)>/.exec(ccc)
    check("A3 NEGATIVE (red at base) — until a person chooses, the story is hidden below lg (it sat orphaned after every card at 390) and fills the side column at lg, still sticky beside the list",
      !!detail && /\bmax-lg:data-\[story=waiting\]:hidden\b/.test(detail[1]) && /\blg:sticky\b/.test(detail[1]) && /\blg:row-start-1\b/.test(detail[1])
        && /data-story=\{openedUnasked \|\| !selected \? "waiting" : "chosen"\}/.test(detail[2] ?? ""), detail?.[0]?.slice(0, 300) ?? "no ccc-detail section")
    check("A3 NEGATIVE (red at base) — the page opens the story through the ONE choose path, unasked (no focus moved, no card pressed), and says it chose; a person's choice brings focus to the story",
      /const first = openingPiece\(shown\)\s*\n?\s*if \(first\) choose\(first, true\)/.test(ccc) && /if \(!unasked\) requestAnimationFrame\(\(\) => detailHeading\.current\?\.focus\(\)\)/.test(ccc)
        && /data-ccc-opened-first=""/.test(ccc) && /Choose any piece to see its story\./.test(ccc) && /aria-pressed=\{selectedKey === r\.key && !openedUnasked\}/.test(ccc))

    const nextRow = /<div className="([^"]*)" data-ccc-next-row="">([\s\S]*?)<\/div>/.exec(ccc)
    const gapped = (cls: string) => /\bflex\b/.test(cls) && /\bflex-wrap\b/.test(cls) && /\bgap-x-(4|3)\b/.test(cls) && /\bgap-y-\d\b/.test(cls)
    check("A4 POSITIVE CONTROL the gap rule refuses the pass-6 shape (two inline siblings, each `mt-1`, no gap container) and accepts a 16 px wrapping row",
      !gapped("mt-1 inline-flex min-h-touch items-center") && gapped("mt-2 flex flex-wrap items-center gap-x-4 gap-y-3"))
    check("A4 NEGATIVE (red at base) — \"Review them in Approvals\" and \"Next: open the draft …\" sit in ONE wrapping row 16 px apart (they touched at 1440)",
      !!nextRow && gapped(nextRow[1]) && /data-ccc-your-approvals=""/.test(nextRow[2]) && /data-ccc-first-draft/.test(nextRow[2]), nextRow?.[1] ?? "no next-step row")
    const searchForm = /role="search"[\s\S]*?<\/form>/.exec(ccc)?.[0] ?? ""
    const studioBtn = /<Button((?:(?!<Button)[\s\S])*?)>\s*<Palette[^>]*\/>Design Studio\s*<\/Button>/.exec(searchForm)
    const specimen = /<Button((?:(?!<Button)[\s\S])*?)>\s*<Palette[^>]*\/>Design Studio\s*<\/Button>/.exec(`<Button type="button" className="min-h-touch" onClick={() => setDesignOpen({ id: null })}>\n  <Palette className="mr-1.5 h-4 w-4" aria-hidden />Design Studio\n</Button>`)
    check("A5 POSITIVE CONTROL the finder locates the pass-6 Design Studio button (an arrow function in its onClick) and reads it as filled", !!specimen && !/variant="outline"/.test(specimen[1]))
    check("A5 NEGATIVE (red at base) — on the Catalog the Design Studio button is OUTLINED, so \"Review them in Approvals\" is the tab's one filled call to action; the empty studio keeps \"Open the Design Studio\" as its primary",
      !!studioBtn && /variant="outline"/.test(studioBtn[1]) && /<Button type="button" className="min-h-touch" onClick=\{\(\) => setDesignOpen\(\{ id: null \}\)\}>\s*<Palette[^>]*\/>Open the Design Studio/.test(ccc), studioBtn?.[1] ?? "Design Studio button not found in the search row")

    // FIXTURE: the deck's status. The live column is NOT NULL DEFAULT 'draft' and its CHECK holds five values (no null); the fixture
    // server applies no defaults, so the row omitted what every live row has.
    const src = (CAT?.CONTENT_CATALOG_SOURCES ?? []).find((x: any) => x.table === "listing_presentations")
    const life = CAT?.contentCatalogProofSeam?.catalogLifecycle
    const deckAs = (r: Record<string, unknown>) => { if (!src || !life) return null; const m = src.map(r); return life({ status: m.status, receipts: [], scheduledAt: null, artifact: m.artifact, channels: m.channels }, "2026-12-24T00:00:00Z") }
    const unstated = deckAs({ id: "p", built_at: "2026-11-11T00:00:00Z" }), stated = deckAs({ id: "p", status: "draft", built_at: "2026-11-11T00:00:00Z" })
    check("A6 POSITIVE CONTROL a deck row with NO status is what read \"Draft, status not recorded\"; the same row with the column's default reads \"Draft\" — and \"draft\" is in the live CHECK vocabulary",
      unstated?.label === "Draft, status not recorded" && stated?.label === "Draft" && stated?.stage === "draft" && /listing_presentations: \{\s*status: \[[^\]]*"draft"/.test(raw("scripts/check-vocabularies.ts")), [unstated?.label, stated?.label])
    const presBlock = /put\("listing_presentations", \{([\s\S]*?)\n  \}\)/.exec(code(FIXTURES))?.[1] ?? ""
    check("A6 FIXTURE (red at base) — the fixture's one stored presentation carries status \"draft\" (the database default), so its card reads \"Draft\" under Draft (3)",
      /\bstatus: "draft"/.test(presBlock) && /built_at: iso\(-43\)/.test(presBlock), presBlock ? "no status on the row" : "no listing_presentations row")
  }

  // ═══ B. CREATE → PRESENTATION ══════════════════════════════════════════════════════════════════════════════════════════════
  section("B · create-choice: the option fits, the shareable copy names its recipient, focus lands, the cards and counts tell the truth")
  {
    const label = typeof pseam.presentationOptionLabel === "function" ? pseam.presentationOptionLabel : null
    const p = { address: "120 Marsh Hawk Lane, Port Wren, FL", builtAt: "2026-11-11T10:00:00Z", slides: 6 }
    const twin = { address: "120 Marsh Hawk Lane, Port Wren, FL", builtAt: "2026-12-01T10:00:00Z", slides: 7 }
    check("B1 POSITIVE CONTROL lane FR-B's rule holds where it does its job: without the list, or beside a second deck of the same home, the option keeps its build date",
      !!label && label(p) === "120 Marsh Hawk Lane · built Nov 11, 2026 · 6 slides" && label(p, [p, twin]) === "120 Marsh Hawk Lane · built Nov 11, 2026 · 6 slides", label ? [label(p), label(p, [p, twin])] : absent("presentationOptionLabel"))
    check("B1 NEGATIVE (red at base) — a home with ONE deck reads \"120 Marsh Hawk Lane · 6 slides\" (at 390 the date cut \"· 6 slides\"); the chooser hands the option its list",
      !!label && label(p, [p, { address: "9 Heron Way, Port Wren, FL" }]) === "120 Marsh Hawk Lane · 6 slides" && /presentationOptionLabel\(p, data\?\.presentations \?\? \[\]\)/.test(pdf), label ? label(p, [p]) : absent("presentationOptionLabel"))

    const who = typeof pseam.shareableRecipientLine === "function" ? pseam.shareableRecipientLine : null
    const copies = (pseam.DECK_COPIES ?? []) as ReadonlyArray<readonly [string, string, string]>
    const share = copies.find((c) => c[0] === "seller_distribution")
    check("B2 NEGATIVE (red at base) — the shareable copy no longer promises \"Sent once you approve it\" to nobody in particular",
      !!share && !/Sent once you approve it/.test(share[2]) && !says(pdf, "Sent once you approve it") && /^Leaves out the net sheet and the value range\./.test(share[2]), share?.[2] ?? absent("DECK_COPIES"))
    check("B2 NEGATIVE (absent at base) — it says WHO: the presentation's seller by name (a send from the shelf, not automatic); no seller on record → it goes to no one; none chosen → the chosen presentation's seller",
      !!who && who({ contactId: "c1", contactName: "Helen Castillo" }) === "Once you approve it, you can send it from your shelf to Helen Castillo, the seller on this presentation — by email, text, their portal or mail, whichever can reach them."
        && /goes to no one until a seller is linked/.test(who({ contactId: null, contactName: null })) && /the seller on this presentation —/.test(who({ contactId: "c1", contactName: null })) && /the presentation you choose/.test(who(null)),
      who ? who({ contactId: "c1", contactName: "Helen Castillo" }) : absent("shareableRecipientLine"))
    check("B2 NEGATIVE (red at base) — the line is drawn under the shareable choice for the CHOSEN presentation, and the door reads that seller inside the session's tenant by contacts.id, reading the error",
      /v === "seller_distribution" \? <> \{shareableRecipientLine\(\(data\?\.presentations \?\? \[\]\)\.find\(\(p\) => p\.id === presentationId\) \?\? null\)\}<\/>/.test(pdf)
        && /\.select\("id, property_address, built_at, created_at, slide_deck, agent_user_id, contact_id"\)/.test(pdfActions)
        && /\.from\("contacts"\)\.select\("id, first_name, last_name"\)\.eq\("brokerage_id", ctx\.brokerageId\)\.in\("id", sellerIds\)/.test(pdfActions) && /if \(csErr\)/.test(pdfActions))
    check("B3 NEGATIVE (red at base) — opening a choice from closed moves focus to the panel's heading (a focusable h2), after bringing its top into view",
      /<h2 ref=\{headingRef\} tabIndex=\{-1\}[^>]*>Create → Book \/ Presentation<\/h2>/.test(pdf) && /const opening = kind === null;[\s\S]{0,200}if \(opening\) headingRef\.current\?\.focus\(\{ preventScroll: true \}\)/.test(pdf))

    const ads = (CAT?.CONTENT_CATALOG_SOURCES ?? []).find((x: any) => x.table === "ad_creative_variations")
    const named = ads?.map({ id: "v1", ad_campaign_id: "c1", variation_name: "Variation 1", headline: "What is your home worth this winter?", primary_text: "Get a free estimate based on recent sales on your street.", approval_status: "draft" })
    const bare = ads?.map({ id: "v2", ad_campaign_id: "c1", variation_name: "Organic winner — auto", headline: null, primary_text: null, approval_status: "draft" })
    check("B4 POSITIVE CONTROL a creative with no headline is still titled (by its variation name), so none goes untitled", bare?.title === "Organic winner — auto", bare)
    check("B4 NEGATIVE (red at base) — an ad creative's card shows no internal variation label: title = its headline, preview = its primary text (\"Variation 1 · …\" is gone)",
      named?.title === "What is your home worth this winter?" && named?.preview === "Get a free estimate based on recent sales on your street." && !/Variation 1/.test(String(named?.preview)), named?.preview)

    // the maker, end to end through the ONE reader on an in-memory database
    const { memSupabase } = await import("./in-memory-supabase")
    const B = "bUC", U1 = "00000000-0000-4000-9000-0000000000a1"
    const db = memSupabase({
      users: [{ id: U1, brokerage_id: B, first_name: "Jordan", last_name: "Reyes" }],
      ad_campaigns: [{ id: "c1", brokerage_id: B, agent_user_id: U1, created_by: U1, campaign_name: "What is my home worth? — winter" }],
      ad_creative_variations: [
        { id: "v1", brokerage_id: B, ad_campaign_id: "c1", variation_name: "Variation 1", headline: "What is your home worth this winter?", primary_text: "Get a free estimate.", approval_status: "draft", generated_from: null, created_at: "2026-12-20T10:00:00Z" },
        { id: "v2", brokerage_id: B, ad_campaign_id: "c1", variation_name: "Beat the competitor", headline: "Homes near the marina", primary_text: "See them first.", approval_status: "draft", generated_from: "competitor", created_at: "2026-12-19T10:00:00Z" },
      ],
    })
    const viewer = { userId: U1, brokerageId: B, userType: "broker_owner", scope: { kind: "brokerage", brokerageId: B }, scopeLabel: "Everyone in the brokerage", memberUserIds: null, memberAgentIds: null, teamIds: [], seesProviderCost: false, refusal: null, leadScope: null, approver: null, assignedContactIds: [], assignedTransactionIds: [] }
    let read: any = null
    try { read = typeof CAT?.readContentCatalog === "function" ? await CAT.readContentCatalog(db as any, viewer as any, { sourceType: "ad_creative_variations" }) : null } catch (e) { read = { __err: String((e as Error)?.message ?? e).slice(0, 200) } }
    const v1 = read?.rows?.find((r: any) => r.sourceId === "v1"), v2 = read?.rows?.find((r: any) => r.sourceId === "v2")
    check("B5 POSITIVE CONTROL the reader returns both creatives on the in-memory database (the proof sees what it judges)", !!v1 && !!v2, read?.__err ?? read?.unreadable)
    const found = typeof CAT?.readContentCatalog === "function" ? await CAT.readContentCatalog(db as any, viewer as any, { search: "variation 1" }).catch(() => null) : null
    check("B4 POSITIVE CONTROL the variation name no longer on the card still FINDS it — a search by \"Variation 1\" returns that creative and not the other", (found?.rows ?? []).map((r: any) => r.sourceId).join(",") === "v1", (found?.rows ?? []).map((r: any) => r.sourceId))
    check("B5 NEGATIVE (red at base) — a creative written with its campaign names that campaign's maker (\"Jordan Reyes\"); a GENERATED one names nobody it did not come from",
      v1?.creatorName === "Jordan Reyes" && v1?.creatorUserId === U1 && (v2?.creatorName ?? null) === null, [v1?.creatorName ?? null, v2?.creatorName ?? null])

    const outcome = typeof seam.outcomeStep === "function" ? seam.outcomeStep : null
    const sent = { lifecycle: { stage: "sent" }, engagement: { open_rate: 46.2, click_rate: 7.9 }, attributedResults: null }
    const delivered = { lifecycle: { stage: "delivered" }, engagement: { open_rate: 40 }, attributedResults: null }
    // WORDING MOVED (wave 159 round QZ final capture — the independent scorer: "its open rate and click rate" named two rates and
    // showed neither number). The RULE stands — step 07 says a result came without a delivery receipt — and ONE piece now prints its
    // values; several pieces still name the measures (a rate cannot be added up across pieces), which is the control below.
    check("B6 NEGATIVE (absent at base) — step 07 says where a result came from when no delivery receipt stands behind it (it read \"1 with results\" beside \"0 with a delivery receipt\"), and one piece prints its measured values",
      !!outcome && outcome([sent]).count === 1 && outcome([sent]).unit === "with results · open rate 46.2% · click rate 7.9% (no delivery receipt)"
        && outcome([delivered]).unit === "with results" && outcome([]).count === 0
        && outcome([{ ...sent, engagement: { recipients: 18, delivered: 17, open_rate: 40 } }]).unit === "with results · open rate 40% (no delivery receipt)" && /count: outcome\.count, unit: outcome\.unit/.test(ccc), outcome ? outcome([sent]).unit : absent("outcomeStep"))
    check("B6 CONTROL — across two pieces the step names the measures and the missing receipt, never a summed rate",
      !!outcome && outcome([sent, { ...sent }]).count === 2 && outcome([sent, { ...sent }]).unit === "with results · their open rate and click rate, reported without a delivery receipt", outcome ? outcome([sent, { ...sent }]).unit : absent("outcomeStep"))
    check("B6 NEGATIVE (red at base) — the footer no longer claims results count \"only from real receipts\"", !says(ccc, "Results count only from real receipts") && says(ccc, "Results count only measured outcomes on the record"))
  }

  // ═══ C. WHOSE APPROVAL ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · \"Unresolved\": the studio states the approval rule the doors enforce")
  {
    // the rule, executed: the reach rule admits the piece's own agent before reading anything (owner === viewer)
    const O = await load("lib/auth/agent-work-oversight.ts")
    let own: any = null
    try { own = typeof O?.assertOverseesAgentWork === "function" ? await O.assertOverseesAgentWork({} as any, { userId: "uA", brokerageId: "bB", userType: "agent" }, "uA", "approval item") : null } catch (e) { own = { __err: String(e) } }
    check("C1 POSITIVE CONTROL the approval door's reach rule admits the piece's OWN agent (\"own work\"), the door says agents approve their own items, and C5 names the team lead and brokerage as oversight",
      own?.ok === true && own?.basis === "own work" && /Authority: agents may approve only their own items/.test(raw("app/api/approvals/approve/route.ts"))
        && /the agent approves their own asset \(their team lead and the brokerage may approve as oversight\)/.test(raw("lib/kernel/approval-authority.ts")), own)
    const rule = typeof seam.APPROVAL_RULE_LINE === "string" ? seam.APPROVAL_RULE_LINE : null
    check("C1 NEGATIVE (absent at base) — the decisions card states that rule beside \"N pieces are waiting for your approval\": the piece's own agent, or a team lead or broker over that agent; the first decision counts; a publication policy can reserve a kind for a broker",
      !!rule && /agent who made a piece can approve it/.test(rule) && /team lead or broker over that agent/.test(rule) && /first decision counts/.test(rule) && /publication policy/.test(rule)
        /* PIN MOVED (round QZ pass 11, lane YA — reviewer: two dense paragraphs of rules above the button): the same rule line, still
           beside the count whenever something awaits approval, now waits behind a "Who can approve?" disclosure */
        && /\{awaitingShown > 0 \? <details[^>]*><summary[^>]*>[^]*?Who can approve\?<\/summary><p[^>]*data-ccc-approval-rule="">\{APPROVAL_RULE_LINE\}<\/p><\/details> : null\}/.test(ccc), rule ?? absent("APPROVAL_RULE_LINE"))
    // PIN MOVED (round QZ pass 11, lane YF — owner ruling OI-P7-3: this panel's door now decides a piece by the ONE function the
    // Approvals page asks, so the panel offers Approve to the piece's own agent and a team lead or admin over them, and a seat it
    // refuses reads that function's own reason). The rule held is unchanged: the story never says approval "sits with a broker or
    // admin" beside "waiting for your approval" — and now it does not say the panel's button is a broker's either.
    // PIN MOVED (round QZ pass 11, lane YL — the compliance officer's pointer is true per kind, complianceDecisionPointer): the
    // offer now names the piece's kind first. The rule held is unchanged: the arm's offer is THE ONE function's answer, writing
    // approve_queue.
    check("C2 NEGATIVE (red at base) — the story's blocked line no longer says approval \"sits with a broker or admin\" (beside \"waiting for your approval\"); the panel offers the piece's decision by the one rule both doors ask (decideContentPieceApproval)",
      !says(catalog, "approval sits with a broker or admin (the Command Center door)") && !says(catalog, "approving from this panel is for a broker or admin") && /offerPieceDecision\(CATALOG_PIECE_KIND\[row\.sourceType\], piece, add, blocked, \{ approve: "Approve", approveWriter: "approve_queue"/.test(catalog) && /decideContentPieceApproval\(/.test(catalog))
    // PIN MOVED (round QZ pass 12, lane AA — the panel said "It is in your approval queue — you decide it there" above its own working
    // Approve): the story's line is storyDecision's, one decision with the card's count. The rule held is unchanged and now DRIVEN: a
    // piece in the viewer's own queue says, in its story, that the viewer decides it in Approvals, with the card's Approvals link.
    const sayOf = typeof seam.storyDecision === "function" ? seam.storyDecision : null
    const queued = sayOf ? sayOf({ title: "n1", sourceType: "newsletter_campaigns", sourceId: "n1", lifecycle: { stage: "awaiting_approval" }, actions: [] }, new Set(["n1"])) : null
    check("C2 NEGATIVE (red at base) — a piece in the viewer's own approval queue says so in its story, with the same Approvals link as the card",
      /const said = selected \? storyDecision\(selected, queueIds \?\? null\) : null/.test(ccc) && /data-ccc-story-queue=""/.test(ccc) && /Review it in Approvals/.test(ccc)
        && /in Approvals\.$/.test(queued?.text ?? "") && queued?.link?.href === "/approvals" && queued?.link?.label === "Review it in Approvals", queued)
  }

  console.log(`\n${failed === 0 ? "WAVE159_UC_PASS" : "WAVE159_UC_FAIL"} — ${passed} passed, ${failed} failed${AT_BASE ? " (BASE tree)" : ""}`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_UC_FAIL — the guard itself threw"); process.exit(1) })
