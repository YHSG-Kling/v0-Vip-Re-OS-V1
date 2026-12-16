#!/usr/bin/env tsx
/**
 * scripts/wave159-qu-guard.ts — wave 159 round QZ, lane QU (owner: "color not colour"; "slides are meant for a video.
 * presentation deck is for a presentation for the agent and doesn't actually go in the kit"; "make the visual scores hit 22 on
 * every screen").
 *
 * §A  THE SPELLING SCAN. Every STRING LITERAL and every JSX TEXT node under app/ lib/ components/ is read for the British forms
 *     the owner retired (licence, behaviour, colour, centre, organise/organisation, practise, favour/favourite, honour, analyse,
 *     catalogue, recognise, prioritise, minimise, maximise). Positions come from the ONE scanner (scripts/strip-comments.ts —
 *     blankComments for comments, blankStrings for string interiors; never a hand-rolled stripper, CLAUDE.md §2) and the
 *     TypeScript parser's JsxText nodes (blankStrings does not mask JSX text — the scanner's own stated blind spot). A British
 *     form there fails the guard unless it is one of the COUNTED EXEMPTIONS below (a database column, a CHECK value, a value
 *     persisted in rows, a reason code a database function also returns, a file whose own name carries the form), each with its
 *     reason and a ceiling: an exemption may shrink, never grow. Positive controls first: a "colour" specimen IS flagged.
 * §B  THE BOOKLET'S DENSITY (lib/documents/artifact-pdf.ts renderPrintPiecePdf `flow: "sections"`, set by the box composer for
 *     the Seller Prep Booklet only): rendered on SIMULATED facts, sections share pages; the same input without the option is one
 *     section a page (negative control); the questionnaire keeps one topic a page; the welcome note's "an introduction to who
 *     will work with you" is true of what the renderer prints.
 * §C  THE MARKET NEWSLETTER (fp-newsletter-market-letter): the back page's offer carries what the review is (NEWSLETTER_COPY
 *     .ctaSteps), inside its panel, clear of the code; the sections still come from the model in its order (the y2/zt2 pins).
 * §D  THE BOX NEVER OFFERS THE PRESENTATION DECK: the studio's box list is the box's list; the retired key still reads.
 * §E  THE GALLERY'S RUBRIC ROW (scripts/preview/review.ts) describes the gallery as it now is, in American spelling.
 * §F  THE PINS THAT FOLLOWED THE SPELLING: each guard that read a product sentence reads the American sentence the product prints.
 *
 * Run:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qu-guard.ts
 * Base: W159QU_ROOT=<a tree of eb7941b70> … (red there: the scan, the booklet, the newsletter, the rubric row, the pins).
 *
 * SIMULATED: the seller, the home, the brand and the codes are invented here. Every network request is refused and counted.
 * Nothing is written anywhere.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks, createRequire } from "node:module"
import { blankComments, blankStrings, stringLiterals, scannerSelfTest } from "./strip-comments"
// PROOF REACH: the modules below are loaded at runtime from W159QU_ROOT (load()), so the static graph cannot see them; these erased
// type-only imports state the dependency (no runtime effect).
import type {} from "../lib/documents/artifact-pdf"
import type {} from "../lib/listing-presentation/box-kit-pieces"
import type {} from "../lib/design-studio/design-document"
import type {} from "../lib/design-studio/template-copy"
import type {} from "./preview/review"

const ROOT = process.env.W159QU_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 900)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const req = createRequire(join(process.cwd(), "package.json"))
const ts = req("typescript")

// ── seams (installed BEFORE any app module loads) ──────────────────────────────────────────────────────────────────────────
const net: string[] = []
globalThis.fetch = (async (url: unknown) => { net.push(String(url).slice(0, 80)); throw new Error("network refused by the proof") }) as typeof fetch
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}",
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const CWD_PARENT = pathToFileURL(join(process.cwd(), "package.json")).href
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: `data:text/javascript,${encodeURIComponent(BY_SPEC[spec])}`, shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    if (aliased) return { url: pathToFileURL(aliased).href, shortCircuit: true }
    try { return next(spec, ctx) } catch (e) {
      // a base export with no node_modules beside it: a BARE specifier resolves from this checkout's packages (never a symlink there)
      if (/^[a-z@]/i.test(spec) && !spec.startsWith("node:")) return next(spec, { ...ctx, parentURL: CWD_PARENT })
      throw e
    }
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async <T,>(fn: () => Promise<T>): Promise<T> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
async function guarded(name: string, fn: () => Promise<void>) {
  try { await fn() } catch (e) { check(`${name} — threw`, false, String((e as Error)?.message ?? e).slice(0, 400)) }
}

// ═══ THE BRITISH FORMS ═══════════════════════════════════════════════════════════════════════════════════════════════════
// Case-sensitive (lower, Capitalized, UPPER) and matched inside a word ("unrecognised", "behavioural"). Not matched: the US plural
// noun "analyses", "organism", "de minimis", and the -ise words that are already American (advertise, exercise, enterprise,
// promise, premise, expertise, franchise, merchandise, compromise, surprise, revise, supervise, otherwise). "cancelled" stays.
const LOWER = [
  "colour", "behaviour", "licence", "centred", "centre", "organis(?=e|ing|ation)", "practis(?=e|ing)", "favour", "honour",
  "analys(?=e(?![a-z])|ed(?![a-z])|er(?![a-z])|ers(?![a-z])|ing(?![a-z]))", "catalogu(?:ed|es|ing|e)",
  "recognis(?=e|ing|abl|ation)", "prioritis(?=e|ing|ation)", "minimis(?=e|ing|ation)", "maximis(?=e|ing|ation)",
]
const UPPER = [
  "COLOUR", "BEHAVIOUR", "LICENCE", "CENTRED", "CENTRE", "ORGANIS(?=E|ING|ATION)", "PRACTIS(?=E|ING)", "FAVOUR", "HONOUR",
  "ANALYS(?=E(?![A-Z])|ED(?![A-Z])|ER(?![A-Z])|ERS(?![A-Z])|ING(?![A-Z]))", "CATALOGU(?:ED|ES|ING|E)",
  "RECOGNIS(?=E|ING|ABL|ATION)", "PRIORITIS(?=E|ING|ATION)", "MINIMIS(?=E|ING|ATION)", "MAXIMIS(?=E|ING|ATION)",
]
const BRITISH = new RegExp([...LOWER, ...LOWER.map((s) => s[0].toUpperCase() + s.slice(1)), ...UPPER].join("|"), "g")
const britishIn = (s: string): string[] => [...s.matchAll(new RegExp(BRITISH.source, "g"))].map((m) => m[0])

// ═══ THE COUNTED EXEMPTIONS — every British form a string or JSX text under app/ lib/ components/ may still carry ═════════════
// key: "<file>\t<token>" (token = the whole word or identifier the form sits in) → [ceiling, why]. A count may fall (the carrier was
// migrated), never rise. Anything not listed fails.
const DB = "a database name — renaming it is a migration with a compatibility window (docs/operations/SPELLING-MIGRATION-PLAN.md), not a spelling edit"
const EXEMPT: Record<string, [number, string]> = {
  // CHECK values (scripts/check-vocabularies.ts) and database columns (scripts/schema-snapshot.ts)
  "lib/intent/movement-source-registry.ts\tfirst_party_behaviour": [19, `CHECK value (source_kind) — ${DB}`],
  "lib/intent/movement-signals.ts\tfirst_party_behaviour": [3, `CHECK value (source_kind) — ${DB}`],
  "lib/intent/moving-moments.ts\tfirst_party_behaviour": [1, `CHECK value (source_kind) — ${DB}`],
  "lib/intent/movement-signals.ts\tbehaviour": [12, `CHECK value (sensitivity 'behaviour') — ${DB}`],
  "lib/intent/movement-source-watcher.ts\tbehaviour": [1, `CHECK value (sensitivity 'behaviour') — ${DB}`],
  "lib/enrichment/customer-360.ts\tbehaviour": [5, `CHECK value (sensitivity 'behaviour') written with the signal — ${DB}`],
  "lib/enrichment/intent-signal-sources.ts\tbehaviour": [5, `CHECK value (sensitivity 'behaviour') — ${DB}`],
  "lib/ai-isa/followup-arbiter.ts\tbehaviour": [2, `the sensitivity value the arbiter reads back from stored signals — ${DB}`],
  "app/components/form-wizard/FormWizard.tsx\tplatform_catalogue": [2, `CHECK value (form packet source_kind) — ${DB}`],
  "lib/forms/form-directory-intake.ts\tplatform_catalogue": [1, `CHECK value (form packet source_kind) — ${DB}`],
  "lib/forms/tenant-form-packets.ts\tplatform_catalogue": [2, `CHECK value (form packet source_kind) — ${DB}`],
  "lib/forms/form-directory-intake.ts\tplatform_catalogue_license": [3, `CHECK value (form packet rights_basis) — ${DB}`],
  "app/actions/contact-persona.ts\tbehavioural_evidence": [1, `column client_detailed_personas.behavioural_evidence — ${DB}`],
  "lib/contacts/persona-layers.ts\tbehavioural_evidence": [9, `column client_detailed_personas.behavioural_evidence — ${DB}`],
  "lib/contacts/persona-layers.ts\tbehaviour": [1, "the evidence source label 'customer360.behaviour' stored inside the behavioural_evidence rows"],
  "lib/kernel/scraping.ts\tsource_licence": [1, `column raw_scraped_leads.source_licence — ${DB}`],
  "lib/intent/dataset-verification.ts\tlicence": [1, `column market_dataset_verifications.licence — ${DB}`],
  // values persisted in rows or returned by a database function
  "app/actions/acquisition-plan.ts\tcatalogue": [1, "a SourceQuote basis persisted in acquisition_plans rows (read back by the planner)"],
  "lib/lead-pipeline/source-discovery-planner.ts\tcatalogue": [1, "a SourceQuote basis persisted in acquisition_plans rows (read back by the planner)"],
  "lib/vendors/vendor-service-area.ts\tlicence_missing": [3, "a refusal reason the database function of m551 returns too (trg_vendor_bookings_service_area) — one vocabulary with the trigger"],
  "lib/vendors/vendor-service-area.ts\tlicence_expired": [3, "a refusal reason the database function of m551 returns too — one vocabulary with the trigger"],
  "lib/vendors/vendor-service-area.ts\tper_state_licence_verification_is_a_real_cost": [1, "an owner-pricing ledger key (VENDOR_COVERAGE_PRICING_IMPLICATIONS) held verbatim by vendor-service-area-simulator"],
  "app/api/admin/transaction-forms/route.ts\tadd_from_catalogue": [3, "an HTTP action name AND the ledger action 'document.form_packet.add_from_catalogue' persisted in action-ledger rows"],
  "app/dashboard/admin/transaction-forms/transaction-forms-client.tsx\tadd_from_catalogue": [1, "the same HTTP action name (the client half of the route's contract)"],
  // keys of a returned record a guard or a stored row reads (unresolved whether a stored row carries them — kept, CLAUDE.md §1)
  "lib/external/permit-signals.ts\tlicence": [1, "the movement-registry licence key (SourceRights / MovementLicence family, SPELLING-MIGRATION-PLAN §3) — renamed with its column"],
  "lib/kernel/sponsor-conversion.ts\tlicence": [1, "the same licence key family (SPELLING-MIGRATION-PLAN §3) — renamed with its column"],
  "lib/video/video-staging.ts\tmusic_licence": [2, "a staging-check key (SPELLING-MIGRATION-PLAN §3) — unresolved whether stored render checks carry it"],
  "lib/relocation/pcs-planner.ts\tlicence_handoff": [1, "a PCS plan step key (SPELLING-MIGRATION-PLAN §3) — unresolved whether a stored plan carries it"],
  "lib/relocation/pcs-planner.ts\tspouse_licence": [1, "a PCS plan step key (SPELLING-MIGRATION-PLAN §3) — unresolved whether a stored plan carries it"],
  "lib/did/speech-route.ts\tvoice_licence_missing": [2, "a speech-route refusal code — unresolved whether a stored render failure carries it"],
  "lib/did/contract.ts\thonoured_within_wording": [2, "the owner's switch value for pre-ledger consents (owner item OI-Y8-1) — the owner's own vocabulary"],
  "lib/kernel/skill-registry.ts\tcatalogue_bounded": [1, "an evidence check name in the skill-verification evidence record — unresolved whether stored evidence carries it"],
  "lib/kernel/manager-registry.ts\tBATCHDATA_QUICKLIST_CATALOGUE": [1, "the name of a code constant (lib/external/batchdata-client.ts) quoted in prose — renaming code is out of this lane (lane QB moves code)"],
  "lib/kernel/manager-registry.ts\tloadProhibitedPhraseCatalogue": [1, "the name of a code function quoted in prose — renaming code is out of this lane"],
}
/** A file whose own NAME carries the form: renaming a file moves code (never this lane's — lane QB moves code). A mention of one is
 *  a path, a log tag or a script name. */
