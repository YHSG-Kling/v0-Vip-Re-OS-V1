/**
 * scripts/wave159-zd2-guard.ts — WAVE 159, round Z, lane ZD2: them-first seller, buyer and campaign intelligence; video paths.
 *
 * Gates and punch-list items this proves, each through the PRODUCT's own functions (no product file is patched):
 *   P5  (SECURITY) — a seller's private figures are screened out of clip audio scripts, subtitles, box inserts and the QR-served
 *        plan page (lib/cma/customer-facing-guard.ts findSellerPrivateFigures; the plan page's screen
 *        lib/documents/presentation-deck.ts screenSellerPlanPieces, driven over the in-memory database), and the agent-only
 *        net-sheet appendix carries a provenance block (version, assumptions, dates, variable fees).
 *   RA03 / P18 — two people with different context get a materially different recommended play, artifact, brief and cadence
 *        from the SAME door (lib/intent/moving-moments.ts readinessPlays → recommendReadinessPlay), each with its them-first why;
 *        an opt-out, contradicting words or no evidence at all lead to quiet / watch — no invented intent.
 *   RA08 / P17 — the bundle follow-on is CHOSEN from what just happened (lib/direct-mail/orchestrate-bundle-send.ts
 *        chooseNextBundleItem; the click door orchestrateBundleSend over the in-memory database with a refusing send seam).
 *   Z14 — the deck layout has a 9:16 arrangement whose content ends above the caption band, nothing hidden
 *        (lib/video/cinema-finish.ts deckPortraitFit; the slide dispatch in remotion/ListingPresentationSlide.tsx).
 *   Z15 — the three avatar paths leave DISTINCT receipts, bill the voice once at most, and Settings says where the voice comes
 *        from with no vendor name (lib/did/speech-route.ts speechReceiptPlan / voiceSourceRows; the Twin Studio page).
 *   ADDENDUM (the integrator's follow-up):
 *   P5  — figures written in WORDS, magnitudes ("$420K", "420k", "grand"), ranges, bands ("the low 400s") and hedges are caught
 *        (writtenAmounts); clip staging is DRIVEN (section-render renderSectionsForPresentation, the model a seam) and the chapter
 *        email is DRIVEN through its one pure decision (section-drip touchPrivateFigureHold over composeSectionEmail's output).
 *   RA09 / P16 — two sellers, the same door: chapter ORDER and EMPHASIS chosen from the seller's situation (section-drip
 *        sellerChapterOrder, materializePresentationSections), prep from the PROPERTY and their stated WORRY (seller-upgrades
 *        sellerPrepRecommendations); the buyer consultation keeps its own sequence.
 *   RA10 / P16 — the tour recap plans the buyer's next step and hands off with context and consent (tour-optimizer
 *        planBuyerNextStep / readBuyerJourneyFacts, pushTourRecap DRIVEN): lender = a vendor category, location-scoped, the lead
 *        desk for an unassigned buyer, fair-housing-scanned words.
 *   Z17 (non-video) — one approved artifact → email / text / portal / mail variants carrying the same bytes, the recipient's
 *        permission, the legal lines and door links (artifact-producer artifactChannelVariantsFor, DRIVEN), reached from the
 *        studio shelf through a session-gated door (app/actions/artifact-pdf-actions.ts getArtifactChannelVariantsAction, DRIVEN).
 *   RA08 learning — the bundle follow-on consults the reconciliation ledger's measured outcomes, labelled measured vs inferred.
 *   RA03 learning — the recommended readiness play consults THIS person's measured outcomes of earlier plays on the movement
 *        ledger (movement-signals readMeasuredPlayHistory → moving-moments recommendReadinessPlay), labelled measured vs inferred.
 *
 * SIMULATED: in-memory database, counted seams, no provider, no model, no network (fetch refused). RENDERED evidence for Z14 is the
 * lane report's PNGs, not this guard. TIME: one fixed instant (NOW) handed to every door; nothing is judged against the real clock.
 * RED AT BASE: W159ZD2_ROOT=<pre-round tree> — every NEGATIVE below must fail there.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { mentionsFigure, figureFinderControl } from "./figure-absence"

const ROOT = process.env.W159ZD2_ROOT || process.cwd()
const NOW = new Date("2026-12-10T15:00:00.000Z")
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 600)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
/** Code tokens only: comments stripped, string literals blanked (a tombstone or a fixture is never a call site). */
const code = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? blankStrings(stripComments(readFileSync(p, "utf8"))) : "" }