const BRITISH_FILE_STEMS = ["capability-catalogue", "service-catalogue-scope", "vendor-plan-catalogue-panel", "lead-source-catalogue"]

type Hit = { file: string; line: number; kind: "string" | "jsx" | "code"; token: string; form: string; stem: string | null }
function jsxRanges(file: string, src: string): Array<[number, number]> {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, false, /\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const out: Array<[number, number]> = []
  const visit = (n: any) => { if (n.kind === ts.SyntaxKind.JsxText) out.push([n.pos, n.end]); ts.forEachChild(n, visit) }
  visit(sf)
  return out
}
/** Every British form in one source text, classified: string content, JSX text, or code (comments never reach here). */
function scanSource(file: string, src: string): Hit[] {
  const code = blankComments(src)
  if (!new RegExp(BRITISH.source).test(code)) return []
  const masked = blankStrings(src)
  let jsx: Array<[number, number]> | null = null
  const out: Hit[] = []
  for (const m of code.matchAll(new RegExp(BRITISH.source, "g"))) {
    const i = m.index!, w = m[0]
    let kind: Hit["kind"] = /^\s+$/.test(masked.slice(i, i + w.length)) ? "string" : "code"
    if (kind === "code") { jsx ??= jsxRanges(file, src); if (jsx.some(([s, e]) => i >= s && i < e)) kind = "jsx" }
    let a = i, b = i + w.length
    while (a > 0 && /[\w$]/.test(src[a - 1])) a--
    while (b < src.length && /[\w$]/.test(src[b])) b++
    let pa = a, pb = b
    while (pa > 0 && /[\w$@./:-]/.test(src[pa - 1])) pa--
    while (pb < src.length && /[\w$@./-]/.test(src[pb])) pb++
    const run = src.slice(pa, pb)
    out.push({ file, line: src.slice(0, i).split("\n").length, kind, token: src.slice(a, b), form: w, stem: BRITISH_FILE_STEMS.find((s) => run.includes(s)) ?? null })
  }
  return out
}
function walk(dir: string, out: string[]) {
  let ents: string[] = []
  try { ents = readdirSync(dir) } catch { return }
  for (const e of ents) {
    if (e === "node_modules" || e.startsWith(".")) continue
    const p = join(dir, e), st = statSync(p)
    if (st.isDirectory()) walk(p, out)
    else if (/\.(tsx?|jsx?|mjs|cjs)$/.test(e)) out.push(p)
  }
}

// ═══ §A ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionSpelling() {
  section("A · American spelling in every string literal and JSX text under app/ lib/ components/ (owner: \"color not colour\")")
  const self = scannerSelfTest()
  check("the one scanner passes its own positive controls (scripts/strip-comments.ts scannerSelfTest)", self.length === 0, self)
  // POSITIVE / NEGATIVE CONTROLS on specimens — the finder must see the defect it exists for, and only that
  const spec = [
    "const a = \"pick a brand colour\"",
    "const b = `the ${bgColour} Behaviour of LICENCE holders`",
    "// a colour in a comment is not a string",
    "const bgColour = 1",
    "export const P = () => <p>Recognised by the catalogue centre</p>",
    "const ok = \"the analyses, de minimis, exercise, advertise, enterprise, otherwise, organism, cancelled — and color, center\"",
  ].join("\n")
  const sh = scanSource("specimen.tsx", spec)
  const strings = sh.filter((h) => h.kind === "string").map((h) => h.form), jsxs = sh.filter((h) => h.kind === "jsx").map((h) => h.form), codes = sh.filter((h) => h.kind === "code").map((h) => h.token)
  check("POSITIVE CONTROL: a \"colour\" in a string literal IS flagged, and so are a Capitalized and an UPPER form inside a template",
    strings.includes("colour") && strings.includes("Behaviour") && strings.includes("LICENCE"), sh)
  check("POSITIVE CONTROL: JSX text is read (\"Recognised by the catalogue centre\" — three forms), though blankStrings does not mask it", ["Recognis", "catalogue", "centre"].every((f) => jsxs.includes(f)), sh)
  check("NEGATIVE CONTROL: a comment is never read; an identifier is code (counted as a blind spot, never a string); the American and the -ise words that are correct are not flagged",
    !sh.some((h) => h.line === 3) && codes.includes("bgColour") && codes.filter((c) => c === "bgColour").length === 2 && !sh.some((h) => h.line === 6), sh)

  const files: string[] = []
  for (const d of ["app", "lib", "components"]) walk(join(ROOT, d), files)
  let literals = 0, bytes = 0
  const hits: Hit[] = []
  for (const f of files) {
    const src = readFileSync(f, "utf8")
    bytes += src.length
    literals += stringLiterals(src).length
    hits.push(...scanSource(relative(ROOT, f), src))
  }
  const prose = hits.filter((h) => h.kind !== "code")
  const code = hits.filter((h) => h.kind === "code")
  const byKey = new Map<string, number>()
  const stems = new Map<string, number>()
  const bad: Hit[] = []
  for (const h of prose) {
    if (h.stem) { stems.set(h.stem, (stems.get(h.stem) ?? 0) + 1); continue }
    const k = `${h.file}\t${h.token}`
    if (EXEMPT[k]) byKey.set(k, (byKey.get(k) ?? 0) + 1)
    else bad.push(h)
  }
  const over = [...byKey.entries()].filter(([k, n]) => n > EXEMPT[k][0]).map(([k, n]) => `${k.replace("\t", " · ")}: ${n} > ${EXEMPT[k][0]}`)
  console.log(`  · DENOMINATOR: ${files.length} files under app/ lib/ components/ (${(bytes / 1e6).toFixed(1)} MB), ${literals} string-literal spans (stringLiterals) plus every JSX text node of a file with a candidate`)
  console.log(`  · British forms in strings / JSX text: ${prose.length} — ${prose.length - bad.length} exempt (${[...byKey.values()].reduce((a, n) => a + n, 0)} by the ${Object.keys(EXEMPT).length}-entry list, ${[...stems.values()].reduce((a, n) => a + n, 0)} naming a British-named file), ${bad.length} not exempt`)
  console.log("  · COUNTED EXEMPTIONS (file · token: found / ceiling — why):")
  for (const [k, [cap, why]] of Object.entries(EXEMPT)) console.log(`      ${k.replace("\t", " · ")}: ${byKey.get(k) ?? 0} / ${cap} — ${why}`)
  for (const s of BRITISH_FILE_STEMS) console.log(`      file name "${s}": ${stems.get(s) ?? 0} mention(s) — the file's own name; renaming a file moves code`)
  check(`NO BRITISH FORM in a string literal or JSX text under app/ lib/ components/ outside the counted exemptions (${prose.length} found, ${bad.length} not exempt)`,
    files.length > 1000 && bad.length === 0, bad.slice(0, 12).map((h) => `${h.file}:${h.line} ${h.kind} ${h.token}`))
  check("every exemption is within its ceiling (an exemption may shrink as its carrier is migrated, never grow)", over.length === 0, over)
  const distinct = new Set(code.map((h) => h.token))
  console.log(`  · BLIND SPOT (not judged): ${code.length} British forms in CODE — ${distinct.size} distinct identifiers / regex literals in ${new Set(code.map((h) => h.file)).size} files (e.g. ${[...distinct].slice(0, 6).join(", ")}). Renaming code is a refactor lane QB's byte-for-byte moves would collide with, and some are database names.`)
}