// ── seams (installed BEFORE any app module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__ZD2 = { mem: null as MemClient | null, net: [] as string[], ai: "", model: 0 }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__ZD2.mem }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__ZD2.mem }",
  "@/lib/ai/generate": "export async function generateAIText(){ globalThis.__ZD2.model++; return { text: globalThis.__ZD2.ai } }",
  "@/lib/ai/models": "export const generateTextRouted = async () => { globalThis.__ZD2.net.push('ai'); return { text: '' } }; export const generateText = async () => { globalThis.__ZD2.net.push('ai'); return { text: '' } }",
}
// The SESSION, for the studio DOOR only (it reads the tenant and the person from here, never from its body; unset → no one is signed
// in). Scoped to imports made BY that door file, so every library path the proof drives keeps its own real session helpers.
const SESSION_DOOR = "/app/actions/artifact-pdf-actions.ts"
const SESSION_STUBS: Record<string, string> = {
  "@/lib/platform/acting-context": "export async function resolveWriteContext(){ return globalThis.__ZD2.wc ?? { ok: false, error: 'Unauthorized' } }",
  "@/lib/identity/get-agent-context": "export async function getAgentContext(){ return globalThis.__ZD2.ctx ?? { isAuthenticated: false } }",
}
for (const k of Object.keys(process.env)) if (/ELEVENLABS|D_ID|DID_API|SIMLI|OPENAI|ANTHROPIC|AI_GATEWAY|TWILIO|SENDGRID|RESEND|LOB_/i.test(k)) delete process.env[k]
globalThis.fetch = (async (url: unknown) => { G.__ZD2.net.push(`fetch:${String(url).slice(0, 60)}`); throw new Error("network refused by the proof") }) as typeof fetch
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: `data:text/javascript,${encodeURIComponent(BY_SPEC[spec])}`, shortCircuit: true }
    if (SESSION_STUBS[spec] !== undefined && String(ctx?.parentURL ?? "").includes(SESSION_DOOR)) return { url: `data:text/javascript,${encodeURIComponent(SESSION_STUBS[spec])}`, shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? (aliased.endsWith(".tsx") ? next(pathToFileURL(aliased).href, ctx) : { url: pathToFileURL(aliased).href, shortCircuit: true }) : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async <T,>(fn: () => Promise<T>): Promise<T> => { const s = [console.warn, console.error]; console.warn = () => {}; console.error = () => {}; try { return await fn() } finally { [console.warn, console.error] = s } }
const fn = (m: any, k: string) => typeof m?.[k] === "function"

// ── ids and the seller's PRIVATE figures (never in any consumer surface) ──────────────────────────────────────────────────
const id = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000159d2d`
const B1 = id("b", 1), B2 = id("b", 2), PRES = id("d", 1)
const LOW = 410_000, MID = 432_500, HIGH = 455_000, PROCEEDS = 398_750, PAYOFF = 210_000
const NET = [{ pricePoint: "target", listPrice: MID, estimatedSellerProceeds: PROCEEDS, estimatedClosingCosts: 33_750, mortgagePayoff: PAYOFF, version: "158F" }]
const PRES_ROW = { id: PRES, brokerage_id: B1, cma_low_value: LOW, cma_mid_value: MID, cma_high_value: HIGH, net_sheet: NET, state: "FL", built_at: "2026-12-01T12:00:00.000Z", created_at: "2026-12-01T12:00:00.000Z", property_data: { county: "Okaloosa" } }
const VENDOR_RE = /\b(d-?id|elevenlabs|eleven\s*labs|simli|heygen)\b/i

async function main() {
  console.log(`wave159-zd2 guard — root ${ROOT}`)

  // ═══ P5 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("P5 · the private-figure screen reaches clip audio scripts, subtitles, inserts and the QR page")
  check("P5 POSITIVE CONTROL · the figure-absence finder still sees a planted figure (scripts/figure-absence.ts)", figureFinderControl())
  let cfg: any = null
  try { cfg = await load("lib/cma/customer-facing-guard.ts") } catch (e) { check("P5 · the customer-facing guard loads", false, String(e)) }
  const hasScan = fn(cfg, "sellerPrivateFiguresOf") && fn(cfg, "findSellerPrivateFigures")
  check("P5 NEGATIVE · the screen exists (sellerPrivateFiguresOf + findSellerPrivateFigures — absent at base, where a planted figure reached every one of these surfaces)", hasScan)
  if (hasScan) {
    const figs = cfg.sellerPrivateFiguresOf(PRES_ROW) as Array<{ label: string; value: number }>
    const vals = new Set(figs.map((f) => Math.round(f.value)))
    check("P5 · the screen knows THIS seller's figures by value (estimate range, proceeds, payoff, list price)", [LOW, MID, HIGH, PROCEEDS, PAYOFF].every((v) => vals.has(v)), figs)
    const planted: Array<[string, string]> = [
      ["a clip audio script (narration)", "Walking through your pricing, we think about $433K is where buyers will meet you."],
      ["a subtitle cue", "your estimated proceeds of 398,750 after costs"],
      ["a box insert page", JSON.stringify({ title: "Your plan", pages: [{ body: "Mortgage payoff on file: 210 thousand" }] })],
      ["a QR-served plan section", "We start the conversation at 432.5k — see you Tuesday."],
    ]
    for (const [where, text] of planted) {
      const hits = cfg.findSellerPrivateFigures(text, figs) as string[]
      check(`P5 NEGATIVE · a figure planted in ${where} is caught — and the hit names a label, never the amount`, hits.length > 0 && hits.every((h) => !/\d{3}/.test(h)), hits)
    }
    const clean = ["Built in 2026, 3 beds, 1,800 sq ft — homes like yours sold in about 24 days.", "Scan https://app.example.test/p/432500/plan to see your plan.", "Your price is set together, in person."]
    const cleanHits = clean.flatMap((t) => cfg.findSellerPrivateFigures(t, figs) as string[])
    check("P5 POSITIVE · clean copy (a year, square feet, days on market, a link with digits) is NOT withheld", cleanHits.length === 0, cleanHits)
  }

  section("P5 · figures written in WORDS, magnitudes, ranges, bands and hedges are caught; ordinary numbers are not")
  if (hasScan) {
    const f420 = cfg.sellerPrivateFiguresOf({ ...PRES_ROW, cma_mid_value: 420_000, net_sheet: [] }) as Array<{ label: string; value: number }>
    const hit420 = (t: string) => (cfg.findSellerPrivateFigures(t, f420) as string[]).includes("the value estimate")
    const written: Array<[string, string]> = [
      ["spelled out", "We think buyers will land around four hundred twenty thousand."],
      ["spelled out with 'and' and dollars", "Four Hundred and Twenty Thousand Dollars is where homes like yours close."],
      ["$420K", "Homes like yours are trading near $420K."],
      ["420k", "the estimate sits at 420k"],
      ["grand", "call it 420 grand"],
      ["a fraction of a million", "roughly 0.42 million"],
      ["a written range", "between four hundred ten and four hundred twenty thousand"],
      ["a digit range sharing one magnitude", "a $410-420K window"],
      ["a band", "it should sell in the low 400s"],
    ]
    for (const [form, text] of written) check(`P5 NEGATIVE · a figure written as ${form} is caught (base read digits only)`, hit420(text), cfg.findSellerPrivateFigures(text, f420))
    const ordinary = ["Built in 1998 — 3 beds, 2 baths, 2,140 square feet; homes nearby sold in 21 days.", "Four bedrooms and twenty minutes to the beach.", "420 Gulf Breeze Way, Unit 420, built 2019", "Popular since the 1990s; one of four hundred homes in the neighborhood.", "Scan https://app.example.test/p/420000/plan"]
    const wrong = ordinary.flatMap((t) => cfg.findSellerPrivateFigures(t, f420) as string[])
    check("P5 POSITIVE · years, rooms, square feet, days, an address number, a decade, a count of homes and a link are NOT withheld", wrong.length === 0, wrong)
    check("P5 POSITIVE · a different amount in words is not this seller's figure (no false hold)", (cfg.findSellerPrivateFigures("about three hundred ten thousand", f420) as string[]).length === 0)
  }

  section("P5 · clip staging, DRIVEN (section-render renderSectionsForPresentation over the in-memory database; the model is a seam)")
  let srm: any = null
  try { srm = await quiet(() => load("lib/listing-presentation/section-render.ts")) } catch (e) { check("P5 · section-render loads", false, String(e)) }
  if (fn(srm, "renderSectionsForPresentation")) {
    const AUc = id("a", 9)
    const seed = (refuse: Record<string, string> = {}) => memSupabase({
      listing_presentations: [{ id: PRES, brokerage_id: B1, agent_user_id: AUc, property_address: "12 Gulf Breeze Way, Navarre, FL", contact_id: null, presentation_type: "listing", cma_low_value: LOW, cma_mid_value: MID, cma_high_value: HIGH, net_sheet: NET }],
      users: [{ id: AUc, first_name: "Avery", last_name: "Stone", presentation_take: null }],
      brokerages: [{ id: B1, name: "Harbor & Pine Realty" }],
      presentation_sections: [{ id: id("5", 9), presentation_id: PRES, brokerage_id: B1, section_key: "marketing", title: "How We Sell Your Home", render_id: null, section_order: 1 }],
      remotion_composition_renders: [],
      prohibited_phrases: [{ id: "pp1", phrase: "perfect for families", phrase_pattern: null, category: "familial_status", severity: "hard", suggested_alternative: "a home with room to grow", is_active: true, brokerage_id: null }],
    }, { uuidIds: true, stampCreatedAt: true, refuse })
    const stage = async (narration: string, mem = seed()) => { G.__ZD2.ai = narration; G.__ZD2.mem = mem; const r: any = await quiet(() => srm.renderSectionsForPresentation(PRES, mem)); return { r, mem, staged: (mem.tables.remotion_composition_renders ?? []).length } }
    const clean = await stage("I'll walk you through how buyers in your area find homes like yours, and we'll talk it through when we meet next week.")
    check("P5 POSITIVE · clean narration is staged as a clip (one render queued, nothing refused)", clean.r.rendered === 1 && clean.r.refused === 0 && clean.staged === 1, { r: clean.r, staged: clean.staged })
    const words = await stage("Homes like yours are landing around four hundred thirty-two thousand five hundred, and I'll show you why when we meet next week.")
    check("P5 NEGATIVE · narration that SPEAKS the value estimate in words is refused — no clip staged (staged at base)", words.r.rendered === 0 && words.r.refused === 1 && words.staged === 0, { r: words.r, staged: words.staged, spoken: (words.mem.tables.remotion_composition_renders ?? []).map((x: any) => String(x.input_props?.narrationScript ?? x.props?.narrationScript ?? "").slice(0, 160)), model: G.__ZD2.model })
    check("P5 · the refusal names the figure and where, never the amount", words.r.refusals.length === 1 && /value estimate/.test(words.r.refusals[0]) && !/\d{3}|four hundred/i.test(words.r.refusals[0]), words.r.refusals)
    const ranged = await stage("We'd expect offers somewhere between four hundred ten and four hundred fifty-five thousand, and I'll show you why when we meet next week.")
    check("P5 NEGATIVE · narration carrying the estimate RANGE in words is refused", ranged.r.refused === 1 && ranged.staged === 0, ranged.r)
    const dollars = await stage("We'd expect offers somewhere from $410K to $455K, and I'll show you why when we meet next week.")
    const spoken = JSON.stringify(dollars.mem.tables.remotion_composition_renders ?? [])
    check("P5 · a dollar range the narration scrub replaces is staged only WITHOUT the figure — and without a stray magnitude ('the right priceK')", dollars.staged <= 1 && hasScan && (cfg.findSellerPrivateFigures(spoken, cfg.sellerPrivateFiguresOf(PRES_ROW)) as string[]).length === 0 && !/price\s?k\b/i.test(spoken), spoken)
    const unreadable = await stage("I'll walk you through it when we meet.", seed({ listing_presentations: "permission denied" }))
    check("P5 NEGATIVE · an unreadable presentation FAILS CLOSED (refused, nothing staged — the screen cannot run without the figures)", unreadable.r.refused === 1 && unreadable.staged === 0 && /could not be read/.test(unreadable.r.refusals[0] ?? ""), unreadable.r)
    const noSections = await stage("I'll walk you through it when we meet.", seed({ presentation_sections: "permission denied" }))
    check("P5 NEGATIVE · an unreadable section list is a named refusal, not { rendered: 0, refused: 0 } (it read as 'nothing to do')", noSections.r.refused === 1 && /sections could not be read/.test(noSections.r.refusals[0] ?? ""), noSections.r)
  } else check("P5 · section-render exports renderSectionsForPresentation", false)

  section("P5 · the chapter email, DRIVEN (composeSectionEmail → touchPrivateFigureHold, the one decision sendSectionEmail obeys)")
  let sdm: any = null
  try { sdm = await quiet(() => load("lib/listing-presentation/section-drip.ts")) } catch (e) { check("P5 · section-drip loads", false, String(e)) }
  if (!fn(sdm, "touchPrivateFigureHold")) check("P5 NEGATIVE · the chapter touch's hold is a pure decision a proof can drive (absent at base: inline in an unexported sender)", false)
  else if (hasScan) {
    const figs = cfg.sellerPrivateFiguresOf(PRES_ROW)
    const email = (transcript: string | null, sectionTitle = "How We Sell Your Home") => sdm.composeSectionEmail({ agentName: "Avery Stone", brokerageName: "Harbor & Pine Realty", propertyAddress: "12 Gulf Breeze Way, Navarre, FL", sectionTitle, step: 2, totalSteps: 5, portalUrl: "https://app.example.test/portal/plan", reel: { videoUrl: "https://media.example.test/r.mp4", thumbnailUrl: "https://media.example.test/r.jpg" }, transcript })
    const cleanT = "Here is how buyers near you find homes like yours, and what we do in the first week."
    const okHold = sdm.touchPrivateFigureHold({ email: email(cleanT), transcript: cleanT, screen: ["How buyers find homes like yours"] }, figs)
    check("P5 POSITIVE · a clean chapter touch is not held (null)", okHold === null, okHold)
    const wordsT = "Homes like yours are landing around four hundred thirty-two thousand five hundred right now."
    const composed = email(wordsT)
    check("P5 · the composer's digit redaction does NOT see a figure in words (why the value screen is needed)", /four hundred thirty-two thousand/i.test(composed.text), composed.text.slice(0, 200))
    const h1 = sdm.touchPrivateFigureHold({ email: composed, transcript: wordsT, screen: null }, figs)
    check("P5 NEGATIVE · a figure SPOKEN in the clip's words holds the touch — nothing is sent", typeof h1 === "string" && /^held/.test(h1) && /value estimate/.test(h1) && /clip audio script/.test(h1), h1)
    const h2 = sdm.touchPrivateFigureHold({ email: email(cleanT), transcript: cleanT, screen: ["Your take-home: about 399 thousand"] }, figs)
    check("P5 NEGATIVE · a figure burned into the clip's subtitles holds the touch (proceeds, hedged, magnitude word)", typeof h2 === "string" && /estimated proceeds/.test(h2) && /clip subtitles/.test(h2), h2)
    check("P5 · the hold reason carries no amount", [h1, h2].every((h) => typeof h === "string" && !/\d{3}|four hundred/i.test(h.replace(/held — /, ""))))
  }
  check("P5 · sendSectionEmail obeys the one decision (stripped source: it calls touchPrivateFigureHold and returns before sending)", /touchPrivateFigureHold\s*\(\s*\{\s*email\s*,\s*transcript\s*:\s*tr\.text/.test(code("lib/listing-presentation/section-drip.ts")) && /if\s*\(\s*held\s*\)\s*return\s*\{\s*ok\s*:\s*false/.test(code("lib/listing-presentation/section-drip.ts")))

  section("P5 · the QR-served plan page's screen (presentation-deck screenSellerPlanPieces) over the in-memory database")
  let deck: any = null
  try { deck = await quiet(() => load("lib/documents/presentation-deck.ts")) } catch (e) { check("P5 · the deck module loads", false, String(e)) }
  if (!fn(deck, "screenSellerPlanPieces")) check("P5 NEGATIVE · the plan page has a figure screen (absent at base: the page served section bodies unscreened)", false)
  else {
    const mem = memSupabase({ listing_presentations: [{ ...PRES_ROW }] })
    const pieces = [
      { key: "intro", texts: ["A plan built around your move", "Walked through with you, in person."] },
      { key: "pricing", texts: ["Your market", null, "We'd list at $432,500 and expect 398,750 back."] },
    ]
    const r = await deck.screenSellerPlanPieces(mem, { brokerageId: B1, presentationId: PRES, pieces })
    check("P5 NEGATIVE · a planted figure in a plan section is WITHHELD; the clean section is served", r.ok === true && r.withheld.has("pricing") && !r.withheld.has("intro"), r.ok ? [...r.withheld.entries()] : r)
    check("P5 · what the screen returns carries no figure (labels only)", r.ok === true && ![MID, PROCEEDS].some((v) => mentionsFigure(JSON.stringify([...r.withheld.entries()]), String(v)) || mentionsFigure(JSON.stringify([...r.withheld.entries()]), v.toLocaleString("en-US"))))
    const other = await deck.screenSellerPlanPieces(mem, { brokerageId: B2, presentationId: PRES, pieces })
    check("P5 NEGATIVE · another tenant's request finds nothing to screen against → refused (tenant-pinned)", other.ok === false, other)
    const refused = await deck.screenSellerPlanPieces(memSupabase({ listing_presentations: [{ ...PRES_ROW }] }, { refuse: { listing_presentations: "permission denied" } }), { brokerageId: B1, presentationId: PRES, pieces })
    check("P5 NEGATIVE · an unreadable plan FAILS CLOSED (ok:false — the page serves the hold notice)", refused.ok === false && /could not be read/.test(refused.reason ?? ""), refused)
  }

  section("P5 · every consumer surface calls the screen (stripped source; a tombstone is not a call site)")
  const CALL = /findSellerPrivateFigures\s*\(/
  check("P5 POSITIVE CONTROL · the call finder sees a call and refuses a mention", CALL.test("x = findSellerPrivateFigures(t, f)") && !CALL.test(blankStrings(stripComments("// findSellerPrivateFigures( in a comment\nconst s = \"findSellerPrivateFigures(\"")).replace(/\s+/g, "")))
  const render = code("lib/listing-presentation/section-render.ts")
  check("P5 NEGATIVE · clip staging screens the audio script AND the subtitles before a clip is staged (section-render)", CALL.test(render) && /narration/.test(render) && /captions?/.test(render) && /sellerPrivateFiguresOf\s*\(/.test(render))
  const drip = code("lib/listing-presentation/section-drip.ts")
  check("P5 NEGATIVE · a chapter touch screens its clip transcript and on-screen words before it is sent (section-drip)", CALL.test(drip) && /\.screen\b/.test(drip))
  check("P5 NEGATIVE · a printed box insert is screened before it is printed (box-kit-pieces)", CALL.test(code("lib/listing-presentation/box-kit-pieces.ts")))
  const page = code("app/portal/listing-plan/[id]/page.tsx")
  check("P5 NEGATIVE · the QR-served plan page screens its sections and fails closed when the screen cannot run", /screenSellerPlanPieces\s*\(/.test(page) && /!\s*screened\.ok|screened\.ok\s*===\s*false/.test(page))

  section("P5 · the agent-only net-sheet appendix carries its provenance (version, assumptions, dates, variable fees)")
  if (!fn(deck, "netSheetProvenanceFor")) check("P5 NEGATIVE · a provenance block exists for the net-sheet appendix (absent at base)", false)
  else {
    const pv = await quiet(() => deck.netSheetProvenanceFor(PRES_ROW)) as { heading: string; lines: string[] }
    const has = (re: RegExp) => pv.lines.some((l) => re.test(l))
    check("P5 NEGATIVE · the provenance names its version, assumptions, dates and variable fees", /how these figures were made/i.test(pv.heading) && has(/^Version: /) && has(/^Assumption — /) && has(/^Date — /) && has(/^Variable fee — /), pv)
    const none = await quiet(() => deck.netSheetProvenanceFor({ ...PRES_ROW, net_sheet: [] })) as { heading: string; lines: string[] }
    check("P5 POSITIVE · with no net sheet the block says so honestly (no invented figures)", /No net sheet is stored/.test(none.lines[0] ?? ""), none)
  }
  const deckSrc = code("lib/documents/presentation-deck.ts")
  check("P5 · the staff appendix and the agent's meeting deck both carry it (stripped source)", /provenance\s*:\s*await\s+netSheetProvenanceFor\s*\(/.test(deckSrc) && /pv\.heading/.test(deckSrc) && /pv\.lines/.test(deckSrc))

  // ═══ RA03 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("RA03 · two people, the SAME door (readinessPlays) — a different play, artifact, brief and cadence, each with its why")
  let mm: any = null, od: any = null
  try { mm = await load("lib/intent/moving-moments.ts"); od = await load("lib/intent/opportunity-discovery.ts") } catch (e) { check("RA03 · the intent modules load", false, String(e)) }
  if (mm && od) {
    let seq = 0
    const obs = (sourceKey: string, relevance: string, confidence: string) => ({ id: `o${++seq}`, sourceKey, relevance, confidence, identity: "record_key", observedAt: new Date(NOW.getTime() - 3 * 86_400_000).toISOString(), outreach: "consent_gated", rights: "first_party" })
    const run = (facts: Record<string, unknown>, o: any[] = [obs("fp_inbound_stated", "relocation", "reported")], measured: Record<string, { landed: number; unanswered: number }> | null = null) => {
      const reading = od.readOpportunities(o, { now: NOW })
      const menu = od.opportunityMenu(reading, { personIdentified: true, outreachPermitted: true, autonomy: "autonomous", paidResearchAffordable: null })
      const moment = mm.buildMovingMoment(reading, o, { subjectIsPerson: true, consent: { checked: true, allowed: true }, ...facts }, { now: NOW })
      return mm.readinessPlays(moment, menu, reading, { persona: (facts as any).persona ?? null, measured })
    }
    const SELLER = { statedTimeline: { value: "1-3", basis: "person_stated", at: NOW.toISOString() }, statedSide: "seller", tenure: "owner", equity: "positive", persona: { value: "downsize", basis: "person_stated" } }
    const BUYER = { statedTimeline: { value: "6-12_months", basis: "person_stated", at: NOW.toISOString() }, statedSide: "buyer", tenure: "renter", financing: "none", persona: { value: "first_time", basis: "staff_entered" } }
    const a = run(SELLER), b = run(BUYER)
    const ra = a?.recommended, rb = b?.recommended
    check("RA03 NEGATIVE · the door recommends ONE play with an artifact, brief, cadence and why (absent at base: a fixed menu, no recommendation)", !!ra && !!rb && typeof ra.play === "string" && Array.isArray(ra.why))
    if (ra && rb) {
      check("RA03 POSITIVE · the downsizing seller (1-3) and the first-time buyer (6-12) get materially different help", ra.artifact !== rb.artifact && ra.brief !== rb.brief && ra.cadence !== rb.cadence, { seller: [ra.play, ra.artifact, ra.cadence], buyer: [rb.play, rb.artifact, rb.cadence] })
      check("RA03 POSITIVE · the seller's why is them-first: their timing (1-3 months) and their situation (right-sizing)", ra.why.some((w: string) => /1-3 months/.test(w)) && ra.why.some((w: string) => /downsize/.test(w)) && /right-siz/i.test(ra.artifact ?? ""), ra.why)
      check("RA03 POSITIVE · the buyer's why is them-first: their timing (6-12 months) and their first purchase", rb.why.some((w: string) => /6-12 months/.test(w)) && rb.why.some((w: string) => /first time/.test(w)) && /first-home/i.test(rb.artifact ?? ""), rb.why)
      check("RA03 POSITIVE · the near seller is invited to a conversation; the far buyer is educated, not pushed", ra.play === "invite" && rb.play !== "invite", [ra.play, rb.play])
      const words = JSON.stringify([ra, rb])
      check("RA03 · timing is spoken in buckets (1-3 / 3-6 / 6-12), never 30/60/90, and no dollar figure is in any brief", !/\b30\s*\/\s*60\s*\/\s*90\b|\b(30|60|90)[- ]day/i.test(words) && !/\$\s*\d/.test(words))
    }
    const optedOut = run({ ...SELLER, negative: [{ key: "opted_out", basis: "person_stated", at: NOW.toISOString() }] })?.recommended
    check("RA03 NEGATIVE · an opt-out leads to doing nothing (stay_quiet, no artifact), with the reason", optedOut?.play === "stay_quiet" && optedOut?.artifact === null && /opted out/i.test(optedOut?.why?.[0] ?? ""), optedOut)
    const stayingPut = run({ ...SELLER, negative: [{ key: "staying_put", basis: "person_stated", at: NOW.toISOString() }] })?.recommended
    check("RA03 NEGATIVE · their own contradicting words (staying put) lead to watching, not outreach", stayingPut?.play === "watch" && stayingPut?.artifact === null, stayingPut)
    const nothing = run({}, [])?.recommended
    check("RA03 NEGATIVE · no evidence at all → nothing is sent; no intent is invented", !!nothing && ["stay_quiet", "watch"].includes(nothing.play) && nothing.artifact === null, nothing)

    // ── RA03 LEARNING: the SAME person in the SAME context, a DIFFERENT measured history → a different play (measured vs inferred)
    section("RA03 learning · the next play consults THIS person's measured outcomes of earlier plays (movement ledger), labelled measured vs inferred")
    const opts = (a?.options ?? []) as Array<{ play: string; status: string }>
    const alt = opts.find((o) => o.status !== "not_eligible" && ["explain", "match", "clarify"].includes(o.play))?.play ?? null
    check("RA03 learning POSITIVE CONTROL · the seller has another eligible outward play besides the invitation (else the contrast proves nothing)", ra?.play === "invite" && !!alt, { chosen: ra?.play, eligible: opts.filter((o) => o.status !== "not_eligible").map((o) => o.play) })
    const unanswered = alt ? run(SELLER, undefined, { invite: { landed: 0, unanswered: 2 }, [alt]: { landed: 1, unanswered: 0 } })?.recommended : null
    check("RA03 learning NEGATIVE · same seller, same context: invitations went unanswered twice and another play landed → that play this time (red at base and before: no measured history was read)", !!unanswered && unanswered.play === alt && unanswered.play !== ra?.play && unanswered.evidence?.basis === "measured" && unanswered.fellBackFrom?.play === "invite", unanswered && { play: unanswered.play, evidence: unanswered.evidence, fell: unanswered.fellBackFrom })
    check("RA03 learning · the why says what was measured WITH THEM, them-first, with no record id", !!unanswered?.why?.some((w: string) => /What we measured with them/.test(w)) && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(JSON.stringify(unanswered ?? {})), unanswered?.why)
    const landedBefore = run(SELLER, undefined, { invite: { landed: 1, unanswered: 1 } })?.recommended
    check("RA03 learning POSITIVE · an invitation that landed with them before keeps the invitation — labelled measured", landedBefore?.play === "invite" && landedBefore?.evidence?.basis === "measured", landedBefore && { play: landedBefore.play, evidence: landedBefore.evidence })
    check("RA03 learning POSITIVE · nothing measured → the context's choice, labelled INFERRED (never dressed as measured)", ra?.play === "invite" && ra?.evidence?.basis === "inferred", ra?.evidence)
    const once = alt ? run(SELLER, undefined, { invite: { landed: 0, unanswered: 1 }, [alt]: { landed: 1, unanswered: 0 } })?.recommended : null
    check("RA03 learning NEGATIVE · ONE unanswered invitation is not a pattern — the invitation stays", once?.play === "invite", once && { play: once.play, evidence: once.evidence })
    const quietStill = alt ? run({ ...SELLER, negative: [{ key: "opted_out", basis: "person_stated", at: NOW.toISOString() }] }, undefined, { [alt]: { landed: 3, unanswered: 0 } })?.recommended : null
    check("RA03 learning NEGATIVE · a measured history never overrides an opt-out (doing nothing stays the answer)", quietStill?.play === "stay_quiet" && quietStill?.artifact === null, quietStill && { play: quietStill.play })
    // THE READER over the movement ledger (lib/intent/movement-signals.ts readMeasuredPlayHistory), driven over the in-memory database.
    let msg: any = null
    try { msg = await quiet(() => load("lib/intent/movement-signals.ts")) } catch (e) { check("RA03 learning · the movement module loads", false, String(e)) }
    if (!fn(msg, "readMeasuredPlayHistory")) check("RA03 learning NEGATIVE · the movement ledger's measured play outcomes have a reader (absent at base)", false)
    else {
      const C3 = id("c", 3), C4 = id("c", 4)
      const row = (n: number, o: Record<string, unknown>) => ({ id: id("6", n), brokerage_id: B1, contact_id: C3, outcome: "no_change", moment: { recommended: { play: "invite" } }, ...o })
      const ledger = (refuse: Record<string, string> = {}) => memSupabase({ movement_signals: [
        row(1, {}), row(2, {}), row(3, { outcome: "engaged", moment: { recommended: { play: "explain" } } }),
        row(4, { outcome: null }), row(5, { outcome: "declined" }), row(6, { contact_id: C4, outcome: "engaged" }), row(7, { brokerage_id: B2, outcome: "engaged" }),
        row(8, { outcome: "appointment", moment: { recommended: { play: "stay_quiet" } } }),
      ] }, { refuse })
      const h = await msg.readMeasuredPlayHistory(ledger(), B1, C3)
      check("RA03 learning · THE READER: this person's closed rows only — two unanswered invitations, one explanation that landed; open rows, a decline, quiet plays, another contact and another workspace are not counted", h.ok === true && h.history.invite?.unanswered === 2 && h.history.invite?.landed === 0 && h.history.explain?.landed === 1 && h.closed === 3 && !h.history.stay_quiet, h)
      const hErr = await msg.readMeasuredPlayHistory(ledger({ movement_signals: "permission denied" }), B1, C3)
      check("RA03 learning NEGATIVE · an unreadable ledger returns the error — never an empty history that reads as checked", hErr.ok === false && /permission denied/.test(hErr.error ?? ""), hErr)
      const fed = h.ok ? run(SELLER, undefined, h.history)?.recommended : null
      check("RA03 learning · fed from the ledger, the measured history moves the play (or keeps it, labelled) exactly as the pure rule says", !!fed && fed.evidence?.basis === "measured" && (alt === "explain" ? fed.play === "explain" : fed.play === "invite"), fed && { play: fed.play, evidence: fed.evidence })
    }
  }
  const arb = code("lib/ai-isa/followup-arbiter.ts")
  check("RA03 · the arbiter's writer brief prefers the recommended play when it rides the chosen mode (stripped source)", /recommended/.test(arb) && /writerBrief/.test(arb) && /recOpt/.test(arb))

  // ═══ RA08 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("RA08 · the bundle follow-on is chosen from what just happened (orchestrate-bundle-send chooseNextBundleItem)")
  let obs2: any = null
  try { obs2 = await quiet(() => load("lib/direct-mail/orchestrate-bundle-send.ts")) } catch (e) { check("RA08 · the bundle module loads", false, String(e)) }
  if (!fn(obs2, "chooseNextBundleItem")) check("RA08 NEGATIVE · a follow-on CHOOSER exists (absent at base: always the next item by order)", false)
  else {
    const it = (i: number, channel: string) => ({ id: id("9", i), channel, preset_id: id("8", i), order_index: i, send_after_minutes: 0 })
    const items = [it(0, "email"), it(1, "email"), it(2, "sms"), it(3, "direct_mail_postcard")]
    const origin = { itemId: items[0].id, orderIndex: 0 }
    const refused = obs2.chooseNextBundleItem(items, origin, { kind: "refused", channel: "email", why: "the recipient unsubscribed" })
    check("RA08 NEGATIVE · after an email REFUSAL (unsubscribed) the next touch goes by text message, the closed email piece passed over with its why", refused.next?.channel === "sms" && refused.choice.skipped.length === 1 && refused.choice.skipped[0].channel === "email" && /closed/.test(refused.choice.skipped[0].why) && /text message/.test(refused.choice.because), refused.choice)
    const failedC = obs2.chooseNextBundleItem([it(0, "email"), it(1, "email"), it(2, "direct_mail_letter")], origin, { kind: "failed", channel: "email", why: "provider timeout" })
    check("RA08 NEGATIVE · after a provider FAILURE the next touch goes on another channel (mail), not the failing one", failedC.next?.channel === "direct_mail_letter" && /instead of repeating/.test(failedC.choice.because), failedC.choice)
    const onlyEmail = obs2.chooseNextBundleItem([it(0, "email"), it(1, "email")], origin, { kind: "failed", channel: "email", why: "provider timeout" })
    check("RA08 POSITIVE · a failure with no other channel falls back to the author's order — and says why", onlyEmail.next?.id === id("9", 1) && /no other channel/.test(onlyEmail.choice.because), onlyEmail.choice)
    const closed = obs2.chooseNextBundleItem([it(0, "sms"), it(1, "sms")], { itemId: id("9", 0), orderIndex: 0 }, { kind: "refused", channel: "sms", why: "no consent" })
    check("RA08 NEGATIVE · a refusal with only the closed channel left stops the chain rather than knock on a closed door", closed.next === null && closed.choice.skipped.length === 1 && /closed door/.test(closed.choice.because), closed.choice)
    const sent = obs2.chooseNextBundleItem(items, origin, { kind: "sent", channel: "email" })
    check("RA08 POSITIVE · after a send the author's order stands (no piece passed over), the timing left to the arbiter", sent.next?.id === items[1].id && sent.choice.skipped.length === 0 && /arbiter decides/.test(sent.choice.because), sent.choice)
  }
  if (fn(obs2, "orchestrateBundleSend")) {
    const C = id("1", 1), AG = id("e", 1), AU = id("a", 1), BUNDLE = id("5", 1)
    const mem = memSupabase({
      brokerages: [{ id: B1 }], users: [{ id: AU, brokerage_id: B1, status: "active", deleted_at: null }],
      contacts: [{ id: C, brokerage_id: B1, first_name: "Dana", last_name: "Rivera", email: "dana.rivera@example.test", phone: "+18505550101", deleted_at: null, agent_id: AG }],
      campaign_bundles: [{ id: BUNDLE, brokerage_id: B1, name: "Seller welcome", is_active: true, scope_type: "brokerage", scope_id: B1 }],
      campaign_bundle_items: [0, 1, 2].map((i) => ({ id: id("7", i), bundle_id: BUNDLE, brokerage_id: B1, channel: i < 2 ? "email" : "sms", preset_id: id("6", i), order_index: i, send_after_minutes: 0 })),
      campaign_bundle_dispatches: [], orchestrator_tasks: [],
    }, { uuidIds: true, stampCreatedAt: true, unique: { orchestrator_tasks: [["payload->>idempotency_key"]] } })
    G.__ZD2.mem = mem
    const sends: string[] = []
    const seam = async (_s: unknown, item: { channel: string; preset_id: string | null }) => { sends.push(item.channel); return { channel: item.channel, preset_id: item.preset_id, success: false, error: "the recipient unsubscribed from email" } }
    const r = await quiet(() => obs2.orchestrateBundleSend({ brokerageId: B1, bundleId: BUNDLE, contactId: C, agentId: AG, agentUserId: AU, userId: AU, recipientName: "Dana Rivera", mailingAddress: "", city: "", state: "", zip: "", recipientFirstName: "Dana", recipientLastName: "Rivera", recipientEmail: "dana.rivera@example.test", recipientPhone: "+18505550101", qrScanUrl: null, systemSource: "crm_contact_bundle_send" }, { client: mem as never, dispatchItem: seam as never, now: () => NOW }))
    const tasks = (mem.tables.orchestrator_tasks ?? []) as Array<{ status: string; payload: any; last_error: string | null }>
    const pending = tasks.filter((t) => t.status === "pending")
    const passedOver = tasks.filter((t) => t.status === "cancelled" && t.payload?.outcome?.chain === "passed over")
    check("RA08 NEGATIVE · the click door: an email refused for an unsubscribe queues the TEXT piece next, never the second email", (r as any)?.followOn?.channel === "sms" && pending.length === 1 && pending[0].payload?.item?.channel === "sms", { followOn: (r as any)?.followOn, tasks: tasks.map((t) => [t.status, t.payload?.item?.channel]) })
    check("RA08 · the chosen piece carries its decision record (picked, passed over, because) — the receipt a person reads", !!pending[0]?.payload?.choice?.because && pending[0].payload.choice.skipped?.length === 1)
    check("RA08 · the passed-over email leaves its own visible record (cancelled, with its why) — never a silent gap", passedOver.length === 1 && /closed/.test(passedOver[0].last_error ?? ""), passedOver.map((t) => t.last_error))
    check("RA08 · exactly ONE send was attempted on the click (the refused email); nothing else went out", sends.length === 1 && sends[0] === "email", sends)
  }
  section("RA08 · LEARNING — the follow-on consults MEASURED first-party outcomes (the reconciliation ledger), labelled measured vs inferred")
  if (fn(obs2, "chooseNextBundleItem")) {
    const it = (i: number, channel: string) => ({ id: id("9", 40 + i), channel, preset_id: id("8", 40 + i), order_index: i, send_after_minutes: 0 })
    const items = [it(0, "email"), it(1, "sms"), it(2, "direct_mail_postcard")]
    const origin = { itemId: items[0].id, orderIndex: 0 }
    const sent = { kind: "sent", channel: "email" }
    const histA = { sms: { confirmed: 0, contradicted: 2 }, mail: { confirmed: 1, contradicted: 0 } }
    const histB = { sms: { confirmed: 3, contradicted: 0 } }
    const A = obs2.chooseNextBundleItem(items, origin, sent, histA), Bm = obs2.chooseNextBundleItem(items, origin, sent, histB)
    check("RA08 NEGATIVE · CONTRAST — same bundle, same send, DIFFERENT measured history → a different follow-on (text never arrives for A → mail; text reaches B → text) — identical at base", A.next?.channel === "direct_mail_postcard" && Bm.next?.channel === "sms", [A.next?.channel, Bm.next?.channel])
    check("RA08 · the learned choice is labelled MEASURED with its counts; the default is labelled INFERRED", A.choice.evidence?.basis === "measured" && /2 of our text message touches/.test(A.choice.evidence?.detail ?? "") && Bm.choice.evidence?.basis === "inferred", [A.choice.evidence, Bm.choice.evidence])
    check("RA08 · the passed-over text piece leaves its why (measured), never a silent gap", A.choice.skipped.length === 1 && A.choice.skipped[0].channel === "sms" && /^measured:/.test(A.choice.skipped[0].why), A.choice.skipped)
    const thin = obs2.chooseNextBundleItem(items, origin, sent, { sms: { confirmed: 0, contradicted: 1 }, mail: { confirmed: 1, contradicted: 0 } })
    check("RA08 POSITIVE · one failed text is not a pattern: the author's order stands (inferred), nothing is learned from a single miss", thin.next?.channel === "sms" && thin.choice.evidence?.basis === "inferred", thin.choice)
    const nowhere = obs2.chooseNextBundleItem(items, origin, sent, { sms: { confirmed: 0, contradicted: 3 } })
    check("RA08 POSITIVE · no channel with a measured delivery to move to → the author's order stands (never a guess)", nowhere.next?.channel === "sms" && nowhere.choice.evidence?.basis === "inferred", nowhere.choice)
    const refusedEv = obs2.chooseNextBundleItem(items, origin, { kind: "refused", channel: "email", why: "the recipient unsubscribed" }, null)
    check("RA08 · a choice made from this send's own result is labelled measured (its own outcome)", refusedEv.choice.evidence?.basis === "measured" && /own result/.test(refusedEv.choice.evidence?.detail ?? ""), refusedEv.choice.evidence)
  }
  if (fn(obs2, "orchestrateBundleSend")) {
    const C = id("1", 41), AG = id("e", 41), AU = id("a", 41), BUNDLE = id("5", 41)
    const runDoor = async (history: Array<{ channel: string; verdict: string }>, refuse: Record<string, string> = {}) => {
      const mem = memSupabase({
        brokerages: [{ id: B1 }], users: [{ id: AU, brokerage_id: B1, status: "active", deleted_at: null }],
        contacts: [{ id: C, brokerage_id: B1, first_name: "Dana", last_name: "Rivera", email: "dana.rivera@example.test", phone: "+18505550101", deleted_at: null, agent_id: AG }],
        campaign_bundles: [{ id: BUNDLE, brokerage_id: B1, name: "Seller welcome", is_active: true, scope_type: "brokerage", scope_id: B1 }],
        campaign_bundle_items: [["email", 0], ["sms", 1], ["direct_mail_postcard", 2]].map(([ch, i]) => ({ id: id("7", 40 + (i as number)), bundle_id: BUNDLE, brokerage_id: B1, channel: ch, preset_id: id("6", 40 + (i as number)), order_index: i, send_after_minutes: 0 })),
        campaign_bundle_dispatches: [], orchestrator_tasks: [],
        outcome_reconciliations: history.map((h, i) => ({ id: id("4", 40 + i), brokerage_id: B1, contact_id: C, channel: h.channel, verdict: h.verdict, claimed_status: "sent", created_at: new Date(NOW.getTime() - (i + 1) * 86_400_000).toISOString() })),
      }, { uuidIds: true, stampCreatedAt: true, unique: { orchestrator_tasks: [["payload->>idempotency_key"]] }, refuse })
      G.__ZD2.mem = mem
      const seam = async (_s: unknown, item: { channel: string; preset_id: string | null }) => ({ channel: item.channel, preset_id: item.preset_id, success: true })
      await quiet(() => obs2.orchestrateBundleSend({ brokerageId: B1, bundleId: BUNDLE, contactId: C, agentId: AG, agentUserId: AU, userId: AU, recipientName: "Dana Rivera", mailingAddress: "", city: "", state: "", zip: "", recipientFirstName: "Dana", recipientLastName: "Rivera", recipientEmail: "dana.rivera@example.test", recipientPhone: "+18505550101", qrScanUrl: null, systemSource: "crm_contact_bundle_send" }, { client: mem as never, dispatchItem: seam as never, now: () => NOW }))
      const pending = ((mem.tables.orchestrator_tasks ?? []) as any[]).filter((t) => t.status === "pending")
      return { channel: pending[0]?.payload?.item?.channel ?? null, evidence: pending[0]?.payload?.choice?.evidence ?? null, n: pending.length }
    }
    const dA = await runDoor([{ channel: "sms", verdict: "contradicted" }, { channel: "sms", verdict: "contradicted" }, { channel: "direct_mail", verdict: "confirmed" }])
    const dB = await runDoor([{ channel: "sms", verdict: "confirmed" }, { channel: "sms", verdict: "confirmed" }])
    check("RA08 NEGATIVE · the click door reads the ledger: texts never arrived for A → the MAIL piece is queued next; texts reach B → the TEXT piece", dA.n === 1 && dA.channel === "direct_mail_postcard" && dA.evidence?.basis === "measured" && dB.n === 1 && dB.channel === "sms" && dB.evidence?.basis === "inferred", { dA, dB })
    const dR = await runDoor([{ channel: "sms", verdict: "contradicted" }, { channel: "sms", verdict: "contradicted" }, { channel: "direct_mail", verdict: "confirmed" }], { outcome_reconciliations: "permission denied" })
    check("RA08 NEGATIVE · an unreadable ledger learns NOTHING (the author's order, labelled inferred) — never a guess either way", dR.channel === "sms" && dR.evidence?.basis === "inferred", dR)
  }
  const bundleSrc = code("lib/direct-mail/orchestrate-bundle-send.ts")
  check("RA08 · a reply records its follow-on (the answer belongs to the conversation) instead of a bare stop (stripped source)", /after\s*:\s*\S*\s*,?/.test(bundleSrc) && /stopChain\s*\([^;]*,\s*choice\s*\)/.test(bundleSrc))

  // ═══ Z14 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("Z14 · the deck layout on a 9:16 frame — content ends above the caption band, nothing hidden")
  let cf: any = null
  try { cf = await load("lib/video/cinema-finish.ts") } catch (e) { check("Z14 · cinema-finish loads", false, String(e)) }
  if (!fn(cf, "deckPortraitFit")) check("Z14 NEGATIVE · a portrait fit rule exists (absent at base: the deck layout was landscape-only)", false)
  else {
    const market = cf.deckPortraitFit({ width: 1080, height: 1920, isCard: false, title: "What buyers near you are paying — and why", points: ["Homes like yours have been selling in about three weeks.", "We read the closest sales before any price is named.", "Your price is set together, in person — not on screen."], eyebrow: false, logo: false, disclosure: "Equal Housing Opportunity" })
    check("Z14 POSITIVE · the market chapter fits 9:16 with all three points (rendered: z14-market-9x16.png)", market.fits && market.points.length === 3 && market.needed <= market.available, market)
    const long = cf.deckPortraitFit({ width: 1080, height: 1920, isCard: true, title: "A plan built around your move, your timing and the homes buyers will compare with yours this season", subtitle: "Prepared for the Alvarez family — walked through in person", points: ["Walked through with you, in person, at the kitchen table.", "Your questions first."], eyebrow: true, logo: true, disclosure: "Equal Housing Opportunity" })
    check("Z14 NEGATIVE · an over-long card scales its type down (or drops a point) instead of clipping under the captions", long.fits && long.needed <= long.available && (long.scale < 1 || long.points.length < 2), long)
    check("Z14 · landscape is not touched by the portrait rule (the band height only applies when height > width)", fn(cf, "deckBandHeight") && cf.deckBandHeight(1920, false) > 0)
  }
  const slide = code("remotion/ListingPresentationSlide.tsx")
  check("Z14 NEGATIVE · the slide dispatches a portrait frame to its band arrangement, and the caption band clears no column there", /height\s*>\s*width\)\s*return\s*<DeckBandPortrait/.test(slide) && /height\s*>\s*width\)\s*return\s*0/.test(slide))
  check("Z14 · the reel hands the frame height to the caption band's column rule", /deckColumnWidth\(width,\s*kind\s*===\s*"\s*"\s*,\s*height\)/.test(code("remotion/ListingSectionReel.tsx")))

  // ═══ Z15 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("Z15 · three avatar paths — distinct receipts, the voice billed once at most, a vendor-neutral voice label")
  let sr: any = null
  try { sr = await quiet(() => load("lib/did/speech-route.ts")) } catch (e) { check("Z15 · the speech route loads", false, String(e)) }
  if (!fn(sr, "speechReceiptPlan")) check("Z15 NEGATIVE · one receipt plan per avatar path exists (absent at base)", false)
  else {
    const P = (path: string, a: Record<string, unknown> = {}) => sr.speechReceiptPlan(path, a)
    const acts = (p: any) => p.receipts.map((r: any) => `${r.vendor}:${r.action}`).sort().join("|")
    const personal = P("did_personal_video", { ownVoice: true }), chapter = P("slide_narrated_chapter", { ownVoice: true, avatar: false }), live = P("live_avatar_did_agent", { ownVoice: true }), simli = P("live_avatar_simli", { ownVoice: true })
    const sets = [acts(personal), acts(chapter), acts(live), acts(simli)]
    check("Z15 POSITIVE · personal video, slide-narrated chapter, live agent and the backup face leave four DISTINCT receipt sets", new Set(sets).size === 4, sets)
    check("Z15 NEGATIVE · bundled speech books NO voice charge (integrated voice, reused narration, a chapter whose avatar carries the speech in a standard voice)", P("did_personal_video", { route: "did_integrated" }).voiceCharges === 0 && P("did_personal_video", { route: "cached_audio_then_did" }).voiceCharges === 0 && P("slide_narrated_chapter", { avatar: true, ownVoice: false }).voiceCharges === 0 && !P("slide_narrated_chapter", { avatar: true, ownVoice: true }).receipts.some((r: any) => r.action === "voice.tts.synthesize"))
    const ext = P("did_personal_video", { route: "did_external_key" })
    check("Z15 NEGATIVE · a clone spoken through our key is ONE charge, booked on the render — never also a direct synthesis", ext.voiceCharges === 1 && ext.receipts.some((r: any) => r.vendor === "elevenlabs" && r.action === "video.did.render") && !ext.receipts.some((r: any) => r.action === "voice.tts.synthesize"))
    check("Z15 NEGATIVE · the backup face's reply is synthesized once by our door and is never also booked as a live-agent turn", simli.voiceCharges === 1 && !simli.receipts.some((r: any) => r.action === "voice.live_agent.speak"))
    const combos: number[] = []
    for (const path of ["did_personal_video", "slide_narrated_chapter", "live_avatar_did_agent", "live_avatar_simli"]) for (const route of [null, "did_integrated", "did_external_key", "standalone_tts_then_did", "cached_audio_then_did"]) for (const own of [true, false]) for (const avatar of [true, false]) for (const cached of [true, false]) combos.push(P(path, { route, ownVoice: own, avatar, cachedNarration: cached }).voiceCharges)
    check(`Z15 · across every path × route × voice × avatar × cache (${combos.length} plans) the voice is billed at most once`, combos.length === 160 && combos.every((n) => n <= 1))
    const labels = combos.length ? [true, false].flatMap((own) => [true, false].flatMap((backup) => sr.voiceSourceRows({ ownVoice: own, backupFaceOn: backup }).map((r: any) => `${r.title}: ${r.label}`))) : []
    check("Z15 POSITIVE CONTROL · the vendor-name finder sees a vendor name", VENDOR_RE.test("spoken by ElevenLabs") && VENDOR_RE.test("a D-ID render") && !VENDOR_RE.test("the video provider's built-in voice"))
    check("Z15 NEGATIVE · the Settings voice-source rows name no vendor (four paths, own / standard voice, backup face on / off)", labels.length >= 12 && labels.every((l) => !VENDOR_RE.test(l)), labels.filter((l) => VENDOR_RE.test(l)))
    check("Z15 · the standard-voice live row says it is an AI assistant (stock voices disclose automation)", sr.voiceSourceRows({ ownVoice: false, backupFaceOn: false }).some((r: any) => /AI assistant/.test(r.label)))
    if (fn(sr, "chooseSpeechRoute")) {
      const stock = sr.chooseSpeechRoute({ voice: { kind: "stock", voiceId: "21m00Tcm4TlvDq8ikWAM", catalog: "elevenlabs_premade" }, tenantId: B1, elevenLabsKeyConfigured: true, didConfigured: true, now: NOW })
      const plan = stock.ok ? P("did_personal_video", { route: stock.route }) : null
      check("Z15 · the plan agrees with the router it reads: a premade voice routes integrated and books no voice charge", stock.ok && stock.route === "did_integrated" && plan?.voiceCharges === stock.billedOperations.filter((o: any) => o.vendor === "elevenlabs").length, { stock, plan })
    }
  }
  const twin = code("app/dashboard/settings/twin-studio/page.tsx")
  check("Z15 NEGATIVE · Twin Studio shows where the twin's voice comes from (voiceSourceRows rendered; absent at base)", /voiceSourceRows\s*\(/.test(twin) && /liveAgentSpeaksThroughOurKey\s*\(/.test(twin))

  // ═══ RA09 / P16 ═══════════════════════════════════════════════════════════════════════
  section("RA09 / P16 · two sellers, the SAME door — chapter order, emphasis and prep chosen from THEIR situation (contrast pair)")
  let sd9: any = null, su9: any = null, mk9: any = null
  try { sd9 = await quiet(() => load("lib/listing-presentation/section-drip.ts")); su9 = await load("lib/cma/seller-upgrades.ts"); mk9 = await quiet(() => load("lib/listing-presentation/meeting-kit.ts")) } catch (e) { check("RA09 · the presentation modules load", false, String(e)) }
  const hr = 3_600_000
  const SELLER_A = { label: "A — no questionnaire, meeting in 20 hours, a 1968 home", yearBuilt: 1968, appointmentAt: new Date(NOW.getTime() + 20 * hr).toISOString(), answers: null as any }
  const said = (value: unknown) => ({ value, said_by: "seller", said_by_user_id: null, door: "online_booking", at: "2026-12-01T12:00:00.000Z" })
  const SELLER_B = { label: "B — answered, worried about showings with two dogs, a 2019 home, meeting in 9 days", yearBuilt: 2019, appointmentAt: new Date(NOW.getTime() + 9 * 24 * hr).toISOString(), answers: { biggest_worry: said("showings with our two dogs"), upgrades: said([{ what: "New kitchen", when: "2023", cost: null, proof: ["photos"] }]) } }
  if (!fn(sd9, "sellerChapterOrder")) check("RA09 NEGATIVE · a chapter order chosen from the seller's situation exists (absent at base: SECTION_SEQUENCE for every seller)", false)
  else {
    const ctxOf = (x: typeof SELLER_A) => ({ intakeBasis: x.answers ? "seller_upgrades" : "not_answered", worryThemes: su9.sellerWorryThemes(x.answers?.biggest_worry?.value ?? null), repairsNamed: false, yearBuilt: x.yearBuilt, appointmentAt: x.appointmentAt, now: NOW })
    const oa = sd9.sellerChapterOrder(ctxOf(SELLER_A)), ob = sd9.sellerChapterOrder(ctxOf(SELLER_B))
    const ka = oa.sections.map((x: any) => x.key), kb = ob.sections.map((x: any) => x.key)
    const deckKeys = sd9.SECTION_SEQUENCE.map((x: any) => x.key)
    check("RA09 POSITIVE · both orders open with the introduction and close with the strategy conversation, every chapter once", [ka, kb].every((k) => k[0] === "intro" && k[k.length - 1] === "closing" && k.length === deckKeys.length && new Set(k).size === k.length && deckKeys.every((d: string) => k.includes(d))), { ka, kb })
    check("RA09 NEGATIVE · seller A (no answers, short notice, older home): the questions that shape the plan come right after the introduction, then the market", ka[1] === "cma" && ka[2] === "market" && oa.sections[1].title === "Questions That Shape Your Plan", ka)
    check("RA09 · seller A's who-we-are and how-we-market parts are kept BRIEF (short notice), and each moved part carries its why", oa.sections.filter((x: any) => x.body.emphasis === "brief").map((x: any) => x.key).sort().join() === "credibility,marketing" && oa.sections.filter((x: any) => x.body.emphasis === "lead").every((x: any) => typeof x.body.order_reason === "string" && x.body.order_reason.length > 10), oa.sections.map((x: any) => [x.key, x.body.emphasis]))
    check("RA09 NEGATIVE · seller B (worried about showings): how we sell the home — showings — comes right after the introduction, not fourth", kb[1] === "marketing" && ob.sections[1].body.emphasis === "lead" && /showings/.test(ob.sections[1].body.order_reason ?? ""), kb)
    check("RA09 NEGATIVE · the contrast: the SAME door gives the two sellers different orders (identical at base)", ka.join() !== kb.join(), { ka, kb })
    check("RA09 · each order says why, in the seller's terms (A: hours away, not answered, built 1968; B: showings)", oa.why.some((w: string) => /20 hours away/.test(w)) && oa.why.some((w: string) => /not heard your answers/.test(w)) && oa.why.some((w: string) => /built in 1968/.test(w)) && ob.why.some((w: string) => /showings/.test(w)), { a: oa.why, b: ob.why })
    const plain = sd9.sellerChapterOrder({ intakeBasis: "seller_upgrades", worryThemes: [], repairsNamed: false, yearBuilt: 2015, appointmentAt: new Date(NOW.getTime() + 10 * 24 * hr).toISOString(), now: NOW })
    check("RA09 POSITIVE · with nothing in the seller's situation to move it, the deck's order stands — and says so (no invented reason)", plain.sections.map((x: any) => x.key).join() === deckKeys.join() && /keep the deck's order/.test(plain.why[0]), plain.why)
    check("RA09 · no figure and no 30/60/90 in any order reason", !/\$\s*\d|\b(30|60|90)[- ]day/i.test(JSON.stringify([oa, ob])))
  }
  if (fn(su9, "sellerPrepRecommendations")) {
    const prep = (x: typeof SELLER_A) => su9.sellerPrepRecommendations({ answers: x.answers, upgrades: x.answers ? [{ description: "New kitchen", estimatedCost: null, completedOn: "2023", source: "the seller" }] : [], upgradesBasis: x.answers ? "seller_upgrades" : "not_answered" }, { now: NOW, property: { yearBuilt: x.yearBuilt } })
    const pa = prep(SELLER_A), pb = prep(SELLER_B)
    const ta = pa.items.map((i: any) => i.title).join(" | "), tb = pb.items.map((i: any) => i.title).join(" | ")
    check("RA09 NEGATIVE · seller A's prep comes from the PROPERTY: a 1968 home gets a pre-listing inspection and the lead-based paint disclosure (base: no property fact used)", /built in 1968 — a pre-listing inspection, and the lead-based paint disclosure/.test(ta) && pa.items.some((i: any) => i.basis === "the property record: built 1968"), ta)
    check("RA09 NEGATIVE · seller B's prep answers THEIR worry (showings with dogs → showings on your terms, pets planned), without quoting their words", /Showings on your terms/.test(tb) && pb.items.some((i: any) => i.basis === "your biggest worry" && /pets/.test(i.why)) && !/two dogs/.test(JSON.stringify(pb.items)), tb)
    check("RA09 POSITIVE · a 2019 home gets no inspection item; the two prep lists differ beyond their first line", !/inspection/i.test(tb) && ta !== tb, { ta, tb })
    const figWorry = su9.sellerPrepRecommendations({ answers: { biggest_worry: said("that it won't sell for what it's worth — we need four hundred thousand") }, upgrades: [], upgradesBasis: "not_answered" }, { now: NOW })
    check("RA09 NEGATIVE · a price worry is answered by theme — the seller's words (and any figure in them) are never echoed", figWorry.items.some((i: any) => /How the price is set/.test(i.title)) && !/four hundred/i.test(JSON.stringify(figWorry.items)), figWorry.items)
  }
  if (fn(mk9, "prepPlanLines")) {
    const items = [{ title: "Showings on your terms", why: "You told us showings are a worry.", basis: "your biggest worry" }, { title: "Your home was built in 1968 — consider a pre-listing inspection", why: "x", basis: "the property record: built 1968" }]
    const facts = [{ id: "intake:biggest_worry", source: "seller_intake", value: "showings with our two dogs", sourceLabel: "the seller, when booking online" }, { id: "record:summary", source: "public_record", value: "3 bedrooms · built 1968", sourceLabel: "county record" }]
    const lines = mk9.prepPlanLines({ intake: { prep: { items } } }, facts, "Avery") as Array<{ text: string; kind: string; factIds: string[] }>
    check("RA09 · the printed kit cites the age item's source as the PROPERTY RECORD (never 'you told us'); the worry is cited once, on the kit's own worry line", lines.some((l) => l.factIds.includes("record:summary") && l.kind === "atr" && /the property record: 3 bedrooms/.test(l.text) && !/you told us: 3 bedrooms/.test(l.text)) && lines.filter((l) => l.factIds.includes("intake:biggest_worry")).length === 1, lines.map((l) => [l.kind, l.factIds, l.text.slice(0, 90)]))
  }

  section("RA09 / P16 · the door: materializePresentationSections plans the two sellers in different orders; a buyer consultation keeps its own")
  if (fn(sd9, "materializePresentationSections")) {
    const PA = id("d", 91), PB = id("d", 92), PBUY = id("d", 93), CA = id("c", 91), CB = id("c", 92), CBUY = id("c", 93), AUm = id("a", 91)
    const deck = (yb: number) => [{ layout: "title", content: { propertyFacts: { beds: 3, baths: 2, sqft: 1800, yearBuilt: yb } } }]
    const pres = (pid: string, cid: string, x: typeof SELLER_A | null, type = "listing") => ({ id: pid, brokerage_id: B1, contact_id: cid, agent_user_id: AUm, appointment_at: x ? x.appointmentAt : new Date(NOW.getTime() + 6 * 24 * hr).toISOString(), appointment_id: null, cma_narrative: null, cma_low_value: LOW, cma_mid_value: MID, cma_high_value: HIGH, slide_deck: x ? deck(x.yearBuilt) : [], presentation_type: type, property_address: "12 Gulf Breeze Way, Navarre, FL", net_sheet: [] })
    const mem = memSupabase({
      listing_presentations: [pres(PA, CA, SELLER_A), pres(PB, CB, SELLER_B), pres(PBUY, CBUY, null, "buyer_consultation")],
      contacts: [CA, CB, CBUY].map((c) => ({ id: c, brokerage_id: B1, first_name: "Sam", last_name: "Reyes", email: `${c.slice(0, 8)}@example.test`, deleted_at: null })),
      seller_intakes: [{ id: id("5", 92), brokerage_id: B1, contact_id: CB, status: "completed", answers: SELLER_B.answers, created_at: "2026-12-01T12:00:00.000Z", updated_at: "2026-12-01T12:00:00.000Z" }],
      users: [{ id: AUm, first_name: "Avery", last_name: "Stone", brokerage_id: B1 }], brokerages: [{ id: B1, name: "Harbor & Pine Realty" }],
      presentation_sections: [], remotion_composition_renders: [], prohibited_phrases: [],
    }, { uuidIds: true, stampCreatedAt: true })
    G.__ZD2.mem = mem; G.__ZD2.ai = "I'll walk you through it when we meet."
    const ra = await quiet(() => sd9.materializePresentationSections(PA, mem, { now: NOW })).catch((e: unknown) => ({ ok: false, error: String(e) }))
    const rb = await quiet(() => sd9.materializePresentationSections(PB, mem, { now: NOW })).catch((e: unknown) => ({ ok: false, error: String(e) }))
    const rbuy = await quiet(() => sd9.materializePresentationSections(PBUY, mem, { now: NOW })).catch((e: unknown) => ({ ok: false, error: String(e) }))
    const keysOf = (pid: string) => ((mem.tables.presentation_sections ?? []) as any[]).filter((r) => r.presentation_id === pid).sort((x, y) => x.section_order - y.section_order).map((r) => r.section_key)
    const ka = keysOf(PA), kb = keysOf(PB), kbuy = keysOf(PBUY)
    check("RA09 · the door planned all three decks", (ra as any)?.ok === true && (rb as any)?.ok === true && (rbuy as any)?.ok === true && ka.length >= 7 && kb.length >= 7 && kbuy.length > 0, { ra: (ra as any)?.error, rb: (rb as any)?.error, rbuy: (rbuy as any)?.error, ka, kb, kbuy })
    check("RA09 NEGATIVE · the door's persisted order differs for the two sellers (A: the questions second; B: showings second) — identical at base", ka[1] === "cma" && kb[1] === "marketing" && ka.join() !== kb.join(), { ka, kb })
    check("RA09 · the receipt says the order and why (MaterializeResult.chapterOrder)", Array.isArray((ra as any)?.chapterOrder?.why) && (ra as any).chapterOrder.keys.join() === ka.join(), (ra as any)?.chapterOrder)
    const buyerSeq = ((await quiet(() => load("lib/buyer-consultation/consultation-render.ts")).catch(() => null))?.BUYER_SECTION_SEQUENCE ?? []).map((x: any) => x.key) as string[]
    check("RA09 POSITIVE · the buyer case is DISTINCT: a buyer consultation keeps its own sequence, never a re-ordered seller deck", buyerSeq.length > 0 && kbuy.join() === buyerSeq.join() && !kbuy.includes("cma") && (rbuy as any)?.chapterOrder === undefined, { kbuy, buyerSeq })
    const bodyA = ((mem.tables.presentation_sections ?? []) as any[]).find((r) => r.presentation_id === PA && r.section_key === "cma")
    check("RA09 · the persisted part carries its emphasis and why, and the retitled chapter (A's cma: 'Questions That Shape Your Plan')", bodyA?.title === "Questions That Shape Your Plan" && bodyA?.body?.emphasis === "lead" && typeof bodyA?.body?.order_reason === "string", { title: bodyA?.title, emphasis: bodyA?.body?.emphasis })
  }

  // ═══ RA10 / P16 ═══════════════════════════════════════════════════════════════════════
  section("RA10 / P16 · the tour recap plans the buyer's next step and hands off with context and consent (pushTourRecap, DRIVEN)")
  let to: any = null
  try { to = await quiet(() => load("lib/kernel/tour-optimizer.ts")) } catch (e) { check("RA10 · the tour optimizer loads", false, String(e)) }
  if (fn(to, "pushTourRecap")) {
    const T = id("7", 77), C = id("c", 77), AG = id("e", 77), AU = id("a", 77), V = id("f", 77), L1 = id("4", 1), L2 = id("4", 2)
    const day = 86_400_000
    type Over = { contact?: Record<string, unknown>; agent?: Record<string, unknown> | null; consent?: Row[]; activities?: Row[]; vendorCategory?: string; deals?: Row[]; stops?: Row[]; refuse?: Record<string, string>; contactBrokerage?: string }
    const runRecap = async (o: Over = {}) => {
      const mem = memSupabase({
        tours: [{ id: T, brokerage_id: B1, contact_id: C, status: "completed", report_sent_at: null, report_url: null }],
        tour_stops: (o.stops ?? [
          { id: id("6", 1), tour_id: T, property_address: "14 Sound View Drive", buyer_interest_level: "love_it", buyer_note: "family-friendly street, big screened porch", order_index: 0 },
          { id: id("6", 2), tour_id: T, property_address: "9 Heron Court", buyer_interest_level: "like_it", buyer_note: "nice kitchen", order_index: 1 },
          { id: id("6", 3), tour_id: T, property_address: "301 Bayou Lane", buyer_interest_level: "no", buyer_note: null, order_index: 2 },
        ]),
        contacts: [{ id: C, brokerage_id: o.contactBrokerage ?? B1, first_name: "Jordan", last_name: "Lee", contact_type: "buyer", agent_id: AG, location_id: L1, lender_status: "pre_approved", email_opt_out: false, sms_opt_out: false, ...(o.contact ?? {}) }],
        agents: o.agent === null ? [] : [{ id: AG, brokerage_id: B1, user_id: AU, location_id: L1, is_active: true, ...(o.agent ?? {}) }],
        contact_consent_events: o.consent ?? [{ id: id("3", 1), brokerage_id: B1, contact_id: C, consented: true, channels: ["email"], purposes: ["property_inquiry"], consent_type: "email", created_at: new Date(NOW.getTime() - 20 * day).toISOString() }],
        activities: o.activities ?? [{ id: id("2", 1), entity_type: "contact", entity_id: C, activity_type: "buyer.pre_approval.uploaded", agent_user_id: AU, created_at: new Date(NOW.getTime() - 5 * day).toISOString(), metadata: { expires_at: new Date(NOW.getTime() + 60 * day).toISOString(), lender_vendor_id: V } }],
        vendors: [{ id: V, brokerage_id: B1, category: o.vendorCategory ?? "lender", status: "active" }],
        transactions: o.deals ?? [],
        buyer_criteria_utterances: [{ id: id("1", 9), brokerage_id: B1, contact_id: C, literal_text: "three bedrooms, a fenced yard, close to good schools", created_at: new Date(NOW.getTime() - 9 * day).toISOString() }],
        transparency_updates: [], manager_signals: [],
      }, { uuidIds: true, stampCreatedAt: true, refuse: o.refuse ?? {} })
      G.__ZD2.mem = mem
      const r = await quiet(() => to.pushTourRecap(T, mem, { now: NOW, copyGenerator: async () => null }))
      const card = (mem.tables.transparency_updates ?? [])[0] as any
      const sigs = (mem.tables.manager_signals ?? []) as any[]
      return { r, card, plan: card?.metadata?.next_step_plan ?? null, sigs, summary: String(card?.plain_language_summary ?? "") }
    }
    const A = await runRecap()
    check("RA10 NEGATIVE · loved a home + a verified pre-approval → OFFER PREP handed to the deal desk (absent at base: the recap ended in a sentence, nothing planned)", A.plan?.stage === "offer_prep" && A.plan?.to === "deal_coordinator", A.plan)
    const sA = A.sigs[0]
    check("RA10 · one hand-off signal, Shopping Agent → Deal Coordinator, carrying the homes, the why and the consent", A.sigs.length === 1 && sA.from_manager === "shopping_agent" && sA.to_manager === "deal_coordinator" && sA.payload?.homes?.[0] === "14 Sound View Drive" && Array.isArray(sA.payload?.why) && sA.payload?.consent?.email === true, A.sigs)
    check("RA10 · their own lender comes along ONLY because it is a lender VENDOR (vendors.category, CLAUDE.md §4)", sA?.payload?.lender_vendor_id === V && A.plan?.lender_vendor_id === V, sA?.payload)
    check("RA10 · the channel is one they consented to (email, purpose property inquiry), with its why", A.plan?.channel === "email" && /consent record covers/.test(A.plan?.channel_why ?? ""), A.plan)
    check("RA10 POSITIVE · the buyer's recap ENDS on the planned step, in buyer words (the loved home, no pressure, no internal names)", /14 Sound View Drive is the one, the next step is talking through an offer/.test(A.summary) && !/deal_coordinator|deal desk|shopping agent|lead desk|lender vendor/i.test(A.summary), A.summary.split("\n").slice(-1))
    check("RA10 NEGATIVE · fair-housing-safe matching: the protected-class words are REMOVED before the buyer's notes and criteria travel (labels kept, words not)", (A.plan?.fair_housing_removed ?? []).includes("familial-status") && !JSON.stringify(A.plan?.tuning ?? []).match(/family-friendly|good schools/i) && JSON.stringify(sA?.payload?.tuning ?? []).includes("screened porch"), { tuning: A.plan?.tuning, removed: A.plan?.fair_housing_removed })
    check("RA10 NEGATIVE · no lead-desk leakage: the hand-off carries no lead score, ISA field or qualification data", !!sA && !/lead_score|isa_|qualification|score/i.test(JSON.stringify(sA?.payload ?? {})), Object.keys(sA?.payload ?? {}))
    const Bt = await runRecap({ vendorCategory: "title" })
    check("RA10 NEGATIVE · a TITLE vendor on the pre-approval is not a lender: offer prep goes ahead with NO lender attached", Bt.plan?.stage === "offer_prep" && Bt.plan?.lender_vendor_id === null && Bt.sigs[0]?.payload?.lender_vendor_id === null, Bt.plan)
    const Cn = await runRecap({ contact: { lender_status: "needs_pre_approval" }, activities: [] })
    check("RA10 NEGATIVE · loved a home but no verified pre-approval → the agent ASKS about a lender (no automatic introduction, no hand-off filed)", Cn.plan?.stage === "ask_lender_consent" && Cn.plan?.to === "shopping_agent" && Cn.sigs.length === 0 && /already working with a lender, or would you like an introduction/.test(Cn.summary), { plan: Cn.plan, sigs: Cn.sigs.length })
    const Ex = await runRecap({ activities: [{ id: id("2", 2), entity_type: "contact", entity_id: C, activity_type: "buyer.pre_approval.uploaded", agent_user_id: AU, created_at: new Date(NOW.getTime() - 120 * day).toISOString(), metadata: { expires_at: new Date(NOW.getTime() - 30 * day).toISOString(), lender_vendor_id: V } }] })
    check("RA10 NEGATIVE · an EXPIRED pre-approval is not offer-ready (asked, not handed off)", Ex.plan?.stage === "ask_lender_consent" && Ex.sigs.length === 0 && (Ex.plan?.why ?? []).some((w: string) => /expired/.test(w)), Ex.plan)
    const Un = await runRecap({ contact: { agent_id: null } })
    check("RA10 NEGATIVE · an UNASSIGNED buyer goes to the lead desk (leads belong to the brokerage) — no agent is named on the hand-off", Un.plan?.stage === "lead_desk" && Un.sigs[0]?.to_manager === "ai_isa" && Un.sigs[0]?.payload?.scope?.agentUserId === null, Un.plan)
    const Mm = await runRecap({ agent: { location_id: L2 } })
    check("RA10 NEGATIVE · LOCATION-SCOPED: an agent in another office is never handed the buyer (re-placed by the brokerage)", Mm.plan?.stage === "lead_desk" && Mm.plan?.scope?.agentUserId === null && /another office/.test(Mm.plan?.scope?.refused ?? ""), Mm.plan)
    const Ia = await runRecap({ agent: { is_active: false } })
    check("RA10 NEGATIVE · an inactive agent is treated as unassigned (lead desk), never handed the recap", Ia.plan?.stage === "lead_desk" && Ia.plan?.scope?.agentUserId === null, Ia.plan)
    const Dd = await runRecap({ deals: [{ id: id("9", 77), brokerage_id: B1, contact_id: C, stage: "UNDER_CONTRACT" }] })
    check("RA10 POSITIVE · under contract → the DEAL DESK takes it to closing with the tour context", Dd.plan?.stage === "deal_desk" && Dd.sigs[0]?.to_manager === "deal_coordinator" && Dd.sigs[0]?.signal_type === "buyer_deal_desk_handoff", Dd.plan)
    const Lk = await runRecap({ stops: [{ id: id("6", 4), tour_id: T, property_address: "9 Heron Court", buyer_interest_level: "like_it", buyer_note: null, order_index: 0 }] })
    check("RA10 POSITIVE · liked but loved none → a SECOND SHOWING of that home, kept with the Shopping Agent (no hand-off)", Lk.plan?.stage === "second_showing" && Lk.sigs.length === 0 && /second look at 9 Heron Court/.test(Lk.summary), Lk.plan)
    const Nc = await runRecap({ consent: [] })
    check("RA10 NEGATIVE · no consent on record → NO channel (a person decides; nothing is sent), and the reason is said", Nc.plan?.channel === null && /no consented channel/.test(Nc.plan?.channel_why ?? "") && Nc.sigs[0]?.payload?.channel === null, Nc.plan)
    const Oo = await runRecap({ contact: { email_opt_out: true }, consent: [{ id: id("3", 2), brokerage_id: B1, contact_id: C, consented: true, channels: ["email", "sms"], purposes: ["property_inquiry"], consent_type: "email", created_at: new Date(NOW.getTime() - 20 * day).toISOString() }] })
    check("RA10 NEGATIVE · an email opt-out beats a consent row: the plan moves to text message, never email", Oo.plan?.channel === "sms" && Oo.plan?.consent?.email === false, Oo.plan)
    check("RA10 · no reason a person reads carries a record id (consent ids are written 'on file')", !!Nc.plan?.channel_why && ![A, Nc, Oo, Cn].some((x) => /[0-9a-f]{8}-[0-9a-f]{4}-/.test(String(x.plan?.channel_why ?? "") + (x.plan?.why ?? []).join(" "))))
    const Ot = await runRecap({ contactBrokerage: B2 })
    check("RA10 NEGATIVE · TENANT-PINNED: a buyer row of another workspace yields no plan and no hand-off (the reason is recorded)", Ot.plan?.unavailable && Ot.sigs.length === 0, Ot.plan)
    const Rf = await runRecap({ refuse: { contacts: "permission denied" } })
    check("RA10 NEGATIVE · an unreadable buyer FAILS CLOSED: no plan, no hand-off — 'nobody checked' is never 'checked and fine' (the same door hands off when it can read)", A.sigs.length === 1 && Rf.sigs.length === 0 && (!Rf.plan || Rf.plan.unavailable), Rf.plan)
    check("RA10 · timeline in buckets and no dollar figure anywhere in the plans or hand-offs", !!A.plan?.stage && ![A, Bt, Cn, Un, Dd].some((x) => /\$\s*\d|\b(30|60|90)[- ]day/i.test(JSON.stringify([x.plan, x.sigs.map((g: any) => g.payload)]))))
    // The Deal Coordinator's half of the hand-off (manager-signals openTourOfferTask). Before it existed both hand-offs were
    // routed to a manager with no handler and silently skipped (test:signal-integrity found them uncatalogued).
    let ms: any = null
    try { ms = await quiet(() => load("lib/kernel/manager-signals.ts")) } catch (e) { check("RA10 · the manager signals module loads", false, String(e)) }
    const hOffer = ms?.SIGNAL_HANDLERS?.["deal_coordinator:buyer_offer_prep_handoff"], hDesk = ms?.SIGNAL_HANDLERS?.["deal_coordinator:buyer_deal_desk_handoff"]
    check("RA10 · the Deal Coordinator CONSUMES both tour hand-offs (absent at base: no handler, the signal was skipped)", typeof hOffer === "function" && typeof hDesk === "function")
    if (typeof hOffer === "function" && typeof hDesk === "function" && A.sigs[0] && Dd.sigs[0]) {
      const asSignal = (r: any) => ({ id: r.id, fromManager: r.from_manager, toManager: r.to_manager, signalType: r.signal_type, message: r.message, entityType: r.entity_type ?? null, entityId: r.entity_id ?? null, contactId: r.contact_id ?? null, payload: r.payload ?? {}, status: "open", createdAt: r.created_at ?? NOW.toISOString() })
      const desk = (agents: Row[], refuse: Record<string, string> = {}) => memSupabase({ agents, tasks: [] }, { uuidIds: true, stampCreatedAt: true, refuse })
      const ours = [{ id: AG, brokerage_id: B1, user_id: AU, location_id: L1, is_active: true }]
      const m1 = desk(ours)
      const r1 = await quiet(() => hOffer(asSignal(A.sigs[0]), { brokerageId: B1, supabase: m1 }))
      const t1 = (m1.tables.tasks ?? []) as any[]
      check("RA10 POSITIVE · offer prep opens ONE task for the buyer's OWN agent — agents.id crossed from the plan's user id inside the tenant, the buyer and the loved home on it",
        typeof r1 === "string" && /opened/.test(r1) && t1.length === 1 && t1[0].assigned_to_agent_id === AG && t1[0].assigned_to_agent_id !== AU && t1[0].contact_id === C && t1[0].brokerage_id === B1 && /14 Sound View Drive/.test(t1[0].title) && t1[0].status === "pending", { r1, t1 })
      const r1b = await quiet(() => hOffer(asSignal(A.sigs[0]), { brokerageId: B1, supabase: m1 }))
      check("RA10 NEGATIVE · the same hand-off consumed twice opens no second task", (m1.tables.tasks ?? []).length === 1 && /already open/.test(String(r1b)), { r1b, n: (m1.tables.tasks ?? []).length })
      // Review of 8b4d9ab7: two buyers of one agent who loved the same home share the task's title. The duplicate is the SAME
      // buyer's, so the second buyer's hand-off opens their own task (it was consumed as "already open" and opened nothing).
      const otherBuyer = id("f", 91)
      const r1c = await quiet(() => hOffer({ ...asSignal(A.sigs[0]), id: id("f", 92), contactId: otherBuyer }, { brokerageId: B1, supabase: m1 }))
      const t1c = (m1.tables.tasks ?? []) as any[]
      check("RA10 NEGATIVE · a SECOND buyer of the same agent who loved the same home gets their OWN offer-prep task — the duplicate lookup carries the buyer (it read the first buyer's task as theirs)",
        typeof r1c === "string" && /opened/.test(r1c) && t1c.length === 2 && t1c.filter((t) => t.contact_id === otherBuyer).length === 1 && t1c.filter((t) => t.contact_id === C).length === 1 && t1c[0].title === t1c[1].title, { r1c, n: t1c.length, contacts: t1c.map((t) => t.contact_id) })
      const m2 = desk([{ ...ours[0], brokerage_id: B2 }])
      const r2 = await quiet(() => hOffer(asSignal(A.sigs[0]), { brokerageId: B1, supabase: m2 }))
      check("RA10 NEGATIVE · TENANT-PINNED: the named user is an agent of ANOTHER brokerage → nothing opens, and it is said", (m2.tables.tasks ?? []).length === 0 && /not an agent of this brokerage/.test(String(r2)), r2)
      const m3 = desk(ours, { agents: "permission denied" })
      const r3 = await quiet(() => hOffer(asSignal(A.sigs[0]), { brokerageId: B1, supabase: m3 }))
      check("RA10 NEGATIVE · an unreadable agent roster FAILS CLOSED: nothing opens and the signal stays open to retry (null), never read as 'no agent'", r3 === null && (m3.tables.tasks ?? []).length === 0, r3)
      // Wave 159 lane QL (QZ16): this check used to read /Talk offer/ off the intake's title — it was pinned to the very defect the
      // owner named (a buyer already UNDER CONTRACT does not need an offer talk; the deal desk needs the tour context ON THE DEAL).
      // It now asserts the rule: one intake bound to the deal the hand-off names, for that deal's agent, and no offer talk.
      const deal = { id: id("9", 77), brokerage_id: B1, contact_id: C, buyer_contact_id: null, stage: "UNDER_CONTRACT", deleted_at: null, agent_id: null, buyer_agent_id: null }
      const deskDeal = (agents: Row[], deals: Row[]) => memSupabase({ agents, tasks: [], transactions: deals }, { uuidIds: true, stampCreatedAt: true })
      const m4 = deskDeal(ours, [deal])
      const r4 = await quiet(() => hDesk(asSignal(Dd.sigs[0]), { brokerageId: B1, supabase: m4 }))
      const t4 = (m4.tables.tasks ?? []) as any[]
      check("RA10 POSITIVE · the deal-desk hand-off opens ONE intake BOUND TO THE DEAL it names, for the buyer's agent — not an offer talk (the buyer is already under contract)", typeof r4 === "string" && /deal desk intake/.test(r4) && Dd.sigs[0]?.payload?.transaction_id === deal.id && t4.length === 1 && t4[0].transaction_id === deal.id && t4[0].assigned_to_agent_id === AG && !/talk offer/i.test(t4[0].title), { r4, t4 })
      const r5 = await quiet(() => hDesk({ ...asSignal(Dd.sigs[0]), payload: { ...(Dd.sigs[0].payload ?? {}), scope: { agentUserId: null } } }, { brokerageId: B1, supabase: deskDeal(ours, [deal]) }))
      check("RA10 NEGATIVE · a hand-off that names no agent, on a deal with none on record, opens nothing (the deal desk assigns one)", /names no agent/.test(String(r5)), r5)
    }
  } else check("RA10 · the tour optimizer exports pushTourRecap", false)

  // ═══ Z17 (non-video) ═════════════════════════════════════════════════════════════════
  section("Z17 · one approved artifact → email, text, portal and mail variants: same layout, the recipient's permission, the legal lines, working links")
  let ap: any = null, sdu: any = null, sc: any = null
  try { ap = await quiet(() => load("lib/documents/artifact-producer.ts")); sdu = await load("lib/storage/signed-doc-url.ts"); sc = await load("lib/security/secret-crypto.ts") } catch (e) { check("Z17 · the artifact modules load", false, String(e)) }
  if (!fn(ap, "artifactChannelVariantsFor")) check("Z17 NEGATIVE · channel variants of one artifact exist (absent at base: each channel composed its own copy, or none)", false)
  else {
    // A TEST-ONLY sealing key, in this process only (never printed) — the same envelope helper the door opens grants with.
    process.env.SECRETS_ENCRYPTION_KEY = process.env.SECRETS_ENCRYPTION_KEY || "wave159-zd2-guard-test-key-not-a-secret"
    const SEALER = { seal: sc.encryptSecret, open: sc.decryptSecret, isSealed: sc.isEncrypted }
    const DOC = id("9", 17), C = id("c", 17), ORIGIN = "https://app.example.test"
    const sha = "a".repeat(64)
    const ref = sdu.toDocumentRef("generated-documents", `${B1}/cma/your-market-analysis-v2.pdf`), thumbRef = sdu.toDocumentRef("generated-documents", `${B1}/cma/your-market-analysis-v2-p1.png`)
    const REC = { kind: "seller_cma_report", title: "Your market analysis", producer: "artifact_pdf", producer_version: "1", version: 2, source: { table: "listing_presentations", id: PRES }, sha256: sha, page_count: 6, byte_size: 120_000, page_size: { name: "Letter", width: 612, height: 792 }, fonts_embedded: true, print_ready: true, privacy_class: "private_client", purpose: "seller_review", audience: "seller", principal_user_id: id("a", 17), prepared_by: id("a", 17), prepared_at: "2026-12-05T12:00:00.000Z", storage: { bucket: "generated-documents", path: `${B1}/cma/your-market-analysis-v2.pdf`, ref }, rights: { sources: [], images: [], refused: [] }, verification: { ok: true, page_count: 6, sha256: sha, byte_size: 120_000, at: "2026-12-05T12:00:00.000Z", problems: [] }, approval: { by: id("a", 17), at: "2026-12-06T12:00:00.000Z", sha256: sha, version: 2, basis: "principal" }, deliveries: [], qr: { qr_code_id: "q1", slug: "abc", scan_url: "https://app.example.test/q/abc", target_url: "https://app.example.test/p/abc" }, toc: [], superseded_by: null, delegation: null, detail: { thumbnail_ref: thumbRef } }
    const consentRow = (channels: string[]) => ({ id: id("3", 17), brokerage_id: B1, contact_id: C, consented: true, channels, purposes: ["requested_information"], consent_type: "email", created_at: "2026-11-20T12:00:00.000Z" })
    type Z = { rec?: Record<string, unknown>; contact?: Record<string, unknown>; brokerage?: Record<string, unknown>; consent?: Row[]; refuse?: Record<string, string>; sealer?: unknown; brokerageId?: string }
    const seedOf = (o: Z = {}) => memSupabase({
        generated_documents: [{ id: DOC, brokerage_id: B1, contact_id: C, document_type: "seller_cma_report", metadata: { artifact: { ...REC, ...(o.rec ?? {}) } } }],
        // Round Z (lane ZRA, A5): the recipient is the principal agent's own contact (contacts.agent_id → agents.user_id = A17), so the
        // door's contact reach (assertWorksAgentRecord) admits the agent the file speaks for — the RULE, not a bypass.
        agents: [{ id: id("e", 17), user_id: id("a", 17), brokerage_id: B1, team_id: null }],
        contacts: [{ id: C, brokerage_id: B1, agent_id: id("e", 17), first_name: "Morgan", mailing_address: "88 Pelican Point", mailing_city: "Navarre", mailing_state: "FL", mailing_zip: "32566", email_opt_out: false, sms_opt_out: false, direct_mail_opt_out: false, ...(o.contact ?? {}) }],
        brokerages: [{ id: B1, name: "Harbor & Pine Realty", license_number: "BK3012345", license_state: "FL", address: "100 Gulf Breeze Pkwy", city: "Navarre", state: "FL", zip: "32566", ...(o.brokerage ?? {}) }],
        contact_consent_events: o.consent ?? [consentRow(["email", "sms"])],
      }, { refuse: o.refuse ?? {} })
    const vary = async (o: Z = {}) => {
      const mem = seedOf(o)
      return ap.artifactChannelVariantsFor(mem, { brokerageId: o.brokerageId ?? B1, documentId: DOC, contactId: C, origin: ORIGIN, sealer: o.sealer === undefined ? SEALER : o.sealer, now: NOW })
    }
    const by = (r: any, ch: string) => (r?.ok ? r.variants : []).find((v: any) => v.channel === ch)
    const r = await vary()
    check("Z17 NEGATIVE · the door plans all four variants of the one approved file and every one may go", r.ok === true && r.variants.length === 4 && r.variants.every((v: any) => v.send), r.ok ? r.variants.map((v: any) => [v.channel, v.refused]) : r)
    check("Z17 · LAYOUT KEPT: every variant carries the SAME approved bytes (sha256, version 2, 6 pages, Letter) — never a re-render per channel", r.ok && new Set(r.variants.map((v: any) => JSON.stringify(v.layout))).size === 1 && r.variants[0].layout.sha256 === sha && r.variants[0].layout.pageCount === 6)
    check("Z17 · every channel's required legal lines are IN its text, verbatim (license line, Equal Housing, postal address, opt-out)", r.ok && r.variants.every((v: any) => v.legal.length >= 2 && v.legal.every((l: string) => v.text.includes(l))) && by(r, "email").legal.some((l: string) => /License #BK3012345 \(FL\)/.test(l)) && by(r, "email").legal.some((l: string) => /100 Gulf Breeze Pkwy/.test(l)) && by(r, "sms").legal.includes("Reply STOP to opt out."), r.ok ? r.variants.map((v: any) => [v.channel, v.legal]) : r)
    const em = by(r, "email"), tx = by(r, "sms"), po = by(r, "portal"), dm = by(r, "direct_mail")
    check("Z17 · email: subject, the first-page preview and the link both through the document door; text: its words in one segment, link + STOP", em?.subject === "Your market analysis" && /\/api\/documents\/open\?ref=/.test(em?.thumbnail ?? "") && /\/api\/documents\/open\?ref=.*&g=/.test(em?.link ?? "") && tx?.text.replace(tx?.link ?? "", "").length <= 160 && tx?.text.includes(tx?.link) && tx?.thumbnail === null, { em: em?.text, tx: tx?.text })
    check("Z17 · portal shows the preview and the link; mail prints the same file and points its QR at the online copy", !!po?.thumbnail && po?.link === em?.link && /printed exactly as approved \(6 pages, Letter\)/.test(dm?.text ?? "") && dm?.link === REC.qr.scan_url && /Return to: 100 Gulf Breeze Pkwy/.test(dm?.text ?? ""), { po: po?.text, dm: dm?.text })
    const grantOf = (u: string | null) => { try { const g = new URL(String(u)).searchParams.get("g"); const o = g ? SEALER.open(g) : null; return o ? JSON.parse(o) : null } catch { return null } }
    const g1 = grantOf(em?.link ?? null), g2 = grantOf(em?.thumbnail ?? null)
    check("Z17 · LINKS RESOLVE: the link's grant opens with the door's sealer and names THIS file, tenant, document row and recipient, unexpired at the proof's clock; the preview's names the preview", !!g1 && g1.r === ref && g1.b === B1 && g1.i === DOC && g1.c === C && (g1.e < 1e12 ? g1.e * 1000 : g1.e) > NOW.getTime() && !!g2 && g2.r === thumbRef, { g1: g1 && { r: g1.r === ref, b: g1.b === B1, i: g1.i === DOC, c: g1.c === C }, g2: g2 && g2.r === thumbRef })
    const noSms = await vary({ consent: [consentRow(["email"])] })
    check("Z17 NEGATIVE · PERMISSION: no text-message consent → the text variant is refused with its reason; the others still go", by(noSms, "sms")?.send === false && /not permitted text messages/.test(by(noSms, "sms")?.refused ?? "") && by(noSms, "email")?.send === true, by(noSms, "sms"))
    const optOut = await vary({ contact: { email_opt_out: true, direct_mail_opt_out: true } })
    check("Z17 NEGATIVE · an email opt-out beats the consent row, and a mail opt-out stops the mail variant", by(optOut, "email")?.send === false && by(optOut, "direct_mail")?.send === false && /opted out of mail/.test(by(optOut, "direct_mail")?.refused ?? ""), [by(optOut, "email")?.refused, by(optOut, "direct_mail")?.refused])
    const noAddr = await vary({ contact: { mailing_zip: null } })
    check("Z17 NEGATIVE · an incomplete mailing address → no mail variant (nothing is printed to a guess)", by(noAddr, "direct_mail")?.send === false && /mailing address/.test(by(noAddr, "direct_mail")?.refused ?? ""), by(noAddr, "direct_mail")?.refused)
    const noLic = await vary({ brokerage: { license_number: null } })
    check("Z17 NEGATIVE · LEGAL LINES: no license on file → email, portal and mail are refused (never sent without the required line)", ["email", "portal", "direct_mail"].every((ch) => by(noLic, ch)?.send === false && /license line/.test(by(noLic, ch)?.refused ?? "")), ["email", "portal", "direct_mail"].map((ch) => by(noLic, ch)?.refused))
    const noPost = await vary({ brokerage: { address: null } })
    check("Z17 NEGATIVE · no postal address → marketing email and mail are refused; the portal still shows the file", by(noPost, "email")?.send === false && by(noPost, "direct_mail")?.send === false && by(noPost, "portal")?.send === true)
    const stale = await vary({ rec: { approval: { ...REC.approval, sha256: "b".repeat(64) } } })
    check("Z17 NEGATIVE · a STALE approval (different bytes) → every variant is refused: not released", stale.ok && stale.variants.every((v: any) => v.send === false && /not released/.test(v.refused ?? "")), stale.ok ? stale.variants.map((v: any) => v.refused) : stale)
    const noLink = await vary({ sealer: null })
    check("Z17 NEGATIVE · no door link can be minted → email, text and portal are refused (no broken link); mail still prints", ["email", "sms", "portal"].every((ch) => by(noLink, ch)?.send === false && /broken link/.test(by(noLink, ch)?.refused ?? "")) && by(noLink, "direct_mail")?.send === true)
    const other = await vary({ brokerageId: B2 })
    const unread = await vary({ refuse: { contacts: "permission denied" } })
    check("Z17 NEGATIVE · TENANT-PINNED and FAIL-CLOSED: another workspace finds no artifact; an unreadable recipient plans nothing", other.ok === false && unread.ok === false && /could not be read/.test(unread.reason ?? ""), [other, unread])
    check("Z17 · no reason or text carries a record id or a figure", ![r, noSms, optOut, noAddr, noLic, stale].some((x: any) => x.ok && x.variants.some((v: any) => /[0-9a-f]{8}-[0-9a-f]{4}-|\$\s*\d/.test(`${v.refused ?? ""} ${v.text.replace(/https:\S+/g, "")}`))))

    // THE DOOR a person reaches (app/actions/artifact-pdf-actions.ts getArtifactChannelVariantsAction, the studio shelf's "How it
    // goes out"): the SESSION names the tenant and the person; the body carries only the file and the recipient.
    let acts: any = null
    try { acts = await quiet(() => load("app/actions/artifact-pdf-actions.ts")) } catch (e) { check("Z17 · the studio door loads", false, String(e)) }
    if (!fn(acts, "getArtifactChannelVariantsAction")) check("Z17 NEGATIVE · a person can reach the channel variants from the studio (a session-gated door — absent at base)", false)
    else {
      const prevOrigin = process.env.NEXT_PUBLIC_APP_URL
      process.env.NEXT_PUBLIC_APP_URL = ORIGIN
      const A17 = id("a", 17), OTHER = id("a", 18)
      const door = async (wc: unknown, body: unknown, o: Z = {}) => { G.__ZD2.mem = seedOf(o); G.__ZD2.wc = wc; try { return await quiet<any>(() => acts.getArtifactChannelVariantsAction(body)) } finally { G.__ZD2.wc = undefined } }
      const seat = (userId: string, brokerageId = B1, userType = "agent") => ({ ok: true, userId, brokerageId, userType, agentId: null })
      const mine = await door(seat(A17), { documentId: DOC, contactId: C })
      check("Z17 · THE DOOR: the agent the file speaks for gets all four variants of the same approved bytes, links minted for the recipient", mine?.success === true && mine.variants.length === 4 && mine.variants.every((v: any) => v.send && v.layout.sha256 === sha) && grantOf(mine.variants.find((v: any) => v.channel === "email")?.link ?? null)?.c === C, mine?.success ? mine.variants.map((v: any) => [v.channel, v.refused]) : mine)
      const otherTenant = await door(seat(A17, B2), { documentId: DOC, contactId: C, brokerageId: B1 })
      check("Z17 NEGATIVE · THE DOOR is tenant-pinned by the SESSION: a seat in another workspace finds nothing, whatever the body claims", otherTenant?.success === false && /no artifact with that id in this workspace/.test(otherTenant.error ?? ""), otherTenant)
      const stranger = await door(seat(OTHER), { documentId: DOC, contactId: C })
      check("Z17 NEGATIVE · THE DOOR needs the SEPARATE send authority: another agent in the same workspace is refused and no link is minted", stranger?.success === false && !("variants" in (stranger ?? {})) && /can't be prepared for that person/.test(stranger.error ?? ""), stranger)
      const nobody = await door(undefined, { documentId: DOC, contactId: C })
      const junk = await door(seat(A17), { documentId: "not-a-file", contactId: C })
      check("Z17 NEGATIVE · THE DOOR fails closed: no session → refused; a malformed id → refused before anything is read", nobody?.success === false && junk?.success === false && /Choose a file/.test(junk.error ?? ""), [nobody, junk])
      if (prevOrigin === undefined) delete process.env.NEXT_PUBLIC_APP_URL; else process.env.NEXT_PUBLIC_APP_URL = prevOrigin
    }
  }

  // ═══ no side effects ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("no network, no model, no provider")
  check("nothing reached the network or a model during the proof", G.__ZD2.net.length === 0, G.__ZD2.net)

  console.log(`\n${failed === 0 ? "WAVE159_ZD2_PASS" : "WAVE159_ZD2_FAIL"}`)
  if (fails.length) console.log(`failed:\n  - ${fails.join("\n  - ")}`)
  console.log(`${passed} passed, ${failed} failed`)
  console.log(`BLIND SPOTS:
  - SIMULATED only: no D-ID, ElevenLabs or Simli call; receipts are proven as the PLAN each door books against (speechReceiptPlan), and the
    live doors' own bookings are covered by test:wave157-g / test:wave158-g / test:wave159-m, not re-driven here.
  - The figure screen reads digits, magnitude words, spelled-out amounts, ranges, bands and hedges. NOT caught: an unqualified "in the
    400s" (no low/mid/high), colloquial "four-twenty", and an amount split across two pieces of copy.
  - sendSectionEmail itself is not run (it needs the clip pipeline and the mail door); its one decision (touchPrivateFigureHold) is
    driven over the real composer's output, and the call is proven by stripped source.
  - Z14 fit is an estimate (0.5 em body / 0.46 em display glyph); the PNG renders in the lane report are the visual check.
  - RA09: the order's EMPHASIS is recorded on each part (lead / brief / standard, with its why) and drives the order and the retitle;
    it does not yet shorten a brief part's narration. The short-notice rule reads the caller's clock (materialize opts.now).
  - RA10: the fair-housing scan is the buyer-search scanner as it stands — "for the kids" is NOT in its rules (seen while building
    this proof); the hand-off is a manager signal (no message is sent to the buyer by it).
  - Z17: links are proven by opening each grant with the door's sealer (it names this file, tenant, row and recipient, unexpired);
    the door route itself is driven by test:document-links-sign-on-read. A first-page PREVIEW exists only when the record carries
    detail.thumbnail_ref — no producer writes one yet, so in production the variants go without an image (never a broken one). The
    sealed door link is long; no link shortener is built (a text's WORDS are held to one segment). No rendered PNG for Z17.
  - RA03 learning reads ONE person's closed movement rows (the play their moment recommended, the outcome the reconciler or a person
    set). The rule is a threshold (two unanswered and none landed → a play that landed with them), not a model across people; the
    arbiter's full turn (movementSignalsForArbiter / the manager's momentFor) is not re-driven here — the reader and the decision are.
    RA08 learning reads the reconciliation ledger per contact the same way.
  - The studio door's session is stubbed for imports made BY that door file only; its UI ("How it goes out") is not rendered here.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("WAVE159_ZD2_FAIL"); console.log(`${passed} passed, ${failed + 1} failed`); process.exit(1) })