// ═══ §B ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const said = (value: unknown, at = "2026-12-01T15:00:00Z") => ({ value, said_by: "seller", said_by_user_id: null, door: "seller_self_booking", at })
const BRAND = { primaryColor: "#21445e", accentColor: "#b8873b", brokerageName: "Northgate Home Partners", agentName: "Casey Lindqvist", agentPhone: "555-0142", agentEmail: "casey@northgate.test", licenseLine: "License #SL0055501 (FL)", showEhoMark: true }
function kitFacts(SU: any) {
  const id = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000159051`
  const answers: Record<string, any> = {
    home_strengths: said("The screened back porch and the morning light in the kitchen"), home_story: said("We planted the oak by the driveway the summer we moved in"),
    sale_goals: said("Sell before summer and settle the next place first"), preferred_timing: said("1-3_months"), next_home_secured: said("not_yet"),
    biggest_worry: said("Keeping the house ready for showings with two dogs"), roof_year: said(2021),
  }
  const upgrades = [{ description: "New roof in 2021", completedOn: "2021-06-01", source: SU.describeAnswerSource(answers.roof_year) }]
  const LP = [498000, 512000, 529000]
  return {
    brokerageId: id("a", 1), runId: null, principalUserId: id("1", 1), contactName: "Jordan Ellis",
    appointment: { at: "2026-12-15T21:00:00Z", zone: "America/Chicago", zoneSource: "booking", status: "scheduled", calendarEventId: id("9", 1) },
    presentation: { id: id("7", 1), brokerage_id: id("a", 1), state: "FL", built_at: "2026-12-05T15:00:00Z", created_at: "2026-12-05T15:00:00Z", property_address: "41 Heron Point Lane, Seaview FL", property_data: { county: "Okaloosa" },
      contact_id: id("8", 1), appointment_id: id("9", 1), presentation_type: "listing", cma_low_value: 495000, cma_mid_value: 512000, cma_high_value: 530000,
      net_sheet: [["aggressive", LP[0]], ["target", LP[1]], ["stretch", LP[2]]].map(([pp, p]) => ({ pricePoint: pp, listPrice: p, estimatedCommission: 0, estimatedClosingCosts: 5000, estimatedSellerProceeds: Number(p) - 5000 })) },
    cma: { report: { created_at: "2026-12-05T15:00:00Z" }, comps: [489000, 505000, 521000].map((s, i) => ({ id: `comp-${i + 1}`, address: `${10 + i} Egret Court`, status: "closed", salePrice: s, listPrice: s + 4000, adjustedPrice: s + 5000, closeDate: `2026-10-0${i + 1}`, beds: 3, baths: 2, sqft: 1880 + i * 40 })) },
    packet: null, upgrades: [{ description: "New roof in 2021", status: null }], channels: { social: [], idxConnected: false, publicSlug: null },
    property: { beds: 3, baths: 2, sqft: 1920, yearBuilt: 1998, sourceNote: "County public record", isEstimate: false, source: "public_record" },
    intake: { answers, status: "partial", upgradesBasis: "seller_upgrades", upgrades, sources: Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, SU.describeAnswerSource(a)])),
      prep: { basis: "seller_answers", items: [{ title: "Service the heating and air before the photos", why: "A recent service record answers a buyer's first question about the system.", basis: "your roof year" }] },
      chapter: SU.sellerChapterFacts({ answers, upgrades, upgradesBasis: "seller_upgrades" }), questions: [], unreadable: [] },
  }
}
async function pdfText(bytes: Uint8Array): Promise<string[]> {
  const pdfParse = req("pdf-parse/lib/pdf-parse.js")
  const pages: string[] = []
  await quiet(() => pdfParse({ data: new Uint8Array(bytes) } as never, {
    pagerender: async (pd: any) => { const tc = await pd.getTextContent({ normalizeWhitespace: true }); const t = tc.items.map((i: any) => i.str).join(" ").replace(/\s+/g, " "); pages.push(t); return t },
  }))
  return pages
}
async function sectionBooklet() {
  section("B · the Seller Prep Booklet's density: sections share pages (the print renderer's `flow: \"sections\"`), rendered on SIMULATED facts")
  const bkp = await load("lib/listing-presentation/box-kit-pieces.ts")
  const SU = await load("lib/cma/seller-upgrades.ts")
  const AP = await load("lib/documents/artifact-pdf.ts")
  const font = await AP.loadPrintFont(ROOT)
  const PRINTED: string[] = [...(bkp.SELLER_BOX_KIT_PRINTED ?? [])]
  const qr = Object.fromEntries(PRINTED.map((k) => [k, { scanUrl: `https://app.example.test/api/qr/scan?slug=qu${k.length}x`, sideInches: bkp.BOX_KIT_QR_SIDE_IN?.[k] ?? 1 }]))
  const builds: any[] = await quiet(async () => bkp.sellerBoxKitPieceInputs(kitFacts(SU), { brand: BRAND, qr, pricing: "withheld", createdAt: new Date("2026-12-07T19:00:00Z") }))
  const of = (p: string) => builds.find((b) => b.piece === p && b.ok)
  const booklet = of("seller_prep_booklet"), discovery = of("seller_discovery")
  check("the booklet and the questionnaire compose from the fixture", !!booklet && !!discovery, builds.filter((b) => !b.ok).map((b) => b.piece))
  if (!booklet || !discovery) return
  const sections = booklet.input.pages.length
  const flowed = await AP.renderPrintPiecePdf(booklet.input, { font })
  const { flow: _f, ...unflowedInput } = booklet.input
  const unflowed = await AP.renderPrintPiecePdf(unflowedInput, { font })
  const disc = await AP.renderPrintPiecePdf(discovery.input, { font })
  const flowedText = await pdfText(flowed.bytes)
  const bodyPages = flowed.pageCount - (booklet.input.cover ? 1 : 0)
  console.log(`  · booklet: ${sections} sections → ${flowed.pageCount} pages flowed (cover included), ${unflowed.pageCount} one-a-page; questionnaire: ${discovery.input.pages.length} topics → ${disc.pageCount} pages`)
  check(`POSITIVE · SECTIONS SHARE PAGES: the booklet's ${sections} sections print on ${bodyPages} body pages — on average at least two sections a page (the rule, derived from the section count; the studio's dense reference is 15 pages)`,
    sections >= 10 && bodyPages * 2 <= sections + 1, { sections, pages: flowed.pageCount })
  check("NEGATIVE CONTROL · the SAME input without the option prints one section a page — the option is what makes the difference",
    unflowed.pageCount >= sections + (booklet.input.cover ? 1 : 0) && unflowed.pageCount > flowed.pageCount, { unflowed: unflowed.pageCount, flowed: flowed.pageCount })
  check("NEGATIVE · the questionnaire (no option) keeps one topic a page — the seller writes on the sheet", disc.pageCount >= discovery.input.pages.length && !discovery.input.flow, { topics: discovery.input.pages.length, pages: disc.pageCount })
  check("only the booklet asks to flow: no other printed piece of the box sets the option", builds.filter((b) => b.ok && b.input.flow).map((b) => b.piece).join(",") === "seller_prep_booklet", builds.filter((b) => b.ok && b.input.flow).map((b) => b.piece))
  const toc: Array<{ title: string; page: number }> = flowed.toc ?? []
  const heads = booklet.input.pages.map((p: any) => String(p.heading))
  const all = flowedText.join(" ")
  check("NOTHING LOST · every section's heading is in the table of contents in order, on a page that exists, and reads back from the PDF text",
    heads.every((h: string) => toc.some((t) => t.title === h)) && toc.every((t, i) => t.page >= 1 && t.page <= flowed.pageCount && (i === 0 || t.page >= toc[i - 1].page)) && heads.every((h: string) => all.includes(h)),
    heads.filter((h: string) => !all.includes(h)))
  const CONT = /\(continued\)/
  check("[control] the split finder sees a split heading in a specimen", CONT.test("Your prep plan (continued)"))
  check("WHOLE SECTIONS · a section shorter than a page is never split across a page break when flowed (no \"(continued)\" heading in the fixture's booklet)", !CONT.test(all), flowedText.map((t, i) => [i + 1, CONT.test(t)]).filter(([, x]) => x))
  // the welcome note's sentence and the piece it promises
  const welcome = of("welcome_note"), team = of("agent_team_brochure")
  const wt = welcome ? (await pdfText((await AP.renderPrintPiecePdf(welcome.input, { font })).bytes)).join(" ") : ""
  const tr = team ? await AP.renderPrintPiecePdf(team.input, { font }) : null
  const tt = tr ? (await pdfText(tr.bytes)).join(" ") : ""
  check("TRUE OF WHAT IS PRINTED · the welcome note promises \"an introduction to who will work with you\", and the box prints that introduction: the agent and team brochure renders with the agent's name, the brokerage and who does what",
    /an introduction to who\s+will work with you/.test(wt) && PRINTED.includes("agent_team_brochure") && !!tr && tr.pageCount >= 2 && tt.includes(BRAND.agentName) && tt.includes(BRAND.brokerageName) && /who does what/i.test(tt),
    { promised: /an introduction to who/.test(wt), pages: tr?.pageCount ?? 0 })
}

// ═══ §C ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionNewsletter() {
  section("C · the market newsletter's back page: the offer carries what the review is, inside its panel; the sections still come from the model")
  const D = await load("lib/design-studio/design-document.ts")
  const C = await load("lib/design-studio/template-copy.ts")
  const ST = await load("lib/kernel/newsletter/section-types.ts")
  const FH = await load("lib/compliance/client-text-guard.ts")
  const T = D.designTemplateById("fp-newsletter-market-letter")
  check("the market newsletter template exists", !!T)
  if (!T) return
  const doc = T.build()
  const steps: Array<{ title: string; text: string }> = [...(C.NEWSLETTER_COPY?.ctaSteps ?? [])]
  const layers = doc.pages.flatMap((p: any, pi: number) => p.layers.map((l: any) => ({ ...l, pi })))
  const panel = layers.find((l: any) => l.kind === "shape" && /^Panel: /.test(String(l.name)) && l.fill === "brand:primary" && layers.some((q: any) => q.pi === l.pi && q.name === "Call to action text"))
  const stepLayers = layers.filter((l: any) => /^Review step \d+$/.test(String(l.name)))
  const stepTexts = layers.filter((l: any) => /^Review step \d+ text$/.test(String(l.name)))
  const inside = (l: any) => !!panel && l.pi === panel.pi && l.x >= panel.x && l.y >= panel.y && l.x + l.w <= panel.x + panel.w + 0.5 && l.y + l.h <= panel.y + panel.h + 0.5
  const overlap = (a: any, b: any) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  const offer = layers.filter((l: any) => panel && l.pi === panel.pi && (l.name === "Call to action text" || l.kind === "qr" || l.name === "QR caption"))
  check(`POSITIVE · THE OFFER IS EXPLAINED: the back page's panel prints the ${steps.length} review steps of the shared copy (NEWSLETTER_COPY.ctaSteps), each title and line, inside the panel`,
    !!panel && steps.length >= 3 && stepLayers.length === steps.length && stepTexts.length === steps.length && steps.every((s, i) => stepLayers[i]?.text === s.title && stepTexts[i]?.text === s.text) && [...stepLayers, ...stepTexts].every(inside),
    { panel: !!panel, steps: steps.length, layers: stepLayers.length })
  const clash = [...stepLayers, ...stepTexts].flatMap((s: any) => offer.filter((o: any) => overlap(s, o)).map((o: any) => `${s.name} × ${o.name ?? o.kind}`))
  check("NEGATIVE · the steps never sit on the offer, the code or its caption", stepLayers.length > 0 && clash.length === 0, clash)
  check("[control] the overlap finder sees a planted step laid over the code", (() => { const q = offer.find((o: any) => o.kind === "qr"); return !!q && overlap({ x: q.x + 4, y: q.y + 4, w: 20, h: 10 }, q) })())
  const words = steps.flatMap((s) => [s.title, s.text])
  check("the steps are plain reader copy: no dollar figure, no percentage, no exclamation mark, no snake_case, no British form, nothing the fair-housing gate refuses",
    words.length >= 6 && words.every((w) => !/\$\s?\d|\d\s?%|!|\b[a-z]+_[a-z]+\b/.test(w) && britishIn(w).length === 0 && !FH.hasFairHousingViolation(w)), words)
  const label = (d: any) => C.NEWSLETTER_COPY?.readerLabels?.[d.key] ?? d.label
  const want = [...ST.ALL_SECTION_TYPES].filter((d: any) => d.key !== "custom").sort((a: any, b: any) => a.defaultOrder - b.defaultOrder).map(label)
  const got = layers.filter((l: any) => l.kind === "shape" && /^Panel: /.test(String(l.name))).map((l: any) => String(l.name).slice(7))
  check("the y2 pin still holds — the panels ARE the model's sections, every one, in the model's order (the template changed, not the pin)", want.length >= 5 && JSON.stringify(got) === JSON.stringify(want), { want, got })
  const descs = [...ST.ALL_SECTION_TYPES].filter((d: any) => d.key !== "custom").map((d: any) => String(d.description))
  const w = String(D.designWords(doc))
  check("the zt2 pin still holds — no section description of the model prints, and the note binds the agent's own bio", descs.every((d) => !w.includes(d)) && layers.some((l: any) => l.kind === "field" && l.field === "agent.bio"))
}

// ═══ §D ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionBoxDeck() {
  section("D · the box never offers the presentation deck (owner: \"presentation deck is for a presentation for the agent and doesn't actually go in the kit\")")
  const D = await load("lib/design-studio/design-document.ts")
  const P = await load("lib/listing-presentation/presell-policy.ts")
  const box: string[] = [...(P.BOX_KIT_PIECES ?? [])]
  const studio: string[] = [...(D.BOX_KIT_DESIGN_TYPES ?? [])]
  const offersDeck = (list: string[]) => list.includes("pre_listing_presentation")
  check("[control] the rule sees the deck in a specimen box list", offersDeck(["pre_listing_presentation", "seller_discovery"]))
  check("POSITIVE · the studio's box list IS the box's list (presell-policy BOX_KIT_PIECES — same keys, same order), and the Seller Prep Booklet leads it",
    box.length >= 7 && JSON.stringify(studio) === JSON.stringify(box) && box[0] === "seller_prep_booklet", { box, studio })
  const T: any[] = D.DESIGN_TEMPLATES ?? []
  check("NEGATIVE · neither list offers the presentation deck, and no box template is the deck", !offersDeck(box) && !offersDeck(studio) && !T.some((t) => t.artifactType === "pre_listing_presentation" || /pre-listing-presentation/.test(t.id)))
  const up = typeof D.withCurrentArtifactType === "function" ? D.withCurrentArtifactType : (d: any) => d
  const stored = up({ artifactType: "pre_listing_presentation", pages: [] }), other = { artifactType: "seller_discovery", pages: [] }
  check("A STORED ROW KEEPS READING: a design stored under the retired deck key reads as the booklet the box offers (withCurrentArtifactType); any other type is returned untouched",
    stored.artifactType === "seller_prep_booklet" && studio.includes(stored.artifactType) && up(other) === other, { stored: stored.artifactType })
  check("no CHECK holds the retired value (scripts/check-vocabularies.ts), so no packet is needed", !/["']pre_listing_presentation["']/.test(raw("scripts/check-vocabularies.ts")))
  const sg = blankComments(raw("scripts/wave159-s-guard.ts"))
  check("scripts/wave159-s-guard.ts derives its box list from BOX_KIT_PIECES (stripped source) and names no deck key", /BOX_KIT_PIECES/.test(sg) && !/["']pre_listing_presentation["']/.test(sg))
}

// ═══ §E ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionRubric() {
  section("E · the gallery's rubric row (scripts/preview/review.ts) describes the gallery as it now is")
  const R = await load("scripts/preview/review.ts")
  const row = (R.RUBRIC ?? []).find((r: any) => r.screen === "Design Studio — template gallery")
  const OLD = "Original templates (ten in the first screen) drawn in the tenant's brand colours, each with its format, size and maker; a clear Close."
  const stale = (n: string) => britishIn(n).length > 0 || /ten in the first screen|and maker\b/.test(n)
  check("[control] the row finder flags the round-Z wording", stale(OLD))
  const n = String(row?.notes ?? "")
  check("POSITIVE · the row exists, is US-spelled and no longer describes the old gallery", !!row && !stale(n), n.slice(0, 200))
  check("it names what the gallery now is (finished brand thumbnails, purpose chips with \"Everything else\", the listing banner) and that its images wait for re-capture",
    /thumbnail/i.test(n) && /purpose/i.test(n) && /Everything else/.test(n) && /banner/i.test(n) && /re-capture/i.test(n))
  const sc: number[] = row?.scores ?? []
  check("the exemplar bar: ≥ 22/25 with no category below 4", sc.length === 5 && sc.reduce((a, x) => a + x, 0) >= 22 && Math.min(...sc) >= 4, sc)
  check("no rubric note in review.ts carries a British form", (R.RUBRIC ?? []).every((r: any) => britishIn(String(r.notes)).length === 0), (R.RUBRIC ?? []).filter((r: any) => britishIn(String(r.notes)).length).map((r: any) => r.screen))
}

// ═══ §F ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
function sectionPins() {
  section("F · the guards that read a product sentence read the American sentence the product prints (assertion unchanged, spelling followed)")
  const PINS: Array<[guard: string, re: RegExp, product: string, sentence: string, british: string]> = [
    ["scripts/immediate-operations-guard.ts", /\/unrecognized operation\//, "lib/kernel/immediate-operations.ts", "unrecognized operation", "unrecognised operation"],
    ["scripts/lead-score-consolidation-simulator.ts", /\/scoring after behavioral event failed\//, "app/actions/ai-auto-response.ts", "scoring after behavioral event failed", "scoring after behavioural event failed"],
    ["scripts/seat-packages-guard.ts", /\/catalog read refused\//, "lib/billing/seat-sync.ts", "catalog read refused", "catalogue read refused"],
    ["scripts/wave157-d-guard.ts", /\/unrecognized rights basis\//, "lib/documents/artifact-pdf.ts", "unrecognized rights basis", "unrecognised rights basis"],
    ["scripts/wave157-h-guard.ts", /\/unrecognized\/\.test\(weird\.error\)/, "lib/idxbroker-client.ts", "unrecognized shape", "unrecognised shape"],
    ["scripts/intent-interface-guard.ts", /"THE DECISION YOU OWN", "CATALOG", "COMPLIANCE BOUNDARY"/, "lib/voice-admin/intent-interface.ts", "`CATALOG (route:", "`CATALOGUE (route:"],
    ["scripts/local-intel-guard.ts", /honors robots\\\.txt\\\)\$\//, "lib/content-intel/local-intel.ts", "honors robots.txt)", "honours robots.txt)"],
    ["scripts/opportunity-discovery-guard.ts", /\/behavioral researcher with a conscience\//, "lib/intent/opportunity-discovery.ts", "behavioral researcher with a conscience", "behavioural researcher with a conscience"],
  ]
  const bad = PINS.filter(([g, re, p, s]) => !re.test(raw(g)) || !raw(p).includes(s)).map(([g]) => g)
  check(`each of the ${PINS.length} pins reads the American sentence, and the product prints it`, bad.length === 0, bad)
  const brit = PINS.filter(([, , p, , b]) => raw(p).includes(b))
  check("NEGATIVE · no product still prints the British sentence a pin used to read", brit.length === 0, brit.map(([, , p]) => p))
}

async function main() {
  console.log(`WAVE 159 QU — American spelling sweep and the routed polish items (root: ${ROOT === process.cwd() ? "worktree" : ROOT})`)
  await guarded("A", sectionSpelling)
  await guarded("B", sectionBooklet)
  await guarded("C", sectionNewsletter)
  await guarded("D", sectionBoxDeck)
  await guarded("E", sectionRubric)
  sectionPins()
  check(`no network request was attempted (${net.length})`, net.length === 0, net)
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_QU_PASS" : "WAVE159_QU_FAIL")
  console.log("\nBLIND SPOTS")
  console.log("  - Code is not judged: a British identifier, property name or regex literal is counted in §A and printed, never failed. Renaming code is a refactor (and some names are database names — the exemptions say which).")
  console.log("  - Comments are not judged (CLAUDE.md §2: a comment is not code and not copy). The sweep fixed comments only in files it already edited.")
  console.log("  - Files other than .ts/.tsx/.js/.jsx/.mjs/.cjs under app/ lib/ components/ are not read (none carried a form when measured), nor docs/, scripts/, supabase/ or generated caches.")
  console.log("  - A word split across a concatenation (\"colo\" + \"ur\") is not seen; a form outside the owner's list (e.g. \"capitalised\", \"neighbour\") is not judged.")
  console.log("  - The newsletter's steps are checked on the template's layers; the exported PDF of the newsletter is test:wave159-y2's and test:wave159-zt2's proof. Visual quality is judged by eye on the renders.")
  console.log("  - The booklet is rendered on one SIMULATED household; a much longer seller story could split a section with a \"(continued)\" heading, which the renderer allows for a section taller than a page.")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_QU_FAIL"); process.exit(1) })
